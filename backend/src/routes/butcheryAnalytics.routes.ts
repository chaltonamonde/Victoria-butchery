import {
  ButcheryCarcassDestinationType,
  ButcheryCarcassOrderStatus,
  CustomerTier,
  CutCostingMethod,
  ProductCategory,
  Role,
} from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { calculateProcessingAllocation } from '../lib/domainRules.js';
import { prisma } from '../lib/prisma.js';
import { hasCapability } from '../lib/rbac.js';
import { getNairobiDateKey } from '../lib/sessions.js';
import { requireCapability } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { validateBody } from '../middleware/validate.js';

export const butcheryAnalyticsRouter = Router();

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function nairobiMonthKey(date: Date): string {
  return getNairobiDateKey(date).slice(0, 7);
}

function formatDayLabel(dateKey: string): string {
  const d = new Date(`${dateKey}T12:00:00.000+03:00`);
  return d.toLocaleDateString('en-KE', { month: 'short', day: 'numeric', timeZone: 'Africa/Nairobi' });
}

function formatMonthLabel(monthKey: string): string {
  const d = new Date(`${monthKey}-15T12:00:00.000+03:00`);
  return d.toLocaleDateString('en-KE', { month: 'short', year: '2-digit', timeZone: 'Africa/Nairobi' });
}

async function resolveAnalyticsBranch(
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
  const branch = await prisma.branch.findUnique({ where: { id: targetBranchId } });
  if (!branch) {
    throw new AppError(404, 'BRANCH_NOT_FOUND', 'Target retail branch was not found.');
  }
  return branch;
}

const carcassPreviewSchema = z.object({
  inputWeightKg: z.number().positive().max(2000),
  purchaseCostPerKgKes: z.number().positive().max(100_000),
  trimWasteKg: z.number().min(0).max(500).default(0),
  cuts: z
    .array(
      z.object({
        productId: z.string().trim().optional(),
        name: z.string().trim().min(1).max(120),
        yieldWeightKg: z.number().positive().max(2000),
        retailPricePerKgKes: z.number().positive().max(100_000),
      })
    )
    .min(1)
    .max(20),
});

