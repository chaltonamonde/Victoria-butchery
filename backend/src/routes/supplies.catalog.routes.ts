import {
  NotificationCategory,
  NotificationSeverity,
  Role,
  SupplyMovementType,
  SupplyVoucherStatus,
} from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { writeAuditLog } from '../lib/audit.js';
import { createRoleNotification } from '../lib/notifications.js';
import { prisma } from '../lib/prisma.js';
import {
  lockRowForUpdate,
  nextSupplyMovementCode,
  nextSupplyVendorCode,
} from '../lib/sequences.js';
import {
  buildCategoryPrefixCandidate,
  findSimilarSupplyItems,
  normalizeSupplyToken,
  SUPPLIES_ITEM_MANAGER_ROLES,
  SUPPLIES_VENDOR_MANAGER_ROLES,
  SUPPLIES_VIEW_ROLES,
} from '../lib/suppliesWorkflow.js';
import { requireAuth, requireRoles } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { validateBody } from '../middleware/validate.js';

export const suppliesCatalogRouter = Router();

suppliesCatalogRouter.use(requireAuth);

const strictIsoDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD date format.');

const createCategorySchema = z.object({
  name: z.string().trim().min(2).max(60),
  codePrefix: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{2,6}$/)
    .optional(),
  description: z.string().trim().max(240).optional(),
});

const patchCategorySchema = z.object({
  name: z.string().trim().min(2).max(60).optional(),
  description: z.string().trim().max(240).nullable().optional(),
  active: z.boolean().optional(),
});

const createItemSchema = z.object({
  name: z.string().trim().min(2).max(120),
  categoryId: z.string().min(1),
  unit: z.string().trim().min(1).max(30).default('piece'),
  reorderLevel: z.number().min(0).default(0),
  openingQty: z.number().min(0).optional(),
  defaultUnitCostKes: z.number().min(0).optional(),
  departmentDefault: z.string().trim().max(80).optional(),
  notes: z.string().trim().max(300).optional(),
  allowSimilar: z.boolean().optional(),
});

const patchItemSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  categoryId: z.string().min(1).optional(),
  unit: z.string().trim().min(1).max(30).optional(),
  reorderLevel: z.number().min(0).optional(),
  defaultUnitCostKes: z.number().min(0).optional(),
  departmentDefault: z.string().trim().max(80).nullable().optional(),
  notes: z.string().trim().max(300).nullable().optional(),
  active: z.boolean().optional(),
  currentQty: z.unknown().optional(),
});

const adjustItemSchema = z.object({
  deltaQty: z.number().refine((v) => Math.abs(v) > 0, 'Adjustment quantity must not be zero.'),
  reason: z.string().trim().min(3, 'Provide a clear reason (at least 3 characters).').max(300),
  department: z.string().trim().max(80).optional(),
  referenceCode: z.string().trim().max(80).optional(),
});

const issueItemSchema = z.object({
  quantity: z.number().positive('Quantity issued must be above 0.'),
  recipientName: z.string().trim().min(2, 'Enter who is receiving the item.').max(100),
  department: z.string().trim().min(2, 'Enter the department.').max(80),
  issueDate: strictIsoDateSchema.optional(),
  notes: z.string().trim().max(300).optional(),
  branchId: z.string().min(1).optional(),
});

const createVendorSchema = z.object({
  name: z.string().trim().min(2).max(120),
  branch: z.string().trim().max(80).default(''),
  exactLocation: z.string().trim().min(2, 'Enter exact location (e.g. street/town).').max(160),
  phone: z.string().trim().max(40).default(''),
  suppliesWhat: z.string().trim().min(2, 'Specify what this supplier provides.').max(160),
  notes: z.string().trim().max(300).optional(),
});

const patchVendorSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  branch: z.string().trim().max(80).optional(),
  exactLocation: z.string().trim().min(2).max(160).optional(),
  phone: z.string().trim().max(40).optional(),
  suppliesWhat: z.string().trim().min(2).max(160).optional(),
  notes: z.string().trim().max(300).nullable().optional(),
  active: z.boolean().optional(),
});

export function computeSupplyStockState(currentQty: number, reorderLevel: number) {
  if (currentQty <= 0.0001) return 'OUT_OF_STOCK' as const;
  if (currentQty <= reorderLevel + 0.0001) return 'LOW_STOCK' as const;
  return 'IN_STOCK' as const;
}

