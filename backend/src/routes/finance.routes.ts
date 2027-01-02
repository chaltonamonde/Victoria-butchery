import {
  CashDirection,
  DocumentStatus,
  FinancialPeriodStatus,
  FinancialPeriodType,
  LedgerEntryType,
  NotificationCategory,
  NotificationSeverity,
  OrderStatus,
  PaymentMode,
  Prisma,
  Role,
  WastageStatus,
} from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { GL_CODES, postDoubleEntry, resolveCashGlCode } from '../lib/accounting.js';
import { writeAuditLog } from '../lib/audit.js';
import { getAccountCashSummary } from '../lib/cashAccounts.js';
import { parseNairobiDateBoundary, strictIsoDateSchema } from '../lib/domainRules.js';
import {
  assertPeriodOpen,
  computePeriodTotalsAndChecks,
  getNairobiDateKey,
  getNairobiMonthKey,
  getNairobiYearKey,
  parsePeriodSpec,
} from '../lib/financialPeriods.js';
import { createRoleNotification } from '../lib/notifications.js';
import { prisma } from '../lib/prisma.js';
import { hasCapability } from '../lib/rbac.js';
import {
  lockRowForUpdate,
  nextButcherySaleCode,
  nextCashTxCode,
  nextClientDebtCode,
  nextReceiptNumber,
} from '../lib/sequences.js';
import { requireAuth, requireRoles } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { validateBody } from '../middleware/validate.js';
import { executeApprovedMoneyRequestTx, moneyRequestsRouter } from './moneyRequests.routes.js';
import { accountingRouter } from './accounting.routes.js';

export const financeRouter = Router();

financeRouter.use(requireAuth);
financeRouter.use('/money-requests', moneyRequestsRouter);
financeRouter.use('/', accountingRouter);

const createCashTxSchema = z.object({
  direction: z.enum(['IN', 'OUT']),
  category: z.string().min(2).max(60),
  cashAccountId: z.string().min(1),
  branchId: z.string().optional(),
  amountKes: z.number().positive(),
  counterparty: z.string().max(120).optional(),
  referenceCode: z.string().max(80).optional(),
  description: z.string().min(3).max(300),
  transactionDate: strictIsoDateSchema.optional(),
  submitNow: z.boolean().default(true),
  postImmediately: z.boolean().optional(),
});

const decisionSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED', 'SENT_BACK']),
  rejectionReason: z.string().max(400).optional(),
});

const createClientDebtSchema = z.object({
  branchId: z.string().min(1),
  referenceCode: z.string().min(2).max(80),
  description: z.string().min(3).max(300),
  amountKes: z.number().positive(),
  dueDate: strictIsoDateSchema,
});

const settleDebtSchema = z.object({
  amountKes: z.number().positive(),
  cashAccountId: z.string().optional(),
  method: z.enum(['BANK', 'MPESA', 'CASH']),
  referenceCode: z.string().min(2).max(80),
  note: z.string().max(300).optional(),
});

const reminderSchema = z.object({
  channel: z.enum(['WHATSAPP', 'PDF_DOWNLOAD']),
  note: z.string().max(300).optional(),
});

const createButcherySaleSchema = z.object({
  branchId: z.string().min(1),
  saleDate: strictIsoDateSchema,
  cashKes: z.number().min(0).default(0),
  mpesaKes: z.number().min(0).default(0),
  bankKes: z.number().min(0).default(0),
  creditKes: z.number().min(0).default(0),
  estimatedCogsKes: z.number().min(0).default(0),
  totalKgSold: z.number().min(0).default(0),
  receiptsCount: z.number().int().min(0).default(0),
  cashAccountId: z.string().optional(),
  notes: z.string().max(400).optional(),
  saveAsDraft: z.boolean().optional(),
  postImmediately: z.boolean().optional(),
});

async function applyCashTxSettlement(
  tx: Prisma.TransactionClient,
  cashTx: {
    id: string;
    txCode: string;
    direction: CashDirection;
    category: string;
    amountKes: Prisma.Decimal | number;
    cashAccountId: string;
    branchId: string | null;
    description: string;
    referenceCode: string | null;
  }
) {
  await lockRowForUpdate(tx, 'CashAccount', cashTx.cashAccountId);
  const account = await tx.cashAccount.findUnique({ where: { id: cashTx.cashAccountId } });
  if (!account || !account.active) {
    throw new AppError(404, 'CASH_ACCOUNT_NOT_FOUND', 'Target cash account is missing or inactive.');
  }
  const amount = Number(cashTx.amountKes);
  const currentBal = Number(account.balanceKes);

  if (cashTx.direction === CashDirection.OUT && amount > currentBal + 0.01) {
    throw new AppError(
      409,
      'INSUFFICIENT_ACCOUNT_CASH',
      `${account.name} balance (KSh ${currentBal.toLocaleString()}) cannot cover KSh ${amount.toLocaleString()}.`
    );
  }

  const nextBal =
    cashTx.direction === CashDirection.IN
      ? Number((currentBal + amount).toFixed(2))
      : Number((currentBal - amount).toFixed(2));

  await tx.cashAccount.update({
    where: { id: account.id },
    data: { balanceKes: nextBal },
  });

  await tx.financialLedgerEntry.create({
    data: {
      entryType:
        cashTx.direction === CashDirection.IN
          ? LedgerEntryType.PAYMENT_RECEIPT
          : cashTx.category === 'SUPPLIER_PAYMENT'
            ? LedgerEntryType.SUPPLIER_PAYMENT
            : LedgerEntryType.EXPENSE,
      referenceCode: cashTx.referenceCode || cashTx.txCode,
      amountKes: amount,
      branchId: cashTx.branchId ?? undefined,
      note: `${cashTx.txCode}: ${cashTx.description}`,
    },
  });

  if (amount > 0) {
    const accGl = resolveCashGlCode({ cashAccountCode: account.code, cashAccountType: account.accountType });
    await postDoubleEntry(tx, {
      sourceType: cashTx.direction === CashDirection.IN ? 'CASH_TX_IN' : 'CASH_TX_OUT',
      sourceId: cashTx.id,
      referenceCode: cashTx.referenceCode || cashTx.txCode,
      description: `${cashTx.txCode}: ${cashTx.description}`,
      branchId: cashTx.branchId ?? undefined,
      lines:
        cashTx.direction === CashDirection.IN
          ? [
              { accountCode: accGl, debitKes: amount, memo: cashTx.category },
              { accountCode: GL_CODES.RETAIL_SALES, creditKes: amount, memo: cashTx.description },
            ]
          : [
              {
                accountCode:
                  cashTx.category === 'SUPPLIER_PAYMENT'
                    ? GL_CODES.ACCOUNTS_PAYABLE
                    : GL_CODES.OPERATING_EXPENSES,
                debitKes: amount,
                memo: cashTx.description,
              },
              { accountCode: accGl, creditKes: amount, memo: cashTx.category },
            ],
    });
  }

  return { account, nextBal };
}

financeRouter.get(
  '/overview',
  requireRoles(Role.FINANCE, Role.ADMIN, Role.OPS, Role.CASHIER),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const isCashierOnly = actor.role === Role.CASHIER;
      const canViewCompanyCash = actor.role === Role.FINANCE || actor.role === Role.ADMIN;
      const canViewCompanyDebts = actor.role === Role.FINANCE || actor.role === Role.ADMIN;

      const [cashSummary, cashierAccounts, cashTransactions, clientDebts, butcheryDailySales] =
        await Promise.all([
          canViewCompanyCash ? getAccountCashSummary(prisma) : Promise.resolve(null),
          isCashierOnly && typeof prisma.cashAccount?.findMany === 'function'
            ? prisma.cashAccount.findMany({
              where: { active: true },
              orderBy: { accountType: 'asc' },
              select: { id: true, code: true, name: true, accountType: true, active: true },
            })
            : Promise.resolve([]),
          prisma.cashTransaction.findMany({
            where: isCashierOnly
              ? {
                OR: [{ submittedById: actor.sub }, { branchId: actor.branchId }],
              }
              : undefined,
            orderBy: { createdAt: 'desc' },
            take: 150,
          }),
          canViewCompanyDebts
            ? prisma.clientDebt.findMany({ orderBy: [{ status: 'asc' }, { dueDate: 'asc' }] })
            : Promise.resolve([]),
          prisma.butcheryDailySale.findMany({
            where: isCashierOnly
              ? {
                OR: [{ recordedById: actor.sub }, { branchId: actor.branchId }],
              }
              : undefined,
            orderBy: [{ saleDate: 'desc' }, { createdAt: 'desc' }],
            take: 150,
          }),
        ]);

      res.json({
        cashAccounts:
          cashSummary?.accounts ??
          cashierAccounts.map((a) => ({ ...a, balanceKes: 0 })),
        cashSummary,
        cashTransactions,
        clientDebts,
        butcheryDailySales,
      });
    } catch (err) {
      next(err);
    }
  }
);

financeRouter.post(
  '/cash-transactions',
  requireRoles(Role.FINANCE, Role.ADMIN, Role.OPS, Role.CASHIER),
  validateBody(createCashTxSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const input = req.body as z.infer<typeof createCashTxSchema>;
      if (input.direction === 'OUT' && input.postImmediately) {
        throw new AppError(
          409,
          'DIRECTOR_APPROVAL_REQUIRED',
          'Outgoing cash movements cannot post immediately without Director approval. Create a Money Request instead.'
        );
      }
      const canPostDirect = actor.role === Role.FINANCE || actor.role === Role.ADMIN;
      const postImmediately =
        input.direction === 'IN' && canPostDirect && Boolean(input.postImmediately);

      const saved = await prisma.$transaction(async (tx) => {
        const txDate = input.transactionDate
          ? parseNairobiDateBoundary(input.transactionDate, 'noon')
          : new Date();
        await assertPeriodOpen(tx, txDate, 'record a cash or petty cash transaction');

        if (
          input.category.trim().toUpperCase() === 'PETTY_CASH' &&
          (!input.counterparty || input.counterparty.trim().length < 2)
        ) {
          throw new AppError(
            400,
            'PETTY_CASH_PAYEE_REQUIRED',
            'Enter who received or paid this petty cash (payee / payer name is required for petty cash vouchers).'
          );
        }

        const account = await tx.cashAccount.findUnique({ where: { id: input.cashAccountId } });
        if (!account || !account.active) {
          throw new AppError(404, 'CASH_ACCOUNT_NOT_FOUND', 'Select an active cash account.');
        }

        const txCode = await nextCashTxCode(tx);
        const now = new Date();
        const status = postImmediately
          ? DocumentStatus.COMPLETED
          : input.submitNow
            ? DocumentStatus.PENDING
            : DocumentStatus.DRAFT;

        const created = await tx.cashTransaction.create({
          data: {
            txCode,
            direction: input.direction as CashDirection,
            category: input.category.trim(),
            status,
            amountKes: input.amountKes,
            cashAccountId: account.id,
            branchId: input.branchId || actor.branchId,
            counterparty: input.counterparty?.trim() || undefined,
            referenceCode: input.referenceCode?.trim().toUpperCase() || undefined,
            description: input.description.trim(),
            transactionDate: txDate,
            submittedById: actor.sub,
            submittedByName: actor.name,
            submittedByRole: actor.role,
            submittedAt: status === DocumentStatus.DRAFT ? null : now,
            reviewedByName: postImmediately ? actor.name : undefined,
            reviewedAt: postImmediately ? now : undefined,
          },
        });

        if (postImmediately) {
          await applyCashTxSettlement(tx, created);
        } else if (status === DocumentStatus.PENDING) {
          await createRoleNotification(tx, {
            targetRole: Role.FINANCE,
            title: `Cash ${input.direction === 'IN' ? 'Inflow' : 'Outflow'} ${txCode} Pending`,
            message: `${actor.name} (${actor.role}) submitted ${input.direction === 'IN' ? 'Money In' : 'Money Out'} of KSh ${input.amountKes.toLocaleString()} for ${account.name}.`,
            module: 'reports',
            referenceType: 'cash_transaction',
            referenceId: created.id,
          });
        }

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'reports',
          action: postImmediately
            ? 'CASH_TX_POSTED'
            : status === DocumentStatus.PENDING
              ? 'CASH_TX_SUBMITTED'
              : 'CASH_TX_DRAFTED',
          summary: `${txCode} (${input.direction} KSh ${input.amountKes.toLocaleString()} via ${account.code}): ${input.description.trim()}.`,
          oldValue: status === DocumentStatus.DRAFT ? 'New' : status,
          newValue: `${status} (${account.name})`,
        });

        return created;
      });

      res.status(201).json({ cashTransaction: saved });
    } catch (err) {
      next(err);
    }
  }
);

const submitCashTxSchema = z.object({
  amountKes: z.number().positive().optional(),
  cashAccountId: z.string().min(1).optional(),
  description: z.string().min(3).max(300).optional(),
  referenceCode: z.string().max(80).optional(),
  counterparty: z.string().max(120).optional(),
});

financeRouter.patch(
  '/cash-transactions/:id/submit',
  requireRoles(Role.FINANCE, Role.ADMIN, Role.OPS, Role.CASHIER),
  validateBody(submitCashTxSchema),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;
      const patch = req.body as z.infer<typeof submitCashTxSchema>;

      const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.cashTransaction.findUniqueOrThrow({
          where: { id },
          include: { cashAccount: true },
        });
        if (
          actor.role !== Role.ADMIN &&
          actor.role !== Role.FINANCE &&
          existing.submittedById !== actor.sub
        ) {
          throw new AppError(403, 'FORBIDDEN', 'You can only submit your own cash entries.');
        }
        if (
          existing.status !== DocumentStatus.DRAFT &&
          existing.status !== DocumentStatus.REJECTED
        ) {
          throw new AppError(
            409,
            'CASH_TX_INVALID_STATE',
            `Entry ${existing.txCode} is ${existing.status} and cannot be submitted.`
          );
        }

        if (patch.cashAccountId) {
          const acc = await tx.cashAccount.findUnique({ where: { id: patch.cashAccountId } });
          if (!acc || !acc.active) {
            throw new AppError(404, 'CASH_ACCOUNT_NOT_FOUND', 'Select an active cash account.');
          }
        }

        const saved = await tx.cashTransaction.update({
          where: { id },
          data: {
            ...(patch.amountKes !== undefined ? { amountKes: patch.amountKes } : {}),
            ...(patch.cashAccountId !== undefined ? { cashAccountId: patch.cashAccountId } : {}),
            ...(patch.description !== undefined ? { description: patch.description.trim() } : {}),
            ...(patch.referenceCode !== undefined
              ? { referenceCode: patch.referenceCode.trim().toUpperCase() || null }
              : {}),
            ...(patch.counterparty !== undefined
              ? { counterparty: patch.counterparty.trim() || null }
              : {}),
            status: DocumentStatus.PENDING,
            rejectionReason: null,
            submittedAt: new Date(),
          },
        });

        await createRoleNotification(tx, {
          targetRole: Role.FINANCE,
          title: `Cash Entry ${saved.txCode} Resubmitted`,
          message: `${actor.name} submitted ${saved.direction === 'IN' ? 'Money In' : 'Money Out'} (KSh ${Number(saved.amountKes).toLocaleString()}) to Finance & Accounts.`,
          module: 'reports',
          referenceType: 'cash_transaction',
          referenceId: saved.id,
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'reports',
          action: 'CASH_TX_SUBMITTED',
          summary: `Submitted ${saved.txCode} (KSh ${Number(saved.amountKes).toLocaleString()}) for Finance approval.`,
          oldValue: existing.status,
          newValue: DocumentStatus.PENDING,
        });

        return saved;
      });

      res.json({ cashTransaction: updated });
    } catch (err) {
      next(err);
    }
  }
);

