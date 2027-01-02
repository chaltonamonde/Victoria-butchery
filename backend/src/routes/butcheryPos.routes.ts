import {
  ButcheryLossReason,
  ButcheryPaymentMethod,
  ButcherySaleSyncState,
  CustomerTier,
  CutCostingMethod,
  DocumentStatus,
  Prisma,
  RetailButcheryStatus,
  Role,
  SellingUnit,
  StoreMovementType,
} from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { GL_CODES, postDoubleEntry } from '../lib/accounting.js';
import { writeAuditLog } from '../lib/audit.js';
import { assertPeriodOpen } from '../lib/financialPeriods.js';
import { createRoleNotification } from '../lib/notifications.js';
import { prisma } from '../lib/prisma.js';
import { hasCapability } from '../lib/rbac.js';
import {
  lockBatchesForUpdate,
  lockRowForUpdate,
  nextButcheryEodCode,
  nextButcheryLossCode,
  nextButcheryPosReceipt,
} from '../lib/sequences.js';
import { getNairobiDateKey } from '../lib/sessions.js';
import { requireCapability } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { validateBody } from '../middleware/validate.js';

export const butcheryPosRouter = Router();

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function quantityToWeightKg(unit: SellingUnit, quantity: number, unitWeightKg: number): number {
  if (unit === SellingUnit.KG) return round3(quantity);
  return round3(quantity * Math.max(0.001, unitWeightKg));
}

function weightKgToQuantity(unit: SellingUnit, weightKg: number, unitWeightKg: number): number {
  if (unit === SellingUnit.KG) return round3(weightKg);
  return round3(weightKg / Math.max(0.001, unitWeightKg));
}

function getNairobiDayBounds(dateKey: string): { start: Date; end: Date } {
  // Africa/Nairobi is fixed UTC+03:00
  const start = new Date(`${dateKey}T00:00:00.000+03:00`);
  const end = new Date(`${dateKey}T23:59:59.999+03:00`);
  return { start, end };
}

async function resolveScopedBranch(
  actor: { role: Role; branchId: string },
  requestedBranchId?: string
) {
  const isSalespersonLocked = actor.role === Role.BUTCHERY_SALESPERSON;
  let targetBranchId = isSalespersonLocked ? actor.branchId : requestedBranchId;

  if (!targetBranchId) {
    const mainCfg = await prisma.butcheryBranchConfig.findFirst({
      where: { isMainButchery: true },
      select: { branchId: true },
    });
    targetBranchId = mainCfg?.branchId ?? actor.branchId;
  }

  const branch = await prisma.branch.findUnique({
    where: { id: targetBranchId },
    include: { butcheryConfig: true },
  });
  if (!branch) {
    throw new AppError(404, 'BRANCH_NOT_FOUND', 'Target retail branch was not found.');
  }
  return branch;
}

async function deductBranchStockFefo(
  tx: Prisma.TransactionClient,
  branchId: string,
  productId: string,
  requiredWeightKg: number,
  allowShortfall: boolean
): Promise<{ deductedKg: number; weightedAvgCostPerKg: number; firstBatchId: string | null }> {
  await lockBatchesForUpdate(tx, { productId, branchId });
  const batches = await tx.stockBatch.findMany({
    where: {
      branchId,
      productId,
      remainingKg: { gt: 0 },
    },
    orderBy: [{ expiryDate: 'asc' }, { receivedDate: 'asc' }],
  });

  const availableKg = round3(batches.reduce((sum, b) => sum + Number(b.remainingKg), 0));
  if (!allowShortfall && availableKg + 0.001 < requiredWeightKg) {
    throw new AppError(
      400,
      'INSUFFICIENT_BRANCH_STOCK',
      `Insufficient stock at counter (${availableKg.toFixed(2)} kg available, ${requiredWeightKg.toFixed(2)} kg requested). Receive stock first.`
    );
  }

  let leftToDeduct = requiredWeightKg;
  let totalCost = 0;
  let totalDeducted = 0;
  let firstBatchId: string | null = null;

  for (const batch of batches) {
    if (leftToDeduct <= 0.0005) break;
    const avail = Number(batch.remainingKg);
    const take = Math.min(avail, leftToDeduct);
    const nextRem = Math.max(0, round3(avail - take));

    await tx.stockBatch.update({
      where: { id: batch.id },
      data: { remainingKg: nextRem },
    });

    if (!firstBatchId) firstBatchId = batch.id;
    totalCost += take * Number(batch.unitCostPerKg);
    totalDeducted += take;
    leftToDeduct = round3(leftToDeduct - take);
  }

  return {
    deductedKg: round3(totalDeducted),
    weightedAvgCostPerKg: totalDeducted > 0 ? round2(totalCost / totalDeducted) : 0,
    firstBatchId,
  };
}

const createSaleSchema = z.object({
  clientReceiptId: z.string().trim().min(6).max(120),
  branchId: z.string().trim().min(1).optional(),
  paymentMethod: z.nativeEnum(ButcheryPaymentMethod),
  customerId: z.string().trim().min(1).nullable().optional(),
  cashKes: z.number().min(0).optional(),
  mpesaKes: z.number().min(0).optional(),
  creditKes: z.number().min(0).optional(),
  mpesaReceiptCode: z.string().trim().max(60).nullable().optional(),
  mpesaPhone: z.string().trim().max(30).nullable().optional(),
  syncState: z.nativeEnum(ButcherySaleSyncState).default(ButcherySaleSyncState.SYNCED_LIVE),
  offlineCreatedAt: z.string().datetime().nullable().optional(),
  notes: z.string().trim().max(400).nullable().optional(),
  items: z
    .array(
      z.object({
        productId: z.string().trim().min(1),
        quantity: z.number().positive().max(10_000),
        scaleMeasured: z.boolean().default(false),
      })
    )
    .min(1, 'Add at least one item to complete a sale.')
    .max(50),
});

const receiveStockSchema = z.object({
  branchId: z.string().trim().min(1).optional(),
  productId: z.string().trim().min(1),
  quantity: z.number().positive().max(50_000),
  sourceType: z
    .enum(['central_plant_transfer', 'local_poultry_delivery', 'butchery_kitchen_pot', 'direct_supplier'])
    .default('central_plant_transfer'),
  expiryDays: z.number().int().min(1).max(120).default(5),
  unitCostPerKg: z.number().positive().max(1_000_000).optional(),
  qualityGrade: z.string().trim().min(2).max(80).default('Grade A Fresh'),
  notes: z.string().trim().max(300).optional(),
});

const recordLossSchema = z.object({
  branchId: z.string().trim().min(1).optional(),
  productId: z.string().trim().min(1),
  reason: z.nativeEnum(ButcheryLossReason),
  quantity: z.number().positive().max(10_000),
  notes: z.string().trim().max(300).optional(),
});

