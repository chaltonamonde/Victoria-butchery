import {
  ApprovalStatus,
  ApprovalType,
  LedgerEntryType,
  NotificationCategory,
  NotificationSeverity,
  Role,
  WastageStatus,
} from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { GL_CODES, postDoubleEntry } from '../lib/accounting.js';
import { writeAuditLog } from '../lib/audit.js';
import { assertPeriodOpen } from '../lib/financialPeriods.js';
import { createRoleNotification, createRoleNotifications } from '../lib/notifications.js';
import { isColdRoomExcursion } from '../lib/domainRules.js';
import { prisma } from '../lib/prisma.js';
import { hasCapability } from '../lib/rbac.js';
import { lockBatchesForUpdate, nextWastageCode } from '../lib/sequences.js';
import { requireAuth, requireCapability, requireRoles } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { validateBody } from '../middleware/validate.js';

export const stockRouter = Router();

stockRouter.use(requireAuth);

const wastageSchema = z.object({
  batchId: z.string().min(1),
  quantityKg: z.number().positive(),
  reason: z.string().min(3).max(400),
});

const coldRoomUpdateSchema = z.object({
  currentTempC: z.number().min(-25).max(15),
  targetTempC: z.number().min(-25).max(15).optional(),
  humidityPct: z.number().int().min(30).max(100).optional(),
  status: z.enum(['optimal', 'attention']).optional(),
});

const reconcileBatchSchema = z.object({
  coldRoomId: z.string().min(1).optional(),
  countedRemainingKg: z.number().min(0).optional(),
  reason: z.string().min(3).max(400),
});

const acknowledgeReadingSchema = z.object({
  triageNote: z.string().min(3).max(300),
});

stockRouter.get(
  '/batches',
  requireRoles(Role.ADMIN, Role.OPS, Role.FINANCE, Role.PROCUREMENT, Role.STORE, Role.PRODUCTION),
  async (req, res, next) => {
  try {
    const canSeeCosts = hasCapability(req.user!.role, 'canViewCompanyProfit');
    const canSeeWastage =
      req.user!.role !== Role.PROCUREMENT && req.user!.role !== Role.PRODUCTION;
    const [batches, coldRooms, wastages, coldRoomReadings] = await Promise.all([
      prisma.stockBatch.findMany({
        orderBy: { expiryDate: 'asc' },
        include: {
          product: { select: { id: true, sku: true, name: true, category: true, unit: true, isRawInput: true } },
          coldRoom: { select: { id: true, name: true, currentTempC: true, targetTempC: true } },
          branch: { select: { id: true, code: true, name: true } },
        },
      }),
      prisma.coldRoom.findMany({ where: { active: true }, orderBy: { name: 'asc' } }),
      canSeeWastage
        ? prisma.wastageAdjustment.findMany({ orderBy: { createdAt: 'desc' } })
        : Promise.resolve([]),
      prisma.coldRoomReading.findMany({ orderBy: { recordedAt: 'desc' }, take: 150 }),
    ]);

    const sanitizedBatches = batches.map((b) => ({
      ...b,
      unitCostPerKg: canSeeCosts ? b.unitCostPerKg : undefined,
    }));

    res.json({ batches: sanitizedBatches, coldRooms, wastages, coldRoomReadings });
  } catch (err) {
    next(err);
  }
});

