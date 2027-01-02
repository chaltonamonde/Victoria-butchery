import {
  DocumentStatus,
  GrnWorkflowStatus,
  InvoiceWorkflowStatus,
  LpoWorkflowStatus,
  PaymentVoucherStatus,
  PurchaseOrderStatus,
  RequisitionWorkflowStatus,
  Role,
} from '@prisma/client';
import { AppError } from '../middleware/errorHandler.js';

/**
 * SINGLE SOURCE OF TRUTH — STRICT 8-STEP STOCK PURCHASING WORKFLOW
 *
 * Step 1: STORE creates & sends Store Request -> PENDING_PROCUREMENT
 * Step 2: PROCUREMENT reviews Store Request -> APPROVED_FOR_LPO | SENT_BACK_TO_STORE | REJECTED
 * Step 3: PROCUREMENT creates LPO from approved Store Request -> PENDING_FINANCE_APPROVAL
 * Step 4: FINANCE checks live Ksh funds & approves -> PENDING_MANAGER_APPROVAL (or SENT_BACK_TO_PROCUREMENT | REJECTED)
 * Step 5: MANAGER (OPS) approves -> PENDING_DIRECTOR_APPROVAL (or SENT_BACK_TO_PROCUREMENT | REJECTED)
 * Step 6: DIRECTOR (ADMIN) approves -> PENDING_FINANCE_RELEASE (or SENT_BACK_TO_PROCUREMENT | REJECTED)
 * Step 7: FINANCE releases Director-approved LPO back to Procurement -> READY_TO_SEND_SUPPLIER
 * Step 8a: PROCUREMENT prints & sends LPO to supplier -> SENT_TO_SUPPLIER
 * Step 8b: STORE receives meat & logs GRN -> PARTIALLY_RECEIVED | GOODS_RECEIVED
 * Step 8c: PROCUREMENT uploads supplier invoice -> INV:PENDING_FINANCE_APPROVAL
 * Step 8d: FINANCE approves supplier invoice -> INV:APPROVED_FOR_PAYMENT (or SENT_BACK_TO_PROCUREMENT | REJECTED)
 * Step 8e: FINANCE pays supplier from cash account -> INV:PAID & LPO:CLOSED_PAID
 *
 * Every transition enforces: exact role, exact current status, zero self-approval,
 * all prior approval stamps present, and immutable rejection closure.
 */

export const LPO_ACTIVE_CASH_COMMITTED_STATUSES: LpoWorkflowStatus[] = [
  LpoWorkflowStatus.PENDING_FINANCE_APPROVAL,
  LpoWorkflowStatus.PENDING_MANAGER_APPROVAL,
  LpoWorkflowStatus.PENDING_DIRECTOR_APPROVAL,
  LpoWorkflowStatus.PENDING_FINANCE_RELEASE,
  LpoWorkflowStatus.READY_TO_SEND_SUPPLIER,
  LpoWorkflowStatus.SENT_TO_SUPPLIER,
  LpoWorkflowStatus.PARTIALLY_RECEIVED,
  LpoWorkflowStatus.GOODS_RECEIVED,
];

export const LPO_PRINTABLE_STATUSES: ReadonlySet<LpoWorkflowStatus> = new Set([
  LpoWorkflowStatus.READY_TO_SEND_SUPPLIER,
  LpoWorkflowStatus.SENT_TO_SUPPLIER,
  LpoWorkflowStatus.PARTIALLY_RECEIVED,
  LpoWorkflowStatus.GOODS_RECEIVED,
  LpoWorkflowStatus.CLOSED_PAID,
]);

export const LPO_RECEIVABLE_STATUSES: ReadonlySet<LpoWorkflowStatus> = new Set([
  LpoWorkflowStatus.SENT_TO_SUPPLIER,
  LpoWorkflowStatus.PARTIALLY_RECEIVED,
]);

export const LPO_INVOICEABLE_STATUSES: ReadonlySet<LpoWorkflowStatus> = new Set([
  LpoWorkflowStatus.PARTIALLY_RECEIVED,
  LpoWorkflowStatus.GOODS_RECEIVED,
]);

export const LPO_STORE_VISIBLE_STATUSES: LpoWorkflowStatus[] = [
  LpoWorkflowStatus.SENT_TO_SUPPLIER,
  LpoWorkflowStatus.PARTIALLY_RECEIVED,
  LpoWorkflowStatus.GOODS_RECEIVED,
  LpoWorkflowStatus.CLOSED_PAID,
];

