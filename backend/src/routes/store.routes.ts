import {
  DocumentStatus,
  LedgerEntryType,
  NotificationCategory,
  OrderStatus,
  ProductionRequestStatus,
  ProductionReturnReason,
  RequisitionWorkflowStatus,
  ReturnInspectionOutcome,
  Role,
  StoreMovementType,
  WastageStatus,
} from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { writeAuditLog } from '../lib/audit.js';
import { GL_CODES, postDoubleEntry } from '../lib/accounting.js';
import { assertPeriodOpen } from '../lib/financialPeriods.js';
import { createRoleNotification, fetchNotificationsForActor } from '../lib/notifications.js';
import { prisma } from '../lib/prisma.js';
import {
  REQ_STATUS_PLAIN_LABELS,
  resolveRequisitionWorkflowStatus,
  toLegacyRequisitionStatus,
} from '../lib/purchasingWorkflow.js';
import { hasCapability } from '../lib/rbac.js';
import { getNairobiDateKey } from '../lib/sessions.js';
import {
  lockBatchesForUpdate,
  lockRowForUpdate,
  nextMovementCode,
  nextProductionBatchCode,
  nextProductionRequestCode,
  nextRequisitionNumber,
  nextWastageCode,
} from '../lib/sequences.js';
import {
  assertDispatchableStoreBatch,
  assertNotSelfReceipt,
  assertProductionRequestTransition,
  computeSafeBatchDeduction,
  isStoreColdRoom,
  notifyStoreIfLowStock,
  PRODUCTION_RETURN_REASON_LABELS,
} from '../lib/stockDistributionWorkflow.js';
import { requireAuth, requireCapability, requireRoles } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { validateBody } from '../middleware/validate.js';

export const storeRouter = Router();

storeRouter.use(requireAuth);

const requisitionItemInputSchema = z
  .object({
    productId: z.string().min(1),
    requestedKg: z.number().min(0),
    requestedPieces: z.number().int().min(0).default(0),
    purpose: z.string().max(200).optional(),
  })
  .refine((i) => i.requestedKg > 0 || i.requestedPieces > 0, {
    message: 'Enter weight (kg) or pieces greater than 0 for each item.',
  });

const createRequisitionSchema = z.object({
  title: z.string().min(3).max(160),
  targetBranchId: z.string().min(1),
  notes: z.string().max(400).optional(),
  submitNow: z.boolean().default(true),
  items: z.array(requisitionItemInputSchema).min(1),
});

const addRequisitionItemsSchema = z.object({
  title: z.string().min(3).max(160).optional(),
  notes: z.string().max(400).optional(),
  items: z.array(requisitionItemInputSchema).min(1),
});

const requisitionDecisionSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED', 'SENT_BACK']),
  rejectionReason: z.string().max(400).optional(),
  comment: z.string().max(400).optional(),
});

const submitRequisitionPatchSchema = z
  .object({
    title: z.string().min(3).max(160).optional(),
    notes: z.string().max(400).optional(),
    items: z.array(requisitionItemInputSchema).min(1).optional(),
  })
  .optional();

const shiftHandoverSchema = z.object({
  doneItems: z.array(z.string().trim().min(1).max(200)).max(30),
  unfinishedItems: z.array(z.string().trim().min(1).max(200)).max(30),
  carryToTomorrow: z.array(z.string().trim().min(1).max(200)).max(30).default([]),
  unfinishedReason: z.string().trim().max(500).optional(),
  notes: z.string().trim().max(500).optional(),
});

const issueToProductionSchema = z.object({
  batchId: z.string().min(1),
  quantityKg: z.number().positive(),
  pieces: z.number().int().min(0).default(0),
  productionRequestId: z.string().min(1).optional(),
  notes: z.string().max(400).optional(),
});

const dispatchToButcherySchema = z.object({
  batchId: z.string().min(1),
  targetBranchId: z.string().min(1),
  toColdRoomId: z.string().min(1).optional(),
  quantityKg: z.number().positive(),
  pieces: z.number().int().min(0).default(0),
  notes: z.string().max(400).optional(),
});

const dispatchToOrderSchema = z.object({
  batchId: z.string().min(1),
  targetOrderId: z.string().min(1),
  quantityKg: z.number().positive(),
  pieces: z.number().int().min(0).default(0),
  notes: z.string().max(400).optional(),
});

const personalUseSchema = z
  .object({
    batchId: z.string().min(1),
    quantityKg: z.number().min(0),
    pieces: z.number().int().min(0).default(0),
    recipientName: z.string().trim().min(2, 'Enter who took the meat.').max(120),
    reason: z.string().trim().min(3, 'Enter a reason for personal use.').max(400),
    notes: z.string().trim().max(400).optional(),
  })
  .refine((v) => v.quantityKg > 0 || v.pieces > 0, {
    message: 'Enter weight (kg) or pieces above 0.',
  });

const fromButcherySchema = z
  .object({
    batchId: z.string().min(1),
    destination: z.enum(['STORE', 'PRODUCTION']),
    quantityKg: z.number().min(0),
    pieces: z.number().int().min(0).default(0),
    toColdRoomId: z.string().min(1).optional(),
    targetOrderId: z.string().min(1).optional(),
    purposeCategory: z
      .enum(['COLD_ROOM_STORAGE', 'CLIENT_ORDER_FULFILLMENT', 'PROCESSING'])
      .optional(),
    notes: z.string().trim().max(400).optional(),
  })
  .refine((v) => v.quantityKg > 0 || v.pieces > 0, {
    message: 'Enter weight (kg) or pieces above 0.',
  });

const releaseButcheryToOrderSchema = z.object({
  targetOrderId: z.string().min(1).optional(),
  notes: z.string().trim().max(400).optional(),
});

const createProductionRequestSchema = z.object({
  productId: z.string().min(1),
  requestedKg: z.number().positive().max(25_000),
  purpose: z.string().trim().min(3, 'Enter the purpose for this meat request.').max(250),
  neededBy: z.string().min(1, 'Select when Production needs this meat.'),
  notes: z.string().trim().max(400).optional(),
});

const resubmitProductionRequestSchema = z.object({
  requestedKg: z.number().positive().max(25_000).optional(),
  purpose: z.string().trim().min(3).max(250).optional(),
  neededBy: z.string().min(1).optional(),
  notes: z.string().trim().max(400).optional(),
});

const decideProductionRequestSchema = z.object({
  decision: z.enum(['APPROVE', 'PARTIAL_APPROVE', 'SEND_BACK', 'REJECT']),
  approvedKg: z.number().positive().max(25_000).optional(),
  reason: z.string().trim().max(400).optional(),
  comment: z.string().trim().max(400).optional(),
});

const receiveMovementSchema = z.object({
  toColdRoomId: z.string().min(1).optional(),
  notes: z.string().max(300).optional(),
  receiverName: z.string().trim().max(120).optional(),
  receiverPhone: z.string().trim().max(40).optional(),
  inspectionOutcome: z.nativeEnum(ReturnInspectionOutcome).optional(),
  usableKg: z.number().min(0).optional(),
  lossKg: z.number().min(0).optional(),
  inspectionNotes: z.string().trim().max(400).optional(),
});

const rejectMovementSchema = z.object({
  rejectionReason: z.string().trim().min(3, 'Rejection reason is required (min 3 characters).').max(400),
});

