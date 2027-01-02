import {
  ApprovalStatus,
  ApprovalType,
  CashDirection,
  DocumentStatus,
  GrnWorkflowStatus,
  InvoiceWorkflowStatus,
  LedgerEntryType,
  LpoWorkflowStatus,
  PaymentMode,
  PaymentVoucherStatus,
  Prisma,
  PurchaseOrderStatus,
  RequisitionWorkflowStatus,
  Role,
  StoreMovementType,
  SupplierReturnReason,
} from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { formatKesAmountInWords } from '../lib/amountInWords.js';
import { GL_CODES, postDoubleEntry } from '../lib/accounting.js';
import { writeAuditLog } from '../lib/audit.js';
import { checkLpoFundsAvailability, getAccountCashSummary } from '../lib/cashAccounts.js';
import { executeApprovedMoneyRequestTx } from './moneyRequests.routes.js';
import { strictIsoDateSchema } from '../lib/domainRules.js';
import { assertPeriodOpen } from '../lib/financialPeriods.js';
import { createRoleNotification } from '../lib/notifications.js';
import { prisma } from '../lib/prisma.js';
import {
  assertCanCloseShortPo,
  assertCanCreateVoucherFromGrn,
  assertCanDecideLpo,
  assertCanDecidePaymentVoucher,
  assertCanPayPaymentVoucher,
  assertCanPrintLpo,
  assertCanPrintPaymentVoucher,
  assertCanProcurementCheckGrn,
  assertCanRecordGrn,
  assertCanRecordPoPayment,
  assertCanReleaseLpoToProcurement,
  assertCanSendGrnToProcurement,
  assertCanSendLpoToSupplier,
  assertCanUploadInvoiceForPo,
  computePoSettlementSummary,
  GRN_STATUS_PLAIN_LABELS,
  INV_STATUS_PLAIN_LABELS,
  LPO_STATUS_PLAIN_LABELS,
  LPO_STORE_VISIBLE_STATUSES,
  REQ_STATUS_PLAIN_LABELS,
  resolveInvoiceWorkflowStatus,
  resolveLpoWorkflowStatus,
  resolveRequisitionWorkflowStatus,
  toLegacyInvoiceStatus,
  toLegacyPoDocStatus,
  toLegacyPoStatus,
  toLegacyRequisitionStatus,
  VOUCHER_STATUS_PLAIN_LABELS,
} from '../lib/purchasingWorkflow.js';
import { hasCapability } from '../lib/rbac.js';
import {
  lockRowForUpdate,
  nextCashTxCode,
  nextGrnBatchCode,
  nextGrnNumber,
  nextMovementCode,
  nextPaymentVoucherNumber,
  nextPoNumber,
  nextSupplierCode,
  nextSupplierInvoiceVoucher,
  nextSupplierPaymentCode,
  nextSupplierReturnNumber,
} from '../lib/sequences.js';
import { requireAuth, requireRoles } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { validateBody } from '../middleware/validate.js';

export const purchasesRouter = Router();

purchasesRouter.use(requireAuth);

function getPoLinkedReqIds(po: {
  requisitionId?: string | null;
  requisitionIds?: unknown;
}): string[] {
  const arr = Array.isArray(po.requisitionIds)
    ? po.requisitionIds.filter((x): x is string => typeof x === 'string' && x.length > 0)
    : [];
  return Array.from(new Set([...(po.requisitionId ? [po.requisitionId] : []), ...arr]));
}

const createPoSchema = z.object({
  supplierId: z.string().min(1).optional(),
  destinationBranchId: z.string().min(1),
  expectedDate: strictIsoDateSchema,
  requisitionId: z.string().min(1, 'Select an approved Store Request before making an LPO.'),
  requisitionIds: z.array(z.string().min(1)).optional(),
  saveAsDraft: z.boolean().optional(),
  notes: z.string().max(400).optional(),
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        supplierId: z.string().min(1).optional(),
        orderedKg: z.number().positive(),
        orderedPieces: z.number().int().min(0).default(0),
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
        supplierId: z.string().min(1).optional(),
        orderedKg: z.number().positive(),
        orderedPieces: z.number().int().min(0).default(0),
        unitCostPerKg: z.number().positive(),
      })
    )
    .min(1)
    .optional(),
});

const lpoDecisionSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED', 'SENT_BACK']),
  rejectionReason: z.string().max(400).optional(),
  comment: z.string().max(400).optional(),
});

const releaseLpoSchema = z
  .object({
    comment: z.string().max(400).optional(),
  })
  .optional();

const submitInvoicePatchSchema = z
  .object({
    supplierInvoiceRef: z.string().trim().min(2).max(80).optional(),
    amountKes: z.number().positive().optional(),
    notes: z.string().max(400).optional(),
  })
  .optional();

const sendToSupplierSchema = z.object({
  channel: z.enum(['WhatsApp', 'Email', 'Printed Hand-off']).default('Printed Hand-off'),
  supplierId: z.string().min(1).optional(),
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

const grnLineInputSchema = z.object({
  poItemId: z.string().min(1),
  receivedWeightKg: z.number().min(0),
  acceptedKg: z.number().min(0).optional(),
  rejectedKg: z.number().min(0).optional(),
  orderedPieces: z.number().int().min(0).default(0),
  receivedPieces: z.number().int().min(0).default(0),
  acceptedPieces: z.number().int().min(0).optional(),
  rejectedPieces: z.number().int().min(0).optional(),
  unitCostPerKg: z.number().positive().optional(),
});

const grnSchema = z.object({
  poId: z.string().min(1),
  supplierId: z.string().min(1).optional(),
  poItemId: z.string().min(1).optional(),
  items: z.array(grnLineInputSchema).min(1).optional(),
  coldRoomId: z.string().min(1),
  receivedWeightKg: z.number().positive().optional(),
  acceptedKg: z.number().min(0).optional(),
  rejectedKg: z.number().min(0).optional(),
  receivedPieces: z.number().int().min(0).default(0),
  acceptedPieces: z.number().int().min(0).optional(),
  rejectedPieces: z.number().int().min(0).optional(),
  unitCostPerKg: z.number().positive().optional(),
  isPartialDelivery: z.boolean().optional(),
  receivedDate: strictIsoDateSchema.optional(),
  deliveryNoteNumber: z.preprocess(
    (v) => (typeof v === 'string' ? v.trim() : v),
    z.string().max(80).optional()
  ),
  condition: z.preprocess(
    (v) => (typeof v === 'string' ? v.trim() : v),
    z.string().max(80).optional()
  ),
  conditionNotes: z.preprocess(
    (v) => (typeof v === 'string' ? v.trim() || undefined : v),
    z.string().max(300).optional()
  ),
  tempAtIntakeC: z.number().min(-25).max(15).default(1.7),
  qualityGrade: z.enum(['Prime A', 'Choice B', 'Standard']),
  qualityPassed: z.boolean(),
  expiryDate: strictIsoDateSchema,
  rejectionReason: z.nativeEnum(SupplierReturnReason).optional(),
});

const grnEditSchema = z.object({
  receivedDate: strictIsoDateSchema.optional(),
  deliveryNoteNumber: z.string().trim().min(2).max(80).optional(),
  condition: z.string().trim().min(2).max(80).optional(),
  conditionNotes: z.preprocess(
    (v) => (typeof v === 'string' ? v.trim() || null : v),
    z.string().max(300).nullable().optional()
  ),
});

const grnProcurementDecisionSchema = z.object({
  decision: z.enum(['APPROVED', 'RETURNED', 'FLAG_MISMATCH']),
  reason: z.string().trim().max(400).optional(),
  mismatchReason: z.string().trim().max(400).optional(),
  comment: z.string().trim().max(400).optional(),
  supplierInvoiceId: z.string().min(1).optional(),
  supplierInvoiceRef: z.preprocess(
    (v) => (typeof v === 'string' ? v.trim() || undefined : v),
    z.string().min(2).max(80).optional()
  ),
  invoiceDate: strictIsoDateSchema.optional(),
  invoiceAmountKes: z.number().positive().optional(),
});

const resolveGrnMismatchSchema = z.object({
  supplierInvoiceRef: z.string().trim().min(2).max(80).optional(),
  invoiceDate: strictIsoDateSchema.optional(),
  invoiceAmountKes: z.number().positive(),
  resolutionNote: z.string().trim().min(3, 'Explain how the invoice mismatch was resolved.').max(400),
  approveNow: z.boolean().default(true),
});

const receiveGrnBalanceSchema = z.object({
  coldRoomId: z.string().min(1),
  items: z.array(grnLineInputSchema).min(1),
  receivedDate: strictIsoDateSchema.optional(),
  deliveryNoteNumber: z.string().trim().min(2).max(80),
  condition: z.string().trim().min(2).max(80).default('Good'),
  conditionNotes: z.string().trim().max(300).optional(),
  tempAtIntakeC: z.number().min(-25).max(15).default(1.7),
  qualityGrade: z.enum(['Prime A', 'Choice B', 'Standard']),
  qualityPassed: z.boolean(),
  expiryDate: strictIsoDateSchema,
  isPartialDelivery: z.boolean().default(false),
  rejectionReason: z.nativeEnum(SupplierReturnReason).optional(),
});

const supplierReturnLineInputSchema = z
  .object({
    poItemId: z.string().min(1).optional(),
    productId: z.string().min(1),
    returnedKg: z.number().min(0),
    returnedPieces: z.number().int().min(0).default(0),
    unitCostPerKg: z.number().min(0).optional(),
    itemConditionNote: z.string().trim().max(240).optional(),
  })
  .refine((v) => v.returnedKg > 0 || v.returnedPieces > 0, {
    message: 'Enter returned weight (kg) or pieces greater than 0.',
  });

const returnSupplierGoodsSchema = z.object({
  poId: z.string().min(1),
  supplierId: z.string().min(1).optional(),
  grnId: z.string().min(1).optional(),
  returnDate: strictIsoDateSchema.optional(),
  deliveryNoteNumber: z.preprocess(
    (v) => (typeof v === 'string' ? v.trim() : v),
    z.string().max(80).default('')
  ),
  tempAtInspectionC: z.number().min(-25).max(45).default(1.7),
  inspectionReason: z.nativeEnum(SupplierReturnReason).default(SupplierReturnReason.SPOILT_BAD),
  conditionNotes: z
    .string()
    .trim()
    .min(3, 'Explain why the arriving meat is spoilt or bad (at least 3 characters).')
    .max(400),
  items: z
    .array(supplierReturnLineInputSchema)
    .min(1, 'Select at least one spoilt or bad item to return to the supplier.'),
});

const SUPPLIER_RETURN_REASON_LABELS: Record<SupplierReturnReason, string> = {
  SPOILT_BAD: 'Spoilt / Bad Smell / Tainted',
  FAILED_VET_INSPECTION: 'Failed / Missing Veterinary Stamp',
  HIGH_TEMPERATURE: 'High Temperature / Unchilled Load',
  CONTAMINATED_DAMAGED: 'Contaminated / Damaged in Transit',
  EXPIRED_OFF_SPEC: 'Expired / Wrong Cut or Spec',
};

async function createSupplierReturnNoteTx(
  tx: Prisma.TransactionClient,
  params: {
    po: { id: string; poNumber: string; destinationBranchId: string };
    supplier: { id: string; name: string };
    grnId?: string | null;
    deliveryNoteNumber: string;
    returnDate: Date;
    tempAtInspectionC: number;
    inspectionReason: SupplierReturnReason;
    conditionNotes: string;
    actor: { sub: string; name: string; role: Role };
    lines: Array<{
      poItemId?: string | null;
      productId: string;
      returnedKg: number;
      returnedPieces: number;
      unitCostPerKg: number;
      itemConditionNote?: string | null;
    }>;
  }
) {
  const srRepo = (
    tx as unknown as {
      supplierReturn?: {
        create?: (args: Record<string, unknown>) => Promise<Record<string, unknown>>;
      };
    }
  ).supplierReturn;
  if (typeof srRepo?.create !== 'function') {
    return null;
  }

  const returnNumber = await nextSupplierReturnNumber(tx);
  const totalReturnedKg = Number(
    params.lines.reduce((s, l) => s + Number(l.returnedKg ?? 0), 0).toFixed(3)
  );
  const totalReturnedPieces = params.lines.reduce(
    (s, l) => s + Math.max(0, Math.round(Number(l.returnedPieces ?? 0))),
    0
  );
  const estimatedValueKes = Number(
    params.lines
      .reduce((s, l) => s + Math.round(Number(l.returnedKg ?? 0) * Number(l.unitCostPerKg ?? 0)), 0)
      .toFixed(2)
  );

  const created = await srRepo.create({
    data: {
      returnNumber,
      poId: params.po.id,
      supplierId: params.supplier.id,
      grnId: params.grnId ?? null,
      branchId: params.po.destinationBranchId,
      deliveryNoteNumber: params.deliveryNoteNumber,
      returnDate: params.returnDate,
      tempAtInspectionC: params.tempAtInspectionC,
      inspectionReason: params.inspectionReason,
      conditionNotes: params.conditionNotes,
      totalReturnedKg,
      totalReturnedPieces,
      estimatedValueKes,
      returnedById: params.actor.sub,
      returnedByName: params.actor.name,
      lines: {
        create: params.lines.map((ln) => ({
          poItemId: ln.poItemId ?? null,
          productId: ln.productId,
          returnedKg: Number(ln.returnedKg.toFixed(3)),
          returnedPieces: Math.max(0, Math.round(ln.returnedPieces)),
          unitCostPerKg: Number(ln.unitCostPerKg.toFixed(2)),
          lineValueKes: Math.round(ln.returnedKg * ln.unitCostPerKg),
          itemConditionNote: ln.itemConditionNote ?? null,
        })),
      },
    },
    include: {
      supplier: true,
      po: { select: { id: true, poNumber: true } },
      lines: {
        include: { product: { select: { id: true, sku: true, name: true, unit: true } } },
      },
    },
  });

  const reasonLabel = SUPPLIER_RETURN_REASON_LABELS[params.inspectionReason] ?? params.inspectionReason;
  const dnText = params.deliveryNoteNumber ? ` (DN: ${params.deliveryNoteNumber})` : '';
  const summaryText = `Store Manager (${params.actor.name}) inspected arrival delivery${dnText} from ${params.supplier.name} on ${params.po.poNumber} and returned ${totalReturnedKg} kg${totalReturnedPieces > 0 ? ` (${totalReturnedPieces} pcs)` : ''} — ${reasonLabel}. Reason: "${params.conditionNotes}". Zero stock or payable added.`;

  await Promise.all([
    createRoleNotification(tx, {
      targetRole: Role.PROCUREMENT,
      title: `Goods Returned to Supplier on Arrival (${returnNumber}) — ${params.po.poNumber}`,
      message: summaryText,
      module: 'purchases',
      referenceType: 'purchase_order',
      referenceId: params.po.id,
    }),
    createRoleNotification(tx, {
      targetRole: Role.OPS,
      title: `Store Returned Spoilt / Bad Delivery (${returnNumber}) — ${params.supplier.name}`,
      message: summaryText,
      module: 'purchases',
      referenceType: 'purchase_order',
      referenceId: params.po.id,
    }),
    createRoleNotification(tx, {
      targetRole: Role.FINANCE,
      title: `Supplier Delivery Rejected at Dock (${returnNumber}) — Zero Payable`,
      message: summaryText,
      module: 'purchases',
      referenceType: 'purchase_order',
      referenceId: params.po.id,
    }),
    createRoleNotification(tx, {
      targetRole: Role.ADMIN,
      title: `Arrival Rejection Report (${returnNumber}) — ${params.po.poNumber}`,
      message: summaryText,
      module: 'purchases',
      referenceType: 'purchase_order',
      referenceId: params.po.id,
    }),
  ]);

  await writeAuditLog(tx, {
    actorId: params.actor.sub,
    actorRole: params.actor.role,
    actorName: params.actor.name,
    module: 'purchases',
    action: 'SUPPLIER_GOODS_RETURNED_ON_ARRIVAL',
    summary: `${returnNumber}: ${summaryText}`,
    oldValue: `LPO ${params.po.poNumber} Arrival Inspection`,
    newValue: `Returned ${totalReturnedKg} kg (${returnNumber})`,
  });

  return created;
}

const createVoucherSchema = z.object({
  grnId: z.string().min(1),
  supplierInvoiceId: z.string().min(1).optional(),
  amountKes: z.number().positive(),
  paymentMethod: z.enum(['MPESA', 'BANK', 'CASH']).default('BANK'),
  voucherDate: strictIsoDateSchema.optional(),
  notes: z.string().trim().max(400).optional(),
});

const voucherDecisionSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED']),
  reason: z.string().trim().max(400).optional(),
});

const payVoucherSchema = z.object({
  amountKes: z.number().positive(),
  paymentDate: strictIsoDateSchema,
  paymentMethod: z.enum(['MPESA', 'BANK', 'CASH']),
  paymentReference: z.string().trim().min(2, 'Enter M-Pesa code, bank ref, or payout reference.').max(80),
  notes: z.string().trim().max(400).optional(),
});

const createSupplierSchema = z.object({
  name: z.string().min(2).max(150),
  region: z.string().min(2).max(100),
  specialty: z.string().min(2).max(150),
  phone: z.string().min(8).max(30),
  kraPin: z.string().max(30).optional(),
});

const supplierStatusSchema = z.object({
  active: z.boolean(),
  reason: z.string().trim().max(300).optional(),
});

const removeSupplierSchema = z
  .object({
    reason: z.string().trim().max(300).optional(),
  })
  .optional();

const payInvoiceSchema = z.object({
  cashAccountId: z.string().min(1),
  paymentMethod: z.enum(['MPESA', 'CASH', 'BANK']),
  paymentReference: z.string().min(2).max(80),
  note: z.string().max(400).optional(),
  moneyRequestId: z.string().min(1).optional(),
});

const recordSupplierPaymentSchema = z.object({
  sourceType: z.enum(['EXTERNAL', 'ACCOUNT']),
  cashAccountId: z.string().min(1).optional(),
  amountKes: z.number().positive(),
  paymentDate: strictIsoDateSchema,
  paymentMethod: z.enum(['MPESA', 'BANK', 'CASH']),
  paymentReference: z.string().trim().min(2, 'Enter M-Pesa code, bank ref, or voucher reference.').max(80),
  supplierInvoiceId: z.string().min(1).optional(),
  notes: z.string().trim().max(400).optional(),
});

const closeShortPoSchema = z.object({
  reason: z.string().trim().min(5, 'Enter a short-delivery reason (at least 5 characters).').max(400),
});

const INVOICE_SAFE_SELECT = {
  id: true,
  voucherNumber: true,
  supplierInvoiceRef: true,
  poId: true,
  supplierId: true,
  amountKes: true,
  paidKes: true,
  invoiceDate: true,
  dueDate: true,
  status: true,
  workflowStatus: true,
  notes: true,
  rejectionReason: true,
  reviewComment: true,
  sentBackByName: true,
  sentBackAt: true,
  fileName: true,
  mimeType: true,
  fileSizeBytes: true,
  uploadedById: true,
  uploadedByName: true,
  submittedAt: true,
  reviewedById: true,
  reviewedByName: true,
  reviewedAt: true,
  paidFromAccountId: true,
  paidByName: true,
  paidAt: true,
  paymentMethod: true,
  paymentReference: true,
  createdAt: true,
} as const;