export const LPO_STATUS_PLAIN_LABELS: Record<LpoWorkflowStatus, string> = {
  DRAFT: 'Draft (Procurement)',
  PENDING_FINANCE_APPROVAL: 'Waiting for Finance approval',
  PENDING_MANAGER_APPROVAL: 'Waiting for Manager approval',
  PENDING_DIRECTOR_APPROVAL: 'Waiting for Director approval',
  PENDING_FINANCE_RELEASE: 'Director approved — Waiting for Finance to release to Procurement',
  READY_TO_SEND_SUPPLIER: 'Ready for Procurement to print & send to supplier',
  SENT_TO_SUPPLIER: 'Awaiting delivery (Sent to supplier)',
  PARTIALLY_RECEIVED: 'Partially received at Store',
  GOODS_RECEIVED: 'Meat received at Store (GRN logged)',
  CLOSED_PAID: 'Paid & Closed',
  SENT_BACK_TO_PROCUREMENT: 'Sent back to Procurement to fix',
  REJECTED: 'Rejected (Closed)',
};

export const GRN_STATUS_PLAIN_LABELS: Record<GrnWorkflowStatus, string> = {
  RECORDED: 'Recorded by Store — Waiting for Store to send to Procurement',
  SENT_TO_PROCUREMENT: 'Sent to Procurement — Waiting 3-way check (LPO, GRN & Invoice)',
  PROCUREMENT_APPROVED: 'Checked by Procurement — Waiting for Finance Payment Voucher',
  RETURNED_TO_STORE: 'Returned to Store by Procurement — Fix & resend',
};

export const VOUCHER_STATUS_PLAIN_LABELS: Record<PaymentVoucherStatus, string> = {
  PENDING_ADMIN_APPROVAL: 'Waiting for Admin approval',
  ADMIN_APPROVED: 'Approved by Admin — Print, stamp & record payment',
  REJECTED: 'Rejected by Admin (Create new corrected voucher)',
  PAID: 'Paid (Settled)',
};

export const REQ_STATUS_PLAIN_LABELS: Record<RequisitionWorkflowStatus, string> = {
  DRAFT: 'Draft (Store)',
  PENDING_PROCUREMENT: 'Waiting for Procurement approval',
  SENT_BACK_TO_STORE: 'Sent back to Store to fix',
  APPROVED_FOR_LPO: 'Approved — Waiting for Procurement to make LPO',
  LPO_CREATED: 'LPO created — Going through approvals',
  FULFILLED: 'Meat received in Store',
  REJECTED: 'Rejected (Closed)',
};

export const INV_STATUS_PLAIN_LABELS: Record<InvoiceWorkflowStatus, string> = {
  DRAFT: 'Draft (Procurement)',
  PENDING_FINANCE_APPROVAL: 'Waiting for Finance payment approval',
  SENT_BACK_TO_PROCUREMENT: 'Sent back to Procurement to fix',
  APPROVED_FOR_PAYMENT: 'Payment approved — Waiting for Finance to pay',
  PAID: 'Paid & Closed',
  REJECTED: 'Rejected (Closed)',
};

export function resolveRequisitionWorkflowStatus(req: {
  workflowStatus?: RequisitionWorkflowStatus | null;
  status?: DocumentStatus | null;
  rejectionReason?: string | null;
}): RequisitionWorkflowStatus {
  if (req.workflowStatus) return req.workflowStatus;
  if (req.status === DocumentStatus.PENDING) return RequisitionWorkflowStatus.PENDING_PROCUREMENT;
  if (req.status === DocumentStatus.APPROVED) return RequisitionWorkflowStatus.APPROVED_FOR_LPO;
  if (req.status === DocumentStatus.REJECTED) return RequisitionWorkflowStatus.REJECTED;
  if (req.status === DocumentStatus.COMPLETED) return RequisitionWorkflowStatus.LPO_CREATED;
  if (req.status === DocumentStatus.DRAFT && req.rejectionReason?.trim()) {
    return RequisitionWorkflowStatus.SENT_BACK_TO_STORE;
  }
  return RequisitionWorkflowStatus.DRAFT;
}

export function resolveLpoWorkflowStatus(po: {
  workflowStatus?: LpoWorkflowStatus | null;
  status?: PurchaseOrderStatus | null;
  docStatus?: DocumentStatus | null;
  rejectionReason?: string | null;
  sentToSupplierAt?: Date | string | null;
}): LpoWorkflowStatus {
  if (po.workflowStatus) return po.workflowStatus;
  if (po.status === PurchaseOrderStatus.RECEIVED) return LpoWorkflowStatus.GOODS_RECEIVED;
  if (po.status === PurchaseOrderStatus.PARTIALLY_RECEIVED) return LpoWorkflowStatus.PARTIALLY_RECEIVED;
  if (po.status === PurchaseOrderStatus.REJECTED || po.docStatus === DocumentStatus.REJECTED) {
    return LpoWorkflowStatus.REJECTED;
  }
  if (po.docStatus === DocumentStatus.DRAFT && po.rejectionReason?.trim()) {
    return LpoWorkflowStatus.SENT_BACK_TO_PROCUREMENT;
  }
  if (po.docStatus === DocumentStatus.DRAFT) return LpoWorkflowStatus.DRAFT;
  if (po.status === PurchaseOrderStatus.APPROVED) {
    return po.sentToSupplierAt
      ? LpoWorkflowStatus.SENT_TO_SUPPLIER
      : LpoWorkflowStatus.READY_TO_SEND_SUPPLIER;
  }
  return LpoWorkflowStatus.PENDING_FINANCE_APPROVAL;
}

