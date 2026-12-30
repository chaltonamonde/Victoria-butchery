import {
  LedgerEntryType,
  NotificationCategory,
  NotificationSeverity,
  PaymentMode,
  Prisma,
  Role,
} from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { writeAuditLog } from '../lib/audit.js';
import { createRoleNotification, createRoleNotifications } from '../lib/notifications.js';
import {
  assertMpesaWebhookAuthorized,
  formatDarajaTimestamp,
  initiateDarajaStkPush,
  normalizeKenyanPhone,
  parseDarajaC2bConfirmation,
  parseDarajaCallback,
  queryDarajaStkPushStatus,
  type ParsedDarajaCallback,
} from '../lib/daraja.js';
import { assertPeriodOpen } from '../lib/financialPeriods.js';
import { prisma } from '../lib/prisma.js';
import { nextReceiptNumber } from '../lib/sequences.js';
import { requireAuth, requireCapability } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { validateBody } from '../middleware/validate.js';

export const mpesaRouter = Router();

const stkPushSchema = z.object({
  customerId: z.string().min(1),
  orderId: z.string().optional(),
  phoneNumber: z.string().min(9).max(20),
  amountKes: z.number().positive(),
});

const simulateSchema = z.object({
  checkoutRequestId: z.string().min(1),
  succeed: z.boolean().default(true),
});

const c2bMatchSchema = z.object({
  customerId: z.string().min(1),
  orderId: z.string().optional(),
  note: z.string().max(300).optional(),
});

const c2bSimulateSchema = z.object({
  billRefNumber: z.string().min(1).max(60),
  payerName: z.string().min(2).max(100),
  msisdn: z.string().min(9).max(20),
  amountKes: z.number().positive(),
});

async function postReconciledMpesaReceipt(
  tx: Prisma.TransactionClient,
  params: {
    customerId: string;
    orderId?: string;
    amountKes: number;
    referenceCode: string;
    recordedById: string;
    actorRole: Role;
    actorName: string;
    note: string;
    ledgerNote: string;
    auditAction: string;
    metadata?: unknown;
  }
) {
  const normalizedRef = params.referenceCode.trim().toUpperCase();
  if (typeof tx.paymentRecord?.findFirst === 'function') {
    const dup = await tx.paymentRecord.findFirst({
      where: { method: PaymentMode.MPESA, referenceCode: normalizedRef },
    });
    if (dup) {
      throw new AppError(
        409,
        'DUPLICATE_PAYMENT_REFERENCE',
        `M-Pesa reference ${normalizedRef} was already reconciled (${dup.receiptNumber}).`
      );
    }
  }

  await assertPeriodOpen(tx, new Date(), 'reconcile an M-Pesa receipt');

  const customer = await tx.customer.findUniqueOrThrow({
    where: { id: params.customerId },
  });
  const oldBal = Number(customer.currentBalanceKes);
  // Approved Q1 policy: allow negative currentBalanceKes as Prepaid Credit Wallet;
  // overdueDays only resets once balance clears to KSh 0 or below.
  const newBal = Number((oldBal - params.amountKes).toFixed(2));
  const clearedArrears = newBal <= 0;

  const receiptNumber = await nextReceiptNumber(tx);

  const payment = await tx.paymentRecord.create({
    data: {
      receiptNumber,
      customerId: customer.id,
      orderId: params.orderId || undefined,
      amountKes: params.amountKes,
      method: PaymentMode.MPESA,
      referenceCode: normalizedRef,
      paymentType: 'account_settlement',
      recordedById: params.recordedById,
      note: params.note,
      ...(params.metadata !== undefined ? { mpesaMetadata: params.metadata as object } : {}),
    },
  });

  await tx.customer.update({
    where: { id: customer.id },
    data: {
      currentBalanceKes: newBal,
      overdueDays: clearedArrears ? 0 : customer.overdueDays,
    },
  });

  await tx.financialLedgerEntry.create({
    data: {
      entryType: LedgerEntryType.PAYMENT_RECEIPT,
      referenceCode: receiptNumber,
      amountKes: params.amountKes,
      customerId: customer.id,
      branchId: customer.branchId,
      note: params.ledgerNote,
    },
  });

  await writeAuditLog(tx, {
    actorId: params.recordedById,
    actorRole: params.actorRole,
    actorName: params.actorName,
    module: 'payments',
    action: params.auditAction,
    summary: `Reconciled M-Pesa ${params.referenceCode} (${receiptNumber}) for ${customer.name} — KSh ${params.amountKes.toLocaleString()}.`,
    oldValue: `Balance KSh ${oldBal.toLocaleString()}`,
    newValue: `Balance KSh ${newBal.toLocaleString()}`,
  });

  return { payment, newBalanceKes: newBal };
}

