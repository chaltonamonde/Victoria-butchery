import { DocumentStatus, OrderStatus, Role, StoreMovementType } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { writeAuditLog } from '../lib/audit.js';
import { createRoleNotification } from '../lib/notifications.js';
import { prisma } from '../lib/prisma.js';
import { hasCapability } from '../lib/rbac.js';
import {
  lockBatchesForUpdate,
  nextMovementCode,
  nextProductionBatchCode,
  nextRequisitionNumber,
} from '../lib/sequences.js';
import { requireAuth, requireCapability, requireRoles } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { validateBody } from '../middleware/validate.js';

export const storeRouter = Router();

storeRouter.use(requireAuth);

const createRequisitionSchema = z.object({
  title: z.string().min(3).max(160),
  targetBranchId: z.string().min(1),
  notes: z.string().max(400).optional(),
  submitNow: z.boolean().default(true),
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        requestedKg: z.number().positive(),
        purpose: z.string().max(200).optional(),
      })
    )
    .min(1),
});

const requisitionDecisionSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED']),
  rejectionReason: z.string().max(400).optional(),
});

const issueToProductionSchema = z.object({
  batchId: z.string().min(1),
  quantityKg: z.number().positive(),
  notes: z.string().max(400).optional(),
});

const receiveMovementSchema = z.object({
  toColdRoomId: z.string().min(1).optional(),
  notes: z.string().max(300).optional(),
});

const rejectMovementSchema = z.object({
  rejectionReason: z.string().trim().min(3, 'Rejection reason is required (min 3 characters).').max(400),
});

const sendFromProductionSchema = z
  .object({
    batchId: z.string().min(1),
    quantityKg: z.number().positive(),
    destination: z.enum(['STORE', 'BUTCHERY', 'ORDER']),
    toColdRoomId: z.string().min(1).optional(),
    targetBranchId: z.string().min(1).optional(),
    targetOrderId: z.string().min(1).optional(),
    notes: z.string().max(400).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.destination === 'STORE' && !val.toColdRoomId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Select the destination Store cold room.',
        path: ['toColdRoomId'],
      });
    }
    if (val.destination === 'BUTCHERY' && !val.targetBranchId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Select the destination Butchery branch.',
        path: ['targetBranchId'],
      });
    }
    if (val.destination === 'ORDER' && !val.targetOrderId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Select the destination Customer Order.',
        path: ['targetOrderId'],
      });
    }
  });

storeRouter.get(
  '/overview',
  requireRoles(
    Role.ADMIN,
    Role.OPS,
    Role.STORE,
    Role.PRODUCTION,
    Role.PROCUREMENT,
    Role.FINANCE
  ),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const canSeeCost = hasCapability(actor.role, 'canViewCompanyProfit');

      const [requisitions, movements, notifications] = await Promise.all([
        prisma.stockRequisition.findMany({
          orderBy: { createdAt: 'desc' },
          include: { items: true },
        }),
        prisma.storeMovement.findMany({
          orderBy: { createdAt: 'desc' },
          take: 100,
        }),
        prisma.roleNotification.findMany({
          where: actor.role === Role.ADMIN ? undefined : { targetRole: actor.role },
          orderBy: { createdAt: 'desc' },
          take: 50,
        }),
      ]);

      res.json({
        requisitions,
        movements: movements.map((m) => ({
          ...m,
          unitCostPerKg: canSeeCost ? m.unitCostPerKg : undefined,
        })),
        notifications,
      });
    } catch (err) {
      next(err);
    }
  }
);

