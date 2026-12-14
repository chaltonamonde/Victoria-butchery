import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  HandCoins,
  MessageCircle,
  Scale,
  Store,
  Truck,
  X,
  XCircle,
} from 'lucide-react';
import {
  victoriaApi,
  type ButcheryCarcassOrderItem,
  type ButcheryDebtItem,
  type ButcheryOrdersDebtsResponse,
  type CarcassDestinationTypeApi,
  type CarcassOrderStatusApi,
} from '../../api/victoriaApi';
import { useVictoriaStore } from '../../store/storeContext';
import { formatKes } from '../../utils/formatters';

interface Props {
  ordersDebts: ButcheryOrdersDebtsResponse | null;
  branchId: string;
  onChanged: () => Promise<void>;
}

type SubTab = 'carcass' | 'debts';

const STATUS_STYLE: Record<CarcassOrderStatusApi, { label: string; cls: string }> = {
  REQUESTED: {
    label: 'Requested',
    cls: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
  },
  APPROVED: {
    label: 'Approved',
    cls: 'bg-sky-500/15 text-sky-300 border-sky-500/35',
  },
  WEIGHED_DISPATCHED: {
    label: 'Weighed & Dispatched',
    cls: 'bg-indigo-500/20 text-indigo-200 border-indigo-500/40',
  },
  DELIVERED: {
    label: 'Delivered',
    cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
  },
  CANCELLED: {
    label: 'Cancelled',
    cls: 'bg-rose-500/15 text-rose-300 border-rose-500/35',
  },
};

function normalizeKenyanWhatsAppPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('0') && digits.length === 10) return `254${digits.slice(1)}`;
  if (digits.startsWith('254')) return digits;
  return digits;
}

