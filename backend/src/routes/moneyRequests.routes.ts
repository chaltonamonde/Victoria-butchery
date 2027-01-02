import {
  CashDirection,
  DocumentStatus,
  InvoiceWorkflowStatus,
  LedgerEntryType,
  LpoWorkflowStatus,
  MoneyRequestStatus,
  MoneyRequestType,
  NotificationCategory,
  NotificationSeverity,
  PaymentMode,
  Prisma,
  PurchaseOrderStatus,
  Role,
} from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { GL_CODES, postDoubleEntry, resolveCashGlCode } from '../lib/accounting.js';
import { writeAuditLog } from '../lib/audit.js';
import { strictIsoDateSchema } from '../lib/domainRules.js';
import { assertPeriodOpen } from '../lib/financialPeriods.js';
import { createRoleNotifications } from '../lib/notifications.js';
import { prisma } from '../lib/prisma.js';
import {
  assertCanRecordPoPayment,
  computePoSettlementSummary,
  INV_STATUS_PLAIN_LABELS,
  resolveInvoiceWorkflowStatus,
  resolveLpoWorkflowStatus,
  toLegacyInvoiceStatus,
  toLegacyPoDocStatus,
  toLegacyPoStatus,
} from '../lib/purchasingWorkflow.js';
import {
  lockRowForUpdate,
  nextCashTxCode,
  nextExpenseCode,
  nextMoneyRequestNumber,
  nextSupplierPaymentCode,
} from '../lib/sequences.js';
import type { AuthenticatedUserContext } from '../lib/sessions.js';
import { requireAuth, requireRoles } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { validateBody } from '../middleware/validate.js';

export const moneyRequestsRouter = Router();

moneyRequestsRouter.use(requireAuth);

const createMoneyRequestSchema = z.object({
  requestType: z.nativeEnum(MoneyRequestType),
  sourceAccountId: z.string().min(1).optional(),
  targetAccountId: z.string().min(1).optional(),
  amountKes: z.number().positive(),
  reason: z.string().trim().min(3, 'Enter a clear reason for this request.').max(400),
  payeeName: z.string().trim().max(150).optional(),
  paymentMethod: z.enum(['MPESA', 'CASH', 'BANK']).optional(),
  paymentReference: z.string().trim().max(80).optional(),
  supplierInvoiceId: z.string().min(1).optional(),
  purchaseOrderId: z.string().min(1).optional(),
  paymentDate: strictIsoDateSchema.optional(),
  clientDebtId: z.string().min(1).optional(),
  expenseCategory: z.string().trim().max(80).optional(),
  branchId: z.string().min(1).optional(),
  reversalOfRequestId: z.string().min(1).optional(),
  reversalOfLedgerId: z.string().min(1).optional(),
  reversalOfCashTxId: z.string().min(1).optional(),
});

const decideMoneyRequestSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED']),
  rejectionReason: z.string().max(400).optional(),
});

const executeMoneyRequestSchema = z.object({
  paymentReference: z.string().trim().max(80).optional(),
  note: z.string().trim().max(300).optional(),
});