storeRouter.post(
  '/requisitions',
  requireCapability('canManageStore'),
  validateBody(createRequisitionSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const input = req.body as z.infer<typeof createRequisitionSchema>;

      const requisition = await prisma.$transaction(async (tx) => {
        const reqNumber = await nextRequisitionNumber(tx);
        const now = new Date();
        const itemRows = [];

        for (const line of input.items) {
          await tx.product.findUniqueOrThrow({ where: { id: line.productId } });
          const storeBatches = await tx.stockBatch.findMany({
            where: { productId: line.productId, locationStage: 'STORE', remainingKg: { gt: 0 } },
          });
          const freeKg = storeBatches.reduce(
            (s, b) => s + Math.max(0, Number(b.remainingKg) - Number(b.reservedKg)),
            0
          );
          itemRows.push({
            productId: line.productId,
            requestedKg: line.requestedKg,
            currentStockKg: Number(freeKg.toFixed(3)),
            purpose: line.purpose?.trim(),
          });
        }

        const status = input.submitNow ? DocumentStatus.PENDING : DocumentStatus.DRAFT;
        const created = await tx.stockRequisition.create({
          data: {
            reqNumber,
            status,
            title: input.title.trim(),
            notes: input.notes?.trim(),
            targetBranchId: input.targetBranchId,
            requestedById: actor.sub,
            requestedByName: actor.name,
            submittedAt: input.submitNow ? now : null,
            items: { create: itemRows },
          },
          include: { items: true },
        });

        if (input.submitNow) {
          await createRoleNotification(tx, {
            targetRole: Role.PROCUREMENT,
            title: `New Store Requisition ${reqNumber}`,
            message: `${actor.name} submitted ${reqNumber} (${input.title.trim()}) for ${itemRows.length} item(s).`,
            module: 'purchases',
            referenceType: 'requisition',
            referenceId: created.id,
          });
        }

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'stock',
          action: input.submitNow ? 'REQUISITION_SUBMITTED' : 'REQUISITION_DRAFTED',
          summary: `${reqNumber} (${input.title.trim()}) ${input.submitNow ? 'submitted to Procurement' : 'saved as Draft'}.`,
          oldValue: 'None',
          newValue: status,
        });

        return created;
      });

      res.status(201).json({ requisition });
    } catch (err) {
      next(err);
    }
  }
);

storeRouter.patch(
  '/requisitions/:id/submit',
  requireCapability('canManageStore'),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;

      const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.stockRequisition.findUniqueOrThrow({
          where: { id },
          include: { items: true },
        });
        if (
          existing.status !== DocumentStatus.DRAFT &&
          existing.status !== DocumentStatus.REJECTED
        ) {
          throw new AppError(
            409,
            'REQUISITION_NOT_SUBMITTABLE',
            'Only Draft or Rejected requisitions can be submitted to Procurement.'
          );
        }

        const saved = await tx.stockRequisition.update({
          where: { id },
          data: {
            status: DocumentStatus.PENDING,
            rejectionReason: null,
            submittedAt: new Date(),
          },
          include: { items: true },
        });

        await createRoleNotification(tx, {
          targetRole: Role.PROCUREMENT,
          title: `Store Requisition ${saved.reqNumber} Ready`,
          message: `${actor.name} submitted ${saved.reqNumber} (${saved.title}) to Procurement.`,
          module: 'purchases',
          referenceType: 'requisition',
          referenceId: saved.id,
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'stock',
          action: 'REQUISITION_SUBMITTED',
          summary: `Submitted ${saved.reqNumber} to Procurement.`,
          oldValue: existing.status,
          newValue: DocumentStatus.PENDING,
        });

        return saved;
      });

      res.json({ requisition: updated });
    } catch (err) {
      next(err);
    }
  }
);

