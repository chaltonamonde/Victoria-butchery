import {
  CustomerTier,
  DocumentStatus,
  LedgerEntryType,
  NotificationCategory,
  NotificationSeverity,
  OrderStatus,
  Role,
  WastageStatus,
} from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { writeAuditLog } from '../lib/audit.js';
import { createRoleNotification } from '../lib/notifications.js';
import {
  assertPeriodOpen,
  getNairobiDateKey,
  getNairobiMonthKey,
  getNairobiYearKey,
} from '../lib/financialPeriods.js';
import { prisma } from '../lib/prisma.js';
import { nextExpenseCode } from '../lib/sequences.js';
import { requireAuth, requireCapability, requireRoles } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';

export const reportsRouter = Router();

reportsRouter.use(requireAuth);

const expenseSchema = z.object({
  category: z.enum([
    'cold_room_power',
    'reefer_fuel',
    'packaging',
    'veterinary_levy',
    'branch_ops',
  ]),
  branchId: z.string().min(1),
  description: z.string().min(3).max(300),
  amountKes: z.number().positive(),
});

reportsRouter.get('/pnl', requireCapability('canViewCompanyProfit'), async (_req, res, next) => {
  try {
    const [orders, expenses, customers, suppliers, wastages, ledgerAdjustments, branches, dailySales, butcheryLosses] =
      await Promise.all([
        prisma.order.findMany({
          where: { status: { not: 'CANCELLED' } },
          include: { items: { include: { product: true } }, customer: true, branch: true },
        }),
        prisma.expenseRecord.findMany({ orderBy: { expenseDate: 'desc' } }),
        prisma.customer.findMany(),
        prisma.supplier.findMany(),
        prisma.wastageAdjustment.findMany({
          where: { status: WastageStatus.APPLIED },
          include: { batch: true },
        }),
        prisma.financialLedgerEntry.findMany({
          where: {
            entryType: {
              in: [
                LedgerEntryType.STOCK_RECONCILIATION_GAIN,
                LedgerEntryType.STOCK_RECONCILIATION_LOSS,
              ],
            },
          },
        }),
        prisma.branch.findMany({ orderBy: { name: 'asc' } }),
        typeof prisma.butcheryDailySale?.findMany === 'function'
          ? prisma.butcheryDailySale.findMany({
              where: { status: DocumentStatus.COMPLETED },
              orderBy: { saleDate: 'desc' },
            })
          : Promise.resolve([]),
        typeof prisma.butcheryLossRecord?.findMany === 'function'
          ? prisma.butcheryLossRecord.findMany({
              select: { estimatedLossKes: true },
            })
          : Promise.resolve([]),
      ]);

    const branchMap = new Map<string, { id: string; name: string; revKes: number; cogsKes: number }>();
    for (const br of branches) {
      branchMap.set(br.id, { id: br.id, name: br.name, revKes: 0, cogsKes: 0 });
    }

    const dailyMap = new Map<
      string,
      { date: string; orderSalesKes: number; dailySheetSalesKes: number; totalSalesKes: number; cogsKes: number }
    >();
    const monthlyMap = new Map<
      string,
      { month: string; revenueKes: number; cogsKes: number; expensesKes: number }
    >();

    const touchDay = (dateKey: string) => {
      let d = dailyMap.get(dateKey);
      if (!d) {
        d = { date: dateKey, orderSalesKes: 0, dailySheetSalesKes: 0, totalSalesKes: 0, cogsKes: 0 };
        dailyMap.set(dateKey, d);
      }
      return d;
    };
    const touchMonth = (monthKey: string) => {
      let m = monthlyMap.get(monthKey);
      if (!m) {
        m = { month: monthKey, revenueKes: 0, cogsKes: 0, expensesKes: 0 };
        monthlyMap.set(monthKey, m);
      }
      return m;
    };

    let totalRevenueKes = 0;
    let totalCogsKes = 0;

    for (const o of orders) {
      const orderRev = Number(o.subtotalKes);
      const orderCogs =
        o.actualCogsKes !== null && o.actualCogsKes !== undefined && Number(o.actualCogsKes) > 0
          ? Number(o.actualCogsKes)
          : o.items.reduce(
              (x, i) => x + Number(i.weightKg) * Number(i.product.standardCostPerKg),
              0
            );
      totalRevenueKes += orderRev;
      totalCogsKes += orderCogs;
      const entry = branchMap.get(o.branchId);
      if (entry) {
        entry.revKes += orderRev;
        entry.cogsKes += orderCogs;
      }

      const dKey = getNairobiDateKey(o.deliveryDate ?? new Date());
      const dayRow = touchDay(dKey);
      dayRow.orderSalesKes += orderRev;
      dayRow.totalSalesKes += orderRev;
      dayRow.cogsKes += orderCogs;

      const monthRow = touchMonth(dKey.slice(0, 7));
      monthRow.revenueKes += orderRev;
      monthRow.cogsKes += orderCogs;
    }

    let butcheryDailySalesRevenueKes = 0;
    for (const s of dailySales) {
      const rev = Number(s.totalSalesKes);
      const cogs = Number(s.estimatedCogsKes);
      butcheryDailySalesRevenueKes += rev;
      totalRevenueKes += rev;
      totalCogsKes += cogs;
      const entry = branchMap.get(s.branchId);
      if (entry) {
        entry.revKes += rev;
        entry.cogsKes += cogs;
      }

      const dKey = getNairobiDateKey(s.saleDate);
      const dayRow = touchDay(dKey);
      dayRow.dailySheetSalesKes += rev;
      dayRow.totalSalesKes += rev;
      dayRow.cogsKes += cogs;

      const monthRow = touchMonth(dKey.slice(0, 7));
      monthRow.revenueKes += rev;
      monthRow.cogsKes += cogs;
    }

    for (const e of expenses) {
      const mKey = getNairobiMonthKey(e.expenseDate ?? new Date());
      touchMonth(mKey).expensesKes += Number(e.amountKes);
    }

    const totalButcheryLossKes = butcheryLosses.reduce(
      (sum, bl) => sum + Math.round(Number(bl.estimatedLossKes ?? 0)),
      0
    );
    const totalWastageLossKes =
      wastages.reduce(
        (sum, w) => sum + Math.round(Number(w.quantityKg) * Number(w.batch?.unitCostPerKg ?? 0)),
        0
      ) + totalButcheryLossKes;
    const reconcileGainKes = ledgerAdjustments
      .filter((l) => l.entryType === LedgerEntryType.STOCK_RECONCILIATION_GAIN)
      .reduce((sum, l) => sum + Number(l.amountKes), 0);
    const reconcileLossKes = ledgerAdjustments
      .filter((l) => l.entryType === LedgerEntryType.STOCK_RECONCILIATION_LOSS)
      .reduce((sum, l) => sum + Number(l.amountKes), 0);
    const netStockAdjustmentLossKes = Number(
      (totalWastageLossKes + reconcileLossKes - reconcileGainKes).toFixed(2)
    );

    const totalExpensesKes = expenses.reduce((s, e) => s + Number(e.amountKes), 0);
    const totalReceivablesKes = customers.reduce((s, c) => s + Number(c.currentBalanceKes), 0);
    const totalPayablesKes = suppliers.reduce((s, sp) => s + Number(sp.payableBalanceKes), 0);

    const grossProfitKes = Number(
      (totalRevenueKes - totalCogsKes - netStockAdjustmentLossKes).toFixed(2)
    );
    const netProfitKes = Number((grossProfitKes - totalExpensesKes).toFixed(2));

    const branchBreakdown = Array.from(branchMap.values()).map((b) => ({
      id: b.id,
      name: b.name,
      revKes: Math.round(b.revKes),
      cogsKes: Math.round(b.cogsKes),
      marginPct:
        b.revKes > 0 ? Number((((b.revKes - b.cogsKes) / b.revKes) * 100).toFixed(1)) : 0,
    }));

    const dailySalesSeries = Array.from(dailyMap.values())
      .map((d) => ({
        date: d.date,
        orderSalesKes: Math.round(d.orderSalesKes),
        dailySheetSalesKes: Math.round(d.dailySheetSalesKes),
        totalSalesKes: Math.round(d.totalSalesKes),
        cogsKes: Math.round(d.cogsKes),
        estimatedProfitKes: Math.round(d.totalSalesKes - d.cogsKes),
      }))
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 31);

    const monthlySalesSeries = Array.from(monthlyMap.values())
      .map((m) => {
        const rev = Math.round(m.revenueKes);
        const cogs = Math.round(m.cogsKes);
        const exp = Math.round(m.expensesKes);
        const gp = rev - cogs;
        const np = gp - exp;
        return {
          month: m.month,
          revenueKes: rev,
          cogsKes: cogs,
          expensesKes: exp,
          grossProfitKes: gp,
          netProfitKes: np,
          marginPct: rev > 0 ? Number(((gp / rev) * 100).toFixed(1)) : 0,
        };
      })
      .sort((a, b) => b.month.localeCompare(a.month))
      .slice(0, 12);

    res.json({
      totalRevenueKes: Math.round(totalRevenueKes),
      totalCogsKes: Math.round(totalCogsKes),
      butcheryDailySalesRevenueKes: Math.round(butcheryDailySalesRevenueKes),
      totalWastageLossKes,
      netStockAdjustmentLossKes,
      grossProfitKes,
      totalExpensesKes: Math.round(totalExpensesKes),
      netProfitKes,
      totalReceivablesKes: Math.round(totalReceivablesKes),
      totalPayablesKes: Math.round(totalPayablesKes),
      branchBreakdown,
      dailySalesSeries,
      monthlySalesSeries,
      expenses,
    });
  } catch (err) {
    next(err);
  }
});

