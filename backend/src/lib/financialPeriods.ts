import {
  CashDirection,
  DocumentStatus,
  FinancialPeriodStatus,
  FinancialPeriodType,
  LedgerEntryType,
  OrderStatus,
  Prisma,
  WastageStatus,
} from '@prisma/client';
import { AppError } from '../middleware/errorHandler.js';

const EAT_OFFSET_MS = 3 * 60 * 60 * 1000;

export function getNairobiDateKey(date: Date = new Date()): string {
  return new Date(date.getTime() + EAT_OFFSET_MS).toISOString().slice(0, 10);
}

export function getNairobiMonthKey(date: Date = new Date()): string {
  return getNairobiDateKey(date).slice(0, 7);
}

export function getNairobiYearKey(date: Date = new Date()): string {
  return getNairobiDateKey(date).slice(0, 4);
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export function parsePeriodSpec(
  periodType: FinancialPeriodType,
  periodKey: string
): { label: string; startDate: Date; endDate: Date } {
  if (periodType === FinancialPeriodType.MONTHLY) {
    const match = /^(\d{4})-(\d{2})$/.exec(periodKey);
    if (!match) {
      throw new AppError(400, 'INVALID_PERIOD_KEY', 'Monthly period key must be YYYY-MM (e.g. 2026-12).');
    }
    const year = Number(match[1]);
    const month = Number(match[2]);
    if (month < 1 || month > 12) {
      throw new AppError(400, 'INVALID_PERIOD_KEY', 'Month must be between 01 and 12.');
    }
    // Start/End in Nairobi EAT (+03:00) converted to UTC
    const startUtc = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0, 0) - EAT_OFFSET_MS);
    const endUtc = new Date(Date.UTC(year, month, 1, 0, 0, 0, 0) - EAT_OFFSET_MS - 1);
    return {
      label: `${MONTH_NAMES[month - 1]} ${year}`,
      startDate: startUtc,
      endDate: endUtc,
    };
  }

  const yearMatch = /^(\d{4})$/.exec(periodKey);
  if (!yearMatch) {
    throw new AppError(400, 'INVALID_PERIOD_KEY', 'Annual period key must be YYYY (e.g. 2026).');
  }
  const year = Number(yearMatch[1]);
  const startUtc = new Date(Date.UTC(year, 0, 1, 0, 0, 0, 0) - EAT_OFFSET_MS);
  const endUtc = new Date(Date.UTC(year + 1, 0, 1, 0, 0, 0, 0) - EAT_OFFSET_MS - 1);
  return {
    label: `FY ${year}`,
    startDate: startUtc,
    endDate: endUtc,
  };
}

/**
 * Server-enforced closed-period guard (Area C4).
 * Blocks ANY financial posting, edit, payment, expense, sale, GRN, or stock write-off
 * whose effective date falls inside a CLOSED Monthly or Annual FinancialPeriod.
 */
export async function assertPeriodOpen(
  tx: Prisma.TransactionClient,
  effectiveDate: Date = new Date(),
  actionLabel = 'record or change this transaction'
): Promise<void> {
  if (typeof tx.financialPeriod?.findMany !== 'function') {
    return;
  }
  const monthKey = getNairobiMonthKey(effectiveDate);
  const yearKey = getNairobiYearKey(effectiveDate);

  const closedPeriods = await tx.financialPeriod.findMany({
    where: {
      periodKey: { in: [monthKey, yearKey] },
      status: FinancialPeriodStatus.CLOSED,
    },
    select: { periodKey: true, label: true, periodType: true },
  });

  if (closedPeriods.length > 0) {
    const p = closedPeriods[0];
    throw new AppError(
      409,
      'FINANCIAL_PERIOD_CLOSED',
      `Financial period ${p.label} (${p.periodKey}) is CLOSED. You cannot ${actionLabel} for a closed period. Ask the Director to reopen ${p.label} with a logged reason first.`
    );
  }
}

export interface PeriodTotalsSnapshot {
  revenueKes: number;
  cogsKes: number;
  grossProfitKes: number;
  expensesKes: number;
  lossesKes: number;
  netProfitKes: number;
  cashInKes: number;
  cashOutKes: number;
  pendingBlockers: {
    pendingCashTransactions: number;
    pendingDailySales: number;
    pendingSupplierInvoices: number;
    openChildMonths: number;
  };
}

