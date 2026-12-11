import { Role } from '@prisma/client';
import { Router } from 'express';
import { env } from '../config/env.js';
import { prisma } from '../lib/prisma.js';
import { hasCapability } from '../lib/rbac.js';
import { isDefaultSeedPassword } from '../lib/sessions.js';
import { requireAuth } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';

export const bootstrapRouter = Router();

bootstrapRouter.get('/bootstrap', requireAuth, async (req, res, next) => {
  try {
    const actor = req.user!;

    if (env.NODE_ENV === 'production') {
      const account = await prisma.staffUser.findUnique({
        where: { id: actor.sub },
        select: { passwordHash: true },
      });
      if (account && (await isDefaultSeedPassword(account.passwordHash))) {
        throw new AppError(
          403,
          'PASSWORD_ROTATION_REQUIRED',
          'Set a unique personal password before accessing company data.'
        );
      }
    }

    const canSeeProfit = hasCapability(actor.role, 'canViewCompanyProfit');
    const canSeePayments = hasCapability(actor.role, 'canRecordPayments');
    const canSeeOrdersAndCustomers = actor.role !== Role.PROCUREMENT;
    const canSeeSellingPrices = actor.role !== Role.PROCUREMENT;
    const canSeeStockAndPurchases = actor.role !== Role.CASHIER;
    const canSeeProcessing = actor.role === Role.ADMIN || actor.role === Role.OPS;
    const canSeeDeliveries = actor.role === Role.ADMIN || actor.role === Role.OPS;
    const canSeeApprovals =
      actor.role === Role.ADMIN || actor.role === Role.FINANCE || actor.role === Role.OPS;
    const canSeeAudit = actor.role === Role.ADMIN;
    const isAdmin = actor.role === Role.ADMIN;

    const approvalWhere =
      actor.role === Role.FINANCE
        ? { requiredRole: Role.FINANCE }
        : actor.role === Role.OPS
          ? { requiredRole: Role.OPS }
          : undefined;

    const [branches, coldRooms, products] = await Promise.all([
      prisma.branch.findMany({ orderBy: { isCentralPlant: 'desc' } }),
      canSeeStockAndPurchases
        ? prisma.coldRoom.findMany({ orderBy: { name: 'asc' } })
        : Promise.resolve([]),
      prisma.product.findMany({
        where: { active: true },
        include: { tierPrices: canSeeSellingPrices },
      }),
    ]);

    const [stockBatches, customers, orders] = await Promise.all([
      canSeeStockAndPurchases
        ? prisma.stockBatch.findMany({ orderBy: { expiryDate: 'asc' } })
        : Promise.resolve([]),
      canSeeOrdersAndCustomers
        ? prisma.customer.findMany({ where: { active: true }, orderBy: { name: 'asc' } })
        : Promise.resolve([]),
      canSeeOrdersAndCustomers
        ? prisma.order.findMany({
            orderBy: { createdAt: 'desc' },
            include: { items: true, createdBy: { select: { name: true, role: true } } },
          })
        : Promise.resolve([]),
    ]);

    const [processingRuns, suppliers, purchaseOrders] = await Promise.all([
      canSeeProcessing
        ? prisma.processingRun.findMany({
            orderBy: { createdAt: 'desc' },
            include: { outputs: true },
          })
        : Promise.resolve([]),
      canSeeStockAndPurchases
        ? prisma.supplier.findMany({ orderBy: { name: 'asc' } })
        : Promise.resolve([]),
      canSeeStockAndPurchases
        ? prisma.purchaseOrder.findMany({
            orderBy: { createdAt: 'desc' },
            include: { items: true },
          })
        : Promise.resolve([]),
    ]);

    const [grns, wastageAdjustments, deliveries] = await Promise.all([
      canSeeStockAndPurchases
        ? prisma.goodsReceivedNote.findMany({ orderBy: { receivedAt: 'desc' } })
        : Promise.resolve([]),
      actor.role === Role.ADMIN || actor.role === Role.OPS || actor.role === Role.FINANCE
        ? prisma.wastageAdjustment.findMany({ orderBy: { createdAt: 'desc' } })
        : Promise.resolve([]),
      canSeeDeliveries
        ? prisma.deliveryDispatch.findMany({ orderBy: { departureTime: 'desc' } })
        : Promise.resolve([]),
    ]);

    const [payments, mpesaRequests, approvals] = await Promise.all([
      canSeePayments
        ? prisma.paymentRecord.findMany({
            orderBy: { recordedAt: 'desc' },
            include: { recordedBy: { select: { name: true } } },
          })
        : Promise.resolve([]),
      canSeePayments
        ? prisma.mpesaStkRequest.findMany({ orderBy: { createdAt: 'desc' }, take: 25 })
        : Promise.resolve([]),
      canSeeApprovals
        ? prisma.approvalRequest.findMany({
            ...(approvalWhere ? { where: approvalWhere } : {}),
            orderBy: { createdAt: 'desc' },
          })
        : Promise.resolve([]),
    ]);

    const [expenses, staffUsers, auditLog] = await Promise.all([
      canSeeProfit
        ? prisma.expenseRecord.findMany({ orderBy: { expenseDate: 'desc' } })
        : Promise.resolve([]),
      isAdmin
        ? prisma.staffUser.findMany({
            select: {
              id: true,
              name: true,
              email: true,
              phone: true,
              role: true,
              branchId: true,
              active: true,
              lastLoginAt: true,
            },
          })
        : Promise.resolve([]),
      canSeeAudit
        ? prisma.auditLog.findMany({ orderBy: { createdAt: 'desc' }, take: 150 })
        : Promise.resolve([]),
    ]);

    const [orderGuideItems, coldRoomReadings, mpesaC2bInbox] = await Promise.all([
      canSeeOrdersAndCustomers
        ? prisma.customerOrderGuideItem.findMany({ orderBy: { updatedAt: 'desc' } })
        : Promise.resolve([]),
      canSeeStockAndPurchases
        ? prisma.coldRoomReading.findMany({ orderBy: { recordedAt: 'desc' }, take: 150 })
        : Promise.resolve([]),
      canSeePayments
        ? prisma.mpesaC2bTransaction.findMany({ orderBy: { createdAt: 'desc' }, take: 40 })
        : Promise.resolve([]),
    ]);

    const sanitizedProducts = products.map((p) => ({
      ...p,
      standardCostPerKg: canSeeProfit ? p.standardCostPerKg : undefined,
      tierPrices:
        canSeeSellingPrices && 'tierPrices' in p
          ? (p as { tierPrices?: unknown[] }).tierPrices ?? []
          : [],
    }));

    const sanitizedBatches = stockBatches.map((b) => ({
      ...b,
      unitCostPerKg: canSeeProfit ? b.unitCostPerKg : undefined,
    }));

    const sanitizedSuppliers = suppliers.map((sp) => ({
      ...sp,
      payableBalanceKes: canSeeProfit ? sp.payableBalanceKes : 0,
      kraPin: canSeeProfit ? sp.kraPin : undefined,
    }));

    const sanitizedGrns = grns.map((g) => ({
      ...g,
      totalValueKes: canSeeProfit ? g.totalValueKes : 0,
    }));

    const sanitizedOrders = orders.map((o) => ({
      ...o,
      actualCogsKes: canSeeProfit ? o.actualCogsKes : undefined,
    }));

    res.json({
      branches,
      coldRooms,
      products: sanitizedProducts,
      stockBatches: sanitizedBatches,
      customers,
      orders: sanitizedOrders,
      processingRuns,
      suppliers: sanitizedSuppliers,
      purchaseOrders,
      grns: sanitizedGrns,
      wastageAdjustments,
      deliveries,
      payments,
      mpesaRequests,
      mpesaC2bInbox,
      approvals,
      expenses,
      staffUsers,
      auditLog,
      orderGuideItems,
      coldRoomReadings,
    });
  } catch (err) {
    next(err);
  }
});

