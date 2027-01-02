import {
  CashDirection,
  DocumentStatus,
  GrnWorkflowStatus,
  OrderStatus,
  Role,
} from '@prisma/client';
import { Router } from 'express';
import {
  ensureChartOfAccounts,
  GL_CODES,
  syncHistoricalDoubleEntryLedger,
} from '../lib/accounting.js';
import { prisma } from '../lib/prisma.js';
import { getNairobiDateKey } from '../lib/sessions.js';
import { requireRoles } from '../middleware/auth.js';

export const accountingRouter = Router();

function parseDateWindow(query: Record<string, unknown>): {
  fromDate: Date;
  toDate: Date;
  fromKey: string;
  toKey: string;
} {
  const todayKey = getNairobiDateKey();
  const defaultMonthStart = `${todayKey.slice(0, 7)}-01`;
  const monthParam =
    typeof query.month === 'string' && /^\d{4}-\d{2}$/.test(query.month) ? query.month : null;

  let fromKey =
    typeof query.from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(query.from)
      ? query.from
      : monthParam
        ? `${monthParam}-01`
        : defaultMonthStart;
  let toKey =
    typeof query.to === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(query.to)
      ? query.to
      : monthParam
        ? `${monthParam}-${new Date(
            Number(monthParam.slice(0, 4)),
            Number(monthParam.slice(5, 7)),
            0
          )
            .getDate()
            .toString()
            .padStart(2, '0')}`
        : todayKey;

  if (fromKey > toKey) {
    const swap = fromKey;
    fromKey = toKey;
    toKey = swap;
  }

  return {
    fromKey,
    toKey,
    fromDate: new Date(`${fromKey}T00:00:00.000+03:00`),
    toDate: new Date(`${toKey}T23:59:59.999+03:00`),
  };
}

/**
 * D2: Monthly Item Profit Report (original buying cost vs selling price vs profit on goods ACTUALLY sold).
 */
