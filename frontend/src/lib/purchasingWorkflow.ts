import type {
  AccountCashSummary,
  GoodsReceivedNote,
  InvoiceWorkflowStatus,
  LpoWorkflowStatus,
  PurchaseOrder,
  RequisitionWorkflowStatus,
  RoleId,
  StockRequisition,
  SupplierInvoice,
} from '../types/domain';

/**
 * SINGLE SOURCE OF TRUTH (FRONTEND) — STRICT 8-STEP STOCK PURCHASING WORKFLOW
 *
 * Every counter, tab, daily reminder, inbox, step bar, and button lock reads from
 * these exact resolvers and selectors so counts and lists can NEVER disagree.
 */

export const LPO_ACTIVE_CASH_COMMITTED_STATUSES: ReadonlySet<LpoWorkflowStatus> = new Set([
  'PENDING_FINANCE_APPROVAL',
  'PENDING_MANAGER_APPROVAL',
  'PENDING_DIRECTOR_APPROVAL',
  'PENDING_FINANCE_RELEASE',
  'READY_TO_SEND_SUPPLIER',
  'SENT_TO_SUPPLIER',
  'PARTIALLY_RECEIVED',
  'GOODS_RECEIVED',
]);

export const LPO_PRINTABLE_STATUSES: ReadonlySet<LpoWorkflowStatus> = new Set([
  'READY_TO_SEND_SUPPLIER',
  'SENT_TO_SUPPLIER',
  'PARTIALLY_RECEIVED',
  'GOODS_RECEIVED',
  'CLOSED_PAID',
]);

export const LPO_RECEIVABLE_STATUSES: ReadonlySet<LpoWorkflowStatus> = new Set([
  'SENT_TO_SUPPLIER',
  'PARTIALLY_RECEIVED',
]);

export const LPO_INVOICEABLE_STATUSES: ReadonlySet<LpoWorkflowStatus> = new Set([
  'PARTIALLY_RECEIVED',
  'GOODS_RECEIVED',
]);

export function resolveRequisitionStatus(req: StockRequisition): RequisitionWorkflowStatus {
  if (req.workflowStatus) return req.workflowStatus;
  if (req.status === 'pending') return 'PENDING_PROCUREMENT';
  if (req.status === 'approved') return 'APPROVED_FOR_LPO';
  if (req.status === 'rejected') return 'REJECTED';
  if (req.status === 'completed') return 'LPO_CREATED';
  if (req.status === 'draft' && req.rejectionReason?.trim()) return 'SENT_BACK_TO_STORE';
  return 'DRAFT';
}

export function resolveLpoStatus(po: PurchaseOrder): LpoWorkflowStatus {
  if (po.workflowStatus) return po.workflowStatus;
  if (po.status === 'received') return 'GOODS_RECEIVED';
  if (po.status === 'partially_received') return 'PARTIALLY_RECEIVED';
  if (po.status === 'rejected' || po.docStatus === 'rejected') return 'REJECTED';
  if (po.docStatus === 'draft' && po.rejectionReason?.trim()) return 'SENT_BACK_TO_PROCUREMENT';
  if (po.docStatus === 'draft') return 'DRAFT';
  if (po.status === 'approved') {
    return po.sentToSupplierAt ? 'SENT_TO_SUPPLIER' : 'READY_TO_SEND_SUPPLIER';
  }
  return 'PENDING_FINANCE_APPROVAL';
}

export function resolveInvoiceStatus(inv: SupplierInvoice): InvoiceWorkflowStatus {
  if (inv.workflowStatus) return inv.workflowStatus;
  if (inv.paidAt || inv.status === 'completed') return 'PAID';
  if (inv.status === 'approved') return 'APPROVED_FOR_PAYMENT';
  if (inv.status === 'rejected') return 'REJECTED';
  if (inv.status === 'draft' && inv.rejectionReason?.trim()) return 'SENT_BACK_TO_PROCUREMENT';
  if (inv.status === 'draft') return 'DRAFT';
  return 'PENDING_FINANCE_APPROVAL';
}

