import {
  LedgerEntryType,
  OrderStatus,
  PaymentMode,
  TaxCategory,
} from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { writeAuditLog } from '../lib/audit.js';
import { prisma } from '../lib/prisma.js';
import { requireAuth, requireCapability } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { validateBody } from '../middleware/validate.js';

export const paymentsRouter = Router();

paymentsRouter.use(requireAuth);

const paidMethods = z.enum(['MPESA', 'CASH', 'BANK']);

const recordPaymentSchema = z.object({
  customerId: z.string().min(1),
  orderId: z.string().optional(),
  amountKes: z.number().positive(),
  method: paidMethods,
  referenceCode: z.string().min(2).max(80),
  note: z.string().max(400).optional(),
});

const quickSaleSchema = z.object({
  customerId: z.string().min(1),
  branchId: z.string().min(1),
  method: paidMethods,
  referenceCode: z.string().min(2).max(80),
  lines: z
    .array(
      z.object({
        productId: z.string().min(1),
        quantityUnits: z.number().positive(),
      })
    )
    .min(1),
});

paymentsRouter.get('/', requireCapability('canRecordPayments'), async (_req, res, next) => {
  try {
    const payments = await prisma.paymentRecord.findMany({
      orderBy: { recordedAt: 'desc' },
      include: {
        customer: { select: { id: true, name: true, code: true, currentBalanceKes: true } },
        recordedBy: { select: { id: true, name: true, role: true } },
      },
    });
    res.json({ payments });
  } catch (err) {
    next(err);
  }
});

paymentsRouter.post(
  '/',
  requireCapability('canRecordPayments'),
  validateBody(recordPaymentSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const input = req.body as z.infer<typeof recordPaymentSchema>;

      const result = await prisma.$transaction(async (tx) => {
        const customer = await tx.customer.findUniqueOrThrow({
          where: { id: input.customerId },
        });
        const oldBal = Number(customer.currentBalanceKes);
        const newBal = Math.max(0, Number((oldBal - input.amountKes).toFixed(2)));
        const clearedArrears = newBal <= 0 || input.amountKes >= oldBal * 0.5;

        const count = await tx.paymentRecord.count();
        const receiptNumber = `VB-RCP-2026-${String(1107 + count).padStart(4, '0')}`;

        const payment = await tx.paymentRecord.create({
          data: {
            receiptNumber,
            customerId: customer.id,
            orderId: input.orderId || undefined,
            amountKes: input.amountKes,
            method: input.method as PaymentMode,
            referenceCode: input.referenceCode.trim().toUpperCase(),
            paymentType: 'account_settlement',
            recordedById: actor.sub,
            note: input.note?.trim(),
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
            amountKes: input.amountKes,
            customerId: customer.id,
            branchId: customer.branchId,
            note: `${input.method} settlement (${input.referenceCode})`,
          },
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'payments',
          action: 'PAYMENT_RECORDED',
          summary: `Issued ${receiptNumber} (${input.method} KSh ${input.amountKes.toLocaleString()}) for ${customer.name}.`,
          oldValue: `Balance KSh ${oldBal.toLocaleString()}`,
          newValue: `Balance KSh ${newBal.toLocaleString()}`,
        });

        return { payment, newBalanceKes: newBal };
      });

      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  }
);

