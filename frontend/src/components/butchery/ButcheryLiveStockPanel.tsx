import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ClipboardCheck,
  PackageCheck,
  PackagePlus,
  Scissors,
  Truck,
} from 'lucide-react';
import {
  victoriaApi,
  type ButcheryLiveProduct,
  type ButcheryLossReasonApi,
  type ButcheryPosStateResponse,
} from '../../api/victoriaApi';
import { useVictoriaStore } from '../../store/storeContext';
import { formatKes } from '../../utils/formatters';

interface Props {
  products: ButcheryLiveProduct[];
  posState: ButcheryPosStateResponse | null;
  branchId: string;
  canViewCosts: boolean;
  onStockChanged: () => Promise<void>;
}

type StockSubTab = 'stock' | 'losses' | 'eod';

const UNIT_LABEL: Record<ButcheryLiveProduct['unit'], string> = {
  KG: 'kg',
  PIECE: 'pc',
  CUP: 'cup',
  TRAY: 'tray',
  CARTON: 'ctn',
};

const LOSS_REASON_LABELS: Record<ButcheryLossReasonApi, string> = {
  TRIM_BONE: 'Cutting Trim & Bone',
  SHRINKAGE: 'Chiller Shrinkage',
  SPOILAGE: 'Spoilage / Expired',
  SPILLAGE: 'Soup / Pack Spillage',
  OTHER: 'Other Loss',
};