export const REQ_PLAIN_LABELS: Record<RequisitionWorkflowStatus, string> = {
  DRAFT: 'Draft (Store)',
  PENDING_PROCUREMENT: 'Waiting for Procurement approval',
  SENT_BACK_TO_STORE: 'Sent back to Store — Fix & resend',
  APPROVED_FOR_LPO: 'Approved — Ready for Procurement to make LPO',
  LPO_CREATED: 'LPO created — In approval steps',
  FULFILLED: 'Meat received in Store',
  REJECTED: 'Rejected & Closed',
};

export const LPO_PLAIN_LABELS: Record<LpoWorkflowStatus, string> = {
  DRAFT: 'Draft (Procurement)',
  PENDING_FINANCE_APPROVAL: 'Waiting for Finance funds check',
  PENDING_MANAGER_APPROVAL: 'Finance approved — Waiting for Manager',
  PENDING_DIRECTOR_APPROVAL: 'Manager approved — Waiting for Director',
  PENDING_FINANCE_RELEASE: 'Director approved — Waiting Finance release',
  READY_TO_SEND_SUPPLIER: 'Released by Finance — Print & send to supplier',
  SENT_TO_SUPPLIER: 'Sent to supplier — Waiting for Store delivery',
  PARTIALLY_RECEIVED: 'Partially received at Store',
  GOODS_RECEIVED: 'Meat received at Store — Upload supplier bill',
  CLOSED_PAID: 'Paid & Closed',
  SENT_BACK_TO_PROCUREMENT: 'Sent back — Fix & resend to Finance',
  REJECTED: 'Rejected & Closed',
};

export const INV_PLAIN_LABELS: Record<InvoiceWorkflowStatus, string> = {
  DRAFT: 'Draft (Procurement)',
  PENDING_FINANCE_APPROVAL: 'Waiting for Finance payment approval',
  SENT_BACK_TO_PROCUREMENT: 'Sent back to Procurement — Fix & resend',
  APPROVED_FOR_PAYMENT: 'Approved — Waiting for Finance to pay',
  PAID: 'Paid & Closed',
  REJECTED: 'Rejected & Closed',
};

export function rolePlainLabel(role?: RoleId | string | null): string {
  switch (role) {
    case 'admin':
      return 'Director / CEO';
    case 'ops':
      return 'Manager';
    case 'finance':
      return 'Finance';
    case 'procurement':
      return 'Procurement';
    case 'store':
      return 'Store';
    case 'production':
      return 'Production';
    case 'cashier':
      return 'Cashier';
    case 'client':
      return 'Wholesale Client';
    default:
      return 'Staff';
  }
}

export function isLpoPrintable(po: PurchaseOrder): boolean {
  return LPO_PRINTABLE_STATUSES.has(resolveLpoStatus(po));
}

export function canLpoUploadInvoice(po: PurchaseOrder, grns: GoodsReceivedNote[]): boolean {
  const wf = resolveLpoStatus(po);
  if (!LPO_INVOICEABLE_STATUSES.has(wf)) return false;
  // Require at least one GRN logged (or grandfathered GOODS_RECEIVED legacy POs)
  const hasGrn = grns.some((g) => g.poId === po.id);
  return hasGrn || wf === 'GOODS_RECEIVED';
}

/* ============================================================================
 * UNIFIED SINGLE-SOURCE SELECTORS (used by Dashboard, Purchases, Store, Reminder)
 * ========================================================================== */

export function getRequisitionsWaitingProcurement(reqs: StockRequisition[]): StockRequisition[] {
  return reqs.filter((r) => resolveRequisitionStatus(r) === 'PENDING_PROCUREMENT');
}

export function getRequisitionsApprovedForLpo(reqs: StockRequisition[]): StockRequisition[] {
  return reqs.filter((r) => resolveRequisitionStatus(r) === 'APPROVED_FOR_LPO');
}

export function getRequisitionsSentBackToStore(reqs: StockRequisition[]): StockRequisition[] {
  return reqs.filter((r) => resolveRequisitionStatus(r) === 'SENT_BACK_TO_STORE');
}

