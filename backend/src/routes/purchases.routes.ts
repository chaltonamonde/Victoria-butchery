import {
  ApprovalStatus,
  ApprovalType,
  CashDirection,
  DocumentStatus,
  LedgerEntryType,
  PurchaseOrderStatus,
  Role,
  StoreMovementType,
} from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { writeAuditLog } from '../lib/audit.js';
import { getAccountCashSummary } from '../lib/cashAccounts.js';
import { strictIsoDateSchema } from '../lib/domainRules.js';
import { createRoleNotification } from '../lib/notifications.js';
import { prisma } from '../lib/prisma.js';
import { hasCapability } from '../lib/rbac.js';
import {
  nextCashTxCode,
  nextGrnBatchCode,
  nextGrnNumber,
  nextMovementCode,
  nextPoNumber,
  nextSupplierCode,
  nextSupplierInvoiceVoucher,
} from '../lib/sequences.js';
import { requireAuth, requireCapability, requireRoles } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { validateBody } from '../middleware/validate.js';

export const purchasesRouter = Router();

purchasesRouter.use(requireAuth);

const createPoSchema = z.object({
  supplierId: z.string().min(1),
  destinationBranchId: z.string().min(1),
  expectedDate: strictIsoDateSchema,
  requisitionId: z.string().min(1).optional(),
  saveAsDraft: z.boolean().optional(),
  notes: z.string().max(400).optional(),
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        orderedKg: z.number().positive(),
        unitCostPerKg: z.number().positive(),
      })
    )
    .min(1),
});

const submitPoSchema = z.object({
  supplierId: z.string().min(1).optional(),
  destinationBranchId: z.string().min(1).optional(),
  expectedDate: strictIsoDateSchema.optional(),
  notes: z.string().max(400).optional(),
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        orderedKg: z.number().positive(),
        unitCostPerKg: z.number().positive(),
      })
    )
    .min(1)
    .optional(),
});

const lpoDecisionSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED']),
  rejectionReason: z.string().max(400).optional(),
});

const sendToSupplierSchema = z.object({
  channel: z.enum(['WhatsApp', 'Email', 'Printed Hand-off']).default('Printed Hand-off'),
});

const MAX_INVOICE_BYTES = 5 * 1024 * 1024;
const ALLOWED_INVOICE_MIMES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
]);

const uploadInvoiceSchema = z.object({
  supplierInvoiceRef: z.string().trim().min(2).max(80),
  amountKes: z.number().positive(),
  invoiceDate: strictIsoDateSchema,
  dueDate: strictIsoDateSchema.optional(),
  notes: z.string().max(400).optional(),
  submitNow: z.boolean().default(true),
  fileName: z.string().trim().min(1).max(160).optional(),
  mimeType: z.string().trim().max(100).optional(),
  fileSizeBytes: z.number().int().min(0).max(MAX_INVOICE_BYTES).optional(),
  fileDataBase64: z.string().max(7_000_000).optional(),
});

function isPoApproved(po: { status: PurchaseOrderStatus; docStatus?: DocumentStatus | null }): boolean {
  if (
    po.status === PurchaseOrderStatus.PENDING_FINANCE_APPROVAL ||
    po.status === PurchaseOrderStatus.REJECTED
  ) {
    return false;
  }
  if (
    po.docStatus &&
    po.docStatus !== DocumentStatus.APPROVED &&
    po.docStatus !== DocumentStatus.COMPLETED
  ) {
    return false;
  }
  return true;
}

const grnSchema = z.object({
  poId: z.string().min(1),
  poItemId: z.string().min(1).optional(),
  coldRoomId: z.string().min(1),
  receivedWeightKg: z.number().positive(),
  tempAtIntakeC: z.number().min(-25).max(15),
  qualityGrade: z.enum(['Prime A', 'Choice B', 'Standard']),
  qualityPassed: z.boolean(),
  expiryDate: strictIsoDateSchema,
});

const createSupplierSchema = z.object({
  name: z.string().min(2).max(150),
  region: z.string().min(2).max(100),
  specialty: z.string().min(2).max(150),
  phone: z.string().min(8).max(30),
  kraPin: z.string().max(30).optional(),
});

const paySupplierSchema = z.object({
  amountKes: z.number().positive(),
  method: z.enum(['MPESA', 'CASH', 'BANK']),
  referenceCode: z.string().min(2).max(80),
  note: z.string().max(400).optional(),
});

const payInvoiceSchema = z.object({
  cashAccountId: z.string().min(1),
  paymentMethod: z.enum(['MPESA', 'CASH', 'BANK']),
  paymentReference: z.string().min(2).max(80),
  note: z.string().max(400).optional(),
});

purchasesRouter.get(
  '/overview',
  requireRoles(Role.ADMIN, Role.OPS, Role.FINANCE, Role.PROCUREMENT, Role.STORE),
  async (req, res, next) => {
  try {
    const actor = req.user!;
    const canSeeFinance = hasCapability(actor.role, 'canViewCompanyProfit');
    const canSeeAccountCash = actor.role !== Role.STORE;
    const [suppliers, purchaseOrders, grns, cashSummary, supplierInvoices] = await Promise.all([
      prisma.supplier.findMany({ orderBy: { name: 'asc' } }),
      prisma.purchaseOrder.findMany({
        orderBy: { createdAt: 'desc' },
        include: { items: true, supplier: true, destinationBranch: true },
      }),
      prisma.goodsReceivedNote.findMany({ orderBy: { receivedAt: 'desc' } }),
      canSeeAccountCash ? getAccountCashSummary(prisma) : Promise.resolve(null),
      canSeeAccountCash && typeof prisma.supplierInvoice?.findMany === 'function'
        ? prisma.supplierInvoice.findMany({
            orderBy: { createdAt: 'desc' },
            select: {
              id: true,
              voucherNumber: true,
              supplierInvoiceRef: true,
              amountKes: true,
              invoiceDate: true,
              dueDate: true,
              status: true,
              notes: true,
              rejectionReason: true,
              fileName: true,
              mimeType: true,
              fileSizeBytes: true,
              uploadedById: true,
              uploadedByName: true,
              submittedAt: true,
              reviewedByName: true,
              reviewedAt: true,
              paidFromAccountId: true,
              paidByName: true,
              paidAt: true,
              paymentMethod: true,
              paymentReference: true,
              createdAt: true,
              poId: true,
              supplierId: true,
            },
          })
        : Promise.resolve([]),
    ]);

    const sanitizedSuppliers = suppliers.map((s) => ({
      ...s,
      payableBalanceKes: canSeeFinance ? s.payableBalanceKes : 0,
      kraPin: canSeeFinance ? s.kraPin : undefined,
    }));
    const sanitizedGrns = grns.map((g) => ({
      ...g,
      totalValueKes: canSeeFinance ? g.totalValueKes : 0,
    }));
    const sanitizedPos =
      actor.role === Role.STORE
        ? purchaseOrders
            .filter((p) => isPoApproved(p))
            .map((p) => ({
              ...p,
              totalKes: 0,
              items: p.items.map((i) => ({ ...i, unitCostPerKg: 0, lineTotalKes: 0 })),
            }))
        : purchaseOrders;

    res.json({
      suppliers: sanitizedSuppliers,
      purchaseOrders: sanitizedPos,
      grns: sanitizedGrns,
      cashAccounts: cashSummary?.accounts ?? [],
      cashSummary,
      supplierInvoices,
    });
  } catch (err) {
    next(err);
  }
});

