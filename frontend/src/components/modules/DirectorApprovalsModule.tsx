import {
  AlertTriangle,
  ArrowRight,
  Check,
  Clock,
  Landmark,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { victoriaApi } from '../../api/victoriaApi';
import { resolveLpoStatus, VOUCHER_STATUS_PLAIN_LABELS } from '../../lib/purchasingWorkflow';
import { useVictoriaStore } from '../../store/storeContext';
import type { MoneyRequestItem, MoneyRequestType, PaymentVoucher } from '../../types/domain';
import { formatKes, formatNairobiTime, getNairobiDateKey, resolveOptionId } from '../../utils/formatters';
import { ModalShell, StatusPill } from '../ui/MotionPrimitives';

const MONEY_TYPE_LABELS: Record<MoneyRequestType, string> = {
  SUPPLIER_PAYMENT: 'Supplier Payment',
  DEBT_PAYOUT: 'Debt / Refund Payout',
  WAGES: 'Staff Wages & Payroll',
  ACCOUNT_TRANSFER: 'Account-to-Account Transfer',
  LPO_TOPUP: 'LPO Budget Top-Up',
  PETTY_CASH_TOPUP: 'Petty Cash Top-Up',
  EXPENSE_PAYOUT: 'Operating Expense Payout',
  REVERSAL: 'Ledger Reversal (No Delete)',
};

const REQUEST_STATUS_TONE = {
  PENDING_DIRECTOR_APPROVAL: { label: 'Waiting Director Approval', tone: 'warning' as const },
  APPROVED: { label: 'Director Approved — Ready for Finance', tone: 'info' as const },
  EXECUTED: { label: 'Executed & Posted to Ledger', tone: 'success' as const },
  REJECTED: { label: 'Rejected by Director', tone: 'danger' as const },
};

export function DirectorApprovalsModule({ embedded = false }: { embedded?: boolean }) {
  const {
    sessionMode,
    role,
    liveUser,
    cashAccounts,
    cashSummary,
    supplierInvoices,
    purchaseOrders,
    grns,
    suppliers,
    branches,
    moneyRequests: bootstrapRequests,
    paymentVouchers,
    getSupplier,
    openDocument,
    decidePaymentVoucher,
    createMoneyRequest,
    decideMoneyRequest,
    executeMoneyRequest,
    refreshLiveData,
  } = useVictoriaStore();

  const isDirector = role === 'admin';
  const isFinance = role === 'finance';

  const [requests, setRequests] = useState<MoneyRequestItem[]>(bootstrapRequests);
  const [ledgerEntries, setLedgerEntries] = useState<
    Array<{
      id: string;
      entryType: string;
      referenceCode: string;
      amountKes: number;
      note?: string | null;
      createdByName?: string | null;
      createdAt: string;
    }>
  >([]);
  const [auditLogs, setAuditLogs] = useState<
    Array<{
      id: string;
      actorName: string;
      actorRole: string | null;
      action: string;
      summary: string;
      createdAt: string;
    }>
  >([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [statusTab, setStatusTab] = useState<'pending' | 'ready' | 'history' | 'ledger'>(
    isDirector ? 'pending' : 'ready'
  );

  // Finance New Request Form
  const [newOpen, setNewOpen] = useState(false);
  const [reqType, setReqType] = useState<MoneyRequestType>('ACCOUNT_TRANSFER');
  const [sourceAccountId, setSourceAccountId] = useState('');
  const [targetAccountId, setTargetAccountId] = useState('');
  const [supplierInvoiceId, setSupplierInvoiceId] = useState('');
  const [supplierPoId, setSupplierPoId] = useState('');
  const [paymentDate, setPaymentDate] = useState(() => getNairobiDateKey());
  const [amountKes, setAmountKes] = useState<number>(0);
  const [payeeName, setPayeeName] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'BANK' | 'MPESA' | 'CASH'>('BANK');
  const [paymentReference, setPaymentReference] = useState('');
  const [expenseCategory, setExpenseCategory] = useState('branch_ops');
  const [branchId] = useState('');
  const [reason, setReason] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  // Reject / Reversal Modals
  const [rejectTarget, setRejectTarget] = useState<MoneyRequestItem | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectVoucherTarget, setRejectVoucherTarget] = useState<PaymentVoucher | null>(null);
  const [rejectVoucherReason, setRejectVoucherReason] = useState('');
  const [reversalTarget, setReversalTarget] = useState<MoneyRequestItem | null>(null);
  const [reversalReason, setReversalReason] = useState('');
  const [execRefByReq, setExecRefByReq] = useState<Record<string, string>>({});

  useEffect(() => {
    setRequests(bootstrapRequests);
  }, [bootstrapRequests]);

  const loadFullFeed = useCallback(async () => {
    if (sessionMode !== 'live') return;
    setLoading(true);
    try {
      const res = await victoriaApi.fetchMoneyRequests();
      setRequests(res.moneyRequests);
      setLedgerEntries(res.ledgerEntries);
      setAuditLogs(res.auditLogs);
    } catch {
      // ignore initial load race; bootstrap list still displays
    } finally {
      setLoading(false);
    }
  }, [sessionMode]);

  useEffect(() => {
    void loadFullFeed();
  }, [loadFullFeed]);

  const accounts = cashSummary?.accounts ?? cashAccounts;
  const nonLpoSourceAccounts = useMemo(
    () => accounts.filter((a) => a.code !== 'LPO-BUDGET'),
    [accounts]
  );
  const effectiveSourceId = resolveOptionId(sourceAccountId, nonLpoSourceAccounts);
  const selectedSourceAcc = accounts.find((a) => a.id === effectiveSourceId);

  const lpoBudgetAcc = accounts.find(
    (a) => a.accountType === 'LPO_BUDGET' || a.code === 'LPO-BUDGET'
  );
  const pettyAcc = accounts.find((a) => a.code === 'PETTY-CASH');

  const payableInvoices = useMemo(
    () =>
      supplierInvoices.filter(
        (i) => i.workflowStatus === 'APPROVED_FOR_PAYMENT' && !i.paidAt
      ),
    [supplierInvoices]
  );

  const payableOrders = useMemo(
    () =>
      purchaseOrders.filter((p) => {
        const wf = resolveLpoStatus(p);
        return wf === 'SENT_TO_SUPPLIER' || wf === 'PARTIALLY_RECEIVED' || wf === 'GOODS_RECEIVED';
      }),
    [purchaseOrders]
  );

  const pendingList = useMemo(
    () => requests.filter((r) => r.status === 'PENDING_DIRECTOR_APPROVAL'),
    [requests]
  );
  const pendingVouchers = useMemo(
    () => paymentVouchers.filter((v) => v.status === 'PENDING_ADMIN_APPROVAL'),
    [paymentVouchers]
  );
  const approvedList = useMemo(
    () => requests.filter((r) => r.status === 'APPROVED'),
    [requests]
  );
  const historyList = useMemo(
    () => requests.filter((r) => r.status === 'EXECUTED' || r.status === 'REJECTED'),
    [requests]
  );

  const handleOpenNewModal = (presetType: MoneyRequestType = 'ACCOUNT_TRANSFER') => {
    setFormError(null);
    setReqType(presetType);
    const defaultSrc = nonLpoSourceAccounts[0]?.id ?? '';
    setSourceAccountId(defaultSrc);
    if (presetType === 'LPO_TOPUP' && lpoBudgetAcc) {
      setTargetAccountId(lpoBudgetAcc.id);
    } else if (presetType === 'PETTY_CASH_TOPUP' && pettyAcc) {
      setTargetAccountId(pettyAcc.id);
    } else {
      setTargetAccountId(accounts.find((a) => a.id !== defaultSrc)?.id ?? '');
    }
    const firstInv = payableInvoices[0];
    const firstPo = payableOrders[0];
    setSupplierInvoiceId(firstInv?.id ?? '');
    setSupplierPoId(firstInv?.poId ?? firstPo?.id ?? '');
    setPaymentDate(getNairobiDateKey());
    if (presetType === 'SUPPLIER_PAYMENT') {
      if (firstInv) {
        setAmountKes(Math.max(0, firstInv.amountKes - (firstInv.paidKes ?? 0)));
      } else if (firstPo) {
        const recVal = firstPo.receivedValueKes ?? grns.filter((g) => g.poId === firstPo.id).reduce((s, g) => s + g.totalValueKes, 0);
        const target = recVal > 0 ? recVal : firstPo.totalKes;
        setAmountKes(Math.max(0, target - (firstPo.paidKes ?? 0)));
      } else {
        setAmountKes(0);
      }
    } else {
      setAmountKes(0);
    }
    setPayeeName('');
    setPaymentReference('');
    setReason('');
    setNewOpen(true);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!isFinance) {
      setFormError('Only Finance & Accounts submits outgoing payment or transfer requests.');
      return;
    }

    const effectiveAmt = Number(amountKes.toFixed(2));

    if (!Number.isFinite(effectiveAmt) || effectiveAmt <= 0) {
      setFormError('Enter a valid amount greater than KSh 0.');
      return;
    }
    if (selectedSourceAcc && effectiveAmt > selectedSourceAcc.balanceKes + 0.01) {
      setFormError(
        `Amount ${formatKes(effectiveAmt)} exceeds ${selectedSourceAcc.name} balance (${formatKes(selectedSourceAcc.balanceKes)}).`
      );
      return;
    }

    setBusyId('create');
    try {
      const targetId =
        reqType === 'LPO_TOPUP'
          ? lpoBudgetAcc?.id
          : reqType === 'PETTY_CASH_TOPUP'
            ? pettyAcc?.id
            : reqType === 'ACCOUNT_TRANSFER'
              ? targetAccountId
              : undefined;

      const res = await createMoneyRequest({
        requestType: reqType,
        sourceAccountId: effectiveSourceId,
        targetAccountId: targetId,
        amountKes: effectiveAmt,
        reason: reason.trim(),
        ...(payeeName.trim() ? { payeeName: payeeName.trim() } : {}),
        ...(reqType === 'SUPPLIER_PAYMENT'
          ? {
              ...(supplierInvoiceId ? { supplierInvoiceId } : {}),
              ...(supplierPoId || supplierInvoices.find((i) => i.id === supplierInvoiceId)?.poId
                ? { purchaseOrderId: supplierPoId || supplierInvoices.find((i) => i.id === supplierInvoiceId)?.poId }
                : {}),
              ...(paymentDate ? { paymentDate } : {}),
              paymentMethod,
              ...(paymentReference.trim() ? { paymentReference: paymentReference.trim() } : {}),
            }
          : {}),
        ...(reqType === 'EXPENSE_PAYOUT'
          ? { expenseCategory, branchId: resolveOptionId(branchId, branches) }
          : {}),
      });
      if (!res.ok) {
        setFormError(res.message);
        return;
      }
      setNewOpen(false);
      await loadFullFeed();
    } finally {
      setBusyId(null);
    }
  };

  const handleDirectorApprove = async (item: MoneyRequestItem) => {
    setBusyId(item.id);
    try {
      await decideMoneyRequest(item.id, 'APPROVED');
      await loadFullFeed();
    } finally {
      setBusyId(null);
    }
  };

  const handleDirectorRejectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget) return;
    setBusyId(rejectTarget.id);
    try {
      const res = await decideMoneyRequest(rejectTarget.id, 'REJECTED', rejectReason.trim());
      if (res.ok) {
        setRejectTarget(null);
        setRejectReason('');
        await loadFullFeed();
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleFinanceExecute = async (item: MoneyRequestItem) => {
    setBusyId(item.id);
    try {
      const customRef = execRefByReq[item.id]?.trim();
      await executeMoneyRequest(item.id, {
        ...(customRef ? { paymentReference: customRef } : {}),
      });
      await loadFullFeed();
    } finally {
      setBusyId(null);
    }
  };

  const handleReversalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reversalTarget) return;
    setBusyId(reversalTarget.id);
    try {
      const res = await createMoneyRequest({
        requestType: 'REVERSAL',
        amountKes: reversalTarget.amountKes,
        reason: reversalReason.trim(),
        reversalOfRequestId: reversalTarget.id,
      });
      if (res.ok) {
        setReversalTarget(null);
        setReversalReason('');
        await loadFullFeed();
      }
    } finally {
      setBusyId(null);
    }
  };

  const renderRequestCard = (item: MoneyRequestItem) => {
    const meta = REQUEST_STATUS_TONE[item.status] ?? { label: item.status, tone: 'neutral' as const };
    const isSelfCreated = Boolean(liveUser?.id && item.requestedById === liveUser.id);
    const canDirectorDecide =
      isDirector && item.status === 'PENDING_DIRECTOR_APPROVAL' && !isSelfCreated;
    const canFinanceExecute = isFinance && item.status === 'APPROVED';
    const canRequestReversal = isFinance && item.status === 'EXECUTED' && item.requestType !== 'REVERSAL';

    return (
      <div
        key={item.id}
        className="vb-card rounded-2xl p-4 sm:p-5 space-y-3 border"
        style={{
          borderColor:
            item.status === 'PENDING_DIRECTOR_APPROVAL' && isDirector
              ? 'var(--vb-accent)'
              : item.status === 'APPROVED' && isFinance
                ? 'var(--vb-info)'
                : 'var(--vb-line)',
        }}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-display text-base font-bold">{item.requestNumber}</span>
              <StatusPill label={MONEY_TYPE_LABELS[item.requestType] ?? item.requestType} tone="neutral" />
              <StatusPill label={meta.label} tone={meta.tone} />
            </div>
            <p className="text-xs font-medium" style={{ color: 'var(--vb-text)' }}>
              {item.sourceAccount ? `${item.sourceAccount.name}` : 'Ledger Adjustment'}
              {item.targetAccount ? ` -> ${item.targetAccount.name}` : item.payeeName ? ` -> ${item.payeeName}` : ''}
            </p>
            <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
              Reason: <strong>{item.reason}</strong>
            </p>
          </div>
          <div className="text-left sm:text-right">
            <p className="font-display text-2xl font-bold tabular-nums" style={{ color: 'var(--vb-gold)' }}>
              {formatKes(item.amountKes)}
            </p>
            <p className="text-[11px]" style={{ color: 'var(--vb-text-muted)' }}>
              Requested by {item.requestedByName} · {formatNairobiTime(item.requestedAt)}
            </p>
          </div>
        </div>

        {/* Trail Timeline */}
        <div
          className="grid grid-cols-1 sm:grid-cols-3 gap-2 p-2.5 rounded-xl text-[11px]"
          style={{ backgroundColor: 'var(--vb-bg-elevated)' }}
        >
          <div>
            <span className="font-bold">1. Finance Request:</span> {item.requestedByName}
          </div>
          <div>
            <span className="font-bold">2. Director Decision:</span>{' '}
            {item.directorDecisionByName
              ? `${item.directorDecisionByName} (${item.status === 'REJECTED' ? 'Rejected' : 'Approved'} ${formatNairobiTime(item.directorDecisionAt ?? '')})`
              : 'Pending Director'}
          </div>
          <div>
            <span className="font-bold">3. Finance Execute:</span>{' '}
            {item.executedByName
              ? `${item.executedByName} (${formatNairobiTime(item.executedAt ?? '')})`
              : item.status === 'REJECTED'
                ? 'Blocked (Rejected)'
                : 'Awaiting execution'}
          </div>
        </div>

        {item.rejectionReason && (
          <div
            className="p-2.5 rounded-xl border text-xs font-medium flex items-start gap-2"
            style={{
              backgroundColor: 'var(--vb-danger-soft)',
              borderColor: 'var(--vb-danger)',
              color: 'var(--vb-danger)',
            }}
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>Rejection reason: {item.rejectionReason}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="text-[11px]" style={{ color: 'var(--vb-text-muted)' }}>
            {item.status === 'PENDING_DIRECTOR_APPROVAL' && (
              <span className="inline-flex items-center gap-1">
                <Lock className="w-3.5 h-3.5" /> Zero money balance moved until Director approves &amp; Finance executes.
              </span>
            )}
            {item.status === 'APPROVED' && (
              <span className="inline-flex items-center gap-1" style={{ color: 'var(--vb-info)' }}>
                <ShieldCheck className="w-3.5 h-3.5" /> Director approved &amp; locked (cannot be edited or executed twice).
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isSelfCreated && item.status === 'PENDING_DIRECTOR_APPROVAL' && (
              <StatusPill label="Self-approval blocked" tone="neutral" />
            )}

            {canDirectorDecide && (
              <>
                <button
                  type="button"
                  disabled={busyId === item.id}
                  onClick={() => {
                    setRejectTarget(item);
                    setRejectReason('');
                  }}
                  className="px-3.5 py-1.5 rounded-full text-xs font-semibold border cursor-pointer disabled:opacity-45"
                  style={{ borderColor: 'var(--vb-danger)', color: 'var(--vb-danger)' }}
                >
                  <X className="w-3.5 h-3.5 inline mr-1" /> Reject with Reason
                </button>
                <button
                  type="button"
                  disabled={busyId === item.id}
                  onClick={() => void handleDirectorApprove(item)}
                  className="px-4 py-1.5 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                >
                  <Check className="w-3.5 h-3.5" />
                  {busyId === item.id ? 'Approving...' : 'Approve Outflow'}
                </button>
              </>
            )}

            {canFinanceExecute && (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={execRefByReq[item.id] ?? ''}
                  onChange={(e) =>
                    setExecRefByReq((prev) => ({ ...prev, [item.id]: e.target.value }))
                  }
                  placeholder="Optional Bank/M-Pesa Ref"
                  className="px-3 py-1.5 rounded-xl border text-xs w-44"
                  style={{
                    backgroundColor: 'var(--vb-bg-elevated)',
                    borderColor: 'var(--vb-line)',
                    color: 'var(--vb-text)',
                  }}
                />
                <button
                  type="button"
                  disabled={busyId === item.id}
                  onClick={() => void handleFinanceExecute(item)}
                  className="px-4 py-1.5 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                >
                  <ArrowRight className="w-3.5 h-3.5" />
                  {busyId === item.id ? 'Executing...' : 'Execute & Post Payment'}
                </button>
              </div>
            )}

            {canRequestReversal && (
              <button
                type="button"
                disabled={busyId === item.id}
                onClick={() => {
                  setReversalTarget(item);
                  setReversalReason('');
                }}
                className="px-3.5 py-1.5 rounded-full text-xs font-semibold border cursor-pointer disabled:opacity-45 inline-flex items-center gap-1.5"
                style={{ borderColor: 'var(--vb-line-gold)', color: 'var(--vb-gold)' }}
              >
                <RotateCcw className="w-3.5 h-3.5" /> Request Reversal
              </button>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className={embedded ? 'space-y-4' : 'space-y-6'}>
      {/* Header & Account Balances */}
      <section className="vb-card-gold rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p
              className="text-[11px] font-bold uppercase tracking-wider"
              style={{ color: 'var(--vb-gold)' }}
            >
              3-Stage Treasury Control: Finance Requests -&gt; Director Approves -&gt; Finance Executes
            </p>
            <h2 className="font-display text-xl font-bold mt-0.5">
              {isDirector ? 'Pending Director Approvals & Audit Ledger' : 'Outgoing Payments, Transfers & LPO Top-Ups'}
            </h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--vb-text-muted)' }}>
              Zero balances change before Director approval. Approved requests cannot be edited or executed twice. No deletion — use approval-gated reversals.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                void refreshLiveData();
                void loadFullFeed();
              }}
              className="px-3 py-2 text-xs vb-btn-secondary inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
            </button>
            {isFinance && (
              <button
                type="button"
                onClick={() => handleOpenNewModal('ACCOUNT_TRANSFER')}
                className="px-4 py-2 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" /> New Outflow / Transfer Request
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          {accounts.map((acc) => (
            <div
              key={acc.id}
              className="rounded-xl p-3 border"
              style={{
                backgroundColor: 'var(--vb-bg-elevated)',
                borderColor:
                  acc.code === 'LPO-BUDGET' ? 'var(--vb-line-gold)' : 'var(--vb-line)',
              }}
            >
              <div className="flex items-center justify-between gap-1 text-[10px] font-bold uppercase" style={{ color: 'var(--vb-text-muted)' }}>
                <span>{acc.code}</span>
                <Landmark className="w-3.5 h-3.5" />
              </div>
              <p className="text-xs font-semibold truncate mt-0.5">{acc.name}</p>
              <p className="font-display text-lg font-bold tabular-nums mt-1" style={{ color: 'var(--vb-gold)' }}>
                {formatKes(acc.balanceKes)}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Filter Tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          { id: 'pending' as const, label: `Pending Director (${pendingList.length + pendingVouchers.length})` },
          { id: 'ready' as const, label: `Approved Ready to Execute (${approvedList.length})` },
          { id: 'history' as const, label: `Executed & Rejected (${historyList.length})` },
          { id: 'ledger' as const, label: `Ledger & Audit Trail (${ledgerEntries.length})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setStatusTab(t.id)}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer ${
              statusTab === t.id
                ? 'bg-[var(--vb-accent)] text-white'
                : 'bg-[var(--vb-panel-solid)] border border-[var(--vb-line-strong)] text-[var(--vb-text)]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Lists */}
      {statusTab === 'pending' && (
        <div className="space-y-4">
          {pendingVouchers.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 px-1">
                <h3 className="text-xs font-extrabold uppercase tracking-wider" style={{ color: 'var(--vb-gold)' }}>
                  Supplier Payment Vouchers Waiting Admin / Director Approval ({pendingVouchers.length})
                </h3>
              </div>
              {pendingVouchers.map((v) => {
                const sup = getSupplier(v.supplierId);
                const po = purchaseOrders.find((p) => p.id === v.poId);
                const grn = grns.find((g) => g.id === v.grnId);
                return (
                  <div
                    key={v.id}
                    className="vb-card-solid rounded-2xl p-4 space-y-2.5 border"
                    style={{ borderColor: 'var(--vb-line-gold)' }}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-bold text-sm">{v.voucherNumber}</span>
                          <StatusPill label={VOUCHER_STATUS_PLAIN_LABELS[v.status]} tone="warning" />
                        </div>
                        <p className="text-xs font-bold mt-1">
                          {sup?.name ?? 'Supplier'} · LPO {po?.poNumber ?? v.poId} · GRN {grn?.grnNumber ?? v.grnId}
                        </p>
                        <p className="text-[11px]" style={{ color: 'var(--vb-text-muted)' }}>
                          Method: <strong>{v.paymentMethod}</strong> · Prepared by {v.preparedByName} · Invoice{' '}
                          <span className="font-mono">{v.supplierInvoiceRef || 'Matched on GRN'}</span>
                        </p>
                      </div>
                      <p className="font-display text-lg font-extrabold tabular-nums" style={{ color: 'var(--vb-gold)' }}>
                        {formatKes(v.amountKes)}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => openDocument({ kind: 'payment_voucher', voucherId: v.id })}
                        className="px-3 py-1.5 rounded-full text-xs font-semibold border cursor-pointer"
                        style={{ borderColor: 'var(--vb-line-strong)' }}
                      >
                        Preview A4 Voucher
                      </button>
                      {isDirector && (
                        <>
                          <button
                            type="button"
                            disabled={busyId === v.id}
                            onClick={() => {
                              setRejectVoucherReason('');
                              setRejectVoucherTarget(v);
                            }}
                            className="px-3.5 py-1.5 rounded-full text-xs font-semibold border cursor-pointer disabled:opacity-45"
                            style={{ borderColor: 'var(--vb-danger)', color: 'var(--vb-danger)' }}
                          >
                            <X className="w-3.5 h-3.5 inline mr-1" /> Reject with Reason
                          </button>
                          <button
                            type="button"
                            disabled={busyId === v.id}
                            onClick={async () => {
                              setBusyId(v.id);
                              try {
                                await decidePaymentVoucher(v.id, 'APPROVED');
                              } finally {
                                setBusyId(null);
                              }
                            }}
                            className="px-4 py-1.5 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                          >
                            <Check className="w-3.5 h-3.5" />
                            Approve Voucher (Lock &amp; Print)
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {pendingList.length === 0 && pendingVouchers.length === 0 ? (
            <div className="vb-card rounded-2xl p-8 text-center text-xs" style={{ color: 'var(--vb-text-muted)' }}>
              No money requests or payment vouchers waiting for Director approval right now.
            </div>
          ) : (
            pendingList.map(renderRequestCard)
          )}
        </div>
      )}

      {statusTab === 'ready' && (
        <div className="space-y-3">
          {approvedList.length === 0 ? (
            <div className="vb-card rounded-2xl p-8 text-center text-xs" style={{ color: 'var(--vb-text-muted)' }}>
              No Director-approved money requests awaiting Finance execution right now.
            </div>
          ) : (
            approvedList.map(renderRequestCard)
          )}
        </div>
      )}

      {statusTab === 'history' && (
        <div className="space-y-3">
          {historyList.length === 0 ? (
            <div className="vb-card rounded-2xl p-8 text-center text-xs" style={{ color: 'var(--vb-text-muted)' }}>
              No executed or rejected money requests recorded yet.
            </div>
          ) : (
            historyList.map(renderRequestCard)
          )}
        </div>
      )}

      {statusTab === 'ledger' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="vb-card rounded-2xl overflow-hidden">
            <div className="px-4 py-3 border-b text-xs font-bold" style={{ borderColor: 'var(--vb-line)' }}>
              Immutable Financial Ledger (No Deletions)
            </div>
            <div className="divide-y max-h-[420px] overflow-y-auto" style={{ borderColor: 'var(--vb-line)' }}>
              {ledgerEntries.map((le) => (
                <div key={le.id} className="px-4 py-2.5 text-xs flex items-center justify-between gap-2">
                  <div>
                    <div className="font-bold">
                      {le.referenceCode} · {le.entryType}
                    </div>
                    <div className="text-[11px]" style={{ color: 'var(--vb-text-muted)' }}>
                      {le.note} {le.createdByName ? `(${le.createdByName})` : ''}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-bold tabular-nums">{formatKes(le.amountKes)}</div>
                    <div className="text-[10px]" style={{ color: 'var(--vb-text-muted)' }}>
                      {formatNairobiTime(le.createdAt)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="vb-card rounded-2xl overflow-hidden">
            <div className="px-4 py-3 border-b text-xs font-bold" style={{ borderColor: 'var(--vb-line)' }}>
              Treasury &amp; Approvals Audit Log
            </div>
            <div className="divide-y max-h-[420px] overflow-y-auto" style={{ borderColor: 'var(--vb-line)' }}>
              {auditLogs.map((a) => (
                <div key={a.id} className="px-4 py-2.5 text-xs space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold">{a.action}</span>
                    <span className="text-[10px]" style={{ color: 'var(--vb-text-muted)' }}>
                      {formatNairobiTime(a.createdAt)}
                    </span>
                  </div>
                  <p className="text-[11px]">{a.summary}</p>
                  <p className="text-[10px]" style={{ color: 'var(--vb-text-muted)' }}>
                    Actor: {a.actorName} ({a.actorRole ?? 'SYSTEM'})
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* New Outflow / Transfer Request Modal */}
      <ModalShell
        open={newOpen}
        onClose={() => setNewOpen(false)}
        title="New Money Outflow / Transfer Request"
        subtitle="Requires Director approval before any account balance can move."
      >
        <form onSubmit={handleCreateSubmit} className="space-y-4">
          {formError && (
            <div
              className="p-3 rounded-xl border text-xs font-medium"
              style={{
                backgroundColor: 'var(--vb-danger-soft)',
                borderColor: 'var(--vb-danger)',
                color: 'var(--vb-danger)',
              }}
            >
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Request Type</label>
              <select
                value={reqType}
                onChange={(e) => {
                  const next = e.target.value as MoneyRequestType;
                  setReqType(next);
                  if (next === 'LPO_TOPUP' && lpoBudgetAcc) setTargetAccountId(lpoBudgetAcc.id);
                  if (next === 'PETTY_CASH_TOPUP' && pettyAcc) setTargetAccountId(pettyAcc.id);
                  if (next === 'SUPPLIER_PAYMENT') {
                    const inv = payableInvoices[0];
                    const po = payableOrders[0];
                    if (inv) {
                      setSupplierInvoiceId(inv.id);
                      setSupplierPoId(inv.poId);
                      setAmountKes(Math.max(0, inv.amountKes - (inv.paidKes ?? 0)));
                    } else if (po) {
                      setSupplierInvoiceId('');
                      setSupplierPoId(po.id);
                      const recVal = po.receivedValueKes ?? grns.filter((g) => g.poId === po.id).reduce((s, g) => s + g.totalValueKes, 0);
                      setAmountKes(Math.max(0, (recVal > 0 ? recVal : po.totalKes) - (po.paidKes ?? 0)));
                    }
                  }
                }}
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              >
                <option value="ACCOUNT_TRANSFER">Account Transfer</option>
                <option value="LPO_TOPUP">LPO Budget Top-Up</option>
                <option value="PETTY_CASH_TOPUP">Petty Cash Top-Up</option>
                <option value="SUPPLIER_PAYMENT">Supplier Bill Payment</option>
                <option value="WAGES">Wages &amp; Payroll</option>
                <option value="DEBT_PAYOUT">Debt / Refund Payout</option>
                <option value="EXPENSE_PAYOUT">Operating Expense Payout</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Source Account (Must Cover Amount)</label>
              <select
                value={effectiveSourceId}
                onChange={(e) => setSourceAccountId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              >
                {nonLpoSourceAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({formatKes(a.balanceKes)})
                  </option>
                ))}
              </select>
            </div>

            {reqType === 'ACCOUNT_TRANSFER' && (
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold mb-1">Destination Account</label>
                <select
                  value={targetAccountId}
                  onChange={(e) => setTargetAccountId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border text-sm"
                  style={{
                    backgroundColor: 'var(--vb-bg-elevated)',
                    borderColor: 'var(--vb-line)',
                    color: 'var(--vb-text)',
                  }}
                >
                  {accounts
                    .filter((a) => a.id !== effectiveSourceId)
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({formatKes(a.balanceKes)})
                      </option>
                    ))}
                </select>
              </div>
            )}

            {reqType === 'SUPPLIER_PAYMENT' && (
              <>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold mb-1">
                    Purchase Order (For Advance / Direct LPO Payment)
                  </label>
                  <select
                    value={supplierPoId}
                    onChange={(e) => {
                      const nextPoId = e.target.value;
                      setSupplierPoId(nextPoId);
                      setSupplierInvoiceId('');
                      const po = payableOrders.find((p) => p.id === nextPoId);
                      if (po) {
                        const recVal = po.receivedValueKes ?? grns.filter((g) => g.poId === po.id).reduce((s, g) => s + g.totalValueKes, 0);
                        const cap = recVal > 0 && resolveLpoStatus(po) === 'GOODS_RECEIVED' ? recVal : po.totalKes;
                        setAmountKes(Math.max(0, cap - (po.paidKes ?? 0)));
                      }
                    }}
                    className="w-full px-3 py-2 rounded-xl border text-sm"
                    style={{
                      backgroundColor: 'var(--vb-bg-elevated)',
                      borderColor: 'var(--vb-line)',
                      color: 'var(--vb-text)',
                    }}
                  >
                    <option value="">Select Purchase Order...</option>
                    {payableOrders.map((po) => {
                      const sup = suppliers.find((s) => s.id === po.supplierId);
                      const recVal = po.receivedValueKes ?? grns.filter((g) => g.poId === po.id).reduce((s, g) => s + g.totalValueKes, 0);
                      return (
                        <option key={po.id} value={po.id}>
                          {po.poNumber} · {sup?.name ?? 'Supplier'} · Ordered {formatKes(po.totalKes)}
                          {recVal > 0 ? ` / Received ${formatKes(recVal)}` : ''} · Paid {formatKes(po.paidKes ?? 0)}
                        </option>
                      );
                    })}
                  </select>
                </div>
                {payableInvoices.length > 0 && (
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold mb-1">
                      Or Link Approved Supplier Bill (Optional)
                    </label>
                    <select
                      value={supplierInvoiceId}
                      onChange={(e) => {
                        setSupplierInvoiceId(e.target.value);
                        const inv = payableInvoices.find((i) => i.id === e.target.value);
                        if (inv) {
                          setSupplierPoId(inv.poId);
                          setAmountKes(Math.max(0, inv.amountKes - (inv.paidKes ?? 0)));
                        }
                      }}
                      className="w-full px-3 py-2 rounded-xl border text-sm"
                      style={{
                        backgroundColor: 'var(--vb-bg-elevated)',
                        borderColor: 'var(--vb-line)',
                        color: 'var(--vb-text)',
                      }}
                    >
                      <option value="">Direct LPO payment (no bill linked)</option>
                      {payableInvoices.map((inv) => {
                        const sup = suppliers.find((s) => s.id === inv.supplierId);
                        const rem = Math.max(0, inv.amountKes - (inv.paidKes ?? 0));
                        return (
                          <option key={inv.id} value={inv.id}>
                            {inv.voucherNumber} · {sup?.name ?? 'Supplier'} · Remaining {formatKes(rem)}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                )}
                <div>
                  <label className="block text-xs font-semibold mb-1">Payment Date</label>
                  <input
                    type="date"
                    value={paymentDate}
                    onChange={(e) => setPaymentDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border text-sm"
                    style={{
                      backgroundColor: 'var(--vb-bg-elevated)',
                      borderColor: 'var(--vb-line)',
                      color: 'var(--vb-text)',
                    }}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Payment Method</label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value as 'BANK' | 'MPESA' | 'CASH')}
                    className="w-full px-3 py-2 rounded-xl border text-sm"
                    style={{
                      backgroundColor: 'var(--vb-bg-elevated)',
                      borderColor: 'var(--vb-line)',
                      color: 'var(--vb-text)',
                    }}
                  >
                    <option value="BANK">Bank EFT / RTGS</option>
                    <option value="MPESA">M-Pesa Paybill</option>
                    <option value="CASH">Cash</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold mb-1">Reference (M-Pesa / Bank Code)</label>
                  <input
                    type="text"
                    value={paymentReference}
                    onChange={(e) => setPaymentReference(e.target.value.toUpperCase())}
                    placeholder="KCB-EFT-..."
                    className="w-full px-3 py-2 rounded-xl border text-sm"
                    style={{
                      backgroundColor: 'var(--vb-bg-elevated)',
                      borderColor: 'var(--vb-line)',
                      color: 'var(--vb-text)',
                    }}
                  />
                </div>
              </>
            )}

            {(reqType === 'WAGES' || reqType === 'DEBT_PAYOUT' || reqType === 'EXPENSE_PAYOUT') && (
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold mb-1">Payee / Recipient</label>
                <input
                  type="text"
                  required
                  value={payeeName}
                  onChange={(e) => setPayeeName(e.target.value)}
                  placeholder="Staff payroll, supplier, or vendor name"
                  className="w-full px-3 py-2 rounded-xl border text-sm"
                  style={{
                    backgroundColor: 'var(--vb-bg-elevated)',
                    borderColor: 'var(--vb-line)',
                    color: 'var(--vb-text)',
                  }}
                />
              </div>
            )}

            {reqType === 'EXPENSE_PAYOUT' && (
              <div>
                <label className="block text-xs font-semibold mb-1">Expense Category</label>
                <select
                  value={expenseCategory}
                  onChange={(e) => setExpenseCategory(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border text-sm"
                  style={{
                    backgroundColor: 'var(--vb-bg-elevated)',
                    borderColor: 'var(--vb-line)',
                    color: 'var(--vb-text)',
                  }}
                >
                  <option value="branch_ops">Branch Operations</option>
                  <option value="cold_room_power">Cold Room Power</option>
                  <option value="reefer_fuel">Truck Fuel</option>
                  <option value="packaging">Packaging &amp; Trays</option>
                  <option value="veterinary_levy">Veterinary Levy</option>
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold mb-1">
                Amount (KSh) {reqType === 'SUPPLIER_PAYMENT' ? '(Part Payment Allowed)' : ''}
              </label>
              <input
                type="number"
                min={1}
                step="0.01"
                required
                value={amountKes || ''}
                onChange={(e) => setAmountKes(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border text-sm tabular-nums"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold mb-1">Reason / Purpose (Mandatory)</label>
              <input
                type="text"
                required
                minLength={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Explain what this movement pays for"
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setNewOpen(false)}
              className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busyId === 'create'}
              className="px-5 py-2 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              {busyId === 'create' ? 'Submitting...' : 'Submit for Director Approval'}
            </button>
          </div>
        </form>
      </ModalShell>

      {/* Reject Reason Modal */}
      <ModalShell
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        title={`Reject ${rejectTarget?.requestNumber ?? ''}`}
        subtitle="Enter a clear rejection reason for Finance."
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleDirectorRejectSubmit} className="space-y-3">
          <textarea
            required
            minLength={3}
            rows={3}
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            placeholder="Why is this money request rejected?"
            className="w-full px-3 py-2 rounded-xl border text-sm"
            style={{
              backgroundColor: 'var(--vb-bg-elevated)',
              borderColor: 'var(--vb-line)',
              color: 'var(--vb-text)',
            }}
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setRejectTarget(null)}
              className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busyId === rejectTarget?.id}
              className="px-4 py-2 rounded-full text-xs font-semibold text-white cursor-pointer"
              style={{ backgroundColor: 'var(--vb-danger)' }}
            >
              {busyId === rejectTarget?.id ? 'Rejecting...' : 'Confirm Reject'}
            </button>
          </div>
        </form>
      </ModalShell>

      {/* Reversal Request Modal */}
      <ModalShell
        open={Boolean(reversalTarget)}
        onClose={() => setReversalTarget(null)}
        title={`Request Reversal for ${reversalTarget?.requestNumber ?? ''}`}
        subtitle="Reversals do NOT delete original records and require Director approval + Finance execution."
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleReversalSubmit} className="space-y-3">
          <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
            Reversal Amount: <strong>{reversalTarget ? formatKes(reversalTarget.amountKes) : ''}</strong>
          </p>
          <textarea
            required
            minLength={5}
            rows={3}
            value={reversalReason}
            onChange={(e) => setReversalReason(e.target.value)}
            placeholder="Mandatory reason for reversing this executed transaction..."
            className="w-full px-3 py-2 rounded-xl border text-sm"
            style={{
              backgroundColor: 'var(--vb-bg-elevated)',
              borderColor: 'var(--vb-line)',
              color: 'var(--vb-text)',
            }}
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setReversalTarget(null)}
              className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busyId === reversalTarget?.id}
              className="px-4 py-2 text-xs vb-btn-primary cursor-pointer"
            >
              <Clock className="w-3.5 h-3.5 inline mr-1" /> Submit Reversal for Director Approval
            </button>
          </div>
        </form>
      </ModalShell>

      {/* Reject Payment Voucher Modal */}
      <ModalShell
        open={Boolean(rejectVoucherTarget)}
        onClose={() => setRejectVoucherTarget(null)}
        title={`Reject Payment Voucher ${rejectVoucherTarget?.voucherNumber ?? ''}`}
        subtitle="Provide a clear reason so Finance can prepare a corrected Payment Voucher."
        maxWidthClass="max-w-md"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!rejectVoucherTarget) return;
            setBusyId(rejectVoucherTarget.id);
            try {
              const res = await decidePaymentVoucher(rejectVoucherTarget.id, 'REJECTED', rejectVoucherReason);
              if (res.ok) setRejectVoucherTarget(null);
            } finally {
              setBusyId(null);
            }
          }}
          className="space-y-3"
        >
          <textarea
            required
            minLength={3}
            rows={3}
            value={rejectVoucherReason}
            onChange={(e) => setRejectVoucherReason(e.target.value)}
            placeholder="Why is this Payment Voucher rejected?"
            className="w-full px-3 py-2 rounded-xl border text-sm"
            style={{
              backgroundColor: 'var(--vb-bg-elevated)',
              borderColor: 'var(--vb-line)',
              color: 'var(--vb-text)',
            }}
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setRejectVoucherTarget(null)}
              className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busyId === rejectVoucherTarget?.id}
              className="px-4 py-2 rounded-full text-xs font-semibold text-white cursor-pointer"
              style={{ backgroundColor: 'var(--vb-danger)' }}
            >
              Confirm Reject
            </button>
          </div>
        </form>
      </ModalShell>
    </div>
  );
}

