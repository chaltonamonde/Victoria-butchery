import {
  LedgerEntryType,
  NotificationCategory,
  NotificationSeverity,
  OrderStatus,
  PaymentMode,
  RetailButcheryStatus,
  Role,
  TaxCategory,
} from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { writeAuditLog } from '../lib/audit.js';
import { assertPeriodOpen } from '../lib/financialPeriods.js';
import { createRoleNotification, createRoleNotifications } from '../lib/notifications.js';
import { prisma } from '../lib/prisma.js';
import {
  lockBatchesForUpdate,
  lockRowForUpdate,
  nextOrderNumber,
  nextReceiptNumber,
} from '../lib/sequences.js';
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
        await assertPeriodOpen(tx, new Date(), 'record a customer payment');
        const methodEnum = input.method as PaymentMode;
        const normalizedRef = input.referenceCode.trim().toUpperCase();

        if (typeof tx.paymentRecord?.findFirst === 'function') {
          const existingRef = await tx.paymentRecord.findFirst({
            where: { method: methodEnum, referenceCode: normalizedRef },
          });
          if (existingRef) {
            throw new AppError(
              409,
              'DUPLICATE_PAYMENT_REFERENCE',
              `Payment reference ${normalizedRef} already exists for ${input.method} (${existingRef.receiptNumber}).`
            );
          }
        }

        await lockRowForUpdate(tx, 'Customer', input.customerId);
        const customer = await tx.customer.findUniqueOrThrow({
          where: { id: input.customerId },
        });
        if ('active' in customer && customer.active === false) {
          throw new AppError(400, 'CUSTOMER_INACTIVE', `${customer.name} account is inactive.`);
        }
        if (input.orderId && typeof tx.order?.findUnique === 'function') {
          const linkedOrder = await tx.order.findUnique({ where: { id: input.orderId } });
          if (!linkedOrder || linkedOrder.customerId !== customer.id) {
            throw new AppError(400, 'ORDER_CUSTOMER_MISMATCH', 'Selected order does not belong to this customer.');
          }
        }

        const oldBal = Number(customer.currentBalanceKes);
        // Q1 policy: overpayments persist as prepaid credit (negative currentBalanceKes);
        // overdue lock clears only when debt reaches KSh 0 or below.
        const newBal = Number((oldBal - input.amountKes).toFixed(2));
        const clearedArrears = newBal <= 0;

        const receiptNumber = await nextReceiptNumber(tx);

        const payment = await tx.paymentRecord.create({
          data: {
            receiptNumber,
            customerId: customer.id,
            orderId: input.orderId || undefined,
            amountKes: input.amountKes,
            method: methodEnum,
            referenceCode: normalizedRef,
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

        await createRoleNotification(tx, {
          targetRole: Role.FINANCE,
          severity: NotificationSeverity.SUCCESS,
          category: NotificationCategory.MPESA,
          actorId: actor.sub,
          actorName: actor.name,
          actionLabel: 'View Payment',
          title: `Payment Received: ${receiptNumber}`,
          message: `${customer.name} paid KSh ${input.amountKes.toLocaleString()} via ${input.method} (${normalizedRef}). New balance: KSh ${newBal.toLocaleString()}.`,
          module: 'payments',
          referenceType: 'payment',
          referenceId: payment.id,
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
        await assertPeriodOpen(tx, new Date(), 'record a customer payment');
        const methodEnum = input.method as PaymentMode;
        const normalizedRef = input.referenceCode.trim().toUpperCase();

        if (typeof tx.paymentRecord?.findFirst === 'function') {
          const existingRef = await tx.paymentRecord.findFirst({
            where: { method: methodEnum, referenceCode: normalizedRef },
          });
          if (existingRef) {
            throw new AppError(
              409,
              'DUPLICATE_PAYMENT_REFERENCE',
              `Payment reference ${normalizedRef} was already used on ${existingRef.receiptNumber}.`
            );
          }
        }

        await lockRowForUpdate(tx, 'Customer', input.customerId);
        const customer = await tx.customer.findUniqueOrThrow({
          where: { id: input.customerId },
        });
        if ('active' in customer && customer.active === false) {
          throw new AppError(400, 'CUSTOMER_INACTIVE', `${customer.name} account is inactive.`);
        }

        if (typeof tx.branch?.findUnique === 'function') {
          const targetBranch = await tx.branch.findUnique({
            where: { id: input.branchId },
            include: { butcheryConfig: { select: { retailStatus: true } } },
          });
          if (
            targetBranch &&
            !targetBranch.isCentralPlant &&
            targetBranch.butcheryConfig &&
            targetBranch.butcheryConfig.retailStatus !== RetailButcheryStatus.ACTIVE
          ) {
            throw new AppError(
              400,
              'BRANCH_NOT_ACTIVE',
              `${targetBranch.name} is inactive. Use Gilgil Main Butchery or Head Office.`
            );
          }
        }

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
        let actualCogsKes = 0;

        for (const line of input.lines) {
          const product = await tx.product.findUniqueOrThrow({
            where: { id: line.productId },
            include: { tierPrices: true },
          });
          const tierPrice = product.tierPrices.find((tp) => tp.tier === customer.tier);
          if (!tierPrice || !(Number(tierPrice.priceKes) > 0)) {
            throw new AppError(
              400,
              'PRICE_MISSING',
              `${product.name} has no selling price set yet. Finance must set a price before it can be sold.`
            );
          }

          const neededKg = Number((line.quantityUnits * Number(product.unitWeightKg)).toFixed(3));
          await lockBatchesForUpdate(tx, { productId: product.id });
          const batches = await tx.stockBatch.findMany({
            where: { productId: product.id, locationStage: 'STORE', remainingKg: { gt: 0 } },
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
            actualCogsKes += take * Number(batch.unitCostPerKg ?? product.standardCostPerKg ?? 0);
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

        const orderNumber = await nextOrderNumber(tx, 'VB-POS-2026');
        const receiptNumber = await nextReceiptNumber(tx);

        const order = await tx.order.create({
          data: {
            orderNumber,
            customerId: customer.id,
            branchId: input.branchId,
            createdById: actor.sub,
            status: OrderStatus.DELIVERED,
            paymentMode: methodEnum,
            deliveryDate: new Date(),
            subtotalKes,
            vatKes,
            totalKes,
            actualCogsKes: Number(actualCogsKes.toFixed(2)),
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
            method: methodEnum,
            referenceCode: normalizedRef,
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

        await createRoleNotifications(tx, [
          {
            targetRole: Role.FINANCE,
            severity: NotificationSeverity.INFO,
            category: NotificationCategory.MPESA,
            actorId: actor.sub,
            actorName: actor.name,
            actionLabel: 'View Sale',
            title: `Quick Sale Paid: ${orderNumber}`,
            message: `${customer.name} paid KSh ${totalKes.toLocaleString()} via ${input.method} (${receiptNumber}).`,
            module: 'payments',
            referenceType: 'payment',
            referenceId: payment.id,
          },
          {
            targetRole: Role.STORE,
            severity: NotificationSeverity.INFO,
            category: NotificationCategory.STOCK,
            actorId: actor.sub,
            actorName: actor.name,
            actionLabel: 'Check Stock',
            title: `Counter Stock Sold: ${orderNumber}`,
            message: `${summaryParts.join(', ')} deducted from Store via quick sale (${actor.name}).`,
            module: 'stock',
            referenceType: 'order',
            referenceId: order.id,
          },
        ]);

        return { order, payment };
      });

      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  }
);