export async function reconcileMpesaCallback(parsed: ParsedDarajaCallback) {
  return prisma.$transaction(async (tx) => {
    const stkReq = await tx.mpesaStkRequest.findUnique({
      where: { checkoutRequestId: parsed.checkoutRequestId },
    });

    if (!stkReq) {
      return { status: 'NOT_FOUND' as const };
    }

    if (stkReq.status !== 'PENDING') {
      return { status: 'ALREADY_PROCESSED' as const, stkReq };
    }

    if (typeof tx.mpesaStkRequest.updateMany === 'function') {
      const claim = await tx.mpesaStkRequest.updateMany({
        where: { id: stkReq.id, status: 'PENDING' },
        data: { status: parsed.resultCode === 0 ? 'PROCESSING' : 'FAILED' },
      });
      if (claim.count === 0) {
        return { status: 'ALREADY_PROCESSED' as const, stkReq };
      }
    }

    if (parsed.resultCode !== 0) {
      const failed = await tx.mpesaStkRequest.update({
        where: { id: stkReq.id },
        data: {
          status: 'FAILED',
          resultCode: parsed.resultCode,
          resultDesc: parsed.resultDesc,
          rawCallbackPayload: parsed as unknown as object,
        },
      });

      await writeAuditLog(tx, {
        actorId: stkReq.recordedById,
        actorRole: Role.CASHIER,
        actorName: 'M-Pesa Daraja Webhook',
        module: 'payments',
        action: 'MPESA_STK_FAILED',
        summary: `STK ${stkReq.checkoutRequestId} failed (${parsed.resultCode}: ${parsed.resultDesc}).`,
        oldValue: 'PENDING',
        newValue: 'FAILED',
      });

      return { status: 'FAILED' as const, stkReq: failed };
    }

    const expectedAmount = Number(stkReq.amountKes);
    if (
      parsed.amountKes !== undefined &&
      Math.abs(parsed.amountKes - expectedAmount) > 1
    ) {
      const mismatch = await tx.mpesaStkRequest.update({
        where: { id: stkReq.id },
        data: {
          status: 'FAILED',
          resultCode: -1,
          resultDesc: `Amount mismatch: expected KSh ${expectedAmount}, callback sent KSh ${parsed.amountKes}.`,
          rawCallbackPayload: parsed as unknown as object,
        },
      });

      await writeAuditLog(tx, {
        actorId: stkReq.recordedById,
        actorRole: Role.CASHIER,
        actorName: 'M-Pesa Daraja Webhook',
        module: 'payments',
        action: 'MPESA_AMOUNT_MISMATCH',
        summary: `Rejected STK ${stkReq.checkoutRequestId}: expected KSh ${expectedAmount}, received KSh ${parsed.amountKes}.`,
        oldValue: `KSh ${expectedAmount}`,
        newValue: `KSh ${parsed.amountKes}`,
      });

      return { status: 'FAILED' as const, stkReq: mismatch };
    }

    const paidAmount = parsed.amountKes ?? expectedAmount;
    const receiptCode =
      parsed.mpesaReceiptNumber ||
      `UBK${Date.now().toString(36).slice(-7).toUpperCase()}`;

    const { payment, newBalanceKes: newBal } = await postReconciledMpesaReceipt(tx, {
      customerId: stkReq.customerId,
      orderId: stkReq.orderId ?? undefined,
      amountKes: paidAmount,
      referenceCode: receiptCode,
      recordedById: stkReq.recordedById,
      actorRole: Role.CASHIER,
      actorName: 'M-Pesa Daraja Webhook',
      note: `M-Pesa Daraja STK Push (${stkReq.phoneNumber})`,
      ledgerNote: `Daraja STK ${receiptCode}`,
      auditAction: 'MPESA_CALLBACK_RECONCILED',
      metadata: parsed,
    });

    const completed = await tx.mpesaStkRequest.update({
      where: { id: stkReq.id },
      data: {
        status: 'COMPLETED',
        resultCode: 0,
        resultDesc: parsed.resultDesc || 'The service request is processed successfully.',
        mpesaReceiptNumber: receiptCode,
        rawCallbackPayload: parsed as unknown as object,
      },
    });

    return { status: 'COMPLETED' as const, stkReq: completed, payment, newBalanceKes: newBal };
  });
}