purchasesRouter.post(
  '/orders',
  requireRoles(Role.ADMIN, Role.OPS, Role.PROCUREMENT),
  validateBody(createPoSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const input = req.body as z.infer<typeof createPoSchema>;

      const po = await prisma.$transaction(async (tx) => {
        const supplier = await tx.supplier.findUniqueOrThrow({
          where: { id: input.supplierId },
        });
        const itemsData = input.items.map((i) => ({
          productId: i.productId,
          orderedKg: i.orderedKg,
          unitCostPerKg: i.unitCostPerKg,
          lineTotalKes: Math.round(i.orderedKg * i.unitCostPerKg),
        }));

        const totalKes = itemsData.reduce((s, i) => s + i.lineTotalKes, 0);
        const isDraft = Boolean(input.saveAsDraft);

        if (!isDraft) {
          const cash = await getAccountCashSummary(tx);
          if (cash.hasCashAccountsConfigured && totalKes > cash.availableForLpoKes + 0.01) {
            throw new AppError(
              409,
              'INSUFFICIENT_ACCOUNT_CASH',
              `LPO total (KSh ${totalKes.toLocaleString()}) exceeds available cash headroom in accounts (KSh ${cash.availableForLpoKes.toLocaleString()}). Save as Draft or adjust quantities.`
            );
          }
        }

        const poNumber = await nextPoNumber(tx);
        const now = new Date();

        const created = await tx.purchaseOrder.create({
          data: {
            poNumber,
            supplierId: supplier.id,
            destinationBranchId: input.destinationBranchId,
            expectedDate: new Date(input.expectedDate),
            createdByName: actor.name,
            status: PurchaseOrderStatus.PENDING_FINANCE_APPROVAL,
            docStatus: isDraft ? DocumentStatus.DRAFT : DocumentStatus.PENDING,
            requisitionId: input.requisitionId,
            submittedAt: isDraft ? null : now,
            totalKes,
            notes: input.notes,
            items: { create: itemsData },
          },
          include: { items: true },
        });

        if (!isDraft) {
          await tx.approvalRequest.create({
            data: {
              type: ApprovalType.PO_OVER_250K,
              title: `Approve LPO ${poNumber} — ${supplier.name}`,
              subtitle: `Submitted by ${actor.name} · Requires Finance & Accounts sign-off before printing/sending`,
              metricBadge: `KSh ${totalKes.toLocaleString()}`,
              requestedByName: actor.name,
              requiredRole: Role.FINANCE,
              status: ApprovalStatus.PENDING,
              referenceId: created.id,
              proposedAmount: totalKes,
            },
          });

          if (typeof tx.roleNotification?.create === 'function') {
            await createRoleNotification(tx, {
              targetRole: Role.FINANCE,
              title: `LPO ${poNumber} Submitted for Approval`,
              message: `${actor.name} submitted LPO ${poNumber} (${supplier.name}, KSh ${totalKes.toLocaleString()}) for Finance approval.`,
              module: 'purchases',
              referenceType: 'purchase_order',
              referenceId: created.id,
            });
          }
        }

        if (input.requisitionId && typeof tx.stockRequisition?.updateMany === 'function') {
          await tx.stockRequisition.updateMany({
            where: { id: input.requisitionId, status: DocumentStatus.APPROVED },
            data: { status: DocumentStatus.COMPLETED },
          });
        }

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'purchases',
          action: isDraft ? 'PO_DRAFTED' : 'PO_APPROVAL_REQUESTED',
          summary: `${poNumber} with ${supplier.name} (KSh ${totalKes.toLocaleString()}).`,
          oldValue: 'Draft',
          newValue: isDraft ? DocumentStatus.DRAFT : DocumentStatus.PENDING,
        });

        return created;
      });

      res.status(201).json({ purchaseOrder: po });
    } catch (err) {
      next(err);
    }
  }
);

purchasesRouter.patch(
  '/orders/:id/submit',
  requireRoles(Role.ADMIN, Role.OPS, Role.PROCUREMENT),
  validateBody(submitPoSchema),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;
      const input = req.body as z.infer<typeof submitPoSchema>;

      const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.purchaseOrder.findUniqueOrThrow({
          where: { id },
          include: { items: true, supplier: true },
        });

        if (
          existing.docStatus !== DocumentStatus.DRAFT &&
          existing.docStatus !== DocumentStatus.REJECTED &&
          existing.status !== PurchaseOrderStatus.REJECTED
        ) {
          throw new AppError(
            409,
            'PO_NOT_EDITABLE',
            `Only Draft or Rejected LPOs can be submitted to Finance (current: ${existing.docStatus}).`
          );
        }

        let totalKes = Number(existing.totalKes);
        let targetSupplierId = existing.supplierId;
        let supplierName = existing.supplier.name;
        if (input.supplierId && input.supplierId !== existing.supplierId) {
          const nextSup = await tx.supplier.findUniqueOrThrow({ where: { id: input.supplierId } });
          targetSupplierId = nextSup.id;
          supplierName = nextSup.name;
        }

        let itemsReplacement:
          | {
              deleteMany: Record<string, never>;
              create: {
                productId: string;
                orderedKg: number;
                unitCostPerKg: number;
                lineTotalKes: number;
              }[];
            }
          | undefined;

        if (input.items) {
          const nextItems = input.items.map((i) => ({
            productId: i.productId,
            orderedKg: i.orderedKg,
            unitCostPerKg: i.unitCostPerKg,
            lineTotalKes: Math.round(i.orderedKg * i.unitCostPerKg),
          }));
          totalKes = nextItems.reduce((s, i) => s + i.lineTotalKes, 0);
          itemsReplacement = { deleteMany: {}, create: nextItems };
        }

        const cash = await getAccountCashSummary(tx);
        if (cash.hasCashAccountsConfigured && totalKes > cash.availableForLpoKes + 0.01) {
          throw new AppError(
            409,
            'INSUFFICIENT_ACCOUNT_CASH',
            `LPO total (KSh ${totalKes.toLocaleString()}) exceeds available cash headroom in accounts (KSh ${cash.availableForLpoKes.toLocaleString()}).`
          );
        }

        const saved = await tx.purchaseOrder.update({
          where: { id },
          data: {
            supplierId: targetSupplierId,
            ...(input.destinationBranchId ? { destinationBranchId: input.destinationBranchId } : {}),
            ...(input.expectedDate ? { expectedDate: new Date(input.expectedDate) } : {}),
            ...(input.notes !== undefined ? { notes: input.notes } : {}),
            totalKes,
            status: PurchaseOrderStatus.PENDING_FINANCE_APPROVAL,
            docStatus: DocumentStatus.PENDING,
            rejectionReason: null,
            submittedAt: new Date(),
            ...(itemsReplacement ? { items: itemsReplacement } : {}),
          },
          include: { items: true },
        });

        await tx.approvalRequest.create({
          data: {
            type: ApprovalType.PO_OVER_250K,
            title: `Approve LPO ${saved.poNumber} — ${supplierName}`,
            subtitle: `Submitted by ${actor.name} · Requires Finance & Accounts approval`,
            metricBadge: `KSh ${totalKes.toLocaleString()}`,
            requestedByName: actor.name,
            requiredRole: Role.FINANCE,
            status: ApprovalStatus.PENDING,
            referenceId: saved.id,
            proposedAmount: totalKes,
          },
        });

        if (typeof tx.roleNotification?.create === 'function') {
          await createRoleNotification(tx, {
            targetRole: Role.FINANCE,
            title: `LPO ${saved.poNumber} Submitted for Approval`,
            message: `${actor.name} submitted ${saved.poNumber} (KSh ${totalKes.toLocaleString()}) to Finance & Accounts.`,
            module: 'purchases',
            referenceType: 'purchase_order',
            referenceId: saved.id,
          });
        }

        if (saved.requisitionId && typeof tx.stockRequisition?.updateMany === 'function') {
          await tx.stockRequisition.updateMany({
            where: { id: saved.requisitionId, status: DocumentStatus.APPROVED },
            data: { status: DocumentStatus.COMPLETED },
          });
        }

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'purchases',
          action: 'PO_SUBMITTED',
          summary: `Submitted LPO ${saved.poNumber} (${supplierName}, KSh ${totalKes.toLocaleString()}) to Finance.`,
          oldValue: existing.docStatus,
          newValue: DocumentStatus.PENDING,
        });

        return saved;
      });

      res.json({ purchaseOrder: updated });
    } catch (err) {
      next(err);
    }
  }
);

