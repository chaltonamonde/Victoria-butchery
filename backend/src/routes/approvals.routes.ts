import {
  ApprovalStatus,
  ApprovalType,
  LedgerEntryType,
  NotificationCategory,
  NotificationSeverity,
  OrderStatus,
  Role,
  WastageStatus,
} from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { writeAuditLog } from '../lib/audit.js';
import { assertPeriodOpen } from '../lib/financialPeriods.js';
import { createRoleNotifications } from '../lib/notifications.js';
import { prisma } from '../lib/prisma.js';
import { hasCapability } from '../lib/rbac.js';
import { lockBatchesForUpdate, lockRowForUpdate } from '../lib/sequences.js';
import { requireAuth, requireRoles } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { validateBody } from '../middleware/validate.js';

export const approvalsRouter = Router();

approvalsRouter.use(requireAuth);

const decisionSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED']),
  rejectionReason: z.string().max(400).optional(),
});

approvalsRouter.get(
  '/',
  requireRoles(Role.ADMIN, Role.OPS, Role.FINANCE),
  async (req, res, next) => {
    try {
      const role = req.user!.role;
      const where =
        role === Role.FINANCE
          ? { requiredRole: Role.FINANCE, type: { not: ApprovalType.PO_OVER_250K } }
          : role === Role.OPS
            ? { requiredRole: Role.OPS, type: { not: ApprovalType.PO_OVER_250K } }
            : { type: { not: ApprovalType.PO_OVER_250K } };
      const approvals = await prisma.approvalRequest.findMany({
        where,
        orderBy: { createdAt: 'desc' },
      });
      res.json({ approvals });
    } catch (err) {
      next(err);
    }
  }
);