stockRouter.post(
  '/wastage',
  requireCapability('canEditStockAndOrders'),
  validateBody(wastageSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const { batchId, quantityKg, reason } = req.body as z.infer<typeof wastageSchema>;

      const result = await prisma.$transaction(async (tx) => {
        await lockBatchesForUpdate(tx, { batchId });
        const batch = await tx.stockBatch.findUniqueOrThrow({
          where: { id: batchId },
          include: { product: true },
        });
        const freeKg = Number(batch.remainingKg) - Number(batch.reservedKg);
        if (quantityKg > freeKg) {
          throw new AppError(
            409,
            'INSUFFICIENT_FREE_STOCK',
            `Wastage (${quantityKg} kg) exceeds unreserved batch balance (${freeKg.toFixed(1)} kg).`
          );
        }

        const needsFinanceApproval =
          quantityKg > env.APPROVAL_WASTAGE_THRESHOLD_KG &&
          !hasCapability(actor.role, 'canApproveWastageOver15kg');

        const code = await nextWastageCode(tx);

        if (!needsFinanceApproval) {
          await tx.stockBatch.update({
            where: { id: batch.id },
            data: {
              remainingKg: Math.max(0, Number((Number(batch.remainingKg) - quantityKg).toFixed(3))),
            },
          });

          const wastValue = Math.round(quantityKg * Number(batch.unitCostPerKg ?? 0));
          if (typeof tx.financialLedgerEntry?.create === 'function') {
            await tx.financialLedgerEntry.create({
              data: {
                entryType: LedgerEntryType.WASTAGE_WRITE_OFF,
                referenceCode: code,
                amountKes: wastValue,
                branchId: batch.branchId,
                note: `Wastage write-off ${code} (${quantityKg} kg): ${reason.trim()}`,
              },
            });
          }
          if (wastValue > 0) {
            await postDoubleEntry(tx, {
              sourceType: 'WASTAGE',
              sourceId: code,
              referenceCode: code,
              description: `Stock wastage write-off ${code} (${batch.product.name}, ${quantityKg} kg)`,
              branchId: batch.branchId,
              createdById: actor.sub,
              createdByName: actor.name,
              lines: [
                { accountCode: GL_CODES.STOCK_LOSS_PERSONAL_USE, debitKes: wastValue, memo: reason.trim() },
                { accountCode: GL_CODES.INVENTORY, creditKes: wastValue, memo: batch.batchCode },
              ],
            });
          }
        }

        const wastage = await tx.wastageAdjustment.create({
          data: {
            code,
            batchId: batch.id,
            productId: batch.productId,
            coldRoomId: batch.coldRoomId,
            quantityKg,
            reason: reason.trim(),
            reportedByName: actor.name,
            status: needsFinanceApproval
              ? WastageStatus.PENDING_OPS_APPROVAL
              : WastageStatus.APPLIED,
            approvedByName: needsFinanceApproval
              ? undefined
              : quantityKg > env.APPROVAL_WASTAGE_THRESHOLD_KG
                ? `${actor.name} (Finance/Admin)`
                : `Auto-applied (<=${env.APPROVAL_WASTAGE_THRESHOLD_KG} kg)`,
          },
        });

        await assertPeriodOpen(tx, new Date(), 'record stock wastage');
        if (needsFinanceApproval) {
          await tx.approvalRequest.create({
            data: {
              type: ApprovalType.WASTAGE_OVER_15KG,
              title: `Wastage Write-off — ${batch.product.name}`,
              subtitle: `${reason.trim()} (>${env.APPROVAL_WASTAGE_THRESHOLD_KG} kg requires Finance/Admin dual-control)`,
              metricBadge: `${quantityKg} kg`,
              requestedByName: actor.name,
              requiredRole: Role.FINANCE,
              status: ApprovalStatus.PENDING,
              referenceId: wastage.id,
              proposedAmount: quantityKg,
              metadata: { requestedById: actor.sub },
            },
          });
          await createRoleNotification(tx, {
            targetRole: Role.FINANCE,
            title: `Wastage Approval Needed (${code})`,
            message: `${actor.name} reported ${quantityKg} kg loss on ${batch.product.name} (${reason.trim()}). Review in Approvals.`,
            module: 'reports',
            referenceType: 'approval',
            referenceId: wastage.id,
          });
        }

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'stock',
          action: needsFinanceApproval ? 'WASTAGE_APPROVAL_REQUESTED' : 'WASTAGE_APPLIED',
          summary: `${code}: ${quantityKg} kg on ${batch.batchCode} (${reason.trim()}).`,
          oldValue: `Remaining ${Number(batch.remainingKg)} kg`,
          newValue: needsFinanceApproval
            ? `Pending Finance/Admin (${quantityKg} kg)`
            : `Remaining ${(Number(batch.remainingKg) - quantityKg).toFixed(1)} kg`,
        });

        return wastage;
      });

      res.status(201).json({ wastage: result });
    } catch (err) {
      next(err);
    }
  }
);