export function getLposWaitingFinanceApproval(pos: PurchaseOrder[]): PurchaseOrder[] {
  return pos.filter((p) => resolveLpoStatus(p) === 'PENDING_FINANCE_APPROVAL');
}

export function getLposWaitingManagerApproval(pos: PurchaseOrder[]): PurchaseOrder[] {
  return pos.filter((p) => resolveLpoStatus(p) === 'PENDING_MANAGER_APPROVAL');
}

export function getLposWaitingDirectorApproval(pos: PurchaseOrder[]): PurchaseOrder[] {
  return pos.filter((p) => resolveLpoStatus(p) === 'PENDING_DIRECTOR_APPROVAL');
}

export function getLposWaitingFinanceRelease(pos: PurchaseOrder[]): PurchaseOrder[] {
  return pos.filter((p) => resolveLpoStatus(p) === 'PENDING_FINANCE_RELEASE');
}

export function getLposReadyToSendSupplier(pos: PurchaseOrder[]): PurchaseOrder[] {
  return pos.filter((p) => resolveLpoStatus(p) === 'READY_TO_SEND_SUPPLIER');
}

export function getLposSentBackToProcurement(pos: PurchaseOrder[]): PurchaseOrder[] {
  return pos.filter((p) => resolveLpoStatus(p) === 'SENT_BACK_TO_PROCUREMENT');
}

export function getLposDraft(pos: PurchaseOrder[]): PurchaseOrder[] {
  return pos.filter((p) => resolveLpoStatus(p) === 'DRAFT');
}

export function getLposReadyForStoreGrn(pos: PurchaseOrder[]): PurchaseOrder[] {
  return pos.filter((p) => LPO_RECEIVABLE_STATUSES.has(resolveLpoStatus(p)));
}

export function getLposReadyForInvoiceUpload(
  pos: PurchaseOrder[],
  grns: GoodsReceivedNote[],
  invoices: SupplierInvoice[]
): PurchaseOrder[] {
  return pos.filter((po) => {
    if (!canLpoUploadInvoice(po, grns)) return false;
    const hasActiveOrPaidInv = invoices.some(
      (inv) => inv.poId === po.id && resolveInvoiceStatus(inv) !== 'REJECTED'
    );
    return !hasActiveOrPaidInv;
  });
}

export function getInvoicesWaitingFinanceApproval(invoices: SupplierInvoice[]): SupplierInvoice[] {
  return invoices.filter((i) => resolveInvoiceStatus(i) === 'PENDING_FINANCE_APPROVAL');
}

export function getInvoicesReadyToPay(invoices: SupplierInvoice[]): SupplierInvoice[] {
  return invoices.filter((i) => resolveInvoiceStatus(i) === 'APPROVED_FOR_PAYMENT');
}

export function getInvoicesSentBackToProcurement(invoices: SupplierInvoice[]): SupplierInvoice[] {
  return invoices.filter((i) => resolveInvoiceStatus(i) === 'SENT_BACK_TO_PROCUREMENT');
}

export function getInvoicesDraft(invoices: SupplierInvoice[]): SupplierInvoice[] {
  return invoices.filter((i) => resolveInvoiceStatus(i) === 'DRAFT');
}

/* ============================================================================
 * LIVE KSH FUNDS CHECK HELPER (mirrors backend checkLpoFundsAvailability)
 * ========================================================================== */

export interface LpoFundsSnapshot {
  hasCashAccountsConfigured: boolean;
  totalCashKes: number;
  committedOtherPosKes: number;
  availableForThisLpoKes: number;
  lpoTotalKes: number;
  shortfallKes: number;
  sufficient: boolean;
}

