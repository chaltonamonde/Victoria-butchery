import {
  CashDirection,
  DocumentStatus,
  GlAccountType,
  GlNormalBalance,
  OrderStatus,
  PaymentMode,
  Prisma,
  PrismaClient,
  WastageStatus,
} from '@prisma/client';
import { AppError } from '../middleware/errorHandler.js';
import { nextGlJournalNumber } from './sequences.js';

export const GL_CODES = {
  CASH_IN_HAND: '1010',
  MPESA_TILL: '1020',
  BANK_KCB: '1030',
  LPO_BUDGET: '1040',
  PETTY_CASH: '1050',
  EXTERNAL_CLEARING: '1090',
  ACCOUNTS_RECEIVABLE: '1100',
  INVENTORY: '1200',
  ACCOUNTS_PAYABLE: '2000',
  VAT_PAYABLE: '2100',
  OPENING_EQUITY: '3000',
  WHOLESALE_SALES: '4000',
  RETAIL_SALES: '4010',
  COGS: '5000',
  OPERATING_EXPENSES: '5100',
  STOCK_LOSS_PERSONAL_USE: '5200',
} as const;

export interface ChartSpec {
  code: string;
  name: string;
  accountType: GlAccountType;
  normalBalance: GlNormalBalance;
  cashAccountCode?: string;
  isControl?: boolean;
}

export const STANDARD_CHART_OF_ACCOUNTS: ChartSpec[] = [
  {
    code: GL_CODES.CASH_IN_HAND,
    name: 'Cash in Hand (Main Till)',
    accountType: GlAccountType.ASSET,
    normalBalance: GlNormalBalance.DEBIT,
    cashAccountCode: 'CASH-MAIN',
  },
  {
    code: GL_CODES.MPESA_TILL,
    name: 'M-Pesa Till / Paybill',
    accountType: GlAccountType.ASSET,
    normalBalance: GlNormalBalance.DEBIT,
    cashAccountCode: 'MPESA-TILL',
  },
  {
    code: GL_CODES.BANK_KCB,
    name: 'KCB Corporate Bank Account',
    accountType: GlAccountType.ASSET,
    normalBalance: GlNormalBalance.DEBIT,
    cashAccountCode: 'BANK-KCB',
  },
  {
    code: GL_CODES.LPO_BUDGET,
    name: 'LPO Procurement Reserve Account',
    accountType: GlAccountType.ASSET,
    normalBalance: GlNormalBalance.DEBIT,
    cashAccountCode: 'LPO-BUDGET',
  },
  {
    code: GL_CODES.PETTY_CASH,
    name: 'Petty Cash Float',
    accountType: GlAccountType.ASSET,
    normalBalance: GlNormalBalance.DEBIT,
    cashAccountCode: 'PETTY-CASH',
  },
  {
    code: GL_CODES.EXTERNAL_CLEARING,
    name: 'External Payout / Director Funding Clearing',
    accountType: GlAccountType.ASSET,
    normalBalance: GlNormalBalance.DEBIT,
  },
  {
    code: GL_CODES.ACCOUNTS_RECEIVABLE,
    name: 'Accounts Receivable (Customers Control)',
    accountType: GlAccountType.ASSET,
    normalBalance: GlNormalBalance.DEBIT,
    isControl: true,
  },
  {
    code: GL_CODES.INVENTORY,
    name: 'Inventory — Cold Room & Counter Stock',
    accountType: GlAccountType.ASSET,
    normalBalance: GlNormalBalance.DEBIT,
  },
  {
    code: GL_CODES.ACCOUNTS_PAYABLE,
    name: 'Accounts Payable (Suppliers Control)',
    accountType: GlAccountType.LIABILITY,
    normalBalance: GlNormalBalance.CREDIT,
    isControl: true,
  },
  {
    code: GL_CODES.VAT_PAYABLE,
    name: 'VAT Output Tax Payable (16%)',
    accountType: GlAccountType.LIABILITY,
    normalBalance: GlNormalBalance.CREDIT,
  },
  {
    code: GL_CODES.OPENING_EQUITY,
    name: 'Opening Balances & Retained Capital',
    accountType: GlAccountType.EQUITY,
    normalBalance: GlNormalBalance.CREDIT,
  },
  {
    code: GL_CODES.WHOLESALE_SALES,
    name: 'Wholesale & Hotel Meat Sales',
    accountType: GlAccountType.REVENUE,
    normalBalance: GlNormalBalance.CREDIT,
  },
  {
    code: GL_CODES.RETAIL_SALES,
    name: 'Butchery Counter Retail Sales',
    accountType: GlAccountType.REVENUE,
    normalBalance: GlNormalBalance.CREDIT,
  },
  {
    code: GL_CODES.COGS,
    name: 'Cost of Goods Sold (COGS)',
    accountType: GlAccountType.COGS,
    normalBalance: GlNormalBalance.DEBIT,
  },
  {
    code: GL_CODES.OPERATING_EXPENSES,
    name: 'Operating & Overhead Expenses',
    accountType: GlAccountType.EXPENSE,
    normalBalance: GlNormalBalance.DEBIT,
  },
  {
    code: GL_CODES.STOCK_LOSS_PERSONAL_USE,
    name: 'Stock Wastage, Losses & Personal Use',
    accountType: GlAccountType.EXPENSE,
    normalBalance: GlNormalBalance.DEBIT,
  },
];