financeRouter.post(
  '/cash-transactions/:id/decision',
  requireRoles(Role.FINANCE, Role.ADMIN, Role.OPS),
  validateBody(decisionSchema),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;
      const { decision, rejectionReason } = req.body as z.infer<typeof decisionSchema>;

      if (
        (decision === 'REJECTED' || decision === 'SENT_BACK') &&
        (!rejectionReason || rejectionReason.trim().length < 3)
      ) {
        throw new AppError(
          400,
          'REJECTION_REASON_REQUIRED',
          'Please write a clear reason so the sender knows what to fix.'
        );
      }

      const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.cashTransaction.findUniqueOrThrow({
          where: { id },
          include: { cashAccount: true },
        });
        if (existing.status !== DocumentStatus.PENDING) {
          throw new AppError(
            409,
            'CASH_TX_ALREADY_DECIDED',
            `${existing.txCode} was already handled (${existing.status}).`
          );
        }
        if (decision === 'APPROVED' && existing.submittedById === actor.sub) {
          throw new AppError(
            403,
            'SELF_APPROVAL_FORBIDDEN',
            'You cannot approve your own money in/out transaction; another approver must review it.'
          );
        }
        if (existing.direction === CashDirection.OUT && decision === 'APPROVED') {
          if (actor.role !== Role.ADMIN) {
            throw new AppError(
              403,
              'DIRECTOR_APPROVAL_REQUIRED',
              'Only the Director (ADMIN) may approve outgoing cash movements, after which Finance executes payout via Money Requests.'
            );
          }
          // Outgoing cash movements approved here still do NOT deduct balances directly; enforce 3-stage Money Request flow.
          const nextStatus = DocumentStatus.APPROVED;
          const savedOut = await tx.cashTransaction.update({
            where: { id },
            data: {
              status: nextStatus,
              reviewedByName: actor.name,
              reviewedAt: new Date(),
              rejectionReason: null,
            },
          });
          await writeAuditLog(tx, {
            actorId: actor.sub,
            actorRole: actor.role,
            actorName: actor.name,
            module: 'reports',
            action: 'CASH_TX_DIRECTOR_APPROVED',
            summary: `Director ${actor.name} approved outgoing cash entry ${savedOut.txCode} (KSh ${Number(savedOut.amountKes).toLocaleString()}). Balance unchanged until Finance executes.`,
            oldValue: DocumentStatus.PENDING,
            newValue: DocumentStatus.APPROVED,
          });
          return savedOut;
        }

        const nextStatus =
          decision === 'APPROVED'
            ? DocumentStatus.COMPLETED
            : decision === 'SENT_BACK'
              ? DocumentStatus.DRAFT
              : DocumentStatus.REJECTED;
        const saved = await tx.cashTransaction.update({
          where: { id },
          data: {
            status: nextStatus,
            reviewedByName: actor.name,
            reviewedAt: new Date(),
            rejectionReason: decision === 'APPROVED' ? null : rejectionReason!.trim(),
          },
        });

        if (decision === 'APPROVED') {
          await applyCashTxSettlement(tx, saved);
        }

        const backupTag = actor.role !== Role.FINANCE ? ' [Backup Approver]' : '';
        await createRoleNotification(tx, {
          targetRole: existing.submittedByRole,
          title:
            decision === 'APPROVED'
              ? `Money Entry ${saved.txCode} Approved`
              : decision === 'SENT_BACK'
                ? `Fix & Send Again: ${saved.txCode}`
                : `Money Entry ${saved.txCode} Not Approved`,
          message:
            decision === 'APPROVED'
              ? `${actor.name}${backupTag} approved KSh ${Number(saved.amountKes).toLocaleString()} (${saved.direction === 'IN' ? 'Money In' : 'Money Out'}) in ${existing.cashAccount.name}. All done.`
              : decision === 'SENT_BACK'
                ? `${actor.name}${backupTag} sent back ${saved.txCode} to fix: "${rejectionReason!.trim()}". Fix the amount or note and send again.`
                : `${actor.name}${backupTag} did not approve ${saved.txCode}: "${rejectionReason!.trim()}".`,
          module: existing.submittedByRole === Role.CASHIER ? 'payments' : 'reports',
          referenceType: 'cash_transaction',
          referenceId: saved.id,
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'reports',
          action:
            decision === 'APPROVED'
              ? 'CASH_TX_APPROVED'
              : decision === 'SENT_BACK'
                ? 'CASH_TX_SENT_BACK'
                : 'CASH_TX_REJECTED',
          summary: `${saved.txCode} (${saved.direction} KSh ${Number(saved.amountKes).toLocaleString()}) ${decision.toLowerCase()} by ${actor.name}${backupTag}${rejectionReason ? `: ${rejectionReason.trim()}` : ''}.`,
          oldValue: DocumentStatus.PENDING,
          newValue: nextStatus,
        });

        return saved;
      });

      res.json({ cashTransaction: updated });
    } catch (err) {
      next(err);
    }
  }
);

financeRouter.post(
  '/customers/:id/debts',
  requireRoles(Role.FINANCE, Role.ADMIN),
  validateBody(createClientDebtSchema),
  async (req, res, next) => {
    try {
      const customerId = String(req.params.id);
      const actor = req.user!;
      const input = req.body as z.infer<typeof createClientDebtSchema>;

      const result = await prisma.$transaction(async (tx) => {
        const customer = await tx.customer.findUniqueOrThrow({ where: { id: customerId } });
        const debtCode = await nextClientDebtCode(tx);
        const dueDateObj = new Date(input.dueDate);
        const diffDays = Math.max(
          0,
          Math.floor((Date.now() - dueDateObj.getTime()) / (24 * 60 * 60 * 1000))
        );
        const oldBal = Number(customer.currentBalanceKes);
        const newBal = Number((oldBal + input.amountKes).toFixed(2));

        const debt = await tx.clientDebt.create({
          data: {
            debtCode,
            customerId: customer.id,
            branchId: input.branchId,
            referenceCode: input.referenceCode.trim().toUpperCase(),
            description: input.description.trim(),
            amountKes: input.amountKes,
            paidKes: 0,
            dueDate: dueDateObj,
            status: DocumentStatus.PENDING,
            recordedById: actor.sub,
            recordedByName: actor.name,
          },
        });

        await tx.customer.update({
          where: { id: customer.id },
          data: {
            currentBalanceKes: newBal,
            overdueDays: Math.max(customer.overdueDays, diffDays),
          },
        });

        await tx.financialLedgerEntry.create({
          data: {
            entryType: LedgerEntryType.INVOICE_CHARGE,
            referenceCode: debtCode,
            amountKes: input.amountKes,
            customerId: customer.id,
            branchId: input.branchId,
            note: `${debtCode}: ${input.description.trim()} (${input.referenceCode})`,
          },
        });

        await postDoubleEntry(tx, {
          sourceType: 'CLIENT_DEBT',
          sourceId: debt.id,
          referenceCode: debtCode,
          description: `Client debt ${debtCode} (${customer.name}): ${input.description.trim()}`,
          customerId: customer.id,
          branchId: input.branchId,
          createdById: actor.sub,
          createdByName: actor.name,
          lines: [
            { accountCode: GL_CODES.ACCOUNTS_RECEIVABLE, debitKes: input.amountKes },
            { accountCode: GL_CODES.WHOLESALE_SALES, creditKes: input.amountKes },
          ],
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'customers',
          action: 'CLIENT_DEBT_RECORDED',
          summary: `Recorded ${debtCode} (KSh ${input.amountKes.toLocaleString()}, Ref ${debt.referenceCode}) against ${customer.name}.`,
          oldValue: `Balance KSh ${oldBal.toLocaleString()}`,
          newValue: `Balance KSh ${newBal.toLocaleString()}`,
        });

        await createRoleNotification(tx, {
          targetRole: Role.OPS,
          severity: NotificationSeverity.WARNING,
          category: NotificationCategory.FINANCE,
          actorId: actor.sub,
          actorName: actor.name,
          actionLabel: 'View Debt',
          title: `Client Debt Recorded: ${customer.name}`,
          message: `${actor.name} logged ${debtCode} for KSh ${input.amountKes.toLocaleString()} (${input.description.trim()}).`,
          module: 'customers',
          referenceType: 'client_debt',
          referenceId: customer.id,
        });

        return { debt, newBalanceKes: newBal };
      });

      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  }
);

financeRouter.post(
  '/customers/:id/debts/:debtId/settle',
  requireRoles(Role.FINANCE, Role.ADMIN),
  validateBody(settleDebtSchema),
  async (req, res, next) => {
    try {
      const customerId = String(req.params.id);
      const debtId = String(req.params.debtId);
      const actor = req.user!;
      const input = req.body as z.infer<typeof settleDebtSchema>;

      const result = await prisma.$transaction(async (tx) => {
        await assertPeriodOpen(tx, new Date(), 'settle a client debt');
        await lockRowForUpdate(tx, 'ClientDebt', debtId);
        await lockRowForUpdate(tx, 'Customer', customerId);
        if (input.cashAccountId) {
          await lockRowForUpdate(tx, 'CashAccount', input.cashAccountId);
        }
        const debt = await tx.clientDebt.findUniqueOrThrow({ where: { id: debtId } });
        if (debt.customerId !== customerId) {
          throw new AppError(400, 'DEBT_CUSTOMER_MISMATCH', 'Debt does not belong to customer.');
        }
        const remaining = Number(debt.amountKes) - Number(debt.paidKes);
        if (debt.status === DocumentStatus.COMPLETED || remaining <= 0) {
          throw new AppError(409, 'DEBT_ALREADY_SETTLED', `${debt.debtCode} is already paid.`);
        }
        if (input.amountKes > remaining + 0.01) {
          throw new AppError(
            409,
            'OVERPAYMENT_ON_DEBT',
            `Amount KSh ${input.amountKes.toLocaleString()} exceeds remaining debt KSh ${remaining.toLocaleString()}.`
          );
        }

        const methodEnum = input.method as PaymentMode;
        const normalizedRef = input.referenceCode.trim().toUpperCase();
        const existingRef = await tx.paymentRecord.findFirst({
          where: { method: methodEnum, referenceCode: normalizedRef },
        });
        if (existingRef) {
          throw new AppError(
            409,
            'DUPLICATE_PAYMENT_REFERENCE',
            `Reference ${normalizedRef} was already used on ${existingRef.receiptNumber}.`
          );
        }

        const customer = await tx.customer.findUniqueOrThrow({ where: { id: customerId } });
        const receiptNumber = await nextReceiptNumber(tx);
        const nextPaid = Number((Number(debt.paidKes) + input.amountKes).toFixed(2));
        const isFullySettled = nextPaid >= Number(debt.amountKes) - 0.01;
        const oldBal = Number(customer.currentBalanceKes);
        const newBal = Number((oldBal - input.amountKes).toFixed(2));

        const updatedDebt = await tx.clientDebt.update({
          where: { id: debt.id },
          data: {
            paidKes: nextPaid,
            status: isFullySettled ? DocumentStatus.COMPLETED : DocumentStatus.PENDING,
          },
        });

        await tx.customer.update({
          where: { id: customer.id },
          data: {
            currentBalanceKes: newBal,
            overdueDays: newBal <= 0 ? 0 : customer.overdueDays,
          },
        });

        const payment = await tx.paymentRecord.create({
          data: {
            receiptNumber,
            customerId: customer.id,
            amountKes: input.amountKes,
            method: methodEnum,
            referenceCode: normalizedRef,
            paymentType: 'account_settlement',
            recordedById: actor.sub,
            note: input.note?.trim() || `Settling ${debt.debtCode} (${debt.referenceCode})`,
          },
        });

        await tx.financialLedgerEntry.create({
          data: {
            entryType: LedgerEntryType.PAYMENT_RECEIPT,
            referenceCode: receiptNumber,
            amountKes: input.amountKes,
            customerId: customer.id,
            branchId: customer.branchId,
            note: `${debt.debtCode} settlement via ${input.method} (${normalizedRef})`,
          },
        });

        await postDoubleEntry(tx, {
          sourceType: 'DEBT_SETTLEMENT',
          sourceId: `${debt.id}:${receiptNumber}`,
          referenceCode: receiptNumber,
          description: `${debt.debtCode} settlement from ${customer.name} via ${input.method}`,
          customerId: customer.id,
          branchId: customer.branchId,
          createdById: actor.sub,
          createdByName: actor.name,
          lines: [
            {
              accountCode: resolveCashGlCode({ paymentMethod: input.method }),
              debitKes: input.amountKes,
              memo: `${input.method} (${normalizedRef})`,
            },
            {
              accountCode: GL_CODES.ACCOUNTS_RECEIVABLE,
              creditKes: input.amountKes,
              memo: `Settled ${debt.debtCode}`,
            },
          ],
        });

        if (input.cashAccountId) {
          const account = await tx.cashAccount.findUnique({ where: { id: input.cashAccountId } });
          if (account && account.active) {
            await tx.cashAccount.update({
              where: { id: account.id },
              data: { balanceKes: Number((Number(account.balanceKes) + input.amountKes).toFixed(2)) },
            });
          }
        }

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'customers',
          action: 'CLIENT_DEBT_SETTLED',
          summary: `Recorded ${receiptNumber} (KSh ${input.amountKes.toLocaleString()}) toward ${debt.debtCode} for ${customer.name}.`,
          oldValue: `Unpaid KSh ${remaining.toLocaleString()}`,
          newValue: isFullySettled
            ? 'Completed'
            : `Remaining KSh ${(Number(debt.amountKes) - nextPaid).toLocaleString()}`,
        });

        await createRoleNotification(tx, {
          targetRole: Role.ADMIN,
          severity: NotificationSeverity.SUCCESS,
          category: NotificationCategory.FINANCE,
          actorId: actor.sub,
          actorName: actor.name,
          actionLabel: 'View Debt',
          title: `Client Debt ${isFullySettled ? 'Cleared' : 'Part-Paid'}: ${customer.name}`,
          message: `${actor.name} collected KSh ${input.amountKes.toLocaleString()} (${input.method} ${normalizedRef}) on ${debt.debtCode}.`,
          module: 'customers',
          referenceType: 'client_debt',
          referenceId: customer.id,
        });

        return { debt: updatedDebt, payment };
      });

      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  }
);