mpesaRouter.get(
  '/mpesa/requests',
  requireAuth,
  requireCapability('canRecordPayments'),
  async (_req, res, next) => {
    try {
      const requests = await prisma.mpesaStkRequest.findMany({
        orderBy: { createdAt: 'desc' },
        take: 30,
      });
      res.json({ requests });
    } catch (err) {
      next(err);
    }
  }
);

mpesaRouter.post(
  '/mpesa/stk-push',
  requireAuth,
  requireCapability('canRecordPayments'),
  validateBody(stkPushSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const input = req.body as z.infer<typeof stkPushSchema>;
      const phone254 = normalizeKenyanPhone(input.phoneNumber);

      const customer = await prisma.customer.findUniqueOrThrow({
        where: { id: input.customerId },
      });
      if ((customer as { active?: boolean }).active === false) {
        throw new AppError(409, 'CUSTOMER_INACTIVE', 'Cannot initiate STK Push for an inactive customer.');
      }
      if (input.orderId && typeof prisma.order?.findUnique === 'function') {
        const ord = await prisma.order.findUnique({ where: { id: input.orderId } });
        if (!ord || ord.customerId !== customer.id) {
          throw new AppError(400, 'ORDER_CUSTOMER_MISMATCH', 'Selected order does not belong to this customer.');
        }
      }

      const stkInit = await initiateDarajaStkPush({
        phone254,
        amountKes: input.amountKes,
        accountReference: customer.code,
        transactionDesc: 'VictoriaMeats',
      });

      const record = await prisma.$transaction(async (tx) => {
        const created = await tx.mpesaStkRequest.create({
          data: {
            merchantRequestId: stkInit.merchantRequestId,
            checkoutRequestId: stkInit.checkoutRequestId,
            phoneNumber: phone254,
            amountKes: input.amountKes,
            accountReference: customer.code,
            status: 'PENDING',
            customerId: customer.id,
            orderId: input.orderId,
            recordedById: actor.sub,
          },
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'payments',
          action: 'MPESA_STK_INITIATED',
          summary: `Sent M-Pesa STK Push to ${phone254} for ${customer.name} (KSh ${input.amountKes.toLocaleString()}).`,
          oldValue: 'Initiated',
          newValue: stkInit.checkoutRequestId,
        });

        return created;
      });

      res.status(201).json({
        stkRequest: record,
        simulated: stkInit.simulated,
        customerMessage: stkInit.customerMessage,
      });
    } catch (err) {
      next(err);
    }
  }
);

mpesaRouter.post('/mpesa/callback', async (req, res, next) => {
  try {
    assertMpesaWebhookAuthorized(req);

    const parsed = parseDarajaCallback(req.body);
    await reconcileMpesaCallback(parsed);

    res.status(200).json({
      ResultCode: 0,
      ResultDesc: 'Accepted',
    });
  } catch (err) {
    next(err);
  }
});

mpesaRouter.post(
  '/mpesa/simulate-callback',
  requireAuth,
  requireCapability('canRecordPayments'),
  validateBody(simulateSchema),
  async (req, res, next) => {
    try {
      if (!env.MPESA_SIMULATOR_ENABLED) {
        throw new AppError(403, 'SIMULATOR_DISABLED', 'M-Pesa simulator is disabled in production.');
      }

      const { checkoutRequestId, succeed } = req.body as z.infer<typeof simulateSchema>;
      const existing = await prisma.mpesaStkRequest.findUnique({
        where: { checkoutRequestId },
      });
      if (!existing) {
        throw new AppError(404, 'STK_NOT_FOUND', 'STK request not found.');
      }

      const simulatedCallback: ParsedDarajaCallback = succeed
        ? {
            checkoutRequestId,
            merchantRequestId: existing.merchantRequestId,
            resultCode: 0,
            resultDesc: 'The service request is processed successfully.',
            amountKes: Number(existing.amountKes),
            mpesaReceiptNumber: `SBX${Date.now().toString(36).slice(-7).toUpperCase()}`,
            phoneNumber: existing.phoneNumber,
          }
        : {
            checkoutRequestId,
            merchantRequestId: existing.merchantRequestId,
            resultCode: 1032,
            resultDesc: 'Request cancelled by user.',
          };

      const outcome = await reconcileMpesaCallback(simulatedCallback);
      res.json(outcome);
    } catch (err) {
      next(err);
    }
  }
);

