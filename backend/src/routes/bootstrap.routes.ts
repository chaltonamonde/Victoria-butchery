import { Role } from '@prisma/client';
import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { hasCapability } from '../lib/rbac.js';
import { requireAuth } from '../middleware/auth.js';

export const bootstrapRouter = Router();

bootstrapRouter.get('/bootstrap', requireAuth, async (req, res, next) => {
  try {
    const actor = req.user!;
    const canSeeProfit = hasCapability(actor.role, 'canViewCompanyProfit');
    const canSeePayments = hasCapability(actor.role, 'canRecordPayments');
    const canSeeOrdersAndCustomers = actor.role !== Role.PROCUREMENT;
    const canSeeStockAndPurchases = actor.role !== Role.CASHIER;
    const canSeeProcessing =
      actor.role === Role.ADMIN || actor.role === Role.OPS || actor.role === Role.PROCUREMENT;
    const canSeeDeliveries = actor.role === Role.ADMIN || actor.role === Role.OPS;
    const canSeeAudit =
      actor.role === Role.ADMIN || actor.role === Role.FINANCE || actor.role === Role.OPS;
    const isAdmin = actor.role === Role.ADMIN;

    const [branches, coldRooms, products] = await Promise.all([
      prisma.branch.findMany({ orderBy: { isCentralPlant: 'desc' } }),
      prisma.coldRoom.findMany({ orderBy: { name: 'asc' } }),
      prisma.product.findMany({ where: { active: true }, include: { tierPrices: true } }),
    ]);

    const [stockBatches, customers, orders] = await Promise.all([
      prisma.stockBatch.findMany({ orderBy: { expiryDate: 'asc' } }),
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
      canSeeStockAndPurchases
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
      canSeeStockAndPurchases || canSeeOrdersAndCustomers
        ? actor.role === Role.CASHIER
          ? Promise.resolve([])
          : prisma.approvalRequest.findMany({ orderBy: { createdAt: 'desc' } })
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
    }));

    const sanitizedBatches = stockBatches.map((b) => ({
      ...b,
      unitCostPerKg: canSeeProfit ? b.unitCostPerKg : undefined,
    }));

    res.json({
      branches,
      coldRooms,
      products: sanitizedProducts,
      stockBatches: sanitizedBatches,
      customers,
      orders,
      processingRuns,
      suppliers,
      purchaseOrders,
      grns,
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