purchasesRouter.get(
  '/overview',
  requireRoles(Role.ADMIN, Role.OPS, Role.FINANCE, Role.PROCUREMENT, Role.STORE),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const canSeeFinance = hasCapability(actor.role, 'canViewCompanyProfit');
      const canSeeAccountCash = actor.role !== Role.STORE;
      const [suppliers, purchaseOrders, grns, supplierReturns, cashSummary, supplierInvoices, supplierPayments, paymentVouchers] = await Promise.all([
        prisma.supplier.findMany({ orderBy: { name: 'asc' } }),
        prisma.purchaseOrder.findMany({
          orderBy: { createdAt: 'desc' },
          include: { items: true, supplier: true, destinationBranch: true },
        }),
        prisma.goodsReceivedNote.findMany({
          orderBy: { receivedAt: 'desc' },
          include:
            typeof (prisma as { goodsReceivedNoteLine?: unknown }).goodsReceivedNoteLine === 'object'
              ? {
                  lines: {
                    include: {
                      product: { select: { id: true, sku: true, name: true, unit: true } },
                    },
                  },
                }
              : undefined,
        }),
        typeof (prisma as { supplierReturn?: { findMany?: unknown } }).supplierReturn?.findMany === 'function'
          ? (
              prisma as unknown as {
                supplierReturn: { findMany: (args: Record<string, unknown>) => Promise<unknown[]> };
              }
            ).supplierReturn.findMany({
              orderBy: { returnedAt: 'desc' },
              include: {
                supplier: { select: { id: true, code: true, name: true } },
                po: { select: { id: true, poNumber: true } },
                lines: {
                  include: { product: { select: { id: true, sku: true, name: true, unit: true } } },
                },
              },
            })
          : Promise.resolve([]),
        canSeeAccountCash ? getAccountCashSummary(prisma) : Promise.resolve(null),
        canSeeAccountCash && typeof prisma.supplierInvoice?.findMany === 'function'
          ? prisma.supplierInvoice.findMany({
            orderBy: { createdAt: 'desc' },
            select: INVOICE_SAFE_SELECT,
          })
          : Promise.resolve([]),
        canSeeAccountCash && typeof prisma.supplierPayment?.findMany === 'function'
          ? prisma.supplierPayment.findMany({
            orderBy: [{ paymentDate: 'desc' }, { createdAt: 'desc' }],
          })
          : Promise.resolve([]),
        canSeeAccountCash && typeof prisma.paymentVoucher?.findMany === 'function'
          ? prisma.paymentVoucher.findMany({
            orderBy: { createdAt: 'desc' },
          })
          : Promise.resolve([]),
      ]);

      const grnValueByPo = new Map<string, number>();
      for (const g of grns) {
        grnValueByPo.set(
          g.poId,
          Number(((grnValueByPo.get(g.poId) ?? 0) + Number(g.totalValueKes ?? 0)).toFixed(2))
        );
      }

      const sanitizedSuppliers = suppliers.map((s) => ({
        ...s,
        active: s.active !== false,
        payableBalanceKes: canSeeFinance ? s.payableBalanceKes : 0,
        kraPin: canSeeFinance ? s.kraPin : undefined,
      }));
      const sanitizedGrns = grns.map((g) => ({
        ...g,
        totalValueKes: canSeeFinance || actor.role === Role.STORE ? g.totalValueKes : 0,
      }));
      const sanitizedPos =
        actor.role === Role.STORE
          ? purchaseOrders
            .filter((p) => LPO_STORE_VISIBLE_STATUSES.includes(resolveLpoWorkflowStatus(p)))
            .map((p) => ({
              ...p,
              totalKes: 0,
              paidKes: 0,
              receivedValueKes: 0,
              items: p.items.map((i) => ({ ...i, unitCostPerKg: 0, lineTotalKes: 0 })),
            }))
          : purchaseOrders.map((p) => ({
              ...p,
              paidKes: Number((p as { paidKes?: unknown }).paidKes ?? 0),
              receivedValueKes: grnValueByPo.get(p.id) ?? 0,
            }));

      res.json({
        suppliers: sanitizedSuppliers,
        purchaseOrders: sanitizedPos,
        grns: sanitizedGrns,
        supplierReturns,
        cashAccounts: cashSummary?.accounts ?? [],
        cashSummary,
        supplierInvoices,
        supplierPayments,
        paymentVouchers,
      });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * STEP 3: Procurement creates an LPO strictly from an APPROVED Store Request and sends it to Finance.
 */
purchasesRouter.post(
  '/orders',
  requireRoles(Role.PROCUREMENT),
  validateBody(createPoSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const input = req.body as z.infer<typeof createPoSchema>;

      const po = await prisma.$transaction(async (tx) => {
        // Strict Step 1 -> Step 2 -> Step 3 guard: must link to an APPROVED Store Request
        if (typeof tx.stockRequisition?.findUnique !== 'function') {
          throw new AppError(
            500,
            'REQUISITION_STORE_UNAVAILABLE',
            'Unable to verify Store Request status.'
          );
        }
        const reqIdsToLink = Array.from(
          new Set([input.requisitionId, ...(input.requisitionIds ?? [])])
        );
        const linkedReqs = [];
        for (const rId of reqIdsToLink) {
          const foundReq = await tx.stockRequisition.findUnique({ where: { id: rId } });
          if (!foundReq) {
            throw new AppError(
              404,
              'REQUISITION_NOT_FOUND',
              'Store Request not found. Every LPO must start from a Store Request approved by Procurement.'
            );
          }
          const reqWf = resolveRequisitionWorkflowStatus(foundReq);
          if (reqWf !== RequisitionWorkflowStatus.APPROVED_FOR_LPO) {
            throw new AppError(
              409,
              'REQUISITION_NOT_APPROVED',
              `Cannot create an LPO from ${foundReq.reqNumber} because its current step is "${REQ_STATUS_PLAIN_LABELS[reqWf]}". Approve the Store Request in Step 2 first.`
            );
          }
          linkedReqs.push(foundReq);
        }
        const linkedReq = linkedReqs[0];
        const reqNumbersText = linkedReqs.map((r) => r.reqNumber).join(', ');

        // Prevent duplicate active LPOs on any included Store Request
        if (typeof tx.purchaseOrder?.findMany === 'function') {
          const allExistingPos = await tx.purchaseOrder.findMany({
            select: {
              id: true,
              poNumber: true,
              requisitionId: true,
              requisitionIds: true,
              workflowStatus: true,
              status: true,
              docStatus: true,
              rejectionReason: true,
              sentToSupplierAt: true,
            },
          });
          for (const checkReq of linkedReqs) {
            const duplicate = allExistingPos.find(
              (other) =>
                getPoLinkedReqIds(other).includes(checkReq.id) &&
                resolveLpoWorkflowStatus(other) !== LpoWorkflowStatus.REJECTED
            );
            if (duplicate) {
              throw new AppError(
                409,
                'DUPLICATE_LPO_FOR_REQUISITION',
                `Store Request ${checkReq.reqNumber} already has active LPO ${duplicate.poNumber}. Open that LPO instead of creating a duplicate.`
              );
            }
          }
        }

        const primarySupplierId = input.supplierId ?? input.items[0]?.supplierId;
        if (!primarySupplierId) {
          throw new AppError(400, 'MISSING_SUPPLIER', 'Select a supplier for the LPO items.');
        }

        const supplier = await tx.supplier.findUniqueOrThrow({
          where: { id: primarySupplierId },
        });
        if (supplier.active === false) {
          throw new AppError(
            409,
            'SUPPLIER_INACTIVE',
            `Supplier ${supplier.name} is deactivated. Select an active supplier or ask the Director or Manager to reactivate them.`
          );
        }

        const distinctItemSupplierIds = Array.from(
          new Set(input.items.map((i) => i.supplierId ?? primarySupplierId))
        );
        const supplierNamesById = new Map<string, string>([[supplier.id, supplier.name]]);
        for (const extraSupId of distinctItemSupplierIds) {
          if (extraSupId === supplier.id) continue;
          const extraSup = await tx.supplier.findUniqueOrThrow({ where: { id: extraSupId } });
          if (extraSup.active === false) {
            throw new AppError(
              409,
              'SUPPLIER_INACTIVE',
              `Supplier ${extraSup.name} is deactivated. Select an active supplier or ask the Director or Manager to reactivate them.`
            );
          }
          supplierNamesById.set(extraSup.id, extraSup.name);
        }

        const suppliersSummaryText =
          distinctItemSupplierIds.length > 1
            ? `${distinctItemSupplierIds.length} suppliers (${Array.from(supplierNamesById.values()).join(', ')})`
            : supplier.name;

        const itemsData = input.items.map((i) => ({
          productId: i.productId,
          supplierId: i.supplierId ?? primarySupplierId,
          orderedKg: i.orderedKg,
          orderedPieces: i.orderedPieces ?? 0,
          unitCostPerKg: i.unitCostPerKg,
          lineTotalKes: Math.round(i.orderedKg * i.unitCostPerKg),
        }));

        const totalKes = itemsData.reduce((s, i) => s + i.lineTotalKes, 0);
        const isDraft = Boolean(input.saveAsDraft);
        const workflowStatus = isDraft
          ? LpoWorkflowStatus.DRAFT
          : LpoWorkflowStatus.PENDING_FINANCE_APPROVAL;

        const poNumber = await nextPoNumber(tx);
        const now = new Date();

        const created = await tx.purchaseOrder.create({
          data: {
            poNumber,
            supplierId: supplier.id,
            destinationBranchId: input.destinationBranchId,
            expectedDate: new Date(input.expectedDate),
            createdById: actor.sub,
            createdByName: actor.name,
            workflowStatus,
            status: toLegacyPoStatus(workflowStatus),
            docStatus: toLegacyPoDocStatus(workflowStatus),
            requisitionId: linkedReq.id,
            ...(reqIdsToLink.length > 1 ? { requisitionIds: reqIdsToLink } : {}),
            submittedAt: isDraft ? null : now,
            totalKes,
            notes: input.notes,
            items: { create: itemsData },
          },
          include: { items: true },
        });

        // Advance ALL linked Store Requests cleanly to LPO_CREATED (reopens if this LPO is later rejected)
        for (const rId of reqIdsToLink) {
          if (typeof tx.stockRequisition?.update === 'function') {
            await tx.stockRequisition.update({
              where: { id: rId },
              data: {
                workflowStatus: RequisitionWorkflowStatus.LPO_CREATED,
                status: toLegacyRequisitionStatus(RequisitionWorkflowStatus.LPO_CREATED),
              },
            });
          } else if (typeof tx.stockRequisition?.updateMany === 'function') {
            await tx.stockRequisition.updateMany({
              where: { id: rId },
              data: {
                workflowStatus: RequisitionWorkflowStatus.LPO_CREATED,
                status: toLegacyRequisitionStatus(RequisitionWorkflowStatus.LPO_CREATED),
              },
            });
          }
        }

        if (!isDraft && typeof tx.roleNotification?.create === 'function') {
          await createRoleNotification(tx, {
            targetRole: Role.FINANCE,
            title: `Step 4: Check Funds & Approve LPO ${poNumber}`,
            message: `${actor.name} (Procurement) submitted LPO ${poNumber} for ${suppliersSummaryText} (KSh ${totalKes.toLocaleString()}, from ${reqNumbersText}). Check available account money and approve or send back.`,
            module: 'purchases',
            referenceType: 'purchase_order',
            referenceId: created.id,
          });
        }

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'purchases',
          action: isDraft ? 'PO_DRAFTED' : 'PO_SUBMITTED_TO_FINANCE',
          summary: `${poNumber} with ${suppliersSummaryText} (KSh ${totalKes.toLocaleString()}, from ${reqNumbersText}) ${isDraft ? 'saved as draft' : 'sent to Finance (Step 4)'}.`,
          oldValue: 'NONE',
          newValue: workflowStatus,
        });

        return created;
      });

      res.status(201).json({ purchaseOrder: po });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * STEP 3b: Procurement submits a DRAFT or SENT_BACK_TO_PROCUREMENT LPO to Finance (Step 4).
 * Permanently refuses REJECTED LPOs and clears any previous approval stamps on resubmit.
 */
purchasesRouter.patch(
  '/orders/:id/submit',
  requireRoles(Role.PROCUREMENT),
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
        const currentWf = resolveLpoWorkflowStatus(existing);

        if (currentWf === LpoWorkflowStatus.REJECTED) {
          throw new AppError(
            409,
            'LPO_REJECTED_CLOSED',
            `LPO ${existing.poNumber} was rejected and is permanently closed. Create a new LPO from an approved Store Request if still needed.`
          );
        }

        if (
          currentWf !== LpoWorkflowStatus.DRAFT &&
          currentWf !== LpoWorkflowStatus.SENT_BACK_TO_PROCUREMENT
        ) {
          throw new AppError(
            409,
            'PO_NOT_EDITABLE',
            `LPO ${existing.poNumber} cannot be edited or submitted right now (${LPO_STATUS_PLAIN_LABELS[currentWf]}). Only Draft or Sent-Back LPOs can be sent to Finance.`
          );
        }

        let totalKes = Number(existing.totalKes);
        let targetSupplier = existing.supplier;
        if (input.supplierId && input.supplierId !== existing.supplierId) {
          targetSupplier = await tx.supplier.findUniqueOrThrow({ where: { id: input.supplierId } });
        }
        if (targetSupplier.active === false) {
          throw new AppError(
            409,
            'SUPPLIER_INACTIVE',
            `Supplier ${targetSupplier.name} is deactivated. Select an active supplier or ask the Director or Manager to reactivate them before submitting to Finance.`
          );
        }
        const targetSupplierId = targetSupplier.id;
        const supplierName = targetSupplier.name;

        let itemsReplacement:
          | {
            deleteMany: Record<string, never>;
            create: {
              productId: string;
              supplierId?: string;
              orderedKg: number;
              orderedPieces?: number;
              unitCostPerKg: number;
              lineTotalKes: number;
            }[];
          }
          | undefined;

        if (input.items) {
          const itemSupIds = Array.from(
            new Set(input.items.map((i) => i.supplierId ?? targetSupplierId))
          );
          for (const sid of itemSupIds) {
            if (sid === targetSupplierId) continue;
            const s = await tx.supplier.findUniqueOrThrow({ where: { id: sid } });
            if (s.active === false) {
              throw new AppError(
                409,
                'SUPPLIER_INACTIVE',
                `Supplier ${s.name} is deactivated. Select an active supplier before submitting to Finance.`
              );
            }
          }
          const nextItems = input.items.map((i) => ({
            productId: i.productId,
            supplierId: i.supplierId ?? targetSupplierId,
            orderedKg: i.orderedKg,
            orderedPieces: i.orderedPieces ?? 0,
            unitCostPerKg: i.unitCostPerKg,
            lineTotalKes: Math.round(i.orderedKg * i.unitCostPerKg),
          }));
          totalKes = nextItems.reduce((s, i) => s + i.lineTotalKes, 0);
          itemsReplacement = { deleteMany: {}, create: nextItems };
        }

        const nextWf = LpoWorkflowStatus.PENDING_FINANCE_APPROVAL;
        const saved = await tx.purchaseOrder.update({
          where: { id },
          data: {
            supplierId: targetSupplierId,
            ...(input.destinationBranchId ? { destinationBranchId: input.destinationBranchId } : {}),
            ...(input.expectedDate ? { expectedDate: new Date(input.expectedDate) } : {}),
            ...(input.notes !== undefined ? { notes: input.notes } : {}),
            totalKes,
            workflowStatus: nextWf,
            status: toLegacyPoStatus(nextWf),
            docStatus: toLegacyPoDocStatus(nextWf),
            rejectionReason: null,
            // Always restart cleanly from Step 4 Finance — wipe prior stage stamps
            financeApprovedById: null,
            financeApprovedByName: null,
            financeApprovedAt: null,
            financeComment: null,
            financeAvailableCashKes: null,
            managerApprovedById: null,
            managerApprovedByName: null,
            managerApprovedAt: null,
            managerComment: null,
            directorApprovedById: null,
            directorApprovedByName: null,
            directorApprovedAt: null,
            directorComment: null,
            releasedToProcurementById: null,
            releasedToProcurementByName: null,
            releasedToProcurementAt: null,
            approvedByName: null,
            sentBackByName: null,
            sentBackByRole: null,
            sentBackAt: null,
            submittedAt: new Date(),
            ...(itemsReplacement ? { items: itemsReplacement } : {}),
          },
          include: { items: true },
        });

        if (typeof tx.roleNotification?.create === 'function') {
          await createRoleNotification(tx, {
            targetRole: Role.FINANCE,
            title: `Step 4: LPO ${saved.poNumber} Submitted for Funds Check`,
            message: `${actor.name} (Procurement) submitted ${saved.poNumber} (${supplierName}, KSh ${totalKes.toLocaleString()}) to Finance. Check cash accounts and approve or send back.`,
            module: 'purchases',
            referenceType: 'purchase_order',
            referenceId: saved.id,
          });
        }

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'purchases',
          action: 'PO_SUBMITTED_TO_FINANCE',
          summary: `Submitted LPO ${saved.poNumber} (${supplierName}, KSh ${totalKes.toLocaleString()}) to Finance (Step 4).`,
          oldValue: currentWf,
          newValue: nextWf,
        });

        return saved;
      });

      res.json({ purchaseOrder: updated });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * STEPS 4, 5, 6: Strict sequential LPO approvals (FINANCE -> OPS Manager -> ADMIN Director).
 * - Step 4 (FINANCE): Runs live Ksh funds check (hard-blocks if insufficient), advances to PENDING_MANAGER_APPROVAL.
 * - Step 5 (OPS / Manager): Requires Finance stamp, advances to PENDING_DIRECTOR_APPROVAL.
 * - Step 6 (ADMIN / Director): Requires Finance + Manager stamps, advances to PENDING_FINANCE_RELEASE.
 * - Send Back at any stage: returns to SENT_BACK_TO_PROCUREMENT, clears stamps, restarts at Step 4.
 * - Reject at any stage: permanently closes LPO as REJECTED and reopens linked Store Request to APPROVED_FOR_LPO.
 */
purchasesRouter.post(
  '/orders/:id/decision',
  requireRoles(Role.FINANCE, Role.OPS, Role.ADMIN),
  validateBody(lpoDecisionSchema),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;
      const { decision, rejectionReason, comment } = req.body as z.infer<typeof lpoDecisionSchema>;

      if (
        (decision === 'REJECTED' || decision === 'SENT_BACK') &&
        (!rejectionReason || rejectionReason.trim().length < 3)
      ) {
        throw new AppError(
          400,
          'REJECTION_REASON_REQUIRED',
          'Please write a clear reason (at least 3 characters) so Procurement knows why or what to fix.'
        );
      }

      const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.purchaseOrder.findUniqueOrThrow({
          where: { id },
          include: { items: true, supplier: true },
        });
        const currentWf = resolveLpoWorkflowStatus(existing);

        const stage = assertCanDecideLpo({
          poNumber: existing.poNumber,
          currentStatus: currentWf,
          actorRole: actor.role,
          actorId: actor.sub,
          createdById: existing.createdById,
          financeApprovedById: existing.financeApprovedById,
          financeApprovedAt: existing.financeApprovedAt,
          managerApprovedById: existing.managerApprovedById,
          managerApprovedAt: existing.managerApprovedAt,
        });

        const now = new Date();
        const cleanComment = comment?.trim() || null;
        const cleanReason = decision === 'APPROVED' ? null : rejectionReason!.trim();

        let nextWf: LpoWorkflowStatus;
        let fundsAvailableSnapshot: number | null = null;

        if (decision === 'APPROVED') {
          if (currentWf === LpoWorkflowStatus.PENDING_FINANCE_APPROVAL) {
            const funds = await checkLpoFundsAvailability(
              tx,
              existing.id,
              Number(existing.totalKes)
            );
            if (!funds.hasCashAccountsConfigured) {
              throw new AppError(
                409,
                'CASH_ACCOUNTS_NOT_CONFIGURED',
                `Cannot approve LPO ${existing.poNumber} because no active company cash accounts are set up. Set up active cash accounts before Finance approval.`
              );
            }
            if (!funds.sufficient) {
              throw new AppError(
                409,
                'INSUFFICIENT_ACCOUNT_CASH',
                `Not enough money in LPO funds to approve LPO ${existing.poNumber}. Available money: KSh ${funds.availableForThisLpoKes.toLocaleString()} (LPO Budget/Cash KSh ${funds.lpoBudgetBalanceKes.toLocaleString()} minus KSh ${funds.committedOtherPosKes.toLocaleString()} already committed to other open LPOs). This LPO needs KSh ${funds.lpoTotalKes.toLocaleString()} (short by KSh ${funds.shortfallKes.toLocaleString()}). Click Add Funds to top up LPO budget or Send Back to reduce quantities.`,
                funds
              );
            }
            fundsAvailableSnapshot = funds.availableForThisLpoKes;
          }
          nextWf = stage.nextStatusOnApprove;
        } else if (decision === 'SENT_BACK') {
          nextWf = LpoWorkflowStatus.SENT_BACK_TO_PROCUREMENT;
        } else {
          nextWf = LpoWorkflowStatus.REJECTED;
        }

        const updateData: Record<string, unknown> = {
          workflowStatus: nextWf,
          status: toLegacyPoStatus(nextWf),
          docStatus: toLegacyPoDocStatus(nextWf),
          reviewedByName: actor.name,
          reviewedAt: now,
          rejectionReason: cleanReason,
        };

        if (decision === 'APPROVED') {
          if (currentWf === LpoWorkflowStatus.PENDING_FINANCE_APPROVAL) {
            updateData.financeApprovedById = actor.sub;
            updateData.financeApprovedByName = actor.name;
            updateData.financeApprovedAt = now;
            updateData.financeComment = cleanComment;
            updateData.financeAvailableCashKes = fundsAvailableSnapshot;
          } else if (currentWf === LpoWorkflowStatus.PENDING_MANAGER_APPROVAL) {
            updateData.managerApprovedById = actor.sub;
            updateData.managerApprovedByName = actor.name;
            updateData.managerApprovedAt = now;
            updateData.managerComment = cleanComment;
          } else if (currentWf === LpoWorkflowStatus.PENDING_DIRECTOR_APPROVAL) {
            updateData.directorApprovedById = actor.sub;
            updateData.directorApprovedByName = actor.name;
            updateData.directorApprovedAt = now;
            updateData.directorComment = cleanComment;
            updateData.approvedByName = actor.name;
          }
        } else if (decision === 'SENT_BACK') {
          // Clear all prior approval stamps so resubmission starts fresh at Step 4 Finance
          updateData.financeApprovedById = null;
          updateData.financeApprovedByName = null;
          updateData.financeApprovedAt = null;
          updateData.financeComment = null;
          updateData.financeAvailableCashKes = null;
          updateData.managerApprovedById = null;
          updateData.managerApprovedByName = null;
          updateData.managerApprovedAt = null;
          updateData.managerComment = null;
          updateData.directorApprovedById = null;
          updateData.directorApprovedByName = null;
          updateData.directorApprovedAt = null;
          updateData.directorComment = null;
          updateData.releasedToProcurementById = null;
          updateData.releasedToProcurementByName = null;
          updateData.releasedToProcurementAt = null;
          updateData.approvedByName = null;
          updateData.sentBackByName = actor.name;
          updateData.sentBackByRole = actor.role;
          updateData.sentBackAt = now;
        } else {
          // REJECTED: permanently closed
          updateData.rejectedByName = actor.name;
          updateData.rejectedByRole = actor.role;
          updateData.rejectedAt = now;
        }

        const saved = await tx.purchaseOrder.update({
          where: { id },
          data: updateData,
          include: { items: true },
        });

        // If LPO is REJECTED, reopen ALL linked Store Requests to APPROVED_FOR_LPO so stock is never stuck
        const linkedReqsOnReject = getPoLinkedReqIds(existing);
        if (
          decision === 'REJECTED' &&
          linkedReqsOnReject.length > 0 &&
          typeof tx.stockRequisition?.updateMany === 'function'
        ) {
          for (const reqId of linkedReqsOnReject) {
            await tx.stockRequisition.updateMany({
              where: {
                id: reqId,
                workflowStatus: RequisitionWorkflowStatus.LPO_CREATED,
              },
              data: {
                workflowStatus: RequisitionWorkflowStatus.APPROVED_FOR_LPO,
                status: toLegacyRequisitionStatus(RequisitionWorkflowStatus.APPROVED_FOR_LPO),
              },
            });
          }
        }

        // Clean up any legacy pending ApprovalRequest rows tied to this PO
        if (typeof tx.approvalRequest?.updateMany === 'function') {
          await tx.approvalRequest.updateMany({
            where: {
              referenceId: existing.id,
              type: ApprovalType.PO_OVER_250K,
              status: ApprovalStatus.PENDING,
            },
            data: {
              status:
                decision === 'APPROVED' && nextWf === LpoWorkflowStatus.PENDING_FINANCE_RELEASE
                  ? ApprovalStatus.APPROVED
                  : ApprovalStatus.REJECTED,
              decidedByName: actor.name,
              decidedAt: now,
            },
          });
        }

        // Send exact role handoff notifications
        if (typeof tx.roleNotification?.create === 'function') {
          if (decision === 'APPROVED') {
            if (nextWf === LpoWorkflowStatus.PENDING_MANAGER_APPROVAL) {
              await createRoleNotification(tx, {
                targetRole: Role.OPS,
                title: `Step 5: Manager Approval Needed — LPO ${saved.poNumber}`,
                message: `Finance (${actor.name}) checked funds (KSh ${(fundsAvailableSnapshot ?? 0).toLocaleString()} available) and approved ${saved.poNumber} (${existing.supplier.name}, KSh ${Number(saved.totalKes).toLocaleString()})${cleanComment ? ` — Note: "${cleanComment}"` : ''}. Open Buying & Suppliers to review.`,
                module: 'purchases',
                referenceType: 'purchase_order',
                referenceId: saved.id,
              });
              await createRoleNotification(tx, {
                targetRole: Role.PROCUREMENT,
                title: `LPO ${saved.poNumber} Passed Finance — Waiting for Manager`,
                message: `Finance (${actor.name}) checked funds and approved ${saved.poNumber}. It is now waiting for Manager approval (Step 5).`,
                module: 'purchases',
                referenceType: 'purchase_order',
                referenceId: saved.id,
              });
            } else if (nextWf === LpoWorkflowStatus.PENDING_DIRECTOR_APPROVAL) {
              await createRoleNotification(tx, {
                targetRole: Role.ADMIN,
                title: `Step 6: Director Approval Needed — LPO ${saved.poNumber}`,
                message: `Manager (${actor.name}) approved ${saved.poNumber} (${existing.supplier.name}, KSh ${Number(saved.totalKes).toLocaleString()}) after Finance funds check${cleanComment ? ` — Note: "${cleanComment}"` : ''}. Open Buying & Suppliers for Director sign-off.`,
                module: 'purchases',
                referenceType: 'purchase_order',
                referenceId: saved.id,
              });
              await createRoleNotification(tx, {
                targetRole: Role.PROCUREMENT,
                title: `LPO ${saved.poNumber} Passed Manager — Waiting for Director`,
                message: `Manager (${actor.name}) approved ${saved.poNumber}. It is now waiting for Director approval (Step 6).`,
                module: 'purchases',
                referenceType: 'purchase_order',
                referenceId: saved.id,
              });
            } else if (nextWf === LpoWorkflowStatus.PENDING_FINANCE_RELEASE) {
              await createRoleNotification(tx, {
                targetRole: Role.FINANCE,
                title: `Step 7: Release Director-Approved LPO ${saved.poNumber} to Procurement`,
                message: `Director (${actor.name}) approved ${saved.poNumber} (${existing.supplier.name}, KSh ${Number(saved.totalKes).toLocaleString()})${cleanComment ? ` — Note: "${cleanComment}"` : ''}. Open Buying & Suppliers to release it back to Procurement.`,
                module: 'purchases',
                referenceType: 'purchase_order',
                referenceId: saved.id,
              });
              await createRoleNotification(tx, {
                targetRole: Role.PROCUREMENT,
                title: `LPO ${saved.poNumber} Approved by Director — Waiting Finance Release`,
                message: `Director (${actor.name}) signed off on ${saved.poNumber}. Finance will release it back to you shortly (Step 7) before printing and sending.`,
                module: 'purchases',
                referenceType: 'purchase_order',
                referenceId: saved.id,
              });
            }
          } else if (decision === 'SENT_BACK') {
            await createRoleNotification(tx, {
              targetRole: Role.PROCUREMENT,
              title: `Fix & Resend LPO ${saved.poNumber} (Sent Back by ${stage.rolePlainName})`,
              message: `${stage.rolePlainName} (${actor.name}) sent back ${saved.poNumber}: "${cleanReason}". Open Buying & Suppliers to fix and resubmit from Finance (Step 4).`,
              module: 'purchases',
              referenceType: 'purchase_order',
              referenceId: saved.id,
            });
          } else {
            await createRoleNotification(tx, {
              targetRole: Role.PROCUREMENT,
              title: `LPO ${saved.poNumber} Rejected & Closed by ${stage.rolePlainName}`,
              message: `${stage.rolePlainName} (${actor.name}) rejected ${saved.poNumber}: "${cleanReason}". This LPO is permanently closed${existing.requisitionId ? ' and the Store Request has been reopened for a fresh LPO' : ''}.`,
              module: 'purchases',
              referenceType: 'purchase_order',
              referenceId: saved.id,
            });
          }
        }

        const actionCode =
          decision === 'APPROVED'
            ? currentWf === LpoWorkflowStatus.PENDING_FINANCE_APPROVAL
              ? 'PO_FINANCE_APPROVED'
              : currentWf === LpoWorkflowStatus.PENDING_MANAGER_APPROVAL
                ? 'PO_MANAGER_APPROVED'
                : 'PO_DIRECTOR_APPROVED'
            : decision === 'SENT_BACK'
              ? 'PO_SENT_BACK'
              : 'PO_REJECTED';

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'purchases',
          action: actionCode,
          summary: `${stage.rolePlainName} (${actor.name}) ${decision.toLowerCase()} LPO ${saved.poNumber}${cleanReason ? `: ${cleanReason}` : cleanComment ? ` — Note: ${cleanComment}` : ''}${fundsAvailableSnapshot !== null ? ` (Cash available: KSh ${fundsAvailableSnapshot.toLocaleString()})` : ''}.`,
          oldValue: currentWf,
          newValue: nextWf,
        });

        return saved;
      });

      res.json({ purchaseOrder: updated });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * STEP 7: Finance releases a Director-approved LPO back to Procurement so Procurement can print & send it.
 */
purchasesRouter.post(
  '/orders/:id/release',
  requireRoles(Role.FINANCE),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;
      const parsed =
        req.body && Object.keys(req.body as object).length > 0
          ? releaseLpoSchema.parse(req.body)
          : undefined;
      const cleanComment = parsed?.comment?.trim() || null;

      const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.purchaseOrder.findUniqueOrThrow({
          where: { id },
          include: { items: true, supplier: true },
        });
        const currentWf = resolveLpoWorkflowStatus(existing);

        assertCanReleaseLpoToProcurement({
          poNumber: existing.poNumber,
          currentStatus: currentWf,
          actorRole: actor.role,
          financeApprovedAt: existing.financeApprovedAt,
          managerApprovedAt: existing.managerApprovedAt,
          directorApprovedAt: existing.directorApprovedAt,
        });

        const now = new Date();
        const nextWf = LpoWorkflowStatus.READY_TO_SEND_SUPPLIER;

        const saved = await tx.purchaseOrder.update({
          where: { id },
          data: {
            workflowStatus: nextWf,
            status: toLegacyPoStatus(nextWf),
            docStatus: toLegacyPoDocStatus(nextWf),
            releasedToProcurementById: actor.sub,
            releasedToProcurementByName: actor.name,
            releasedToProcurementAt: now,
          },
          include: { items: true },
        });

        if (typeof tx.roleNotification?.create === 'function') {
          await createRoleNotification(tx, {
            targetRole: Role.PROCUREMENT,
            title: `LPO ${saved.poNumber} Released by Finance — Print & Send Now`,
            message: `Finance (${actor.name}) returned Director-approved ${saved.poNumber} (${existing.supplier.name}, KSh ${Number(saved.totalKes).toLocaleString()})${cleanComment ? ` — Note: "${cleanComment}"` : ''}. Next step: print the signed LPO and send it to the supplier.`,
            module: 'purchases',
            referenceType: 'purchase_order',
            referenceId: saved.id,
          });
        }

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'purchases',
          action: 'PO_RELEASED_TO_PROCUREMENT',
          summary: `Finance (${actor.name}) released Director-approved LPO ${saved.poNumber} back to Procurement (Step 7)${cleanComment ? ` — Note: ${cleanComment}` : ''}.`,
          oldValue: currentWf,
          newValue: nextWf,
        });

        return saved;
      });

      res.json({ purchaseOrder: updated });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * STEP 8a (Print Check): Strictly refuses printing until Director approves & Finance releases LPO.
 */
