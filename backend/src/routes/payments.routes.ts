import {
  InvoiceStatus,
  LedgerEntryType,
  NotificationCategory,
  NotificationSeverity,
  OrderStatus,
  PaymentMode,
  RetailButcheryStatus,
  Role,
  SellingUnit,
  TaxCategory,
} from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { GL_CODES, postDoubleEntry, resolveCashGlCode } from '../lib/accounting.js';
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
import { requireAuth, requireCapability, requireRoles } from '../middleware/auth.js';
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
  allocations: z
    .array(
      z.object({
        invoiceId: z.string().min(1),
        amountKes: z.number().positive(),
      })
    )
    .optional(),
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

paymentsRouter.get(
  '/',
  requireRoles(Role.ADMIN, Role.FINANCE, Role.CASHIER, Role.CLIENT),
  async (req, res, next) => {
  try {
    const actor = req.user!;
    if (actor.role === Role.CLIENT && !actor.customerId) {
      throw new AppError(403, 'CLIENT_NOT_LINKED', 'Your portal login is not linked to a customer.');
    }
    const payments = await prisma.paymentRecord.findMany({
      ...(actor.role === Role.CLIENT ? { where: { customerId: actor.customerId! } } : {}),
      orderBy: { recordedAt: 'desc' },
      include: {
        customer: { select: { id: true, name: true, code: true, currentBalanceKes: true } },
        recordedBy: { select: { id: true, name: true, role: true } },
        ...(typeof prisma.paymentAllocation?.findMany === 'function'
          ? {
              allocations: {
                include: {
                  invoice: { select: { id: true, invoiceNumber: true, totalKes: true, dueDate: true } },
                },
              },
            }
          : {}),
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

        // Partial & full invoice allocations: Finance manual choice or oldest unpaid invoice first
        const appliedAllocations: Array<{
          invoiceId: string;
          invoiceNumber: string;
          amountKes: number;
          status: InvoiceStatus;
        }> = [];
        let hasStillOverdueInvoice = false;

        if (
          typeof tx.invoice?.findMany === 'function' &&
          typeof tx.paymentAllocation?.create === 'function'
        ) {
          if (input.allocations && input.allocations.length > 0) {
            const totalRequestedAlloc = input.allocations.reduce(
              (s, a) => s + Number(a.amountKes),
              0
            );
            if (totalRequestedAlloc > input.amountKes + 0.01) {
              throw new AppError(
                400,
                'ALLOCATION_EXCEEDS_PAYMENT',
                `Selected invoice allocations (KSh ${totalRequestedAlloc.toLocaleString()}) exceed payment amount (KSh ${input.amountKes.toLocaleString()}).`
              );
            }

            for (const alloc of input.allocations) {
              await lockRowForUpdate(tx, 'Invoice', alloc.invoiceId);
              const inv = await tx.invoice.findUniqueOrThrow({ where: { id: alloc.invoiceId } });
              if (inv.customerId !== customer.id) {
                throw new AppError(
                  400,
                  'INVOICE_CUSTOMER_MISMATCH',
                  `Invoice ${inv.invoiceNumber} does not belong to ${customer.name}.`
                );
              }
              if (inv.status === InvoiceStatus.CANCELLED) {
                throw new AppError(
                  409,
                  'INVOICE_CANCELLED',
                  `Cancelled invoice ${inv.invoiceNumber} cannot receive payment.`
                );
              }
              const openOnInv = Math.max(
                0,
                Number((Number(inv.totalKes) - Number(inv.paidKes) - Number(inv.creditedKes)).toFixed(2))
              );
              if (alloc.amountKes > openOnInv + 0.01) {
                throw new AppError(
                  409,
                  'ALLOCATION_EXCEEDS_INVOICE',
                  `Allocation KSh ${alloc.amountKes.toLocaleString()} exceeds open balance KSh ${openOnInv.toLocaleString()} on ${inv.invoiceNumber}.`
                );
              }
              const nextPaid = Number((Number(inv.paidKes) + alloc.amountKes).toFixed(2));
              const nextStatus =
                nextPaid + Number(inv.creditedKes) >= Number(inv.totalKes) - 0.01
                  ? InvoiceStatus.PAID
                  : InvoiceStatus.PARTIALLY_PAID;
              await tx.invoice.update({
                where: { id: inv.id },
                data: { paidKes: nextPaid, status: nextStatus },
              });
              await tx.paymentAllocation.create({
                data: {
                  paymentId: payment.id,
                  invoiceId: inv.id,
                  amountKes: alloc.amountKes,
                  allocatedById: actor.sub,
                  allocatedByName: actor.name,
                },
              });
              appliedAllocations.push({
                invoiceId: inv.id,
                invoiceNumber: inv.invoiceNumber,
                amountKes: alloc.amountKes,
                status: nextStatus,
              });
            }
          } else {
            const openInvoices = await tx.invoice.findMany({
              where: {
                customerId: customer.id,
                status: { in: [InvoiceStatus.ISSUED, InvoiceStatus.PARTIALLY_PAID] },
              },
              orderBy: [{ dueDate: 'asc' }, { issueDate: 'asc' }, { createdAt: 'asc' }],
            });
            let remainingToApply = input.amountKes;
            for (const inv of openInvoices) {
              if (remainingToApply <= 0.009) break;
              await lockRowForUpdate(tx, 'Invoice', inv.id);
              const freshInv = await tx.invoice.findUniqueOrThrow({ where: { id: inv.id } });
              const openOnInv = Math.max(
                0,
                Number(
                  (
                    Number(freshInv.totalKes) -
                    Number(freshInv.paidKes) -
                    Number(freshInv.creditedKes)
                  ).toFixed(2)
                )
              );
              if (openOnInv <= 0.009) continue;
              const applyKes = Number(Math.min(remainingToApply, openOnInv).toFixed(2));
              const nextPaid = Number((Number(freshInv.paidKes) + applyKes).toFixed(2));
              const nextStatus =
                nextPaid + Number(freshInv.creditedKes) >= Number(freshInv.totalKes) - 0.01
                  ? InvoiceStatus.PAID
                  : InvoiceStatus.PARTIALLY_PAID;
              await tx.invoice.update({
                where: { id: freshInv.id },
                data: { paidKes: nextPaid, status: nextStatus },
              });
              await tx.paymentAllocation.create({
                data: {
                  paymentId: payment.id,
                  invoiceId: freshInv.id,
                  amountKes: applyKes,
                  allocatedById: actor.sub,
                  allocatedByName: actor.name,
                },
              });
              appliedAllocations.push({
                invoiceId: freshInv.id,
                invoiceNumber: freshInv.invoiceNumber,
                amountKes: applyKes,
                status: nextStatus,
              });
              remainingToApply = Number((remainingToApply - applyKes).toFixed(2));
            }
          }

          const remainingOverdueInvoices = await tx.invoice.count({
            where: {
              customerId: customer.id,
              status: { in: [InvoiceStatus.ISSUED, InvoiceStatus.PARTIALLY_PAID] },
              dueDate: { lt: new Date() },
            },
          });
          hasStillOverdueInvoice = remainingOverdueInvoices > 0;
        }

        await tx.customer.update({
          where: { id: customer.id },
          data: {
            currentBalanceKes: newBal,
            overdueDays:
              clearedArrears || (appliedAllocations.length > 0 && !hasStillOverdueInvoice)
                ? 0
                : customer.overdueDays,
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

        await postDoubleEntry(tx, {
          sourceType: 'CUSTOMER_PAYMENT',
          sourceId: payment.id,
          referenceCode: receiptNumber,
          description: `Customer receipt ${receiptNumber} from ${customer.name} via ${input.method}`,
          customerId: customer.id,
          orderId: input.orderId ?? undefined,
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
              memo: customer.name,
            },
          ],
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

        return { payment, newBalanceKes: newBal, allocations: appliedAllocations };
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
          unit: SellingUnit;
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
          let resolvedPrice = product.tierPrices.find((tp) => tp.tier === customer.tier)?.priceKes;
          if (typeof tx.customerProductPrice?.findUnique === 'function') {
            const special = await tx.customerProductPrice.findUnique({
              where: { customerId_productId: { customerId: customer.id, productId: product.id } },
            });
            if (special && special.active && Number(special.unitPriceKes) > 0) {
              resolvedPrice = special.unitPriceKes;
            }
          }
          if (!resolvedPrice || !(Number(resolvedPrice) > 0)) {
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
              data: { remainingKg: Math.max(0, Number((Number(batch.remainingKg) - take).toFixed(3))) },
            });
            toDeduct = Number((toDeduct - take).toFixed(3));
          }

          const unitPrice = Number(resolvedPrice);
          const lineTotal = Number((line.quantityUnits * unitPrice).toFixed(2));
          const vatKes =
            product.taxCategory === TaxCategory.VAT_16 ? Math.round(lineTotal * 0.16) : 0;

          orderItemsData.push({
            productId: product.id,
            unit: product.unit,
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

        await postDoubleEntry(tx, {
          sourceType: 'QUICK_SALE',
          sourceId: order.id,
          referenceCode: receiptNumber,
          description: `Quick counter sale ${orderNumber} (${customer.name}, ${input.method})`,
          customerId: customer.id,
          orderId: order.id,
          branchId: input.branchId,
          createdById: actor.sub,
          createdByName: actor.name,
          lines: [
            { accountCode: resolveCashGlCode({ paymentMethod: input.method }), debitKes: totalKes },
            { accountCode: GL_CODES.RETAIL_SALES, creditKes: subtotalKes },
            ...(vatKes > 0.009 ? [{ accountCode: GL_CODES.VAT_PAYABLE, creditKes: vatKes }] : []),
          ],
        });

        if (actualCogsKes > 0.01) {
          await postDoubleEntry(tx, {
            sourceType: 'QUICK_SALE_COGS',
            sourceId: `${order.id}:COGS`,
            referenceCode: orderNumber,
            description: `COGS on quick sale ${orderNumber}`,
            customerId: customer.id,
            orderId: order.id,
            branchId: input.branchId,
            createdById: actor.sub,
            createdByName: actor.name,
            lines: [
              { accountCode: GL_CODES.COGS, debitKes: Number(actualCogsKes.toFixed(2)) },
              { accountCode: GL_CODES.INVENTORY, creditKes: Number(actualCogsKes.toFixed(2)) },
            ],
          });
        }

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