type DbClientLike = Prisma.TransactionClient | PrismaClient;

export function hasGlSupport(db: unknown): db is PrismaClient & {
  glAccount: PrismaClient['glAccount'];
  glJournalEntry: PrismaClient['glJournalEntry'];
  glJournalLine: PrismaClient['glJournalLine'];
} {
  if (!db || typeof db !== 'object') return false;
  const candidate = db as {
    glAccount?: { findMany?: unknown; create?: unknown };
    glJournalEntry?: { create?: unknown; findMany?: unknown };
  };
  return (
    typeof candidate.glAccount?.findMany === 'function' &&
    typeof candidate.glJournalEntry?.create === 'function'
  );
}

export function resolveCashGlCode(opts: {
  cashAccountCode?: string | null;
  cashAccountType?: string | null;
  paymentMethod?: string | null;
  sourceType?: string | null;
}): string {
  if (opts.sourceType === 'EXTERNAL') {
    return GL_CODES.EXTERNAL_CLEARING;
  }
  const code = (opts.cashAccountCode ?? '').toUpperCase();
  if (code === 'CASH-MAIN') return GL_CODES.CASH_IN_HAND;
  if (code === 'MPESA-TILL') return GL_CODES.MPESA_TILL;
  if (code === 'BANK-KCB') return GL_CODES.BANK_KCB;
  if (code === 'LPO-BUDGET') return GL_CODES.LPO_BUDGET;
  if (code === 'PETTY-CASH') return GL_CODES.PETTY_CASH;

  const accType = (opts.cashAccountType ?? '').toUpperCase();
  if (accType === 'BANK') return GL_CODES.BANK_KCB;
  if (accType === 'MPESA') return GL_CODES.MPESA_TILL;
  if (accType === 'LPO_BUDGET') return GL_CODES.LPO_BUDGET;
  if (accType === 'CASH') return GL_CODES.CASH_IN_HAND;

  const method = (opts.paymentMethod ?? '').toUpperCase();
  if (method === 'MPESA') return GL_CODES.MPESA_TILL;
  if (method === 'BANK') return GL_CODES.BANK_KCB;
  if (method === 'CASH') return GL_CODES.CASH_IN_HAND;
  return GL_CODES.CASH_IN_HAND;
}