financeRouter.get(
  '/customers/:id/statement',
  requireRoles(Role.FINANCE, Role.ADMIN, Role.CASHIER, Role.CLIENT),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const customerId = String(req.params.id);
      if (actor.role === Role.CLIENT && actor.customerId !== customerId) {
        throw new AppError(403, 'FORBIDDEN', 'Clients can only view their own account statement.');
      }
      const fromStr = typeof req.query.from === 'string' ? req.query.from : undefined;
      const toStr = typeof req.query.to === 'string' ? req.query.to : undefined;
      const fromDate = fromStr ? parseNairobiDateBoundary(fromStr, 'start') : null;
      const toDate = toStr ? parseNairobiDateBoundary(toStr, 'end') : null;

      const customer = await prisma.customer.findUniqueOrThrow({
        where: { id: customerId },
        include: { branch: { select: { name: true } } },
      });

      const [orders, invoices, creditNotes, clientDebts, payments] = await Promise.all([
        prisma.order.findMany({
          where: { customerId, status: { not: OrderStatus.CANCELLED } },
          include: {
            items: { include: { product: { select: { sku: true, name: true, unit: true } } } },
          },
          orderBy: { createdAt: 'asc' },
        }),
        typeof prisma.invoice?.findMany === 'function'
          ? prisma.invoice.findMany({
              where: { customerId },
              include: { lines: true, creditNotes: true, allocations: true },
              orderBy: { issueDate: 'asc' },
            })
          : Promise.resolve([]),
        typeof prisma.creditNote?.findMany === 'function'
          ? prisma.creditNote.findMany({
              where: { customerId },
              include: { invoice: { select: { invoiceNumber: true } } },
              orderBy: { issuedAt: 'asc' },
            })
          : Promise.resolve([]),
        prisma.clientDebt.findMany({
          where: { customerId },
          orderBy: { createdAt: 'asc' },
        }),
        prisma.paymentRecord.findMany({
          where: { customerId },
          include:
            typeof prisma.paymentAllocation?.findMany === 'function'
              ? {
                  allocations: {
                    include: { invoice: { select: { invoiceNumber: true } } },
                  },
                }
              : undefined,
          orderBy: { recordedAt: 'asc' },
        }),
      ]);

      const now = new Date();
      const todayKey = getNairobiDateKey(now);
      const todayMidnightMs = new Date(`${todayKey}T00:00:00.000+03:00`).getTime();

      const activeInvoiceByOrder = new Map<string, number>();
      for (const inv of invoices) {
        if (inv.status !== 'CANCELLED') {
          activeInvoiceByOrder.set(
            inv.orderId,
            Number(((activeInvoiceByOrder.get(inv.orderId) ?? 0) + Number(inv.totalKes)).toFixed(2))
          );
        }
      }

      const formattedInvoices = invoices.map((inv) => {
        const total = Number(inv.totalKes);
        const paid = Number(inv.paidKes);
        const credited = Number(inv.creditedKes);
        const remaining =
          inv.status === 'CANCELLED'
            ? 0
            : Math.max(0, Number((total - paid - credited).toFixed(2)));
        const dueDaysDiff = Math.ceil((new Date(inv.dueDate).getTime() - todayMidnightMs) / 86_400_000);
        const isSettled = remaining <= 0.009 || inv.status === 'CANCELLED';
        const isOverdue = !isSettled && dueDaysDiff < 0;
        const isDueSoon = !isSettled && !isOverdue && dueDaysDiff <= 7;
        return {
          ...inv,
          totalKes: total,
          paidKes: paid,
          creditedKes: credited,
          remainingBalanceKes: remaining,
          isOverdue,
          daysOverdue: isOverdue ? Math.abs(dueDaysDiff) : 0,
          isDueSoon,
          daysUntilDue: !isSettled && dueDaysDiff >= 0 ? dueDaysDiff : 0,
        };
      });

      const uninvoicedOrders = orders.filter((o) => {
        const billed = activeInvoiceByOrder.get(o.id) ?? 0;
        return billed <= 0.009;
      });

      type RawLine = {
        id: string;
        date: string;
        dueDate?: string | null;
        type: 'INVOICE' | 'ORDER' | 'CREDIT_NOTE' | 'DEBT' | 'PAYMENT';
        reference: string;
        description: string;
        debitKes: number;
        creditKes: number;
        status: string;
        sortMs: number;
      };

      const allLines: RawLine[] = [
        ...formattedInvoices
          .filter((inv) => inv.status !== 'CANCELLED')
          .map((inv) => ({
            id: `inv-${inv.id}`,
            date: inv.issueDate.toISOString(),
            dueDate: inv.dueDate.toISOString(),
            type: 'INVOICE' as const,
            reference: inv.invoiceNumber,
            description: `${inv.isSupplementary ? 'Supplementary Invoice' : 'Invoice'} (${inv.paymentTermsDays}d terms) · Due ${getNairobiDateKey(inv.dueDate)} · Open KSh ${inv.remainingBalanceKes.toLocaleString()}`,
            debitKes: inv.totalKes,
            creditKes: 0,
            status: inv.isOverdue ? 'OVERDUE' : inv.isDueSoon ? 'DUE_SOON' : inv.status,
            sortMs: inv.issueDate.getTime(),
          })),
        ...uninvoicedOrders.map((o) => ({
          id: `ord-${o.id}`,
          date: o.createdAt.toISOString(),
          dueDate: o.deliveryDate.toISOString(),
          type: (invoices.length > 0 ? 'ORDER' : 'INVOICE') as 'ORDER' | 'INVOICE',
          reference: o.orderNumber,
          description: `Meat order (${o.paymentMode}) · Delivery ${getNairobiDateKey(o.deliveryDate)}${invoices.length > 0 ? ' (Awaiting Invoice)' : ''}`,
          debitKes: Number(o.totalKes),
          creditKes: 0,
          status: o.status,
          sortMs: o.createdAt.getTime(),
        })),
        ...creditNotes.map((cn) => ({
          id: `cn-${cn.id}`,
          date: cn.issuedAt.toISOString(),
          dueDate: null,
          type: 'CREDIT_NOTE' as const,
          reference: cn.creditNoteNumber,
          description: `Credit Note on ${cn.invoice.invoiceNumber}: ${cn.reason}`,
          debitKes: 0,
          creditKes: Number(cn.totalKes),
          status: 'COMPLETED',
          sortMs: cn.issuedAt.getTime(),
        })),
        ...clientDebts.map((d) => ({
          id: `dbt-${d.id}`,
          date: d.createdAt.toISOString(),
          dueDate: d.dueDate.toISOString(),
          type: 'DEBT' as const,
          reference: d.debtCode,
          description: `${d.description} (Ref ${d.referenceCode} · Due ${getNairobiDateKey(d.dueDate)})`,
          debitKes: Number(d.amountKes),
          creditKes: 0,
          status: d.status,
          sortMs: d.createdAt.getTime(),
        })),
        ...payments.map((p) => {
          const pAllocs = (
            p as unknown as {
              allocations?: Array<{ invoice: { invoiceNumber: string }; amountKes: unknown }>;
            }
          ).allocations;
          const allocText =
            Array.isArray(pAllocs) && pAllocs.length > 0
              ? ` -> ${pAllocs
                  .map((a) => `${a.invoice.invoiceNumber} (KSh ${Number(a.amountKes).toLocaleString()})`)
                  .join(', ')}`
              : '';
          return {
            id: `pay-${p.id}`,
            date: p.recordedAt.toISOString(),
            dueDate: null,
            type: 'PAYMENT' as const,
            reference: p.receiptNumber,
            description: `${p.method} (${p.referenceCode})${allocText}${p.note ? ` · ${p.note}` : ''}`,
            debitKes: 0,
            creditKes: Number(p.amountKes),
            status: 'COMPLETED',
            sortMs: p.recordedAt.getTime(),
          };
        }),
      ].sort((a, b) => a.sortMs - b.sortMs);

      let running = 0;
      const lines = allLines
        .filter((line) => {
          if (fromDate && line.sortMs < fromDate.getTime()) {
            running += line.debitKes - line.creditKes;
            return false;
          }
          if (toDate && line.sortMs > toDate.getTime()) return false;
          return true;
        })
        .map((line) => {
          running = Number((running + line.debitKes - line.creditKes).toFixed(2));
          return {
            ...line,
            runningBalanceKes: running,
          };
        });

      const currentBal = Number(customer.currentBalanceKes);
      const dueSoonInvoicesKes = Number(
        formattedInvoices
          .filter((i) => i.isDueSoon)
          .reduce((s, i) => s + i.remainingBalanceKes, 0)
          .toFixed(2)
      );
      const overdueInvoicesKes = Number(
        formattedInvoices
          .filter((i) => i.isOverdue)
          .reduce((s, i) => s + i.remainingBalanceKes, 0)
          .toFixed(2)
      );
      const notDueYetKes = Number(
        formattedInvoices
          .filter((i) => !i.isOverdue && !i.isDueSoon && i.remainingBalanceKes > 0)
          .reduce((s, i) => s + i.remainingBalanceKes, 0)
          .toFixed(2)
      );
      const aging = formattedInvoices.length > 0
        ? {
            currentKes: notDueYetKes + dueSoonInvoicesKes,
            dueSoonKes: dueSoonInvoicesKes,
            overdueKes: overdueInvoicesKes,
            days1to30Kes: Number(
              formattedInvoices
                .filter((i) => i.isOverdue && i.daysOverdue >= 1 && i.daysOverdue <= 30)
                .reduce((s, i) => s + i.remainingBalanceKes, 0)
                .toFixed(2)
            ),
            days31to60Kes: Number(
              formattedInvoices
                .filter((i) => i.isOverdue && i.daysOverdue >= 31 && i.daysOverdue <= 60)
                .reduce((s, i) => s + i.remainingBalanceKes, 0)
                .toFixed(2)
            ),
            over60Kes: Number(
              formattedInvoices
                .filter((i) => i.isOverdue && i.daysOverdue > 60)
                .reduce((s, i) => s + i.remainingBalanceKes, 0)
                .toFixed(2)
            ),
          }
        : {
            currentKes: customer.overdueDays <= 0 ? Math.max(0, currentBal) : 0,
            dueSoonKes: 0,
            overdueKes: customer.overdueDays > 0 ? Math.max(0, currentBal) : 0,
            days1to30Kes:
              customer.overdueDays >= 1 && customer.overdueDays <= 30 ? Math.max(0, currentBal) : 0,
            days31to60Kes:
              customer.overdueDays >= 31 && customer.overdueDays <= 60 ? Math.max(0, currentBal) : 0,
            over60Kes: customer.overdueDays > 60 ? Math.max(0, currentBal) : 0,
          };

      res.json({
        customerId: customer.id,
        customer: {
          ...customer,
          creditLimitKes: Number(customer.creditLimitKes),
          currentBalanceKes: currentBal,
        },
        orders: orders.map((o) => ({
          ...o,
          totalKes: Number(o.totalKes),
          invoicedKes: activeInvoiceByOrder.get(o.id) ?? 0,
          uninvoicedKes: Math.max(0, Number((Number(o.totalKes) - (activeInvoiceByOrder.get(o.id) ?? 0)).toFixed(2))),
        })),
        invoices: formattedInvoices,
        creditNotes,
        payments,
        statementLines: lines,
        totalDebitsKes: Number(lines.reduce((s, l) => s + l.debitKes, 0).toFixed(2)),
        totalCreditsKes: Number(lines.reduce((s, l) => s + l.creditKes, 0).toFixed(2)),
        closingBalanceKes: currentBal,
        dueSoonKes: dueSoonInvoicesKes,
        overdueKes: overdueInvoicesKes,
        aging,
        openDebts: clientDebts.filter((d) => d.status !== DocumentStatus.COMPLETED),
      });
    } catch (err) {
      next(err);
    }
  }
);

financeRouter.post(
  '/customers/:id/reminder',
  requireRoles(Role.FINANCE, Role.ADMIN),
  validateBody(reminderSchema),
  async (req, res, next) => {
    try {
      const customerId = String(req.params.id);
      const actor = req.user!;
      const { channel, note } = req.body as z.infer<typeof reminderSchema>;

      const customer = await prisma.$transaction(async (tx) => {
        const c = await tx.customer.findUniqueOrThrow({ where: { id: customerId } });
        const now = new Date();

        await tx.clientDebt.updateMany({
          where: { customerId: c.id, status: { not: DocumentStatus.COMPLETED } },
          data: {
            lastReminderAt: now,
            lastReminderChannel: channel,
            lastReminderByName: actor.name,
          },
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'customers',
          action: 'PAYMENT_REMINDER_SENT',
          summary: `Issued ${channel} payment reminder to ${c.name} for balance KSh ${Number(c.currentBalanceKes).toLocaleString()}${note ? ` (${note.trim()})` : ''}.`,
          oldValue: `${c.overdueDays}d overdue`,
          newValue: `${channel} Reminder Logged`,
        });

        return c;
      });

      res.json({ ok: true, customerId: customer.id, channel });
    } catch (err) {
      next(err);
    }
  }
);

