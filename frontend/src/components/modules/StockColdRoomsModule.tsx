import {
  AlertTriangle,
  Flame,
  Plus,
  Search,
  SlidersHorizontal,
  Snowflake,
  Thermometer,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useVictoriaStore } from '../../store/storeContext';
import type { ColdRoom, Product, ProductCategory, StockBatch } from '../../types/domain';
import {
  CATEGORY_LABELS,
  daysUntil,
  formatKes,
  formatKg,
  formatNairobiTime,
  resolveOptionId,
} from '../../utils/formatters';
import { MeatCategoryIcon } from '../brand/VictoriaCrest';
import {
  ColdRoomSparkline,
  EmptyState,
  ModalShell,
  StatusPill,
} from '../ui/MotionPrimitives';
import { CatalogProductModal } from './CatalogProductModal';

export function StockColdRoomsModule() {
  const {
    roleMeta,
    coldRooms,
    products,
    stockBatches,
    wastageAdjustments,
    getProduct,
    getColdRoom,
    getTotalStockKg,
    getAvailableStockKg,
    recordWastage,
    updateColdRoomTelemetry,
    reconcileStockBatch,
  } = useVictoriaStore();

  const [categoryFilter, setCategoryFilter] = useState<'all' | ProductCategory>('all');
  const [coldRoomFilter, setColdRoomFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [wastageOpen, setWastageOpen] = useState(false);
  const [catalogModal, setCatalogModal] = useState<{ product: Product | null } | null>(null);
  const [telemetryRoom, setTelemetryRoom] = useState<ColdRoom | null>(null);
  const [tempCurrentC, setTempCurrentC] = useState(1.8);
  const [tempTargetC, setTempTargetC] = useState(1.5);
  const [humidityPct, setHumidityPct] = useState(84);
  const [telemetryError, setTelemetryError] = useState<string | null>(null);

  const [reconcileBatch, setReconcileBatch] = useState<StockBatch | null>(null);
  const [destRoomId, setDestRoomId] = useState('');
  const [countedKg, setCountedKg] = useState(0);
  const [reconcileReason, setReconcileReason] = useState('');
  const [reconcileError, setReconcileError] = useState<string | null>(null);

  const [batchId, setBatchId] = useState('');
  const [quantityKg, setQuantityKg] = useState<number>(6);
  const [reason, setReason] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const freeBatches = useMemo(
    () => stockBatches.filter((b) => b.remainingKg - b.reservedKg > 0),
    [stockBatches]
  );
  const effectiveBatchId = resolveOptionId(batchId, freeBatches);

  const lowStockProducts = useMemo(
    () => products.filter((p) => getAvailableStockKg(p.id) < p.reorderLevelKg),
    [getAvailableStockKg, products]
  );

  const filteredBatches = useMemo(() => {
    return stockBatches.filter((batch) => {
      if (batch.remainingKg <= 0) return false;
      const prod = getProduct(batch.productId);
      if (categoryFilter !== 'all' && prod?.category !== categoryFilter) return false;
      if (coldRoomFilter !== 'all' && batch.coldRoomId !== coldRoomFilter) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        batch.batchCode.toLowerCase().includes(q) ||
        (prod?.name.toLowerCase().includes(q) ?? false) ||
        (prod?.sku.toLowerCase().includes(q) ?? false)
      );
    });
  }, [categoryFilter, coldRoomFilter, getProduct, search, stockBatches]);

  const selectedBatch = stockBatches.find((b) => b.id === effectiveBatchId);

  const handleWastageSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const res = recordWastage({ batchId: effectiveBatchId, quantityKg, reason });
    if (!res.ok) {
      setFormError(res.message);
      return;
    }
    setWastageOpen(false);
    setReason('');
    setQuantityKg(6);
  };

  const openTelemetryModal = (room: ColdRoom) => {
    setTelemetryError(null);
    setTempCurrentC(room.currentTempC);
    setTempTargetC(room.targetTempC);
    setHumidityPct(room.humidityPct);
    setTelemetryRoom(room);
  };

  const handleTelemetrySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!telemetryRoom) return;
    setTelemetryError(null);
    if (tempCurrentC < -25 || tempCurrentC > 15 || tempTargetC < -25 || tempTargetC > 15) {
      setTelemetryError('Temperatures must be between -25°C and +15°C.');
      return;
    }
    if (humidityPct < 30 || humidityPct > 100) {
      setTelemetryError('Relative humidity must be between 30% and 100%.');
      return;
    }
    const res = updateColdRoomTelemetry({
      coldRoomId: telemetryRoom.id,
      currentTempC: tempCurrentC,
      targetTempC: tempTargetC,
      humidityPct,
    });
    if (!res.ok) {
      setTelemetryError(res.message);
      return;
    }
    setTelemetryRoom(null);
  };

  const openReconcileModal = (batch: StockBatch) => {
    setReconcileError(null);
    setDestRoomId(batch.coldRoomId);
    setCountedKg(batch.remainingKg);
    setReconcileReason('');
    setReconcileBatch(batch);
  };

  const handleReconcileSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!reconcileBatch) return;
    setReconcileError(null);
    if (reconcileReason.trim().length < 3) {
      setReconcileError('Enter a brief physical count or transfer reason (3+ chars).');
      return;
    }
    if (countedKg < reconcileBatch.reservedKg) {
      setReconcileError(
        `Counted stock cannot be below reserved orders (${formatKg(reconcileBatch.reservedKg)}).`
      );
      return;
    }
    const deltaKg = countedKg - reconcileBatch.remainingKg;
    if (deltaKg < -15 && !roleMeta.canApproveWastageOver15kg) {
      setReconcileError(
        'Negative write-down > 15 kg requires Ops/Admin sign-off or use Record Wastage.'
      );
      return;
    }
    const res = reconcileStockBatch({
      batchId: reconcileBatch.id,
      coldRoomId: destRoomId,
      countedRemainingKg: countedKg,
      reason: reconcileReason,
    });
    if (!res.ok) {
      setReconcileError(res.message);
      return;
    }
    setReconcileBatch(null);
  };

  return (
    <div className="vb-stock-screen space-y-6">
      {/* Cold Rooms Telemetry Grid */}
      <section className="vb-stock-rooms-grid grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {coldRooms.map((cr) => {
          const usedKg = stockBatches
            .filter((b) => b.coldRoomId === cr.id)
            .reduce((s, b) => s + b.remainingKg, 0);
          const pct = Math.min(100, Math.round((usedKg / cr.capacityKg) * 100));
          const isOptimal = cr.status === 'optimal';
          const isSelected = coldRoomFilter === cr.id;

          return (
            <div
              key={cr.id}
              className={`vb-card vb-card-interactive vb-stock-card vb-stock-room-card ${isSelected ? 'is-selected' : ''} rounded-2xl p-4 border flex flex-col justify-between`}
              style={{
                borderColor: isSelected
                  ? 'var(--vb-gold)'
                  : isOptimal
                    ? 'var(--vb-line)'
                    : 'rgba(234,179,73,0.48)',
              }}
            >
              <button
                type="button"
                onClick={() => setColdRoomFilter(isSelected ? 'all' : cr.id)}
                className="text-left w-full cursor-pointer"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="vb-stock-room-name text-xs font-semibold leading-snug">{cr.name}</span>
                  <Thermometer
                    className={`vb-stock-thermometer ${isOptimal ? 'is-optimal' : 'is-warn'} w-4 h-4 shrink-0`}
                    style={{ color: isOptimal ? 'var(--vb-success)' : 'var(--vb-warning)' }}
                  />
                </div>
                <p
                  className={`vb-stock-temp ${isOptimal ? 'vb-stock-temp-ok' : 'vb-stock-temp-warn'} font-display text-2xl font-bold mt-2 tabular-nums`}
                  style={{ color: isOptimal ? 'var(--vb-success)' : 'var(--vb-warning)' }}
                >
                  {cr.currentTempC > 0 ? `+${cr.currentTempC}` : cr.currentTempC}°C
                </p>
                <ColdRoomSparkline
                  targetTempC={cr.targetTempC}
                  currentTempC={cr.currentTempC}
                  isOptimal={isOptimal}
                />
                <div className="vb-stock-label flex justify-between text-[11px] mt-1" style={{ color: 'var(--vb-text-muted)' }}>
                  <span>{formatKg(usedKg, 0)}</span>
                  <span>{pct}% full · {cr.humidityPct}% RH</span>
                </div>
              </button>

              <div
                className="vb-stock-room-footer vb-stock-label flex flex-wrap items-center justify-between text-[10px] mt-2 pt-2 border-t gap-2"
                style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text-soft)' }}
              >
                <span>
                  Target {cr.targetTempC > 0 ? `+${cr.targetTempC}` : cr.targetTempC}°C
                </span>
                {roleMeta.canEditStockAndOrders && (
                  <button
                    type="button"
                    onClick={() => openTelemetryModal(cr)}
                    className="vb-stock-outline-btn font-semibold inline-flex items-center gap-1 cursor-pointer"
                    style={{ color: 'var(--vb-gold)' }}
                  >
                    <SlidersHorizontal className="w-3 h-3" />
                    Log Reading
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </section>

      {/* Reorder Alerts Strip */}
      {lowStockProducts.length > 0 && (
        <section
          className="vb-stock-alert rounded-2xl p-4 border flex flex-wrap items-center justify-between gap-3"
          style={{
            backgroundColor: 'var(--vb-warning-soft)',
            borderColor: 'rgba(234, 179, 73, 0.35)',
          }}
        >
          <div className="flex items-center gap-2.5 text-xs">
            <AlertTriangle className="vb-stock-alert-icon w-4 h-4 shrink-0" style={{ color: 'var(--vb-warning)' }} />
            <span>
              <strong>{lowStockProducts.length} Cut(s) Below Reorder Threshold:</strong>{' '}
              {lowStockProducts
                .map((p) => `${p.name} (${formatKg(getAvailableStockKg(p.id), 0)} free)`)
                .join(' · ')}
            </span>
          </div>
        </section>
      )}

      {/* Visual Product Catalog Strip */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {(['beef', 'goat_lamb', 'value_added'] as ProductCategory[]).map((cat) => {
          const catProducts = products.filter((p) => p.category === cat);
          const catTotalKg = catProducts.reduce((s, p) => s + getTotalStockKg(p.id), 0);
          const heroImg = catProducts[0]?.imageUrl ?? '/images/beef-primal.jpg';
          const active = categoryFilter === cat;

          return (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(active ? 'all' : cat)}
              className={`vb-card vb-stock-category-tile ${active ? 'is-active' : ''} rounded-2xl overflow-hidden text-left relative h-36 cursor-pointer border group`}
              style={{
                borderColor: active ? 'var(--vb-gold)' : 'var(--vb-line)',
              }}
            >
              <img
                src={heroImg}
                alt={CATEGORY_LABELS[cat]}
                className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
              />
              <div
                className="vb-stock-category-overlay absolute inset-0"
                style={{
                  background:
                    'linear-gradient(120deg, rgba(26,13,18,0.92) 15%, rgba(26,13,18,0.52) 70%, rgba(26,13,18,0.75) 100%)',
                }}
              />
              <div className="relative z-10 h-full p-4 flex flex-col justify-between text-[#f4e8dc]">
                <div className="flex items-center justify-between">
                  <span className="vb-stock-category-name inline-flex items-center gap-1.5 text-xs font-semibold text-[#e7c27c]">
                    <MeatCategoryIcon category={cat} className="w-4 h-4" />
                    {CATEGORY_LABELS[cat]}
                  </span>
                  <span className="vb-stock-category-sku text-[11px] px-2 py-0.5 rounded-full bg-black/45 border border-[#d4a95a]/40">
                    {catProducts.length} SKUs
                  </span>
                </div>
                <div>
                  <p className="vb-stock-category-weight font-display text-2xl font-bold tabular-nums">
                    {formatKg(catTotalKg, 0)}
                  </p>
                  <p className="vb-stock-category-sub text-[11px] opacity-80">
                    {active ? 'Showing filtered batches (click to clear)' : 'Click to filter cold-room batches'}
                  </p>
                </div>
              </div>
            </button>
          );
        })}
      </section>

      {/* Toolbar & Actions */}
      <div className="vb-card vb-stock-card vb-stock-toolbar rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search
            className="vb-stock-search-icon w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2"
            style={{ color: 'var(--vb-text-soft)' }}
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search batch code (NKR-B2612-01) or cut..."
            className="vb-stock-search-input w-full pl-10 pr-4 py-2 rounded-xl border text-sm focus:outline-none"
            style={{
              backgroundColor: 'var(--vb-bg-elevated)',
              borderColor: 'var(--vb-line)',
              color: 'var(--vb-text)',
            }}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!roleMeta.canEditStockAndOrders && (
            <StatusPill label="Read-Only Inspection Mode" tone="info" />
          )}
          {roleMeta.canEditFinance && (
            <button
              type="button"
              onClick={() => setCatalogModal({ product: null })}
              className="vb-stock-outline-btn px-3.5 py-2 rounded-xl text-xs font-semibold border inline-flex items-center gap-1.5 cursor-pointer"
              style={{
                borderColor: 'var(--vb-line-gold)',
                backgroundColor: 'var(--vb-gold-soft)',
                color: 'var(--vb-gold-bright)',
              }}
            >
              <Plus className="w-3.5 h-3.5" />
              Add Meat Cut
            </button>
          )}
          <button
            type="button"
            disabled={!roleMeta.canEditStockAndOrders}
            onClick={() => {
              setFormError(null);
              setWastageOpen(true);
            }}
            className="vb-stock-primary-btn px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            style={{ backgroundColor: 'var(--vb-wine)', color: '#f4e8dc' }}
          >
            <Plus className="w-4 h-4" />
            Record Wastage / Shrinkage
          </button>
        </div>
      </div>

      {/* FEFO Batch Table */}
      {filteredBatches.length === 0 ? (
        <EmptyState
          icon={Snowflake}
          title="No batches match this filter"
          description="Clear category or cold-room filters to view all active Nakuru and branch inventory batches."
        />
      ) : (
        <section className="vb-card vb-stock-table-card rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="vb-stock-table w-full text-left border-collapse text-xs">
              <thead className="vb-stock-table-head">
                <tr
                  className="border-b uppercase tracking-wider text-[10px]"
                  style={{
                    borderColor: 'var(--vb-line)',
                    color: 'var(--vb-text-soft)',
                    backgroundColor: 'var(--vb-bg-elevated)',
                  }}
                >
                  <th className="py-3.5 px-4">Batch &amp; Cut</th>
                  <th className="py-3.5 px-4">Cold Room</th>
                  <th className="py-3.5 px-4">Grade</th>
                  <th className="py-3.5 px-4 text-right">Remaining</th>
                  <th className="py-3.5 px-4 text-right">Reserved</th>
                  <th className="py-3.5 px-4 text-right">Free Stock</th>
                  <th className="py-3.5 px-4 text-right">Cost / kg</th>
                  <th className="py-3.5 px-4">FEFO Expiry</th>
                  {roleMeta.canEditStockAndOrders && (
                    <th className="py-3.5 px-4 text-right">Stock Take</th>
                  )}
                </tr>
              </thead>
              <tbody>
                {filteredBatches.map((batch) => {
                  const prod = getProduct(batch.productId);
                  const room = getColdRoom(batch.coldRoomId);
                  const freeKg = Math.max(0, batch.remainingKg - batch.reservedKg);
                  const expDays = daysUntil(batch.expiryDate);

                  return (
                    <tr
                      key={batch.id}
                      className="vb-stock-table-row border-b transition-colors hover:bg-black/10"
                      style={{ borderColor: 'var(--vb-line)' }}
                    >
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          {prod && (
                            <img
                              src={prod.imageUrl}
                              alt={prod.name}
                              className="w-9 h-9 rounded-lg object-cover border shrink-0"
                              style={{ borderColor: 'var(--vb-line-gold)' }}
                            />
                          )}
                          <div>
                            <p className="font-semibold">{prod?.name}</p>
                            <p className="vb-stock-batch-code font-mono text-[11px]" style={{ color: 'var(--vb-gold)' }}>
                              {batch.batchCode} · {batch.sourceType.toUpperCase()}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4">{room?.name}</td>
                      <td className="py-3 px-4">
                        <span className="vb-stock-grade-pill">
                          <StatusPill label={batch.qualityGrade} tone="gold" />
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums font-semibold">
                        {formatKg(batch.remainingKg)}
                      </td>
                      <td className="vb-stock-reserved-kg py-3 px-4 text-right tabular-nums" style={{ color: 'var(--vb-warning)' }}>
                        {formatKg(batch.reservedKg)}
                      </td>
                      <td className="vb-stock-free-kg py-3 px-4 text-right tabular-nums font-bold" style={{ color: 'var(--vb-success)' }}>
                        {formatKg(freeKg)}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums">
                        {formatKes(batch.unitCostPerKg)}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={
                            expDays <= 2
                              ? 'vb-stock-expiry-danger'
                              : expDays <= 5
                                ? 'vb-stock-expiry-warning'
                                : 'vb-stock-expiry-safe'
                          }
                        >
                          <StatusPill
                            label={
                              expDays <= 2
                                ? `${expDays}d Urgent`
                                : `${expDays}d (${batch.expiryDate})`
                            }
                            tone={expDays <= 2 ? 'danger' : expDays <= 5 ? 'warning' : 'success'}
                          />
                        </span>
                      </td>
                      {roleMeta.canEditStockAndOrders && (
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => openReconcileModal(batch)}
                            className="vb-stock-outline-btn px-2.5 py-1 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            style={{
                              borderColor: 'var(--vb-line-gold)',
                              backgroundColor: 'var(--vb-gold-soft)',
                              color: 'var(--vb-gold)',
                            }}
                          >
                            <SlidersHorizontal className="w-3 h-3" />
                            Reconcile
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Wastage & Adjustments Ledger */}
      <section className="vb-card vb-stock-card vb-stock-wastage-card rounded-2xl p-5">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Flame className="vb-stock-wastage-icon w-4 h-4" style={{ color: 'var(--vb-warning)' }} />
            <h3 className="font-display text-lg font-semibold">
              Wastage &amp; Cold-Room Adjustments Log
            </h3>
          </div>
          <span className="vb-stock-label text-xs" style={{ color: 'var(--vb-text-muted)' }}>
            Threshold: &gt; 15 kg routes to Ops Manager
          </span>
        </div>
        <div className="space-y-2">
          {wastageAdjustments.map((w) => {
            const prod = getProduct(w.productId);
            return (
              <div
                key={w.id}
                className="vb-stock-wastage-row p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-xs"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                }}
              >
                <div>
                  <p className="font-semibold">
                    {w.code} · {prod?.name} ({formatKg(w.quantityKg)})
                  </p>
                  <p className="vb-stock-label" style={{ color: 'var(--vb-text-muted)' }}>
                    {w.reason} · By {w.reportedBy} ({formatNairobiTime(w.createdAt)})
                  </p>
                </div>
                <span
                  className={
                    w.status === 'applied'
                      ? 'vb-stock-wastage-pill-ok'
                      : w.status === 'pending_ops_approval'
                        ? 'vb-stock-wastage-pill-warn'
                        : 'vb-stock-wastage-pill-danger'
                  }
                >
                  <StatusPill
                    label={
                      w.status === 'applied'
                        ? 'Deducted'
                        : w.status === 'pending_ops_approval'
                          ? 'Pending Ops (>15 kg)'
                          : 'Rejected'
                    }
                    tone={
                      w.status === 'applied'
                        ? 'success'
                        : w.status === 'pending_ops_approval'
                          ? 'warning'
                          : 'danger'
                    }
                  />
                </span>
              </div>
            );
          })}
        </div>
      </section>

      {/* Record Wastage Modal */}
      <ModalShell
        open={wastageOpen}
        onClose={() => setWastageOpen(false)}
        title="Record Wastage / Shrinkage Adjustment"
        subtitle="Adjustments over 15 kg automatically require Operations Manager sign-off before deduction."
      >
        <form onSubmit={handleWastageSubmit} className="space-y-4">
          {formError && (
            <div
              className="p-3 rounded-xl border text-xs"
              style={{
                backgroundColor: 'var(--vb-danger-soft)',
                borderColor: 'rgba(228,93,106,0.4)',
                color: 'var(--vb-danger)',
              }}
            >
              {formError}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold mb-1">Select Cold-Room Batch</label>
            <select
              value={effectiveBatchId}
              onChange={(e) => setBatchId(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border text-sm"
              style={{
                backgroundColor: 'var(--vb-bg-elevated)',
                borderColor: 'var(--vb-line)',
                color: 'var(--vb-text)',
              }}
            >
              {freeBatches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.batchCode} — {getProduct(b.productId)?.name} (
                    {formatKg(b.remainingKg - b.reservedKg)} free)
                  </option>
                ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">Wastage Quantity (kg)</label>
            <input
              type="number"
              step="0.5"
              min="0.5"
              max={selectedBatch ? selectedBatch.remainingKg - selectedBatch.reservedKg : 1000}
              value={quantityKg}
              onChange={(e) => setQuantityKg(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-xl border text-sm tabular-nums"
              style={{
                backgroundColor: 'var(--vb-bg-elevated)',
                borderColor: 'var(--vb-line)',
                color: 'var(--vb-text)',
              }}
            />
            <p
              className="text-xs mt-1.5 font-medium"
              style={{
                color: quantityKg > 15 ? 'var(--vb-warning)' : 'var(--vb-success)',
              }}
            >
              {quantityKg > 15
                ? roleMeta.canApproveWastageOver15kg
                  ? 'Over 15 kg: Applied directly under Ops Manager / Admin authority.'
                  : 'Over 15 kg: Will be held for Operations Manager approval.'
                : 'Within 15 kg limit: Applied to batch immediately.'}
            </p>
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">Reason / Inspection Note</label>
            <input
              type="text"
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Drip shrinkage, bone trim spoilage, seal damage"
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
              onClick={() => setWastageOpen(false)}
              className="px-4 py-2 rounded-xl border text-xs font-semibold cursor-pointer"
              style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text-muted)' }}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-xl text-xs font-semibold cursor-pointer"
              style={{ backgroundColor: 'var(--vb-wine)', color: '#f4e8dc' }}
            >
              Log Adjustment
            </button>
          </div>
        </form>
      </ModalShell>

      {catalogModal && (
        <CatalogProductModal
          key={catalogModal.product?.id ?? 'new-cut-stock'}
          product={catalogModal.product}
          onClose={() => setCatalogModal(null)}
        />
      )}

      {/* Cold Room Telemetry Modal */}
      <ModalShell
        open={Boolean(telemetryRoom)}
        onClose={() => setTelemetryRoom(null)}
        title={`Log Cold-Room Sensor Reading · ${telemetryRoom?.name ?? ''}`}
        subtitle="Drift above 2.5°C from target automatically triggers an Attention cold-chain alert."
      >
        <form onSubmit={handleTelemetrySubmit} className="space-y-4">
          {telemetryError && (
            <div
              className="p-3 rounded-xl border text-xs"
              style={{
                backgroundColor: 'var(--vb-danger-soft)',
                borderColor: 'rgba(228,93,106,0.4)',
                color: 'var(--vb-danger)',
              }}
            >
              {telemetryError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Current Temp (°C)</label>
              <input
                type="number"
                step={0.1}
                min={-25}
                max={15}
                required
                value={tempCurrentC}
                onChange={(e) => setTempCurrentC(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border text-sm tabular-nums"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Target Setpoint (°C)</label>
              <input
                type="number"
                step={0.1}
                min={-25}
                max={15}
                required
                value={tempTargetC}
                onChange={(e) => setTempTargetC(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border text-sm tabular-nums"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Humidity (% RH)</label>
              <input
                type="number"
                step={1}
                min={30}
                max={100}
                required
                value={humidityPct}
                onChange={(e) => setHumidityPct(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border text-sm tabular-nums"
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
              onClick={() => setTelemetryRoom(null)}
              className="px-4 py-2 rounded-xl border text-xs font-semibold cursor-pointer"
              style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text-muted)' }}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-xl text-xs font-semibold cursor-pointer"
              style={{ backgroundColor: 'var(--vb-wine)', color: '#f4e8dc' }}
            >
              Save Sensor Reading
            </button>
          </div>
        </form>
      </ModalShell>

      {/* Physical Stock Take / Batch Transfer Modal */}
      <ModalShell
        open={Boolean(reconcileBatch)}
        onClose={() => setReconcileBatch(null)}
        title={`Physical Stock Take & Transfer · ${reconcileBatch?.batchCode ?? ''}`}
        subtitle={
          reconcileBatch
            ? `Reserved by active orders: ${formatKg(reconcileBatch.reservedKg)} (minimum allowed physical weight).`
            : ''
        }
      >
        <form onSubmit={handleReconcileSubmit} className="space-y-4">
          {reconcileError && (
            <div
              className="p-3 rounded-xl border text-xs"
              style={{
                backgroundColor: 'var(--vb-danger-soft)',
                borderColor: 'rgba(228,93,106,0.4)',
                color: 'var(--vb-danger)',
              }}
            >
              {reconcileError}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold mb-1">Cold Room Location</label>
            <select
              value={destRoomId}
              onChange={(e) => setDestRoomId(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border text-sm"
              style={{
                backgroundColor: 'var(--vb-bg-elevated)',
                borderColor: 'var(--vb-line)',
                color: 'var(--vb-text)',
              }}
            >
              {coldRooms.map((cr) => (
                <option key={cr.id} value={cr.id}>
                  {cr.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">
              Physical Scale Count (Remaining kg)
            </label>
            <input
              type="number"
              min={reconcileBatch?.reservedKg ?? 0}
              step={0.5}
              required
              value={countedKg}
              onChange={(e) => setCountedKg(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-xl border text-sm tabular-nums"
              style={{
                backgroundColor: 'var(--vb-bg-elevated)',
                borderColor: 'var(--vb-line)',
                color: 'var(--vb-text)',
              }}
            />
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">Count / Transfer Reason</label>
            <input
              type="text"
              required
              value={reconcileReason}
              onChange={(e) => setReconcileReason(e.target.value)}
              placeholder="e.g. Evening physical stock count & transfer to dispatch chiller"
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
              onClick={() => setReconcileBatch(null)}
              className="px-4 py-2 rounded-xl border text-xs font-semibold cursor-pointer"
              style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text-muted)' }}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-xl text-xs font-semibold cursor-pointer"
              style={{ backgroundColor: 'var(--vb-wine)', color: '#f4e8dc' }}
            >
              Confirm Stock Take
            </button>
          </div>
        </form>
      </ModalShell>
    </div>
  );
}

