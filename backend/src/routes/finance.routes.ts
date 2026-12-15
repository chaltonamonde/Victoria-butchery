import {
  CashDirection,
  DocumentStatus,
  LedgerEntryType,
  OrderStatus,
  PaymentMode,
  Prisma,
  Role,
} from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { writeAuditLog } from '../lib/audit.js';
import { getAccountCashSummary } from '../lib/cashAccounts.js';
import { strictIsoDateSchema } from '../lib/domainRules.js';
import { createRoleNotification } from '../lib/notifications.js';
import { prisma } from '../lib/prisma.js';
import {
  nextButcherySaleCode,
  nextCashTxCode,
  nextClientDebtCode,
  nextReceiptNumber,
} from '../lib/sequences.js';
import { requireAuth, requireRoles } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { validateBody } from '../middleware/validate.js';

export const financeRouter = Router();

financeRouter.use(requireAuth);

const createCashTxSchema = z.object({
  direction: z.enum(['IN', 'OUT']),
  category: z.string().min(2).max(60),
  cashAccountId: z.string().min(1),
  branchId: z.string().optional(),
  amountKes: z.number().positive(),
  counterparty: z.string().max(120).optional(),
  referenceCode: z.string().max(80).optional(),
  description: z.string().min(3).max(300),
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

  return { account, nextBal };
}

financeRouter.get(
  '/overview',
  requireRoles(Role.FINANCE, Role.ADMIN, Role.OPS, Role.CASHIER),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const isCashierOnly = actor.role === Role.CASHIER;
      const canViewCompanyDebts = actor.role === Role.FINANCE || actor.role === Role.ADMIN;

      const [cashSummary, cashierAccounts, cashTransactions, clientDebts, butcheryDailySales] =
        await Promise.all([
          isCashierOnly ? Promise.resolve(null) : getAccountCashSummary(prisma),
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
      const canPostDirect = actor.role === Role.FINANCE || actor.role === Role.ADMIN;
      const postImmediately = canPostDirect && Boolean(input.postImmediately);

      const saved = await prisma.$transaction(async (tx) => {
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
  requireRoles(Role.FINANCE, Role.ADMIN, Role.CASHIER),
  async (req, res, next) => {
    try {
      const customerId = String(req.params.id);
      const fromStr = typeof req.query.from === 'string' ? req.query.from : undefined;
      const toStr = typeof req.query.to === 'string' ? req.query.to : undefined;
      const fromDate = fromStr ? new Date(`${fromStr}T00:00:00.000Z`) : null;
      const toDate = toStr ? new Date(`${toStr}T23:59:59.999Z`) : null;

      const customer = await prisma.customer.findUniqueOrThrow({
        where: { id: customerId },
        include: { branch: { select: { name: true } } },
      });

      const [orders, clientDebts, payments] = await Promise.all([
        prisma.order.findMany({
          where: { customerId, status: { not: OrderStatus.CANCELLED } },
          orderBy: { createdAt: 'asc' },
        }),
        prisma.clientDebt.findMany({
          where: { customerId },
          orderBy: { createdAt: 'asc' },
        }),
        prisma.paymentRecord.findMany({
          where: { customerId },
          orderBy: { recordedAt: 'asc' },
        }),
      ]);

      type RawLine = {
        id: string;
        date: string;
        type: 'INVOICE' | 'DEBT' | 'PAYMENT';
        reference: string;
        description: string;
        debitKes: number;
        creditKes: number;
        status: string;
        sortMs: number;
      };

      const allLines: RawLine[] = [
        ...orders.map((o) => ({
          id: `ord-${o.id}`,
          date: o.createdAt.toISOString(),
          type: 'INVOICE' as const,
          reference: o.orderNumber,
          description: `Meat order (${o.paymentMode}) · Delivery ${o.deliveryDate.toISOString().slice(0, 10)}`,
          debitKes: Number(o.totalKes),
          creditKes: 0,
          status: o.status,
          sortMs: o.createdAt.getTime(),
        })),
        ...clientDebts.map((d) => ({
          id: `dbt-${d.id}`,
          date: d.createdAt.toISOString(),
          type: 'DEBT' as const,
          reference: d.debtCode,
          description: `${d.description} (Ref ${d.referenceCode} · Due ${d.dueDate.toISOString().slice(0, 10)})`,
          debitKes: Number(d.amountKes),
          creditKes: 0,
          status: d.status,
          sortMs: d.createdAt.getTime(),
        })),
        ...payments.map((p) => ({
          id: `pay-${p.id}`,
          date: p.recordedAt.toISOString(),
          type: 'PAYMENT' as const,
          reference: p.receiptNumber,
          description: `${p.method} (${p.referenceCode})${p.note ? ` · ${p.note}` : ''}`,
          debitKes: 0,
          creditKes: Number(p.amountKes),
          status: 'COMPLETED',
          sortMs: p.recordedAt.getTime(),
        })),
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
      const aging = {
        currentKes: customer.overdueDays <= 0 ? Math.max(0, currentBal) : 0,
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
        statementLines: lines,
        totalDebitsKes: Number(lines.reduce((s, l) => s + l.debitKes, 0).toFixed(2)),
        totalCreditsKes: Number(lines.reduce((s, l) => s + l.creditKes, 0).toFixed(2)),
        closingBalanceKes: currentBal,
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
      const fromDate = fromStr ? new Date(`${fromStr}T00:00:00.000Z`) : undefined;
      const toDate = toStr ? new Date(`${toStr}T23:59:59.999Z`) : undefined;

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
          description: `${p.customer.name} · ${p.method} (${p.referenceCode})`,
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
          description: `${inv.supplier.name} · ${inv.supplierInvoiceRef}`,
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
        const branch = await tx.branch.findUniqueOrThrow({ where: { id: input.branchId } });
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
