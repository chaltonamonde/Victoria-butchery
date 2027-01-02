import { NotificationCategory, NotificationSeverity, Role } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { writeAuditLog } from '../lib/audit.js';
import { calculateProcessingAllocation } from '../lib/domainRules.js';
import { createRoleNotifications } from '../lib/notifications.js';
import { prisma } from '../lib/prisma.js';
import { hasCapability } from '../lib/rbac.js';
import { lockBatchesForUpdate, nextProcessingRunCode } from '../lib/sequences.js';
import { requireAuth, requireRoles } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { validateBody } from '../middleware/validate.js';

export const processingRouter = Router();

processingRouter.use(requireAuth);

const createRunSchema = z.object({
  inputBatchId: z.string().min(1),
  inputWeightKg: z.number().positive(),
  targetColdRoomId: z.string().min(1).optional(),
  keepInProduction: z.boolean().optional(),
  trimWasteKg: z.number().min(0),
  notes: z.string().max(400).optional(),
  outputs: z
    .array(
      z.object({
        productId: z.string().min(1),
        outputWeightKg: z.number().positive(),
        trayCount: z.number().int().positive(),
      })
    )
    .min(1),
});

processingRouter.get(
  '/runs',
  requireRoles(Role.ADMIN, Role.OPS, Role.PRODUCTION),
  async (req, res, next) => {
  try {
    const canSeeProfit = hasCapability(req.user!.role, 'canViewCompanyProfit');
    const runs = await prisma.processingRun.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        outputs: { include: { product: { select: { sku: true, name: true, unit: true } } } },
        inputProduct: { select: { sku: true, name: true } },
        coldRoom: { select: { id: true, name: true } },
      },
    });
    res.json({
      runs: runs.map((r) => ({
        ...r,
        inputCostTotalKes: canSeeProfit ? r.inputCostTotalKes : 0,
        outputs: r.outputs.map((o) => ({
          ...o,
          allocatedCostPerKg: canSeeProfit ? o.allocatedCostPerKg : 0,
          allocatedTotalKes: canSeeProfit ? o.allocatedTotalKes : 0,
        })),
      })),
    });
  } catch (err) {
    next(err);
  }
});

