import type {
  AccountCashSummary,
  GoodsReceivedNote,
  GrnWorkflowStatus,
  InvoiceWorkflowStatus,
  LpoWorkflowStatus,
  PaymentVoucher,
  PaymentVoucherStatus,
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
  SENT_TO_SUPPLIER: 'Awaiting delivery (Sent to supplier)',
  PARTIALLY_RECEIVED: 'Partially received at Store — Check GRN(s) for payment',
  GOODS_RECEIVED: 'Meat received at Store — Follow GRN → Procurement → Voucher → Admin → Paid',
  CLOSED_PAID: 'Paid & Closed in Full',
  SENT_BACK_TO_PROCUREMENT: 'Sent back — Fix & resend to Finance',
  REJECTED: 'Rejected & Closed',
};

export const GRN_STATUS_PLAIN_LABELS: Record<GrnWorkflowStatus, string> = {
  RECORDED: 'Recorded at Store (Stock added) — Print & send GRN to Procurement',
  SENT_TO_PROCUREMENT: 'GRN Waiting Procurement Review (LPO vs GRN vs Invoice)',
  RETURNED_TO_STORE: 'Returned to Store by Procurement — Fix details & resend',
  PROCUREMENT_APPROVED: 'GRN Approved by Procurement — Waiting Finance Payment Voucher',
};