purchasesRouter.get(
  '/orders/:id/printable',
  requireRoles(Role.PROCUREMENT, Role.FINANCE, Role.ADMIN, Role.OPS, Role.STORE),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const supplierScopeId =
        typeof req.query.supplierId === 'string' && req.query.supplierId.trim()
          ? req.query.supplierId.trim()
          : undefined;
      const actor = req.user!;
      const po = await prisma.purchaseOrder.findUniqueOrThrow({
        where: { id },
        include: { items: true, supplier: true, destinationBranch: true },
      });

      const currentWf = assertCanPrintLpo(po);

      if (!po.printedAt && typeof prisma.purchaseOrder?.update === 'function') {
        await prisma.purchaseOrder.update({
          where: { id },
          data: {
            printedAt: new Date(),
            printedByName: actor.name,
          },
        });
      }

      let scopeSupplierName = po.supplier.name;
      const filteredItems = supplierScopeId
        ? po.items.filter((i) => ((i as { supplierId?: string | null }).supplierId ?? po.supplierId) === supplierScopeId)
        : po.items;
      if (supplierScopeId && supplierScopeId !== po.supplierId && typeof prisma.supplier?.findUnique === 'function') {
        const scopedSup = await prisma.supplier.findUnique({ where: { id: supplierScopeId } });
        if (scopedSup) scopeSupplierName = scopedSup.name;
      }

      await writeAuditLog(prisma, {
        actorId: actor.sub,
        actorRole: actor.role,
        actorName: actor.name,
        module: 'purchases',
        action: supplierScopeId ? 'LPO_SUPPLIER_SECTION_PRINTED' : 'LPO_PRINTED',
        summary: supplierScopeId
          ? `${actor.name} printed supplier section for ${scopeSupplierName} on ${po.poNumber}.`
          : `${actor.name} opened/printed fully approved LPO ${po.poNumber}.`,
        oldValue: currentWf,
        newValue: `${currentWf} (PRINTED)`,
      });

      const visiblePo = {
        ...po,
        supplierScopeId: supplierScopeId ?? null,
        items: filteredItems,
        totalKes: supplierScopeId
          ? filteredItems.reduce((s, i) => s + Number(i.lineTotalKes ?? 0), 0)
          : po.totalKes,
      };

      const responsePo =
        actor.role === Role.STORE
          ? {
            ...visiblePo,
            totalKes: 0,
            items: visiblePo.items.map((i) => ({ ...i, unitCostPerKg: 0, lineTotalKes: 0 })),
          }
          : visiblePo;

      res.json({ purchaseOrder: responsePo });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * STEP 8a (Send to Supplier): Only Procurement, only after Finance + Manager + Director + Finance Release.
 */
purchasesRouter.post(
  '/orders/:id/send-to-supplier',
  requireRoles(Role.PROCUREMENT),
  validateBody(sendToSupplierSchema),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;
      const { channel, supplierId: targetSupplierId } = req.body as z.infer<typeof sendToSupplierSchema>;

      const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.purchaseOrder.findUniqueOrThrow({
          where: { id },
          include: { items: true, supplier: true },
        });
        const existingDispatches = Array.isArray((existing as { supplierDispatches?: unknown }).supplierDispatches)
          ? ([...((existing as unknown as { supplierDispatches: Array<{ supplierId: string; supplierName: string; sentAt: string; sentBy: string; channel: string }> }).supplierDispatches)])
          : [];

        const currentWf = assertCanSendLpoToSupplier(existing, targetSupplierId);
        const now = new Date();
        const distinctSupplierIds = Array.from(
          new Set(
            existing.items.map(
              (i) => (i as { supplierId?: string | null }).supplierId ?? existing.supplierId
            )
          )
        );

        let dispatchedSupName = existing.supplier.name;
        if (targetSupplierId) {
          if (targetSupplierId !== existing.supplierId && typeof tx.supplier?.findUnique === 'function') {
            const supRow = await tx.supplier.findUnique({ where: { id: targetSupplierId } });
            if (supRow) dispatchedSupName = supRow.name;
          }
          if (!existingDispatches.some((d) => d.supplierId === targetSupplierId)) {
            existingDispatches.push({
              supplierId: targetSupplierId,
              supplierName: dispatchedSupName,
              sentAt: now.toISOString(),
              sentBy: actor.name,
              channel,
            });
          }
        } else {
          for (const sid of distinctSupplierIds) {
            if (existingDispatches.some((d) => d.supplierId === sid)) continue;
            let sName = existing.supplier.name;
            if (sid !== existing.supplierId && typeof tx.supplier?.findUnique === 'function') {
              const supRow = await tx.supplier.findUnique({ where: { id: sid } });
              if (supRow) sName = supRow.name;
            }
            existingDispatches.push({
              supplierId: sid,
              supplierName: sName,
              sentAt: now.toISOString(),
              sentBy: actor.name,
              channel,
            });
          }
          dispatchedSupName =
            distinctSupplierIds.length > 1
              ? `${distinctSupplierIds.length} suppliers`
              : existing.supplier.name;
        }

        const nextWf =
          currentWf === LpoWorkflowStatus.PARTIALLY_RECEIVED
            ? LpoWorkflowStatus.PARTIALLY_RECEIVED
            : LpoWorkflowStatus.SENT_TO_SUPPLIER;

        const saved = await tx.purchaseOrder.update({
          where: { id },
          data: {
            workflowStatus: nextWf,
            status: toLegacyPoStatus(nextWf),
            docStatus: toLegacyPoDocStatus(nextWf),
            sentToSupplierAt: existing.sentToSupplierAt ?? now,
            sentToSupplierBy: existing.sentToSupplierBy ?? actor.name,
            supplierDispatchChannel: channel,
            supplierDispatches: existingDispatches,
          },
          include: { items: true },
        });

        if (typeof tx.roleNotification?.create === 'function') {
          await createRoleNotification(tx, {
            targetRole: Role.STORE,
            title: `LPO ${saved.poNumber} Awaiting Delivery (${dispatchedSupName})`,
            message: `${actor.name} (Procurement) sent approved ${saved.poNumber} section to ${dispatchedSupName} via ${channel}. Record GRN (received vs ordered, price/kg, date, delivery note # & condition) when the truck arrives.`,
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
          summary: `${actor.name} (Procurement) sent approved ${saved.poNumber} (${dispatchedSupName}) via ${channel}.`,
          oldValue: currentWf,
          newValue: nextWf,
        });

        return saved;
      });

      res.json({ purchaseOrder: updated });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * STEP 8c: Procurement uploads Supplier Invoice strictly AFTER Store has logged GRN (meat received).
 */
purchasesRouter.post(
  '/orders/:id/invoices',
  requireRoles(Role.PROCUREMENT),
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
          include: { supplier: true, grns: { select: { id: true } } },
        });
        const poWf = resolveLpoWorkflowStatus(po);
        const grnCount = Array.isArray((po as { grns?: unknown[] }).grns)
          ? (po as { grns: unknown[] }).grns.length
          : poWf === LpoWorkflowStatus.PARTIALLY_RECEIVED ||
            poWf === LpoWorkflowStatus.GOODS_RECEIVED
            ? 1
            : 0;

        assertCanUploadInvoiceForPo({
          poNumber: po.poNumber,
          workflowStatus: poWf,
          grnCount,
        });

        const voucherNumber = await nextSupplierInvoiceVoucher(tx);
        const workflowStatus = input.submitNow
          ? InvoiceWorkflowStatus.PENDING_FINANCE_APPROVAL
          : InvoiceWorkflowStatus.DRAFT;

        const created = await tx.supplierInvoice.create({
          data: {
            voucherNumber,
            supplierInvoiceRef: input.supplierInvoiceRef.trim(),
            poId: po.id,
            supplierId: po.supplierId,
            amountKes: input.amountKes,
            invoiceDate: new Date(input.invoiceDate),
            dueDate: input.dueDate ? new Date(input.dueDate) : null,
            workflowStatus,
            status: toLegacyInvoiceStatus(workflowStatus),
            notes: input.notes?.trim(),
            fileName: input.fileName,
            mimeType: input.mimeType,
            fileSizeBytes: input.fileSizeBytes,
            fileDataBase64: input.fileDataBase64,
            uploadedById: actor.sub,
            uploadedByName: actor.name,
            submittedAt: input.submitNow ? new Date() : null,
          },
          select: INVOICE_SAFE_SELECT,
        });

        if (input.submitNow && typeof tx.roleNotification?.create === 'function') {
          await createRoleNotification(tx, {
            targetRole: Role.FINANCE,
            title: `Supplier Bill ${created.supplierInvoiceRef} (${voucherNumber}) Waiting Approval`,
            message: `${actor.name} (Procurement) uploaded ${po.supplier.name} bill for received LPO ${po.poNumber} (KSh ${Number(created.amountKes).toLocaleString()}) for Finance payment approval.`,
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
          oldValue: 'NONE',
          newValue: workflowStatus,
        });

        return created;
      });

      res.status(201).json({ invoice });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * STEP 8c (Submit / Resubmit Supplier Bill): Only DRAFT or SENT_BACK_TO_PROCUREMENT.
 * Permanently refuses REJECTED supplier invoices.
 */
purchasesRouter.patch(
  '/invoices/:id/submit',
  requireRoles(Role.PROCUREMENT),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;
      const rawBody = req.body && Object.keys(req.body as object).length > 0 ? req.body : undefined;
      const patch = rawBody ? submitInvoicePatchSchema.parse(rawBody) : undefined;

      const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.supplierInvoice.findUniqueOrThrow({
          where: { id },
          include: { po: { include: { grns: { select: { id: true } } } }, supplier: true },
        });
        const currentWf = resolveInvoiceWorkflowStatus(existing);
        if (currentWf === InvoiceWorkflowStatus.REJECTED) {
          throw new AppError(
            409,
            'INVOICE_REJECTED_CLOSED',
            `Supplier bill ${existing.voucherNumber} was rejected and is permanently closed. Upload a new corrected supplier bill if still needed.`
          );
        }
        if (
          currentWf !== InvoiceWorkflowStatus.DRAFT &&
          currentWf !== InvoiceWorkflowStatus.SENT_BACK_TO_PROCUREMENT
        ) {
          throw new AppError(
            409,
            'INVOICE_NOT_SUBMITTABLE',
            `Supplier bill ${existing.voucherNumber} cannot be submitted right now (${INV_STATUS_PLAIN_LABELS[currentWf]}).`
          );
        }

        const poWf = resolveLpoWorkflowStatus(existing.po);
        const grnCount = Array.isArray((existing.po as { grns?: unknown[] }).grns)
          ? (existing.po as { grns: unknown[] }).grns.length
          : poWf === LpoWorkflowStatus.PARTIALLY_RECEIVED ||
            poWf === LpoWorkflowStatus.GOODS_RECEIVED
            ? 1
            : 0;
        assertCanUploadInvoiceForPo({
          poNumber: existing.po.poNumber,
          workflowStatus: poWf,
          grnCount,
        });

        const nextWf = InvoiceWorkflowStatus.PENDING_FINANCE_APPROVAL;
        const saved = await tx.supplierInvoice.update({
          where: { id },
          data: {
            ...(patch?.supplierInvoiceRef ? { supplierInvoiceRef: patch.supplierInvoiceRef.trim() } : {}),
            ...(patch?.amountKes !== undefined ? { amountKes: patch.amountKes } : {}),
            ...(patch?.notes !== undefined ? { notes: patch.notes.trim() || null } : {}),
            workflowStatus: nextWf,
            status: toLegacyInvoiceStatus(nextWf),
            rejectionReason: null,
            sentBackByName: null,
            sentBackAt: null,
            submittedAt: new Date(),
          },
          select: INVOICE_SAFE_SELECT,
        });

        if (typeof tx.roleNotification?.create === 'function') {
          await createRoleNotification(tx, {
            targetRole: Role.FINANCE,
            title: `Supplier Bill ${saved.supplierInvoiceRef} Ready for Approval`,
            message: `${actor.name} (Procurement) submitted ${existing.supplier.name} bill (${saved.voucherNumber}, KSh ${Number(saved.amountKes).toLocaleString()}) to Finance.`,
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
          summary: `Submitted ${saved.voucherNumber} (${existing.po.poNumber}) for Finance payment approval.`,
          oldValue: currentWf,
          newValue: nextWf,
        });

        return saved;
      });

      res.json({ invoice: updated });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * STEP 8d: Finance approves, sends back, or rejects Supplier Bill.
 */
purchasesRouter.post(
  '/invoices/:id/decision',
  requireRoles(Role.FINANCE),
  validateBody(lpoDecisionSchema),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;
      const { decision, rejectionReason, comment } = req.body as z.infer<typeof lpoDecisionSchema>;

      if (
        (decision === 'REJECTED' || decision === 'SENT_BACK') &&
        (!rejectionReason || rejectionReason.trim().length < 3)
      ) {
        throw new AppError(
          400,
          'REJECTION_REASON_REQUIRED',
          'Please write a clear reason so Procurement knows what to fix on the supplier bill.'
        );
      }

      const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.supplierInvoice.findUniqueOrThrow({
          where: { id },
          include: { po: { include: { grns: { select: { id: true } } } }, supplier: true },
        });
        const currentWf = resolveInvoiceWorkflowStatus(existing);
        if (currentWf !== InvoiceWorkflowStatus.PENDING_FINANCE_APPROVAL) {
          throw new AppError(
            409,
            'INVOICE_ALREADY_DECIDED',
            `Supplier bill ${existing.voucherNumber} cannot be decided right now (${INV_STATUS_PLAIN_LABELS[currentWf]}).`
          );
        }
        if (existing.uploadedById && existing.uploadedById === actor.sub) {
          throw new AppError(
            403,
            'SELF_APPROVAL_FORBIDDEN',
            `You cannot approve supplier bill ${existing.voucherNumber} because you uploaded it.`
          );
        }

        if (decision === 'APPROVED') {
          const poWf = resolveLpoWorkflowStatus(existing.po);
          const grnCount = Array.isArray((existing.po as { grns?: unknown[] }).grns)
            ? (existing.po as { grns: unknown[] }).grns.length
            : poWf === LpoWorkflowStatus.PARTIALLY_RECEIVED ||
              poWf === LpoWorkflowStatus.GOODS_RECEIVED
              ? 1
              : 0;
          assertCanUploadInvoiceForPo({
            poNumber: existing.po.poNumber,
            workflowStatus: poWf,
            grnCount,
          });

          const cashSummary = await getAccountCashSummary(tx);
          const amount = Number(existing.amountKes);
          if (!cashSummary.hasCashAccountsConfigured || amount > cashSummary.totalCashKes + 0.01) {
            throw new AppError(
              409,
              'INSUFFICIENT_ACCOUNT_CASH',
              `Cannot approve payment for ${existing.voucherNumber}: total cash in accounts (KSh ${cashSummary.totalCashKes.toLocaleString()}) is below the bill amount (KSh ${amount.toLocaleString()}).`
            );
          }
        }

        const now = new Date();
        const nextWf =
          decision === 'APPROVED'
            ? InvoiceWorkflowStatus.APPROVED_FOR_PAYMENT
            : decision === 'SENT_BACK'
              ? InvoiceWorkflowStatus.SENT_BACK_TO_PROCUREMENT
              : InvoiceWorkflowStatus.REJECTED;
        const cleanReason = decision === 'APPROVED' ? null : rejectionReason!.trim();
        const cleanComment = comment?.trim() || null;

        const saved = await tx.supplierInvoice.update({
          where: { id },
          data: {
            workflowStatus: nextWf,
            status: toLegacyInvoiceStatus(nextWf),
            reviewedById: actor.sub,
            reviewedByName: actor.name,
            reviewedAt: now,
            rejectionReason: cleanReason,
            reviewComment: cleanComment ?? cleanReason,
            ...(decision === 'SENT_BACK'
              ? { sentBackByName: actor.name, sentBackAt: now }
              : { sentBackByName: null, sentBackAt: null }),
          },
          select: INVOICE_SAFE_SELECT,
        });

        if (typeof tx.roleNotification?.create === 'function') {
          await createRoleNotification(tx, {
            targetRole: Role.PROCUREMENT,
            title:
              decision === 'APPROVED'
                ? `Supplier Bill ${saved.supplierInvoiceRef} Approved for Payment`
                : decision === 'SENT_BACK'
                  ? `Fix & Resend Bill ${saved.supplierInvoiceRef}`
                  : `Supplier Bill ${saved.supplierInvoiceRef} Rejected (Closed)`,
            message:
              decision === 'APPROVED'
                ? `Finance (${actor.name}) approved payment of KSh ${Number(saved.amountKes).toLocaleString()} for ${existing.po.poNumber}. Finance will pay the supplier next.`
                : decision === 'SENT_BACK'
                  ? `Finance (${actor.name}) sent back bill ${saved.supplierInvoiceRef} to fix: "${cleanReason}". Open Buying & Suppliers to fix and resend.`
                  : `Finance (${actor.name}) rejected and closed bill ${saved.supplierInvoiceRef}: "${cleanReason}".`,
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
          action:
            decision === 'APPROVED'
              ? 'SUPPLIER_INVOICE_APPROVED'
              : decision === 'SENT_BACK'
                ? 'SUPPLIER_INVOICE_SENT_BACK'
                : 'SUPPLIER_INVOICE_REJECTED',
          summary: `Finance (${actor.name}) ${decision.toLowerCase()} invoice ${saved.voucherNumber} (${existing.supplier.name})${cleanReason ? `: ${cleanReason}` : cleanComment ? ` — Note: ${cleanComment}` : ''}.`,
          oldValue: currentWf,
          newValue: nextWf,
        });

        return saved;
      });

      res.json({ invoice: updated });
    } catch (err) {
      next(err);
    }
  }
);