financeRouter.get(
  '/cash-flow',
  requireRoles(Role.FINANCE, Role.ADMIN),
  async (req, res, next) => {
    try {
      const fromStr = typeof req.query.from === 'string' ? req.query.from : undefined;
      const toStr = typeof req.query.to === 'string' ? req.query.to : undefined;
      const fromDate = fromStr ? parseNairobiDateBoundary(fromStr, 'start') : undefined;
      const toDate = toStr ? parseNairobiDateBoundary(toStr, 'end') : undefined;

      const dateFilter = (field: string) =>
        fromDate || toDate
          ? {
            [field]: {
              ...(fromDate ? { gte: fromDate } : {}),
              ...(toDate ? { lte: toDate } : {}),
            },
          }
          : {};

      const [accounts, payments, cashTxs, paidInvoices, expenses, dailySales] = await Promise.all([
        prisma.cashAccount.findMany({ where: { active: true }, orderBy: { accountType: 'asc' } }),
        prisma.paymentRecord.findMany({
          where: dateFilter('recordedAt'),
          include: { customer: { select: { name: true } } },
          orderBy: { recordedAt: 'desc' },
        }),
        prisma.cashTransaction.findMany({
          where: { status: DocumentStatus.COMPLETED, ...dateFilter('createdAt') },
          include: { cashAccount: { select: { code: true, name: true } } },
          orderBy: { createdAt: 'desc' },
        }),
        prisma.supplierInvoice.findMany({
          where: {
            status: DocumentStatus.COMPLETED,
            paidAt: { not: null },
            ...dateFilter('paidAt'),
          },
          include: { supplier: { select: { name: true } } },
          orderBy: { paidAt: 'desc' },
        }),
        prisma.expenseRecord.findMany({
          where: dateFilter('expenseDate'),
          orderBy: { expenseDate: 'desc' },
        }),
        prisma.butcheryDailySale.findMany({
          where: { status: DocumentStatus.COMPLETED, ...dateFilter('saleDate') },
          include: { branch: { select: { name: true } } },
          orderBy: { saleDate: 'desc' },
        }),
      ]);

      const customerReceiptsKes = payments
        .filter((p) => p.paymentType === 'account_settlement')
        .reduce((s, p) => s + Number(p.amountKes), 0);
      const posQuickSalesKes = payments
        .filter((p) => p.paymentType === 'quick_sale')
        .reduce((s, p) => s + Number(p.amountKes), 0);
      const dailySalesCollectionsKes = dailySales.reduce(
        (s, d) => s + Number(d.cashKes) + Number(d.mpesaKes) + Number(d.bankKes),
        0
      );
      const otherCashInflowsKes = cashTxs
        .filter((c) => c.direction === CashDirection.IN && c.category !== 'BUTCHERY_SALE_REMITTANCE')
        .reduce((s, c) => s + Number(c.amountKes), 0);

      const supplierInvoicesPaidKes = paidInvoices.reduce((s, i) => s + Number(i.amountKes), 0);
      const operatingExpensesKes = expenses.reduce((s, e) => s + Number(e.amountKes), 0);
      const otherCashOutflowsKes = cashTxs
        .filter((c) => c.direction === CashDirection.OUT && c.category !== 'SUPPLIER_PAYMENT')
        .reduce((s, c) => s + Number(c.amountKes), 0);

      const totalInflowsKes = Math.round(
        customerReceiptsKes + posQuickSalesKes + dailySalesCollectionsKes + otherCashInflowsKes
      );
      const totalOutflowsKes = Math.round(
        supplierInvoicesPaidKes + operatingExpensesKes + otherCashOutflowsKes
      );
      const netCashFlowKes = totalInflowsKes - totalOutflowsKes;

      const entries = [
        ...payments.map((p) => ({
          id: `pay-${p.id}`,
          date: p.recordedAt.toISOString(),
          direction: 'IN' as const,
          category: p.paymentType === 'quick_sale' ? 'Quick Counter Sale' : 'Client Settlement',
          reference: p.receiptNumber,
          description: `${p.customer.name} Â· ${p.method} (${p.referenceCode})`,
          amountKes: Number(p.amountKes),
        })),
        ...dailySales
          .filter((d) => Number(d.cashKes) + Number(d.mpesaKes) + Number(d.bankKes) > 0)
          .map((d) => ({
            id: `dsl-${d.id}`,
            date: d.saleDate.toISOString(),
            direction: 'IN' as const,
            category: 'Butchery Daily Sale',
            reference: d.saleCode,
            description: `${d.branch.name} daily counter collections`,
            amountKes: Number(d.cashKes) + Number(d.mpesaKes) + Number(d.bankKes),
          })),
        ...cashTxs
          .filter(
            (c) =>
              c.category !== 'SUPPLIER_PAYMENT' && c.category !== 'BUTCHERY_SALE_REMITTANCE'
          )
          .map((c) => ({
            id: `csh-${c.id}`,
            date: c.createdAt.toISOString(),
            direction: c.direction,
            category: c.category,
            reference: c.txCode,
            description: `${c.description} (${c.cashAccount.code})`,
            amountKes: Number(c.amountKes),
          })),
        ...paidInvoices.map((inv) => ({
          id: `sinv-${inv.id}`,
          date: (inv.paidAt ?? inv.createdAt).toISOString(),
          direction: 'OUT' as const,
          category: 'Supplier Payment',
          reference: inv.voucherNumber,
          description: `${inv.supplier.name} Â· ${inv.supplierInvoiceRef}`,
          amountKes: Number(inv.amountKes),
        })),
        ...expenses.map((exp) => ({
          id: `exp-${exp.id}`,
          date: exp.expenseDate.toISOString(),
          direction: 'OUT' as const,
          category: exp.category,
          reference: exp.code,
          description: exp.description,
          amountKes: Number(exp.amountKes),
        })),
      ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

      res.json({
        fromDate: fromStr ?? null,
        toDate: toStr ?? null,
        accounts: accounts.map((a) => ({ ...a, balanceKes: Number(a.balanceKes) })),
        totalCashKes: accounts.reduce((s, a) => s + Number(a.balanceKes), 0),
        totalInflowsKes,
        totalOutflowsKes,
        netCashFlowKes,
        breakdown: {
          customerReceiptsKes: Math.round(customerReceiptsKes),
          posQuickSalesKes: Math.round(posQuickSalesKes),
          dailySalesCollectionsKes: Math.round(dailySalesCollectionsKes),
          otherCashInflowsKes: Math.round(otherCashInflowsKes),
          supplierInvoicesPaidKes: Math.round(supplierInvoicesPaidKes),
          operatingExpensesKes: Math.round(operatingExpensesKes),
          otherCashOutflowsKes: Math.round(otherCashOutflowsKes),
        },
        entries: entries.slice(0, 120),
      });
    } catch (err) {
      next(err);
    }
  }
);

financeRouter.post(
  '/butchery-sales',
  requireRoles(Role.FINANCE, Role.ADMIN, Role.CASHIER),
  validateBody(createButcherySaleSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const input = req.body as z.infer<typeof createButcherySaleSchema>;
      const totalSalesKes = Number(
        (input.cashKes + input.mpesaKes + input.bankKes + input.creditKes).toFixed(2)
      );
      if (totalSalesKes <= 0) {
        throw new AppError(400, 'EMPTY_DAILY_SALE', 'Daily sales total must exceed KSh 0.');
      }

      const canPostDirect = actor.role === Role.FINANCE || actor.role === Role.ADMIN;
      const postImmediately =
        canPostDirect && !input.saveAsDraft && (input.postImmediately ?? true);

      const status = input.saveAsDraft
        ? DocumentStatus.DRAFT
        : postImmediately
          ? DocumentStatus.COMPLETED
          : DocumentStatus.PENDING;

      const created = await prisma.$transaction(async (tx) => {
        const branch = await tx.branch.findUniqueOrThrow({
          where: { id: input.branchId },
          include: { butcheryConfig: { select: { retailStatus: true } } },
        });
        if (
          branch.isCentralPlant ||
          (branch.butcheryConfig && branch.butcheryConfig.retailStatus !== 'ACTIVE')
        ) {
          throw new AppError(
            400,
            'BRANCH_NOT_ACTIVE',
            `${branch.name} is not an active retail butchery. Record butchery sales under Gilgil Main Butchery.`
          );
        }
        const saleCode = await nextButcherySaleCode(tx);
        const now = new Date();

        const sale = await tx.butcheryDailySale.create({
          data: {
            saleCode,
            saleDate: new Date(input.saleDate),
            branchId: branch.id,
            status,
            cashKes: input.cashKes,
            mpesaKes: input.mpesaKes,
            bankKes: input.bankKes,
            creditKes: input.creditKes,
            totalSalesKes,
            estimatedCogsKes: input.estimatedCogsKes,
            totalKgSold: input.totalKgSold,
            receiptsCount: input.receiptsCount,
            cashAccountId: input.cashAccountId || undefined,
            notes: input.notes?.trim() || undefined,
            recordedById: actor.sub,
            recordedByName: actor.name,
            recordedByRole: actor.role,
            submittedAt: status === DocumentStatus.DRAFT ? null : now,
            reviewedByName: postImmediately ? actor.name : undefined,
            reviewedAt: postImmediately ? now : undefined,
          },
        });

        const cashCollections = Number((input.cashKes + input.mpesaKes + input.bankKes).toFixed(2));
        if (postImmediately && input.cashAccountId && cashCollections > 0) {
          const txCode = await nextCashTxCode(tx);
          const cashEntry = await tx.cashTransaction.create({
            data: {
              txCode,
              direction: CashDirection.IN,
              category: 'BUTCHERY_SALE_REMITTANCE',
              status: DocumentStatus.COMPLETED,
              amountKes: cashCollections,
              cashAccountId: input.cashAccountId,
              branchId: branch.id,
              referenceCode: saleCode,
              description: `${branch.name} daily sales (${input.saleDate})`,
              submittedById: actor.sub,
              submittedByName: actor.name,
              submittedByRole: actor.role,
              submittedAt: now,
              reviewedByName: actor.name,
              reviewedAt: now,
            },
          });
          await applyCashTxSettlement(tx, cashEntry);
        } else if (status === DocumentStatus.PENDING) {
          await createRoleNotification(tx, {
            targetRole: Role.FINANCE,
            title: `Butchery Daily Sales ${saleCode} Submitted`,
            message: `${actor.name} submitted ${branch.name} sales (${input.saleDate}: KSh ${totalSalesKes.toLocaleString()}) to Finance & Accounts.`,
            module: 'reports',
            referenceType: 'butchery_sale',
            referenceId: sale.id,
          });
        }

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'reports',
          action: postImmediately
            ? 'BUTCHERY_DAILY_SALE_RECORDED'
            : status === DocumentStatus.PENDING
              ? 'BUTCHERY_DAILY_SALE_SUBMITTED'
              : 'BUTCHERY_DAILY_SALE_DRAFTED',
          summary: `${saleCode} for ${branch.name} (${input.saleDate}): KSh ${totalSalesKes.toLocaleString()}.`,
          oldValue: status === DocumentStatus.DRAFT ? 'New' : status,
          newValue: `${status} (KSh ${totalSalesKes.toLocaleString()})`,
        });

        return sale;
      });

      res.status(201).json({ butcherySale: created });
    } catch (err) {
      next(err);
    }
  }
);

const submitButcherySaleSchema = z.object({
  cashKes: z.number().min(0).optional(),
  mpesaKes: z.number().min(0).optional(),
  bankKes: z.number().min(0).optional(),
  creditKes: z.number().min(0).optional(),
  totalKgSold: z.number().min(0).optional(),
  receiptsCount: z.number().int().min(0).optional(),
  cashAccountId: z.string().optional(),
  notes: z.string().max(400).optional(),
});

financeRouter.patch(
  '/butchery-sales/:id/submit',
  requireRoles(Role.FINANCE, Role.ADMIN, Role.CASHIER),
  validateBody(submitButcherySaleSchema),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;
      const patch = req.body as z.infer<typeof submitButcherySaleSchema>;

      const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.butcheryDailySale.findUniqueOrThrow({
          where: { id },
          include: { branch: true },
        });
        if (
          actor.role !== Role.ADMIN &&
          actor.role !== Role.FINANCE &&
          existing.recordedById !== actor.sub
        ) {
          throw new AppError(403, 'FORBIDDEN', 'You can only submit your own daily sale sheets.');
        }
        if (
          existing.status !== DocumentStatus.DRAFT &&
          existing.status !== DocumentStatus.REJECTED
        ) {
          throw new AppError(
            409,
            'DAILY_SALE_INVALID_STATE',
            `${existing.saleCode} is already ${existing.status}.`
          );
        }

        const nextCash = patch.cashKes ?? Number(existing.cashKes);
        const nextMpesa = patch.mpesaKes ?? Number(existing.mpesaKes);
        const nextBank = patch.bankKes ?? Number(existing.bankKes);
        const nextCredit = patch.creditKes ?? Number(existing.creditKes);
        const nextTotal = Number((nextCash + nextMpesa + nextBank + nextCredit).toFixed(2));
        if (nextTotal <= 0) {
          throw new AppError(400, 'EMPTY_DAILY_SALE', 'Daily sales total must exceed KSh 0.');
        }

        const saved = await tx.butcheryDailySale.update({
          where: { id },
          data: {
            cashKes: nextCash,
            mpesaKes: nextMpesa,
            bankKes: nextBank,
            creditKes: nextCredit,
            totalSalesKes: nextTotal,
            ...(patch.totalKgSold !== undefined ? { totalKgSold: patch.totalKgSold } : {}),
            ...(patch.receiptsCount !== undefined ? { receiptsCount: patch.receiptsCount } : {}),
            ...(patch.cashAccountId !== undefined
              ? { cashAccountId: patch.cashAccountId || null }
              : {}),
            ...(patch.notes !== undefined ? { notes: patch.notes.trim() || null } : {}),
            status: DocumentStatus.PENDING,
            rejectionReason: null,
            submittedAt: new Date(),
          },
        });

        await createRoleNotification(tx, {
          targetRole: Role.FINANCE,
          title: `Daily Sale ${saved.saleCode} Submitted`,
          message: `${actor.name} submitted ${existing.branch.name} sales (KSh ${Number(saved.totalSalesKes).toLocaleString()}) to Finance & Accounts.`,
          module: 'reports',
          referenceType: 'butchery_sale',
          referenceId: saved.id,
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'reports',
          action: 'BUTCHERY_DAILY_SALE_SUBMITTED',
          summary: `Submitted ${saved.saleCode} (${existing.branch.name}) for Finance review.`,
          oldValue: existing.status,
          newValue: DocumentStatus.PENDING,
        });

        return saved;
      });

      res.json({ butcherySale: updated });
    } catch (err) {
      next(err);
    }
  }
);

financeRouter.post(
  '/butchery-sales/:id/decision',
  requireRoles(Role.FINANCE, Role.ADMIN, Role.OPS),
  validateBody(decisionSchema),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;
      const { decision, rejectionReason } = req.body as z.infer<typeof decisionSchema>;

      if (
        (decision === 'REJECTED' || decision === 'SENT_BACK') &&
        (!rejectionReason || rejectionReason.trim().length < 3)
      ) {
        throw new AppError(
          400,
          'REJECTION_REASON_REQUIRED',
          'Please write a clear reason so the Cashier knows what to fix.'
        );
      }

      const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.butcheryDailySale.findUniqueOrThrow({
          where: { id },
          include: { branch: true },
        });
        if (existing.status !== DocumentStatus.PENDING) {
          throw new AppError(
            409,
            'DAILY_SALE_ALREADY_DECIDED',
            `${existing.saleCode} was already handled (${existing.status}).`
          );
        }
        if (decision === 'APPROVED' && existing.recordedById === actor.sub) {
          throw new AppError(
            403,
            'SELF_APPROVAL_FORBIDDEN',
            'You cannot approve your own daily sale sheet; another Finance or Management approver must review it.'
          );
        }

        const nextStatus =
          decision === 'APPROVED'
            ? DocumentStatus.COMPLETED
            : decision === 'SENT_BACK'
              ? DocumentStatus.DRAFT
              : DocumentStatus.REJECTED;
        const now = new Date();
        const saved = await tx.butcheryDailySale.update({
          where: { id },
          data: {
            status: nextStatus,
            reviewedByName: actor.name,
            reviewedAt: now,
            rejectionReason: decision === 'APPROVED' ? null : rejectionReason!.trim(),
          },
        });

        const cashCollections = Number(
          (Number(saved.cashKes) + Number(saved.mpesaKes) + Number(saved.bankKes)).toFixed(2)
        );
        if (decision === 'APPROVED' && saved.cashAccountId && cashCollections > 0) {
          const txCode = await nextCashTxCode(tx);
          const cashEntry = await tx.cashTransaction.create({
            data: {
              txCode,
              direction: CashDirection.IN,
              category: 'BUTCHERY_SALE_REMITTANCE',
              status: DocumentStatus.COMPLETED,
              amountKes: cashCollections,
              cashAccountId: saved.cashAccountId,
              branchId: saved.branchId,
              referenceCode: saved.saleCode,
              description: `${existing.branch.name} verified daily sales`,
              submittedById: saved.recordedById,
              submittedByName: saved.recordedByName,
              submittedByRole: saved.recordedByRole,
              submittedAt: saved.submittedAt ?? now,
              reviewedByName: actor.name,
              reviewedAt: now,
            },
          });
          await applyCashTxSettlement(tx, cashEntry);
        }

        const backupTag = actor.role !== Role.FINANCE ? ' [Backup Approver]' : '';
        await createRoleNotification(tx, {
          targetRole: existing.recordedByRole,
          title:
            decision === 'APPROVED'
              ? `Daily Sales ${saved.saleCode} Approved`
              : decision === 'SENT_BACK'
                ? `Fix & Send Again: Daily Sales ${saved.saleCode}`
                : `Daily Sales ${saved.saleCode} Not Approved`,
          message:
            decision === 'APPROVED'
              ? `${actor.name}${backupTag} approved ${saved.saleCode} (${existing.branch.name}). Your daily sales are posted.`
              : decision === 'SENT_BACK'
                ? `${actor.name}${backupTag} sent back ${saved.saleCode} to fix: "${rejectionReason!.trim()}". Fix the numbers and send again.`
                : `${actor.name}${backupTag} did not approve ${saved.saleCode}: "${rejectionReason!.trim()}".`,
          module: existing.recordedByRole === Role.CASHIER ? 'payments' : 'reports',
          referenceType: 'butchery_sale',
          referenceId: saved.id,
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'reports',
          action:
            decision === 'APPROVED'
              ? 'BUTCHERY_DAILY_SALE_APPROVED'
              : decision === 'SENT_BACK'
                ? 'BUTCHERY_DAILY_SALE_SENT_BACK'
                : 'BUTCHERY_DAILY_SALE_REJECTED',
          summary: `${saved.saleCode} (${existing.branch.name}) ${decision.toLowerCase()} by ${actor.name}${backupTag}.`,
          oldValue: DocumentStatus.PENDING,
          newValue: nextStatus,
        });

        return saved;
      });

      res.json({ butcherySale: updated });
    } catch (err) {
      next(err);
    }
  }
);