suppliesCatalogRouter.get(
  '/overview',
  requireRoles(...SUPPLIES_VIEW_ROLES),
  async (_req, res, next) => {
    try {
      const [
        categories,
        items,
        vendors,
        movements,
        equipment,
        requisitions,
        lpos,
        grns,
        fuelLogs,
        repairJobs,
        vouchers,
        cashAccounts,
      ] = await Promise.all([
        prisma.supplyCategory.findMany({ orderBy: { name: 'asc' } }),
        prisma.supplyItem.findMany({
          include: { category: true },
          orderBy: [{ active: 'desc' }, { code: 'asc' }],
        }),
        prisma.supplyVendor.findMany({ orderBy: [{ active: 'desc' }, { name: 'asc' }] }),
        prisma.supplyStockMovement.findMany({
          include: { item: { select: { id: true, code: true, name: true, unit: true, categoryId: true } } },
          orderBy: { movementDate: 'desc' },
          take: 400,
        }),
        prisma.supplyEquipment.findMany({
          orderBy: [{ active: 'desc' }, { equipmentCode: 'asc' }],
        }),
        prisma.supplyRequisition.findMany({
          include: {
            items: { include: { supplyItem: { select: { id: true, code: true, name: true, unit: true } } } },
            vendor: true,
            equipment: true,
          },
          orderBy: { createdAt: 'desc' },
        }),
        prisma.supplyLpo.findMany({
          include: {
            vendor: true,
            equipment: true,
            items: { include: { supplyItem: { select: { id: true, code: true, name: true, unit: true } } } },
          },
          orderBy: { createdAt: 'desc' },
        }),
        prisma.supplyGrn.findMany({
          include: {
            vendor: true,
            lines: true,
            po: { select: { id: true, poNumber: true, department: true } },
          },
          orderBy: { createdAt: 'desc' },
        }),
        prisma.supplyFuelLog.findMany({
          include: { vendor: true, equipment: true },
          orderBy: { fuelDate: 'desc' },
        }),
        prisma.supplyRepairJob.findMany({
          include: { vendor: true, equipment: true },
          orderBy: { repairDate: 'desc' },
        }),
        prisma.supplyPaymentVoucher.findMany({
          include: {
            vendor: true,
            po: { select: { id: true, poNumber: true, requestType: true } },
            grn: { select: { id: true, grnNumber: true, deliveryNoteNumber: true } },
            fuelLog: { select: { id: true, fuelCode: true, vehicleOrMachine: true, litres: true } },
            repairJob: { select: { id: true, repairCode: true, faultDescription: true, equipmentId: true } },
          },
          orderBy: { createdAt: 'desc' },
        }),
        prisma.cashAccount.findMany({
          where: { active: true },
          orderBy: { code: 'asc' },
          select: { id: true, code: true, name: true, accountType: true, balanceKes: true },
        }),
      ]);

      const enrichedItems = items.map((it) => ({
        ...it,
        reorderLevel: Number(it.reorderLevel),
        currentQty: Number(it.currentQty),
        defaultUnitCostKes: Number(it.defaultUnitCostKes),
        stockState: computeSupplyStockState(Number(it.currentQty), Number(it.reorderLevel)),
      }));

      const lowStockAlerts = enrichedItems.filter(
        (it) => it.active && (it.stockState === 'LOW_STOCK' || it.stockState === 'OUT_OF_STOCK')
      );

      res.json({
        categories,
        items: enrichedItems,
        lowStockAlerts,
        vendors: vendors.map((v) => ({ ...v, payableBalanceKes: Number(v.payableBalanceKes) })),
        movements: movements.map((m) => ({
          ...m,
          qtyDelta: Number(m.qtyDelta),
          qtyBefore: Number(m.qtyBefore),
          qtyAfter: Number(m.qtyAfter),
          unitCostKes: Number(m.unitCostKes),
        })),
        equipment,
        requisitions,
        lpos,
        grns,
        fuelLogs,
        repairJobs,
        vouchers,
        cashAccounts,
      });
    } catch (err) {
      next(err);
    }
  }
);