butcheryAnalyticsRouter.get(
  '/analytics',
  requireCapability('canViewButcheryAnalytics'),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const canViewProfit =
        hasCapability(actor.role, 'canViewCompanyProfit') ||
        hasCapability(actor.role, 'canManageButcherySetup');

      const period = req.query.period === 'monthly' ? 'monthly' : 'daily';
      const daysCount = Math.min(31, Math.max(7, Number(req.query.days) || 14));
      const monthsCount = Math.min(12, Math.max(3, Number(req.query.months) || 6));
      const requestedBranchId =
        typeof req.query.branchId === 'string' && req.query.branchId.trim()
          ? req.query.branchId.trim()
          : undefined;

      const branch = await resolveAnalyticsBranch(actor, requestedBranchId);

      // Build Nairobi date/month bucket keys
      const now = new Date();
      const todayKey = getNairobiDateKey(now);
      const bucketKeys: string[] = [];
      let windowStart: Date;

      if (period === 'daily') {
        const todayNoon = new Date(`${todayKey}T12:00:00.000+03:00`);
        for (let i = daysCount - 1; i >= 0; i--) {
          const dt = new Date(todayNoon.getTime() - i * 86_400_000);
          bucketKeys.push(getNairobiDateKey(dt));
        }
        windowStart = new Date(`${bucketKeys[0]}T00:00:00.000+03:00`);
      } else {
        const [yrStr, moStr] = todayKey.split('-');
        const baseYear = Number(yrStr);
        const baseMonth = Number(moStr) - 1;
        for (let i = monthsCount - 1; i >= 0; i--) {
          const dt = new Date(Date.UTC(baseYear, baseMonth - i, 15, 9, 0, 0));
          bucketKeys.push(nairobiMonthKey(dt));
        }
        windowStart = new Date(`${bucketKeys[0]}-01T00:00:00.000+03:00`);
      }

      const [
        sales,
        losses,
        eodCounts,
        deliveredHotelCarcasses,
        retailProducts,
        rawCarcasses,
        branchBatches,
      ] = await Promise.all([
        prisma.butcherySale.findMany({
          where: { branchId: branch.id, soldAt: { gte: windowStart } },
          include: { items: true },
          orderBy: { soldAt: 'asc' },
        }),
        prisma.butcheryLossRecord.findMany({
          where: { branchId: branch.id, recordedAt: { gte: windowStart } },
          orderBy: { recordedAt: 'asc' },
        }),
        prisma.butcheryEndOfDayCount.findMany({
          where: { branchId: branch.id, countedAt: { gte: windowStart } },
          orderBy: { countedAt: 'asc' },
        }),
        prisma.butcheryCarcassOrder.findMany({
          where: {
            branchId: branch.id,
            destinationType: ButcheryCarcassDestinationType.HOTEL_CLIENT,
            status: ButcheryCarcassOrderStatus.DELIVERED,
            deliveredAt: { gte: windowStart },
          },
          include: { carcassProduct: { select: { standardCostPerKg: true } } },
        }),
        prisma.product.findMany({
          where: { active: true, isRawInput: false },
          include: { butcherySetting: true, tierPrices: true },
          orderBy: { name: 'asc' },
        }),
        canViewProfit
          ? prisma.product.findMany({
            where: { active: true, isRawInput: true },
            select: { id: true, sku: true, name: true, category: true, unitWeightKg: true, standardCostPerKg: true },
            orderBy: { name: 'asc' },
          })
          : Promise.resolve([]),
        prisma.stockBatch.findMany({
          where: { branchId: branch.id, remainingKg: { gt: 0 } },
          select: { productId: true, remainingKg: true },
        }),
      ]);

      // Stock lookup per product
      const stockKgMap = new Map<string, number>();
      for (const b of branchBatches) {
        stockKgMap.set(b.productId, round3((stockKgMap.get(b.productId) ?? 0) + Number(b.remainingKg)));
      }

      // Initialize trend buckets
      const trendMap = new Map<
        string,
        {
          key: string;
          label: string;
          revenueKes: number;
          cogsKes: number;
          lossesValueKes: number;
          lossesKg: number;
          weightKg: number;
          receiptsCount: number;
        }
      >();
      for (const key of bucketKeys) {
        trendMap.set(key, {
          key,
          label: period === 'daily' ? formatDayLabel(key) : formatMonthLabel(key),
          revenueKes: 0,
          cogsKes: 0,
          lossesValueKes: 0,
          lossesKg: 0,
          weightKg: 0,
          receiptsCount: 0,
        });
      }

      // Initialize per-product performance map (so 0-sale products appear in Slow Sellers!)
      const prodPerfMap = new Map<
        string,
        {
          productId: string;
          sku: string;
          name: string;
          category: ProductCategory;
          unit: string;
          costingMethod: CutCostingMethod;
          retailPriceKes: number;
          unitCostRefKes: number;
          qtySold: number;
          weightKgSold: number;
          revenueKes: number;
          cogsKes: number;
          lossesKg: number;
          lossesValueKes: number;
          currentStockKg: number;
          lastSoldAt: string | null;
        }
      >();

      for (const p of retailProducts) {
        if (p.butcherySetting?.availableInButchery === false) continue;
        const fallbackTier =
          p.tierPrices.find((t) => t.tier === CustomerTier.SMALL_BUTCHERY) ?? p.tierPrices[0];
        const retailPriceKes =
          p.butcherySetting && p.butcherySetting.retailPriceKes != null
            ? Number(p.butcherySetting.retailPriceKes)
            : fallbackTier
              ? Number(fallbackTier.priceKes)
              : 0;
        const costingMethod =
          p.butcherySetting?.costingMethod ?? CutCostingMethod.SALES_VALUE_ALLOCATION;
        const unitCostRefKes =
          costingMethod === CutCostingMethod.MANUAL_RECIPE && p.butcherySetting?.manualRecipeCostKes
            ? Number(p.butcherySetting.manualRecipeCostKes)
            : Number(p.standardCostPerKg);

        prodPerfMap.set(p.id, {
          productId: p.id,
          sku: p.sku,
          name: p.name,
          category: p.category,
          unit: p.unit,
          costingMethod,
          retailPriceKes,
          unitCostRefKes,
          qtySold: 0,
          weightKgSold: 0,
          revenueKes: 0,
          cogsKes: 0,
          lossesKg: 0,
          lossesValueKes: 0,
          currentStockKg: stockKgMap.get(p.id) ?? 0,
          lastSoldAt: null,
        });
      }

      // Category breakdown map
      const catMap = new Map<
        ProductCategory,
        { category: ProductCategory; revenueKes: number; cogsKes: number; weightKg: number; unitsCount: number }
      >();

      let counterRevenueKes = 0;
      let counterCogsKes = 0;
      let cashKes = 0;
      let mpesaKes = 0;
      let creditKes = 0;
      let totalWeightKgSold = 0;

      for (const sale of sales) {
        const rev = Number(sale.totalKes);
        const cogs = Number(sale.estimatedCogsKes);
        const wt = Number(sale.totalWeightKg);

        counterRevenueKes += rev;
        counterCogsKes += cogs;
        cashKes += Number(sale.cashKes);
        mpesaKes += Number(sale.mpesaKes);
        creditKes += Number(sale.creditKes);
        totalWeightKgSold += wt;

        const key = period === 'daily' ? getNairobiDateKey(sale.soldAt) : nairobiMonthKey(sale.soldAt);
        const bucket = trendMap.get(key);
        if (bucket) {
          bucket.revenueKes = round2(bucket.revenueKes + rev);
          bucket.cogsKes = round2(bucket.cogsKes + cogs);
          bucket.weightKg = round3(bucket.weightKg + wt);
          bucket.receiptsCount += 1;
        }

        const soldIso = sale.soldAt.toISOString();
        for (const item of sale.items) {
          const itemRev = Number(item.lineTotalKes);
          const itemCogs = Number(item.lineCostKes);
          const itemQty = Number(item.quantity);
          const itemWt = Number(item.weightKg);

          const perf = prodPerfMap.get(item.productId);
          if (perf) {
            perf.qtySold = round3(perf.qtySold + itemQty);
            perf.weightKgSold = round3(perf.weightKgSold + itemWt);
            perf.revenueKes = round2(perf.revenueKes + itemRev);
            perf.cogsKes = round2(perf.cogsKes + itemCogs);
            if (!perf.lastSoldAt || soldIso > perf.lastSoldAt) {
              perf.lastSoldAt = soldIso;
            }
          }

          const cat = catMap.get(item.category) ?? {
            category: item.category,
            revenueKes: 0,
            cogsKes: 0,
            weightKg: 0,
            unitsCount: 0,
          };
          cat.revenueKes = round2(cat.revenueKes + itemRev);
          cat.cogsKes = round2(cat.cogsKes + itemCogs);
          cat.weightKg = round3(cat.weightKg + itemWt);
          cat.unitsCount = round3(cat.unitsCount + itemQty);
          catMap.set(item.category, cat);
        }
      }

      // Include delivered hotel carcass orders in period totals & trend
      let hotelCarcassRevenueKes = 0;
      let hotelCarcassCogsKes = 0;
      for (const co of deliveredHotelCarcasses) {
        const rev = Number(co.actualTotalKes ?? co.estimatedTotalKes);
        const wt = Number(co.actualWeightKg ?? co.estimatedWeightKg);
        const cogs = round2(wt * Number(co.carcassProduct.standardCostPerKg));
        hotelCarcassRevenueKes += rev;
        hotelCarcassCogsKes += cogs;
        totalWeightKgSold += wt;

        const dt = co.deliveredAt ?? co.createdAt;
        const key = period === 'daily' ? getNairobiDateKey(dt) : nairobiMonthKey(dt);
        const bucket = trendMap.get(key);
        if (bucket) {
          bucket.revenueKes = round2(bucket.revenueKes + rev);
          bucket.cogsKes = round2(bucket.cogsKes + cogs);
          bucket.weightKg = round3(bucket.weightKg + wt);
          bucket.receiptsCount += 1;
        }
      }

      // Losses
      let totalLossesKg = 0;
      let totalLossesValueKes = 0;
      for (const loss of losses) {
        const wt = Number(loss.weightKg);
        const val = Number(loss.estimatedLossKes);
        totalLossesKg += wt;
        totalLossesValueKes += val;

        const key = period === 'daily' ? getNairobiDateKey(loss.recordedAt) : nairobiMonthKey(loss.recordedAt);
        const bucket = trendMap.get(key);
        if (bucket) {
          bucket.lossesKg = round3(bucket.lossesKg + wt);
          bucket.lossesValueKes = round2(bucket.lossesValueKes + val);
        }

        const perf = prodPerfMap.get(loss.productId);
        if (perf) {
          perf.lossesKg = round3(perf.lossesKg + wt);
          perf.lossesValueKes = round2(perf.lossesValueKes + val);
        }
      }

      // EOD variances
      const eodVarianceKg = round3(eodCounts.reduce((s, e) => s + Number(e.varianceTotalKg), 0));
      const eodVarianceKes = round2(eodCounts.reduce((s, e) => s + Number(e.varianceValueKes), 0));

      const totalRevenueKes = round2(counterRevenueKes + hotelCarcassRevenueKes);
      const totalCogsKes = round2(counterCogsKes + hotelCarcassCogsKes);
      const grossProfitKes = round2(totalRevenueKes - totalCogsKes);
      const netButcheryProfitKes = round2(grossProfitKes - totalLossesValueKes + eodVarianceKes);
      const grossMarginPct =
        totalRevenueKes > 0 ? round2((grossProfitKes / totalRevenueKes) * 100) : 0;
      const netMarginPct =
        totalRevenueKes > 0 ? round2((netButcheryProfitKes / totalRevenueKes) * 100) : 0;

      const allPerformance = Array.from(prodPerfMap.values()).map((p) => {
        const grossProfit = round2(p.revenueKes - p.cogsKes);
        const marginPct = p.revenueKes > 0 ? round2((grossProfit / p.revenueKes) * 100) : 0;
        return {
          productId: p.productId,
          sku: p.sku,
          name: p.name,
          category: p.category,
          unit: p.unit,
          costingMethod: p.costingMethod,
          retailPriceKes: p.retailPriceKes,
          qtySold: p.qtySold,
          weightKgSold: p.weightKgSold,
          revenueKes: p.revenueKes,
          cogsKes: canViewProfit ? p.cogsKes : null,
          grossProfitKes: canViewProfit ? grossProfit : null,
          marginPct: canViewProfit ? marginPct : null,
          lossesKg: p.lossesKg,
          lossesValueKes: canViewProfit ? p.lossesValueKes : null,
          currentStockKg: p.currentStockKg,
          lastSoldAt: p.lastSoldAt,
        };
      });

      const bestSellers = [...allPerformance]
        .sort((a, b) => b.revenueKes - a.revenueKes || b.qtySold - a.qtySold)
        .slice(0, 5);

      const slowSellers = [...allPerformance]
        .sort((a, b) => a.revenueKes - b.revenueKes || a.qtySold - b.qtySold)
        .slice(0, 5);

      // Build live Carcass-to-Cut Sales-Value Allocation templates for Main Office
      const carcassCostingTemplates: Array<{
        carcassProductId: string;
        carcassSku: string;
        carcassName: string;
        inputWeightKg: number;
        purchaseCostPerKgKes: number;
        totalCarcassCostKes: number;
        trimWasteKg: number;
        yieldPct: number;
        totalProjectedRevenueKes: number;
        projectedProfitKes: number;
        projectedMarginPct: number;
        cuts: Array<{
          productId: string;
          sku: string;
          name: string;
          yieldWeightKg: number;
          retailPricePerKgKes: number;
          salesValueKes: number;
          salesSharePct: number;
          allocatedCostPerKgKes: number;
          allocatedTotalCostKes: number;
          profitKes: number;
          marginPct: number;
        }>;
      }> = [];

      if (canViewProfit) {
        for (const raw of rawCarcasses) {
          const linkedCuts = retailProducts.filter(
            (rp) =>
              rp.butcherySetting?.costingMethod === CutCostingMethod.SALES_VALUE_ALLOCATION &&
              (rp.butcherySetting.carcassSourceProductId === raw.id ||
                (!rp.butcherySetting.carcassSourceProductId && rp.category === raw.category))
          );
          if (linkedCuts.length === 0) continue;

          const inputWeightKg = Number(raw.unitWeightKg) > 0 ? Number(raw.unitWeightKg) : 100;
          const purchaseCostPerKgKes = Number(raw.standardCostPerKg);
          const totalCarcassCostKes = round2(inputWeightKg * purchaseCostPerKgKes);
          const trimWasteKg = round3(inputWeightKg * 0.14);
          const usableKg = round3(inputWeightKg - trimWasteKg);

          // Realistic proportional yield weights across linked cuts
          const weightShares =
            linkedCuts.length === 1
              ? [1]
              : linkedCuts.map((c, idx) => {
                const lower = c.name.toLowerCase();
                if (lower.includes('stew') || lower.includes('bone-in')) return 0.45;
                if (lower.includes('t-bone') || lower.includes('sirloin')) return 0.25;
                if (lower.includes('ribeye') || lower.includes('fillet')) return 0.16;
                if (lower.includes('matumbo') || lower.includes('tripe')) return 0.14;
                return idx === 0 ? 0.6 : 0.4 / (linkedCuts.length - 1);
              });
          const shareSum = weightShares.reduce((s, w) => s + w, 0);

          let remainingUsableKg = usableKg;
          const drafts = linkedCuts.map((c, idx) => {
            const fallbackTier =
              c.tierPrices.find((t) => t.tier === CustomerTier.SMALL_BUTCHERY) ?? c.tierPrices[0];
            const retailPrice =
              c.butcherySetting && c.butcherySetting.retailPriceKes != null
                ? Number(c.butcherySetting.retailPriceKes)
                : fallbackTier
                  ? Number(fallbackTier.priceKes)
                  : Number(c.standardCostPerKg) * 1.25;
            const rawOutKg =
              idx === linkedCuts.length - 1
                ? round3(Math.max(0.001, remainingUsableKg))
                : round3((usableKg * weightShares[idx]) / shareSum);
            const outKg = Math.min(rawOutKg, round3(Math.max(0.001, remainingUsableKg)));
            remainingUsableKg = round3(Math.max(0, remainingUsableKg - outKg));
            return {
              productId: c.id,
              sku: c.sku,
              name: c.name,
              outputWeightKg: outKg,
              trayCount: 0,
              referencePricePerKg: retailPrice,
            };
          });

          const alloc = calculateProcessingAllocation({
            inputWeightKg,
            inputCostTotalKes: totalCarcassCostKes,
            trimWasteKg,
            outputs: drafts.map((d) => ({
              productId: d.productId,
              outputWeightKg: d.outputWeightKg,
              trayCount: 0,
              referencePricePerKg: d.referencePricePerKg,
            })),
          });

          const totalProjRev = round2(
            drafts.reduce((s, d) => s + d.outputWeightKg * d.referencePricePerKg, 0)
          );
          const projProfit = round2(totalProjRev - totalCarcassCostKes);

          carcassCostingTemplates.push({
            carcassProductId: raw.id,
            carcassSku: raw.sku,
            carcassName: raw.name,
            inputWeightKg,
            purchaseCostPerKgKes,
            totalCarcassCostKes,
            trimWasteKg,
            yieldPct: alloc.yieldPercent,
            totalProjectedRevenueKes: totalProjRev,
            projectedProfitKes: projProfit,
            projectedMarginPct: totalProjRev > 0 ? round2((projProfit / totalProjRev) * 100) : 0,
            cuts: alloc.allocatedOutputs.map((ao, idx) => {
              const d = drafts[idx];
              const salesValueKes = round2(d.outputWeightKg * d.referencePricePerKg);
              const profitKes = round2(salesValueKes - ao.allocatedTotalKes);
              return {
                productId: d.productId,
                sku: d.sku,
                name: d.name,
                yieldWeightKg: d.outputWeightKg,
                retailPricePerKgKes: d.referencePricePerKg,
                salesValueKes,
                salesSharePct: totalProjRev > 0 ? round2((salesValueKes / totalProjRev) * 100) : 0,
                allocatedCostPerKgKes: ao.allocatedCostPerKg,
                allocatedTotalCostKes: ao.allocatedTotalKes,
                profitKes,
                marginPct: salesValueKes > 0 ? round2((profitKes / salesValueKes) * 100) : 0,
              };
            }),
          });
        }
      }

      const recipeCostItems = canViewProfit
        ? retailProducts
          .filter((p) => p.butcherySetting?.costingMethod === CutCostingMethod.MANUAL_RECIPE)
          .map((p) => {
            const sell =
              p.butcherySetting?.retailPriceKes != null
                ? Number(p.butcherySetting.retailPriceKes)
                : 0;
            const cost = Number(p.butcherySetting!.manualRecipeCostKes ?? p.standardCostPerKg);
            const profit = round2(sell - cost);
            return {
              productId: p.id,
              sku: p.sku,
              name: p.name,
              unit: p.unit,
              retailPriceKes: sell,
              recipeCostKes: cost,
              profitPerUnitKes: profit,
              marginPct: sell > 0 ? round2((profit / sell) * 100) : 0,
            };
          })
        : [];

      res.json({
        branch: { id: branch.id, code: branch.code, name: branch.name },
        period,
        canViewProfit,
        pnlSummary: {
          receiptsCount: sales.length + deliveredHotelCarcasses.length,
          counterRevenueKes: round2(counterRevenueKes),
          hotelCarcassRevenueKes: round2(hotelCarcassRevenueKes),
          totalRevenueKes,
          totalWeightKgSold: round3(totalWeightKgSold),
          totalCogsKes: canViewProfit ? totalCogsKes : null,
          lossesKg: round3(totalLossesKg),
          lossesValueKes: canViewProfit ? round2(totalLossesValueKes) : null,
          eodVarianceKg,
          eodVarianceKes: canViewProfit ? eodVarianceKes : null,
          grossProfitKes: canViewProfit ? grossProfitKes : null,
          netButcheryProfitKes: canViewProfit ? netButcheryProfitKes : null,
          grossMarginPct: canViewProfit ? grossMarginPct : null,
          netMarginPct: canViewProfit ? netMarginPct : null,
          paymentMix: {
            cashKes: round2(cashKes),
            mpesaKes: round2(mpesaKes),
            creditKes: round2(creditKes),
          },
        },
        trendSeries: Array.from(trendMap.values()).map((b) => ({
          key: b.key,
          label: b.label,
          revenueKes: b.revenueKes,
          profitKes: canViewProfit ? round2(b.revenueKes - b.cogsKes - b.lossesValueKes) : null,
          weightKg: b.weightKg,
          receiptsCount: b.receiptsCount,
          lossesKg: b.lossesKg,
        })),
        categoryBreakdown: Array.from(catMap.values())
          .sort((a, b) => b.revenueKes - a.revenueKes)
          .map((c) => {
            const gp = round2(c.revenueKes - c.cogsKes);
            return {
              category: c.category,
              revenueKes: c.revenueKes,
              weightKg: c.weightKg,
              unitsCount: c.unitsCount,
              cogsKes: canViewProfit ? c.cogsKes : null,
              grossProfitKes: canViewProfit ? gp : null,
              marginPct: canViewProfit && c.revenueKes > 0 ? round2((gp / c.revenueKes) * 100) : null,
            };
          }),
        bestSellers,
        slowSellers,
        productPerformance: allPerformance.sort((a, b) => b.revenueKes - a.revenueKes),
        carcassCostingTemplates,
        recipeCostItems,
      });
    } catch (err) {
      next(err);
    }
  }
);