export function computeAvailableCashForLpo(
  cashSummary: AccountCashSummary | null,
  purchaseOrders: PurchaseOrder[],
  supplierInvoices: SupplierInvoice[],
  targetPo: PurchaseOrder
): LpoFundsSnapshot {
  if (!cashSummary || !cashSummary.hasCashAccountsConfigured) {
    return {
      hasCashAccountsConfigured: false,
      totalCashKes: 0,
      committedOtherPosKes: 0,
      availableForThisLpoKes: 0,
      lpoTotalKes: targetPo.totalKes,
      shortfallKes: targetPo.totalKes,
      sufficient: false,
    };
  }

  const paidByPo = new Map<string, number>();
  for (const inv of supplierInvoices) {
    if (resolveInvoiceStatus(inv) === 'PAID') {
      paidByPo.set(inv.poId, (paidByPo.get(inv.poId) ?? 0) + inv.amountKes);
    }
  }

  const lpoBudgetCreatedAtMs = cashSummary.lpoBudgetCreatedAt
    ? new Date(cashSummary.lpoBudgetCreatedAt).getTime()
    : null;

  const committedOtherPosKes = purchaseOrders
    .filter((p) => {
      if (p.id === targetPo.id) return false;
      if (!LPO_ACTIVE_CASH_COMMITTED_STATUSES.has(resolveLpoStatus(p))) return false;
      if (cashSummary.hasLpoBudgetAccount && lpoBudgetCreatedAtMs !== null) {
        const commitDateStr = p.financeApprovedAt ?? p.createdAt;
        if (commitDateStr && new Date(commitDateStr).getTime() < lpoBudgetCreatedAtMs) {
          return false;
        }
      }
      return true;
    })
    .reduce((sum, p) => {
      const paid = paidByPo.get(p.id) ?? 0;
      return sum + Math.max(0, p.totalKes - paid);
    }, 0);

  const lpoPoolKes = cashSummary.hasLpoBudgetAccount
    ? Number(cashSummary.lpoBudgetBalanceKes ?? 0)
    : cashSummary.totalCashKes;
  const netHeadroomKes = lpoPoolKes - committedOtherPosKes;
  const availableForThisLpoKes = Math.max(0, netHeadroomKes);
  const shortfallKes = Math.max(0, targetPo.totalKes - netHeadroomKes);

  return {
    hasCashAccountsConfigured: true,
    totalCashKes: lpoPoolKes,
    committedOtherPosKes,
    availableForThisLpoKes,
    lpoTotalKes: targetPo.totalKes,
    shortfallKes,
    sufficient: targetPo.totalKes <= netHeadroomKes + 0.01,
  };
}

/* ============================================================================
 * OPT-1: 8-STEP VISUAL PROGRESS TRACKER BUILDER
 * ========================================================================== */

export interface PurchasingProgressStep {
  stepNumber: number;
  shortLabel: string;
  roleLabel: string;
  state: 'done' | 'current' | 'locked' | 'sent_back' | 'rejected';
  detail?: string;
}