suppliesCatalogRouter.post(
  '/categories',
  requireRoles(...SUPPLIES_ITEM_MANAGER_ROLES),
  validateBody(createCategorySchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const input = req.body as z.infer<typeof createCategorySchema>;
      const existingAll = await prisma.supplyCategory.findMany({
        select: { id: true, name: true, codePrefix: true },
      });
      const dupName = existingAll.find(
        (c) => normalizeSupplyToken(c.name) === normalizeSupplyToken(input.name)
      );
      if (dupName) {
        throw new AppError(409, 'CATEGORY_EXISTS', `Category "${dupName.name}" already exists (${dupName.codePrefix}).`);
      }

      const taken = new Set(existingAll.map((c) => c.codePrefix.toUpperCase()));
      const prefix = input.codePrefix
        ? taken.has(input.codePrefix)
          ? (() => {
              throw new AppError(409, 'PREFIX_EXISTS', `Category prefix "${input.codePrefix}" is already used.`);
            })()
          : input.codePrefix
        : buildCategoryPrefixCandidate(input.name, taken);

      const category = await prisma.$transaction(async (tx) => {
        const created = await tx.supplyCategory.create({
          data: {
            name: input.name,
            codePrefix: prefix,
            description: input.description || null,
            createdById: actor.sub,
            createdByName: actor.name,
          },
        });
        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'supplies',
          action: 'SUPPLY_CATEGORY_CREATED',
          summary: `Added supply category ${created.name} (${created.codePrefix}).`,
          newValue: `${created.name} (${created.codePrefix})`,
        });
        return created;
      });

      res.status(201).json({ category });
    } catch (err) {
      next(err);
    }
  }
);

suppliesCatalogRouter.patch(
  '/categories/:id',
  requireRoles(...SUPPLIES_ITEM_MANAGER_ROLES),
  validateBody(patchCategorySchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const categoryId = String(req.params.id);
      const input = req.body as z.infer<typeof patchCategorySchema>;
      const category = await prisma.supplyCategory.update({
        where: { id: categoryId },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.active !== undefined ? { active: input.active } : {}),
        },
      });
      await writeAuditLog(prisma, {
        actorId: actor.sub,
        actorRole: actor.role,
        actorName: actor.name,
        module: 'supplies',
        action: 'SUPPLY_CATEGORY_UPDATED',
        summary: `Updated supply category ${category.name} (${category.codePrefix}).`,
      });
      res.json({ category });
    } catch (err) {
      next(err);
    }
  }
);

suppliesCatalogRouter.get(
  '/items/similar',
  requireRoles(...SUPPLIES_VIEW_ROLES),
  async (req, res, next) => {
    try {
      const name = String(req.query.name ?? '').trim();
      const excludeId = req.query.excludeId ? String(req.query.excludeId) : undefined;
      if (name.length < 2) {
        res.json({ matches: [] });
        return;
      }
      const all = await prisma.supplyItem.findMany({
        select: { id: true, code: true, name: true, unit: true, currentQty: true, active: true },
      });
      const matches = findSimilarSupplyItems(name, all, excludeId).map((m) => ({
        ...m,
        currentQty: Number(m.currentQty),
      }));
      res.json({ matches });
    } catch (err) {
      next(err);
    }
  }
);