reportsRouter.post(
  '/expenses',
  requireCapability('canEditFinance'),
  validateBody(expenseSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const input = req.body as z.infer<typeof expenseSchema>;

      const expense = await prisma.$transaction(async (tx) => {
        await assertPeriodOpen(tx, new Date(), 'record an operating expense');
        const code = await nextExpenseCode(tx);

        const created = await tx.expenseRecord.create({
          data: {
            code,
            category: input.category,
            branchId: input.branchId,
            description: input.description.trim(),
            amountKes: input.amountKes,
            recordedByName: actor.name,
          },
        });

        await tx.financialLedgerEntry.create({
          data: {
            entryType: LedgerEntryType.EXPENSE,
            referenceCode: code,
            amountKes: input.amountKes,
            branchId: input.branchId,
            note: input.description.trim(),
          },
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'reports',
          action: 'EXPENSE_RECORDED',
          summary: `Logged ${code}: ${input.description.trim()} (KSh ${input.amountKes.toLocaleString()}).`,
          oldValue: 'Operating Ledger',
          newValue: `-KSh ${input.amountKes.toLocaleString()}`,
        });

        await createRoleNotification(tx, {
          targetRole: Role.ADMIN,
          severity: input.amountKes >= 50_000 ? NotificationSeverity.WARNING : NotificationSeverity.INFO,
          category: NotificationCategory.FINANCE,
          actorId: actor.sub,
          actorName: actor.name,
          actionLabel: 'View Expenses',
          title: `Operating Expense Logged: ${code}`,
          message: `${actor.name} recorded KSh ${input.amountKes.toLocaleString()} (${input.category}) — ${input.description.trim()}.`,
          module: 'reports',
          referenceType: 'expense',
          referenceId: created.id,
        });

        return created;
      });

      res.status(201).json({ expense });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * C2: Unified Revenue Analysis (Day / Month / Year, By Product incl. retail POS,
 * By Outlet/Branch, By Customer Type + Walk-In, Profit, & Prior-Period Comparisons).
 */
reportsRouter.get(
  '/revenue-analysis',
  requireCapability('canViewCompanyProfit'),
  async (_req, res, next) => {
    try {
      const [branches, orders, dailySales, retailSales, expenses, wastages, butcheryLosses] =
        await Promise.all([
          prisma.branch.findMany({ orderBy: { isCentralPlant: 'desc' } }),
          prisma.order.findMany({
            where: { status: { not: OrderStatus.CANCELLED } },
            include: {
              customer: { select: { id: true, name: true, tier: true } },
              items: {
                include: {
                  product: {
                    select: {
                      id: true,
                      sku: true,
                      name: true,
                      category: true,
                      unitWeightKg: true,
                      standardCostPerKg: true,
                    },
                  },
                },
              },
            },
          }),
          prisma.butcheryDailySale.findMany({ where: { status: DocumentStatus.COMPLETED } }),
          typeof prisma.butcherySale?.findMany === 'function'
            ? prisma.butcherySale.findMany({ include: { items: true } })
            : Promise.resolve([]),
          prisma.expenseRecord.findMany(),
          prisma.wastageAdjustment.findMany({
            where: { status: WastageStatus.APPLIED },
            include: { batch: true },
          }),
          typeof prisma.butcheryLossRecord?.findMany === 'function'
            ? prisma.butcheryLossRecord.findMany()
            : Promise.resolve([]),
        ]);

      const branchMap = new Map(branches.map((b) => [b.id, b]));
      type Bucket = {
        key: string;
        revenueKes: number;
        cogsKes: number;
        expensesKes: number;
        lossesKes: number;
        ordersCount: number;
      };
      const dailyMap = new Map<string, Bucket>();
      const monthlyMap = new Map<string, Bucket>();
      const yearlyMap = new Map<string, Bucket>();

      const touch = (map: Map<string, Bucket>, key: string) => {
        const existing = map.get(key);
        if (existing) return existing;
        const fresh: Bucket = {
          key,
          revenueKes: 0,
          cogsKes: 0,
          expensesKes: 0,
          lossesKes: 0,
          ordersCount: 0,
        };
        map.set(key, fresh);
        return fresh;
      };

      const productMap = new Map<
        string,
        {
          productId: string;
          sku: string;
          name: string;
          category: string;
          kgSold: number;
          revenueKes: number;
          cogsKes: number;
        }
      >();
      const outletMap = new Map<
        string,
        {
          branchId: string;
          branchCode: string;
          branchName: string;
          wholesaleRevKes: number;
          retailRevKes: number;
          revenueKes: number;
          cogsKes: number;
        }
      >();
      const customerTypeLabels: Record<string, string> = {
        [CustomerTier.KEY_SUPERMARKET]: 'Supermarkets (Naivas / Quickmart)',
        [CustomerTier.CORPORATE_HOTEL]: 'Hotels, Institutions & NYS',
        [CustomerTier.SMALL_BUTCHERY]: 'Partner Butcheries',
        [CustomerTier.INTERNAL_BRANCH]: 'Internal Branches',
        RETAIL_WALK_IN: 'Walk-In Butchery Counter',
      };
      const customerTypeMap = new Map<
        string,
        { customerType: string; label: string; revenueKes: number; cogsKes: number; count: number }
      >();

      const touchOutlet = (branchId: string) => {
        const ex = outletMap.get(branchId);
        if (ex) return ex;
        const br = branchMap.get(branchId);
        const fresh = {
          branchId,
          branchCode: br?.code ?? branchId,
          branchName: br?.name ?? 'Victoria Branch',
          wholesaleRevKes: 0,
          retailRevKes: 0,
          revenueKes: 0,
          cogsKes: 0,
        };
        outletMap.set(branchId, fresh);
        return fresh;
      };
      const touchCustType = (typeKey: string) => {
        const ex = customerTypeMap.get(typeKey);
        if (ex) return ex;
        const fresh = {
          customerType: typeKey,
          label: customerTypeLabels[typeKey] ?? typeKey,
          revenueKes: 0,
          cogsKes: 0,
          count: 0,
        };
        customerTypeMap.set(typeKey, fresh);
        return fresh;
      };

      for (const b of branches) touchOutlet(b.id);

      for (const o of orders) {
        const dKey = getNairobiDateKey(o.deliveryDate);
        const mKey = getNairobiMonthKey(o.deliveryDate);
        const yKey = getNairobiYearKey(o.deliveryDate);
        const rev = Number(o.subtotalKes);
        const cogs =
          o.actualCogsKes !== null && o.actualCogsKes !== undefined
            ? Number(o.actualCogsKes)
            : o.items.reduce(
                (s, it) =>
                  s +
                  Number(it.quantity) *
                    Number(it.product.unitWeightKg) *
                    Number(it.product.standardCostPerKg),
                0
              );

        for (const [mp, k] of [
          [dailyMap, dKey],
          [monthlyMap, mKey],
          [yearlyMap, yKey],
        ] as const) {
          const b = touch(mp, k);
          b.revenueKes += rev;
          b.cogsKes += cogs;
          b.ordersCount += 1;
        }

        const out = touchOutlet(o.branchId);
        out.wholesaleRevKes += rev;
        out.revenueKes += rev;
        out.cogsKes += cogs;

        const ct = touchCustType(o.customer?.tier ?? CustomerTier.SMALL_BUTCHERY);
        ct.revenueKes += rev;
        ct.cogsKes += cogs;
        ct.count += 1;

        for (const it of o.items) {
          const pr = productMap.get(it.productId) ?? {
            productId: it.productId,
            sku: it.product.sku,
            name: it.product.name,
            category: it.product.category,
            kgSold: 0,
            revenueKes: 0,
            cogsKes: 0,
          };
          pr.kgSold += Number(it.weightKg);
          pr.revenueKes += Number(it.lineTotalKes);
          pr.cogsKes += Number(it.weightKg) * Number(it.product.standardCostPerKg);
          productMap.set(it.productId, pr);
        }
      }

      for (const ds of dailySales) {
        const dKey = getNairobiDateKey(ds.saleDate);
        const mKey = getNairobiMonthKey(ds.saleDate);
        const yKey = getNairobiYearKey(ds.saleDate);
        const rev = Number(ds.totalSalesKes);
        const cogs = Number(ds.estimatedCogsKes);
        for (const [mp, k] of [
          [dailyMap, dKey],
          [monthlyMap, mKey],
          [yearlyMap, yKey],
        ] as const) {
          const b = touch(mp, k);
          b.revenueKes += rev;
          b.cogsKes += cogs;
          b.ordersCount += ds.receiptsCount || 1;
        }
        const out = touchOutlet(ds.branchId);
        out.retailRevKes += rev;
        out.revenueKes += rev;
        out.cogsKes += cogs;

        const ct = touchCustType('RETAIL_WALK_IN');
        ct.revenueKes += rev;
        ct.cogsKes += cogs;
        ct.count += ds.receiptsCount || 1;
      }

      for (const rs of retailSales) {
        for (const it of rs.items) {
          const pr = productMap.get(it.productId) ?? {
            productId: it.productId,
            sku: it.sku,
            name: it.productName,
            category: it.category,
            kgSold: 0,
            revenueKes: 0,
            cogsKes: 0,
          };
          pr.kgSold += Number(it.weightKg);
          pr.revenueKes += Number(it.lineTotalKes);
          pr.cogsKes += Number(it.lineCostKes);
          productMap.set(it.productId, pr);
        }
      }

      for (const e of expenses) {
        const amt = Number(e.amountKes);
        touch(dailyMap, getNairobiDateKey(e.expenseDate)).expensesKes += amt;
        touch(monthlyMap, getNairobiMonthKey(e.expenseDate)).expensesKes += amt;
        touch(yearlyMap, getNairobiYearKey(e.expenseDate)).expensesKes += amt;
      }
      for (const w of wastages) {
        const lossVal = Number(w.quantityKg) * Number(w.batch?.unitCostPerKg ?? 0);
        touch(dailyMap, getNairobiDateKey(w.createdAt)).lossesKes += lossVal;
        touch(monthlyMap, getNairobiMonthKey(w.createdAt)).lossesKes += lossVal;
        touch(yearlyMap, getNairobiYearKey(w.createdAt)).lossesKes += lossVal;
      }
      for (const bl of butcheryLosses) {
        const lossVal = Number(bl.estimatedLossKes);
        touch(dailyMap, getNairobiDateKey(bl.recordedAt)).lossesKes += lossVal;
        touch(monthlyMap, getNairobiMonthKey(bl.recordedAt)).lossesKes += lossVal;
        touch(yearlyMap, getNairobiYearKey(bl.recordedAt)).lossesKes += lossVal;
      }

      const formatSeries = (map: Map<string, Bucket>, limit: number) => {
        const sortedAsc = Array.from(map.values()).sort((a, b) => a.key.localeCompare(b.key));
        const sliced = sortedAsc.slice(-limit);
        return sliced.map((cur, idx) => {
          const prev = idx > 0 ? sliced[idx - 1] : null;
          const rev = Math.round(cur.revenueKes);
          const cogs = Math.round(cur.cogsKes);
          const exp = Math.round(cur.expensesKes);
          const losses = Math.round(cur.lossesKes);
          const gp = rev - cogs - losses;
          const np = gp - exp;
          const prevRev = prev ? Math.round(prev.revenueKes) : null;
          const deltaRevKes = prevRev !== null ? rev - prevRev : null;
          const deltaRevPct =
            prevRev !== null && prevRev > 0
              ? Number((((rev - prevRev) / prevRev) * 100).toFixed(1))
              : null;
          return {
            periodKey: cur.key,
            revenueKes: rev,
            cogsKes: cogs,
            lossesKes: losses,
            expensesKes: exp,
            grossProfitKes: gp,
            netProfitKes: np,
            marginPct: rev > 0 ? Number(((gp / rev) * 100).toFixed(1)) : 0,
            ordersCount: cur.ordersCount,
            previousRevenueKes: prevRev,
            deltaRevenueKes: deltaRevKes,
            deltaRevenuePct: deltaRevPct,
          };
        });
      };

      const dailySeries = formatSeries(dailyMap, 31);
      const monthlySeries = formatSeries(monthlyMap, 12);
      const yearlySeries = formatSeries(yearlyMap, 10);

      const latestMonth = monthlySeries[monthlySeries.length - 1] ?? null;
      const prevMonth = monthlySeries.length >= 2 ? monthlySeries[monthlySeries.length - 2] : null;
      const latestYear = yearlySeries[yearlySeries.length - 1] ?? null;
      const prevYear = yearlySeries.length >= 2 ? yearlySeries[yearlySeries.length - 2] : null;

      res.json({
        generatedAt: new Date().toISOString(),
        comparisons: {
          currentMonth: latestMonth,
          previousMonth: prevMonth,
          monthOverMonthPct:
            latestMonth && prevMonth && prevMonth.revenueKes > 0
              ? Number(
                  (((latestMonth.revenueKes - prevMonth.revenueKes) / prevMonth.revenueKes) * 100).toFixed(1)
                )
              : null,
          currentYear: latestYear,
          previousYear: prevYear,
          yearOverYearPct:
            latestYear && prevYear && prevYear.revenueKes > 0
              ? Number(
                  (((latestYear.revenueKes - prevYear.revenueKes) / prevYear.revenueKes) * 100).toFixed(1)
                )
              : null,
        },
        dailySeries,
        monthlySeries,
        yearlySeries,
        byProduct: Array.from(productMap.values())
          .map((p) => {
            const rev = Math.round(p.revenueKes);
            const cogs = Math.round(p.cogsKes);
            const profit = rev - cogs;
            return {
              ...p,
              kgSold: Number(p.kgSold.toFixed(1)),
              revenueKes: rev,
              cogsKes: cogs,
              profitKes: profit,
              marginPct: rev > 0 ? Number(((profit / rev) * 100).toFixed(1)) : 0,
            };
          })
          .sort((a, b) => b.revenueKes - a.revenueKes),
        byOutlet: Array.from(outletMap.values())
          .map((o) => {
            const rev = Math.round(o.revenueKes);
            const cogs = Math.round(o.cogsKes);
            const profit = rev - cogs;
            return {
              ...o,
              wholesaleRevKes: Math.round(o.wholesaleRevKes),
              retailRevKes: Math.round(o.retailRevKes),
              revenueKes: rev,
              cogsKes: cogs,
              profitKes: profit,
              marginPct: rev > 0 ? Number(((profit / rev) * 100).toFixed(1)) : 0,
            };
          })
          .sort((a, b) => b.revenueKes - a.revenueKes),
        byCustomerType: Array.from(customerTypeMap.values())
          .map((c) => {
            const rev = Math.round(c.revenueKes);
            const cogs = Math.round(c.cogsKes);
            const profit = rev - cogs;
            return {
              ...c,
              revenueKes: rev,
              cogsKes: cogs,
              profitKes: profit,
              marginPct: rev > 0 ? Number(((profit / rev) * 100).toFixed(1)) : 0,
            };
          })
          .sort((a, b) => b.revenueKes - a.revenueKes),
      });
    } catch (err) {
      next(err);
    }
  }
);

reportsRouter.get(
  '/audit',
  requireRoles(Role.ADMIN),
  async (req, res, next) => {
    try {
      const securityOnly =
        req.query.securityOnly === '1' || req.query.securityOnly === 'true';
      const moduleFilter =
        typeof req.query.module === 'string' && req.query.module.trim()
          ? req.query.module.trim()
          : undefined;
      const rawLimit = Number(req.query.limit);
      const take =
        Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(Math.floor(rawLimit), 500) : 150;

      const where = securityOnly
        ? { module: { in: ['auth', 'users'] } }
        : moduleFilter
          ? { module: moduleFilter }
          : undefined;

      const entries = await prisma.auditLog.findMany({
        ...(where ? { where } : {}),
        orderBy: { createdAt: 'desc' },
        take,
      });
      res.json({ auditLog: entries });
    } catch (err) {
      next(err);
    }
  }
);