storeRouter.post(
  '/requisitions/:id/decision',
  requireRoles(Role.PROCUREMENT, Role.ADMIN, Role.OPS),
  validateBody(requisitionDecisionSchema),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;
      const { decision, rejectionReason } = req.body as z.infer<typeof requisitionDecisionSchema>;

      if (decision === 'REJECTED' && (!rejectionReason || rejectionReason.trim().length < 3)) {
        throw new AppError(
          400,
          'REJECTION_REASON_REQUIRED',
          'Provide a clear rejection reason before returning a requisition to Store.'
        );
      }

      const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.stockRequisition.findUniqueOrThrow({
          where: { id },
          include: { items: true },
        });
        if (existing.status !== DocumentStatus.PENDING) {
          throw new AppError(
            409,
            'REQUISITION_ALREADY_DECIDED',
            `Requisition ${existing.reqNumber} is already ${existing.status}.`
          );
        }

        const saved = await tx.stockRequisition.update({
          where: { id },
          data: {
            status: decision === 'APPROVED' ? DocumentStatus.APPROVED : DocumentStatus.REJECTED,
            rejectionReason: decision === 'REJECTED' ? rejectionReason!.trim() : null,
            reviewedByName: actor.name,
            reviewedAt: new Date(),
          },
          include: { items: true },
        });

        await createRoleNotification(tx, {
          targetRole: Role.STORE,
          title:
            decision === 'APPROVED'
              ? `Requisition ${saved.reqNumber} Approved`
              : `Requisition ${saved.reqNumber} Rejected`,
          message:
            decision === 'APPROVED'
              ? `${actor.name} approved ${saved.reqNumber} for LPO sourcing.`
              : `Returned by ${actor.name}: ${rejectionReason!.trim()}`,
          module: 'stock',
          referenceType: 'requisition',
          referenceId: saved.id,
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'purchases',
          action: decision === 'APPROVED' ? 'REQUISITION_APPROVED' : 'REQUISITION_REJECTED',
          summary: `${decision} ${saved.reqNumber}${rejectionReason ? ` (${rejectionReason.trim()})` : ''}.`,
          oldValue: existing.status,
          newValue: saved.status,
        });

        return saved;
      });

      res.json({ requisition: updated });
    } catch (err) {
      next(err);
    }
  }
);

storeRouter.post(
  '/movements/issue-to-production',
  requireCapability('canManageStore'),
  validateBody(issueToProductionSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const input = req.body as z.infer<typeof issueToProductionSchema>;

      const movement = await prisma.$transaction(async (tx) => {
        await lockBatchesForUpdate(tx, { batchId: input.batchId });
        const batch = await tx.stockBatch.findUniqueOrThrow({
          where: { id: input.batchId },
          include: { product: true, coldRoom: true },
        });
        if (batch.locationStage !== 'STORE') {
          throw new AppError(
            409,
            'BATCH_NOT_IN_STORE',
            'Only Store cold-room batches can be issued to Production.'
          );
        }

        const freeKg = Number(batch.remainingKg) - Number(batch.reservedKg);
        if (input.quantityKg > freeKg + 0.001) {
          throw new AppError(
            409,
            'INSUFFICIENT_FREE_STOCK',
            `Issue weight (${input.quantityKg} kg) exceeds available Store stock (${freeKg.toFixed(1)} kg).`
          );
        }

        await tx.stockBatch.update({
          where: { id: batch.id },
          data: {
            reservedKg: Number((Number(batch.reservedKg) + input.quantityKg).toFixed(3)),
          },
        });

        const movementCode = await nextMovementCode(tx);
        const created = await tx.storeMovement.create({
          data: {
            movementCode,
            movementType: StoreMovementType.STORE_TO_PRODUCTION,
            status: DocumentStatus.PENDING,
            batchId: batch.id,
            productId: batch.productId,
            fromColdRoomId: batch.coldRoomId,
            quantityKg: input.quantityKg,
            unitCostPerKg: batch.unitCostPerKg,
            notes: input.notes?.trim() || `Issued from ${batch.coldRoom.name} (${batch.batchCode})`,
            createdById: actor.sub,
            createdByName: actor.name,
          },
        });

        await createRoleNotification(tx, {
          targetRole: Role.PRODUCTION,
          title: `Supplies Issued From Store (${movementCode})`,
          message: `${actor.name} issued ${input.quantityKg} kg of ${batch.product.name} (${batch.batchCode}). Confirm receipt to begin processing.`,
          module: 'processing',
          referenceType: 'movement',
          referenceId: created.id,
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'stock',
          action: 'STORE_ISSUED_TO_PRODUCTION',
          summary: `${movementCode}: issued ${input.quantityKg} kg of ${batch.product.name} (${batch.batchCode}) to Production.`,
          oldValue: `Free ${freeKg.toFixed(1)} kg`,
          newValue: `Pending Production receipt (${(freeKg - input.quantityKg).toFixed(1)} kg free)`,
        });

        return created;
      });

      res.status(201).json({ movement });
    } catch (err) {
      next(err);
    }
  }
);