suppliesCatalogRouter.post(
  '/items',
  requireRoles(...SUPPLIES_ITEM_MANAGER_ROLES),
  validateBody(createItemSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const input = req.body as z.infer<typeof createItemSchema>;

      const existingItems = await prisma.supplyItem.findMany({
        select: { id: true, code: true, name: true, unit: true, currentQty: true, active: true },
      });

      const exactDup = existingItems.find(
        (i) => normalizeSupplyToken(i.name) === normalizeSupplyToken(input.name)
      );
      if (exactDup) {
        throw new AppError(
          409,
          'DUPLICATE_SUPPLY_ITEM',
          `Item "${exactDup.name}" (${exactDup.code}) already exists. Search its code to view or adjust stock.`,
          { matches: [{ ...exactDup, currentQty: Number(exactDup.currentQty) }] }
        );
      }

      const similarMatches = findSimilarSupplyItems(input.name, existingItems);
      if (similarMatches.length > 0 && !input.allowSimilar) {
        throw new AppError(
          409,
          'SIMILAR_SUPPLY_ITEM',
          `A similar item already exists: ${similarMatches
            .slice(0, 3)
            .map((m) => `${m.name} (${m.code})`)
            .join(', ')}. Confirm if this is a distinct item before adding.`,
          {
            matches: similarMatches.map((m) => ({ ...m, currentQty: Number(m.currentQty) })),
          }
        );
      }

      const created = await prisma.$transaction(async (tx) => {
        await lockRowForUpdate(tx, 'SupplyCategory', input.categoryId);
        const cat = await tx.supplyCategory.findUnique({ where: { id: input.categoryId } });
        if (!cat || !cat.active) {
          throw new AppError(404, 'CATEGORY_NOT_FOUND', 'Selected category not found or inactive.');
        }

        const seqNum = cat.nextSeq;
        const itemCode = `${cat.codePrefix}-${String(seqNum).padStart(3, '0')}`;
        await tx.supplyCategory.update({
          where: { id: cat.id },
          data: { nextSeq: seqNum + 1 },
        });

        const opening = Number((input.openingQty ?? 0).toFixed(3));
        const item = await tx.supplyItem.create({
          data: {
            code: itemCode,
            name: input.name,
            unit: input.unit,
            reorderLevel: input.reorderLevel,
            currentQty: opening,
            defaultUnitCostKes: input.defaultUnitCostKes ?? 0,
            departmentDefault: input.departmentDefault || null,
            notes: input.notes || null,
            categoryId: cat.id,
            createdById: actor.sub,
            createdByName: actor.name,
          },
          include: { category: true },
        });

        if (opening > 0) {
          const movementCode = await nextSupplyMovementCode(tx);
          await tx.supplyStockMovement.create({
            data: {
              movementCode,
              movementType: SupplyMovementType.OPENING,
              status: 'OPENING',
              qtyDelta: opening,
              qtyBefore: 0,
              qtyAfter: opening,
              unitCostKes: input.defaultUnitCostKes ?? 0,
              department: input.departmentDefault || 'Store',
              reason: 'Opening quantity entered when item was created',
              referenceCode: itemCode,
              actorId: actor.sub,
              actorName: actor.name,
              itemId: item.id,
            },
          });
        }

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'supplies',
          action: 'SUPPLY_ITEM_CREATED',
          summary: `Added supply item ${item.code} (${item.name}, unit: ${item.unit}, opening: ${opening}).`,
          newValue: `${item.code} · Qty ${opening}`,
        });

        return item;
      });

      const currentQty = Number(created.currentQty);
      const reorderLevel = Number(created.reorderLevel);
      res.status(201).json({
        item: {
          ...created,
          currentQty,
          reorderLevel,
          defaultUnitCostKes: Number(created.defaultUnitCostKes),
          stockState: computeSupplyStockState(currentQty, reorderLevel),
        },
        similarWarningCount: similarMatches.length,
      });
    } catch (err) {
      next(err);
    }
  }
);

