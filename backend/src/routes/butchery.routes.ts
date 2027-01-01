import {
  CustomerTier,
  CutCostingMethod,
  NotificationCategory,
  NotificationSeverity,
  PriceChangeType,
  ProductCategory,
  RetailButcheryStatus,
  Role,
  SellingUnit,
  TaxCategory,
} from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { writeAuditLog } from '../lib/audit.js';
import { createRoleNotifications } from '../lib/notifications.js';
import {
  hashPassword,
  isBlockedDefaultSeedPassword,
  strongPasswordSchema,
} from '../lib/password.js';
import { prisma } from '../lib/prisma.js';
import { hasCapability } from '../lib/rbac.js';
import { extractRequestMeta } from '../lib/sessions.js';
import { requireAuth, requireCapability } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { validateBody } from '../middleware/validate.js';
import { butcheryPosRouter } from './butcheryPos.routes.js';
import { butcheryOrdersDebtsRouter } from './butcheryOrdersDebts.routes.js';
import { butcheryAnalyticsRouter } from './butcheryAnalytics.routes.js';
import { butcheryMpesaCallbackRouter, butcheryMpesaRouter } from './butcheryMpesa.routes.js';

export const butcheryRouter = Router();

// Public Daraja callback (secured by MPESA_CALLBACK_TOKEN query check)
butcheryRouter.use(butcheryMpesaCallbackRouter);

butcheryRouter.use(requireAuth);
butcheryRouter.use(butcheryPosRouter);
butcheryRouter.use(butcheryOrdersDebtsRouter);
butcheryRouter.use(butcheryAnalyticsRouter);
butcheryRouter.use(butcheryMpesaRouter);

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

const createButcheryProductSchema = z.object({
  sku: z
    .string()
    .trim()
    .min(3)
    .max(40)
    .regex(/^[A-Za-z0-9_-]+$/, 'SKU may only contain letters, numbers, dashes, and underscores'),
  name: z.string().trim().min(2).max(150),
  category: z.nativeEnum(ProductCategory),
  unit: z.nativeEnum(SellingUnit),
  unitWeightKg: z.number().positive().max(200),
  retailPriceKes: z.number().positive().max(1_000_000),
  standardCostPerKg: z.number().positive().max(1_000_000),
  costingMethod: z.nativeEnum(CutCostingMethod).default(CutCostingMethod.SALES_VALUE_ALLOCATION),
  manualRecipeCostKes: z.number().positive().max(1_000_000).nullable().optional(),
  carcassSourceProductId: z.string().trim().min(1).nullable().optional(),
  reorderLevelKg: z.number().min(0).max(100_000).default(15),
  quickSalePinned: z.boolean().default(true),
  etimsItemCode: z.string().trim().min(3).max(40).optional(),
  taxCategory: z.nativeEnum(TaxCategory).default(TaxCategory.EXEMPT),
});

const updateButcheryProductSchema = z.object({
  name: z.string().trim().min(2).max(150).optional(),
  retailPriceKes: z.number().positive().max(1_000_000).optional(),
  standardCostPerKg: z.number().positive().max(1_000_000).optional(),
  availableInButchery: z.boolean().optional(),
  costingMethod: z.nativeEnum(CutCostingMethod).optional(),
  manualRecipeCostKes: z.number().positive().max(1_000_000).nullable().optional(),
  carcassSourceProductId: z.string().trim().min(1).nullable().optional(),
  quickSalePinned: z.boolean().optional(),
  displayOrder: z.number().int().min(0).max(9999).optional(),
});

const SCALE_PROTOCOLS = [
  'MANUAL_ONLY',
  'SERIAL_CAS',
  'SERIAL_TOLEDO',
  'SERIAL_YAOHUA',
  'SERIAL_GENERIC_ASCII',
  'BARCODE_EAN13_WEIGHT',
  'SIMULATOR',
] as const;

const updateBranchConfigSchema = z.object({
  retailStatus: z.nativeEnum(RetailButcheryStatus).optional(),
  mpesaMode: z.enum(['SANDBOX', 'LIVE']).optional(),
  mpesaTillNumber: z.string().trim().max(30).nullable().optional(),
  mpesaStoreNumber: z.string().trim().max(30).nullable().optional(),
  scaleProtocol: z.enum(SCALE_PROTOCOLS).optional(),
  allowOfflineSales: z.boolean().optional(),
  notes: z.string().trim().max(400).nullable().optional(),
});

