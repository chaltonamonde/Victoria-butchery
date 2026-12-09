import {
  ApprovalStatus,
  ApprovalType,
  OrderStatus,
  PurchaseOrderStatus,
  Role,
  WastageStatus,
} from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { writeAuditLog } from '../lib/audit.js';
import { prisma } from '../lib/prisma.js';
import { hasCapability } from '../lib/rbac.js';
import { requireAuth, requireRoles } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { validateBody } from '../middleware/validate.js';

export const approvalsRouter = Router();

approvalsRouter.use(requireAuth);

const decisionSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED']),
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
            ? { requiredRole: Role.OPS }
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
      const { decision } = req.body as z.infer<typeof decisionSchema>;
      const actor = req.user!;

      const updated = await prisma.$transaction(async (tx) => {
        const reqRow = await tx.approvalRequest.findUniqueOrThrow({ where: { id } });
        if (reqRow.status !== ApprovalStatus.PENDING) {
          throw new AppError(409, 'ALREADY_DECIDED', 'Approval request was already decided.');
        }

        if (
          reqRow.requiredRole === Role.FINANCE &&
          !hasCapability(actor.role, 'canApprovePOOver250k')
        ) {
          throw new AppError(403, 'FORBIDDEN', 'Only Finance Manager or Admin can decide this item.');
        }

        if (
          reqRow.requiredRole === Role.OPS &&
          !hasCapability(actor.role, 'canApproveWastageOver15kg')
        ) {
          throw new AppError(
            403,
            'FORBIDDEN',
            'Only Operations Manager or Admin can approve wastage > 15 kg.'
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

        if (reqRow.type === ApprovalType.PO_OVER_250K) {
          await tx.purchaseOrder.update({
            where: { id: reqRow.referenceId },
            data: {
              status:
                decision === ApprovalStatus.APPROVED
                  ? PurchaseOrderStatus.APPROVED
                  : PurchaseOrderStatus.REJECTED,
              approvedByName: actor.name,
            },
          });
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
            const batch = await tx.stockBatch.findUniqueOrThrow({ where: { id: wst.batchId } });
            await tx.stockBatch.update({
              where: { id: batch.id },
              data: {
                remainingKg: Math.max(
                  0,
                  Number((Number(batch.remainingKg) - Number(wst.quantityKg)).toFixed(3))
                ),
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
          summary: `${actor.name} ${decision.toLowerCase()} "${reqRow.title}".`,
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

