import { LedgerEntryType, Role, WastageStatus } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { writeAuditLog } from '../lib/audit.js';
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
    const [orders, expenses, customers, suppliers, wastages, ledgerAdjustments, branches] =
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
      ]);

    const branchMap = new Map<string, { id: string; name: string; revKes: number; cogsKes: number }>();
    for (const br of branches) {
      branchMap.set(br.id, { id: br.id, name: br.name, revKes: 0, cogsKes: 0 });
    }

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

    res.json({
      totalRevenueKes: Math.round(totalRevenueKes),
      totalCogsKes: Math.round(totalCogsKes),
      totalWastageLossKes,
      netStockAdjustmentLossKes,
      grossProfitKes,
      totalExpensesKes: Math.round(totalExpensesKes),
      netProfitKes,
      totalReceivablesKes: Math.round(totalReceivablesKes),
      totalPayablesKes: Math.round(totalPayablesKes),
      branchBreakdown,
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