storeRouter.post(
  '/movements/from-production',
  requireCapability('canManageProduction'),
  validateBody(sendFromProductionSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const input = req.body as z.infer<typeof sendFromProductionSchema>;

      const outcome = await prisma.$transaction(async (tx) => {
        await lockBatchesForUpdate(tx, { batchId: input.batchId });
        const sourceBatch = await tx.stockBatch.findUniqueOrThrow({
          where: { id: input.batchId },
          include: { product: true },
        });
        if (sourceBatch.locationStage !== 'PRODUCTION') {
          throw new AppError(
            409,
            'BATCH_NOT_IN_PRODUCTION',
            'Select a Production batch before sending goods out of Production.'
          );
        }

        const freeKg = Number(sourceBatch.remainingKg) - Number(sourceBatch.reservedKg);
        if (input.quantityKg > freeKg + 0.001) {
          throw new AppError(
            409,
            'INSUFFICIENT_PRODUCTION_STOCK',
            `Quantity (${input.quantityKg} kg) exceeds available Production balance (${freeKg.toFixed(1)} kg).`
          );
        }

        const movementCode = await nextMovementCode(tx);

        if (input.destination === 'STORE') {
          const targetRoom = await tx.coldRoom.findUniqueOrThrow({
            where: { id: input.toColdRoomId! },
          });

          await tx.stockBatch.update({
            where: { id: sourceBatch.id },
            data: {
              reservedKg: Number((Number(sourceBatch.reservedKg) + input.quantityKg).toFixed(3)),
            },
          });

          const created = await tx.storeMovement.create({
            data: {
              movementCode,
              movementType: StoreMovementType.PRODUCTION_TO_STORE,
              status: DocumentStatus.PENDING,
              batchId: sourceBatch.id,
              productId: sourceBatch.productId,
              toColdRoomId: targetRoom.id,
              targetBranchId: targetRoom.branchId,
              quantityKg: input.quantityKg,
              unitCostPerKg: sourceBatch.unitCostPerKg,
              notes: input.notes?.trim() || `Returned from Production for ${targetRoom.name}`,
              createdById: actor.sub,
              createdByName: actor.name,
            },
          });

          await createRoleNotification(tx, {
            targetRole: Role.STORE,
            title: `Products Returned From Production (${movementCode})`,
            message: `${actor.name} returned ${input.quantityKg} kg of ${sourceBatch.product.name} for storage in ${targetRoom.name}.`,
            module: 'stock',
            referenceType: 'movement',
            referenceId: created.id,
          });

          await writeAuditLog(tx, {
            actorId: actor.sub,
            actorRole: actor.role,
            actorName: actor.name,
            module: 'processing',
            action: 'PRODUCTION_RETURNED_TO_STORE',
            summary: `${movementCode}: ${input.quantityKg} kg of ${sourceBatch.product.name} routed back to Store (${targetRoom.name}).`,
            oldValue: `Production free ${freeKg.toFixed(1)} kg`,
            newValue: `Pending Store intake (${targetRoom.name})`,
          });

          return { movement: created };
        }

        if (input.destination === 'BUTCHERY') {
          const branch = await tx.branch.findUniqueOrThrow({
            where: { id: input.targetBranchId! },
          });
          let destRoom = await tx.coldRoom.findFirst({
            where: { branchId: branch.id },
            orderBy: { createdAt: 'asc' },
          });
          if (!destRoom) {
            destRoom = await tx.coldRoom.create({
              data: {
                branchId: branch.id,
                name: `${branch.name} Cold Counter`,
                zoneType: 'DISPATCH_CHILLER',
                targetTempC: 2.0,
                currentTempC: 1.9,
                humidityPct: 80,
                capacityKg: 5000,
                status: 'optimal',
              },
            });
          }

          await tx.stockBatch.update({
            where: { id: sourceBatch.id },
            data: {
              remainingKg: Number((Number(sourceBatch.remainingKg) - input.quantityKg).toFixed(3)),
            },
          });

          const destBatchCode = await nextProductionBatchCode(tx);
          await tx.stockBatch.create({
            data: {
              batchCode: destBatchCode,
              productId: sourceBatch.productId,
              branchId: branch.id,
              coldRoomId: destRoom.id,
              initialKg: input.quantityKg,
              remainingKg: input.quantityKg,
              reservedKg: 0,
              unitCostPerKg: sourceBatch.unitCostPerKg,
              receivedDate: new Date(),
              expiryDate: sourceBatch.expiryDate,
              sourceType: 'processing',
              locationStage: 'STORE',
              qualityGrade: sourceBatch.qualityGrade,
            },
          });

          const created = await tx.storeMovement.create({
            data: {
              movementCode,
              movementType: StoreMovementType.PRODUCTION_TO_BUTCHERY,
              status: DocumentStatus.COMPLETED,
              batchId: sourceBatch.id,
              productId: sourceBatch.productId,
              toColdRoomId: destRoom.id,
              targetBranchId: branch.id,
              quantityKg: input.quantityKg,
              unitCostPerKg: sourceBatch.unitCostPerKg,
              notes: input.notes?.trim() || `Sent to ${branch.name} (${destBatchCode})`,
              createdById: actor.sub,
              createdByName: actor.name,
              receivedByName: `${branch.name} Counter`,
              receivedAt: new Date(),
            },
          });

          await createRoleNotification(tx, {
            targetRole: Role.CASHIER,
            title: `Fresh Stock Delivered to ${branch.name}`,
            message: `${input.quantityKg} kg of ${sourceBatch.product.name} (${destBatchCode}) arrived from Production.`,
            module: 'payments',
            referenceType: 'movement',
            referenceId: created.id,
          });

          await createRoleNotification(tx, {
            targetRole: Role.BUTCHERY_SALESPERSON,
            title: `Fresh Stock Delivered to ${branch.name}`,
            message: `${input.quantityKg} kg of ${sourceBatch.product.name} (${destBatchCode}) arrived from Production.`,
            module: 'butchery_hub',
            referenceType: 'movement',
            referenceId: created.id,
          });

          await writeAuditLog(tx, {
            actorId: actor.sub,
            actorRole: actor.role,
            actorName: actor.name,
            module: 'processing',
            action: 'PRODUCTION_SENT_TO_BUTCHERY',
            summary: `${movementCode}: sent ${input.quantityKg} kg of ${sourceBatch.product.name} to ${branch.name} (${destBatchCode}).`,
            oldValue: sourceBatch.batchCode,
            newValue: `${branch.code} stock +${input.quantityKg} kg`,
          });

          return { movement: created };
        }

        // PRODUCTION_TO_ORDER
        const order = await tx.order.findUniqueOrThrow({
          where: { id: input.targetOrderId! },
          include: { customer: true },
        });
        if (
          order.status === OrderStatus.DELIVERED ||
          order.status === OrderStatus.CANCELLED ||
          order.status === OrderStatus.PENDING_CREDIT_OVERRIDE
        ) {
          throw new AppError(
            409,
            'ORDER_NOT_PACKABLE',
            `Order ${order.orderNumber} (${order.status}) cannot accept Production allocations right now.`
          );
        }

        await tx.stockBatch.update({
          where: { id: sourceBatch.id },
          data: {
            remainingKg: Number((Number(sourceBatch.remainingKg) - input.quantityKg).toFixed(3)),
          },
        });

        const addedCogs = Math.round(input.quantityKg * Number(sourceBatch.unitCostPerKg ?? 0));
        await tx.order.update({
          where: { id: order.id },
          data: {
            status: OrderStatus.PACKING,
            actualCogsKes: Number((Number(order.actualCogsKes ?? 0) + addedCogs).toFixed(2)),
            notes: order.notes
              ? `${order.notes} | Production packed ${input.quantityKg} kg (${sourceBatch.batchCode})`
              : `Production packed ${input.quantityKg} kg (${sourceBatch.batchCode})`,
          },
        });

        const created = await tx.storeMovement.create({
          data: {
            movementCode,
            movementType: StoreMovementType.PRODUCTION_TO_ORDER,
            status: DocumentStatus.COMPLETED,
            batchId: sourceBatch.id,
            productId: sourceBatch.productId,
            targetBranchId: order.branchId,
            targetOrderId: order.id,
            quantityKg: input.quantityKg,
            unitCostPerKg: sourceBatch.unitCostPerKg,
            notes: input.notes?.trim() || `Packed for ${order.orderNumber} (${order.customer.name})`,
            createdById: actor.sub,
            createdByName: actor.name,
            receivedByName: order.orderNumber,
            receivedAt: new Date(),
          },
        });

        await createRoleNotification(tx, {
          targetRole: Role.OPS,
          title: `Production Packed Order ${order.orderNumber}`,
          message: `${actor.name} allocated ${input.quantityKg} kg of ${sourceBatch.product.name} to ${order.orderNumber}.`,
          module: 'orders',
          referenceType: 'order',
          referenceId: order.id,
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'processing',
          action: 'PRODUCTION_SENT_TO_ORDER',
          summary: `${movementCode}: allocated ${input.quantityKg} kg of ${sourceBatch.product.name} to ${order.orderNumber}.`,
          oldValue: `${order.orderNumber} ${order.status}`,
          newValue: `PACKING (+${input.quantityKg} kg)`,
        });

        return { movement: created };
      });

      res.status(201).json(outcome);
    } catch (err) {
      next(err);
    }
  }
);

