import {
  CustomerTier,
  NotificationCategory,
  NotificationSeverity,
  PriceChangeType,
  ProductCategory,
  Role,
  SellingUnit,
  TaxCategory,
} from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { writeAuditLog } from '../lib/audit.js';
import { createRoleNotifications } from '../lib/notifications.js';
import { prisma } from '../lib/prisma.js';
import { hasCapability } from '../lib/rbac.js';
import { requireAuth, requireCapability } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { validateBody } from '../middleware/validate.js';

export const catalogRouter = Router();

catalogRouter.use(requireAuth);

const CATEGORY_DEFAULT_IMAGE: Record<ProductCategory, string> = {
  BEEF: '/images/beef-primal.jpg',
  GOAT: '/images/goat-lamb.jpg',
  LAMB: '/images/goat-lamb.jpg',
  MUTTON: '/images/goat-lamb.jpg',
  FISH: '/images/value-added.jpg',
  CHICKEN: '/images/value-added.jpg',
  CAPON: '/images/value-added.jpg',
  PORK: '/images/beef-primal.jpg',
  GOAT_LAMB: '/images/goat-lamb.jpg',
  VALUE_ADDED: '/images/value-added.jpg',
  SOUP: '/images/value-added.jpg',
  OTHER: '/images/beef-primal.jpg',
};

const createProductSchema = z.object({
  sku: z.string().min(3).max(40),
  name: z.string().min(2).max(150),
  category: z.nativeEnum(ProductCategory),
  isRawInput: z.boolean().default(false),
  unit: z.nativeEnum(SellingUnit),
  unitWeightKg: z.number().positive(),
  standardCostPerKg: z.number().min(0).default(0),
  reorderLevelKg: z.number().min(0),
  taxCategory: z.nativeEnum(TaxCategory).default(TaxCategory.EXEMPT),
  etimsItemCode: z.string().min(3).max(40),
  imageUrl: z.string().max(300).optional(),
  tierPrices: z
    .object({
      INTERNAL_BRANCH: z.number().positive().nullable().optional(),
      KEY_SUPERMARKET: z.number().positive().nullable().optional(),
      CORPORATE_HOTEL: z.number().positive().nullable().optional(),
      SMALL_BUTCHERY: z.number().positive().nullable().optional(),
    })
    .optional(),
});

const updateProductSchema = z.object({
  name: z.string().min(2).max(150).optional(),
  unit: z.nativeEnum(SellingUnit).optional(),
  unitWeightKg: z.number().positive().optional(),
  reorderLevelKg: z.number().min(0).optional(),
  taxCategory: z.nativeEnum(TaxCategory).optional(),
  etimsItemCode: z.string().min(3).max(40).optional(),
  active: z.boolean().optional(),
  reason: z.string().max(240).optional(),
});

const updatePricesSchema = z.object({
  standardCostPerKg: z.number().positive().optional(),
  reorderLevelKg: z.number().min(0).optional(),
  reason: z.string().max(240).optional(),
  tierPrices: z
    .object({
      INTERNAL_BRANCH: z.number().positive().optional(),
      KEY_SUPERMARKET: z.number().positive().optional(),
      CORPORATE_HOTEL: z.number().positive().optional(),
      SMALL_BUTCHERY: z.number().positive().optional(),
    })
    .optional(),
});

const upsertCustomerSpecialPriceSchema = z.object({
  customerId: z.string().min(1),
  productId: z.string().min(1),
  unitPriceKes: z.number().positive().nullable(),
  reason: z.string().max(240).optional(),
});

