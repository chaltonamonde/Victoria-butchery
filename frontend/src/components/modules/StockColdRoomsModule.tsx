import {
  AlertTriangle,
  Flame,
  Plus,
  Search,
  Snowflake,
  Thermometer,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useVictoriaStore } from '../../store/storeContext';
import type { Product, ProductCategory } from '../../types/domain';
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
  } = useVictoriaStore();

  const [categoryFilter, setCategoryFilter] = useState<'all' | ProductCategory>('all');
  const [coldRoomFilter, setColdRoomFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [wastageOpen, setWastageOpen] = useState(false);
  const [catalogModal, setCatalogModal] = useState<{ product: Product | null } | null>(null);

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

  return (
    <div className="space-y-6">
      {/* Cold Rooms Telemetry Grid */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {coldRooms.map((cr) => {
          const usedKg = stockBatches
            .filter((b) => b.coldRoomId === cr.id)
            .reduce((s, b) => s + b.remainingKg, 0);
          const pct = Math.min(100, Math.round((usedKg / cr.capacityKg) * 100));
          const isOptimal = cr.status === 'optimal';
          const isSelected = coldRoomFilter === cr.id;

          return (
            <button
              key={cr.id}
              type="button"
              onClick={() => setColdRoomFilter(isSelected ? 'all' : cr.id)}
              className="vb-card vb-card-interactive rounded-2xl p-4 text-left cursor-pointer border"
              style={{
                borderColor: isSelected
                  ? 'var(--vb-gold)'
                  : isOptimal
                    ? 'var(--vb-line)'
                    : 'rgba(234,179,73,0.48)',
              }}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-xs font-semibold leading-snug">{cr.name}</span>
                <Thermometer
                  className="w-4 h-4 shrink-0"
                  style={{ color: isOptimal ? 'var(--vb-success)' : 'var(--vb-warning)' }}
                />
              </div>
              <p
                className="font-display text-2xl font-bold mt-2 tabular-nums"
                style={{ color: isOptimal ? 'var(--vb-success)' : 'var(--vb-warning)' }}
              >
                {cr.currentTempC > 0 ? `+${cr.currentTempC}` : cr.currentTempC}°C
              </p>
              <ColdRoomSparkline
                targetTempC={cr.targetTempC}
                currentTempC={cr.currentTempC}
                isOptimal={isOptimal}
              />
              <div className="flex justify-between text-[11px] mt-1" style={{ color: 'var(--vb-text-muted)' }}>
                <span>{formatKg(usedKg, 0)}</span>
                <span>{pct}% full</span>
              </div>
            </button>
          );
        })}
      </section>

      {/* Reorder Alerts Strip */}
      {lowStockProducts.length > 0 && (
        <section
          className="rounded-2xl p-4 border flex flex-wrap items-center justify-between gap-3"
          style={{
            backgroundColor: 'var(--vb-warning-soft)',
            borderColor: 'rgba(234, 179, 73, 0.35)',
          }}
        >
          <div className="flex items-center gap-2.5 text-xs">
            <AlertTriangle className="w-4 h-4 shrink-0" style={{ color: 'var(--vb-warning)' }} />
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
              className="vb-card rounded-2xl overflow-hidden text-left relative h-36 cursor-pointer border group"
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
                className="absolute inset-0"
                style={{
                  background:
                    'linear-gradient(120deg, rgba(26,13,18,0.92) 15%, rgba(26,13,18,0.52) 70%, rgba(26,13,18,0.75) 100%)',
                }}
              />
              <div className="relative z-10 h-full p-4 flex flex-col justify-between text-[#f4e8dc]">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#e7c27c]">
                    <MeatCategoryIcon category={cat} className="w-4 h-4" />
                    {CATEGORY_LABELS[cat]}
                  </span>
                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-black/45 border border-[#d4a95a]/40">
                    {catProducts.length} SKUs
                  </span>
                </div>
                <div>
                  <p className="font-display text-2xl font-bold tabular-nums">
                    {formatKg(catTotalKg, 0)}
                  </p>
                  <p className="text-[11px] opacity-80">
                    {active ? 'Showing filtered batches (click to clear)' : 'Click to filter cold-room batches'}
                  </p>
                </div>
              </div>
            </button>
          );
        })}
      </section>

      {/* Toolbar & Actions */}
      <div className="vb-card rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search
            className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2"
            style={{ color: 'var(--vb-text-soft)' }}
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search batch code (NKR-B2612-01) or cut..."
            className="w-full pl-10 pr-4 py-2 rounded-xl border text-sm focus:outline-none"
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
              className="px-3.5 py-2 rounded-xl text-xs font-semibold border inline-flex items-center gap-1.5 cursor-pointer"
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
            className="px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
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
                  <th className="py-3.5 px-4">Batch &amp; Cut</th>
                  <th className="py-3.5 px-4">Cold Room</th>
                  <th className="py-3.5 px-4">Grade</th>
                  <th className="py-3.5 px-4 text-right">Remaining</th>
                  <th className="py-3.5 px-4 text-right">Reserved</th>
                  <th className="py-3.5 px-4 text-right">Free Stock</th>
                  <th className="py-3.5 px-4 text-right">Cost / kg</th>
                  <th className="py-3.5 px-4">FEFO Expiry</th>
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
                      className="border-b transition-colors hover:bg-black/10"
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
                            <p className="font-mono text-[11px]" style={{ color: 'var(--vb-gold)' }}>
                              {batch.batchCode} · {batch.sourceType.toUpperCase()}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4">{room?.name}</td>
                      <td className="py-3 px-4">
                        <StatusPill label={batch.qualityGrade} tone="gold" />
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums font-semibold">
                        {formatKg(batch.remainingKg)}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums" style={{ color: 'var(--vb-warning)' }}>
                        {formatKg(batch.reservedKg)}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums font-bold" style={{ color: 'var(--vb-success)' }}>
                        {formatKg(freeKg)}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums">
                        {formatKes(batch.unitCostPerKg)}
                      </td>
                      <td className="py-3 px-4">
                        <StatusPill
                          label={
                            expDays <= 2
                              ? `${expDays}d Urgent`
                              : `${expDays}d (${batch.expiryDate})`
                          }
                          tone={expDays <= 2 ? 'danger' : expDays <= 5 ? 'warning' : 'success'}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Wastage & Adjustments Ledger */}
      <section className="vb-card rounded-2xl p-5">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Flame className="w-4 h-4" style={{ color: 'var(--vb-warning)' }} />
            <h3 className="font-display text-lg font-semibold">
              Wastage &amp; Cold-Room Adjustments Log
            </h3>
          </div>
          <span className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
            Threshold: &gt; 15 kg routes to Ops Manager
          </span>
        </div>
        <div className="space-y-2">
          {wastageAdjustments.map((w) => {
            const prod = getProduct(w.productId);
            return (
              <div
                key={w.id}
                className="p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-xs"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                }}
              >
                <div>
                  <p className="font-semibold">
                    {w.code} · {prod?.name} ({formatKg(w.quantityKg)})
                  </p>
                  <p style={{ color: 'var(--vb-text-muted)' }}>
                    {w.reason} · By {w.reportedBy} ({formatNairobiTime(w.createdAt)})
                  </p>
                </div>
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
    </div>
  );
}