paymentsRouter.post(
  '/quick-sale',
  requireCapability('canRecordPayments'),
  validateBody(quickSaleSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const input = req.body as z.infer<typeof quickSaleSchema>;

      const result = await prisma.$transaction(async (tx) => {
        const customer = await tx.customer.findUniqueOrThrow({
          where: { id: input.customerId },
        });

        const orderItemsData: {
          productId: string;
          quantity: number;
          weightKg: number;
          unitPriceKes: number;
          lineTotalKes: number;
          taxCategory: TaxCategory;
          vatKes: number;
        }[] = [];

        const summaryParts: string[] = [];

        for (const line of input.lines) {
          const product = await tx.product.findUniqueOrThrow({
            where: { id: line.productId },
            include: { tierPrices: true },
          });
          const tierPrice = product.tierPrices.find((tp) => tp.tier === customer.tier);
          if (!tierPrice) {
            throw new AppError(400, 'PRICE_MISSING', `Missing tier price for ${product.name}`);
          }

          const neededKg = Number((line.quantityUnits * Number(product.unitWeightKg)).toFixed(3));
          const batches = await tx.stockBatch.findMany({
            where: { productId: product.id, remainingKg: { gt: 0 } },
            orderBy: { expiryDate: 'asc' },
          });
          const freeKg = batches.reduce(
            (s, b) => s + Math.max(0, Number(b.remainingKg) - Number(b.reservedKg)),
            0
          );
          if (neededKg > freeKg) {
            throw new AppError(
              409,
              'INSUFFICIENT_STOCK',
              `Insufficient unreserved stock for ${product.name} (${freeKg.toFixed(1)} kg free).`
            );
          }

          let toDeduct = neededKg;
          for (const batch of batches) {
            if (toDeduct <= 0) break;
            const avail = Number(batch.remainingKg) - Number(batch.reservedKg);
            if (avail <= 0) continue;
            const take = Math.min(avail, toDeduct);
            await tx.stockBatch.update({
              where: { id: batch.id },
              data: { remainingKg: Number((Number(batch.remainingKg) - take).toFixed(3)) },
            });
            toDeduct = Number((toDeduct - take).toFixed(3));
          }

          const unitPrice = Number(tierPrice.priceKes);
          const lineTotal = Number((line.quantityUnits * unitPrice).toFixed(2));
          const vatKes =
            product.taxCategory === TaxCategory.VAT_16 ? Math.round(lineTotal * 0.16) : 0;

          orderItemsData.push({
            productId: product.id,
            quantity: line.quantityUnits,
            weightKg: neededKg,
            unitPriceKes: unitPrice,
            lineTotalKes: lineTotal,
            taxCategory: product.taxCategory,
            vatKes,
          });
          summaryParts.push(`${line.quantityUnits} ${product.unit} ${product.name}`);
        }

        const subtotalKes = Number(
          orderItemsData.reduce((s, i) => s + i.lineTotalKes, 0).toFixed(2)
        );
        const vatKes = Number(orderItemsData.reduce((s, i) => s + i.vatKes, 0).toFixed(2));
        const totalKes = Number((subtotalKes + vatKes).toFixed(2));

        const ordCount = await tx.order.count();
        const payCount = await tx.paymentRecord.count();
        const orderNumber = `VB-POS-2026-${String(421 + ordCount).padStart(4, '0')}`;
        const receiptNumber = `VB-RCP-2026-${String(1107 + payCount).padStart(4, '0')}`;

        const order = await tx.order.create({
          data: {
            orderNumber,
            customerId: customer.id,
            branchId: input.branchId,
            createdById: actor.sub,
            status: OrderStatus.DELIVERED,
            paymentMode: input.method as PaymentMode,
            deliveryDate: new Date(),
            subtotalKes,
            vatKes,
            totalKes,
            etimsControlCode: `ETIMS-PENDING-${orderNumber.slice(-4)}`,
            notes: `Quick counter sale paid via ${input.method} (${receiptNumber}).`,
            items: { create: orderItemsData },
          },
        });

        const payment = await tx.paymentRecord.create({
          data: {
            receiptNumber,
            customerId: customer.id,
            orderId: order.id,
            amountKes: totalKes,
            method: input.method as PaymentMode,
            referenceCode: input.referenceCode.trim().toUpperCase(),
            paymentType: 'quick_sale',
            recordedById: actor.sub,
            note: `Quick counter sale ${orderNumber}`,
            itemsSummary: summaryParts.join(', '),
          },
        });

        await tx.financialLedgerEntry.create({
          data: {
            entryType: LedgerEntryType.PAYMENT_RECEIPT,
            referenceCode: receiptNumber,
            amountKes: totalKes,
            customerId: customer.id,
            branchId: input.branchId,
            note: `Quick counter sale ${orderNumber}`,
          },
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'payments',
          action: 'QUICK_SALE_COMPLETED',
          summary: `${orderNumber} (${receiptNumber}) settled via ${input.method} for KSh ${totalKes.toLocaleString()}.`,
          oldValue: 'Counter Stock',
          newValue: `Paid KSh ${totalKes.toLocaleString()}`,
        });

        return { order, payment };
      });

      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  }
);