purchasesRouter.post(
  '/orders/:id/decision',
  requireRoles(Role.FINANCE, Role.ADMIN, Role.OPS),
  validateBody(lpoDecisionSchema),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;
      const { decision, rejectionReason } = req.body as z.infer<typeof lpoDecisionSchema>;

      if (decision === 'REJECTED' && (!rejectionReason || rejectionReason.trim().length < 3)) {
        throw new AppError(
          400,
          'REJECTION_REASON_REQUIRED',
          'Provide a clear rejection reason before returning an LPO to Procurement.'
        );
      }

      const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.purchaseOrder.findUniqueOrThrow({
          where: { id },
          include: { items: true, supplier: true },
        });
        if (
          existing.docStatus !== DocumentStatus.PENDING &&
          existing.status !== PurchaseOrderStatus.PENDING_FINANCE_APPROVAL
        ) {
          throw new AppError(
            409,
            'PO_ALREADY_DECIDED',
            `LPO ${existing.poNumber} is already ${existing.docStatus}.`
          );
        }

        const now = new Date();
        const saved = await tx.purchaseOrder.update({
          where: { id },
          data: {
            status:
              decision === 'APPROVED'
                ? PurchaseOrderStatus.APPROVED
                : PurchaseOrderStatus.REJECTED,
            docStatus:
              decision === 'APPROVED' ? DocumentStatus.APPROVED : DocumentStatus.REJECTED,
            approvedByName: decision === 'APPROVED' ? actor.name : existing.approvedByName,
            reviewedByName: actor.name,
            reviewedAt: now,
            rejectionReason: decision === 'REJECTED' ? rejectionReason!.trim() : null,
          },
          include: { items: true },
        });

        if (typeof tx.approvalRequest?.updateMany === 'function') {
          await tx.approvalRequest.updateMany({
            where: {
              referenceId: existing.id,
              type: ApprovalType.PO_OVER_250K,
              status: ApprovalStatus.PENDING,
            },
            data: {
              status:
                decision === 'APPROVED' ? ApprovalStatus.APPROVED : ApprovalStatus.REJECTED,
              decidedByName: actor.name,
              decidedAt: now,
            },
          });
        }

        if (typeof tx.roleNotification?.create === 'function') {
          await createRoleNotification(tx, {
            targetRole: Role.PROCUREMENT,
            title:
              decision === 'APPROVED'
                ? `LPO ${saved.poNumber} Approved`
                : `LPO ${saved.poNumber} Rejected`,
            message:
              decision === 'APPROVED'
                ? `${actor.name} approved ${saved.poNumber} (${existing.supplier.name}). Ready to print & send to supplier.`
                : `Returned by ${actor.name}: ${rejectionReason!.trim()}`,
            module: 'purchases',
            referenceType: 'purchase_order',
            referenceId: saved.id,
          });
        }

        const backupTag = actor.role !== Role.FINANCE ? ' [Backup Approver]' : '';
        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'purchases',
          action: decision === 'APPROVED' ? 'PO_APPROVED' : 'PO_REJECTED',
          summary: `${actor.name}${backupTag} ${decision.toLowerCase()} LPO ${saved.poNumber}${rejectionReason ? `: ${rejectionReason.trim()}` : ''}.`,
          oldValue: existing.docStatus,
          newValue: saved.docStatus,
        });

        return saved;
      });

      res.json({ purchaseOrder: updated });
    } catch (err) {
      next(err);
    }
  }
);

purchasesRouter.get(
  '/orders/:id/printable',
  requireRoles(Role.PROCUREMENT, Role.FINANCE, Role.ADMIN, Role.OPS, Role.STORE),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;
      const po = await prisma.purchaseOrder.findUniqueOrThrow({
        where: { id },
        include: { items: true, supplier: true, destinationBranch: true },
      });

      if (!isPoApproved(po)) {
        throw new AppError(
          403,
          'LPO_NOT_APPROVED',
          `LPO ${po.poNumber} cannot be printed until approved by Finance & Accounts.`
        );
      }

      await writeAuditLog(prisma, {
        actorId: actor.sub,
        actorRole: actor.role,
        actorName: actor.name,
        module: 'purchases',
        action: 'LPO_PRINTED',
        summary: `${actor.name} opened/printed approved LPO ${po.poNumber}.`,
        oldValue: po.docStatus,
        newValue: 'PRINTED',
      });

      const responsePo =
        actor.role === Role.STORE
          ? {
              ...po,
              totalKes: 0,
              items: po.items.map((i) => ({ ...i, unitCostPerKg: 0, lineTotalKes: 0 })),
            }
          : po;

      res.json({ purchaseOrder: responsePo });
    } catch (err) {
      next(err);
    }
  }
);