suppliesCatalogRouter.patch(
  '/items/:id',
  requireRoles(...SUPPLIES_ITEM_MANAGER_ROLES),
  validateBody(patchItemSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const itemId = String(req.params.id);
      const input = req.body as z.infer<typeof patchItemSchema>;

      if (input.currentQty !== undefined) {
        throw new AppError(
          400,
          'DIRECT_QTY_EDIT_FORBIDDEN',
          'Item quantity cannot be edited directly. Use Receiving (GRN), Issuing, or a logged Stock Adjustment with a reason.'
        );
      }

      const existing = await prisma.supplyItem.findUnique({ where: { id: itemId } });
      if (!existing) throw new AppError(404, 'ITEM_NOT_FOUND', 'Supply item not found.');

      const updated = await prisma.supplyItem.update({
        where: { id: itemId },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.categoryId !== undefined ? { categoryId: input.categoryId } : {}),
          ...(input.unit !== undefined ? { unit: input.unit } : {}),
          ...(input.reorderLevel !== undefined ? { reorderLevel: input.reorderLevel } : {}),
          ...(input.defaultUnitCostKes !== undefined ? { defaultUnitCostKes: input.defaultUnitCostKes } : {}),
          ...(input.departmentDefault !== undefined ? { departmentDefault: input.departmentDefault } : {}),
          ...(input.notes !== undefined ? { notes: input.notes } : {}),
          ...(input.active !== undefined ? { active: input.active } : {}),
        },
        include: { category: true },
      });

      await writeAuditLog(prisma, {
        actorId: actor.sub,
        actorRole: actor.role,
        actorName: actor.name,
        module: 'supplies',
        action: input.active === false ? 'SUPPLY_ITEM_DEACTIVATED' : 'SUPPLY_ITEM_UPDATED',
        summary: `${input.active === false ? 'Deactivated' : 'Updated'} ${updated.code} (${updated.name}).`,
        oldValue: `${existing.name} (${existing.active ? 'Active' : 'Inactive'})`,
        newValue: `${updated.name} (${updated.active ? 'Active' : 'Inactive'})`,
      });

      const currentQty = Number(updated.currentQty);
      const reorderLevel = Number(updated.reorderLevel);
      res.json({
        item: {
          ...updated,
          currentQty,
          reorderLevel,
          defaultUnitCostKes: Number(updated.defaultUnitCostKes),
          stockState: computeSupplyStockState(currentQty, reorderLevel),
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

suppliesCatalogRouter.delete('/items/:id', requireRoles(...SUPPLIES_VIEW_ROLES), (_req, _res, next) => {
  next(
    new AppError(
      405,
      'SUPPLY_ITEM_DELETE_FORBIDDEN',
      'Supply items and their movement history cannot be deleted. Deactivate the item instead.'
    )
  );
});

suppliesCatalogRouter.post(
  '/items/:id/adjust',
  requireRoles(...SUPPLIES_ITEM_MANAGER_ROLES),
  validateBody(adjustItemSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const itemId = String(req.params.id);
      const input = req.body as z.infer<typeof adjustItemSchema>;

      const result = await prisma.$transaction(async (tx) => {
        await lockRowForUpdate(tx, 'SupplyItem', itemId);
        const item = await tx.supplyItem.findUnique({ where: { id: itemId }, include: { category: true } });
        if (!item) throw new AppError(404, 'ITEM_NOT_FOUND', 'Supply item not found.');

        const qtyBefore = Number(item.currentQty);
        const delta = Number(input.deltaQty.toFixed(3));
        const qtyAfter = Number((qtyBefore + delta).toFixed(3));
        if (qtyAfter < -0.0001) {
          throw new AppError(
            409,
            'INSUFFICIENT_SUPPLY_STOCK',
            `Cannot reduce ${item.name} (${item.code}) below zero. Available: ${qtyBefore} ${item.unit}.`
          );
        }
        const safeQtyAfter = Math.max(0, qtyAfter);

        const updated = await tx.supplyItem.update({
          where: { id: itemId },
          data: { currentQty: safeQtyAfter },
          include: { category: true },
        });

        const movementCode = await nextSupplyMovementCode(tx);
        const movement = await tx.supplyStockMovement.create({
          data: {
            movementCode,
            movementType: SupplyMovementType.ADJUSTMENT,
            status: 'ADJUSTED',
            qtyDelta: delta,
            qtyBefore,
            qtyAfter: safeQtyAfter,
            unitCostKes: Number(item.defaultUnitCostKes),
            department: input.department || item.departmentDefault || 'Store',
            reason: input.reason,
            referenceCode: input.referenceCode || movementCode,
            actorId: actor.sub,
            actorName: actor.name,
            itemId: item.id,
          },
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'supplies',
          action: 'SUPPLY_STOCK_ADJUSTED',
          summary: `Adjusted ${item.code} (${item.name}) by ${delta > 0 ? `+${delta}` : delta} ${item.unit}: ${input.reason}`,
          oldValue: `${qtyBefore} ${item.unit}`,
          newValue: `${safeQtyAfter} ${item.unit}`,
        });

        return { updated, movement };
      });

      res.status(201).json({
        item: {
          ...result.updated,
          currentQty: Number(result.updated.currentQty),
          reorderLevel: Number(result.updated.reorderLevel),
          stockState: computeSupplyStockState(
            Number(result.updated.currentQty),
            Number(result.updated.reorderLevel)
          ),
        },
        movement: result.movement,
      });
    } catch (err) {
      next(err);
    }
  }
);

suppliesCatalogRouter.post(
  '/items/:id/issue',
  requireRoles(Role.STORE),
  validateBody(issueItemSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const itemId = String(req.params.id);
      const input = req.body as z.infer<typeof issueItemSchema>;

      const result = await prisma.$transaction(async (tx) => {
        await lockRowForUpdate(tx, 'SupplyItem', itemId);
        const item = await tx.supplyItem.findUnique({
          where: { id: itemId },
          include: { category: true },
        });
        if (!item) throw new AppError(404, 'ITEM_NOT_FOUND', 'Supply item not found.');
        if (!item.active) {
          throw new AppError(409, 'SUPPLY_ITEM_INACTIVE', `${item.name} is inactive and cannot be issued.`);
        }

        const qtyBefore = Number(item.currentQty);
        const issueQty = Number(input.quantity.toFixed(3));
        if (issueQty > qtyBefore + 0.0001) {
          throw new AppError(
            409,
            'INSUFFICIENT_SUPPLY_STOCK',
            `Cannot issue ${issueQty} ${item.unit} of ${item.name} (${item.code}) — only ${qtyBefore} ${item.unit} available in Store.`
          );
        }

        const qtyAfter = Math.max(0, Number((qtyBefore - issueQty).toFixed(3)));
        const updated = await tx.supplyItem.update({
          where: { id: itemId },
          data: { currentQty: qtyAfter },
          include: { category: true },
        });

        const movementCode = await nextSupplyMovementCode(tx);
        const issueDateObj = input.issueDate
          ? new Date(`${input.issueDate}T12:00:00.000Z`)
          : new Date();

        const movement = await tx.supplyStockMovement.create({
          data: {
            movementCode,
            movementType: SupplyMovementType.ISSUE_RELEASED,
            status: 'RELEASED',
            qtyDelta: -issueQty,
            qtyBefore,
            qtyAfter,
            unitCostKes: Number(item.defaultUnitCostKes),
            recipientName: input.recipientName,
            department: input.department,
            movementDate: issueDateObj,
            notes: input.notes || null,
            referenceCode: movementCode,
            actorId: actor.sub,
            actorName: actor.name,
            itemId: item.id,
            branchId: input.branchId || null,
          },
        });

        const reorder = Number(item.reorderLevel);
        const newState = computeSupplyStockState(qtyAfter, reorder);
        if (newState === 'LOW_STOCK' || newState === 'OUT_OF_STOCK') {
          for (const targetRole of [Role.STORE, Role.PROCUREMENT]) {
            await createRoleNotification(tx, {
              targetRole,
              severity: newState === 'OUT_OF_STOCK' ? NotificationSeverity.CRITICAL : NotificationSeverity.WARNING,
              category: NotificationCategory.STOCK,
              actorId: actor.sub,
              actorName: actor.name,
              actionLabel: 'Open Supplies',
              title: `${newState === 'OUT_OF_STOCK' ? 'Out of Stock' : 'Low Stock'}: ${item.code} ${item.name}`,
              message: `${qtyAfter} ${item.unit} left (reorder level: ${reorder} ${item.unit}). ${targetRole === Role.STORE ? 'Raise a supply requisition.' : 'Prepare for restocking requisition.'}`,
              module: 'supplies',
              referenceType: 'supply_item',
              referenceId: item.id,
            });
          }
        }

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'supplies',
          action: 'SUPPLY_ITEM_ISSUED',
          summary: `Released ${issueQty} ${item.unit} of ${item.code} (${item.name}) to ${input.recipientName} (${input.department}). Stock: ${qtyBefore} -> ${qtyAfter}.`,
          oldValue: `${qtyBefore} ${item.unit}`,
          newValue: `${qtyAfter} ${item.unit} (RELEASED)`,
        });

        return { updated, movement, newState };
      });

      res.status(201).json({
        item: {
          ...result.updated,
          currentQty: Number(result.updated.currentQty),
          reorderLevel: Number(result.updated.reorderLevel),
          stockState: result.newState,
        },
        movement: result.movement,
      });
    } catch (err) {
      next(err);
    }
  }
);