// ==================== C1: PETTY CASH REGISTER, FLOAT TOP-UP & SHEETS ====================

const pettyCashTopUpSchema = z.object({
  fromAccountId: z.string().min(1),
  amountKes: z.number().positive(),
  transactionDate: strictIsoDateSchema.optional(),
  notes: z.string().trim().max(300).optional(),
});

financeRouter.get(
  '/petty-cash',
  requireRoles(Role.FINANCE, Role.ADMIN, Role.OPS),
  async (req, res, next) => {
    try {
      const mode = req.query.mode === 'daily' ? 'daily' : 'monthly';
      const todayKey = getNairobiDateKey();
      const targetKey =
        typeof req.query.period === 'string' && req.query.period.trim()
          ? req.query.period.trim()
          : mode === 'daily'
            ? todayKey
            : todayKey.slice(0, 7);

      let pettyAccount = await prisma.cashAccount.findUnique({ where: { code: 'PETTY-CASH' } });
      if (!pettyAccount && typeof prisma.cashAccount.create === 'function') {
        pettyAccount = await prisma.cashAccount.create({
          data: {
            code: 'PETTY-CASH',
            name: 'Nakuru HQ Petty Cash Float',
            accountType: 'CASH',
            balanceKes: 0,
            active: true,
          },
        });
      }

      const allPettyTxs = await prisma.cashTransaction.findMany({
        where: {
          OR: [
            { category: 'PETTY_CASH' },
            { category: 'PETTY_CASH_TOPUP' },
            ...(pettyAccount ? [{ cashAccountId: pettyAccount.id }] : []),
          ],
        },
        include: {
          cashAccount: { select: { id: true, code: true, name: true } },
          branch: { select: { id: true, code: true, name: true } },
        },
        orderBy: [{ transactionDate: 'asc' }, { createdAt: 'asc' }],
      });

      const matchesKey = (d: Date) => {
        const dk = getNairobiDateKey(d);
        return mode === 'daily' ? dk === targetKey : dk.slice(0, 7) === targetKey;
      };
      const isBeforeKey = (d: Date) => {
        const dk = getNairobiDateKey(d);
        return mode === 'daily' ? dk < targetKey : dk.slice(0, 7) < targetKey;
      };

      let openingBalanceKes = 0;
      for (const tx of allPettyTxs) {
        if (tx.status !== DocumentStatus.COMPLETED) continue;
        if (pettyAccount && tx.cashAccountId !== pettyAccount.id) continue;
        if (isBeforeKey(tx.transactionDate)) {
          openingBalanceKes += tx.direction === CashDirection.IN ? Number(tx.amountKes) : -Number(tx.amountKes);
        }
      }
      openingBalanceKes = Math.round(openingBalanceKes * 100) / 100;

      let running = openingBalanceKes;
      let totalInKes = 0;
      let totalOutKes = 0;
      const periodVouchers = allPettyTxs
        .filter((tx) => matchesKey(tx.transactionDate))
        .map((tx) => {
          const amt = Number(tx.amountKes);
          if (tx.status === DocumentStatus.COMPLETED) {
            if (tx.direction === CashDirection.IN) {
              totalInKes += amt;
              if (!pettyAccount || tx.cashAccountId === pettyAccount.id) running += amt;
            } else {
              totalOutKes += amt;
              if (!pettyAccount || tx.cashAccountId === pettyAccount.id) running -= amt;
            }
          }
          return {
            id: tx.id,
            txCode: tx.txCode,
            direction: tx.direction,
            category: tx.category,
            status: tx.status,
            amountKes: amt,
            counterparty: tx.counterparty ?? tx.submittedByName,
            referenceCode: tx.referenceCode,
            description: tx.description,
            transactionDate: getNairobiDateKey(tx.transactionDate),
            createdAt: tx.createdAt.toISOString(),
            submittedByName: tx.submittedByName,
            reviewedByName: tx.reviewedByName,
            cashAccountId: tx.cashAccountId,
            cashAccountName: tx.cashAccount.name,
            branchName: tx.branch?.name ?? 'Nakuru HQ',
            runningBalanceKes: Math.round(running * 100) / 100,
          };
        });

      res.json({
        mode,
        periodKey: targetKey,
        pettyCashAccount: pettyAccount
          ? {
            id: pettyAccount.id,
            code: pettyAccount.code,
            name: pettyAccount.name,
            balanceKes: Number(pettyAccount.balanceKes),
          }
          : null,
        openingBalanceKes,
        totalInKes: Math.round(totalInKes * 100) / 100,
        totalOutKes: Math.round(totalOutKes * 100) / 100,
        closingBalanceKes: Math.round(running * 100) / 100,
        vouchers: periodVouchers.reverse(),
      });
    } catch (err) {
      next(err);
    }
  }
);

financeRouter.post(
  '/petty-cash/topup',
  requireRoles(Role.FINANCE, Role.ADMIN),
  validateBody(pettyCashTopUpSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const bodyWithReq = req.body as z.infer<typeof pettyCashTopUpSchema> & { moneyRequestId?: string };
      if (!bodyWithReq.moneyRequestId) {
        throw new AppError(
          409,
          'DIRECTOR_APPROVAL_REQUIRED',
          'Direct Petty Cash top-up blocked on server: submit a PETTY_CASH_TOPUP Money Request for Director approval, then execute after approval.'
        );
      }
      if (actor.role !== Role.FINANCE) {
        throw new AppError(403, 'FINANCE_EXECUTION_ONLY', 'Only Finance executes approved transfers.');
      }
      const executed = await prisma.$transaction(async (tx) =>
        executeApprovedMoneyRequestTx(tx, bodyWithReq.moneyRequestId!, actor)
      );
      res.status(201).json({
        voucher: executed,
        nextPettyBal: Number(executed.targetAccount?.balanceKes ?? 0),
      });
    } catch (err) {
      next(err);
    }
  }
);

financeRouter.delete('/cash-transactions/:id', async (_req, _res, next) => {
  next(
    new AppError(
      409,
      'DELETION_FORBIDDEN',
      'Cash transactions and ledger records cannot be deleted. Submit a REVERSAL request for Director approval instead.'
    )
  );
});

// ==================== C3: READ-ONLY EMPLOYEES' ACCOUNTS FOR FINANCE ====================

financeRouter.get(
  '/employee-accounts',
  requireRoles(Role.FINANCE, Role.ADMIN),
  async (_req, res, next) => {
    try {
      const accounts = await prisma.staffUser.findMany({
        orderBy: [{ active: 'desc' }, { role: 'asc' }, { name: 'asc' }],
        // Strictly read-only safe fields — NEVER select passwordHash, pinHash, or sessions
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          role: true,
          active: true,
          lastLoginAt: true,
          createdAt: true,
          branch: {
            select: {
              id: true,
              code: true,
              name: true,
              city: true,
              isCentralPlant: true,
            },
          },
        },
      });

      res.json({
        readOnly: true,
        accounts: accounts.map((u) => ({
          id: u.id,
          name: u.name,
          email: u.email,
          phone: u.phone,
          role: u.role,
          active: u.active,
          lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
          createdAt: u.createdAt.toISOString(),
          branchId: u.branch.id,
          branchCode: u.branch.code,
          branchName: u.branch.name,
          branchCity: u.branch.city,
        })),
      });
    } catch (err) {
      next(err);
    }
  }
);

// ==================== C4: FINANCIAL PERIODS MANAGEMENT (MONTHLY & ANNUAL) ====================

const openPeriodSchema = z.object({
  periodType: z.nativeEnum(FinancialPeriodType),
  periodKey: z.string().trim().min(4).max(10),
  notes: z.string().trim().max(300).optional(),
});

const closePeriodSchema = z.object({
  notes: z.string().trim().max(300).optional(),
});

const reopenPeriodSchema = z.object({
  reason: z.string().trim().min(5, 'Enter a clear reason (at least 5 characters) to reopen a closed financial period.').max(400),
});

financeRouter.get(
  '/periods',
  requireRoles(Role.FINANCE, Role.ADMIN),
  async (_req, res, next) => {
    try {
      const curMonth = getNairobiMonthKey();
      const curYear = getNairobiYearKey();

      // Auto-ensure current month & current year periods exist as OPEN
      for (const [pType, pKey] of [
        [FinancialPeriodType.MONTHLY, curMonth],
        [FinancialPeriodType.ANNUAL, curYear],
      ] as const) {
        const exists = await prisma.financialPeriod.findUnique({ where: { periodKey: pKey } });
        if (!exists) {
          const spec = parsePeriodSpec(pType, pKey);
          await prisma.financialPeriod.create({
            data: {
              periodKey: pKey,
              periodType: pType,
              label: spec.label,
              startDate: spec.startDate,
              endDate: spec.endDate,
              status: FinancialPeriodStatus.OPEN,
            },
          });
        }
      }

      const periods = await prisma.financialPeriod.findMany({
        orderBy: [{ periodType: 'asc' }, { startDate: 'desc' }],
        include: {
          events: { orderBy: { createdAt: 'desc' }, take: 15 },
        },
      });

      const enriched = await Promise.all(
        periods.map(async (p) => {
          const live =
            p.status === FinancialPeriodStatus.OPEN
              ? await computePeriodTotalsAndChecks(prisma, p)
              : null;
          return {
            id: p.id,
            periodKey: p.periodKey,
            periodType: p.periodType,
            label: p.label,
            startDate: p.startDate.toISOString(),
            endDate: p.endDate.toISOString(),
            status: p.status,
            revenueKes: live ? live.revenueKes : Number(p.revenueKes),
            cogsKes: live ? live.cogsKes : Number(p.cogsKes),
            grossProfitKes: live ? live.grossProfitKes : Number(p.grossProfitKes),
            expensesKes: live ? live.expensesKes : Number(p.expensesKes),
            lossesKes: live ? live.lossesKes : Number(p.lossesKes),
            netProfitKes: live ? live.netProfitKes : Number(p.netProfitKes),
            cashInKes: live ? live.cashInKes : Number(p.cashInKes),
            cashOutKes: live ? live.cashOutKes : Number(p.cashOutKes),
            pendingBlockers: live?.pendingBlockers ?? {
              pendingCashTransactions: 0,
              pendingDailySales: 0,
              pendingSupplierInvoices: 0,
              openChildMonths: 0,
            },
            closedByName: p.closedByName,
            closedAt: p.closedAt?.toISOString() ?? null,
            reopenCount: p.reopenCount,
            lastReopenedByName: p.lastReopenedByName,
            lastReopenedAt: p.lastReopenedAt?.toISOString() ?? null,
            lastReopenReason: p.lastReopenReason,
            notes: p.notes,
            events: p.events.map((ev) => ({
              id: ev.id,
              action: ev.action,
              actorName: ev.actorName,
              actorRole: ev.actorRole,
              reason: ev.reason,
              createdAt: ev.createdAt.toISOString(),
            })),
          };
        })
      );

      res.json({ periods: enriched });
    } catch (err) {
      next(err);
    }
  }
);

financeRouter.post(
  '/periods',
  requireRoles(Role.FINANCE, Role.ADMIN),
  validateBody(openPeriodSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const input = req.body as z.infer<typeof openPeriodSchema>;
      const spec = parsePeriodSpec(input.periodType, input.periodKey);

      const created = await prisma.$transaction(async (tx) => {
        const existing = await tx.financialPeriod.findUnique({
          where: { periodKey: input.periodKey },
        });
        if (existing) {
          throw new AppError(409, 'PERIOD_ALREADY_EXISTS', `Financial period ${spec.label} already exists.`);
        }
        const period = await tx.financialPeriod.create({
          data: {
            periodKey: input.periodKey,
            periodType: input.periodType,
            label: spec.label,
            startDate: spec.startDate,
            endDate: spec.endDate,
            status: FinancialPeriodStatus.OPEN,
            notes: input.notes?.trim() || null,
          },
        });
        await tx.financialPeriodEvent.create({
          data: {
            periodId: period.id,
            action: 'OPENED',
            actorId: actor.sub,
            actorName: actor.name,
            actorRole: actor.role,
            reason: input.notes?.trim() || `Opened ${spec.label}`,
          },
        });
        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'reports',
          action: 'FINANCIAL_PERIOD_OPENED',
          summary: `Opened ${input.periodType} financial period ${spec.label} (${input.periodKey}).`,
          oldValue: 'New',
          newValue: 'OPEN',
        });
        return period;
      });

      res.status(201).json({ period: created });
    } catch (err) {
      next(err);
    }
  }
);

financeRouter.post(
  '/periods/:id/close',
  requireRoles(Role.FINANCE, Role.ADMIN),
  validateBody(closePeriodSchema),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;
      const input = req.body as z.infer<typeof closePeriodSchema>;

      const closed = await prisma.$transaction(async (tx) => {
        const period = await tx.financialPeriod.findUniqueOrThrow({ where: { id } });
        if (period.status === FinancialPeriodStatus.CLOSED) {
          throw new AppError(409, 'PERIOD_ALREADY_CLOSED', `${period.label} is already closed.`);
        }

        const totals = await computePeriodTotalsAndChecks(tx, period);
        const blockers: string[] = [];
        if (totals.pendingBlockers.pendingCashTransactions > 0) {
          blockers.push(`${totals.pendingBlockers.pendingCashTransactions} pending cash transaction(s)`);
        }
        if (totals.pendingBlockers.pendingDailySales > 0) {
          blockers.push(`${totals.pendingBlockers.pendingDailySales} pending daily sale sheet(s)`);
        }
        if (totals.pendingBlockers.pendingSupplierInvoices > 0) {
          blockers.push(`${totals.pendingBlockers.pendingSupplierInvoices} unpaid/pending supplier invoice(s)`);
        }
        if (totals.pendingBlockers.openChildMonths > 0) {
          blockers.push(`${totals.pendingBlockers.openChildMonths} open monthly period(s) in ${period.periodKey}`);
        }
        if (blockers.length > 0) {
          throw new AppError(
            409,
            'PERIOD_CLOSE_BLOCKED',
            `Cannot close ${period.label} yet: resolve ${blockers.join(', ')} first.`
          );
        }

        const now = new Date();
        const saved = await tx.financialPeriod.update({
          where: { id: period.id },
          data: {
            status: FinancialPeriodStatus.CLOSED,
            revenueKes: totals.revenueKes,
            cogsKes: totals.cogsKes,
            grossProfitKes: totals.grossProfitKes,
            expensesKes: totals.expensesKes,
            lossesKes: totals.lossesKes,
            netProfitKes: totals.netProfitKes,
            cashInKes: totals.cashInKes,
            cashOutKes: totals.cashOutKes,
            closedById: actor.sub,
            closedByName: actor.name,
            closedAt: now,
            notes: input.notes?.trim() || period.notes,
          },
        });

        await tx.financialPeriodEvent.create({
          data: {
            periodId: period.id,
            action: 'CLOSED',
            actorId: actor.sub,
            actorName: actor.name,
            actorRole: actor.role,
            reason: input.notes?.trim() || `Closed ${period.label}`,
            totalsSnapshot: totals as unknown as Prisma.InputJsonValue,
          },
        });

        await createRoleNotification(tx, {
          targetRole: Role.ADMIN,
          title: `Financial Period Closed: ${period.label}`,
          message: `${actor.name} closed ${period.label} (Revenue KSh ${totals.revenueKes.toLocaleString()}, Net Profit KSh ${totals.netProfitKes.toLocaleString()}). Transactions for ${period.periodKey} are now locked.`,
          module: 'reports',
          referenceType: 'financial_period',
          referenceId: period.id,
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'reports',
          action: 'FINANCIAL_PERIOD_CLOSED',
          summary: `Closed ${period.label} (${period.periodKey}): Revenue KSh ${totals.revenueKes.toLocaleString()}, Net Profit KSh ${totals.netProfitKes.toLocaleString()}.`,
          oldValue: 'OPEN',
          newValue: 'CLOSED',
        });

        return saved;
      });

      res.json({ period: closed });
    } catch (err) {
      next(err);
    }
  }
);