const sendFromProductionSchema = z
  .object({
    batchId: z.string().min(1),
    quantityKg: z.number().positive(),
    pieces: z.number().int().min(0).default(0),
    destination: z.enum(['STORE', 'BUTCHERY', 'ORDER']),
    toColdRoomId: z.string().min(1).optional(),
    targetBranchId: z.string().min(1).optional(),
    targetOrderId: z.string().min(1).optional(),
    returnReason: z.nativeEnum(ProductionReturnReason).optional(),
    notes: z.string().max(400).optional(),
  })
  .superRefine((val, ctx) => {
    const isUnusableReturn =
      val.returnReason === ProductionReturnReason.DAMAGED ||
      val.returnReason === ProductionReturnReason.SPOILED;
    if (val.destination === 'STORE' && !val.toColdRoomId && !isUnusableReturn) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Select the destination Store cold room (or mark the meat as Damaged / Spoiled).',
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
        fetchNotificationsForActor(
          prisma,
          { id: actor.sub, role: actor.role, name: actor.name, branchId: actor.branchId },
          { take: 60 }
        ).then((r) => r.notifications),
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
  requireRoles(Role.STORE),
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
            requestedPieces: line.requestedPieces ?? 0,
            currentStockKg: Number(freeKg.toFixed(3)),
            purpose: line.purpose?.trim(),
          });
        }

        const workflowStatus = input.submitNow
          ? RequisitionWorkflowStatus.PENDING_PROCUREMENT
          : RequisitionWorkflowStatus.DRAFT;
        const status = toLegacyRequisitionStatus(workflowStatus);
        const created = await tx.stockRequisition.create({
          data: {
            reqNumber,
            status,
            workflowStatus,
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
            title: `New Store Request ${reqNumber}`,
            message: `${actor.name} (Store) asked to buy stock: "${input.title.trim()}" (${itemRows.length} item(s)). Open Buying & Suppliers to review.`,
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
          summary: `${reqNumber} (${input.title.trim()}) ${input.submitNow ? 'sent to Procurement for Step 2 review' : 'saved as Draft'}.`,
          oldValue: 'NONE',
          newValue: workflowStatus,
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
  requireRoles(Role.STORE),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;
      const rawBody = req.body && Object.keys(req.body as object).length > 0 ? req.body : undefined;
      const patch = rawBody ? submitRequisitionPatchSchema.parse(rawBody) : undefined;

      const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.stockRequisition.findUniqueOrThrow({
          where: { id },
          include: { items: true },
        });
        const currentWf = resolveRequisitionWorkflowStatus(existing);
        if (currentWf === RequisitionWorkflowStatus.REJECTED) {
          throw new AppError(
            409,
            'REQUISITION_REJECTED_CLOSED',
            `Request ${existing.reqNumber} was rejected and is permanently closed. Create a new Store Request if you still need this stock.`
          );
        }
        if (
          currentWf !== RequisitionWorkflowStatus.DRAFT &&
          currentWf !== RequisitionWorkflowStatus.SENT_BACK_TO_STORE
        ) {
          throw new AppError(
            409,
            'REQUISITION_NOT_SUBMITTABLE',
            `Request ${existing.reqNumber} cannot be submitted right now (${REQ_STATUS_PLAIN_LABELS[currentWf]}). Only drafts or sent-back requests can be sent to Procurement.`
          );
        }

        if (patch?.items && patch.items.length > 0 && typeof tx.stockRequisitionItem?.deleteMany === 'function') {
          await tx.stockRequisitionItem.deleteMany({ where: { requisitionId: id } });
          for (const line of patch.items) {
            await tx.product.findUniqueOrThrow({ where: { id: line.productId } });
            const storeBatches = await tx.stockBatch.findMany({
              where: { productId: line.productId, locationStage: 'STORE', remainingKg: { gt: 0 } },
            });
            const freeKg = storeBatches.reduce(
              (s, b) => s + Math.max(0, Number(b.remainingKg) - Number(b.reservedKg)),
              0
            );
            await tx.stockRequisitionItem.create({
              data: {
                requisitionId: id,
                productId: line.productId,
                requestedKg: line.requestedKg,
                requestedPieces: line.requestedPieces ?? 0,
                currentStockKg: Number(freeKg.toFixed(3)),
                purpose: line.purpose?.trim(),
              },
            });
          }
        }

        const nextWf = RequisitionWorkflowStatus.PENDING_PROCUREMENT;
        const saved = await tx.stockRequisition.update({
          where: { id },
          data: {
            ...(patch?.title ? { title: patch.title.trim() } : {}),
            ...(patch?.notes !== undefined ? { notes: patch.notes.trim() || null } : {}),
            workflowStatus: nextWf,
            status: toLegacyRequisitionStatus(nextWf),
            rejectionReason: null,
            submittedAt: new Date(),
          },
          include: { items: true },
        });

        await createRoleNotification(tx, {
          targetRole: Role.PROCUREMENT,
          title: `Store Request ${saved.reqNumber} Waiting for Review`,
          message: `${actor.name} (Store) sent ${saved.reqNumber} (${saved.title}) to Procurement. Open Buying & Suppliers to review.`,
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
          summary: `Submitted ${saved.reqNumber} to Procurement for Step 2 review.`,
          oldValue: currentWf,
          newValue: nextWf,
        });

        return saved;
      });

      res.json({ requisition: updated });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * Append extra items into an open Store Requisition (DRAFT, PENDING_PROCUREMENT, or SENT_BACK_TO_STORE)
 * so Store keeps multiple additions inside 1 combined Requisition sheet.
 */
storeRouter.post(
  '/requisitions/:id/add-items',
  requireRoles(Role.STORE),
  validateBody(addRequisitionItemsSchema),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;
      const input = req.body as z.infer<typeof addRequisitionItemsSchema>;

      const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.stockRequisition.findUniqueOrThrow({
          where: { id },
          include: { items: true },
        });
        const currentWf = resolveRequisitionWorkflowStatus(existing);
        if (
          currentWf !== RequisitionWorkflowStatus.DRAFT &&
          currentWf !== RequisitionWorkflowStatus.PENDING_PROCUREMENT &&
          currentWf !== RequisitionWorkflowStatus.SENT_BACK_TO_STORE
        ) {
          throw new AppError(
            409,
            'REQUISITION_LOCKED_BY_LPO',
            `Store Request ${existing.reqNumber} is already ${currentWf}. Create a new Store Request instead (Procurement can combine approved requests into 1 LPO).`
          );
        }

        const existingByProd = new Map(existing.items.map((it) => [it.productId, it]));
        for (const line of input.items) {
          await tx.product.findUniqueOrThrow({ where: { id: line.productId } });
          const storeBatches = await tx.stockBatch.findMany({
            where: { productId: line.productId, locationStage: 'STORE', remainingKg: { gt: 0 } },
          });
          const freeKg = storeBatches.reduce(
            (s, b) => s + Math.max(0, Number(b.remainingKg) - Number(b.reservedKg)),
            0
          );

          const prevItem = existingByProd.get(line.productId);
          if (prevItem) {
            await tx.stockRequisitionItem.update({
              where: { id: prevItem.id },
              data: {
                requestedKg: Number((Number(prevItem.requestedKg) + line.requestedKg).toFixed(3)),
                requestedPieces:
                  Number((prevItem as { requestedPieces?: number }).requestedPieces ?? 0) +
                  Number(line.requestedPieces ?? 0),
                currentStockKg: Number(freeKg.toFixed(3)),
                ...(line.purpose?.trim() ? { purpose: line.purpose.trim() } : {}),
              },
            });
          } else {
            const createdLine = await tx.stockRequisitionItem.create({
              data: {
                requisitionId: id,
                productId: line.productId,
                requestedKg: line.requestedKg,
                requestedPieces: line.requestedPieces ?? 0,
                currentStockKg: Number(freeKg.toFixed(3)),
                purpose: line.purpose?.trim(),
              },
            });
            existingByProd.set(line.productId, createdLine);
          }
        }

        const saved = await tx.stockRequisition.update({
          where: { id },
          data: {
            ...(input.title ? { title: input.title.trim() } : {}),
            ...(input.notes !== undefined ? { notes: input.notes.trim() || null } : {}),
          },
          include: { items: true },
        });

        await createRoleNotification(tx, {
          targetRole: Role.PROCUREMENT,
          title: `Items Added to Store Request ${saved.reqNumber}`,
          message: `${actor.name} (Store) added ${input.items.length} item line(s) into ${saved.reqNumber} (${saved.items.length} total items in 1 sheet).`,
          module: 'purchases',
          referenceType: 'requisition',
          referenceId: saved.id,
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'stock',
          action: 'REQUISITION_ITEMS_ADDED',
          summary: `${actor.name} added ${input.items.length} item(s) to ${saved.reqNumber} (${saved.items.length} lines total).`,
          oldValue: `${existing.items.length} item(s)`,
          newValue: `${saved.items.length} item(s)`,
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
  requireRoles(Role.PROCUREMENT),
  validateBody(requisitionDecisionSchema),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;
      const { decision, rejectionReason, comment } = req.body as z.infer<
        typeof requisitionDecisionSchema
      >;

      if (
        (decision === 'REJECTED' || decision === 'SENT_BACK') &&
        (!rejectionReason || rejectionReason.trim().length < 3)
      ) {
        throw new AppError(
          400,
          'REJECTION_REASON_REQUIRED',
          'Please write a clear reason so Store knows why or what to fix.'
        );
      }

      const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.stockRequisition.findUniqueOrThrow({
          where: { id },
          include: { items: true },
        });
        const currentWf = resolveRequisitionWorkflowStatus(existing);
        if (currentWf !== RequisitionWorkflowStatus.PENDING_PROCUREMENT) {
          throw new AppError(
            409,
            'REQUISITION_ALREADY_DECIDED',
            `Request ${existing.reqNumber} cannot be decided right now (${REQ_STATUS_PLAIN_LABELS[currentWf]}).`
          );
        }
        if (existing.requestedById && existing.requestedById === actor.sub) {
          throw new AppError(
            403,
            'SELF_APPROVAL_FORBIDDEN',
            `You cannot approve or reject Request ${existing.reqNumber} because you created it.`
          );
        }

        const nextWf =
          decision === 'APPROVED'
            ? RequisitionWorkflowStatus.APPROVED_FOR_LPO
            : decision === 'SENT_BACK'
              ? RequisitionWorkflowStatus.SENT_BACK_TO_STORE
              : RequisitionWorkflowStatus.REJECTED;
        const cleanReason = decision === 'APPROVED' ? null : rejectionReason!.trim();
        const cleanComment = comment?.trim() || null;

        const saved = await tx.stockRequisition.update({
          where: { id },
          data: {
            workflowStatus: nextWf,
            status: toLegacyRequisitionStatus(nextWf),
            rejectionReason: cleanReason,
            reviewComment: cleanComment ?? cleanReason,
            reviewedById: actor.sub,
            reviewedByName: actor.name,
            reviewedAt: new Date(),
          },
          include: { items: true },
        });

        await createRoleNotification(tx, {
          targetRole: Role.STORE,
          title:
            decision === 'APPROVED'
              ? `Request ${saved.reqNumber} Approved by Procurement`
              : decision === 'SENT_BACK'
                ? `Fix & Send Again: Request ${saved.reqNumber}`
                : `Request ${saved.reqNumber} Rejected (Closed)`,
          message:
            decision === 'APPROVED'
              ? `${actor.name} (Procurement) approved ${saved.reqNumber}${cleanComment ? ` ("${cleanComment}")` : ''}. Next: Procurement makes the LPO and sends it through Finance, Manager, and Director approval.`
              : decision === 'SENT_BACK'
                ? `${actor.name} (Procurement) sent back ${saved.reqNumber} to fix: "${cleanReason}". Open Store & Stock to fix and send again.`
                : `${actor.name} (Procurement) rejected and closed ${saved.reqNumber}: "${cleanReason}".`,
          module: 'stock',
          referenceType: 'requisition',
          referenceId: saved.id,
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'purchases',
          action:
            decision === 'APPROVED'
              ? 'REQUISITION_APPROVED'
              : decision === 'SENT_BACK'
                ? 'REQUISITION_SENT_BACK'
                : 'REQUISITION_REJECTED',
          summary: `${actor.name} (Procurement) ${decision.toLowerCase()} ${saved.reqNumber}${cleanReason ? `: ${cleanReason}` : cleanComment ? `: ${cleanComment}` : ''}.`,
          oldValue: currentWf,
          newValue: nextWf,
        });

        return saved;
      });

      res.json({ requisition: updated });
    } catch (err) {
      next(err);
    }
  }
);

// ==================== B1 & B2: PRODUCTION STOCK REQUESTS TO STORE ====================

storeRouter.get(
  '/production-requests',
  requireRoles(Role.ADMIN, Role.OPS, Role.STORE, Role.PRODUCTION, Role.FINANCE),
  async (_req, res, next) => {
    try {
      const requests = await prisma.productionStockRequest.findMany({
        orderBy: { createdAt: 'desc' },
        include: {
          product: { select: { id: true, sku: true, name: true, unit: true, category: true } },
        },
        take: 100,
      });
      res.json({ requests });
    } catch (err) {
      next(err);
    }
  }
);

storeRouter.post(
  '/production-requests',
  requireCapability('canManageProduction'),
  validateBody(createProductionRequestSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const input = req.body as z.infer<typeof createProductionRequestSchema>;
      const neededByDate = new Date(input.neededBy);
      if (Number.isNaN(neededByDate.getTime())) {
        throw new AppError(400, 'INVALID_NEEDED_BY', 'Please pick a valid needed-by date and time.');
      }

      const created = await prisma.$transaction(async (tx) => {
        const product = await tx.product.findUniqueOrThrow({ where: { id: input.productId } });
        const requestCode = await nextProductionRequestCode(tx);

        const record = await tx.productionStockRequest.create({
          data: {
            requestCode,
            status: ProductionRequestStatus.PENDING_STORE_REVIEW,
            productId: product.id,
            requestedKg: input.requestedKg,
            issuedKg: 0,
            purpose: input.purpose.trim(),
            neededBy: neededByDate,
            notes: input.notes?.trim() || null,
            requestedById: actor.sub,
            requestedByName: actor.name,
            submittedAt: new Date(),
          },
          include: {
            product: { select: { id: true, sku: true, name: true, unit: true, category: true } },
          },
        });

        await createRoleNotification(tx, {
          targetRole: Role.STORE,
          title: `Production Needs Meat (${requestCode})`,
          message: `${actor.name} requested ${input.requestedKg} kg of ${product.name} for "${input.purpose.trim()}". Review and approve or issue from Store.`,
          module: 'stock',
          referenceType: 'production_request',
          referenceId: record.id,
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'processing',
          action: 'PRODUCTION_REQUEST_CREATED',
          summary: `${requestCode}: Production requested ${input.requestedKg} kg of ${product.name} from Store (${input.purpose.trim()}).`,
          oldValue: 'New',
          newValue: `PENDING_STORE_REVIEW (${input.requestedKg} kg)`,
        });

        return record;
      });

      res.status(201).json({ request: created });
    } catch (err) {
      next(err);
    }
  }
);

storeRouter.patch(
  '/production-requests/:id/resubmit',
  requireCapability('canManageProduction'),
  validateBody(resubmitProductionRequestSchema),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;
      const input = req.body as z.infer<typeof resubmitProductionRequestSchema>;

      const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.productionStockRequest.findUniqueOrThrow({
          where: { id },
          include: { product: true },
        });
        assertProductionRequestTransition(
          existing.status,
          ProductionRequestStatus.PENDING_STORE_REVIEW,
          existing.requestCode
        );

        const nextNeededBy = input.neededBy ? new Date(input.neededBy) : existing.neededBy;
        if (Number.isNaN(nextNeededBy.getTime())) {
          throw new AppError(400, 'INVALID_NEEDED_BY', 'Please pick a valid needed-by date and time.');
        }

        const saved = await tx.productionStockRequest.update({
          where: { id },
          data: {
            status: ProductionRequestStatus.PENDING_STORE_REVIEW,
            requestedKg: input.requestedKg ?? existing.requestedKg,
            purpose: input.purpose?.trim() ?? existing.purpose,
            neededBy: nextNeededBy,
            notes: input.notes !== undefined ? input.notes.trim() || null : existing.notes,
            rejectionReason: null,
            reviewComment: null,
            submittedAt: new Date(),
          },
          include: {
            product: { select: { id: true, sku: true, name: true, unit: true, category: true } },
          },
        });

        await createRoleNotification(tx, {
          targetRole: Role.STORE,
          title: `Production Re-Sent Request ${existing.requestCode}`,
          message: `${actor.name} updated and re-sent ${existing.requestCode} (${Number(saved.requestedKg)} kg of ${existing.product.name}).`,
          module: 'stock',
          referenceType: 'production_request',
          referenceId: saved.id,
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'processing',
          action: 'PRODUCTION_REQUEST_RESUBMITTED',
          summary: `${existing.requestCode}: Production updated and re-sent request (${Number(saved.requestedKg)} kg of ${existing.product.name}) to Store.`,
          oldValue: existing.status,
          newValue: ProductionRequestStatus.PENDING_STORE_REVIEW,
        });

        return saved;
      });

      res.json({ request: updated });
    } catch (err) {
      next(err);
    }
  }
);