catalogRouter.get('/overview', async (req, res, next) => {
  try {
    const actor = req.user!;
    const actorRole = actor.role;
    const canSeeCosts = hasCapability(actorRole, 'canViewCompanyProfit');
    const canSeeCustomersAndSellingPrices =
      actorRole === Role.ADMIN ||
      actorRole === Role.OPS ||
      actorRole === Role.FINANCE ||
      actorRole === Role.CASHIER ||
      actorRole === Role.CLIENT;

    const [branches, coldRooms, products, customers, customerSpecialPrices] = await Promise.all([
      prisma.branch.findMany({
        include: { butcheryConfig: { select: { retailStatus: true, isMainButchery: true } } },
        orderBy: { isCentralPlant: 'desc' },
      }),
      prisma.coldRoom.findMany({ where: { active: true }, orderBy: { name: 'asc' } }),
      prisma.product.findMany({
        where: { active: true },
        include: { tierPrices: canSeeCustomersAndSellingPrices },
        orderBy: { sku: 'asc' },
      }),
      canSeeCustomersAndSellingPrices
        ? prisma.customer.findMany({
            where:
              actorRole === Role.CLIENT
                ? { id: actor.customerId ?? '__none__', active: true }
                : { active: true },
            orderBy: { name: 'asc' },
          })
        : Promise.resolve([]),
      canSeeCustomersAndSellingPrices &&
      typeof prisma.customerProductPrice?.findMany === 'function'
        ? prisma.customerProductPrice.findMany({
            where:
              actorRole === Role.CLIENT
                ? { customerId: actor.customerId ?? '__none__', active: true }
                : { active: true },
            orderBy: { updatedAt: 'desc' },
          })
        : Promise.resolve([]),
    ]);

    const formattedBranches = branches.map((b) => ({
      ...b,
      retailStatus:
        b.butcheryConfig?.retailStatus ?? (b.isCentralPlant ? 'PLANT_ONLY' : 'PAUSED'),
      isMainButchery: Boolean(b.butcheryConfig?.isMainButchery),
    }));

    const sanitizedProducts = products.map((p) => ({
      ...p,
      standardCostPerKg: canSeeCosts ? p.standardCostPerKg : undefined,
      tierPrices: canSeeCustomersAndSellingPrices ? p.tierPrices : [],
    }));

    res.json({
      branches: formattedBranches,
      coldRooms,
      products: sanitizedProducts,
      customers,
      customerSpecialPrices,
    });
  } catch (err) {
    next(err);
  }
});

catalogRouter.get(
  '/profit-summary',
  requireCapability('canViewCompanyProfit'),
  async (_req, res, next) => {
    try {
      const [orders, expenses] = await Promise.all([
        prisma.order.findMany({
          where: { status: { not: 'CANCELLED' } },
          select: { subtotalKes: true, vatKes: true, totalKes: true, branchId: true },
        }),
        prisma.expenseRecord.findMany({
          select: { amountKes: true, category: true, branchId: true },
        }),
      ]);

      const totalOrderSubtotalKes = orders.reduce(
        (sum, o) => sum + Number(o.subtotalKes),
        0
      );
      const totalExpensesKes = expenses.reduce((sum, e) => sum + Number(e.amountKes), 0);

      res.json({
        totalOrderSubtotalKes,
        totalExpensesKes,
        orderCount: orders.length,
        expenseCount: expenses.length,
      });
    } catch (err) {
      next(err);
    }
  }
);