suppliesCatalogRouter.post(
  '/vendors',
  requireRoles(...SUPPLIES_VENDOR_MANAGER_ROLES),
  validateBody(createVendorSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const input = req.body as z.infer<typeof createVendorSchema>;

      const existing = await prisma.supplyVendor.findMany({
        select: { id: true, code: true, name: true },
      });
      const dup = existing.find((v) => normalizeSupplyToken(v.name) === normalizeSupplyToken(input.name));
      if (dup) {
        throw new AppError(409, 'VENDOR_EXISTS', `Supplier "${dup.name}" (${dup.code}) already exists.`);
      }

      const vendor = await prisma.$transaction(async (tx) => {
        const code = await nextSupplyVendorCode(tx);
        const created = await tx.supplyVendor.create({
          data: {
            code,
            name: input.name,
            branch: input.branch,
            exactLocation: input.exactLocation,
            phone: input.phone,
            suppliesWhat: input.suppliesWhat,
            notes: input.notes || null,
            createdById: actor.sub,
            createdByName: actor.name,
          },
        });
        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'supplies',
          action: 'SUPPLY_VENDOR_ADDED',
          summary: `Added non-meat supplier ${created.code}: ${created.name} (${created.exactLocation}) — ${created.suppliesWhat}.`,
        });
        return created;
      });

      res.status(201).json({ vendor: { ...vendor, payableBalanceKes: Number(vendor.payableBalanceKes) } });
    } catch (err) {
      next(err);
    }
  }
);

