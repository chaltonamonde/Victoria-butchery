import {
  AlertTriangle,
  ArrowRight,
  BookmarkCheck,
  Check,
  FileText,
  Lock,
  Plus,
  RotateCcw,
  Scale,
  Search,
  ShoppingCart,
  Trash2,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useVictoriaStore } from '../../store/storeContext';
import type { Order, OrderStatus, PaymentMode } from '../../types/domain';
import {
  formatKes,
  formatKg,
  formatNairobiTime,
  ORDER_STATUS_META,
  resolveOptionId,
  TIER_LABELS,
} from '../../utils/formatters';
import { EmptyState, ModalShell, StatusPill } from '../ui/MotionPrimitives';

export function OrdersModule() {
  const {
    role,
    roleMeta,
    orders,
    orderGuideItems,
    customers,
    branches,
    products,
    getCustomer,
    getBranch,
    getProduct,
    getAvailableStockKg,
    createOrder,
    advanceOrderStatus,
    recordOrderCatchWeight,
    resolveApproval,
    approvals,
    openDocument,
  } = useVictoriaStore();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | OrderStatus>('all');
  const [createOpen, setCreateOpen] = useState(false);

  // Form state
  const [customerId, setCustomerId] = useState('');
  const [branchId, setBranchId] = useState('');
  const [deliveryDate, setDeliveryDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('credit');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<{ productId: string; quantityUnits: number }[]>([
    { productId: '', quantityUnits: 25 },
  ]);
  const [formError, setFormError] = useState<string | null>(null);
  const [orderBusy, setOrderBusy] = useState(false);

  // Catch-Weight modal state
  const [weighTarget, setWeighTarget] = useState<Order | null>(null);
  const [weighedMap, setWeighedMap] = useState<Record<string, number>>({});
  const [weighNotes, setWeighNotes] = useState('');
  const [weighError, setWeighError] = useState<string | null>(null);
  const [weighBusy, setWeighBusy] = useState(false);

  const canCreate = roleMeta.canEditStockAndOrders || role === 'cashier';
  const sellableProducts = useMemo(() => products.filter((p) => !p.isRawInput), [products]);
  const effectiveCustomerId = resolveOptionId(customerId, customers);
  const effectiveBranchId = resolveOptionId(branchId, branches);
  const resolvedLines = useMemo(
    () =>
      lines.map((l) => ({
        ...l,
        productId: resolveOptionId(l.productId, sellableProducts),
      })),
    [lines, sellableProducts]
  );

  const selectedCustomer = getCustomer(effectiveCustomerId);
  const customerGuide = useMemo(
    () => orderGuideItems.filter((g) => g.customerId === effectiveCustomerId),
    [effectiveCustomerId, orderGuideItems]
  );
  const lastOrderForCustomer = useMemo(
    () =>
      orders.find(
        (o) => o.customerId === effectiveCustomerId && o.status !== 'cancelled' && o.items.length > 0
      ),
    [effectiveCustomerId, orders]
  );

  const openWeighModal = (ord: Order) => {
    setWeighError(null);
    const map: Record<string, number> = {};
    ord.items.forEach((it, idx) => {
      map[it.id ?? `${it.productId}-${idx}`] = it.actualWeightKg ?? it.weightKg;
    });
    setWeighedMap(map);
    setWeighNotes(ord.notes ?? '');
    setWeighTarget(ord);
  };

  const handleSaveCatchWeight = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!weighTarget || weighBusy) return;
    setWeighError(null);
    setWeighBusy(true);
    try {
      const res = await recordOrderCatchWeight({
        orderId: weighTarget.id,
        lines: weighTarget.items.map((it, idx) => ({
          orderItemId: it.id,
          productId: it.productId,
          actualWeightKg: Number(weighedMap[it.id ?? `${it.productId}-${idx}`] ?? it.weightKg),
        })),
        notes: weighNotes,
      });
      if (!res.ok) {
        setWeighError(res.message);
        return;
      }
      setWeighTarget(null);
    } finally {
      setWeighBusy(false);
    }
  };

  const previewTotals = useMemo(() => {
    if (!selectedCustomer) return { subtotal: 0, vat: 0, total: 0, totalKg: 0 };
    let subtotal = 0;
    let vat = 0;
    let totalKg = 0;
    for (const line of resolvedLines) {
      const prod = getProduct(line.productId);
      if (!prod || line.quantityUnits <= 0) continue;
      const unitPrice = prod.tierPrices[selectedCustomer.tier];
      const lineTotal = unitPrice * line.quantityUnits;
      subtotal += lineTotal;
      totalKg += line.quantityUnits * prod.unitWeightKg;
      if (prod.taxCategory === 'VAT_16') {
        vat += Math.round(lineTotal * 0.16);
      }
    }
    return { subtotal, vat, total: subtotal + vat, totalKg };
  }, [getProduct, resolvedLines, selectedCustomer]);

  const filteredOrders = useMemo(() => {
    return orders.filter((ord) => {
      if (statusFilter !== 'all' && ord.status !== statusFilter) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      const cust = getCustomer(ord.customerId);
      return (
        ord.orderNumber.toLowerCase().includes(q) ||
        (cust?.name.toLowerCase().includes(q) ?? false) ||
        (cust?.city.toLowerCase().includes(q) ?? false)
      );
    });
  }, [getCustomer, orders, search, statusFilter]);

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (orderBusy) return;
    setFormError(null);
    setOrderBusy(true);
    try {
      const res = await createOrder({
        customerId: effectiveCustomerId,
        branchId: effectiveBranchId,
        deliveryDate,
        paymentMode,
        notes,
        lines: resolvedLines,
      });
      if (!res.ok) {
        setFormError(res.message);
        return;
      }
      setCreateOpen(false);
      setNotes('');
      setLines([{ productId: sellableProducts[0]?.id ?? '', quantityUnits: 25 }]);
    } finally {
      setOrderBusy(false);
    }
  };

  const creditGuardState = (() => {
    if (!selectedCustomer || paymentMode !== 'credit') return null;
    if (selectedCustomer.overdueDays > 30 && selectedCustomer.currentBalance > 0) {
      return {
        tone: 'danger' as const,
        label: `HARD BLOCK: ${selectedCustomer.overdueDays} days overdue (>30-day limit). Switch to M-Pesa/Cash or settle overdue invoices.`,
      };
    }
    const projected = selectedCustomer.currentBalance + previewTotals.total;
    if (projected > selectedCustomer.creditLimit) {
      return {
        tone: 'warning' as const,
        label: `Soft Block: Projected ${formatKes(projected)} exceeds ${formatKes(
          selectedCustomer.creditLimit
        )} limit. Order will reserve stock & wait for Finance Override.`,
      };
    }
    return {
      tone: 'success' as const,
      label: `Credit Clear: Headroom remaining ${formatKes(
        selectedCustomer.creditLimit - projected
      )} after this order.`,
    };
  })();

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="vb-card rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <div className="relative flex-1 min-w-[220px] max-w-lg">
            <Search
              className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2"
              style={{ color: 'var(--vb-text-soft)' }}
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search order #, Naivas, Quickmart, Nakuru..."
              className="w-full pl-10 pr-4 py-2 rounded-xl border text-sm focus:outline-none"
              style={{
                backgroundColor: 'var(--vb-bg-elevated)',
                borderColor: 'var(--vb-line)',
                color: 'var(--vb-text)',
              }}
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | OrderStatus)}
            className="px-3 py-2 rounded-xl border text-xs font-semibold cursor-pointer"
            style={{
              backgroundColor: 'var(--vb-bg-elevated)',
              borderColor: 'var(--vb-line)',
              color: 'var(--vb-text)',
            }}
          >
            <option value="all">All Orders ({orders.length})</option>
            <option value="pending_credit_override">Waiting Credit Approval</option>
            <option value="approved">Ready to Pack</option>
            <option value="packing">Packing &amp; Weighing</option>
            <option value="dispatched">On the Way</option>
            <option value="delivered">Delivered</option>
          </select>
        </div>

        <div className="flex items-center gap-3">
          {!canCreate && (
            <StatusPill label="Read-Only for Finance Role" tone="info" />
          )}
          <button
            type="button"
            disabled={!canCreate}
            onClick={() => {
              setFormError(null);
              setCreateOpen(true);
            }}
            className="px-4 py-2.5 text-xs vb-btn-primary inline-flex items-center gap-2 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <Plus className="w-4 h-4" />
            New Order
          </button>
        </div>
      </div>

      {/* Orders List */}
      {filteredOrders.length === 0 ? (
        <EmptyState
          icon={ShoppingCart}
          title="No matching orders found"
          description="Try clearing your search filter or create a new customer order using tier-specific pricing."
          action={
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setStatusFilter('all');
              }}
              className="px-4 py-2 rounded-xl text-xs font-semibold border cursor-pointer"
              style={{ borderColor: 'var(--vb-line-gold)', color: 'var(--vb-gold)' }}
            >
              Reset Filters
            </button>
          }
        />
      ) : (
        <div className="space-y-4">
          {filteredOrders.map((ord) => {
            const cust = getCustomer(ord.customerId);
            const branch = getBranch(ord.branchId);
            const statusMeta = ORDER_STATUS_META[ord.status];
            const matchingApproval = approvals.find(
              (a) => a.referenceId === ord.id && a.status === 'pending'
            );

            return (
              <div
                key={ord.id}
                className="vb-card vb-card-interactive rounded-2xl p-5 space-y-4"
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display text-lg font-bold">{ord.orderNumber}</span>
                      <StatusPill label={statusMeta.label} tone={statusMeta.tone} />
                      {cust && (
                        <StatusPill label={TIER_LABELS[cust.tier]} tone="gold" />
                      )}
                      {ord.etimsControlCode && (
                        <span
                          className="text-[10px] font-mono px-2 py-0.5 rounded border"
                          style={{
                            borderColor: 'var(--vb-line)',
                            color: 'var(--vb-text-soft)',
                          }}
                        >
                          {ord.etimsControlCode}
                        </span>
                      )}
                    </div>
                    <p className="text-sm font-semibold">
                      {cust?.name} ·{' '}
                      <span style={{ color: 'var(--vb-text-muted)' }}>
                        {branch?.name} · Delivery {ord.deliveryDate}
                      </span>
                    </p>
                    <p className="text-xs" style={{ color: 'var(--vb-text-soft)' }}>
                      Created {formatNairobiTime(ord.createdAt)} by {ord.createdByName} · Payment:{' '}
                      {ord.paymentMode.toUpperCase()}
                      {ord.notes ? ` · ${ord.notes}` : ''}
                    </p>
                  </div>

                  <div className="text-left lg:text-right shrink-0">
                    <p className="font-display text-2xl font-bold tabular-nums" style={{ color: 'var(--vb-gold)' }}>
                      {formatKes(ord.totalKes)}
                    </p>
                    <p className="text-xs tabular-nums" style={{ color: 'var(--vb-text-muted)' }}>
                      Subtotal {formatKes(ord.subtotalKes)} · VAT {formatKes(ord.vatKes)} ·{' '}
                      {formatKg(ord.items.reduce((s, i) => s + i.weightKg, 0))}
                    </p>
                  </div>
                </div>

                {ord.creditFlagReason && (
                  <div
                    className="p-3 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2"
                    style={{
                      backgroundColor: 'var(--vb-warning-soft)',
                      borderColor: 'rgba(234, 179, 73, 0.38)',
                      color: 'var(--vb-warning)',
                    }}
                  >
                    <span className="flex items-center gap-2 font-medium">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      {ord.creditFlagReason}
                    </span>
                    {matchingApproval && (role === 'finance' || role === 'admin') && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void resolveApproval(matchingApproval.id, 'approved')}
                          className="px-3.5 py-1 rounded-full text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                          style={{
                            backgroundColor: 'var(--vb-success-soft)',
                            color: 'var(--vb-success)',
                            border: '1px solid var(--vb-success)',
                          }}
                        >
                          <Check className="w-3.5 h-3.5" />
                          Approve Credit Override
                        </button>
                        <button
                          type="button"
                          onClick={() => void resolveApproval(matchingApproval.id, 'rejected')}
                          className="px-3.5 py-1 rounded-full text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                          style={{
                            backgroundColor: 'var(--vb-danger-soft)',
                            color: 'var(--vb-danger)',
                            border: '1px solid var(--vb-danger)',
                          }}
                        >
                          <X className="w-3.5 h-3.5" />
                          Reject
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Order Line Items */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {ord.items.map((item) => {
                    const prod = getProduct(item.productId);
                    return (
                      <div
                        key={item.productId}
                        className="p-2.5 rounded-xl border flex items-center gap-3 text-xs"
                        style={{
                          backgroundColor: 'var(--vb-bg-elevated)',
                          borderColor: 'var(--vb-line)',
                        }}
                      >
                        {prod && (
                          <img
                            src={prod.imageUrl}
                            alt={prod.name}
                            className="w-11 h-11 rounded-lg object-cover shrink-0 border"
                            style={{ borderColor: 'var(--vb-line-gold)' }}
                          />
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold truncate">{prod?.name}</p>
                          <p style={{ color: 'var(--vb-text-muted)' }}>
                            {item.quantityUnits} {prod?.unit} ({formatKg(item.weightKg)}) @{' '}
                            {formatKes(item.unitPriceKes)}
                          </p>
                          {item.orderedWeightKg !== undefined &&
                            item.actualWeightKg !== undefined &&
                            Math.abs(item.actualWeightKg - item.orderedWeightKg) > 0.05 && (
                              <p className="text-[10px] font-mono" style={{ color: 'var(--vb-accent-strong)' }}>
                                Ordered {formatKg(item.orderedWeightKg)} → Scale{' '}
                                {item.actualWeightKg - item.orderedWeightKg > 0 ? '+' : ''}
                                {(item.actualWeightKg - item.orderedWeightKg).toFixed(1)} kg
                              </p>
                            )}
                          <p className="font-semibold tabular-nums" style={{ color: 'var(--vb-gold)' }}>
                            {formatKes(item.lineTotalKes)}
                            {item.vatKes > 0 ? ` (+${formatKes(item.vatKes)} VAT)` : ''}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Operational & Document Actions */}
                <div
                  className="pt-3 border-t flex flex-wrap items-center justify-between gap-2"
                  style={{ borderColor: 'var(--vb-line)' }}
                >
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openDocument({ kind: 'invoice', orderId: ord.id })}
                      className="px-3.5 py-1.5 text-xs vb-btn-secondary inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      View Invoice
                    </button>
                    <span className="text-[11px] hidden sm:inline" style={{ color: 'var(--vb-text-soft)' }}>
                      {ord.status === 'pending_credit_override'
                        ? 'Blocked until Finance approves credit limit.'
                        : ord.status === 'delivered'
                          ? 'Invoice finished & delivered.'
                          : 'Next: Enter scale weight, pack, or send order to deduct stock and update balance.'}
                    </span>
                  </div>

                  {roleMeta.canEditStockAndOrders && ord.status !== 'delivered' && ord.status !== 'cancelled' && (
                    <div className="flex flex-wrap gap-2">
                      {(ord.status === 'approved' || ord.status === 'packing') && (
                        <button
                          type="button"
                          onClick={() => openWeighModal(ord)}
                          className="px-3.5 py-1.5 text-xs vb-btn-secondary inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Scale className="w-3.5 h-3.5" />
                          {ord.catchWeightRecordedAt ? 'Update Scale Weight' : 'Enter Scale Weight'}
                        </button>
                      )}
                      {ord.status === 'approved' && (
                        <button
                          type="button"
                          onClick={() => void advanceOrderStatus(ord.id, 'packing')}
                          className="px-3.5 py-1.5 text-xs vb-btn-secondary inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          Start Packing
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {(ord.status === 'approved' || ord.status === 'packing') && (
                        <button
                          type="button"
                          onClick={() => void advanceOrderStatus(ord.id, 'dispatched')}
                          className="px-4 py-1.5 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          Send Order &amp; Make Invoice
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {ord.status === 'dispatched' && (
                        <button
                          type="button"
                          onClick={() => void advanceOrderStatus(ord.id, 'delivered')}
                          className="px-3.5 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                          style={{
                            backgroundColor: 'var(--vb-success-soft)',
                            color: 'var(--vb-success)',
                            border: '1px solid var(--vb-success)',
                          }}
                        >
                          <Check className="w-3.5 h-3.5" />
                          Confirm Delivered
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create Order Modal */}
      <ModalShell
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Customer Order"
        subtitle="Applies customer tier pricing, checks FEFO stock availability, and enforces credit limits."
      >
        <form onSubmit={handleSubmitOrder} className="space-y-4">
          {formError && (
            <div
              className="p-3 rounded-xl border text-xs font-medium flex items-start gap-2"
              style={{
                backgroundColor: 'var(--vb-danger-soft)',
                borderColor: 'var(--vb-danger)',
                color: 'var(--vb-danger)',
              }}
            >
              <Lock className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{formError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Customer (Tier Auto-Priced)</label>
              <select
                value={effectiveCustomerId}
                onChange={(e) => setCustomerId(e.target.value)}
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
              <label className="block text-xs font-semibold mb-1">Dispatch Branch / Hub</label>
              <select
                value={effectiveBranchId}
                onChange={(e) => setBranchId(e.target.value)}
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
              <label className="block text-xs font-semibold mb-1">Payment Mode</label>
              <select
                value={paymentMode}
                onChange={(e) => setPaymentMode(e.target.value as PaymentMode)}
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              >
                <option value="credit">Account Credit (Net Terms)</option>
                <option value="mpesa">M-Pesa Paybill / Till</option>
                <option value="bank">Bank EFT / RTGS</option>
                <option value="cash">Cash on Dispatch</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Delivery Date</label>
              <input
                type="date"
                value={deliveryDate}
                onChange={(e) => setDeliveryDate(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              />
            </div>
          </div>

          {/* Live Credit Guardrail Banner */}
          {selectedCustomer && (
            <div
              className="p-3 rounded-xl border text-xs space-y-1"
              style={{
                backgroundColor: 'var(--vb-bg-elevated)',
                borderColor: 'var(--vb-line-gold)',
              }}
            >
              <div className="flex flex-wrap justify-between gap-2">
                <span>
                  Current Balance: <strong>{formatKes(selectedCustomer.currentBalance)}</strong> /{' '}
                  Limit: <strong>{formatKes(selectedCustomer.creditLimit)}</strong>
                </span>
                <span>
                  Overdue Age: <strong>{selectedCustomer.overdueDays} days</strong>
                </span>
              </div>
              {creditGuardState && (
                <p
                  className="font-semibold"
                  style={{
                    color:
                      creditGuardState.tone === 'danger'
                        ? 'var(--vb-danger)'
                        : creditGuardState.tone === 'warning'
                          ? 'var(--vb-warning)'
                          : 'var(--vb-success)',
                  }}
                >
                  {creditGuardState.label}
                </p>
              )}
            </div>
          )}

          {/* Product Lines */}
          <div className="space-y-2">
            {(customerGuide.length > 0 || lastOrderForCustomer) && (
              <div
                className="p-2.5 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-xs"
                style={{
                  backgroundColor: 'var(--vb-accent-soft)',
                  borderColor: 'var(--vb-line-gold)',
                }}
              >
                <span className="font-semibold" style={{ color: 'var(--vb-accent-strong)' }}>
                  Quick Fill for {selectedCustomer?.name.split(' ')[0]}
                </span>
                <div className="flex flex-wrap gap-2">
                  {customerGuide.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setLines(
                          customerGuide.map((g) => ({
                            productId: g.productId,
                            quantityUnits: g.defaultQuantityUnits,
                          }))
                        )
                      }
                      className="px-3 py-1 rounded-full bg-white text-[11px] font-bold border inline-flex items-center gap-1 cursor-pointer"
                      style={{ borderColor: 'var(--vb-accent-strong)', color: 'var(--vb-accent-strong)' }}
                    >
                      <BookmarkCheck className="w-3 h-3" />
                      Load Saved Cuts ({customerGuide.length})
                    </button>
                  )}
                  {lastOrderForCustomer && (
                    <button
                      type="button"
                      onClick={() =>
                        setLines(
                          lastOrderForCustomer.items.map((it) => ({
                            productId: it.productId,
                            quantityUnits: Math.max(1, Math.round(it.quantityUnits)),
                          }))
                        )
                      }
                      className="px-3 py-1 rounded-full text-[11px] vb-btn-secondary inline-flex items-center gap-1 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Repeat #{lastOrderForCustomer.orderNumber.slice(-4)}
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold">Order Cuts &amp; Trays</label>
              <button
                type="button"
                onClick={() =>
                  setLines((prev) => [
                    ...prev,
                    { productId: sellableProducts[0]?.id ?? '', quantityUnits: 10 },
                  ])
                }
                className="text-xs font-semibold cursor-pointer"
                style={{ color: 'var(--vb-gold)' }}
              >
                + Add Cut Line
              </button>
            </div>

            {resolvedLines.map((line, idx) => {
              const prod = getProduct(line.productId);
              const avail = prod ? getAvailableStockKg(prod.id) : 0;
              const price =
                prod && selectedCustomer ? prod.tierPrices[selectedCustomer.tier] : 0;
              return (
                <div
                  key={idx}
                  className="grid grid-cols-12 gap-2 items-center p-2.5 rounded-xl border"
                  style={{
                    backgroundColor: 'var(--vb-bg-elevated)',
                    borderColor: 'var(--vb-line)',
                  }}
                >
                  <div className="col-span-7">
                    <select
                      value={line.productId}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((l, i) =>
                            i === idx ? { ...l, productId: e.target.value } : l
                          )
                        )
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg border text-xs"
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
                    <p className="text-[10px] mt-1" style={{ color: 'var(--vb-text-muted)' }}>
                      Tier Price: {formatKes(price)}/{prod?.unit} · Avail: {formatKg(avail)}
                    </p>
                  </div>
                  <div className="col-span-3">
                    <input
                      type="number"
                      min={1}
                      value={line.quantityUnits}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((l, i) =>
                            i === idx ? { ...l, quantityUnits: Number(e.target.value) } : l
                          )
                        )
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg border text-xs tabular-nums"
                      style={{
                        backgroundColor: 'var(--vb-panel)',
                        borderColor: 'var(--vb-line)',
                        color: 'var(--vb-text)',
                      }}
                    />
                    <p className="text-[10px] mt-1 text-right" style={{ color: 'var(--vb-gold)' }}>
                      {formatKes(price * (line.quantityUnits || 0))}
                    </p>
                  </div>
                  <div className="col-span-2 flex justify-end">
                    <button
                      type="button"
                      disabled={lines.length === 1}
                      onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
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

          <div>
            <label className="block text-xs font-semibold mb-1">Dispatch / Packing Notes</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Vacuum-seal in 2kg packs, morning Nairobi truck"
              className="w-full px-3 py-2 rounded-xl border text-sm"
              style={{
                backgroundColor: 'var(--vb-bg-elevated)',
                borderColor: 'var(--vb-line)',
                color: 'var(--vb-text)',
              }}
            />
          </div>

          <div
            className="pt-3 border-t flex flex-wrap items-center justify-between gap-3"
            style={{ borderColor: 'var(--vb-line)' }}
          >
            <div className="text-xs">
              <p style={{ color: 'var(--vb-text-muted)' }}>
                Total Weight: <strong>{formatKg(previewTotals.totalKg)}</strong> · VAT:{' '}
                <strong>{formatKes(previewTotals.vat)}</strong>
              </p>
              <p className="font-display text-xl font-bold" style={{ color: 'var(--vb-gold)' }}>
                {formatKes(previewTotals.total)}
              </p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={orderBusy}
                className="px-5 py-2 text-xs vb-btn-primary cursor-pointer disabled:opacity-50"
              >
                {orderBusy ? 'Submitting...' : 'Submit & Reserve Stock'}
              </button>
            </div>
          </div>
        </form>
      </ModalShell>

      {/* Packhouse Catch-Weight Reconciliation Modal */}
      <ModalShell
        open={Boolean(weighTarget)}
        onClose={() => setWeighTarget(null)}
        title={`Enter Actual Scale Weight · ${weighTarget?.orderNumber ?? ''}`}
        subtitle="Type the exact weight from the scale for each cut. Totals and reserved stock update before dispatch."
      >
        {weighTarget && (
          <form onSubmit={handleSaveCatchWeight} className="space-y-4">
            {weighError && (
              <div
                className="p-3 rounded-xl border text-xs font-medium"
                style={{
                  backgroundColor: 'var(--vb-danger-soft)',
                  borderColor: 'var(--vb-danger)',
                  color: 'var(--vb-danger)',
                }}
              >
                {weighError}
              </div>
            )}

            <div className="space-y-2.5">
              {weighTarget.items.map((it, idx) => {
                const key = it.id ?? `${it.productId}-${idx}`;
                const prod = getProduct(it.productId);
                const orderedBase = it.orderedWeightKg ?? it.weightKg;
                const scaleVal = Number(weighedMap[key] ?? it.weightKg);
                const delta = Number((scaleVal - orderedBase).toFixed(2));
                const unitW = Math.max(0.001, prod?.unitWeightKg ?? 1);
                const estLine = Math.round((scaleVal / unitW) * it.unitPriceKes);
                return (
                  <div
                    key={key}
                    className="vb-card-solid p-3 grid grid-cols-12 gap-2.5 items-center text-xs"
                  >
                    <div className="col-span-12 sm:col-span-6">
                      <p className="font-bold">{prod?.name}</p>
                      <p style={{ color: 'var(--vb-text-muted)' }}>
                        Ordered: {formatKg(orderedBase)} · Rate {formatKes(it.unitPriceKes)}/{prod?.unit}
                      </p>
                    </div>
                    <div className="col-span-6 sm:col-span-3">
                      <label className="block text-[10px] font-semibold mb-0.5">Scale Kg</label>
                      <input
                        type="number"
                        step="0.1"
                        min="0.5"
                        required
                        value={scaleVal}
                        onChange={(e) =>
                          setWeighedMap((prev) => ({
                            ...prev,
                            [key]: Number(e.target.value),
                          }))
                        }
                        className="w-full vb-input text-xs tabular-nums"
                      />
                    </div>
                    <div className="col-span-6 sm:col-span-3 text-right tabular-nums">
                      <span
                        className="block text-[10px] font-bold"
                        style={{
                          color:
                            delta > 0
                              ? 'var(--vb-success)'
                              : delta < 0
                                ? 'var(--vb-warning)'
                                : 'var(--vb-text-soft)',
                        }}
                      >
                        {delta > 0 ? `+${delta} kg` : `${delta} kg`}
                      </span>
                      <span className="font-bold" style={{ color: 'var(--vb-gold)' }}>
                        {formatKes(estLine)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Packhouse Scale / QC Note</label>
              <input
                type="text"
                value={weighNotes}
                onChange={(e) => setWeighNotes(e.target.value)}
                placeholder="e.g. Digital bench scale #2 verified before crate strapping"
                className="w-full vb-input text-sm"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setWeighTarget(null)}
                className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={weighBusy}
                className="px-5 py-2 text-xs vb-btn-primary cursor-pointer disabled:opacity-50"
              >
                {weighBusy ? 'Saving...' : 'Save Scale Weights'}
              </button>
            </div>
          </form>
        )}
      </ModalShell>
    </div>
  );
}