catalogRouter.post(
  '/products',
  requireCapability('canEditFinance'),
  validateBody(createProductSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const input = req.body as z.infer<typeof createProductSchema>;
      const sku = input.sku.trim().toUpperCase();

      const product = await prisma.$transaction(async (tx) => {
        const existing = await tx.product.findUnique({ where: { sku } });
        if (existing) {
          throw new AppError(409, 'DUPLICATE_SKU', `Product SKU ${sku} already exists.`);
        }

        const tiers = Object.entries(input.tierPrices ?? {}).filter(
          (entry): entry is [CustomerTier, number] =>
            typeof entry[1] === 'number' && Number(entry[1]) > 0
        );
        const created = await tx.product.create({
          data: {
            sku,
            name: input.name.trim(),
            category: input.category,
            isRawInput: input.isRawInput,
            unit: input.unit,
            unitWeightKg: input.unitWeightKg,
            standardCostPerKg: input.standardCostPerKg,
            reorderLevelKg: input.reorderLevelKg,
            taxCategory: input.taxCategory,
            etimsItemCode: input.etimsItemCode.trim().toUpperCase(),
            imageUrl: input.imageUrl?.trim() || CATEGORY_DEFAULT_IMAGE[input.category],
            ...(tiers.length > 0
              ? {
                  tierPrices: {
                    create: tiers.map(([tier, priceKes]) => ({ tier, priceKes })),
                  },
                }
              : {}),
          },
          include: { tierPrices: true },
        });

        const superRate = input.tierPrices?.KEY_SUPERMARKET;
        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'customers',
          action: 'PRODUCT_CREATED',
          summary: superRate
            ? `Added catalog cut ${created.name} (${sku}) at KSh ${superRate.toLocaleString()} supermarket rate.`
            : `Added catalog cut ${created.name} (${sku}) with prices left blank for Finance.`,
          oldValue: 'New SKU',
          newValue: `${sku} (${created.unit})`,
        });

        return created;
      });

      res.status(201).json({ product });
    } catch (err) {
      next(err);
    }
  }
);