export async function ensureChartOfAccounts(
  db: DbClientLike
): Promise<Map<string, { id: string; code: string; name: string; cashAccountId: string | null }>> {
  if (!hasGlSupport(db)) {
    return new Map();
  }
  const [existingAccounts, cashAccounts] = await Promise.all([
    db.glAccount.findMany(),
    typeof db.cashAccount?.findMany === 'function'
      ? db.cashAccount.findMany({ select: { id: true, code: true, accountType: true, name: true } })
      : Promise.resolve([]),
  ]);
  const byCode = new Map(existingAccounts.map((a) => [a.code, a]));
  const cashByCode = new Map(cashAccounts.map((c) => [c.code.toUpperCase(), c]));

  for (const spec of STANDARD_CHART_OF_ACCOUNTS) {
    const linkedCash = spec.cashAccountCode ? cashByCode.get(spec.cashAccountCode) : undefined;
    const found = byCode.get(spec.code);
    if (!found) {
      try {
        const created = await db.glAccount.create({
          data: {
            code: spec.code,
            name: spec.name,
            accountType: spec.accountType,
            normalBalance: spec.normalBalance,
            cashAccountId: linkedCash?.id ?? null,
            isControl: Boolean(spec.isControl),
            active: true,
          },
        });
        byCode.set(created.code, created);
      } catch (err) {
        if ((err as { code?: string })?.code === 'P2002') {
          const reloaded = await db.glAccount.findUnique({ where: { code: spec.code } });
          if (reloaded) byCode.set(reloaded.code, reloaded);
        } else {
          throw err;
        }
      }
    } else if (linkedCash && !found.cashAccountId) {
      const updated = await db.glAccount.update({
        where: { id: found.id },
        data: { cashAccountId: linkedCash.id },
      });
      byCode.set(updated.code, updated);
    }
  }

  return new Map(
    Array.from(byCode.entries()).map(([code, a]) => [
      code,
      { id: a.id, code: a.code, name: a.name, cashAccountId: a.cashAccountId },
    ])
  );
}

export interface DoubleEntryLineInput {
  accountCode: string;
  debitKes?: number;
  creditKes?: number;
  memo?: string;
  customerId?: string | null;
  supplierId?: string | null;
}

export interface PostDoubleEntryInput {
  entryDate?: Date;
  sourceType: string;
  sourceId?: string | null;
  referenceCode: string;
  description: string;
  customerId?: string | null;
  supplierId?: string | null;
  poId?: string | null;
  grnId?: string | null;
  orderId?: string | null;
  invoiceId?: string | null;
  branchId?: string | null;
  createdById?: string | null;
  createdByName?: string | null;
  lines: DoubleEntryLineInput[];
}

/**
 * Validates balanced Debits = Credits and inserts a GlJournalEntry + GlJournalLines.
 * Safe no-op inside unit test mocks where glAccount/glJournalEntry are not mocked.
 */
export async function postDoubleEntry(
  db: DbClientLike,
  input: PostDoubleEntryInput
): Promise<{ id: string; entryNumber: string; totalDebitKes: number; totalCreditKes: number } | null> {
  if (!hasGlSupport(db)) {
    return null;
  }

  const normalizedLines = input.lines
    .map((l) => ({
      accountCode: l.accountCode,
      debitKes: Number((l.debitKes ?? 0).toFixed(2)),
      creditKes: Number((l.creditKes ?? 0).toFixed(2)),
      memo: l.memo,
      customerId: l.customerId ?? input.customerId ?? null,
      supplierId: l.supplierId ?? input.supplierId ?? null,
    }))
    .filter((l) => l.debitKes > 0 || l.creditKes > 0);

  if (normalizedLines.length < 2) {
    return null;
  }

  const totalDebit = Number(
    normalizedLines.reduce((s, l) => s + l.debitKes, 0).toFixed(2)
  );
  const totalCredit = Number(
    normalizedLines.reduce((s, l) => s + l.creditKes, 0).toFixed(2)
  );

  if (Math.abs(totalDebit - totalCredit) > 0.01) {
    throw new AppError(
      500,
      'UNBALANCED_JOURNAL_ENTRY',
      `Double-entry violation on ${input.referenceCode}: Debits (${totalDebit}) !== Credits (${totalCredit}).`
    );
  }

  if (input.sourceId) {
    const existing = await db.glJournalEntry.findFirst({
      where: { sourceType: input.sourceType, sourceId: input.sourceId },
      select: { id: true, entryNumber: true, totalDebitKes: true, totalCreditKes: true },
    });
    if (existing) {
      return {
        id: existing.id,
        entryNumber: existing.entryNumber,
        totalDebitKes: Number(existing.totalDebitKes),
        totalCreditKes: Number(existing.totalCreditKes),
      };
    }
  }

  const accountsMap = await ensureChartOfAccounts(db);
  const lineRows = normalizedLines.map((l) => {
    const acct = accountsMap.get(l.accountCode);
    if (!acct) {
      throw new AppError(500, 'GL_ACCOUNT_MISSING', `Missing GL Account code ${l.accountCode}.`);
    }
    return {
      accountId: acct.id,
      debitKes: l.debitKes,
      creditKes: l.creditKes,
      memo: l.memo ?? null,
      customerId: l.customerId,
      supplierId: l.supplierId,
    };
  });

  const entryNumber = await nextGlJournalNumber(db as Prisma.TransactionClient);
  try {
    const created = await db.glJournalEntry.create({
      data: {
        entryNumber,
        entryDate: input.entryDate ?? new Date(),
        sourceType: input.sourceType,
        sourceId: input.sourceId ?? null,
        referenceCode: input.referenceCode,
        description: input.description,
        customerId: input.customerId ?? null,
        supplierId: input.supplierId ?? null,
        poId: input.poId ?? null,
        grnId: input.grnId ?? null,
        orderId: input.orderId ?? null,
        invoiceId: input.invoiceId ?? null,
        branchId: input.branchId ?? null,
        totalDebitKes: totalDebit,
        totalCreditKes: totalCredit,
        createdById: input.createdById ?? null,
        createdByName: input.createdByName ?? null,
        lines: { create: lineRows },
      },
    });
    return {
      id: created.id,
      entryNumber: created.entryNumber,
      totalDebitKes: Number(created.totalDebitKes),
      totalCreditKes: Number(created.totalCreditKes),
    };
  } catch (err) {
    if ((err as { code?: string })?.code === 'P2002' && input.sourceId) {
      const existing = await db.glJournalEntry.findFirst({
        where: { sourceType: input.sourceType, sourceId: input.sourceId },
      });
      if (existing) {
        return {
          id: existing.id,
          entryNumber: existing.entryNumber,
          totalDebitKes: Number(existing.totalDebitKes),
          totalCreditKes: Number(existing.totalCreditKes),
        };
      }
    }
    throw err;
  }
}