purchasesRouter.post(
  '/orders/:id/send-to-supplier',
  requireRoles(Role.PROCUREMENT, Role.ADMIN, Role.OPS),
  validateBody(sendToSupplierSchema),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;
      const { channel } = req.body as z.infer<typeof sendToSupplierSchema>;

      const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.purchaseOrder.findUniqueOrThrow({
          where: { id },
          include: { items: true, supplier: true },
        });
        if (!isPoApproved(existing)) {
          throw new AppError(
            403,
            'LPO_NOT_APPROVED',
            `LPO ${existing.poNumber} cannot be sent to supplier before Finance approval.`
          );
        }

        const saved = await tx.purchaseOrder.update({
          where: { id },
          data: {
            sentToSupplierAt: new Date(),
            sentToSupplierBy: actor.name,
            supplierDispatchChannel: channel,
          },
          include: { items: true },
        });

        if (typeof tx.roleNotification?.create === 'function') {
          await createRoleNotification(tx, {
            targetRole: Role.STORE,
            title: `LPO ${saved.poNumber} Sent to Supplier`,
            message: `${actor.name} dispatched approved ${saved.poNumber} to ${existing.supplier.name} (${channel}). Expect delivery against this LPO.`,
            module: 'stock',
            referenceType: 'purchase_order',
            referenceId: saved.id,
          });
        }

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'purchases',
          action: 'LPO_SENT_TO_SUPPLIER',
          summary: `${actor.name} sent approved ${saved.poNumber} to ${existing.supplier.name} via ${channel}.`,
          oldValue: existing.sentToSupplierAt ? 'Already sent' : 'Approved (Not Sent)',
          newValue: `Sent (${channel})`,
        });

        return saved;
      });

      res.json({ purchaseOrder: updated });
    } catch (err) {
      next(err);
    }
  }
);

purchasesRouter.post(
  '/orders/:id/invoices',
  requireRoles(Role.PROCUREMENT, Role.ADMIN, Role.OPS),
  validateBody(uploadInvoiceSchema),
  async (req, res, next) => {
    try {
      const poId = String(req.params.id);
      const actor = req.user!;
      const input = req.body as z.infer<typeof uploadInvoiceSchema>;

      if (input.fileDataBase64) {
        if (!input.mimeType || !ALLOWED_INVOICE_MIMES.has(input.mimeType)) {
          throw new AppError(
            400,
            'INVALID_FILE_TYPE',
            'Invoice attachment must be PDF, PNG, JPEG, or WebP.'
          );
        }
        const rawBytes = Buffer.from(input.fileDataBase64, 'base64').byteLength;
        if (rawBytes > MAX_INVOICE_BYTES) {
          throw new AppError(400, 'FILE_TOO_LARGE', 'Invoice file must not exceed 5 MB.');
        }
      }

      const invoice = await prisma.$transaction(async (tx) => {
        const po = await tx.purchaseOrder.findUniqueOrThrow({
          where: { id: poId },
          include: { supplier: true },
        });
        if (!isPoApproved(po)) {
          throw new AppError(
            409,
            'LPO_NOT_APPROVED',
            `Cannot upload supplier invoice before ${po.poNumber} is approved.`
          );
        }

        const voucherNumber = await nextSupplierInvoiceVoucher(tx);
        const status = input.submitNow ? DocumentStatus.PENDING : DocumentStatus.DRAFT;

        const created = await tx.supplierInvoice.create({
          data: {
            voucherNumber,
            supplierInvoiceRef: input.supplierInvoiceRef.trim(),
            poId: po.id,
            supplierId: po.supplierId,
            amountKes: input.amountKes,
            invoiceDate: new Date(input.invoiceDate),
            dueDate: input.dueDate ? new Date(input.dueDate) : null,
            status,
            notes: input.notes?.trim(),
            fileName: input.fileName,
            mimeType: input.mimeType,
            fileSizeBytes: input.fileSizeBytes,
            fileDataBase64: input.fileDataBase64,
            uploadedById: actor.sub,
            uploadedByName: actor.name,
            submittedAt: input.submitNow ? new Date() : null,
          },
          select: {
            id: true,
            voucherNumber: true,
            supplierInvoiceRef: true,
            poId: true,
            supplierId: true,
            amountKes: true,
            invoiceDate: true,
            dueDate: true,
            status: true,
            notes: true,
            rejectionReason: true,
            fileName: true,
            mimeType: true,
            fileSizeBytes: true,
            uploadedById: true,
            uploadedByName: true,
            submittedAt: true,
            createdAt: true,
          },
        });

        if (input.submitNow && typeof tx.roleNotification?.create === 'function') {
          await createRoleNotification(tx, {
            targetRole: Role.FINANCE,
            title: `Supplier Invoice ${created.supplierInvoiceRef} (${voucherNumber})`,
            message: `${actor.name} uploaded ${po.supplier.name} invoice for ${po.poNumber} (KSh ${Number(created.amountKes).toLocaleString()}) for payment approval.`,
            module: 'purchases',
            referenceType: 'supplier_invoice',
            referenceId: created.id,
          });
        }

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'purchases',
          action: input.submitNow ? 'SUPPLIER_INVOICE_SUBMITTED' : 'SUPPLIER_INVOICE_DRAFTED',
          summary: `${voucherNumber} (${created.supplierInvoiceRef}) for ${po.poNumber}: KSh ${Number(created.amountKes).toLocaleString()}.`,
          oldValue: 'None',
          newValue: status,
        });

        return created;
      });

      res.status(201).json({ invoice });
    } catch (err) {
      next(err);
    }
  }
);

purchasesRouter.patch(
  '/invoices/:id/submit',
  requireRoles(Role.PROCUREMENT, Role.ADMIN, Role.OPS),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;

      const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.supplierInvoice.findUniqueOrThrow({
          where: { id },
          include: { po: true, supplier: true },
        });
        if (
          existing.status !== DocumentStatus.DRAFT &&
          existing.status !== DocumentStatus.REJECTED
        ) {
          throw new AppError(
            409,
            'INVOICE_NOT_SUBMITTABLE',
            `Invoice ${existing.voucherNumber} is already ${existing.status}.`
          );
        }

        const saved = await tx.supplierInvoice.update({
          where: { id },
          data: {
            status: DocumentStatus.PENDING,
            rejectionReason: null,
            submittedAt: new Date(),
          },
          select: {
            id: true,
            voucherNumber: true,
            supplierInvoiceRef: true,
            poId: true,
            supplierId: true,
            amountKes: true,
            invoiceDate: true,
            dueDate: true,
            status: true,
            notes: true,
            rejectionReason: true,
            fileName: true,
            mimeType: true,
            fileSizeBytes: true,
            uploadedById: true,
            uploadedByName: true,
            submittedAt: true,
            createdAt: true,
          },
        });

        if (typeof tx.roleNotification?.create === 'function') {
          await createRoleNotification(tx, {
            targetRole: Role.FINANCE,
            title: `Supplier Invoice ${saved.supplierInvoiceRef} Ready`,
            message: `${actor.name} submitted ${existing.supplier.name} invoice (${saved.voucherNumber}, KSh ${Number(saved.amountKes).toLocaleString()}) to Finance.`,
            module: 'purchases',
            referenceType: 'supplier_invoice',
            referenceId: saved.id,
          });
        }

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'purchases',
          action: 'SUPPLIER_INVOICE_SUBMITTED',
          summary: `Submitted ${saved.voucherNumber} (${existing.po.poNumber}) for payment approval.`,
          oldValue: existing.status,
          newValue: DocumentStatus.PENDING,
        });

        return saved;
      });

      res.json({ invoice: updated });
    } catch (err) {
      next(err);
    }
  }
);

