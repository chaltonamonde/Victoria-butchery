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
      prisma.customer.findMany({ where: { active: true }, orderBy: { name: 'asc' } }),
      prisma.order.findMany({
        orderBy: { createdAt: 'desc' },
        include: { items: true, createdBy: { select: { name: true, role: true } } },
      }),
    ]);

    const [processingRuns, suppliers, purchaseOrders] = await Promise.all([
      prisma.processingRun.findMany({
        orderBy: { createdAt: 'desc' },
        include: { outputs: true },
      }),
      prisma.supplier.findMany({ orderBy: { name: 'asc' } }),
      prisma.purchaseOrder.findMany({
        orderBy: { createdAt: 'desc' },
        include: { items: true },
      }),
    ]);

    const [grns, wastageAdjustments, deliveries] = await Promise.all([
      prisma.goodsReceivedNote.findMany({ orderBy: { receivedAt: 'desc' } }),
      prisma.wastageAdjustment.findMany({ orderBy: { createdAt: 'desc' } }),
      prisma.deliveryDispatch.findMany({ orderBy: { departureTime: 'desc' } }),
    ]);

    const [payments, mpesaRequests, approvals] = await Promise.all([
      prisma.paymentRecord.findMany({
        orderBy: { recordedAt: 'desc' },
        include: { recordedBy: { select: { name: true } } },
      }),
      canSeePayments
        ? prisma.mpesaStkRequest.findMany({ orderBy: { createdAt: 'desc' }, take: 25 })
        : Promise.resolve([]),
      prisma.approvalRequest.findMany({ orderBy: { createdAt: 'desc' } }),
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
      prisma.customerOrderGuideItem.findMany({ orderBy: { updatedAt: 'desc' } }),
      prisma.coldRoomReading.findMany({ orderBy: { recordedAt: 'desc' }, take: 150 }),
      canSeePayments
        ? prisma.mpesaC2bTransaction.findMany({ orderBy: { createdAt: 'desc' }, take: 40 })
        : Promise.resolve([]),
    ]);

    const sanitizedProducts = products.map((p) => ({
      ...p,
      standardCostPerKg: canSeeProfit ? p.standardCostPerKg : undefined,
    }));

    res.json({
      branches,
      coldRooms,
      products: sanitizedProducts,
      stockBatches,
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