export function ButcheryLiveOrdersDebtsPanel({ ordersDebts, branchId, onChanged }: Props) {
  const { pushToast } = useVictoriaStore();
  const [subTab, setSubTab] = useState<SubTab>('carcass');
  const [submitting, setSubmitting] = useState(false);

  // Create Carcass Order form state
  const [destType, setDestType] = useState<CarcassDestinationTypeApi>('HOTEL_CLIENT');
  const [customerId, setCustomerId] = useState('');
  const [carcassProductId, setCarcassProductId] = useState('');
  const [carcassCount, setCarcassCount] = useState('1');
  const [estWeightKg, setEstWeightKg] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'CREDIT' | 'CASH' | 'MPESA'>('CREDIT');
  const [deliveryDate, setDeliveryDate] = useState(() => {
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
    return tomorrow.toISOString().slice(0, 10);
  });
  const [orderNotes, setOrderNotes] = useState('');

  // Weigh & Dispatch modal state
  const [dispatchOrder, setDispatchOrder] = useState<ButcheryCarcassOrderItem | null>(null);
  const [actualWeightKg, setActualWeightKg] = useState('');
  const [vehicleReg, setVehicleReg] = useState('KDN 412B');
  const [driverName, setDriverName] = useState('');

  // Cancel modal state
  const [cancelOrder, setCancelOrder] = useState<ButcheryCarcassOrderItem | null>(null);
  const [cancelReason, setCancelReason] = useState('');

  // Collect Debt Payment modal state
  const [collectTarget, setCollectTarget] = useState<ButcheryDebtItem | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<'MPESA' | 'CASH' | 'BANK'>('MPESA');
  const [payRef, setPayRef] = useState('');
  const [payNote, setPayNote] = useState('');
  const [debtFilter, setDebtFilter] = useState<'OPEN' | 'ALL'>('OPEN');

  const selectedCarcass = useMemo(
    () => (ordersDebts?.carcassProducts ?? []).find((c) => c.id === carcassProductId) ?? null,
    [ordersDebts, carcassProductId]
  );

  const estPricePerKg = useMemo(() => {
    if (!selectedCarcass) return 0;
    return destType === 'HOTEL_CLIENT'
      ? selectedCarcass.hotelPricePerKgKes
      : selectedCarcass.internalTransferPerKgKes;
  }, [selectedCarcass, destType]);

  const previewWeightKg = useMemo(() => {
    const custom = Number(estWeightKg);
    if (custom > 0) return custom;
    if (!selectedCarcass) return 0;
    const cnt = Math.max(1, Number(carcassCount) || 1);
    return Math.round(cnt * selectedCarcass.unitWeightKg * 100) / 100;
  }, [estWeightKg, selectedCarcass, carcassCount]);

  const visibleDebts = useMemo(() => {
    const all = ordersDebts?.debts ?? [];
    return debtFilter === 'OPEN' ? all.filter((d) => !d.isSettled) : all;
  }, [ordersDebts, debtFilter]);

  const handleCreateCarcassOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    const count = Math.max(1, Number(carcassCount) || 1);
    if (!carcassProductId || !(previewWeightKg > 0)) {
      pushToast({
        tone: 'warning',
        title: 'Incomplete carcass order',
        description: 'Select a beef or goat carcass and confirm estimated weight.',
      });
      return;
    }
    if (destType === 'HOTEL_CLIENT' && !customerId) {
      pushToast({
        tone: 'warning',
        title: 'Select hotel customer',
        description: 'Pick which hotel or wholesale client this carcass order is for.',
      });
      return;
    }

    setSubmitting(true);
    try {
      const res = await victoriaApi.createButcheryCarcassOrder({
        branchId,
        destinationType: destType,
        customerId: destType === 'HOTEL_CLIENT' ? customerId : null,
        carcassProductId,
        carcassCount: count,
        estimatedWeightKg: previewWeightKg,
        paymentMethod: destType === 'HOTEL_CLIENT' ? paymentMethod : 'CREDIT',
        requestedDeliveryDate: deliveryDate,
        notes: orderNotes.trim() || undefined,
      });
      pushToast({
        tone: 'success',
        title: `Carcass Order ${res.carcassOrder.orderCode} submitted`,
        description: 'Sent to Plant Operations for approval and catch-weight dispatch.',
      });
      setEstWeightKg('');
      setOrderNotes('');
      await onChanged();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Could not place carcass order',
        description: err instanceof Error ? err.message : 'Request failed.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickTransition = async (
    order: ButcheryCarcassOrderItem,
    status: 'APPROVED' | 'DELIVERED'
  ) => {
    setSubmitting(true);
    try {
      await victoriaApi.transitionButcheryCarcassOrder(order.id, { status });
      pushToast({
        tone: 'success',
        title: `${order.orderCode} → ${STATUS_STYLE[status].label}`,
        description:
          status === 'DELIVERED'
            ? order.destinationType === 'GILGIL_MAIN_BUTCHERY'
              ? 'Carcass received into Gilgil Counter Chiller stock automatically!'
              : 'Hotel delivery confirmed & synced to Main Office receivables and daily sales.'
            : 'Ready for catch-weight dispatch from Nakuru Central Plant.',
      });
      await onChanged();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Status update failed',
        description: err instanceof Error ? err.message : 'Request failed.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleWeighDispatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dispatchOrder || !(Number(actualWeightKg) > 0)) return;
    setSubmitting(true);
    try {
      await victoriaApi.transitionButcheryCarcassOrder(dispatchOrder.id, {
        status: 'WEIGHED_DISPATCHED',
        actualWeightKg: Number(actualWeightKg),
        vehicleReg: vehicleReg.trim() || undefined,
        driverName: driverName.trim() || undefined,
      });
      pushToast({
        tone: 'success',
        title: `${dispatchOrder.orderCode} weighed & dispatched`,
        description: `Actual weight ${Number(actualWeightKg).toFixed(1)} kg logged. Gilgil counter notified.`,
      });
      setDispatchOrder(null);
      await onChanged();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Dispatch failed',
        description: err instanceof Error ? err.message : 'Request failed.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelOrder || cancelReason.trim().length < 3) return;
    setSubmitting(true);
    try {
      await victoriaApi.transitionButcheryCarcassOrder(cancelOrder.id, {
        status: 'CANCELLED',
        rejectionReason: cancelReason.trim(),
      });
      pushToast({
        tone: 'warning',
        title: `${cancelOrder.orderCode} cancelled`,
        description: cancelReason.trim(),
      });
      setCancelOrder(null);
      setCancelReason('');
      await onChanged();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Cancellation failed',
        description: err instanceof Error ? err.message : 'Request failed.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCollectDebt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!collectTarget || !(Number(payAmount) > 0)) return;
    setSubmitting(true);
    try {
      const res = await victoriaApi.collectButcheryDebt(collectTarget.id, {
        amountKes: Number(payAmount),
        method: payMethod,
        referenceCode: payRef.trim() || undefined,
        note: payNote.trim() || undefined,
      });
      pushToast({
        tone: 'success',
        title: `Payment ${res.receiptNumber} recorded`,
        description: `${formatKes(res.amountKes)} (${res.method}) applied to ${collectTarget.debtCode}. Remaining: ${formatKes(res.remainingDebtKes)}.`,
      });
      setCollectTarget(null);
      setPayAmount('');
      setPayRef('');
      setPayNote('');
      await onChanged();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Payment failed',
        description: err instanceof Error ? err.message : 'Could not record debt payment.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const summary = ordersDebts?.summary;

  return (
    <div className="space-y-5">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="vb-card rounded-2xl p-3.5 border" style={{ borderColor: 'var(--vb-line-strong)' }}>
          <div className="text-[11px]" style={{ color: 'var(--vb-text-soft)' }}>Open Carcass Orders</div>
          <div className="text-lg font-extrabold text-amber-300 mt-0.5">
            {summary?.openCarcassOrdersCount ?? 0}
          </div>
          <div className="text-[11px]" style={{ color: 'var(--vb-text-muted)' }}>
            {summary?.dispatchedCarcassOrdersCount ?? 0} in transit
          </div>
        </div>
        <div className="vb-card rounded-2xl p-3.5 border" style={{ borderColor: 'var(--vb-line)' }}>
          <div className="text-[11px]" style={{ color: 'var(--vb-text-soft)' }}>Open Credit Debts</div>
          <div className="text-lg font-extrabold text-rose-300 mt-0.5">
            {formatKes(summary?.totalReceivableKes ?? 0)}
          </div>
          <div className="text-[11px]" style={{ color: 'var(--vb-text-muted)' }}>
            {summary?.openDebtsCount ?? 0} unpaid invoices
          </div>
        </div>
        <div className="vb-card rounded-2xl p-3.5 border" style={{ borderColor: 'var(--vb-line)' }}>
          <div className="text-[11px]" style={{ color: 'var(--vb-text-soft)' }}>Overdue Accounts</div>
          <div
            className={`text-lg font-extrabold mt-0.5 ${
              (summary?.overdueDebtsCount ?? 0) > 0 ? 'text-rose-400' : 'text-emerald-400'
            }`}
          >
            {summary?.overdueDebtsCount ?? 0}
          </div>
        </div>
        <div className="vb-card rounded-2xl p-3.5 border" style={{ borderColor: 'var(--vb-line)' }}>
          <div className="text-[11px]" style={{ color: 'var(--vb-text-soft)' }}>Collected Today</div>
          <div className="text-lg font-extrabold text-emerald-400 mt-0.5">
            {formatKes(summary?.collectedTodayKes ?? 0)}
          </div>
        </div>
        <div className="vb-card rounded-2xl p-3.5 border" style={{ borderColor: 'var(--vb-line)' }}>
          <div className="text-[11px]" style={{ color: 'var(--vb-text-soft)' }}>Main Office Sync</div>
          <div className="text-xs font-bold text-emerald-300 mt-1 flex items-center gap-1">
            <CheckCircle2 className="w-4 h-4" />
            Live Ledger Connected
          </div>
        </div>
      </div>

      {/* Sub-Tabs */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setSubTab('carcass')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold border cursor-pointer ${
            subTab === 'carcass'
              ? 'bg-rose-600 text-white border-rose-500'
              : 'border-[var(--vb-line-strong)]'
          }`}
          style={subTab === 'carcass' ? undefined : { color: 'var(--vb-text)', background: 'var(--vb-panel)' }}
        >
          <Truck className="w-4 h-4" />
          Hotel &amp; Gilgil Carcass Orders ({ordersDebts?.carcassOrders.length ?? 0})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('debts')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold border cursor-pointer ${
            subTab === 'debts'
              ? 'bg-rose-600 text-white border-rose-500'
              : 'border-[var(--vb-line-strong)]'
          }`}
          style={subTab === 'debts' ? undefined : { color: 'var(--vb-text)', background: 'var(--vb-panel)' }}
        >
          <HandCoins className="w-4 h-4" />
          Debts &amp; Payment Collection ({summary?.openDebtsCount ?? 0} Open)
        </button>
      </div>

      {/* SUB-TAB 1: CARCASS ORDERS */}
      {subTab === 'carcass' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* New Carcass Order Form */}
          <form
            onSubmit={handleCreateCarcassOrder}
            className="xl:col-span-4 vb-card rounded-3xl p-5 border space-y-3 text-xs"
            style={{ borderColor: 'var(--vb-line-strong)' }}
          >
            <h3 className="text-sm font-bold" style={{ color: 'var(--vb-text)' }}>
              Place Whole Carcass Order
            </h3>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setDestType('HOTEL_CLIENT')}
                className={`p-2.5 rounded-xl border text-left font-bold cursor-pointer flex items-center gap-2 ${
                  destType === 'HOTEL_CLIENT'
                    ? 'bg-rose-600 text-white border-rose-500'
                    : 'border-[var(--vb-line-strong)]'
                }`}
                style={destType === 'HOTEL_CLIENT' ? undefined : { color: 'var(--vb-text)' }}
              >
                <Building2 className="w-4 h-4 shrink-0" />
                <span>Hotel Client</span>
              </button>
              <button
                type="button"
                onClick={() => setDestType('GILGIL_MAIN_BUTCHERY')}
                className={`p-2.5 rounded-xl border text-left font-bold cursor-pointer flex items-center gap-2 ${
                  destType === 'GILGIL_MAIN_BUTCHERY'
                    ? 'bg-emerald-600 text-white border-emerald-500'
                    : 'border-[var(--vb-line-strong)]'
                }`}
                style={destType === 'GILGIL_MAIN_BUTCHERY' ? undefined : { color: 'var(--vb-text)' }}
              >
                <Store className="w-4 h-4 shrink-0" />
                <span>Gilgil Main Shop</span>
              </button>
            </div>

            {destType === 'HOTEL_CLIENT' && (
              <label className="block space-y-1">
                <span style={{ color: 'var(--vb-text-muted)' }}>Hotel / Wholesale Client</span>
                <select
                  value={customerId}
                  onChange={(e) => setCustomerId(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-xl border bg-[var(--vb-panel)]"
                  style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                >
                  <option value="">— Select hotel / client —</option>
                  {(ordersDebts?.hotelCustomers ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.city}) · Avail Credit: {formatKes(c.availableCreditKes)}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <label className="block space-y-1">
              <span style={{ color: 'var(--vb-text-muted)' }}>Carcass Type</span>
              <select
                value={carcassProductId}
                onChange={(e) => {
                  setCarcassProductId(e.target.value);
                  setEstWeightKg('');
                }}
                required
                className="w-full px-3 py-2 rounded-xl border bg-[var(--vb-panel)]"
                style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
              >
                <option value="">— Select Beef Side or Whole Goat —</option>
                {(ordersDebts?.carcassProducts ?? []).map((cp) => (
                  <option key={cp.id} value={cp.id}>
                    {cp.name} (~{cp.unitWeightKg} kg each ·{' '}
                    {formatKes(
                      destType === 'HOTEL_CLIENT'
                        ? cp.hotelPricePerKgKes
                        : cp.internalTransferPerKgKes
                    )}
                    /kg)
                  </option>
                ))}
              </select>
            </label>

            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <span style={{ color: 'var(--vb-text-muted)' }}>Carcass Count</span>
                <input
                  type="number"
                  min="1"
                  max="100"
                  value={carcassCount}
                  onChange={(e) => {
                    setCarcassCount(e.target.value);
                    setEstWeightKg('');
                  }}
                  required
                  className="w-full px-3 py-2 rounded-xl border bg-transparent"
                  style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                />
              </label>
              <label className="block space-y-1">
                <span style={{ color: 'var(--vb-text-muted)' }}>Est. Weight (kg)</span>
                <input
                  type="number"
                  step="0.5"
                  min="1"
                  value={estWeightKg || (previewWeightKg > 0 ? String(previewWeightKg) : '')}
                  onChange={(e) => setEstWeightKg(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-xl border bg-transparent"
                  style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <span style={{ color: 'var(--vb-text-muted)' }}>Delivery Date</span>
                <input
                  type="date"
                  value={deliveryDate}
                  onChange={(e) => setDeliveryDate(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-xl border bg-transparent"
                  style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                />
              </label>
              {destType === 'HOTEL_CLIENT' && (
                <label className="block space-y-1">
                  <span style={{ color: 'var(--vb-text-muted)' }}>Payment Terms</span>
                  <select
                    value={paymentMethod}
                    onChange={(e) =>
                      setPaymentMethod(e.target.value as 'CREDIT' | 'CASH' | 'MPESA')
                    }
                    className="w-full px-3 py-2 rounded-xl border bg-[var(--vb-panel)]"
                    style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                  >
                    <option value="CREDIT">Approved Credit (14d)</option>
                    <option value="MPESA">M-Pesa</option>
                    <option value="CASH">Cash on Delivery</option>
                  </select>
                </label>
              )}
            </div>

            {selectedCarcass && previewWeightKg > 0 && (
              <div
                className="rounded-xl p-2.5 border flex justify-between items-center"
                style={{ borderColor: 'var(--vb-line)', background: 'var(--vb-panel)' }}
              >
                <span style={{ color: 'var(--vb-text-muted)' }}>
                  Est. Value ({formatKes(estPricePerKg)}/kg)
                </span>
                <span className="font-extrabold text-emerald-400">
                  {formatKes(previewWeightKg * estPricePerKg)}
                </span>
              </div>
            )}

            <input
              value={orderNotes}
              onChange={(e) => setOrderNotes(e.target.value)}
              placeholder="Cut instructions / cold-chain delivery window"
              className="w-full px-3 py-2 rounded-xl border bg-transparent"
              style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text)' }}
            />

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 rounded-xl font-bold bg-rose-600 text-white hover:bg-rose-500 cursor-pointer"
            >
              {submitting ? 'Submitting Order...' : 'Submit Carcass Order'}
            </button>
          </form>

          {/* Carcass Orders Board */}
          <div className="xl:col-span-8 space-y-3">
            {(ordersDebts?.carcassOrders ?? []).map((order) => {
              const badge = STATUS_STYLE[order.status];
              return (
                <div
                  key={order.id}
                  className="vb-card rounded-2xl p-4 border space-y-3"
                  style={{ borderColor: 'var(--vb-line-strong)' }}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold" style={{ color: 'var(--vb-text)' }}>
                          {order.orderCode}
                        </span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${badge.cls}`}>
                          {badge.label}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            order.destinationType === 'HOTEL_CLIENT'
                              ? 'bg-purple-500/15 text-purple-200 border-purple-500/35'
                              : 'bg-emerald-500/15 text-emerald-200 border-emerald-500/35'
                          }`}
                        >
                          {order.destinationType === 'HOTEL_CLIENT' ? 'Hotel Order' : 'Gilgil Main Restock'}
                        </span>
                      </div>
                      <h4 className="text-sm font-bold mt-1" style={{ color: 'var(--vb-text)' }}>
                        {order.customerName ?? 'Gilgil Main Butchery'} — {order.carcassCount} ×{' '}
                        {order.carcassProductName}
                      </h4>
                      <div className="text-xs mt-0.5" style={{ color: 'var(--vb-text-muted)' }}>
                        Delivery: {new Date(order.requestedDeliveryDate).toLocaleDateString()} ·
                        Requested by {order.requestedByName}
                        {order.vehicleReg ? ` · Truck ${order.vehicleReg}` : ''}
                        {order.driverName ? ` (${order.driverName})` : ''}
                      </div>
                    </div>

                    <div className="text-right text-xs">
                      <div className="font-extrabold text-emerald-400 text-sm">
                        {formatKes(order.actualTotalKes ?? order.estimatedTotalKes)}
                      </div>
                      <div style={{ color: 'var(--vb-text-muted)' }}>
                        {order.actualWeightKg != null
                          ? `Actual ${order.actualWeightKg.toFixed(1)} kg (est ${order.estimatedWeightKg.toFixed(1)} kg)`
                          : `Est ${order.estimatedWeightKg.toFixed(1)} kg`}{' '}
                        @ {formatKes(order.pricePerKgKes)}/kg
                      </div>
                    </div>
                  </div>

                  {order.rejectionReason && (
                    <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-xl px-3 py-2">
                      Cancellation reason: {order.rejectionReason}
                    </div>
                  )}

                  {/* Workflow Action Buttons */}
                  <div
                    className="pt-2 border-t flex flex-wrap items-center justify-between gap-2 text-xs"
                    style={{ borderColor: 'var(--vb-line)' }}
                  >
                    <span style={{ color: 'var(--vb-text-soft)' }}>
                      {order.linkedStockBatchId
                        ? '✓ Added to Gilgil Chiller Stock'
                        : order.linkedDebtId
                          ? '✓ Credit Debt Posted to Finance Ledger'
                          : order.notes || 'Catch-weight billed on actual weighed kg at dispatch'}
                    </span>

                    <div className="flex flex-wrap gap-2">
                      {order.status === 'REQUESTED' && ordersDebts?.canApproveOrders && (
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => void handleQuickTransition(order, 'APPROVED')}
                          className="px-3 py-1.5 rounded-xl font-bold bg-sky-600 text-white hover:bg-sky-500 cursor-pointer"
                        >
                          Approve Order
                        </button>
                      )}
                      {order.status === 'APPROVED' && ordersDebts?.canApproveOrders && (
                        <button
                          type="button"
                          onClick={() => {
                            setDispatchOrder(order);
                            setActualWeightKg(String(order.estimatedWeightKg));
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl font-bold bg-indigo-600 text-white hover:bg-indigo-500 cursor-pointer"
                        >
                          <Scale className="w-3.5 h-3.5" />
                          Weigh &amp; Dispatch
                        </button>
                      )}
                      {order.status === 'WEIGHED_DISPATCHED' && (
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => void handleQuickTransition(order, 'DELIVERED')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl font-bold bg-emerald-600 text-white hover:bg-emerald-500 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {order.destinationType === 'GILGIL_MAIN_BUTCHERY'
                            ? 'Confirm Received Into Chiller'
                            : 'Confirm Delivered to Hotel'}
                        </button>
                      )}
                      {(order.status === 'REQUESTED' || order.status === 'APPROVED') && (
                        <button
                          type="button"
                          onClick={() => {
                            setCancelOrder(order);
                            setCancelReason('');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl font-semibold border border-rose-500/40 text-rose-300 hover:bg-rose-500/15 cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          Cancel
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
            {(ordersDebts?.carcassOrders.length ?? 0) === 0 && (
              <div
                className="vb-card rounded-3xl p-8 text-center text-xs border"
                style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text-muted)' }}
              >
                No carcass orders yet. Place a Hotel Carcass Order or a Gilgil Main Butchery
                restock order on the left!
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUB-TAB 2: DEBTS & PAYMENT COLLECTION */}
      {subTab === 'debts' && (
        <div className="space-y-5">
          <div className="vb-card rounded-3xl p-5 border space-y-4" style={{ borderColor: 'var(--vb-line-strong)' }}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold" style={{ color: 'var(--vb-text)' }}>
                  Credit Debts &amp; Repayment Ledger
                </h3>
                <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                  Every payment collected here immediately reduces the client&apos;s balance and
                  posts an official receipt to Main Office Finance &amp; Accounts.
                </p>
              </div>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setDebtFilter('OPEN')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer ${
                    debtFilter === 'OPEN'
                      ? 'bg-rose-600 text-white border-rose-500'
                      : 'border-[var(--vb-line)]'
                  }`}
                  style={debtFilter === 'OPEN' ? undefined : { color: 'var(--vb-text-muted)' }}
                >
                  Unpaid Only
                </button>
                <button
                  type="button"
                  onClick={() => setDebtFilter('ALL')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer ${
                    debtFilter === 'ALL'
                      ? 'bg-rose-600 text-white border-rose-500'
                      : 'border-[var(--vb-line)]'
                  }`}
                  style={debtFilter === 'ALL' ? undefined : { color: 'var(--vb-text-muted)' }}
                >
                  All Debts ({ordersDebts?.debts.length ?? 0})
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b" style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text-soft)' }}>
                    <th className="py-2 pr-3">Debt Ref</th>
                    <th className="py-2 pr-3">Customer</th>
                    <th className="py-2 pr-3">Description</th>
                    <th className="py-2 pr-3 text-right">Billed</th>
                    <th className="py-2 pr-3 text-right">Paid</th>
                    <th className="py-2 pr-3 text-right">Remaining</th>
                    <th className="py-2 pr-3">Due / Status</th>
                    <th className="py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleDebts.map((debt) => {
                    const waPhone = normalizeKenyanWhatsAppPhone(debt.customer.phone);
                    const waText = encodeURIComponent(
                      `Hello ${debt.customer.name}, friendly reminder from Victoria Butcheries Limited (Gilgil Main): Invoice ${debt.debtCode} has a balance of KES ${debt.remainingKes.toLocaleString()} due ${new Date(debt.dueDate).toLocaleDateString()}. Thank you for your business!`
                    );
                    return (
                      <tr key={debt.id} className="border-b last:border-b-0" style={{ borderColor: 'var(--vb-line)' }}>
                        <td className="py-3 pr-3 font-mono font-semibold" style={{ color: 'var(--vb-text)' }}>
                          {debt.debtCode}
                        </td>
                        <td className="py-3 pr-3">
                          <div className="font-bold" style={{ color: 'var(--vb-text)' }}>
                            {debt.customer.name}
                          </div>
                          <div className="text-[11px]" style={{ color: 'var(--vb-text-soft)' }}>
                            {debt.customer.phone}
                          </div>
                        </td>
                        <td className="py-3 pr-3" style={{ color: 'var(--vb-text-muted)' }}>
                          {debt.description}
                        </td>
                        <td className="py-3 pr-3 text-right" style={{ color: 'var(--vb-text)' }}>
                          {formatKes(debt.amountKes)}
                        </td>
                        <td className="py-3 pr-3 text-right text-emerald-400">
                          {formatKes(debt.paidKes)}
                        </td>
                        <td className="py-3 pr-3 text-right font-extrabold text-amber-300">
                          {formatKes(debt.remainingKes)}
                        </td>
                        <td className="py-3 pr-3">
                          {debt.isSettled ? (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/35">
                              PAID
                            </span>
                          ) : debt.isOverdue ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/20 text-rose-300 border border-rose-500/40">
                              <AlertTriangle className="w-3 h-3" />
                              Overdue {debt.daysPastDue}d
                            </span>
                          ) : (
                            <span style={{ color: 'var(--vb-text-muted)' }}>
                              Due {new Date(debt.dueDate).toLocaleDateString()}
                            </span>
                          )}
                        </td>
                        <td className="py-3 text-right">
                          {!debt.isSettled && (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setCollectTarget(debt);
                                  setPayAmount(String(debt.remainingKes));
                                  setPayMethod('MPESA');
                                  setPayRef('');
                                  setPayNote('');
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-emerald-600 text-white hover:bg-emerald-500 cursor-pointer"
                              >
                                <HandCoins className="w-3.5 h-3.5" />
                                Collect
                              </button>
                              <a
                                href={`https://wa.me/${waPhone}?text=${waText}`}
                                target="_blank"
                                rel="noreferrer"
                                title="Send WhatsApp payment reminder"
                                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-semibold border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/15"
                              >
                                <MessageCircle className="w-3.5 h-3.5" />
                                WA
                              </a>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {visibleDebts.length === 0 && (
                    <tr>
                      <td colSpan={8} className="py-6 text-center" style={{ color: 'var(--vb-text-muted)' }}>
                        No open credit debts at the moment. Credit POS sales and delivered Credit
                        Hotel Carcass Orders automatically appear here.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Recent Debt Payment Receipts */}
          <div className="vb-card rounded-3xl p-5 border space-y-3" style={{ borderColor: 'var(--vb-line)' }}>
            <h3 className="text-sm font-bold" style={{ color: 'var(--vb-text)' }}>
              Recent Debt Repayments ({ordersDebts?.recentDebtPayments.length ?? 0})
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b" style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text-soft)' }}>
                    <th className="py-2 pr-3">Receipt #</th>
                    <th className="py-2 pr-3">Customer</th>
                    <th className="py-2 pr-3">Method &amp; Ref</th>
                    <th className="py-2 pr-3 text-right">Amount</th>
                    <th className="py-2 text-right">Collected By</th>
                  </tr>
                </thead>
                <tbody>
                  {(ordersDebts?.recentDebtPayments ?? []).map((p) => (
                    <tr key={p.id} className="border-b last:border-b-0" style={{ borderColor: 'var(--vb-line)' }}>
                      <td className="py-2.5 pr-3 font-mono" style={{ color: 'var(--vb-text)' }}>
                        {p.receiptNumber}
                      </td>
                      <td className="py-2.5 pr-3 font-semibold" style={{ color: 'var(--vb-text)' }}>
                        {p.customerName}
                      </td>
                      <td className="py-2.5 pr-3" style={{ color: 'var(--vb-text-muted)' }}>
                        {p.method} · <span className="font-mono">{p.referenceCode}</span>
                      </td>
                      <td className="py-2.5 pr-3 text-right font-bold text-emerald-400">
                        {formatKes(p.amountKes)}
                      </td>
                      <td className="py-2.5 text-right" style={{ color: 'var(--vb-text-muted)' }}>
                        {p.recordedByName}
                      </td>
                    </tr>
                  ))}
                  {(ordersDebts?.recentDebtPayments.length ?? 0) === 0 && (
                    <tr>
                      <td colSpan={5} className="py-5 text-center" style={{ color: 'var(--vb-text-muted)' }}>
                        No debt repayments collected yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: WEIGH & DISPATCH CARCASS ORDER */}
      {dispatchOrder && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleWeighDispatch}
            className="vb-card rounded-3xl p-6 border w-full max-w-md space-y-4 text-xs"
            style={{ borderColor: 'var(--vb-line-strong)' }}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold" style={{ color: 'var(--vb-text)' }}>
                Weigh &amp; Dispatch · {dispatchOrder.orderCode}
              </h3>
              <button
                type="button"
                onClick={() => setDispatchOrder(null)}
                className="p-1 cursor-pointer"
                style={{ color: 'var(--vb-text-muted)' }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p style={{ color: 'var(--vb-text-muted)' }}>
              {dispatchOrder.carcassCount} × {dispatchOrder.carcassProductName} for{' '}
              <strong>{dispatchOrder.customerName}</strong> (Est. {dispatchOrder.estimatedWeightKg} kg).
            </p>

            <label className="block space-y-1">
              <span style={{ color: 'var(--vb-text-muted)' }}>Actual Weighed Carcass Weight (kg)</span>
              <input
                type="number"
                step="0.1"
                min="1"
                value={actualWeightKg}
                onChange={(e) => setActualWeightKg(e.target.value)}
                required
                className="w-full px-3 py-2 rounded-xl border bg-transparent"
                style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
              />
            </label>

            {Number(actualWeightKg) > 0 && (
              <div className="rounded-xl p-2.5 bg-emerald-500/10 border border-emerald-500/35 text-emerald-300 font-bold">
                Final Catch-Weight Bill:{' '}
                {formatKes(Number(actualWeightKg) * dispatchOrder.pricePerKgKes)}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <span style={{ color: 'var(--vb-text-muted)' }}>Cold Truck Reg</span>
                <input
                  value={vehicleReg}
                  onChange={(e) => setVehicleReg(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border bg-transparent"
                  style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                />
              </label>
              <label className="block space-y-1">
                <span style={{ color: 'var(--vb-text-muted)' }}>Driver Name</span>
                <input
                  value={driverName}
                  onChange={(e) => setDriverName(e.target.value)}
                  placeholder="e.g. Joseph Njoroge"
                  className="w-full px-3 py-2 rounded-xl border bg-transparent"
                  style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                />
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDispatchOrder(null)}
                className="px-4 py-2 rounded-xl border cursor-pointer"
                style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text-muted)' }}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-xl font-bold bg-indigo-600 text-white hover:bg-indigo-500 cursor-pointer"
              >
                {submitting ? 'Dispatching...' : 'Confirm Weigh & Dispatch'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: CANCEL CARCASS ORDER */}
      {cancelOrder && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleCancelOrder}
            className="vb-card rounded-3xl p-6 border w-full max-w-sm space-y-4 text-xs"
            style={{ borderColor: 'var(--vb-line-strong)' }}
          >
            <h3 className="text-base font-bold" style={{ color: 'var(--vb-text)' }}>
              Cancel {cancelOrder.orderCode}
            </h3>
            <label className="block space-y-1">
              <span style={{ color: 'var(--vb-text-muted)' }}>Cancellation Reason (required)</span>
              <input
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                minLength={3}
                required
                placeholder="e.g. Hotel rescheduled delivery to Monday"
                className="w-full px-3 py-2 rounded-xl border bg-transparent"
                style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
              />
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCancelOrder(null)}
                className="px-4 py-2 rounded-xl border cursor-pointer"
                style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text-muted)' }}
              >
                Keep Order
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-xl font-bold bg-rose-600 text-white hover:bg-rose-500 cursor-pointer"
              >
                Confirm Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: COLLECT DEBT PAYMENT */}
      {collectTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleCollectDebt}
            className="vb-card rounded-3xl p-6 border w-full max-w-md space-y-4 text-xs"
            style={{ borderColor: 'var(--vb-line-strong)' }}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold" style={{ color: 'var(--vb-text)' }}>
                Collect Debt Payment · {collectTarget.debtCode}
              </h3>
              <button
                type="button"
                onClick={() => setCollectTarget(null)}
                className="p-1 cursor-pointer"
                style={{ color: 'var(--vb-text-muted)' }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div
              className="rounded-xl p-3 border space-y-1"
              style={{ borderColor: 'var(--vb-line)', background: 'var(--vb-panel)' }}
            >
              <div className="font-bold" style={{ color: 'var(--vb-text)' }}>
                {collectTarget.customer.name}
              </div>
              <div style={{ color: 'var(--vb-text-muted)' }}>
                Remaining Balance: <strong className="text-amber-300">{formatKes(collectTarget.remainingKes)}</strong>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <span style={{ color: 'var(--vb-text-muted)' }}>Amount Paid (KES)</span>
                <input
                  type="number"
                  step="1"
                  min="1"
                  max={collectTarget.remainingKes}
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-xl border bg-transparent"
                  style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                />
              </label>
              <label className="block space-y-1">
                <span style={{ color: 'var(--vb-text-muted)' }}>Payment Method</span>
                <select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value as 'MPESA' | 'CASH' | 'BANK')}
                  className="w-full px-3 py-2 rounded-xl border bg-[var(--vb-panel)]"
                  style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                >
                  <option value="MPESA">M-Pesa</option>
                  <option value="CASH">Cash</option>
                  <option value="BANK">Bank Transfer</option>
                </select>
              </label>
            </div>

            <label className="block space-y-1">
              <span style={{ color: 'var(--vb-text-muted)' }}>
                {payMethod === 'CASH'
                  ? 'Receipt Slip Reference (optional)'
                  : `${payMethod} Confirmation Code (required)`}
              </span>
              <input
                value={payRef}
                onChange={(e) => setPayRef(e.target.value.toUpperCase())}
                required={payMethod !== 'CASH'}
                placeholder={payMethod === 'MPESA' ? 'e.g. SLK99M4P2R' : 'Ref #'}
                className="w-full px-3 py-2 rounded-xl border bg-transparent font-mono"
                style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
              />
            </label>

            <input
              value={payNote}
              onChange={(e) => setPayNote(e.target.value)}
              placeholder="Optional note (e.g. paid by hotel chef / accountant)"
              className="w-full px-3 py-2 rounded-xl border bg-transparent"
              style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text)' }}
            />

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCollectTarget(null)}
                className="px-4 py-2 rounded-xl border cursor-pointer"
                style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text-muted)' }}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-xl font-bold bg-emerald-600 text-white hover:bg-emerald-500 cursor-pointer"
              >
                {submitting ? 'Recording Payment...' : 'Record Debt Payment'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