export function resolveInvoiceWorkflowStatus(inv: {
  workflowStatus?: InvoiceWorkflowStatus | null;
  status?: DocumentStatus | null;
  rejectionReason?: string | null;
  paidAt?: Date | string | null;
}): InvoiceWorkflowStatus {
  if (inv.workflowStatus) return inv.workflowStatus;
  if (inv.paidAt || inv.status === DocumentStatus.COMPLETED) return InvoiceWorkflowStatus.PAID;
  if (inv.status === DocumentStatus.APPROVED) return InvoiceWorkflowStatus.APPROVED_FOR_PAYMENT;
  if (inv.status === DocumentStatus.REJECTED) return InvoiceWorkflowStatus.REJECTED;
  if (inv.status === DocumentStatus.DRAFT && inv.rejectionReason?.trim()) {
    return InvoiceWorkflowStatus.SENT_BACK_TO_PROCUREMENT;
  }
  if (inv.status === DocumentStatus.DRAFT) return InvoiceWorkflowStatus.DRAFT;
  return InvoiceWorkflowStatus.PENDING_FINANCE_APPROVAL;
}

export function toLegacyRequisitionStatus(wf: RequisitionWorkflowStatus): DocumentStatus {
  switch (wf) {
    case RequisitionWorkflowStatus.DRAFT:
    case RequisitionWorkflowStatus.SENT_BACK_TO_STORE:
      return DocumentStatus.DRAFT;
    case RequisitionWorkflowStatus.PENDING_PROCUREMENT:
      return DocumentStatus.PENDING;
    case RequisitionWorkflowStatus.APPROVED_FOR_LPO:
      return DocumentStatus.APPROVED;
    case RequisitionWorkflowStatus.LPO_CREATED:
    case RequisitionWorkflowStatus.FULFILLED:
      return DocumentStatus.COMPLETED;
    case RequisitionWorkflowStatus.REJECTED:
      return DocumentStatus.REJECTED;
  }
}

export function toLegacyPoStatus(wf: LpoWorkflowStatus): PurchaseOrderStatus {
  switch (wf) {
    case LpoWorkflowStatus.DRAFT:
    case LpoWorkflowStatus.SENT_BACK_TO_PROCUREMENT:
    case LpoWorkflowStatus.PENDING_FINANCE_APPROVAL:
    case LpoWorkflowStatus.PENDING_MANAGER_APPROVAL:
    case LpoWorkflowStatus.PENDING_DIRECTOR_APPROVAL:
    case LpoWorkflowStatus.PENDING_FINANCE_RELEASE:
      return PurchaseOrderStatus.PENDING_FINANCE_APPROVAL;
    case LpoWorkflowStatus.READY_TO_SEND_SUPPLIER:
    case LpoWorkflowStatus.SENT_TO_SUPPLIER:
      return PurchaseOrderStatus.APPROVED;
    case LpoWorkflowStatus.PARTIALLY_RECEIVED:
      return PurchaseOrderStatus.PARTIALLY_RECEIVED;
    case LpoWorkflowStatus.GOODS_RECEIVED:
    case LpoWorkflowStatus.CLOSED_PAID:
      return PurchaseOrderStatus.RECEIVED;
    case LpoWorkflowStatus.REJECTED:
      return PurchaseOrderStatus.REJECTED;
  }
}

export function toLegacyPoDocStatus(wf: LpoWorkflowStatus): DocumentStatus {
  switch (wf) {
    case LpoWorkflowStatus.DRAFT:
    case LpoWorkflowStatus.SENT_BACK_TO_PROCUREMENT:
      return DocumentStatus.DRAFT;
    case LpoWorkflowStatus.PENDING_FINANCE_APPROVAL:
    case LpoWorkflowStatus.PENDING_MANAGER_APPROVAL:
    case LpoWorkflowStatus.PENDING_DIRECTOR_APPROVAL:
    case LpoWorkflowStatus.PENDING_FINANCE_RELEASE:
      return DocumentStatus.PENDING;
    case LpoWorkflowStatus.READY_TO_SEND_SUPPLIER:
    case LpoWorkflowStatus.SENT_TO_SUPPLIER:
    case LpoWorkflowStatus.PARTIALLY_RECEIVED:
      return DocumentStatus.APPROVED;
    case LpoWorkflowStatus.GOODS_RECEIVED:
    case LpoWorkflowStatus.CLOSED_PAID:
      return DocumentStatus.COMPLETED;
    case LpoWorkflowStatus.REJECTED:
      return DocumentStatus.REJECTED;
  }
}