stockRouter.patch(
  '/cold-rooms/:id',
  requireCapability('canEditStockAndOrders'),
  validateBody(coldRoomUpdateSchema),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;
      const input = req.body as z.infer<typeof coldRoomUpdateSchema>;

      const result = await prisma.$transaction(async (tx) => {
        const existing = await tx.coldRoom.findUniqueOrThrow({ where: { id } });
        if ((existing as { active?: boolean }).active === false) {
          throw new AppError(
            409,
            'COLD_ROOM_INACTIVE',
            `Cold room "${existing.name}" is deactivated. Record readings on the active Gilgil Main Cold Room.`
          );
        }
        const nextTarget = input.targetTempC ?? Number(existing.targetTempC);
        const excursion = isColdRoomExcursion(input.currentTempC, nextTarget);
        const derivedStatus = input.status ?? (excursion ? 'attention' : 'optimal');
        const nextHumidity = input.humidityPct ?? existing.humidityPct;

        const updated = await tx.coldRoom.update({
          where: { id },
          data: {
            currentTempC: input.currentTempC,
            ...(input.targetTempC !== undefined ? { targetTempC: input.targetTempC } : {}),
            ...(input.humidityPct !== undefined ? { humidityPct: input.humidityPct } : {}),
            status: derivedStatus,
          },
        });

        const reading = await tx.coldRoomReading.create({
          data: {
            coldRoomId: updated.id,
            tempC: input.currentTempC,
            targetTempC: nextTarget,
            humidityPct: nextHumidity,
            isExcursion: excursion,
            recordedByName: actor.name,
          },
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'stock',
          action: excursion ? 'COLD_ROOM_EXCURSION_LOGGED' : 'COLD_ROOM_TELEMETRY_UPDATED',
          summary: `Logged ${existing.name} reading: ${input.currentTempC}°C (target ${nextTarget}°C) · ${derivedStatus.toUpperCase()}.`,
          oldValue: `${Number(existing.currentTempC)}°C (${existing.status})`,
          newValue: `${input.currentTempC}°C (${derivedStatus})`,
        });

        if (excursion) {
          await createRoleNotifications(tx, [
            {
              targetRole: Role.STORE,
              severity: NotificationSeverity.CRITICAL,
              category: NotificationCategory.STOCK,
              actorId: actor.sub,
              actorName: actor.name,
              branchId: existing.branchId,
              dedupeKey: `cold_room_excursion_${updated.id}`,
              actionLabel: 'Check Cold Room',
              title: `Temperature Alarm: ${existing.name}`,
              message: `${existing.name} is at ${input.currentTempC}°C (target ${nextTarget}°C). Check doors and cooling unit immediately!`,
              module: 'stock',
              referenceType: 'cold_room',
              referenceId: reading.id,
            },
            {
              targetRole: Role.OPS,
              severity: NotificationSeverity.CRITICAL,
              category: NotificationCategory.STOCK,
              actorId: actor.sub,
              actorName: actor.name,
              branchId: existing.branchId,
              dedupeKey: `cold_room_excursion_${updated.id}`,
              actionLabel: 'Check Cold Room',
              title: `Cold Room Temperature Alarm: ${existing.name}`,
              message: `Reading ${input.currentTempC}°C vs target ${nextTarget}°C logged by ${actor.name}. Needs immediate triage.`,
              module: 'stock',
              referenceType: 'cold_room',
              referenceId: reading.id,
            },
            {
              targetRole: Role.ADMIN,
              severity: NotificationSeverity.CRITICAL,
              category: NotificationCategory.STOCK,
              actorId: actor.sub,
              actorName: actor.name,
              branchId: existing.branchId,
              dedupeKey: `cold_room_excursion_${updated.id}`,
              actionLabel: 'Check Cold Room',
              title: `Cold Room Alarm: ${existing.name} (${input.currentTempC}°C)`,
              message: `Temperature out of safe range (target ${nextTarget}°C). Store & Operations alerted.`,
              module: 'stock',
              referenceType: 'cold_room',
              referenceId: reading.id,
            },
          ]);
        }

        return { coldRoom: updated, reading };
      });

      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

stockRouter.patch(
  '/cold-rooms/readings/:id/acknowledge',
  requireCapability('canEditStockAndOrders'),
  validateBody(acknowledgeReadingSchema),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;
      const { triageNote } = req.body as z.infer<typeof acknowledgeReadingSchema>;

      const reading = await prisma.$transaction(async (tx) => {
        const existing = await tx.coldRoomReading.findUniqueOrThrow({
          where: { id },
          include: { coldRoom: true },
        });

        const saved = await tx.coldRoomReading.update({
          where: { id: existing.id },
          data: {
            acknowledgedByName: actor.name,
            acknowledgedAt: new Date(),
            triageNote: triageNote.trim(),
          },
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'stock',
          action: 'COLD_ROOM_EXCURSION_ACKNOWLEDGED',
          summary: `Acknowledged ${existing.coldRoom.name} reading (${Number(existing.tempC)}°C): ${triageNote.trim()}.`,
          oldValue: 'Unacknowledged Excursion',
          newValue: `Triaged by ${actor.name}`,
        });

        await createRoleNotification(tx, {
          targetRole: Role.OPS,
          severity: NotificationSeverity.SUCCESS,
          category: NotificationCategory.STOCK,
          actorId: actor.sub,
          actorName: actor.name,
          actionLabel: 'View Cold Rooms',
          title: `Cold Room Checked: ${existing.coldRoom.name}`,
          message: `${actor.name} acknowledged the ${Number(existing.tempC)}°C alert: ${triageNote.trim()}.`,
          module: 'stock',
          referenceType: 'cold_room',
          referenceId: saved.id,
        });

        return saved;
      });

      res.json({ reading });
    } catch (err) {
      next(err);
    }
  }
);