export async function computePeriodTotalsAndChecks(
  tx: Prisma.TransactionClient,
  period: { periodKey: string; periodType: FinancialPeriodType; startDate: Date; endDate: Date }
): Promise<PeriodTotalsSnapshot> {
  const { startDate, endDate } = period;
  const [
    orders,
    dailySales,
    expenses,
    wastages,
    butcheryLosses,
    reconLedger,
    cashTxs,
    pendingCashTransactions,
    pendingDailySales,
    pendingSupplierInvoices,
    openChildMonths,
  ] = await Promise.all([
    tx.order.findMany({
      where: {
        status: { not: OrderStatus.CANCELLED },
        deliveryDate: { gte: startDate, lte: endDate },
      },
      include: { items: { include: { product: true } } },
    }),
    tx.butcheryDailySale.findMany({
      where: {
        status: DocumentStatus.COMPLETED,
        saleDate: { gte: startDate, lte: endDate },
      },
    }),
    tx.expenseRecord.findMany({
      where: { expenseDate: { gte: startDate, lte: endDate } },
    }),
    tx.wastageAdjustment.findMany({
      where: {
        status: WastageStatus.APPLIED,
        createdAt: { gte: startDate, lte: endDate },
      },
      include: { batch: true },
    }),
    typeof tx.butcheryLossRecord?.findMany === 'function'
      ? tx.butcheryLossRecord.findMany({
          where: { recordedAt: { gte: startDate, lte: endDate } },
        })
      : Promise.resolve([]),
    tx.financialLedgerEntry.findMany({
      where: {
        entryType: {
          in: [LedgerEntryType.STOCK_RECONCILIATION_GAIN, LedgerEntryType.STOCK_RECONCILIATION_LOSS],
        },
        createdAt: { gte: startDate, lte: endDate },
      },
    }),
    tx.cashTransaction.findMany({
      where: {
        status: DocumentStatus.COMPLETED,
        transactionDate: { gte: startDate, lte: endDate },
      },
    }),
    tx.cashTransaction.count({
      where: {
        status: DocumentStatus.PENDING,
        transactionDate: { gte: startDate, lte: endDate },
      },
    }),
    tx.butcheryDailySale.count({
      where: {
        status: DocumentStatus.PENDING,
        saleDate: { gte: startDate, lte: endDate },
      },
    }),
    typeof tx.supplierInvoice?.count === 'function'
      ? tx.supplierInvoice.count({
          where: {
            workflowStatus: { in: ['PENDING_FINANCE_APPROVAL', 'APPROVED_FOR_PAYMENT'] },
            invoiceDate: { gte: startDate, lte: endDate },
          },
        })
      : Promise.resolve(0),
    period.periodType === FinancialPeriodType.ANNUAL &&
    typeof tx.financialPeriod?.count === 'function'
      ? tx.financialPeriod.count({
          where: {
            periodType: FinancialPeriodType.MONTHLY,
            periodKey: { startsWith: `${period.periodKey}-` },
            status: FinancialPeriodStatus.OPEN,
          },
        })
      : Promise.resolve(0),
  ]);

  let orderRev = 0;
  let orderCogs = 0;
  for (const o of orders) {
    orderRev += Number(o.subtotalKes);
    const cogs =
      o.actualCogsKes !== null && o.actualCogsKes !== undefined
        ? Number(o.actualCogsKes)
        : o.items.reduce(
            (s, it) =>
              s + Number(it.quantity) * Number(it.product.unitWeightKg) * Number(it.product.standardCostPerKg),
            0
          );
    orderCogs += cogs;
  }

  const retailRev = dailySales.reduce((s, d) => s + Number(d.totalSalesKes), 0);
  const retailCogs = dailySales.reduce((s, d) => s + Number(d.estimatedCogsKes), 0);
  const revenueKes = Math.round((orderRev + retailRev) * 100) / 100;
  const cogsKes = Math.round((orderCogs + retailCogs) * 100) / 100;

  const wastageLoss = wastages.reduce(
    (s, w) => s + Number(w.quantityKg) * Number(w.batch?.unitCostPerKg ?? 0),
    0
  );
  const butcheryLoss = butcheryLosses.reduce((s, l) => s + Number(l.estimatedLossKes), 0);
  const reconLoss = reconLedger.reduce(
    (s, e) =>
      s + (e.entryType === LedgerEntryType.STOCK_RECONCILIATION_LOSS ? Number(e.amountKes) : -Number(e.amountKes)),
    0
  );
  const lossesKes = Math.round((wastageLoss + butcheryLoss + Math.max(0, reconLoss)) * 100) / 100;
  const expensesKes = Math.round(expenses.reduce((s, e) => s + Number(e.amountKes), 0) * 100) / 100;
  const grossProfitKes = Math.round((revenueKes - cogsKes - lossesKes) * 100) / 100;
  const netProfitKes = Math.round((grossProfitKes - expensesKes) * 100) / 100;

  let cashInKes = 0;
  let cashOutKes = 0;
  for (const ct of cashTxs) {
    if (ct.direction === CashDirection.IN) cashInKes += Number(ct.amountKes);
    else cashOutKes += Number(ct.amountKes);
  }
  cashInKes = Math.round(cashInKes * 100) / 100;
  cashOutKes = Math.round(cashOutKes * 100) / 100;

  return {
    revenueKes,
    cogsKes,
    grossProfitKes,
    expensesKes,
    lossesKes,
    netProfitKes,
    cashInKes,
    cashOutKes,
    pendingBlockers: {
      pendingCashTransactions,
      pendingDailySales,
      pendingSupplierInvoices,
      openChildMonths,
    },
  };
}