catalogRouter.patch(
  '/products/:id/prices',
  requireCapability('canEditFinance'),
  validateBody(updatePricesSchema),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;
      const input = req.body as z.infer<typeof updatePricesSchema>;
      const tierEntries = Object.entries(input.tierPrices ?? {}).filter(
        ([, val]) => typeof val === 'number'
      ) as [CustomerTier, number][];

      if (
        input.standardCostPerKg === undefined &&
        input.reorderLevelKg === undefined &&
        tierEntries.length === 0
      ) {
        throw new AppError(400, 'NO_UPDATES_PROVIDED', 'Provide at least one price, cost, or reorder level.');
      }

      const product = await prisma.$transaction(async (tx) => {
        const existing = await tx.product.findUniqueOrThrow({
          where: { id },
          include: { tierPrices: true },
        });
        const prevStdCost = Number(existing.standardCostPerKg);
        const prevTiersSnapshot = new Map<CustomerTier, number>(
          existing.tierPrices.map((t) => [t.tier, Number(t.priceKes)])
        );

        if (input.standardCostPerKg !== undefined || input.reorderLevelKg !== undefined) {
          await tx.product.update({
            where: { id },
            data: {
              ...(input.standardCostPerKg !== undefined
                ? { standardCostPerKg: input.standardCostPerKg }
                : {}),
              ...(input.reorderLevelKg !== undefined
                ? { reorderLevelKg: input.reorderLevelKg }
                : {}),
            },
          });
        }

        const TIER_TO_PRICE_TYPE: Record<CustomerTier, PriceChangeType> = {
          [CustomerTier.INTERNAL_BRANCH]: PriceChangeType.TIER_INTERNAL_BRANCH,
          [CustomerTier.KEY_SUPERMARKET]: PriceChangeType.TIER_KEY_SUPERMARKET,
          [CustomerTier.CORPORATE_HOTEL]: PriceChangeType.TIER_CORPORATE_HOTEL,
          [CustomerTier.SMALL_BUTCHERY]: PriceChangeType.TIER_SMALL_BUTCHERY,
        };

        const historyRows: Array<{
          productId: string;
          priceType: PriceChangeType;
          oldPriceKes: number | null;
          newPriceKes: number;
          reason: string | null;
          changedById: string;
          changedByName: string;
          changedByRole: Role;
        }> = [];
        const changedSummaries: string[] = [];

        if (input.standardCostPerKg !== undefined && Number(input.standardCostPerKg) !== prevStdCost) {
          historyRows.push({
            productId: id,
            priceType: PriceChangeType.STANDARD_COST,
            oldPriceKes: prevStdCost,
            newPriceKes: Number(input.standardCostPerKg),
            reason: 'Catalog standard cost update',
            changedById: actor.sub,
            changedByName: actor.name,
            changedByRole: actor.role,
          });
          changedSummaries.push(`Cost: KSh ${prevStdCost} -> KSh ${input.standardCostPerKg}`);
        }

        for (const [tier, priceKes] of tierEntries) {
          const prevNum = prevTiersSnapshot.has(tier) ? prevTiersSnapshot.get(tier)! : null;
          if (prevNum !== Number(priceKes)) {
            historyRows.push({
              productId: id,
              priceType: TIER_TO_PRICE_TYPE[tier],
              oldPriceKes: prevNum,
              newPriceKes: Number(priceKes),
              reason: 'Catalog contract tier price update',
              changedById: actor.sub,
              changedByName: actor.name,
              changedByRole: actor.role,
            });
            changedSummaries.push(`${tier}: KSh ${prevNum ?? 0} -> KSh ${priceKes}`);
          }
          await tx.productTierPrice.upsert({
            where: { productId_tier: { productId: id, tier } },
            update: { priceKes },
            create: { productId: id, tier, priceKes },
          });
        }

        if (historyRows.length > 0 && typeof tx.priceHistory?.createMany === 'function') {
          await tx.priceHistory.createMany({ data: historyRows });
        }

        const updated = await tx.product.findUniqueOrThrow({
          where: { id },
          include: { tierPrices: true },
        });

        const oldSuper = existing.tierPrices.find((t) => t.tier === CustomerTier.KEY_SUPERMARKET)?.priceKes;
        const newSuper = updated.tierPrices.find((t) => t.tier === CustomerTier.KEY_SUPERMARKET)?.priceKes;

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'customers',
          action: 'CATALOG_PRICES_UPDATED',
          summary: `Updated pricing/cost for ${existing.name} (${existing.sku}).`,
          oldValue: `Cost KSh ${prevStdCost} · Supermarket KSh ${Number(oldSuper ?? 0).toLocaleString()}`,
          newValue:
            changedSummaries.length > 0
              ? changedSummaries.join(' · ')
              : `Supermarket KSh ${Number(newSuper ?? 0).toLocaleString()}`,
        });

        if (changedSummaries.length > 0) {
          await createRoleNotifications(tx, [
            {
              targetRole: Role.FINANCE,
              severity: NotificationSeverity.INFO,
              category: NotificationCategory.PRICING,
              actorId: actor.sub,
              actorName: actor.name,
              actionLabel: 'View Prices',
              title: `Price Updated: ${existing.name}`,
              message: `${actor.name} updated ${existing.name}: ${changedSummaries.join(', ')}.`,
              module: 'reports',
              referenceType: 'price_change',
              referenceId: existing.id,
            },
            {
              targetRole: Role.CASHIER,
              severity: NotificationSeverity.WARNING,
              category: NotificationCategory.PRICING,
              actorId: actor.sub,
              actorName: actor.name,
              actionLabel: 'View Catalog',
              title: `New Selling Price: ${existing.name}`,
              message: `${actor.name} changed prices on ${existing.name} (${changedSummaries.join(', ')}).`,
              module: 'orders',
              referenceType: 'price_change',
              referenceId: existing.id,
            },
            {
              targetRole: Role.ADMIN,
              severity: NotificationSeverity.INFO,
              category: NotificationCategory.PRICING,
              actorId: actor.sub,
              actorName: actor.name,
              actionLabel: 'View Prices',
              title: `Catalog Price Change: ${existing.name}`,
              message: `${actor.name}: ${changedSummaries.join(', ')}.`,
              module: 'reports',
              referenceType: 'price_change',
              referenceId: existing.id,
            },
          ]);
        }

        return updated;
      });

      res.json({ product });
    } catch (err) {
      next(err);
    }
  }
);