storeRouter.post(
  '/production-requests/:id/decision',
  requireCapability('canManageStore'),
  validateBody(decideProductionRequestSchema),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;
      const input = req.body as z.infer<typeof decideProductionRequestSchema>;

      const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.productionStockRequest.findUniqueOrThrow({
          where: { id },
          include: { product: true },
        });
        if (existing.requestedById === actor.sub) {
          throw new AppError(
            403,
            'SELF_REVIEW_FORBIDDEN',
            `You raised ${existing.requestCode} yourself. Store staff must review it.`
          );
        }

        const requestedKg = Number(existing.requestedKg);
        const reasonClean = input.reason?.trim() || '';
        const commentClean = input.comment?.trim() || '';

        if (
          (input.decision === 'SEND_BACK' || input.decision === 'REJECT') &&
          reasonClean.length < 3
        ) {
          throw new AppError(
            400,
            'REASON_REQUIRED',
            'Please write a clear reason (at least 3 characters) when sending back or rejecting a request.'
          );
        }

        let targetStatus: ProductionRequestStatus;
        let approvedKg: number | null = existing.approvedKg != null ? Number(existing.approvedKg) : null;

        if (input.decision === 'SEND_BACK') {
          targetStatus = ProductionRequestStatus.SENT_BACK_TO_PRODUCTION;
        } else if (input.decision === 'REJECT') {
          targetStatus = ProductionRequestStatus.REJECTED;
        } else {
          // Live Store free stock check (supports single Gilgil Main Cold Room OR central plant rooms)
          const storeBatches = await tx.stockBatch.findMany({
            where: {
              productId: existing.productId,
              locationStage: 'STORE',
              remainingKg: { gt: 0 },
            },
            select: {
              remainingKg: true,
              reservedKg: true,
              coldRoom: { select: { isStoreHub: true, branch: { select: { isCentralPlant: true } } } },
            },
          });
          const freeStoreKg = storeBatches
            .filter((b) =>
              isStoreColdRoom(
                (b as {
                  coldRoom?: {
                    isStoreHub?: boolean | null;
                    branch?: { isCentralPlant?: boolean | null } | null;
                  } | null;
                }).coldRoom
              )
            )
            .reduce(
              (sum, b) => sum + Math.max(0, Number(b.remainingKg) - Number(b.reservedKg)),
              0
            );

          if (input.decision === 'APPROVE') {
            approvedKg = requestedKg;
            if (freeStoreKg + 0.001 < approvedKg) {
              throw new AppError(
                409,
                'INSUFFICIENT_STORE_STOCK',
                `Store only has ${freeStoreKg.toFixed(1)} kg of ${existing.product.name} free right now (requested ${requestedKg.toFixed(1)} kg). Use "Partly Fulfil" for ${freeStoreKg.toFixed(1)} kg or less, or send back.`
              );
            }
            targetStatus = ProductionRequestStatus.APPROVED;
          } else {
            // PARTIAL_APPROVE
            if (!input.approvedKg || input.approvedKg <= 0 || input.approvedKg >= requestedKg) {
              throw new AppError(
                400,
                'INVALID_PARTIAL_KG',
                `Enter a partial quantity greater than 0 and less than ${requestedKg.toFixed(1)} kg.`
              );
            }
            if (freeStoreKg + 0.001 < input.approvedKg) {
              throw new AppError(
                409,
                'INSUFFICIENT_STORE_STOCK',
                `Store only has ${freeStoreKg.toFixed(1)} kg of ${existing.product.name} free. Enter ${freeStoreKg.toFixed(1)} kg or less.`
              );
            }
            approvedKg = Number(input.approvedKg.toFixed(3));
            targetStatus = ProductionRequestStatus.PARTIALLY_FULFILLED;
          }
        }

        assertProductionRequestTransition(existing.status, targetStatus, existing.requestCode);

        const saved = await tx.productionStockRequest.update({
          where: { id },
          data: {
            status: targetStatus,
            approvedKg: approvedKg !== null ? approvedKg : existing.approvedKg,
            rejectionReason:
              input.decision === 'SEND_BACK' || input.decision === 'REJECT' ? reasonClean : null,
            reviewComment: commentClean || reasonClean || null,
            reviewedById: actor.sub,
            reviewedByName: actor.name,
            reviewedAt: new Date(),
          },
          include: {
            product: { select: { id: true, sku: true, name: true, unit: true, category: true } },
          },
        });

        const notifTitle =
          input.decision === 'APPROVE'
            ? `Store Approved ${existing.requestCode}`
            : input.decision === 'PARTIAL_APPROVE'
              ? `Store Partially Approved ${existing.requestCode} (${approvedKg} kg)`
              : input.decision === 'SEND_BACK'
                ? `Store Sent Back ${existing.requestCode}`
                : `Store Rejected ${existing.requestCode}`;

        const notifMessage =
          input.decision === 'APPROVE'
            ? `${actor.name} approved ${approvedKg} kg of ${existing.product.name}. Wait for Store to issue the meat so you can confirm receipt.`
            : input.decision === 'PARTIAL_APPROVE'
              ? `${actor.name} approved ${approvedKg} kg out of ${requestedKg} kg (${existing.product.name}).${commentClean ? ` Note: ${commentClean}` : ''}`
              : `${actor.name}: ${reasonClean}`;

        await createRoleNotification(tx, {
          targetRole: Role.PRODUCTION,
          title: notifTitle,
          message: notifMessage,
          module: 'processing',
          referenceType: 'production_request',
          referenceId: saved.id,
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'stock',
          action: `PRODUCTION_REQUEST_${input.decision}`,
          summary: `${existing.requestCode}: Store decided ${input.decision} (${approvedKg ?? requestedKg} kg of ${existing.product.name}).${reasonClean || commentClean ? ` Note: ${reasonClean || commentClean}` : ''}`,
          oldValue: existing.status,
          newValue: `${targetStatus}${approvedKg ? ` (${approvedKg} kg)` : ''}`,
        });

        return saved;
      });

      res.json({ request: updated });
    } catch (err) {
      next(err);
    }
  }
);