purchasesRouter.post(
  '/invoices/:id/pay',
  requireRoles(Role.FINANCE, Role.ADMIN, Role.OPS),
  validateBody(payInvoiceSchema),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;
      const input = req.body as z.infer<typeof payInvoiceSchema>;

      const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.supplierInvoice.findUniqueOrThrow({
          where: { id },
          include: { po: true, supplier: true },
        });
        if (existing.paidAt || existing.status === DocumentStatus.COMPLETED) {
          throw new AppError(
            409,
            'INVOICE_ALREADY_PAID',
            `Invoice ${existing.voucherNumber} is already settled.`
          );
        }
        if (existing.status !== DocumentStatus.APPROVED) {
          throw new AppError(
            409,
            'INVOICE_NOT_APPROVED',
            `Invoice ${existing.voucherNumber} must be APPROVED before disbursement.`
          );
        }

        const account = await tx.cashAccount.findUnique({
          where: { id: input.cashAccountId },
        });
        if (!account || !account.active) {
          throw new AppError(404, 'CASH_ACCOUNT_NOT_FOUND', 'Select an active payment account.');
        }

        const amount = Number(existing.amountKes);
        const currentCashBal = Number(account.balanceKes);
        if (amount > currentCashBal + 0.01) {
          throw new AppError(
            409,
            'INSUFFICIENT_ACCOUNT_CASH',
            `${account.name} balance (KSh ${currentCashBal.toLocaleString()}) is below invoice amount (KSh ${amount.toLocaleString()}).`
          );
        }

        const now = new Date();
        const refCode = input.paymentReference.trim().toUpperCase();

        await tx.cashAccount.update({
          where: { id: account.id },
          data: { balanceKes: Number((currentCashBal - amount).toFixed(2)) },
        });

        const oldSupBal = Number(existing.supplier.payableBalanceKes);
        if (oldSupBal > 0) {
          await tx.supplier.update({
            where: { id: existing.supplierId },
            data: { payableBalanceKes: Math.max(0, Number((oldSupBal - amount).toFixed(2))) },
          });
        }

        const saved = await tx.supplierInvoice.update({
          where: { id },
          data: {
            status: DocumentStatus.COMPLETED,
            paidFromAccountId: account.id,
            paidByName: actor.name,
            paidAt: now,
            paymentMethod: input.paymentMethod,
            paymentReference: refCode,
          },
          select: {
            id: true,
            voucherNumber: true,
            supplierInvoiceRef: true,
            poId: true,
            supplierId: true,
            amountKes: true,
            invoiceDate: true,
            dueDate: true,
            status: true,
            notes: true,
            rejectionReason: true,
            fileName: true,
            mimeType: true,
            fileSizeBytes: true,
            uploadedById: true,
            uploadedByName: true,
            submittedAt: true,
            reviewedByName: true,
            reviewedAt: true,
            paidFromAccountId: true,
            paidByName: true,
            paidAt: true,
            paymentMethod: true,
            paymentReference: true,
            createdAt: true,
          },
        });

        if (typeof tx.cashTransaction?.create === 'function') {
          const txCode = await nextCashTxCode(tx);
          await tx.cashTransaction.create({
            data: {
              txCode,
              direction: CashDirection.OUT,
              category: 'SUPPLIER_PAYMENT',
              status: DocumentStatus.COMPLETED,
              amountKes: amount,
              cashAccountId: account.id,
              branchId: actor.branchId,
              counterparty: existing.supplier.name,
              referenceCode: refCode,
              description: `Paid ${existing.supplier.name} (${saved.voucherNumber} / ${existing.po.poNumber})`,
              submittedById: actor.sub,
              submittedByName: actor.name,
              submittedByRole: actor.role,
              submittedAt: now,
              reviewedByName: actor.name,
              reviewedAt: now,
            },
          });
        }

        await tx.financialLedgerEntry.create({
          data: {
            entryType: LedgerEntryType.SUPPLIER_PAYMENT,
            referenceCode: refCode,
            amountKes: amount,
            supplierId: existing.supplierId,
            branchId: actor.branchId,
            note:
              input.note?.trim() ||
              `Paid invoice ${saved.voucherNumber} (${existing.supplierInvoiceRef}) from ${account.code}`,
          },
        });

        if (typeof tx.roleNotification?.create === 'function') {
          await createRoleNotification(tx, {
            targetRole: Role.PROCUREMENT,
            title: `Supplier Paid: ${saved.voucherNumber}`,
            message: `${actor.name} paid ${existing.supplier.name} KSh ${amount.toLocaleString()} from ${account.name} (Ref: ${refCode}).`,
            module: 'purchases',
            referenceType: 'supplier_invoice',
            referenceId: saved.id,
          });
        }

        const backupTag = actor.role !== Role.FINANCE ? ' [Backup Approver]' : '';
        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'purchases',
          action: 'SUPPLIER_INVOICE_PAID',
          summary: `Disbursed KSh ${amount.toLocaleString()} for ${saved.voucherNumber} (${existing.supplier.name}) from ${account.code} (${refCode}) by ${actor.name}${backupTag}.`,
          oldValue: `${account.name}: KSh ${currentCashBal.toLocaleString()}`,
          newValue: `${account.name}: KSh ${(currentCashBal - amount).toLocaleString()}`,
        });

        return saved;
      });

      res.status(201).json({ invoice: updated });
    } catch (err) {
      next(err);
    }
  }
);