catalogRouter.patch(
  '/products/:id',
  requireCapability('canEditFinance'),
  validateBody(updateProductSchema),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;
      const input = req.body as z.infer<typeof updateProductSchema>;

      const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.product.findUniqueOrThrow({ where: { id } });
        const saved = await tx.product.update({
          where: { id },
          data: {
            ...(input.name !== undefined ? { name: input.name.trim() } : {}),
            ...(input.unit !== undefined ? { unit: input.unit } : {}),
            ...(input.unitWeightKg !== undefined ? { unitWeightKg: input.unitWeightKg } : {}),
            ...(input.reorderLevelKg !== undefined ? { reorderLevelKg: input.reorderLevelKg } : {}),
            ...(input.taxCategory !== undefined ? { taxCategory: input.taxCategory } : {}),
            ...(input.etimsItemCode !== undefined
              ? { etimsItemCode: input.etimsItemCode.trim().toUpperCase() }
              : {}),
            ...(input.active !== undefined ? { active: input.active } : {}),
          },
          include: { tierPrices: true },
        });

        if (typeof tx.priceHistory?.create === 'function') {
          await tx.priceHistory.create({
            data: {
              productId: id,
              priceType: PriceChangeType.ITEM_METADATA,
              oldPriceKes: Number(existing.standardCostPerKg),
              newPriceKes: Number(saved.standardCostPerKg),
              reason:
                input.reason?.trim() ||
                `Item updated: ${existing.name} (${existing.unit}) -> ${saved.name} (${saved.unit})`,
              changedById: actor.sub,
              changedByName: actor.name,
              changedByRole: actor.role,
            },
          });
        }

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'customers',
          action: 'PRODUCT_UPDATED',
          summary: `Updated product item ${saved.name} (${saved.unit}).`,
          oldValue: `${existing.name} (${existing.unit})`,
          newValue: `${saved.name} (${saved.unit})`,
        });

        return saved;
      });

      res.json({ product: updated });
    } catch (err) {
      next(err);
    }
  }
);

catalogRouter.get('/customer-prices', async (req, res, next) => {
  try {
    const actor = req.user!;
    const allowed =
      actor.role === Role.ADMIN ||
      actor.role === Role.FINANCE ||
      actor.role === Role.OPS ||
      actor.role === Role.CASHIER ||
      actor.role === Role.CLIENT;
    if (!allowed) {
      throw new AppError(403, 'FORBIDDEN', 'Role cannot view customer pricing.');
    }

    const requestedCustomerId =
      typeof req.query.customerId === 'string' && req.query.customerId.length > 0
        ? req.query.customerId
        : undefined;

    if (actor.role === Role.CLIENT) {
      if (!actor.customerId) {
        throw new AppError(403, 'CLIENT_NOT_LINKED', 'Your portal login is not linked to a customer.');
      }
      if (requestedCustomerId && requestedCustomerId !== actor.customerId) {
        throw new AppError(403, 'FORBIDDEN', 'Clients can only view their own special prices.');
      }
    }

    const whereCustomerId =
      actor.role === Role.CLIENT ? actor.customerId! : requestedCustomerId;

    const prices = await prisma.customerProductPrice.findMany({
      where: {
        active: true,
        ...(whereCustomerId ? { customerId: whereCustomerId } : {}),
      },
      include: {
        customer: { select: { id: true, code: true, name: true, tier: true } },
        product: { select: { id: true, sku: true, name: true, unit: true, taxCategory: true } },
      },
      orderBy: [{ customerId: 'asc' }, { updatedAt: 'desc' }],
    });

    res.json({ customerSpecialPrices: prices });
  } catch (err) {
    next(err);
  }
});