butcheryAnalyticsRouter.post(
  '/analytics/carcass-cost-preview',
  validateBody(carcassPreviewSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const canViewProfit =
        hasCapability(actor.role, 'canViewCompanyProfit') ||
        hasCapability(actor.role, 'canManageButcherySetup');
      if (!canViewProfit) {
        throw new AppError(
          403,
          'PROFIT_COSTING_RESTRICTED',
          'Carcass costing and profit breakdown is restricted to Main Office and Finance.'
        );
      }

      const data = req.body as z.infer<typeof carcassPreviewSchema>;
      const totalCarcassCostKes = round2(data.inputWeightKg * data.purchaseCostPerKgKes);

      const alloc = calculateProcessingAllocation({
        inputWeightKg: data.inputWeightKg,
        inputCostTotalKes: totalCarcassCostKes,
        trimWasteKg: data.trimWasteKg,
        outputs: data.cuts.map((c, idx) => ({
          productId: c.productId || `cut-${idx + 1}`,
          outputWeightKg: c.yieldWeightKg,
          trayCount: 0,
          referencePricePerKg: c.retailPricePerKgKes,
        })),
      });

      const totalProjectedRevenueKes = round2(
        data.cuts.reduce((s, c) => s + c.yieldWeightKg * c.retailPricePerKgKes, 0)
      );
      const projectedProfitKes = round2(totalProjectedRevenueKes - totalCarcassCostKes);

      res.json({
        inputWeightKg: data.inputWeightKg,
        purchaseCostPerKgKes: data.purchaseCostPerKgKes,
        totalCarcassCostKes,
        trimWasteKg: data.trimWasteKg,
        totalOutputKg: alloc.totalOutputKg,
        shrinkageLossKg: alloc.shrinkageLossKg,
        yieldPct: alloc.yieldPercent,
        totalProjectedRevenueKes,
        projectedProfitKes,
        projectedMarginPct:
          totalProjectedRevenueKes > 0
            ? round2((projectedProfitKes / totalProjectedRevenueKes) * 100)
            : 0,
        cuts: alloc.allocatedOutputs.map((ao, idx) => {
          const c = data.cuts[idx];
          const salesValueKes = round2(c.yieldWeightKg * c.retailPricePerKgKes);
          const profitKes = round2(salesValueKes - ao.allocatedTotalKes);
          return {
            name: c.name,
            yieldWeightKg: c.yieldWeightKg,
            retailPricePerKgKes: c.retailPricePerKgKes,
            salesValueKes,
            salesSharePct:
              totalProjectedRevenueKes > 0
                ? round2((salesValueKes / totalProjectedRevenueKes) * 100)
                : 0,
            allocatedCostPerKgKes: ao.allocatedCostPerKg,
            allocatedTotalCostKes: ao.allocatedTotalKes,
            profitKes,
            marginPct: salesValueKes > 0 ? round2((profitKes / salesValueKes) * 100) : 0,
          };
        }),
      });
    } catch (err) {
      next(err);
    }
  }
);

