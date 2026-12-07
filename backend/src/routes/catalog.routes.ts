import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { hasCapability } from '../lib/rbac.js';
import { requireAuth, requireCapability } from '../middleware/auth.js';

export const catalogRouter = Router();

catalogRouter.use(requireAuth);

catalogRouter.get('/overview', async (req, res, next) => {
  try {
    const canSeeCosts = hasCapability(req.user!.role, 'canViewCompanyProfit');

    const [branches, coldRooms, products, customers] = await Promise.all([
      prisma.branch.findMany({ orderBy: { isCentralPlant: 'desc' } }),
      prisma.coldRoom.findMany({ orderBy: { name: 'asc' } }),
      prisma.product.findMany({
        where: { active: true },
        include: { tierPrices: true },
        orderBy: { sku: 'asc' },
      }),
      prisma.customer.findMany({ where: { active: true }, orderBy: { name: 'asc' } }),
    ]);

    const sanitizedProducts = products.map((p) => ({
      ...p,
      standardCostPerKg: canSeeCosts ? p.standardCostPerKg : undefined,
    }));

    res.json({
      branches,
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