purchasesRouter.post(
  '/invoices/:id/decision',
  requireRoles(Role.FINANCE, Role.ADMIN, Role.OPS),
  validateBody(lpoDecisionSchema),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;
      const { decision, rejectionReason } = req.body as z.infer<typeof lpoDecisionSchema>;

      if (decision === 'REJECTED' && (!rejectionReason || rejectionReason.trim().length < 3)) {
        throw new AppError(
          400,
          'REJECTION_REASON_REQUIRED',
          'Provide a clear rejection reason before returning an invoice to Procurement.'
        );
      }

      const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.supplierInvoice.findUniqueOrThrow({
          where: { id },
          include: { po: true, supplier: true },
        });
        if (existing.status !== DocumentStatus.PENDING) {
          throw new AppError(
            409,
            'INVOICE_ALREADY_DECIDED',
            `Invoice ${existing.voucherNumber} is already ${existing.status}.`
          );
        }

        const saved = await tx.supplierInvoice.update({
          where: { id },
          data: {
            status:
              decision === 'APPROVED' ? DocumentStatus.APPROVED : DocumentStatus.REJECTED,
            reviewedByName: actor.name,
            reviewedAt: new Date(),
            rejectionReason: decision === 'REJECTED' ? rejectionReason!.trim() : null,
          },
          select: {
            id: true,
            voucherNumber: true,
            supplierInvoiceRef: true,
            poId: true,
            supplierId: true,
            amountKes: true,
            invoiceDate: true,
            dueDate: true,
            status: true,
            notes: true,
            rejectionReason: true,
            fileName: true,
            mimeType: true,
            fileSizeBytes: true,
            uploadedById: true,
            uploadedByName: true,
            submittedAt: true,
            reviewedByName: true,
            reviewedAt: true,
            createdAt: true,
          },
        });

        if (typeof tx.roleNotification?.create === 'function') {
          await createRoleNotification(tx, {
            targetRole: Role.PROCUREMENT,
            title:
              decision === 'APPROVED'
                ? `Invoice ${saved.supplierInvoiceRef} Payment Approved`
                : `Invoice ${saved.supplierInvoiceRef} Rejected`,
            message:
              decision === 'APPROVED'
                ? `${actor.name} approved payment of KSh ${Number(saved.amountKes).toLocaleString()} for ${existing.po.poNumber}.`
                : `Returned by ${actor.name}: ${rejectionReason!.trim()}`,
            module: 'purchases',
            referenceType: 'supplier_invoice',
            referenceId: saved.id,
          });
        }

        const backupTag = actor.role !== Role.FINANCE ? ' [Backup Approver]' : '';
        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'purchases',
          action: decision === 'APPROVED' ? 'SUPPLIER_INVOICE_APPROVED' : 'SUPPLIER_INVOICE_REJECTED',
          summary: `${actor.name}${backupTag} ${decision.toLowerCase()} invoice ${saved.voucherNumber} (${existing.supplier.name})${rejectionReason ? `: ${rejectionReason.trim()}` : ''}.`,
          oldValue: existing.status,
          newValue: saved.status,
        });

        return saved;
      });

      res.json({ invoice: updated });
    } catch (err) {
      next(err);
    }
  }
);

purchasesRouter.post(
  '/invoices/:id/pay',
  requireRoles(Role.FINANCE, Role.ADMIN, Role.OPS),
  validateBody(payInvoiceSchema),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;
      const input = req.body as z.infer<typeof payInvoiceSchema>;

      const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.supplierInvoice.findUniqueOrThrow({
          where: { id },
          include: { po: true, supplier: true },
        });
        if (existing.paidAt || existing.status === DocumentStatus.COMPLETED) {
          throw new AppError(
            409,
            'INVOICE_ALREADY_PAID',
            `Invoice ${existing.voucherNumber} is already settled.`
          );
        }
        if (existing.status !== DocumentStatus.APPROVED) {
          throw new AppError(
            409,
            'INVOICE_NOT_APPROVED',
            `Invoice ${existing.voucherNumber} must be APPROVED before disbursement.`
          );
        }

        const account = await tx.cashAccount.findUnique({
          where: { id: input.cashAccountId },
        });
        if (!account || !account.active) {
          throw new AppError(404, 'CASH_ACCOUNT_NOT_FOUND', 'Select an active payment account.');
        }

        const amount = Number(existing.amountKes);
        const currentCashBal = Number(account.balanceKes);
        if (amount > currentCashBal + 0.01) {
          throw new AppError(
            409,
            'INSUFFICIENT_ACCOUNT_CASH',
            `${account.name} balance (KSh ${currentCashBal.toLocaleString()}) is below invoice amount (KSh ${amount.toLocaleString()}).`
          );
        }

        const now = new Date();
        const refCode = input.paymentReference.trim().toUpperCase();

        await tx.cashAccount.update({
          where: { id: account.id },
          data: { balanceKes: Number((currentCashBal - amount).toFixed(2)) },
        });

        const oldSupBal = Number(existing.supplier.payableBalanceKes);
        if (oldSupBal > 0) {
          await tx.supplier.update({
            where: { id: existing.supplierId },
            data: { payableBalanceKes: Math.max(0, Number((oldSupBal - amount).toFixed(2))) },
          });
        }

        const saved = await tx.supplierInvoice.update({
          where: { id },
          data: {
            status: DocumentStatus.COMPLETED,
            paidFromAccountId: account.id,
            paidByName: actor.name,
            paidAt: now,
            paymentMethod: input.paymentMethod,
            paymentReference: refCode,
          },
          select: {
            id: true,
            voucherNumber: true,
            supplierInvoiceRef: true,
            poId: true,
            supplierId: true,
            amountKes: true,
            invoiceDate: true,
            dueDate: true,
            status: true,
            notes: true,
            rejectionReason: true,
            fileName: true,
            mimeType: true,
            fileSizeBytes: true,
            uploadedById: true,
            uploadedByName: true,
            submittedAt: true,
            reviewedByName: true,
            reviewedAt: true,
            paidFromAccountId: true,
            paidByName: true,
            paidAt: true,
            paymentMethod: true,
            paymentReference: true,
            createdAt: true,
          },
        });

        if (typeof tx.cashTransaction?.create === 'function') {
          const txCode = await nextCashTxCode(tx);
          await tx.cashTransaction.create({
            data: {
              txCode,
              direction: CashDirection.OUT,
              category: 'SUPPLIER_PAYMENT',
              status: DocumentStatus.COMPLETED,
              amountKes: amount,
              cashAccountId: account.id,
              branchId: actor.branchId,
              counterparty: existing.supplier.name,
              referenceCode: refCode,
              description: `Paid ${existing.supplier.name} (${saved.voucherNumber} / ${existing.po.poNumber})`,
              submittedById: actor.sub,
              submittedByName: actor.name,
              submittedByRole: actor.role,
              submittedAt: now,
              reviewedByName: actor.name,
              reviewedAt: now,
            },
          });
        }

        await tx.financialLedgerEntry.create({
          data: {
            entryType: LedgerEntryType.SUPPLIER_PAYMENT,
            referenceCode: refCode,
            amountKes: amount,
            supplierId: existing.supplierId,
            branchId: actor.branchId,
            note:
              input.note?.trim() ||
              `Paid invoice ${saved.voucherNumber} (${existing.supplierInvoiceRef}) from ${account.code}`,
          },
        });

        if (typeof tx.roleNotification?.create === 'function') {
          await createRoleNotification(tx, {
            targetRole: Role.PROCUREMENT,
            title: `Supplier Paid: ${saved.voucherNumber}`,
            message: `${actor.name} paid ${existing.supplier.name} KSh ${amount.toLocaleString()} from ${account.name} (Ref: ${refCode}).`,
            module: 'purchases',
            referenceType: 'supplier_invoice',
            referenceId: saved.id,
          });
        }

        const backupTag = actor.role !== Role.FINANCE ? ' [Backup Approver]' : '';
        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'purchases',
          action: 'SUPPLIER_INVOICE_PAID',
          summary: `Disbursed KSh ${amount.toLocaleString()} for ${saved.voucherNumber} (${existing.supplier.name}) from ${account.code} (${refCode}) by ${actor.name}${backupTag}.`,
          oldValue: `${account.name}: KSh ${currentCashBal.toLocaleString()}`,
          newValue: `${account.name}: KSh ${(currentCashBal - amount).toLocaleString()}`,
        });

        return saved;
      });

      res.status(201).json({ invoice: updated });
    } catch (err) {
      next(err);
    }
  }
);

