import { LedgerEntryType, PaymentMode, Role } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { writeAuditLog } from '../lib/audit.js';
import {
  initiateDarajaStkPush,
  normalizeKenyanPhone,
  parseDarajaCallback,
  type ParsedDarajaCallback,
} from '../lib/daraja.js';
import { prisma } from '../lib/prisma.js';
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

    const paidAmount = parsed.amountKes ?? Number(stkReq.amountKes);
    const receiptCode =
      parsed.mpesaReceiptNumber ||
      `UBK${Date.now().toString(36).slice(-7).toUpperCase()}`;

    const customer = await tx.customer.findUniqueOrThrow({
      where: { id: stkReq.customerId },
    });
    const oldBal = Number(customer.currentBalanceKes);
    const newBal = Math.max(0, Number((oldBal - paidAmount).toFixed(2)));
    const clearedArrears = newBal <= 0 || paidAmount >= oldBal * 0.5;

    const payCount = await tx.paymentRecord.count();
    const receiptNumber = `VB-RCP-2026-${String(1107 + payCount).padStart(4, '0')}`;

    const payment = await tx.paymentRecord.create({
      data: {
        receiptNumber,
        customerId: customer.id,
        orderId: stkReq.orderId || undefined,
        amountKes: paidAmount,
        method: PaymentMode.MPESA,
        referenceCode: receiptCode,
        paymentType: 'account_settlement',
        recordedById: stkReq.recordedById,
        note: `M-Pesa Daraja STK Push (${stkReq.phoneNumber})`,
        mpesaMetadata: parsed as unknown as object,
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
        amountKes: paidAmount,
        customerId: customer.id,
        branchId: customer.branchId,
        note: `Daraja STK ${receiptCode}`,
      },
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

    await writeAuditLog(tx, {
      actorId: stkReq.recordedById,
      actorRole: Role.CASHIER,
      actorName: 'M-Pesa Daraja Webhook',
      module: 'payments',
      action: 'MPESA_CALLBACK_RECONCILED',
      summary: `Reconciled M-Pesa ${receiptCode} (${receiptNumber}) for ${customer.name} — KSh ${paidAmount.toLocaleString()}.`,
      oldValue: `Balance KSh ${oldBal.toLocaleString()}`,
      newValue: `Balance KSh ${newBal.toLocaleString()}`,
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
    if (
      env.MPESA_CALLBACK_TOKEN &&
      req.query.token !== env.MPESA_CALLBACK_TOKEN &&
      req.headers['x-mpesa-callback-token'] !== env.MPESA_CALLBACK_TOKEN
    ) {
      throw new AppError(403, 'FORBIDDEN_WEBHOOK', 'Invalid M-Pesa webhook token.');
    }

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