export const VOUCHER_STATUS_PLAIN_LABELS: Record<PaymentVoucherStatus, string> = {
  PENDING_ADMIN_APPROVAL: 'Waiting Admin / Director approval',
  REJECTED: 'Rejected by Admin — Finance must prepare a corrected voucher',
  ADMIN_APPROVED: 'Approved by Admin (Locked) — Finance prints A4 voucher, stamps & pays',
  PAID: 'Paid (External Payment Recorded)',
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
    // Once a Store GRN exists for the LPO, all post-delivery review & payment follows
    // Store GRN -> Procurement 3-Way Check -> Payment Voucher (never LPO bill upload).
    const hasGrn = grns.some((g) => g.poId === po.id);
    if (hasGrn) return false;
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

export function resolveGrnStatus(grn: GoodsReceivedNote): GrnWorkflowStatus {
  if (grn.grnStatus) return grn.grnStatus;
  return 'RECORDED';
}

export function getGrnsReadyToSend(grns: GoodsReceivedNote[]): GoodsReceivedNote[] {
  return grns.filter((g) => {
    const st = resolveGrnStatus(g);
    return st === 'RECORDED' || st === 'RETURNED_TO_STORE';
  });
}

export function getGrnsReturnedToStore(grns: GoodsReceivedNote[]): GoodsReceivedNote[] {
  return grns.filter((g) => resolveGrnStatus(g) === 'RETURNED_TO_STORE');
}

export function getGrnsWaitingProcurement(grns: GoodsReceivedNote[]): GoodsReceivedNote[] {
  return grns.filter((g) => resolveGrnStatus(g) === 'SENT_TO_PROCUREMENT');
}

export function getGrnRemainingVoucherableKes(
  grn: GoodsReceivedNote,
  vouchers: PaymentVoucher[]
): number {
  const allocated = vouchers
    .filter((v) => v.grnId === grn.id && v.status !== 'REJECTED')
    .reduce((sum, v) => sum + Number(v.amountKes ?? 0), 0);
  return Math.max(0, Number((Number(grn.totalValueKes ?? 0) - allocated).toFixed(2)));
}

export function getGrnsApprovedForVoucher(
  grns: GoodsReceivedNote[],
  vouchers: PaymentVoucher[]
): GoodsReceivedNote[] {
  return grns.filter(
    (g) =>
      resolveGrnStatus(g) === 'PROCUREMENT_APPROVED' &&
      getGrnRemainingVoucherableKes(g, vouchers) > 0.01
  );
}

export function getVouchersPendingAdmin(vouchers: PaymentVoucher[]): PaymentVoucher[] {
  return vouchers.filter((v) => v.status === 'PENDING_ADMIN_APPROVAL');
}

export function getVouchersReadyToPay(vouchers: PaymentVoucher[]): PaymentVoucher[] {
  return vouchers.filter((v) => v.status === 'ADMIN_APPROVED');
}

export function getVouchersRejected(vouchers: PaymentVoucher[]): PaymentVoucher[] {
  return vouchers.filter((v) => v.status === 'REJECTED');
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
 * 10-STEP VISUAL PROGRESS TRACKER BUILDER (Unbundled Send -> Receive -> Pay)
 * ========================================================================== */

export interface PurchasingProgressStep {
  stepNumber: number;
  shortLabel: string;
  roleLabel: string;
  state: 'done' | 'current' | 'partial' | 'locked' | 'sent_back' | 'rejected';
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
  const poPaidKes = Number(po.paidKes ?? 0);

  // Map status through steps 1..7 first, then cleanly compute 8 (Send), 9 (GRN), 10 (Pay)
  const stepIndexByStatus: Record<LpoWorkflowStatus, number> = {
    DRAFT: 3,
    SENT_BACK_TO_PROCUREMENT: 3,
    PENDING_FINANCE_APPROVAL: 4,
    PENDING_MANAGER_APPROVAL: 5,
    PENDING_DIRECTOR_APPROVAL: 6,
    PENDING_FINANCE_RELEASE: 7,
    READY_TO_SEND_SUPPLIER: 8,
    SENT_TO_SUPPLIER: 9,
    PARTIALLY_RECEIVED: 9,
    GOODS_RECEIVED: 10,
    CLOSED_PAID: 11,
    REJECTED: -1,
  };

  const currentIdx = stepIndexByStatus[wf];

  const baseStateFor = (stepNum: number): PurchasingProgressStep['state'] => {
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

  const step8State: PurchasingProgressStep['state'] =
    wf === 'SENT_TO_SUPPLIER' ||
    wf === 'PARTIALLY_RECEIVED' ||
    wf === 'GOODS_RECEIVED' ||
    wf === 'CLOSED_PAID'
      ? 'done'
      : baseStateFor(8);

  const step9State: PurchasingProgressStep['state'] =
    wf === 'GOODS_RECEIVED' || wf === 'CLOSED_PAID'
      ? 'done'
      : wf === 'PARTIALLY_RECEIVED'
        ? 'partial'
        : baseStateFor(9);

  const step10State: PurchasingProgressStep['state'] =
    wf === 'CLOSED_PAID'
      ? 'done'
      : wf === 'REJECTED' || wf === 'SENT_BACK_TO_PROCUREMENT' || currentIdx < 8
        ? 'locked'
        : poPaidKes > 0 || Boolean(paidInv) || Boolean(approvedInv) || Boolean(pendingInv)
          ? 'partial'
          : wf === 'GOODS_RECEIVED'
            ? 'current'
            : 'locked';

  const step8Detail =
    step8State === 'done'
      ? po.sentToSupplierBy
        ? `Sent via ${po.supplierDispatchChannel ?? 'Verified'} by ${po.sentToSupplierBy}`
        : 'Sent to supplier'
      : wf === 'READY_TO_SEND_SUPPLIER'
        ? 'Print & send to supplier'
        : 'Locked until Finance Release';

  const step9Detail = po.shortClosedAt
    ? `Short-closed by ${po.shortClosedByName ?? 'Staff'}`
    : wf === 'PARTIALLY_RECEIVED'
      ? 'Part received — weigh balance or close short'
      : wf === 'GOODS_RECEIVED' || wf === 'CLOSED_PAID'
        ? 'Goods received into Store'
        : wf === 'SENT_TO_SUPPLIER'
          ? 'Waiting for Store GRN weighing'
          : 'Locked until LPO sent';

  const step10Detail =
    wf === 'CLOSED_PAID'
      ? 'Settled in full'
      : poPaidKes > 0
        ? `Part/Advance paid: KSh ${poPaidKes.toLocaleString()}`
        : approvedInv
          ? '3-way checked — awaiting Voucher / Pay'
          : pendingInv
            ? 'Invoice waiting Finance'
            : wf === 'GOODS_RECEIVED' || wf === 'PARTIALLY_RECEIVED'
              ? 'Follow GRN → Voucher → Paid'
              : wf === 'SENT_TO_SUPPLIER'
                ? 'Optional advance payment allowed'
                : 'Locked until LPO sent';

  return [
    {
      stepNumber: 1,
      shortLabel: 'Store Request',
      roleLabel: 'Store',
      state: baseStateFor(1),
      detail: linkedReq ? `${linkedReq.reqNumber} by ${linkedReq.requestedByName}` : 'Requested by Store',
    },
    {
      stepNumber: 2,
      shortLabel: 'Proc Review',
      roleLabel: 'Procurement',
      state: baseStateFor(2),
      detail: linkedReq?.reviewedByName ? `Approved by ${linkedReq.reviewedByName}` : 'Reviewed by Procurement',
    },
    {
      stepNumber: 3,
      shortLabel: 'LPO Made',
      roleLabel: 'Procurement',
      state: baseStateFor(3),
      detail:
        wf === 'SENT_BACK_TO_PROCUREMENT'
          ? `Sent back by ${po.sentBackByName ?? rolePlainLabel(po.sentBackByRole)}`
          : `Raised by ${po.createdBy}`,
    },
    {
      stepNumber: 4,
      shortLabel: 'Finance Funds',
      roleLabel: 'Finance',
      state: baseStateFor(4),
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
      state: baseStateFor(5),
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
      state: baseStateFor(6),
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
      state: baseStateFor(7),
      detail: po.releasedToProcurementByName
        ? `Released by ${po.releasedToProcurementByName}`
        : wf === 'PENDING_FINANCE_RELEASE'
          ? 'Finance releasing LPO to Procurement'
          : 'Locked until Director',
    },
    {
      stepNumber: 8,
      shortLabel: 'Send LPO',
      roleLabel: 'Procurement',
      state: step8State,
      detail: step8Detail,
    },
    {
      stepNumber: 9,
      shortLabel: 'Store GRN',
      roleLabel: 'Store',
      state: step9State,
      detail: step9Detail,
    },
    {
      stepNumber: 10,
      shortLabel: 'Supplier Pay',
      roleLabel: 'Finance',
      state: step10State,
      detail: step10Detail,
    },
  ];
}