mpesaRouter.post(
  '/mpesa/stk-push/:id/query',
  requireAuth,
  requireCapability('canRecordPayments'),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const existing = await prisma.mpesaStkRequest.findUnique({ where: { id } });
      if (!existing) {
        throw new AppError(404, 'STK_NOT_FOUND', 'STK request not found.');
      }

      if (existing.status !== 'PENDING') {
        res.json({ status: existing.status, stkReq: existing, simulated: false });
        return;
      }

      const queryResult = await queryDarajaStkPushStatus(existing.checkoutRequestId);
      if (queryResult.resultCode !== null) {
        if (queryResult.resultCode !== 0) {
          const outcome = await reconcileMpesaCallback({
            checkoutRequestId: existing.checkoutRequestId,
            merchantRequestId: existing.merchantRequestId,
            resultCode: queryResult.resultCode,
            resultDesc: queryResult.resultDesc,
            phoneNumber: existing.phoneNumber,
          });
          res.json({ ...outcome, simulated: queryResult.simulated });
          return;
        }
        res.json({
          status: 'PENDING',
          verifiedAwaitingCallback: true,
          stkReq: existing,
          resultDesc:
            'M-Pesa PIN entered cleanly; awaiting final Safaricom callback with MpesaReceiptNumber.',
          simulated: queryResult.simulated,
        });
        return;
      }

      res.json({
        status: 'PENDING',
        stkReq: existing,
        resultDesc: queryResult.resultDesc,
        simulated: queryResult.simulated,
      });
    } catch (err) {
      next(err);
    }
  }
);

mpesaRouter.post('/mpesa/c2b-validation', async (req, res, next) => {
  try {
    assertMpesaWebhookAuthorized(req);
    const parsed = parseDarajaC2bConfirmation(req.body);
    if (
      env.MPESA_ENV === 'production' &&
      env.MPESA_SHORTCODE &&
      parsed.businessShortCode !== env.MPESA_SHORTCODE
    ) {
      throw new AppError(403, 'SHORTCODE_MISMATCH', 'Paybill shortcode does not match configured merchant.');
    }
    res.status(200).json({ ResultCode: 0, ResultDesc: 'Accepted' });
  } catch (err) {
    next(err);
  }
});