export function toLegacyInvoiceStatus(wf: InvoiceWorkflowStatus): DocumentStatus {
  switch (wf) {
    case InvoiceWorkflowStatus.DRAFT:
    case InvoiceWorkflowStatus.SENT_BACK_TO_PROCUREMENT:
      return DocumentStatus.DRAFT;
    case InvoiceWorkflowStatus.PENDING_FINANCE_APPROVAL:
      return DocumentStatus.PENDING;
    case InvoiceWorkflowStatus.APPROVED_FOR_PAYMENT:
      return DocumentStatus.APPROVED;
    case InvoiceWorkflowStatus.PAID:
      return DocumentStatus.COMPLETED;
    case InvoiceWorkflowStatus.REJECTED:
      return DocumentStatus.REJECTED;
  }
}

export interface LpoStageRequirement {
  stageName: string;
  requiredRole: Role;
  nextStatusOnApprove: LpoWorkflowStatus;
  rolePlainName: string;
}

const LPO_APPROVAL_STAGES: Partial<Record<LpoWorkflowStatus, LpoStageRequirement>> = {
  [LpoWorkflowStatus.PENDING_FINANCE_APPROVAL]: {
    stageName: 'Step 4 (Finance Funds Check & Approval)',
    requiredRole: Role.FINANCE,
    nextStatusOnApprove: LpoWorkflowStatus.PENDING_MANAGER_APPROVAL,
    rolePlainName: 'Finance',
  },
  [LpoWorkflowStatus.PENDING_MANAGER_APPROVAL]: {
    stageName: 'Step 5 (Manager Approval)',
    requiredRole: Role.OPS,
    nextStatusOnApprove: LpoWorkflowStatus.PENDING_DIRECTOR_APPROVAL,
    rolePlainName: 'Manager',
  },
  [LpoWorkflowStatus.PENDING_DIRECTOR_APPROVAL]: {
    stageName: 'Step 6 (Director Approval)',
    requiredRole: Role.ADMIN,
    nextStatusOnApprove: LpoWorkflowStatus.PENDING_FINANCE_RELEASE,
    rolePlainName: 'Director',
  },
};

export function assertCanDecideLpo(params: {
  poNumber: string;
  currentStatus: LpoWorkflowStatus;
  actorRole: Role;
  actorId: string;
  createdById?: string | null;
  financeApprovedById?: string | null;
  financeApprovedAt?: Date | null;
  managerApprovedById?: string | null;
  managerApprovedAt?: Date | null;
}): LpoStageRequirement {
  const {
    poNumber,
    currentStatus,
    actorRole,
    actorId,
    createdById,
    financeApprovedById,
    financeApprovedAt,
    managerApprovedById,
    managerApprovedAt,
  } = params;

  if (currentStatus === LpoWorkflowStatus.DRAFT || currentStatus === LpoWorkflowStatus.SENT_BACK_TO_PROCUREMENT) {
    throw new AppError(
      409,
      'LPO_NOT_SUBMITTED',
      `LPO ${poNumber} is currently "${LPO_STATUS_PLAIN_LABELS[currentStatus]}". Procurement must submit it to Finance before anyone can approve or reject it.`
    );
  }

  if (currentStatus === LpoWorkflowStatus.REJECTED) {
    throw new AppError(
      409,
      'LPO_REJECTED_CLOSED',
      `LPO ${poNumber} is already rejected and closed. Rejected orders cannot be approved or reopened.`
    );
  }

  if (currentStatus === LpoWorkflowStatus.PENDING_FINANCE_RELEASE) {
    throw new AppError(
      409,
      'LPO_AWAITING_FINANCE_RELEASE',
      `LPO ${poNumber} already has Director approval. Finance must use "Release Approved LPO to Procurement" (Step 7) next.`
    );
  }

  const stage = LPO_APPROVAL_STAGES[currentStatus];
  if (!stage) {
    throw new AppError(
      409,
      'LPO_ALREADY_DECIDED',
      `LPO ${poNumber} cannot be approved right now because its current step is "${LPO_STATUS_PLAIN_LABELS[currentStatus]}".`
    );
  }

  if (actorRole !== stage.requiredRole) {
    throw new AppError(
      403,
      'WRONG_APPROVER_ROLE',
      `No skipping steps: LPO ${poNumber} is at ${stage.stageName} and is waiting ONLY for ${stage.rolePlainName} approval.`
    );
  }

  if (createdById && createdById === actorId) {
    throw new AppError(
      403,
      'SELF_APPROVAL_FORBIDDEN',
      `You cannot approve LPO ${poNumber} because you created it.`
    );
  }

  if (currentStatus === LpoWorkflowStatus.PENDING_MANAGER_APPROVAL) {
    if (!financeApprovedAt) {
      throw new AppError(
        409,
        'FINANCE_APPROVAL_REQUIRED_FIRST',
        `Manager cannot approve LPO ${poNumber} yet — Finance must check funds and approve Step 4 first.`
      );
    }
    if (financeApprovedById && financeApprovedById === actorId) {
      throw new AppError(
        403,
        'DUPLICATE_APPROVER_FORBIDDEN',
        `A different person must sign Manager approval for LPO ${poNumber}.`
      );
    }
  }

  if (currentStatus === LpoWorkflowStatus.PENDING_DIRECTOR_APPROVAL) {
    if (!financeApprovedAt || !managerApprovedAt) {
      throw new AppError(
        409,
        'PRIOR_APPROVALS_REQUIRED',
        `Director cannot approve LPO ${poNumber} yet — both Finance (Step 4) and Manager (Step 5) must approve first.`
      );
    }
    if (
      (financeApprovedById && financeApprovedById === actorId) ||
      (managerApprovedById && managerApprovedById === actorId)
    ) {
      throw new AppError(
        403,
        'DUPLICATE_APPROVER_FORBIDDEN',
        `Director approval for LPO ${poNumber} must be signed by a separate person.`
      );
    }
  }

  return stage;
}

