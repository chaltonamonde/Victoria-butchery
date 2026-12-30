import { ButcheryMpesaPromptStatus, RetailButcheryStatus, Role } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { writeAuditLog } from '../lib/audit.js';
import {
  assertMpesaWebhookAuthorized,
  initiateDarajaStkPush,
  normalizeKenyanPhone,
  parseDarajaCallback,
  queryDarajaStkPushStatus,
} from '../lib/daraja.js';
import { prisma } from '../lib/prisma.js';
import { requireCapability } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { validateBody } from '../middleware/validate.js';

export const butcheryMpesaCallbackRouter = Router();
export const butcheryMpesaRouter = Router();

const initBuyGoodsStkSchema = z.object({
  branchId: z.string().trim().min(1).optional(),
  phoneNumber: z.string().trim().min(9).max(24),
  amountKes: z.number().positive().max(500_000),
});

const simulatePromptSchema = z.object({
  checkoutRequestId: z.string().trim().min(4),
  succeed: z.boolean().default(true),
});

function formatPrompt(p: {
  id: string;
  branchId: string;
  checkoutRequestId: string;
  merchantRequestId: string;
  phone254: string;
  amountKes: unknown;
  tillNumber: string;
  storeNumber: string;
  transactionType: string;
  mpesaMode: string;
  simulated: boolean;
  status: ButcheryMpesaPromptStatus;
  mpesaReceiptCode: string | null;
  resultDesc: string | null;
  customerMessage: string | null;
  linkedSaleId: string | null;
  requestedByName: string;
  confirmedAt: Date | null;
  createdAt: Date;
}) {
  return {
    id: p.id,
    branchId: p.branchId,
    checkoutRequestId: p.checkoutRequestId,
    merchantRequestId: p.merchantRequestId,
    phone254: p.phone254,
    amountKes: Number(p.amountKes),
    tillNumber: p.tillNumber,
    storeNumber: p.storeNumber,
    transactionType: p.transactionType,
    mpesaMode: p.mpesaMode,
    simulated: p.simulated,
    status: p.status,
    mpesaReceiptCode: p.mpesaReceiptCode,
    resultDesc: p.resultDesc,
    customerMessage: p.customerMessage,
    linkedSaleId: p.linkedSaleId,
    requestedByName: p.requestedByName,
    confirmedAt: p.confirmedAt ? p.confirmedAt.toISOString() : null,
    createdAt: p.createdAt.toISOString(),
  };
}

async function resolveBranchForMpesa(
  actor: { role: Role; branchId: string },
  requestedBranchId?: string
) {
  const isSalespersonLocked = actor.role === Role.BUTCHERY_SALESPERSON;
  let targetBranchId = isSalespersonLocked ? actor.branchId : requestedBranchId;
  if (!targetBranchId) {
    const mainCfg = await prisma.butcheryBranchConfig.findFirst({
      where: { isMainButchery: true },
      select: { branchId: true },
    });
    targetBranchId = mainCfg?.branchId ?? actor.branchId;
  }
  const branch = await prisma.branch.findUnique({
    where: { id: targetBranchId },
    include: { butcheryConfig: true },
  });
  if (!branch) {
    throw new AppError(404, 'BRANCH_NOT_FOUND', 'Target retail branch was not found.');
  }
  if (branch.butcheryConfig?.retailStatus !== RetailButcheryStatus.ACTIVE) {
    throw new AppError(
      400,
      'BRANCH_NOT_ACTIVE',
      `${branch.name} is not active for M-Pesa Till prompts.`
    );
  }
  return branch;
}

