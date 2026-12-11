import { Role } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { writeAuditLog } from '../lib/audit.js';
import { calculateProcessingAllocation } from '../lib/domainRules.js';
import { prisma } from '../lib/prisma.js';
import { lockBatchesForUpdate, nextProcessingRunCode } from '../lib/sequences.js';
import { requireAuth, requireRoles } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { validateBody } from '../middleware/validate.js';

export const processingRouter = Router();

processingRouter.use(requireAuth);

const createRunSchema = z.object({
  inputBatchId: z.string().min(1),
  inputWeightKg: z.number().positive(),
  targetColdRoomId: z.string().min(1),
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
  requireRoles(Role.ADMIN, Role.OPS),
  async (_req, res, next) => {
  try {
    const runs = await prisma.processingRun.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        outputs: { include: { product: { select: { sku: true, name: true, unit: true } } } },
        inputProduct: { select: { sku: true, name: true } },
        coldRoom: { select: { id: true, name: true } },
      },
    });
    res.json({ runs });
  } catch (err) {
    next(err);
  }
});

processingRouter.post(
  '/runs',
  requireRoles(Role.ADMIN, Role.OPS),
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
            remainingKg: Number((Number(rawBatch.remainingKg) - input.inputWeightKg).toFixed(3)),
          },
        });

        const runCode = await nextProcessingRunCode(tx);

        const run = await tx.processingRun.create({
          data: {
            runCode,
            operatorName: actor.name,
            coldRoomId: input.targetColdRoomId,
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
          where: { id: input.targetColdRoomId },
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
          newValue: `${allocation.allocatedOutputs.length} cut batches stocked`,
        });

        return run;
      });

      res.status(201).json({ run: createdRun });
    } catch (err) {
      next(err);
    }
  }
);