catalogRouter.put(
  '/customer-prices',
  requireCapability('canEditFinance'),
  validateBody(upsertCustomerSpecialPriceSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const input = req.body as z.infer<typeof upsertCustomerSpecialPriceSchema>;

      const result = await prisma.$transaction(async (tx) => {
        const [customer, product] = await Promise.all([
          tx.customer.findUniqueOrThrow({ where: { id: input.customerId } }),
          tx.product.findUniqueOrThrow({ where: { id: input.productId } }),
        ]);

        const existing = await tx.customerProductPrice.findUnique({
          where: {
            customerId_productId: {
              customerId: customer.id,
              productId: product.id,
            },
          },
        });
        const oldPriceKes =
          existing && existing.active ? Number(existing.unitPriceKes) : null;

        let saved;
        if (input.unitPriceKes === null) {
          saved = existing
            ? await tx.customerProductPrice.update({
                where: { id: existing.id },
                data: {
                  active: false,
                  updatedById: actor.sub,
                  updatedByName: actor.name,
                },
              })
            : null;
        } else {
          saved = await tx.customerProductPrice.upsert({
            where: {
              customerId_productId: {
                customerId: customer.id,
                productId: product.id,
              },
            },
            update: {
              unitPriceKes: input.unitPriceKes,
              active: true,
              updatedById: actor.sub,
              updatedByName: actor.name,
            },
            create: {
              customerId: customer.id,
              productId: product.id,
              unitPriceKes: input.unitPriceKes,
              active: true,
              updatedById: actor.sub,
              updatedByName: actor.name,
            },
          });
        }

        if (typeof tx.priceHistory?.create === 'function') {
          await tx.priceHistory.create({
            data: {
              productId: product.id,
              priceType: PriceChangeType.CUSTOMER_SPECIAL_PRICE,
              oldPriceKes,
              newPriceKes: input.unitPriceKes ?? 0,
              customerId: customer.id,
              customerName: customer.name,
              reason:
                input.reason?.trim() ||
                (input.unitPriceKes === null
                  ? `Cleared special price for ${customer.name} (reverted to ${customer.tier} tier)`
                  : `Special client price for ${customer.name}`),
              changedById: actor.sub,
              changedByName: actor.name,
              changedByRole: actor.role,
            },
          });
        }

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'customers',
          action: 'CUSTOMER_SPECIAL_PRICE_UPDATED',
          summary:
            input.unitPriceKes === null
              ? `Removed special price for ${customer.name} on ${product.name}.`
              : `Set special price for ${customer.name} on ${product.name} to KSh ${input.unitPriceKes.toLocaleString()}/${product.unit}.`,
          oldValue: oldPriceKes != null ? `KSh ${oldPriceKes}` : 'Tier default',
          newValue:
            input.unitPriceKes === null
              ? 'Tier default'
              : `KSh ${input.unitPriceKes}`,
        });

        await createRoleNotifications(tx, [
          {
            targetRole: Role.FINANCE,
            severity: NotificationSeverity.INFO,
            category: NotificationCategory.PRICING,
            actorId: actor.sub,
            actorName: actor.name,
            actionLabel: 'View Prices',
            title: `Client Special Price: ${customer.name}`,
            message: `${actor.name} ${input.unitPriceKes === null ? 'cleared special rate' : `set KSh ${input.unitPriceKes}/${product.unit}`} on ${product.name} for ${customer.name}.`,
            module: 'reports',
            referenceType: 'price_change',
            referenceId: product.id,
          },
          {
            targetRole: Role.ADMIN,
            severity: NotificationSeverity.INFO,
            category: NotificationCategory.PRICING,
            actorId: actor.sub,
            actorName: actor.name,
            actionLabel: 'View Prices',
            title: `Client Special Price: ${customer.name}`,
            message: `${actor.name} ${input.unitPriceKes === null ? 'cleared special rate' : `set KSh ${input.unitPriceKes}/${product.unit}`} on ${product.name} for ${customer.name}.`,
            module: 'reports',
            referenceType: 'price_change',
            referenceId: product.id,
          },
        ]);

        return saved;
      });

      res.json({ customerSpecialPrice: result });
    } catch (err) {
      next(err);
    }
  }
);