purchasesRouter.get(
  '/invoices/:id/file',
  requireRoles(Role.PROCUREMENT, Role.FINANCE, Role.ADMIN, Role.OPS),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const inv = await prisma.supplierInvoice.findUniqueOrThrow({ where: { id } });
      if (!inv.fileDataBase64) {
        throw new AppError(404, 'ATTACHMENT_NOT_FOUND', 'No file attachment uploaded for this invoice.');
      }
      const buffer = Buffer.from(inv.fileDataBase64, 'base64');
      const safeName = (inv.fileName || `${inv.voucherNumber}.pdf`).replace(/[^\w.\- ]+/g, '_');
      res.setHeader('Content-Type', inv.mimeType || 'application/octet-stream');
      res.setHeader('Content-Disposition', `inline; filename="${safeName}"`);
      res.send(buffer);
    } catch (err) {
      next(err);
    }
  }
);

purchasesRouter.post(
  '/grn',
  requireRoles(Role.STORE, Role.ADMIN, Role.OPS),
  validateBody(grnSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const input = req.body as z.infer<typeof grnSchema>;

      if (!input.qualityPassed) {
        throw new AppError(
          422,
          'QC_FAILED',
          'Quality check failed — reject batch at dock or quarantine before stocking.'
        );
      }

      const grnOutcome = await prisma.$transaction(async (tx) => {
        if (typeof (tx as { $queryRawUnsafe?: unknown }).$queryRawUnsafe === 'function') {
          await tx.$queryRawUnsafe('SELECT "id" FROM "PurchaseOrder" WHERE "id" = $1 FOR UPDATE', input.poId);
        }
        const po = await tx.purchaseOrder.findUniqueOrThrow({
          where: { id: input.poId },
          include: { items: true, supplier: true },
        });
        if (!isPoApproved(po)) {
          throw new AppError(
            409,
            'PO_NOT_APPROVED',
            'Only Finance-approved or partially received Purchase Orders can accept deliveries.'
          );
        }

        const targetItem = input.poItemId
          ? po.items.find((i) => i.id === input.poItemId)
          : po.items.find((i) => Number(i.receivedKg ?? 0) < Number(i.orderedKg)) ?? po.items[0];
        if (!targetItem) {
          throw new AppError(404, 'PO_ITEM_NOT_FOUND', 'Target PO line item not found on this Purchase Order.');
        }

        const alreadyReceivedKg = Number(targetItem.receivedKg ?? 0);
        const orderedKg = Number(targetItem.orderedKg);
        const nextReceivedKg = Number((alreadyReceivedKg + input.receivedWeightKg).toFixed(3));
        const maxAllowedKg = Number((orderedKg * 1.1).toFixed(3));
        if (nextReceivedKg > maxAllowedKg + 0.001) {
          throw new AppError(
            422,
            'GRN_VARIANCE_EXCEEDED',
            `Cumulative received weight (${nextReceivedKg} kg) exceeds ordered ${orderedKg} kg by more than +10% dock tolerance (max ${maxAllowedKg} kg).`
          );
        }

        const unitCost = Number(targetItem.unitCostPerKg);
        const otherCommittedKes = po.items
          .filter((i) => i.id !== targetItem.id)
          .reduce(
            (s, i) =>
              s + Math.max(Number(i.receivedKg ?? 0), Number(i.orderedKg)) * Number(i.unitCostPerKg),
            0
          );
        const projectedPoTotal = Math.round(
          Math.max(nextReceivedKg, orderedKg) * unitCost + otherCommittedKes
        );
        const wasAutoApproved = !po.approvedByName || po.approvedByName.startsWith('Auto-approved');
        if (wasAutoApproved && projectedPoTotal > env.APPROVAL_PO_THRESHOLD_KES) {
          const escalatedPo = await tx.purchaseOrder.update({
            where: { id: po.id },
            data: {
              status: PurchaseOrderStatus.PENDING_FINANCE_APPROVAL,
              docStatus: DocumentStatus.PENDING,
              approvedByName: null,
            },
            include: { items: true },
          });
          await tx.approvalRequest.create({
            data: {
              type: ApprovalType.PO_OVER_250K,
              title: `Approve GRN Overrun on ${po.poNumber} — ${po.supplier.name}`,
              subtitle: `Receiving ${input.receivedWeightKg} kg raises committed PO value to KSh ${projectedPoTotal.toLocaleString()} (> KSh ${env.APPROVAL_PO_THRESHOLD_KES.toLocaleString()})`,
              metricBadge: `KSh ${projectedPoTotal.toLocaleString()}`,
              requestedByName: actor.name,
              requiredRole: Role.FINANCE,
              status: ApprovalStatus.PENDING,
              referenceId: po.id,
              proposedAmount: projectedPoTotal,
            },
          });
          await writeAuditLog(tx, {
            actorId: actor.sub,
            actorRole: actor.role,
            actorName: actor.name,
            module: 'purchases',
            action: 'GRN_ESCALATED_TO_FINANCE',
            summary: `Held GRN on ${po.poNumber}: projected total KSh ${projectedPoTotal.toLocaleString()} exceeds Finance cap.`,
            oldValue: po.status,
            newValue: PurchaseOrderStatus.PENDING_FINANCE_APPROVAL,
          });
          return { approvalRequired: true as const, escalatedPo };
        }

        const totalValueKes = Math.round(input.receivedWeightKg * unitCost);
        const batchCode = await nextGrnBatchCode(tx);
        const grnNumber = await nextGrnNumber(tx);

        await tx.stockBatch.create({
          data: {
            batchCode,
            productId: targetItem.productId,
            branchId: po.destinationBranchId,
            coldRoomId: input.coldRoomId,
            initialKg: input.receivedWeightKg,
            remainingKg: input.receivedWeightKg,
            reservedKg: 0,
            unitCostPerKg: unitCost,
            receivedDate: new Date(),
            expiryDate: new Date(input.expiryDate),
            sourceType: 'grn',
            locationStage: 'STORE',
            qualityGrade: input.qualityGrade,
          },
        });

        await tx.supplier.update({
          where: { id: po.supplierId },
          data: {
            payableBalanceKes: Number(
              (Number(po.supplier.payableBalanceKes) + totalValueKes).toFixed(2)
            ),
          },
        });

        if (typeof tx.purchaseOrderItem?.update === 'function') {
          await tx.purchaseOrderItem.update({
            where: { id: targetItem.id },
            data: { receivedKg: nextReceivedKg },
          });
        }

        const allLinesComplete = po.items.every((item) => {
          const itemReceived = item.id === targetItem.id ? nextReceivedKg : Number(item.receivedKg ?? 0);
          return itemReceived >= Number(item.orderedKg) * 0.9;
        });
        const nextPoStatus = allLinesComplete
          ? PurchaseOrderStatus.RECEIVED
          : PurchaseOrderStatus.PARTIALLY_RECEIVED;

        await tx.purchaseOrder.update({
          where: { id: po.id },
          data: {
            status: nextPoStatus,
            ...(allLinesComplete ? { docStatus: DocumentStatus.COMPLETED } : {}),
          },
        });

        const createdGrn = await tx.goodsReceivedNote.create({
          data: {
            grnNumber,
            poId: po.id,
            poItemId: targetItem.id,
            supplierId: po.supplierId,
            coldRoomId: input.coldRoomId,
            receivedByName: actor.name,
            qualityPassed: true,
            qualityGrade: input.qualityGrade,
            tempAtIntakeC: input.tempAtIntakeC,
            totalWeightKg: input.receivedWeightKg,
            totalValueKes,
            batchCode,
            expiryDate: new Date(input.expiryDate),
          },
        });

        if (typeof tx.storeMovement?.create === 'function') {
          const movementCode = await nextMovementCode(tx);
          await tx.storeMovement.create({
            data: {
              movementCode,
              movementType: StoreMovementType.SUPPLIER_TO_STORE,
              status: DocumentStatus.COMPLETED,
              productId: targetItem.productId,
              toColdRoomId: input.coldRoomId,
              targetBranchId: po.destinationBranchId,
              poId: po.id,
              grnId: createdGrn.id,
              quantityKg: input.receivedWeightKg,
              unitCostPerKg: unitCost,
              notes: `${grnNumber} received against ${po.poNumber} -> batch ${batchCode}`,
              createdById: actor.sub,
              createdByName: actor.name,
              receivedById: actor.sub,
              receivedByName: actor.name,
              receivedAt: new Date(),
            },
          });
        }

        await createRoleNotification(tx, {
          targetRole: Role.PROCUREMENT,
          title: `Supplier Stock Received (${grnNumber})`,
          message: `Store (${actor.name}) received ${input.receivedWeightKg} kg against ${po.poNumber} (${batchCode}).`,
          module: 'purchases',
          referenceType: 'grn',
          referenceId: createdGrn.id,
        });

        await tx.financialLedgerEntry.create({
          data: {
            entryType: LedgerEntryType.SUPPLIER_GRN,
            referenceCode: grnNumber,
            amountKes: totalValueKes,
            supplierId: po.supplierId,
            branchId: po.destinationBranchId,
            note: `GRN ${grnNumber} against ${po.poNumber}`,
          },
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'purchases',
          action: 'GRN_RECEIVED_STOCKED',
          summary: `${grnNumber} stocked ${input.receivedWeightKg} kg (${batchCode}) & posted payable KSh ${totalValueKes.toLocaleString()}.`,
          oldValue: `PO ${po.poNumber} ${po.status}`,
          newValue: `${nextPoStatus} · Batch ${batchCode} stocked`,
        });

        return { approvalRequired: false as const, grn: createdGrn, nextPoStatus };
      });

      if (grnOutcome.approvalRequired) {
        res.status(202).json({
          approvalRequired: true,
          purchaseOrder: grnOutcome.escalatedPo,
          message:
            'PO value with dock weight variance exceeds KSh 250,000. Re-routed for Finance approval before receiving.',
        });
        return;
      }

      res.status(201).json({
        grn: grnOutcome.grn,
        purchaseOrderStatus: grnOutcome.nextPoStatus,
      });
    } catch (err) {
      next(err);
    }
  }
);