suppliesCatalogRouter.patch(
  '/vendors/:id',
  requireRoles(...SUPPLIES_VENDOR_MANAGER_ROLES),
  validateBody(patchVendorSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const vendorId = String(req.params.id);
      const input = req.body as z.infer<typeof patchVendorSchema>;
      const vendor = await prisma.supplyVendor.update({
        where: { id: vendorId },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.branch !== undefined ? { branch: input.branch } : {}),
          ...(input.exactLocation !== undefined ? { exactLocation: input.exactLocation } : {}),
          ...(input.phone !== undefined ? { phone: input.phone } : {}),
          ...(input.suppliesWhat !== undefined ? { suppliesWhat: input.suppliesWhat } : {}),
          ...(input.notes !== undefined ? { notes: input.notes } : {}),
          ...(input.active !== undefined ? { active: input.active } : {}),
        },
      });
      await writeAuditLog(prisma, {
        actorId: actor.sub,
        actorRole: actor.role,
        actorName: actor.name,
        module: 'supplies',
        action: input.active === false ? 'SUPPLY_VENDOR_DEACTIVATED' : 'SUPPLY_VENDOR_UPDATED',
        summary: `Updated supplier ${vendor.code} (${vendor.name}).`,
      });
      res.json({ vendor: { ...vendor, payableBalanceKes: Number(vendor.payableBalanceKes) } });
    } catch (err) {
      next(err);
    }
  }
);