// Public Daraja callback route (secured by shared fail-closed MPESA_CALLBACK_TOKEN check)
butcheryMpesaCallbackRouter.post('/mpesa/callback', async (req, res, next) => {
  try {
    assertMpesaWebhookAuthorized(req);

    const parsed = parseDarajaCallback(req.body);
    await prisma.$transaction(async (tx) => {
      const existing = await tx.butcheryMpesaPrompt.findUnique({
        where: { checkoutRequestId: parsed.checkoutRequestId },
      });

      if (!existing) {
        return;
      }

      // Never overwrite an already-CONFIRMED prompt with a failure or different outcome;
      // only allow filling a missing receipt code on an idempotent duplicate success callback.
      if (existing.status === ButcheryMpesaPromptStatus.CONFIRMED) {
        if (!existing.mpesaReceiptCode && parsed.resultCode === 0 && parsed.mpesaReceiptNumber) {
          await tx.butcheryMpesaPrompt.update({
            where: { id: existing.id },
            data: { mpesaReceiptCode: parsed.mpesaReceiptNumber },
          });
        }
        return;
      }

      if (existing.status !== ButcheryMpesaPromptStatus.PENDING) {
        return;
      }

      if (
        parsed.resultCode === 0 &&
        parsed.amountKes !== undefined &&
        Math.abs(parsed.amountKes - Number(existing.amountKes)) > 1
      ) {
        await tx.butcheryMpesaPrompt.update({
          where: { id: existing.id },
          data: {
            status: ButcheryMpesaPromptStatus.FAILED,
            mpesaReceiptCode: null,
            resultDesc: `Amount mismatch: expected KES ${Number(existing.amountKes)}, received KES ${parsed.amountKes}.`,
            confirmedAt: null,
          },
        });
        return;
      }

      const succeeded = parsed.resultCode === 0;
      const updateManyFn = (tx.butcheryMpesaPrompt as {
        updateMany?: (args: unknown) => Promise<{ count: number }>;
      }).updateMany;
      if (typeof updateManyFn === 'function') {
        const claimed = await updateManyFn({
          where: { id: existing.id, status: ButcheryMpesaPromptStatus.PENDING },
          data: {
            status: succeeded
              ? ButcheryMpesaPromptStatus.CONFIRMED
              : ButcheryMpesaPromptStatus.FAILED,
            mpesaReceiptCode: succeeded
              ? parsed.mpesaReceiptNumber || existing.mpesaReceiptCode
              : null,
            resultDesc: parsed.resultDesc,
            confirmedAt: succeeded ? existing.confirmedAt ?? new Date() : null,
          },
        });
        if (claimed.count === 0) return;
      } else {
        await tx.butcheryMpesaPrompt.update({
          where: { id: existing.id },
          data: {
            status: succeeded
              ? ButcheryMpesaPromptStatus.CONFIRMED
              : ButcheryMpesaPromptStatus.FAILED,
            mpesaReceiptCode: succeeded
              ? parsed.mpesaReceiptNumber || existing.mpesaReceiptCode
              : null,
            resultDesc: parsed.resultDesc,
            confirmedAt: succeeded ? existing.confirmedAt ?? new Date() : null,
          },
        });
      }
    });

    res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
  } catch (err) {
    next(err);
  }
});

butcheryMpesaRouter.get(
  '/mpesa/prompts',
  requireCapability('canOperateButcheryPos'),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const requestedBranchId =
        typeof req.query.branchId === 'string' && req.query.branchId.trim()
          ? req.query.branchId.trim()
          : undefined;
      const branch = await resolveBranchForMpesa(actor, requestedBranchId);

      const prompts = await prisma.butcheryMpesaPrompt.findMany({
        where: { branchId: branch.id },
        orderBy: { createdAt: 'desc' },
        take: 20,
      });

      res.json({ prompts: prompts.map(formatPrompt) });
    } catch (err) {
      next(err);
    }
  }
);

butcheryMpesaRouter.post(
  '/mpesa/stk-push',
  requireCapability('canOperateButcheryPos'),
  validateBody(initBuyGoodsStkSchema),
  async (req, res, next) => {
    try {
      const data = req.body as z.infer<typeof initBuyGoodsStkSchema>;
      const actor = req.user!;
      const branch = await resolveBranchForMpesa(actor, data.branchId);
      const phone254 = normalizeKenyanPhone(data.phoneNumber);
      const amountKes = Math.round(data.amountKes * 100) / 100;

      const cfg = branch.butcheryConfig;
      const mpesaMode = cfg?.mpesaMode === 'LIVE' ? 'LIVE' : 'SANDBOX';
      const forceSandbox = mpesaMode !== 'LIVE';
      const tillNumber = cfg?.mpesaTillNumber || '174379';
      const storeNumber = cfg?.mpesaStoreNumber || tillNumber;
      const transactionType = 'CustomerBuyGoodsOnline' as const;

      let baseCallback = '';
      if (env.MPESA_CALLBACK_URL) {
        try {
          baseCallback = new URL('/api/butchery/mpesa/callback', env.MPESA_CALLBACK_URL).toString();
        } catch {
          baseCallback = env.MPESA_CALLBACK_URL.replace(
            /\/api\/payments\/mpesa\/callback.*$/i,
            '/api/butchery/mpesa/callback'
          );
        }
      }

      const stk = await initiateDarajaStkPush({
        phone254,
        amountKes,
        accountReference: `${branch.code}-POS`,
        transactionDesc: `${branch.code} Meat`,
        transactionTypeOverride: transactionType,
        businessShortCodeOverride: forceSandbox ? '174379' : storeNumber,
        partyBOverride: forceSandbox ? '174379' : tillNumber,
        callbackUrlOverride: baseCallback || undefined,
        forceSandbox,
      });

      const prompt = await prisma.$transaction(async (tx) => {
        const created = await tx.butcheryMpesaPrompt.create({
          data: {
            branchId: branch.id,
            checkoutRequestId: stk.checkoutRequestId,
            merchantRequestId: stk.merchantRequestId,
            phone254,
            amountKes,
            tillNumber,
            storeNumber,
            transactionType,
            mpesaMode,
            simulated: stk.simulated,
            status: ButcheryMpesaPromptStatus.PENDING,
            customerMessage: stk.customerMessage,
            requestedById: actor.sub,
            requestedByName: actor.name,
          },
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'butchery',
          action: 'BUTCHERY_MPESA_STK_INITIATED',
          summary: `${branch.code}: sent BuyGoods (${mpesaMode}) STK push KES ${amountKes.toLocaleString()} to ${phone254}.`,
          oldValue: 'Pending Counter Checkout',
          newValue: `${created.checkoutRequestId} · Till ${tillNumber}`,
        });

        return created;
      });

      res.status(201).json({ prompt: formatPrompt(prompt) });
    } catch (err) {
      next(err);
    }
  }
);