processingRouter.post(
  '/runs',
  requireRoles(Role.ADMIN, Role.OPS, Role.PRODUCTION),
  validateBody(createRunSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const input = req.body as z.infer<typeof createRunSchema>;

      const createdRun = await prisma.$transaction(async (tx) => {
        await lockBatchesForUpdate(tx, { batchId: input.inputBatchId });
        const rawBatch = await tx.stockBatch.findUniqueOrThrow({
          where: { id: input.inputBatchId },
        });
        if (rawBatch.locationStage !== 'PRODUCTION') {
          throw new AppError(
            403,
            'SUPPLIES_NOT_ISSUED_TO_PRODUCTION',
            'No skipping steps: meat must be issued by Store and confirmed received on the Production floor before processing.'
          );
        }
        const available = Number(rawBatch.remainingKg) - Number(rawBatch.reservedKg);
        if (input.inputWeightKg > available) {
          throw new AppError(
            409,
            'INSUFFICIENT_RAW_BATCH',
            `Input weight (${input.inputWeightKg} kg) exceeds available raw batch (${available.toFixed(1)} kg).`
          );
        }

        const outputDrafts = [];
        for (const out of input.outputs) {
          const prod = await tx.product.findUniqueOrThrow({
            where: { id: out.productId },
            include: { tierPrices: true },
          });
          const keyPrice = prod.tierPrices.find((t) => t.tier === 'KEY_SUPERMARKET');
          const refPrice = keyPrice
            ? Number(keyPrice.priceKes) / Math.max(0.1, Number(prod.unitWeightKg))
            : Number(prod.standardCostPerKg);
          outputDrafts.push({
            productId: out.productId,
            outputWeightKg: out.outputWeightKg,
            trayCount: out.trayCount,
            referencePricePerKg: refPrice,
          });
        }

        const inputCostTotalKes = Math.round(input.inputWeightKg * Number(rawBatch.unitCostPerKg));
        const allocation = calculateProcessingAllocation({
          inputWeightKg: input.inputWeightKg,
          inputCostTotalKes,
          trimWasteKg: input.trimWasteKg,
          outputs: outputDrafts,
        });

        await tx.stockBatch.update({
          where: { id: rawBatch.id },
          data: {
            remainingKg: Math.max(0, Number((Number(rawBatch.remainingKg) - input.inputWeightKg).toFixed(3))),
          },
        });

        const runCode = await nextProcessingRunCode(tx);
        const destColdRoomId = input.targetColdRoomId ?? rawBatch.coldRoomId;
        const outputStage =
          actor.role === Role.PRODUCTION || input.keepInProduction ? 'PRODUCTION' : 'STORE';

        const run = await tx.processingRun.create({
          data: {
            runCode,
            operatorName: actor.name,
            coldRoomId: destColdRoomId,
            inputBatchId: rawBatch.id,
            inputProductId: rawBatch.productId,
            inputWeightKg: input.inputWeightKg,
            inputCostTotalKes,
            trimWasteKg: input.trimWasteKg,
            shrinkageLossKg: allocation.shrinkageLossKg,
            yieldPercent: allocation.yieldPercent,
            notes: input.notes,
            outputs: {
              create: allocation.allocatedOutputs,
            },
          },
          include: { outputs: true },
        });

        const targetRoom = await tx.coldRoom.findUniqueOrThrow({
          where: { id: destColdRoomId },
        });

        const expiry = new Date(Date.now() + 9 * 24 * 60 * 60 * 1000);
        for (let i = 0; i < allocation.allocatedOutputs.length; i += 1) {
          const line = allocation.allocatedOutputs[i];
          await tx.stockBatch.create({
            data: {
              batchCode: `PRC-${runCode.slice(-4)}-${i + 1}`,
              productId: line.productId,
              branchId: targetRoom.branchId,
              coldRoomId: targetRoom.id,
              initialKg: line.outputWeightKg,
              remainingKg: line.outputWeightKg,
              reservedKg: 0,
              unitCostPerKg: line.allocatedCostPerKg,
              receivedDate: new Date(),
              expiryDate: expiry,
              sourceType: 'processing',
              locationStage: outputStage,
              qualityGrade: rawBatch.qualityGrade,
            },
          });
        }

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'processing',
          action: 'PROCESSING_RUN_COMPLETED',
          summary: `${runCode}: ${input.inputWeightKg} kg -> ${allocation.totalOutputKg} kg (${allocation.yieldPercent}% yield).`,
          oldValue: `${rawBatch.batchCode} -${input.inputWeightKg} kg`,
          newValue: `${allocation.allocatedOutputs.length} cut batches (${outputStage})`,
        });

        const lowYield = allocation.yieldPercent < 72 || input.trimWasteKg > 15;
        await createRoleNotifications(tx, [
          {
            targetRole: Role.STORE,
            severity: NotificationSeverity.SUCCESS,
            category: NotificationCategory.PRODUCTION,
            actorId: actor.sub,
            actorName: actor.name,
            actionLabel: 'View Stock',
            title: `Production Cutting Done: ${runCode}`,
            message: `${actor.name} processed ${input.inputWeightKg} kg into ${allocation.totalOutputKg.toFixed(1)} kg cuts (${allocation.yieldPercent}% yield).`,
            module: outputStage === 'STORE' ? 'stock' : 'processing',
            referenceType: 'processing_run',
            referenceId: run.id,
          },
          ...(lowYield
            ? [
                {
                  targetRole: Role.OPS,
                  severity: NotificationSeverity.WARNING,
                  category: NotificationCategory.PRODUCTION,
                  actorId: actor.sub,
                  actorName: actor.name,
                  actionLabel: 'Review Yield',
                  title: `Low Yield / High Trim Alert: ${runCode}`,
                  message: `${runCode} recorded ${allocation.yieldPercent}% yield with ${input.trimWasteKg.toFixed(1)} kg trim waste. Please review.`,
                  module: 'processing',
                  referenceType: 'processing_run',
                  referenceId: run.id,
                },
                {
                  targetRole: Role.FINANCE,
                  severity: NotificationSeverity.WARNING,
                  category: NotificationCategory.PRODUCTION,
                  actorId: actor.sub,
                  actorName: actor.name,
                  actionLabel: 'View Losses',
                  title: `Production Yield Warning: ${runCode}`,
                  message: `${allocation.yieldPercent}% yield (${input.trimWasteKg.toFixed(1)} kg trim waste) from ${input.inputWeightKg} kg input.`,
                  module: 'reports',
                  referenceType: 'processing_run',
                  referenceId: run.id,
                },
              ]
            : []),
        ]);

        const canSeeCosts = hasCapability(actor.role, 'canViewCompanyProfit');
        return {
          ...run,
          inputCostTotalKes: canSeeCosts ? run.inputCostTotalKes : 0,
          outputs: run.outputs.map((o) => ({
            ...o,
            allocatedCostPerKg: canSeeCosts ? o.allocatedCostPerKg : 0,
            allocatedTotalKes: canSeeCosts ? o.allocatedTotalKes : 0,
          })),
        };
      });

      res.status(201).json({ run: createdRun });
    } catch (err) {
      next(err);
    }
  }
);