purchasesRouter.post(
  '/suppliers',
  requireRoles(Role.ADMIN, Role.OPS, Role.PROCUREMENT),
  validateBody(createSupplierSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const input = req.body as z.infer<typeof createSupplierSchema>;

      const supplier = await prisma.$transaction(async (tx) => {
        const code = await nextSupplierCode(tx);

        const created = await tx.supplier.create({
          data: {
            code,
            name: input.name.trim(),
            region: input.region.trim(),
            specialty: input.specialty.trim(),
            phone: input.phone.trim(),
            kraPin: input.kraPin?.trim().toUpperCase() || undefined,
            payableBalanceKes: 0,
            rating: 4.6,
          },
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'purchases',
          action: 'SUPPLIER_ONBOARDED',
          summary: `Onboarded supplier ${created.name} (${code}) in ${created.region}.`,
          oldValue: 'None',
          newValue: `${code} · ${created.specialty}`,
        });

        return created;
      });

      res.status(201).json({ supplier });
    } catch (err) {
      next(err);
    }
  }
);

purchasesRouter.post(
  '/suppliers/:id/pay',
  requireCapability('canEditFinance'),
  validateBody(paySupplierSchema),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;
      const input = req.body as z.infer<typeof paySupplierSchema>;

      const supplier = await prisma.$transaction(async (tx) => {
        const existing = await tx.supplier.findUniqueOrThrow({ where: { id } });
        const oldBal = Number(existing.payableBalanceKes);

        if (oldBal <= 0) {
          throw new AppError(
            409,
            'NO_PAYABLE_BALANCE',
            `${existing.name} has zero outstanding payable balance.`
          );
        }
        if (input.amountKes > oldBal) {
          throw new AppError(
            409,
            'OVERPAYMENT_NOT_ALLOWED',
            `Payment KSh ${input.amountKes.toLocaleString()} exceeds payable balance KSh ${oldBal.toLocaleString()}.`
          );
        }

        const newBal = Math.max(0, Number((oldBal - input.amountKes).toFixed(2)));
        const refCode = input.referenceCode.trim().toUpperCase();

        const updated = await tx.supplier.update({
          where: { id },
          data: { payableBalanceKes: newBal },
        });

        await tx.financialLedgerEntry.create({
          data: {
            entryType: LedgerEntryType.SUPPLIER_PAYMENT,
            referenceCode: refCode,
            amountKes: input.amountKes,
            supplierId: existing.id,
            branchId: actor.branchId,
            note: input.note?.trim() || `${input.method} supplier settlement (${refCode})`,
          },
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'purchases',
          action: 'SUPPLIER_PAYMENT_RECORDED',
          summary: `Paid ${existing.name} KSh ${input.amountKes.toLocaleString()} via ${input.method} (${refCode}).`,
          oldValue: `Payable KSh ${oldBal.toLocaleString()}`,
          newValue: `Payable KSh ${newBal.toLocaleString()}`,
        });

        return updated;
      });

      res.status(201).json({ supplier });
    } catch (err) {
      next(err);
    }
  }
);