export function assertCanReleaseLpoToProcurement(params: {
  poNumber: string;
  currentStatus: LpoWorkflowStatus;
  actorRole: Role;
  financeApprovedAt?: Date | null;
  managerApprovedAt?: Date | null;
  directorApprovedAt?: Date | null;
}): void {
  if (params.actorRole !== Role.FINANCE) {
    throw new AppError(
      403,
      'FINANCE_RELEASE_ONLY',
      `Only Finance can release Director-approved LPO ${params.poNumber} back to Procurement (Step 7).`
    );
  }
  if (params.currentStatus !== LpoWorkflowStatus.PENDING_FINANCE_RELEASE) {
    throw new AppError(
      409,
      'LPO_NOT_READY_FOR_RELEASE',
      `LPO ${params.poNumber} cannot be released to Procurement yet. Current step: "${LPO_STATUS_PLAIN_LABELS[params.currentStatus]}". Director approval must be complete first.`
    );
  }
  if (!params.financeApprovedAt || !params.managerApprovedAt || !params.directorApprovedAt) {
    throw new AppError(
      409,
      'DIRECTOR_APPROVAL_INCOMPLETE',
      `Cannot release LPO ${params.poNumber} — Finance, Manager, and Director approvals must all be complete first.`
    );
  }
}

export function assertCanPrintLpo(po: {
  poNumber: string;
  workflowStatus?: LpoWorkflowStatus | null;
  status?: PurchaseOrderStatus | null;
  docStatus?: DocumentStatus | null;
  rejectionReason?: string | null;
  sentToSupplierAt?: Date | string | null;
}): LpoWorkflowStatus {
  const wf = resolveLpoWorkflowStatus(po);
  if (!LPO_PRINTABLE_STATUSES.has(wf)) {
    throw new AppError(
      403,
      'LPO_NOT_FULLY_APPROVED',
      `LPO ${po.poNumber} cannot be printed yet. Current step: "${LPO_STATUS_PLAIN_LABELS[wf]}". Finance, Manager, Director approval and Finance release must finish first.`
    );
  }
  return wf;
}