// Q1 #1: ONLY Director / CEO (ADMIN) can reopen a closed period with a mandatory logged reason!
financeRouter.post(
  '/periods/:id/reopen',
  requireRoles(Role.ADMIN),
  validateBody(reopenPeriodSchema),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;
      const { reason } = req.body as z.infer<typeof reopenPeriodSchema>;

      const reopened = await prisma.$transaction(async (tx) => {
        const period = await tx.financialPeriod.findUniqueOrThrow({ where: { id } });
        if (period.status !== FinancialPeriodStatus.CLOSED) {
          throw new AppError(409, 'PERIOD_NOT_CLOSED', `${period.label} is already OPEN.`);
        }

        if (period.periodType === FinancialPeriodType.MONTHLY) {
          const parentYearKey = period.periodKey.slice(0, 4);
          const parentYear = await tx.financialPeriod.findUnique({
            where: { periodKey: parentYearKey },
          });
          if (parentYear && parentYear.status === FinancialPeriodStatus.CLOSED) {
            throw new AppError(
              409,
              'PARENT_ANNUAL_PERIOD_CLOSED',
              `Annual period ${parentYear.label} is CLOSED. Reopen ${parentYear.label} first before reopening ${period.label}.`
            );
          }
        }

        const now = new Date();
        const saved = await tx.financialPeriod.update({
          where: { id: period.id },
          data: {
            status: FinancialPeriodStatus.OPEN,
            reopenCount: period.reopenCount + 1,
            lastReopenedById: actor.sub,
            lastReopenedByName: actor.name,
            lastReopenedAt: now,
            lastReopenReason: reason.trim(),
          },
        });

        await tx.financialPeriodEvent.create({
          data: {
            periodId: period.id,
            action: 'REOPENED',
            actorId: actor.sub,
            actorName: actor.name,
            actorRole: actor.role,
            reason: reason.trim(),
          },
        });

        await createRoleNotification(tx, {
          targetRole: Role.FINANCE,
          title: `Director Reopened ${period.label}`,
          message: `${actor.name} reopened ${period.label}. Reason: "${reason.trim()}". Close it again once corrections are complete.`,
          module: 'reports',
          referenceType: 'financial_period',
          referenceId: period.id,
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'reports',
          action: 'FINANCIAL_PERIOD_REOPENED',
          summary: `Director ${actor.name} reopened ${period.label} (${period.periodKey}). Reason: ${reason.trim()}`,
          oldValue: 'CLOSED',
          newValue: `OPEN (Reopen #${saved.reopenCount})`,
        });

        return saved;
      });

      res.json({ period: reopened });
    } catch (err) {
      next(err);
    }
  }
);

// ==================== C5 + OPT-4: UNIFIED READ-ONLY STOCK CONTROL & LOSSES REPORT ====================

financeRouter.get(
  '/stock-control',
  requireRoles(Role.FINANCE, Role.ADMIN, Role.OPS),
  async (req, res, next) => {
    try {
      const canSeeCosts = hasCapability(req.user!.role, 'canViewCompanyProfit');
      const [
        products,
        batches,
        movements,
        wastages,
        butcheryLosses,
        processingRuns,
        branches,
        coldRooms,
      ] = await Promise.all([
        prisma.product.findMany({ where: { active: true }, orderBy: { name: 'asc' } }),
        prisma.stockBatch.findMany({
          include: {
            product: { select: { id: true, sku: true, name: true, category: true, unit: true, reorderLevelKg: true } },
            branch: { select: { id: true, code: true, name: true } },
            coldRoom: { select: { id: true, name: true } },
          },
          orderBy: { expiryDate: 'asc' },
        }),
        prisma.storeMovement.findMany({ orderBy: { createdAt: 'desc' }, take: 150 }),
        prisma.wastageAdjustment.findMany({
          include: {
            product: { select: { id: true, sku: true, name: true } },
            batch: { select: { batchCode: true, unitCostPerKg: true } },
            coldRoom: { select: { name: true, branch: { select: { name: true } } } },
          },
          orderBy: { createdAt: 'desc' },
          take: 100,
        }),
        typeof prisma.butcheryLossRecord?.findMany === 'function'
          ? prisma.butcheryLossRecord.findMany({
            include: {
              product: { select: { id: true, sku: true, name: true } },
              branch: { select: { id: true, code: true, name: true } },
            },
            orderBy: { recordedAt: 'desc' },
            take: 100,
          })
          : Promise.resolve([]),
        prisma.processingRun.findMany({
          include: { inputProduct: { select: { id: true, sku: true, name: true } } },
          orderBy: { createdAt: 'desc' },
          take: 80,
        }),
        prisma.branch.findMany({ select: { id: true, code: true, name: true } }),
        prisma.coldRoom.findMany({ select: { id: true, name: true } }),
      ]);

      const productById = new Map(products.map((p) => [p.id, p]));
      const branchById = new Map(branches.map((b) => [b.id, b]));
      const roomById = new Map(coldRooms.map((r) => [r.id, r]));

      const stageSummary: Record<string, { stage: string; totalKg: number; reservedKg: number; valueKes: number; batchCount: number }> = {
        STORE: { stage: 'STORE', totalKg: 0, reservedKg: 0, valueKes: 0, batchCount: 0 },
        PRODUCTION: { stage: 'PRODUCTION', totalKg: 0, reservedKg: 0, valueKes: 0, batchCount: 0 },
        BUTCHERY: { stage: 'BUTCHERY', totalKg: 0, reservedKg: 0, valueKes: 0, batchCount: 0 },
      };

      const storeKgByProduct = new Map<string, number>();
      const batchRows = batches
        .filter((b) => Number(b.remainingKg) > 0)
        .map((b) => {
          const rem = Number(b.remainingKg);
          const resKg = Number(b.reservedKg);
          const cost = Number(b.unitCostPerKg);
          const valKes = Math.round(rem * cost);
          const bucket = stageSummary[b.locationStage] ?? stageSummary.STORE;
          bucket.totalKg += rem;
          bucket.reservedKg += resKg;
          bucket.valueKes += valKes;
          bucket.batchCount += 1;
          if (b.locationStage === 'STORE') {
            storeKgByProduct.set(b.productId, (storeKgByProduct.get(b.productId) ?? 0) + Math.max(0, rem - resKg));
          }
          return {
            id: b.id,
            batchCode: b.batchCode,
            locationStage: b.locationStage,
            productId: b.productId,
            productSku: b.product.sku,
            productName: b.product.name,
            category: b.product.category,
            branchName: b.branch.name,
            coldRoomName: b.coldRoom.name,
            remainingKg: Number(rem.toFixed(2)),
            reservedKg: Number(resKg.toFixed(2)),
            unitCostPerKg: canSeeCosts ? cost : null,
            stockValueKes: canSeeCosts ? valKes : null,
            expiryDate: b.expiryDate.toISOString(),
          };
        });

      const lowStockItems = products
        .map((p) => {
          const freeStoreKg = Number((storeKgByProduct.get(p.id) ?? 0).toFixed(2));
          const reorderKg = Number(p.reorderLevelKg);
          return {
            productId: p.id,
            sku: p.sku,
            name: p.name,
            category: p.category,
            freeStoreKg,
            reorderLevelKg: reorderKg,
            shortfallKg: Number(Math.max(0, reorderKg - freeStoreKg).toFixed(2)),
          };
        })
        .filter((x) => x.reorderLevelKg > 0 && x.freeStoreKg < x.reorderLevelKg)
        .sort((a, b) => b.shortfallKg - a.shortfallKg);

      // Unified Loss & Returns Reason Report (OPT-4)
      const lossEntries: Array<{
        id: string;
        code: string;
        source: 'STORE_WASTAGE' | 'PRODUCTION_RETURN' | 'PRODUCTION_TRIM' | 'BUTCHERY_LOSS';
        reasonGroup: string;
        detail: string;
        productName: string;
        location: string;
        weightKg: number;
        valueKes: number;
        recordedBy: string;
        recordedAt: string;
        status: string;
      }> = [];

      for (const w of wastages) {
        const isProdReturn = w.reason.toLowerCase().includes('production return');
        const reasonGroup = isProdReturn
          ? w.reason.toLowerCase().includes('spoiled')
            ? 'Production Return — Spoiled'
            : 'Production Return — Damaged'
          : w.reason.toLowerCase().includes('frost') || w.reason.toLowerCase().includes('chiller')
            ? 'Cold Room / Frost Trim'
            : 'Store Wastage / Spoilage';
        lossEntries.push({
          id: w.id,
          code: w.code,
          source: isProdReturn ? 'PRODUCTION_RETURN' : 'STORE_WASTAGE',
          reasonGroup,
          detail: w.reason,
          productName: w.product.name,
          location: w.coldRoom?.branch?.name ?? w.coldRoom?.name ?? 'Store',
          weightKg: Number(w.quantityKg),
          valueKes: Math.round(Number(w.quantityKg) * Number(w.batch?.unitCostPerKg ?? 0)),
          recordedBy: w.reportedByName,
          recordedAt: w.createdAt.toISOString(),
          status: w.status,
        });
      }

      for (const bl of butcheryLosses) {
        lossEntries.push({
          id: bl.id,
          code: bl.lossCode,
          source: 'BUTCHERY_LOSS',
          reasonGroup: `Butchery — ${bl.reason.replace(/_/g, ' ')}`,
          detail: bl.notes || bl.reason,
          productName: bl.product.name,
          location: bl.branch.name,
          weightKg: Number(bl.weightKg),
          valueKes: Math.round(Number(bl.estimatedLossKes)),
          recordedBy: bl.recordedByName,
          recordedAt: bl.recordedAt.toISOString(),
          status: 'APPLIED',
        });
      }

      for (const run of processingRuns) {
        const trimPlusShrink = Number(run.trimWasteKg) + Number(run.shrinkageLossKg);
        if (trimPlusShrink <= 0) continue;
        const unitCost =
          Number(run.inputWeightKg) > 0 ? Number(run.inputCostTotalKes) / Number(run.inputWeightKg) : 0;
        lossEntries.push({
          id: run.id,
          code: run.runCode,
          source: 'PRODUCTION_TRIM',
          reasonGroup: 'Production Cutting Trim & Shrinkage',
          detail: `Trim ${Number(run.trimWasteKg)} kg + Shrinkage ${Number(run.shrinkageLossKg)} kg (Yield ${Number(run.yieldPercent)}%)`,
          productName: run.inputProduct.name,
          location: 'Production Floor',
          weightKg: Number(trimPlusShrink.toFixed(2)),
          valueKes: Math.round(trimPlusShrink * unitCost),
          recordedBy: run.operatorName,
          recordedAt: run.createdAt.toISOString(),
          status: 'APPLIED',
        });
      }

      lossEntries.sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));

      const lossByReasonMap = new Map<string, { reasonGroup: string; count: number; totalKg: number; totalValueKes: number }>();
      for (const l of lossEntries) {
        const ex = lossByReasonMap.get(l.reasonGroup) ?? {
          reasonGroup: l.reasonGroup,
          count: 0,
          totalKg: 0,
          totalValueKes: 0,
        };
        ex.count += 1;
        ex.totalKg += l.weightKg;
        ex.totalValueKes += l.valueKes;
        lossByReasonMap.set(l.reasonGroup, ex);
      }

      const totalStockKg = Object.values(stageSummary).reduce((s, x) => s + x.totalKg, 0);
      const totalStockValueKes = Object.values(stageSummary).reduce((s, x) => s + x.valueKes, 0);
      const totalLossKg = lossEntries.reduce((s, l) => s + l.weightKg, 0);
      const totalLossValueKes = lossEntries.reduce((s, l) => s + l.valueKes, 0);

      res.json({
        readOnly: true,
        summary: {
          totalStockKg: Number(totalStockKg.toFixed(2)),
          totalStockValueKes: canSeeCosts ? Math.round(totalStockValueKes) : null,
          lowStockCount: lowStockItems.length,
          totalLossKg: Number(totalLossKg.toFixed(2)),
          totalLossValueKes: canSeeCosts ? Math.round(totalLossValueKes) : null,
          byStage: Object.values(stageSummary).map((s) => ({
            ...s,
            valueKes: canSeeCosts ? s.valueKes : null,
            totalKg: Number(s.totalKg.toFixed(2)),
            reservedKg: Number(s.reservedKg.toFixed(2)),
          })),
        },
        batches: batchRows,
        lowStockItems,
        movements: movements.map((m) => ({
          id: m.id,
          movementCode: m.movementCode,
          movementType: m.movementType,
          direction:
            m.movementType === 'SUPPLIER_TO_STORE' || m.movementType === 'PRODUCTION_TO_STORE'
              ? 'IN'
              : 'OUT',
          status: m.status,
          productName: productById.get(m.productId)?.name ?? m.productId,
          quantityKg: Number(m.quantityKg),
          unitCostPerKg: canSeeCosts && m.unitCostPerKg != null ? Number(m.unitCostPerKg) : null,
          valueKes:
            canSeeCosts && m.unitCostPerKg != null
              ? Math.round(Number(m.quantityKg) * Number(m.unitCostPerKg))
              : null,
          fromColdRoomName: m.fromColdRoomId ? roomById.get(m.fromColdRoomId)?.name ?? null : null,
          toColdRoomName: m.toColdRoomId ? roomById.get(m.toColdRoomId)?.name ?? null : null,
          targetBranchName: m.targetBranchId ? branchById.get(m.targetBranchId)?.name ?? null : null,
          returnReason: m.returnReason,
          inspectionOutcome: m.inspectionOutcome,
          usableKg: m.usableKg != null ? Number(m.usableKg) : null,
          lossKg: m.lossKg != null ? Number(m.lossKg) : null,
          createdByName: m.createdByName,
          receivedByName: m.receivedByName,
          createdAt: m.createdAt.toISOString(),
          receivedAt: m.receivedAt?.toISOString() ?? null,
          notes: m.notes,
        })),
        lossesByReason: Array.from(lossByReasonMap.values())
          .map((r) => ({
            ...r,
            totalKg: Number(r.totalKg.toFixed(2)),
            totalValueKes: canSeeCosts ? r.totalValueKes : null,
          }))
          .sort((a, b) => b.totalKg - a.totalKg),
        losses: lossEntries.map((l) => ({
          ...l,
          valueKes: canSeeCosts ? l.valueKes : null,
        })),
      });
    } catch (err) {
      next(err);
    }
  }
);

// ==================== C6: UNIFIED ITEMS, PRICES & PRICE HISTORY FOR FINANCE ====================