stockRouter.post(
  '/batches/:id/reconcile',
  requireCapability('canEditStockAndOrders'),
  validateBody(reconcileBatchSchema),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;
      const input = req.body as z.infer<typeof reconcileBatchSchema>;

      if (input.coldRoomId === undefined && input.countedRemainingKg === undefined) {
        throw new AppError(
          400,
          'NO_UPDATES_PROVIDED',
          'Provide a destination cold room or a counted remaining weight.'
        );
      }

      const reconcileOutcome = await prisma.$transaction(async (tx) => {
        await assertPeriodOpen(tx, new Date(), 'reconcile cold room stock');
        await lockBatchesForUpdate(tx, { batchId: id });
        const existing = await tx.stockBatch.findUniqueOrThrow({
          where: { id },
          include: { product: true, coldRoom: true },
        });
        if (existing.locationStage === 'BUTCHERY') {
          throw new AppError(
            409,
            'USE_BUTCHERY_EOD_COUNT',
            `Batch ${existing.batchCode} is retail counter stock; reconcile it through Butchery End-of-Day Stock Count.`
          );
        }

        let targetColdRoom = existing.coldRoom;
        if (input.coldRoomId && input.coldRoomId !== existing.coldRoomId) {
          targetColdRoom = await tx.coldRoom.findUniqueOrThrow({
            where: { id: input.coldRoomId },
          });
        }

        const oldKg = Number(existing.remainingKg);
        const reservedKg = Number(existing.reservedKg);
        let nextRemainingKg = oldKg;
        let deltaKg = 0;

        if (input.countedRemainingKg !== undefined) {
          if (input.countedRemainingKg < reservedKg) {
            throw new AppError(
              409,
              'RESERVED_STOCK_CONFLICT',
              `Counted stock (${input.countedRemainingKg.toFixed(1)} kg) cannot be below reserved allocation (${reservedKg.toFixed(1)} kg).`
            );
          }
          deltaKg = Number((input.countedRemainingKg - oldKg).toFixed(3));
          if (
            deltaKg < -env.APPROVAL_WASTAGE_THRESHOLD_KG &&
            !hasCapability(actor.role, 'canApproveWastageOver15kg')
          ) {
            throw new AppError(
              403,
              'WASTAGE_APPROVAL_REQUIRED',
              `Negative variance (${Math.abs(deltaKg).toFixed(1)} kg) exceeds ${env.APPROVAL_WASTAGE_THRESHOLD_KG} kg limit; submit via Record Wastage for Finance/Admin dual-control.`
            );
          }

          if (deltaKg > 0.001 && !hasCapability(actor.role, 'canEditFinance')) {
            if (typeof tx.approvalRequest?.findFirst === 'function') {
              const duplicateGain = await tx.approvalRequest.findFirst({
                where: {
                  referenceId: existing.id,
                  type: ApprovalType.STOCK_RECONCILE_GAIN,
                  status: ApprovalStatus.PENDING,
                },
              });
              if (duplicateGain) {
                throw new AppError(
                  409,
                  'DUPLICATE_PENDING_APPROVAL',
                  `A pending stock gain verification request already exists for ${existing.batchCode}.`
                );
              }
            }
            await tx.approvalRequest.create({
              data: {
                type: ApprovalType.STOCK_RECONCILE_GAIN,
                title: `Stock Gain Verification (+${deltaKg.toFixed(1)} kg) — ${existing.batchCode}`,
                subtitle: `${existing.product.name}: ${oldKg.toFixed(1)} -> ${input.countedRemainingKg.toFixed(1)} kg (${input.reason.trim()})`,
                metricBadge: `+${deltaKg.toFixed(1)} kg`,
                requestedByName: actor.name,
                requiredRole: Role.FINANCE,
                status: ApprovalStatus.PENDING,
                referenceId: existing.id,
                proposedAmount: deltaKg,
                metadata: {
                  requestedById: actor.sub,
                  batchId: existing.id,
                  targetColdRoomId: targetColdRoom.id,
                  countedRemainingKg: Number(input.countedRemainingKg.toFixed(3)),
                  oldKg,
                  deltaKg,
                  reason: input.reason.trim(),
                },
              },
            });

            await writeAuditLog(tx, {
              actorId: actor.sub,
              actorRole: actor.role,
              actorName: actor.name,
              module: 'stock',
              action: 'STOCK_RECONCILE_GAIN_REQUESTED',
              summary: `Requested Finance/Admin sign-off to add +${deltaKg.toFixed(1)} kg to ${existing.batchCode} (${input.reason.trim()}).`,
              oldValue: `${oldKg.toFixed(1)} kg`,
              newValue: `Pending +${deltaKg.toFixed(1)} kg -> ${input.countedRemainingKg.toFixed(1)} kg`,
            });

            await createRoleNotification(tx, {
              targetRole: Role.FINANCE,
              severity: NotificationSeverity.ACTION_REQUIRED,
              category: NotificationCategory.STOCK,
              actorId: actor.sub,
              actorName: actor.name,
              actionLabel: 'Review Stock Gain',
              title: `Stock Gain Approval Needed: ${existing.batchCode}`,
              message: `${actor.name} counted +${deltaKg.toFixed(1)} kg extra on ${existing.product.name} (${input.reason.trim()}). Finance approval required.`,
              module: 'dashboard',
              referenceType: 'approval',
              referenceId: existing.id,
            });

            return { approvalRequired: true as const, batch: existing };
          }

          nextRemainingKg = Number(input.countedRemainingKg.toFixed(3));
        }

        const updated = await tx.stockBatch.update({
          where: { id },
          data: {
            coldRoomId: targetColdRoom.id,
            branchId: targetColdRoom.branchId,
            remainingKg: Math.max(0, nextRemainingKg),
          },
        });

        if (Math.abs(deltaKg) > 0.001 && typeof tx.financialLedgerEntry?.create === 'function') {
          const amountKes = Math.round(Math.abs(deltaKg) * Number(existing.unitCostPerKg ?? 0));
          await tx.financialLedgerEntry.create({
            data: {
              entryType:
                deltaKg > 0
                  ? LedgerEntryType.STOCK_RECONCILIATION_GAIN
                  : LedgerEntryType.STOCK_RECONCILIATION_LOSS,
              referenceCode: existing.batchCode,
              amountKes,
              branchId: targetColdRoom.branchId,
              note: `Physical reconcile ${existing.batchCode} (${deltaKg > 0 ? '+' : ''}${deltaKg.toFixed(2)} kg): ${input.reason.trim()}`,
            },
          });
          if (amountKes > 0) {
            await postDoubleEntry(tx, {
              sourceType: 'STOCK_RECONCILE',
              sourceId: `${existing.id}:${Date.now()}`,
              referenceCode: existing.batchCode,
              description: `Stock reconciliation ${existing.batchCode}: ${input.reason.trim()}`,
              branchId: targetColdRoom.branchId,
              createdById: actor.sub,
              createdByName: actor.name,
              lines:
                deltaKg > 0
                  ? [
                      { accountCode: GL_CODES.INVENTORY, debitKes: amountKes },
                      { accountCode: GL_CODES.STOCK_LOSS_PERSONAL_USE, creditKes: amountKes },
                    ]
                  : [
                      { accountCode: GL_CODES.STOCK_LOSS_PERSONAL_USE, debitKes: amountKes },
                      { accountCode: GL_CODES.INVENTORY, creditKes: amountKes },
                    ],
            });
          }
        }

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'stock',
          action: 'STOCK_BATCH_RECONCILED',
          summary: `Reconciled ${existing.batchCode} (${existing.product.name}): ${input.reason.trim()}.`,
          oldValue: `${existing.coldRoom.name} · ${oldKg.toFixed(1)} kg`,
          newValue: `${targetColdRoom.name} · ${nextRemainingKg.toFixed(1)} kg`,
        });

        return { approvalRequired: false as const, batch: updated };
      });

      if (reconcileOutcome.approvalRequired) {
        res.status(202).json({
          approvalRequired: true,
          batch: reconcileOutcome.batch,
          message: 'Upward stock adjustment queued for Finance/Admin approval.',
        });
        return;
      }

      res.json({ batch: reconcileOutcome.batch });
    } catch (err) {
      next(err);
    }
  }
);