suppliesCatalogRouter.get(
  '/reports/spend',
  requireRoles(...SUPPLIES_VIEW_ROLES),
  async (req, res, next) => {
    try {
      const period = String(req.query.period ?? 'month') === 'year' ? 'year' : 'month';
      const nowYear = new Date().getUTCFullYear().toString();
      const nowMonth = new Date().toISOString().slice(0, 7);
      const year = String(req.query.year ?? nowYear).trim();
      const month = String(req.query.month ?? nowMonth).trim();
      const filterDept = req.query.department ? String(req.query.department).trim().toLowerCase() : '';
      const filterCatId = req.query.categoryId ? String(req.query.categoryId).trim() : '';
      const filterVendorId = req.query.vendorId ? String(req.query.vendorId).trim() : '';

      const start =
        period === 'year'
          ? new Date(`${year}-01-01T00:00:00.000Z`)
          : new Date(`${month}-01T00:00:00.000Z`);
      const end =
        period === 'year'
          ? new Date(`${Number(year) + 1}-01-01T00:00:00.000Z`)
          : new Date(new Date(start).setUTCMonth(start.getUTCMonth() + 1));

      const [paidVouchers, movements] = await Promise.all([
        prisma.supplyPaymentVoucher.findMany({
          where: {
            status: SupplyVoucherStatus.PAID,
            paymentDate: { gte: start, lt: end },
          },
          include: {
            vendor: true,
            po: { include: { items: { include: { supplyItem: { include: { category: true } } } } } },
            grn: { include: { lines: { include: { supplyItem: { include: { category: true } } } } } },
            fuelLog: true,
            repairJob: { include: { equipment: true } },
          },
          orderBy: { paymentDate: 'desc' },
        }),
        prisma.supplyStockMovement.findMany({
          where: {
            movementDate: { gte: start, lt: end },
          },
          include: { item: { include: { category: true } } },
          orderBy: { movementDate: 'desc' },
        }),
      ]);

      const byCategory = new Map<string, { label: string; totalKes: number; count: number }>();
      const byVendor = new Map<string, { vendorId: string; label: string; totalKes: number; count: number }>();
      const byDepartment = new Map<string, { label: string; totalKes: number; count: number }>();
      const byItem = new Map<string, { code: string; label: string; qty: number; totalKes: number }>();

      const bump = <K extends string>(
        map: Map<K, { label: string; totalKes: number; count: number }>,
        key: K,
        label: string,
        amount: number
      ) => {
        const cur = map.get(key) ?? { label, totalKes: 0, count: 0 };
        cur.totalKes = Number((cur.totalKes + amount).toFixed(2));
        cur.count += 1;
        map.set(key, cur);
      };

      const filteredVouchers = paidVouchers.filter((v) => {
        if (filterVendorId && v.vendorId !== filterVendorId) return false;
        if (filterDept && !v.department.toLowerCase().includes(filterDept)) return false;
        if (filterCatId) {
          const lineCats = (v.grn?.lines ?? v.po.items).map((l) => l.supplyItem?.categoryId).filter(Boolean);
          if (!lineCats.includes(filterCatId)) return false;
        }
        return true;
      });

      let grandTotalKes = 0;
      for (const v of filteredVouchers) {
        const paidAmt = Number(v.paidAmountKes ?? v.amountKes);
        grandTotalKes = Number((grandTotalKes + paidAmt).toFixed(2));

        bump(byDepartment, v.department, v.department, paidAmt);
        const vEntry = byVendor.get(v.vendorId) ?? {
          vendorId: v.vendorId,
          label: `${v.vendor.name} (${v.vendor.branch || v.vendor.exactLocation})`,
          totalKes: 0,
          count: 0,
        };
        vEntry.totalKes = Number((vEntry.totalKes + paidAmt).toFixed(2));
        vEntry.count += 1;
        byVendor.set(v.vendorId, vEntry);

        if (v.grn && v.grn.lines.length > 0) {
          const sumLines = v.grn.lines.reduce((s, l) => s + Number(l.acceptedValueKes), 0) || 1;
          for (const line of v.grn.lines) {
            const share = paidAmt * (Number(line.acceptedValueKes) / sumLines);
            const catLabel = line.supplyItem?.category?.name ?? 'General Supplies';
            bump(byCategory, catLabel, catLabel, share);
            const itemCode = line.supplyItem?.code ?? line.description;
            const iEntry = byItem.get(itemCode) ?? {
              code: line.supplyItem?.code ?? 'ITEM',
              label: line.description,
              qty: 0,
              totalKes: 0,
            };
            iEntry.qty = Number((iEntry.qty + Number(line.acceptedQty)).toFixed(3));
            iEntry.totalKes = Number((iEntry.totalKes + share).toFixed(2));
            byItem.set(itemCode, iEntry);
          }
        } else if (v.fuelLog) {
          bump(byCategory, 'Fuel', 'Fuel', paidAmt);
          const fKey = v.fuelLog.vehicleOrMachine;
          const iEntry = byItem.get(fKey) ?? {
            code: v.fuelLog.fuelCode,
            label: `Fuel · ${fKey}`,
            qty: 0,
            totalKes: 0,
          };
          iEntry.qty = Number((iEntry.qty + Number(v.fuelLog.litres)).toFixed(3));
          iEntry.totalKes = Number((iEntry.totalKes + paidAmt).toFixed(2));
          byItem.set(fKey, iEntry);
        } else if (v.repairJob) {
          bump(byCategory, 'Maintenance & Repairs', 'Maintenance & Repairs', paidAmt);
          const rKey = v.repairJob.equipment.equipmentCode;
          const iEntry = byItem.get(rKey) ?? {
            code: rKey,
            label: `Repair · ${v.repairJob.equipment.name}`,
            qty: 0,
            totalKes: 0,
          };
          iEntry.qty += 1;
          iEntry.totalKes = Number((iEntry.totalKes + paidAmt).toFixed(2));
          byItem.set(rKey, iEntry);
        } else {
          const catLabel =
            v.voucherType === 'FUEL'
              ? 'Fuel'
              : v.voucherType === 'EQUIPMENT_REPAIR'
                ? 'Maintenance & Repairs'
                : 'Services';
          bump(byCategory, catLabel, catLabel, paidAmt);
        }
      }

      const filteredMovements = movements.filter((m) => {
        if (filterDept && !(m.department ?? '').toLowerCase().includes(filterDept)) return false;
        if (filterCatId && m.item.categoryId !== filterCatId) return false;
        return true;
      });

      res.json({
        period,
        periodKey: period === 'year' ? year : month,
        grandTotalKes,
        voucherCount: filteredVouchers.length,
        byCategory: Array.from(byCategory.values()).sort((a, b) => b.totalKes - a.totalKes),
        byVendor: Array.from(byVendor.values()).sort((a, b) => b.totalKes - a.totalKes),
        byDepartment: Array.from(byDepartment.values()).sort((a, b) => b.totalKes - a.totalKes),
        byItem: Array.from(byItem.values()).sort((a, b) => b.totalKes - a.totalKes),
        movements: filteredMovements.map((m) => ({
          ...m,
          qtyDelta: Number(m.qtyDelta),
          qtyBefore: Number(m.qtyBefore),
          qtyAfter: Number(m.qtyAfter),
          unitCostKes: Number(m.unitCostKes),
        })),
        vouchers: filteredVouchers,
      });
    } catch (err) {
      next(err);
    }
  }
);