export function assertCanSendLpoToSupplier(
  po: {
    poNumber: string;
    workflowStatus?: LpoWorkflowStatus | null;
    status?: PurchaseOrderStatus | null;
    docStatus?: DocumentStatus | null;
    rejectionReason?: string | null;
    sentToSupplierAt?: Date | string | null;
    directorApprovedAt?: Date | null;
    releasedToProcurementAt?: Date | null;
    supplierDispatches?: unknown;
  },
  targetSupplierId?: string
): LpoWorkflowStatus {
  const wf = resolveLpoWorkflowStatus(po);
  if (
    wf === LpoWorkflowStatus.GOODS_RECEIVED ||
    wf === LpoWorkflowStatus.CLOSED_PAID
  ) {
    throw new AppError(
      409,
      'LPO_ALREADY_RECEIVED',
      `LPO ${po.poNumber} has already been received by Store and cannot be sent again.`
    );
  }
  if (targetSupplierId) {
    if (
      wf !== LpoWorkflowStatus.READY_TO_SEND_SUPPLIER &&
      wf !== LpoWorkflowStatus.SENT_TO_SUPPLIER &&
      wf !== LpoWorkflowStatus.PARTIALLY_RECEIVED
    ) {
      throw new AppError(
        403,
        'LPO_NOT_RELEASED_TO_PROCUREMENT',
        `LPO ${po.poNumber} cannot be sent to a supplier yet. Current step: "${LPO_STATUS_PLAIN_LABELS[wf]}". All approvals (Finance, Manager, Director) and Finance release must complete first.`
      );
    }
    const dispatches = Array.isArray(po.supplierDispatches)
      ? (po.supplierDispatches as Array<{ supplierId?: string }>)
      : [];
    if (dispatches.some((d) => d.supplierId === targetSupplierId)) {
      throw new AppError(
        409,
        'SUPPLIER_ALREADY_SENT',
        `Supplier section on LPO ${po.poNumber} was already sent to that supplier.`
      );
    }
    return wf;
  }
  if (wf === LpoWorkflowStatus.SENT_TO_SUPPLIER) {
    throw new AppError(
      409,
      'LPO_ALREADY_SENT',
      `LPO ${po.poNumber} has already been sent to the supplier. Wait for Store to receive the meat (GRN).`
    );
  }
  if (wf === LpoWorkflowStatus.PARTIALLY_RECEIVED) {
    throw new AppError(
      409,
      'LPO_ALREADY_RECEIVED',
      `LPO ${po.poNumber} has already been received by Store and cannot be sent again.`
    );
  }
  if (wf !== LpoWorkflowStatus.READY_TO_SEND_SUPPLIER) {
    throw new AppError(
      403,
      'LPO_NOT_RELEASED_TO_PROCUREMENT',
      `LPO ${po.poNumber} cannot be sent to the supplier yet. Current step: "${LPO_STATUS_PLAIN_LABELS[wf]}". All approvals (Finance, Manager, Director) and Finance release must complete first.`
    );
  }
  return wf;
}

export function assertCanRecordGrn(po: {
  poNumber: string;
  workflowStatus?: LpoWorkflowStatus | null;
  status?: PurchaseOrderStatus | null;
  docStatus?: DocumentStatus | null;
  rejectionReason?: string | null;
  sentToSupplierAt?: Date | string | null;
}): LpoWorkflowStatus {
  const wf = resolveLpoWorkflowStatus(po);
  if (wf === LpoWorkflowStatus.GOODS_RECEIVED || wf === LpoWorkflowStatus.CLOSED_PAID) {
    throw new AppError(
      409,
      'LPO_ALREADY_FULLY_RECEIVED',
      `All meat on LPO ${po.poNumber} has already been received into Store.`
    );
  }
  if (!LPO_RECEIVABLE_STATUSES.has(wf)) {
    throw new AppError(
      409,
      'LPO_NOT_SENT_TO_SUPPLIER',
      `Store cannot receive meat on LPO ${po.poNumber} yet. Current step: "${LPO_STATUS_PLAIN_LABELS[wf]}". Wait until Finance, Manager, and Director approve AND Procurement sends the LPO to the supplier.`
    );
  }
  return wf;
}

export function assertCanUploadInvoiceForPo(params: {
  poNumber: string;
  workflowStatus: LpoWorkflowStatus;
  grnCount: number;
}): void {
  if (params.workflowStatus === LpoWorkflowStatus.CLOSED_PAID) {
    throw new AppError(
      409,
      'LPO_ALREADY_PAID',
      `LPO ${params.poNumber} is already paid and closed.`
    );
  }
  if (!LPO_INVOICEABLE_STATUSES.has(params.workflowStatus) || params.grnCount <= 0) {
    throw new AppError(
      409,
      'GRN_REQUIRED_BEFORE_INVOICE',
      `Cannot upload a supplier bill for LPO ${params.poNumber} yet. Store must receive and weigh the meat (GRN) first. Current step: "${LPO_STATUS_PLAIN_LABELS[params.workflowStatus]}".`
    );
  }
}

export function assertCanCloseShortPo(po: {
  poNumber: string;
  workflowStatus?: LpoWorkflowStatus | null;
  status?: PurchaseOrderStatus | null;
  docStatus?: DocumentStatus | null;
  rejectionReason?: string | null;
  sentToSupplierAt?: Date | string | null;
}): LpoWorkflowStatus {
  const wf = resolveLpoWorkflowStatus(po);
  if (wf === LpoWorkflowStatus.GOODS_RECEIVED || wf === LpoWorkflowStatus.CLOSED_PAID) {
    throw new AppError(
      409,
      'LPO_ALREADY_RECEIVED',
      `LPO ${po.poNumber} delivery is already complete.`
    );
  }
  if (wf !== LpoWorkflowStatus.PARTIALLY_RECEIVED) {
    throw new AppError(
      409,
      'LPO_NOT_PARTIALLY_RECEIVED',
      `Only a partially delivered LPO (at least one GRN logged) can be short-closed. Current step: "${LPO_STATUS_PLAIN_LABELS[wf]}".`
    );
  }
  return wf;
}