mpesaRouter.post('/mpesa/c2b-confirmation', async (req, res, next) => {
  try {
    assertMpesaWebhookAuthorized(req);
    const parsed = parseDarajaC2bConfirmation(req.body);
    if (
      env.MPESA_ENV === 'production' &&
      env.MPESA_SHORTCODE &&
      parsed.businessShortCode !== env.MPESA_SHORTCODE
    ) {
      throw new AppError(403, 'SHORTCODE_MISMATCH', 'Paybill shortcode does not match configured merchant.');
    }

    const outcome = await prisma.$transaction(async (tx) => {
      const existing = await tx.mpesaC2bTransaction.findUnique({
        where: { transId: parsed.transId },
      });
      if (existing) {
        return { status: 'ALREADY_PROCESSED' as const, transaction: existing };
      }

      const normalizedRef = parsed.billRefNumber.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
      const customers = await tx.customer.findMany({ where: { active: true } });
      const exactCustomer = customers.find(
        (c) => c.code.replace(/[^a-zA-Z0-9]/g, '').toUpperCase() === normalizedRef
      );

      if (exactCustomer) {
        const systemUser =
          (await tx.staffUser.findFirst({ where: { active: true, role: Role.CASHIER } })) ??
          (await tx.staffUser.findFirst({ where: { active: true, role: Role.ADMIN } })) ??
          (await tx.staffUser.findFirst({ where: { role: Role.CASHIER } }));
        if (!systemUser) {
          throw new AppError(
            500,
            'SYSTEM_CASHIER_MISSING',
            'No active staff user available to attribute automated M-Pesa receipt.'
          );
        }
        const recordedById = systemUser.id;
        const { payment } = await postReconciledMpesaReceipt(tx, {
          customerId: exactCustomer.id,
          amountKes: parsed.transAmount,
          referenceCode: parsed.transId,
          recordedById,
          actorRole: Role.CASHIER,
          actorName: 'M-Pesa C2B Paybill',
          note: `Auto-matched Paybill (${parsed.billRefNumber}) from ${parsed.payerName}`,
          ledgerNote: `Daraja C2B ${parsed.transId}`,
          auditAction: 'MPESA_C2B_AUTO_MATCHED',
          metadata: parsed,
        });

        const saved = await tx.mpesaC2bTransaction.create({
          data: {
            ...parsed,
            status: 'MATCHED',
            matchedCustomerId: exactCustomer.id,
            paymentId: payment.id,
            matchedByName: 'Auto-Matched by Code',
            matchedAt: new Date(),
            rawPayload: req.body as object,
          },
        });
        await createRoleNotifications(tx, [
          {
            targetRole: Role.CASHIER,
            severity: NotificationSeverity.SUCCESS,
            category: NotificationCategory.MPESA,
            actionLabel: 'View M-Pesa',
            title: `M-Pesa Paybill Received & Matched (${parsed.transId})`,
            message: `${exactCustomer.name} paid KSh ${parsed.transAmount.toLocaleString()} via Paybill (${parsed.payerName}). Auto-matched.`,
            module: 'payments',
            referenceType: 'mpesa',
            referenceId: saved.id,
          },
          {
            targetRole: Role.FINANCE,
            severity: NotificationSeverity.SUCCESS,
            category: NotificationCategory.MPESA,
            actionLabel: 'View M-Pesa',
            title: `M-Pesa Paybill Auto-Matched: ${exactCustomer.name}`,
            message: `KSh ${parsed.transAmount.toLocaleString()} (${parsed.transId}) credited to ${exactCustomer.name}.`,
            module: 'payments',
            referenceType: 'mpesa',
            referenceId: saved.id,
          },
        ]);
        return { status: 'MATCHED' as const, transaction: saved, payment };
      }

      const queued = await tx.mpesaC2bTransaction.create({
        data: {
          ...parsed,
          status: 'UNMATCHED',
          rawPayload: req.body as object,
        },
      });
      await createRoleNotifications(tx, [
        {
          targetRole: Role.CASHIER,
          severity: NotificationSeverity.ACTION_REQUIRED,
          category: NotificationCategory.MPESA,
          actionLabel: 'Match Paybill',
          title: `New Unmatched M-Pesa Paybill: KSh ${parsed.transAmount.toLocaleString()}`,
          message: `From ${parsed.payerName} (Ref: "${parsed.billRefNumber}", ${parsed.transId}). Match to a customer now.`,
          module: 'payments',
          referenceType: 'mpesa',
          referenceId: queued.id,
        },
        {
          targetRole: Role.FINANCE,
          severity: NotificationSeverity.ACTION_REQUIRED,
          category: NotificationCategory.MPESA,
          actionLabel: 'Match Paybill',
          title: `Unmatched M-Pesa Slip (${parsed.transId})`,
          message: `KSh ${parsed.transAmount.toLocaleString()} from ${parsed.payerName} waiting in M-Pesa Paybill inbox.`,
          module: 'payments',
          referenceType: 'mpesa',
          referenceId: queued.id,
        },
      ]);
      return { status: 'UNMATCHED' as const, transaction: queued };
    });

    void outcome;
    res.status(200).json({ ResultCode: 0, ResultDesc: 'Accepted' });
  } catch (err) {
    next(err);
  }
});

mpesaRouter.get(
  '/mpesa/c2b-inbox',
  requireAuth,
  requireCapability('canRecordPayments'),
  async (_req, res, next) => {
    try {
      const transactions = await prisma.mpesaC2bTransaction.findMany({
        orderBy: { createdAt: 'desc' },
        take: 40,
      });
      res.json({ transactions });
    } catch (err) {
      next(err);
    }
  }
);