const submitEodCountSchema = z.object({
  branchId: z.string().trim().min(1).optional(),
  reconcileStock: z.boolean().default(true),
  notes: z.string().trim().max(400).optional(),
  lines: z
    .array(
      z.object({
        productId: z.string().trim().min(1),
        physicalQty: z.number().min(0).max(50_000),
        notes: z.string().trim().max(200).optional(),
      })
    )
    .min(1, 'Enter at least one counted product line.')
    .max(100),
});

butcheryPosRouter.get(
  '/pos-state',
  requireCapability('canViewButcheryAnalytics'),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const canViewCosts =
        hasCapability(actor.role, 'canViewCompanyProfit') ||
        hasCapability(actor.role, 'canManageButcherySetup');
      const requestedBranchId =
        typeof req.query.branchId === 'string' && req.query.branchId.trim()
          ? req.query.branchId.trim()
          : undefined;

      const branch = await resolveScopedBranch(actor, requestedBranchId);
      const dateKey = getNairobiDateKey();
      const { start: dayStart, end: dayEnd } = getNairobiDayBounds(dateKey);

      const [
        products,
        batches,
        creditCustomers,
        recentSales,
        todaySales,
        recentLosses,
        recentEodCounts,
        incomingPlantTransfers,
      ] = await Promise.all([
        prisma.product.findMany({
          where: { active: true, isRawInput: false },
          select: { id: true, sku: true, name: true, unit: true, unitWeightKg: true, reorderLevelKg: true },
        }),
        prisma.stockBatch.findMany({
          where: { branchId: branch.id, remainingKg: { gt: 0 } },
          include: {
            product: { select: { id: true, sku: true, name: true, unit: true, unitWeightKg: true } },
          },
          orderBy: [{ expiryDate: 'asc' }, { receivedDate: 'desc' }],
        }),
        prisma.customer.findMany({
          where: { active: true, creditLimitKes: { gt: 0 } },
          orderBy: { name: 'asc' },
          select: {
            id: true,
            code: true,
            name: true,
            phone: true,
            tier: true,
            city: true,
            branchId: true,
            creditLimitKes: true,
            currentBalanceKes: true,
            overdueDays: true,
          },
        }),
        prisma.butcherySale.findMany({
          where: { branchId: branch.id },
          include: { items: true },
          orderBy: { soldAt: 'desc' },
          take: 40,
        }),
        prisma.butcherySale.findMany({
          where: { branchId: branch.id, soldAt: { gte: dayStart, lte: dayEnd } },
          select: {
            cashKes: true,
            mpesaKes: true,
            creditKes: true,
            totalKes: true,
            estimatedCogsKes: true,
            totalWeightKg: true,
          },
        }),
        prisma.butcheryLossRecord.findMany({
          where: { branchId: branch.id },
          include: { product: { select: { sku: true, name: true } } },
          orderBy: { recordedAt: 'desc' },
          take: 30,
        }),
        prisma.butcheryEndOfDayCount.findMany({
          where: { branchId: branch.id },
          include: { lines: true },
          orderBy: { countedAt: 'desc' },
          take: 14,
        }),
        prisma.storeMovement.findMany({
          where: {
            movementType: {
              in: [StoreMovementType.STORE_TO_BUTCHERY, StoreMovementType.PRODUCTION_TO_BUTCHERY],
            },
            targetBranchId: branch.id,
          },
          orderBy: { createdAt: 'desc' },
          take: 30,
        }),
      ]);

      const stockMap = new Map<
        string,
        {
          productId: string;
          remainingKg: number;
          availableQty: number;
          unit: SellingUnit;
          batchCount: number;
          earliestExpiryDate: string | null;
          isLowStock: boolean;
        }
      >();

      for (const p of products) {
        stockMap.set(p.id, {
          productId: p.id,
          remainingKg: 0,
          availableQty: 0,
          unit: p.unit,
          batchCount: 0,
          earliestExpiryDate: null,
          isLowStock: false,
        });
      }

      for (const b of batches) {
        const entry = stockMap.get(b.productId);
        if (!entry) continue;
        entry.remainingKg = round3(entry.remainingKg + Number(b.remainingKg));
        entry.batchCount += 1;
        const expIso = b.expiryDate.toISOString();
        if (!entry.earliestExpiryDate || expIso < entry.earliestExpiryDate) {
          entry.earliestExpiryDate = expIso;
        }
      }

      const productById = new Map(products.map((p) => [p.id, p]));
      for (const entry of stockMap.values()) {
        const p = productById.get(entry.productId);
        if (!p) continue;
        entry.availableQty = weightKgToQuantity(p.unit, entry.remainingKg, Number(p.unitWeightKg));
        entry.isLowStock = entry.remainingKg <= Number(p.reorderLevelKg);
      }

      const todayLosses = recentLosses.filter(
        (l) => l.recordedAt >= dayStart && l.recordedAt <= dayEnd
      );

      const todaySummary = {
        dateKey,
        receiptsCount: todaySales.length,
        totalSalesKes: round2(todaySales.reduce((s, x) => s + Number(x.totalKes), 0)),
        cashKes: round2(todaySales.reduce((s, x) => s + Number(x.cashKes), 0)),
        mpesaKes: round2(todaySales.reduce((s, x) => s + Number(x.mpesaKes), 0)),
        creditKes: round2(todaySales.reduce((s, x) => s + Number(x.creditKes), 0)),
        totalWeightKg: round3(todaySales.reduce((s, x) => s + Number(x.totalWeightKg), 0)),
        estimatedCogsKes: canViewCosts
          ? round2(todaySales.reduce((s, x) => s + Number(x.estimatedCogsKes), 0))
          : null,
        lossesKg: round3(todayLosses.reduce((s, x) => s + Number(x.weightKg), 0)),
        lossesValueKes: canViewCosts
          ? round2(todayLosses.reduce((s, x) => s + Number(x.estimatedLossKes), 0))
          : null,
      };

      res.json({
        branch: {
          id: branch.id,
          code: branch.code,
          name: branch.name,
          retailStatus: branch.butcheryConfig?.retailStatus ?? RetailButcheryStatus.COMING_SOON,
          scaleProtocol: branch.butcheryConfig?.scaleProtocol ?? 'MANUAL_ONLY',
        },
        stockByProduct: Array.from(stockMap.values()),
        batches: batches.map((b) => ({
          id: b.id,
          batchCode: b.batchCode,
          productId: b.productId,
          productSku: b.product.sku,
          productName: b.product.name,
          unit: b.product.unit,
          initialKg: Number(b.initialKg),
          remainingKg: Number(b.remainingKg),
          remainingQty: weightKgToQuantity(
            b.product.unit,
            Number(b.remainingKg),
            Number(b.product.unitWeightKg)
          ),
          unitCostPerKg: canViewCosts ? Number(b.unitCostPerKg) : null,
          receivedDate: b.receivedDate.toISOString(),
          expiryDate: b.expiryDate.toISOString(),
          sourceType: b.sourceType,
          qualityGrade: b.qualityGrade,
        })),
        incomingPlantTransfers: incomingPlantTransfers.map((m) => ({
          id: m.id,
          movementCode: m.movementCode,
          movementType: m.movementType,
          status: m.status,
          productId: m.productId,
          productName: productById.get(m.productId)?.name ?? 'Meat Cut',
          quantityKg: Number(m.quantityKg),
          notes: m.notes,
          createdByName: m.createdByName,
          receivedByName: m.receivedByName,
          receivedAt: m.receivedAt?.toISOString() ?? null,
          rejectionReason: m.rejectionReason,
          createdAt: m.createdAt.toISOString(),
        })),
        creditCustomers: creditCustomers.map((c) => {
          const limit = Number(c.creditLimitKes);
          const balance = Number(c.currentBalanceKes);
          const availableCreditKes = round2(Math.max(0, limit - balance));
          const isOverdueLock = balance > 0 && c.overdueDays > env.CREDIT_HARD_LOCK_OVERDUE_DAYS;
          const creditBlocked = isOverdueLock || availableCreditKes <= 0;
          return {
            id: c.id,
            code: c.code,
            name: c.name,
            phone: c.phone,
            city: c.city,
            creditLimitKes: limit,
            currentBalanceKes: balance,
            availableCreditKes,
            overdueDays: c.overdueDays,
            creditBlocked,
            blockReason: isOverdueLock
              ? `Account overdue (${c.overdueDays}d) — Finance/Admin hold`
              : availableCreditKes <= 0
                ? 'Credit limit fully utilized'
                : null,
          };
        }),
        todaySummary,
        recentSales: recentSales.map((s) => ({
          id: s.id,
          receiptNumber: s.receiptNumber,
          clientReceiptId: s.clientReceiptId,
          paymentMethod: s.paymentMethod,
          cashKes: Number(s.cashKes),
          mpesaKes: Number(s.mpesaKes),
          creditKes: Number(s.creditKes),
          totalKes: Number(s.totalKes),
          estimatedCogsKes: canViewCosts ? Number(s.estimatedCogsKes) : null,
          totalWeightKg: Number(s.totalWeightKg),
          customerId: s.customerId,
          customerName: s.customerName,
          mpesaReceiptCode: s.mpesaReceiptCode,
          mpesaPhone: s.mpesaPhone,
          syncState: s.syncState,
          soldByName: s.soldByName,
          soldAt: s.soldAt.toISOString(),
          notes: s.notes,
          items: s.items.map((i) => ({
            id: i.id,
            productId: i.productId,
            productName: i.productName,
            sku: i.sku,
            category: i.category,
            unit: i.unit,
            quantity: Number(i.quantity),
            weightKg: Number(i.weightKg),
            unitPriceKes: Number(i.unitPriceKes),
            lineTotalKes: Number(i.lineTotalKes),
            unitCostKes: canViewCosts ? Number(i.unitCostKes) : null,
            lineCostKes: canViewCosts ? Number(i.lineCostKes) : null,
            scaleMeasured: i.scaleMeasured,
          })),
        })),
        recentLosses: recentLosses.map((l) => ({
          id: l.id,
          lossCode: l.lossCode,
          productId: l.productId,
          productSku: l.product.sku,
          productName: l.product.name,
          reason: l.reason,
          quantity: Number(l.quantity),
          unit: l.unit,
          weightKg: Number(l.weightKg),
          estimatedLossKes: canViewCosts ? Number(l.estimatedLossKes) : null,
          notes: l.notes,
          recordedByName: l.recordedByName,
          recordedAt: l.recordedAt.toISOString(),
        })),
        recentEodCounts: recentEodCounts.map((c) => ({
          id: c.id,
          countCode: c.countCode,
          countDateKey: c.countDateKey,
          expectedTotalKg: Number(c.expectedTotalKg),
          physicalTotalKg: Number(c.physicalTotalKg),
          varianceTotalKg: Number(c.varianceTotalKg),
          varianceValueKes: canViewCosts ? Number(c.varianceValueKes) : null,
          reconciledStock: c.reconciledStock,
          notes: c.notes,
          countedByName: c.countedByName,
          countedAt: c.countedAt.toISOString(),
          lines: c.lines.map((ln) => ({
            id: ln.id,
            productId: ln.productId,
            productName: ln.productName,
            unit: ln.unit,
            expectedQty: Number(ln.expectedQty),
            physicalQty: Number(ln.physicalQty),
            expectedWeightKg: Number(ln.expectedWeightKg),
            physicalWeightKg: Number(ln.physicalWeightKg),
            varianceWeightKg: Number(ln.varianceWeightKg),
            varianceValueKes: canViewCosts ? Number(ln.varianceValueKes) : null,
            notes: ln.notes,
          })),
        })),
      });
    } catch (err) {
      next(err);
    }
  }
);