export function assertCanRecordPoPayment(po: {
  poNumber: string;
  workflowStatus?: LpoWorkflowStatus | null;
  status?: PurchaseOrderStatus | null;
  docStatus?: DocumentStatus | null;
  rejectionReason?: string | null;
  sentToSupplierAt?: Date | string | null;
}): LpoWorkflowStatus {
  const wf = resolveLpoWorkflowStatus(po);
  if (wf === LpoWorkflowStatus.CLOSED_PAID) {
    throw new AppError(
      409,
      'LPO_ALREADY_PAID',
      `LPO ${po.poNumber} is already settled and closed.`
    );
  }
  if (wf === LpoWorkflowStatus.REJECTED) {
    throw new AppError(
      409,
      'LPO_REJECTED_CLOSED',
      `LPO ${po.poNumber} was rejected and cannot accept payments.`
    );
  }
  if (
    wf !== LpoWorkflowStatus.SENT_TO_SUPPLIER &&
    wf !== LpoWorkflowStatus.PARTIALLY_RECEIVED &&
    wf !== LpoWorkflowStatus.GOODS_RECEIVED
  ) {
    throw new AppError(
      409,
      'LPO_NOT_SENT_TO_SUPPLIER',
      `Cannot record a supplier payment for ${po.poNumber} before Procurement sends the approved LPO to the supplier. Current step: "${LPO_STATUS_PLAIN_LABELS[wf]}".`
    );
  }
  return wf;
}

export function computePoSettlementSummary(params: {
  orderedTotalKes: number;
  receivedValueKes: number;
  paidKes: number;
  workflowStatus: LpoWorkflowStatus;
  shortClosedAt?: Date | string | null;
}) {
  const orderedTotalKes = Number((params.orderedTotalKes || 0).toFixed(2));
  const receivedValueKes = Number((params.receivedValueKes || 0).toFixed(2));
  const paidKes = Number((params.paidKes || 0).toFixed(2));
  const isDeliveryComplete =
    params.workflowStatus === LpoWorkflowStatus.GOODS_RECEIVED ||
    params.workflowStatus === LpoWorkflowStatus.CLOSED_PAID ||
    Boolean(params.shortClosedAt);

  // Once delivery is complete (or short-closed), actual GRN value governs final settlement.
  // Before full delivery, allow advance/part payments up to max(ordered, received).
  const maxPayableCapKes = isDeliveryComplete
    ? receivedValueKes > 0
      ? receivedValueKes
      : orderedTotalKes
    : Math.max(orderedTotalKes, receivedValueKes);

  const settledTargetKes =
    isDeliveryComplete && receivedValueKes > 0 ? receivedValueKes : orderedTotalKes;
  const deliveredBalanceKes = Number((receivedValueKes - paidKes).toFixed(2));
  const remainingPayableKes = Number(Math.max(0, maxPayableCapKes - paidKes).toFixed(2));
  const advanceCreditKes = Number(Math.max(0, paidKes - receivedValueKes).toFixed(2));

  return {
    orderedTotalKes,
    receivedValueKes,
    paidKes,
    isDeliveryComplete,
    maxPayableCapKes,
    settledTargetKes,
    deliveredBalanceKes,
    remainingPayableKes,
    advanceCreditKes,
  };
}

export function assertCanSendGrnToProcurement(grn: {
  grnNumber: string;
  grnStatus?: GrnWorkflowStatus | null;
  stockPostedAt?: Date | string | null;
}): void {
  const status = grn.grnStatus ?? GrnWorkflowStatus.RECORDED;
  if (status === GrnWorkflowStatus.SENT_TO_PROCUREMENT) {
    throw new AppError(
      409,
      'GRN_ALREADY_SENT',
      `GRN ${grn.grnNumber} has already been sent to Procurement and is waiting for 3-way check.`
    );
  }
  if (status === GrnWorkflowStatus.PROCUREMENT_APPROVED) {
    throw new AppError(
      409,
      'GRN_ALREADY_APPROVED',
      `GRN ${grn.grnNumber} is already checked and approved by Procurement.`
    );
  }
  if (status !== GrnWorkflowStatus.RECORDED && status !== GrnWorkflowStatus.RETURNED_TO_STORE) {
    throw new AppError(
      409,
      'GRN_INVALID_STATUS',
      `GRN ${grn.grnNumber} cannot be sent to Procurement from status ${status}.`
    );
  }
}

export function assertCanProcurementCheckGrn(grn: {
  grnNumber: string;
  grnStatus?: GrnWorkflowStatus | null;
}): void {
  const status = grn.grnStatus ?? GrnWorkflowStatus.RECORDED;
  if (status !== GrnWorkflowStatus.SENT_TO_PROCUREMENT) {
    throw new AppError(
      409,
      'GRN_NOT_SENT_TO_PROCUREMENT',
      `No skipping steps: GRN ${grn.grnNumber} is currently "${GRN_STATUS_PLAIN_LABELS[status]}". Store Manager must send the GRN to Procurement first.`
    );
  }
}