mpesaRouter.post(
  '/mpesa/c2b-inbox/:id/match',
  requireAuth,
  requireCapability('canRecordPayments'),
  validateBody(c2bMatchSchema),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;
      const { customerId, orderId, note } = req.body as z.infer<typeof c2bMatchSchema>;

      const result = await prisma.$transaction(async (tx) => {
        const slip = await tx.mpesaC2bTransaction.findUnique({ where: { id } });
        if (!slip) {
          throw new AppError(404, 'C2B_NOT_FOUND', 'C2B Paybill slip not found.');
        }
        if (slip.status !== 'UNMATCHED') {
          throw new AppError(409, 'C2B_ALREADY_MATCHED', 'Paybill slip has already been reconciled.');
        }
        if (typeof tx.mpesaC2bTransaction.updateMany === 'function') {
          const claim = await tx.mpesaC2bTransaction.updateMany({
            where: { id: slip.id, status: 'UNMATCHED' },
            data: { status: 'MATCHING' },
          });
          if (claim.count === 0) {
            throw new AppError(409, 'C2B_ALREADY_MATCHED', 'Paybill slip has already been reconciled.');
          }
        }
        if (orderId && typeof tx.order?.findUnique === 'function') {
          const ord = await tx.order.findUnique({ where: { id: orderId } });
          if (!ord || ord.customerId !== customerId) {
            throw new AppError(400, 'ORDER_CUSTOMER_MISMATCH', 'Selected order does not belong to this customer.');
          }
        }

        const { payment, newBalanceKes } = await postReconciledMpesaReceipt(tx, {
          customerId,
          orderId,
          amountKes: Number(slip.transAmount),
          referenceCode: slip.transId,
          recordedById: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          note: note?.trim() || `Matched Paybill Ref "${slip.billRefNumber}" (${slip.payerName})`,
          ledgerNote: `C2B Matched ${slip.transId}`,
          auditAction: 'MPESA_C2B_MATCHED',
          metadata: slip.rawPayload ?? { transId: slip.transId, billRefNumber: slip.billRefNumber },
        });

        const matched = await tx.mpesaC2bTransaction.update({
          where: { id: slip.id },
          data: {
            status: 'MATCHED',
            matchedCustomerId: customerId,
            matchedOrderId: orderId || null,
            paymentId: payment.id,
            matchedByName: actor.name,
            matchedAt: new Date(),
          },
        });

        await createRoleNotification(tx, {
          targetRole: Role.FINANCE,
          severity: NotificationSeverity.SUCCESS,
          category: NotificationCategory.MPESA,
          actorId: actor.sub,
          actorName: actor.name,
          actionLabel: 'View Payment',
          title: `M-Pesa Slip Matched: ${slip.transId}`,
          message: `${actor.name} matched KSh ${Number(slip.transAmount).toLocaleString()} (${slip.payerName}) to receipt ${payment.receiptNumber}.`,
          module: 'payments',
          referenceType: 'mpesa',
          referenceId: matched.id,
        });

        return { transaction: matched, payment, newBalanceKes };
      });

      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

mpesaRouter.post(
  '/mpesa/c2b-simulate',
  requireAuth,
  requireCapability('canRecordPayments'),
  validateBody(c2bSimulateSchema),
  async (req, res, next) => {
    try {
      if (!env.MPESA_SIMULATOR_ENABLED) {
        throw new AppError(403, 'SIMULATOR_DISABLED', 'M-Pesa simulator is disabled in production.');
      }
      const input = req.body as z.infer<typeof c2bSimulateSchema>;
      const phone254 = normalizeKenyanPhone(input.msisdn);
      const transId = `SBK${Date.now().toString(36).slice(-7).toUpperCase()}`;
      const transaction = await prisma.mpesaC2bTransaction.create({
        data: {
          transId,
          transTime: formatDarajaTimestamp(),
          transAmount: Number(input.amountKes.toFixed(2)),
          businessShortCode: env.MPESA_SHORTCODE,
          billRefNumber: input.billRefNumber.trim(),
          msisdn: phone254,
          payerName: input.payerName.trim().toUpperCase(),
          status: 'UNMATCHED',
        },
      });
      res.status(201).json({ transaction });
    } catch (err) {
      next(err);
    }
  }
);