purchasesRouter.get(
  '/lpo-funds-check',
  requireRoles(Role.ADMIN, Role.OPS, Role.FINANCE, Role.PROCUREMENT),
  async (req, res, next) => {
    try {
      const poId = typeof req.query.poId === 'string' ? req.query.poId : '__preview__';
      const totalKes = Number(req.query.totalKes ?? 0);
      const funds = await checkLpoFundsAvailability(
        prisma,
        poId,
        Number.isFinite(totalKes) && totalKes > 0 ? totalKes : 0
      );
      res.json({ funds });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * STEP 8e: Finance pays an APPROVED Supplier Bill ONLY via a Director-approved MoneyRequest.
 */
purchasesRouter.post(
  '/invoices/:id/pay',
  requireRoles(Role.FINANCE),
  validateBody(payInvoiceSchema),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;
      const input = req.body as z.infer<typeof payInvoiceSchema>;

      if (typeof prisma.paymentVoucher?.findMany === 'function') {
        throw new AppError(
          409,
          'PAYMENT_VOUCHER_REQUIRED',
          'Direct supplier invoice payout is blocked. Follow the voucher workflow: Store GRN → Procurement Check → Finance Create Payment Voucher → Admin Approval → Print Voucher → Record Payment.'
        );
      }

      if (!input.moneyRequestId) {
        const precheck = await prisma.supplierInvoice.findUniqueOrThrow({
          where: { id },
          select: { voucherNumber: true, workflowStatus: true, paidAt: true },
        });
        if (precheck.paidAt || resolveInvoiceWorkflowStatus(precheck) === InvoiceWorkflowStatus.PAID) {
          throw new AppError(409, 'INVOICE_ALREADY_PAID', `Supplier bill ${precheck.voucherNumber} is already paid.`);
        }
        if (resolveInvoiceWorkflowStatus(precheck) !== InvoiceWorkflowStatus.APPROVED_FOR_PAYMENT) {
          throw new AppError(409, 'INVOICE_NOT_APPROVED', `Supplier bill ${precheck.voucherNumber} must be approved by Finance first.`);
        }
        throw new AppError(
          409,
          'DIRECTOR_APPROVAL_REQUIRED',
          `Direct payout blocked on server: submit a Supplier Payment Money Request for ${precheck.voucherNumber}, obtain Director approval, then execute.`
        );
      }

      const executed = await prisma.$transaction(async (tx) => {
        const mr = await tx.moneyRequest.findUniqueOrThrow({
          where: { id: input.moneyRequestId },
        });
        if (mr.supplierInvoiceId !== id) {
          throw new AppError(
            400,
            'MONEY_REQUEST_INVOICE_MISMATCH',
            'Provided Money Request does not match this supplier bill.'
          );
        }
        await executeApprovedMoneyRequestTx(tx, mr.id, actor, input.paymentReference);
        return tx.supplierInvoice.findUniqueOrThrow({
          where: { id },
          select: INVOICE_SAFE_SELECT,
        });
      });

      res.status(201).json({ invoice: executed });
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

/**
 * STEP 8b: Store receives meat (GRN) strictly AFTER Procurement has sent the Director-approved LPO to the supplier.
 */
purchasesRouter.post(
  '/grn',
  requireRoles(Role.STORE),
  validateBody(grnSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const input = req.body as z.infer<typeof grnSchema>;

      if (!input.qualityPassed) {
        throw new AppError(
          422,
          'QC_FAILED',
          'This meat did not pass quality check. Do not put it in the chiller — turn it away at the dock and tell your Manager.'
        );
      }

      const grnOutcome = await prisma.$transaction(async (tx) => {
        const hasVoucherFlow = typeof tx.paymentVoucher?.create === 'function';
        if (hasVoucherFlow) {
          if (!input.receivedDate) {
            throw new AppError(
              400,
              'VALIDATION_ERROR',
              'Request validation failed — Fix Delivery Date: is required'
            );
          }
          if (!input.deliveryNoteNumber || input.deliveryNoteNumber.trim().length < 2) {
            throw new AppError(
              400,
              'VALIDATION_ERROR',
              'Request validation failed — Fix Delivery Note Number: enter at least 2 characters'
            );
          }
          if (!input.condition || input.condition.trim().length < 2) {
            throw new AppError(
              400,
              'VALIDATION_ERROR',
              'Request validation failed — Fix Delivery Condition: specify goods condition'
            );
          }
        }

        const rawInputLines =
          input.items && input.items.length > 0
            ? input.items.filter(
                (ln) =>
                  ln.receivedWeightKg > 0 ||
                  (ln.acceptedKg ?? 0) > 0 ||
                  (ln.receivedPieces ?? 0) > 0
              )
            : input.receivedWeightKg !== undefined
              ? [
                  {
                    poItemId: input.poItemId,
                    receivedWeightKg: input.receivedWeightKg,
                    acceptedKg: input.acceptedKg,
                    rejectedKg: input.rejectedKg,
                    orderedPieces: 0,
                    receivedPieces: input.receivedPieces ?? 0,
                    acceptedPieces: input.acceptedPieces,
                    rejectedPieces: input.rejectedPieces,
                    unitCostPerKg: input.unitCostPerKg,
                  },
                ]
              : [];

        if (rawInputLines.length === 0) {
          throw new AppError(
            400,
            'VALIDATION_ERROR',
            'Request validation failed — Fix Received Weight (kg): enter at least one item with received weight above 0 kg.'
          );
        }

        const effectiveDate = input.receivedDate ? new Date(input.receivedDate) : new Date();
        if (Number.isNaN(effectiveDate.getTime())) {
          throw new AppError(
            400,
            'VALIDATION_ERROR',
            'Request validation failed — Fix Delivery Date: enter a valid date.'
          );
        }

        await assertPeriodOpen(tx, effectiveDate, 'receive supplier goods (GRN)');
        if (typeof (tx as { $queryRawUnsafe?: unknown }).$queryRawUnsafe === 'function') {
          await tx.$queryRawUnsafe(
            'SELECT "id" FROM "PurchaseOrder" WHERE "id" = $1 FOR UPDATE',
            input.poId
          );
        }
        const po = await tx.purchaseOrder.findUniqueOrThrow({
          where: { id: input.poId },
          include: { items: true, supplier: true },
        });
        const currentWf = assertCanRecordGrn(po);

        const cleanDn = (input.deliveryNoteNumber ?? '').trim();
        const cleanCondition = (input.condition ?? 'Good').trim();
        if (hasVoucherFlow && cleanDn && typeof tx.goodsReceivedNote?.findMany === 'function') {
          const existingPoGrns = await tx.goodsReceivedNote.findMany({
            where: { poId: po.id },
          });
          const dupDn = existingPoGrns.find(
            (g) =>
              (g as { deliveryNoteNumber?: string }).deliveryNoteNumber?.trim().toLowerCase() ===
                cleanDn.toLowerCase() && Boolean((g as { stockPostedAt?: unknown }).stockPostedAt)
          );
          if (dupDn) {
            throw new AppError(
              409,
              'DUPLICATE_DELIVERY_NOTE',
              `Delivery Note "${cleanDn}" was already recorded and stocked (${dupDn.grnNumber}). Stock can only increase once per delivery.`
            );
          }
        }

        let targetRoom: { id: string; name: string; branchId: string; active?: boolean; isStoreHub?: boolean } | null = null;
        if (typeof tx.coldRoom?.findUnique === 'function') {
          targetRoom = await tx.coldRoom.findUnique({ where: { id: input.coldRoomId } });
          if (targetRoom && targetRoom.active === false) {
            throw new AppError(
              409,
              'COLD_ROOM_INACTIVE',
              `Cold room "${targetRoom.name}" is deactivated. Receive meat into the active Gilgil Main Cold Room instead.`
            );
          }
          const activeRoomsCount =
            typeof tx.coldRoom?.count === 'function'
              ? await tx.coldRoom.count({ where: { active: true } })
              : 0;
          if (
            targetRoom &&
            targetRoom.branchId !== po.destinationBranchId &&
            targetRoom.isStoreHub !== true &&
            activeRoomsCount > 1
          ) {
            throw new AppError(
              409,
              'COLD_ROOM_BRANCH_MISMATCH',
              `Cold room "${targetRoom.name}" belongs to a different branch than this LPO's destination. Pick a cold room at the receiving Store branch.`
            );
          }
        }

        const preparedLines: Array<{
          targetItem: (typeof po.items)[number];
          lineSupplierId: string;
          orderedKg: number;
          receivedKg: number;
          acceptedKg: number;
          rejectedKg: number;
          orderedPieces: number;
          receivedPieces: number;
          acceptedPieces: number;
          rejectedPieces: number;
          nextReceivedKg: number;
          nextReceivedPieces: number;
          unitCost: number;
          lineValueKes: number;
        }> = [];
        const usedItemIds = new Set<string>();
        const lineSupplierIds = new Set<string>();

        for (const ln of rawInputLines) {
          const targetItem = ln.poItemId
            ? po.items.find((i) => i.id === ln.poItemId)
            : po.items.find(
                (i) =>
                  (!input.supplierId ||
                    ((i as { supplierId?: string | null }).supplierId ?? po.supplierId) ===
                      input.supplierId) &&
                  !usedItemIds.has(i.id) &&
                  Number(i.receivedKg ?? 0) < Number(i.orderedKg)
              ) ?? po.items[0];
          if (!targetItem) {
            throw new AppError(404, 'PO_ITEM_NOT_FOUND', 'Target PO line item not found on this Purchase Order.');
          }
          if (usedItemIds.has(targetItem.id)) {
            throw new AppError(
              400,
              'DUPLICATE_GRN_LINE',
              'Each LPO line item can appear only once per GRN submission.'
            );
          }
          usedItemIds.add(targetItem.id);

          const itemSupplierId =
            (targetItem as { supplierId?: string | null }).supplierId ?? po.supplierId;
          lineSupplierIds.add(itemSupplierId);

          const lineRec = Number(ln.receivedWeightKg.toFixed(3));
          const lineAcc = Number((ln.acceptedKg !== undefined ? ln.acceptedKg : lineRec).toFixed(3));
          const lineRej = Number(
            (ln.rejectedKg !== undefined ? ln.rejectedKg : Math.max(0, lineRec - lineAcc)).toFixed(3)
          );
          if (lineAcc <= 0) {
            throw new AppError(
              422,
              'QC_FAILED',
              'Accepted quantity must be greater than 0 kg for stock to increase.'
            );
          }
          if (Math.abs(lineAcc + lineRej - lineRec) > 0.02) {
            throw new AppError(
              400,
              'VALIDATION_ERROR',
              'Request validation failed — Fix Accepted Quantity (kg): Accepted kg + Rejected kg must equal Total Received kg.'
            );
          }

          const lineOrdPcs = Number(
            ln.orderedPieces || (targetItem as { orderedPieces?: number }).orderedPieces || 0
          );
          const lineRecPcs = Number(ln.receivedPieces ?? 0);
          const lineAccPcs = Number(
            ln.acceptedPieces !== undefined ? ln.acceptedPieces : lineRecPcs
          );
          const lineRejPcs = Number(
            ln.rejectedPieces !== undefined
              ? ln.rejectedPieces
              : Math.max(0, lineRecPcs - lineAccPcs)
          );
          if (lineAccPcs + lineRejPcs !== lineRecPcs && lineRecPcs > 0) {
            throw new AppError(
              400,
              'VALIDATION_ERROR',
              'Request validation failed — Fix Pieces: Accepted pieces + Rejected pieces must equal Received pieces.'
            );
          }

          const alreadyReceivedKg = Number(targetItem.receivedKg ?? 0);
          const alreadyReceivedPcs = Number(
            (targetItem as { receivedPieces?: number }).receivedPieces ?? 0
          );
          const orderedKg = Number(targetItem.orderedKg);
          const nextReceivedKg = Number((alreadyReceivedKg + lineAcc).toFixed(3));
          const nextReceivedPieces = alreadyReceivedPcs + lineAccPcs;
          const maxAllowedKg = Number((orderedKg * 1.1).toFixed(3));
          if (nextReceivedKg > maxAllowedKg + 0.001) {
            throw new AppError(
              422,
              'GRN_VARIANCE_EXCEEDED',
              `Total accepted (${nextReceivedKg} kg) is more than 10% above what was ordered (${orderedKg} kg, max ${maxAllowedKg} kg). Check the scale weight or call Procurement.`
            );
          }
          // Store Manager may enter price/kg on GRN; only kg is priced (pieces are recorded, not priced)
          const unitCost = Number(
            ln.unitCostPerKg !== undefined ? ln.unitCostPerKg : Number(targetItem.unitCostPerKg)
          );
          const lineValueKes = Math.round(lineAcc * unitCost);
          preparedLines.push({
            targetItem,
            lineSupplierId: itemSupplierId,
            orderedKg,
            receivedKg: lineRec,
            acceptedKg: lineAcc,
            rejectedKg: lineRej,
            orderedPieces: lineOrdPcs,
            receivedPieces: lineRecPcs,
            acceptedPieces: lineAccPcs,
            rejectedPieces: lineRejPcs,
            nextReceivedKg,
            nextReceivedPieces,
            unitCost,
            lineValueKes,
          });
        }

        if (lineSupplierIds.size > 1) {
          throw new AppError(
            400,
            'MULTIPLE_SUPPLIERS_IN_ONE_GRN',
            'Receive each supplier delivery as its own GRN so invoices and payments are tracked cleanly per supplier.'
          );
        }

        const grnSupplierId = input.supplierId ?? (Array.from(lineSupplierIds)[0] || po.supplierId);
        const grnSupplier =
          grnSupplierId === po.supplierId
            ? po.supplier
            : await tx.supplier.findUniqueOrThrow({ where: { id: grnSupplierId } });

        const totalReceivedKg = Number(
          preparedLines.reduce((s, l) => s + l.receivedKg, 0).toFixed(3)
        );
        const totalAcceptedKg = Number(
          preparedLines.reduce((s, l) => s + l.acceptedKg, 0).toFixed(3)
        );
        const totalRejectedKg = Number(
          preparedLines.reduce((s, l) => s + l.rejectedKg, 0).toFixed(3)
        );
        const totalPieces = preparedLines.reduce((s, l) => s + l.receivedPieces, 0);
        const acceptedPieces = preparedLines.reduce((s, l) => s + l.acceptedPieces, 0);
        const rejectedPieces = preparedLines.reduce((s, l) => s + l.rejectedPieces, 0);
        const totalOrderedSnapshotKg = Number(
          preparedLines.reduce((s, l) => s + l.orderedKg, 0).toFixed(3)
        );
        const totalValueKes = Number(
          preparedLines.reduce((s, l) => s + l.lineValueKes, 0).toFixed(2)
        );

        const grnNumber = await nextGrnNumber(tx);
        const createdBatchRecords: Array<{
          line: (typeof preparedLines)[number];
          batchCode: string;
          stockBatchId: string | null;
        }> = [];
        const updatedReceivedByItemId = new Map<string, number>();

        for (const pl of preparedLines) {
          const batchCode = await nextGrnBatchCode(tx);
          const createdBatch = await tx.stockBatch.create({
            data: {
              batchCode,
              productId: pl.targetItem.productId,
              branchId:
                targetRoom && targetRoom.isStoreHub ? targetRoom.branchId : po.destinationBranchId,
              coldRoomId: input.coldRoomId,
              initialKg: pl.acceptedKg,
              remainingKg: pl.acceptedKg,
              reservedKg: 0,
              initialPieces: pl.acceptedPieces,
              remainingPieces: pl.acceptedPieces,
              reservedPieces: 0,
              unitCostPerKg: pl.unitCost,
              receivedDate: effectiveDate,
              expiryDate: new Date(input.expiryDate),
              sourceType: 'grn',
              locationStage: 'STORE',
              qualityGrade: input.qualityGrade,
            },
          });
          if (typeof tx.purchaseOrderItem?.update === 'function') {
            await tx.purchaseOrderItem.update({
              where: { id: pl.targetItem.id },
              data: {
                receivedKg: pl.nextReceivedKg,
                receivedPieces: pl.nextReceivedPieces,
              },
            });
          }
          updatedReceivedByItemId.set(pl.targetItem.id, pl.nextReceivedKg);
          createdBatchRecords.push({
            line: pl,
            batchCode,
            stockBatchId: (createdBatch as { id?: string })?.id ?? null,
          });
        }

        const primaryBatchCode =
          createdBatchRecords.length === 1
            ? createdBatchRecords[0].batchCode
            : `${createdBatchRecords[0].batchCode} (+${createdBatchRecords.length - 1})`;

        await tx.supplier.update({
          where: { id: grnSupplier.id },
          data: {
            payableBalanceKes: Number(
              (Number(grnSupplier.payableBalanceKes) + totalValueKes).toFixed(2)
            ),
          },
        });

        const allLinesComplete = po.items.every((item) => {
          const itemReceived =
            updatedReceivedByItemId.get(item.id) ?? Number(item.receivedKg ?? 0);
          return itemReceived >= Number(item.orderedKg) * 0.9;
        });

        const priorGrnsForPo =
          typeof tx.goodsReceivedNote?.findMany === 'function'
            ? await tx.goodsReceivedNote.findMany({
                where: { poId: po.id },
                select: { poId: true, totalValueKes: true },
              })
            : [];
        const priorDeliveredKes = priorGrnsForPo
          .filter((g) => !('poId' in g) || g.poId === po.id)
          .reduce((s, g) => s + Number(g.totalValueKes ?? 0), 0);
        const totalDeliveredValueKes = Number((priorDeliveredKes + totalValueKes).toFixed(2));
        const existingPaidKes = Number((po as { paidKes?: unknown }).paidKes ?? 0);
        const alreadyPrepaidInFull =
          allLinesComplete &&
          existingPaidKes > 0 &&
          existingPaidKes + 0.01 >= totalDeliveredValueKes;

        const nextWf = alreadyPrepaidInFull
          ? LpoWorkflowStatus.CLOSED_PAID
          : allLinesComplete
            ? LpoWorkflowStatus.GOODS_RECEIVED
            : LpoWorkflowStatus.PARTIALLY_RECEIVED;
        const nextPoStatus = toLegacyPoStatus(nextWf);

        await tx.purchaseOrder.update({
          where: { id: po.id },
          data: {
            workflowStatus: nextWf,
            status: nextPoStatus,
            docStatus: toLegacyPoDocStatus(nextWf),
          },
        });

        const linkedReqIdsOnGrn = getPoLinkedReqIds(po);
        if (
          allLinesComplete &&
          linkedReqIdsOnGrn.length > 0 &&
          typeof tx.stockRequisition?.updateMany === 'function'
        ) {
          for (const rId of linkedReqIdsOnGrn) {
            await tx.stockRequisition.updateMany({
              where: { id: rId },
              data: {
                workflowStatus: RequisitionWorkflowStatus.FULFILLED,
                status: toLegacyRequisitionStatus(RequisitionWorkflowStatus.FULFILLED),
              },
            });
          }
        }

        const supplierItemsOnPo = po.items.filter(
          (i) => ((i as { supplierId?: string | null }).supplierId ?? po.supplierId) === grnSupplier.id
        );
        const supplierComplete = supplierItemsOnPo.every((item) => {
          const rKg = updatedReceivedByItemId.get(item.id) ?? Number(item.receivedKg ?? 0);
          return rKg >= Number(item.orderedKg) * 0.9;
        });
        const isPartialGrn = Boolean(input.isPartialDelivery) || !supplierComplete;

        const now = new Date();
        const initialHistory = [
          {
            trancheNumber: 1,
            receivedDate: effectiveDate.toISOString().slice(0, 10),
            deliveryNoteNumber: cleanDn || grnNumber,
            condition: cleanCondition,
            receivedKg: totalReceivedKg,
            acceptedKg: totalAcceptedKg,
            rejectedKg: totalRejectedKg,
            pieces: totalPieces,
            acceptedPieces,
            valueKes: totalValueKes,
            receivedByName: actor.name,
            recordedAt: now.toISOString(),
            lines: createdBatchRecords.map((r) => ({
              productId: r.line.targetItem.productId,
              acceptedKg: r.line.acceptedKg,
              acceptedPieces: r.line.acceptedPieces,
              unitCostPerKg: r.line.unitCost,
              lineValueKes: r.line.lineValueKes,
              batchCode: r.batchCode,
            })),
          },
        ];

        const createdGrn = await tx.goodsReceivedNote.create({
          data: {
            grnNumber,
            poId: po.id,
            poItemId: preparedLines.length === 1 ? preparedLines[0].targetItem.id : null,
            supplierId: grnSupplier.id,
            coldRoomId: input.coldRoomId,
            receivedByName: actor.name,
            ...(hasVoucherFlow ? { recordedById: actor.sub } : {}),
            qualityPassed: true,
            qualityGrade: input.qualityGrade,
            tempAtIntakeC: input.tempAtIntakeC,
            totalWeightKg: totalReceivedKg,
            totalPieces,
            acceptedPieces,
            rejectedPieces,
            isPartialReceive: isPartialGrn,
            deliveryHistory: initialHistory,
            ...(hasVoucherFlow
              ? {
                  orderedKgSnapshot: totalOrderedSnapshotKg,
                  acceptedKg: totalAcceptedKg,
                  rejectedKg: totalRejectedKg,
                  receivedDate: effectiveDate,
                  deliveryNoteNumber: cleanDn || grnNumber,
                  condition: cleanCondition,
                  conditionNotes: input.conditionNotes ?? null,
                  grnStatus: GrnWorkflowStatus.RECORDED,
                  stockPostedAt: now,
                  stockBatchId: createdBatchRecords[0].stockBatchId,
                }
              : {}),
            totalValueKes,
            batchCode: primaryBatchCode,
            expiryDate: new Date(input.expiryDate),
          },
        });

        const grnLineRepo = (
          tx as unknown as {
            goodsReceivedNoteLine?: {
              create?: (args: { data: Record<string, unknown> }) => Promise<unknown>;
            };
          }
        ).goodsReceivedNoteLine;
        const createdGrnLines: unknown[] = [];
        if (typeof grnLineRepo?.create === 'function') {
          for (const rec of createdBatchRecords) {
            const createdLine = await grnLineRepo.create({
              data: {
                grnId: createdGrn.id,
                poItemId: rec.line.targetItem.id,
                productId: rec.line.targetItem.productId,
                orderedKg: rec.line.orderedKg,
                receivedKg: rec.line.receivedKg,
                acceptedKg: rec.line.acceptedKg,
                rejectedKg: rec.line.rejectedKg,
                orderedPieces: rec.line.orderedPieces,
                receivedPieces: rec.line.receivedPieces,
                acceptedPieces: rec.line.acceptedPieces,
                rejectedPieces: rec.line.rejectedPieces,
                unitCostPerKg: rec.line.unitCost,
                lineValueKes: rec.line.lineValueKes,
                batchCode: rec.batchCode,
                stockBatchId: rec.stockBatchId,
              },
            });
            createdGrnLines.push(createdLine);
          }
        }

        if (typeof tx.storeMovement?.create === 'function') {
          for (const rec of createdBatchRecords) {
            const movementCode = await nextMovementCode(tx);
            await tx.storeMovement.create({
              data: {
                movementCode,
                movementType: StoreMovementType.SUPPLIER_TO_STORE,
                status: DocumentStatus.COMPLETED,
                productId: rec.line.targetItem.productId,
                toColdRoomId: input.coldRoomId,
                targetBranchId: po.destinationBranchId,
                poId: po.id,
                grnId: createdGrn.id,
                quantityKg: rec.line.acceptedKg,
                pieces: rec.line.acceptedPieces,
                unitCostPerKg: rec.line.unitCost,
                notes: `${grnNumber} (${cleanDn || 'Intake'}) received ${rec.line.receivedKg} kg${rec.line.acceptedPieces > 0 ? ` (${rec.line.acceptedPieces} pcs)` : ''}, accepted ${rec.line.acceptedKg} kg against ${po.poNumber} -> batch ${rec.batchCode}`,
                createdById: actor.sub,
                createdByName: actor.name,
                receivedById: actor.sub,
                receivedByName: actor.name,
                receivedAt: now,
              },
            });
          }
        }

        if (totalValueKes > 0) {
          await postDoubleEntry(tx, {
            entryDate: effectiveDate,
            sourceType: 'GRN',
            sourceId: createdGrn.id,
            referenceCode: grnNumber,
            description: `GRN ${grnNumber} (${grnSupplier.name}, LPO ${po.poNumber}): ${totalAcceptedKg} kg accepted`,
            supplierId: grnSupplier.id,
            poId: po.id,
            grnId: createdGrn.id,
            branchId:
              targetRoom && targetRoom.isStoreHub ? targetRoom.branchId : po.destinationBranchId,
            createdById: actor.sub,
            createdByName: actor.name,
            lines: [
              {
                accountCode: GL_CODES.INVENTORY,
                debitKes: totalValueKes,
                memo: `${grnNumber} stock intake into cold room`,
              },
              {
                accountCode: GL_CODES.ACCOUNTS_PAYABLE,
                creditKes: totalValueKes,
                memo: `Payable to ${grnSupplier.name} (${grnNumber})`,
              },
            ],
          });
        }

        if (hasVoucherFlow) {
          await createRoleNotification(tx, {
            targetRole: Role.STORE,
            title: `GRN ${grnNumber} Recorded (${createdBatchRecords.length} item(s), ${totalAcceptedKg} kg) — Send to Procurement`,
            message: `${totalAcceptedKg} kg across ${createdBatchRecords.length} item(s) added to cold room under 1 sheet (${grnNumber}). Print ${grnNumber} and click "Send GRN to Procurement" when ready.`,
            module: 'stock',
            referenceType: 'grn',
            referenceId: createdGrn.id,
          });
        } else {
          await createRoleNotification(tx, {
            targetRole: Role.PROCUREMENT,
            title: `Meat Received at Store (${grnNumber}) — Upload Supplier Bill`,
            message: `Store (${actor.name}) received ${totalReceivedKg} kg against ${po.poNumber} (${primaryBatchCode}). Next step: upload the supplier bill for Finance payment.`,
            module: 'purchases',
            referenceType: 'purchase_order',
            referenceId: po.id,
          });

          await createRoleNotification(tx, {
            targetRole: Role.FINANCE,
            title: alreadyPrepaidInFull
              ? `LPO ${po.poNumber} Delivery Matched Advance Payment (Closed & Settled)`
              : `Store Received ${po.poNumber} (${grnNumber}) — Ready for Settlement`,
            message: alreadyPrepaidInFull
              ? `Store (${actor.name}) logged ${grnNumber} (${totalReceivedKg} kg, delivered total KSh ${totalDeliveredValueKes.toLocaleString()}), matching advance payment KSh ${existingPaidKes.toLocaleString()}.`
              : `Store (${actor.name}) logged ${grnNumber} (${totalReceivedKg} kg, value KSh ${totalValueKes.toLocaleString()}) against ${po.poNumber}.`,
            module: 'purchases',
            referenceType: 'purchase_order',
            referenceId: po.id,
          });
        }

        await tx.financialLedgerEntry.create({
          data: {
            entryType: LedgerEntryType.SUPPLIER_GRN,
            referenceCode: grnNumber,
            amountKes: totalValueKes,
            supplierId: grnSupplier.id,
            branchId: po.destinationBranchId,
            note: `GRN ${grnNumber} (${createdBatchRecords.length} item(s), ${totalAcceptedKg} kg${totalPieces > 0 ? `, ${acceptedPieces} pcs` : ''} accepted of ${totalOrderedSnapshotKg} kg ordered, DN: ${cleanDn || 'N/A'}) against ${po.poNumber} — ${grnSupplier.name}`,
          },
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'purchases',
          action: 'GRN_RECEIVED_STOCKED',
          summary: `${grnNumber} recorded by ${actor.name}: ${createdBatchRecords.length} item(s), Received ${totalReceivedKg} kg, Accepted ${totalAcceptedKg} kg (Rejected ${totalRejectedKg} kg) vs ${totalOrderedSnapshotKg} kg ordered · DN: ${cleanDn || '-'} · Condition: ${cleanCondition}. Stocked once (+KSh ${totalValueKes.toLocaleString()}).`,
          oldValue: currentWf,
          newValue: `${nextWf} · ${primaryBatchCode}`,
        });

        const rejectedLinesOnArrival = preparedLines.filter(
          (l) => l.rejectedKg > 0 || l.rejectedPieces > 0
        );
        const linkedReturnNote =
          rejectedLinesOnArrival.length > 0
            ? await createSupplierReturnNoteTx(tx, {
                po: { id: po.id, poNumber: po.poNumber, destinationBranchId: po.destinationBranchId },
                supplier: { id: grnSupplier.id, name: grnSupplier.name },
                grnId: createdGrn.id,
                deliveryNoteNumber: cleanDn || grnNumber,
                returnDate: effectiveDate,
                tempAtInspectionC: input.tempAtIntakeC,
                inspectionReason: input.rejectionReason ?? SupplierReturnReason.SPOILT_BAD,
                conditionNotes:
                  input.conditionNotes?.trim() ||
                  `Partial arrival rejection during ${grnNumber}: ${cleanCondition}`,
                actor,
                lines: rejectedLinesOnArrival.map((rl) => ({
                  poItemId: rl.targetItem.id,
                  productId: rl.targetItem.productId,
                  returnedKg: rl.rejectedKg,
                  returnedPieces: rl.rejectedPieces,
                  unitCostPerKg: rl.unitCost,
                  itemConditionNote: `Rejected on intake under ${grnNumber} (${cleanCondition})`,
                })),
              })
            : null;

        return {
          grn: createdGrnLines.length > 0 ? { ...createdGrn, lines: createdGrnLines } : createdGrn,
          supplierReturn: linkedReturnNote,
          nextPoStatus,
          nextWorkflowStatus: nextWf,
        };
      });

      res.status(201).json({
        grn: grnOutcome.grn,
        supplierReturn: grnOutcome.supplierReturn,
        purchaseOrderStatus: grnOutcome.nextPoStatus,
        workflowStatus: grnOutcome.nextWorkflowStatus,
      });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * Receive late/short partial balance onto an existing open GRN under the SAME GRN number.
 */
purchasesRouter.post(
  '/grns/:id/receive-balance',
  requireRoles(Role.STORE),
  validateBody(receiveGrnBalanceSchema),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;
      const input = req.body as z.infer<typeof receiveGrnBalanceSchema>;

      if (!input.qualityPassed) {
        throw new AppError(
          422,
          'QC_FAILED',
          'Balance delivery did not pass QC. Turn it away and notify Management.'
        );
      }

      const effectiveDate = input.receivedDate ? new Date(input.receivedDate) : new Date();
      if (Number.isNaN(effectiveDate.getTime())) {
        throw new AppError(400, 'INVALID_DATE', 'Enter a valid delivery date.');
      }

      const outcome = await prisma.$transaction(async (tx) => {
        await assertPeriodOpen(tx, effectiveDate, 'receive partial GRN balance');
        await lockRowForUpdate(tx, 'GoodsReceivedNote', id);
        const existingGrn = await tx.goodsReceivedNote.findUniqueOrThrow({
          where: { id },
          include: {
            po: { include: { items: true, supplier: true } },
            supplier: true,
            lines: true,
          },
        });

        const grnStatus = existingGrn.grnStatus ?? GrnWorkflowStatus.RECORDED;
        if (grnStatus === GrnWorkflowStatus.PROCUREMENT_APPROVED) {
          throw new AppError(
            409,
            'GRN_LOCKED_APPROVED',
            `${existingGrn.grnNumber} has already been approved by Procurement for payment and cannot receive another tranche.`
          );
        }

        const po = existingGrn.po;
        await lockRowForUpdate(tx, 'PurchaseOrder', po.id);
        const cleanDn = input.deliveryNoteNumber.trim();
        const priorHistory = Array.isArray(existingGrn.deliveryHistory)
          ? [...(existingGrn.deliveryHistory as Array<Record<string, unknown>>)]
          : [
              {
                trancheNumber: 1,
                receivedDate: new Date(existingGrn.receivedDate).toISOString().slice(0, 10),
                deliveryNoteNumber: existingGrn.deliveryNoteNumber,
                condition: existingGrn.condition,
                receivedKg: Number(existingGrn.totalWeightKg),
                acceptedKg: Number(existingGrn.acceptedKg || existingGrn.totalWeightKg),
                rejectedKg: Number(existingGrn.rejectedKg ?? 0),
                pieces: Number(existingGrn.totalPieces ?? 0),
                acceptedPieces: Number(existingGrn.acceptedPieces ?? 0),
                valueKes: Number(existingGrn.totalValueKes ?? 0),
                receivedByName: existingGrn.receivedByName,
                recordedAt: new Date(existingGrn.receivedAt).toISOString(),
              },
            ];

        if (
          priorHistory.some(
            (h) => String(h.deliveryNoteNumber ?? '').trim().toLowerCase() === cleanDn.toLowerCase()
          )
        ) {
          throw new AppError(
            409,
            'DUPLICATE_DELIVERY_NOTE',
            `Delivery Note "${cleanDn}" was already recorded under ${existingGrn.grnNumber}.`
          );
        }

        const targetRoom = await tx.coldRoom.findUniqueOrThrow({ where: { id: input.coldRoomId } });
        if (targetRoom.active === false) {
          throw new AppError(409, 'COLD_ROOM_INACTIVE', 'Selected cold room is deactivated.');
        }

        const rawLines = input.items.filter(
          (ln) => ln.receivedWeightKg > 0 || (ln.acceptedKg ?? 0) > 0
        );
        if (rawLines.length === 0) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Enter received weight above 0 kg for at least one line.');
        }

        let trancheRecKg = 0;
        let trancheAccKg = 0;
        let trancheRejKg = 0;
        let trancheRecPcs = 0;
        let trancheAccPcs = 0;
        let trancheRejPcs = 0;
        let trancheValueKes = 0;
        const updatedItemMap = new Map<string, number>();
        const trancheLinesLog: Array<Record<string, unknown>> = [];
        const trancheRejectedLines: Array<{
          poItemId: string;
          productId: string;
          returnedKg: number;
          returnedPieces: number;
          unitCostPerKg: number;
          itemConditionNote: string;
        }> = [];

        for (const ln of rawLines) {
          const targetItem = po.items.find((i) => i.id === ln.poItemId);
          if (!targetItem) {
            throw new AppError(404, 'PO_ITEM_NOT_FOUND', 'PO line item not found on this LPO.');
          }
          const itemSupId = (targetItem as { supplierId?: string | null }).supplierId ?? po.supplierId;
          if (itemSupId !== existingGrn.supplierId) {
            throw new AppError(
              400,
              'SUPPLIER_MISMATCH',
              `Line item belongs to a different supplier than ${existingGrn.grnNumber}.`
            );
          }

          const lRec = Number(ln.receivedWeightKg.toFixed(3));
          const lAcc = Number((ln.acceptedKg !== undefined ? ln.acceptedKg : lRec).toFixed(3));
          const lRej = Number((ln.rejectedKg !== undefined ? ln.rejectedKg : Math.max(0, lRec - lAcc)).toFixed(3));
          if (lAcc <= 0 || Math.abs(lAcc + lRej - lRec) > 0.02) {
            throw new AppError(400, 'VALIDATION_ERROR', 'Accepted kg + Rejected kg must equal Received kg.');
          }

          const lRecPcs = Number(ln.receivedPieces ?? 0);
          const lAccPcs = Number(ln.acceptedPieces !== undefined ? ln.acceptedPieces : lRecPcs);
          const lRejPcs = Number(ln.rejectedPieces !== undefined ? ln.rejectedPieces : Math.max(0, lRecPcs - lAccPcs));

          const prevAccKg = Number(targetItem.receivedKg ?? 0);
          const nextAccKg = Number((prevAccKg + lAcc).toFixed(3));
          const orderedKg = Number(targetItem.orderedKg);
          const maxAllowed = Number((orderedKg * 1.1).toFixed(3));
          if (nextAccKg > maxAllowed + 0.001) {
            throw new AppError(
              422,
              'GRN_VARIANCE_EXCEEDED',
              `Cumulative accepted (${nextAccKg} kg) exceeds 110% of ordered (${orderedKg} kg).`
            );
          }

          const existingGrnLine = existingGrn.lines.find(
            (gl) => gl.poItemId === targetItem.id || gl.productId === targetItem.productId
          );
          const unitCost = Number(
            ln.unitCostPerKg ?? existingGrnLine?.unitCostPerKg ?? targetItem.unitCostPerKg
          );
          const lVal = Math.round(lAcc * unitCost);

          const batchCode = await nextGrnBatchCode(tx);
          const createdBatch = await tx.stockBatch.create({
            data: {
              batchCode,
              productId: targetItem.productId,
              branchId: targetRoom.isStoreHub ? targetRoom.branchId : po.destinationBranchId,
              coldRoomId: input.coldRoomId,
              initialKg: lAcc,
              remainingKg: lAcc,
              reservedKg: 0,
              initialPieces: lAccPcs,
              remainingPieces: lAccPcs,
              reservedPieces: 0,
              unitCostPerKg: unitCost,
              receivedDate: effectiveDate,
              expiryDate: new Date(input.expiryDate),
              sourceType: 'grn',
              locationStage: 'STORE',
              qualityGrade: input.qualityGrade,
            },
          });

          const prevRecPcs = Number((targetItem as { receivedPieces?: number }).receivedPieces ?? 0);
          await tx.purchaseOrderItem.update({
            where: { id: targetItem.id },
            data: {
              receivedKg: nextAccKg,
              receivedPieces: prevRecPcs + lAccPcs,
            },
          });
          updatedItemMap.set(targetItem.id, nextAccKg);

          if (existingGrnLine) {
            await tx.goodsReceivedNoteLine.update({
              where: { id: existingGrnLine.id },
              data: {
                receivedKg: Number((Number(existingGrnLine.receivedKg) + lRec).toFixed(3)),
                acceptedKg: Number((Number(existingGrnLine.acceptedKg) + lAcc).toFixed(3)),
                rejectedKg: Number((Number(existingGrnLine.rejectedKg) + lRej).toFixed(3)),
                receivedPieces: Number(existingGrnLine.receivedPieces ?? 0) + lRecPcs,
                acceptedPieces: Number(existingGrnLine.acceptedPieces ?? 0) + lAccPcs,
                rejectedPieces: Number(existingGrnLine.rejectedPieces ?? 0) + lRejPcs,
                lineValueKes: Number((Number(existingGrnLine.lineValueKes) + lVal).toFixed(2)),
              },
            });
          } else {
            await tx.goodsReceivedNoteLine.create({
              data: {
                grnId: existingGrn.id,
                poItemId: targetItem.id,
                productId: targetItem.productId,
                orderedKg,
                receivedKg: lRec,
                acceptedKg: lAcc,
                rejectedKg: lRej,
                orderedPieces: Number((targetItem as { orderedPieces?: number }).orderedPieces ?? 0),
                receivedPieces: lRecPcs,
                acceptedPieces: lAccPcs,
                rejectedPieces: lRejPcs,
                unitCostPerKg: unitCost,
                lineValueKes: lVal,
                batchCode,
                stockBatchId: createdBatch.id,
              },
            });
          }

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
              grnId: existingGrn.id,
              quantityKg: lAcc,
              pieces: lAccPcs,
              unitCostPerKg: unitCost,
              notes: `${existingGrn.grnNumber} (Balance DN: ${cleanDn}) received ${lAcc} kg -> batch ${batchCode}`,
              createdById: actor.sub,
              createdByName: actor.name,
              receivedById: actor.sub,
              receivedByName: actor.name,
              receivedAt: new Date(),
            },
          });

          trancheRecKg += lRec;
          trancheAccKg += lAcc;
          trancheRejKg += lRej;
          trancheRecPcs += lRecPcs;
          trancheAccPcs += lAccPcs;
          trancheRejPcs += lRejPcs;
          trancheValueKes += lVal;
          trancheLinesLog.push({
            productId: targetItem.productId,
            acceptedKg: lAcc,
            acceptedPieces: lAccPcs,
            unitCostPerKg: unitCost,
            lineValueKes: lVal,
            batchCode,
          });
          if (lRej > 0 || lRejPcs > 0) {
            trancheRejectedLines.push({
              poItemId: targetItem.id,
              productId: targetItem.productId,
              returnedKg: lRej,
              returnedPieces: lRejPcs,
              unitCostPerKg: unitCost,
              itemConditionNote: `Rejected during balance receipt on ${existingGrn.grnNumber}`,
            });
          }
        }

        const now = new Date();
        priorHistory.push({
          trancheNumber: priorHistory.length + 1,
          receivedDate: effectiveDate.toISOString().slice(0, 10),
          deliveryNoteNumber: cleanDn,
          condition: input.condition.trim(),
          receivedKg: Number(trancheRecKg.toFixed(3)),
          acceptedKg: Number(trancheAccKg.toFixed(3)),
          rejectedKg: Number(trancheRejKg.toFixed(3)),
          pieces: trancheRecPcs,
          acceptedPieces: trancheAccPcs,
          valueKes: Number(trancheValueKes.toFixed(2)),
          receivedByName: actor.name,
          recordedAt: now.toISOString(),
          lines: trancheLinesLog,
        });

        await tx.supplier.update({
          where: { id: existingGrn.supplierId },
          data: {
            payableBalanceKes: Number(
              (Number(existingGrn.supplier.payableBalanceKes) + trancheValueKes).toFixed(2)
            ),
          },
        });

        const supItems = po.items.filter(
          (i) => ((i as { supplierId?: string | null }).supplierId ?? po.supplierId) === existingGrn.supplierId
        );
        const supplierComplete = supItems.every((i) => {
          const rKg = updatedItemMap.get(i.id) ?? Number(i.receivedKg ?? 0);
          return rKg >= Number(i.orderedKg) * 0.9;
        });
        const allPoComplete = po.items.every((i) => {
          const rKg = updatedItemMap.get(i.id) ?? Number(i.receivedKg ?? 0);
          return rKg >= Number(i.orderedKg) * 0.9;
        });

        const nextPoWf = allPoComplete
          ? LpoWorkflowStatus.GOODS_RECEIVED
          : LpoWorkflowStatus.PARTIALLY_RECEIVED;
        await tx.purchaseOrder.update({
          where: { id: po.id },
          data: {
            workflowStatus: nextPoWf,
            status: toLegacyPoStatus(nextPoWf),
            docStatus: toLegacyPoDocStatus(nextPoWf),
          },
        });

        const updatedGrn = await tx.goodsReceivedNote.update({
          where: { id: existingGrn.id },
          data: {
            totalWeightKg: Number((Number(existingGrn.totalWeightKg) + trancheRecKg).toFixed(3)),
            acceptedKg: Number((Number(existingGrn.acceptedKg) + trancheAccKg).toFixed(3)),
            rejectedKg: Number((Number(existingGrn.rejectedKg) + trancheRejKg).toFixed(3)),
            totalPieces: Number(existingGrn.totalPieces ?? 0) + trancheRecPcs,
            acceptedPieces: Number(existingGrn.acceptedPieces ?? 0) + trancheAccPcs,
            rejectedPieces: Number(existingGrn.rejectedPieces ?? 0) + trancheRejPcs,
            totalValueKes: Number((Number(existingGrn.totalValueKes) + trancheValueKes).toFixed(2)),
            isPartialReceive: Boolean(input.isPartialDelivery) || !supplierComplete,
            deliveryNoteNumber: `${existingGrn.deliveryNoteNumber}, ${cleanDn}`.slice(0, 120),
            deliveryHistory: priorHistory as Prisma.InputJsonValue,
          },
          include: { lines: true },
        });

        if (trancheValueKes > 0) {
          await tx.financialLedgerEntry.create({
            data: {
              entryType: LedgerEntryType.SUPPLIER_GRN,
              referenceCode: existingGrn.grnNumber,
              amountKes: trancheValueKes,
              supplierId: existingGrn.supplierId,
              branchId: po.destinationBranchId,
              note: `Balance received on ${existingGrn.grnNumber} (DN: ${cleanDn}, +${trancheAccKg.toFixed(1)} kg)`,
            },
          });

          await postDoubleEntry(tx, {
            entryDate: effectiveDate,
            sourceType: 'GRN_PARTIAL',
            sourceId: `${existingGrn.id}#${priorHistory.length}`,
            referenceCode: `${existingGrn.grnNumber}-${priorHistory.length}`,
            description: `Balance delivery under ${existingGrn.grnNumber} (${existingGrn.supplier.name})`,
            supplierId: existingGrn.supplierId,
            poId: po.id,
            grnId: existingGrn.id,
            branchId: targetRoom.isStoreHub ? targetRoom.branchId : po.destinationBranchId,
            createdById: actor.sub,
            createdByName: actor.name,
            lines: [
              { accountCode: GL_CODES.INVENTORY, debitKes: trancheValueKes },
              { accountCode: GL_CODES.ACCOUNTS_PAYABLE, creditKes: trancheValueKes },
            ],
          });
        }

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'purchases',
          action: 'GRN_BALANCE_RECEIVED',
          summary: `Store (${actor.name}) received balance under ${existingGrn.grnNumber} (+${trancheAccKg.toFixed(1)} kg, +KSh ${Math.round(trancheValueKes).toLocaleString()}, DN: ${cleanDn}).`,
          oldValue: `Prev KSh ${Number(existingGrn.totalValueKes).toLocaleString()}`,
          newValue: `Total KSh ${Number(updatedGrn.totalValueKes).toLocaleString()}`,
        });

        const linkedReturnNote =
          trancheRejectedLines.length > 0
            ? await createSupplierReturnNoteTx(tx, {
                po: { id: po.id, poNumber: po.poNumber, destinationBranchId: po.destinationBranchId },
                supplier: { id: existingGrn.supplier.id, name: existingGrn.supplier.name },
                grnId: existingGrn.id,
                deliveryNoteNumber: cleanDn,
                returnDate: effectiveDate,
                tempAtInspectionC: input.tempAtIntakeC,
                inspectionReason: input.rejectionReason ?? SupplierReturnReason.SPOILT_BAD,
                conditionNotes:
                  input.conditionNotes?.trim() ||
                  `Balance delivery spoilt/rejected items under ${existingGrn.grnNumber}`,
                actor,
                lines: trancheRejectedLines,
              })
            : null;

        return { grn: updatedGrn, supplierReturn: linkedReturnNote, workflowStatus: nextPoWf };
      });

      res.json(outcome);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * Store Manager Arrival Inspection Return:
 * Allows Store Manager (Role.STORE + canReturnSupplierOnArrival) to inspect arriving goods
 * on an approved/sent LPO and return spoilt or bad goods directly back to the supplier.
 * Zero stock increase and zero supplier payable balance increase occur for returned goods.
 */
purchasesRouter.get(
  '/supplier-returns',
  requireRoles(Role.ADMIN, Role.OPS, Role.FINANCE, Role.PROCUREMENT, Role.STORE),
  async (_req, res, next) => {
    try {
      const srRepo = (
        prisma as unknown as {
          supplierReturn?: { findMany?: (args: Record<string, unknown>) => Promise<unknown[]> };
        }
      ).supplierReturn;
      const supplierReturns =
        typeof srRepo?.findMany === 'function'
          ? await srRepo.findMany({
              orderBy: { returnedAt: 'desc' },
              include: {
                supplier: { select: { id: true, code: true, name: true } },
                po: { select: { id: true, poNumber: true } },
                grn: { select: { id: true, grnNumber: true } },
                lines: {
                  include: { product: { select: { id: true, sku: true, name: true, unit: true } } },
                },
              },
            })
          : [];
      res.json({ supplierReturns });
    } catch (err) {
      next(err);
    }
  }
);

purchasesRouter.post(
  '/supplier-returns',
  requireRoles(Role.STORE),
  validateBody(returnSupplierGoodsSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      if (!hasCapability(actor.role, 'canReturnSupplierOnArrival')) {
        throw new AppError(
          403,
          'FORBIDDEN',
          'Only the Store Manager has rights to return spoilt or bad goods on arrival.'
        );
      }
      const input = req.body as z.infer<typeof returnSupplierGoodsSchema>;
      const effectiveDate = input.returnDate ? new Date(input.returnDate) : new Date();
      if (Number.isNaN(effectiveDate.getTime())) {
        throw new AppError(400, 'INVALID_DATE', 'Enter a valid inspection/return date.');
      }

      const outcome = await prisma.$transaction(async (tx) => {
        await assertPeriodOpen(tx, effectiveDate, 'return spoilt goods to supplier on arrival');
        await lockRowForUpdate(tx, 'PurchaseOrder', input.poId);
        const po = await tx.purchaseOrder.findUniqueOrThrow({
          where: { id: input.poId },
          include: { items: true, supplier: true },
        });
        assertCanRecordGrn(po);

        const preparedLines: Array<{
          poItemId: string | null;
          productId: string;
          returnedKg: number;
          returnedPieces: number;
          unitCostPerKg: number;
          itemConditionNote: string | null;
        }> = [];
        const lineSupplierIds = new Set<string>();
        const usedItemIds = new Set<string>();

        for (const ln of input.items) {
          const targetItem = ln.poItemId
            ? po.items.find((i) => i.id === ln.poItemId)
            : po.items.find(
                (i) =>
                  i.productId === ln.productId &&
                  (!input.supplierId ||
                    ((i as { supplierId?: string | null }).supplierId ?? po.supplierId) ===
                      input.supplierId) &&
                  !usedItemIds.has(i.id)
              ) ?? po.items.find((i) => i.productId === ln.productId);

          if (!targetItem) {
            throw new AppError(
              404,
              'PO_ITEM_NOT_FOUND',
              'Returned item was not found on this Purchase Order.'
            );
          }
          if (usedItemIds.has(targetItem.id)) {
            throw new AppError(
              400,
              'DUPLICATE_RETURN_LINE',
              'Each LPO item can only appear once per Supplier Return Note.'
            );
          }
          usedItemIds.add(targetItem.id);

          const itemSupId =
            (targetItem as { supplierId?: string | null }).supplierId ?? po.supplierId;
          lineSupplierIds.add(itemSupId);

          const retKg = Number(ln.returnedKg.toFixed(3));
          const retPcs = Math.max(0, Math.round(ln.returnedPieces ?? 0));
          const orderedKg = Number(targetItem.orderedKg);
          if (retKg > orderedKg * 1.2 + 0.01) {
            throw new AppError(
              422,
              'RETURN_EXCEEDS_ORDERED',
              `Returned weight (${retKg} kg) cannot exceed ordered quantity (${orderedKg} kg) by more than 20%.`
            );
          }
          const unitCost = Number(
            ln.unitCostPerKg !== undefined ? ln.unitCostPerKg : Number(targetItem.unitCostPerKg)
          );
          preparedLines.push({
            poItemId: targetItem.id,
            productId: targetItem.productId,
            returnedKg: retKg,
            returnedPieces: retPcs,
            unitCostPerKg: unitCost,
            itemConditionNote: ln.itemConditionNote?.trim() || null,
          });
        }

        if (lineSupplierIds.size > 1) {
          throw new AppError(
            400,
            'MULTIPLE_SUPPLIERS_IN_ONE_RETURN',
            'Record one Return Note per supplier so each supplier signs only their own rejected load.'
          );
        }

        const returnSupplierId = input.supplierId ?? (Array.from(lineSupplierIds)[0] || po.supplierId);
        const returnSupplier =
          returnSupplierId === po.supplierId
            ? po.supplier
            : await tx.supplier.findUniqueOrThrow({ where: { id: returnSupplierId } });

        const created = await createSupplierReturnNoteTx(tx, {
          po: { id: po.id, poNumber: po.poNumber, destinationBranchId: po.destinationBranchId },
          supplier: { id: returnSupplier.id, name: returnSupplier.name },
          grnId: input.grnId ?? null,
          deliveryNoteNumber: input.deliveryNoteNumber.trim(),
          returnDate: effectiveDate,
          tempAtInspectionC: input.tempAtInspectionC,
          inspectionReason: input.inspectionReason,
          conditionNotes: input.conditionNotes.trim(),
          actor,
          lines: preparedLines,
        });

        return { supplierReturn: created };
      });

      res.status(201).json(outcome);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * Store edits non-stock details ONLY when GRN is RECORDED or RETURNED_TO_STORE.
 * Never alters accepted quantities or stock once posted.
 */
purchasesRouter.patch(
  '/grns/:id',
  requireRoles(Role.STORE),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;
      const bodyObj = (req.body ?? {}) as Record<string, unknown>;
      if (
        'acceptedKg' in bodyObj ||
        'rejectedKg' in bodyObj ||
        'receivedWeightKg' in bodyObj ||
        'totalWeightKg' in bodyObj ||
        'coldRoomId' in bodyObj
      ) {
        throw new AppError(
          409,
          'STOCK_ALREADY_POSTED',
          'Stock quantity on a saved GRN can only be posted once and cannot be edited afterwards.'
        );
      }
      const input = grnEditSchema.parse(req.body);
      const updated = await prisma.$transaction(async (tx) => {
        await lockRowForUpdate(tx, 'GoodsReceivedNote', id);
        const existing = await tx.goodsReceivedNote.findUniqueOrThrow({ where: { id } });
        const status = existing.grnStatus ?? GrnWorkflowStatus.RECORDED;
        if (status !== GrnWorkflowStatus.RECORDED && status !== GrnWorkflowStatus.RETURNED_TO_STORE) {
          throw new AppError(
            409,
            'GRN_LOCKED',
            `GRN ${existing.grnNumber} cannot be edited after being sent/approved (${status}).`
          );
        }
        const saved = await tx.goodsReceivedNote.update({
          where: { id },
          data: {
            ...(input.receivedDate ? { receivedDate: new Date(input.receivedDate) } : {}),
            ...(input.deliveryNoteNumber !== undefined
              ? { deliveryNoteNumber: input.deliveryNoteNumber.trim() }
              : {}),
            ...(input.condition !== undefined ? { condition: input.condition.trim() } : {}),
            ...(input.conditionNotes !== undefined ? { conditionNotes: input.conditionNotes } : {}),
          },
        });
        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'purchases',
          action: 'GRN_DETAILS_UPDATED',
          summary: `${actor.name} updated delivery note/condition details on GRN ${existing.grnNumber}.`,
          oldValue: `${existing.deliveryNoteNumber} · ${existing.condition}`,
          newValue: `${saved.deliveryNoteNumber} · ${saved.condition}`,
        });
        return saved;
      });
      res.json({ grn: updated });
    } catch (err) {
      next(err);
    }
  }
);