storeRouter.post(
  '/movements/:id/receive',
  requireRoles(Role.STORE, Role.PRODUCTION, Role.ADMIN, Role.OPS),
  validateBody(receiveMovementSchema),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;
      const input = req.body as z.infer<typeof receiveMovementSchema>;

      const outcome = await prisma.$transaction(async (tx) => {
        const mov = await tx.storeMovement.findUniqueOrThrow({ where: { id } });
        if (mov.status !== DocumentStatus.PENDING) {
          throw new AppError(
            409,
            'MOVEMENT_NOT_PENDING',
            `Movement ${mov.movementCode} is already ${mov.status}.`
          );
        }

        if (mov.movementType === StoreMovementType.STORE_TO_PRODUCTION) {
          if (!hasCapability(actor.role, 'canManageProduction')) {
            throw new AppError(403, 'FORBIDDEN', 'Only Production or Management can receive Store supplies.');
          }
          if (!mov.batchId) {
            throw new AppError(400, 'MISSING_SOURCE_BATCH', 'Source batch reference is missing.');
          }
          await lockBatchesForUpdate(tx, { batchId: mov.batchId });
          const srcBatch = await tx.stockBatch.findUniqueOrThrow({
            where: { id: mov.batchId },
            include: { product: true },
          });
          const qty = Number(mov.quantityKg);
          if (Number(srcBatch.reservedKg) < qty - 0.001 || Number(srcBatch.remainingKg) < qty - 0.001) {
            throw new AppError(409, 'BATCH_BALANCE_CONFLICT', 'Reserved batch balance no longer matches movement.');
          }

          await tx.stockBatch.update({
            where: { id: srcBatch.id },
            data: {
              remainingKg: Number((Number(srcBatch.remainingKg) - qty).toFixed(3)),
              reservedKg: Math.max(0, Number((Number(srcBatch.reservedKg) - qty).toFixed(3))),
            },
          });

          const prodBatchCode = await nextProductionBatchCode(tx);
          const prodBatch = await tx.stockBatch.create({
            data: {
              batchCode: prodBatchCode,
              productId: srcBatch.productId,
              branchId: srcBatch.branchId,
              coldRoomId: srcBatch.coldRoomId,
              initialKg: qty,
              remainingKg: qty,
              reservedKg: 0,
              unitCostPerKg: srcBatch.unitCostPerKg,
              receivedDate: new Date(),
              expiryDate: srcBatch.expiryDate,
              sourceType: 'grn',
              locationStage: 'PRODUCTION',
              qualityGrade: srcBatch.qualityGrade,
            },
          });

          const updated = await tx.storeMovement.update({
            where: { id: mov.id },
            data: {
              status: DocumentStatus.COMPLETED,
              receivedById: actor.sub,
              receivedByName: actor.name,
              receivedAt: new Date(),
            },
          });

          await createRoleNotification(tx, {
            targetRole: Role.STORE,
            title: `Production Received ${mov.movementCode}`,
            message: `${actor.name} confirmed receipt of ${qty} kg (${srcBatch.product.name}) as ${prodBatchCode}.`,
            module: 'stock',
            referenceType: 'movement',
            referenceId: updated.id,
          });

          await writeAuditLog(tx, {
            actorId: actor.sub,
            actorRole: actor.role,
            actorName: actor.name,
            module: 'processing',
            action: 'PRODUCTION_RECEIVED_SUPPLIES',
            summary: `${mov.movementCode}: Production received ${qty} kg of ${srcBatch.product.name} (${prodBatchCode}).`,
            oldValue: `Pending (${srcBatch.batchCode})`,
            newValue: `Completed (${prodBatchCode})`,
          });

          return { movement: updated, batch: prodBatch };
        }

        if (mov.movementType === StoreMovementType.PRODUCTION_TO_STORE) {
          if (!hasCapability(actor.role, 'canManageStore')) {
            throw new AppError(403, 'FORBIDDEN', 'Only Store or Management can receive Production returns.');
          }
          if (!mov.batchId) {
            throw new AppError(400, 'MISSING_SOURCE_BATCH', 'Source Production batch is missing.');
          }
          const destRoomId = input.toColdRoomId ?? mov.toColdRoomId;
          if (!destRoomId) {
            throw new AppError(400, 'MISSING_COLD_ROOM', 'Target Store cold room is required.');
          }
          const destRoom = await tx.coldRoom.findUniqueOrThrow({ where: { id: destRoomId } });

          await lockBatchesForUpdate(tx, { batchId: mov.batchId });
          const srcBatch = await tx.stockBatch.findUniqueOrThrow({
            where: { id: mov.batchId },
            include: { product: true },
          });
          const qty = Number(mov.quantityKg);
          if (Number(srcBatch.reservedKg) < qty - 0.001 || Number(srcBatch.remainingKg) < qty - 0.001) {
            throw new AppError(409, 'BATCH_BALANCE_CONFLICT', 'Production reserved balance mismatch.');
          }

          await tx.stockBatch.update({
            where: { id: srcBatch.id },
            data: {
              remainingKg: Number((Number(srcBatch.remainingKg) - qty).toFixed(3)),
              reservedKg: Math.max(0, Number((Number(srcBatch.reservedKg) - qty).toFixed(3))),
            },
          });

          const storeBatchCode = await nextProductionBatchCode(tx);
          const storedBatch = await tx.stockBatch.create({
            data: {
              batchCode: `STR-${storeBatchCode.slice(-4)}`,
              productId: srcBatch.productId,
              branchId: destRoom.branchId,
              coldRoomId: destRoom.id,
              initialKg: qty,
              remainingKg: qty,
              reservedKg: 0,
              unitCostPerKg: srcBatch.unitCostPerKg,
              receivedDate: new Date(),
              expiryDate: srcBatch.expiryDate,
              sourceType: 'processing',
              locationStage: 'STORE',
              qualityGrade: srcBatch.qualityGrade,
            },
          });

          const updated = await tx.storeMovement.update({
            where: { id: mov.id },
            data: {
              status: DocumentStatus.COMPLETED,
              toColdRoomId: destRoom.id,
              targetBranchId: destRoom.branchId,
              receivedById: actor.sub,
              receivedByName: actor.name,
              receivedAt: new Date(),
              notes: input.notes?.trim() || mov.notes,
            },
          });

          await createRoleNotification(tx, {
            targetRole: Role.PRODUCTION,
            title: `Store Stored Return ${mov.movementCode}`,
            message: `${actor.name} stored ${qty} kg of ${srcBatch.product.name} in ${destRoom.name}.`,
            module: 'processing',
            referenceType: 'movement',
            referenceId: updated.id,
          });

          await writeAuditLog(tx, {
            actorId: actor.sub,
            actorRole: actor.role,
            actorName: actor.name,
            module: 'stock',
            action: 'STORE_RECEIVED_FROM_PRODUCTION',
            summary: `${mov.movementCode}: Store checked in ${qty} kg of ${srcBatch.product.name} into ${destRoom.name}.`,
            oldValue: 'Pending Store check-in',
            newValue: `Completed (${destRoom.name})`,
          });

          return { movement: updated, batch: storedBatch };
        }

        throw new AppError(400, 'UNSUPPORTED_MOVEMENT_RECEIPT', 'This movement type does not require manual receipt.');
      });

      res.json(outcome);
    } catch (err) {
      next(err);
    }
  }
);

