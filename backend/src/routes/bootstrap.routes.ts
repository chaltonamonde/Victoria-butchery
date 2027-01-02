import {
  ApprovalType,
  NotificationCategory,
  NotificationSeverity,
  Role,
} from '@prisma/client';
import { Router } from 'express';
import { env } from '../config/env.js';
import { getAccountCashSummary } from '../lib/cashAccounts.js';
import { fetchNotificationsForActor } from '../lib/notifications.js';
import { prisma } from '../lib/prisma.js';
import {
  LPO_STORE_VISIBLE_STATUSES,
  resolveLpoWorkflowStatus,
} from '../lib/purchasingWorkflow.js';
import { hasCapability } from '../lib/rbac.js';
import { getNairobiDateKey, isDefaultSeedPassword } from '../lib/sessions.js';
import { requireAuth, requireAuthPassive } from '../middleware/auth.js';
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

    const isButcherySalesperson = actor.role === Role.BUTCHERY_SALESPERSON;
    const isClientPortal = actor.role === Role.CLIENT;
    if (isClientPortal && !actor.customerId) {
      throw new AppError(403, 'CLIENT_NOT_LINKED', 'Your portal login is not linked to a customer.');
    }
    const canSeeProfit = hasCapability(actor.role, 'canViewCompanyProfit');
    const canSeeCashSummary = actor.role === Role.ADMIN || actor.role === Role.FINANCE;
    const canSeePayments = hasCapability(actor.role, 'canRecordPayments') || isClientPortal;
    const canSeeOrdersAndCustomers =
      actor.role !== Role.PROCUREMENT && !isButcherySalesperson;
    const canSeeCustomerFinancials =
      actor.role === Role.ADMIN ||
      actor.role === Role.FINANCE ||
      actor.role === Role.OPS ||
      actor.role === Role.CASHIER ||
      isClientPortal;
    const canSeeSellingPrices =
      actor.role !== Role.PROCUREMENT && actor.role !== Role.STORE && actor.role !== Role.PRODUCTION;
    const canSeeStockAndPurchases =
      actor.role === Role.ADMIN ||
      actor.role === Role.OPS ||
      actor.role === Role.FINANCE ||
      actor.role === Role.PROCUREMENT ||
      actor.role === Role.STORE;
    const canSeeProductionFloor =
      actor.role === Role.ADMIN || actor.role === Role.OPS || actor.role === Role.PRODUCTION;
    const canSeeStoreMovements =
      canSeeStockAndPurchases || actor.role === Role.PRODUCTION || isButcherySalesperson;
    const canSeeProductionRequests =
      actor.role === Role.ADMIN ||
      actor.role === Role.OPS ||
      actor.role === Role.STORE ||
      actor.role === Role.PRODUCTION ||
      actor.role === Role.FINANCE;
    const canSeeDeliveries = actor.role === Role.ADMIN || actor.role === Role.OPS;
    const canSeeApprovals =
      actor.role === Role.ADMIN || actor.role === Role.FINANCE || actor.role === Role.OPS;
    const canSeeAudit = actor.role === Role.ADMIN;
    const isAdmin = actor.role === Role.ADMIN;

    const approvalWhere =
      actor.role === Role.FINANCE
        ? { requiredRole: Role.FINANCE, type: { not: ApprovalType.PO_OVER_250K } }
        : actor.role === Role.OPS
          ? { requiredRole: Role.OPS, type: { not: ApprovalType.PO_OVER_250K } }
          : { type: { not: ApprovalType.PO_OVER_250K } };

    const [branches, coldRooms, products] = await Promise.all([
      prisma.branch.findMany({
        include: { butcheryConfig: { select: { retailStatus: true, isMainButchery: true } } },
        orderBy: { isCentralPlant: 'desc' },
      }),
      canSeeStoreMovements
        ? prisma.coldRoom.findMany({ where: { active: true }, orderBy: { name: 'asc' } })
        : Promise.resolve([]),
      prisma.product.findMany({
        where: { active: true },
        include: { tierPrices: canSeeSellingPrices },
      }),
    ]);

    const [stockBatches, customers, inactiveCustomers, orders] = await Promise.all([
      canSeeStockAndPurchases
        ? prisma.stockBatch.findMany({ orderBy: { expiryDate: 'asc' } })
        : canSeeProductionFloor
          ? prisma.stockBatch.findMany({
            where: { locationStage: 'PRODUCTION' },
            orderBy: { expiryDate: 'asc' },
          })
          : Promise.resolve([]),
      canSeeOrdersAndCustomers
        ? prisma.customer.findMany({
          where: isClientPortal
            ? { id: actor.customerId!, active: true }
            : { active: true },
          orderBy: { name: 'asc' },
        })
        : Promise.resolve([]),
      isAdmin && typeof prisma.customer?.findMany === 'function'
        ? prisma.customer.findMany({
          where: { active: false },
          orderBy: { name: 'asc' },
        })
        : Promise.resolve([]),
      canSeeOrdersAndCustomers
        ? prisma.order.findMany({
          ...(isClientPortal
            ? { where: { customerId: actor.customerId! } }
            : actor.role === Role.PRODUCTION || actor.role === Role.STORE
              ? { where: { status: { in: ['APPROVED', 'PACKING', 'DISPATCHED'] } } }
              : {}),
          orderBy: { createdAt: 'desc' },
          include: { items: true, createdBy: { select: { name: true, role: true } } },
        })
        : Promise.resolve([]),
    ]);

    const [processingRuns, suppliers, purchaseOrders] = await Promise.all([
      canSeeProductionFloor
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

    const [grns, supplierReturns, wastageAdjustments, deliveries] = await Promise.all([
      canSeeStockAndPurchases
        ? prisma.goodsReceivedNote.findMany({
            orderBy: { receivedAt: 'desc' },
            include:
              typeof (prisma as { goodsReceivedNoteLine?: unknown }).goodsReceivedNoteLine === 'object'
                ? {
                    lines: {
                      include: {
                        product: { select: { id: true, sku: true, name: true, unit: true } },
                      },
                    },
                  }
                : undefined,
          })
        : Promise.resolve([]),
      canSeeStockAndPurchases &&
      typeof (prisma as unknown as { supplierReturn?: { findMany?: unknown } }).supplierReturn?.findMany === 'function'
        ? (
            prisma as unknown as {
              supplierReturn: { findMany: (args: Record<string, unknown>) => Promise<unknown[]> };
            }
          ).supplierReturn.findMany({
            orderBy: { returnedAt: 'desc' },
            include: {
              supplier: { select: { id: true, code: true, name: true } },
              po: { select: { id: true, poNumber: true } },
              lines: {
                include: { product: { select: { id: true, sku: true, name: true, unit: true } } },
              },
            },
          })
        : Promise.resolve([]),
      actor.role === Role.ADMIN ||
        actor.role === Role.OPS ||
        actor.role === Role.FINANCE ||
        actor.role === Role.STORE
        ? prisma.wastageAdjustment.findMany({ orderBy: { createdAt: 'desc' } })
        : Promise.resolve([]),
      canSeeDeliveries
        ? prisma.deliveryDispatch.findMany({ orderBy: { departureTime: 'desc' } })
        : Promise.resolve([]),
    ]);

    const [payments, mpesaRequests, approvals] = await Promise.all([
      canSeePayments
        ? prisma.paymentRecord.findMany({
          ...(isClientPortal ? { where: { customerId: actor.customerId! } } : {}),
          orderBy: { recordedAt: 'desc' },
          include: { recordedBy: { select: { name: true } } },
        })
        : Promise.resolve([]),
      canSeePayments
        ? prisma.mpesaStkRequest.findMany({
          ...(isClientPortal ? { where: { customerId: actor.customerId! } } : {}),
          orderBy: { createdAt: 'desc' },
          take: 25,
        })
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
            username: true,
            email: true,
            phone: true,
            role: true,
            branchId: true,
            active: true,
            totpEnabled: true,
            lastLoginAt: true,
          },
        })
        : Promise.resolve([]),
      canSeeAudit
        ? prisma.auditLog.findMany({ orderBy: { createdAt: 'desc' }, take: 150 })
        : Promise.resolve([]),
    ]);

    const [
      orderGuideItems,
      coldRoomReadings,
      mpesaC2bInbox,
      stockRequisitions,
      storeMovements,
      notifications,
      cashSummary,
      cashierAccounts,
      supplierInvoices,
      supplierPayments,
      cashTransactions,
      clientDebts,
      butcheryDailySales,
    ] = await Promise.all([
      canSeeCustomerFinancials && actor.role !== Role.PRODUCTION
        ? prisma.customerOrderGuideItem.findMany({
          ...(isClientPortal ? { where: { customerId: actor.customerId! } } : {}),
          orderBy: { updatedAt: 'desc' },
        })
        : Promise.resolve([]),
      canSeeStockAndPurchases
        ? prisma.coldRoomReading.findMany({ orderBy: { recordedAt: 'desc' }, take: 150 })
        : Promise.resolve([]),
      canSeePayments
        ? prisma.mpesaC2bTransaction.findMany({ orderBy: { createdAt: 'desc' }, take: 40 })
        : Promise.resolve([]),
      canSeeStockAndPurchases && typeof prisma.stockRequisition?.findMany === 'function'
        ? prisma.stockRequisition.findMany({
          orderBy: { createdAt: 'desc' },
          include: { items: true },
        })
        : Promise.resolve([]),
      canSeeStoreMovements && typeof prisma.storeMovement?.findMany === 'function'
        ? prisma.storeMovement.findMany({
          ...(isButcherySalesperson
            ? { where: { targetBranchId: actor.branchId } }
            : {}),
          orderBy: { createdAt: 'desc' },
          take: 100,
        })
        : Promise.resolve([]),
      fetchNotificationsForActor(
        prisma,
        { id: actor.sub, role: actor.role, name: actor.name, branchId: actor.branchId },
        { take: 60 }
      ).then((r) => r.notifications),
      canSeeCashSummary
        ? getAccountCashSummary(prisma)
        : Promise.resolve(null),
      actor.role === Role.CASHIER && typeof prisma.cashAccount?.findMany === 'function'
        ? prisma.cashAccount.findMany({
          where: { active: true },
          orderBy: { accountType: 'asc' },
          select: { id: true, code: true, name: true, accountType: true, active: true },
        })
        : Promise.resolve([]),
      canSeeStockAndPurchases &&
        actor.role !== Role.STORE &&
        typeof prisma.supplierInvoice?.findMany === 'function'
        ? prisma.supplierInvoice.findMany({
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            voucherNumber: true,
            supplierInvoiceRef: true,
            amountKes: true,
            invoiceDate: true,
            dueDate: true,
            status: true,
            workflowStatus: true,
            notes: true,
            rejectionReason: true,
            reviewComment: true,
            sentBackByName: true,
            sentBackAt: true,
            fileName: true,
            mimeType: true,
            fileSizeBytes: true,
            uploadedById: true,
            uploadedByName: true,
            submittedAt: true,
            reviewedById: true,
            reviewedByName: true,
            reviewedAt: true,
            paidFromAccountId: true,
            paidByName: true,
            paidAt: true,
            paymentMethod: true,
            paymentReference: true,
            paidKes: true,
            createdAt: true,
            poId: true,
            supplierId: true,
          },
        })
        : Promise.resolve([]),
      canSeeStockAndPurchases &&
        actor.role !== Role.STORE &&
        typeof prisma.supplierPayment?.findMany === 'function'
        ? prisma.supplierPayment.findMany({
          orderBy: [{ paymentDate: 'desc' }, { createdAt: 'desc' }],
        })
        : Promise.resolve([]),
      (actor.role === Role.FINANCE ||
        actor.role === Role.ADMIN ||
        actor.role === Role.OPS ||
        actor.role === Role.CASHIER) &&
        typeof prisma.cashTransaction?.findMany === 'function'
        ? prisma.cashTransaction.findMany({
          where:
            actor.role === Role.CASHIER
              ? { OR: [{ submittedById: actor.sub }, { branchId: actor.branchId }] }
              : undefined,
          orderBy: { createdAt: 'desc' },
          take: 150,
        })
        : Promise.resolve([]),
      (actor.role === Role.FINANCE || actor.role === Role.ADMIN) &&
        typeof prisma.clientDebt?.findMany === 'function'
        ? prisma.clientDebt.findMany({
          orderBy: [{ status: 'asc' }, { dueDate: 'asc' }],
        })
        : Promise.resolve([]),
      (actor.role === Role.FINANCE ||
        actor.role === Role.ADMIN ||
        actor.role === Role.CASHIER) &&
        typeof prisma.butcheryDailySale?.findMany === 'function'
        ? prisma.butcheryDailySale.findMany({
          where:
            actor.role === Role.CASHIER
              ? { OR: [{ recordedById: actor.sub }, { branchId: actor.branchId }] }
              : undefined,
          orderBy: [{ saleDate: 'desc' }, { createdAt: 'desc' }],
          take: 150,
        })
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
      active: (sp as { active?: boolean }).active !== false,
      payableBalanceKes: canSeeProfit ? sp.payableBalanceKes : 0,
      kraPin: canSeeProfit ? sp.kraPin : undefined,
    }));

    const sanitizedGrns = grns.map((g) => ({
      ...g,
      totalValueKes: canSeeProfit || actor.role === Role.STORE ? g.totalValueKes : 0,
    }));

    const productionRequests =
      canSeeProductionRequests && typeof prisma.productionStockRequest?.findMany === 'function'
        ? await prisma.productionStockRequest.findMany({
          orderBy: { createdAt: 'desc' },
          take: 100,
        })
        : [];

    const sanitizedCustomers = customers.map((c) =>
      canSeeCustomerFinancials
        ? c
        : {
          ...c,
          phone: '',
          email: null,
          kraPin: null,
          creditLimitKes: 0,
          currentBalanceKes: 0,
          overdueDays: 0,
        }
    );

    const sanitizedOrders = orders.map((o) => ({
      ...o,
      actualCogsKes: canSeeProfit ? o.actualCogsKes : undefined,
      subtotalKes: canSeeSellingPrices ? o.subtotalKes : 0,
      vatKes: canSeeSellingPrices ? o.vatKes : 0,
      totalKes: canSeeSellingPrices ? o.totalKes : 0,
    }));

    const grnValueByPo = new Map<string, number>();
    for (const g of grns) {
      grnValueByPo.set(g.poId, Number(((grnValueByPo.get(g.poId) ?? 0) + Number(g.totalValueKes ?? 0)).toFixed(2)));
    }

    const sanitizedPurchaseOrders =
      actor.role === Role.STORE
        ? purchaseOrders
          .filter((p) => LPO_STORE_VISIBLE_STATUSES.includes(resolveLpoWorkflowStatus(p)))
          .map((p) => ({
            ...p,
            totalKes: 0,
            paidKes: 0,
            receivedValueKes: 0,
            items: p.items.map((i) => ({ ...i, unitCostPerKg: 0, lineTotalKes: 0 })),
          }))
        : purchaseOrders.map((p) => ({
          ...p,
          paidKes: Number((p as { paidKes?: unknown }).paidKes ?? 0),
          receivedValueKes: grnValueByPo.get(p.id) ?? 0,
        }));

    const sanitizedProcessingRuns = processingRuns.map((r) => ({
      ...r,
      inputCostTotalKes: canSeeProfit ? r.inputCostTotalKes : 0,
      outputs: r.outputs.map((o) => ({
        ...o,
        allocatedCostPerKg: canSeeProfit ? o.allocatedCostPerKg : 0,
        allocatedTotalKes: canSeeProfit ? o.allocatedTotalKes : 0,
      })),
    }));

    const sanitizedMovements = storeMovements.map((m) => ({
      ...m,
      unitCostPerKg: canSeeProfit ? m.unitCostPerKg : undefined,
    }));

    const todayKey = getNairobiDateKey();
    const todayStart = new Date(`${todayKey}T00:00:00.000+03:00`);
    const parseHandoverRow = (row: {
      id: string;
      actorId: string | null;
      actorName: string;
      actorRole: Role | null;
      newValue: string | null;
      createdAt: Date;
    }) => {
      try {
        const parsed = row.newValue ? (JSON.parse(row.newValue) as Record<string, unknown>) : {};
        return {
          id: row.id,
          actorId: row.actorId ?? '',
          actorName: row.actorName,
          actorRole: row.actorRole ?? Role.STORE,
          dateKey: typeof parsed.dateKey === 'string' ? parsed.dateKey : todayKey,
          doneItems: Array.isArray(parsed.doneItems) ? (parsed.doneItems as string[]) : [],
          unfinishedItems: Array.isArray(parsed.unfinishedItems) ? (parsed.unfinishedItems as string[]) : [],
          carryToTomorrow: Array.isArray(parsed.carryToTomorrow) ? (parsed.carryToTomorrow as string[]) : [],
          unfinishedReason: typeof parsed.unfinishedReason === 'string' ? parsed.unfinishedReason : null,
          notes: typeof parsed.notes === 'string' ? parsed.notes : null,
          submittedAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt),
        };
      } catch {
        return null;
      }
    };

    const [todayHandoverRow, teamHandoverRows] = await Promise.all([
      typeof prisma.auditLog?.findFirst === 'function'
        ? prisma.auditLog.findFirst({
          where: {
            actorId: actor.sub,
            action: 'SHIFT_HANDOVER',
            createdAt: { gte: todayStart },
          },
          orderBy: { createdAt: 'desc' },
        })
        : Promise.resolve(null),
      (actor.role === Role.OPS || actor.role === Role.ADMIN) &&
        typeof prisma.auditLog?.findMany === 'function'
        ? prisma.auditLog.findMany({
          where: {
            action: 'SHIFT_HANDOVER',
            createdAt: { gte: todayStart },
          },
          orderBy: { createdAt: 'desc' },
          take: 30,
        })
        : Promise.resolve([]),
    ]);

    const todayHandover = todayHandoverRow ? parseHandoverRow(todayHandoverRow) : null;
    const teamHandoversToday = teamHandoverRows
      .map(parseHandoverRow)
      .filter((h): h is NonNullable<typeof h> => Boolean(h));

    const formattedBranches = branches.map((b) => {
      const cfg = (b as { butcheryConfig?: { retailStatus: string; isMainButchery: boolean } | null }).butcheryConfig;
      return {
        ...b,
        retailStatus: cfg?.retailStatus ?? (b.isCentralPlant ? 'PLANT_ONLY' : 'PAUSED'),
        isMainButchery: Boolean(cfg?.isMainButchery),
      };
    });

    const canSeeInvoicesAndPricing =
      actor.role === Role.ADMIN ||
      actor.role === Role.FINANCE ||
      actor.role === Role.OPS ||
      actor.role === Role.CASHIER ||
      isClientPortal;
    const [customerSpecialPrices, invoices, creditNotes, moneyRequests, paymentVouchers] = await Promise.all([
      canSeeInvoicesAndPricing && typeof prisma.customerProductPrice?.findMany === 'function'
        ? prisma.customerProductPrice.findMany({
          where: isClientPortal ? { customerId: actor.customerId!, active: true } : { active: true },
          orderBy: { updatedAt: 'desc' },
        })
        : Promise.resolve([]),
      canSeeInvoicesAndPricing && typeof prisma.invoice?.findMany === 'function'
        ? prisma.invoice.findMany({
          where: isClientPortal ? { customerId: actor.customerId! } : undefined,
          orderBy: { createdAt: 'desc' },
          include: { lines: true, creditNotes: true, allocations: true },
          take: 150,
        })
        : Promise.resolve([]),
      canSeeInvoicesAndPricing && typeof prisma.creditNote?.findMany === 'function'
        ? prisma.creditNote.findMany({
          where: isClientPortal ? { customerId: actor.customerId! } : undefined,
          orderBy: { issuedAt: 'desc' },
          take: 100,
        })
        : Promise.resolve([]),
      (actor.role === Role.ADMIN || actor.role === Role.FINANCE) &&
        typeof prisma.moneyRequest?.findMany === 'function'
        ? prisma.moneyRequest.findMany({
          orderBy: { createdAt: 'desc' },
          include: {
            sourceAccount: { select: { id: true, code: true, name: true, accountType: true } },
            targetAccount: { select: { id: true, code: true, name: true, accountType: true } },
          },
          take: 150,
        })
        : Promise.resolve([]),
      canSeeStockAndPurchases &&
        actor.role !== Role.STORE &&
        typeof prisma.paymentVoucher?.findMany === 'function'
        ? prisma.paymentVoucher.findMany({
          orderBy: { createdAt: 'desc' },
          take: 150,
        })
        : Promise.resolve([]),
    ]);
    const pendingDirectorApprovalCount =
      moneyRequests.filter((mr) => mr.status === 'PENDING_DIRECTOR_APPROVAL').length +
      paymentVouchers.filter((pv) => pv.status === 'PENDING_ADMIN_APPROVAL').length;

    res.json({
      branches: formattedBranches,
      coldRooms,
      products: sanitizedProducts,
      stockBatches: sanitizedBatches,
      customers: sanitizedCustomers,
      inactiveCustomers: isAdmin ? inactiveCustomers : [],
      orders: sanitizedOrders,
      processingRuns: sanitizedProcessingRuns,
      suppliers: sanitizedSuppliers,
      purchaseOrders: sanitizedPurchaseOrders,
      grns: sanitizedGrns,
      supplierReturns,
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
      stockRequisitions,
      productionRequests,
      storeMovements: sanitizedMovements,
      notifications,
      cashAccounts:
        cashSummary?.accounts ??
        cashierAccounts.map((a) => ({ ...a, balanceKes: 0 })),
      cashSummary,
      supplierInvoices,
      supplierPayments,
      paymentVouchers,
      cashTransactions,
      clientDebts,
      butcheryDailySales,
      customerSpecialPrices,
      invoices,
      creditNotes,
      moneyRequests,
      pendingDirectorApprovalCount,
      todayHandover,
      teamHandoversToday,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * Lightweight read-only notification feed for live bell polling across all 8 roles.
 * Uses requireAuthPassive so background polling enforces session lock/expiry
 * without extending the 5-minute user idle timeout.
 */
bootstrapRouter.get('/notifications/feed', requireAuthPassive, async (req, res, next) => {
  try {
    const actor = req.user!;
    res.setHeader('Cache-Control', 'no-store');

    const rawCategory =
      typeof req.query.category === 'string' &&
        Object.values(NotificationCategory).includes(req.query.category as NotificationCategory)
        ? (req.query.category as NotificationCategory)
        : undefined;
    const rawSeverity =
      typeof req.query.severity === 'string' &&
        Object.values(NotificationSeverity).includes(req.query.severity as NotificationSeverity)
        ? (req.query.severity as NotificationSeverity)
        : undefined;
    const unreadOnly = req.query.unreadOnly === '1' || req.query.unreadOnly === 'true';
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const rawLimit = Number(req.query.limit);
    const take = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 150) : 80;

    const feed = await fetchNotificationsForActor(
      prisma,
      { id: actor.sub, role: actor.role, name: actor.name, branchId: actor.branchId },
      {
        take,
        category: rawCategory,
        severity: rawSeverity,
        unreadOnly,
        search,
      }
    );

    res.json({
      notifications: feed.notifications,
      unreadCount: feed.unreadCount,
      unreadByCategory: feed.unreadByCategory,
      hasPerUserTracking: feed.hasPerUserTracking,
      serverTime: new Date().toISOString(),
    });
  } catch (err) {
    next(err);
  }
});