financeRouter.get(
  '/items-prices',
  requireRoles(Role.FINANCE, Role.ADMIN, Role.OPS),
  async (req, res, next) => {
    try {
      const canSeeCosts = hasCapability(req.user!.role, 'canViewCompanyProfit');
      const [
        products,
        priceHistory,
        customerSpecialPrices,
        recentGrns,
        recentOrderItems,
        recentPosItems,
      ] = await Promise.all([
        prisma.product.findMany({
          where: { active: true },
          include: {
            tierPrices: true,
            butcherySetting: true,
          },
          orderBy: [{ isRawInput: 'asc' }, { category: 'asc' }, { name: 'asc' }],
        }),
        typeof prisma.priceHistory?.findMany === 'function'
          ? prisma.priceHistory.findMany({
              include: { product: { select: { id: true, sku: true, name: true, unit: true } } },
              orderBy: { changedAt: 'desc' },
              take: 150,
            })
          : Promise.resolve([]),
        typeof prisma.customerProductPrice?.findMany === 'function'
          ? prisma.customerProductPrice.findMany({
              where: { active: true },
              include: {
                customer: { select: { id: true, code: true, name: true, tier: true } },
                product: { select: { id: true, sku: true, name: true, unit: true } },
              },
              orderBy: [{ customerId: 'asc' }, { updatedAt: 'desc' }],
            })
          : Promise.resolve([]),
        canSeeCosts && typeof prisma.goodsReceivedNote?.findMany === 'function'
          ? prisma.goodsReceivedNote.findMany({
              orderBy: { receivedAt: 'desc' },
              take: 250,
              include: {
                po: {
                  select: {
                    id: true,
                    poNumber: true,
                    items: { select: { id: true, productId: true, unitCostPerKg: true } },
                  },
                },
                ...(typeof (prisma as { goodsReceivedNoteLine?: unknown }).goodsReceivedNoteLine === 'object'
                  ? { lines: true }
                  : {}),
                supplier: { select: { id: true, name: true } },
              },
            })
          : Promise.resolve([]),
        typeof prisma.orderItem?.findMany === 'function'
          ? prisma.orderItem.findMany({
              where: {
                order: { status: { not: OrderStatus.CANCELLED } },
              },
              include: {
                order: {
                  select: {
                    id: true,
                    orderNumber: true,
                    createdAt: true,
                    status: true,
                    customer: { select: { id: true, code: true, name: true, tier: true } },
                  },
                },
                product: { select: { id: true, sku: true, name: true, unit: true } },
              },
              orderBy: { addedAt: 'desc' },
              take: 200,
            })
          : Promise.resolve([]),
        typeof prisma.butcherySaleItem?.findMany === 'function'
          ? prisma.butcherySaleItem.findMany({
              include: {
                sale: {
                  select: {
                    id: true,
                    receiptNumber: true,
                    soldAt: true,
                    customerName: true,
                    branch: { select: { name: true } },
                  },
                },
                product: { select: { id: true, sku: true, name: true, unit: true } },
              },
              orderBy: { createdAt: 'desc' },
              take: 200,
            })
          : Promise.resolve([]),
      ]);

      const latestChangeByProduct = new Map<string, (typeof priceHistory)[number]>();
      for (const h of priceHistory) {
        if (!latestChangeByProduct.has(h.productId)) {
          latestChangeByProduct.set(h.productId, h);
        }
      }

      // Map latest actual buying price per product from GRNs (never overwritten by catalog changes)
      const latestBuyByProduct = new Map<
        string,
        { pricePerKg: number; date: string; poNumber: string; supplierName: string }
      >();
      for (const g of recentGrns) {
        const gLines = (g as { lines?: Array<{ poItemId?: string | null; productId?: string; unitCostPerKg?: unknown }> }).lines;
        if (gLines && gLines.length > 0) {
          for (const ln of gLines) {
            const pId = ln.productId ?? (ln.poItemId ? g.po?.items?.find((i) => i.id === ln.poItemId)?.productId : undefined);
            const uCost = Number(ln.unitCostPerKg ?? 0);
            if (!pId || uCost <= 0 || latestBuyByProduct.has(pId)) continue;
            latestBuyByProduct.set(pId, {
              pricePerKg: uCost,
              date: new Date(g.receivedDate ?? g.receivedAt).toISOString().slice(0, 10),
              poNumber: g.po?.poNumber ?? '',
              supplierName: g.supplier?.name ?? 'Supplier',
            });
          }
          continue;
        }
        const poItem =
          (g.poItemId ? g.po?.items?.find((i) => i.id === g.poItemId) : undefined) ??
          g.po?.items?.[0];
        if (!poItem) continue;
        if (latestBuyByProduct.has(poItem.productId)) continue;
        const unitCost = Number(poItem.unitCostPerKg ?? 0);
        if (unitCost <= 0) continue;
        latestBuyByProduct.set(poItem.productId, {
          pricePerKg: unitCost,
          date: new Date(g.receivedDate ?? g.receivedAt).toISOString().slice(0, 10),
          poNumber: g.po?.poNumber ?? '',
          supplierName: g.supplier?.name ?? 'Supplier',
        });
      }

      // Special customer prices indexed by product
      const specialsByProduct = new Map<string, typeof customerSpecialPrices>();
      for (const sp of customerSpecialPrices) {
        const list = specialsByProduct.get(sp.productId) ?? [];
        list.push(sp);
        specialsByProduct.set(sp.productId, list);
      }

      // Actual charged prices per product from Orders + Butchery Counter POS
      const chargedStatsByProduct = new Map<
        string,
        { sumRev: number; sumQty: number; minPrice: number; maxPrice: number; count: number }
      >();
      const recordChargedStat = (productId: string, price: number, qty: number) => {
        if (!(price > 0) || !(qty > 0)) return;
        const cur = chargedStatsByProduct.get(productId) ?? {
          sumRev: 0,
          sumQty: 0,
          minPrice: price,
          maxPrice: price,
          count: 0,
        };
        cur.sumRev += price * qty;
        cur.sumQty += qty;
        cur.minPrice = Math.min(cur.minPrice, price);
        cur.maxPrice = Math.max(cur.maxPrice, price);
        cur.count += 1;
        chargedStatsByProduct.set(productId, cur);
      };

      for (const oi of recentOrderItems) {
        recordChargedStat(oi.productId, Number(oi.unitPriceKes ?? 0), Number(oi.quantity ?? oi.weightKg ?? 0));
      }
      for (const pi of recentPosItems) {
        recordChargedStat(pi.productId, Number(pi.unitPriceKes ?? 0), Number(pi.quantity ?? pi.weightKg ?? 0));
      }

      const effectiveCostByProduct = new Map<string, number>();

      const items = products.map((p) => {
        const tierMap: Record<string, number> = {};
        for (const tp of p.tierPrices) {
          tierMap[tp.tier] = Number(tp.priceKes);
        }
        const latest = latestChangeByProduct.get(p.id);
        const stdCost = Number(p.standardCostPerKg);
        const latestBuy = latestBuyByProduct.get(p.id) ?? null;
        const effectiveCost =
          latestBuy?.pricePerKg && latestBuy.pricePerKg > 0
            ? latestBuy.pricePerKg
            : stdCost > 0
              ? stdCost
              : null;
        if (effectiveCost != null && effectiveCost > 0) {
          effectiveCostByProduct.set(p.id, effectiveCost);
        }

        const retailPrice =
          p.butcherySetting?.retailPriceKes != null ? Number(p.butcherySetting.retailPriceKes) : null;
        const charged = chargedStatsByProduct.get(p.id) ?? null;
        const avgChargedPriceKes =
          charged && charged.sumQty > 0
            ? Number((charged.sumRev / charged.sumQty).toFixed(2))
            : null;
        const supermarketPrice = tierMap.KEY_SUPERMARKET ?? null;
        const refSell =
          retailPrice ??
          avgChargedPriceKes ??
          supermarketPrice ??
          tierMap.CORPORATE_HOTEL ??
          tierMap.SMALL_BUTCHERY ??
          null;

        const marginKes =
          refSell != null && effectiveCost != null
            ? Number((refSell - effectiveCost).toFixed(2))
            : null;
        const marginPct =
          refSell != null && refSell > 0 && effectiveCost != null
            ? Number((((refSell - effectiveCost) / refSell) * 100).toFixed(1))
            : null;

        const belowCostReasons: string[] = [];
        if (canSeeCosts && effectiveCost != null && effectiveCost > 0) {
          const checkChannel = (label: string, sellPrice: number | null | undefined) => {
            if (sellPrice != null && sellPrice > 0 && sellPrice < effectiveCost - 0.01) {
              belowCostReasons.push(
                `${label}: KSh ${sellPrice.toLocaleString()} < cost KSh ${effectiveCost.toLocaleString()}`
              );
            }
          };
          checkChannel('Retail Counter', retailPrice);
          checkChannel('Supermarket', tierMap.KEY_SUPERMARKET);
          checkChannel('Hotel/Corp', tierMap.CORPORATE_HOTEL);
          checkChannel('Butchery Trade', tierMap.SMALL_BUTCHERY);
          for (const sp of specialsByProduct.get(p.id) ?? []) {
            checkChannel(`Special (${sp.customer.name})`, Number(sp.unitPriceKes));
          }
          if (charged && charged.minPrice < effectiveCost - 0.01) {
            belowCostReasons.push(
              `Charged sale low: KSh ${charged.minPrice.toLocaleString()} < cost KSh ${effectiveCost.toLocaleString()}`
            );
          }
        }

        return {
          id: p.id,
          sku: p.sku,
          name: p.name,
          category: p.category,
          isRawInput: p.isRawInput,
          unit: p.unit,
          unitWeightKg: Number(p.unitWeightKg),
          taxCategory: p.taxCategory,
          standardCostPerKg: canSeeCosts ? (stdCost > 0 ? stdCost : null) : null,
          latestBuyingPricePerKg: canSeeCosts ? (latestBuy?.pricePerKg ?? null) : null,
          latestBuyingDate: canSeeCosts ? (latestBuy?.date ?? null) : null,
          latestBuyingPoNumber: canSeeCosts ? (latestBuy?.poNumber ?? null) : null,
          latestBuyingSupplierName: canSeeCosts ? (latestBuy?.supplierName ?? null) : null,
          effectiveCostPerKg: canSeeCosts ? effectiveCost : null,
          reorderLevelKg: Number(p.reorderLevelKg),
          tierPrices: {
            INTERNAL_BRANCH: tierMap.INTERNAL_BRANCH ?? null,
            KEY_SUPERMARKET: tierMap.KEY_SUPERMARKET ?? null,
            CORPORATE_HOTEL: tierMap.CORPORATE_HOTEL ?? null,
            SMALL_BUTCHERY: tierMap.SMALL_BUTCHERY ?? null,
          },
          retailPriceKes: retailPrice,
          avgChargedPriceKes,
          minChargedPriceKes: charged ? Number(charged.minPrice.toFixed(2)) : null,
          maxChargedPriceKes: charged ? Number(charged.maxPrice.toFixed(2)) : null,
          chargedCount: charged?.count ?? 0,
          marginKes: canSeeCosts ? marginKes : null,
          marginPct: canSeeCosts ? marginPct : null,
          belowCost: belowCostReasons.length > 0,
          belowCostReasons,
          lastChangedBy: latest?.changedByName ?? p.butcherySetting?.updatedByName ?? null,
          lastChangedAt: latest?.changedAt.toISOString() ?? p.updatedAt.toISOString(),
        };
      });

      const chargedPrices = [
        ...recentOrderItems.map((oi) => {
          const unitPrice = Number(oi.unitPriceKes ?? 0);
          const costPerKg = canSeeCosts ? (effectiveCostByProduct.get(oi.productId) ?? null) : null;
          const mKes =
            costPerKg != null ? Number((unitPrice - costPerKg).toFixed(2)) : null;
          const mPct =
            costPerKg != null && unitPrice > 0
              ? Number((((unitPrice - costPerKg) / unitPrice) * 100).toFixed(1))
              : null;
          return {
            id: `ord-${oi.id}`,
            source: 'ORDER' as const,
            docNumber: oi.order.orderNumber,
            customerName: oi.order.customer.name,
            customerTier: oi.order.customer.tier,
            date: oi.addedAt.toISOString(),
            productId: oi.productId,
            productSku: oi.product.sku,
            productName: oi.product.name,
            unit: oi.product.unit,
            quantity: Number(oi.quantity ?? oi.weightKg ?? 0),
            weightKg: Number(oi.weightKg ?? 0),
            chargedUnitPriceKes: unitPrice,
            lineTotalKes: Number(oi.lineTotalKes ?? 0),
            buyingCostPerKg: costPerKg,
            marginKes: mKes,
            marginPct: mPct,
            belowCost: Boolean(costPerKg != null && costPerKg > 0 && unitPrice < costPerKg - 0.01),
          };
        }),
        ...recentPosItems.map((pi) => {
          const unitPrice = Number(pi.unitPriceKes ?? 0);
          const itemUnitCost = Number(pi.unitCostKes ?? 0);
          const costPerKg = canSeeCosts
            ? effectiveCostByProduct.get(pi.productId) ?? (itemUnitCost > 0 ? itemUnitCost : null)
            : null;
          const mKes =
            costPerKg != null ? Number((unitPrice - costPerKg).toFixed(2)) : null;
          const mPct =
            costPerKg != null && unitPrice > 0
              ? Number((((unitPrice - costPerKg) / unitPrice) * 100).toFixed(1))
              : null;
          return {
            id: `pos-${pi.id}`,
            source: 'BUTCHERY_POS' as const,
            docNumber: pi.sale.receiptNumber,
            customerName:
              pi.sale.customerName?.trim() || `${pi.sale.branch?.name ?? 'Gilgil'} Counter`,
            customerTier: 'RETAIL_COUNTER',
            date: pi.sale.soldAt.toISOString(),
            productId: pi.productId,
            productSku: pi.product.sku,
            productName: pi.product.name,
            unit: pi.product.unit,
            quantity: Number(pi.quantity ?? pi.weightKg ?? 0),
            weightKg: Number(pi.weightKg ?? 0),
            chargedUnitPriceKes: unitPrice,
            lineTotalKes: Number(pi.lineTotalKes ?? 0),
            buyingCostPerKg: costPerKg,
            marginKes: mKes,
            marginPct: mPct,
            belowCost: Boolean(costPerKg != null && costPerKg > 0 && unitPrice < costPerKg - 0.01),
          };
        }),
      ]
        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
        .slice(0, 200);

      res.json({
        items,
        belowCostCount: items.filter((i) => i.belowCost).length,
        customerSpecialPrices: customerSpecialPrices.map((sp) => ({
          id: sp.id,
          customerId: sp.customerId,
          customerCode: sp.customer.code,
          customerName: sp.customer.name,
          customerTier: sp.customer.tier,
          productId: sp.productId,
          productSku: sp.product.sku,
          productName: sp.product.name,
          unit: sp.product.unit,
          unitPriceKes: Number(sp.unitPriceKes),
          updatedByName: sp.updatedByName ?? null,
          updatedAt: sp.updatedAt.toISOString(),
        })),
        chargedPrices,
        history: priceHistory
          .filter(
            (h) =>
              canSeeCosts ||
              (h.priceType !== 'STANDARD_COST' && h.priceType !== 'MANUAL_RECIPE_COST')
          )
          .map((h) => ({
            id: h.id,
            productId: h.productId,
            productSku: h.product.sku,
            productName: h.product.name,
            unit: h.product.unit,
            priceType: h.priceType,
            oldPriceKes: h.oldPriceKes != null ? Number(h.oldPriceKes) : null,
            newPriceKes: Number(h.newPriceKes),
            customerId: h.customerId ?? null,
            customerName: h.customerName ?? null,
            reason: h.reason,
            changedByName: h.changedByName,
            changedByRole: h.changedByRole,
            changedAt: h.changedAt.toISOString(),
          })),
      });
    } catch (err) {
      next(err);
    }
  }
);