// ==================== A1, A2, A3 & B3: STORE OUTBOUND DISPATCHES ====================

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
          include: { product: true, coldRoom: { include: { branch: true } } },
        });
        assertDispatchableStoreBatch(batch);

        const { nextRemainingKg, nextRemainingPieces } = computeSafeBatchDeduction(
          batch,
          input.quantityKg,
          input.pieces ?? 0,
          'Store'
        );

        let linkedRequestCode: string | null = null;
        if (input.productionRequestId) {
          const prodReq = await tx.productionStockRequest.findUniqueOrThrow({
            where: { id: input.productionRequestId },
          });
          if (
            prodReq.status !== ProductionRequestStatus.APPROVED &&
            prodReq.status !== ProductionRequestStatus.PARTIALLY_FULFILLED
          ) {
            throw new AppError(
              409,
              'REQUEST_NOT_APPROVED',
              `No skipping steps: Request ${prodReq.requestCode} must be approved by Store before issuing stock.`
            );
          }
          if (prodReq.productId !== batch.productId) {
            throw new AppError(
              409,
              'PRODUCT_MISMATCH',
              `Selected batch (${batch.product.name}) does not match the item requested on ${prodReq.requestCode}.`
            );
          }
          const approvedCap = Number(prodReq.approvedKg ?? prodReq.requestedKg);
          const remainingToIssue = Number((approvedCap - Number(prodReq.issuedKg)).toFixed(3));
          if (input.quantityKg > remainingToIssue + 0.001) {
            throw new AppError(
              409,
              'EXCEEDS_APPROVED_REQUEST',
              `Only ${remainingToIssue.toFixed(1)} kg remains to issue on ${prodReq.requestCode} (approved ${approvedCap.toFixed(1)} kg).`
            );
          }
          const nextIssued = Number((Number(prodReq.issuedKg) + input.quantityKg).toFixed(3));
          const nextReqStatus =
            nextIssued >= approvedCap - 0.001
              ? ProductionRequestStatus.FULFILLED
              : ProductionRequestStatus.PARTIALLY_FULFILLED;
          await tx.productionStockRequest.update({
            where: { id: prodReq.id },
            data: {
              issuedKg: nextIssued,
              status: nextReqStatus,
            },
          });
          linkedRequestCode = prodReq.requestCode;
        }

        // Reduce Store stock immediately on dispatch; Production stock only increases on confirmed receipt
        await tx.stockBatch.update({
          where: { id: batch.id },
          data: {
            remainingKg: nextRemainingKg,
            remainingPieces: nextRemainingPieces,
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
            productionRequestId: input.productionRequestId ?? null,
            deductedOnDispatch: true,
            quantityKg: input.quantityKg,
            pieces: input.pieces ?? 0,
            unitCostPerKg: batch.unitCostPerKg,
            notes:
              input.notes?.trim() ||
              `Issued from ${batch.coldRoom.name} (${batch.batchCode})${linkedRequestCode ? ` for ${linkedRequestCode}` : ''}`,
            createdById: actor.sub,
            createdByName: actor.name,
          },
        });

        await createRoleNotification(tx, {
          targetRole: Role.PRODUCTION,
          title: `Supplies Issued From Store (${movementCode})`,
          message: `${actor.name} issued ${input.quantityKg} kg${(input.pieces ?? 0) > 0 ? ` (${input.pieces} pcs)` : ''} of ${batch.product.name} (${batch.batchCode})${linkedRequestCode ? ` for ${linkedRequestCode}` : ''}. Confirm receipt to add it to Production.`,
          module: 'processing',
          referenceType: 'movement',
          referenceId: created.id,
        });

        await notifyStoreIfLowStock(tx, batch.productId);

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'stock',
          action: 'STORE_ISSUED_TO_PRODUCTION',
          summary: `${movementCode}: dispatched ${input.quantityKg} kg of ${batch.product.name} (${batch.batchCode}) to Production${linkedRequestCode ? ` (${linkedRequestCode})` : ''}.`,
          oldValue: `Store remaining ${Number(batch.remainingKg).toFixed(1)} kg`,
          newValue: `In transit to Production (${(Number(batch.remainingKg) - input.quantityKg).toFixed(1)} kg left in Store)`,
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
  '/movements/dispatch-to-butchery',
  requireCapability('canManageStore'),
  validateBody(dispatchToButcherySchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const input = req.body as z.infer<typeof dispatchToButcherySchema>;

      const movement = await prisma.$transaction(async (tx) => {
        await lockBatchesForUpdate(tx, { batchId: input.batchId });
        const batch = await tx.stockBatch.findUniqueOrThrow({
          where: { id: input.batchId },
          include: { product: true, coldRoom: { include: { branch: true } } },
        });
        assertDispatchableStoreBatch(batch);

        const freeKg = Number(batch.remainingKg) - Number(batch.reservedKg);
        if (input.quantityKg > freeKg + 0.001) {
          throw new AppError(
            409,
            'INSUFFICIENT_FREE_STOCK',
            `Store only has ${freeKg.toFixed(1)} kg free in ${batch.batchCode}. You cannot send ${input.quantityKg} kg.`
          );
        }

        const branch = await tx.branch.findUniqueOrThrow({
          where: { id: input.targetBranchId },
          include: { butcheryConfig: { select: { retailStatus: true } } },
        });
        if (branch.isCentralPlant) {
          throw new AppError(
            400,
            'INVALID_BUTCHERY_DESTINATION',
            'Select an active retail Butchery (Gilgil Main Butchery), not the Central Plant.'
          );
        }
        if (
          branch.butcheryConfig &&
          branch.butcheryConfig.retailStatus !== 'ACTIVE'
        ) {
          throw new AppError(
            400,
            'BRANCH_NOT_ACTIVE',
            `${branch.name} is inactive. Stock transfers can only be dispatched to an active butchery.`
          );
        }

        let destRoom = input.toColdRoomId
          ? await tx.coldRoom.findFirst({ where: { id: input.toColdRoomId, branchId: branch.id, active: true } })
          : await tx.coldRoom.findFirst({ where: { branchId: branch.id, active: true }, orderBy: { createdAt: 'asc' } });
        if (!destRoom) {
          destRoom = await tx.coldRoom.create({
            data: {
              branchId: branch.id,
              name: `${branch.name} Cold Counter`,
              zoneType: 'DISPATCH_CHILLER',
              targetTempC: 2.0,
              currentTempC: 2.0,
              humidityPct: 82,
              capacityKg: 3000,
              status: 'optimal',
            },
          });
        }

        const { nextRemainingKg, nextRemainingPieces } = computeSafeBatchDeduction(
          batch,
          input.quantityKg,
          input.pieces ?? 0,
          'Store'
        );

        // Reduce Store stock immediately; Butchery stock only rises once Butchery confirms receipt!
        await tx.stockBatch.update({
          where: { id: batch.id },
          data: {
            remainingKg: nextRemainingKg,
            remainingPieces: nextRemainingPieces,
          },
        });

        const movementCode = await nextMovementCode(tx);
        const created = await tx.storeMovement.create({
          data: {
            movementCode,
            movementType: StoreMovementType.STORE_TO_BUTCHERY,
            status: DocumentStatus.PENDING,
            batchId: batch.id,
            productId: batch.productId,
            fromColdRoomId: batch.coldRoomId,
            toColdRoomId: destRoom.id,
            targetBranchId: branch.id,
            deductedOnDispatch: true,
            quantityKg: input.quantityKg,
            pieces: input.pieces ?? 0,
            unitCostPerKg: batch.unitCostPerKg,
            notes: input.notes?.trim() || `Dispatched from Store to ${branch.name}`,
            createdById: actor.sub,
            createdByName: actor.name,
          },
        });

        await createRoleNotification(tx, {
          targetRole: Role.BUTCHERY_SALESPERSON,
          title: `Meat Dispatched to ${branch.name} (${movementCode})`,
          message: `${actor.name} sent ${input.quantityKg} kg of ${batch.product.name}. Tap to inspect and confirm receipt so it enters counter stock.`,
          module: 'butchery_hub',
          referenceType: 'movement',
          referenceId: created.id,
        });

        await createRoleNotification(tx, {
          targetRole: Role.CASHIER,
          title: `Meat Dispatched to ${branch.name} (${movementCode})`,
          message: `${actor.name} sent ${input.quantityKg} kg of ${batch.product.name}. Confirm receipt on arrival.`,
          module: 'butchery_hub',
          referenceType: 'movement',
          referenceId: created.id,
        });

        await notifyStoreIfLowStock(tx, batch.productId);

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'stock',
          action: 'STORE_DISPATCHED_TO_BUTCHERY',
          summary: `${movementCode}: Store dispatched ${input.quantityKg} kg of ${batch.product.name} (${batch.batchCode}) to ${branch.name}. Waiting for Butchery confirmation.`,
          oldValue: `Store remaining ${Number(batch.remainingKg).toFixed(1)} kg`,
          newValue: `In transit to ${branch.code} (${(Number(batch.remainingKg) - input.quantityKg).toFixed(1)} kg left in Store)`,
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
  '/movements/dispatch-to-order',
  requireCapability('canManageStore'),
  validateBody(dispatchToOrderSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const input = req.body as z.infer<typeof dispatchToOrderSchema>;

      const movement = await prisma.$transaction(async (tx) => {
        await assertPeriodOpen(tx, new Date(), 'dispatch order stock');
        await lockBatchesForUpdate(tx, { batchId: input.batchId });
        const batch = await tx.stockBatch.findUniqueOrThrow({
          where: { id: input.batchId },
          include: { product: true, coldRoom: { include: { branch: true } } },
        });
        assertDispatchableStoreBatch(batch);

        const order = await tx.order.findUniqueOrThrow({
          where: { id: input.targetOrderId },
          include: { customer: true, items: true },
        });
        if (
          order.status === OrderStatus.DISPATCHED ||
          order.status === OrderStatus.DELIVERED ||
          order.status === OrderStatus.CANCELLED ||
          order.status === OrderStatus.PENDING_CREDIT_OVERRIDE
        ) {
          throw new AppError(
            409,
            'ORDER_NOT_DISPATCHABLE',
            `Order ${order.orderNumber} (${order.status}) cannot accept Store dispatches right now.`
          );
        }

        const matchingItem = order.items.find((it) => it.productId === batch.productId);
        if (!matchingItem) {
          throw new AppError(
            409,
            'ORDER_ITEM_MISMATCH',
            `${batch.product.name} is not listed on Order ${order.orderNumber}. Pick a batch that matches this customer's order.`
          );
        }

        const priorMovementsForOrder =
          typeof tx.storeMovement?.findMany === 'function'
            ? await tx.storeMovement.findMany({
              where: {
                targetOrderId: order.id,
                productId: batch.productId,
                movementType: {
                  in: [StoreMovementType.STORE_TO_ORDER, StoreMovementType.PRODUCTION_TO_ORDER],
                },
                status: { not: DocumentStatus.REJECTED },
              },
              select: { quantityKg: true },
            })
            : [];
        const alreadyDispatchedForOrder = priorMovementsForOrder.reduce(
          (s, m) => s + Number(m.quantityKg),
          0
        );
        const remainingOrderNeedKg = Math.max(
          0,
          Number((Number(matchingItem.weightKg) - alreadyDispatchedForOrder).toFixed(3))
        );

        const batchRemainingKg = Number(batch.remainingKg);
        const batchReservedKg = Number(batch.reservedKg);
        const freeUnreservedKg = Math.max(0, Number((batchRemainingKg - batchReservedKg).toFixed(3)));
        const releaseReserved = Math.min(
          batchReservedKg,
          remainingOrderNeedKg,
          input.quantityKg
        );
        const maxAvailableForThisOrder = Number((freeUnreservedKg + releaseReserved).toFixed(3));
        const { nextRemainingKg, nextRemainingPieces } = computeSafeBatchDeduction(
          batch,
          input.quantityKg,
          input.pieces ?? 0,
          `Order ${order.orderNumber}`,
          maxAvailableForThisOrder
        );

        // Reduce Store stock immediately on dispatch (releasing ONLY this order's capped reservation)
        await tx.stockBatch.update({
          where: { id: batch.id },
          data: {
            remainingKg: nextRemainingKg,
            remainingPieces: nextRemainingPieces,
            reservedKg: Math.max(0, Number((batchReservedKg - releaseReserved).toFixed(3))),
          },
        });

        const addedCogs = Math.round(input.quantityKg * Number(batch.unitCostPerKg ?? 0));
        await tx.order.update({
          where: { id: order.id },
          data: {
            status: order.status === OrderStatus.APPROVED ? OrderStatus.PACKING : order.status,
            actualCogsKes: Number((Number(order.actualCogsKes ?? 0) + addedCogs).toFixed(2)),
            notes: order.notes
              ? `${order.notes} | Store dispatched ${input.quantityKg} kg (${batch.batchCode})`
              : `Store dispatched ${input.quantityKg} kg (${batch.batchCode})`,
          },
        });

        const movementCode = await nextMovementCode(tx);
        const created = await tx.storeMovement.create({
          data: {
            movementCode,
            movementType: StoreMovementType.STORE_TO_ORDER,
            status: DocumentStatus.PENDING,
            batchId: batch.id,
            productId: batch.productId,
            fromColdRoomId: batch.coldRoomId,
            targetBranchId: order.branchId,
            targetOrderId: order.id,
            deductedOnDispatch: true,
            quantityKg: input.quantityKg,
            pieces: input.pieces ?? 0,
            unitCostPerKg: batch.unitCostPerKg,
            notes:
              input.notes?.trim() ||
              `Store dispatched for Order ${order.orderNumber} (${order.customer.name})`,
            createdById: actor.sub,
            createdByName: actor.name,
          },
        });

        await createRoleNotification(tx, {
          targetRole: Role.OPS,
          title: `Store Packed & Dispatched Order ${order.orderNumber} (${movementCode})`,
          message: `${actor.name} dispatched ${input.quantityKg} kg of ${batch.product.name} for ${order.customer.name}. Assign truck & confirm customer receipt.`,
          module: 'deliveries',
          referenceType: 'movement',
          referenceId: created.id,
        });

        await notifyStoreIfLowStock(tx, batch.productId);

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'stock',
          action: 'STORE_DISPATCHED_TO_ORDER',
          summary: `${movementCode}: Store dispatched ${input.quantityKg} kg of ${batch.product.name} (${batch.batchCode}) for Order ${order.orderNumber} (${order.customer.name}).`,
          oldValue: `Store remaining ${Number(batch.remainingKg).toFixed(1)} kg`,
          newValue: `Pending customer receipt on ${order.orderNumber}`,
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

        const { nextRemainingKg: nextProdRemainingKg, nextRemainingPieces: nextProdRemainingPieces } =
          computeSafeBatchDeduction(
            sourceBatch,
            input.quantityKg,
            input.pieces ?? 0,
            'Production'
          );

        const movementCode = await nextMovementCode(tx);

        if (input.destination === 'STORE') {
          const returnReason = input.returnReason ?? ProductionReturnReason.EXCESS_UNUSED;
          const isUnusable =
            returnReason === ProductionReturnReason.DAMAGED ||
            returnReason === ProductionReturnReason.SPOILED;
          let targetRoom = input.toColdRoomId
            ? await tx.coldRoom.findUniqueOrThrow({ where: { id: input.toColdRoomId } })
            : null;
          if (!targetRoom && !isUnusable) {
            throw new AppError(400, 'MISSING_COLD_ROOM', 'Select the destination Store cold room.');
          }
          if (!targetRoom) {
            const activeRooms =
              typeof tx.coldRoom.findMany === 'function'
                ? await tx.coldRoom.findMany({
                  where: { active: true },
                  orderBy: { createdAt: 'asc' },
                })
                : [];
            targetRoom =
              activeRooms.find((r) => (r as { isStoreHub?: boolean }).isStoreHub) ??
              (await tx.coldRoom.findFirst({
                where: { branch: { isCentralPlant: true } },
                orderBy: { createdAt: 'asc' },
              })) ??
              activeRooms[0] ??
              null;
          }

          // Deduct from Production immediately on return dispatch; Store decides Usable restock vs Loss/Write-Off!
          await tx.stockBatch.update({
            where: { id: sourceBatch.id },
            data: {
              remainingKg: nextProdRemainingKg,
              remainingPieces: nextProdRemainingPieces,
            },
          });

          const reasonLabel = PRODUCTION_RETURN_REASON_LABELS[returnReason];
          const created = await tx.storeMovement.create({
            data: {
              movementCode,
              movementType: StoreMovementType.PRODUCTION_TO_STORE,
              status: DocumentStatus.PENDING,
              batchId: sourceBatch.id,
              productId: sourceBatch.productId,
              toColdRoomId: targetRoom?.id ?? null,
              targetBranchId: targetRoom?.branchId ?? sourceBatch.branchId,
              deductedOnDispatch: true,
              returnReason,
              quantityKg: input.quantityKg,
              pieces: input.pieces ?? 0,
              unitCostPerKg: sourceBatch.unitCostPerKg,
              notes:
                input.notes?.trim() ||
                `${reasonLabel} returned from Production${targetRoom ? ` for inspection at ${targetRoom.name}` : ''}`,
              createdById: actor.sub,
              createdByName: actor.name,
            },
          });

          await createRoleNotification(tx, {
            targetRole: Role.STORE,
            title: isUnusable
              ? `Damaged/Spoiled Return From Production (${movementCode})`
              : `Meat Returned From Production (${movementCode})`,
            message: `${actor.name} returned ${input.quantityKg} kg of ${sourceBatch.product.name} (${reasonLabel}). Inspect and confirm receipt (restock usable meat or record loss/write-off).`,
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
            summary: `${movementCode}: Production returned ${input.quantityKg} kg of ${sourceBatch.product.name} (${reasonLabel}) to Store for inspection.`,
            oldValue: `Production remaining ${Number(sourceBatch.remainingKg).toFixed(1)} kg`,
            newValue: `Pending Store inspection (${reasonLabel})`,
          });

          return { movement: created };
        }

        if (input.destination === 'BUTCHERY') {
          const branch = await tx.branch.findUniqueOrThrow({
            where: { id: input.targetBranchId! },
            include: { butcheryConfig: { select: { retailStatus: true } } },
          });
          if (branch.isCentralPlant) {
            throw new AppError(
              400,
              'INVALID_BUTCHERY_DESTINATION',
              'Select an active retail Butchery (Gilgil Main Butchery), not the Central Plant.'
            );
          }
          if (branch.butcheryConfig && branch.butcheryConfig.retailStatus !== 'ACTIVE') {
            throw new AppError(
              400,
              'BRANCH_NOT_ACTIVE',
              `${branch.name} is inactive. Production dispatches can only go to an active butchery.`
            );
          }
          let destRoom = await tx.coldRoom.findFirst({
            where: { branchId: branch.id, active: true },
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
              remainingKg: nextProdRemainingKg,
              remainingPieces: nextProdRemainingPieces,
            },
          });

          // Two-step handover: Butchery MUST confirm receipt before its stock increases!
          const created = await tx.storeMovement.create({
            data: {
              movementCode,
              movementType: StoreMovementType.PRODUCTION_TO_BUTCHERY,
              status: DocumentStatus.PENDING,
              batchId: sourceBatch.id,
              productId: sourceBatch.productId,
              toColdRoomId: destRoom.id,
              targetBranchId: branch.id,
              deductedOnDispatch: true,
              quantityKg: input.quantityKg,
              pieces: input.pieces ?? 0,
              unitCostPerKg: sourceBatch.unitCostPerKg,
              notes: input.notes?.trim() || `Sent from Production to ${branch.name} (awaiting counter confirmation)`,
              createdById: actor.sub,
              createdByName: actor.name,
            },
          });

          await createRoleNotification(tx, {
            targetRole: Role.CASHIER,
            title: `Meat Sent to ${branch.name} (${movementCode})`,
            message: `${input.quantityKg} kg of ${sourceBatch.product.name} sent from Production. Confirm receipt on arrival.`,
            module: 'butchery_hub',
            referenceType: 'movement',
            referenceId: created.id,
          });

          await createRoleNotification(tx, {
            targetRole: Role.BUTCHERY_SALESPERSON,
            title: `Meat Sent to ${branch.name} (${movementCode})`,
            message: `${input.quantityKg} kg of ${sourceBatch.product.name} sent from Production. Confirm receipt to add to counter stock.`,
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
            summary: `${movementCode}: dispatched ${input.quantityKg} kg of ${sourceBatch.product.name} to ${branch.name} (pending receipt confirmation).`,
            oldValue: sourceBatch.batchCode,
            newValue: `Pending ${branch.code} confirmation (${input.quantityKg} kg)`,
          });

          return { movement: created };
        }

        // PRODUCTION_TO_ORDER
        await assertPeriodOpen(tx, new Date(), 'allocate production stock to order');
        const order = await tx.order.findUniqueOrThrow({
          where: { id: input.targetOrderId! },
          include: { customer: true, items: true },
        });
        if (
          order.status !== OrderStatus.APPROVED &&
          order.status !== OrderStatus.PACKING
        ) {
          throw new AppError(
            409,
            'ORDER_NOT_PACKABLE',
            `Order ${order.orderNumber} (${order.status}) cannot accept Production allocations right now.`
          );
        }
        const matchingProdItem = order.items.find((it) => it.productId === sourceBatch.productId);
        if (!matchingProdItem) {
          throw new AppError(
            409,
            'ORDER_ITEM_MISMATCH',
            `${sourceBatch.product.name} is not listed on Order ${order.orderNumber}.`
          );
        }

        await tx.stockBatch.update({
          where: { id: sourceBatch.id },
          data: {
            remainingKg: nextProdRemainingKg,
            remainingPieces: nextProdRemainingPieces,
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
            deductedOnDispatch: true,
            quantityKg: input.quantityKg,
            pieces: input.pieces ?? 0,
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
  requireRoles(
    Role.STORE,
    Role.PRODUCTION,
    Role.BUTCHERY_SALESPERSON,
    Role.CASHIER,
    Role.ADMIN,
    Role.OPS
  ),
  validateBody(receiveMovementSchema),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;
      const input = req.body as z.infer<typeof receiveMovementSchema>;

      const outcome = await prisma.$transaction(async (tx) => {
        await lockRowForUpdate(tx, 'StoreMovement', id);
        const mov = await tx.storeMovement.findUniqueOrThrow({ where: { id } });
        if (mov.status !== DocumentStatus.PENDING) {
          throw new AppError(
            409,
            'MOVEMENT_NOT_PENDING',
            `Movement ${mov.movementCode} is already ${mov.status}.`
          );
        }

        // Strict no-self-receipt enforcement across all roles (including OPS/ADMIN)
        assertNotSelfReceipt(mov.createdById, actor.sub, mov.movementCode);

        const qty = Number(mov.quantityKg);
        const movPieces = Number((mov as { pieces?: number }).pieces ?? 0);

        if (mov.movementType === StoreMovementType.STORE_TO_PRODUCTION) {
          if (!hasCapability(actor.role, 'canManageProduction')) {
            throw new AppError(403, 'FORBIDDEN', 'Only Production or Management can confirm receipt of Store supplies.');
          }
          if (!mov.batchId) {
            throw new AppError(400, 'MISSING_SOURCE_BATCH', 'Source batch reference is missing.');
          }
          await lockBatchesForUpdate(tx, { batchId: mov.batchId });
          const srcBatch = await tx.stockBatch.findUniqueOrThrow({
            where: { id: mov.batchId },
            include: { product: true },
          });

          // Handle both legacy (reservedKg) and new (already deductedOnDispatch) movements cleanly
          if (!mov.deductedOnDispatch) {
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
          }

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
              initialPieces: movPieces,
              remainingPieces: movPieces,
              reservedPieces: 0,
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
              notes: input.notes?.trim() || mov.notes,
            },
          });

          await createRoleNotification(tx, {
            targetRole: Role.STORE,
            title: `Production Confirmed Receipt (${mov.movementCode})`,
            message: `${actor.name} confirmed receipt of ${qty} kg (${srcBatch.product.name}) as ${prodBatchCode}.`,
            module: 'stock',
            referenceType: 'dispatch_confirmed',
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

        if (
          mov.movementType === StoreMovementType.STORE_TO_BUTCHERY ||
          mov.movementType === StoreMovementType.PRODUCTION_TO_BUTCHERY
        ) {
          if (!hasCapability(actor.role, 'canOperateButcheryPos')) {
            throw new AppError(
              403,
              'FORBIDDEN',
              'Only Butchery Counter / Cashier / Management staff can confirm receipt at the butchery.'
            );
          }
          if (!mov.targetBranchId) {
            throw new AppError(400, 'MISSING_TARGET_BRANCH', 'Destination butchery branch is missing.');
          }
          if (actor.role === Role.BUTCHERY_SALESPERSON && actor.branchId !== mov.targetBranchId) {
            throw new AppError(
              403,
              'WRONG_BRANCH',
              'You can only confirm stock dispatches addressed to your own butchery branch.'
            );
          }

          const branch = await tx.branch.findUniqueOrThrow({ where: { id: mov.targetBranchId } });
          let destRoom = mov.toColdRoomId
            ? await tx.coldRoom.findUnique({ where: { id: mov.toColdRoomId } })
            : await tx.coldRoom.findFirst({ where: { branchId: branch.id, active: true }, orderBy: { createdAt: 'asc' } });
          if (!destRoom) {
            destRoom = await tx.coldRoom.create({
              data: {
                branchId: branch.id,
                name: `${branch.name} Cold Counter`,
                zoneType: 'DISPATCH_CHILLER',
                targetTempC: 2.0,
                currentTempC: 2.0,
                humidityPct: 82,
                capacityKg: 3000,
                status: 'optimal',
              },
            });
          }

          const product = await tx.product.findUniqueOrThrow({ where: { id: mov.productId } });
          const srcBatch = mov.batchId
            ? await tx.stockBatch.findUnique({ where: { id: mov.batchId } })
            : null;

          const destCodeSeq = await nextProductionBatchCode(tx);
          const bchBatchCode = `${branch.code.split('-')[0]}-BCH-${destCodeSeq.slice(-4)}`;
          const butcheryBatch = await tx.stockBatch.create({
            data: {
              batchCode: bchBatchCode,
              productId: mov.productId,
              branchId: branch.id,
              coldRoomId: destRoom.id,
              initialKg: qty,
              remainingKg: qty,
              reservedKg: 0,
              initialPieces: movPieces,
              remainingPieces: movPieces,
              reservedPieces: 0,
              unitCostPerKg: mov.unitCostPerKg ?? srcBatch?.unitCostPerKg ?? product.standardCostPerKg,
              receivedDate: new Date(),
              expiryDate: srcBatch?.expiryDate ?? new Date(Date.now() + 7 * 86400_000),
              sourceType: 'store_dispatch',
              locationStage: 'BUTCHERY',
              qualityGrade: srcBatch?.qualityGrade ?? 'Grade A',
            },
          });

          const updated = await tx.storeMovement.update({
            where: { id: mov.id },
            data: {
              status: DocumentStatus.COMPLETED,
              toColdRoomId: destRoom.id,
              receivedById: actor.sub,
              receivedByName: actor.name,
              receivedAt: new Date(),
              notes: input.notes?.trim() || mov.notes,
            },
          });

          const senderRole =
            mov.movementType === StoreMovementType.STORE_TO_BUTCHERY ? Role.STORE : Role.PRODUCTION;
          await createRoleNotification(tx, {
            targetRole: senderRole,
            title: `${branch.name} Confirmed Receipt (${mov.movementCode})`,
            message: `${actor.name} confirmed receipt of ${qty} kg of ${product.name} (${bchBatchCode}).`,
            module: senderRole === Role.STORE ? 'stock' : 'processing',
            referenceType: 'dispatch_confirmed',
            referenceId: updated.id,
          });

          await writeAuditLog(tx, {
            actorId: actor.sub,
            actorRole: actor.role,
            actorName: actor.name,
            module: 'butchery',
            action: 'BUTCHERY_CONFIRMED_RECEIPT',
            summary: `${mov.movementCode}: ${branch.name} confirmed receipt of ${qty} kg of ${product.name} (${bchBatchCode}).`,
            oldValue: 'In transit (Pending receipt)',
            newValue: `${branch.code} BUTCHERY +${qty} kg (${bchBatchCode})`,
          });

          return { movement: updated, batch: butcheryBatch };
        }

        if (mov.movementType === StoreMovementType.STORE_TO_ORDER) {
          if (actor.role !== Role.OPS && actor.role !== Role.ADMIN && actor.role !== Role.CASHIER) {
            throw new AppError(
              403,
              'FORBIDDEN',
              'Only Manager (OPS), Cashier, or Director can confirm customer delivery receipt for an order dispatch.'
            );
          }
          const receiver = input.receiverName?.trim() || '';
          if (receiver.length < 2) {
            throw new AppError(
              400,
              'RECEIVER_NAME_REQUIRED',
              'Enter the name of the customer/person who received this order.'
            );
          }

          const product = await tx.product.findUniqueOrThrow({ where: { id: mov.productId } });
          const updated = await tx.storeMovement.update({
            where: { id: mov.id },
            data: {
              status: DocumentStatus.COMPLETED,
              receivedById: actor.sub,
              receivedByName: receiver,
              receiverPhone: input.receiverPhone?.trim() || null,
              receivedAt: new Date(),
              notes: input.notes?.trim() || mov.notes,
            },
          });

          await createRoleNotification(tx, {
            targetRole: Role.STORE,
            title: `Order Dispatch Confirmed (${mov.movementCode})`,
            message: `${qty} kg of ${product.name} signed off as received by ${receiver} (logged by ${actor.name}).`,
            module: 'stock',
            referenceType: 'dispatch_confirmed',
            referenceId: updated.id,
          });

          await writeAuditLog(tx, {
            actorId: actor.sub,
            actorRole: actor.role,
            actorName: actor.name,
            module: 'deliveries',
            action: 'ORDER_DISPATCH_CONFIRMED',
            summary: `${mov.movementCode}: confirmed ${qty} kg of ${product.name} received by ${receiver}.`,
            oldValue: 'Pending customer receipt',
            newValue: `Received by ${receiver}`,
          });

          return { movement: updated };
        }

        if (mov.movementType === StoreMovementType.PRODUCTION_TO_STORE) {
          if (!hasCapability(actor.role, 'canManageStore')) {
            throw new AppError(403, 'FORBIDDEN', 'Only Store or Management can inspect and confirm Production returns.');
          }
          if (!mov.batchId) {
            throw new AppError(400, 'MISSING_SOURCE_BATCH', 'Source Production batch is missing.');
          }

          await lockBatchesForUpdate(tx, { batchId: mov.batchId });
          const srcBatch = await tx.stockBatch.findUniqueOrThrow({
            where: { id: mov.batchId },
            include: { product: true },
          });

          if (!mov.deductedOnDispatch) {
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
          }

          // B5: Store inspects returned meat -> Usable Restock OR Loss/Write-Off OR Split
          const isUnusableReason =
            mov.returnReason === ProductionReturnReason.DAMAGED ||
            mov.returnReason === ProductionReturnReason.SPOILED;
          const outcomeType =
            input.inspectionOutcome ??
            (isUnusableReason
              ? ReturnInspectionOutcome.WRITE_OFF_LOSS
              : ReturnInspectionOutcome.RESTOCK_USABLE);

          let usableKg = 0;
          let lossKg = 0;
          if (outcomeType === ReturnInspectionOutcome.RESTOCK_USABLE) {
            usableKg = qty;
            lossKg = 0;
          } else if (outcomeType === ReturnInspectionOutcome.WRITE_OFF_LOSS) {
            usableKg = 0;
            lossKg = qty;
          } else {
            usableKg = Number((input.usableKg ?? 0).toFixed(3));
            lossKg = Number((input.lossKg ?? 0).toFixed(3));
            if (Math.abs(usableKg + lossKg - qty) > 0.05 || usableKg < 0 || lossKg < 0) {
              throw new AppError(
                400,
                'INVALID_INSPECTION_SPLIT',
                `Usable weight (${usableKg} kg) + Loss weight (${lossKg} kg) must equal returned weight (${qty} kg).`
              );
            }
          }

          let storedBatch = null;
          let destRoom = null;
          if (usableKg > 0) {
            const destRoomId = input.toColdRoomId ?? mov.toColdRoomId;
            if (!destRoomId) {
              throw new AppError(
                400,
                'MISSING_COLD_ROOM',
                'Select the Store cold room where usable returned meat will be kept.'
              );
            }
            destRoom = await tx.coldRoom.findUniqueOrThrow({ where: { id: destRoomId } });
            const storeBatchCode = await nextProductionBatchCode(tx);
            storedBatch = await tx.stockBatch.create({
              data: {
                batchCode: `STR-${storeBatchCode.slice(-4)}`,
                productId: srcBatch.productId,
                branchId: destRoom.branchId,
                coldRoomId: destRoom.id,
                initialKg: usableKg,
                remainingKg: usableKg,
                reservedKg: 0,
                initialPieces: usableKg > 0 && qty > 0 ? Math.round(movPieces * (usableKg / qty)) : 0,
                remainingPieces: usableKg > 0 && qty > 0 ? Math.round(movPieces * (usableKg / qty)) : 0,
                reservedPieces: 0,
                unitCostPerKg: srcBatch.unitCostPerKg,
                receivedDate: new Date(),
                expiryDate: srcBatch.expiryDate,
                sourceType: 'processing',
                locationStage: 'STORE',
                qualityGrade: srcBatch.qualityGrade,
              },
            });
          }

          let linkedWastageId: string | null = null;
          let lossValueKes = 0;
          if (lossKg > 0) {
            await assertPeriodOpen(tx, new Date(), 'record a production return loss write-off');
            const wastRoomId = destRoom?.id ?? mov.toColdRoomId ?? srcBatch.coldRoomId;
            const wastageCode = await nextWastageCode(tx);
            const reasonTag = mov.returnReason
              ? PRODUCTION_RETURN_REASON_LABELS[mov.returnReason]
              : 'Unusable Return';
            const detailNote = input.inspectionNotes?.trim() || input.notes?.trim() || mov.notes || '';
            const fullReason = `Production Return (${reasonTag} · ${mov.movementCode})${detailNote ? `: ${detailNote}` : ''}`;

            const wastage = await tx.wastageAdjustment.create({
              data: {
                code: wastageCode,
                batchId: srcBatch.id,
                productId: srcBatch.productId,
                coldRoomId: wastRoomId,
                quantityKg: lossKg,
                reason: fullReason,
                reportedByName: `${mov.createdByName} -> Inspected by ${actor.name}`,
                status: WastageStatus.APPLIED,
                approvedByName: actor.name,
              },
            });
            linkedWastageId = wastage.id;
            lossValueKes = Math.round(lossKg * Number(srcBatch.unitCostPerKg ?? 0));

            await tx.financialLedgerEntry.create({
              data: {
                entryType: LedgerEntryType.WASTAGE_WRITE_OFF,
                referenceCode: wastageCode,
                amountKes: lossValueKes,
                branchId: srcBatch.branchId,
                note: fullReason,
              },
            });

            await createRoleNotification(tx, {
              targetRole: Role.FINANCE,
              title: `Production Return Written Off (${wastageCode})`,
              message: `${actor.name} inspected ${mov.movementCode} and wrote off ${lossKg} kg of ${srcBatch.product.name} (${reasonTag}, est. KSh ${lossValueKes.toLocaleString()}). Shown in Loss Reports.`,
              module: 'reports',
              referenceType: 'wastage',
              referenceId: wastage.id,
            });
          }

          const updated = await tx.storeMovement.update({
            where: { id: mov.id },
            data: {
              status: DocumentStatus.COMPLETED,
              toColdRoomId: destRoom?.id ?? mov.toColdRoomId,
              targetBranchId: destRoom?.branchId ?? mov.targetBranchId,
              inspectionOutcome: outcomeType,
              usableKg,
              lossKg,
              inspectionNotes: input.inspectionNotes?.trim() || input.notes?.trim() || null,
              inspectedById: actor.sub,
              inspectedByName: actor.name,
              inspectedAt: new Date(),
              linkedWastageId,
              receivedById: actor.sub,
              receivedByName: actor.name,
              receivedAt: new Date(),
              notes: input.notes?.trim() || mov.notes,
            },
          });

          const prodMessage =
            outcomeType === ReturnInspectionOutcome.WRITE_OFF_LOSS
              ? `${actor.name} inspected ${mov.movementCode} (${lossKg} kg ${srcBatch.product.name}) and recorded it as Loss / Write-Off.`
              : outcomeType === ReturnInspectionOutcome.PARTIAL_SPLIT
                ? `${actor.name} inspected ${mov.movementCode}: ${usableKg} kg restocked in ${destRoom?.name ?? 'Store'}, ${lossKg} kg written off as loss.`
                : `${actor.name} confirmed & stored ${usableKg} kg of ${srcBatch.product.name} in ${destRoom?.name ?? 'Store'}.`;

          await createRoleNotification(tx, {
            targetRole: Role.PRODUCTION,
            title: `Store Inspected Return ${mov.movementCode}`,
            message: prodMessage,
            module: 'processing',
            referenceType: 'movement',
            referenceId: updated.id,
          });

          await writeAuditLog(tx, {
            actorId: actor.sub,
            actorRole: actor.role,
            actorName: actor.name,
            module: 'stock',
            action:
              lossKg > 0 ? 'STORE_INSPECTED_RETURN_WITH_LOSS' : 'STORE_RECEIVED_FROM_PRODUCTION',
            summary: `${mov.movementCode}: ${prodMessage}`,
            oldValue: 'Pending Store inspection',
            newValue: `Usable ${usableKg} kg · Loss ${lossKg} kg${lossValueKes > 0 ? ` (KSh ${lossValueKes.toLocaleString()})` : ''}`,
          });

          return { movement: updated, batch: storedBatch, linkedWastageId };
        }

        if (mov.movementType === StoreMovementType.BUTCHERY_TO_STORE) {
          if (!hasCapability(actor.role, 'canManageStore')) {
            throw new AppError(403, 'FORBIDDEN', 'Only Store or Management can confirm receipt of stock sent from Butchery.');
          }
          const product = await tx.product.findUniqueOrThrow({ where: { id: mov.productId } });
          const srcBatch = mov.batchId ? await tx.stockBatch.findUnique({ where: { id: mov.batchId } }) : null;
          let destRoom = mov.toColdRoomId
            ? await tx.coldRoom.findUnique({ where: { id: mov.toColdRoomId } })
            : null;
          if (!destRoom) {
            const activeRooms = await tx.coldRoom.findMany({ where: { active: true }, orderBy: { createdAt: 'asc' } });
            destRoom =
              activeRooms.find((r) => (r as { isStoreHub?: boolean }).isStoreHub) ??
              activeRooms[0] ??
              null;
          }
          if (!destRoom) {
            throw new AppError(400, 'MISSING_COLD_ROOM', 'No active Store cold room found to receive this transfer.');
          }
          const storeBatchCode = `BTS-${mov.movementCode.slice(-4)}`;
          const storeBatch = await tx.stockBatch.create({
            data: {
              batchCode: storeBatchCode,
              productId: mov.productId,
              branchId: destRoom.branchId,
              coldRoomId: destRoom.id,
              initialKg: qty,
              remainingKg: qty,
              reservedKg: 0,
              initialPieces: movPieces,
              remainingPieces: movPieces,
              reservedPieces: 0,
              unitCostPerKg: mov.unitCostPerKg ?? srcBatch?.unitCostPerKg ?? product.standardCostPerKg,
              receivedDate: new Date(),
              expiryDate: srcBatch?.expiryDate ?? new Date(Date.now() + 7 * 86400_000),
              sourceType: 'butchery_transfer',
              locationStage: 'STORE',
              qualityGrade: srcBatch?.qualityGrade ?? 'Grade A',
            },
          });

          const updated = await tx.storeMovement.update({
            where: { id: mov.id },
            data: {
              status: DocumentStatus.COMPLETED,
              toColdRoomId: destRoom.id,
              receivedById: actor.sub,
              receivedByName: actor.name,
              receivedAt: new Date(),
              notes: input.notes?.trim() || mov.notes,
            },
          });

          await createRoleNotification(tx, {
            targetRole: Role.BUTCHERY_SALESPERSON,
            title: `Store Confirmed Butchery Transfer (${mov.movementCode})`,
            message: `${actor.name} confirmed receipt of ${qty} kg${movPieces > 0 ? ` (${movPieces} pcs)` : ''} of ${product.name} into ${destRoom.name} (${storeBatchCode}).`,
            module: 'butchery_hub',
            referenceType: 'dispatch_confirmed',
            referenceId: updated.id,
          });

          await writeAuditLog(tx, {
            actorId: actor.sub,
            actorRole: actor.role,
            actorName: actor.name,
            module: 'stock',
            action: 'STORE_RECEIVED_FROM_BUTCHERY',
            summary: `${mov.movementCode}: Store confirmed receipt of ${qty} kg${movPieces > 0 ? ` (${movPieces} pcs)` : ''} of ${product.name} into ${destRoom.name} (${storeBatchCode}).`,
            oldValue: 'Pending Store confirmation',
            newValue: `Store batch ${storeBatchCode} (+${qty} kg${movPieces > 0 ? `, ${movPieces} pcs` : ''})`,
          });

          return { movement: updated, batch: storeBatch };
        }

        if (mov.movementType === StoreMovementType.BUTCHERY_TO_PRODUCTION) {
          if (!hasCapability(actor.role, 'canManageProduction')) {
            throw new AppError(403, 'FORBIDDEN', 'Only Production or Management can confirm receipt of stock sent from Butchery.');
          }
          const product = await tx.product.findUniqueOrThrow({ where: { id: mov.productId } });
          const srcBatch = mov.batchId ? await tx.stockBatch.findUnique({ where: { id: mov.batchId } }) : null;
          const fallbackRoom =
            srcBatch?.coldRoomId ??
            (await tx.coldRoom.findFirst({ where: { active: true }, orderBy: { createdAt: 'asc' } }))?.id;
          if (!fallbackRoom) {
            throw new AppError(400, 'MISSING_COLD_ROOM', 'No cold room found for batch tracking.');
          }
          const prodBatchCode = await nextProductionBatchCode(tx);
          const prodBatch = await tx.stockBatch.create({
            data: {
              batchCode: prodBatchCode,
              productId: mov.productId,
              branchId: srcBatch?.branchId ?? mov.targetBranchId ?? (await tx.branch.findFirstOrThrow()).id,
              coldRoomId: fallbackRoom,
              initialKg: qty,
              remainingKg: qty,
              reservedKg: 0,
              initialPieces: movPieces,
              remainingPieces: movPieces,
              reservedPieces: 0,
              unitCostPerKg: mov.unitCostPerKg ?? srcBatch?.unitCostPerKg ?? product.standardCostPerKg,
              receivedDate: new Date(),
              expiryDate: srcBatch?.expiryDate ?? new Date(Date.now() + 7 * 86400_000),
              sourceType: 'butchery_transfer',
              locationStage: 'PRODUCTION',
              qualityGrade: srcBatch?.qualityGrade ?? 'Grade A',
            },
          });

          const updated = await tx.storeMovement.update({
            where: { id: mov.id },
            data: {
              status: DocumentStatus.COMPLETED,
              receivedById: actor.sub,
              receivedByName: actor.name,
              receivedAt: new Date(),
              notes: input.notes?.trim() || mov.notes,
            },
          });

          await createRoleNotification(tx, {
            targetRole: Role.BUTCHERY_SALESPERSON,
            title: `Production Confirmed Transfer (${mov.movementCode})`,
            message: `${actor.name} confirmed receipt of ${qty} kg${movPieces > 0 ? ` (${movPieces} pcs)` : ''} of ${product.name} in Production (${prodBatchCode}).`,
            module: 'butchery_hub',
            referenceType: 'dispatch_confirmed',
            referenceId: updated.id,
          });

          await writeAuditLog(tx, {
            actorId: actor.sub,
            actorRole: actor.role,
            actorName: actor.name,
            module: 'processing',
            action: 'PRODUCTION_RECEIVED_FROM_BUTCHERY',
            summary: `${mov.movementCode}: Production confirmed receipt of ${qty} kg${movPieces > 0 ? ` (${movPieces} pcs)` : ''} of ${product.name} (${prodBatchCode}).`,
            oldValue: 'Pending Production confirmation',
            newValue: `Production batch ${prodBatchCode}`,
          });

          return { movement: updated, batch: prodBatch };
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
  requireRoles(
    Role.STORE,
    Role.PRODUCTION,
    Role.BUTCHERY_SALESPERSON,
    Role.CASHIER,
    Role.ADMIN,
    Role.OPS
  ),
  validateBody(rejectMovementSchema),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;
      const { rejectionReason } = req.body as z.infer<typeof rejectMovementSchema>;

      const updated = await prisma.$transaction(async (tx) => {
        await lockRowForUpdate(tx, 'StoreMovement', id);
        const mov = await tx.storeMovement.findUniqueOrThrow({ where: { id } });
        if (mov.status !== DocumentStatus.PENDING) {
          throw new AppError(409, 'MOVEMENT_NOT_PENDING', 'Only Pending movements can be rejected.');
        }

        const isFromStore =
          mov.movementType === StoreMovementType.STORE_TO_PRODUCTION ||
          mov.movementType === StoreMovementType.STORE_TO_BUTCHERY ||
          mov.movementType === StoreMovementType.STORE_TO_ORDER;
        const isFromButchery =
          mov.movementType === StoreMovementType.BUTCHERY_TO_STORE ||
          mov.movementType === StoreMovementType.BUTCHERY_TO_PRODUCTION;
        const senderRole = isFromButchery
          ? Role.BUTCHERY_SALESPERSON
          : isFromStore
            ? Role.STORE
            : Role.PRODUCTION;

        if (mov.movementType === StoreMovementType.STORE_TO_PRODUCTION && !hasCapability(actor.role, 'canManageProduction')) {
          throw new AppError(403, 'FORBIDDEN', 'Only Production or Management can reject Store issues.');
        }
        if (mov.movementType === StoreMovementType.PRODUCTION_TO_STORE && !hasCapability(actor.role, 'canManageStore')) {
          throw new AppError(403, 'FORBIDDEN', 'Only Store or Management can reject Production returns.');
        }
        if (mov.movementType === StoreMovementType.BUTCHERY_TO_STORE && !hasCapability(actor.role, 'canManageStore')) {
          throw new AppError(403, 'FORBIDDEN', 'Only Store or Management can reject Butchery-to-Store transfers.');
        }
        if (mov.movementType === StoreMovementType.BUTCHERY_TO_PRODUCTION && !hasCapability(actor.role, 'canManageProduction')) {
          throw new AppError(403, 'FORBIDDEN', 'Only Production or Management can reject Butchery-to-Production transfers.');
        }
        if (
          (mov.movementType === StoreMovementType.STORE_TO_BUTCHERY ||
            mov.movementType === StoreMovementType.PRODUCTION_TO_BUTCHERY) &&
          !hasCapability(actor.role, 'canOperateButcheryPos')
        ) {
          throw new AppError(403, 'FORBIDDEN', 'Only Butchery Counter / Cashier / Management can reject butchery dispatches.');
        }
        if (
          actor.role === Role.BUTCHERY_SALESPERSON &&
          mov.targetBranchId !== actor.branchId
        ) {
          throw new AppError(
            403,
            'BRANCH_MISMATCH',
            'Butchery counter staff can only reject dispatches addressed to their own branch.'
          );
        }
        if (
          mov.movementType === StoreMovementType.STORE_TO_ORDER &&
          actor.role !== Role.OPS &&
          actor.role !== Role.ADMIN &&
          actor.role !== Role.CASHIER
        ) {
          throw new AppError(403, 'FORBIDDEN', 'Only Manager (OPS), Cashier, or Director can reject an order dispatch.');
        }

        const qty = Number(mov.quantityKg);
        const movPieces = Number((mov as { pieces?: number }).pieces ?? 0);
        if (mov.batchId) {
          await lockBatchesForUpdate(tx, { batchId: mov.batchId });
          const srcBatch = await tx.stockBatch.findUniqueOrThrow({ where: { id: mov.batchId } });
          if (mov.deductedOnDispatch) {
            // Restore deducted remainingKg & remainingPieces back to sender batch!
            await tx.stockBatch.update({
              where: { id: srcBatch.id },
              data: {
                remainingKg: Number((Number(srcBatch.remainingKg) + qty).toFixed(3)),
                remainingPieces: Number(srcBatch.remainingPieces ?? 0) + movPieces,
              },
            });
          } else {
            await tx.stockBatch.update({
              where: { id: srcBatch.id },
              data: {
                reservedKg: Math.max(0, Number((Number(srcBatch.reservedKg) - qty).toFixed(3))),
              },
            });
          }
        }

        if (
          mov.movementType === StoreMovementType.STORE_TO_ORDER &&
          mov.targetOrderId &&
          typeof tx.order?.findUnique === 'function'
        ) {
          const targetOrd = await tx.order.findUnique({ where: { id: mov.targetOrderId } });
          if (targetOrd && Number(targetOrd.actualCogsKes ?? 0) > 0) {
            const revertCogs = Math.round(qty * Number(mov.unitCostPerKg ?? 0));
            await tx.order.update({
              where: { id: targetOrd.id },
              data: {
                actualCogsKes: Math.max(
                  0,
                  Number((Number(targetOrd.actualCogsKes ?? 0) - revertCogs).toFixed(2))
                ),
              },
            });
          }
        }

        // Roll back issuedKg on linked ProductionStockRequest if any
        if (mov.productionRequestId && typeof tx.productionStockRequest?.findUnique === 'function') {
          const linkedReq = await tx.productionStockRequest.findUnique({
            where: { id: mov.productionRequestId },
          });
          if (linkedReq) {
            const nextIssued = Math.max(0, Number((Number(linkedReq.issuedKg) - qty).toFixed(3)));
            await tx.productionStockRequest.update({
              where: { id: linkedReq.id },
              data: {
                issuedKg: nextIssued,
                status:
                  nextIssued > 0
                    ? ProductionRequestStatus.PARTIALLY_FULFILLED
                    : ProductionRequestStatus.APPROVED,
              },
            });
          }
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
          title: `Dispatch ${mov.movementCode} Rejected`,
          message: `Returned by ${actor.name}: ${rejectionReason.trim()}. Stock (${qty} kg) restored to sender.`,
          module: senderRole === Role.STORE ? 'stock' : 'processing',
          referenceType: 'dispatch_confirmed',
          referenceId: saved.id,
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: senderRole === Role.STORE ? 'stock' : 'processing',
          action: 'MOVEMENT_REJECTED',
          summary: `${actor.name} rejected ${mov.movementCode}: ${rejectionReason.trim()}. Restored ${qty} kg.`,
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

storeRouter.post(
  '/movements/personal-use',
  requireCapability('canManageStore'),
  validateBody(personalUseSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const input = req.body as z.infer<typeof personalUseSchema>;

      const movement = await prisma.$transaction(async (tx) => {
        await assertPeriodOpen(tx, new Date(), 'record personal use issue from store');
        await lockBatchesForUpdate(tx, { batchId: input.batchId });
        const batch = await tx.stockBatch.findUniqueOrThrow({
          where: { id: input.batchId },
          include: { product: true, coldRoom: { include: { branch: true } } },
        });
        assertDispatchableStoreBatch(batch);

        const { nextRemainingKg, nextRemainingPieces } = computeSafeBatchDeduction(
          batch,
          input.quantityKg,
          input.pieces ?? 0,
          'Store'
        );

        await tx.stockBatch.update({
          where: { id: batch.id },
          data: {
            remainingKg: nextRemainingKg,
            remainingPieces: nextRemainingPieces,
          },
        });

        const movementCode = await nextMovementCode(tx);
        const created = await tx.storeMovement.create({
          data: {
            movementCode,
            movementType: StoreMovementType.PERSONAL_USE,
            status: DocumentStatus.COMPLETED,
            batchId: batch.id,
            productId: batch.productId,
            fromColdRoomId: batch.coldRoomId,
            targetBranchId: batch.branchId,
            deductedOnDispatch: true,
            quantityKg: input.quantityKg,
            pieces: input.pieces ?? 0,
            unitCostPerKg: batch.unitCostPerKg,
            recipientName: input.recipientName.trim(),
            purposeCategory: 'PERSONAL_USE',
            notes: `Personal Use by ${input.recipientName.trim()} — Reason: ${input.reason.trim()}${input.notes?.trim() ? ` (${input.notes.trim()})` : ''}`,
            createdById: actor.sub,
            createdByName: actor.name,
            receivedById: actor.sub,
            receivedByName: input.recipientName.trim(),
            receivedAt: new Date(),
          },
        });

        const costValueKes = Math.round(input.quantityKg * Number(batch.unitCostPerKg ?? 0));
        if (costValueKes > 0) {
          await tx.financialLedgerEntry.create({
            data: {
              entryType: LedgerEntryType.WASTAGE_WRITE_OFF,
              referenceCode: movementCode,
              amountKes: costValueKes,
              branchId: batch.branchId,
              note: `Personal Use (${batch.product.name} · ${input.quantityKg} kg) taken by ${input.recipientName.trim()}: ${input.reason.trim()}`,
            },
          });

          await postDoubleEntry(tx, {
            sourceType: 'PERSONAL_USE',
            sourceId: created.id,
            referenceCode: movementCode,
            description: `Personal use issue: ${input.quantityKg} kg ${batch.product.name} to ${input.recipientName.trim()}`,
            branchId: batch.branchId,
            createdById: actor.sub,
            createdByName: actor.name,
            lines: [
              {
                accountCode: GL_CODES.STOCK_LOSS_PERSONAL_USE,
                debitKes: costValueKes,
                memo: `${input.recipientName.trim()} — ${input.reason.trim()}`,
              },
              {
                accountCode: GL_CODES.INVENTORY,
                creditKes: costValueKes,
                memo: `Store batch ${batch.batchCode}`,
              },
            ],
          });
        }

        await notifyStoreIfLowStock(tx, batch.productId);

        await createRoleNotification(tx, {
          targetRole: Role.FINANCE,
          title: `Personal Use Issue Logged (${movementCode})`,
          message: `${actor.name} issued ${input.quantityKg} kg${(input.pieces ?? 0) > 0 ? ` (${input.pieces} pcs)` : ''} of ${batch.product.name} to ${input.recipientName.trim()} — Reason: ${input.reason.trim()}.`,
          module: 'reports',
          referenceType: 'movement',
          referenceId: created.id,
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'stock',
          action: 'STORE_PERSONAL_USE_ISSUED',
          summary: `${movementCode}: ${input.quantityKg} kg${(input.pieces ?? 0) > 0 ? ` (${input.pieces} pcs)` : ''} of ${batch.product.name} taken by ${input.recipientName.trim()} (${input.reason.trim()}).`,
          oldValue: `Remaining ${Number(batch.remainingKg).toFixed(1)} kg`,
          newValue: `Remaining ${nextRemainingKg.toFixed(1)} kg`,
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
  '/movements/from-butchery',
  requireRoles(Role.BUTCHERY_SALESPERSON, Role.CASHIER, Role.OPS, Role.ADMIN, Role.STORE),
  validateBody(fromButcherySchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const input = req.body as z.infer<typeof fromButcherySchema>;

      const outcome = await prisma.$transaction(async (tx) => {
        await lockBatchesForUpdate(tx, { batchId: input.batchId });
        const sourceBatch = await tx.stockBatch.findUniqueOrThrow({
          where: { id: input.batchId },
          include: { product: true, branch: true },
        });
        if (sourceBatch.locationStage !== 'BUTCHERY') {
          throw new AppError(
            409,
            'BATCH_NOT_IN_BUTCHERY',
            `Batch ${sourceBatch.batchCode} is currently in ${sourceBatch.locationStage}, not Butchery counter stock.`
          );
        }
        if (actor.role === Role.BUTCHERY_SALESPERSON && actor.branchId && sourceBatch.branchId !== actor.branchId) {
          throw new AppError(403, 'WRONG_BRANCH', 'You can only transfer stock from your assigned Butchery branch.');
        }

        const { nextRemainingKg, nextRemainingPieces } = computeSafeBatchDeduction(
          sourceBatch,
          input.quantityKg,
          input.pieces ?? 0,
          sourceBatch.branch.name
        );

        let destRoomId: string | null = null;
        if (input.destination === 'STORE') {
          let destRoom = input.toColdRoomId
            ? await tx.coldRoom.findFirst({ where: { id: input.toColdRoomId, active: true } })
            : null;
          if (!destRoom) {
            const rooms = await tx.coldRoom.findMany({ where: { active: true }, orderBy: { createdAt: 'asc' } });
            destRoom =
              rooms.find((r) => (r as { isStoreHub?: boolean }).isStoreHub) ??
              rooms[0] ??
              null;
          }
          if (!destRoom) {
            throw new AppError(400, 'MISSING_COLD_ROOM', 'No active Store cold room found for transfer.');
          }
          destRoomId = destRoom.id;
        }

        let targetOrderNumber: string | null = null;
        if (input.targetOrderId) {
          const ord = await tx.order.findUniqueOrThrow({
            where: { id: input.targetOrderId },
            include: { items: true, customer: true },
          });
          const hasProduct = ord.items.some((it) => it.productId === sourceBatch.productId);
          if (!hasProduct) {
            throw new AppError(
              409,
              'ORDER_ITEM_MISMATCH',
              `${sourceBatch.product.name} is not listed on Order ${ord.orderNumber}.`
            );
          }
          targetOrderNumber = `${ord.orderNumber} (${ord.customer.name})`;
        }

        await tx.stockBatch.update({
          where: { id: sourceBatch.id },
          data: {
            remainingKg: nextRemainingKg,
            remainingPieces: nextRemainingPieces,
          },
        });

        const movementCode = await nextMovementCode(tx);
        const movementType =
          input.destination === 'STORE'
            ? StoreMovementType.BUTCHERY_TO_STORE
            : StoreMovementType.BUTCHERY_TO_PRODUCTION;

        const defaultPurpose =
          input.destination === 'PRODUCTION'
            ? 'PROCESSING'
            : input.targetOrderId
              ? 'CLIENT_ORDER_FULFILLMENT'
              : 'COLD_ROOM_STORAGE';
        const purpose = input.purposeCategory ?? defaultPurpose;

        const created = await tx.storeMovement.create({
          data: {
            movementCode,
            movementType,
            status: DocumentStatus.PENDING,
            batchId: sourceBatch.id,
            productId: sourceBatch.productId,
            fromColdRoomId: sourceBatch.coldRoomId,
            toColdRoomId: destRoomId,
            targetBranchId: sourceBatch.branchId,
            targetOrderId: input.targetOrderId ?? null,
            deductedOnDispatch: true,
            quantityKg: input.quantityKg,
            pieces: input.pieces ?? 0,
            unitCostPerKg: sourceBatch.unitCostPerKg,
            purposeCategory: purpose,
            notes:
              input.notes?.trim() ||
              (input.destination === 'PRODUCTION'
                ? `Sent from ${sourceBatch.branch.name} to Production for processing & packaging`
                : targetOrderNumber
                  ? `Sent from ${sourceBatch.branch.name} to Store to fulfil Order ${targetOrderNumber}`
                  : `Sent from ${sourceBatch.branch.name} to Store cold room storage`),
            createdById: actor.sub,
            createdByName: actor.name,
          },
        });

        if (input.destination === 'STORE') {
          await createRoleNotification(tx, {
            targetRole: Role.STORE,
            title: `Stock Coming From Butchery (${movementCode})`,
            message: `${actor.name} sent ${input.quantityKg} kg${(input.pieces ?? 0) > 0 ? ` (${input.pieces} pcs)` : ''} of ${sourceBatch.product.name} to Store${targetOrderNumber ? ` for ${targetOrderNumber}` : ' for cold room storage'}. Confirm receipt first.`,
            module: 'stock',
            referenceType: 'movement',
            referenceId: created.id,
          });
        } else {
          await createRoleNotification(tx, {
            targetRole: Role.PRODUCTION,
            title: `Butchery Stock Sent to Production (${movementCode})`,
            message: `${actor.name} sent ${input.quantityKg} kg${(input.pieces ?? 0) > 0 ? ` (${input.pieces} pcs)` : ''} of ${sourceBatch.product.name} from Butchery for processing. Confirm receipt to add it to Production.`,
            module: 'processing',
            referenceType: 'movement',
            referenceId: created.id,
          });
        }

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'butchery',
          action:
            input.destination === 'STORE'
              ? 'BUTCHERY_SENT_TO_STORE'
              : 'BUTCHERY_SENT_TO_PRODUCTION',
          summary: `${movementCode}: ${sourceBatch.branch.name} dispatched ${input.quantityKg} kg${(input.pieces ?? 0) > 0 ? ` (${input.pieces} pcs)` : ''} of ${sourceBatch.product.name} to ${input.destination}.`,
          oldValue: `Butchery ${Number(sourceBatch.remainingKg).toFixed(1)} kg`,
          newValue: `Pending ${input.destination} confirmation`,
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
  '/movements/:id/release-to-order',
  requireCapability('canManageStore'),
  validateBody(releaseButcheryToOrderSchema),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;
      const input = req.body as z.infer<typeof releaseButcheryToOrderSchema>;

      const outcome = await prisma.$transaction(async (tx) => {
        await lockRowForUpdate(tx, 'StoreMovement', id);
        const mov = await tx.storeMovement.findUniqueOrThrow({ where: { id } });
        if (mov.movementType !== StoreMovementType.BUTCHERY_TO_STORE) {
          throw new AppError(
            409,
            'INVALID_MOVEMENT_TYPE',
            'Only Butchery-to-Store transfers can be released against a customer order via this step.'
          );
        }
        if (mov.status !== DocumentStatus.COMPLETED) {
          throw new AppError(
            409,
            'RECEIPT_NOT_CONFIRMED',
            `Store must confirm receipt of ${mov.movementCode} before releasing it against a customer order.`
          );
        }
        if (mov.releasedToOrderAt) {
          throw new AppError(
            409,
            'ALREADY_RELEASED_TO_ORDER',
            `${mov.movementCode} was already released against a customer order on ${mov.releasedToOrderAt.toISOString()}.`
          );
        }

        const orderId = input.targetOrderId ?? mov.targetOrderId;
        if (!orderId) {
          throw new AppError(400, 'MISSING_TARGET_ORDER', 'Select the customer order to release this stock against.');
        }

        await assertPeriodOpen(tx, new Date(), 'release butchery-received store stock to order');
        const order = await tx.order.findUniqueOrThrow({
          where: { id: orderId },
          include: { customer: true, items: true },
        });
        if (
          order.status === OrderStatus.CANCELLED ||
          order.status === OrderStatus.PENDING_CREDIT_OVERRIDE ||
          order.status === OrderStatus.DELIVERED
        ) {
          throw new AppError(
            409,
            'ORDER_NOT_DISPATCHABLE',
            `Order ${order.orderNumber} (${order.status}) cannot accept stock releases right now.`
          );
        }
        const hasMatch = order.items.some((it) => it.productId === mov.productId);
        if (!hasMatch) {
          throw new AppError(
            409,
            'ORDER_ITEM_MISMATCH',
            `Order ${order.orderNumber} does not include this product.`
          );
        }

        const qty = Number(mov.quantityKg);
        const movPieces = Number((mov as { pieces?: number }).pieces ?? 0);
        const expectedCode = `BTS-${mov.movementCode.slice(-4)}`;
        const candidateBatch =
          (await tx.stockBatch.findFirst({
            where: { batchCode: expectedCode, locationStage: 'STORE' },
          })) ??
          (await tx.stockBatch.findFirst({
            where: {
              productId: mov.productId,
              locationStage: 'STORE',
              coldRoomId: mov.toColdRoomId ?? undefined,
              remainingKg: { gte: qty },
            },
            orderBy: { createdAt: 'desc' },
          }));

        if (!candidateBatch) {
          throw new AppError(
            409,
            'STORE_BATCH_NOT_FOUND',
            `No available Store batch was found for ${mov.movementCode} to release without going below zero.`
          );
        }

        await lockBatchesForUpdate(tx, { batchId: candidateBatch.id });
        const lockedBatch = await tx.stockBatch.findUniqueOrThrow({
          where: { id: candidateBatch.id },
          include: { product: true },
        });
        const { nextRemainingKg, nextRemainingPieces } = computeSafeBatchDeduction(
          lockedBatch,
          qty,
          movPieces,
          `Store (${lockedBatch.batchCode})`
        );

        await tx.stockBatch.update({
          where: { id: lockedBatch.id },
          data: {
            remainingKg: nextRemainingKg,
            remainingPieces: nextRemainingPieces,
          },
        });

        const addedCogs = Math.round(qty * Number(lockedBatch.unitCostPerKg ?? mov.unitCostPerKg ?? 0));
        await tx.order.update({
          where: { id: order.id },
          data: {
            status: order.status === OrderStatus.APPROVED ? OrderStatus.PACKING : order.status,
            actualCogsKes: Number((Number(order.actualCogsKes ?? 0) + addedCogs).toFixed(2)),
            notes: order.notes
              ? `${order.notes} | Released ${mov.movementCode} (${qty} kg)`
              : `Released ${mov.movementCode} (${qty} kg)`,
          },
        });

        const orderDispatchCode = await nextMovementCode(tx);
        const dispatchMovement = await tx.storeMovement.create({
          data: {
            movementCode: orderDispatchCode,
            movementType: StoreMovementType.STORE_TO_ORDER,
            status: DocumentStatus.PENDING,
            batchId: lockedBatch.id,
            productId: mov.productId,
            fromColdRoomId: lockedBatch.coldRoomId,
            targetBranchId: order.branchId,
            targetOrderId: order.id,
            deductedOnDispatch: true,
            quantityKg: qty,
            pieces: movPieces,
            unitCostPerKg: lockedBatch.unitCostPerKg,
            purposeCategory: 'CLIENT_ORDER_FULFILLMENT',
            notes:
              input.notes?.trim() ||
              `Released from Store (${mov.movementCode}) against Order ${order.orderNumber} (${order.customer.name})`,
            createdById: actor.sub,
            createdByName: actor.name,
          },
        });

        const updatedSource = await tx.storeMovement.update({
          where: { id: mov.id },
          data: {
            targetOrderId: order.id,
            releasedToOrderAt: new Date(),
            releasedById: actor.sub,
            releasedByName: actor.name,
          },
        });

        await createRoleNotification(tx, {
          targetRole: Role.OPS,
          title: `Released Against Order ${order.orderNumber} (${orderDispatchCode})`,
          message: `${actor.name} released ${qty} kg of ${lockedBatch.product.name} (from ${mov.movementCode}) for ${order.customer.name}.`,
          module: 'deliveries',
          referenceType: 'movement',
          referenceId: dispatchMovement.id,
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'stock',
          action: 'STORE_RELEASED_BUTCHERY_STOCK_TO_ORDER',
          summary: `${mov.movementCode} -> ${orderDispatchCode}: ${actor.name} released ${qty} kg of ${lockedBatch.product.name} against Order ${order.orderNumber}.`,
          oldValue: `Received in Store (${lockedBatch.batchCode})`,
          newValue: `Dispatched to ${order.orderNumber}`,
        });

        return { movement: updatedSource, dispatchMovement };
      });

      res.json(outcome);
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
    const hasPerUserRead = typeof prisma.notificationRead?.upsert === 'function';

    if (existing.targetRole !== actor.role) {
      if (actor.role === Role.ADMIN) {
        if (hasPerUserRead) {
          const readRow = await prisma.notificationRead.upsert({
            where: { notificationId_userId: { notificationId: id, userId: actor.sub } },
            update: { readAt: new Date() },
            create: { notificationId: id, userId: actor.sub },
          });
          res.json({
            notification: { ...existing, isRead: true, readAt: readRow.readAt },
            perUser: true,
          });
          return;
        }
        // Preserve the recipient role's unread flag in PostgreSQL; CEO marks seen locally.
        res.json({ notification: existing, localOnly: true });
        return;
      }
      throw new AppError(403, 'FORBIDDEN', 'Cannot mark another role’s notification as read.');
    }

    if (hasPerUserRead) {
      const readRow = await prisma.notificationRead.upsert({
        where: { notificationId_userId: { notificationId: id, userId: actor.sub } },
        update: { readAt: new Date() },
        create: { notificationId: id, userId: actor.sub },
      });
      res.json({
        notification: { ...existing, isRead: true, readAt: readRow.readAt },
        perUser: true,
      });
      return;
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
    const rawCat = (req.body as { category?: string } | undefined)?.category;
    const categoryFilter =
      rawCat && Object.values(NotificationCategory).includes(rawCat as NotificationCategory)
        ? (rawCat as NotificationCategory)
        : undefined;

    const hasPerUserRead = typeof prisma.notificationRead?.createMany === 'function';
    if (hasPerUserRead) {
      const feed = await fetchNotificationsForActor(
        prisma,
        { id: actor.sub, role: actor.role, name: actor.name, branchId: actor.branchId },
        { take: 150, category: categoryFilter, unreadOnly: true }
      );
      const ids = feed.notifications
        .map((n) => String((n as { id?: string }).id ?? ''))
        .filter(Boolean);
      if (ids.length > 0) {
        const now = new Date();
        await prisma.notificationRead.createMany({
          data: ids.map((notificationId) => ({
            notificationId,
            userId: actor.sub,
            readAt: now,
          })),
          skipDuplicates: true,
        });
      }
      res.json({ ok: true, markedCount: ids.length, perUser: true });
      return;
    }

    // Always scope DB updates to the actor's own role so Admin/CEO never wipes other roles' unread alerts.
    await prisma.roleNotification.updateMany({
      where: { targetRole: actor.role, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

storeRouter.post(
  '/handover',
  validateBody(shiftHandoverSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const input = req.body as z.infer<typeof shiftHandoverSchema>;

      if (
        input.unfinishedItems.length > 0 &&
        (!input.unfinishedReason || input.unfinishedReason.trim().length < 5)
      ) {
        throw new AppError(
          400,
          'HANDOVER_REASON_REQUIRED',
          'Please write why some work is not finished today (at least 5 characters) so your Manager knows what to follow up.'
        );
      }

      const now = new Date();
      const dateKey = getNairobiDateKey(now);
      const totalTasks = input.doneItems.length + input.unfinishedItems.length;
      const payload = {
        dateKey,
        doneItems: input.doneItems,
        unfinishedItems: input.unfinishedItems,
        carryToTomorrow: input.carryToTomorrow,
        unfinishedReason: input.unfinishedReason?.trim() || null,
        notes: input.notes?.trim() || null,
      };

      const summaryParts = [
        `${actor.name} (${actor.role}) finished their day (${input.doneItems.length} of ${totalTasks} done).`,
      ];
      if (input.unfinishedItems.length > 0) {
        summaryParts.push(
          `Not finished (${input.unfinishedItems.length}): ${input.unfinishedItems.join(', ')}. Reason: ${payload.unfinishedReason}.`
        );
      } else {
        summaryParts.push('All tasks for today are done.');
      }
      if (input.carryToTomorrow.length > 0) {
        summaryParts.push(`For tomorrow: ${input.carryToTomorrow.join(', ')}.`);
      }
      const readableSummary = summaryParts.join(' ');

      const createdAudit = await prisma.$transaction(async (tx) => {
        const auditRow = await tx.auditLog.create({
          data: {
            actorId: actor.sub,
            actorRole: actor.role,
            actorName: actor.name,
            module: 'handover',
            action: 'SHIFT_HANDOVER',
            summary: readableSummary,
            oldValue: `${input.doneItems.length} of ${totalTasks} done`,
            newValue: JSON.stringify(payload),
          },
        });

        if (typeof tx.roleNotification?.create === 'function') {
          await createRoleNotification(tx, {
            targetRole: Role.OPS,
            title: `End of Day: ${actor.name} (${input.doneItems.length}/${totalTasks} done)`,
            message: readableSummary,
            module: 'dashboard',
            referenceType: 'shift_handover',
            referenceId: auditRow.id,
          });
          if (actor.role !== Role.ADMIN) {
            await createRoleNotification(tx, {
              targetRole: Role.ADMIN,
              title: `End of Day: ${actor.name} (${input.doneItems.length}/${totalTasks} done)`,
              message: readableSummary,
              module: 'dashboard',
              referenceType: 'shift_handover',
              referenceId: auditRow.id,
            });
          }
        }

        return auditRow;
      });

      res.status(201).json({
        handover: {
          id: createdAudit.id,
          actorId: actor.sub,
          actorName: actor.name,
          actorRole: actor.role,
          submittedAt: createdAudit.createdAt instanceof Date ? createdAudit.createdAt.toISOString() : now.toISOString(),
          ...payload,
        },
        message: 'Your day is finished and your summary was sent to your Manager.',
      });
    } catch (err) {
      next(err);
    }
  }
);