accountingRouter.get(
  '/monthly-item-profit',
  requireRoles(Role.ADMIN, Role.OPS, Role.FINANCE),
  async (req, res, next) => {
    try {
      const { fromDate, toDate, fromKey, toKey } = parseDateWindow(
        req.query as Record<string, unknown>
      );
      const productIdFilter =
        typeof req.query.productId === 'string' && req.query.productId.trim()
          ? req.query.productId.trim()
          : undefined;

      const [
        products,
        grnLines,
        grnsWithoutLines,
        orderItems,
        storeOrderMovements,
        posSaleItems,
        cashOutflows,
        wastageEntries,
      ] = await Promise.all([
        prisma.product.findMany({
          where: productIdFilter ? { id: productIdFilter } : { active: true },
          orderBy: { name: 'asc' },
          include: {
            tierPrices: { select: { tier: true, priceKes: true } },
            butcherySetting: { select: { retailPriceKes: true } },
          },
        }),
        typeof (prisma as { goodsReceivedNoteLine?: { findMany?: unknown } }).goodsReceivedNoteLine
          ?.findMany === 'function'
          ? prisma.goodsReceivedNoteLine.findMany({
              where: {
                ...(productIdFilter ? { productId: productIdFilter } : {}),
                grn: { receivedDate: { gte: fromDate, lte: toDate } },
              },
              select: {
                productId: true,
                acceptedKg: true,
                unitCostPerKg: true,
                lineValueKes: true,
              },
            })
          : Promise.resolve([]),
        prisma.goodsReceivedNote.findMany({
          where: { receivedDate: { gte: fromDate, lte: toDate } },
          include: { po: { include: { items: true } }, lines: { select: { id: true } } },
        }),
        prisma.orderItem.findMany({
          where: {
            ...(productIdFilter ? { productId: productIdFilter } : {}),
            order: {
              createdAt: { gte: fromDate, lte: toDate },
              status: {
                notIn: [OrderStatus.CANCELLED, OrderStatus.PENDING_CREDIT_OVERRIDE],
              },
            },
          },
          select: {
            orderId: true,
            productId: true,
            weightKg: true,
            unitPriceKes: true,
            lineTotalKes: true,
          },
        }),
        prisma.storeMovement.findMany({
          where: {
            ...(productIdFilter ? { productId: productIdFilter } : {}),
            movementType: { in: ['STORE_TO_ORDER', 'PRODUCTION_TO_ORDER'] },
            status: { not: DocumentStatus.REJECTED },
            createdAt: { gte: fromDate, lte: toDate },
          },
          select: {
            productId: true,
            targetOrderId: true,
            quantityKg: true,
            unitCostPerKg: true,
          },
        }),
        prisma.butcherySaleItem.findMany({
          where: {
            ...(productIdFilter ? { productId: productIdFilter } : {}),
            sale: {
              soldAt: { gte: fromDate, lte: toDate },
            },
          },
          select: {
            productId: true,
            weightKg: true,
            unitPriceKes: true,
            lineTotalKes: true,
            lineCostKes: true,
          },
        }),
        prisma.cashTransaction.findMany({
          where: {
            direction: CashDirection.OUT,
            status: DocumentStatus.COMPLETED,
            category: { not: 'SUPPLIER_PAYMENT' },
            createdAt: { gte: fromDate, lte: toDate },
          },
          select: { amountKes: true },
        }),
        prisma.financialLedgerEntry.findMany({
          where: {
            entryType: 'WASTAGE_WRITE_OFF',
            createdAt: { gte: fromDate, lte: toDate },
          },
          select: { amountKes: true },
        }),
      ]);

      const boughtByProduct = new Map<string, { kg: number; costKes: number }>();
      for (const gl of grnLines) {
        const cur = boughtByProduct.get(gl.productId) ?? { kg: 0, costKes: 0 };
        cur.kg += Number(gl.acceptedKg ?? 0);
        cur.costKes += Number(gl.lineValueKes ?? 0);
        boughtByProduct.set(gl.productId, cur);
      }
      for (const g of grnsWithoutLines) {
        if ((g.lines?.length ?? 0) > 0) continue;
        const pid = g.po.items.find((i) => i.id === g.poItemId)?.productId ?? g.po.items[0]?.productId;
        if (!pid || (productIdFilter && pid !== productIdFilter)) continue;
        const cur = boughtByProduct.get(pid) ?? { kg: 0, costKes: 0 };
        cur.kg += Number(g.acceptedKg ?? g.totalWeightKg ?? 0);
        cur.costKes += Number(g.totalValueKes ?? 0);
        boughtByProduct.set(pid, cur);
      }

      // Actual batch COGS dispatched per product on wholesale orders
      const batchCogsByOrderProduct = new Map<string, { kg: number; costKes: number }>();
      for (const m of storeOrderMovements) {
        const key = `${m.targetOrderId ?? 'none'}::${m.productId}`;
        const cur = batchCogsByOrderProduct.get(key) ?? { kg: 0, costKes: 0 };
        const qKg = Number(m.quantityKg ?? 0);
        const cKg = Number(m.unitCostPerKg ?? 0);
        cur.kg += qKg;
        cur.costKes += qKg * cKg;
        batchCogsByOrderProduct.set(key, cur);
      }

      const soldByProduct = new Map<
        string,
        {
          wholesaleKg: number;
          wholesaleRevKes: number;
          retailKg: number;
          retailRevKes: number;
          cogsKes: number;
        }
      >();

      const productMap = new Map(products.map((p) => [p.id, p]));

      for (const oi of orderItems) {
        const prod = productMap.get(oi.productId);
        if (!prod) continue;
        const cur = soldByProduct.get(oi.productId) ?? {
          wholesaleKg: 0,
          wholesaleRevKes: 0,
          retailKg: 0,
          retailRevKes: 0,
          cogsKes: 0,
        };
        const kg = Number(oi.weightKg ?? 0);
        cur.wholesaleKg += kg;
        cur.wholesaleRevKes += Number(oi.lineTotalKes ?? 0);

        const batchCost = batchCogsByOrderProduct.get(`${oi.orderId}::${oi.productId}`);
        const boughtStats = boughtByProduct.get(oi.productId);
        const fallbackUnitCost =
          boughtStats && boughtStats.kg > 0
            ? boughtStats.costKes / boughtStats.kg
            : Number(prod.standardCostPerKg ?? 0);

        if (batchCost && batchCost.kg > 0) {
          const avgBatchCost = batchCost.costKes / batchCost.kg;
          cur.cogsKes += kg * avgBatchCost;
        } else {
          cur.cogsKes += kg * fallbackUnitCost;
        }
        soldByProduct.set(oi.productId, cur);
      }

      for (const pi of posSaleItems) {
        const prod = productMap.get(pi.productId);
        if (!prod) continue;
        const cur = soldByProduct.get(pi.productId) ?? {
          wholesaleKg: 0,
          wholesaleRevKes: 0,
          retailKg: 0,
          retailRevKes: 0,
          cogsKes: 0,
        };
        const kg = Number(pi.weightKg ?? 0);
        cur.retailKg += kg;
        cur.retailRevKes += Number(pi.lineTotalKes ?? 0);
        const itemCost = Number(pi.lineCostKes ?? 0);
        const boughtStats = boughtByProduct.get(pi.productId);
        const fallbackUnitCost =
          boughtStats && boughtStats.kg > 0
            ? boughtStats.costKes / boughtStats.kg
            : Number(prod.standardCostPerKg ?? 0);
        cur.cogsKes += itemCost > 0 ? itemCost : kg * fallbackUnitCost;
        soldByProduct.set(pi.productId, cur);
      }

      const items = products.map((p) => {
        const bought = boughtByProduct.get(p.id) ?? { kg: 0, costKes: 0 };
        const sold = soldByProduct.get(p.id) ?? {
          wholesaleKg: 0,
          wholesaleRevKes: 0,
          retailKg: 0,
          retailRevKes: 0,
          cogsKes: 0,
        };
        const kgBought = Number(bought.kg.toFixed(3));
        const originalCostKes = Number(bought.costKes.toFixed(2));
        const originalBuyingPricePerKg =
          kgBought > 0
            ? Number((originalCostKes / kgBought).toFixed(2))
            : Number(p.standardCostPerKg ?? 0);
        const wholesaleTier =
          p.tierPrices.find((t) => String(t.tier).includes('HOTEL')) ??
          p.tierPrices[0];
        const unitWt = Math.max(0.001, Number(p.unitWeightKg ?? 1));
        const derivedWholesalePricePerKg = wholesaleTier
          ? Number((Number(wholesaleTier.priceKes) / unitWt).toFixed(2))
          : 0;
        const sellingPricePerKg = Number(
          p.butcherySetting?.retailPriceKes ?? derivedWholesalePricePerKg ?? 0
        );
        const kgSold = Number((sold.wholesaleKg + sold.retailKg).toFixed(3));
        const salesRevenueKes = Number((sold.wholesaleRevKes + sold.retailRevKes).toFixed(2));
        const actualSellingAvgPerKg =
          kgSold > 0 ? Number((salesRevenueKes / kgSold).toFixed(2)) : sellingPricePerKg;
        const cogsOfSoldGoodsKes = Number(sold.cogsKes.toFixed(2));
        const profitKes = Number((salesRevenueKes - cogsOfSoldGoodsKes).toFixed(2));
        const marginPct =
          salesRevenueKes > 0 ? Number(((profitKes / salesRevenueKes) * 100).toFixed(1)) : 0;

        return {
          productId: p.id,
          sku: p.sku,
          name: p.name,
          category: p.category,
          unit: p.unit,
          kgBought,
          originalCostKes,
          originalBuyingPricePerKg,
          listedSellingPricePerKg: sellingPricePerKg,
          actualSellingAvgPerKg,
          kgSold,
          wholesaleKgSold: Number(sold.wholesaleKg.toFixed(3)),
          retailKgSold: Number(sold.retailKg.toFixed(3)),
          salesRevenueKes,
          cogsOfSoldGoodsKes,
          profitKes,
          marginPct,
        };
      });

      const operatingExpensesKes = Number(
        cashOutflows.reduce((s, e) => s + Number(e.amountKes ?? 0), 0).toFixed(2)
      );
      const wastagePersonalUseKes = Number(
        wastageEntries.reduce((s, w) => s + Number(w.amountKes ?? 0), 0).toFixed(2)
      );
      const totalKgBought = Number(items.reduce((s, i) => s + i.kgBought, 0).toFixed(3));
      const totalBoughtCostKes = Number(
        items.reduce((s, i) => s + i.originalCostKes, 0).toFixed(2)
      );
      const totalKgSold = Number(items.reduce((s, i) => s + i.kgSold, 0).toFixed(3));
      const totalSalesRevenueKes = Number(
        items.reduce((s, i) => s + i.salesRevenueKes, 0).toFixed(2)
      );
      const totalCogsKes = Number(
        items.reduce((s, i) => s + i.cogsOfSoldGoodsKes, 0).toFixed(2)
      );
      const totalGrossProfitKes = Number((totalSalesRevenueKes - totalCogsKes).toFixed(2));
      const overallNetProfitKes = Number(
        (totalGrossProfitKes - operatingExpensesKes - wastagePersonalUseKes).toFixed(2)
      );

      res.json({
        from: fromKey,
        to: toKey,
        summary: {
          totalKgBought,
          totalBoughtCostKes,
          totalKgSold,
          totalSalesRevenueKes,
          totalCogsKes,
          totalGrossProfitKes,
          operatingExpensesKes,
          wastagePersonalUseKes,
          overallNetProfitKes,
          grossMarginPct:
            totalSalesRevenueKes > 0
              ? Number(((totalGrossProfitKes / totalSalesRevenueKes) * 100).toFixed(1))
              : 0,
        },
        items,
      });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * D3-D5: Complete Double-Entry Accounting Books:
 * General Ledger, Trial Balance, Sales Daybook, Purchase Daybook,
 * Cash Book (Receipts & Payments), Accounts Receivable & Listing, Accounts Payable & Listing.
 */
accountingRouter.get(
  '/accounting-books',
  requireRoles(Role.ADMIN, Role.OPS, Role.FINANCE),
  async (req, res, next) => {
    try {
      const { fromDate, toDate, fromKey, toKey } = parseDateWindow(
        req.query as Record<string, unknown>
      );
      const accountCodeFilter =
        typeof req.query.accountCode === 'string' && req.query.accountCode.trim()
          ? req.query.accountCode.trim()
          : undefined;
      const forceSync = req.query.sync === 'true' || req.query.sync === '1';

      if (typeof prisma.glAccount?.count === 'function') {
        const existingGlCount = await prisma.glJournalEntry.count();
        if (existingGlCount === 0 || forceSync) {
          await ensureChartOfAccounts(prisma);
          await syncHistoricalDoubleEntryLedger(prisma);
        } else {
          await ensureChartOfAccounts(prisma);
        }
      }

      const [
        glAccounts,
        allGlLinesBeforeTo,
        periodJournalEntries,
        ordersInPeriod,
        posSalesInPeriod,
        grnsInPeriod,
        customerPaymentsInPeriod,
        cashInflowsInPeriod,
        supplierPaymentsInPeriod,
        cashOutflowsInPeriod,
        customersAll,
        suppliersAll,
        arLinesByCustomer,
        apLinesBySupplier,
        allPendingVouchers,
      ] = await Promise.all([
        typeof prisma.glAccount?.findMany === 'function'
          ? prisma.glAccount.findMany({ orderBy: { code: 'asc' } })
          : Promise.resolve([]),
        typeof prisma.glJournalLine?.findMany === 'function'
          ? prisma.glJournalLine.findMany({
              where: {
                journalEntry: { entryDate: { lte: toDate } },
              },
              include: {
                account: {
                  select: { code: true, name: true, accountType: true, normalBalance: true },
                },
                journalEntry: { select: { entryDate: true } },
              },
            })
          : Promise.resolve([]),
        typeof prisma.glJournalEntry?.findMany === 'function'
          ? prisma.glJournalEntry.findMany({
              where: {
                entryDate: { gte: fromDate, lte: toDate },
                ...(accountCodeFilter
                  ? { lines: { some: { account: { code: accountCodeFilter } } } }
                  : {}),
              },
              include: {
                lines: {
                  include: {
                    account: { select: { id: true, code: true, name: true, normalBalance: true } },
                  },
                },
              },
              orderBy: [{ entryDate: 'desc' }, { createdAt: 'desc' }],
              take: 500,
            })
          : Promise.resolve([]),
        prisma.order.findMany({
          where: {
            createdAt: { gte: fromDate, lte: toDate },
            status: { notIn: [OrderStatus.CANCELLED, OrderStatus.PENDING_CREDIT_OVERRIDE] },
          },
          include: {
            customer: { select: { id: true, name: true, customerType: true, code: true } },
            invoices: {
              where: { status: { not: 'CANCELLED' } },
              select: {
                id: true,
                invoiceNumber: true,
                issueDate: true,
                dueDate: true,
                status: true,
                totalKes: true,
                paidKes: true,
                creditedKes: true,
              },
            },
            payments: {
              select: { amountKes: true },
            },
          },
          orderBy: { createdAt: 'desc' },
        }),
        prisma.butcherySale.findMany({
          where: { soldAt: { gte: fromDate, lte: toDate } },
          include: {
            branch: { select: { name: true, code: true } },
            items: { select: { weightKg: true } },
          },
          orderBy: { soldAt: 'desc' },
        }),
        prisma.goodsReceivedNote.findMany({
          where: { receivedDate: { gte: fromDate, lte: toDate } },
          include: {
            supplier: { select: { id: true, name: true, code: true } },
            po: { select: { id: true, poNumber: true } },
            lines: true,
          },
          orderBy: { receivedDate: 'desc' },
        }),
        prisma.paymentRecord.findMany({
          where: { recordedAt: { gte: fromDate, lte: toDate } },
          include: {
            customer: { select: { id: true, name: true, code: true } },
            order: { select: { orderNumber: true } },
          },
          orderBy: { recordedAt: 'desc' },
        }),
        prisma.cashTransaction.findMany({
          where: {
            direction: CashDirection.IN,
            status: DocumentStatus.COMPLETED,
            createdAt: { gte: fromDate, lte: toDate },
          },
          include: { cashAccount: { select: { name: true, accountType: true } } },
          orderBy: { createdAt: 'desc' },
        }),
        prisma.supplierPayment.findMany({
          where: { paymentDate: { gte: fromDate, lte: toDate } },
          include: {
            supplier: { select: { id: true, name: true, code: true } },
            po: { select: { poNumber: true } },
            paymentVoucher: { select: { voucherNumber: true } },
          },
          orderBy: { paymentDate: 'desc' },
        }),
        prisma.cashTransaction.findMany({
          where: {
            direction: CashDirection.OUT,
            status: DocumentStatus.COMPLETED,
            createdAt: { gte: fromDate, lte: toDate },
          },
          include: { cashAccount: { select: { name: true, accountType: true } } },
          orderBy: { createdAt: 'desc' },
        }),
        prisma.customer.findMany({
          include: {
            invoices: {
              where: { status: { not: 'CANCELLED' } },
              select: {
                id: true,
                invoiceNumber: true,
                totalKes: true,
                paidKes: true,
                creditedKes: true,
                dueDate: true,
              },
            },
          },
          orderBy: { name: 'asc' },
        }),
        prisma.supplier.findMany({
          include: {
            grns: { select: { totalValueKes: true } },
            payments: { select: { amountKes: true } },
          },
          orderBy: { name: 'asc' },
        }),
        typeof prisma.glJournalEntry?.findMany === 'function'
          ? prisma.glJournalEntry.findMany({
              where: {
                entryDate: { lte: toDate },
                customerId: { not: null },
                lines: { some: { account: { code: GL_CODES.ACCOUNTS_RECEIVABLE } } },
              },
              select: {
                customerId: true,
                lines: {
                  where: { account: { code: GL_CODES.ACCOUNTS_RECEIVABLE } },
                  select: { debitKes: true, creditKes: true },
                },
              },
            })
          : Promise.resolve([]),
        typeof prisma.glJournalEntry?.findMany === 'function'
          ? prisma.glJournalEntry.findMany({
              where: {
                entryDate: { lte: toDate },
                supplierId: { not: null },
                lines: { some: { account: { code: GL_CODES.ACCOUNTS_PAYABLE } } },
              },
              select: {
                supplierId: true,
                lines: {
                  where: { account: { code: GL_CODES.ACCOUNTS_PAYABLE } },
                  select: { debitKes: true, creditKes: true },
                },
              },
            })
          : Promise.resolve([]),
        prisma.paymentVoucher.findMany({
          where: { status: { in: ['PENDING_ADMIN_APPROVAL', 'ADMIN_APPROVED'] } },
          select: { supplierId: true, amountKes: true },
        }),
      ]);

      // Build Trial Balance
      const accountBuckets = new Map<
        string,
        {
          openingNet: number;
          periodDr: number;
          periodCr: number;
          closingNet: number;
        }
      >();
      for (const acc of glAccounts) {
        accountBuckets.set(acc.id, { openingNet: 0, periodDr: 0, periodCr: 0, closingNet: 0 });
      }
      for (const ln of allGlLinesBeforeTo) {
        const b = accountBuckets.get(ln.accountId);
        if (!b) continue;
        const dr = Number(ln.debitKes ?? 0);
        const cr = Number(ln.creditKes ?? 0);
        const entryTime = new Date(ln.journalEntry.entryDate).getTime();
        if (entryTime < fromDate.getTime()) {
          b.openingNet += dr - cr;
        } else {
          b.periodDr += dr;
          b.periodCr += cr;
        }
        b.closingNet += dr - cr;
      }

      const trialBalanceRows = glAccounts.map((acc) => {
        const b = accountBuckets.get(acc.id) ?? {
          openingNet: 0,
          periodDr: 0,
          periodCr: 0,
          closingNet: 0,
        };
        const openingDr = b.openingNet > 0 ? Number(b.openingNet.toFixed(2)) : 0;
        const openingCr = b.openingNet < 0 ? Number(Math.abs(b.openingNet).toFixed(2)) : 0;
        const closingDr = b.closingNet > 0 ? Number(b.closingNet.toFixed(2)) : 0;
        const closingCr = b.closingNet < 0 ? Number(Math.abs(b.closingNet).toFixed(2)) : 0;
        return {
          accountId: acc.id,
          code: acc.code,
          name: acc.name,
          accountType: acc.accountType,
          normalBalance: acc.normalBalance,
          openingDrKes: openingDr,
          openingCrKes: openingCr,
          periodDrKes: Number(b.periodDr.toFixed(2)),
          periodCrKes: Number(b.periodCr.toFixed(2)),
          closingDrKes: closingDr,
          closingCrKes: closingCr,
        };
      });

      const tbTotals = {
        openingDebitsKes: Number(trialBalanceRows.reduce((s, r) => s + r.openingDrKes, 0).toFixed(2)),
        openingCreditsKes: Number(trialBalanceRows.reduce((s, r) => s + r.openingCrKes, 0).toFixed(2)),
        periodDebitsKes: Number(trialBalanceRows.reduce((s, r) => s + r.periodDrKes, 0).toFixed(2)),
        periodCreditsKes: Number(trialBalanceRows.reduce((s, r) => s + r.periodCrKes, 0).toFixed(2)),
        closingDebitsKes: Number(trialBalanceRows.reduce((s, r) => s + r.closingDrKes, 0).toFixed(2)),
        closingCreditsKes: Number(trialBalanceRows.reduce((s, r) => s + r.closingCrKes, 0).toFixed(2)),
      };

      const generalLedger = periodJournalEntries.map((je) => ({
        id: je.id,
        entryNumber: je.entryNumber,
        entryDate: new Date(je.entryDate).toISOString().slice(0, 10),
        sourceType: je.sourceType,
        referenceCode: je.referenceCode,
        description: je.description,
        totalDebitKes: Number(je.totalDebitKes),
        totalCreditKes: Number(je.totalCreditKes),
        createdByName: je.createdByName ?? 'System',
        lines: je.lines.map((l) => ({
          id: l.id,
          accountCode: l.account.code,
          accountName: l.account.name,
          debitKes: Number(l.debitKes),
          creditKes: Number(l.creditKes),
          memo: l.memo ?? null,
        })),
      }));

      // Sales Daybook (Wholesale + POS)
      const salesDaybook = [
        ...ordersInPeriod.map((o) => {
          const totalKes = Number(o.totalKes);
          const paidViaInv = o.invoices.reduce((s, i) => s + Number(i.paidKes), 0);
          const paidViaDirect = o.payments.reduce((s, p) => s + Number(p.amountKes), 0);
          const paidKes = Number(Math.min(totalKes, Math.max(paidViaInv, paidViaDirect)).toFixed(2));
          return {
            id: o.id,
            date: new Date(o.createdAt).toISOString().slice(0, 10),
            sortAt: new Date(o.createdAt).getTime(),
            channel: 'WHOLESALE',
            documentNumber: o.invoices[0]?.invoiceNumber ?? o.orderNumber,
            orderNumber: o.orderNumber,
            customerName: o.customer.name,
            paymentType: o.paymentMode,
            subtotalKes: Number(o.subtotalKes),
            vatKes: Number(o.vatKes),
            totalKes,
            paidKes,
            balanceDueKes: Number(Math.max(0, totalKes - paidKes).toFixed(2)),
          };
        }),
        ...posSalesInPeriod.map((s) => ({
          id: s.id,
          date: new Date(s.soldAt).toISOString().slice(0, 10),
          sortAt: new Date(s.soldAt).getTime(),
          channel: 'RETAIL_POS',
          documentNumber: s.receiptNumber,
          orderNumber: s.receiptNumber,
          customerName: s.customerName || `${s.branch.name} Walk-in`,
          paymentType: s.paymentMethod,
          subtotalKes: Number(s.totalKes),
          vatKes: 0,
          totalKes: Number(s.totalKes),
          paidKes: Number(s.totalKes),
          balanceDueKes: 0,
        })),
      ]
        .sort((a, b) => b.sortAt - a.sortAt)
        .map(({ sortAt: _s, ...row }) => row);

      // Purchase Daybook (GRNs)
      const purchaseDaybook = grnsInPeriod.map((g) => ({
        id: g.id,
        date: new Date(g.receivedDate).toISOString().slice(0, 10),
        grnNumber: g.grnNumber,
        poNumber: g.po.poNumber,
        supplierName: g.supplier.name,
        supplierCode: g.supplier.code,
        deliveryNoteNumber: g.deliveryNoteNumber,
        acceptedKg: Number(g.acceptedKg ?? g.totalWeightKg ?? 0),
        totalPieces: Number((g as { acceptedPieces?: number }).acceptedPieces ?? 0),
        totalKes: Number(g.totalValueKes ?? 0),
        invoiceRef: g.linkedSupplierInvoiceRef ?? null,
        invoiceAmountKes:
          g.linkedSupplierInvoiceKes != null ? Number(g.linkedSupplierInvoiceKes) : null,
        mismatchBlocked: Boolean((g as { invoiceMismatchFlag?: boolean }).invoiceMismatchFlag),
        grnStatus: g.grnStatus ?? GrnWorkflowStatus.RECORDED,
      }));

      // Cash Book: Receipts & Payments
      const cashBookReceipts = [
        ...customerPaymentsInPeriod.map((p) => ({
          id: p.id,
          date: new Date(p.recordedAt).toISOString().slice(0, 10),
          sortAt: new Date(p.recordedAt).getTime(),
          reference: p.receiptNumber,
          source: 'Customer Payment',
          counterparty: p.customer.name,
          accountOrMethod: p.method,
          notes: p.order?.orderNumber ? `Order ${p.order.orderNumber}` : p.referenceCode ?? '',
          amountKes: Number(p.amountKes),
        })),
        ...posSalesInPeriod
          .filter((s) => Number(s.cashKes) + Number(s.mpesaKes) > 0)
          .map((s) => ({
            id: `pos-${s.id}`,
            date: new Date(s.soldAt).toISOString().slice(0, 10),
            sortAt: new Date(s.soldAt).getTime(),
            reference: s.receiptNumber,
            source: 'Butchery Counter Sale',
            counterparty: s.customerName || `${s.branch.name} Walk-in`,
            accountOrMethod: s.paymentMethod,
            notes: s.mpesaReceiptCode ?? 'POS Receipt',
            amountKes: Number((Number(s.cashKes) + Number(s.mpesaKes)).toFixed(2)),
          })),
        ...cashInflowsInPeriod.map((ct) => ({
          id: `cashin-${ct.id}`,
          date: new Date(ct.createdAt).toISOString().slice(0, 10),
          sortAt: new Date(ct.createdAt).getTime(),
          reference: ct.txCode,
          source: ct.category,
          counterparty: ct.counterparty || ct.cashAccount.name,
          accountOrMethod: `${ct.cashAccount.name} (${ct.cashAccount.accountType})`,
          notes: ct.description || ct.referenceCode || '',
          amountKes: Number(ct.amountKes),
        })),
      ]
        .sort((a, b) => b.sortAt - a.sortAt)
        .map(({ sortAt: _s, ...r }) => r);

      const cashBookPayments = [
        ...supplierPaymentsInPeriod.map((sp) => ({
          id: sp.id,
          date: new Date(sp.paymentDate).toISOString().slice(0, 10),
          sortAt: new Date(sp.paymentDate).getTime(),
          reference: sp.paymentVoucher?.voucherNumber ?? sp.paymentCode,
          paymentReference: sp.paymentReference,
          source: 'Supplier Payment',
          counterparty: sp.supplier.name,
          accountOrMethod: `${sp.paymentMethod} (${sp.sourceAccountName ?? 'External'})`,
          notes: sp.po?.poNumber ? `LPO ${sp.po.poNumber}` : sp.notes ?? '',
          amountKes: Number(sp.amountKes),
        })),
        ...cashOutflowsInPeriod.map((ct) => ({
          id: `cashout-${ct.id}`,
          date: new Date(ct.createdAt).toISOString().slice(0, 10),
          sortAt: new Date(ct.createdAt).getTime(),
          reference: ct.txCode,
          paymentReference: ct.referenceCode ?? ct.txCode,
          source: ct.category,
          counterparty: ct.counterparty || ct.cashAccount.name,
          accountOrMethod: `${ct.cashAccount.name} (${ct.cashAccount.accountType})`,
          notes: ct.description ?? '',
          amountKes: Number(ct.amountKes),
        })),
      ]
        .sort((a, b) => b.sortAt - a.sortAt)
        .map(({ sortAt: _s, ...r }) => r);

      // Accounts Receivable + Customer Listing
      const arNetByCustomer = new Map<string, number>();
      for (const e of arLinesByCustomer) {
        if (!e.customerId) continue;
        const delta = e.lines.reduce((s, l) => s + Number(l.debitKes) - Number(l.creditKes), 0);
        arNetByCustomer.set(
          e.customerId,
          Number(((arNetByCustomer.get(e.customerId) ?? 0) + delta).toFixed(2))
        );
      }
      const nowTime = Date.now();
      const receivablesListing = customersAll.map((c) => {
        const totalInvoiced = c.invoices.reduce((s, i) => s + Number(i.totalKes), 0);
        const totalPaid = c.invoices.reduce((s, i) => s + Number(i.paidKes), 0);
        const overdueKes = c.invoices
          .filter((i) => {
            const bal = Number(i.totalKes) - Number(i.paidKes) - Number(i.creditedKes);
            return bal > 0.01 && new Date(i.dueDate).getTime() < nowTime;
          })
          .reduce(
            (s, i) =>
              s + Math.max(0, Number(i.totalKes) - Number(i.paidKes) - Number(i.creditedKes)),
            0
          );
        const currentBalanceKes = Number(c.currentBalanceKes);
        return {
          customerId: c.id,
          code: c.code,
          name: c.name,
          clientType: c.customerType,
          creditDays: c.paymentTermsDays ?? 30,
          totalBilledKes: Number(totalInvoiced.toFixed(2)),
          totalCollectedKes: Number(totalPaid.toFixed(2)),
          overdueKes: Number(overdueKes.toFixed(2)),
          glBalanceKes: arNetByCustomer.get(c.id) ?? currentBalanceKes,
          balanceKes: currentBalanceKes,
        };
      });

      // Accounts Payable + Supplier Listing
      const apNetBySupplier = new Map<string, number>();
      for (const e of apLinesBySupplier) {
        if (!e.supplierId) continue;
        const delta = e.lines.reduce((s, l) => s + Number(l.creditKes) - Number(l.debitKes), 0);
        apNetBySupplier.set(
          e.supplierId,
          Number(((apNetBySupplier.get(e.supplierId) ?? 0) + delta).toFixed(2))
        );
      }
      const pendingVouchersBySup = new Map<string, number>();
      for (const pv of allPendingVouchers) {
        pendingVouchersBySup.set(
          pv.supplierId,
          Number(((pendingVouchersBySup.get(pv.supplierId) ?? 0) + Number(pv.amountKes)).toFixed(2))
        );
      }
      const payablesListing = suppliersAll.map((s) => {
        const totalSuppliedKes = s.grns.reduce((sum: number, g) => sum + Number(g.totalValueKes ?? 0), 0);
        const totalPaidKes = s.payments.reduce((sum: number, p) => sum + Number(p.amountKes ?? 0), 0);
        return {
          supplierId: s.id,
          code: s.code,
          name: s.name,
          region: s.region,
          active: s.active !== false,
          totalSuppliedKes: Number(totalSuppliedKes.toFixed(2)),
          totalPaidKes: Number(totalPaidKes.toFixed(2)),
          voucheredPendingKes: pendingVouchersBySup.get(s.id) ?? 0,
          glBalanceKes: apNetBySupplier.get(s.id) ?? Number(s.payableBalanceKes),
          balanceKes: Number(s.payableBalanceKes),
        };
      });

      res.json({
        from: fromKey,
        to: toKey,
        chartOfAccounts: glAccounts,
        trialBalance: {
          rows: trialBalanceRows,
          totals: {
            ...tbTotals,
            balanced: Math.abs(tbTotals.closingDebitsKes - tbTotals.closingCreditsKes) <= 0.05,
            periodBalanced: Math.abs(tbTotals.periodDebitsKes - tbTotals.periodCreditsKes) <= 0.05,
          },
        },
        generalLedger,
        salesDaybook: {
          rows: salesDaybook,
          totalKes: Number(salesDaybook.reduce((s, r) => s + r.totalKes, 0).toFixed(2)),
          vatKes: Number(salesDaybook.reduce((s, r) => s + r.vatKes, 0).toFixed(2)),
        },
        purchaseDaybook: {
          rows: purchaseDaybook,
          totalKes: Number(purchaseDaybook.reduce((s, r) => s + r.totalKes, 0).toFixed(2)),
          totalKg: Number(purchaseDaybook.reduce((s, r) => s + r.acceptedKg, 0).toFixed(3)),
        },
        cashBookReceipts: {
          rows: cashBookReceipts,
          totalKes: Number(cashBookReceipts.reduce((s, r) => s + r.amountKes, 0).toFixed(2)),
        },
        cashBookPayments: {
          rows: cashBookPayments,
          totalKes: Number(cashBookPayments.reduce((s, r) => s + r.amountKes, 0).toFixed(2)),
        },
        accountsReceivable: {
          totalBalanceKes: Number(
            receivablesListing.reduce((s, r) => s + r.balanceKes, 0).toFixed(2)
          ),
          totalOverdueKes: Number(
            receivablesListing.reduce((s, r) => s + r.overdueKes, 0).toFixed(2)
          ),
          listing: receivablesListing,
        },
        accountsPayable: {
          totalBalanceKes: Number(
            payablesListing.reduce((s, r) => s + r.balanceKes, 0).toFixed(2)
          ),
          listing: payablesListing,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);