/**
 * Idempotently ensures existing historical transactions & CashAccount balances
 * have balanced double-entry journal postings so Trial Balance (Dr === Cr)
 * works immediately for live historical records without altering any existing rows.
 */
export async function syncHistoricalDoubleEntryLedger(db: DbClientLike): Promise<void> {
  if (!hasGlSupport(db)) return;
  const acctMap = await ensureChartOfAccounts(db);

  const [
    existingGlEntries,
    cashAccounts,
    orders,
    payments,
    creditNotes,
    grns,
    supplierPayments,
    expenses,
    wastages,
    dailySales,
    retailSales,
    cashTxs,
  ] = await Promise.all([
    typeof db.glJournalEntry.findMany === 'function'
      ? db.glJournalEntry.findMany({
          where: { sourceId: { not: null } },
          select: { sourceType: true, sourceId: true },
        })
      : Promise.resolve([]),
    db.cashAccount.findMany({ where: { active: true } }),
    db.order.findMany({
      where: { status: { notIn: [OrderStatus.CANCELLED, OrderStatus.PENDING_CREDIT_OVERRIDE] } },
      include: { customer: { select: { id: true, name: true } } },
    }),
    db.paymentRecord.findMany({
      include: { customer: { select: { id: true, name: true } } },
    }),
    db.creditNote.findMany({
      include: {
        customer: { select: { id: true, name: true } },
        invoice: { select: { invoiceNumber: true } },
      },
    }),
    db.goodsReceivedNote.findMany({
      include: {
        po: { select: { id: true, poNumber: true } },
        supplier: { select: { id: true, name: true } },
      },
    }),
    db.supplierPayment.findMany({
      include: { supplier: { select: { id: true, name: true } } },
    }),
    db.expenseRecord.findMany(),
    db.wastageAdjustment.findMany({
      where: { status: WastageStatus.APPLIED },
      include: { batch: true, product: true },
    }),
    db.butcheryDailySale.findMany({ where: { status: DocumentStatus.COMPLETED } }),
    typeof db.butcherySale?.findMany === 'function'
      ? db.butcherySale.findMany()
      : Promise.resolve([]),
    db.cashTransaction.findMany({
      where: { status: DocumentStatus.COMPLETED },
      include: { cashAccount: { select: { id: true, code: true, accountType: true } } },
    }),
  ]);

  const postedKeys = new Set(
    existingGlEntries
      .filter((e: { sourceId?: string | null }) => e.sourceId)
      .map((e: { sourceType: string; sourceId: string | null }) => `${e.sourceType}::${e.sourceId}`)
  );
  const postIfMissing = async (input: PostDoubleEntryInput) => {
    if (input.sourceId && postedKeys.has(`${input.sourceType}::${input.sourceId}`)) {
      return;
    }
    const created = await postDoubleEntry(db, input);
    if (created && input.sourceId) {
      postedKeys.add(`${input.sourceType}::${input.sourceId}`);
    }
  };

  const cashAccountById = new Map(cashAccounts.map((c) => [c.id, c]));

  // 1. Wholesale Orders -> Dr AR (or Cash if non-credit & no separate PaymentRecord matches?),
  // Keeping AR Control consistent: Credit orders debit AR; paid non-credit orders with linked payment also settle via PaymentRecord -> keep AR as control.
  for (const o of orders) {
    const subtotal = Number(o.subtotalKes ?? 0);
    const vat = Number(o.vatKes ?? 0);
    const total = Number(o.totalKes ?? 0);
    if (total <= 0) continue;
    const isImmediateCash =
      o.paymentMode !== PaymentMode.CREDIT &&
      !payments.some((p) => p.orderId === o.id);
    const drAccount = isImmediateCash
      ? resolveCashGlCode({ paymentMethod: o.paymentMode })
      : GL_CODES.ACCOUNTS_RECEIVABLE;
    const lines: DoubleEntryLineInput[] = [
      { accountCode: drAccount, debitKes: total, memo: `Sale ${o.orderNumber} (${o.customer.name})` },
      { accountCode: GL_CODES.WHOLESALE_SALES, creditKes: subtotal, memo: `Meat sales ${o.orderNumber}` },
    ];
    if (vat > 0) {
      lines.push({ accountCode: GL_CODES.VAT_PAYABLE, creditKes: vat, memo: `VAT output ${o.orderNumber}` });
    }
    const cogs = Number(o.actualCogsKes ?? 0);
    if (cogs > 0) {
      lines.push({ accountCode: GL_CODES.COGS, debitKes: cogs, memo: `COGS ${o.orderNumber}` });
      lines.push({ accountCode: GL_CODES.INVENTORY, creditKes: cogs, memo: `Inventory issue ${o.orderNumber}` });
    }
    await postIfMissing({
      entryDate: o.createdAt,
      sourceType: 'SALE_ORDER',
      sourceId: o.id,
      referenceCode: o.orderNumber,
      description: `Customer Order ${o.orderNumber} — ${o.customer.name}`,
      customerId: o.customerId,
      orderId: o.id,
      branchId: o.branchId,
      lines,
    });
  }

  // 2. Customer Payments -> Dr Cash/M-Pesa/Bank, Cr AR
  for (const pay of payments) {
    const amt = Number(pay.amountKes ?? 0);
    if (amt <= 0) continue;
    const cashCode = resolveCashGlCode({ paymentMethod: pay.method });
    await postIfMissing({
      entryDate: pay.recordedAt,
      sourceType: 'CUSTOMER_PAYMENT',
      sourceId: pay.id,
      referenceCode: pay.receiptNumber,
      description: `Customer Receipt ${pay.receiptNumber} — ${pay.customer.name} (${pay.method})`,
      customerId: pay.customerId,
      orderId: pay.orderId ?? null,
      lines: [
        { accountCode: cashCode, debitKes: amt, memo: `${pay.method} ${pay.referenceCode}` },
        { accountCode: GL_CODES.ACCOUNTS_RECEIVABLE, creditKes: amt, memo: `Clear AR ${pay.customer.name}` },
      ],
    });
  }

  // 3. Credit Notes -> Dr Sales Revenue (+ VAT), Cr AR
  for (const cn of creditNotes) {
    const total = Number(cn.totalKes ?? 0);
    const amt = Number(cn.amountKes ?? 0);
    const vat = Number(cn.vatKes ?? 0);
    if (total <= 0) continue;
    const lines: DoubleEntryLineInput[] = [
      { accountCode: GL_CODES.WHOLESALE_SALES, debitKes: amt, memo: `Credit Note ${cn.creditNoteNumber}` },
      { accountCode: GL_CODES.ACCOUNTS_RECEIVABLE, creditKes: total, memo: `Reduce AR ${cn.customer.name}` },
    ];
    if (vat > 0) {
      lines.push({ accountCode: GL_CODES.VAT_PAYABLE, debitKes: vat, memo: `VAT credit ${cn.creditNoteNumber}` });
    }
    await postIfMissing({
      entryDate: cn.issuedAt,
      sourceType: 'CREDIT_NOTE',
      sourceId: cn.id,
      referenceCode: cn.creditNoteNumber,
      description: `Credit Note ${cn.creditNoteNumber} — ${cn.customer.name}`,
      customerId: cn.customerId,
      invoiceId: cn.invoiceId,
      branchId: cn.branchId,
      lines,
    });
  }

  // 4. Butchery Retail Counter Sales (POS) -> Dr Cash/M-Pesa/AR, Cr Retail Sales + COGS
  for (const rs of retailSales) {
    const total = Number(rs.totalKes ?? 0);
    if (total <= 0) continue;
    const cash = Number(rs.cashKes ?? 0);
    const mpesa = Number(rs.mpesaKes ?? 0);
    const credit = Number(rs.creditKes ?? 0);
    const cogs = Number(rs.estimatedCogsKes ?? 0);
    const lines: DoubleEntryLineInput[] = [];
    if (cash > 0) lines.push({ accountCode: GL_CODES.CASH_IN_HAND, debitKes: cash, memo: `POS Cash ${rs.receiptNumber}` });
    if (mpesa > 0) lines.push({ accountCode: GL_CODES.MPESA_TILL, debitKes: mpesa, memo: `POS M-Pesa ${rs.receiptNumber}` });
    if (credit > 0) lines.push({ accountCode: GL_CODES.ACCOUNTS_RECEIVABLE, debitKes: credit, memo: `POS Credit ${rs.receiptNumber}` });
    const drSum = cash + mpesa + credit;
    if (drSum <= 0) {
      lines.push({ accountCode: GL_CODES.CASH_IN_HAND, debitKes: total, memo: `POS Sale ${rs.receiptNumber}` });
    }
    lines.push({ accountCode: GL_CODES.RETAIL_SALES, creditKes: total, memo: `Counter sales ${rs.receiptNumber}` });
    if (cogs > 0) {
      lines.push({ accountCode: GL_CODES.COGS, debitKes: cogs, memo: `POS COGS ${rs.receiptNumber}` });
      lines.push({ accountCode: GL_CODES.INVENTORY, creditKes: cogs, memo: `POS stock out ${rs.receiptNumber}` });
    }
    await postIfMissing({
      entryDate: rs.soldAt,
      sourceType: 'SALE_POS',
      sourceId: rs.id,
      referenceCode: rs.receiptNumber,
      description: `Counter Sale ${rs.receiptNumber}`,
      customerId: rs.customerId ?? null,
      branchId: rs.branchId,
      lines,
    });
  }

  // 5. Completed Daily Sales Sheets (not already covered by POS receipts)
  if (retailSales.length === 0) {
    for (const ds of dailySales) {
      const total = Number(ds.totalSalesKes ?? 0);
      if (total <= 0) continue;
      const cash = Number(ds.cashKes ?? 0);
      const mpesa = Number(ds.mpesaKes ?? 0);
      const bank = Number(ds.bankKes ?? 0);
      const credit = Number(ds.creditKes ?? 0);
      const cogs = Number(ds.estimatedCogsKes ?? 0);
      const lines: DoubleEntryLineInput[] = [];
      if (cash > 0) lines.push({ accountCode: GL_CODES.CASH_IN_HAND, debitKes: cash, memo: `Daily Cash ${ds.saleCode}` });
      if (mpesa > 0) lines.push({ accountCode: GL_CODES.MPESA_TILL, debitKes: mpesa, memo: `Daily M-Pesa ${ds.saleCode}` });
      if (bank > 0) lines.push({ accountCode: GL_CODES.BANK_KCB, debitKes: bank, memo: `Daily Bank ${ds.saleCode}` });
      if (credit > 0) lines.push({ accountCode: GL_CODES.ACCOUNTS_RECEIVABLE, debitKes: credit, memo: `Daily Credit ${ds.saleCode}` });
      lines.push({ accountCode: GL_CODES.RETAIL_SALES, creditKes: total, memo: `Daily Sales ${ds.saleCode}` });
      if (cogs > 0) {
        lines.push({ accountCode: GL_CODES.COGS, debitKes: cogs, memo: `Daily COGS ${ds.saleCode}` });
        lines.push({ accountCode: GL_CODES.INVENTORY, creditKes: cogs, memo: `Daily Stock Cost ${ds.saleCode}` });
      }
      await postIfMissing({
        entryDate: ds.saleDate,
        sourceType: 'DAILY_SALE',
        sourceId: ds.id,
        referenceCode: ds.saleCode,
        description: `Butchery Daily Sales ${ds.saleCode}`,
        branchId: ds.branchId,
        lines,
      });
    }
  }

  // 6. GRNs -> Dr Inventory, Cr Accounts Payable
  for (const g of grns) {
    const val = Number(g.totalValueKes ?? 0);
    if (val <= 0) continue;
    await postIfMissing({
      entryDate: g.receivedDate ?? g.receivedAt,
      sourceType: 'GRN',
      sourceId: g.id,
      referenceCode: g.grnNumber,
      description: `Goods Received ${g.grnNumber} (${g.po.poNumber}) — ${g.supplier.name}`,
      supplierId: g.supplierId,
      poId: g.poId,
      grnId: g.id,
      lines: [
        { accountCode: GL_CODES.INVENTORY, debitKes: val, memo: `Stock received ${g.grnNumber}` },
        { accountCode: GL_CODES.ACCOUNTS_PAYABLE, creditKes: val, memo: `Payable to ${g.supplier.name}` },
      ],
    });
  }

  // 7. Supplier Payments -> Dr Accounts Payable, Cr Cash / Bank / M-Pesa / External Clearing
  for (const sp of supplierPayments) {
    const amt = Number(sp.amountKes ?? 0);
    if (amt <= 0) continue;
    const srcCash = sp.sourceAccountId ? cashAccountById.get(sp.sourceAccountId) : undefined;
    const crCode = resolveCashGlCode({
      sourceType: sp.sourceType,
      cashAccountCode: srcCash?.code,
      cashAccountType: srcCash?.accountType,
      paymentMethod: sp.paymentMethod,
    });
    await postIfMissing({
      entryDate: sp.paymentDate,
      sourceType: 'SUPPLIER_PAYMENT',
      sourceId: sp.id,
      referenceCode: sp.paymentCode,
      description: `Supplier Payment ${sp.paymentCode} — ${sp.supplier.name} (${sp.paymentReference})`,
      supplierId: sp.supplierId,
      poId: sp.poId,
      lines: [
        { accountCode: GL_CODES.ACCOUNTS_PAYABLE, debitKes: amt, memo: `Settle AP ${sp.supplier.name}` },
        { accountCode: crCode, creditKes: amt, memo: `${sp.paymentMethod} ${sp.paymentReference}` },
      ],
    });
  }

  // 8. Operating Expenses -> Dr Expenses, Cr Cash/Equity
  for (const exp of expenses) {
    const amt = Number(exp.amountKes ?? 0);
    if (amt <= 0) continue;
    await postIfMissing({
      entryDate: exp.expenseDate,
      sourceType: 'EXPENSE',
      sourceId: exp.id,
      referenceCode: exp.code,
      description: `Expense ${exp.code} — ${exp.category}: ${exp.description}`,
      branchId: exp.branchId,
      lines: [
        { accountCode: GL_CODES.OPERATING_EXPENSES, debitKes: amt, memo: exp.category },
        { accountCode: GL_CODES.CASH_IN_HAND, creditKes: amt, memo: `Paid ${exp.code}` },
      ],
    });
  }

  // 9. Applied Wastage -> Dr Stock Loss, Cr Inventory
  for (const w of wastages) {
    const val = Math.round(Number(w.quantityKg ?? 0) * Number(w.batch?.unitCostPerKg ?? 0));
    if (val <= 0) continue;
    await postIfMissing({
      entryDate: w.createdAt,
      sourceType: 'WASTAGE',
      sourceId: w.id,
      referenceCode: w.code,
      description: `Stock Loss ${w.code} — ${w.product.name} (${w.reason})`,
      lines: [
        { accountCode: GL_CODES.STOCK_LOSS_PERSONAL_USE, debitKes: val, memo: w.reason },
        { accountCode: GL_CODES.INVENTORY, creditKes: val, memo: `Write-off ${w.code}` },
      ],
    });
  }

  // 10. Cash Transactions (exclude categories already posted cleanly above)
  for (const ct of cashTxs) {
    const amt = Number(ct.amountKes ?? 0);
    if (amt <= 0) continue;
    if (ct.category === 'SUPPLIER_PAYMENT' || ct.category === 'BUTCHERY_SALE_REMITTANCE') continue;
    const cashGlCode = resolveCashGlCode({
      cashAccountCode: ct.cashAccount.code,
      cashAccountType: ct.cashAccount.accountType,
    });
    if (ct.category === 'OPENING_BALANCE') {
      // Opening cash balances are reconciled identically below in step 11
      continue;
    }
    const isIn = ct.direction === CashDirection.IN;
    await postIfMissing({
      entryDate: ct.transactionDate,
      sourceType: 'CASH_TX',
      sourceId: ct.id,
      referenceCode: ct.txCode,
      description: `${ct.txCode}: ${ct.description}`,
      branchId: ct.branchId ?? null,
      lines: isIn
        ? [
            { accountCode: cashGlCode, debitKes: amt, memo: ct.category },
            { accountCode: GL_CODES.OPENING_EQUITY, creditKes: amt, memo: ct.description },
          ]
        : [
            { accountCode: GL_CODES.OPERATING_EXPENSES, debitKes: amt, memo: ct.category },
            { accountCode: cashGlCode, creditKes: amt, memo: ct.description },
          ],
    });
  }

  // 11. Align each active CashAccount GL balance to match exact live CashAccount.balanceKes
  const existingLines = await db.glJournalLine.findMany({
    select: { accountId: true, debitKes: true, creditKes: true },
  });
  const netByAcctId = new Map<string, number>();
  for (const l of existingLines) {
    netByAcctId.set(
      l.accountId,
      Number(((netByAcctId.get(l.accountId) ?? 0) + Number(l.debitKes) - Number(l.creditKes)).toFixed(2))
    );
  }

  for (const ca of cashAccounts) {
    const glCode = resolveCashGlCode({ cashAccountCode: ca.code, cashAccountType: ca.accountType });
    const glAcct = acctMap.get(glCode);
    if (!glAcct) continue;
    const existingOpen = await db.glJournalEntry.findFirst({
      where: { sourceType: 'OPENING_CASH', sourceId: ca.id },
      select: { id: true },
    });
    if (existingOpen) continue;

    const currentGlNet = netByAcctId.get(glAcct.id) ?? 0;
    const targetBal = Number(ca.balanceKes ?? 0);
    const diff = Number((targetBal - currentGlNet).toFixed(2));
    if (Math.abs(diff) <= 0.01) continue;

    await postIfMissing({
      entryDate: ca.createdAt,
      sourceType: 'OPENING_CASH',
      sourceId: ca.id,
      referenceCode: `OB-${ca.code}`,
      description: `Opening Capital / Balance Calibration for ${ca.name} (${ca.code})`,
      lines:
        diff > 0
          ? [
              { accountCode: glCode, debitKes: diff, memo: `Opening ${ca.code}` },
              { accountCode: GL_CODES.OPENING_EQUITY, creditKes: diff, memo: `Opening Equity ${ca.code}` },
            ]
          : [
              { accountCode: GL_CODES.OPENING_EQUITY, debitKes: Math.abs(diff), memo: `Opening Adjustment ${ca.code}` },
              { accountCode: glCode, creditKes: Math.abs(diff), memo: `Opening ${ca.code}` },
            ],
    });
  }
}