storeRouter.post(
  '/movements/:id/reject',
  requireRoles(Role.STORE, Role.PRODUCTION, Role.ADMIN, Role.OPS),
  validateBody(rejectMovementSchema),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;
      const { rejectionReason } = req.body as z.infer<typeof rejectMovementSchema>;

      const updated = await prisma.$transaction(async (tx) => {
        const mov = await tx.storeMovement.findUniqueOrThrow({ where: { id } });
        if (mov.status !== DocumentStatus.PENDING) {
          throw new AppError(409, 'MOVEMENT_NOT_PENDING', 'Only Pending movements can be rejected.');
        }

        const senderRole =
          mov.movementType === StoreMovementType.STORE_TO_PRODUCTION ? Role.STORE : Role.PRODUCTION;

        if (mov.movementType === StoreMovementType.STORE_TO_PRODUCTION && !hasCapability(actor.role, 'canManageProduction')) {
          throw new AppError(403, 'FORBIDDEN', 'Only Production or Management can reject Store issues.');
        }
        if (mov.movementType === StoreMovementType.PRODUCTION_TO_STORE && !hasCapability(actor.role, 'canManageStore')) {
          throw new AppError(403, 'FORBIDDEN', 'Only Store or Management can reject Production returns.');
        }

        if (mov.batchId) {
          await lockBatchesForUpdate(tx, { batchId: mov.batchId });
          const srcBatch = await tx.stockBatch.findUniqueOrThrow({ where: { id: mov.batchId } });
          const qty = Number(mov.quantityKg);
          await tx.stockBatch.update({
            where: { id: srcBatch.id },
            data: {
              reservedKg: Math.max(0, Number((Number(srcBatch.reservedKg) - qty).toFixed(3))),
            },
          });
        }

        const saved = await tx.storeMovement.update({
          where: { id: mov.id },
          data: {
            status: DocumentStatus.REJECTED,
            rejectionReason: rejectionReason.trim(),
            receivedById: actor.sub,
            receivedByName: actor.name,
            receivedAt: new Date(),
          },
        });

        await createRoleNotification(tx, {
          targetRole: senderRole,
          title: `Movement ${mov.movementCode} Rejected`,
          message: `Returned by ${actor.name}: ${rejectionReason.trim()}. Stock allocation released.`,
          module: senderRole === Role.STORE ? 'stock' : 'processing',
          referenceType: 'movement',
          referenceId: saved.id,
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: senderRole === Role.STORE ? 'processing' : 'stock',
          action: 'MOVEMENT_REJECTED',
          summary: `${actor.name} rejected ${mov.movementCode}: ${rejectionReason.trim()}.`,
          oldValue: DocumentStatus.PENDING,
          newValue: `REJECTED (${rejectionReason.trim()})`,
        });

        return saved;
      });

      res.json({ movement: updated });
    } catch (err) {
      next(err);
    }
  }
);

storeRouter.post('/notifications/:id/read', async (req, res, next) => {
  try {
    const id = String(req.params.id);
    const actor = req.user!;
    const existing = await prisma.roleNotification.findUniqueOrThrow({ where: { id } });
    if (actor.role !== Role.ADMIN && existing.targetRole !== actor.role) {
      throw new AppError(403, 'FORBIDDEN', 'Cannot mark another role’s notification as read.');
    }
    const updated = await prisma.roleNotification.update({
      where: { id },
      data: { isRead: true, readAt: new Date() },
    });
    res.json({ notification: updated });
  } catch (err) {
    next(err);
  }
});

storeRouter.post('/notifications/read-all', async (req, res, next) => {
  try {
    const actor = req.user!;
    await prisma.roleNotification.updateMany({
      where: actor.role === Role.ADMIN ? { isRead: false } : { targetRole: actor.role, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