approvalsRouter.post(
  '/:id/decision',
  requireRoles(Role.ADMIN, Role.OPS, Role.FINANCE),
  validateBody(decisionSchema),
  async (req, res, next) => {
    try {
      const { id } = req.params;
      const { decision, rejectionReason } = req.body as z.infer<typeof decisionSchema>;
      const actor = req.user!;

      const updated = await prisma.$transaction(async (tx) => {
        await lockRowForUpdate(tx, 'ApprovalRequest', id);
        const reqRow = await tx.approvalRequest.findUniqueOrThrow({ where: { id } });
        if (reqRow.status !== ApprovalStatus.PENDING) {
          throw new AppError(409, 'ALREADY_DECIDED', 'Approval request was already decided.');
        }

        if (reqRow.type === ApprovalType.PO_OVER_250K) {
          throw new AppError(
            409,
            'USE_STRICT_LPO_WORKFLOW',
            'LPO approvals must follow the strict step-by-step flow (Finance funds check → Manager → Director → Finance release) in Buying & Suppliers.'
          );
        } else if (
          reqRow.requiredRole === Role.FINANCE &&
          !hasCapability(actor.role, 'canApprovePOOver250k')
        ) {
          throw new AppError(403, 'FORBIDDEN', 'Only Finance Manager or Admin can decide this item.');
        }

        if (
          reqRow.type === ApprovalType.WASTAGE_OVER_15KG &&
          !hasCapability(actor.role, 'canApproveWastageOver15kg')
        ) {
          throw new AppError(
            403,
            'FORBIDDEN',
            'Only Finance Manager or Admin can approve wastage > 15 kg.'
          );
        }

        if (
          reqRow.type === ApprovalType.STOCK_RECONCILE_GAIN &&
          !hasCapability(actor.role, 'canEditFinance')
        ) {
          throw new AppError(
            403,
            'FORBIDDEN',
            'Only Finance Manager or Admin can approve upward stock reconciliation gains.'
          );
        }

        if (
          reqRow.requiredRole === Role.OPS &&
          actor.role !== Role.OPS &&
          actor.role !== Role.ADMIN
        ) {
          throw new AppError(403, 'FORBIDDEN', 'Only Operations Manager or Admin can decide this item.');
        }

        const metaObj = (reqRow.metadata ?? {}) as Record<string, unknown>;
        if (
          decision === ApprovalStatus.APPROVED &&
          typeof metaObj.requestedById === 'string' &&
          metaObj.requestedById === actor.sub
        ) {
          throw new AppError(
            403,
            'SELF_APPROVAL_FORBIDDEN',
            'You cannot approve your own request; ask another approver to review it.'
          );
        }

        const decided = await tx.approvalRequest.update({
          where: { id },
          data: {
            status: decision,
            decidedByName: actor.name,
            decidedAt: new Date(),
          },
        });

        if (reqRow.type === ApprovalType.CREDIT_OVERRIDE) {
          const order = await tx.order.findUniqueOrThrow({
            where: { id: reqRow.referenceId },
            include: { items: true },
          });
          if (order.status !== OrderStatus.PENDING_CREDIT_OVERRIDE) {
            throw new AppError(
              409,
              'ORDER_ALREADY_HANDLED',
              `Order ${order.orderNumber} is already ${order.status}.`
            );
          }
          await tx.order.update({
            where: { id: order.id },
            data: {
              status:
                decision === ApprovalStatus.APPROVED
                  ? OrderStatus.APPROVED
                  : OrderStatus.CANCELLED,
              overrideApprovedBy: actor.name,
            },
          });

          if (decision === ApprovalStatus.REJECTED) {
            for (const item of order.items) {
              let toRelease = Number(item.weightKg);
              await lockBatchesForUpdate(tx, { productId: item.productId, locationStage: 'STORE' });
              const batches = await tx.stockBatch.findMany({
                where: { productId: item.productId, locationStage: 'STORE', reservedKg: { gt: 0 } },
                orderBy: { expiryDate: 'asc' },
              });
              for (const batch of batches) {
                if (toRelease <= 0) break;
                const rel = Math.min(Number(batch.reservedKg), toRelease);
                await tx.stockBatch.update({
                  where: { id: batch.id },
                  data: { reservedKg: Number((Number(batch.reservedKg) - rel).toFixed(3)) },
                });
                toRelease = Number((toRelease - rel).toFixed(3));
              }
            }
          }
        } else if (reqRow.type === ApprovalType.WASTAGE_OVER_15KG) {
          if (decision === ApprovalStatus.APPROVED) {
            await assertPeriodOpen(tx, new Date(), 'approve wastage write-off');
          }
          const wst = await tx.wastageAdjustment.findUniqueOrThrow({
            where: { id: reqRow.referenceId },
          });
          await tx.wastageAdjustment.update({
            where: { id: wst.id },
            data: {
              status:
                decision === ApprovalStatus.APPROVED
                  ? WastageStatus.APPLIED
                  : WastageStatus.REJECTED,
              approvedByName: actor.name,
            },
          });

          if (decision === ApprovalStatus.APPROVED) {
            await lockBatchesForUpdate(tx, { batchId: wst.batchId });
            const batch = await tx.stockBatch.findUniqueOrThrow({ where: { id: wst.batchId } });
            const freeKg = Number(batch.remainingKg) - Number(batch.reservedKg);
            if (Number(wst.quantityKg) > freeKg + 0.001) {
              throw new AppError(
                409,
                'INSUFFICIENT_FREE_STOCK',
                `Cannot apply ${wst.code}: free unreserved stock (${freeKg.toFixed(1)} kg) is below ${wst.quantityKg} kg.`
              );
            }
            await tx.stockBatch.update({
              where: { id: batch.id },
              data: {
                remainingKg: Number((Number(batch.remainingKg) - Number(wst.quantityKg)).toFixed(3)),
              },
            });
            if (typeof tx.financialLedgerEntry?.create === 'function') {
              await tx.financialLedgerEntry.create({
                data: {
                  entryType: LedgerEntryType.WASTAGE_WRITE_OFF,
                  referenceCode: wst.code,
                  amountKes: Math.round(Number(wst.quantityKg) * Number(batch.unitCostPerKg ?? 0)),
                  branchId: batch.branchId,
                  note: `Approved wastage ${wst.code}: ${wst.reason}`,
                },
              });
            }
          }
        } else if (reqRow.type === ApprovalType.STOCK_RECONCILE_GAIN && decision === ApprovalStatus.APPROVED) {
          await assertPeriodOpen(tx, new Date(), 'approve stock reconciliation gain');
          const meta = (reqRow.metadata ?? {}) as {
            batchId?: string;
            targetColdRoomId?: string;
            countedRemainingKg?: number;
            deltaKg?: number;
            reason?: string;
          };
          const targetBatchId = meta.batchId ?? reqRow.referenceId;
          await lockBatchesForUpdate(tx, { batchId: targetBatchId });
          const batch = await tx.stockBatch.findUniqueOrThrow({ where: { id: targetBatchId } });
          const deltaVal =
            meta.deltaKg !== undefined && Number.isFinite(Number(meta.deltaKg))
              ? Number(meta.deltaKg)
              : reqRow.proposedAmount != null
                ? Number(reqRow.proposedAmount)
                : Number(meta.countedRemainingKg ?? batch.remainingKg) - Number(batch.remainingKg);
          const nextRemaining = Number((Number(batch.remainingKg) + Math.max(0, deltaVal)).toFixed(3));
          if (nextRemaining < Number(batch.reservedKg)) {
            throw new AppError(
              409,
              'RESERVED_STOCK_CONFLICT',
              `Reconciled count (${nextRemaining.toFixed(1)} kg) cannot be less than reserved stock (${Number(batch.reservedKg).toFixed(1)} kg).`
            );
          }
          let targetBranchId = batch.branchId;
          let targetColdRoomId = batch.coldRoomId;
          if (meta.targetColdRoomId) {
            const room = await tx.coldRoom.findUniqueOrThrow({ where: { id: meta.targetColdRoomId } });
            targetBranchId = room.branchId;
            targetColdRoomId = room.id;
          }
          const deltaKg = Math.max(0, Number((nextRemaining - Number(batch.remainingKg)).toFixed(3)));
          await tx.stockBatch.update({
            where: { id: batch.id },
            data: {
              remainingKg: Number(nextRemaining.toFixed(3)),
              coldRoomId: targetColdRoomId,
              branchId: targetBranchId,
            },
          });
          if (typeof tx.financialLedgerEntry?.create === 'function') {
            await tx.financialLedgerEntry.create({
              data: {
                entryType: LedgerEntryType.STOCK_RECONCILIATION_GAIN,
                referenceCode: batch.batchCode,
                amountKes: Math.round(deltaKg * Number(batch.unitCostPerKg ?? 0)),
                branchId: targetBranchId,
                note: `Approved reconcile gain (+${deltaKg.toFixed(2)} kg): ${meta.reason ?? reqRow.subtitle}`,
              },
            });
          }
        }

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: reqRow.type === ApprovalType.CREDIT_OVERRIDE ? 'orders' : 'stock',
          action: `APPROVAL_${decision}`,
          summary: `${actor.name}${actor.role !== Role.FINANCE && reqRow.requiredRole === Role.FINANCE ? ' [Backup Approver]' : ''} ${decision.toLowerCase()} "${reqRow.title}"${rejectionReason?.trim() ? ` (${rejectionReason.trim()})` : ''}.`,
          oldValue: 'PENDING',
          newValue: decision,
        });

        const approved = decision === ApprovalStatus.APPROVED;
        const targetRoles =
          reqRow.type === ApprovalType.CREDIT_OVERRIDE
            ? [Role.OPS, Role.CASHIER]
            : [Role.STORE, Role.OPS];
        await createRoleNotifications(
          tx,
          targetRoles.map((targetRole) => ({
            targetRole,
            severity: approved ? NotificationSeverity.SUCCESS : NotificationSeverity.WARNING,
            category:
              reqRow.type === ApprovalType.CREDIT_OVERRIDE
                ? NotificationCategory.ORDERS
                : NotificationCategory.STOCK,
            actorId: actor.sub,
            actorName: actor.name,
            actionLabel: reqRow.type === ApprovalType.CREDIT_OVERRIDE ? 'Open Order' : 'View Stock',
            title: `${approved ? 'Approved' : 'Rejected'}: ${reqRow.title}`,
            message: approved
              ? `${actor.name} approved this request. You can continue the next step.`
              : `${actor.name} rejected this request.${rejectionReason?.trim() ? ` Reason: ${rejectionReason.trim()}` : ''}`,
            module: reqRow.type === ApprovalType.CREDIT_OVERRIDE ? 'orders' : 'stock',
            referenceType: 'approval',
            referenceId: reqRow.referenceId,
          }))
        );

        return decided;
      });

      res.json({ approval: updated });
    } catch (err) {
      next(err);
    }
  }
);

