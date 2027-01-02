import {
  InvoiceStatus,
  LedgerEntryType,
  NotificationCategory,
  NotificationSeverity,
  OrderStatus,
  PaymentMode,
  Prisma,
  Role,
} from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { GL_CODES, postDoubleEntry } from '../lib/accounting.js';
import { writeAuditLog } from '../lib/audit.js';
import { strictIsoDateSchema } from '../lib/domainRules.js';
import {
  buildKraEtimsPayload,
  getEtimsIntegrationReadiness,
  submitToEtimsAdapter,
} from '../lib/etims.js';
import { assertPeriodOpen } from '../lib/financialPeriods.js';
import { createRoleNotifications } from '../lib/notifications.js';
import { prisma } from '../lib/prisma.js';
import {
  lockRowForUpdate,
  nextCreditNoteNumber,
  nextSalesInvoiceNumber,
} from '../lib/sequences.js';
import { requireAuth, requireRoles } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { validateBody } from '../middleware/validate.js';

export const invoicesRouter = Router();

invoicesRouter.use(requireAuth);

const generateInvoiceSchema = z.object({
  issueDate: strictIsoDateSchema.optional(),
  paymentTermsDays: z.number().int().min(0).max(365).optional(),
  notes: z.string().max(400).optional(),
});

const creditNoteSchema = z.object({
  amountKes: z.number().positive(),
  vatKes: z.number().min(0).default(0),
  reason: z.string().trim().min(5, 'A clear reason is required to issue a Credit Note.').max(400),
});

const cancelInvoiceSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(5, 'A mandatory reason is required to cancel an issued invoice.')
    .max(400),
});

export function computeInvoiceDueMetadata(inv: {
  status: InvoiceStatus;
  dueDate: Date;
  totalKes: Prisma.Decimal | number;
  paidKes: Prisma.Decimal | number;
  creditedKes: Prisma.Decimal | number;
}, now = new Date()) {
  const totalKes = Number(inv.totalKes);
  const paidKes = Number(inv.paidKes);
  const creditedKes = Number(inv.creditedKes);
  const remainingBalanceKes =
    inv.status === InvoiceStatus.CANCELLED
      ? 0
      : Math.max(0, Number((totalKes - paidKes - creditedKes).toFixed(2)));
  const dueMs = new Date(inv.dueDate).getTime();
  const todayMidnightMs = new Date(
    now.toISOString().slice(0, 10) + 'T00:00:00.000+03:00'
  ).getTime();
  const diffDays = Math.ceil((dueMs - todayMidnightMs) / 86_400_000);
  const isSettled = remainingBalanceKes <= 0.009 || inv.status === InvoiceStatus.CANCELLED;
  const isOverdue = !isSettled && diffDays < 0;
  const daysOverdue = isOverdue ? Math.abs(diffDays) : 0;
  const isDueSoon = !isSettled && !isOverdue && diffDays <= 7;

  return {
    remainingBalanceKes,
    isOverdue,
    daysOverdue,
    isDueSoon,
    daysUntilDue: !isSettled && diffDays >= 0 ? diffDays : 0,
  };
}

