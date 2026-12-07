import { LedgerEntryType, Role } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { writeAuditLog } from '../lib/audit.js';
import { prisma } from '../lib/prisma.js';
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
    const [orders, expenses, customers, suppliers] = await Promise.all([
      prisma.order.findMany({
        where: { status: { not: 'CANCELLED' } },
        include: { items: { include: { product: true } }, customer: true, branch: true },
      }),
      prisma.expenseRecord.findMany({ orderBy: { expenseDate: 'desc' } }),
      prisma.customer.findMany(),
      prisma.supplier.findMany(),
    ]);

    const totalRevenueKes = orders.reduce((s, o) => s + Number(o.subtotalKes), 0);
    const totalCogsKes = orders.reduce(
      (s, o) =>
        s +
        o.items.reduce(
          (x, i) => x + Number(i.weightKg) * Number(i.product.standardCostPerKg),
          0
        ),
      0
    );
    const totalExpensesKes = expenses.reduce((s, e) => s + Number(e.amountKes), 0);
    const totalReceivablesKes = customers.reduce((s, c) => s + Number(c.currentBalanceKes), 0);
    const totalPayablesKes = suppliers.reduce((s, sp) => s + Number(sp.payableBalanceKes), 0);

    res.json({
      totalRevenueKes,
      totalCogsKes,
      grossProfitKes: Number((totalRevenueKes - totalCogsKes).toFixed(2)),
      totalExpensesKes,
      netProfitKes: Number((totalRevenueKes - totalCogsKes - totalExpensesKes).toFixed(2)),
      totalReceivablesKes,
      totalPayablesKes,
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
        const count = await tx.expenseRecord.count();
        const code = `EXP-2026-${String(314 + count).padStart(3, '0')}`;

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
  requireRoles(Role.ADMIN, Role.FINANCE, Role.OPS),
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

