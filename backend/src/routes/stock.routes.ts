import { ApprovalStatus, ApprovalType, Role, WastageStatus } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { writeAuditLog } from '../lib/audit.js';
import { prisma } from '../lib/prisma.js';
import { hasCapability } from '../lib/rbac.js';
import { requireAuth, requireCapability } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { validateBody } from '../middleware/validate.js';

export const stockRouter = Router();

stockRouter.use(requireAuth);

const wastageSchema = z.object({
  batchId: z.string().min(1),
  quantityKg: z.number().positive(),
  reason: z.string().min(3).max(400),
});

stockRouter.get('/batches', async (_req, res, next) => {
  try {
    const [batches, coldRooms, wastages] = await Promise.all([
      prisma.stockBatch.findMany({
        orderBy: { expiryDate: 'asc' },
        include: {
          product: { select: { id: true, sku: true, name: true, category: true, unit: true, isRawInput: true } },
          coldRoom: { select: { id: true, name: true, currentTempC: true, targetTempC: true } },
          branch: { select: { id: true, code: true, name: true } },
        },
      }),
      prisma.coldRoom.findMany({ orderBy: { name: 'asc' } }),
      prisma.wastageAdjustment.findMany({ orderBy: { createdAt: 'desc' } }),
    ]);

    res.json({ batches, coldRooms, wastages });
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