invoicesRouter.get(
  '/',
  requireRoles(Role.ADMIN, Role.FINANCE, Role.OPS, Role.CASHIER, Role.CLIENT),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      if (actor.role === Role.CLIENT && !actor.customerId) {
        throw new AppError(
          403,
          'CLIENT_NOT_LINKED',
          'Your portal login is not linked to a customer account.'
        );
      }

      const customerIdFilter =
        actor.role === Role.CLIENT
          ? actor.customerId!
          : typeof req.query.customerId === 'string' && req.query.customerId.length > 0
            ? req.query.customerId
            : undefined;
      const orderIdFilter =
        typeof req.query.orderId === 'string' && req.query.orderId.length > 0
          ? req.query.orderId
          : undefined;

      const invoices = await prisma.invoice.findMany({
        where: {
          ...(customerIdFilter ? { customerId: customerIdFilter } : {}),
          ...(orderIdFilter ? { orderId: orderIdFilter } : {}),
        },
        include: {
          customer: {
            select: { id: true, code: true, name: true, city: true, phone: true, kraPin: true, paymentTermsDays: true },
          },
          branch: { select: { id: true, code: true, name: true, city: true, address: true, phone: true } },
          order: { select: { id: true, orderNumber: true, paymentMode: true, deliveryDate: true, status: true } },
          lines: { orderBy: { createdAt: 'asc' } },
          creditNotes: { orderBy: { issuedAt: 'asc' } },
          allocations: {
            include: { payment: { select: { id: true, receiptNumber: true, method: true, referenceCode: true, recordedAt: true } } },
            orderBy: { allocatedAt: 'asc' },
          },
        },
        orderBy: [{ createdAt: 'desc' }],
      });

      const now = new Date();
      res.json({
        invoices: invoices.map((inv) => ({
          ...inv,
          ...computeInvoiceDueMetadata(inv, now),
        })),
        etimsReadiness: getEtimsIntegrationReadiness(),
      });
    } catch (err) {
      next(err);
    }
  }
);

invoicesRouter.get(
  '/:id',
  requireRoles(Role.ADMIN, Role.FINANCE, Role.OPS, Role.CASHIER, Role.CLIENT),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const id = String(req.params.id);

      const invoice = await prisma.invoice.findUniqueOrThrow({
        where: { id },
        include: {
          customer: true,
          branch: true,
          order: true,
          lines: { orderBy: { createdAt: 'asc' } },
          creditNotes: { orderBy: { issuedAt: 'asc' } },
          allocations: {
            include: { payment: true },
            orderBy: { allocatedAt: 'asc' },
          },
        },
      });

      if (actor.role === Role.CLIENT && invoice.customerId !== actor.customerId) {
        throw new AppError(403, 'FORBIDDEN', 'Clients can only view their own invoices.');
      }

      res.json({
        invoice: {
          ...invoice,
          ...computeInvoiceDueMetadata(invoice),
        },
        etimsReadiness: getEtimsIntegrationReadiness(),
      });
    } catch (err) {
      next(err);
    }
  }
);