export function buildLpoProgressSteps(
  po: PurchaseOrder,
  linkedReq?: StockRequisition,
  poInvoices: SupplierInvoice[] = []
): PurchasingProgressStep[] {
  const wf = resolveLpoStatus(po);
  const paidInv = poInvoices.find((i) => resolveInvoiceStatus(i) === 'PAID');
  const approvedInv = poInvoices.find((i) => resolveInvoiceStatus(i) === 'APPROVED_FOR_PAYMENT');
  const pendingInv = poInvoices.find((i) => resolveInvoiceStatus(i) === 'PENDING_FINANCE_APPROVAL');

  // Map status to completed step index (1..8)
  const stepIndexByStatus: Record<LpoWorkflowStatus, number> = {
    DRAFT: 3,
    SENT_BACK_TO_PROCUREMENT: 3,
    PENDING_FINANCE_APPROVAL: 4,
    PENDING_MANAGER_APPROVAL: 5,
    PENDING_DIRECTOR_APPROVAL: 6,
    PENDING_FINANCE_RELEASE: 7,
    READY_TO_SEND_SUPPLIER: 8,
    SENT_TO_SUPPLIER: 8,
    PARTIALLY_RECEIVED: 8,
    GOODS_RECEIVED: 8,
    CLOSED_PAID: 9,
    REJECTED: -1,
  };

  const currentIdx = stepIndexByStatus[wf];

  const stateFor = (stepNum: number): PurchasingProgressStep['state'] => {
    if (wf === 'REJECTED') {
      if (stepNum <= 3) return 'done';
      if (stepNum === 4 && po.financeApprovedAt) return 'done';
      if (stepNum === 5 && po.managerApprovedAt) return 'done';
      return 'rejected';
    }
    if (wf === 'SENT_BACK_TO_PROCUREMENT') {
      if (stepNum <= 2) return 'done';
      if (stepNum === 3) return 'sent_back';
      return 'locked';
    }
    if (stepNum < currentIdx) return 'done';
    if (stepNum === currentIdx) return 'current';
    return 'locked';
  };

  let step8Detail = 'Send -> Receive -> Bill -> Pay';
  if (wf === 'READY_TO_SEND_SUPPLIER') step8Detail = 'Print & send to supplier';
  else if (wf === 'SENT_TO_SUPPLIER') step8Detail = 'Waiting for Store to receive meat';
  else if (wf === 'PARTIALLY_RECEIVED') step8Detail = 'Part received — upload bill or finish GRN';
  else if (wf === 'GOODS_RECEIVED') {
    if (approvedInv) step8Detail = 'Bill approved — waiting Finance payment';
    else if (pendingInv) step8Detail = 'Bill uploaded — waiting Finance approval';
    else step8Detail = 'Meat received — upload supplier bill';
  } else if (wf === 'CLOSED_PAID' || paidInv) {
    step8Detail = 'Meat received & supplier paid';
  }

  return [
    {
      stepNumber: 1,
      shortLabel: 'Store Request',
      roleLabel: 'Store',
      state: stateFor(1),
      detail: linkedReq ? `${linkedReq.reqNumber} by ${linkedReq.requestedByName}` : 'Requested by Store',
    },
    {
      stepNumber: 2,
      shortLabel: 'Proc Review',
      roleLabel: 'Procurement',
      state: stateFor(2),
      detail: linkedReq?.reviewedByName ? `Approved by ${linkedReq.reviewedByName}` : 'Reviewed by Procurement',
    },
    {
      stepNumber: 3,
      shortLabel: 'LPO Made',
      roleLabel: 'Procurement',
      state: stateFor(3),
      detail:
        wf === 'SENT_BACK_TO_PROCUREMENT'
          ? `Sent back by ${po.sentBackByName ?? rolePlainLabel(po.sentBackByRole)}`
          : `Raised by ${po.createdBy}`,
    },
    {
      stepNumber: 4,
      shortLabel: 'Finance Funds',
      roleLabel: 'Finance',
      state: stateFor(4),
      detail: po.financeApprovedByName
        ? `Approved by ${po.financeApprovedByName}`
        : wf === 'PENDING_FINANCE_APPROVAL'
          ? 'Checking available KSh cash'
          : 'Waiting Finance',
    },
    {
      stepNumber: 5,
      shortLabel: 'Manager',
      roleLabel: 'Manager',
      state: stateFor(5),
      detail: po.managerApprovedByName
        ? `Approved by ${po.managerApprovedByName}`
        : wf === 'PENDING_MANAGER_APPROVAL'
          ? 'Waiting Manager sign-off'
          : 'Locked until Finance',
    },
    {
      stepNumber: 6,
      shortLabel: 'Director',
      roleLabel: 'Director',
      state: stateFor(6),
      detail: po.directorApprovedByName
        ? `Approved by ${po.directorApprovedByName}`
        : wf === 'PENDING_DIRECTOR_APPROVAL'
          ? 'Waiting Director sign-off'
          : 'Locked until Manager',
    },
    {
      stepNumber: 7,
      shortLabel: 'Fin Release',
      roleLabel: 'Finance',
      state: stateFor(7),
      detail: po.releasedToProcurementByName
        ? `Released by ${po.releasedToProcurementByName}`
        : wf === 'PENDING_FINANCE_RELEASE'
          ? 'Finance releasing LPO to Procurement'
          : 'Locked until Director',
    },
    {
      stepNumber: 8,
      shortLabel: 'Send & Pay',
      roleLabel: 'Proc / Store / Fin',
      state: wf === 'CLOSED_PAID' ? 'done' : stateFor(8),
      detail: step8Detail,
    },
  ];
}