purchasesRouter.post(
  '/grns/:id/print',
  requireRoles(Role.STORE, Role.PROCUREMENT, Role.FINANCE, Role.OPS, Role.ADMIN),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;
      const outcome = await prisma.$transaction(async (tx) => {
        await lockRowForUpdate(tx, 'GoodsReceivedNote', id);
        const existing = await tx.goodsReceivedNote.findUniqueOrThrow({ where: { id } });
        const now = new Date();
        const saved = await tx.goodsReceivedNote.update({
          where: { id },
          data: {
            printCount: { increment: 1 },
            lastPrintedAt: now,
            lastPrintedByName: actor.name,
          },
        });
        const isCopy = (saved.printCount ?? 1) > 1;
        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'purchases',
          action: isCopy ? 'GRN_REPRINTED_COPY' : 'GRN_PRINTED',
          summary: `${actor.name} printed GRN ${existing.grnNumber}${isCopy ? ` (COPY #${saved.printCount})` : ' (Original)'}.`,
          oldValue: `Prints: ${existing.printCount ?? 0}`,
          newValue: `Prints: ${saved.printCount}`,
        });
        return { grn: saved, isCopy, printCount: saved.printCount };
      });
      res.json(outcome);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * Resolve an invoice mismatch on a GRN once corrected invoice matches accepted GRN value.
 */