butcheryMpesaRouter.get(
  '/mpesa/prompts/:checkoutRequestId',
  requireCapability('canOperateButcheryPos'),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const { checkoutRequestId } = req.params;

      let prompt = await prisma.butcheryMpesaPrompt.findUnique({
        where: { checkoutRequestId },
      });
      if (!prompt) {
        throw new AppError(404, 'MPESA_PROMPT_NOT_FOUND', 'M-Pesa prompt record not found.');
      }
      if (actor.role === Role.BUTCHERY_SALESPERSON && prompt.branchId !== actor.branchId) {
        throw new AppError(403, 'BRANCH_MISMATCH', 'Cannot access another branch M-Pesa prompt.');
      }

      if (prompt.status === ButcheryMpesaPromptStatus.PENDING && !prompt.simulated) {
        try {
          const query = await queryDarajaStkPushStatus(prompt.checkoutRequestId, {
            forceSandbox: prompt.mpesaMode !== 'LIVE',
            businessShortCodeOverride: prompt.storeNumber,
          });
          if (query.status === 'FAILED') {
            prompt = await prisma.butcheryMpesaPrompt.update({
              where: { id: prompt.id },
              data: {
                status: ButcheryMpesaPromptStatus.FAILED,
                resultDesc: query.resultDesc,
                confirmedAt: null,
              },
            });
          } else if (query.status === 'COMPLETED') {
            // Defer final CONFIRMED status to Daraja callback with authoritative MpesaReceiptNumber
            // unless prompt has already been confirmed by webhook; expose descriptive note safely.
            prompt = {
              ...prompt,
              resultDesc:
                prompt.resultDesc ||
                'M-Pesa PIN entered; awaiting final Safaricom BuyGoods receipt confirmation.',
            };
          }
        } catch {
          // Keep PENDING if Daraja sandbox query is still processing
        }
      }

      res.json({ prompt: formatPrompt(prompt) });
    } catch (err) {
      next(err);
    }
  }
);

butcheryMpesaRouter.post(
  '/mpesa/simulate',
  requireCapability('canOperateButcheryPos'),
  validateBody(simulatePromptSchema),
  async (req, res, next) => {
    try {
      if (!env.MPESA_SIMULATOR_ENABLED) {
        throw new AppError(403, 'SIMULATOR_DISABLED', 'M-Pesa simulator is disabled in production.');
      }
      const data = req.body as z.infer<typeof simulatePromptSchema>;
      const actor = req.user!;

      const existing = await prisma.butcheryMpesaPrompt.findUnique({
        where: { checkoutRequestId: data.checkoutRequestId },
      });
      if (!existing) {
        throw new AppError(404, 'MPESA_PROMPT_NOT_FOUND', 'M-Pesa prompt not found.');
      }
      if (actor.role === Role.BUTCHERY_SALESPERSON && existing.branchId !== actor.branchId) {
        throw new AppError(403, 'BRANCH_MISMATCH', 'Cannot simulate another branch M-Pesa prompt.');
      }
      if (existing.mpesaMode !== 'SANDBOX') {
        throw new AppError(
          400,
          'SIMULATION_SANDBOX_ONLY',
          'M-Pesa prompt simulation is strictly limited to SANDBOX mode.'
        );
      }

      if (existing.status === ButcheryMpesaPromptStatus.CONFIRMED) {
        res.json({ prompt: formatPrompt(existing) });
        return;
      }

      const receiptCode = data.succeed
        ? `SBX${Date.now().toString(36).slice(-5).toUpperCase()}${Math.random()
          .toString(36)
          .slice(2, 5)
          .toUpperCase()}`
        : null;

      const updated = await prisma.$transaction(async (tx) => {
        const saved = await tx.butcheryMpesaPrompt.update({
          where: { id: existing.id },
          data: {
            status: data.succeed
              ? ButcheryMpesaPromptStatus.CONFIRMED
              : ButcheryMpesaPromptStatus.CANCELLED,
            mpesaReceiptCode: receiptCode,
            resultDesc: data.succeed
              ? 'Sandbox BuyGoods Till payment confirmed.'
              : 'Customer cancelled M-Pesa PIN prompt (Sandbox).',
            confirmedAt: data.succeed ? new Date() : null,
          },
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'butchery',
          action: data.succeed
            ? 'BUTCHERY_MPESA_SANDBOX_CONFIRMED'
            : 'BUTCHERY_MPESA_SANDBOX_CANCELLED',
          summary: `Sandbox BuyGoods prompt ${existing.checkoutRequestId} ${data.succeed ? `confirmed (${receiptCode})` : 'cancelled'}.`,
          oldValue: existing.status,
          newValue: `${saved.status}${receiptCode ? ` · ${receiptCode}` : ''}`,
        });

        return saved;
      });

      res.json({ prompt: formatPrompt(updated) });
    } catch (err) {
      next(err);
    }
  }
);
