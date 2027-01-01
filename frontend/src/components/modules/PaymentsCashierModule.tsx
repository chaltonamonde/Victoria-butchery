import {
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  CreditCard,
  Edit3,
  FileText,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  Smartphone,
  Trash2,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useVictoriaStore } from '../../store/storeContext';
import type {
  ButcheryDailySale,
  CashTransaction,
  MpesaC2bTransactionItem,
  PaymentMode,
} from '../../types/domain';
import {
  DOC_STATUS_META,
  formatKes,
  formatKg,
  formatNairobiTime,
  getNairobiDateKey,
  resolveOptionId,
  TIER_LABELS,
} from '../../utils/formatters';
import { StepFlowBar, type GuidedStepItem } from '../guided/StepFlowBar';
import {
  formatWaitDuration,
  getNairobiTodayKey,
  isSameNairobiDay,
} from '../guided/workTodayBuilder';
import { AnimatedNumber } from '../ui/AnimatedNumber';
import { EmptyState, ModalShell, StatusPill } from '../ui/MotionPrimitives';

type PaidMethod = Exclude<PaymentMode, 'credit'>;

export function PaymentsCashierModule() {
  const {
    isDemoModeAllowed,
    sessionMode,
    role,
    customers,
    products,
    branches,
    payments,
    mpesaRequests,
    mpesaC2bInbox,
    cashAccounts,
    cashTransactions,
    butcheryDailySales,
    orders,
    invoices,
    guidedFocus,
    clearGuidedFocus,
    getCustomer,
    getProduct,
    getEffectiveProductPrice,
    getBranch,
    getAvailableStockKg,
    recordPayment,
    createQuickSale,
    sendMpesaStkPush,
    queryMpesaStkStatus,
    matchMpesaC2bTransaction,
    simulateIncomingMpesaC2b,
    simulateMpesaCallback,
    recordCashTransaction,
    submitCashTransaction,
    decideCashTransaction,
    recordButcheryDailySale,
    submitButcheryDailySale,
    decideButcheryDailySale,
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
  const [allocMode, setAllocMode] = useState<'auto_oldest' | 'manual'>('auto_oldest');
  const [manualAllocByInv, setManualAllocByInv] = useState<Record<string, number>>({});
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

  // Stage 4: Cashier Butchery Daily Sales Sheet state
  const [dailySaleOpen, setDailySaleOpen] = useState(false);
  const [editingSale, setEditingSale] = useState<ButcheryDailySale | null>(null);
  const [dsBranchId, setDsBranchId] = useState('');
  const [dsDate, setDsDate] = useState(() => getNairobiDateKey());
  const [dsCashKes, setDsCashKes] = useState(0);
  const [dsMpesaKes, setDsMpesaKes] = useState(0);
  const [dsBankKes, setDsBankKes] = useState(0);
  const [dsCreditKes, setDsCreditKes] = useState(0);
  const [dsKgSold, setDsKgSold] = useState(0);
  const [dsReceipts, setDsReceipts] = useState(0);
  const [dsAccId, setDsAccId] = useState('');
  const [dsNotes, setDsNotes] = useState('');
  const [dsError, setDsError] = useState<string | null>(null);
  const [dsBusy, setDsBusy] = useState(false);
  const [dsBusyId, setDsBusyId] = useState<string | null>(null);

  // Stage 4: Cashier Money In / Out state
  const [cashTxOpen, setCashTxOpen] = useState(false);
  const [editingCashTx, setEditingCashTx] = useState<CashTransaction | null>(null);
  const [ctDir, setCtDir] = useState<'IN' | 'OUT'>('IN');
  const [ctCategory, setCtCategory] = useState('BUTCHERY_SALE_REMITTANCE');
  const [ctAccId, setCtAccId] = useState('');
  const [ctBranchId, setCtBranchId] = useState('');
  const [ctAmountKes, setCtAmountKes] = useState(0);
  const [ctRef, setCtRef] = useState('');
  const [ctCounterparty, setCtCounterparty] = useState('');
  const [ctDesc, setCtDesc] = useState('');
  const [ctError, setCtError] = useState<string | null>(null);
  const [ctBusy, setCtBusy] = useState(false);
  const [ctBusyId, setCtBusyId] = useState<string | null>(null);

  const [rejectSaleTarget, setRejectSaleTarget] = useState<{ sale: ButcheryDailySale; decision: 'REJECTED' | 'SENT_BACK' } | null>(null);
  const [rejectSaleReason, setRejectSaleReason] = useState('');
  const [rejectSaleErr, setRejectSaleErr] = useState<string | null>(null);
  const [rejectTxTarget, setRejectTxTarget] = useState<{ tx: CashTransaction; decision: 'REJECTED' | 'SENT_BACK' } | null>(null);
  const [rejectTxReason, setRejectTxReason] = useState('');
  const [rejectTxErr, setRejectTxErr] = useState<string | null>(null);

  const canTransact = role === 'cashier' || role === 'finance' || role === 'admin';
  const canDirectPost = role === 'finance' || role === 'admin';
  const canApproveFinance = role === 'finance' || role === 'admin' || role === 'ops';
  const sellableProducts = useMemo(
    () => products.slice().sort((a, b) => a.name.localeCompare(b.name)),
    [products]
  );

  const operationalBranches = useMemo(
    () => branches.filter((b) => b.isCentralPlant || !b.retailStatus || b.retailStatus === 'ACTIVE'),
    [branches]
  );
  const activeButcheries = useMemo(
    () => branches.filter((b) => !b.isCentralPlant && b.retailStatus === 'ACTIVE'),
    [branches]
  );

  const effectiveBalanceCheckCustomerId = resolveOptionId(balanceCheckCustomerId, customers);
  const effectivePayCustomerId = resolveOptionId(payCustomerId, customers);
  const effectivePosCustomerId = resolveOptionId(posCustomerId, customers);
  const effectivePosBranchId = resolveOptionId(posBranchId, operationalBranches);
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
  const payCustomerOpenInvoices = useMemo(
    () =>
      invoices
        .filter(
          (i) =>
            i.customerId === effectivePayCustomerId &&
            (i.status === 'ISSUED' || i.status === 'PARTIALLY_PAID') &&
            i.remainingBalanceKes > 0
        )
        .sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime()),
    [effectivePayCustomerId, invoices]
  );

  const posTotals = useMemo(() => {
    if (!posCustomer) return { subtotal: 0, vat: 0, total: 0 };
    let subtotal = 0;
    let vat = 0;
    for (const l of resolvedPosLines) {
      const p = getProduct(l.productId);
      if (!p || l.quantityUnits <= 0) continue;
      const eff = getEffectiveProductPrice(posCustomer.id, p.id) ?? 0;
      const lineTotal = eff * l.quantityUnits;
      subtotal += lineTotal;
      if (p.taxCategory === 'VAT_16') vat += Math.round(lineTotal * 0.16);
    }
    return { subtotal, vat, total: subtotal + vat };
  }, [getEffectiveProductPrice, getProduct, posCustomer, resolvedPosLines]);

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
    const chosenAllocs =
      allocMode === 'manual'
        ? Object.entries(manualAllocByInv)
            .filter(([, amt]) => Number(amt) > 0)
            .map(([invoiceId, amountKes]) => ({ invoiceId, amountKes: Number(amountKes) }))
        : undefined;
    setPayBusy(true);
    try {
      const res = await recordPayment({
        customerId: effectivePayCustomerId,
        orderId: payOrderId || undefined,
        amountKes: payAmount,
        method: payMethod,
        referenceCode: payRef,
        note: payNote,
        ...(chosenAllocs && chosenAllocs.length > 0 ? { allocations: chosenAllocs } : {}),
      });
      if (!res.ok) {
        setPayError(res.message);
        return;
      }
      setPayOpen(false);
      setPayNote('');
      setAllocMode('auto_oldest');
      setManualAllocByInv({});
    } finally {
      setPayBusy(false);
    }
  };

  const handleQuickSale = async (e: React.FormEvent) => {
    e.preventDefault();
    if (posBusy) return;
    setPosError(null);
    const missingPriceProd = resolvedPosLines
      .map((l) => getProduct(l.productId))
      .find((p) => {
        if (!p || !posCustomer) return true;
        const eff = getEffectiveProductPrice(posCustomer.id, p.id);
        return !(eff && eff > 0);
      });
    if (missingPriceProd) {
      setPosError(`${missingPriceProd.name} has no selling price set yet. Finance must set its price first.`);
      return;
    }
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

  useEffect(() => {
    if (!guidedFocus) return;
    const { section } = guidedFocus;
    const timer = window.setTimeout(() => {
      if (section === 'take_payment') {
        setPayError(null);
        setPayOpen(true);
      } else if (section === 'mpesa_inbox') {
        document
          .getElementById('cashier-mpesa-section')
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else if (section === 'daily_sales') {
        document
          .getElementById('cashier-daily-sales-section')
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else if (section === 'money_in_out') {
        document
          .getElementById('cashier-money-section')
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      clearGuidedFocus();
    }, 60);
    return () => window.clearTimeout(timer);
  }, [clearGuidedFocus, guidedFocus]);

  const todayKey = getNairobiTodayKey();
  const unmatchedPaybillCount = mpesaC2bInbox.filter((m) => m.status === 'UNMATCHED').length;
  const salesSubmittedToday = butcheryDailySales.filter(
    (s) => isSameNairobiDay(s.createdAt, todayKey) || s.saleDate === todayKey
  );
  const moneyLoggedToday = cashTransactions.filter((c) => isSameNairobiDay(c.createdAt, todayKey));

  const cashierSteps: GuidedStepItem[] = [
    {
      stepNumber: 1,
      title: 'Check balance & take payment',
      description: 'Check if a customer owes overdue money before loading, and record cash/M-Pesa receipts.',
      status: payments.some((p) => isSameNairobiDay(p.recordedAt, todayKey)) ? 'done' : 'current',
      actionLabel: canTransact ? 'Record payment' : undefined,
      onAction: canTransact
        ? () => {
            setPayError(null);
            setPayOpen(true);
          }
        : undefined,
    },
    {
      stepNumber: 2,
      title: 'Match M-Pesa Paybill',
      description: 'Link incoming Paybill payments to the right customer account.',
      status: unmatchedPaybillCount > 0 ? 'current' : 'done',
      statusNote:
        unmatchedPaybillCount > 0
          ? `${unmatchedPaybillCount} slip waiting`
          : 'All M-Pesa slips matched',
      actionLabel: unmatchedPaybillCount > 0 ? 'Match M-Pesa' : undefined,
      onAction:
        unmatchedPaybillCount > 0
          ? () =>
              document
                .getElementById('cashier-mpesa-section')
                ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
          : undefined,
    },
    {
      stepNumber: 3,
      title: 'Log Money In / Out',
      description: 'Record cash deposits or payouts and send them to Finance to approve.',
      status: moneyLoggedToday.length > 0 ? 'done' : 'next',
      statusNote:
        moneyLoggedToday.length > 0 ? `${moneyLoggedToday.length} logged today` : undefined,
      actionLabel: canTransact ? 'Record Money In / Out' : undefined,
      onAction: canTransact
        ? () =>
            document
              .getElementById('cashier-money-section')
              ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
        : undefined,
    },
    {
      stepNumber: 4,
      title: 'Submit Daily Sales Sheet',
      description: 'Send today’s total Cash, M-Pesa, Bank & Credit sales to Finance before closing.',
      status: salesSubmittedToday.length > 0 ? 'done' : 'next',
      statusNote:
        salesSubmittedToday.length > 0 ? 'Submitted today' : 'Required before leaving',
      actionLabel: canTransact ? 'Submit Daily Sales' : undefined,
      onAction: canTransact
        ? () =>
            document
              .getElementById('cashier-daily-sales-section')
              ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
        : undefined,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Guided 4-Step Cashier Flow */}
      <StepFlowBar
        heading="Today's Cashier Steps (1 to 4)"
        subheading="Money In/Out and Daily Sales go to Finance for approval before posting."
        steps={cashierSteps}
      />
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
                      {isDemoModeAllowed && (
                        <>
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
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Unmatched M-Pesa C2B Paybill Inbox */}
      <section id="cashier-mpesa-section" className="vb-card rounded-[20px] p-5 space-y-3">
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

          {canTransact && isDemoModeAllowed && (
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

          {payCustomerOpenInvoices.length > 0 && (
            <div
              className="p-3 rounded-xl border space-y-2.5 text-xs"
              style={{ backgroundColor: 'var(--vb-bg-elevated)', borderColor: 'var(--vb-line-gold)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold">Invoice Settlement Allocation</span>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => setAllocMode('auto_oldest')}
                    className={`px-2.5 py-1 rounded-lg font-semibold cursor-pointer ${
                      allocMode === 'auto_oldest'
                        ? 'bg-[var(--vb-accent)] text-white'
                        : 'border border-[var(--vb-line)]'
                    }`}
                  >
                    Oldest Due First (Auto)
                  </button>
                  <button
                    type="button"
                    onClick={() => setAllocMode('manual')}
                    className={`px-2.5 py-1 rounded-lg font-semibold cursor-pointer ${
                      allocMode === 'manual'
                        ? 'bg-[var(--vb-accent)] text-white'
                        : 'border border-[var(--vb-line)]'
                    }`}
                  >
                    Choose Specific Invoices
                  </button>
                </div>
              </div>

              <div className="space-y-1.5 max-h-36 overflow-y-auto">
                {payCustomerOpenInvoices.map((inv) => (
                  <div key={inv.id} className="flex items-center justify-between gap-2">
                    <span>
                      <strong className="font-mono">{inv.invoiceNumber}</strong> · Due{' '}
                      {String(inv.dueDate).slice(0, 10)} · Open{' '}
                      <strong>{formatKes(inv.remainingBalanceKes)}</strong>
                    </span>
                    {allocMode === 'manual' && (
                      <input
                        type="number"
                        min={0}
                        max={inv.remainingBalanceKes}
                        step="1"
                        placeholder="0"
                        value={manualAllocByInv[inv.id] ?? ''}
                        onChange={(e) =>
                          setManualAllocByInv((prev) => ({
                            ...prev,
                            [inv.id]: Number(e.target.value),
                          }))
                        }
                        className="w-28 px-2 py-1 rounded-lg border text-right tabular-nums"
                        style={{
                          backgroundColor: 'var(--vb-panel)',
                          borderColor: 'var(--vb-line)',
                          color: 'var(--vb-text)',
                        }}
                      />
                    )}
                  </div>
                ))}
              </div>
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
                {operationalBranches.map((b) => (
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

      {/* Stage 4: Butchery Daily Sales Tracker */}
      {canTransact && (
        <section id="cashier-daily-sales-section" className="vb-card rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-lg font-semibold">
                Butchery Daily Sales Sheets
              </h3>
              <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                Record &amp; submit daily counter Cash, M-Pesa, Bank &amp; Credit sales totals to Finance &amp; Accounts.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setDsError(null);
                setEditingSale(null);
                setDsBranchId(activeButcheries[0]?.id ?? '');
                setDsDate(getNairobiDateKey());
                setDsCashKes(0);
                setDsMpesaKes(0);
                setDsBankKes(0);
                setDsCreditKes(0);
                setDsKgSold(0);
                setDsReceipts(0);
                setDsAccId(cashAccounts[0]?.id ?? '');
                setDsNotes('');
                setDailySaleOpen(true);
              }}
              className="px-4 py-2 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Record Butchery Sale
            </button>
          </div>

          {butcheryDailySales.length === 0 ? (
            <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
              No daily butchery sales sheets recorded yet.
            </p>
          ) : (
            <div className="space-y-2.5">
              {butcheryDailySales.map((s) => {
                const meta = DOC_STATUS_META[s.status];
                const br = getBranch(s.branchId);
                return (
                  <div
                    key={s.id}
                    className="vb-card-solid rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold">{s.saleCode}</span>
                        <StatusPill label={meta.label} tone={meta.tone} />
                        <span className="font-semibold">{br?.name ?? s.branchId}</span>
                        <span className="inline-flex items-center gap-1" style={{ color: 'var(--vb-text-muted)' }}>
                          <Calendar className="w-3 h-3" />
                          {s.saleDate}
                        </span>
                      </div>
                      <p style={{ color: 'var(--vb-text-muted)' }}>
                        Cash {formatKes(s.cashKes)} · M-Pesa {formatKes(s.mpesaKes)} · Bank{' '}
                        {formatKes(s.bankKes)} · Credit {formatKes(s.creditKes)} ·{' '}
                        {formatKg(s.totalKgSold)} ({s.receiptsCount} receipts)
                      </p>
                      <p style={{ color: 'var(--vb-text-soft)' }}>
                        Recorded by {s.recordedByName}
                        {s.reviewedByName ? ` · Verified by ${s.reviewedByName}` : ''}
                      </p>
                      {s.status === 'pending' && (
                        <p className="font-semibold flex items-center gap-1.5 mt-1" style={{ color: 'var(--vb-warning)' }}>
                          <Clock className="w-3.5 h-3.5 shrink-0" />
                          Sent to Finance. Please wait. You will be told when it is approved. (Waited{' '}
                          {formatWaitDuration(s.submittedAt ?? s.createdAt)})
                        </p>
                      )}
                      {(s.status === 'rejected' || (s.status === 'draft' && Boolean(s.rejectionReason))) &&
                        s.rejectionReason && (
                          <p className="font-semibold mt-1" style={{ color: 'var(--vb-danger)' }}>
                            {s.status === 'rejected' ? 'Not approved' : 'Sent back to fix'} by Finance:{' '}
                            {s.rejectionReason}. Tap Edit &amp; Resubmit to fix and send again.
                          </p>
                        )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className="font-display text-base font-bold tabular-nums mr-1"
                        style={{ color: 'var(--vb-gold)' }}
                      >
                        {formatKes(s.totalSalesKes)}
                      </span>
                      {(s.status === 'draft' || s.status === 'rejected') && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setDsError(null);
                              setEditingSale(s);
                              setDsBranchId(s.branchId);
                              setDsDate(s.saleDate);
                              setDsCashKes(s.cashKes);
                              setDsMpesaKes(s.mpesaKes);
                              setDsBankKes(s.bankKes);
                              setDsCreditKes(s.creditKes);
                              setDsKgSold(s.totalKgSold);
                              setDsReceipts(s.receiptsCount);
                              setDsAccId(s.cashAccountId ?? cashAccounts[0]?.id ?? '');
                              setDsNotes(s.notes ?? '');
                              setDailySaleOpen(true);
                            }}
                            className="px-3 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                            style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text)' }}
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            Edit &amp; Resubmit
                          </button>
                          {s.status === 'draft' && (
                            <button
                              type="button"
                              disabled={dsBusyId === s.id}
                              onClick={async () => {
                                setDsBusyId(s.id);
                                try {
                                  await submitButcheryDailySale(s.id);
                                } finally {
                                  setDsBusyId(null);
                                }
                              }}
                              className="px-3 py-1.5 text-xs vb-btn-primary inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Send className="w-3.5 h-3.5" />
                              Submit to Finance
                            </button>
                          )}
                        </>
                      )}
                      {s.status === 'pending' && canApproveFinance && (
                        <>
                          <button
                            type="button"
                            disabled={dsBusyId === s.id}
                            onClick={async () => {
                              setDsBusyId(s.id);
                              try {
                                await decideButcheryDailySale(s.id, 'APPROVED');
                              } finally {
                                setDsBusyId(null);
                              }
                            }}
                            className="px-3 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                            style={{
                              backgroundColor: 'var(--vb-success-soft)',
                              color: 'var(--vb-success)',
                              border: '1px solid var(--vb-success)',
                            }}
                          >
                            <Check className="w-3.5 h-3.5" />
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRejectSaleErr(null);
                              setRejectSaleReason('');
                              setRejectSaleTarget({ sale: s, decision: 'SENT_BACK' });
                            }}
                            className="px-3 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                            style={{
                              backgroundColor: 'var(--vb-warning-soft)',
                              color: 'var(--vb-warning)',
                              border: '1px solid var(--vb-warning)',
                            }}
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            Send back
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRejectSaleErr(null);
                              setRejectSaleReason('');
                              setRejectSaleTarget({ sale: s, decision: 'REJECTED' });
                            }}
                            className="px-3 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                            style={{
                              backgroundColor: 'var(--vb-danger-soft)',
                              color: 'var(--vb-danger)',
                              border: '1px solid var(--vb-danger)',
                            }}
                          >
                            <X className="w-3.5 h-3.5" />
                            Reject
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Stage 4: Butchery Money In & Out (Submit to Finance & Accounts) */}
      {canTransact && (
        <section id="cashier-money-section" className="vb-card rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-lg font-semibold">
                Butchery Money In &amp; Out Submissions
              </h3>
              <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                Record counter deposits, shift cash remittances, or petty payouts and submit them to Finance &amp; Accounts.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setCtError(null);
                setEditingCashTx(null);
                setCtDir('IN');
                setCtCategory('BUTCHERY_SALE_REMITTANCE');
                setCtAccId(cashAccounts[0]?.id ?? '');
                setCtBranchId(branches[0]?.id ?? '');
                setCtAmountKes(0);
                setCtRef('');
                setCtCounterparty('');
                setCtDesc('');
                setCashTxOpen(true);
              }}
              className="px-4 py-2 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Wallet className="w-4 h-4" />
              Record Money In / Out
            </button>
          </div>

          {cashTransactions.length === 0 ? (
            <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
              No money in / out entries logged yet.
            </p>
          ) : (
            <div className="space-y-2.5">
              {cashTransactions.map((c) => {
                const meta = DOC_STATUS_META[c.status];
                const acc = cashAccounts.find((a) => a.id === c.cashAccountId);
                return (
                  <div
                    key={c.id}
                    className="vb-card-solid rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold">{c.txCode}</span>
                        <StatusPill label={meta.label} tone={meta.tone} />
                        <StatusPill
                          label={c.direction === 'IN' ? 'Money In' : 'Money Out'}
                          tone={c.direction === 'IN' ? 'success' : 'warning'}
                        />
                        <span className="font-semibold">{c.category}</span>
                      </div>
                      <p>{c.description}</p>
                      <p style={{ color: 'var(--vb-text-muted)' }}>
                        Account: {acc?.name ?? c.cashAccountId}
                        {c.referenceCode ? ` · Ref ${c.referenceCode}` : ''} · By {c.submittedByName} (
                        {formatNairobiTime(c.createdAt)})
                      </p>
                      {c.status === 'pending' && (
                        <p className="font-semibold flex items-center gap-1.5 mt-1" style={{ color: 'var(--vb-warning)' }}>
                          <Clock className="w-3.5 h-3.5 shrink-0" />
                          Sent to Finance. Please wait. You will be told when it is approved. (Waited{' '}
                          {formatWaitDuration(c.submittedAt ?? c.createdAt)})
                        </p>
                      )}
                      {(c.status === 'rejected' || (c.status === 'draft' && Boolean(c.rejectionReason))) &&
                        c.rejectionReason && (
                          <p className="font-semibold mt-1" style={{ color: 'var(--vb-danger)' }}>
                            {c.status === 'rejected' ? 'Not approved' : 'Sent back to fix'} by Finance:{' '}
                            {c.rejectionReason}. Tap Edit &amp; Resubmit to fix and send again.
                          </p>
                        )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className="font-display text-base font-bold tabular-nums mr-1 inline-flex items-center gap-1"
                        style={{ color: c.direction === 'IN' ? 'var(--vb-success)' : 'var(--vb-danger)' }}
                      >
                        {c.direction === 'IN' ? (
                          <ArrowDownLeft className="w-3.5 h-3.5" />
                        ) : (
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        )}
                        {c.direction === 'IN' ? '+' : '−'}
                        {formatKes(c.amountKes)}
                      </span>

                      {(c.status === 'draft' || c.status === 'rejected') && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setCtError(null);
                              setEditingCashTx(c);
                              setCtDir(c.direction);
                              setCtCategory(c.category);
                              setCtAccId(c.cashAccountId);
                              setCtBranchId(c.branchId ?? branches[0]?.id ?? '');
                              setCtAmountKes(c.amountKes);
                              setCtRef(c.referenceCode ?? '');
                              setCtCounterparty(c.counterparty ?? '');
                              setCtDesc(c.description);
                              setCashTxOpen(true);
                            }}
                            className="px-3 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                            style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text)' }}
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            Edit &amp; Resubmit
                          </button>
                          {c.status === 'draft' && (
                            <button
                              type="button"
                              disabled={ctBusyId === c.id}
                              onClick={async () => {
                                setCtBusyId(c.id);
                                try {
                                  await submitCashTransaction(c.id);
                                } finally {
                                  setCtBusyId(null);
                                }
                              }}
                              className="px-3 py-1.5 text-xs vb-btn-primary inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Send className="w-3.5 h-3.5" />
                              Submit to Finance
                            </button>
                          )}
                        </>
                      )}

                      {c.status === 'pending' && canApproveFinance && (
                        <>
                          <button
                            type="button"
                            disabled={ctBusyId === c.id}
                            onClick={async () => {
                              setCtBusyId(c.id);
                              try {
                                await decideCashTransaction(c.id, 'APPROVED');
                              } finally {
                                setCtBusyId(null);
                              }
                            }}
                            className="px-3 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                            style={{
                              backgroundColor: 'var(--vb-success-soft)',
                              color: 'var(--vb-success)',
                              border: '1px solid var(--vb-success)',
                            }}
                          >
                            <Check className="w-3.5 h-3.5" />
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRejectTxErr(null);
                              setRejectTxReason('');
                              setRejectTxTarget({ tx: c, decision: 'SENT_BACK' });
                            }}
                            className="px-3 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                            style={{
                              backgroundColor: 'var(--vb-warning-soft)',
                              color: 'var(--vb-warning)',
                              border: '1px solid var(--vb-warning)',
                            }}
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            Send back
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRejectTxErr(null);
                              setRejectTxReason('');
                              setRejectTxTarget({ tx: c, decision: 'REJECTED' });
                            }}
                            className="px-3 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                            style={{
                              backgroundColor: 'var(--vb-danger-soft)',
                              color: 'var(--vb-danger)',
                              border: '1px solid var(--vb-danger)',
                            }}
                          >
                            <X className="w-3.5 h-3.5" />
                            Reject
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Record / Edit Butchery Daily Sale Modal */}
      <ModalShell
        open={dailySaleOpen}
        onClose={() => {
          setDailySaleOpen(false);
          setEditingSale(null);
        }}
        title={
          editingSale
            ? `Edit & Resubmit Daily Sale — ${editingSale.saleCode}`
            : 'Record Butchery Daily Sales Sheet'
        }
        subtitle="Cashiers submit to Finance & Accounts; Finance/Admin can post directly into daily/monthly P&L."
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (dsBusy) return;
            setDsError(null);
            const total = dsCashKes + dsMpesaKes + dsBankKes + dsCreditKes;
            if (total <= 0) {
              setDsError('Total daily sales must exceed KSh 0.');
              return;
            }
            setDsBusy(true);
            try {
              const res = editingSale
                ? await submitButcheryDailySale(editingSale.id, {
                    cashKes: dsCashKes,
                    mpesaKes: dsMpesaKes,
                    bankKes: dsBankKes,
                    creditKes: dsCreditKes,
                    totalKgSold: dsKgSold,
                    receiptsCount: dsReceipts,
                    cashAccountId: dsAccId || undefined,
                    notes: dsNotes.trim() || undefined,
                  })
                : await recordButcheryDailySale({
                    branchId: dsBranchId || activeButcheries[0]?.id || '',
                    saleDate: dsDate,
                    cashKes: dsCashKes,
                    mpesaKes: dsMpesaKes,
                    bankKes: dsBankKes,
                    creditKes: dsCreditKes,
                    estimatedCogsKes: 0,
                    totalKgSold: dsKgSold,
                    receiptsCount: dsReceipts,
                    cashAccountId: dsAccId || undefined,
                    notes: dsNotes.trim() || undefined,
                    saveAsDraft: false,
                    postImmediately: canDirectPost,
                  });
              if (!res.ok) {
                setDsError(res.message);
                return;
              }
              setDailySaleOpen(false);
              setEditingSale(null);
            } finally {
              setDsBusy(false);
            }
          }}
          className="space-y-4"
        >
          {dsError && (
            <div className="p-3 rounded-xl border text-xs" style={{ backgroundColor: 'var(--vb-danger-soft)', borderColor: 'var(--vb-danger)', color: 'var(--vb-danger)' }}>
              {dsError}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Butchery Branch</label>
              <select
                disabled={Boolean(editingSale)}
                value={dsBranchId || activeButcheries[0]?.id || ''}
                onChange={(e) => setDsBranchId(e.target.value)}
                className="w-full vb-input text-sm disabled:opacity-60"
              >
                {activeButcheries.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Sale Date</label>
              <input
                type="date"
                required
                disabled={Boolean(editingSale)}
                value={dsDate}
                onChange={(e) => setDsDate(e.target.value)}
                className="w-full vb-input text-sm disabled:opacity-60"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Cash Sales (KSh)</label>
              <input type="number" min={0} value={dsCashKes} onChange={(e) => setDsCashKes(Number(e.target.value))} className="w-full vb-input text-sm tabular-nums" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">M-Pesa Sales (KSh)</label>
              <input type="number" min={0} value={dsMpesaKes} onChange={(e) => setDsMpesaKes(Number(e.target.value))} className="w-full vb-input text-sm tabular-nums" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Bank / PDQ Card (KSh)</label>
              <input type="number" min={0} value={dsBankKes} onChange={(e) => setDsBankKes(Number(e.target.value))} className="w-full vb-input text-sm tabular-nums" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Credit Sales (KSh)</label>
              <input type="number" min={0} value={dsCreditKes} onChange={(e) => setDsCreditKes(Number(e.target.value))} className="w-full vb-input text-sm tabular-nums" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Total Weight Sold (kg)</label>
              <input type="number" min={0} step="0.5" value={dsKgSold} onChange={(e) => setDsKgSold(Number(e.target.value))} className="w-full vb-input text-sm tabular-nums" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Receipts Count</label>
              <input type="number" min={0} value={dsReceipts} onChange={(e) => setDsReceipts(Number(e.target.value))} className="w-full vb-input text-sm tabular-nums" />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Deposit Destination Account</label>
              <select value={dsAccId} onChange={(e) => setDsAccId(e.target.value)} className="w-full vb-input text-sm">
                <option value="">— Report Only —</option>
                {cashAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.code})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Notes</label>
              <input type="text" value={dsNotes} onChange={(e) => setDsNotes(e.target.value)} placeholder="e.g. Shift closing Z-report" className="w-full vb-input text-sm" />
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-xs font-semibold">
              Total:{' '}
              <strong style={{ color: 'var(--vb-gold)' }}>
                {formatKes(dsCashKes + dsMpesaKes + dsBankKes + dsCreditKes)}
              </strong>
            </span>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setDailySaleOpen(false);
                  setEditingSale(null);
                }}
                className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
              >
                Cancel
              </button>
              {!editingSale && (
                <button
                  type="button"
                  disabled={dsBusy}
                  onClick={async () => {
                    if (dsBusy) return;
                    setDsError(null);
                    const total = dsCashKes + dsMpesaKes + dsBankKes + dsCreditKes;
                    if (total <= 0) {
                      setDsError('Total daily sales must exceed KSh 0.');
                      return;
                    }
                    setDsBusy(true);
                    try {
                      const res = await recordButcheryDailySale({
                        branchId: dsBranchId || activeButcheries[0]?.id || '',
                        saleDate: dsDate,
                        cashKes: dsCashKes,
                        mpesaKes: dsMpesaKes,
                        bankKes: dsBankKes,
                        creditKes: dsCreditKes,
                        estimatedCogsKes: 0,
                        totalKgSold: dsKgSold,
                        receiptsCount: dsReceipts,
                        cashAccountId: dsAccId || undefined,
                        notes: dsNotes.trim() || undefined,
                        saveAsDraft: true,
                      });
                      if (!res.ok) {
                        setDsError(res.message);
                        return;
                      }
                      setDailySaleOpen(false);
                    } finally {
                      setDsBusy(false);
                    }
                  }}
                  className="px-4 py-2 rounded-full border text-xs font-semibold cursor-pointer"
                  style={{ borderColor: 'var(--vb-line-gold)', color: 'var(--vb-gold)' }}
                >
                  Save Draft
                </button>
              )}
              <button type="submit" disabled={dsBusy} className="px-5 py-2 text-xs vb-btn-primary cursor-pointer disabled:opacity-50">
                {dsBusy
                  ? 'Saving...'
                  : editingSale
                    ? 'Resubmit to Finance'
                    : canDirectPost
                      ? 'Post Daily Sales'
                      : 'Submit to Finance & Accounts'}
              </button>
            </div>
          </div>
        </form>
      </ModalShell>

      {/* Record / Edit Money In / Out Modal */}
      <ModalShell
        open={cashTxOpen}
        onClose={() => {
          setCashTxOpen(false);
          setEditingCashTx(null);
        }}
        title={
          editingCashTx
            ? `Edit & Resubmit Cash Entry — ${editingCashTx.txCode}`
            : 'Record Butchery Money In / Out'
        }
        subtitle="Cashiers submit cash movements for Finance & Accounts verification."
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (ctBusy) return;
            setCtError(null);
            const accId = ctAccId || cashAccounts[0]?.id || '';
            if (!accId || ctAmountKes <= 0 || ctDesc.trim().length < 3) {
              setCtError('Select account, positive amount, and description (3+ chars).');
              return;
            }
            setCtBusy(true);
            try {
              const res = editingCashTx
                ? await submitCashTransaction(editingCashTx.id, {
                    amountKes: ctAmountKes,
                    cashAccountId: accId,
                    description: ctDesc.trim(),
                    referenceCode: ctRef.trim() || undefined,
                    counterparty: ctCounterparty.trim() || undefined,
                  })
                : await recordCashTransaction({
                    direction: ctDir,
                    category: ctCategory,
                    cashAccountId: accId,
                    branchId: ctBranchId || branches[0]?.id || undefined,
                    amountKes: ctAmountKes,
                    counterparty: ctCounterparty.trim() || undefined,
                    referenceCode: ctRef.trim() || undefined,
                    description: ctDesc.trim(),
                    submitNow: true,
                    postImmediately: canDirectPost,
                  });
              if (!res.ok) {
                setCtError(res.message);
                return;
              }
              setCashTxOpen(false);
              setEditingCashTx(null);
            } finally {
              setCtBusy(false);
            }
          }}
          className="space-y-4"
        >
          {ctError && (
            <div className="p-3 rounded-xl border text-xs" style={{ backgroundColor: 'var(--vb-danger-soft)', borderColor: 'var(--vb-danger)', color: 'var(--vb-danger)' }}>
              {ctError}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Direction</label>
              <select
                disabled={Boolean(editingCashTx)}
                value={ctDir}
                onChange={(e) => setCtDir(e.target.value as 'IN' | 'OUT')}
                className="w-full vb-input text-sm disabled:opacity-60"
              >
                <option value="IN">Money In (Cash / M-Pesa Remittance)</option>
                <option value="OUT">Money Out (Shift Payout / Expense)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Category</label>
              <select
                disabled={Boolean(editingCashTx)}
                value={ctCategory}
                onChange={(e) => setCtCategory(e.target.value)}
                className="w-full vb-input text-sm disabled:opacity-60"
              >
                <option value="BUTCHERY_SALE_REMITTANCE">Butchery Sale Remittance</option>
                <option value="PETTY_CASH">Petty Cash</option>
                <option value="BANK_DEPOSIT">Bank Deposit / Till Transfer</option>
                <option value="FLOAT_TOPUP">Float Top-Up</option>
                <option value="OTHER_INFLOW">Other Inflow</option>
                <option value="OTHER_OUTFLOW">Other Outflow</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Target Cash / Till Account</label>
              <select
                value={ctAccId || cashAccounts[0]?.id || ''}
                onChange={(e) => setCtAccId(e.target.value)}
                className="w-full vb-input text-sm"
              >
                {cashAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.code})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Amount (KSh)</label>
              <input
                type="number"
                min={1}
                required
                value={ctAmountKes}
                onChange={(e) => setCtAmountKes(Number(e.target.value))}
                className="w-full vb-input text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Reference (Optional)</label>
              <input type="text" value={ctRef} onChange={(e) => setCtRef(e.target.value)} placeholder="e.g. TILL-CLOSE-01" className="w-full vb-input text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Payee / Payer (Optional)</label>
              <input type="text" value={ctCounterparty} onChange={(e) => setCtCounterparty(e.target.value)} placeholder="e.g. Shift Cashier / Vendor" className="w-full vb-input text-sm" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Description</label>
            <input type="text" required value={ctDesc} onChange={(e) => setCtDesc(e.target.value)} placeholder="Explain money in or out..." className="w-full vb-input text-sm" />
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setCashTxOpen(false);
                setEditingCashTx(null);
              }}
              className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
            >
              Cancel
            </button>
            {!editingCashTx && (
              <button
                type="button"
                disabled={ctBusy}
                onClick={async () => {
                  if (ctBusy) return;
                  setCtError(null);
                  const accId = ctAccId || cashAccounts[0]?.id || '';
                  if (!accId || ctAmountKes <= 0 || ctDesc.trim().length < 3) {
                    setCtError('Select account, positive amount, and description.');
                    return;
                  }
                  setCtBusy(true);
                  try {
                    const res = await recordCashTransaction({
                      direction: ctDir,
                      category: ctCategory,
                      cashAccountId: accId,
                      branchId: ctBranchId || branches[0]?.id || undefined,
                      amountKes: ctAmountKes,
                      counterparty: ctCounterparty.trim() || undefined,
                      referenceCode: ctRef.trim() || undefined,
                      description: ctDesc.trim(),
                      submitNow: false,
                    });
                    if (!res.ok) {
                      setCtError(res.message);
                      return;
                    }
                    setCashTxOpen(false);
                  } finally {
                    setCtBusy(false);
                  }
                }}
                className="px-4 py-2 rounded-full border text-xs font-semibold cursor-pointer"
                style={{ borderColor: 'var(--vb-line-gold)', color: 'var(--vb-gold)' }}
              >
                Save Draft
              </button>
            )}
            <button type="submit" disabled={ctBusy} className="px-5 py-2 text-xs vb-btn-primary cursor-pointer disabled:opacity-50">
              {ctBusy
                ? 'Saving...'
                : editingCashTx
                  ? 'Resubmit to Finance'
                  : canDirectPost
                    ? 'Approve & Post Now'
                    : 'Submit to Finance & Accounts'}
            </button>
          </div>
        </form>
      </ModalShell>

      {/* Send Back / Reject Daily Sale Modal */}
      <ModalShell
        open={Boolean(rejectSaleTarget)}
        onClose={() => setRejectSaleTarget(null)}
        title={
          rejectSaleTarget?.decision === 'SENT_BACK'
            ? `Send Back Daily Sale — ${rejectSaleTarget.sale.saleCode}`
            : `Reject Daily Sale — ${rejectSaleTarget?.sale.saleCode ?? ''}`
        }
        subtitle="Write a clear plain reason so the Cashier knows what to fix."
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!rejectSaleTarget) return;
            if (rejectSaleReason.trim().length < 3) {
              setRejectSaleErr('Write at least 3 letters explaining what to fix.');
              return;
            }
            setDsBusyId(rejectSaleTarget.sale.id);
            setRejectSaleErr(null);
            try {
              const res = await decideButcheryDailySale(
                rejectSaleTarget.sale.id,
                rejectSaleTarget.decision,
                rejectSaleReason.trim()
              );
              if (!res.ok) {
                setRejectSaleErr(res.message);
                return;
              }
              setRejectSaleTarget(null);
            } finally {
              setDsBusyId(null);
            }
          }}
          className="space-y-4"
        >
          {rejectSaleErr && (
            <div className="p-3 rounded-xl border text-xs" style={{ backgroundColor: 'var(--vb-danger-soft)', borderColor: 'var(--vb-danger)', color: 'var(--vb-danger)' }}>
              {rejectSaleErr}
            </div>
          )}
          <textarea rows={3} required value={rejectSaleReason} onChange={(e) => setRejectSaleReason(e.target.value)} placeholder="Write in plain words what needs fixing..." className="w-full vb-input text-sm" />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setRejectSaleTarget(null)} className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer">Cancel</button>
            <button
              type="submit"
              disabled={dsBusyId === rejectSaleTarget?.sale.id}
              className="px-5 py-2 text-xs rounded-full font-semibold cursor-pointer"
              style={{
                backgroundColor:
                  rejectSaleTarget?.decision === 'SENT_BACK' ? 'var(--vb-warning)' : 'var(--vb-danger)',
                color: '#fff',
              }}
            >
              {rejectSaleTarget?.decision === 'SENT_BACK' ? 'Send back to Cashier' : 'Confirm Reject'}
            </button>
          </div>
        </form>
      </ModalShell>

      {/* Send Back / Reject Money In/Out Modal */}
      <ModalShell
        open={Boolean(rejectTxTarget)}
        onClose={() => setRejectTxTarget(null)}
        title={
          rejectTxTarget?.decision === 'SENT_BACK'
            ? `Send Back Money Entry — ${rejectTxTarget.tx.txCode}`
            : `Reject Money Entry — ${rejectTxTarget?.tx.txCode ?? ''}`
        }
        subtitle="Write a clear plain reason so the Cashier knows what to fix."
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!rejectTxTarget) return;
            if (rejectTxReason.trim().length < 3) {
              setRejectTxErr('Write at least 3 letters explaining what to fix.');
              return;
            }
            setCtBusyId(rejectTxTarget.tx.id);
            setRejectTxErr(null);
            try {
              const res = await decideCashTransaction(
                rejectTxTarget.tx.id,
                rejectTxTarget.decision,
                rejectTxReason.trim()
              );
              if (!res.ok) {
                setRejectTxErr(res.message);
                return;
              }
              setRejectTxTarget(null);
            } finally {
              setCtBusyId(null);
            }
          }}
          className="space-y-4"
        >
          {rejectTxErr && (
            <div className="p-3 rounded-xl border text-xs" style={{ backgroundColor: 'var(--vb-danger-soft)', borderColor: 'var(--vb-danger)', color: 'var(--vb-danger)' }}>
              {rejectTxErr}
            </div>
          )}
          <textarea rows={3} required value={rejectTxReason} onChange={(e) => setRejectTxReason(e.target.value)} placeholder="Write in plain words what needs fixing..." className="w-full vb-input text-sm" />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setRejectTxTarget(null)} className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer">Cancel</button>
            <button
              type="submit"
              disabled={ctBusyId === rejectTxTarget?.tx.id}
              className="px-5 py-2 text-xs rounded-full font-semibold cursor-pointer"
              style={{
                backgroundColor:
                  rejectTxTarget?.decision === 'SENT_BACK' ? 'var(--vb-warning)' : 'var(--vb-danger)',
                color: '#fff',
              }}
            >
              {rejectTxTarget?.decision === 'SENT_BACK' ? 'Send back to Cashier' : 'Confirm Reject'}
            </button>
          </div>
        </form>
      </ModalShell>
    </div>
  );
}