invoicesRouter.post(
  '/from-order/:orderId',
  requireRoles(Role.FINANCE, Role.ADMIN),
  validateBody(generateInvoiceSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const orderId = String(req.params.orderId);
      const input = req.body as z.infer<typeof generateInvoiceSchema>;

      const created = await prisma.$transaction(async (tx) => {
        const order = await tx.order.findUniqueOrThrow({
          where: { id: orderId },
          include: {
            customer: true,
            branch: true,
            items: {
              include: {
                product: true,
                invoiceLine: true,
              },
              orderBy: { addedAt: 'asc' },
            },
            invoices: {
              where: { status: { not: InvoiceStatus.CANCELLED } },
              orderBy: { createdAt: 'asc' },
            },
          },
        });

        if (order.status === OrderStatus.CANCELLED) {
          throw new AppError(409, 'ORDER_CANCELLED', `Cannot invoice cancelled order ${order.orderNumber}.`);
        }

        const issueDate = input.issueDate ? new Date(input.issueDate) : new Date();
        await assertPeriodOpen(tx, issueDate, `issue invoice for ${order.orderNumber}`);

        const unbilledItems = order.items.filter((item) => !item.invoiceLine);
        if (unbilledItems.length === 0) {
          throw new AppError(
            409,
            'NO_UNBILLED_ITEMS',
            `All items on order ${order.orderNumber} are already invoiced. Add new items to the order first to issue a supplementary invoice.`
          );
        }

        const isSupplementary = order.invoices.length > 0;
        const parentInvoiceId = isSupplementary ? order.invoices[0].id : null;
        const paymentTermsDays = input.paymentTermsDays ?? order.customer.paymentTermsDays ?? 30;
        const dueDate = new Date(issueDate.getTime() + paymentTermsDays * 86_400_000);

        const subtotalKes = Number(
          unbilledItems.reduce((sum, item) => sum + Number(item.lineTotalKes), 0).toFixed(2)
        );
        const vatKes = Number(
          unbilledItems.reduce((sum, item) => sum + Number(item.vatKes), 0).toFixed(2)
        );
        const totalKes = Number((subtotalKes + vatKes).toFixed(2));
        const invoiceNumber = await nextSalesInvoiceNumber(tx);

        const invoice = await tx.invoice.create({
          data: {
            invoiceNumber,
            isSupplementary,
            parentInvoiceId,
            status: InvoiceStatus.ISSUED,
            issueDate,
            dueDate,
            paymentTermsDays,
            subtotalKes,
            vatKes,
            totalKes,
            paidKes: 0,
            creditedKes: 0,
            issuedById: actor.sub,
            issuedByName: actor.name,
            orderId: order.id,
            customerId: order.customerId,
            branchId: order.branchId,
            notes: input.notes?.trim() || (isSupplementary ? `Supplementary additions for ${order.orderNumber}` : undefined),
            lines: {
              create: unbilledItems.map((item) => ({
                orderItemId: item.id,
                productId: item.productId,
                productName: item.product.name,
                sku: item.product.sku,
                unit: item.unit ?? item.product.unit,
                quantity: Number(item.quantity),
                weightKg: Number(item.weightKg),
                unitPriceKes: Number(item.unitPriceKes),
                taxCategory: item.taxCategory,
                vatKes: Number(item.vatKes),
                lineTotalKes: Number(item.lineTotalKes),
              })),
            },
          },
          include: {
            lines: true,
            customer: true,
            branch: true,
            order: true,
            creditNotes: true,
            allocations: true,
          },
        });

        // Prevent double-charging AR if legacy dispatch already posted INVOICE_CHARGE on orderNumber
        if (order.paymentMode === PaymentMode.CREDIT) {
          await lockRowForUpdate(tx, 'Customer', order.customerId);
          const priorCharges = await tx.financialLedgerEntry.findMany({
            where: {
              customerId: order.customerId,
              entryType: LedgerEntryType.INVOICE_CHARGE,
              referenceCode: {
                in: [order.orderNumber, ...order.invoices.map((i) => i.invoiceNumber)],
              },
            },
          });
          const alreadyChargedKes = priorCharges.reduce((s, e) => s + Number(e.amountKes), 0);
          const existingInvoicesSumKes = order.invoices.reduce((s, i) => s + Number(i.totalKes), 0);
          const totalAfterThisInvoice = Number((existingInvoicesSumKes + totalKes).toFixed(2));
          const incrementalChargeKes = Math.max(
            0,
            Number((totalAfterThisInvoice - alreadyChargedKes).toFixed(2))
          );

          if (incrementalChargeKes > 0.009) {
            const customer = await tx.customer.findUniqueOrThrow({ where: { id: order.customerId } });
            await tx.customer.update({
              where: { id: customer.id },
              data: {
                currentBalanceKes: Number(
                  (Number(customer.currentBalanceKes) + incrementalChargeKes).toFixed(2)
                ),
              },
            });

            await tx.financialLedgerEntry.create({
              data: {
                entryType: LedgerEntryType.INVOICE_CHARGE,
                referenceCode: invoiceNumber,
                amountKes: incrementalChargeKes,
                customerId: order.customerId,
                branchId: order.branchId,
                createdById: actor.sub,
                createdByName: actor.name,
                note: isSupplementary
                  ? `Supplementary invoice ${invoiceNumber} for additions on ${order.orderNumber}`
                  : `Sales invoice ${invoiceNumber} for ${order.orderNumber} (Terms: ${paymentTermsDays} days)`,
              },
            });

            const invVatRatio = totalKes > 0 ? vatKes / totalKes : 0;
            const vatPart = Number((incrementalChargeKes * invVatRatio).toFixed(2));
            const salesPart = Number((incrementalChargeKes - vatPart).toFixed(2));
            await postDoubleEntry(tx, {
              entryDate: issueDate,
              sourceType: 'SALES_INVOICE',
              sourceId: invoice.id,
              referenceCode: invoiceNumber,
              description: `${isSupplementary ? 'Supplementary ' : ''}Sales Invoice ${invoiceNumber} (${customer.name}, ${order.orderNumber})`,
              customerId: order.customerId,
              orderId: order.id,
              invoiceId: invoice.id,
              branchId: order.branchId,
              createdById: actor.sub,
              createdByName: actor.name,
              lines: [
                { accountCode: GL_CODES.ACCOUNTS_RECEIVABLE, debitKes: incrementalChargeKes },
                { accountCode: GL_CODES.WHOLESALE_SALES, creditKes: salesPart },
                ...(vatPart > 0.009
                  ? [{ accountCode: GL_CODES.VAT_PAYABLE, creditKes: vatPart }]
                  : []),
              ],
            });
          }
        }

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'finance',
          action: isSupplementary ? 'SUPPLEMENTARY_INVOICE_ISSUED' : 'INVOICE_ISSUED',
          summary: `Issued ${isSupplementary ? 'supplementary ' : ''}invoice ${invoiceNumber} (KSh ${totalKes.toLocaleString()}) for ${order.customer.name}, due ${dueDate.toISOString().slice(0, 10)}.`,
          oldValue: order.orderNumber,
          newValue: `${invoiceNumber} (${paymentTermsDays}d terms)`,
        });

        await createRoleNotifications(tx, [
          {
            targetRole: Role.ADMIN,
            severity: NotificationSeverity.INFO,
            category: NotificationCategory.FINANCE,
            actorId: actor.sub,
            actorName: actor.name,
            actionLabel: 'View Invoice',
            title: `${isSupplementary ? 'Supplementary Invoice' : 'Invoice'} Issued: ${invoiceNumber}`,
            message: `${actor.name} issued ${invoiceNumber} for ${order.customer.name} (KSh ${totalKes.toLocaleString()}, due ${dueDate.toISOString().slice(0, 10)}).`,
            module: 'orders',
            referenceType: 'invoice',
            referenceId: invoice.id,
          },
          {
            targetRole: Role.CASHIER,
            severity: NotificationSeverity.INFO,
            category: NotificationCategory.FINANCE,
            actorId: actor.sub,
            actorName: actor.name,
            actionLabel: 'Collect Payment',
            title: `Client Invoice Ready: ${invoiceNumber}`,
            message: `${order.customer.name} billed KSh ${totalKes.toLocaleString()} on ${invoiceNumber}.`,
            module: 'payments',
            referenceType: 'invoice',
            referenceId: invoice.id,
          },
        ]);

        return invoice;
      });

      res.status(201).json({
        invoice: {
          ...created,
          ...computeInvoiceDueMetadata(created),
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

// Issued invoices are strictly immutable: refuse direct edit attempts
invoicesRouter.patch('/:id', async (_req, _res, next) => {
  next(
    new AppError(
      409,
      'INVOICE_IMMUTABLE',
      'Issued invoices can never be edited. Issue a supplementary invoice for new items, or issue a Credit Note / Cancellation with a reason.'
    )
  );
});

invoicesRouter.post(
  '/:id/credit-notes',
  requireRoles(Role.FINANCE, Role.ADMIN),
  validateBody(creditNoteSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const invoiceId = String(req.params.id);
      const input = req.body as z.infer<typeof creditNoteSchema>;

      const result = await prisma.$transaction(async (tx) => {
        await lockRowForUpdate(tx, 'Invoice', invoiceId);
        const invoice = await tx.invoice.findUniqueOrThrow({
          where: { id: invoiceId },
          include: { customer: true },
        });
        if (invoice.status === InvoiceStatus.CANCELLED) {
          throw new AppError(409, 'INVOICE_CANCELLED', `Invoice ${invoice.invoiceNumber} is already cancelled.`);
        }

        await assertPeriodOpen(tx, new Date(), `issue credit note on ${invoice.invoiceNumber}`);

        const totalCreditKes = Number((input.amountKes + input.vatKes).toFixed(2));
        const remainingKes = Math.max(
          0,
          Number(
            (
              Number(invoice.totalKes) -
              Number(invoice.paidKes) -
              Number(invoice.creditedKes)
            ).toFixed(2)
          )
        );
        if (totalCreditKes > remainingKes + 0.01) {
          throw new AppError(
            409,
            'CREDIT_EXCEEDS_OPEN_BALANCE',
            `Credit note KSh ${totalCreditKes.toLocaleString()} exceeds open balance KSh ${remainingKes.toLocaleString()} on ${invoice.invoiceNumber}.`
          );
        }

        const creditNoteNumber = await nextCreditNoteNumber(tx);
        const creditNote = await tx.creditNote.create({
          data: {
            creditNoteNumber,
            invoiceId: invoice.id,
            customerId: invoice.customerId,
            branchId: invoice.branchId,
            amountKes: input.amountKes,
            vatKes: input.vatKes,
            totalKes: totalCreditKes,
            reason: input.reason,
            issuedById: actor.sub,
            issuedByName: actor.name,
          },
        });

        const nextCreditedKes = Number((Number(invoice.creditedKes) + totalCreditKes).toFixed(2));
        const settledTotal = Number(invoice.paidKes) + nextCreditedKes;
        const nextStatus =
          settledTotal >= Number(invoice.totalKes) - 0.01
            ? InvoiceStatus.PAID
            : invoice.status;

        const updatedInvoice = await tx.invoice.update({
          where: { id: invoice.id },
          data: {
            creditedKes: nextCreditedKes,
            status: nextStatus,
          },
          include: {
            lines: true,
            creditNotes: true,
            allocations: true,
            customer: true,
            order: true,
          },
        });

        await lockRowForUpdate(tx, 'Customer', invoice.customerId);
        const customer = await tx.customer.findUniqueOrThrow({ where: { id: invoice.customerId } });
        const nextCustomerBal = Number((Number(customer.currentBalanceKes) - totalCreditKes).toFixed(2));
        await tx.customer.update({
          where: { id: customer.id },
          data: {
            currentBalanceKes: nextCustomerBal,
            overdueDays: nextCustomerBal <= 0 ? 0 : customer.overdueDays,
          },
        });

        await tx.financialLedgerEntry.create({
          data: {
            entryType: LedgerEntryType.CREDIT_NOTE,
            referenceCode: creditNoteNumber,
            amountKes: totalCreditKes,
            customerId: invoice.customerId,
            branchId: invoice.branchId,
            createdById: actor.sub,
            createdByName: actor.name,
            note: `Credit note against ${invoice.invoiceNumber}: ${input.reason}`,
          },
        });

        await postDoubleEntry(tx, {
          sourceType: 'CREDIT_NOTE',
          sourceId: creditNote.id,
          referenceCode: creditNoteNumber,
          description: `Credit Note ${creditNoteNumber} against ${invoice.invoiceNumber}: ${input.reason}`,
          customerId: invoice.customerId,
          orderId: invoice.orderId,
          invoiceId: invoice.id,
          branchId: invoice.branchId,
          createdById: actor.sub,
          createdByName: actor.name,
          lines: [
            { accountCode: GL_CODES.WHOLESALE_SALES, debitKes: totalCreditKes },
            { accountCode: GL_CODES.ACCOUNTS_RECEIVABLE, creditKes: totalCreditKes },
          ],
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'finance',
          action: 'CREDIT_NOTE_ISSUED',
          summary: `Issued Credit Note ${creditNoteNumber} (KSh ${totalCreditKes.toLocaleString()}) against ${invoice.invoiceNumber}. Reason: ${input.reason}`,
          oldValue: `Open KSh ${remainingKes.toLocaleString()}`,
          newValue: `Credited KSh ${totalCreditKes.toLocaleString()}`,
        });

        return {
          creditNote,
          invoice: {
            ...updatedInvoice,
            ...computeInvoiceDueMetadata(updatedInvoice),
          },
        };
      });

      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  }
);

invoicesRouter.post(
  '/:id/cancel',
  requireRoles(Role.FINANCE, Role.ADMIN),
  validateBody(cancelInvoiceSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const invoiceId = String(req.params.id);
      const { reason } = req.body as z.infer<typeof cancelInvoiceSchema>;

      const updated = await prisma.$transaction(async (tx) => {
        await lockRowForUpdate(tx, 'Invoice', invoiceId);
        const invoice = await tx.invoice.findUniqueOrThrow({
          where: { id: invoiceId },
          include: { customer: true, lines: true, order: true },
        });
        if (invoice.status === InvoiceStatus.CANCELLED) {
          throw new AppError(409, 'ALREADY_CANCELLED', `Invoice ${invoice.invoiceNumber} is already cancelled.`);
        }
        if (Number(invoice.paidKes) > 0) {
          throw new AppError(
            409,
            'INVOICE_HAS_PAYMENTS',
            `Invoice ${invoice.invoiceNumber} already has KSh ${Number(invoice.paidKes).toLocaleString()} paid. Issue a Credit Note instead of cancelling.`
          );
        }

        await assertPeriodOpen(tx, new Date(), `cancel invoice ${invoice.invoiceNumber}`);

        const uncreditedRemainder = Math.max(
          0,
          Number((Number(invoice.totalKes) - Number(invoice.creditedKes)).toFixed(2))
        );

        // Detach orderItemId link so items can be cleanly re-invoiced without mutating historical snapshot lines
        await tx.invoiceLine.updateMany({
          where: { invoiceId: invoice.id },
          data: { orderItemId: null },
        });

        const cancelledInvoice = await tx.invoice.update({
          where: { id: invoice.id },
          data: {
            status: InvoiceStatus.CANCELLED,
            cancelledAt: new Date(),
            cancelledById: actor.sub,
            cancelledByName: actor.name,
            cancellationReason: reason,
          },
          include: { lines: true, creditNotes: true, allocations: true, customer: true, order: true },
        });

        if (invoice.order.paymentMode === PaymentMode.CREDIT && uncreditedRemainder > 0) {
          await lockRowForUpdate(tx, 'Customer', invoice.customerId);
          const customer = await tx.customer.findUniqueOrThrow({ where: { id: invoice.customerId } });
          const nextBal = Math.max(
            0,
            Number((Number(customer.currentBalanceKes) - uncreditedRemainder).toFixed(2))
          );
          await tx.customer.update({
            where: { id: customer.id },
            data: {
              currentBalanceKes: nextBal,
              overdueDays: nextBal <= 0 ? 0 : customer.overdueDays,
            },
          });

          await tx.financialLedgerEntry.create({
            data: {
              entryType: LedgerEntryType.REVERSAL,
              referenceCode: `${invoice.invoiceNumber}-CANCEL`,
              amountKes: uncreditedRemainder,
              customerId: invoice.customerId,
              branchId: invoice.branchId,
              createdById: actor.sub,
              createdByName: actor.name,
              note: `Cancelled invoice ${invoice.invoiceNumber}: ${reason}`,
            },
          });

          await postDoubleEntry(tx, {
            sourceType: 'INVOICE_CANCEL',
            sourceId: invoice.id,
            referenceCode: `${invoice.invoiceNumber}-CANCEL`,
            description: `Cancelled Invoice ${invoice.invoiceNumber}: ${reason}`,
            customerId: invoice.customerId,
            orderId: invoice.orderId,
            invoiceId: invoice.id,
            branchId: invoice.branchId,
            createdById: actor.sub,
            createdByName: actor.name,
            lines: [
              { accountCode: GL_CODES.WHOLESALE_SALES, debitKes: uncreditedRemainder },
              { accountCode: GL_CODES.ACCOUNTS_RECEIVABLE, creditKes: uncreditedRemainder },
            ],
          });
        }

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'finance',
          action: 'INVOICE_CANCELLED',
          summary: `Cancelled invoice ${invoice.invoiceNumber} (${invoice.customer.name}). Reason: ${reason}`,
          oldValue: invoice.status,
          newValue: 'CANCELLED',
        });

        return {
          ...cancelledInvoice,
          ...computeInvoiceDueMetadata(cancelledInvoice),
        };
      });

      res.json({ invoice: updated });
    } catch (err) {
      next(err);
    }
  }
);

