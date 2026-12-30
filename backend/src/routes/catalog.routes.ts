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
  GOAT_LAMB: '/images/goat-lamb.jpg',
  VALUE_ADDED: '/images/value-added.jpg',
  CHICKEN: '/images/value-added.jpg',
  FISH: '/images/value-added.jpg',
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
  standardCostPerKg: z.number().positive(),
  reorderLevelKg: z.number().min(0),
  taxCategory: z.nativeEnum(TaxCategory).default(TaxCategory.EXEMPT),
  etimsItemCode: z.string().min(3).max(40),
  imageUrl: z.string().max(300).optional(),
  tierPrices: z.object({
    INTERNAL_BRANCH: z.number().positive(),
    KEY_SUPERMARKET: z.number().positive(),
    CORPORATE_HOTEL: z.number().positive(),
    SMALL_BUTCHERY: z.number().positive(),
  }),
});

const updatePricesSchema = z.object({
  standardCostPerKg: z.number().positive().optional(),
  reorderLevelKg: z.number().min(0).optional(),
  tierPrices: z
    .object({
      INTERNAL_BRANCH: z.number().positive().optional(),
      KEY_SUPERMARKET: z.number().positive().optional(),
      CORPORATE_HOTEL: z.number().positive().optional(),
      SMALL_BUTCHERY: z.number().positive().optional(),
    })
    .optional(),
});

catalogRouter.get('/overview', async (req, res, next) => {
  try {
    const actorRole = req.user!.role;
    const canSeeCosts = hasCapability(actorRole, 'canViewCompanyProfit');
    const canSeeCustomersAndSellingPrices =
      actorRole === Role.ADMIN ||
      actorRole === Role.OPS ||
      actorRole === Role.FINANCE ||
      actorRole === Role.CASHIER;

    const [branches, coldRooms, products, customers] = await Promise.all([
      prisma.branch.findMany({
        include: { butcheryConfig: { select: { retailStatus: true, isMainButchery: true } } },
        orderBy: { isCentralPlant: 'desc' },
      }),
      prisma.coldRoom.findMany({ orderBy: { name: 'asc' } }),
      prisma.product.findMany({
        where: { active: true },
        include: { tierPrices: canSeeCustomersAndSellingPrices },
        orderBy: { sku: 'asc' },
      }),
      canSeeCustomersAndSellingPrices
        ? prisma.customer.findMany({ where: { active: true }, orderBy: { name: 'asc' } })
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

        const tiers = Object.entries(input.tierPrices) as [CustomerTier, number][];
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
            tierPrices: {
              create: tiers.map(([tier, priceKes]) => ({ tier, priceKes })),
            },
          },
          include: { tierPrices: true },
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'customers',
          action: 'PRODUCT_CREATED',
          summary: `Added catalog cut ${created.name} (${sku}) at KSh ${input.tierPrices.KEY_SUPERMARKET.toLocaleString()} supermarket rate.`,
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