const createButcheryBranchSchema = z.object({
  code: z
    .string()
    .trim()
    .min(3)
    .max(24)
    .regex(/^[A-Za-z0-9_-]+$/, 'Branch code may only contain letters, numbers, dashes, and underscores'),
  name: z.string().trim().min(2).max(120),
  city: z.string().trim().min(2).max(80),
  address: z.string().trim().min(2).max(200),
  managerName: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(9).max(30),
  retailStatus: z
    .enum([RetailButcheryStatus.ACTIVE, RetailButcheryStatus.COMING_SOON, RetailButcheryStatus.PAUSED])
    .default(RetailButcheryStatus.ACTIVE),
  notes: z.string().trim().max(400).nullable().optional(),
});

const createSalespersonSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email(),
  phone: z.string().trim().min(9).max(30),
  password: strongPasswordSchema,
  branchId: z.string().trim().min(1),
});

const updateSalespersonSchema = z.object({
  active: z.boolean().optional(),
  branchId: z.string().trim().min(1).optional(),
  password: strongPasswordSchema.optional(),
});

const STATUS_SORT_ORDER: Record<RetailButcheryStatus, number> = {
  ACTIVE: 0,
  COMING_SOON: 1,
  PAUSED: 2,
  PLANT_ONLY: 3,
};

butcheryRouter.get(
  '/overview',
  requireCapability('canViewButcheryAnalytics'),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const isSalespersonLocked = actor.role === Role.BUTCHERY_SALESPERSON;
      const canManageSetup = hasCapability(actor.role, 'canManageButcherySetup');
      const canManageUsers = hasCapability(actor.role, 'canManageUsers');
      const canViewCosts = hasCapability(actor.role, 'canViewCompanyProfit') || canManageSetup;

      const [branches, products, rawCarcassProducts, salespersons] = await Promise.all([
        prisma.branch.findMany({
          include: { butcheryConfig: true },
          orderBy: { name: 'asc' },
        }),
        prisma.product.findMany({
          where: { active: true, isRawInput: false },
          include: {
            butcherySetting: true,
            tierPrices: true,
          },
          orderBy: { name: 'asc' },
        }),
        canManageSetup
          ? prisma.product.findMany({
              where: { active: true, isRawInput: true },
              select: {
                id: true,
                sku: true,
                name: true,
                category: true,
                standardCostPerKg: true,
              },
              orderBy: { name: 'asc' },
            })
          : Promise.resolve([]),
        canManageSetup || canManageUsers
          ? prisma.staffUser.findMany({
              where: { role: Role.BUTCHERY_SALESPERSON },
              orderBy: { createdAt: 'desc' },
              select: {
                id: true,
                name: true,
                email: true,
                phone: true,
                role: true,
                active: true,
                branchId: true,
                lastLoginAt: true,
                createdAt: true,
                branch: { select: { id: true, code: true, name: true, city: true } },
              },
            })
          : Promise.resolve([]),
      ]);

      const formattedBranches = branches
        .map((b) => {
          const cfg = b.butcheryConfig;
          const retailStatus: RetailButcheryStatus =
            cfg?.retailStatus ??
            (b.isCentralPlant ? RetailButcheryStatus.PLANT_ONLY : RetailButcheryStatus.COMING_SOON);
          return {
            id: b.id,
            code: b.code,
            name: b.name,
            city: b.city,
            address: b.address,
            phone: b.phone,
            managerName: b.managerName,
            isCentralPlant: b.isCentralPlant,
            retailStatus,
            isMainButchery: Boolean(cfg?.isMainButchery),
            mpesaMode: cfg?.mpesaMode ?? 'SANDBOX',
            mpesaTransactionType: cfg?.mpesaTransactionType ?? 'CustomerBuyGoodsOnline',
            mpesaTillNumber: cfg?.mpesaTillNumber ?? null,
            mpesaStoreNumber: cfg?.mpesaStoreNumber ?? null,
            scaleProtocol: cfg?.scaleProtocol ?? 'MANUAL_ONLY',
            allowOfflineSales: cfg?.allowOfflineSales ?? true,
            notes: cfg?.notes ?? null,
          };
        })
        .sort((a, b) => {
          if (a.isMainButchery !== b.isMainButchery) return a.isMainButchery ? -1 : 1;
          const statusDiff = STATUS_SORT_ORDER[a.retailStatus] - STATUS_SORT_ORDER[b.retailStatus];
          if (statusDiff !== 0) return statusDiff;
          return a.name.localeCompare(b.name);
        });

      const defaultActiveBranch =
        (isSalespersonLocked
          ? formattedBranches.find((b) => b.id === actor.branchId)
          : formattedBranches.find((b) => b.isMainButchery) ??
            formattedBranches.find((b) => b.retailStatus === RetailButcheryStatus.ACTIVE)) ??
        formattedBranches[0] ??
        null;

      const formattedProducts = products
        .filter((p) => (isSalespersonLocked ? p.butcherySetting?.availableInButchery !== false : true))
        .map((p) => {
          const fallbackTier =
            p.tierPrices.find((tp) => tp.tier === CustomerTier.SMALL_BUTCHERY) ?? p.tierPrices[0];
          const setting = p.butcherySetting;
          const rawRetailPrice =
            setting && setting.retailPriceKes != null
              ? Number(setting.retailPriceKes)
              : fallbackTier && Number(fallbackTier.priceKes) > 0
                ? Number(fallbackTier.priceKes)
                : null;
          const retailPriceKes = rawRetailPrice != null && rawRetailPrice > 0 ? rawRetailPrice : null;
          return {
            id: p.id,
            sku: p.sku,
            name: p.name,
            category: p.category,
            unit: p.unit,
            unitWeightKg: Number(p.unitWeightKg),
            reorderLevelKg: Number(p.reorderLevelKg),
            imageUrl: p.imageUrl || CATEGORY_DEFAULT_IMAGE[p.category],
            availableInButchery: setting?.availableInButchery ?? true,
            retailPriceKes,
            costingMethod: setting?.costingMethod ?? CutCostingMethod.SALES_VALUE_ALLOCATION,
            standardCostPerKg: canViewCosts ? Number(p.standardCostPerKg) : null,
            manualRecipeCostKes:
              canViewCosts && setting?.manualRecipeCostKes != null
                ? Number(setting.manualRecipeCostKes)
                : null,
            carcassSourceProductId: setting?.carcassSourceProductId ?? null,
            displayOrder: setting?.displayOrder ?? 100,
            quickSalePinned: setting?.quickSalePinned ?? false,
            updatedByName: setting?.updatedByName ?? null,
          };
        })
        .sort((a, b) => a.displayOrder - b.displayOrder || a.name.localeCompare(b.name));

      res.json({
        actorScope: {
          role: actor.role,
          branchId: actor.branchId,
          activeBranchId: defaultActiveBranch?.id ?? actor.branchId,
          isSalespersonLocked,
          canManageSetup,
          canManageUsers,
          canViewCosts,
        },
        branches: formattedBranches,
        products: formattedProducts,
        rawCarcassProducts: rawCarcassProducts.map((r) => ({
          id: r.id,
          sku: r.sku,
          name: r.name,
          category: r.category,
          standardCostPerKg: Number(r.standardCostPerKg),
        })),
        salespersons,
      });
    } catch (err) {
      next(err);
    }
  }
);