export function assertCanCreateVoucherFromGrn(grn: {
  grnNumber: string;
  grnStatus?: GrnWorkflowStatus | null;
  invoiceMismatchFlag?: boolean | null;
  invoiceMismatchReason?: string | null;
  linkedSupplierInvoiceKes?: unknown;
  totalValueKes?: unknown;
}): void {
  if (grn.invoiceMismatchFlag) {
    throw new AppError(
      409,
      'INVOICE_MISMATCH_BLOCKED',
      `Payment is blocked on ${grn.grnNumber} because the supplier invoice differs from accepted GRN goods (${grn.invoiceMismatchReason || 'amount mismatch flagged'}). Resolve the mismatch before creating a payment voucher.`
    );
  }
  const status = grn.grnStatus ?? GrnWorkflowStatus.RECORDED;
  if (status !== GrnWorkflowStatus.PROCUREMENT_APPROVED) {
    throw new AppError(
      409,
      'GRN_NOT_PROCUREMENT_APPROVED',
      `No skipping steps: Cannot create Payment Voucher for ${grn.grnNumber} because its step is "${GRN_STATUS_PLAIN_LABELS[status]}". Procurement must check LPO, GRN & Invoice and approve first.`
    );
  }
  const grnVal = Number(grn.totalValueKes ?? 0);
  const invVal = grn.linkedSupplierInvoiceKes != null ? Number(grn.linkedSupplierInvoiceKes) : null;
  if (invVal !== null && Math.abs(invVal - grnVal) > 0.01) {
    throw new AppError(
      409,
      'INVOICE_MISMATCH_BLOCKED',
      `Payment blocked on ${grn.grnNumber}: Supplier invoice amount (KSh ${invVal.toLocaleString()}) must match accepted GRN value (KSh ${grnVal.toLocaleString()}).`
    );
  }
}

export function assertCanDecidePaymentVoucher(voucher: {
  voucherNumber: string;
  status: PaymentVoucherStatus;
  preparedById: string;
}, actorId: string, actorRole: Role): void {
  if (actorRole !== Role.ADMIN) {
    throw new AppError(
      403,
      'ADMIN_ONLY',
      `Only Admin can approve or reject Payment Voucher ${voucher.voucherNumber}.`
    );
  }
  if (voucher.preparedById === actorId) {
    throw new AppError(
      403,
      'SELF_APPROVAL_FORBIDDEN',
      `You cannot approve Payment Voucher ${voucher.voucherNumber} because you prepared it.`
    );
  }
  if (voucher.status !== PaymentVoucherStatus.PENDING_ADMIN_APPROVAL) {
    throw new AppError(
      409,
      'VOUCHER_ALREADY_DECIDED',
      `Payment Voucher ${voucher.voucherNumber} is already "${VOUCHER_STATUS_PLAIN_LABELS[voucher.status]}" and cannot be modified.`
    );
  }
}

export function assertCanPrintPaymentVoucher(voucher: {
  voucherNumber: string;
  status: PaymentVoucherStatus;
}): void {
  if (
    voucher.status !== PaymentVoucherStatus.ADMIN_APPROVED &&
    voucher.status !== PaymentVoucherStatus.PAID
  ) {
    throw new AppError(
      403,
      'VOUCHER_NOT_APPROVED',
      `No skipping steps: Payment Voucher ${voucher.voucherNumber} cannot be printed yet (${VOUCHER_STATUS_PLAIN_LABELS[voucher.status]}). Admin approval is required before printing.`
    );
  }
}

export function assertCanPayPaymentVoucher(voucher: {
  voucherNumber: string;
  status: PaymentVoucherStatus;
  printCount: number;
}): void {
  if (voucher.status === PaymentVoucherStatus.PAID) {
    throw new AppError(
      409,
      'VOUCHER_ALREADY_PAID',
      `Payment Voucher ${voucher.voucherNumber} is already marked Paid.`
    );
  }
  if (voucher.status === PaymentVoucherStatus.REJECTED) {
    throw new AppError(
      409,
      'VOUCHER_REJECTED',
      `Payment Voucher ${voucher.voucherNumber} was rejected by Admin and cannot be paid. Create a new corrected voucher.`
    );
  }
  if (voucher.status !== PaymentVoucherStatus.ADMIN_APPROVED) {
    throw new AppError(
      409,
      'ADMIN_APPROVAL_REQUIRED',
      `No skipping steps: Payment Voucher ${voucher.voucherNumber} cannot be paid before Admin approval.`
    );
  }
  if ((voucher.printCount ?? 0) < 1) {
    throw new AppError(
      409,
      'VOUCHER_PRINT_REQUIRED',
      `No skipping steps: Print and stamp Payment Voucher ${voucher.voucherNumber} before recording the payment.`
    );
  }
}

