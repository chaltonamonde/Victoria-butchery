import {
  ApprovalStatus,
  ApprovalType,
  DocumentStatus,
  LedgerEntryType,
  OrderStatus,
  PurchaseOrderStatus,
  Role,
  WastageStatus,
} from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { writeAuditLog } from '../lib/audit.js';
import { createRoleNotification } from '../lib/notifications.js';
import { prisma } from '../lib/prisma.js';
import { hasCapability } from '../lib/rbac.js';
import { lockBatchesForUpdate } from '../lib/sequences.js';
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
          ? { requiredRole: Role.FINANCE }
          : role === Role.OPS
            ? {
                OR: [
                  { requiredRole: Role.OPS },
                  { type: ApprovalType.PO_OVER_250K },
                ],
              }
            : {};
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
  validateBody(decisionSchema),
  async (req, res, next) => {
    try {
      const { id } = req.params;
      const { decision, rejectionReason } = req.body as z.infer<typeof decisionSchema>;
      const actor = req.user!;

      const updated = await prisma.$transaction(async (tx) => {
        const reqRow = await tx.approvalRequest.findUniqueOrThrow({ where: { id } });
        if (reqRow.status !== ApprovalStatus.PENDING) {
          throw new AppError(409, 'ALREADY_DECIDED', 'Approval request was already decided.');
        }

        if (reqRow.type === ApprovalType.PO_OVER_250K) {
          if (!hasCapability(actor.role, 'canApproveLpoAndPayment')) {
            throw new AppError(
              403,
              'FORBIDDEN',
              'Only Finance & Accounts (or CEO / Manager backup) can approve or reject LPOs.'
            );
          }
          if (decision === 'REJECTED' && (!rejectionReason || rejectionReason.trim().length < 3)) {
            throw new AppError(
              400,
              'REJECTION_REASON_REQUIRED',
              'Provide a written reason before returning a rejected LPO to Procurement.'
            );
          }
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
          !hasCapability(actor.role, 'canEditStockAndOrders')
        ) {
          throw new AppError(403, 'FORBIDDEN', 'Only Operations Manager or Admin can decide this item.');
        }

        const decided = await tx.approvalRequest.update({
          where: { id },
          data: {
            status: decision,
            decidedByName: actor.name,
            decidedAt: new Date(),
          },
        });

        if (reqRow.type === ApprovalType.PO_OVER_250K) {
          const updatedPo = await tx.purchaseOrder.update({
            where: { id: reqRow.referenceId },
            data: {
              status:
                decision === ApprovalStatus.APPROVED
                  ? PurchaseOrderStatus.APPROVED
                  : PurchaseOrderStatus.REJECTED,
              docStatus:
                decision === ApprovalStatus.APPROVED
                  ? DocumentStatus.APPROVED
                  : DocumentStatus.REJECTED,
              approvedByName: decision === ApprovalStatus.APPROVED ? actor.name : undefined,
              reviewedByName: actor.name,
              reviewedAt: new Date(),
              rejectionReason:
                decision === ApprovalStatus.REJECTED ? rejectionReason!.trim() : null,
            },
          });
          if (typeof tx.roleNotification?.create === 'function') {
            await createRoleNotification(tx, {
              targetRole: Role.PROCUREMENT,
              title:
                decision === ApprovalStatus.APPROVED
                  ? `LPO ${updatedPo.poNumber ?? reqRow.title} Approved`
                  : `LPO ${updatedPo.poNumber ?? reqRow.title} Rejected`,
              message:
                decision === ApprovalStatus.APPROVED
                  ? `${actor.name} approved this LPO. Print and send to supplier now.`
                  : `Returned by ${actor.name}: ${rejectionReason!.trim()}`,
              module: 'purchases',
              referenceType: 'purchase_order',
              referenceId: reqRow.referenceId,
            });
          }
        } else if (reqRow.type === ApprovalType.CREDIT_OVERRIDE) {
          const order = await tx.order.findUniqueOrThrow({
            where: { id: reqRow.referenceId },
            include: { items: true },
          });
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
              await lockBatchesForUpdate(tx, { productId: item.productId });
              const batches = await tx.stockBatch.findMany({
                where: { productId: item.productId, reservedKg: { gt: 0 } },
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
          const meta = (reqRow.metadata ?? {}) as {
            batchId?: string;
            targetColdRoomId?: string;
            countedRemainingKg?: number;
            reason?: string;
          };
          const targetBatchId = meta.batchId ?? reqRow.referenceId;
          await lockBatchesForUpdate(tx, { batchId: targetBatchId });
          const batch = await tx.stockBatch.findUniqueOrThrow({ where: { id: targetBatchId } });
          const nextRemaining = Number(
            meta.countedRemainingKg ?? Number(batch.remainingKg) + Number(reqRow.proposedAmount ?? 0)
          );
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
          module:
            reqRow.type === ApprovalType.PO_OVER_250K
              ? 'purchases'
              : reqRow.type === ApprovalType.CREDIT_OVERRIDE
                ? 'orders'
                : 'stock',
          action: `APPROVAL_${decision}`,
          summary: `${actor.name}${actor.role !== Role.FINANCE && reqRow.requiredRole === Role.FINANCE ? ' [Backup Approver]' : ''} ${decision.toLowerCase()} "${reqRow.title}"${rejectionReason?.trim() ? ` (${rejectionReason.trim()})` : ''}.`,
          oldValue: 'PENDING',
          newValue: decision,
        });

        return decided;
      });

      res.json({ approval: updated });
    } catch (err) {
      next(err);
    }
  }
);

