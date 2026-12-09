import { ApprovalStatus, ApprovalType, Role, WastageStatus } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { writeAuditLog } from '../lib/audit.js';
import { isColdRoomExcursion } from '../lib/domainRules.js';
import { prisma } from '../lib/prisma.js';
import { hasCapability } from '../lib/rbac.js';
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
  requireRoles(Role.ADMIN, Role.OPS, Role.FINANCE, Role.PROCUREMENT),
  async (req, res, next) => {
  try {
    const canSeeCosts = hasCapability(req.user!.role, 'canViewCompanyProfit');
    const canSeeWastage = req.user!.role !== Role.PROCUREMENT;
    const [batches, coldRooms, wastages, coldRoomReadings] = await Promise.all([
      prisma.stockBatch.findMany({
        orderBy: { expiryDate: 'asc' },
        include: {
          product: { select: { id: true, sku: true, name: true, category: true, unit: true, isRawInput: true } },
          coldRoom: { select: { id: true, name: true, currentTempC: true, targetTempC: true } },
          branch: { select: { id: true, code: true, name: true } },
        },
      }),
      prisma.coldRoom.findMany({ orderBy: { name: 'asc' } }),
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

        const needsOpsApproval =
          quantityKg > env.APPROVAL_WASTAGE_THRESHOLD_KG &&
          !hasCapability(actor.role, 'canApproveWastageOver15kg');

        const existingCount = await tx.wastageAdjustment.count();
        const code = `WST-2026-${String(45 + existingCount).padStart(3, '0')}`;

        if (!needsOpsApproval) {
          await tx.stockBatch.update({
            where: { id: batch.id },
            data: {
              remainingKg: Number((Number(batch.remainingKg) - quantityKg).toFixed(3)),
            },
          });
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
            status: needsOpsApproval
              ? WastageStatus.PENDING_OPS_APPROVAL
              : WastageStatus.APPLIED,
            approvedByName: needsOpsApproval
              ? undefined
              : quantityKg > env.APPROVAL_WASTAGE_THRESHOLD_KG
                ? `${actor.name} (Ops/Admin)`
                : `Auto-applied (<=${env.APPROVAL_WASTAGE_THRESHOLD_KG} kg)`,
          },
        });

        if (needsOpsApproval) {
          await tx.approvalRequest.create({
            data: {
              type: ApprovalType.WASTAGE_OVER_15KG,
              title: `Wastage Write-off — ${batch.product.name}`,
              subtitle: `${reason.trim()} (>${env.APPROVAL_WASTAGE_THRESHOLD_KG} kg requires Ops Manager)`,
              metricBadge: `${quantityKg} kg`,
              requestedByName: actor.name,
              requiredRole: Role.OPS,
              status: ApprovalStatus.PENDING,
              referenceId: wastage.id,
              proposedAmount: quantityKg,
            },
          });
        }

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'stock',
          action: needsOpsApproval ? 'WASTAGE_APPROVAL_REQUESTED' : 'WASTAGE_APPLIED',
          summary: `${code}: ${quantityKg} kg on ${batch.batchCode} (${reason.trim()}).`,
          oldValue: `Remaining ${Number(batch.remainingKg)} kg`,
          newValue: needsOpsApproval
            ? `Pending Ops (${quantityKg} kg)`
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

      const batch = await prisma.$transaction(async (tx) => {
        const existing = await tx.stockBatch.findUniqueOrThrow({
          where: { id },
          include: { product: true, coldRoom: true },
        });

        let targetColdRoom = existing.coldRoom;
        if (input.coldRoomId && input.coldRoomId !== existing.coldRoomId) {
          targetColdRoom = await tx.coldRoom.findUniqueOrThrow({
            where: { id: input.coldRoomId },
          });
        }

        const oldKg = Number(existing.remainingKg);
        const reservedKg = Number(existing.reservedKg);
        let nextRemainingKg = oldKg;

        if (input.countedRemainingKg !== undefined) {
          if (input.countedRemainingKg < reservedKg) {
            throw new AppError(
              409,
              'RESERVED_STOCK_CONFLICT',
              `Counted stock (${input.countedRemainingKg.toFixed(1)} kg) cannot be below reserved allocation (${reservedKg.toFixed(1)} kg).`
            );
          }
          const deltaKg = Number((input.countedRemainingKg - oldKg).toFixed(3));
          if (
            deltaKg < -env.APPROVAL_WASTAGE_THRESHOLD_KG &&
            !hasCapability(actor.role, 'canApproveWastageOver15kg')
          ) {
            throw new AppError(
              403,
              'WASTAGE_APPROVAL_REQUIRED',
              `Negative variance (${Math.abs(deltaKg).toFixed(1)} kg) exceeds ${env.APPROVAL_WASTAGE_THRESHOLD_KG} kg limit; submit via Record Wastage for Ops approval.`
            );
          }
          nextRemainingKg = Number(input.countedRemainingKg.toFixed(3));
        }

        const updated = await tx.stockBatch.update({
          where: { id },
          data: {
            coldRoomId: targetColdRoom.id,
            branchId: targetColdRoom.branchId,
            remainingKg: nextRemainingKg,
          },
        });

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

        return updated;
      });

      res.json({ batch });
    } catch (err) {
      next(err);
    }
  }
);