purchasesRouter.post(
  '/grns/:id/resolve-mismatch',
  requireRoles(Role.PROCUREMENT, Role.FINANCE, Role.ADMIN),
  validateBody(resolveGrnMismatchSchema),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;
      const input = req.body as z.infer<typeof resolveGrnMismatchSchema>;

      const outcome = await prisma.$transaction(async (tx) => {
        await lockRowForUpdate(tx, 'GoodsReceivedNote', id);
        const existing = await tx.goodsReceivedNote.findUniqueOrThrow({
          where: { id },
          include: { po: true, supplier: true },
        });
        const grnVal = Number(Number(existing.totalValueKes ?? 0).toFixed(2));
        const correctedAmt = Number(input.invoiceAmountKes.toFixed(2));
        if (Math.abs(correctedAmt - grnVal) > 0.01) {
          throw new AppError(
            422,
            'INVOICE_STILL_MISMATCHED',
            `Corrected invoice amount (KSh ${correctedAmt.toLocaleString()}) must match GRN accepted value (KSh ${grnVal.toLocaleString()}) to clear the block.`
          );
        }

        const now = new Date();
        const invRef =
          input.supplierInvoiceRef?.trim() || existing.linkedSupplierInvoiceRef || `INV-${existing.grnNumber}`;
        const invDate = input.invoiceDate ? new Date(input.invoiceDate) : existing.receivedDate;

        const saved = await tx.goodsReceivedNote.update({
          where: { id },
          data: {
            invoiceMismatchFlag: false,
            invoiceMismatchReason: null,
            linkedSupplierInvoiceRef: invRef,
            linkedSupplierInvoiceDate: invDate,
            linkedSupplierInvoiceKes: correctedAmt,
            procurementApprovalNote: `Mismatch resolved (${actor.name}): ${input.resolutionNote.trim()}`,
            ...(input.approveNow ? { grnStatus: GrnWorkflowStatus.PROCUREMENT_APPROVED } : {}),
            procurementCheckedById: actor.sub,
            procurementCheckedByName: actor.name,
            procurementCheckedAt: now,
          },
        });

        await createRoleNotification(tx, {
          targetRole: Role.FINANCE,
          severity: 'SUCCESS',
          category: 'FINANCE',
          actorId: actor.sub,
          actorName: actor.name,
          actionLabel: 'Create Payment Voucher',
          title: `Mismatch Resolved on ${existing.grnNumber} — Payment Unblocked`,
          message: `${actor.name} resolved the supplier invoice mismatch on ${existing.grnNumber} (Matched KSh ${grnVal.toLocaleString()}, Ref: ${invRef}). Finance can now issue a Payment Voucher.`,
          module: 'purchases',
          referenceType: 'grn',
          referenceId: existing.id,
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'purchases',
          action: 'GRN_INVOICE_MISMATCH_RESOLVED',
          summary: `${actor.name} resolved invoice mismatch on ${existing.grnNumber} (Ref: ${invRef}, KSh ${correctedAmt.toLocaleString()}): ${input.resolutionNote.trim()}.`,
          oldValue: 'MISMATCH_BLOCKED',
          newValue: `MATCHED (${saved.grnStatus})`,
        });

        return { grn: saved };
      });

      res.json(outcome);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * PART 4 STEP 4: Store Manager sends GRN to Procurement.
 */
purchasesRouter.post(
  '/grns/:id/send-to-procurement',
  requireRoles(Role.STORE),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;
      const saved = await prisma.$transaction(async (tx) => {
        await lockRowForUpdate(tx, 'GoodsReceivedNote', id);
        const existing = await tx.goodsReceivedNote.findUniqueOrThrow({
          where: { id },
          include: { po: true, supplier: true },
        });
        assertCanSendGrnToProcurement(existing);
        const now = new Date();
        const updated = await tx.goodsReceivedNote.update({
          where: { id },
          data: {
            grnStatus: GrnWorkflowStatus.SENT_TO_PROCUREMENT,
            sentToProcurementAt: now,
            sentToProcurementById: actor.sub,
            sentToProcurementByName: actor.name,
            procurementReturnReason: null,
          },
        });

        await createRoleNotification(tx, {
          targetRole: Role.PROCUREMENT,
          severity: 'ACTION_REQUIRED',
          category: 'PURCHASING',
          actorId: actor.sub,
          actorName: actor.name,
          actionLabel: 'Check LPO, GRN & Invoice',
          title: `Step 5: Check GRN ${existing.grnNumber} (${existing.po.poNumber})`,
          message: `${actor.name} (Store) sent ${existing.grnNumber} (${Number(existing.acceptedKg || existing.totalWeightKg)} kg accepted, DN #${existing.deliveryNoteNumber}) for ${existing.supplier.name}. Check LPO, GRN & supplier invoice, then approve or return.`,
          module: 'purchases',
          referenceType: 'grn',
          referenceId: existing.id,
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'purchases',
          action: 'GRN_SENT_TO_PROCUREMENT',
          summary: `Store (${actor.name}) sent GRN ${existing.grnNumber} (${existing.po.poNumber}) to Procurement for 3-way check.`,
          oldValue: existing.grnStatus ?? 'RECORDED',
          newValue: GrnWorkflowStatus.SENT_TO_PROCUREMENT,
        });

        return updated;
      });
      res.json({ grn: saved });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * PART 4 STEP 5: Procurement checks LPO, GRN & Invoice -> Approves or Returns to Store with reason.
 */
purchasesRouter.post(
  '/grns/:id/procurement-decision',
  requireRoles(Role.PROCUREMENT),
  validateBody(grnProcurementDecisionSchema),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;
      const input = req.body as z.infer<typeof grnProcurementDecisionSchema>;

      if (input.decision === 'RETURNED' && (!input.reason || input.reason.trim().length < 3)) {
        throw new AppError(
          400,
          'REJECTION_REASON_REQUIRED',
          'Reason: Please write a clear reason (at least 3 characters) so Store knows what to fix on this GRN.'
        );
      }

      const outcome = await prisma.$transaction(async (tx) => {
        await lockRowForUpdate(tx, 'GoodsReceivedNote', id);
        const existing = await tx.goodsReceivedNote.findUniqueOrThrow({
          where: { id },
          include: { po: true, supplier: true },
        });
        assertCanProcurementCheckGrn(existing);

        const now = new Date();
        if (input.decision === 'FLAG_MISMATCH') {
          const acceptedValueKes = Number(Number(existing.totalValueKes ?? 0).toFixed(2));
          const invAmt = Number((input.invoiceAmountKes ?? 0).toFixed(2));
          const mismatchText =
            input.mismatchReason?.trim() ||
            input.reason?.trim() ||
            `Supplier invoice (KSh ${invAmt.toLocaleString()}) differs from GRN accepted value (KSh ${acceptedValueKes.toLocaleString()}).`;

          const flagged = await tx.goodsReceivedNote.update({
            where: { id },
            data: {
              invoiceMismatchFlag: true,
              invoiceMismatchReason: mismatchText,
              linkedSupplierInvoiceRef: input.supplierInvoiceRef?.trim() || existing.linkedSupplierInvoiceRef,
              linkedSupplierInvoiceDate: input.invoiceDate
                ? new Date(input.invoiceDate)
                : existing.linkedSupplierInvoiceDate,
              linkedSupplierInvoiceKes: invAmt > 0 ? invAmt : existing.linkedSupplierInvoiceKes,
              procurementCheckedById: actor.sub,
              procurementCheckedByName: actor.name,
              procurementCheckedAt: now,
            },
          });

          await createRoleNotification(tx, {
            targetRole: Role.FINANCE,
            severity: 'WARNING',
            category: 'FINANCE',
            actorId: actor.sub,
            actorName: actor.name,
            actionLabel: 'Mismatch Blocked',
            title: `Invoice Mismatch Flagged on ${existing.grnNumber} (Payment Blocked)`,
            message: `${actor.name} (Procurement) flagged a discrepancy on ${existing.grnNumber} (${existing.supplier.name}): ${mismatchText}. Payment is blocked until resolved.`,
            module: 'purchases',
            referenceType: 'grn',
            referenceId: existing.id,
          });

          await writeAuditLog(tx, {
            actorId: actor.sub,
            actorRole: actor.role,
            actorName: actor.name,
            module: 'purchases',
            action: 'GRN_INVOICE_MISMATCH_FLAGGED',
            summary: `Procurement (${actor.name}) flagged invoice mismatch on ${existing.grnNumber}: ${mismatchText}. Payment blocked.`,
            oldValue: `GRN KSh ${acceptedValueKes.toLocaleString()}`,
            newValue: `MISMATCH_BLOCKED (Invoice KSh ${invAmt.toLocaleString()})`,
          });

          return { grn: flagged, linkedInvoice: null };
        }

        if (input.decision === 'RETURNED') {
          const cleanReason = input.reason!.trim();
          const saved = await tx.goodsReceivedNote.update({
            where: { id },
            data: {
              grnStatus: GrnWorkflowStatus.RETURNED_TO_STORE,
              procurementCheckedById: actor.sub,
              procurementCheckedByName: actor.name,
              procurementCheckedAt: now,
              procurementReturnReason: cleanReason,
            },
          });

          await createRoleNotification(tx, {
            targetRole: Role.STORE,
            severity: 'WARNING',
            category: 'PURCHASING',
            actorId: actor.sub,
            actorName: actor.name,
            actionLabel: 'Fix & Resend GRN',
            title: `GRN ${existing.grnNumber} Returned by Procurement`,
            message: `${actor.name} (Procurement) returned ${existing.grnNumber}: "${cleanReason}". Review and send to Procurement again.`,
            module: 'stock',
            referenceType: 'grn',
            referenceId: existing.id,
          });

          await writeAuditLog(tx, {
            actorId: actor.sub,
            actorRole: actor.role,
            actorName: actor.name,
            module: 'purchases',
            action: 'GRN_RETURNED_TO_STORE',
            summary: `Procurement (${actor.name}) returned GRN ${existing.grnNumber} to Store: "${cleanReason}".`,
            oldValue: GrnWorkflowStatus.SENT_TO_PROCUREMENT,
            newValue: GrnWorkflowStatus.RETURNED_TO_STORE,
          });

          return { grn: saved, linkedInvoice: null };
        }

        // APPROVED: Ensure Supplier Invoice is linked or created during 3-way match
        let linkedInvoice: {
          id: string;
          voucherNumber: string;
          supplierInvoiceRef: string;
          invoiceDate: Date;
          amountKes: unknown;
        } | null = null;

        if (input.supplierInvoiceId && typeof tx.supplierInvoice?.findUnique === 'function') {
          const found = await tx.supplierInvoice.findUnique({ where: { id: input.supplierInvoiceId } });
          if (!found || found.poId !== existing.poId) {
            throw new AppError(400, 'INVOICE_PO_MISMATCH', 'Selected supplier invoice does not belong to this LPO.');
          }
          const acceptedValueKes = Number(Number(existing.totalValueKes ?? 0).toFixed(2));
          if (Number(found.amountKes) > acceptedValueKes + 0.01) {
            throw new AppError(
              422,
              'INVOICE_EXCEEDS_ACCEPTED_GRN',
              `Selected invoice ${found.supplierInvoiceRef} (KSh ${Number(found.amountKes).toLocaleString()}) exceeds accepted GRN goods value (KSh ${acceptedValueKes.toLocaleString()}) on ${existing.grnNumber}.`
            );
          }
          linkedInvoice = found;
        } else {
          if (!input.supplierInvoiceRef || input.supplierInvoiceRef.trim().length < 2) {
            throw new AppError(
              400,
              'VALIDATION_ERROR',
              'Request validation failed — Fix Supplier Invoice Number: enter invoice number to complete 3-way check.'
            );
          }
          const invDateVal = input.invoiceDate ? new Date(input.invoiceDate) : existing.receivedDate;
          const acceptedValueKes = Number(Number(existing.totalValueKes ?? 0).toFixed(2));
          const invAmt = Number((input.invoiceAmountKes ?? acceptedValueKes).toFixed(2));
          if (invAmt > acceptedValueKes + 0.01) {
            throw new AppError(
              422,
              'INVOICE_EXCEEDS_ACCEPTED_GRN',
              `Fix Invoice Amount (KES): KSh ${invAmt.toLocaleString()} exceeds accepted GRN goods value (KSh ${acceptedValueKes.toLocaleString()}) on ${existing.grnNumber}. Rejected or undelivered goods cannot be billed.`
            );
          }
          if (invAmt < acceptedValueKes - 0.01) {
            throw new AppError(
              422,
              'INVOICE_BELOW_ACCEPTED_GRN',
              `Fix Invoice Amount (KES): Supplier invoice KSh ${invAmt.toLocaleString()} differs from GRN total KSh ${acceptedValueKes.toLocaleString()} on ${existing.grnNumber}. Use "Flag Mismatch" if the supplier's bill does not match.`
            );
          }
          if (typeof tx.supplierInvoice?.findFirst === 'function') {
            linkedInvoice = await tx.supplierInvoice.findFirst({
              where: {
                poId: existing.poId,
                supplierInvoiceRef: input.supplierInvoiceRef.trim(),
              },
            });
          }
          if (!linkedInvoice && typeof tx.supplierInvoice?.create === 'function') {
            const voucherNum = await nextSupplierInvoiceVoucher(tx);
            linkedInvoice = await tx.supplierInvoice.create({
              data: {
                voucherNumber: voucherNum,
                supplierInvoiceRef: input.supplierInvoiceRef.trim(),
                poId: existing.poId,
                supplierId: existing.supplierId,
                amountKes: invAmt,
                invoiceDate: invDateVal,
                workflowStatus: InvoiceWorkflowStatus.APPROVED_FOR_PAYMENT,
                status: toLegacyInvoiceStatus(InvoiceWorkflowStatus.APPROVED_FOR_PAYMENT),
                notes: input.comment?.trim() || `Verified with GRN ${existing.grnNumber} (${existing.deliveryNoteNumber})`,
                uploadedById: actor.sub,
                uploadedByName: actor.name,
                submittedAt: now,
                reviewedById: actor.sub,
                reviewedByName: actor.name,
                reviewedAt: now,
              },
            });
          }
        }

        const invRefFinal = linkedInvoice?.supplierInvoiceRef ?? input.supplierInvoiceRef!.trim();
        const invDateFinal = linkedInvoice?.invoiceDate ?? (input.invoiceDate ? new Date(input.invoiceDate) : now);
        const invAmtFinal = linkedInvoice ? Number(linkedInvoice.amountKes) : Number(input.invoiceAmountKes ?? existing.totalValueKes);

        const saved = await tx.goodsReceivedNote.update({
          where: { id },
          data: {
            grnStatus: GrnWorkflowStatus.PROCUREMENT_APPROVED,
            invoiceMismatchFlag: false,
            invoiceMismatchReason: null,
            procurementCheckedById: actor.sub,
            procurementCheckedByName: actor.name,
            procurementCheckedAt: now,
            procurementReturnReason: null,
            procurementApprovalNote: input.comment?.trim() || null,
            linkedSupplierInvoiceRef: invRefFinal,
            linkedSupplierInvoiceDate: invDateFinal,
            linkedSupplierInvoiceKes: invAmtFinal,
          },
        });

        await createRoleNotification(tx, {
          targetRole: Role.FINANCE,
          severity: 'ACTION_REQUIRED',
          category: 'FINANCE',
          actorId: actor.sub,
          actorName: actor.name,
          actionLabel: 'Create Payment Voucher',
          title: `Step 6: Create Payment Voucher for ${existing.grnNumber}`,
          message: `Procurement (${actor.name}) checked LPO ${existing.po.poNumber}, GRN ${existing.grnNumber} (${Number(existing.acceptedKg || existing.totalWeightKg)} kg accepted, KSh ${Number(existing.totalValueKes).toLocaleString()}), and Invoice ${invRefFinal}. Create a Payment Voucher for accepted goods and send to Admin.`,
          module: 'purchases',
          referenceType: 'grn',
          referenceId: existing.id,
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'purchases',
          action: 'GRN_PROCUREMENT_APPROVED',
          summary: `Procurement (${actor.name}) verified LPO ${existing.po.poNumber}, GRN ${existing.grnNumber}, and Invoice ${invRefFinal} (Accepted value KSh ${Number(existing.totalValueKes).toLocaleString()}). Sent to Finance for Payment Voucher.`,
          oldValue: GrnWorkflowStatus.SENT_TO_PROCUREMENT,
          newValue: GrnWorkflowStatus.PROCUREMENT_APPROVED,
        });

        return { grn: saved, linkedInvoice };
      });

      res.json(outcome);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * PART 4 STEP 6: Finance creates Payment Voucher strictly for accepted goods -> sends to Admin.
 */
purchasesRouter.post(
  '/vouchers',
  requireRoles(Role.FINANCE),
  validateBody(createVoucherSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const input = req.body as z.infer<typeof createVoucherSchema>;
      const vDate = input.voucherDate ? new Date(input.voucherDate) : new Date();
      if (Number.isNaN(vDate.getTime())) {
        throw new AppError(400, 'INVALID_DATE', 'Enter a valid voucher date.');
      }

      const voucher = await prisma.$transaction(async (tx) => {
        await assertPeriodOpen(tx, vDate, 'create supplier payment voucher');
        await lockRowForUpdate(tx, 'GoodsReceivedNote', input.grnId);
        const grn = await tx.goodsReceivedNote.findUniqueOrThrow({
          where: { id: input.grnId },
          include: { po: { include: { items: true } }, supplier: true },
        });
        assertCanCreateVoucherFromGrn(grn);

        const acceptedGoodsKes = Number(Number(grn.totalValueKes ?? 0).toFixed(2));
        if (acceptedGoodsKes <= 0) {
          throw new AppError(409, 'ZERO_ACCEPTED_GOODS', `GRN ${grn.grnNumber} has zero accepted goods value.`);
        }

        const existingVouchers = await tx.paymentVoucher.findMany({
          where: { grnId: grn.id },
        });
        const openVoucher = existingVouchers.find(
          (v) =>
            v.status === PaymentVoucherStatus.PENDING_ADMIN_APPROVAL ||
            v.status === PaymentVoucherStatus.ADMIN_APPROVED
        );
        if (openVoucher) {
          throw new AppError(
            409,
            'ACTIVE_VOUCHER_EXISTS',
            `GRN ${grn.grnNumber} already has active Payment Voucher ${openVoucher.voucherNumber} (${openVoucher.status}). Finish or let Admin decide it first.`
          );
        }

        const alreadyPaidOnGrn = existingVouchers
          .filter((v) => v.status === PaymentVoucherStatus.PAID)
          .reduce((s, v) => s + Number(v.paidAmountKes ?? v.amountKes ?? 0), 0);
        const remainingAcceptedKes = Number(Math.max(0, acceptedGoodsKes - alreadyPaidOnGrn).toFixed(2));
        const requestedKes = Number(input.amountKes.toFixed(2));
        if (requestedKes > remainingAcceptedKes + 0.01) {
          throw new AppError(
            422,
            'EXCEEDS_ACCEPTED_GOODS',
            `Voucher amount KSh ${requestedKes.toLocaleString()} exceeds remaining accepted goods value (KSh ${remainingAcceptedKes.toLocaleString()}) on GRN ${grn.grnNumber}. Rejected or undelivered goods cannot be paid.`
          );
        }

        let resolvedInvoiceId: string | null = input.supplierInvoiceId ?? null;
        if (!resolvedInvoiceId && typeof tx.supplierInvoice?.findFirst === 'function') {
          const matchingInv = await tx.supplierInvoice.findFirst({
            where: {
              poId: grn.poId,
              ...(grn.linkedSupplierInvoiceRef
                ? { supplierInvoiceRef: grn.linkedSupplierInvoiceRef }
                : {}),
              workflowStatus: { not: InvoiceWorkflowStatus.REJECTED },
            },
          });
          resolvedInvoiceId = matchingInv?.id ?? null;
        }

        const voucherNumber = await nextPaymentVoucherNumber(tx);
        const amountInWords = formatKesAmountInWords(requestedKes);

        const created = await tx.paymentVoucher.create({
          data: {
            voucherNumber,
            status: PaymentVoucherStatus.PENDING_ADMIN_APPROVAL,
            voucherDate: vDate,
            amountKes: requestedKes,
            acceptedGoodsKes,
            amountInWords,
            paymentMethod: input.paymentMethod,
            notes: input.notes ?? null,
            preparedById: actor.sub,
            preparedByName: actor.name,
            preparedAt: new Date(),
            poId: grn.poId,
            grnId: grn.id,
            supplierId: grn.supplierId,
            supplierInvoiceId: resolvedInvoiceId,
          },
        });

        await createRoleNotification(tx, {
          targetRole: Role.ADMIN,
          severity: 'ACTION_REQUIRED',
          category: 'FINANCE',
          actorId: actor.sub,
          actorName: actor.name,
          actionLabel: 'Approve Payment Voucher',
          title: `Step 7: Approve Payment Voucher ${voucherNumber}`,
          message: `Finance (${actor.name}) created Payment Voucher ${voucherNumber} for ${grn.supplier.name} (${grn.grnNumber} · ${grn.po.poNumber}) for KSh ${requestedKes.toLocaleString()}. Approve or reject with a reason.`,
          module: 'approvals',
          referenceType: 'payment_voucher',
          referenceId: created.id,
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'purchases',
          action: 'PAYMENT_VOUCHER_CREATED',
          summary: `Finance (${actor.name}) created Payment Voucher ${voucherNumber} (${grn.supplier.name}, LPO ${grn.po.poNumber}, GRN ${grn.grnNumber}) for KSh ${requestedKes.toLocaleString()} (${amountInWords}).`,
          oldValue: grn.grnStatus ?? 'PROCUREMENT_APPROVED',
          newValue: `${voucherNumber} · PENDING_ADMIN_APPROVAL`,
        });

        return created;
      });

      res.status(201).json({ voucher });
    } catch (err) {
      next(err);
    }
  }
);

purchasesRouter.patch('/vouchers/:id', (_req, _res, next) => {
  next(
    new AppError(
      409,
      'VOUCHER_IMMUTABLE',
      'Approved or submitted payment vouchers cannot be edited. If Admin rejects a voucher, create a new corrected voucher.'
    )
  );
});

purchasesRouter.put('/vouchers/:id', (_req, _res, next) => {
  next(
    new AppError(
      409,
      'VOUCHER_IMMUTABLE',
      'Approved or submitted payment vouchers cannot be edited.'
    )
  );
});

purchasesRouter.delete('/vouchers/:id', (_req, _res, next) => {
  next(
    new AppError(
      409,
      'VOUCHER_IMMUTABLE',
      'Payment vouchers cannot be deleted to preserve the immutable accounting audit trail.'
    )
  );
});

/**
 * PART 4 STEP 7: Admin approves or rejects Payment Voucher with reason.
 */
purchasesRouter.post(
  '/vouchers/:id/decision',
  requireRoles(Role.ADMIN),
  validateBody(voucherDecisionSchema),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;
      const { decision, reason } = req.body as z.infer<typeof voucherDecisionSchema>;

      if (decision === 'REJECTED' && (!reason || reason.trim().length < 3)) {
        throw new AppError(
          400,
          'REJECTION_REASON_REQUIRED',
          'Reason: Enter a clear rejection reason (at least 3 characters) so Finance knows why it was rejected.'
        );
      }

      const saved = await prisma.$transaction(async (tx) => {
        await lockRowForUpdate(tx, 'PaymentVoucher', id);
        const existing = await tx.paymentVoucher.findUniqueOrThrow({
          where: { id },
          include: { po: true, grn: true, supplier: true },
        });
        assertCanDecidePaymentVoucher(existing, actor.sub, actor.role);

        const now = new Date();
        const isApprove = decision === 'APPROVED';
        const cleanReason = isApprove ? null : reason!.trim();

        const updated = await tx.paymentVoucher.update({
          where: { id },
          data: isApprove
            ? {
                status: PaymentVoucherStatus.ADMIN_APPROVED,
                approvedById: actor.sub,
                approvedByName: actor.name,
                approvedAt: now,
              }
            : {
                status: PaymentVoucherStatus.REJECTED,
                rejectedById: actor.sub,
                rejectedByName: actor.name,
                rejectedAt: now,
                rejectionReason: cleanReason,
              },
        });

        await createRoleNotification(tx, {
          targetRole: Role.FINANCE,
          severity: isApprove ? 'SUCCESS' : 'WARNING',
          category: 'FINANCE',
          actorId: actor.sub,
          actorName: actor.name,
          actionLabel: isApprove ? 'Print & Pay Voucher' : 'Create Corrected Voucher',
          title: isApprove
            ? `Step 8: Payment Voucher ${existing.voucherNumber} Approved by Admin`
            : `Payment Voucher ${existing.voucherNumber} Rejected by Admin`,
          message: isApprove
            ? `Admin (${actor.name}) approved ${existing.voucherNumber} (KSh ${Number(existing.amountKes).toLocaleString()} for ${existing.supplier.name}). Next: print the A4 voucher, stamp it, pay outside the system, and record the reference.`
            : `Admin (${actor.name}) rejected ${existing.voucherNumber}: "${cleanReason}". Create a new corrected voucher for accepted goods.`,
          module: 'purchases',
          referenceType: 'payment_voucher',
          referenceId: existing.id,
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'purchases',
          action: isApprove ? 'PAYMENT_VOUCHER_APPROVED' : 'PAYMENT_VOUCHER_REJECTED',
          summary: `Admin (${actor.name}) ${isApprove ? 'approved' : 'rejected'} Payment Voucher ${existing.voucherNumber} (${existing.supplier.name}, KSh ${Number(existing.amountKes).toLocaleString()})${cleanReason ? `: "${cleanReason}"` : ''}.`,
          oldValue: PaymentVoucherStatus.PENDING_ADMIN_APPROVAL,
          newValue: updated.status,
        });

        return updated;
      });

      res.json({ voucher: saved });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * PART 4 STEP 8a: Print approved Payment Voucher -> tracks Original vs COPY reprints.
 */
purchasesRouter.post(
  '/vouchers/:id/print',
  requireRoles(Role.FINANCE, Role.ADMIN, Role.OPS, Role.PROCUREMENT),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;
      const outcome = await prisma.$transaction(async (tx) => {
        await lockRowForUpdate(tx, 'PaymentVoucher', id);
        const existing = await tx.paymentVoucher.findUniqueOrThrow({ where: { id } });
        assertCanPrintPaymentVoucher(existing);

        const now = new Date();
        const isFirst = (existing.printCount ?? 0) === 0;
        const updated = await tx.paymentVoucher.update({
          where: { id },
          data: {
            printCount: { increment: 1 },
            ...(isFirst ? { firstPrintedAt: now, firstPrintedByName: actor.name } : {}),
            lastPrintedAt: now,
            lastPrintedByName: actor.name,
          },
        });
        const isCopy = (updated.printCount ?? 1) > 1;

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'purchases',
          action: isCopy ? 'PAYMENT_VOUCHER_REPRINTED_COPY' : 'PAYMENT_VOUCHER_PRINTED',
          summary: `${actor.name} printed Payment Voucher ${existing.voucherNumber}${isCopy ? ` (COPY #${updated.printCount})` : ' (Original A4 Copy)'}.`,
          oldValue: `Prints: ${existing.printCount ?? 0}`,
          newValue: `Prints: ${updated.printCount}${isCopy ? ' (COPY)' : ''}`,
        });

        return { voucher: updated, isCopy, printCount: updated.printCount };
      });
      res.json(outcome);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * PART 4 STEP 8b: Finance records outside-system payment against an approved & printed voucher.
 */
purchasesRouter.post(
  '/vouchers/:id/pay',
  requireRoles(Role.FINANCE),
  validateBody(payVoucherSchema),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;
      const input = req.body as z.infer<typeof payVoucherSchema>;

      const parsedDate = new Date(input.paymentDate);
      if (Number.isNaN(parsedDate.getTime())) {
        throw new AppError(400, 'INVALID_PAYMENT_DATE', 'Enter a valid payment date.');
      }

      const outcome = await prisma.$transaction(async (tx) => {
        await assertPeriodOpen(tx, parsedDate, 'record supplier voucher payment');
        await lockRowForUpdate(tx, 'PaymentVoucher', id);
        const existing = await tx.paymentVoucher.findUniqueOrThrow({ where: { id } });
        assertCanPayPaymentVoucher(existing);

        if (typeof tx.goodsReceivedNote?.findUnique === 'function') {
          const linkedGrn = await tx.goodsReceivedNote.findUnique({ where: { id: existing.grnId } });
          if (linkedGrn) {
            const gFlag = (linkedGrn as { invoiceMismatchFlag?: boolean }).invoiceMismatchFlag;
            const gReason = (linkedGrn as { invoiceMismatchReason?: string | null }).invoiceMismatchReason;
            const gInvKes = (linkedGrn as { linkedSupplierInvoiceKes?: unknown }).linkedSupplierInvoiceKes;
            const gVal = Number(linkedGrn.totalValueKes ?? 0);
            if (gFlag || (gInvKes != null && Math.abs(Number(gInvKes) - gVal) > 0.01)) {
              throw new AppError(
                409,
                'INVOICE_MISMATCH_BLOCKED',
                `Payment blocked on ${linkedGrn.grnNumber}: supplier invoice differs from accepted GRN value (${gReason || 'mismatch unresolved'}).`
              );
            }
          }
        }

        await lockRowForUpdate(tx, 'PurchaseOrder', existing.poId);
        const po = await tx.purchaseOrder.findUniqueOrThrow({
          where: { id: existing.poId },
          include: {
            supplier: true,
            grns: { select: { id: true, totalValueKes: true } },
          },
        });
        const voucherSupplier =
          existing.supplierId === po.supplierId
            ? po.supplier
            : await tx.supplier.findUniqueOrThrow({ where: { id: existing.supplierId } });

        const voucherAmt = Number(existing.amountKes);
        const paidAmountKes = Number(input.amountKes.toFixed(2));
        if (paidAmountKes > voucherAmt + 0.01) {
          throw new AppError(
            422,
            'OVERPAYMENT_NOT_ALLOWED',
            `Recorded amount KSh ${paidAmountKes.toLocaleString()} cannot exceed approved voucher amount (KSh ${voucherAmt.toLocaleString()}).`
          );
        }

        const cleanRef = input.paymentReference.trim().toUpperCase();
        const now = new Date();

        const updatedVoucher = await tx.paymentVoucher.update({
          where: { id },
          data: {
            status: PaymentVoucherStatus.PAID,
            paidAmountKes,
            paymentDate: parsedDate,
            paymentMethod: input.paymentMethod,
            paymentReference: cleanRef,
            paidById: actor.sub,
            paidByName: actor.name,
            paidAt: now,
            ...(input.notes ? { notes: input.notes } : {}),
          },
        });

        if (existing.supplierInvoiceId && typeof tx.supplierInvoice?.findUnique === 'function') {
          const inv = await tx.supplierInvoice.findUnique({ where: { id: existing.supplierInvoiceId } });
          if (inv && resolveInvoiceWorkflowStatus(inv) !== InvoiceWorkflowStatus.REJECTED) {
            const newInvPaid = Number((Number((inv as { paidKes?: unknown }).paidKes ?? 0) + paidAmountKes).toFixed(2));
            const invSettled = newInvPaid + 0.01 >= Number(inv.amountKes);
            await tx.supplierInvoice.update({
              where: { id: inv.id },
              data: {
                paidKes: newInvPaid,
                paidFromAccountId: 'EXTERNAL',
                paidByName: actor.name,
                paymentMethod: input.paymentMethod,
                paymentReference: cleanRef,
                ...(invSettled
                  ? {
                      workflowStatus: InvoiceWorkflowStatus.PAID,
                      status: toLegacyInvoiceStatus(InvoiceWorkflowStatus.PAID),
                      paidAt: parsedDate,
                    }
                  : {}),
              },
            });
          }
        }

        const poWf = resolveLpoWorkflowStatus(po);
        const receivedValueKes = po.grns.reduce((s, g) => s + Number(g.totalValueKes ?? 0), 0);
        const newPoPaidKes = Number((Number((po as { paidKes?: unknown }).paidKes ?? 0) + paidAmountKes).toFixed(2));
        const shouldClosePaid =
          (poWf === LpoWorkflowStatus.GOODS_RECEIVED || Boolean(po.shortClosedAt)) &&
          receivedValueKes > 0 &&
          newPoPaidKes + 0.01 >= receivedValueKes;
        const nextPoWf = shouldClosePaid ? LpoWorkflowStatus.CLOSED_PAID : poWf;

        const savedPo = await tx.purchaseOrder.update({
          where: { id: po.id },
          data: {
            paidKes: newPoPaidKes,
            ...(shouldClosePaid
              ? {
                  workflowStatus: LpoWorkflowStatus.CLOSED_PAID,
                  status: toLegacyPoStatus(LpoWorkflowStatus.CLOSED_PAID),
                  docStatus: toLegacyPoDocStatus(LpoWorkflowStatus.CLOSED_PAID),
                }
              : {}),
          },
          include: { items: true, supplier: true, destinationBranch: true },
        });

        const nextSupBal = Number((Number(voucherSupplier.payableBalanceKes) - paidAmountKes).toFixed(2));
        await tx.supplier.update({
          where: { id: voucherSupplier.id },
          data: { payableBalanceKes: nextSupBal },
        });

        const paymentCode = await nextSupplierPaymentCode(tx);
        const payment = await tx.supplierPayment.create({
          data: {
            paymentCode,
            amountKes: paidAmountKes,
            paymentDate: parsedDate,
            paymentMethod: input.paymentMethod,
            paymentReference: cleanRef,
            sourceType: 'EXTERNAL',
            sourceAccountId: null,
            sourceAccountName: 'Paid Outside System',
            notes: input.notes || `Voucher ${existing.voucherNumber}`,
            recordedById: actor.sub,
            recordedByName: actor.name,
            supplierId: voucherSupplier.id,
            poId: po.id,
            supplierInvoiceId: existing.supplierInvoiceId,
            paymentVoucherId: existing.id,
          },
        });

        await tx.financialLedgerEntry.create({
          data: {
            entryType: LedgerEntryType.SUPPLIER_PAYMENT,
            referenceCode: `${existing.voucherNumber} · ${cleanRef}`,
            amountKes: paidAmountKes,
            supplierId: voucherSupplier.id,
            branchId: po.destinationBranchId,
            createdById: actor.sub,
            createdByName: actor.name,
            note: `Paid voucher ${existing.voucherNumber} (${input.paymentMethod}, ${input.paymentDate}, Ref: ${cleanRef}) for ${po.poNumber} — ${voucherSupplier.name}`,
          },
        });

        await postDoubleEntry(tx, {
          entryDate: parsedDate,
          sourceType: 'SUPPLIER_PAYMENT',
          sourceId: payment.id,
          referenceCode: `${existing.voucherNumber} · ${paymentCode}`,
          description: `Supplier payment to ${voucherSupplier.name} (${existing.voucherNumber}, ${input.paymentMethod} Ref: ${cleanRef})`,
          supplierId: voucherSupplier.id,
          poId: po.id,
          grnId: existing.grnId,
          branchId: po.destinationBranchId,
          createdById: actor.sub,
          createdByName: actor.name,
          lines: [
            {
              accountCode: GL_CODES.ACCOUNTS_PAYABLE,
              debitKes: paidAmountKes,
              memo: `Settled ${voucherSupplier.name} (${existing.voucherNumber})`,
            },
            {
              accountCode: GL_CODES.EXTERNAL_CLEARING,
              creditKes: paidAmountKes,
              memo: `Paid Outside System (${input.paymentMethod} Ref: ${cleanRef})`,
            },
          ],
        });

        await Promise.all([
          createRoleNotification(tx, {
            targetRole: Role.PROCUREMENT,
            severity: 'SUCCESS',
            category: 'PURCHASING',
            actorId: actor.sub,
            actorName: actor.name,
            actionLabel: 'View Paid Voucher',
            title: `Payment Voucher ${existing.voucherNumber} Paid`,
            message: `Finance (${actor.name}) paid ${voucherSupplier.name} KSh ${paidAmountKes.toLocaleString()} (${input.paymentMethod} Ref: ${cleanRef}) under ${existing.voucherNumber}.`,
            module: 'purchases',
            referenceType: 'payment_voucher',
            referenceId: existing.id,
          }),
          createRoleNotification(tx, {
            targetRole: Role.ADMIN,
            severity: 'INFO',
            category: 'FINANCE',
            actorId: actor.sub,
            actorName: actor.name,
            actionLabel: 'View Ledger',
            title: `Supplier Voucher ${existing.voucherNumber} Paid`,
            message: `Finance (${actor.name}) released & recorded KSh ${paidAmountKes.toLocaleString()} to ${voucherSupplier.name} (${cleanRef}). Supplier balance updated to KSh ${nextSupBal.toLocaleString()}.`,
            module: 'purchases',
            referenceType: 'payment_voucher',
            referenceId: existing.id,
          }),
        ]);

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'purchases',
          action: 'PAYMENT_VOUCHER_PAID',
          summary: `Finance (${actor.name}) marked Payment Voucher ${existing.voucherNumber} PAID (KSh ${paidAmountKes.toLocaleString()}, Date: ${input.paymentDate}, ${input.paymentMethod} Ref: ${cleanRef}). Supplier ${voucherSupplier.name} balance: KSh ${Number(voucherSupplier.payableBalanceKes).toLocaleString()} -> KSh ${nextSupBal.toLocaleString()}.`,
          oldValue: PaymentVoucherStatus.ADMIN_APPROVED,
          newValue: `${PaymentVoucherStatus.PAID} · ${cleanRef}`,
        });

        return {
          voucher: updatedVoucher,
          payment,
          purchaseOrder: savedPo,
          workflowStatus: nextPoWf,
          supplierPayableBalanceKes: nextSupBal,
        };
      });

      res.status(201).json(outcome);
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
            active: true,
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

/**
 * Only Director (ADMIN) and Manager (OPS) can deactivate or reactivate a supplier.
 */
purchasesRouter.patch(
  '/suppliers/:id/status',
  requireRoles(Role.ADMIN, Role.OPS),
  validateBody(supplierStatusSchema),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;
      const { active, reason } = req.body as z.infer<typeof supplierStatusSchema>;

      const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.supplier.findUnique({ where: { id } });
        if (!existing) {
          throw new AppError(404, 'SUPPLIER_NOT_FOUND', 'Supplier not found.');
        }

        const saved = await tx.supplier.update({
          where: { id },
          data: { active },
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'purchases',
          action: active ? 'SUPPLIER_REACTIVATED' : 'SUPPLIER_DEACTIVATED',
          summary: `${actor.name} ${active ? 'reactivated' : 'deactivated'} supplier ${existing.name} (${existing.code})${reason ? `: "${reason}"` : ''}.`,
          oldValue: existing.active === false ? 'INACTIVE' : 'ACTIVE',
          newValue: active ? 'ACTIVE' : 'INACTIVE',
        });

        return saved;
      });

      res.json({
        supplier: updated,
        message: active
          ? `Supplier ${updated.name} (${updated.code}) reactivated and ready for LPOs.`
          : `Supplier ${updated.name} (${updated.code}) deactivated and hidden from new LPOs.`,
      });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * Only Director (ADMIN) and Manager (OPS) can remove a supplier.
 * Permanently deletes if no linked LPOs, GRNs, invoices, or balance exist;
 * otherwise safely deactivates (active=false) to protect accounting & LPO history.
 */
purchasesRouter.delete(
  '/suppliers/:id',
  requireRoles(Role.ADMIN, Role.OPS),
  validateBody(removeSupplierSchema),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;
      const reason = (req.body as z.infer<typeof removeSupplierSchema>)?.reason;

      const outcome = await prisma.$transaction(async (tx) => {
        const existing = await tx.supplier.findUnique({ where: { id } });
        if (!existing) {
          throw new AppError(404, 'SUPPLIER_NOT_FOUND', 'Supplier not found.');
        }

        const [poCount, grnCount, invoiceCount] = await Promise.all([
          typeof tx.purchaseOrder?.count === 'function'
            ? tx.purchaseOrder.count({ where: { supplierId: id } })
            : Promise.resolve(0),
          typeof tx.goodsReceivedNote?.count === 'function'
            ? tx.goodsReceivedNote.count({ where: { supplierId: id } })
            : Promise.resolve(0),
          typeof tx.supplierInvoice?.count === 'function'
            ? tx.supplierInvoice.count({ where: { supplierId: id } })
            : Promise.resolve(0),
        ]);

        const hasBalance = Math.abs(Number(existing.payableBalanceKes)) > 0.01;
        const hasHistory = poCount > 0 || grnCount > 0 || invoiceCount > 0 || hasBalance;

        if (hasHistory) {
          const updated = await tx.supplier.update({
            where: { id },
            data: { active: false },
          });

          await writeAuditLog(tx, {
            actorId: actor.sub,
            actorRole: actor.role,
            actorName: actor.name,
            module: 'purchases',
            action: 'SUPPLIER_DEACTIVATED',
            summary: `${actor.name} archived supplier ${existing.name} (${existing.code}) with linked history (${poCount} LPOs, ${grnCount} GRNs, ${invoiceCount} bills)${reason ? `: "${reason}"` : ''}.`,
            oldValue: existing.active === false ? 'INACTIVE' : 'ACTIVE',
            newValue: 'INACTIVE (History preserved)',
          });

          return {
            deleted: false,
            deactivated: true,
            supplier: updated,
            message: `${existing.name} (${existing.code}) already has linked LPOs, deliveries, or bills, so they were deactivated instead of deleted to protect audit history.`,
          };
        }

        await tx.supplier.delete({ where: { id } });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'purchases',
          action: 'SUPPLIER_REMOVED',
          summary: `${actor.name} permanently removed unused supplier ${existing.name} (${existing.code})${reason ? `: "${reason}"` : ''}.`,
          oldValue: `${existing.code} · ${existing.name}`,
          newValue: 'REMOVED',
        });

        return {
          deleted: true,
          deactivated: false,
          id: existing.id,
          message: `Removed supplier ${existing.name} (${existing.code}).`,
        };
      });

      res.json(outcome);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * Direct supplier payment bypass permanently retired:
 * All supplier payments must reference a sent/received Purchase Order or approved Supplier Bill.
 */