// ==================== C7: MONTHLY PURCHASES TRACKING & COST OF GOODS BOUGHT ====================

financeRouter.get(
  '/purchases-tracking',
  requireRoles(Role.FINANCE, Role.ADMIN, Role.OPS),
  async (req, res, next) => {
    try {
      const monthFilter =
        typeof req.query.month === 'string' && /^\d{4}-\d{2}$/.test(req.query.month.trim())
          ? req.query.month.trim()
          : '';
      const supplierFilter =
        typeof req.query.supplierId === 'string' ? req.query.supplierId.trim() : '';
      const productFilter =
        typeof req.query.productId === 'string' ? req.query.productId.trim() : '';

      const [purchaseOrders, suppliers, products] = await Promise.all([
        prisma.purchaseOrder.findMany({
          include: {
            supplier: { select: { id: true, code: true, name: true, phone: true } },
            destinationBranch: { select: { id: true, name: true } },
            items: {
              include: {
                product: { select: { id: true, sku: true, name: true, unit: true, category: true } },
              },
            },
            grns: {
              include:
                typeof (prisma as { goodsReceivedNoteLine?: unknown }).goodsReceivedNoteLine === 'object'
                  ? { lines: true }
                  : undefined,
              orderBy: { receivedAt: 'asc' },
            },
            paymentVouchers: {
              orderBy: { createdAt: 'asc' },
            },
            payments: {
              orderBy: { paymentDate: 'asc' },
            },
          },
          orderBy: { createdAt: 'desc' },
        }),
        prisma.supplier.findMany({
          where: { active: true },
          select: { id: true, code: true, name: true },
          orderBy: { name: 'asc' },
        }),
        prisma.product.findMany({
          where: { active: true },
          select: { id: true, sku: true, name: true, isRawInput: true, unit: true },
          orderBy: [{ isRawInput: 'desc' }, { name: 'asc' }],
        }),
      ]);

      const allMonthsSet = new Set<string>();
      const monthlyAggMap = new Map<
        string,
        {
          month: string;
          label: string;
          poIds: Set<string>;
          grnIds: Set<string>;
          totalKg: number;
          totalBoughtKes: number;
          totalPaidKes: number;
        }
      >();

      const purchaseRows: Array<{
        poId: string;
        poNumber: string;
        date: string;
        month: string;
        supplierId: string;
        supplierCode: string;
        supplierName: string;
        branchName: string;
        workflowStatus: string;
        grnNumbers: string[];
        voucherNumbers: string[];
        orderedKg: number;
        acceptedKg: number;
        orderedTotalKes: number;
        deliveredValueKes: number;
        boughtTotalKes: number;
        paidKes: number;
        balanceKes: number;
        items: Array<{
          productId: string;
          productSku: string;
          productName: string;
          unit: string;
          orderedKg: number;
          acceptedKg: number;
          buyingPricePerKg: number;
          totalBoughtKes: number;
        }>;
      }> = [];

      const itemLines: Array<{
        id: string;
        date: string;
        month: string;
        poId: string;
        poNumber: string;
        grnNumber: string | null;
        voucherNumbers: string[];
        supplierId: string;
        supplierName: string;
        productId: string;
        productSku: string;
        productName: string;
        unit: string;
        orderedKg: number;
        acceptedKg: number;
        buyingPricePerKg: number;
        totalBoughtKes: number;
        poPaidKes: number;
        poBalanceKes: number;
        workflowStatus: string;
      }> = [];

      for (const po of purchaseOrders) {
        if (po.workflowStatus === 'REJECTED' || po.workflowStatus === 'DRAFT') continue;
        if (supplierFilter && po.supplierId !== supplierFilter) continue;

        const matchingPoItems = productFilter
          ? po.items.filter((i) => i.productId === productFilter)
          : po.items;
        if (productFilter && matchingPoItems.length === 0) continue;

        const poItemById = new Map(po.items.map((i) => [i.id, i]));
        const hasGrns = po.grns.length > 0;
        const primaryDateObj = hasGrns
          ? new Date(po.grns[0].receivedDate ?? po.grns[0].receivedAt)
          : new Date(po.createdAt);
        const primaryDate = primaryDateObj.toISOString().slice(0, 10);
        const poMonth = getNairobiMonthKey(primaryDateObj);

        const poDeliveredTotalKes = Number(
          po.grns.reduce((s, g) => s + Number(g.totalValueKes ?? 0), 0).toFixed(2)
        );
        const poOrderedTotalKes = Number(po.totalKes ?? 0);
        const poTotalPaidKes = Number(
          Math.max(
            Number(po.paidKes ?? 0),
            po.payments.reduce((s, p) => s + Number(p.amountKes ?? 0), 0)
          ).toFixed(2)
        );
        const voucherNums = po.paymentVouchers
          .filter((v) => v.status !== 'REJECTED')
          .map((v) => v.voucherNumber);

        // Compute monthly totals per supplier & product filter before applying monthFilter
        if (hasGrns) {
          for (const g of po.grns) {
            const rawLines = (g as { lines?: Array<{ poItemId?: string | null; productId: string; orderedKg?: unknown; acceptedKg?: unknown; receivedKg?: unknown; unitCostPerKg?: unknown; lineValueKes?: unknown }> }).lines;
            const expandedEntries =
              rawLines && rawLines.length > 0
                ? rawLines.map((ln) => {
                    const linkedItem =
                      (ln.poItemId ? poItemById.get(ln.poItemId) : undefined) ??
                      po.items.find((i) => i.productId === ln.productId) ??
                      po.items[0];
                    return {
                      entryKey: `${g.id}-${ln.poItemId ?? ln.productId}`,
                      productId: ln.productId,
                      productSku: linkedItem?.product.sku ?? '',
                      productName: linkedItem?.product.name ?? ln.productId,
                      unit: linkedItem?.product.unit ?? 'KG',
                      orderedKg: Number(ln.orderedKg ?? linkedItem?.orderedKg ?? 0),
                      acceptedKg: Number(ln.acceptedKg ?? ln.receivedKg ?? 0),
                      origBuyPrice: Number(ln.unitCostPerKg ?? linkedItem?.unitCostPerKg ?? 0),
                      boughtKes: Number(ln.lineValueKes ?? 0),
                    };
                  })
                : (() => {
                    const linkedItem =
                      (g.poItemId ? poItemById.get(g.poItemId) : undefined) ?? po.items[0];
                    if (!linkedItem) return [];
                    const accKg = Number(g.acceptedKg ?? g.totalWeightKg ?? 0);
                    const origBuyPrice = Number(linkedItem.unitCostPerKg ?? 0);
                    return [
                      {
                        entryKey: g.id,
                        productId: linkedItem.productId,
                        productSku: linkedItem.product.sku,
                        productName: linkedItem.product.name,
                        unit: linkedItem.product.unit,
                        orderedKg: Number(g.orderedKgSnapshot ?? linkedItem.orderedKg ?? 0),
                        acceptedKg: accKg,
                        origBuyPrice,
                        boughtKes: Number(g.totalValueKes ?? accKg * origBuyPrice),
                      },
                    ];
                  })();

            for (const entry of expandedEntries) {
              if (productFilter && entry.productId !== productFilter) continue;

              const gDateObj = new Date(g.receivedDate ?? g.receivedAt);
              const gDate = gDateObj.toISOString().slice(0, 10);
              const gMonth = getNairobiMonthKey(gDateObj);
              allMonthsSet.add(gMonth);

              const allocPaidKes =
                poDeliveredTotalKes > 0
                  ? Number(((entry.boughtKes / poDeliveredTotalKes) * poTotalPaidKes).toFixed(2))
                  : 0;

              const curM = monthlyAggMap.get(gMonth) ?? {
                month: gMonth,
                label: new Date(`${gMonth}-15T12:00:00Z`).toLocaleDateString('en-KE', {
                  month: 'long',
                  year: 'numeric',
                }),
                poIds: new Set<string>(),
                grnIds: new Set<string>(),
                totalKg: 0,
                totalBoughtKes: 0,
                totalPaidKes: 0,
              };
              curM.poIds.add(po.id);
              curM.grnIds.add(g.id);
              curM.totalKg = Number((curM.totalKg + entry.acceptedKg).toFixed(3));
              curM.totalBoughtKes = Number((curM.totalBoughtKes + entry.boughtKes).toFixed(2));
              curM.totalPaidKes = Number((curM.totalPaidKes + allocPaidKes).toFixed(2));
              monthlyAggMap.set(gMonth, curM);

              if (!monthFilter || gMonth === monthFilter) {
                itemLines.push({
                  id: entry.entryKey,
                  date: gDate,
                  month: gMonth,
                  poId: po.id,
                  poNumber: po.poNumber,
                  grnNumber: g.grnNumber,
                  voucherNumbers: voucherNums,
                  supplierId: po.supplierId,
                  supplierName: po.supplier.name,
                  productId: entry.productId,
                  productSku: entry.productSku,
                  productName: entry.productName,
                  unit: entry.unit,
                  orderedKg: entry.orderedKg,
                  acceptedKg: entry.acceptedKg,
                  buyingPricePerKg: entry.origBuyPrice,
                  totalBoughtKes: entry.boughtKes,
                  poPaidKes: allocPaidKes,
                  poBalanceKes: Number((entry.boughtKes - allocPaidKes).toFixed(2)),
                  workflowStatus: po.workflowStatus,
                });
              }
            }
          }
        } else {
          // LPOs approved / awaiting delivery with 0 GRNs yet
          allMonthsSet.add(poMonth);
          const curM = monthlyAggMap.get(poMonth) ?? {
            month: poMonth,
            label: new Date(`${poMonth}-15T12:00:00Z`).toLocaleDateString('en-KE', {
              month: 'long',
              year: 'numeric',
            }),
            poIds: new Set<string>(),
            grnIds: new Set<string>(),
            totalKg: 0,
            totalBoughtKes: 0,
            totalPaidKes: 0,
          };
          monthlyAggMap.set(poMonth, curM);
        }

        // Purchase-level row inclusion under monthFilter
        const relevantGrns = hasGrns
          ? po.grns.filter((g) => {
              const rawLines = (g as { lines?: Array<{ poItemId?: string | null; productId: string }> }).lines;
              if (productFilter) {
                if (rawLines && rawLines.length > 0) {
                  if (!rawLines.some((ln) => ln.productId === productFilter)) return false;
                } else {
                  const linkedItem =
                    (g.poItemId ? poItemById.get(g.poItemId) : undefined) ?? po.items[0];
                  if (linkedItem?.productId !== productFilter) return false;
                }
              }
              const gMonth = getNairobiMonthKey(new Date(g.receivedDate ?? g.receivedAt));
              return !monthFilter || gMonth === monthFilter;
            })
          : [];

        if (hasGrns && relevantGrns.length === 0) continue;
        if (!hasGrns && monthFilter && poMonth !== monthFilter) continue;

        const scopedItems = matchingPoItems.map((it) => {
          let accKg = 0;
          let boughtKes = 0;
          for (const g of relevantGrns) {
            const rawLines = (g as { lines?: Array<{ poItemId?: string | null; productId: string; acceptedKg?: unknown; receivedKg?: unknown; lineValueKes?: unknown }> }).lines;
            if (rawLines && rawLines.length > 0) {
              for (const ln of rawLines) {
                if (ln.poItemId === it.id || (!ln.poItemId && ln.productId === it.productId)) {
                  accKg += Number(ln.acceptedKg ?? ln.receivedKg ?? 0);
                  boughtKes += Number(ln.lineValueKes ?? 0);
                }
              }
            } else if ((g.poItemId ?? po.items[0]?.id) === it.id) {
              accKg += Number(g.acceptedKg ?? g.totalWeightKg ?? 0);
              boughtKes += Number(g.totalValueKes ?? 0);
            }
          }
          return {
            productId: it.productId,
            productSku: it.product.sku,
            productName: it.product.name,
            unit: it.product.unit,
            orderedKg: Number(it.orderedKg ?? 0),
            acceptedKg: Number(accKg.toFixed(3)),
            buyingPricePerKg: Number(it.unitCostPerKg ?? 0),
            totalBoughtKes: Number(boughtKes.toFixed(2)),
          };
        });

        const scopedDeliveredKes = Number(
          scopedItems.reduce((s, i) => s + i.totalBoughtKes, 0).toFixed(2)
        );
        const scopedOrderedKes = Number(
          matchingPoItems.reduce((s, i) => s + Number(i.lineTotalKes ?? 0), 0).toFixed(2)
        );
        const scopedPaidKes =
          productFilter || monthFilter
            ? poDeliveredTotalKes > 0
              ? Number(((scopedDeliveredKes / poDeliveredTotalKes) * poTotalPaidKes).toFixed(2))
              : 0
            : poTotalPaidKes;

        purchaseRows.push({
          poId: po.id,
          poNumber: po.poNumber,
          date: primaryDate,
          month: poMonth,
          supplierId: po.supplierId,
          supplierCode: po.supplier.code,
          supplierName: po.supplier.name,
          branchName: po.destinationBranch?.name ?? 'Gilgil Main Cold Room',
          workflowStatus: po.workflowStatus,
          grnNumbers: relevantGrns.map((g) => g.grnNumber),
          voucherNumbers: voucherNums,
          orderedKg: Number(scopedItems.reduce((s, i) => s + i.orderedKg, 0).toFixed(3)),
          acceptedKg: Number(scopedItems.reduce((s, i) => s + i.acceptedKg, 0).toFixed(3)),
          orderedTotalKes: scopedOrderedKes > 0 ? scopedOrderedKes : poOrderedTotalKes,
          deliveredValueKes: scopedDeliveredKes,
          boughtTotalKes: hasGrns ? scopedDeliveredKes : 0,
          paidKes: scopedPaidKes,
          balanceKes: Number(((hasGrns ? scopedDeliveredKes : 0) - scopedPaidKes).toFixed(2)),
          items: scopedItems,
        });
      }

      const monthlyTotals = Array.from(monthlyAggMap.values())
        .map((m) => ({
          month: m.month,
          label: m.label,
          purchaseCount: m.poIds.size,
          grnCount: m.grnIds.size,
          totalKg: m.totalKg,
          totalBoughtKes: m.totalBoughtKes,
          totalPaidKes: m.totalPaidKes,
          totalBalanceKes: Number((m.totalBoughtKes - m.totalPaidKes).toFixed(2)),
        }))
        .sort((a, b) => b.month.localeCompare(a.month));

      const totalBoughtKes = Number(
        purchaseRows.reduce((s, r) => s + r.boughtTotalKes, 0).toFixed(2)
      );
      const totalKgBought = Number(
        purchaseRows.reduce((s, r) => s + r.acceptedKg, 0).toFixed(3)
      );
      const totalPaidKes = Number(
        purchaseRows.reduce((s, r) => s + r.paidKes, 0).toFixed(2)
      );

      res.json({
        filters: {
          month: monthFilter || null,
          supplierId: supplierFilter || null,
          productId: productFilter || null,
        },
        summary: {
          totalBoughtKes,
          totalKgBought,
          totalPaidKes,
          totalBalanceKes: Number((totalBoughtKes - totalPaidKes).toFixed(2)),
          purchaseCount: purchaseRows.length,
          grnCount: itemLines.length,
          suppliersCount: new Set(purchaseRows.map((r) => r.supplierId)).size,
        },
        monthlyTotals,
        purchases: purchaseRows,
        itemLines: itemLines.sort((a, b) => b.date.localeCompare(a.date)),
        filterOptions: {
          months: Array.from(allMonthsSet).sort((a, b) => b.localeCompare(a)),
          suppliers,
          products,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);
