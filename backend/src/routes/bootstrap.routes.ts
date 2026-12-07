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

    const [
      branches,
      coldRooms,
      products,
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
      approvals,
      expenses,
      staffUsers,
      auditLog,
    ] = await Promise.all([
      prisma.branch.findMany({ orderBy: { isCentralPlant: 'desc' } }),
      prisma.coldRoom.findMany({ orderBy: { name: 'asc' } }),
      prisma.product.findMany({ where: { active: true }, include: { tierPrices: true } }),
      prisma.stockBatch.findMany({ orderBy: { expiryDate: 'asc' } }),
      prisma.customer.findMany({ where: { active: true }, orderBy: { name: 'asc' } }),
      prisma.order.findMany({
        orderBy: { createdAt: 'desc' },
        include: { items: true, createdBy: { select: { name: true, role: true } } },
      }),
      prisma.processingRun.findMany({
        orderBy: { createdAt: 'desc' },
        include: { outputs: true },
      }),
      prisma.supplier.findMany({ orderBy: { name: 'asc' } }),
      prisma.purchaseOrder.findMany({
        orderBy: { createdAt: 'desc' },
        include: { items: true },
      }),
      prisma.goodsReceivedNote.findMany({ orderBy: { receivedAt: 'desc' } }),
      prisma.wastageAdjustment.findMany({ orderBy: { createdAt: 'desc' } }),
      prisma.deliveryDispatch.findMany({ orderBy: { departureTime: 'desc' } }),
      prisma.paymentRecord.findMany({
        orderBy: { recordedAt: 'desc' },
        include: { recordedBy: { select: { name: true } } },
      }),
      canSeePayments
        ? prisma.mpesaStkRequest.findMany({ orderBy: { createdAt: 'desc' }, take: 25 })
        : [],
      prisma.approvalRequest.findMany({ orderBy: { createdAt: 'desc' } }),
      canSeeProfit ? prisma.expenseRecord.findMany({ orderBy: { expenseDate: 'desc' } }) : [],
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
        : [],
      canSeeAudit
        ? prisma.auditLog.findMany({ orderBy: { createdAt: 'desc' }, take: 150 })
        : [],
    ]);

    res.json({
      branches,
      coldRooms,
      products,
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
      approvals,
      expenses,
      staffUsers,
      auditLog,
    });
  } catch (err) {
    next(err);
  }
});