export async function executeApprovedMoneyRequestTx(
  tx: Prisma.TransactionClient,
  requestId: string,
  actor: AuthenticatedUserContext,
  overrideRef?: string
) {
  const now = new Date();
  await lockRowForUpdate(tx, 'MoneyRequest', requestId);
  const existing = await tx.moneyRequest.findUniqueOrThrow({
    where: { id: requestId },
    include: {
      sourceAccount: true,
      targetAccount: true,
    },
  });

  if (existing.status === MoneyRequestStatus.EXECUTED || existing.executedAt !== null) {
    throw new AppError(
      409,
      'ALREADY_EXECUTED',
      `Money request ${existing.requestNumber} was already executed on ${existing.executedAt?.toISOString()}. An approved request cannot be executed twice.`
    );
  }
  if (existing.status !== MoneyRequestStatus.APPROVED) {
    throw new AppError(
      409,
      'DIRECTOR_APPROVAL_REQUIRED',
      `Money request ${existing.requestNumber} cannot be executed because status is ${existing.status}. Director approval is required first.`
    );
  }

  // Atomic compare-and-set to strictly prevent concurrent double execution
  const claim = await tx.moneyRequest.updateMany({
    where: {
      id: existing.id,
      status: MoneyRequestStatus.APPROVED,
      executedAt: null,
    },
    data: {
      status: MoneyRequestStatus.EXECUTED,
      executedById: actor.sub,
      executedByName: actor.name,
      executedAt: now,
    },
  });
  if (claim.count !== 1) {
    throw new AppError(
      409,
      'ALREADY_EXECUTED',
      `Money request ${existing.requestNumber} was already executed.`
    );
  }

  await assertPeriodOpen(tx, now, `execute money request ${existing.requestNumber}`);

  const amount = Number(existing.amountKes);
  const branchId = existing.branchId ?? actor.branchId;
  let resultingCashTxId: string | null = null;
  let resultingLedgerId: string | null = null;

  if (existing.requestType === MoneyRequestType.REVERSAL) {
    if (existing.reversalOfRequestId) {
      await lockRowForUpdate(tx, 'MoneyRequest', existing.reversalOfRequestId);
      const orig = await tx.moneyRequest.findUniqueOrThrow({
        where: { id: existing.reversalOfRequestId },
      });
      if (orig.status !== MoneyRequestStatus.EXECUTED) {
        throw new AppError(409, 'REVERSAL_TARGET_NOT_EXECUTED', 'Only executed requests can be reversed.');
      }

      const lockIds = [orig.sourceAccountId, orig.targetAccountId]
        .filter((v): v is string => Boolean(v))
        .sort();
      for (const accId of lockIds) {
        await lockRowForUpdate(tx, 'CashAccount', accId);
      }

      if (orig.targetAccountId) {
        const targetAcc = await tx.cashAccount.findUniqueOrThrow({
          where: { id: orig.targetAccountId },
        });
        const targetBal = Number(targetAcc.balanceKes);
        if (targetBal < Number(orig.amountKes) - 0.01) {
          throw new AppError(
            409,
            'INSUFFICIENT_ACCOUNT_CASH',
            `${targetAcc.name} balance (KSh ${targetBal.toLocaleString()}) cannot cover reversal of KSh ${Number(orig.amountKes).toLocaleString()}.`
          );
        }
        await tx.cashAccount.update({
          where: { id: targetAcc.id },
          data: { balanceKes: Number((targetBal - Number(orig.amountKes)).toFixed(2)) },
        });
      }

      if (orig.sourceAccountId) {
        const sourceAcc = await tx.cashAccount.findUniqueOrThrow({
          where: { id: orig.sourceAccountId },
        });
        await tx.cashAccount.update({
          where: { id: sourceAcc.id },
          data: {
            balanceKes: Number((Number(sourceAcc.balanceKes) + Number(orig.amountKes)).toFixed(2)),
          },
        });
        const txCode = await nextCashTxCode(tx);
        const revCash = await tx.cashTransaction.create({
          data: {
            txCode,
            direction: CashDirection.IN,
            category: 'REVERSAL',
            status: DocumentStatus.COMPLETED,
            amountKes: Number(orig.amountKes),
            cashAccountId: sourceAcc.id,
            branchId,
            counterparty: orig.payeeName ?? 'Reversal Restitution',
            referenceCode: existing.requestNumber,
            description: `Reversal of ${orig.requestNumber}: ${existing.reason}`,
            submittedById: existing.requestedById,
            submittedByName: existing.requestedByName,
            submittedByRole: Role.FINANCE,
            submittedAt: existing.requestedAt,
            reviewedByName: existing.directorDecisionByName ?? actor.name,
            reviewedAt: existing.directorDecisionAt ?? now,
          },
        });
        resultingCashTxId = revCash.id;
      }

      if (orig.supplierInvoiceId) {
        await lockRowForUpdate(tx, 'SupplierInvoice', orig.supplierInvoiceId);
        const inv = await tx.supplierInvoice.findUniqueOrThrow({
          where: { id: orig.supplierInvoiceId },
          include: { po: true },
        });
        await tx.supplierInvoice.update({
          where: { id: inv.id },
          data: {
            workflowStatus: InvoiceWorkflowStatus.APPROVED_FOR_PAYMENT,
            status: toLegacyInvoiceStatus(InvoiceWorkflowStatus.APPROVED_FOR_PAYMENT),
            paidFromAccountId: null,
            paidByName: null,
            paidAt: null,
            paymentReference: null,
          },
        });
        await tx.supplier.update({
          where: { id: inv.supplierId },
          data: {
            payableBalanceKes: { increment: Number(orig.amountKes) },
          },
        });
        if (resolveLpoWorkflowStatus(inv.po) === LpoWorkflowStatus.CLOSED_PAID) {
          await tx.purchaseOrder.update({
            where: { id: inv.poId },
            data: {
              workflowStatus: LpoWorkflowStatus.GOODS_RECEIVED,
              status: toLegacyPoStatus(LpoWorkflowStatus.GOODS_RECEIVED),
              docStatus: toLegacyPoDocStatus(LpoWorkflowStatus.GOODS_RECEIVED),
            },
          });
        }
      }

      const ledger = await tx.financialLedgerEntry.create({
        data: {
          entryType: LedgerEntryType.REVERSAL,
          referenceCode: existing.requestNumber,
          amountKes: Number(orig.amountKes),
          supplierId: existing.supplierInvoiceId ? undefined : undefined,
          branchId,
          cashAccountId: orig.sourceAccountId ?? undefined,
          moneyRequestId: existing.id,
          reversedLedgerId: orig.resultingLedgerId ?? existing.reversalOfLedgerId ?? undefined,
          createdById: actor.sub,
          createdByName: actor.name,
          note: `REVERSAL of ${orig.requestNumber} (Reason: ${existing.reason})`,
        },
      });
      resultingLedgerId = ledger.id;
    } else if (existing.reversalOfCashTxId) {
      const origCash = await tx.cashTransaction.findUniqueOrThrow({
        where: { id: existing.reversalOfCashTxId },
      });
      await lockRowForUpdate(tx, 'CashAccount', origCash.cashAccountId);
      const acc = await tx.cashAccount.findUniqueOrThrow({ where: { id: origCash.cashAccountId } });
      const origAmt = Number(origCash.amountKes);
      const reverseDir =
        origCash.direction === CashDirection.OUT ? CashDirection.IN : CashDirection.OUT;
      if (reverseDir === CashDirection.OUT && Number(acc.balanceKes) < origAmt - 0.01) {
        throw new AppError(409, 'INSUFFICIENT_ACCOUNT_CASH', `${acc.name} lacks funds to reverse inflow.`);
      }
      const nextBal =
        reverseDir === CashDirection.IN
          ? Number((Number(acc.balanceKes) + origAmt).toFixed(2))
          : Number((Number(acc.balanceKes) - origAmt).toFixed(2));
      await tx.cashAccount.update({ where: { id: acc.id }, data: { balanceKes: nextBal } });
      const txCode = await nextCashTxCode(tx);
      const revCash = await tx.cashTransaction.create({
        data: {
          txCode,
          direction: reverseDir,
          category: 'REVERSAL',
          status: DocumentStatus.COMPLETED,
          amountKes: origAmt,
          cashAccountId: acc.id,
          branchId: origCash.branchId ?? branchId,
          counterparty: origCash.counterparty ?? undefined,
          referenceCode: existing.requestNumber,
          description: `Reversal of ${origCash.txCode}: ${existing.reason}`,
          submittedById: existing.requestedById,
          submittedByName: existing.requestedByName,
          submittedByRole: Role.FINANCE,
          submittedAt: existing.requestedAt,
          reviewedByName: existing.directorDecisionByName ?? actor.name,
          reviewedAt: existing.directorDecisionAt ?? now,
        },
      });
      resultingCashTxId = revCash.id;
      const ledger = await tx.financialLedgerEntry.create({
        data: {
          entryType: LedgerEntryType.REVERSAL,
          referenceCode: existing.requestNumber,
          amountKes: origAmt,
          branchId: origCash.branchId ?? branchId,
          cashAccountId: acc.id,
          moneyRequestId: existing.id,
          createdById: actor.sub,
          createdByName: actor.name,
          note: `REVERSAL of ${origCash.txCode} (${existing.reason})`,
        },
      });
      resultingLedgerId = ledger.id;
    } else if (existing.sourceAccountId) {
      await lockRowForUpdate(tx, 'CashAccount', existing.sourceAccountId);
      const acc = await tx.cashAccount.findUniqueOrThrow({ where: { id: existing.sourceAccountId } });
      await tx.cashAccount.update({
        where: { id: acc.id },
        data: { balanceKes: Number((Number(acc.balanceKes) + amount).toFixed(2)) },
      });
      const ledger = await tx.financialLedgerEntry.create({
        data: {
          entryType: LedgerEntryType.REVERSAL,
          referenceCode: existing.requestNumber,
          amountKes: amount,
          branchId,
          cashAccountId: acc.id,
          moneyRequestId: existing.id,
          reversedLedgerId: existing.reversalOfLedgerId ?? undefined,
          createdById: actor.sub,
          createdByName: actor.name,
          note: `Approved reversal credit (${existing.reason})`,
        },
      });
      resultingLedgerId = ledger.id;
    }
  } else {
    if (!existing.sourceAccountId) {
      throw new AppError(400, 'SOURCE_ACCOUNT_REQUIRED', 'Source account is missing.');
    }
    const lockIds = [existing.sourceAccountId, existing.targetAccountId]
      .filter((v): v is string => Boolean(v))
      .sort();
    for (const accId of lockIds) {
      await lockRowForUpdate(tx, 'CashAccount', accId);
    }

    const sourceAcc = await tx.cashAccount.findUnique({ where: { id: existing.sourceAccountId } });
    if (!sourceAcc || !sourceAcc.active) {
      throw new AppError(404, 'CASH_ACCOUNT_NOT_FOUND', 'Source account is missing or inactive.');
    }
    const currentSourceBal = Number(sourceAcc.balanceKes);
    if (amount > currentSourceBal + 0.01) {
      throw new AppError(
        409,
        'INSUFFICIENT_ACCOUNT_CASH',
        `${sourceAcc.name} balance (KSh ${currentSourceBal.toLocaleString()}) cannot cover KSh ${amount.toLocaleString()}.`
      );
    }

    await tx.cashAccount.update({
      where: { id: sourceAcc.id },
      data: { balanceKes: Number((currentSourceBal - amount).toFixed(2)) },
    });

    const effectiveRef =
      overrideRef?.trim().toUpperCase() ||
      existing.paymentReference?.trim().toUpperCase() ||
      existing.requestNumber;

    if (
      existing.requestType === MoneyRequestType.ACCOUNT_TRANSFER ||
      existing.requestType === MoneyRequestType.LPO_TOPUP ||
      existing.requestType === MoneyRequestType.PETTY_CASH_TOPUP
    ) {
      if (!existing.targetAccountId) {
        throw new AppError(400, 'TARGET_ACCOUNT_REQUIRED', 'Target destination account is required.');
      }
      const targetAcc = await tx.cashAccount.findUnique({ where: { id: existing.targetAccountId } });
      if (!targetAcc || !targetAcc.active) {
        throw new AppError(404, 'TARGET_ACCOUNT_NOT_FOUND', 'Destination account is missing or inactive.');
      }
      if (targetAcc.id === sourceAcc.id) {
        throw new AppError(400, 'SAME_ACCOUNT', 'Source and destination accounts cannot be the same.');
      }
      await tx.cashAccount.update({
        where: { id: targetAcc.id },
        data: { balanceKes: Number((Number(targetAcc.balanceKes) + amount).toFixed(2)) },
      });

      const txCode = await nextCashTxCode(tx);
      const cashTx = await tx.cashTransaction.create({
        data: {
          txCode,
          direction: CashDirection.IN,
          category: existing.requestType,
          status: DocumentStatus.COMPLETED,
          amountKes: amount,
          cashAccountId: targetAcc.id,
          branchId,
          counterparty: sourceAcc.name,
          referenceCode: effectiveRef,
          description: `${existing.requestNumber}: ${sourceAcc.name} -> ${targetAcc.name} (${existing.reason})`,
          submittedById: existing.requestedById,
          submittedByName: existing.requestedByName,
          submittedByRole: Role.FINANCE,
          submittedAt: existing.requestedAt,
          reviewedByName: existing.directorDecisionByName ?? 'Director',
          reviewedAt: existing.directorDecisionAt ?? now,
        },
      });
      resultingCashTxId = cashTx.id;

      const ledger = await tx.financialLedgerEntry.create({
        data: {
          entryType: LedgerEntryType.MONEY_TRANSFER,
          referenceCode: existing.requestNumber,
          amountKes: amount,
          branchId,
          cashAccountId: targetAcc.id,
          moneyRequestId: existing.id,
          createdById: actor.sub,
          createdByName: actor.name,
          note: `${existing.requestType}: ${sourceAcc.code} -> ${targetAcc.code} (${existing.reason})`,
        },
      });
      resultingLedgerId = ledger.id;

      await postDoubleEntry(tx, {
        sourceType: 'MONEY_TRANSFER',
        sourceId: existing.id,
        referenceCode: existing.requestNumber,
        description: `${existing.requestType}: ${sourceAcc.name} -> ${targetAcc.name} (${existing.reason})`,
        branchId,
        createdById: actor.sub,
        createdByName: actor.name,
        lines: [
          {
            accountCode: resolveCashGlCode({ cashAccountCode: targetAcc.code, cashAccountType: targetAcc.accountType }),
            debitKes: amount,
            memo: targetAcc.name,
          },
          {
            accountCode: resolveCashGlCode({ cashAccountCode: sourceAcc.code, cashAccountType: sourceAcc.accountType }),
            creditKes: amount,
            memo: sourceAcc.name,
          },
        ],
      });
    } else if (existing.requestType === MoneyRequestType.SUPPLIER_PAYMENT) {
      const effectivePayDate = (existing as { paymentDate?: Date | string | null }).paymentDate
        ? new Date((existing as { paymentDate?: Date | string | null }).paymentDate as Date | string)
        : now;

      let targetPo: {
        id: string;
        poNumber: string;
        supplierId: string;
        totalKes: unknown;
        paidKes?: unknown;
        shortClosedAt?: unknown;
        workflowStatus?: LpoWorkflowStatus | null;
        status?: PurchaseOrderStatus | null;
        docStatus?: DocumentStatus | null;
        rejectionReason?: string | null;
        sentToSupplierAt?: Date | string | null;
        supplier: { id: string; name: string; payableBalanceKes: unknown };
      };
      let invVoucherLabel = '';
      let invIdForPayment: string | null = null;

      if (existing.supplierInvoiceId) {
        await lockRowForUpdate(tx, 'SupplierInvoice', existing.supplierInvoiceId);
        const inv = await tx.supplierInvoice.findUniqueOrThrow({
          where: { id: existing.supplierInvoiceId },
          include: { po: true, supplier: true },
        });
        const currentWf = resolveInvoiceWorkflowStatus(inv);
        if (inv.paidAt || currentWf === InvoiceWorkflowStatus.PAID) {
          throw new AppError(409, 'INVOICE_ALREADY_PAID', `Supplier bill ${inv.voucherNumber} is already paid.`);
        }
        if (currentWf !== InvoiceWorkflowStatus.APPROVED_FOR_PAYMENT) {
          throw new AppError(
            409,
            'INVOICE_NOT_APPROVED',
            `Supplier bill ${inv.voucherNumber} is at ${INV_STATUS_PLAIN_LABELS[currentWf]}.`
          );
        }

        const prevInvPaid = Number((inv as { paidKes?: unknown }).paidKes ?? 0);
        const newInvPaid = Number((prevInvPaid + amount).toFixed(2));
        const invTotalKes = Number(inv.amountKes);
        if (newInvPaid > invTotalKes + 0.01) {
          throw new AppError(
            422,
            'OVERPAYMENT_NOT_ALLOWED',
            `Payment KSh ${amount.toLocaleString()} exceeds remaining balance (KSh ${Math.max(0, invTotalKes - prevInvPaid).toLocaleString()}) on bill ${inv.voucherNumber}.`
          );
        }
        const isInvFullyPaid = newInvPaid + 0.01 >= invTotalKes;

        const savedInv = await tx.supplierInvoice.update({
          where: { id: inv.id },
          data: {
            paidKes: newInvPaid,
            ...(isInvFullyPaid
              ? {
                workflowStatus: InvoiceWorkflowStatus.PAID,
                status: toLegacyInvoiceStatus(InvoiceWorkflowStatus.PAID),
                paidAt: effectivePayDate,
              }
              : {}),
            paidFromAccountId: sourceAcc.id,
            paidByName: actor.name,
            paymentMethod: existing.paymentMethod ?? PaymentMode.BANK,
            paymentReference: effectiveRef,
          },
        });
        targetPo = { ...inv.po, supplier: inv.supplier };
        invVoucherLabel = `${savedInv.voucherNumber} (${inv.supplierInvoiceRef})`;
        invIdForPayment = savedInv.id;
      } else if (existing.purchaseOrderId) {
        await lockRowForUpdate(tx, 'PurchaseOrder', existing.purchaseOrderId);
        const po = await tx.purchaseOrder.findUniqueOrThrow({
          where: { id: existing.purchaseOrderId },
          include: { supplier: true },
        });
        assertCanRecordPoPayment(po);
        targetPo = po;
        invVoucherLabel = `${po.poNumber} (Direct PO Payment)`;
      } else {
        throw new AppError(400, 'SUPPLIER_TARGET_REQUIRED', 'Supplier bill or Purchase Order ID is missing.');
      }

      const oldSupBal = Number(targetPo.supplier.payableBalanceKes);
      await tx.supplier.update({
        where: { id: targetPo.supplierId },
        data: { payableBalanceKes: Number((oldSupBal - amount).toFixed(2)) },
      });

      const poWf = resolveLpoWorkflowStatus(targetPo);
      const [paidInvoicesForPo, grnsForPo, priorPaymentsForPo] = await Promise.all([
        typeof tx.supplierInvoice?.findMany === 'function'
          ? tx.supplierInvoice.findMany({
            where: {
              poId: targetPo.id,
              OR: [{ status: DocumentStatus.COMPLETED }, { workflowStatus: InvoiceWorkflowStatus.PAID }],
            },
            select: { id: true, amountKes: true },
          })
          : Promise.resolve([]),
        typeof tx.goodsReceivedNote?.findMany === 'function'
          ? tx.goodsReceivedNote.findMany({
            where: { poId: targetPo.id },
            select: { poId: true, totalValueKes: true },
          })
          : Promise.resolve([]),
        typeof tx.supplierPayment?.findMany === 'function'
          ? tx.supplierPayment.findMany({
            where: { poId: targetPo.id },
            select: { poId: true, amountKes: true },
          })
          : Promise.resolve([]),
      ]);

      const priorSpaySum = priorPaymentsForPo
        .filter((p) => !('poId' in p) || p.poId === targetPo.id)
        .reduce((s, p) => s + Number(p.amountKes), 0);
      const priorPaidField = Number((targetPo as { paidKes?: unknown }).paidKes ?? 0);
      const paidInvSum = paidInvoicesForPo.reduce((s, r) => s + Number(r.amountKes), 0);
      const basePaidBeforeThis = Math.max(priorPaidField, priorSpaySum);
      const newPoPaidKes = Number((basePaidBeforeThis + amount).toFixed(2));
      const totalPaidForSettlement = Math.max(
        newPoPaidKes,
        invIdForPayment && paidInvoicesForPo.some((r) => r.id === invIdForPayment)
          ? paidInvSum
          : paidInvSum + (invIdForPayment ? amount : 0)
      );

      const receivedValueKes = grnsForPo
        .filter((g) => !('poId' in g) || g.poId === targetPo.id)
        .reduce((s, g) => s + Number(g.totalValueKes ?? 0), 0);

      const poSummary = computePoSettlementSummary({
        orderedTotalKes: Number(targetPo.totalKes ?? 0),
        receivedValueKes,
        paidKes: totalPaidForSettlement,
        workflowStatus: poWf,
        shortClosedAt: (targetPo as { shortClosedAt?: Date | string | null }).shortClosedAt ?? null,
      });

      const shouldClosePaid =
        poWf === LpoWorkflowStatus.GOODS_RECEIVED &&
        (poSummary.settledTargetKes <= 0 ||
          totalPaidForSettlement + 0.01 >= poSummary.settledTargetKes);

      await tx.purchaseOrder.update({
        where: { id: targetPo.id },
        data: {
          paidKes: newPoPaidKes,
          ...(shouldClosePaid
            ? {
              workflowStatus: LpoWorkflowStatus.CLOSED_PAID,
              status: toLegacyPoStatus(LpoWorkflowStatus.CLOSED_PAID),
              docStatus: toLegacyPoDocStatus(LpoWorkflowStatus.CLOSED_PAID),
            }
            : {}),
        },
      });

      const txCode = await nextCashTxCode(tx);
      const cashTx = await tx.cashTransaction.create({
        data: {
          txCode,
          direction: CashDirection.OUT,
          category: 'SUPPLIER_PAYMENT',
          status: DocumentStatus.COMPLETED,
          amountKes: amount,
          cashAccountId: sourceAcc.id,
          branchId,
          counterparty: targetPo.supplier.name,
          referenceCode: effectiveRef,
          description: `${existing.requestNumber}: Paid ${targetPo.supplier.name} (${invVoucherLabel} / ${targetPo.poNumber})`,
          submittedById: existing.requestedById,
          submittedByName: existing.requestedByName,
          submittedByRole: Role.FINANCE,
          submittedAt: existing.requestedAt,
          reviewedByName: existing.directorDecisionByName ?? 'Director',
          reviewedAt: existing.directorDecisionAt ?? now,
        },
      });
      resultingCashTxId = cashTx.id;

      if (typeof tx.supplierPayment?.create === 'function') {
        const paymentCode = await nextSupplierPaymentCode(tx);
        await tx.supplierPayment.create({
          data: {
            paymentCode,
            amountKes: amount,
            paymentDate: effectivePayDate,
            paymentMethod: String(existing.paymentMethod ?? PaymentMode.BANK),
            paymentReference: effectiveRef,
            sourceType: 'ACCOUNT',
            sourceAccountId: sourceAcc.id,
            sourceAccountName: `${sourceAcc.code} · ${sourceAcc.name}`,
            notes: existing.reason,
            recordedById: actor.sub,
            recordedByName: actor.name,
            moneyRequestId: existing.id,
            cashTransactionId: cashTx.id,
            supplierId: targetPo.supplierId,
            poId: targetPo.id,
            supplierInvoiceId: invIdForPayment,
          },
        });
      }

      const ledger = await tx.financialLedgerEntry.create({
        data: {
          entryType: LedgerEntryType.SUPPLIER_PAYMENT,
          referenceCode: effectiveRef,
          amountKes: amount,
          supplierId: targetPo.supplierId,
          branchId,
          cashAccountId: sourceAcc.id,
          moneyRequestId: existing.id,
          createdById: actor.sub,
          createdByName: actor.name,
          note: `${existing.requestNumber}: Paid ${invVoucherLabel} (${targetPo.poNumber}) from ${sourceAcc.code}`,
        },
      });
      resultingLedgerId = ledger.id;

      await postDoubleEntry(tx, {
        entryDate: effectivePayDate,
        sourceType: 'SUPPLIER_PAYMENT_MR',
        sourceId: existing.id,
        referenceCode: existing.requestNumber,
        description: `Supplier payment to ${targetPo.supplier.name} (${targetPo.poNumber}) from ${sourceAcc.name}`,
        supplierId: targetPo.supplierId,
        poId: targetPo.id,
        branchId,
        createdById: actor.sub,
        createdByName: actor.name,
        lines: [
          {
            accountCode: GL_CODES.ACCOUNTS_PAYABLE,
            debitKes: amount,
            memo: `${targetPo.supplier.name} (${invVoucherLabel || targetPo.poNumber})`,
          },
          {
            accountCode: resolveCashGlCode({ cashAccountCode: sourceAcc.code, cashAccountType: sourceAcc.accountType }),
            creditKes: amount,
            memo: `${sourceAcc.name} (${effectiveRef})`,
          },
        ],
      });
    } else {
      if (existing.requestType === MoneyRequestType.EXPENSE_PAYOUT) {
        const expCode = await nextExpenseCode(tx);
        await tx.expenseRecord.create({
          data: {
            code: expCode,
            category: existing.expenseCategory || 'branch_ops',
            description: `${existing.requestNumber}: ${existing.reason}`,
            amountKes: amount,
            recordedByName: actor.name,
            expenseDate: now,
            branchId,
          },
        });
      }

      const txCode = await nextCashTxCode(tx);
      const cashTx = await tx.cashTransaction.create({
        data: {
          txCode,
          direction: CashDirection.OUT,
          category: existing.requestType,
          status: DocumentStatus.COMPLETED,
          amountKes: amount,
          cashAccountId: sourceAcc.id,
          branchId,
          counterparty: existing.payeeName ?? 'Approved Payee',
          referenceCode: effectiveRef,
          description: `${existing.requestNumber} (${existing.requestType}): ${existing.reason}`,
          submittedById: existing.requestedById,
          submittedByName: existing.requestedByName,
          submittedByRole: Role.FINANCE,
          submittedAt: existing.requestedAt,
          reviewedByName: existing.directorDecisionByName ?? 'Director',
          reviewedAt: existing.directorDecisionAt ?? now,
        },
      });
      resultingCashTxId = cashTx.id;

      const ledger = await tx.financialLedgerEntry.create({
        data: {
          entryType: LedgerEntryType.EXPENSE,
          referenceCode: existing.requestNumber,
          amountKes: amount,
          branchId,
          cashAccountId: sourceAcc.id,
          moneyRequestId: existing.id,
          createdById: actor.sub,
          createdByName: actor.name,
          note: `${existing.requestType} to ${existing.payeeName || 'Payee'}: ${existing.reason}`,
        },
      });
      resultingLedgerId = ledger.id;

      await postDoubleEntry(tx, {
        sourceType: 'MONEY_REQUEST_PAYOUT',
        sourceId: existing.id,
        referenceCode: existing.requestNumber,
        description: `${existing.requestType} to ${existing.payeeName || 'Payee'}: ${existing.reason}`,
        branchId,
        createdById: actor.sub,
        createdByName: actor.name,
        lines: [
          {
            accountCode: GL_CODES.OPERATING_EXPENSES,
            debitKes: amount,
            memo: existing.expenseCategory || existing.requestType,
          },
          {
            accountCode: resolveCashGlCode({ cashAccountCode: sourceAcc.code, cashAccountType: sourceAcc.accountType }),
            creditKes: amount,
            memo: `${sourceAcc.name} (${effectiveRef})`,
          },
        ],
      });
    }
  }

  const finalRequest = await tx.moneyRequest.update({
    where: { id: existing.id },
    data: {
      resultingCashTxId,
      resultingLedgerId,
      ...(overrideRef ? { paymentReference: overrideRef.trim().toUpperCase() } : {}),
    },
    include: {
      sourceAccount: { select: { id: true, code: true, name: true, accountType: true, balanceKes: true } },
      targetAccount: { select: { id: true, code: true, name: true, accountType: true, balanceKes: true } },
    },
  });

  await writeAuditLog(tx, {
    actorId: actor.sub,
    actorRole: actor.role,
    actorName: actor.name,
    module: 'reports',
    action: 'MONEY_REQUEST_EXECUTED',
    summary: `Executed ${existing.requestNumber} (${existing.requestType}, KSh ${amount.toLocaleString()}) after Director (${existing.directorDecisionByName}) approval.`,
    oldValue: 'APPROVED',
    newValue: 'EXECUTED',
  });

  await createRoleNotifications(tx, [
    {
      targetRole: Role.ADMIN,
      severity: NotificationSeverity.SUCCESS,
      category: NotificationCategory.FINANCE,
      actorId: actor.sub,
      actorName: actor.name,
      actionLabel: 'View Ledger',
      title: `Money Request Executed: ${existing.requestNumber}`,
      message: `${actor.name} executed ${existing.requestNumber} (KSh ${amount.toLocaleString()} · ${existing.requestType}).`,
      module: 'reports',
      referenceType: 'money_request',
      referenceId: existing.id,
    },
  ]);

  return finalRequest;
}