butcheryPosRouter.post(
  '/sales',
  requireCapability('canOperateButcheryPos'),
  validateBody(createSaleSchema),
  async (req, res, next) => {
    try {
      const data = req.body as z.infer<typeof createSaleSchema>;
      const actor = req.user!;
      const canViewCosts =
        hasCapability(actor.role, 'canViewCompanyProfit') ||
        hasCapability(actor.role, 'canManageButcherySetup');

      // 1. Idempotency guard (prevents duplicates on slow retries or Phase 7 offline sync)
      const existingSale = await prisma.butcherySale.findUnique({
        where: { clientReceiptId: data.clientReceiptId },
        include: { items: true },
      });
      if (existingSale) {
        if (actor.role === Role.BUTCHERY_SALESPERSON && existingSale.branchId !== actor.branchId) {
          throw new AppError(403, 'BRANCH_MISMATCH', 'Receipt belongs to another branch.');
        }
        res.status(200).json({
          duplicate: true,
          sale: {
            id: existingSale.id,
            receiptNumber: existingSale.receiptNumber,
            clientReceiptId: existingSale.clientReceiptId,
            branchId: existingSale.branchId,
            soldByName: existingSale.soldByName,
            customerId: existingSale.customerId,
            customerName: existingSale.customerName,
            paymentMethod: existingSale.paymentMethod,
            cashKes: Number(existingSale.cashKes),
            mpesaKes: Number(existingSale.mpesaKes),
            creditKes: Number(existingSale.creditKes),
            totalKes: Number(existingSale.totalKes),
            estimatedCogsKes: canViewCosts ? Number(existingSale.estimatedCogsKes) : null,
            totalWeightKg: Number(existingSale.totalWeightKg),
            mpesaReceiptCode: existingSale.mpesaReceiptCode,
            mpesaPhone: existingSale.mpesaPhone,
            syncState: existingSale.syncState,
            offlineCreatedAt:
              existingSale.offlineCreatedAt instanceof Date
                ? existingSale.offlineCreatedAt.toISOString()
                : (existingSale.offlineCreatedAt ?? null),
            soldAt:
              existingSale.soldAt instanceof Date
                ? existingSale.soldAt.toISOString()
                : String(existingSale.soldAt ?? ''),
            notes: existingSale.notes,
            createdAt:
              existingSale.createdAt instanceof Date
                ? existingSale.createdAt.toISOString()
                : existingSale.soldAt instanceof Date
                  ? existingSale.soldAt.toISOString()
                  : String(existingSale.createdAt ?? existingSale.soldAt ?? ''),
            items: existingSale.items.map((it) => ({
              id: it.id,
              productId: it.productId,
              productName: it.productName,
              sku: it.sku,
              category: it.category,
              unit: it.unit,
              quantity: Number(it.quantity),
              weightKg: Number(it.weightKg),
              unitPriceKes: Number(it.unitPriceKes),
              lineTotalKes: Number(it.lineTotalKes),
              unitCostKes: canViewCosts ? Number(it.unitCostKes) : null,
              lineCostKes: canViewCosts ? Number(it.lineCostKes) : null,
              scaleMeasured: it.scaleMeasured,
            })),
          },
        });
        return;
      }

      const branch = await resolveScopedBranch(actor, data.branchId);
      if (branch.butcheryConfig?.retailStatus !== RetailButcheryStatus.ACTIVE) {
        throw new AppError(
          400,
          'BRANCH_NOT_ACTIVE',
          `${branch.name} is not active for retail sales (${branch.butcheryConfig?.retailStatus ?? 'COMING_SOON'}).`
        );
      }

      // 2. Load server-authoritative product prices & settings
      const productIds = Array.from(new Set(data.items.map((i) => i.productId)));
      const products = await prisma.product.findMany({
        where: { id: { in: productIds }, active: true, isRawInput: false },
        include: { butcherySetting: true, tierPrices: true },
      });
      const productMap = new Map(products.map((p) => [p.id, p]));

      for (const item of data.items) {
        const prod = productMap.get(item.productId);
        if (!prod || prod.butcherySetting?.availableInButchery === false) {
          throw new AppError(
            400,
            'PRODUCT_UNAVAILABLE',
            'One or more selected products are unavailable for retail sale.'
          );
        }
      }

      // 3. Calculate server-side totals
      const preparedItems = data.items.map((item) => {
        const prod = productMap.get(item.productId)!;
        const setting = prod.butcherySetting;
        const fallbackTier =
          prod.tierPrices.find((t) => t.tier === CustomerTier.SMALL_BUTCHERY) ?? prod.tierPrices[0];
        const unitPriceKes =
          setting && setting.retailPriceKes != null
            ? Number(setting.retailPriceKes)
            : fallbackTier
              ? Number(fallbackTier.priceKes)
              : 0;
        if (!(unitPriceKes > 0)) {
          throw new AppError(
            400,
            'MISSING_RETAIL_PRICE',
            `${prod.name} has no selling price set yet. Finance must set a price before it can be sold.`
          );
        }
        const weightKg = quantityToWeightKg(prod.unit, item.quantity, Number(prod.unitWeightKg));
        const lineTotalKes = round2(item.quantity * unitPriceKes);
        if (!(lineTotalKes > 0)) {
          throw new AppError(
            400,
            'INVALID_QUANTITY',
            `${prod.name} quantity must be large enough to produce a positive KES amount.`
          );
        }
        return {
          product: prod,
          setting,
          quantity: round3(item.quantity),
          weightKg,
          unitPriceKes: round2(unitPriceKes),
          lineTotalKes,
          scaleMeasured: item.scaleMeasured,
        };
      });

      const totalKes = round2(preparedItems.reduce((s, i) => s + i.lineTotalKes, 0));
      const totalWeightKg = round3(preparedItems.reduce((s, i) => s + i.weightKg, 0));

      // 4. Resolve payment breakdown
      let cashKes = 0;
      let mpesaKes = 0;
      let creditKes = 0;

      if (data.paymentMethod === ButcheryPaymentMethod.CASH) {
        cashKes = totalKes;
      } else if (data.paymentMethod === ButcheryPaymentMethod.MPESA) {
        mpesaKes = totalKes;
      } else if (data.paymentMethod === ButcheryPaymentMethod.CREDIT) {
        creditKes = totalKes;
      } else {
        cashKes = round2(data.cashKes ?? 0);
        mpesaKes = round2(data.mpesaKes ?? 0);
        creditKes = round2(data.creditKes ?? 0);
        if (Math.abs(round2(cashKes + mpesaKes + creditKes) - totalKes) > 0.01) {
          throw new AppError(
            400,
            'SPLIT_PAYMENT_MISMATCH',
            `Split payment breakdown (${round2(cashKes + mpesaKes + creditKes)}) must match receipt total (${totalKes}).`
          );
        }
      }

      if (mpesaKes > 0 && data.mpesaReceiptCode?.trim() && typeof prisma.butcheryMpesaPrompt?.findFirst === 'function') {
        const matchedPrompt = await prisma.butcheryMpesaPrompt.findFirst({
          where: {
            branchId: branch.id,
            mpesaReceiptCode: data.mpesaReceiptCode.trim(),
          },
          orderBy: { createdAt: 'desc' },
        });
        if (matchedPrompt) {
          if (matchedPrompt.linkedSaleId) {
            throw new AppError(
              409,
              'MPESA_PROMPT_ALREADY_LINKED',
              `M-Pesa receipt ${data.mpesaReceiptCode.trim()} is already linked to another counter sale.`
            );
          }
          if (matchedPrompt.status !== 'CONFIRMED') {
            throw new AppError(
              409,
              'MPESA_PROMPT_NOT_CONFIRMED',
              `M-Pesa prompt ${data.mpesaReceiptCode.trim()} is not confirmed (${matchedPrompt.status}).`
            );
          }
          if (Number(matchedPrompt.amountKes) + 1 < mpesaKes) {
            throw new AppError(
              400,
              'MPESA_AMOUNT_INSUFFICIENT',
              `M-Pesa prompt amount (KSh ${Number(matchedPrompt.amountKes)}) is less than POS M-Pesa total (KSh ${mpesaKes}).`
            );
          }
        }
      }

      // 5. Credit account guard when creditKes > 0
      let creditCustomer: {
        id: string;
        name: string;
        creditLimitKes: Prisma.Decimal;
        currentBalanceKes: Prisma.Decimal;
        overdueDays: number;
        active: boolean;
      } | null = null;

      if (creditKes > 0) {
        if (!data.customerId) {
          throw new AppError(
            400,
            'CREDIT_CUSTOMER_REQUIRED',
            'Select a Main-Office-approved credit customer for Credit sales.'
          );
        }
        creditCustomer = await prisma.customer.findUnique({
          where: { id: data.customerId },
          select: {
            id: true,
            name: true,
            creditLimitKes: true,
            currentBalanceKes: true,
            overdueDays: true,
            active: true,
          },
        });
        if (!creditCustomer || !creditCustomer.active || Number(creditCustomer.creditLimitKes) <= 0) {
          throw new AppError(
            400,
            'CUSTOMER_NOT_CREDIT_APPROVED',
            'Selected customer is not approved for retail credit by Main Office.'
          );
        }
        if (
          Number(creditCustomer.currentBalanceKes) > 0 &&
          creditCustomer.overdueDays > env.CREDIT_HARD_LOCK_OVERDUE_DAYS
        ) {
          throw new AppError(
            400,
            'OVERDUE_CREDIT_HOLD',
            `${creditCustomer.name} is ${creditCustomer.overdueDays} days overdue (>${env.CREDIT_HARD_LOCK_OVERDUE_DAYS}d). Held for Finance/Admin clearance.`
          );
        }
        const projected = round2(Number(creditCustomer.currentBalanceKes) + creditKes);
        const limit = Number(creditCustomer.creditLimitKes);
        if (projected > limit + 0.01) {
          const remaining = round2(Math.max(0, limit - Number(creditCustomer.currentBalanceKes)));
          throw new AppError(
            400,
            'CREDIT_LIMIT_EXCEEDED',
            `${creditCustomer.name} has KES ${remaining.toLocaleString()} available credit, below KES ${creditKes.toLocaleString()} requested.`
          );
        }
      }

      const soldAt = data.offlineCreatedAt ? new Date(data.offlineCreatedAt) : new Date();
      const dateKey = getNairobiDateKey(soldAt);
      const compactDate = dateKey.replace(/-/g, '');
      const allowShortfall = data.syncState === ButcherySaleSyncState.SYNCED_OFFLINE;

      // 6. Atomic transaction: FEFO stock deduct + receipt + credit debt + Main Office daily sync + audit
      const created = await prisma.$transaction(async (tx) => {
        await assertPeriodOpen(tx, soldAt, 'record a counter POS sale');

        if (creditKes > 0 && creditCustomer) {
          await lockRowForUpdate(tx, 'Customer', creditCustomer.id);
          const freshCust = await tx.customer.findUnique({
            where: { id: creditCustomer.id },
            select: {
              id: true,
              name: true,
              creditLimitKes: true,
              currentBalanceKes: true,
              overdueDays: true,
              active: true,
            },
          });
          if (!freshCust || !freshCust.active) {
            throw new AppError(400, 'CUSTOMER_NOT_CREDIT_APPROVED', 'Selected customer account is inactive.');
          }
          const projectedInTx = round2(Number(freshCust.currentBalanceKes) + creditKes);
          const limitInTx = Number(freshCust.creditLimitKes);
          if (projectedInTx > limitInTx + 0.01) {
            const remInTx = round2(Math.max(0, limitInTx - Number(freshCust.currentBalanceKes)));
            throw new AppError(
              400,
              'CREDIT_LIMIT_EXCEEDED',
              `${freshCust.name} has KES ${remInTx.toLocaleString()} available credit, below KES ${creditKes.toLocaleString()} requested.`
            );
          }
        }
        const lineRecords: Array<{
          productId: string;
          productName: string;
          sku: string;
          category: (typeof preparedItems)[number]['product']['category'];
          unit: SellingUnit;
          quantity: number;
          weightKg: number;
          unitPriceKes: number;
          lineTotalKes: number;
          unitCostKes: number;
          lineCostKes: number;
          scaleMeasured: boolean;
        }> = [];

        for (const item of preparedItems) {
          const fefo = await deductBranchStockFefo(
            tx,
            branch.id,
            item.product.id,
            item.weightKg,
            allowShortfall
          );

          let unitCostKes = 0;
          let lineCostKes = 0;
          if (item.setting?.costingMethod === CutCostingMethod.MANUAL_RECIPE) {
            unitCostKes = round2(
              Number(item.setting.manualRecipeCostKes ?? item.product.standardCostPerKg)
            );
            lineCostKes = round2(unitCostKes * item.quantity);
          } else {
            const effectiveCostPerKg =
              fefo.weightedAvgCostPerKg > 0
                ? fefo.weightedAvgCostPerKg
                : Number(item.product.standardCostPerKg);
            lineCostKes = round2(effectiveCostPerKg * item.weightKg);
            unitCostKes = item.quantity > 0 ? round2(lineCostKes / item.quantity) : effectiveCostPerKg;
          }

          lineRecords.push({
            productId: item.product.id,
            productName: item.product.name,
            sku: item.product.sku,
            category: item.product.category,
            unit: item.product.unit,
            quantity: item.quantity,
            weightKg: item.weightKg,
            unitPriceKes: item.unitPriceKes,
            lineTotalKes: item.lineTotalKes,
            unitCostKes,
            lineCostKes,
            scaleMeasured: item.scaleMeasured,
          });
        }

        const estimatedCogsKes = round2(lineRecords.reduce((s, l) => s + l.lineCostKes, 0));

        const receiptNumber = await nextButcheryPosReceipt(
          tx,
          branch.code.split('-')[0],
          compactDate
        );

        const sale = await tx.butcherySale.create({
          data: {
            receiptNumber,
            clientReceiptId: data.clientReceiptId,
            branchId: branch.id,
            soldById: actor.sub,
            soldByName: actor.name,
            soldByRole: actor.role,
            customerId: creditCustomer?.id ?? null,
            customerName: creditCustomer?.name ?? null,
            paymentMethod: data.paymentMethod,
            cashKes,
            mpesaKes,
            creditKes,
            totalKes,
            estimatedCogsKes,
            totalWeightKg,
            mpesaReceiptCode: data.mpesaReceiptCode?.trim() || null,
            mpesaPhone: data.mpesaPhone?.trim() || null,
            syncState: data.syncState,
            offlineCreatedAt: data.offlineCreatedAt ? new Date(data.offlineCreatedAt) : null,
            notes: data.notes?.trim() || null,
            soldAt,
            items: { create: lineRecords },
          },
          include: { items: true },
        });

        // Update approved credit customer & post ClientDebt to Finance & Accounts
        if (creditKes > 0 && creditCustomer) {
          await tx.customer.update({
            where: { id: creditCustomer.id },
            data: { currentBalanceKes: { increment: creditKes } },
          });

          const dueDate = new Date(soldAt.getTime() + 14 * 24 * 60 * 60 * 1000);
          await tx.clientDebt.create({
            data: {
              debtCode: `DEBT-${receiptNumber}`,
              referenceCode: receiptNumber,
              description: `${branch.name} Counter Credit Sale (${lineRecords.length} item${lineRecords.length > 1 ? 's' : ''})`,
              amountKes: creditKes,
              paidKes: 0,
              dueDate,
              status: DocumentStatus.PENDING,
              recordedById: actor.sub,
              recordedByName: actor.name,
              customerId: creditCustomer.id,
              branchId: branch.id,
            },
          });
        }

        // Automatically sync counter revenue & COGS up into Main Office ButcheryDailySale (feeds /api/reports/pnl!)
        const dailySaleCode = `POS-${branch.code}-${dateKey}`;
        const existingDaily = await tx.butcheryDailySale.findUnique({
          where: { saleCode: dailySaleCode },
        });
        if (existingDaily) {
          await tx.butcheryDailySale.update({
            where: { id: existingDaily.id },
            data: {
              cashKes: { increment: cashKes },
              mpesaKes: { increment: mpesaKes },
              creditKes: { increment: creditKes },
              totalSalesKes: { increment: totalKes },
              estimatedCogsKes: { increment: estimatedCogsKes },
              totalKgSold: { increment: totalWeightKg },
              receiptsCount: { increment: 1 },
            },
          });
        } else {
          await tx.butcheryDailySale.create({
            data: {
              saleCode: dailySaleCode,
              saleDate: getNairobiDayBounds(dateKey).start,
              status: DocumentStatus.COMPLETED,
              cashKes,
              mpesaKes,
              bankKes: 0,
              creditKes,
              totalSalesKes: totalKes,
              estimatedCogsKes,
              totalKgSold: totalWeightKg,
              receiptsCount: 1,
              notes: `Auto-synced from ${branch.name} live POS counter.`,
              recordedById: actor.sub,
              recordedByName: actor.name,
              recordedByRole: actor.role,
              branchId: branch.id,
            },
          });
        }

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'butchery',
          action: 'BUTCHERY_SALE_RECORDED',
          summary: `${receiptNumber}: ${branch.code} ${data.paymentMethod} sale KES ${totalKes.toLocaleString()} (${totalWeightKg} kg).`,
          oldValue: 'Counter Checkout',
          newValue: `${receiptNumber} · KES ${totalKes} · ${data.paymentMethod}${creditCustomer ? ` · ${creditCustomer.name}` : ''}`,
        });

        const posDebitLines: Array<{ accountCode: string; debitKes: number; memo?: string }> = [];
        if (cashKes > 0) posDebitLines.push({ accountCode: GL_CODES.CASH_IN_HAND, debitKes: cashKes, memo: receiptNumber });
        if (mpesaKes > 0) posDebitLines.push({ accountCode: GL_CODES.MPESA_TILL, debitKes: mpesaKes, memo: data.mpesaReceiptCode || receiptNumber });
        if (creditKes > 0) posDebitLines.push({ accountCode: GL_CODES.ACCOUNTS_RECEIVABLE, debitKes: creditKes, memo: creditCustomer?.name || receiptNumber });
        const debitSum = posDebitLines.reduce((s, l) => s + l.debitKes, 0);
        if (debitSum > 0) {
          await postDoubleEntry(tx, {
            entryDate: soldAt,
            sourceType: 'POS_SALE',
            sourceId: sale.id,
            referenceCode: receiptNumber,
            description: `${branch.name} POS Sale ${receiptNumber} (${data.paymentMethod})`,
            customerId: creditCustomer?.id ?? undefined,
            branchId: branch.id,
            createdById: actor.sub,
            createdByName: actor.name,
            lines: [
              ...posDebitLines,
              { accountCode: GL_CODES.RETAIL_SALES, creditKes: Number(debitSum.toFixed(2)), memo: `${lineRecords.length} item(s)` },
            ],
          });
        }
        if (estimatedCogsKes > 0.01) {
          await postDoubleEntry(tx, {
            entryDate: soldAt,
            sourceType: 'POS_SALE_COGS',
            sourceId: `${sale.id}:COGS`,
            referenceCode: receiptNumber,
            description: `POS Sale COGS ${receiptNumber} (${branch.name})`,
            branchId: branch.id,
            createdById: actor.sub,
            createdByName: actor.name,
            lines: [
              { accountCode: GL_CODES.COGS, debitKes: estimatedCogsKes },
              { accountCode: GL_CODES.INVENTORY, creditKes: estimatedCogsKes },
            ],
          });
        }

        return sale;
      });

      res.status(201).json({
        duplicate: false,
        sale: {
          id: created.id,
          receiptNumber: created.receiptNumber,
          clientReceiptId: created.clientReceiptId,
          branchId: created.branchId,
          paymentMethod: created.paymentMethod,
          cashKes: Number(created.cashKes),
          mpesaKes: Number(created.mpesaKes),
          creditKes: Number(created.creditKes),
          totalKes: Number(created.totalKes),
          estimatedCogsKes: canViewCosts ? Number(created.estimatedCogsKes) : null,
          totalWeightKg: Number(created.totalWeightKg),
          customerId: created.customerId,
          customerName: created.customerName,
          mpesaReceiptCode: created.mpesaReceiptCode,
          mpesaPhone: created.mpesaPhone ?? null,
          syncState: created.syncState,
          offlineCreatedAt:
            created.offlineCreatedAt instanceof Date
              ? created.offlineCreatedAt.toISOString()
              : (created.offlineCreatedAt ?? null),
          notes: created.notes ?? null,
          soldByName: created.soldByName,
          soldAt: created.soldAt.toISOString(),
          createdAt:
            created.createdAt instanceof Date
              ? created.createdAt.toISOString()
              : created.soldAt.toISOString(),
          items: created.items.map((i) => ({
            id: i.id,
            productId: i.productId,
            productName: i.productName,
            sku: i.sku,
            category: i.category,
            unit: i.unit,
            quantity: Number(i.quantity),
            weightKg: Number(i.weightKg),
            unitPriceKes: Number(i.unitPriceKes),
            lineTotalKes: Number(i.lineTotalKes),
            unitCostKes: canViewCosts ? Number(i.unitCostKes) : null,
            lineCostKes: canViewCosts ? Number(i.lineCostKes) : null,
            scaleMeasured: i.scaleMeasured,
          })),
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

butcheryPosRouter.post(
  '/stock/receive',
  requireCapability('canOperateButcheryPos'),
  validateBody(receiveStockSchema),
  async (req, res, next) => {
    try {
      const data = req.body as z.infer<typeof receiveStockSchema>;
      const actor = req.user!;
      if (data.sourceType === 'central_plant_transfer') {
        throw new AppError(
          409,
          'USE_STORE_DISPATCH_RECEIPT',
          'Meat from Nakuru Central Store must be dispatched by Store first and confirmed from your Incoming Store Deliveries list so Store stock is deducted accurately.'
        );
      }
      const branch = await resolveScopedBranch(actor, data.branchId);

      const [product, chiller] = await Promise.all([
        prisma.product.findUnique({
          where: { id: data.productId },
          include: { butcherySetting: true },
        }),
        prisma.coldRoom.findFirst({ where: { branchId: branch.id } }),
      ]);

      if (!product || product.isRawInput || !product.active) {
        throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Retail product not found.');
      }
      if (!chiller) {
        throw new AppError(400, 'NO_BRANCH_CHILLER', `No cold room configured for ${branch.name}.`);
      }

      const weightKg = quantityToWeightKg(product.unit, data.quantity, Number(product.unitWeightKg));
      const unitCostPerKg = data.unitCostPerKg ?? Number(product.standardCostPerKg);
      const now = new Date();
      const expiryDate = new Date(now.getTime() + data.expiryDays * 24 * 60 * 60 * 1000);
      const stamp = `${getNairobiDateKey(now).replace(/-/g, '')}-${String(Date.now()).slice(-4)}`;
      const batchCode = `${branch.code.split('-')[0]}-RCV-${stamp}`;

      const batch = await prisma.$transaction(async (tx) => {
        await assertPeriodOpen(tx, now, 'receive counter stock');
        const created = await tx.stockBatch.create({
          data: {
            batchCode,
            productId: product.id,
            branchId: branch.id,
            coldRoomId: chiller.id,
            initialKg: weightKg,
            remainingKg: weightKg,
            reservedKg: 0,
            unitCostPerKg,
            receivedDate: now,
            expiryDate,
            sourceType: data.sourceType,
            locationStage: 'BUTCHERY',
            qualityGrade: data.qualityGrade,
          },
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'butchery',
          action: 'BUTCHERY_STOCK_RECEIVED',
          summary: `${branch.code}: received ${data.quantity} ${product.unit} (${weightKg} kg) of ${product.name} (${batchCode}).`,
          oldValue: data.sourceType,
          newValue: `${batchCode} · +${weightKg} kg`,
        });

        return created;
      });

      res.status(201).json({
        batch: {
          id: batch.id,
          batchCode: batch.batchCode,
          productId: batch.productId,
          productName: product.name,
          unit: product.unit,
          receivedQty: data.quantity,
          weightKg,
          expiryDate: batch.expiryDate.toISOString(),
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

butcheryPosRouter.post(
  '/stock/losses',
  requireCapability('canOperateButcheryPos'),
  validateBody(recordLossSchema),
  async (req, res, next) => {
    try {
      const data = req.body as z.infer<typeof recordLossSchema>;
      const actor = req.user!;
      const canViewCosts =
        hasCapability(actor.role, 'canViewCompanyProfit') ||
        hasCapability(actor.role, 'canManageButcherySetup');
      const branch = await resolveScopedBranch(actor, data.branchId);

      const product = await prisma.product.findUnique({
        where: { id: data.productId },
        include: { butcherySetting: true },
      });
      if (!product || product.isRawInput || !product.active) {
        throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Retail product not found.');
      }

      const weightKg = quantityToWeightKg(product.unit, data.quantity, Number(product.unitWeightKg));
      const compactDate = getNairobiDateKey().replace(/-/g, '');

      const loss = await prisma.$transaction(async (tx) => {
        await assertPeriodOpen(tx, new Date(), 'record a butchery counter loss');
        const lossCode = await nextButcheryLossCode(
          tx,
          branch.code.split('-')[0],
          compactDate
        );
        const fefo = await deductBranchStockFefo(tx, branch.id, product.id, weightKg, false);
        const costPerKg =
          fefo.weightedAvgCostPerKg > 0
            ? fefo.weightedAvgCostPerKg
            : Number(product.standardCostPerKg);
        const estimatedLossKes =
          product.butcherySetting?.costingMethod === CutCostingMethod.MANUAL_RECIPE
            ? round2(
              Number(product.butcherySetting.manualRecipeCostKes ?? product.standardCostPerKg) *
              data.quantity
            )
            : round2(costPerKg * weightKg);

        const created = await tx.butcheryLossRecord.create({
          data: {
            lossCode,
            branchId: branch.id,
            productId: product.id,
            batchId: fefo.firstBatchId,
            reason: data.reason,
            quantity: round3(data.quantity),
            unit: product.unit,
            weightKg,
            estimatedLossKes,
            notes: data.notes?.trim() || null,
            recordedById: actor.sub,
            recordedByName: actor.name,
          },
        });

        if (weightKg >= 5) {
          await createRoleNotification(tx, {
            targetRole: Role.FINANCE,
            title: `Butchery Loss Alert (${branch.name})`,
            message: `${data.quantity} ${product.unit} (${weightKg} kg) of ${product.name} logged as ${data.reason} by ${actor.name}.`,
            module: 'butchery_hub',
            referenceType: 'butchery_loss',
            referenceId: created.id,
          });
        }

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'butchery',
          action: 'BUTCHERY_LOSS_RECORDED',
          summary: `${created.lossCode}: logged ${data.quantity} ${product.unit} (${weightKg} kg) loss on ${product.name} (${data.reason}).`,
          oldValue: product.sku,
          newValue: `-${weightKg} kg · ${data.reason}`,
        });

        return created;
      });

      res.status(201).json({
        loss: {
          id: loss.id,
          lossCode: loss.lossCode,
          productId: loss.productId,
          productName: product.name,
          reason: loss.reason,
          quantity: Number(loss.quantity),
          unit: loss.unit,
          weightKg: Number(loss.weightKg),
          estimatedLossKes: canViewCosts ? Number(loss.estimatedLossKes) : null,
          recordedAt: loss.recordedAt.toISOString(),
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

butcheryPosRouter.post(
  '/stock/eod-count',
  requireCapability('canOperateButcheryPos'),
  validateBody(submitEodCountSchema),
  async (req, res, next) => {
    try {
      const data = req.body as z.infer<typeof submitEodCountSchema>;
      const actor = req.user!;
      const canViewCosts =
        hasCapability(actor.role, 'canViewCompanyProfit') ||
        hasCapability(actor.role, 'canManageButcherySetup');
      const branch = await resolveScopedBranch(actor, data.branchId);

      const uniqueLineIds = new Set(data.lines.map((l) => l.productId));
      if (uniqueLineIds.size !== data.lines.length) {
        throw new AppError(
          400,
          'DUPLICATE_EOD_PRODUCT',
          'Each product may only appear once in an End-of-Day stock count.'
        );
      }

      const productIds = Array.from(uniqueLineIds);
      const [products, chiller] = await Promise.all([
        prisma.product.findMany({
          where: { id: { in: productIds }, active: true, isRawInput: false },
          include: { butcherySetting: true },
        }),
        prisma.coldRoom.findFirst({ where: { branchId: branch.id } }),
      ]);
      const prodMap = new Map(products.map((p) => [p.id, p]));
      for (const ln of data.lines) {
        if (!prodMap.has(ln.productId)) {
          throw new AppError(404, 'PRODUCT_NOT_FOUND', 'One of the counted products was not found.');
        }
      }

      const dateKey = getNairobiDateKey();
      const compactDate = dateKey.replace(/-/g, '');

      const countRecord = await prisma.$transaction(async (tx) => {
        await assertPeriodOpen(tx, new Date(), 'submit an End-of-Day stock count');
        const countCode = await nextButcheryEodCode(tx, branch.code.split('-')[0], compactDate);
        const lineCreates: Array<{
          productId: string;
          productName: string;
          unit: SellingUnit;
          expectedQty: number;
          physicalQty: number;
          expectedWeightKg: number;
          physicalWeightKg: number;
          varianceWeightKg: number;
          varianceValueKes: number;
          notes: string | null;
        }> = [];

        for (const ln of data.lines) {
          const prod = prodMap.get(ln.productId)!;
          await lockBatchesForUpdate(tx, { productId: prod.id, branchId: branch.id });
          const batches = await tx.stockBatch.findMany({
            where: { branchId: branch.id, productId: prod.id, remainingKg: { gt: 0 } },
            orderBy: [{ expiryDate: 'asc' }, { receivedDate: 'asc' }],
          });

          const expectedWeightKg = round3(batches.reduce((s, b) => s + Number(b.remainingKg), 0));
          const expectedQty = weightKgToQuantity(
            prod.unit,
            expectedWeightKg,
            Number(prod.unitWeightKg)
          );
          const physicalQty = round3(ln.physicalQty);
          const physicalWeightKg = quantityToWeightKg(
            prod.unit,
            physicalQty,
            Number(prod.unitWeightKg)
          );
          const varianceWeightKg = round3(physicalWeightKg - expectedWeightKg);

          const avgCostPerKg =
            expectedWeightKg > 0
              ? round2(
                batches.reduce((s, b) => s + Number(b.remainingKg) * Number(b.unitCostPerKg), 0) /
                expectedWeightKg
              )
              : Number(prod.standardCostPerKg);

          const varianceValueKes =
            prod.butcherySetting?.costingMethod === CutCostingMethod.MANUAL_RECIPE
              ? round2(
                (physicalQty - expectedQty) *
                Number(prod.butcherySetting.manualRecipeCostKes ?? prod.standardCostPerKg)
              )
              : round2(varianceWeightKg * avgCostPerKg);

          if (data.reconcileStock && Math.abs(varianceWeightKg) >= 0.005) {
            if (varianceWeightKg < 0) {
              await deductBranchStockFefo(tx, branch.id, prod.id, Math.abs(varianceWeightKg), true);
            } else if (batches.length > 0) {
              const latest = batches[batches.length - 1];
              await tx.stockBatch.update({
                where: { id: latest.id },
                data: { remainingKg: round3(Number(latest.remainingKg) + varianceWeightKg) },
              });
            } else if (chiller) {
              const now = new Date();
              const uniqueAdjSuffix = `${String(Date.now()).slice(-5)}-${lineCreates.length + 1}-${Math.floor(Math.random() * 90 + 10)}`;
              await tx.stockBatch.create({
                data: {
                  batchCode: `${branch.code.split('-')[0]}-ADJ-${uniqueAdjSuffix}`,
                  productId: prod.id,
                  branchId: branch.id,
                  coldRoomId: chiller.id,
                  initialKg: varianceWeightKg,
                  remainingKg: varianceWeightKg,
                  reservedKg: 0,
                  unitCostPerKg: avgCostPerKg,
                  receivedDate: now,
                  expiryDate: new Date(now.getTime() + 4 * 24 * 60 * 60 * 1000),
                  sourceType: 'eod_reconciliation',
                  locationStage: 'BUTCHERY',
                  qualityGrade: 'EOD Verified',
                },
              });
            }
          }

          lineCreates.push({
            productId: prod.id,
            productName: prod.name,
            unit: prod.unit,
            expectedQty,
            physicalQty,
            expectedWeightKg,
            physicalWeightKg,
            varianceWeightKg,
            varianceValueKes,
            notes: ln.notes?.trim() || null,
          });
        }

        const expectedTotalKg = round3(lineCreates.reduce((s, l) => s + l.expectedWeightKg, 0));
        const physicalTotalKg = round3(lineCreates.reduce((s, l) => s + l.physicalWeightKg, 0));
        const varianceTotalKg = round3(physicalTotalKg - expectedTotalKg);
        const varianceValueKes = round2(lineCreates.reduce((s, l) => s + l.varianceValueKes, 0));

        const saved = await tx.butcheryEndOfDayCount.create({
          data: {
            countCode,
            countDateKey: dateKey,
            branchId: branch.id,
            expectedTotalKg,
            physicalTotalKg,
            varianceTotalKg,
            varianceValueKes,
            reconciledStock: data.reconcileStock,
            notes: data.notes?.trim() || null,
            countedById: actor.sub,
            countedByName: actor.name,
            lines: { create: lineCreates },
          },
          include: { lines: true },
        });

        if (Math.abs(varianceTotalKg) >= 1) {
          await createRoleNotification(tx, {
            targetRole: Role.FINANCE,
            title: `End-of-Day Stock Variance (${branch.name})`,
            message: `${countCode}: physical count variance ${varianceTotalKg >= 0 ? '+' : ''}${varianceTotalKg} kg recorded by ${actor.name}.`,
            module: 'butchery_hub',
            referenceType: 'butchery_eod',
            referenceId: saved.id,
          });
        }

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'butchery',
          action: 'BUTCHERY_EOD_COUNT_SUBMITTED',
          summary: `${countCode}: ${branch.code} EOD count (${physicalTotalKg} kg physical vs ${expectedTotalKg} kg expected, variance ${varianceTotalKg} kg).`,
          oldValue: `${expectedTotalKg} kg`,
          newValue: `${physicalTotalKg} kg (reconciled=${data.reconcileStock})`,
        });

        return saved;
      });

      res.status(201).json({
        eodCount: {
          id: countRecord.id,
          countCode: countRecord.countCode,
          countDateKey: countRecord.countDateKey,
          expectedTotalKg: Number(countRecord.expectedTotalKg),
          physicalTotalKg: Number(countRecord.physicalTotalKg),
          varianceTotalKg: Number(countRecord.varianceTotalKg),
          varianceValueKes: canViewCosts ? Number(countRecord.varianceValueKes) : null,
          reconciledStock: countRecord.reconciledStock,
          countedByName: countRecord.countedByName,
          countedAt: countRecord.countedAt.toISOString(),
          lines: countRecord.lines.map((ln) => ({
            id: ln.id,
            productId: ln.productId,
            productName: ln.productName,
            unit: ln.unit,
            expectedQty: Number(ln.expectedQty),
            physicalQty: Number(ln.physicalQty),
            expectedWeightKg: Number(ln.expectedWeightKg),
            physicalWeightKg: Number(ln.physicalWeightKg),
            varianceWeightKg: Number(ln.varianceWeightKg),
            varianceValueKes: canViewCosts ? Number(ln.varianceValueKes) : null,
          })),
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