purchasesRouter.post('/suppliers/:id/pay', requireRoles(Role.FINANCE), (_req, _res, next) => {
  next(
    new AppError(
      409,
      'INVOICE_REQUIRED_FOR_PAYMENT',
      'Direct supplier payment without an LPO is blocked. Record the payment on the Purchase Order card or through an approved Supplier Bill.'
    )
  );
});

/**
 * Finance records an OUTSIDE-SYSTEM manual supplier payment (or rejects unapproved in-app account deduction).
 * Supports advance payments (once SENT_TO_SUPPLIER), partial payments, and custom payment dates.
 */
purchasesRouter.post(
  '/orders/:id/payments',
  requireRoles(Role.FINANCE),
  validateBody(recordSupplierPaymentSchema),
  async (req, res, next) => {
    try {
      const poId = String(req.params.id);
      const actor = req.user!;
      const input = req.body as z.infer<typeof recordSupplierPaymentSchema>;

      if (typeof prisma.paymentVoucher?.findMany === 'function') {
        throw new AppError(
          409,
          'PAYMENT_VOUCHER_REQUIRED',
          'No skipping steps: Create an Admin-approved Payment Voucher from a Procurement-verified GRN, print it, and record payment on the voucher.'
        );
      }

      if (input.sourceType === 'ACCOUNT') {
        throw new AppError(
          409,
          'DIRECTOR_APPROVAL_REQUIRED',
          'Payments from an in-app Money Account must go through a Supplier Payment Money Request with Director approval first.'
        );
      }

      const parsedDate = new Date(input.paymentDate);
      if (Number.isNaN(parsedDate.getTime())) {
        throw new AppError(400, 'INVALID_PAYMENT_DATE', 'Enter a valid payment date.');
      }

      const outcome = await prisma.$transaction(async (tx) => {
        await assertPeriodOpen(tx, parsedDate, 'record a supplier payment');
        await lockRowForUpdate(tx, 'PurchaseOrder', poId);

        const po = await tx.purchaseOrder.findUniqueOrThrow({
          where: { id: poId },
          include: {
            supplier: true,
            grns: { select: { totalValueKes: true } },
          },
        });

        const poWf = assertCanRecordPoPayment(po);
        const receivedValueKes = po.grns.reduce((s, g) => s + Number(g.totalValueKes ?? 0), 0);
        const summary = computePoSettlementSummary({
          orderedTotalKes: Number(po.totalKes ?? 0),
          receivedValueKes,
          paidKes: Number((po as { paidKes?: unknown }).paidKes ?? 0),
          workflowStatus: poWf,
          shortClosedAt: (po as { shortClosedAt?: Date | string | null }).shortClosedAt ?? null,
        });

        const amountKes = Number(input.amountKes.toFixed(2));
        if (amountKes > summary.remainingPayableKes + 0.01) {
          throw new AppError(
            422,
            'OVERPAYMENT_NOT_ALLOWED',
            `Payment KSh ${amountKes.toLocaleString()} exceeds remaining payable allowance (KSh ${summary.remainingPayableKes.toLocaleString()}) on LPO ${po.poNumber}.`
          );
        }

        const cleanRef = input.paymentReference.trim().toUpperCase();
        const method = input.paymentMethod as PaymentMode;

        let linkedInvoiceId: string | null = null;
        if (input.supplierInvoiceId) {
          await lockRowForUpdate(tx, 'SupplierInvoice', input.supplierInvoiceId);
          const inv = await tx.supplierInvoice.findUniqueOrThrow({
            where: { id: input.supplierInvoiceId },
          });
          if (inv.poId !== po.id) {
            throw new AppError(400, 'INVOICE_PO_MISMATCH', 'Selected supplier bill does not belong to this LPO.');
          }
          const invWf = resolveInvoiceWorkflowStatus(inv);
          if (invWf === InvoiceWorkflowStatus.REJECTED || invWf === InvoiceWorkflowStatus.PAID || inv.paidAt) {
            throw new AppError(409, 'INVOICE_NOT_PAYABLE', `Supplier bill ${inv.voucherNumber} is already paid or rejected.`);
          }
          const prevInvPaid = Number((inv as { paidKes?: unknown }).paidKes ?? 0);
          const remainingInvDue = Number(Math.max(0, Number(inv.amountKes) - prevInvPaid).toFixed(2));
          if (amountKes > remainingInvDue + 0.01) {
            throw new AppError(
              422,
              'OVERPAYMENT_NOT_ALLOWED',
              `Payment KSh ${amountKes.toLocaleString()} exceeds remaining balance (KSh ${remainingInvDue.toLocaleString()}) on bill ${inv.voucherNumber}.`
            );
          }
          const newInvPaid = Number((prevInvPaid + amountKes).toFixed(2));
          const invSettled = newInvPaid + 0.01 >= Number(inv.amountKes);
          await tx.supplierInvoice.update({
            where: { id: inv.id },
            data: {
              paidKes: newInvPaid,
              paidFromAccountId: 'EXTERNAL',
              paidByName: actor.name,
              paymentMethod: method,
              paymentReference: cleanRef,
              ...(invSettled
                ? {
                    workflowStatus: InvoiceWorkflowStatus.PAID,
                    status: toLegacyInvoiceStatus(InvoiceWorkflowStatus.PAID),
                    paidAt: parsedDate,
                  }
                : {}),
            },
          });
          linkedInvoiceId = inv.id;
        }

        const newPoPaidKes = Number((summary.paidKes + amountKes).toFixed(2));
        const shouldClosePaid =
          poWf === LpoWorkflowStatus.GOODS_RECEIVED &&
          (summary.settledTargetKes <= 0 || newPoPaidKes + 0.01 >= summary.settledTargetKes);
        const nextPoWf = shouldClosePaid ? LpoWorkflowStatus.CLOSED_PAID : poWf;

        const savedPo = await tx.purchaseOrder.update({
          where: { id: po.id },
          data: {
            paidKes: newPoPaidKes,
            ...(shouldClosePaid
              ? {
                  workflowStatus: LpoWorkflowStatus.CLOSED_PAID,
                  status: toLegacyPoStatus(LpoWorkflowStatus.CLOSED_PAID),
                  docStatus: toLegacyPoDocStatus(LpoWorkflowStatus.CLOSED_PAID),
                }
              : {}),
          },
          include: { items: true, supplier: true, destinationBranch: true },
        });

        const nextSupBal = Number((Number(po.supplier.payableBalanceKes) - amountKes).toFixed(2));
        await tx.supplier.update({
          where: { id: po.supplierId },
          data: { payableBalanceKes: nextSupBal },
        });

        const paymentCode = await nextSupplierPaymentCode(tx);
        const payment = await tx.supplierPayment.create({
          data: {
            paymentCode,
            amountKes,
            paymentDate: parsedDate,
            paymentMethod: input.paymentMethod,
            paymentReference: cleanRef,
            sourceType: 'EXTERNAL',
            sourceAccountId: null,
            sourceAccountName: 'Paid Outside System',
            notes: input.notes?.trim() || null,
            recordedById: actor.sub,
            recordedByName: actor.name,
            supplierId: po.supplierId,
            poId: po.id,
            supplierInvoiceId: linkedInvoiceId,
          },
        });

        await tx.financialLedgerEntry.create({
          data: {
            entryType: LedgerEntryType.SUPPLIER_PAYMENT,
            referenceCode: `${paymentCode} · ${cleanRef}`,
            amountKes,
            supplierId: po.supplierId,
            branchId: po.destinationBranchId,
            createdById: actor.sub,
            createdByName: actor.name,
            note: `External ${input.paymentMethod} payment (${input.paymentDate}) for ${po.poNumber} — ${po.supplier.name} (app cash accounts unchanged)`,
          },
        });

        if (typeof tx.roleNotification?.create === 'function') {
          await createRoleNotification(tx, {
            targetRole: Role.PROCUREMENT,
            title: shouldClosePaid
              ? `Supplier Payment Recorded — LPO ${po.poNumber} Settled`
              : `Supplier Payment (${paymentCode}) Recorded for ${po.poNumber}`,
            message: `Finance (${actor.name}) recorded external ${input.paymentMethod} payment of KSh ${amountKes.toLocaleString()} (Ref: ${cleanRef}) to ${po.supplier.name}. Total paid on ${po.poNumber}: KSh ${newPoPaidKes.toLocaleString()}.`,
            module: 'purchases',
            referenceType: 'purchase_order',
            referenceId: po.id,
          });
        }

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'purchases',
          action: 'SUPPLIER_PAYMENT_RECORDED_EXTERNAL',
          summary: `Recorded external ${input.paymentMethod} payment ${paymentCode} (KSh ${amountKes.toLocaleString()}, Ref: ${cleanRef}, Date: ${input.paymentDate}) for ${po.poNumber} (${po.supplier.name}). App cash accounts unchanged.`,
          oldValue: `Paid KSh ${summary.paidKes.toLocaleString()}`,
          newValue: `Paid KSh ${newPoPaidKes.toLocaleString()} · ${nextPoWf}`,
        });

        return {
          payment,
          purchaseOrder: savedPo,
          workflowStatus: nextPoWf,
          purchaseOrderStatus: toLegacyPoStatus(nextPoWf),
          supplierPayableBalanceKes: nextSupBal,
        };
      });

      res.status(201).json(outcome);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * Short-delivery closure for PARTIALLY_RECEIVED LPOs when supplier cannot deliver the remainder.
 * Fixes payable obligations to actual GRN delivered value and releases unused LPO-BUDGET headroom.
 */
purchasesRouter.post(
  '/orders/:id/close-short',
  requireRoles(Role.STORE, Role.PROCUREMENT, Role.OPS, Role.ADMIN),
  validateBody(closeShortPoSchema),
  async (req, res, next) => {
    try {
      const poId = String(req.params.id);
      const actor = req.user!;
      const { reason } = req.body as z.infer<typeof closeShortPoSchema>;

      const outcome = await prisma.$transaction(async (tx) => {
        await lockRowForUpdate(tx, 'PurchaseOrder', poId);
        const po = await tx.purchaseOrder.findUniqueOrThrow({
          where: { id: poId },
          include: {
            items: true,
            supplier: true,
            grns: { select: { id: true, totalWeightKg: true, totalValueKes: true } },
          },
        });

        const prevWf = assertCanCloseShortPo(po);
        if (!po.grns || po.grns.length === 0) {
          throw new AppError(
            409,
            'GRN_REQUIRED_TO_CLOSE_SHORT',
            `Log at least one GRN delivery for ${po.poNumber} before closing it as a short delivery.`
          );
        }

        const deliveredValueKes = Number(
          po.grns.reduce((s, g) => s + Number(g.totalValueKes ?? 0), 0).toFixed(2)
        );
        const deliveredKg = Number(
          po.grns.reduce((s, g) => s + Number(g.totalWeightKg ?? 0), 0).toFixed(3)
        );
        const paidKes = Number((po as { paidKes?: unknown }).paidKes ?? 0);
        const alreadySettled =
          paidKes + 0.01 >= deliveredValueKes && (deliveredValueKes > 0 || paidKes > 0);
        const nextWf = alreadySettled
          ? LpoWorkflowStatus.CLOSED_PAID
          : LpoWorkflowStatus.GOODS_RECEIVED;

        const updatedPo = await tx.purchaseOrder.update({
          where: { id: po.id },
          data: {
            workflowStatus: nextWf,
            status: toLegacyPoStatus(nextWf),
            docStatus: toLegacyPoDocStatus(nextWf),
            shortClosedAt: new Date(),
            shortClosedByName: actor.name,
            shortCloseReason: reason,
          },
          include: { items: true, supplier: true, destinationBranch: true },
        });

        const linkedReqsOnClose = getPoLinkedReqIds(po);
        if (
          linkedReqsOnClose.length > 0 &&
          typeof tx.stockRequisition?.updateMany === 'function'
        ) {
          for (const rId of linkedReqsOnClose) {
            await tx.stockRequisition.updateMany({
              where: { id: rId },
              data: {
                workflowStatus: RequisitionWorkflowStatus.FULFILLED,
                status: toLegacyRequisitionStatus(RequisitionWorkflowStatus.FULFILLED),
              },
            });
          }
        }

        const releasedCommitmentKes = Number(
          Math.max(0, Number(po.totalKes) - deliveredValueKes).toFixed(2)
        );

        await Promise.all([
          typeof tx.roleNotification?.create === 'function'
            ? createRoleNotification(tx, {
                targetRole: Role.FINANCE,
                title: `Short Delivery Closed: ${po.poNumber}`,
                message: `${actor.name} closed short delivery on ${po.poNumber} (${po.supplier.name}). Received ${deliveredKg} kg worth KSh ${deliveredValueKes.toLocaleString()} (vs KSh ${Number(po.totalKes).toLocaleString()} ordered). Reason: "${reason}".`,
                module: 'purchases',
                referenceType: 'purchase_order',
                referenceId: po.id,
              })
            : Promise.resolve(),
          typeof tx.roleNotification?.create === 'function'
            ? createRoleNotification(tx, {
                targetRole: Role.PROCUREMENT,
                title: `Short Delivery Closed: ${po.poNumber}`,
                message: `${actor.name} closed short delivery on ${po.poNumber}. Delivered total: KSh ${deliveredValueKes.toLocaleString()}. Reason: "${reason}".`,
                module: 'purchases',
                referenceType: 'purchase_order',
                referenceId: po.id,
              })
            : Promise.resolve(),
        ]);

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'purchases',
          action: 'LPO_SHORT_CLOSED',
          summary: `Closed short delivery on ${po.poNumber}: delivered ${deliveredKg} kg (KSh ${deliveredValueKes.toLocaleString()} vs ordered KSh ${Number(po.totalKes).toLocaleString()}). Reason: ${reason}`,
          oldValue: prevWf,
          newValue: nextWf,
        });

        return {
          purchaseOrder: updatedPo,
          workflowStatus: nextWf,
          purchaseOrderStatus: toLegacyPoStatus(nextWf),
          deliveredValueKes,
          deliveredKg,
          releasedCommitmentKes,
        };
      });

      res.json(outcome);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * Full Supplier Account Statement: all LPOs, GRN deliveries, invoices, payments & running balance.
 */
purchasesRouter.get(
  '/suppliers/:id/statement',
  requireRoles(Role.ADMIN, Role.OPS, Role.FINANCE, Role.PROCUREMENT),
  async (req, res, next) => {
    try {
      const supplierId = String(req.params.id);
      const supplier = await prisma.supplier.findUniqueOrThrow({ where: { id: supplierId } });

      const [purchaseOrders, grns, invoices, payments, supplierReturns] = await Promise.all([
        prisma.purchaseOrder.findMany({
          where: { supplierId },
          orderBy: { createdAt: 'desc' },
          include: { items: true, destinationBranch: true },
        }),
        prisma.goodsReceivedNote.findMany({
          where: { supplierId },
          orderBy: { receivedAt: 'asc' },
        }),
        typeof prisma.supplierInvoice?.findMany === 'function'
          ? prisma.supplierInvoice.findMany({
              where: { supplierId },
              orderBy: { invoiceDate: 'asc' },
              select: INVOICE_SAFE_SELECT,
            })
          : Promise.resolve([]),
        typeof prisma.supplierPayment?.findMany === 'function'
          ? prisma.supplierPayment.findMany({
              where: { supplierId },
              orderBy: [{ paymentDate: 'asc' }, { createdAt: 'asc' }],
            })
          : Promise.resolve([]),
        typeof (prisma as unknown as { supplierReturn?: { findMany?: unknown } }).supplierReturn?.findMany === 'function'
          ? (
              prisma as unknown as {
                supplierReturn: { findMany: (args: Record<string, unknown>) => Promise<Array<Record<string, unknown>>> };
              }
            ).supplierReturn.findMany({
              where: { supplierId },
              include: {
                po: { select: { id: true, poNumber: true } },
                lines: { include: { product: { select: { id: true, sku: true, name: true, unit: true } } } },
              },
              orderBy: { returnedAt: 'asc' },
            })
          : Promise.resolve([]),
      ]);

      const poIds = purchaseOrders.map((p) => p.id);
      const pendingMoneyRequests =
        poIds.length > 0 && typeof prisma.moneyRequest?.findMany === 'function'
          ? await prisma.moneyRequest.findMany({
              where: {
                requestType: 'SUPPLIER_PAYMENT',
                purchaseOrderId: { in: poIds },
                status: { in: ['PENDING_DIRECTOR_APPROVAL', 'APPROVED'] },
              },
              select: {
                id: true,
                requestNumber: true,
                purchaseOrderId: true,
                amountKes: true,
                status: true,
                paymentMethod: true,
                createdAt: true,
              },
            })
          : [];

      const grnsByPo = new Map<string, typeof grns>();
      for (const g of grns) {
        const list = grnsByPo.get(g.poId) ?? [];
        list.push(g);
        grnsByPo.set(g.poId, list);
      }

      const paymentsByPo = new Map<string, typeof payments>();
      for (const pay of payments) {
        const list = paymentsByPo.get(pay.poId) ?? [];
        list.push(pay);
        paymentsByPo.set(pay.poId, list);
      }

      const poNumberById = new Map(purchaseOrders.map((p) => [p.id, p.poNumber]));

      const orderRows = purchaseOrders.map((po) => {
        const poWf = resolveLpoWorkflowStatus(po);
        const poGrns = grnsByPo.get(po.id) ?? [];
        const poPays = paymentsByPo.get(po.id) ?? [];
        const orderedKg = Number(
          po.items.reduce((s, i) => s + Number(i.orderedKg ?? 0), 0).toFixed(3)
        );
        const receivedKg = Number(
          poGrns.reduce((s, g) => s + Number(g.totalWeightKg ?? 0), 0).toFixed(3)
        );
        const deliveredValueKes = Number(
          poGrns.reduce((s, g) => s + Number(g.totalValueKes ?? 0), 0).toFixed(2)
        );
        const paidKes = Number(
          Math.max(
            Number((po as { paidKes?: unknown }).paidKes ?? 0),
            poPays.reduce((s, p) => s + Number(p.amountKes ?? 0), 0)
          ).toFixed(2)
        );
        const balanceOwedKes = Number((deliveredValueKes - paidKes).toFixed(2));
        return {
          id: po.id,
          poNumber: po.poNumber,
          createdAt: po.createdAt,
          expectedDate: po.expectedDate,
          branchName: po.destinationBranch?.name ?? 'Main',
          orderedKg,
          receivedKg,
          orderedTotalKes: Number(po.totalKes ?? 0),
          deliveredValueKes,
          paidKes,
          balanceOwedKes,
          workflowStatus: poWf,
          stageLabel: LPO_STATUS_PLAIN_LABELS[poWf],
          shortClosedAt: (po as { shortClosedAt?: Date | null }).shortClosedAt ?? null,
          shortCloseReason: (po as { shortCloseReason?: string | null }).shortCloseReason ?? null,
        };
      });

      const rawLedger: Array<{
        id: string;
        date: string;
        type: 'GRN' | 'PAYMENT';
        code: string;
        poNumber: string;
        description: string;
        methodOrChannel: string;
        reference: string;
        debitKes: number;
        creditKes: number;
      }> = [];

      for (const g of grns) {
        const poNum = poNumberById.get(g.poId) ?? g.poId;
        rawLedger.push({
          id: `grn-${g.id}`,
          date: new Date(g.receivedAt).toISOString(),
          type: 'GRN',
          code: g.grnNumber,
          poNumber: poNum,
          description: `Goods Received (${Number(g.totalWeightKg).toLocaleString()} kg · Batch ${g.batchCode})`,
          methodOrChannel: g.qualityGrade || 'Store GRN',
          reference: g.batchCode,
          debitKes: Number(g.totalValueKes ?? 0),
          creditKes: 0,
        });
      }

      for (const pay of payments) {
        const poNum = poNumberById.get(pay.poId) ?? pay.poId;
        rawLedger.push({
          id: `spay-${pay.id}`,
          date: new Date(pay.paymentDate).toISOString(),
          type: 'PAYMENT',
          code: pay.paymentCode,
          poNumber: poNum,
          description: `${pay.sourceAccountName || (pay.sourceType === 'EXTERNAL' ? 'Paid Outside System' : 'Account Payment')}${pay.notes ? ` — ${pay.notes}` : ''}`,
          methodOrChannel: pay.paymentMethod,
          reference: pay.paymentReference,
          debitKes: 0,
          creditKes: Number(pay.amountKes ?? 0),
        });
      }

      rawLedger.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

      let running = 0;
      const transactions = rawLedger.map((entry) => {
        running = Number((running + entry.debitKes - entry.creditKes).toFixed(2));
        return { ...entry, runningBalanceKes: running };
      });

      const totalOrderedKes = Number(
        orderRows.reduce((s, r) => s + r.orderedTotalKes, 0).toFixed(2)
      );
      const totalDeliveredValueKes = Number(
        orderRows.reduce((s, r) => s + r.deliveredValueKes, 0).toFixed(2)
      );
      const totalPaidKes = Number(orderRows.reduce((s, r) => s + r.paidKes, 0).toFixed(2));
      const netPayableKes = Number((totalDeliveredValueKes - totalPaidKes).toFixed(2));
      const pendingApprovalKes = Number(
        pendingMoneyRequests.reduce((s, r) => s + Number(r.amountKes ?? 0), 0).toFixed(2)
      );

      res.json({
        supplier: {
          ...supplier,
          active: supplier.active !== false,
        },
        summary: {
          orderCount: orderRows.length,
          grnCount: grns.length,
          returnCount: supplierReturns.length,
          returnedToSupplierKg: Number(
            supplierReturns.reduce((s, sr) => s + Number(sr.totalReturnedKg ?? 0), 0).toFixed(3)
          ),
          invoiceCount: invoices.length,
          paymentCount: payments.length,
          totalOrderedKes,
          totalDeliveredValueKes,
          totalPaidKes,
          netPayableKes,
          advanceCreditKes: Number(Math.max(0, -netPayableKes).toFixed(2)),
          pendingApprovalKes,
        },
        orders: orderRows,
        grns,
        supplierReturns,
        invoices,
        payments,
        pendingMoneyRequests,
        transactions,
      });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * Per-Purchase Statement: supplier, LPO, GRNs, Payment Vouchers, items, quantities,
 * frozen original buying prices, total bought, amount paid, and remaining balance.
 */
purchasesRouter.get(
  '/orders/:id/statement',
  requireRoles(Role.ADMIN, Role.OPS, Role.FINANCE, Role.PROCUREMENT),
  async (req, res, next) => {
    try {
      const poId = String(req.params.id);
      const po = await prisma.purchaseOrder.findUnique({
        where: { id: poId },
        include: {
          supplier: true,
          destinationBranch: true,
          items: {
            include: {
              product: { select: { id: true, sku: true, name: true, category: true, unit: true } },
            },
          },
        },
      });
      if (!po) {
        throw new AppError(404, 'PO_NOT_FOUND', 'Purchase order not found.');
      }

      const linkedReqIds = getPoLinkedReqIds(po);
      const [requisitionsList, grns, vouchers, invoices, payments, supplierReturns] = await Promise.all([
        linkedReqIds.length > 0 && typeof prisma.stockRequisition?.findMany === 'function'
          ? prisma.stockRequisition.findMany({
              where: { id: { in: linkedReqIds } },
              select: { id: true, reqNumber: true, requestedByName: true, createdAt: true },
            })
          : linkedReqIds.length > 0 && typeof prisma.stockRequisition?.findUnique === 'function'
            ? Promise.all(
                linkedReqIds.map((rid) =>
                  prisma.stockRequisition.findUnique({
                    where: { id: rid },
                    select: { id: true, reqNumber: true, requestedByName: true, createdAt: true },
                  })
                )
              ).then((rows) => rows.filter((r): r is NonNullable<typeof r> => Boolean(r)))
            : Promise.resolve([]),
        typeof prisma.goodsReceivedNote?.findMany === 'function'
          ? prisma.goodsReceivedNote.findMany({
              where: { poId: po.id },
              include: {
                coldRoom: { select: { id: true, name: true } },
                ...(typeof (prisma as { goodsReceivedNoteLine?: unknown }).goodsReceivedNoteLine === 'object'
                  ? {
                      lines: {
                        include: {
                          product: { select: { id: true, sku: true, name: true, unit: true } },
                        },
                      },
                    }
                  : {}),
              },
              orderBy: { receivedAt: 'asc' },
            })
          : Promise.resolve([]),
        typeof prisma.paymentVoucher?.findMany === 'function'
          ? prisma.paymentVoucher.findMany({
              where: { poId: po.id },
              orderBy: { createdAt: 'asc' },
            })
          : Promise.resolve([]),
        typeof prisma.supplierInvoice?.findMany === 'function'
          ? prisma.supplierInvoice.findMany({
              where: { poId: po.id },
              orderBy: { invoiceDate: 'asc' },
              select: INVOICE_SAFE_SELECT,
            })
          : Promise.resolve([]),
        typeof prisma.supplierPayment?.findMany === 'function'
          ? prisma.supplierPayment.findMany({
              where: { poId: po.id },
              orderBy: [{ paymentDate: 'asc' }, { createdAt: 'asc' }],
            })
          : Promise.resolve([]),
        typeof (prisma as unknown as { supplierReturn?: { findMany?: unknown } }).supplierReturn?.findMany === 'function'
          ? (
              prisma as unknown as {
                supplierReturn: { findMany: (args: Record<string, unknown>) => Promise<Array<Record<string, unknown>>> };
              }
            ).supplierReturn.findMany({
              where: { poId: po.id },
              include: {
                supplier: { select: { id: true, code: true, name: true } },
                lines: { include: { product: { select: { id: true, sku: true, name: true, unit: true } } } },
              },
              orderBy: { returnedAt: 'asc' },
            })
          : Promise.resolve([]),
      ]);

      const poWf = resolveLpoWorkflowStatus(po);
      const poItemById = new Map(po.items.map((item) => [item.id, item]));
      const grnNumberById = new Map(grns.map((g) => [g.id, g.grnNumber]));
      const voucherNumberById = new Map(vouchers.map((v) => [v.id, v.voucherNumber]));

      const acceptedKgByItemId = new Map<string, number>();
      const deliveredKesByItemId = new Map<string, number>();
      for (const g of grns) {
        const gLines = (g as {
          lines?: Array<{
            poItemId?: string | null;
            productId: string;
            acceptedKg?: unknown;
            receivedKg?: unknown;
            lineValueKes?: unknown;
          }>;
        }).lines;
        if (gLines && gLines.length > 0) {
          for (const ln of gLines) {
            const matchedPoItem =
              (ln.poItemId ? poItemById.get(ln.poItemId) : undefined) ??
              po.items.find((i) => i.productId === ln.productId);
            const key = matchedPoItem?.id ?? '';
            if (!key) continue;
            const accKg = Number(ln.acceptedKg ?? ln.receivedKg ?? 0);
            const valKes = Number(ln.lineValueKes ?? 0);
            acceptedKgByItemId.set(key, Number(((acceptedKgByItemId.get(key) ?? 0) + accKg).toFixed(3)));
            deliveredKesByItemId.set(key, Number(((deliveredKesByItemId.get(key) ?? 0) + valKes).toFixed(2)));
          }
        } else {
          const key = g.poItemId ?? po.items[0]?.id ?? '';
          if (!key) continue;
          const accKg = Number(g.acceptedKg ?? g.totalWeightKg ?? 0);
          const valKes = Number(g.totalValueKes ?? 0);
          acceptedKgByItemId.set(key, Number(((acceptedKgByItemId.get(key) ?? 0) + accKg).toFixed(3)));
          deliveredKesByItemId.set(key, Number(((deliveredKesByItemId.get(key) ?? 0) + valKes).toFixed(2)));
        }
      }

      const itemSupplierIds = Array.from(
        new Set(
          po.items.map((i) => (i as { supplierId?: string | null }).supplierId ?? po.supplierId)
        )
      );
      const supplierMap = new Map<string, { id: string; code: string; name: string }>([
        [po.supplier.id, { id: po.supplier.id, code: po.supplier.code, name: po.supplier.name }],
      ]);
      if (itemSupplierIds.length > 1 && typeof prisma.supplier?.findMany === 'function') {
        const extraSuppliers = await prisma.supplier.findMany({
          where: { id: { in: itemSupplierIds } },
          select: { id: true, code: true, name: true },
        });
        for (const s of extraSuppliers) supplierMap.set(s.id, s);
      }

      const itemLines = po.items.map((item) => {
        const orderedKg = Number(item.orderedKg ?? 0);
        const receivedKg = Number(
          (acceptedKgByItemId.get(item.id) ?? Number(item.receivedKg ?? 0)).toFixed(3)
        );
        const buyingPricePerKg = Number(item.unitCostPerKg ?? 0);
        const orderedTotalKes = Number(item.lineTotalKes ?? orderedKg * buyingPricePerKg);
        const deliveredValueKes = Number(
          (
            deliveredKesByItemId.get(item.id) ?? Number((receivedKg * buyingPricePerKg).toFixed(2))
          ).toFixed(2)
        );
        const lineSupplierId =
          (item as { supplierId?: string | null }).supplierId ?? po.supplierId;
        const lineSupplier = supplierMap.get(lineSupplierId);
        return {
          id: item.id,
          productId: item.productId,
          productSku: item.product?.sku ?? '',
          productName: item.product?.name ?? item.productId,
          category: item.product?.category ?? 'BEEF',
          unit: item.product?.unit ?? 'KG',
          supplierId: lineSupplierId,
          supplierName: lineSupplier?.name ?? po.supplier.name,
          orderedKg,
          receivedKg,
          remainingKg: Number(Math.max(0, orderedKg - receivedKg).toFixed(3)),
          orderedPieces: Number((item as { orderedPieces?: number }).orderedPieces ?? 0),
          receivedPieces: Number((item as { receivedPieces?: number }).receivedPieces ?? 0),
          buyingPricePerKg,
          orderedTotalKes,
          deliveredValueKes,
        };
      });

      const grnRows = grns.map((g) => {
        const gLines = (g as {
          lines?: Array<{
            id: string;
            poItemId?: string | null;
            productId: string;
            orderedKg?: unknown;
            receivedKg?: unknown;
            acceptedKg?: unknown;
            rejectedKg?: unknown;
            unitCostPerKg?: unknown;
            lineValueKes?: unknown;
            batchCode?: string | null;
            product?: { sku?: string; name?: string; unit?: string };
          }>;
        }).lines;
        const linkedItem =
          (g.poItemId ? poItemById.get(g.poItemId) : undefined) ?? po.items[0];
        const accKg = Number(g.acceptedKg ?? g.totalWeightKg ?? 0);
        const unitCost = linkedItem
          ? Number(linkedItem.unitCostPerKg ?? 0)
          : accKg > 0
            ? Number((Number(g.totalValueKes ?? 0) / accKg).toFixed(2))
            : 0;
        const grnSt = (g.grnStatus ?? GrnWorkflowStatus.RECORDED) as GrnWorkflowStatus;
        const itemLabel =
          gLines && gLines.length > 1
            ? `${gLines.length} items (${gLines
                .slice(0, 2)
                .map((l) => l.product?.name ?? po.items.find((i) => i.productId === l.productId)?.product?.name ?? l.productId)
                .join(', ')}${gLines.length > 2 ? '...' : ''})`
            : gLines && gLines.length === 1
              ? gLines[0].product?.name ?? linkedItem?.product?.name ?? 'Carcass / Meat Lot'
              : linkedItem?.product?.name ?? 'Carcass / Meat Lot';
        return {
          id: g.id,
          grnNumber: g.grnNumber,
          receivedDate: g.receivedDate ? new Date(g.receivedDate).toISOString().slice(0, 10) : new Date(g.receivedAt).toISOString().slice(0, 10),
          receivedAt: new Date(g.receivedAt).toISOString(),
          receivedByName: g.receivedByName,
          deliveryNoteNumber: g.deliveryNoteNumber || '',
          condition: g.condition || 'Good',
          conditionNotes: g.conditionNotes ?? null,
          coldRoomName: (g as { coldRoom?: { name?: string } }).coldRoom?.name ?? 'Main Cold Room',
          productId: gLines && gLines.length > 1 ? null : (linkedItem?.productId ?? null),
          productName: itemLabel,
          unit: linkedItem?.product?.unit ?? 'KG',
          orderedKg: Number(g.orderedKgSnapshot ?? linkedItem?.orderedKg ?? g.totalWeightKg ?? 0),
          receivedKg: Number(g.totalWeightKg ?? 0),
          acceptedKg: accKg,
          rejectedKg: Number(g.rejectedKg ?? 0),
          totalPieces: Number((g as { totalPieces?: number }).totalPieces ?? 0),
          acceptedPieces: Number((g as { acceptedPieces?: number }).acceptedPieces ?? 0),
          rejectedPieces: Number((g as { rejectedPieces?: number }).rejectedPieces ?? 0),
          isPartialReceive: Boolean((g as { isPartialReceive?: boolean }).isPartialReceive),
          invoiceMismatchFlag: Boolean((g as { invoiceMismatchFlag?: boolean }).invoiceMismatchFlag),
          invoiceMismatchReason: (g as { invoiceMismatchReason?: string | null }).invoiceMismatchReason ?? null,
          deliveryHistory: Array.isArray((g as { deliveryHistory?: unknown }).deliveryHistory)
            ? (g as { deliveryHistory: unknown[] }).deliveryHistory
            : [],
          supplierId: g.supplierId,
          supplierName: supplierMap.get(g.supplierId)?.name ?? po.supplier.name,
          buyingPricePerKg: unitCost,
          totalValueKes: Number(g.totalValueKes ?? 0),
          batchCode: g.batchCode,
          grnStatus: grnSt,
          grnStageLabel: GRN_STATUS_PLAIN_LABELS[grnSt] ?? grnSt,
          procurementCheckedByName: g.procurementCheckedByName ?? null,
          linkedSupplierInvoiceRef: g.linkedSupplierInvoiceRef ?? null,
          linkedSupplierInvoiceKes:
            g.linkedSupplierInvoiceKes != null ? Number(g.linkedSupplierInvoiceKes) : null,
          printCount: Number(g.printCount ?? 0),
          lines: (gLines ?? []).map((ln) => ({
            id: ln.id,
            poItemId: ln.poItemId ?? null,
            productId: ln.productId,
            productName: ln.product?.name ?? po.items.find((i) => i.productId === ln.productId)?.product?.name ?? ln.productId,
            productSku: ln.product?.sku ?? '',
            orderedKg: Number(ln.orderedKg ?? 0),
            receivedKg: Number(ln.receivedKg ?? 0),
            acceptedKg: Number(ln.acceptedKg ?? 0),
            rejectedKg: Number(ln.rejectedKg ?? 0),
            orderedPieces: Number((ln as { orderedPieces?: number }).orderedPieces ?? 0),
            receivedPieces: Number((ln as { receivedPieces?: number }).receivedPieces ?? 0),
            acceptedPieces: Number((ln as { acceptedPieces?: number }).acceptedPieces ?? 0),
            rejectedPieces: Number((ln as { rejectedPieces?: number }).rejectedPieces ?? 0),
            unitCostPerKg: Number(ln.unitCostPerKg ?? 0),
            lineValueKes: Number(ln.lineValueKes ?? 0),
            batchCode: ln.batchCode ?? null,
          })),
        };
      });

      const voucherRows = vouchers.map((v) => ({
        id: v.id,
        voucherNumber: v.voucherNumber,
        voucherDate: new Date(v.voucherDate).toISOString().slice(0, 10),
        grnId: v.grnId,
        grnNumber: grnNumberById.get(v.grnId) ?? v.grnId,
        status: v.status,
        statusLabel: VOUCHER_STATUS_PLAIN_LABELS[v.status] ?? v.status,
        amountKes: Number(v.amountKes ?? 0),
        acceptedGoodsKes: Number(v.acceptedGoodsKes ?? 0),
        paidAmountKes: v.paidAmountKes != null ? Number(v.paidAmountKes) : null,
        paymentMethod: v.paymentMethod,
        paymentDate: v.paymentDate ? new Date(v.paymentDate).toISOString().slice(0, 10) : null,
        paymentReference: v.paymentReference ?? null,
        preparedByName: v.preparedByName,
        approvedByName: v.approvedByName ?? null,
        rejectedReason: v.rejectionReason ?? null,
        paidByName: v.paidByName ?? null,
        printCount: Number(v.printCount ?? 0),
      }));

      const paymentRows = payments.map((p) => ({
        id: p.id,
        paymentCode: p.paymentCode,
        paymentDate: new Date(p.paymentDate).toISOString().slice(0, 10),
        amountKes: Number(p.amountKes ?? 0),
        paymentMethod: p.paymentMethod,
        paymentReference: p.paymentReference,
        sourceType: p.sourceType,
        sourceAccountName: p.sourceAccountName || 'Paid Outside System',
        voucherNumber: p.paymentVoucherId ? (voucherNumberById.get(p.paymentVoucherId) ?? null) : null,
        recordedByName: p.recordedByName,
        notes: p.notes ?? null,
      }));

      const orderedTotalKes = Number(po.totalKes ?? 0);
      const deliveredValueKes = Number(
        grnRows.reduce((s, g) => s + g.totalValueKes, 0).toFixed(2)
      );
      const paidKes = Number(
        Math.max(
          Number((po as { paidKes?: unknown }).paidKes ?? 0),
          paymentRows.reduce((s, p) => s + p.amountKes, 0)
        ).toFixed(2)
      );
      const activeOrPaidVouchersKes = Number(
        voucherRows
          .filter((v) => v.status !== PaymentVoucherStatus.REJECTED)
          .reduce((s, v) => s + v.amountKes, 0)
          .toFixed(2)
      );
      const balanceOnDeliveredKes = Number((deliveredValueKes - paidKes).toFixed(2));
      const balanceOnOrderedKes = Number((orderedTotalKes - paidKes).toFixed(2));
      const totalBoughtKes = grnRows.length > 0 ? deliveredValueKes : orderedTotalKes;

      const suppliersBreakdown = Array.from(supplierMap.values()).map((sup) => {
        const supItems = itemLines.filter((i) => i.supplierId === sup.id);
        const supGrns = grnRows.filter((g) => g.supplierId === sup.id);
        const supVouchers = vouchers.filter((v) => v.supplierId === sup.id);
        const supPayments = payments.filter((p) => p.supplierId === sup.id);
        const orderedSupKes = Number(supItems.reduce((s, i) => s + i.orderedTotalKes, 0).toFixed(2));
        const deliveredSupKes = Number(supGrns.reduce((s, g) => s + g.totalValueKes, 0).toFixed(2));
        const paidSupKes = Number(supPayments.reduce((s, p) => s + Number(p.amountKes ?? 0), 0).toFixed(2));
        const supBase = supGrns.length > 0 ? deliveredSupKes : orderedSupKes;
        return {
          supplierId: sup.id,
          supplierCode: sup.code,
          supplierName: sup.name,
          itemCount: supItems.length,
          orderedTotalKes: orderedSupKes,
          deliveredValueKes: deliveredSupKes,
          paidKes: paidSupKes,
          balanceKes: Number((supBase - paidSupKes).toFixed(2)),
          grnCount: supGrns.length,
          voucherCount: supVouchers.length,
        };
      });

      res.json({
        generatedAt: new Date().toISOString(),
        purchaseOrder: {
          id: po.id,
          poNumber: po.poNumber,
          createdAt: new Date(po.createdAt).toISOString(),
          expectedDate: new Date(po.expectedDate).toISOString().slice(0, 10),
          workflowStatus: poWf,
          stageLabel: LPO_STATUS_PLAIN_LABELS[poWf],
          createdByName: po.createdByName,
          financeApprovedByName: po.financeApprovedByName ?? null,
          managerApprovedByName: po.managerApprovedByName ?? null,
          directorApprovedByName: po.directorApprovedByName ?? null,
          releasedToProcurementByName: po.releasedToProcurementByName ?? null,
          sentToSupplierAt: po.sentToSupplierAt ? new Date(po.sentToSupplierAt).toISOString() : null,
          supplierDispatchChannel: po.supplierDispatchChannel ?? null,
          shortClosedAt: po.shortClosedAt ? new Date(po.shortClosedAt).toISOString() : null,
          shortCloseReason: po.shortCloseReason ?? null,
          notes: po.notes ?? null,
          branchName: po.destinationBranch?.name ?? 'Gilgil Main Cold Room',
          requisitionNumber: requisitionsList[0]?.reqNumber ?? null,
          requisitionNumbers: requisitionsList.map((r) => r.reqNumber),
        },
        supplier: {
          id: po.supplier.id,
          code: po.supplier.code,
          name: po.supplier.name,
          region: po.supplier.region,
          phone: po.supplier.phone,
          kraPin: po.supplier.kraPin ?? null,
        },
        summary: {
          orderedKg: Number(itemLines.reduce((s, i) => s + i.orderedKg, 0).toFixed(3)),
          acceptedKg: Number(grnRows.reduce((s, g) => s + g.acceptedKg, 0).toFixed(3)),
          rejectedKg: Number(grnRows.reduce((s, g) => s + g.rejectedKg, 0).toFixed(3)),
          orderedTotalKes,
          deliveredValueKes,
          totalBoughtKes,
          voucheredKes: activeOrPaidVouchersKes,
          paidKes,
          balanceOnDeliveredKes,
          balanceOnOrderedKes,
          balanceKes: grnRows.length > 0 ? balanceOnDeliveredKes : balanceOnOrderedKes,
          grnCount: grnRows.length,
          returnCount: supplierReturns.length,
          returnedToSupplierKg: Number(
            supplierReturns.reduce((s, sr) => s + Number(sr.totalReturnedKg ?? 0), 0).toFixed(3)
          ),
          voucherCount: voucherRows.length,
          paymentCount: paymentRows.length,
        },
        items: itemLines,
        grns: grnRows,
        supplierReturns,
        vouchers: voucherRows,
        invoices,
        payments: paymentRows,
        suppliersBreakdown,
      });
    } catch (err) {
      next(err);
    }
  }
);
