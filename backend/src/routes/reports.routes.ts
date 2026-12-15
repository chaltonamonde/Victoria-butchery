import { DocumentStatus, LedgerEntryType, Role, WastageStatus } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { writeAuditLog } from '../lib/audit.js';
import { prisma } from '../lib/prisma.js';
import { getNairobiDateKey } from '../lib/sessions.js';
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
    const [orders, expenses, customers, suppliers, wastages, ledgerAdjustments, branches, dailySales] =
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

      const dKey = (o.deliveryDate ?? new Date()).toISOString().slice(0, 10);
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
      const mKey = (e.expenseDate ?? new Date()).toISOString().slice(0, 7);
      touchMonth(mKey).expensesKes += Number(e.amountKes);
    }

    const totalWastageLossKes = wastages.reduce(
      (sum, w) => sum + Math.round(Number(w.quantityKg) * Number(w.batch?.unitCostPerKg ?? 0)),
      0
    );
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

        return created;
      });

      res.status(201).json({ expense });
    } catch (err) {
      next(err);
    }
  }
);

reportsRouter.get(
  '/audit',
  requireRoles(Role.ADMIN),
  async (_req, res, next) => {
    try {
      const entries = await prisma.auditLog.findMany({
        orderBy: { createdAt: 'desc' },
        take: 150,
      });
      res.json({ auditLog: entries });
    } catch (err) {
      next(err);
    }
  }
);