butcheryRouter.post(
  '/products',
  requireCapability('canManageButcherySetup'),
  validateBody(createButcheryProductSchema),
  async (req, res, next) => {
    try {
      const data = req.body as z.infer<typeof createButcheryProductSchema>;
      const actor = req.user!;
      const normalizedSku = data.sku.toUpperCase();

      const existing = await prisma.product.findUnique({ where: { sku: normalizedSku } });
      if (existing) {
        throw new AppError(409, 'DUPLICATE_SKU', `Product SKU ${normalizedSku} already exists.`);
      }

      if (data.carcassSourceProductId) {
        const carcass = await prisma.product.findUnique({
          where: { id: data.carcassSourceProductId },
          select: { id: true, isRawInput: true },
        });
        if (!carcass || !carcass.isRawInput) {
          throw new AppError(
            400,
            'INVALID_CARCASS_SOURCE',
            'Selected carcass source must be a raw carcass input product.'
          );
        }
      }

      const created = await prisma.$transaction(async (tx) => {
        const product = await tx.product.create({
          data: {
            sku: normalizedSku,
            name: data.name,
            category: data.category,
            isRawInput: false,
            unit: data.unit,
            unitWeightKg: data.unitWeightKg,
            standardCostPerKg: data.standardCostPerKg,
            reorderLevelKg: data.reorderLevelKg,
            taxCategory: data.taxCategory,
            etimsItemCode: data.etimsItemCode || `VB-${normalizedSku}`.slice(0, 40),
            imageUrl: CATEGORY_DEFAULT_IMAGE[data.category],
            active: true,
            tierPrices: {
              create: [
                { tier: CustomerTier.INTERNAL_BRANCH, priceKes: Math.round(data.retailPriceKes * 0.9) },
                { tier: CustomerTier.KEY_SUPERMARKET, priceKes: Math.round(data.retailPriceKes * 0.95) },
                { tier: CustomerTier.CORPORATE_HOTEL, priceKes: Math.round(data.retailPriceKes * 0.97) },
                { tier: CustomerTier.SMALL_BUTCHERY, priceKes: data.retailPriceKes },
              ],
            },
          },
        });

        const setting = await tx.butcheryProductSetting.create({
          data: {
            productId: product.id,
            availableInButchery: true,
            retailPriceKes: data.retailPriceKes,
            costingMethod: data.costingMethod,
            manualRecipeCostKes:
              data.costingMethod === CutCostingMethod.MANUAL_RECIPE
                ? data.manualRecipeCostKes ?? data.standardCostPerKg
                : data.manualRecipeCostKes ?? null,
            carcassSourceProductId: data.carcassSourceProductId ?? null,
            quickSalePinned: data.quickSalePinned,
            updatedByName: actor.name,
          },
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'butchery',
          action: 'BUTCHERY_PRODUCT_CREATED',
          summary: `Added retail product ${product.name} (${product.sku}) at KES ${data.retailPriceKes}/${product.unit}.`,
          oldValue: 'None',
          newValue: `${product.sku} · ${product.category} · KES ${data.retailPriceKes}/${product.unit} · ${data.costingMethod}`,
        });

        return { product, setting };
      });

      res.status(201).json({
        product: {
          id: created.product.id,
          sku: created.product.sku,
          name: created.product.name,
          category: created.product.category,
          unit: created.product.unit,
          unitWeightKg: Number(created.product.unitWeightKg),
          reorderLevelKg: Number(created.product.reorderLevelKg),
          imageUrl: created.product.imageUrl,
          availableInButchery: created.setting.availableInButchery,
          retailPriceKes: Number(created.setting.retailPriceKes),
          costingMethod: created.setting.costingMethod,
          standardCostPerKg: Number(created.product.standardCostPerKg),
          manualRecipeCostKes:
            created.setting.manualRecipeCostKes != null
              ? Number(created.setting.manualRecipeCostKes)
              : null,
          carcassSourceProductId: created.setting.carcassSourceProductId,
          displayOrder: created.setting.displayOrder,
          quickSalePinned: created.setting.quickSalePinned,
          updatedByName: created.setting.updatedByName,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

butcheryRouter.patch(
  '/products/:productId',
  requireCapability('canManageButcherySetup'),
  validateBody(updateButcheryProductSchema),
  async (req, res, next) => {
    try {
      const data = req.body as z.infer<typeof updateButcheryProductSchema>;
      const actor = req.user!;
      const { productId } = req.params;

      const existing = await prisma.product.findUnique({
        where: { id: productId },
        include: { butcherySetting: true, tierPrices: true },
      });
      if (!existing || existing.isRawInput) {
        throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Retail butchery product not found.');
      }

      if (data.carcassSourceProductId) {
        const carcass = await prisma.product.findUnique({
          where: { id: data.carcassSourceProductId },
          select: { id: true, isRawInput: true },
        });
        if (!carcass || !carcass.isRawInput) {
          throw new AppError(
            400,
            'INVALID_CARCASS_SOURCE',
            'Selected carcass source must be a raw carcass input product.'
          );
        }
      }

      const currentRetailPrice: number | null =
        existing.butcherySetting && existing.butcherySetting.retailPriceKes != null
          ? Number(existing.butcherySetting.retailPriceKes)
          : existing.tierPrices.find((t) => t.tier === CustomerTier.SMALL_BUTCHERY)?.priceKes != null
            ? Number(existing.tierPrices.find((t) => t.tier === CustomerTier.SMALL_BUTCHERY)!.priceKes)
            : null;

      const nextRetailPrice: number | null = data.retailPriceKes ?? currentRetailPrice;

      const updated = await prisma.$transaction(async (tx) => {
        if (data.name !== undefined || data.standardCostPerKg !== undefined) {
          await tx.product.update({
            where: { id: productId },
            data: {
              ...(data.name !== undefined ? { name: data.name } : {}),
              ...(data.standardCostPerKg !== undefined
                ? { standardCostPerKg: data.standardCostPerKg }
                : {}),
            },
          });
        }

        if (data.retailPriceKes !== undefined) {
          await tx.productTierPrice.upsert({
            where: {
              productId_tier: { productId, tier: CustomerTier.SMALL_BUTCHERY },
            },
            update: { priceKes: data.retailPriceKes },
            create: {
              productId,
              tier: CustomerTier.SMALL_BUTCHERY,
              priceKes: data.retailPriceKes,
            },
          });
        }

        const setting = await tx.butcheryProductSetting.upsert({
          where: { productId },
          update: {
            ...(data.retailPriceKes !== undefined ? { retailPriceKes: data.retailPriceKes } : {}),
            ...(data.availableInButchery !== undefined
              ? { availableInButchery: data.availableInButchery }
              : {}),
            ...(data.costingMethod !== undefined ? { costingMethod: data.costingMethod } : {}),
            ...(data.manualRecipeCostKes !== undefined
              ? { manualRecipeCostKes: data.manualRecipeCostKes }
              : {}),
            ...(data.carcassSourceProductId !== undefined
              ? { carcassSourceProductId: data.carcassSourceProductId }
              : {}),
            ...(data.quickSalePinned !== undefined
              ? { quickSalePinned: data.quickSalePinned }
              : {}),
            ...(data.displayOrder !== undefined ? { displayOrder: data.displayOrder } : {}),
            updatedByName: actor.name,
          },
          create: {
            productId,
            retailPriceKes: nextRetailPrice,
            availableInButchery: data.availableInButchery ?? true,
            costingMethod: data.costingMethod ?? CutCostingMethod.SALES_VALUE_ALLOCATION,
            manualRecipeCostKes: data.manualRecipeCostKes ?? null,
            carcassSourceProductId: data.carcassSourceProductId ?? null,
            quickSalePinned: data.quickSalePinned ?? false,
            displayOrder: data.displayOrder ?? 100,
            updatedByName: actor.name,
          },
        });

        const priceHistoryEntries: Array<{
          productId: string;
          priceType: PriceChangeType;
          oldPriceKes: number | null;
          newPriceKes: number;
          reason: string | null;
          changedById: string;
          changedByName: string;
          changedByRole: Role;
        }> = [];
        const auditDeltas: string[] = [];

        if (data.retailPriceKes !== undefined && Number(data.retailPriceKes) !== currentRetailPrice) {
          priceHistoryEntries.push({
            productId,
            priceType: PriceChangeType.RETAIL_PRICE,
            oldPriceKes: currentRetailPrice,
            newPriceKes: Number(data.retailPriceKes),
            reason: 'Retail butchery price update',
            changedById: actor.sub,
            changedByName: actor.name,
            changedByRole: actor.role,
          });
          auditDeltas.push(
            `Retail: ${currentRetailPrice != null ? `KSh ${currentRetailPrice}` : 'Unpriced'} -> KSh ${data.retailPriceKes}`
          );
        }
        const prevStdCost = Number(existing.standardCostPerKg);
        if (data.standardCostPerKg !== undefined && Number(data.standardCostPerKg) !== prevStdCost) {
          priceHistoryEntries.push({
            productId,
            priceType: PriceChangeType.STANDARD_COST,
            oldPriceKes: prevStdCost,
            newPriceKes: Number(data.standardCostPerKg),
            reason: 'Retail catalog cost update',
            changedById: actor.sub,
            changedByName: actor.name,
            changedByRole: actor.role,
          });
          auditDeltas.push(`Std Cost: KSh ${prevStdCost} -> KSh ${data.standardCostPerKg}`);
        }
        const prevRecipeCost =
          existing.butcherySetting?.manualRecipeCostKes != null
            ? Number(existing.butcherySetting.manualRecipeCostKes)
            : null;
        if (
          data.manualRecipeCostKes !== undefined &&
          data.manualRecipeCostKes !== null &&
          Number(data.manualRecipeCostKes) !== prevRecipeCost
        ) {
          priceHistoryEntries.push({
            productId,
            priceType: PriceChangeType.MANUAL_RECIPE_COST,
            oldPriceKes: prevRecipeCost,
            newPriceKes: Number(data.manualRecipeCostKes),
            reason: 'Manual recipe cost update',
            changedById: actor.sub,
            changedByName: actor.name,
            changedByRole: actor.role,
          });
          auditDeltas.push(`Recipe Cost: KSh ${prevRecipeCost ?? 0} -> KSh ${data.manualRecipeCostKes}`);
        }

        if (priceHistoryEntries.length > 0 && typeof tx.priceHistory?.createMany === 'function') {
          await tx.priceHistory.createMany({ data: priceHistoryEntries });
        }

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'butchery',
          action: 'BUTCHERY_PRODUCT_UPDATED',
          summary: `Updated retail settings for ${data.name ?? existing.name} (${existing.sku}).`,
          oldValue: `KES ${currentRetailPrice}/${existing.unit}`,
          newValue:
            auditDeltas.length > 0
              ? auditDeltas.join(' · ')
              : `KES ${Number(setting.retailPriceKes)}/${existing.unit} · available=${setting.availableInButchery} · ${setting.costingMethod}`,
        });

        if (auditDeltas.length > 0) {
          await createRoleNotifications(tx, [
            {
              targetRole: Role.BUTCHERY_SALESPERSON,
              severity: NotificationSeverity.WARNING,
              category: NotificationCategory.PRICING,
              actorId: actor.sub,
              actorName: actor.name,
              actionLabel: 'Check Counter Prices',
              title: `Retail Price Updated: ${data.name ?? existing.name}`,
              message: `Main Office (${actor.name}) updated ${data.name ?? existing.name}: ${auditDeltas.join(', ')}.`,
              module: 'butchery_hub',
              referenceType: 'price_change',
              referenceId: productId,
            },
            {
              targetRole: Role.FINANCE,
              severity: NotificationSeverity.INFO,
              category: NotificationCategory.PRICING,
              actorId: actor.sub,
              actorName: actor.name,
              actionLabel: 'View Price History',
              title: `Butchery Price Changed: ${data.name ?? existing.name}`,
              message: `${actor.name}: ${auditDeltas.join(', ')}.`,
              module: 'reports',
              referenceType: 'price_change',
              referenceId: productId,
            },
          ]);
        }

        return setting;
      });

      res.json({
        productId,
        retailPriceKes: updated.retailPriceKes != null ? Number(updated.retailPriceKes) : null,
        availableInButchery: updated.availableInButchery,
        costingMethod: updated.costingMethod,
        manualRecipeCostKes:
          updated.manualRecipeCostKes != null ? Number(updated.manualRecipeCostKes) : null,
        carcassSourceProductId: updated.carcassSourceProductId,
        quickSalePinned: updated.quickSalePinned,
        displayOrder: updated.displayOrder,
        updatedByName: updated.updatedByName,
      });
    } catch (err) {
      next(err);
    }
  }
);

butcheryRouter.post(
  '/branches',
  requireCapability('canManageButcherySetup'),
  validateBody(createButcheryBranchSchema),
  async (req, res, next) => {
    try {
      const data = req.body as z.infer<typeof createButcheryBranchSchema>;
      const actor = req.user!;
      const normalizedCode = data.code.toUpperCase();

      const existing = await prisma.branch.findUnique({ where: { code: normalizedCode } });
      if (existing) {
        throw new AppError(409, 'DUPLICATE_BRANCH_CODE', `Branch code ${normalizedCode} already exists.`);
      }

      const created = await prisma.$transaction(async (tx) => {
        const branch = await tx.branch.create({
          data: {
            code: normalizedCode,
            name: data.name,
            city: data.city,
            isCentralPlant: false,
            address: data.address,
            managerName: data.managerName,
            phone: data.phone,
            butcheryConfig: {
              create: {
                retailStatus: data.retailStatus,
                isMainButchery: false,
                mpesaMode: 'SANDBOX',
                mpesaTransactionType: 'CustomerBuyGoodsOnline',
                scaleProtocol: 'MANUAL_ONLY',
                allowOfflineSales: true,
                notes: data.notes ?? null,
              },
            },
            coldRooms: {
              create: {
                name: `${data.name} Cold Counter`,
                zoneType: 'DISPATCH_CHILLER',
                targetTempC: 2.0,
                currentTempC: 2.0,
                humidityPct: 82,
                capacityKg: 3000,
                status: 'optimal',
              },
            },
          },
          include: { butcheryConfig: true },
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'butchery',
          action: 'BUTCHERY_BRANCH_CREATED',
          summary: `Added retail butchery ${branch.name} (${branch.code}, ${branch.city}) with status ${data.retailStatus}.`,
          oldValue: 'New Butchery',
          newValue: `${branch.code} · ${data.retailStatus}`,
        });

        return branch;
      });

      res.status(201).json({ branch: created });
    } catch (err) {
      next(err);
    }
  }
);

butcheryRouter.patch(
  '/branches/:branchId',
  requireCapability('canManageButcherySetup'),
  validateBody(updateBranchConfigSchema),
  async (req, res, next) => {
    try {
      const data = req.body as z.infer<typeof updateBranchConfigSchema>;
      const actor = req.user!;
      const { branchId } = req.params;

      if (data.mpesaMode === 'LIVE') {
        throw new AppError(
          400,
          'LIVE_TILL_LOCKED',
          'Live M-Pesa till activation stays locked until Phase 6 and explicit owner GO.'
        );
      }

      const branch = await prisma.branch.findUnique({
        where: { id: branchId },
        include: { butcheryConfig: true },
      });
      if (!branch) {
        throw new AppError(404, 'BRANCH_NOT_FOUND', 'Branch not found.');
      }

      if (branch.isCentralPlant && data.retailStatus && data.retailStatus !== RetailButcheryStatus.PLANT_ONLY) {
        throw new AppError(
          400,
          'PLANT_BRANCH_IMMUTABLE',
          'Central processing plant stays PLANT_ONLY and supplies retail butcheries.'
        );
      }

      const prevStatus =
        branch.butcheryConfig?.retailStatus ??
        (branch.isCentralPlant ? RetailButcheryStatus.PLANT_ONLY : RetailButcheryStatus.COMING_SOON);

      const updated = await prisma.$transaction(async (tx) => {
        const cfg = await tx.butcheryBranchConfig.upsert({
          where: { branchId },
          update: {
            ...(data.retailStatus !== undefined ? { retailStatus: data.retailStatus } : {}),
            ...(data.mpesaMode !== undefined ? { mpesaMode: data.mpesaMode } : {}),
            ...(data.mpesaTillNumber !== undefined ? { mpesaTillNumber: data.mpesaTillNumber } : {}),
            ...(data.mpesaStoreNumber !== undefined
              ? { mpesaStoreNumber: data.mpesaStoreNumber }
              : {}),
            ...(data.scaleProtocol !== undefined ? { scaleProtocol: data.scaleProtocol } : {}),
            ...(data.allowOfflineSales !== undefined
              ? { allowOfflineSales: data.allowOfflineSales }
              : {}),
            ...(data.notes !== undefined ? { notes: data.notes } : {}),
          },
          create: {
            branchId,
            retailStatus: data.retailStatus ?? prevStatus,
            isMainButchery: branch.code === 'GLG-MAIN',
            mpesaMode: data.mpesaMode ?? 'SANDBOX',
            mpesaTransactionType: 'CustomerBuyGoodsOnline',
            mpesaTillNumber: data.mpesaTillNumber ?? null,
            mpesaStoreNumber: data.mpesaStoreNumber ?? null,
            scaleProtocol: data.scaleProtocol ?? 'MANUAL_ONLY',
            allowOfflineSales: data.allowOfflineSales ?? true,
            notes: data.notes ?? null,
          },
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'butchery',
          action: 'BUTCHERY_BRANCH_UPDATED',
          summary: `Updated butchery rollout settings for ${branch.name} (${branch.code}).`,
          oldValue: prevStatus,
          newValue: `${cfg.retailStatus} · mpesa=${cfg.mpesaMode} · scale=${cfg.scaleProtocol}`,
        });

        return cfg;
      });

      res.json({ branchConfig: updated });
    } catch (err) {
      next(err);
    }
  }
);

butcheryRouter.post(
  '/salespersons',
  requireCapability('canManageUsers'),
  validateBody(createSalespersonSchema),
  async (req, res, next) => {
    try {
      const data = req.body as z.infer<typeof createSalespersonSchema>;
      const actor = req.user!;
      if (isBlockedDefaultSeedPassword(data.password)) {
        throw new AppError(
          400,
          'WEAK_OR_REUSED_PASSWORD',
          'Choose a unique personal password instead of the default onboarding password.'
        );
      }
      const email = data.email.toLowerCase();

      const [existingEmail, branch] = await Promise.all([
        prisma.staffUser.findUnique({ where: { email } }),
        prisma.branch.findUnique({
          where: { id: data.branchId },
          include: { butcheryConfig: true },
        }),
      ]);

      if (existingEmail) {
        throw new AppError(409, 'EMAIL_EXISTS', `Staff email ${email} is already registered.`);
      }
      if (!branch) {
        throw new AppError(404, 'BRANCH_NOT_FOUND', 'Selected retail branch does not exist.');
      }
      if (branch.butcheryConfig?.retailStatus !== RetailButcheryStatus.ACTIVE) {
        throw new AppError(
          400,
          'BRANCH_NOT_ACTIVE',
          `${branch.name} is marked ${branch.butcheryConfig?.retailStatus ?? 'COMING_SOON'}. Assign salespersons to an ACTIVE retail branch (e.g. Gilgil Main Butchery).`
        );
      }

      const passwordHash = await hashPassword(data.password);

      const created = await prisma.$transaction(async (tx) => {
        const user = await tx.staffUser.create({
          data: {
            name: data.name,
            email,
            phone: data.phone,
            passwordHash,
            role: Role.BUTCHERY_SALESPERSON,
            branchId: branch.id,
            active: true,
          },
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            role: true,
            active: true,
            branchId: true,
            lastLoginAt: true,
            createdAt: true,
            branch: { select: { id: true, code: true, name: true, city: true } },
          },
        });

        const meta = extractRequestMeta(req);
        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'butchery',
          action: 'BUTCHERY_SALESPERSON_CREATED',
          summary: `Created Butchery Salesperson ${user.name} for ${branch.name}.`,
          oldValue: 'None',
          newValue: `${user.email} (${branch.code})`,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          sessionId: req.authSession?.id,
        });

        return user;
      });

      res.status(201).json({ salesperson: created });
    } catch (err) {
      next(err);
    }
  }
);

butcheryRouter.patch(
  '/salespersons/:userId',
  requireCapability('canManageUsers'),
  validateBody(updateSalespersonSchema),
  async (req, res, next) => {
    try {
      const data = req.body as z.infer<typeof updateSalespersonSchema>;
      const actor = req.user!;
      const { userId } = req.params;
      if (data.password && isBlockedDefaultSeedPassword(data.password)) {
        throw new AppError(
          400,
          'WEAK_OR_REUSED_PASSWORD',
          'Choose a unique personal password instead of the default onboarding password.'
        );
      }

      const target = await prisma.staffUser.findUnique({
        where: { id: userId },
        include: { branch: { select: { code: true, name: true } } },
      });
      if (!target || target.role !== Role.BUTCHERY_SALESPERSON) {
        throw new AppError(404, 'SALESPERSON_NOT_FOUND', 'Butchery salesperson account not found.');
      }

      if (data.branchId) {
        const nextBranch = await prisma.branch.findUnique({
          where: { id: data.branchId },
          include: { butcheryConfig: true },
        });
        if (!nextBranch || nextBranch.butcheryConfig?.retailStatus !== RetailButcheryStatus.ACTIVE) {
          throw new AppError(
            400,
            'BRANCH_NOT_ACTIVE',
            'Butchery salespersons can only be assigned to an ACTIVE retail branch.'
          );
        }
      }

      const nextPasswordHash = data.password ? await hashPassword(data.password) : undefined;

      const updated = await prisma.$transaction(async (tx) => {
        const user = await tx.staffUser.update({
          where: { id: userId },
          data: {
            ...(data.active !== undefined ? { active: data.active } : {}),
            ...(data.branchId !== undefined ? { branchId: data.branchId } : {}),
            ...(nextPasswordHash ? { passwordHash: nextPasswordHash } : {}),
          },
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            role: true,
            active: true,
            branchId: true,
            lastLoginAt: true,
            branch: { select: { id: true, code: true, name: true, city: true } },
          },
        });

        if (data.active === false || nextPasswordHash) {
          await tx.authSession.updateMany({
            where: { userId, revokedAt: null },
            data: {
              revokedAt: new Date(),
              revokedReason: data.active === false ? 'USER_DEACTIVATED' : 'PASSWORD_RESET_BY_ADMIN',
            },
          });
        }

        const meta = extractRequestMeta(req);
        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'butchery',
          action: 'BUTCHERY_SALESPERSON_UPDATED',
          summary: `Updated Butchery Salesperson ${user.name}${nextPasswordHash ? ' (password updated)' : ''}.`,
          oldValue: `active=${target.active}, branch=${target.branch.code}`,
          newValue: `active=${user.active}, branch=${user.branch.code}`,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          sessionId: req.authSession?.id,
        });

        return user;
      });

      res.json({ salesperson: updated });
    } catch (err) {
      next(err);
    }
  }
);