export function ButcheryLiveStockPanel({
  products,
  posState,
  branchId,
  canViewCosts,
  onStockChanged,
}: Props) {
  const { role, orders, coldRooms, pushToast, receiveStoreMovement, rejectStoreMovement, sendFromButchery } = useVictoriaStore();
  const canWriteButcheryStock = role !== 'finance';
  const [subTab, setSubTab] = useState<StockSubTab>('stock');
  const [submitting, setSubmitting] = useState(false);

  // Transfer Out from Butchery (to Store cold room / Client Order or Production)
  const [transferBatch, setTransferBatch] = useState<{
    id: string;
    batchCode: string;
    productName: string;
    remainingKg: number;
  } | null>(null);
  const [transferDest, setTransferDest] = useState<'STORE' | 'PRODUCTION'>('STORE');
  const [transferPurpose, setTransferPurpose] = useState<'COLD_ROOM_STORAGE' | 'CLIENT_ORDER_FULFILLMENT'>('COLD_ROOM_STORAGE');
  const [transferColdRoomId, setTransferColdRoomId] = useState('');
  const [transferOrderId, setTransferOrderId] = useState('');
  const [transferKg, setTransferKg] = useState('');
  const [transferPieces, setTransferPieces] = useState('0');
  const [transferNotes, setTransferNotes] = useState('');

  // Receive Stock form
  const [rcvProductId, setRcvProductId] = useState('');
  const [rcvQty, setRcvQty] = useState('');
  const [rcvSource, setRcvSource] = useState<
    'central_plant_transfer' | 'local_poultry_delivery' | 'butchery_kitchen_pot' | 'direct_supplier'
  >('local_poultry_delivery');
  const [rcvExpiryDays, setRcvExpiryDays] = useState('5');
  const [rcvNotes, setRcvNotes] = useState('');

  // Record Loss form
  const [lossProductId, setLossProductId] = useState('');
  const [lossReason, setLossReason] = useState<ButcheryLossReasonApi>('TRIM_BONE');
  const [lossQty, setLossQty] = useState('');
  const [lossNotes, setLossNotes] = useState('');

  // Reject incoming dispatch inline modal
  const [rejectTrId, setRejectTrId] = useState<string | null>(null);
  const [rejectReasonText, setRejectReasonText] = useState('');

  // End-of-Day physical count inputs keyed by productId
  const [eodInputs, setEodInputs] = useState<Record<string, string>>({});
  const [reconcileStock, setReconcileStock] = useState(true);
  const [eodNotes, setEodNotes] = useState('');

  const stockByProductId = useMemo(() => {
    const m = new Map<string, ButcheryPosStateResponse['stockByProduct'][number]>();
    for (const s of posState?.stockByProduct ?? []) {
      m.set(s.productId, s);
    }
    return m;
  }, [posState]);

  const totalCounterKg = useMemo(
    () =>
      Math.round(
        (posState?.stockByProduct ?? []).reduce((s, item) => s + item.remainingKg, 0) * 100
      ) / 100,
    [posState]
  );

  const lowStockCount = useMemo(
    () => (posState?.stockByProduct ?? []).filter((s) => s.isLowStock).length,
    [posState]
  );

  const selectedReceiveProd = useMemo(
    () => products.find((p) => p.id === rcvProductId) ?? null,
    [products, rcvProductId]
  );

  const selectedLossProd = useMemo(
    () => products.find((p) => p.id === lossProductId) ?? null,
    [products, lossProductId]
  );

  const handleReceiveStock = async (e: React.FormEvent) => {
    e.preventDefault();
    const qty = Number(rcvQty);
    if (!rcvProductId || !(qty > 0)) {
      pushToast({
        tone: 'warning',
        title: 'Enter product and quantity',
        description: 'Select a retail item and enter a positive quantity received.',
      });
      return;
    }
    setSubmitting(true);
    try {
      await victoriaApi.receiveButcheryStock({
        branchId,
        productId: rcvProductId,
        quantity: qty,
        sourceType: rcvSource,
        expiryDays: Math.max(1, Number(rcvExpiryDays) || 5),
        notes: rcvNotes.trim() || undefined,
      });
      pushToast({
        tone: 'success',
        title: 'Counter stock received',
        description: `Added ${qty} ${selectedReceiveProd ? UNIT_LABEL[selectedReceiveProd.unit] : ''} of ${selectedReceiveProd?.name ?? 'stock'} to ${posState?.branch.name ?? 'branch'}.`,
      });
      setRcvQty('');
      setRcvNotes('');
      await onStockChanged();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Could not receive stock',
        description: err instanceof Error ? err.message : 'Request failed.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleRecordLoss = async (e: React.FormEvent) => {
    e.preventDefault();
    const qty = Number(lossQty);
    if (!lossProductId || !(qty > 0)) {
      pushToast({
        tone: 'warning',
        title: 'Incomplete loss entry',
        description: 'Select a product and enter the loss weight/quantity.',
      });
      return;
    }
    setSubmitting(true);
    try {
      await victoriaApi.recordButcheryLoss({
        branchId,
        productId: lossProductId,
        reason: lossReason,
        quantity: qty,
        notes: lossNotes.trim() || undefined,
      });
      pushToast({
        tone: 'success',
        title: 'Loss recorded & stock adjusted',
        description: `Logged ${qty} ${selectedLossProd ? UNIT_LABEL[selectedLossProd.unit] : ''} (${LOSS_REASON_LABELS[lossReason]}) and updated Main Office.`,
      });
      setLossQty('');
      setLossNotes('');
      await onStockChanged();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Could not log loss',
        description: err instanceof Error ? err.message : 'Request failed.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitEod = async (e: React.FormEvent) => {
    e.preventDefault();
    const lines = products
      .filter((p) => p.availableInButchery)
      .map((p) => {
        const expected = stockByProductId.get(p.id)?.availableQty ?? 0;
        const raw = eodInputs[p.id];
        const physicalQty = raw !== undefined && raw !== '' ? Number(raw) : expected;
        return {
          productId: p.id,
          physicalQty: Math.max(0, Number.isNaN(physicalQty) ? expected : physicalQty),
        };
      });

    if (lines.length === 0) return;

    setSubmitting(true);
    try {
      const res = await victoriaApi.submitButcheryEodCount({
        branchId,
        reconcileStock,
        notes: eodNotes.trim() || undefined,
        lines,
      });
      const v = res.eodCount.varianceTotalKg;
      pushToast({
        tone: Math.abs(v) >= 1 ? 'warning' : 'success',
        title: `End-of-Day Count ${res.eodCount.countCode} saved`,
        description: `Physical: ${res.eodCount.physicalTotalKg.toFixed(2)} kg vs Expected: ${res.eodCount.expectedTotalKg.toFixed(2)} kg (Variance: ${v >= 0 ? '+' : ''}${v.toFixed(2)} kg).`,
      });
      setEodInputs({});
      setEodNotes('');
      await onStockChanged();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'End-of-day count failed',
        description: err instanceof Error ? err.message : 'Request failed.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Stock KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="vb-card rounded-2xl p-3.5 border" style={{ borderColor: 'var(--vb-line-strong)' }}>
          <div className="text-[11px]" style={{ color: 'var(--vb-text-soft)' }}>Counter Chiller Stock</div>
          <div className="text-lg font-extrabold mt-0.5" style={{ color: 'var(--vb-success)' }}>
            {totalCounterKg.toFixed(2)} kg
          </div>
          <div className="text-[11px]" style={{ color: 'var(--vb-text-muted)' }}>
            {posState?.batches.length ?? 0} active FEFO batches
          </div>
        </div>
        <div className="vb-card rounded-2xl p-3.5 border" style={{ borderColor: 'var(--vb-line)' }}>
          <div className="text-[11px]" style={{ color: 'var(--vb-text-soft)' }}>Low Stock Items</div>
          <div
            className="text-lg font-extrabold mt-0.5"
            style={{ color: lowStockCount > 0 ? 'var(--vb-warning)' : 'var(--vb-success)' }}
          >
            {lowStockCount}
          </div>
        </div>
        <div className="vb-card rounded-2xl p-3.5 border" style={{ borderColor: 'var(--vb-line)' }}>
          <div className="text-[11px]" style={{ color: 'var(--vb-text-soft)' }}>Today&apos;s Losses</div>
          <div className="text-lg font-extrabold mt-0.5" style={{ color: 'var(--vb-danger)' }}>
            {(posState?.todaySummary.lossesKg ?? 0).toFixed(2)} kg
          </div>
          {canViewCosts && posState?.todaySummary.lossesValueKes != null && (
            <div className="text-[11px] opacity-85" style={{ color: 'var(--vb-danger)' }}>
              {formatKes(posState.todaySummary.lossesValueKes)}
            </div>
          )}
        </div>
        <div className="vb-card rounded-2xl p-3.5 border" style={{ borderColor: 'var(--vb-line)' }}>
          <div className="text-[11px]" style={{ color: 'var(--vb-text-soft)' }}>Plant Transfers Received</div>
          <div className="text-lg font-extrabold mt-0.5" style={{ color: 'var(--vb-accent-strong)' }}>
            {posState?.incomingPlantTransfers.length ?? 0}
          </div>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setSubTab('stock')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border cursor-pointer ${subTab === 'stock'
            ? 'bg-rose-600 text-white border-rose-500'
            : 'border-[var(--vb-line-strong)]'
            }`}
          style={subTab === 'stock' ? undefined : { color: 'var(--vb-text)', background: 'var(--vb-panel)' }}
        >
          <PackagePlus className="w-4 h-4" />
          Stock Received & Batches
        </button>
        <button
          type="button"
          onClick={() => setSubTab('losses')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border cursor-pointer ${subTab === 'losses'
            ? 'bg-rose-600 text-white border-rose-500'
            : 'border-[var(--vb-line-strong)]'
            }`}
          style={subTab === 'losses' ? undefined : { color: 'var(--vb-text)', background: 'var(--vb-panel)' }}
        >
          <Scissors className="w-4 h-4" />
          Record Losses ({posState?.recentLosses.length ?? 0})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('eod')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border cursor-pointer ${subTab === 'eod'
            ? 'bg-rose-600 text-white border-rose-500'
            : 'border-[var(--vb-line-strong)]'
            }`}
          style={subTab === 'eod' ? undefined : { color: 'var(--vb-text)', background: 'var(--vb-panel)' }}
        >
          <ClipboardCheck className="w-4 h-4" />
          End-of-Day Physical Count ({posState?.recentEodCounts.length ?? 0})
        </button>
      </div>

      {/* SUB-TAB 1: RECEIVE STOCK & LIVE BATCHES */}
      {subTab === 'stock' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {canWriteButcheryStock ? (
          <form
            onSubmit={handleReceiveStock}
            className="xl:col-span-4 vb-card rounded-3xl p-5 border space-y-3 text-xs"
            style={{ borderColor: 'var(--vb-line-strong)' }}
          >
            <div className="flex items-center gap-2">
              <PackagePlus className="w-4 h-4 text-emerald-400" />
              <h3 className="text-sm font-bold" style={{ color: 'var(--vb-text)' }}>
                Receive Local / Kitchen Stock
              </h3>
            </div>
            <p style={{ color: 'var(--vb-text-muted)' }}>
              Meat from Nakuru Central Store must be confirmed from Incoming Store Deliveries on the right so Store stock stays accurate. Use this form only for local poultry or bone soup pots.
            </p>

            <label className="block space-y-1">
              <span style={{ color: 'var(--vb-text-muted)' }}>Product</span>
              <select
                value={rcvProductId}
                onChange={(e) => setRcvProductId(e.target.value)}
                required
                className="w-full px-3 py-2 rounded-xl border bg-[var(--vb-panel)]"
                style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
              >
                <option value="">— Select retail product —</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({UNIT_LABEL[p.unit]})
                  </option>
                ))}
              </select>
            </label>

            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <span style={{ color: 'var(--vb-text-muted)' }}>
                  Qty Received ({selectedReceiveProd ? UNIT_LABEL[selectedReceiveProd.unit] : 'units'})
                </span>
                <input
                  type="number"
                  step="any"
                  min={selectedReceiveProd?.unit === 'KG' ? '0.01' : '1'}
                  value={rcvQty}
                  onChange={(e) => setRcvQty(e.target.value)}
                  placeholder="e.g. 25"
                  required
                  className="w-full px-3 py-2 rounded-xl border bg-transparent"
                  style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                />
              </label>
              <label className="block space-y-1">
                <span style={{ color: 'var(--vb-text-muted)' }}>Shelf Life (Days)</span>
                <input
                  type="number"
                  min="1"
                  max="120"
                  value={rcvExpiryDays}
                  onChange={(e) => setRcvExpiryDays(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border bg-transparent"
                  style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                />
              </label>
            </div>

            <label className="block space-y-1">
              <span style={{ color: 'var(--vb-text-muted)' }}>Stock Source</span>
              <select
                value={rcvSource}
                onChange={(e) =>
                  setRcvSource(
                    e.target.value as
                    | 'central_plant_transfer'
                    | 'local_poultry_delivery'
                    | 'butchery_kitchen_pot'
                    | 'direct_supplier'
                  )
                }
                className="w-full px-3 py-2 rounded-xl border bg-[var(--vb-panel)]"
                style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
              >
                <option value="local_poultry_delivery">Local Poultry Supplier (Chicken)</option>
                <option value="butchery_kitchen_pot">Butchery Kitchen Pot (Bone Soup)</option>
                <option value="direct_supplier">Direct Approved Supplier</option>
              </select>
            </label>

            <input
              value={rcvNotes}
              onChange={(e) => setRcvNotes(e.target.value)}
              placeholder="Optional delivery slip / batch note"
              className="w-full px-3 py-2 rounded-xl border bg-transparent"
              style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text)' }}
            />

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 rounded-xl font-bold bg-emerald-600 text-white hover:bg-emerald-500 cursor-pointer"
            >
              {submitting ? 'Adding to Chiller...' : 'Receive Into Counter Stock'}
            </button>
          </form>
          ) : (
            <div
              className="xl:col-span-4 vb-card rounded-3xl p-5 border text-xs space-y-2"
              style={{ borderColor: 'var(--vb-line-strong)' }}
            >
              <div className="font-bold text-sm" style={{ color: 'var(--vb-text)' }}>
                Finance View-Only Stock Control
              </div>
              <p style={{ color: 'var(--vb-text-muted)' }}>
                Finance &amp; Accounts can monitor counter stock, deliveries, and losses here without changing physical stock balances.
              </p>
            </div>
          )}

          <div className="xl:col-span-8 space-y-4">
            <div className="vb-card rounded-3xl p-5 border space-y-3" style={{ borderColor: 'var(--vb-line-strong)' }}>
              <div className="flex items-center gap-2">
                <PackageCheck className="w-4 h-4 text-emerald-400" />
                <h3 className="text-sm font-bold" style={{ color: 'var(--vb-text)' }}>
                  Active FEFO Counter Batches ({posState?.batches.length ?? 0})
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b" style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text-soft)' }}>
                      <th className="py-2 pr-3">Batch Code</th>
                      <th className="py-2 pr-3">Product</th>
                      <th className="py-2 pr-3 text-right">Remaining</th>
                      <th className="py-2 pr-3">Source</th>
                      <th className="py-2 pr-3 text-right">Expiry</th>
                      {canWriteButcheryStock && <th className="py-2 text-right">Transfer Out</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {(posState?.batches ?? []).map((b) => (
                      <tr key={b.id} className="border-b last:border-b-0" style={{ borderColor: 'var(--vb-line)' }}>
                        <td className="py-2.5 pr-3 font-mono" style={{ color: 'var(--vb-text-muted)' }}>
                          {b.batchCode}
                        </td>
                        <td className="py-2.5 pr-3 font-semibold" style={{ color: 'var(--vb-text)' }}>
                          {b.productName}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-bold text-emerald-400">
                          {b.remainingQty.toFixed(b.unit === 'KG' ? 2 : 0)} {UNIT_LABEL[b.unit]}
                          {b.unit !== 'KG' && (
                            <span className="ml-1 text-[10px] font-normal" style={{ color: 'var(--vb-text-soft)' }}>
                              ({b.remainingKg.toFixed(1)} kg)
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 pr-3 text-[11px]" style={{ color: 'var(--vb-text-muted)' }}>
                          {b.sourceType.replace(/_/g, ' ')}
                        </td>
                        <td className="py-2.5 pr-3 text-right" style={{ color: 'var(--vb-text-muted)' }}>
                          {new Date(b.expiryDate).toLocaleDateString()}
                        </td>
                        {canWriteButcheryStock && (
                          <td className="py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() => {
                                setTransferBatch({
                                  id: b.id,
                                  batchCode: b.batchCode,
                                  productName: b.productName,
                                  remainingKg: b.remainingKg,
                                });
                                setTransferDest('STORE');
                                setTransferPurpose('COLD_ROOM_STORAGE');
                                setTransferKg(String(Math.min(10, b.remainingKg)));
                                setTransferPieces('0');
                                setTransferNotes('');
                              }}
                              className="px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer"
                              style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-gold)' }}
                            >
                              Send Out
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {(posState?.incomingPlantTransfers.length ?? 0) > 0 && (
              <div className="vb-card rounded-3xl p-5 border space-y-2.5" style={{ borderColor: 'var(--vb-line-strong)' }}>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-amber-600">
                    <Truck className="w-4 h-4" />
                    Incoming Meat Dispatches From Store / Plant
                  </div>
                  <span className="text-[11px] font-bold" style={{ color: 'var(--vb-text-muted)' }}>
                    Confirm receipt to add into counter stock
                  </span>
                </div>
                {posState?.incomingPlantTransfers.map((tr) => {
                  const isPending = tr.status === 'PENDING' || tr.status === 'pending';
                  return (
                    <div
                      key={tr.id}
                      className="flex flex-wrap items-center justify-between gap-2 text-xs py-2 border-b last:border-b-0"
                      style={{ borderColor: 'var(--vb-line)' }}
                    >
                      <div>
                        <span style={{ color: 'var(--vb-text)' }}>
                          <strong>{tr.movementCode}</strong> · {tr.quantityKg.toFixed(1)} kg {tr.productName}
                        </span>
                        <div className="text-[11px]" style={{ color: 'var(--vb-text-soft)' }}>
                          Sent by {tr.createdByName} · {new Date(tr.createdAt).toLocaleDateString()}
                          {tr.receivedByName ? ` · Confirmed by ${tr.receivedByName}` : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {isPending && canWriteButcheryStock ? (
                          <>
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={async () => {
                                setSubmitting(true);
                                const res = await receiveStoreMovement(tr.id);
                                setSubmitting(false);
                                if (res.ok) await onStockChanged();
                              }}
                              className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold"
                            >
                              Confirm Receipt
                            </button>
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => {
                                setRejectTrId(tr.id);
                                setRejectReasonText('');
                              }}
                              className="px-2.5 py-1.5 rounded-xl border border-rose-300 text-rose-600 text-[11px] font-bold"
                            >
                              Reject
                            </button>
                          </>
                        ) : (
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                              isPending
                                ? 'bg-amber-100 text-amber-900'
                                : tr.status === 'REJECTED'
                                  ? 'bg-rose-100 text-rose-800'
                                  : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {isPending ? 'Waiting Confirmation' : tr.status ?? 'COMPLETED'}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {rejectTrId && (
              <div className="mt-3 p-3 rounded-xl border border-rose-400/50 bg-rose-500/10 space-y-2">
                <label className="block text-[11px] font-bold text-rose-300">
                  Reason for rejecting delivery back to Nakuru Store
                </label>
                <input
                  type="text"
                  value={rejectReasonText}
                  onChange={(e) => setRejectReasonText(e.target.value)}
                  placeholder="e.g. Wrong cut sent or spoiled meat"
                  className="w-full rounded-xl border px-3 py-1.5 text-xs bg-black/20 border-rose-400/40"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setRejectTrId(null);
                      setRejectReasonText('');
                    }}
                    className="px-3 py-1 rounded-lg border text-[11px]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={submitting || rejectReasonText.trim().length < 3}
                    onClick={async () => {
                      setSubmitting(true);
                      const res = await rejectStoreMovement(rejectTrId, rejectReasonText.trim());
                      setSubmitting(false);
                      if (res.ok) {
                        setRejectTrId(null);
                        setRejectReasonText('');
                        await onStockChanged();
                      }
                    }}
                    className="px-3 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-bold disabled:opacity-45"
                  >
                    {submitting ? 'Rejecting...' : 'Confirm Reject'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUB-TAB 2: RECORD LOSSES */}
      {subTab === 'losses' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {canWriteButcheryStock ? (
          <form
            onSubmit={handleRecordLoss}
            className="xl:col-span-4 vb-card rounded-3xl p-5 border space-y-3 text-xs"
            style={{ borderColor: 'var(--vb-line-strong)' }}
          >
            <div className="flex items-center gap-2">
              <Scissors className="w-4 h-4 text-rose-400" />
              <h3 className="text-sm font-bold" style={{ color: 'var(--vb-text)' }}>
                Log Cutting / Spoilage Loss
              </h3>
            </div>
            <p style={{ color: 'var(--vb-text-muted)' }}>
              Deducts live FEFO stock immediately and logs an audit trail for Main Office. Losses
              above 5 kg automatically alert Finance &amp; Accounts.
            </p>

            <label className="block space-y-1">
              <span style={{ color: 'var(--vb-text-muted)' }}>Product</span>
              <select
                value={lossProductId}
                onChange={(e) => setLossProductId(e.target.value)}
                required
                className="w-full px-3 py-2 rounded-xl border bg-[var(--vb-panel)]"
                style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
              >
                <option value="">— Select product —</option>
                {products.map((p) => {
                  const st = stockByProductId.get(p.id);
                  return (
                    <option key={p.id} value={p.id}>
                      {p.name} ({(st?.availableQty ?? 0).toFixed(p.unit === 'KG' ? 1 : 0)}{' '}
                      {UNIT_LABEL[p.unit]} left)
                    </option>
                  );
                })}
              </select>
            </label>

            <label className="block space-y-1">
              <span style={{ color: 'var(--vb-text-muted)' }}>Loss Reason</span>
              <select
                value={lossReason}
                onChange={(e) => setLossReason(e.target.value as ButcheryLossReasonApi)}
                className="w-full px-3 py-2 rounded-xl border bg-[var(--vb-panel)]"
                style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
              >
                {(Object.keys(LOSS_REASON_LABELS) as ButcheryLossReasonApi[]).map((key) => (
                  <option key={key} value={key}>
                    {LOSS_REASON_LABELS[key]}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span style={{ color: 'var(--vb-text-muted)' }}>
                Loss Quantity ({selectedLossProd ? UNIT_LABEL[selectedLossProd.unit] : 'units'})
              </span>
              <input
                type="number"
                step="any"
                min={selectedLossProd?.unit === 'KG' ? '0.01' : '1'}
                value={lossQty}
                onChange={(e) => setLossQty(e.target.value)}
                placeholder="e.g. 0.4"
                required
                className="w-full px-3 py-2 rounded-xl border bg-transparent"
                style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
              />
            </label>

            <input
              value={lossNotes}
              onChange={(e) => setLossNotes(e.target.value)}
              placeholder="Explain cause (e.g. ribeye fat trim during slicing)"
              className="w-full px-3 py-2 rounded-xl border bg-transparent"
              style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text)' }}
            />

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 rounded-xl font-bold bg-rose-600 text-white hover:bg-rose-500 cursor-pointer"
            >
              {submitting ? 'Logging Loss...' : 'Record Loss & Deduct Stock'}
            </button>
          </form>
          ) : (
            <div
              className="xl:col-span-4 vb-card rounded-3xl p-5 border text-xs space-y-2"
              style={{ borderColor: 'var(--vb-line-strong)' }}
            >
              <div className="font-bold text-sm" style={{ color: 'var(--vb-text)' }}>
                Finance View-Only Stock Control
              </div>
              <p style={{ color: 'var(--vb-text-muted)' }}>
                Finance &amp; Accounts can monitor counter stock, deliveries, and losses here without changing physical stock balances.
              </p>
            </div>
          )}

          <div className="xl:col-span-8 vb-card rounded-3xl p-5 border space-y-3" style={{ borderColor: 'var(--vb-line-strong)' }}>
            <h3 className="text-sm font-bold" style={{ color: 'var(--vb-text)' }}>
              Recent Counter Losses ({posState?.recentLosses.length ?? 0})
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b" style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text-soft)' }}>
                    <th className="py-2 pr-3">Code</th>
                    <th className="py-2 pr-3">Product</th>
                    <th className="py-2 pr-3">Reason</th>
                    <th className="py-2 pr-3 text-right">Qty / Weight</th>
                    {canViewCosts && <th className="py-2 pr-3 text-right">Est. Cost</th>}
                    <th className="py-2 text-right">Recorded By</th>
                  </tr>
                </thead>
                <tbody>
                  {(posState?.recentLosses ?? []).map((l) => (
                    <tr key={l.id} className="border-b last:border-b-0" style={{ borderColor: 'var(--vb-line)' }}>
                      <td className="py-2.5 pr-3 font-mono" style={{ color: 'var(--vb-text-muted)' }}>
                        {l.lossCode}
                      </td>
                      <td className="py-2.5 pr-3 font-semibold" style={{ color: 'var(--vb-text)' }}>
                        {l.productName}
                      </td>
                      <td className="py-2.5 pr-3 text-amber-300">{LOSS_REASON_LABELS[l.reason]}</td>
                      <td className="py-2.5 pr-3 text-right font-bold text-rose-300">
                        -{l.quantity} {UNIT_LABEL[l.unit]} ({l.weightKg.toFixed(2)} kg)
                      </td>
                      {canViewCosts && (
                        <td className="py-2.5 pr-3 text-right text-rose-300">
                          {l.estimatedLossKes != null ? formatKes(l.estimatedLossKes) : '—'}
                        </td>
                      )}
                      <td className="py-2.5 text-right" style={{ color: 'var(--vb-text-muted)' }}>
                        {l.recordedByName}
                      </td>
                    </tr>
                  ))}
                  {(posState?.recentLosses.length ?? 0) === 0 && (
                    <tr>
                      <td colSpan={canViewCosts ? 6 : 5} className="py-6 text-center" style={{ color: 'var(--vb-text-muted)' }}>
                        No losses logged yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 3: END-OF-DAY PHYSICAL COUNT */}
      {subTab === 'eod' && (
        <div className="space-y-5">
          {canWriteButcheryStock ? (
          <form
            onSubmit={handleSubmitEod}
            className="vb-card rounded-3xl p-5 border space-y-4"
            style={{ borderColor: 'var(--vb-line-strong)' }}
          >
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold" style={{ color: 'var(--vb-text)' }}>
                  End-of-Day Physical Chiller Count
                </h3>
                <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                  Enter the physical stock remaining at closing. Any difference against system stock
                  is flagged as a variance and reported to Main Office.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 text-xs cursor-pointer" style={{ color: 'var(--vb-text)' }}>
                <input
                  type="checkbox"
                  checked={reconcileStock}
                  onChange={(e) => setReconcileStock(e.target.checked)}
                />
                Reconcile chiller batches to physical count
              </label>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b" style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text-soft)' }}>
                    <th className="py-2 pr-3">Product</th>
                    <th className="py-2 pr-3 text-right">System Expected</th>
                    <th className="py-2 pr-3 text-right">Physical Count</th>
                    <th className="py-2 text-right">Variance</th>
                  </tr>
                </thead>
                <tbody>
                  {products
                    .filter((p) => p.availableInButchery)
                    .map((p) => {
                      const expectedQty = stockByProductId.get(p.id)?.availableQty ?? 0;
                      const raw = eodInputs[p.id];
                      const physicalQty =
                        raw !== undefined && raw !== '' ? Number(raw) : expectedQty;
                      const diff = Math.round((physicalQty - expectedQty) * 100) / 100;
                      return (
                        <tr key={p.id} className="border-b last:border-b-0" style={{ borderColor: 'var(--vb-line)' }}>
                          <td className="py-2.5 pr-3 font-semibold" style={{ color: 'var(--vb-text)' }}>
                            {p.name}
                          </td>
                          <td className="py-2.5 pr-3 text-right" style={{ color: 'var(--vb-text-muted)' }}>
                            {expectedQty.toFixed(p.unit === 'KG' ? 2 : 0)} {UNIT_LABEL[p.unit]}
                          </td>
                          <td className="py-2.5 pr-3 text-right">
                            <input
                              type="number"
                              step="any"
                              min="0"
                              value={raw !== undefined ? raw : String(expectedQty)}
                              onChange={(e) =>
                                setEodInputs((prev) => ({ ...prev, [p.id]: e.target.value }))
                              }
                              className="w-24 text-right px-2.5 py-1.5 rounded-xl border bg-transparent"
                              style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                            />{' '}
                            <span style={{ color: 'var(--vb-text-soft)' }}>{UNIT_LABEL[p.unit]}</span>
                          </td>
                          <td
                            className={`py-2.5 text-right font-bold ${Math.abs(diff) < 0.01
                              ? 'text-emerald-400'
                              : diff < 0
                                ? 'text-rose-400'
                                : 'text-amber-300'
                              }`}
                          >
                            {Math.abs(diff) < 0.01
                              ? 'Matched'
                              : `${diff > 0 ? '+' : ''}${diff.toFixed(2)} ${UNIT_LABEL[p.unit]}`}
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>

            <div className="flex flex-col sm:flex-row gap-3">
              <input
                value={eodNotes}
                onChange={(e) => setEodNotes(e.target.value)}
                placeholder="Closing shift note (e.g. chiller temp 2.1°C, variance due to evening bone trim)"
                className="flex-1 px-3 py-2 rounded-xl border bg-transparent text-xs"
                style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
              />
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2.5 rounded-xl text-xs font-bold bg-emerald-600 text-white hover:bg-emerald-500 cursor-pointer"
              >
                {submitting ? 'Submitting Count...' : 'Submit End-of-Day Count'}
              </button>
            </div>
          </form>
          ) : (
            <div
              className="xl:col-span-4 vb-card rounded-3xl p-5 border text-xs space-y-2"
              style={{ borderColor: 'var(--vb-line-strong)' }}
            >
              <div className="font-bold text-sm" style={{ color: 'var(--vb-text)' }}>
                Finance View-Only Stock Control
              </div>
              <p style={{ color: 'var(--vb-text-muted)' }}>
                Finance &amp; Accounts can monitor counter stock, deliveries, and losses here without changing physical stock balances.
              </p>
            </div>
          )}

          {/* Past EOD Counts */}
          <div className="vb-card rounded-3xl p-5 border space-y-3" style={{ borderColor: 'var(--vb-line)' }}>
            <h3 className="text-sm font-bold" style={{ color: 'var(--vb-text)' }}>
              Submitted End-of-Day Counts ({posState?.recentEodCounts.length ?? 0})
            </h3>
            <div className="space-y-2">
              {(posState?.recentEodCounts ?? []).map((c) => (
                <div
                  key={c.id}
                  className="rounded-2xl p-3.5 border flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs"
                  style={{ borderColor: 'var(--vb-line)', background: 'var(--vb-panel)' }}
                >
                  <div>
                    <div className="font-bold" style={{ color: 'var(--vb-text)' }}>
                      {c.countCode} · {c.countDateKey}{' '}
                      {c.reconciledStock && (
                        <span className="ml-1.5 text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300">
                          Reconciled
                        </span>
                      )}
                    </div>
                    <div style={{ color: 'var(--vb-text-muted)' }}>
                      Counted by {c.countedByName} · Expected {c.expectedTotalKg.toFixed(2)} kg →
                      Physical {c.physicalTotalKg.toFixed(2)} kg
                    </div>
                  </div>
                  <div className="text-right">
                    <div
                      className={`font-extrabold ${Math.abs(c.varianceTotalKg) < 0.05
                        ? 'text-emerald-400'
                        : c.varianceTotalKg < 0
                          ? 'text-rose-400'
                          : 'text-amber-300'
                        }`}
                    >
                      {Math.abs(c.varianceTotalKg) >= 1 && (
                        <AlertTriangle className="inline w-3.5 h-3.5 mr-1" />
                      )}
                      Variance: {c.varianceTotalKg >= 0 ? '+' : ''}
                      {c.varianceTotalKg.toFixed(2)} kg
                    </div>
                    {canViewCosts && c.varianceValueKes != null && (
                      <div className="text-[11px]" style={{ color: 'var(--vb-text-soft)' }}>
                        Value impact: {formatKes(c.varianceValueKes)}
                      </div>
                    )}
                  </div>
                </div>
              ))}
              {(posState?.recentEodCounts.length ?? 0) === 0 && (
                <p className="text-xs text-center py-4" style={{ color: 'var(--vb-text-muted)' }}>
                  No end-of-day counts submitted yet.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Transfer Out From Butchery (Store Cold Room / Order / Production) */}
      {transferBatch && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70">
          <div className="vb-card rounded-2xl p-5 w-full max-w-md space-y-3 border" style={{ borderColor: 'var(--vb-line-strong)' }}>
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-extrabold">
                Send Out From Butchery · {transferBatch.batchCode}
              </h4>
              <button
                type="button"
                onClick={() => setTransferBatch(null)}
                className="text-xs font-bold px-2 py-1 rounded-lg border"
              >
                Close
              </button>
            </div>
            <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
              {transferBatch.productName} · Available: <strong>{transferBatch.remainingKg.toFixed(2)} kg</strong>. Receiving team must confirm receipt (stock never drops below zero).
            </p>
            <div className="flex gap-2 text-xs">
              <button
                type="button"
                onClick={() => setTransferDest('STORE')}
                className={`flex-1 py-2 rounded-xl border font-bold cursor-pointer ${transferDest === 'STORE' ? 'bg-amber-600 text-white border-transparent' : ''}`}
              >
                Send to Store
              </button>
              <button
                type="button"
                onClick={() => setTransferDest('PRODUCTION')}
                className={`flex-1 py-2 rounded-xl border font-bold cursor-pointer ${transferDest === 'PRODUCTION' ? 'bg-amber-600 text-white border-transparent' : ''}`}
              >
                Send to Production
              </button>
            </div>

            {transferDest === 'STORE' && (
              <div className="space-y-2 text-xs">
                <label className="block font-bold">Purpose at Store</label>
                <select
                  value={transferPurpose}
                  onChange={(e) =>
                    setTransferPurpose(e.target.value as 'COLD_ROOM_STORAGE' | 'CLIENT_ORDER_FULFILLMENT')
                  }
                  className="w-full vb-input text-xs"
                >
                  <option value="COLD_ROOM_STORAGE">Cold Room Storage (Store confirms receipt)</option>
                  <option value="CLIENT_ORDER_FULFILLMENT">Fulfil Client Order (Store confirms receipt then releases to order)</option>
                </select>
                <label className="block font-bold">Destination Store Cold Room</label>
                <select
                  value={transferColdRoomId || coldRooms.find((c) => c.active !== false)?.id || ''}
                  onChange={(e) => setTransferColdRoomId(e.target.value)}
                  className="w-full vb-input text-xs"
                >
                  {coldRooms
                    .filter((c) => c.active !== false)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </select>
                {transferPurpose === 'CLIENT_ORDER_FULFILLMENT' && (
                  <>
                    <label className="block font-bold">Target Client Order (optional here or pick on Release)</label>
                    <select
                      value={transferOrderId}
                      onChange={(e) => setTransferOrderId(e.target.value)}
                      className="w-full vb-input text-xs"
                    >
                      <option value="">Pick order on Store release...</option>
                      {orders
                        .filter((o) => o.status !== 'cancelled' && o.status !== 'delivered')
                        .map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.orderNumber} ({o.deliveryDate})
                          </option>
                        ))}
                    </select>
                  </>
                )}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div>
                <label className="block font-bold mb-1">Weight (kg) *</label>
                <input
                  type="number"
                  min={0.1}
                  max={transferBatch.remainingKg}
                  step="0.5"
                  value={transferKg}
                  onChange={(e) => setTransferKg(e.target.value)}
                  className="w-full vb-input text-xs font-bold"
                />
              </div>
              <div>
                <label className="block font-bold mb-1">Pieces (optional)</label>
                <input
                  type="number"
                  min={0}
                  step="1"
                  value={transferPieces}
                  onChange={(e) => setTransferPieces(e.target.value)}
                  className="w-full vb-input text-xs font-bold"
                />
              </div>
            </div>
            <div className="text-xs">
              <label className="block font-bold mb-1">Notes</label>
              <input
                type="text"
                value={transferNotes}
                onChange={(e) => setTransferNotes(e.target.value)}
                placeholder="e.g. Chilled storage / Urgent client cut"
                className="w-full vb-input text-xs"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setTransferBatch(null)}
                className="px-3.5 py-2 text-xs vb-btn-secondary"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={async () => {
                  const qty = Number(transferKg);
                  const pcs = Math.max(0, Math.round(Number(transferPieces) || 0));
                  if (!(qty > 0) && pcs <= 0) return;
                  setSubmitting(true);
                  const targetRoom =
                    transferColdRoomId || coldRooms.find((c) => c.active !== false)?.id;
                  const res = await sendFromButchery({
                    batchId: transferBatch.id,
                    destination: transferDest,
                    quantityKg: qty,
                    pieces: pcs,
                    ...(transferDest === 'STORE'
                      ? {
                          toColdRoomId: targetRoom,
                          purposeCategory: transferPurpose,
                          ...(transferOrderId ? { targetOrderId: transferOrderId } : {}),
                        }
                      : { purposeCategory: 'PROCESSING' }),
                    notes: transferNotes.trim() || undefined,
                  });
                  setSubmitting(false);
                  if (res.ok) {
                    setTransferBatch(null);
                    await onStockChanged();
                  }
                }}
                className="px-4 py-2 text-xs vb-btn-primary"
              >
                {submitting ? 'Sending...' : 'Confirm Send Out'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