moneyRequestsRouter.get(
  '/',
  requireRoles(Role.FINANCE, Role.ADMIN),
  async (req, res, next) => {
    try {
      const statusFilter =
        typeof req.query.status === 'string' &&
          Object.values(MoneyRequestStatus).includes(req.query.status as MoneyRequestStatus)
          ? (req.query.status as MoneyRequestStatus)
          : undefined;

      const [requests, ledgerEntries, auditLogs] = await Promise.all([
        prisma.moneyRequest.findMany({
          where: statusFilter ? { status: statusFilter } : undefined,
          include: {
            sourceAccount: { select: { id: true, code: true, name: true, accountType: true, balanceKes: true } },
            targetAccount: { select: { id: true, code: true, name: true, accountType: true, balanceKes: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: 200,
        }),
        prisma.financialLedgerEntry.findMany({
          orderBy: { createdAt: 'desc' },
          take: 150,
        }),
        prisma.auditLog.findMany({
          where: { module: { in: ['reports', 'purchases', 'finance'] } },
          orderBy: { createdAt: 'desc' },
          take: 100,
        }),
      ]);

      const pendingDirectorApprovalCount = requests.filter(
        (r) => r.status === MoneyRequestStatus.PENDING_DIRECTOR_APPROVAL
      ).length;
      const approvedReadyToExecuteCount = requests.filter(
        (r) => r.status === MoneyRequestStatus.APPROVED
      ).length;

      res.json({
        moneyRequests: requests,
        pendingDirectorApprovalCount,
        approvedReadyToExecuteCount,
        ledgerEntries,
        auditLogs,
      });
    } catch (err) {
      next(err);
    }
  }
);

moneyRequestsRouter.post(
  '/',
  requireRoles(Role.FINANCE),
  validateBody(createMoneyRequestSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const input = req.body as z.infer<typeof createMoneyRequestSchema>;

      const created = await prisma.$transaction(async (tx) => {
        await assertPeriodOpen(tx, new Date(), 'submit an outgoing money request');

        let resolvedTargetAccountId = input.targetAccountId ?? null;
        let resolvedAmountKes = input.amountKes;
        let resolvedSupplierInvoiceId = input.supplierInvoiceId ?? null;
        let resolvedPoId = input.purchaseOrderId ?? null;
        let resolvedPaymentDate: Date | null = null;
        let resolvedPayeeName = input.payeeName?.trim() || null;

        if (input.requestType === MoneyRequestType.LPO_TOPUP) {
          const lpoAcc = await tx.cashAccount.findFirst({
            where: {
              active: true,
              OR: [{ accountType: 'LPO_BUDGET' }, { code: 'LPO-BUDGET' }],
            },
          });
          if (!lpoAcc) {
            throw new AppError(404, 'LPO_BUDGET_MISSING', 'LPO Budget account is not configured.');
          }
          resolvedTargetAccountId = resolvedTargetAccountId ?? lpoAcc.id;
          if (resolvedTargetAccountId !== lpoAcc.id) {
            throw new AppError(400, 'INVALID_LPO_TARGET', 'LPO Top-Up must credit the LPO Budget account.');
          }
        } else if (input.requestType === MoneyRequestType.PETTY_CASH_TOPUP) {
          const pettyAcc = await tx.cashAccount.findFirst({
            where: { active: true, code: 'PETTY-CASH' },
          });
          if (!pettyAcc) {
            throw new AppError(404, 'PETTY_CASH_ACCOUNT_MISSING', 'Petty Cash Float account is missing.');
          }
          resolvedTargetAccountId = resolvedTargetAccountId ?? pettyAcc.id;
        }

        if (input.requestType === MoneyRequestType.REVERSAL) {
          if (!input.reversalOfRequestId && !input.reversalOfCashTxId && !input.reversalOfLedgerId) {
            throw new AppError(
              400,
              'REVERSAL_TARGET_REQUIRED',
              'Specify the executed Money Request, Cash Transaction, or Ledger Entry to reverse.'
            );
          }
          if (input.reversalOfRequestId) {
            const origReq = await tx.moneyRequest.findUniqueOrThrow({
              where: { id: input.reversalOfRequestId },
            });
            if (origReq.status !== MoneyRequestStatus.EXECUTED) {
              throw new AppError(409, 'CANNOT_REVERSE_UNEXECUTED', 'Only executed money requests can be reversed.');
            }
            const dup = await tx.moneyRequest.findFirst({
              where: {
                reversalOfRequestId: origReq.id,
                status: { not: MoneyRequestStatus.REJECTED },
              },
            });
            if (dup) {
              throw new AppError(
                409,
                'DUPLICATE_REVERSAL_REQUEST',
                `A reversal request (${dup.requestNumber}) already exists for ${origReq.requestNumber}.`
              );
            }
            resolvedAmountKes = Number(origReq.amountKes);
          } else if (input.reversalOfCashTxId) {
            const origTx = await tx.cashTransaction.findUniqueOrThrow({
              where: { id: input.reversalOfCashTxId },
            });
            if (origTx.status !== DocumentStatus.COMPLETED) {
              throw new AppError(409, 'CANNOT_REVERSE_UNCOMPLETED', 'Only completed cash transactions can be reversed.');
            }
            resolvedAmountKes = Number(origTx.amountKes);
          }
        } else {
          if (!input.sourceAccountId) {
            throw new AppError(400, 'SOURCE_ACCOUNT_REQUIRED', 'Select a source money account.');
          }
          const sourceAcc = await tx.cashAccount.findUnique({ where: { id: input.sourceAccountId } });
          if (!sourceAcc || !sourceAcc.active) {
            throw new AppError(404, 'CASH_ACCOUNT_NOT_FOUND', 'Source money account not found or inactive.');
          }

          if (
            input.requestType === MoneyRequestType.ACCOUNT_TRANSFER ||
            input.requestType === MoneyRequestType.LPO_TOPUP ||
            input.requestType === MoneyRequestType.PETTY_CASH_TOPUP
          ) {
            if (!resolvedTargetAccountId) {
              throw new AppError(400, 'TARGET_ACCOUNT_REQUIRED', 'Select a destination account.');
            }
            if (resolvedTargetAccountId === sourceAcc.id) {
              throw new AppError(400, 'SAME_ACCOUNT', 'Source and destination accounts cannot be identical.');
            }
            const targetAcc = await tx.cashAccount.findUnique({ where: { id: resolvedTargetAccountId } });
            if (!targetAcc || !targetAcc.active) {
              throw new AppError(404, 'TARGET_ACCOUNT_NOT_FOUND', 'Destination account not found or inactive.');
            }
          }

          if (input.paymentDate) {
            const parsedDate = new Date(input.paymentDate);
            if (Number.isNaN(parsedDate.getTime())) {
              throw new AppError(400, 'INVALID_PAYMENT_DATE', 'Enter a valid payment date.');
            }
            await assertPeriodOpen(tx, parsedDate, 'record a supplier payment');
            resolvedPaymentDate = parsedDate;
          }

          if (input.requestType === MoneyRequestType.SUPPLIER_PAYMENT) {
            if (resolvedSupplierInvoiceId) {
              const inv = await tx.supplierInvoice.findUniqueOrThrow({
                where: { id: resolvedSupplierInvoiceId },
                include: { supplier: true },
              });
              const invWf = resolveInvoiceWorkflowStatus(inv);
              if (invWf !== InvoiceWorkflowStatus.APPROVED_FOR_PAYMENT || inv.paidAt) {
                throw new AppError(
                  409,
                  'INVOICE_NOT_READY',
                  `Supplier bill ${inv.voucherNumber} is ${INV_STATUS_PLAIN_LABELS[invWf]}.`
                );
              }
              const invTotal = Number(inv.amountKes);
              const invAlreadyPaid = Number((inv as { paidKes?: unknown }).paidKes ?? 0);
              const remainingInvDue = Number(Math.max(0, invTotal - invAlreadyPaid).toFixed(2));
              const activeInvoiceReqs =
                typeof tx.moneyRequest?.findMany === 'function'
                  ? await tx.moneyRequest.findMany({
                    where: {
                      supplierInvoiceId: inv.id,
                      status: {
                        in: [MoneyRequestStatus.PENDING_DIRECTOR_APPROVAL, MoneyRequestStatus.APPROVED],
                      },
                    },
                    select: { requestNumber: true, amountKes: true },
                  })
                  : [];
              const pendingReqSum = activeInvoiceReqs.reduce((s, r) => s + Number(r.amountKes), 0);
              if (pendingReqSum + resolvedAmountKes > remainingInvDue + 0.01) {
                throw new AppError(
                  409,
                  'OVERPAYMENT_NOT_ALLOWED',
                  `Requested KSh ${resolvedAmountKes.toLocaleString()} plus active pending requests (KSh ${pendingReqSum.toLocaleString()}) exceeds remaining bill balance (KSh ${remainingInvDue.toLocaleString()}) on ${inv.voucherNumber}.`
                );
              }
              resolvedPoId = resolvedPoId ?? inv.poId;
              resolvedPayeeName = resolvedPayeeName || inv.supplier.name;
            } else if (resolvedPoId) {
              const po = await tx.purchaseOrder.findUniqueOrThrow({
                where: { id: resolvedPoId },
                include: { supplier: true },
              });
              const poWf = assertCanRecordPoPayment(po);
              const grnsForPo =
                typeof tx.goodsReceivedNote?.findMany === 'function'
                  ? await tx.goodsReceivedNote.findMany({
                    where: { poId: po.id },
                    select: { poId: true, totalValueKes: true },
                  })
                  : [];
              const receivedVal = grnsForPo
                .filter((g) => !('poId' in g) || g.poId === po.id)
                .reduce((s, g) => s + Number(g.totalValueKes ?? 0), 0);
              const poSummary = computePoSettlementSummary({
                orderedTotalKes: Number(po.totalKes ?? 0),
                receivedValueKes: receivedVal,
                paidKes: Number((po as { paidKes?: unknown }).paidKes ?? 0),
                workflowStatus: poWf,
                shortClosedAt: (po as { shortClosedAt?: Date | string | null }).shortClosedAt ?? null,
              });
              const activePoReqs =
                typeof tx.moneyRequest?.findMany === 'function'
                  ? await tx.moneyRequest.findMany({
                    where: {
                      purchaseOrderId: po.id,
                      status: {
                        in: [MoneyRequestStatus.PENDING_DIRECTOR_APPROVAL, MoneyRequestStatus.APPROVED],
                      },
                    },
                    select: { amountKes: true },
                  })
                  : [];
              const pendingPoReqSum = activePoReqs.reduce((s, r) => s + Number(r.amountKes), 0);
              if (pendingPoReqSum + resolvedAmountKes > poSummary.remainingPayableKes + 0.01) {
                throw new AppError(
                  422,
                  'OVERPAYMENT_NOT_ALLOWED',
                  `Requested KSh ${resolvedAmountKes.toLocaleString()} plus active requests (KSh ${pendingPoReqSum.toLocaleString()}) exceeds remaining payable cap (KSh ${poSummary.remainingPayableKes.toLocaleString()}) on ${po.poNumber}.`
                );
              }
              resolvedPayeeName = resolvedPayeeName || po.supplier.name;
            } else {
              throw new AppError(400, 'SUPPLIER_TARGET_REQUIRED', 'Select an LPO or an approved supplier bill to pay.');
            }
          }

          if (resolvedAmountKes > Number(sourceAcc.balanceKes) + 0.01) {
            throw new AppError(
              409,
              'TRANSFER_EXCEEDS_SOURCE_BALANCE',
              `Requested amount KSh ${resolvedAmountKes.toLocaleString()} exceeds ${sourceAcc.name} balance (KSh ${Number(sourceAcc.balanceKes).toLocaleString()}).`
            );
          }
        }

        const requestNumber = await nextMoneyRequestNumber(tx);
        const saved = await tx.moneyRequest.create({
          data: {
            requestNumber,
            requestType: input.requestType,
            status: MoneyRequestStatus.PENDING_DIRECTOR_APPROVAL,
            amountKes: resolvedAmountKes,
            reason: input.reason,
            payeeName: resolvedPayeeName,
            paymentMethod: (input.paymentMethod as PaymentMode | undefined) ?? null,
            paymentReference: input.paymentReference?.trim().toUpperCase() || null,
            ...(resolvedPaymentDate ? { paymentDate: resolvedPaymentDate } : {}),
            supplierInvoiceId: resolvedSupplierInvoiceId,
            purchaseOrderId: resolvedPoId,
            clientDebtId: input.clientDebtId ?? null,
            expenseCategory: input.expenseCategory ?? null,
            branchId: input.branchId ?? actor.branchId,
            reversalOfRequestId: input.reversalOfRequestId ?? null,
            reversalOfLedgerId: input.reversalOfLedgerId ?? null,
            reversalOfCashTxId: input.reversalOfCashTxId ?? null,
            sourceAccountId: input.sourceAccountId ?? null,
            targetAccountId: resolvedTargetAccountId,
            requestedById: actor.sub,
            requestedByName: actor.name,
            requestedAt: new Date(),
          },
          include: {
            sourceAccount: { select: { id: true, code: true, name: true, accountType: true, balanceKes: true } },
            targetAccount: { select: { id: true, code: true, name: true, accountType: true, balanceKes: true } },
          },
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'reports',
          action: 'MONEY_REQUEST_CREATED',
          summary: `Submitted ${requestNumber} (${input.requestType}, KSh ${resolvedAmountKes.toLocaleString()}) awaiting Director approval. Reason: ${input.reason}`,
          oldValue: 'No balance change yet',
          newValue: 'PENDING_DIRECTOR_APPROVAL',
        });

        await createRoleNotifications(tx, [
          {
            targetRole: Role.ADMIN,
            severity: NotificationSeverity.ACTION_REQUIRED,
            category: NotificationCategory.FINANCE,
            actorId: actor.sub,
            actorName: actor.name,
            actionLabel: 'Review Pending Approval',
            title: `Director Approval Needed: ${requestNumber}`,
            message: `${actor.name} requested ${input.requestType} for KSh ${resolvedAmountKes.toLocaleString()}: "${input.reason}". Zero funds moved yet.`,
            module: 'reports',
            referenceType: 'money_request',
            referenceId: saved.id,
          },
        ]);

        return saved;
      });

      res.status(201).json({ moneyRequest: created });
    } catch (err) {
      next(err);
    }
  }
);

moneyRequestsRouter.patch('/:id', async (_req, _res, next) => {
  next(
    new AppError(
      409,
      'REQUEST_IMMUTABLE',
      'Money requests cannot be edited after submission. Reject or create a new request instead.'
    )
  );
});

moneyRequestsRouter.delete('/:id', async (_req, _res, next) => {
  next(
    new AppError(
      409,
      'DELETION_FORBIDDEN',
      'Money requests and ledger entries cannot be deleted. Submit a REVERSAL request for Director approval instead.'
    )
  );
});

moneyRequestsRouter.post(
  '/:id/decision',
  validateBody(decideMoneyRequestSchema),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;
      const { decision, rejectionReason } = req.body as z.infer<typeof decideMoneyRequestSchema>;

      if (decision === 'REJECTED' && (!rejectionReason || rejectionReason.trim().length < 3)) {
        throw new AppError(
          400,
          'REJECTION_REASON_REQUIRED',
          'A clear rejection reason is required when rejecting a money request.'
        );
      }

      const updated = await prisma.$transaction(async (tx) => {
        await lockRowForUpdate(tx, 'MoneyRequest', id);
        const existing = await tx.moneyRequest.findUniqueOrThrow({
          where: { id },
        });

        // Strict segregation: nobody can approve their own request
        if (existing.requestedById === actor.sub) {
          throw new AppError(
            403,
            'SELF_APPROVAL_FORBIDDEN',
            'Nobody can approve or decide their own money request.'
          );
        }
        if (actor.role !== Role.ADMIN) {
          throw new AppError(
            403,
            'DIRECTOR_ONLY',
            'Only the Director (ADMIN) can approve or reject outgoing money requests.'
          );
        }
        if (existing.status !== MoneyRequestStatus.PENDING_DIRECTOR_APPROVAL) {
          throw new AppError(
            409,
            'REQUEST_IMMUTABLE',
            `Request ${existing.requestNumber} is already ${existing.status} and cannot be modified or re-decided.`
          );
        }

        const now = new Date();
        const saved = await tx.moneyRequest.update({
          where: { id: existing.id },
          data: {
            status:
              decision === 'APPROVED'
                ? MoneyRequestStatus.APPROVED
                : MoneyRequestStatus.REJECTED,
            directorDecisionById: actor.sub,
            directorDecisionByName: actor.name,
            directorDecisionAt: now,
            rejectionReason: decision === 'REJECTED' ? rejectionReason!.trim() : null,
          },
          include: {
            sourceAccount: { select: { id: true, code: true, name: true, accountType: true, balanceKes: true } },
            targetAccount: { select: { id: true, code: true, name: true, accountType: true, balanceKes: true } },
          },
        });

        // NOTE: Zero CashAccount balance mutation happens here — Finance must execute next!
        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'reports',
          action: decision === 'APPROVED' ? 'MONEY_REQUEST_APPROVED' : 'MONEY_REQUEST_REJECTED',
          summary: `Director ${actor.name} ${decision.toLowerCase()} ${existing.requestNumber} (KSh ${Number(existing.amountKes).toLocaleString()}).${decision === 'REJECTED' ? ` Reason: ${rejectionReason!.trim()}` : ' Ready for Finance execution.'}`,
          oldValue: 'PENDING_DIRECTOR_APPROVAL',
          newValue: saved.status,
        });

        await createRoleNotifications(tx, [
          {
            targetRole: Role.FINANCE,
            severity:
              decision === 'APPROVED'
                ? NotificationSeverity.ACTION_REQUIRED
                : NotificationSeverity.WARNING,
            category: NotificationCategory.FINANCE,
            actorId: actor.sub,
            actorName: actor.name,
            actionLabel: decision === 'APPROVED' ? 'Execute Request' : 'View Rejected',
            title:
              decision === 'APPROVED'
                ? `Approved to Execute: ${existing.requestNumber}`
                : `Rejected by Director: ${existing.requestNumber}`,
            message:
              decision === 'APPROVED'
                ? `Director ${actor.name} approved ${existing.requestNumber} (KSh ${Number(existing.amountKes).toLocaleString()}). Execute payout/transfer now.`
                : `Director ${actor.name} rejected ${existing.requestNumber}: "${rejectionReason!.trim()}".`,
            module: 'reports',
            referenceType: 'money_request',
            referenceId: existing.id,
          },
        ]);

        return saved;
      });

      res.json({ moneyRequest: updated });
    } catch (err) {
      next(err);
    }
  }
);

moneyRequestsRouter.post(
  '/:id/execute',
  requireRoles(Role.FINANCE),
  validateBody(executeMoneyRequestSchema),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;
      const body = req.body as z.infer<typeof executeMoneyRequestSchema>;

      const executed = await prisma.$transaction((tx) =>
        executeApprovedMoneyRequestTx(tx, id, actor, body.paymentReference)
      );

      res.json({ moneyRequest: executed });
    } catch (err) {
      next(err);
    }
  }
);
