import {
  Banknote,
  CheckCircle2,
  CreditCard,
  FileText,
  Lock,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Smartphone,
  Trash2,
  Zap,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useVictoriaStore } from '../../store/storeContext';
import type { MpesaC2bTransactionItem, PaymentMode } from '../../types/domain';
import {
  formatKes,
  formatKg,
  formatNairobiTime,
  resolveOptionId,
  TIER_LABELS,
} from '../../utils/formatters';
import { AnimatedNumber } from '../ui/AnimatedNumber';
import { EmptyState, ModalShell, StatusPill } from '../ui/MotionPrimitives';

type PaidMethod = Exclude<PaymentMode, 'credit'>;

export function PaymentsCashierModule() {
  const {
    sessionMode,
    role,
    customers,
    products,
    branches,
    payments,
    mpesaRequests,
    mpesaC2bInbox,
    orders,
    getCustomer,
    getProduct,
    getAvailableStockKg,
    recordPayment,
    createQuickSale,
    sendMpesaStkPush,
    queryMpesaStkStatus,
    matchMpesaC2bTransaction,
    simulateIncomingMpesaC2b,
    simulateMpesaCallback,
    refreshLiveData,
    openDocument,
  } = useVictoriaStore();

  const hasPendingStk = mpesaRequests.some((r) => r.status === 'PENDING');
  useEffect(() => {
    if (sessionMode !== 'live' || !hasPendingStk) return undefined;
    const timer = window.setInterval(() => {
      void refreshLiveData();
    }, 8000);
    return () => window.clearInterval(timer);
  }, [hasPendingStk, refreshLiveData, sessionMode]);

  const [methodFilter, setMethodFilter] = useState<'all' | PaidMethod>('all');
  const [search, setSearch] = useState('');
  const [balanceCheckCustomerId, setBalanceCheckCustomerId] = useState('');

  // Payment modal state
  const [payOpen, setPayOpen] = useState(false);
  const [payCustomerId, setPayCustomerId] = useState('');
  const [payOrderId, setPayOrderId] = useState('');
  const [payMethod, setPayMethod] = useState<PaidMethod>('mpesa');
  const [payAmount, setPayAmount] = useState(75000);
  const [payRef, setPayRef] = useState('UBL8K41MNP');
  const [payNote, setPayNote] = useState('');
  const [payError, setPayError] = useState<string | null>(null);
  const [payBusy, setPayBusy] = useState(false);

  // Quick Sale POS modal state
  const [posOpen, setPosOpen] = useState(false);
  const [posCustomerId, setPosCustomerId] = useState('');
  const [posBranchId, setPosBranchId] = useState('');
  const [posMethod, setPosMethod] = useState<PaidMethod>('mpesa');
  const [posRef, setPosRef] = useState('UBL9P20XYZ');
  const [posLines, setPosLines] = useState<{ productId: string; quantityUnits: number }[]>([
    { productId: '', quantityUnits: 12 },
  ]);
  const [posError, setPosError] = useState<string | null>(null);
  const [posBusy, setPosBusy] = useState(false);

  // M-Pesa Daraja STK Push modal state
  const [stkOpen, setStkOpen] = useState(false);
  const [stkCustomerId, setStkCustomerId] = useState('');
  const [stkPhone, setStkPhone] = useState('0714553901');
  const [stkAmount, setStkAmount] = useState(146500);
  const [stkError, setStkError] = useState<string | null>(null);
  const [stkBusy, setStkBusy] = useState(false);

  // C2B Paybill Matcher modal state
  const [matchTarget, setMatchTarget] = useState<MpesaC2bTransactionItem | null>(null);
  const [matchCustomerId, setMatchCustomerId] = useState('');
  const [matchOrderId, setMatchOrderId] = useState('');
  const [matchNote, setMatchNote] = useState('');
  const [matchError, setMatchError] = useState<string | null>(null);
  const [matchBusy, setMatchBusy] = useState(false);

  const canTransact = role === 'cashier' || role === 'finance' || role === 'admin';
  const sellableProducts = useMemo(() => products.filter((p) => !p.isRawInput), [products]);

  const effectiveBalanceCheckCustomerId = resolveOptionId(balanceCheckCustomerId, customers);
  const effectivePayCustomerId = resolveOptionId(payCustomerId, customers);
  const effectivePosCustomerId = resolveOptionId(posCustomerId, customers);
  const effectivePosBranchId = resolveOptionId(posBranchId, branches);
  const effectiveStkCustomerId = resolveOptionId(stkCustomerId, customers);
  const effectiveMatchCustomerId = resolveOptionId(matchCustomerId, customers);

  const openMatchModal = (slip: MpesaC2bTransactionItem) => {
    setMatchError(null);
    const refUpper = slip.billRefNumber.toUpperCase();
    const guessed =
      customers.find(
        (c) =>
          refUpper.includes(c.code.toUpperCase()) ||
          refUpper.includes(c.name.split(' ')[0].toUpperCase())
      ) ?? customers[0];
    setMatchCustomerId(guessed?.id ?? '');
    setMatchOrderId('');
    setMatchNote(`C2B Paybill Ref: ${slip.billRefNumber}`);
    setMatchTarget(slip);
  };

  const handleConfirmMatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!matchTarget || matchBusy) return;
    setMatchError(null);
    setMatchBusy(true);
    try {
      const res = await matchMpesaC2bTransaction({
        c2bId: matchTarget.id,
        customerId: effectiveMatchCustomerId,
        orderId: matchOrderId || undefined,
        note: matchNote,
      });
      if (!res.ok) {
        setMatchError(res.message);
        return;
      }
      setMatchTarget(null);
    } finally {
      setMatchBusy(false);
    }
  };
  const resolvedPosLines = useMemo(
    () =>
      posLines.map((l) => ({
        ...l,
        productId: resolveOptionId(l.productId, sellableProducts),
      })),
    [posLines, sellableProducts]
  );

  const checkedCustomer = getCustomer(effectiveBalanceCheckCustomerId) ?? customers[0];
  const posCustomer = getCustomer(effectivePosCustomerId);

  const posTotals = useMemo(() => {
    if (!posCustomer) return { subtotal: 0, vat: 0, total: 0 };
    let subtotal = 0;
    let vat = 0;
    for (const l of resolvedPosLines) {
      const p = getProduct(l.productId);
      if (!p || l.quantityUnits <= 0) continue;
      const lineTotal = p.tierPrices[posCustomer.tier] * l.quantityUnits;
      subtotal += lineTotal;
      if (p.taxCategory === 'VAT_16') vat += Math.round(lineTotal * 0.16);
    }
    return { subtotal, vat, total: subtotal + vat };
  }, [getProduct, posCustomer, resolvedPosLines]);

  const filteredPayments = useMemo(() => {
    return payments.filter((p) => {
      if (methodFilter !== 'all' && p.method !== methodFilter) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      const cust = getCustomer(p.customerId);
      return (
        p.receiptNumber.toLowerCase().includes(q) ||
        p.referenceCode.toLowerCase().includes(q) ||
        (cust?.name.toLowerCase().includes(q) ?? false)
      );
    });
  }, [getCustomer, methodFilter, payments, search]);

  const mpesaTotal = payments
    .filter((p) => p.method === 'mpesa')
    .reduce((s, p) => s + p.amountKes, 0);
  const cashTotal = payments
    .filter((p) => p.method === 'cash')
    .reduce((s, p) => s + p.amountKes, 0);
  const bankTotal = payments
    .filter((p) => p.method === 'bank')
    .reduce((s, p) => s + p.amountKes, 0);

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (payBusy) return;
    setPayError(null);
    setPayBusy(true);
    try {
      const res = await recordPayment({
        customerId: effectivePayCustomerId,
        orderId: payOrderId || undefined,
        amountKes: payAmount,
        method: payMethod,
        referenceCode: payRef,
        note: payNote,
      });
      if (!res.ok) {
        setPayError(res.message);
        return;
      }
      setPayOpen(false);
      setPayNote('');
    } finally {
      setPayBusy(false);
    }
  };

  const handleQuickSale = async (e: React.FormEvent) => {
    e.preventDefault();
    if (posBusy) return;
    setPosError(null);
    setPosBusy(true);
    try {
      const res = await createQuickSale({
        customerId: effectivePosCustomerId,
        branchId: effectivePosBranchId,
        method: posMethod,
        referenceCode: posRef,
        lines: resolvedPosLines,
      });
      if (!res.ok) {
        setPosError(res.message);
        return;
      }
      setPosOpen(false);
      setPosLines([{ productId: sellableProducts[0]?.id ?? '', quantityUnits: 12 }]);
    } finally {
      setPosBusy(false);
    }
  };

  const handleStkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (stkBusy) return;
    setStkError(null);
    setStkBusy(true);
    try {
      const res = await sendMpesaStkPush({
        customerId: effectiveStkCustomerId,
        phoneNumber: stkPhone,
        amountKes: stkAmount,
      });
      if (!res.ok) {
        setStkError(res.message);
        return;
      }
      setStkOpen(false);
    } finally {
      setStkBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Totals Summary */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {[
          { label: 'M-Pesa Collections', val: mpesaTotal, icon: Smartphone, sub: 'Paybill 522533 · Daraja Ready' },
          { label: 'Cash Counter Drawer', val: cashTotal, icon: Banknote, sub: 'Nakuru & Branch Counters' },
          { label: 'Bank EFT / RTGS', val: bankTotal, icon: CreditCard, sub: 'KCB & Equity Settlements' },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <div key={card.label} className="vb-card vb-card-interactive rounded-2xl p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium" style={{ color: 'var(--vb-text-muted)' }}>
                  {card.label}
                </span>
                <Icon className="w-4 h-4" style={{ color: 'var(--vb-gold)' }} />
              </div>
              <p className="font-display text-2xl font-bold mt-2">
                <AnimatedNumber value={card.val} formatter={(v) => formatKes(v)} />
              </p>
              <p className="text-[11px] mt-1" style={{ color: 'var(--vb-text-soft)' }}>
                {card.sub}
              </p>
            </div>
          );
        })}
      </section>

      {/* Pre-Release Balance Check + Front-Line Actions */}
      <section className="vb-card-gold rounded-2xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-xl font-semibold">
                Check Customer Balance Before Loading
              </h2>
              <StatusPill label="Locked Payment Records" tone="gold" />
            </div>
            <p className="text-xs mt-1" style={{ color: 'var(--vb-text-muted)' }}>
              Check if a buyer owes overdue money before loading the truck. Cashiers cannot change prices, credit limits, or old receipts.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!canTransact}
              onClick={() => {
                setPayError(null);
                setPayOpen(true);
              }}
              className="px-4 py-2.5 text-xs vb-btn-primary inline-flex items-center gap-2 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <Plus className="w-4 h-4" />
              Record Payment
            </button>

            <button
              type="button"
              disabled={!canTransact}
              onClick={() => {
                setStkError(null);
                const c = getCustomer(effectiveStkCustomerId);
                if (c) {
                  setStkPhone(c.phone);
                  if (c.currentBalance > 0) setStkAmount(c.currentBalance);
                }
                setStkOpen(true);
              }}
              className="px-4 py-2.5 rounded-xl text-xs font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              style={{
                backgroundColor: 'var(--vb-success-soft)',
                color: 'var(--vb-success)',
                border: '1px solid rgba(70, 196, 134, 0.4)',
              }}
            >
              <Smartphone className="w-4 h-4" />
              Request M-Pesa on Phone
            </button>

            <button
              type="button"
              disabled={!canTransact}
              onClick={() => {
                setPosError(null);
                setPosOpen(true);
              }}
              className="px-4 py-2.5 rounded-xl text-xs font-semibold border inline-flex items-center gap-2 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              style={{
                borderColor: 'var(--vb-line-gold)',
                backgroundColor: 'var(--vb-gold-soft)',
                color: 'var(--vb-gold-bright)',
              }}
            >
              <Zap className="w-4 h-4" />
              Quick Counter Sale
            </button>
          </div>
        </div>

        {checkedCustomer && (
          <div
            className="p-4 rounded-xl border grid grid-cols-1 lg:grid-cols-12 gap-4 items-center"
            style={{
              backgroundColor: 'var(--vb-bg-elevated)',
              borderColor:
                checkedCustomer.overdueDays > 30 && checkedCustomer.currentBalance > 0
                  ? 'var(--vb-danger)'
                  : checkedCustomer.currentBalance > checkedCustomer.creditLimit
                    ? 'var(--vb-warning)'
                    : 'var(--vb-line)',
            }}
          >
            <div className="lg:col-span-5">
              <label className="block text-[10px] uppercase tracking-wider font-semibold mb-1" style={{ color: 'var(--vb-text-soft)' }}>
                Select Customer to Verify Release
              </label>
              <select
                value={checkedCustomer.id}
                onChange={(e) => setBalanceCheckCustomerId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border text-sm font-semibold"
                style={{
                  backgroundColor: 'var(--vb-panel)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              >
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.city})
                  </option>
                ))}
              </select>
            </div>

            <div className="lg:col-span-4 text-xs space-y-1">
              <p>
                Balance Owed:{' '}
                <strong className="text-sm tabular-nums" style={{ color: 'var(--vb-gold)' }}>
                  {formatKes(checkedCustomer.currentBalance)}
                </strong>
              </p>
              <p style={{ color: 'var(--vb-text-muted)' }}>
                Credit Limit: {formatKes(checkedCustomer.creditLimit)} · Overdue:{' '}
                <strong>{checkedCustomer.overdueDays} days</strong> · {TIER_LABELS[checkedCustomer.tier]}
              </p>
            </div>

            <div className="lg:col-span-3 flex lg:justify-end">
              {checkedCustomer.overdueDays > 30 && checkedCustomer.currentBalance > 0 ? (
                <StatusPill label="DO NOT RELEASE (>30d LOCK)" tone="danger" pulse />
              ) : checkedCustomer.currentBalance >= checkedCustomer.creditLimit ? (
                <StatusPill label="HOLD FOR FINANCE OVERRIDE" tone="warning" />
              ) : (
                <StatusPill label="CLEAR TO RELEASE GOODS" tone="success" />
              )}
            </div>
          </div>
        )}
      </section>

      {/* Active M-Pesa Daraja STK Prompts Queue */}
      {mpesaRequests.length > 0 && (
        <section className="vb-card rounded-2xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Smartphone className="w-4 h-4" style={{ color: 'var(--vb-success)' }} />
              <h3 className="font-display text-lg font-semibold">
                M-Pesa Phone Payment Prompts
              </h3>
            </div>
            <div className="flex items-center gap-2">
              {sessionMode === 'live' && (
                <button
                  type="button"
                  onClick={() => void refreshLiveData()}
                  className="px-2.5 py-1 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                  style={{
                    borderColor: 'var(--vb-line-gold)',
                    backgroundColor: 'var(--vb-bg-elevated)',
                    color: 'var(--vb-gold)',
                  }}
                >
                  <RefreshCw className="w-3 h-3" />
                  Refresh Status
                </button>
              )}
              <StatusPill label="M-Pesa STK Connected" tone="success" />
            </div>
          </div>

          <div className="space-y-2.5">
            {mpesaRequests.map((req) => {
              const cust = getCustomer(req.customerId);
              return (
                <div
                  key={req.id}
                  className="p-3.5 rounded-xl border flex flex-wrap items-center justify-between gap-3 text-xs"
                  style={{
                    backgroundColor: 'var(--vb-bg-elevated)',
                    borderColor:
                      req.status === 'PENDING' ? 'var(--vb-line-gold)' : 'var(--vb-line)',
                  }}
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-semibold" style={{ color: 'var(--vb-gold)' }}>
                        {req.checkoutRequestId}
                      </span>
                      <StatusPill
                        label={req.status}
                        tone={
                          req.status === 'COMPLETED'
                            ? 'success'
                            : req.status === 'FAILED'
                              ? 'danger'
                              : 'warning'
                        }
                        pulse={req.status === 'PENDING'}
                      />
                    </div>
                    <p className="font-semibold mt-1">
                      {cust?.name} · {req.phoneNumber} · {formatKes(req.amountKes)}
                    </p>
                    {req.mpesaReceiptNumber && (
                      <p style={{ color: 'var(--vb-success)' }}>
                        Reconciled Receipt: <strong>{req.mpesaReceiptNumber}</strong>
                      </p>
                    )}
                    {req.resultDesc && req.status === 'FAILED' && (
                      <p style={{ color: 'var(--vb-danger)' }}>{req.resultDesc}</p>
                    )}
                  </div>

                  {req.status === 'PENDING' && canTransact && (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => void queryMpesaStkStatus(req.id)}
                        className="px-3 py-1.5 rounded-full vb-btn-secondary text-[11px] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" />
                        Verify M-Pesa Status
                      </button>
                      <button
                        type="button"
                        onClick={() => void simulateMpesaCallback(req.checkoutRequestId, true)}
                        className="px-3 py-1.5 rounded-lg font-semibold cursor-pointer"
                        style={{
                          backgroundColor: 'var(--vb-success-soft)',
                          color: 'var(--vb-success)',
                          border: '1px solid rgba(70,196,134,0.4)',
                        }}
                      >
                        Simulate PIN Paid
                      </button>
                      <button
                        type="button"
                        onClick={() => void simulateMpesaCallback(req.checkoutRequestId, false)}
                        className="px-3 py-1.5 rounded-lg font-semibold cursor-pointer"
                        style={{
                          backgroundColor: 'var(--vb-danger-soft)',
                          color: 'var(--vb-danger)',
                          border: '1px solid var(--vb-danger)',
                        }}
                      >
                        Simulate Cancel
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Unmatched M-Pesa C2B Paybill Inbox */}
      <section className="vb-card rounded-[20px] p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <Smartphone className="w-4 h-4" style={{ color: 'var(--vb-accent-strong)' }} />
              <h3 className="text-[15px] font-bold tracking-tight">
                Unmatched M-Pesa Paybill Payments
              </h3>
              <StatusPill
                label={`${mpesaC2bInbox.filter((c) => c.status === 'UNMATCHED').length} Unmatched`}
                tone={mpesaC2bInbox.some((c) => c.status === 'UNMATCHED') ? 'warning' : 'success'}
              />
            </div>
            <p className="text-xs mt-0.5" style={{ color: 'var(--vb-text-muted)' }}>
              When a customer pays Paybill with the wrong account number, match their slip to the right customer here.
            </p>
          </div>

          {canTransact && (
            <button
              type="button"
              onClick={() =>
                void simulateIncomingMpesaC2b({
                  billRefNumber: 'NAIVAS-COUNTER',
                  payerName: 'Naivas Nairobi Finance',
                  msisdn: '0722891004',
                  amountKes: 55000,
                })
              }
              className="px-3 py-1.5 text-xs vb-btn-secondary inline-flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Simulate Test C2B Slip
            </button>
          )}
        </div>

        {mpesaC2bInbox.length === 0 ? (
          <p className="text-xs py-2" style={{ color: 'var(--vb-text-muted)' }}>
            All incoming Paybill 522533 notifications are matched and posted.
          </p>
        ) : (
          <div className="space-y-2">
            {mpesaC2bInbox.map((slip) => {
              const matchedCust = slip.matchedCustomerId ? getCustomer(slip.matchedCustomerId) : undefined;
              return (
                <div
                  key={slip.id}
                  className="vb-card-solid p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold" style={{ color: 'var(--vb-accent-strong)' }}>
                        {slip.transId}
                      </span>
                      <StatusPill
                        label={slip.status}
                        tone={slip.status === 'MATCHED' ? 'success' : 'warning'}
                      />
                      <span className="font-bold tabular-nums">{formatKes(slip.transAmount)}</span>
                      <span className="font-mono text-[11px]" style={{ color: 'var(--vb-text-muted)' }}>
                        BillRef: &quot;{slip.billRefNumber}&quot;
                      </span>
                    </div>
                    <p className="mt-1" style={{ color: 'var(--vb-text-muted)' }}>
                      Payer: <strong>{slip.payerName}</strong> ({slip.msisdn})
                      {matchedCust ? ` · Matched to ${matchedCust.name}` : ''}
                    </p>
                  </div>

                  {slip.status === 'UNMATCHED' && canTransact && (
                    <button
                      type="button"
                      onClick={() => openMatchModal(slip)}
                      className="px-3.5 py-1.5 text-xs vb-btn-primary inline-flex items-center gap-1 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Match to Customer
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Filter & Search */}
      <div className="vb-card rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-lg">
          <Search
            className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2"
            style={{ color: 'var(--vb-text-soft)' }}
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search receipt #, M-Pesa ref (UBK7H92KLM), or customer..."
            className="w-full pl-10 pr-4 py-2 rounded-xl border text-sm focus:outline-none"
            style={{
              backgroundColor: 'var(--vb-bg-elevated)',
              borderColor: 'var(--vb-line)',
              color: 'var(--vb-text)',
            }}
          />
        </div>

        <div className="flex flex-wrap gap-2">
          {(['all', 'mpesa', 'cash', 'bank'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMethodFilter(m)}
              className="px-3 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer"
              style={{
                backgroundColor: methodFilter === m ? 'var(--vb-gold-soft)' : 'var(--vb-bg-elevated)',
                borderColor: methodFilter === m ? 'var(--vb-line-gold)' : 'var(--vb-line)',
                color: methodFilter === m ? 'var(--vb-gold-bright)' : 'var(--vb-text-muted)',
              }}
            >
              {m === 'all' ? 'All Methods' : m.toUpperCase()}
            </button>
          ))}
        </div>
      </div>

      {/* Receipts Ledger */}
      {filteredPayments.length === 0 ? (
        <EmptyState
          icon={CreditCard}
          title="No matching receipts"
          description="Clear search or payment method filters to view all issued receipts."
        />
      ) : (
        <section className="vb-card rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr
                  className="border-b uppercase tracking-wider text-[10px]"
                  style={{
                    borderColor: 'var(--vb-line)',
                    color: 'var(--vb-text-soft)',
                    backgroundColor: 'var(--vb-bg-elevated)',
                  }}
                >
                  <th className="py-3.5 px-4">Receipt #</th>
                  <th className="py-3.5 px-4">Customer</th>
                  <th className="py-3.5 px-4">Method &amp; Reference</th>
                  <th className="py-3.5 px-4">Type</th>
                  <th className="py-3.5 px-4 text-right">Amount</th>
                  <th className="py-3.5 px-4">Cashier / Time</th>
                  <th className="py-3.5 px-4 text-right">Document</th>
                </tr>
              </thead>
              <tbody>
                {filteredPayments.map((pay) => {
                  const cust = getCustomer(pay.customerId);
                  return (
                    <tr key={pay.id} className="border-b" style={{ borderColor: 'var(--vb-line)' }}>
                      <td className="py-3 px-4 font-mono font-semibold" style={{ color: 'var(--vb-gold)' }}>
                        {pay.receiptNumber}
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-semibold">{cust?.name}</p>
                        {pay.itemsSummary && (
                          <p className="text-[11px]" style={{ color: 'var(--vb-text-muted)' }}>
                            {pay.itemsSummary}
                          </p>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <StatusPill
                          label={`${pay.method.toUpperCase()} · ${pay.referenceCode}`}
                          tone={pay.method === 'mpesa' ? 'success' : pay.method === 'bank' ? 'info' : 'gold'}
                        />
                      </td>
                      <td className="py-3 px-4">
                        {pay.type === 'quick_sale' ? 'Quick Counter Sale' : 'Account Settlement'}
                      </td>
                      <td className="py-3 px-4 text-right font-bold tabular-nums">
                        {formatKes(pay.amountKes)}
                      </td>
                      <td className="py-3 px-4" style={{ color: 'var(--vb-text-muted)' }}>
                        {pay.recordedBy} · {formatNairobiTime(pay.recordedAt)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => openDocument({ kind: 'receipt', paymentId: pay.id })}
                          className="px-2.5 py-1 rounded-lg border font-semibold inline-flex items-center gap-1 cursor-pointer"
                          style={{
                            borderColor: 'var(--vb-line-gold)',
                            color: 'var(--vb-gold)',
                          }}
                        >
                          <FileText className="w-3.5 h-3.5" />
                          Receipt
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Record Payment Modal */}
      <ModalShell
        open={payOpen}
        onClose={() => setPayOpen(false)}
        title="Record Payment & Issue Official Receipt"
        subtitle="Reduces customer balance immediately, clears overdue locks, and updates Finance KPIs."
      >
        <form onSubmit={handleRecordPayment} className="space-y-4">
          {payError && (
            <div
              className="p-3 rounded-xl border text-xs"
              style={{
                backgroundColor: 'var(--vb-danger-soft)',
                borderColor: 'var(--vb-danger)',
                color: 'var(--vb-danger)',
              }}
            >
              {payError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold mb-1">Customer Account</label>
              <select
                value={effectivePayCustomerId}
                onChange={(e) => setPayCustomerId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              >
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} — Owed: {formatKes(c.currentBalance)}
                    {c.overdueDays > 30 && c.currentBalance > 0 ? ' (>30d LOCKED)' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Payment Method</label>
              <select
                value={payMethod}
                onChange={(e) => setPayMethod(e.target.value as PaidMethod)}
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              >
                <option value="mpesa">M-Pesa Paybill / Till</option>
                <option value="cash">Cash at Counter</option>
                <option value="bank">Bank EFT / RTGS</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Amount Received (KSh)</label>
              <input
                type="number"
                min={100}
                value={payAmount}
                onChange={(e) => setPayAmount(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border text-sm tabular-nums"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">
                {payMethod === 'mpesa' ? 'M-Pesa Confirmation Code' : 'Reference / Slip Number'}
              </label>
              <input
                type="text"
                required
                value={payRef}
                onChange={(e) => setPayRef(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border text-sm uppercase font-mono"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Link Order (Optional)</label>
              <select
                value={payOrderId}
                onChange={(e) => setPayOrderId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              >
                <option value="">General Account Settlement</option>
                {orders
                  .filter((o) => o.customerId === payCustomerId)
                  .map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.orderNumber} ({formatKes(o.totalKes)})
                    </option>
                  ))}
              </select>
            </div>
          </div>

          {payMethod === 'mpesa' && (
            <div
              className="p-3 rounded-xl border text-xs flex items-center gap-2"
              style={{
                backgroundColor: 'var(--vb-success-soft)',
                borderColor: 'var(--vb-success)',
                color: 'var(--vb-success)',
              }}
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                M-Pesa Paybill / Till <strong>Daraja Connected</strong> · Use STK Push for automated webhook reconciliation or record verified M-Pesa confirmation codes directly.
              </span>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold mb-1">Cashier Note</label>
            <input
              type="text"
              value={payNote}
              onChange={(e) => setPayNote(e.target.value)}
              placeholder="e.g. Cleared overdue batch #14 invoice"
              className="w-full px-3 py-2 rounded-xl border text-sm"
              style={{
                backgroundColor: 'var(--vb-bg-elevated)',
                borderColor: 'var(--vb-line)',
                color: 'var(--vb-text)',
              }}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setPayOpen(false)}
              className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={payBusy}
              className="px-5 py-2 text-xs vb-btn-primary cursor-pointer disabled:opacity-50"
            >
              {payBusy ? 'Recording...' : 'Confirm & Issue Receipt'}
            </button>
          </div>
        </form>
      </ModalShell>

      {/* Quick Counter Sale POS Modal */}
      <ModalShell
        open={posOpen}
        onClose={() => setPosOpen(false)}
        title="Cashier Quick Counter Sale (POS)"
        subtitle="Uses locked contract tier pricing (Cashier cannot alter prices), deducts FEFO stock, and issues receipt."
      >
        <form onSubmit={handleQuickSale} className="space-y-4">
          {posError && (
            <div
              className="p-3 rounded-xl border text-xs"
              style={{
                backgroundColor: 'var(--vb-danger-soft)',
                borderColor: 'var(--vb-danger)',
                color: 'var(--vb-danger)',
              }}
            >
              {posError}
            </div>
          )}

          <div
            className="p-3 rounded-xl border text-xs flex items-center gap-2"
            style={{
              backgroundColor: 'var(--vb-gold-soft)',
              borderColor: 'var(--vb-line-gold)',
              color: 'var(--vb-gold-bright)',
            }}
          >
            <Lock className="w-4 h-4 shrink-0" />
            <span>Prices are read-only from the catalog tier list. Immediate M-Pesa/Cash/Bank payment required.</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Buyer / Counter Client</label>
              <select
                value={effectivePosCustomerId}
                onChange={(e) => setPosCustomerId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              >
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({TIER_LABELS[c.tier]})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Counter Branch</label>
              <select
                value={effectivePosBranchId}
                onChange={(e) => setPosBranchId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Payment Method</label>
              <select
                value={posMethod}
                onChange={(e) => setPosMethod(e.target.value as PaidMethod)}
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              >
                <option value="mpesa">M-Pesa Till / Paybill</option>
                <option value="cash">Cash</option>
                <option value="bank">Bank Card / EFT</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Transaction Reference</label>
              <input
                type="text"
                required
                value={posRef}
                onChange={(e) => setPosRef(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border text-sm font-mono uppercase"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold">Counter Cuts</label>
              <button
                type="button"
                onClick={() =>
                  setPosLines((prev) => [
                    ...prev,
                    { productId: sellableProducts[0]?.id ?? '', quantityUnits: 5 },
                  ])
                }
                className="text-xs font-semibold cursor-pointer"
                style={{ color: 'var(--vb-gold)' }}
              >
                + Add Cut
              </button>
            </div>

            {resolvedPosLines.map((line, idx) => {
              const prod = getProduct(line.productId);
              const price = prod && posCustomer ? prod.tierPrices[posCustomer.tier] : 0;
              return (
                <div
                  key={idx}
                  className="grid grid-cols-12 gap-2 items-center p-2.5 rounded-xl border"
                  style={{ backgroundColor: 'var(--vb-bg-elevated)', borderColor: 'var(--vb-line)' }}
                >
                  <div className="col-span-7">
                    <select
                      value={line.productId}
                      onChange={(e) =>
                        setPosLines((prev) =>
                          prev.map((l, i) => (i === idx ? { ...l, productId: e.target.value } : l))
                        )
                      }
                      className="w-full px-2 py-1.5 rounded-lg border text-xs"
                      style={{
                        backgroundColor: 'var(--vb-panel)',
                        borderColor: 'var(--vb-line)',
                        color: 'var(--vb-text)',
                      }}
                    >
                      {sellableProducts.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({formatKg(getAvailableStockKg(p.id), 0)} free)
                        </option>
                      ))}
                    </select>
                    <p className="text-[10px] mt-0.5" style={{ color: 'var(--vb-text-muted)' }}>
                      Locked Rate: {formatKes(price)}/{prod?.unit}
                    </p>
                  </div>
                  <div className="col-span-3">
                    <input
                      type="number"
                      min={1}
                      value={line.quantityUnits}
                      onChange={(e) =>
                        setPosLines((prev) =>
                          prev.map((l, i) =>
                            i === idx ? { ...l, quantityUnits: Number(e.target.value) } : l
                          )
                        )
                      }
                      className="w-full px-2 py-1.5 rounded-lg border text-xs tabular-nums"
                      style={{
                        backgroundColor: 'var(--vb-panel)',
                        borderColor: 'var(--vb-line)',
                        color: 'var(--vb-text)',
                      }}
                    />
                  </div>
                  <div className="col-span-2 flex justify-end">
                    <button
                      type="button"
                      disabled={posLines.length === 1}
                      onClick={() => setPosLines((prev) => prev.filter((_, i) => i !== idx))}
                      className="p-1.5 rounded-lg border disabled:opacity-30 cursor-pointer"
                      style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-danger)' }}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <div
            className="pt-3 border-t flex items-center justify-between"
            style={{ borderColor: 'var(--vb-line)' }}
          >
            <div className="text-xs">
              <span style={{ color: 'var(--vb-text-muted)' }}>
                Subtotal {formatKes(posTotals.subtotal)} · VAT {formatKes(posTotals.vat)}
              </span>
              <p className="font-display text-2xl font-bold" style={{ color: 'var(--vb-gold)' }}>
                {formatKes(posTotals.total)}
              </p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setPosOpen(false)}
                className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={posBusy}
                className="px-5 py-2 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <ShieldAlert className="w-3.5 h-3.5" />
                {posBusy ? 'Processing...' : 'Complete Sale & Print Receipt'}
              </button>
            </div>
          </div>
        </form>
      </ModalShell>

      {/* Send M-Pesa Daraja STK Push Modal */}
      <ModalShell
        open={stkOpen}
        onClose={() => setStkOpen(false)}
        title="Send M-Pesa Daraja STK Push"
        subtitle="Pushes a Lipa na M-Pesa PIN prompt directly to the customer's phone and reconciles upon callback."
      >
        <form onSubmit={handleStkSubmit} className="space-y-4">
          {stkError && (
            <div
              className="p-3 rounded-xl border text-xs"
              style={{
                backgroundColor: 'var(--vb-danger-soft)',
                borderColor: 'var(--vb-danger)',
                color: 'var(--vb-danger)',
              }}
            >
              {stkError}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold mb-1">Customer Account</label>
            <select
              value={effectiveStkCustomerId}
              onChange={(e) => {
                setStkCustomerId(e.target.value);
                const c = getCustomer(e.target.value);
                if (c) {
                  setStkPhone(c.phone);
                  if (c.currentBalance > 0) setStkAmount(c.currentBalance);
                }
              }}
              className="w-full px-3 py-2 rounded-xl border text-sm"
              style={{
                backgroundColor: 'var(--vb-bg-elevated)',
                borderColor: 'var(--vb-line)',
                color: 'var(--vb-text)',
              }}
            >
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} (Balance: {formatKes(c.currentBalance)})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">
                Safaricom Phone (07XX or 2547XX)
              </label>
              <input
                type="text"
                required
                value={stkPhone}
                onChange={(e) => setStkPhone(e.target.value)}
                placeholder="0712345678"
                className="w-full px-3 py-2 rounded-xl border text-sm font-mono"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Amount to Collect (KSh)</label>
              <input
                type="number"
                min={1}
                value={stkAmount}
                onChange={(e) => setStkAmount(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border text-sm tabular-nums"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              />
            </div>
          </div>

          <div
            className="p-3 rounded-xl border text-xs"
            style={{
              backgroundColor: 'var(--vb-gold-soft)',
              borderColor: 'var(--vb-line-gold)',
              color: 'var(--vb-gold-bright)',
            }}
          >
            In Sandbox / Demo mode, after clicking Send Prompt you can simulate customer PIN confirmation to watch balance deduction &amp; receipt issuance automatically.
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setStkOpen(false)}
              className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={stkBusy}
              className="px-5 py-2 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Smartphone className="w-3.5 h-3.5" />
              {stkBusy ? 'Sending...' : 'Send STK Prompt'}
            </button>
          </div>
        </form>
      </ModalShell>

      {/* Match C2B Paybill Slip Modal */}
      <ModalShell
        open={Boolean(matchTarget)}
        onClose={() => setMatchTarget(null)}
        title={`Match M-Pesa Slip · ${matchTarget?.transId ?? ''}`}
        subtitle="Creates an official receipt, lowers the customer's balance owed, and lifts overdue blocks once cleared."
        maxWidthClass="max-w-md"
      >
        {matchTarget && (
          <form onSubmit={handleConfirmMatch} className="space-y-4">
            {matchError && (
              <div
                className="p-3 rounded-xl border text-xs"
                style={{
                  backgroundColor: 'var(--vb-danger-soft)',
                  borderColor: 'var(--vb-danger)',
                  color: 'var(--vb-danger)',
                }}
              >
                {matchError}
              </div>
            )}

            <div className="vb-card-solid p-3 text-xs space-y-1">
              <p>
                Amount: <strong className="text-sm">{formatKes(matchTarget.transAmount)}</strong> · Ref{' '}
                <strong className="font-mono">{matchTarget.billRefNumber}</strong>
              </p>
              <p style={{ color: 'var(--vb-text-muted)' }}>
                {matchTarget.payerName} ({matchTarget.msisdn})
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Assign to Customer Account</label>
              <select
                value={effectiveMatchCustomerId}
                onChange={(e) => {
                  setMatchCustomerId(e.target.value);
                  setMatchOrderId('');
                }}
                className="w-full vb-input text-sm"
              >
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.code} · Bal {formatKes(c.currentBalance)})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">
                Link Invoice / Order (Optional)
              </label>
              <select
                value={matchOrderId}
                onChange={(e) => setMatchOrderId(e.target.value)}
                className="w-full vb-input text-sm"
              >
                <option value="">General Account Settlement</option>
                {orders
                  .filter((o) => o.customerId === effectiveMatchCustomerId && o.status !== 'cancelled')
                  .map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.orderNumber} ({formatKes(o.totalKes)})
                    </option>
                  ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Reconciliation Note</label>
              <input
                type="text"
                value={matchNote}
                onChange={(e) => setMatchNote(e.target.value)}
                className="w-full vb-input text-sm"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setMatchTarget(null)}
                className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={matchBusy}
                className="px-5 py-2 text-xs vb-btn-primary cursor-pointer disabled:opacity-50"
              >
                {matchBusy ? 'Matching...' : 'Match & Issue Receipt'}
              </button>
            </div>
          </form>
        )}
      </ModalShell>
    </div>
  );
}