invoicesRouter.post(
  '/:id/etims-submit',
  requireRoles(Role.FINANCE, Role.ADMIN),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const invoiceId = String(req.params.id);

      const invoice = await prisma.invoice.findUniqueOrThrow({
        where: { id: invoiceId },
        include: {
          customer: true,
          order: true,
          lines: { include: { product: { select: { etimsItemCode: true } } } },
        },
      });
      if (invoice.status === InvoiceStatus.CANCELLED) {
        throw new AppError(409, 'INVOICE_CANCELLED', 'Cancelled invoices cannot be sent to KRA eTIMS.');
      }

      const payload = buildKraEtimsPayload({
        orderNumber: invoice.invoiceNumber,
        createdAt: invoice.issueDate,
        paymentMode: invoice.order.paymentMode,
        customer: { name: invoice.customer.name, kraPin: invoice.customer.kraPin },
        items: invoice.lines.map((l) => ({
          sku: l.sku,
          name: l.productName,
          etimsItemCode: l.product.etimsItemCode,
          unit: l.unit,
          quantity: Number(l.quantity),
          unitPriceKes: Number(l.unitPriceKes),
          lineTotalKes: Number(l.lineTotalKes),
          taxCategory: l.taxCategory,
          vatKes: Number(l.vatKes),
        })),
      });

      const adapterResult = await submitToEtimsAdapter(payload);
      const nextEtimsStatus = adapterResult.submitted
        ? 'SUBMITTED'
        : adapterResult.mode === 'READY_FOR_ACTIVATION'
          ? 'READY_SANDBOX'
          : 'FAILED';

      const saved = await prisma.$transaction(async (tx) => {
        const updated = await tx.invoice.update({
          where: { id: invoice.id },
          data: {
            etimsStatus: nextEtimsStatus,
            etimsReceiptNo: adapterResult.controlRef,
            etimsQrUrl: `https://etims.kra.go.ke/common/link/etims/receipt/indexEtimsReceiptData?Data=${encodeURIComponent(adapterResult.controlRef)}`,
            etimsSubmittedAt: adapterResult.submitted ? new Date() : null,
            etimsPayload: payload as unknown as Prisma.InputJsonValue,
          },
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'finance',
          action: 'INVOICE_ETIMS_PREPARED',
          summary: `KRA eTIMS status for ${invoice.invoiceNumber}: ${nextEtimsStatus} (${adapterResult.controlRef}).`,
          oldValue: invoice.etimsStatus,
          newValue: nextEtimsStatus,
        });

        return updated;
      });

      res.json({
        invoice: saved,
        etims: adapterResult,
        readiness: getEtimsIntegrationReadiness(),
      });
    } catch (err) {
      next(err);
    }
  }
);
