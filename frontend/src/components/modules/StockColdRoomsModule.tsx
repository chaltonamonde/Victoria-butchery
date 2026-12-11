import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileText,
  Flame,
  Plus,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Snowflake,
  Thermometer,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useVictoriaStore } from '../../store/storeContext';
import type {
  ColdRoom,
  ColdRoomReading,
  Product,
  ProductCategory,
  StockBatch,
} from '../../types/domain';
import {
  CATEGORY_LABELS,
  daysUntil,
  exportRowsToCsv,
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
    coldRoomReadings,
    products,
    stockBatches,
    wastageAdjustments,
    getProduct,
    getColdRoom,
    getTotalStockKg,
    getAvailableStockKg,
    recordWastage,
    updateColdRoomTelemetry,
    acknowledgeColdRoomReading,
    reconcileStockBatch,
    openDocument,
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

  const [triageTarget, setTriageTarget] = useState<ColdRoomReading | null>(null);
  const [triageNote, setTriageNote] = useState('');
  const [triageError, setTriageError] = useState<string | null>(null);
  const [triageBusy, setTriageBusy] = useState(false);
  const [wastageBusy, setWastageBusy] = useState(false);
  const [telemetryBusy, setTelemetryBusy] = useState(false);
  const [reconcileBusy, setReconcileBusy] = useState(false);

  const openExcursions = useMemo(
    () => coldRoomReadings.filter((r) => r.isExcursion && !r.acknowledgedAt),
    [coldRoomReadings]
  );

  const handleExportHaccpCsv = () => {
    exportRowsToCsv(
      'victoria-butchery-haccp-cold-chain.csv',
      [
        'Recorded At',
        'Cold Room',
        'Temp (C)',
        'Target (C)',
        'Deviation (C)',
        'Humidity (%)',
        'Status',
        'Recorded By',
        'Acknowledged By',
        'Triage Note',
      ],
      coldRoomReadings.map((r) => {
        const room = getColdRoom(r.coldRoomId);
        const delta = Number((r.tempC - r.targetTempC).toFixed(1));
        return [
          formatNairobiTime(r.recordedAt),
          room?.name ?? r.coldRoomId,
          r.tempC,
          r.targetTempC,
          delta > 0 ? `+${delta}` : String(delta),
          r.humidityPct,
          r.isExcursion ? 'EXCURSION' : 'SAFE_BAND',
          r.recordedBy,
          r.acknowledgedBy ?? '',
          r.triageNote ?? '',
        ];
      })
    );
  };

  const handleTriageSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!triageTarget || triageBusy) return;
    setTriageError(null);
    setTriageBusy(true);
    try {
      const res = await acknowledgeColdRoomReading({
        readingId: triageTarget.id,
        triageNote,
      });
      if (!res.ok) {
        setTriageError(res.message);
        return;
      }
      setTriageTarget(null);
      setTriageNote('');
    } finally {
      setTriageBusy(false);
    }
  };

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

  const handleWastageSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (wastageBusy) return;
    setFormError(null);
    setWastageBusy(true);
    try {
      const res = await recordWastage({ batchId: effectiveBatchId, quantityKg, reason });
      if (!res.ok) {
        setFormError(res.message);
        return;
      }
      setWastageOpen(false);
      setReason('');
      setQuantityKg(6);
    } finally {
      setWastageBusy(false);
    }
  };

  const openTelemetryModal = (room: ColdRoom) => {
    setTelemetryError(null);
    setTempCurrentC(room.currentTempC);
    setTempTargetC(room.targetTempC);
    setHumidityPct(room.humidityPct);
    setTelemetryRoom(room);
  };

  const handleTelemetrySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!telemetryRoom || telemetryBusy) return;
    setTelemetryError(null);
    if (tempCurrentC < -25 || tempCurrentC > 15 || tempTargetC < -25 || tempTargetC > 15) {
      setTelemetryError('Temperatures must be between -25°C and +15°C.');
      return;
    }
    if (humidityPct < 30 || humidityPct > 100) {
      setTelemetryError('Relative humidity must be between 30% and 100%.');
      return;
    }
    setTelemetryBusy(true);
    try {
      const res = await updateColdRoomTelemetry({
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
    } finally {
      setTelemetryBusy(false);
    }
  };

  const openReconcileModal = (batch: StockBatch) => {
    setReconcileError(null);
    setDestRoomId(batch.coldRoomId);
    setCountedKg(batch.remainingKg);
    setReconcileReason('');
    setReconcileBatch(batch);
  };

  const handleReconcileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reconcileBatch || reconcileBusy) return;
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
        'Negative write-down > 15 kg requires Finance/Admin sign-off or use Record Wastage.'
      );
      return;
    }
    setReconcileBusy(true);
    try {
      const res = await reconcileStockBatch({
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
    } finally {
      setReconcileBusy(false);
    }
  };

  return (
    <div className="vb-stock-screen space-y-6">
      {/* HACCP Excursion Triage Strip */}
      {(openExcursions.length > 0 || coldRooms.some((c) => c.status === 'attention')) && (
        <section
          className="rounded-[20px] p-4 border flex flex-wrap items-center justify-between gap-3"
          style={{
            backgroundColor: 'var(--vb-danger-soft)',
            borderColor: 'var(--vb-danger)',
            color: 'var(--vb-danger)',
          }}
        >
          <div className="flex items-start gap-2.5 text-xs">
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">
                ▲ Fridge Temperature Alert:{' '}
                {openExcursions.length > 0
                  ? `${openExcursions.length} reading(s) outside safe range (±2.5°C)`
                  : 'Dispatch fridge temperature needs attention'}
              </p>
              <p className="opacity-90 mt-0.5">
                {openExcursions.length > 0
                  ? `${getColdRoom(openExcursions[0].coldRoomId)?.name ?? 'Fridge'} reached ${
                      openExcursions[0].tempC
                    }°C (target ${openExcursions[0].targetTempC}°C). Check door seals and mark checked below.`
                  : 'Watch this fridge temperature closely while loading trucks.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {openExcursions.length > 0 && roleMeta.canEditStockAndOrders && (
              <button
                type="button"
                onClick={() => {
                  setTriageError(null);
                  setTriageNote('');
                  setTriageTarget(openExcursions[0]);
                }}
                className="px-3.5 py-1.5 rounded-full text-xs font-bold cursor-pointer bg-white border"
                style={{ borderColor: 'var(--vb-danger)', color: 'var(--vb-danger)' }}
              >
                Mark Checked
              </button>
            )}
            <button
              type="button"
              onClick={() => openDocument({ kind: 'haccp_cold_chain' })}
              className="px-3 py-1.5 text-xs vb-btn-secondary inline-flex items-center gap-1 cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              Temp Report PDF
            </button>
          </div>
        </section>
      )}

      {/* Cold Rooms Telemetry Grid */}
      <section className="vb-stock-rooms-grid grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {coldRooms.map((cr) => {
          const usedKg = stockBatches
            .filter((b) => b.coldRoomId === cr.id)
            .reduce((s, b) => s + b.remainingKg, 0);
          const pct = Math.min(100, Math.round((usedKg / cr.capacityKg) * 100));
          const isOptimal = cr.status === 'optimal';
          const isSelected = coldRoomFilter === cr.id;
          const roomReadings = coldRoomReadings.filter((r) => r.coldRoomId === cr.id);
          const hasOpenExcursion = roomReadings.some((r) => r.isExcursion && !r.acknowledgedAt);

          return (
            <div
              key={cr.id}
              className="vb-card vb-card-interactive rounded-[20px] p-4 border flex flex-col justify-between"
              style={{
                borderColor: isSelected
                  ? 'var(--vb-accent-strong)'
                  : hasOpenExcursion
                    ? 'var(--vb-danger)'
                    : isOptimal
                      ? 'var(--vb-line)'
                      : 'var(--vb-warning)',
              }}
            >
              <button
                type="button"
                onClick={() => setColdRoomFilter(isSelected ? 'all' : cr.id)}
                className="text-left w-full cursor-pointer"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-xs font-bold leading-snug">{cr.name}</span>
                  <Thermometer
                    className="w-4 h-4 shrink-0"
                    strokeWidth={1.65}
                    style={{
                      color: hasOpenExcursion
                        ? 'var(--vb-danger)'
                        : isOptimal
                          ? 'var(--vb-success)'
                          : 'var(--vb-warning)',
                    }}
                  />
                </div>
                <p
                  className="text-2xl font-bold mt-2 tabular-nums tracking-tight"
                  style={{
                    color: hasOpenExcursion
                      ? 'var(--vb-danger)'
                      : isOptimal
                        ? 'var(--vb-success)'
                        : 'var(--vb-warning)',
                  }}
                >
                  {cr.currentTempC > 0 ? `+${cr.currentTempC}` : cr.currentTempC}°C
                  {(!isOptimal || hasOpenExcursion) && (
                    <span className="ml-1 text-sm align-middle" title="Attention / Excursion">
                      ▲
                    </span>
                  )}
                </p>
                <ColdRoomSparkline
                  targetTempC={cr.targetTempC}
                  currentTempC={cr.currentTempC}
                  isOptimal={isOptimal && !hasOpenExcursion}
                  readings={roomReadings}
                />
                <div className="flex justify-between text-[11px] font-medium mt-1" style={{ color: 'var(--vb-text-muted)' }}>
                  <span>{formatKg(usedKg, 0)}</span>
                  <span>{pct}% full · {cr.humidityPct}% RH</span>
                </div>
              </button>

              <div
                className="flex flex-wrap items-center justify-between text-[11px] mt-2.5 pt-2.5 border-t gap-2"
                style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text-soft)' }}
              >
                <span>
                  Target {cr.targetTempC > 0 ? `+${cr.targetTempC}` : cr.targetTempC}°C
                </span>
                {roleMeta.canEditStockAndOrders && (
                  <button
                    type="button"
                    onClick={() => openTelemetryModal(cr)}
                    className="px-2.5 py-1 rounded-full vb-btn-secondary text-[11px] inline-flex items-center gap-1 cursor-pointer"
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
          className="rounded-2xl p-4 border flex flex-wrap items-center justify-between gap-3"
          style={{
            backgroundColor: 'var(--vb-warning-soft)',
            borderColor: 'rgba(154, 91, 0, 0.28)',
            color: 'var(--vb-warning)',
          }}
        >
          <div className="flex items-center gap-2.5 text-xs font-medium">
            <AlertTriangle className="w-4 h-4 shrink-0" />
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
              className="vb-card rounded-[20px] overflow-hidden text-left relative h-36 cursor-pointer border group"
              style={{
                borderColor: active ? 'var(--vb-accent-strong)' : 'var(--vb-line)',
                boxShadow: active ? '0 0 0 2px var(--vb-accent-soft)' : undefined,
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
                    'linear-gradient(120deg, rgba(28,27,38,0.88) 15%, rgba(46,44,68,0.54) 70%, rgba(28,27,38,0.78) 100%)',
                }}
              />
              <div className="relative z-10 h-full p-4 flex flex-col justify-between text-white">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#d2cbf7]">
                    <MeatCategoryIcon category={cat} className="w-4 h-4" />
                    {CATEGORY_LABELS[cat]}
                  </span>
                  <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-black/45 border border-white/25 text-white">
                    {catProducts.length} SKUs
                  </span>
                </div>
                <div>
                  <p className="text-2xl font-bold tabular-nums tracking-tight">
                    {formatKg(catTotalKg, 0)}
                  </p>
                  <p className="text-[11px] text-white/85">
                    {active ? 'Showing filtered batches (click to clear)' : 'Click to filter cold-room batches'}
                  </p>
                </div>
              </div>
            </button>
          );
        })}
      </section>

      {/* Toolbar & Actions */}
      <div className="vb-card rounded-[20px] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-lg">
          <Search
            className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2"
            style={{ color: 'var(--vb-text-soft)' }}
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search batch code (NKR-B2612-01) or cut..."
            className="w-full pl-10 pr-4 py-2.5 text-sm vb-input"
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
              className="px-4 py-2.5 text-xs vb-btn-secondary inline-flex items-center gap-1.5 cursor-pointer"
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
            className="px-4 py-2.5 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer"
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
        <section className="vb-card rounded-[20px] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr
                  className="border-b uppercase tracking-wider text-[10px]"
                  style={{
                    borderColor: 'var(--vb-line)',
                    color: 'var(--vb-text-soft)',
                  }}
                >
                  <th className="py-3.5 px-4">Batch &amp; Cut</th>
                  <th className="py-3.5 px-4">Cold Room</th>
                  <th className="py-3.5 px-4">Grade</th>
                  <th className="py-3.5 px-4 text-right">Remaining</th>
                  <th className="py-3.5 px-4 text-right">Reserved</th>
                  <th className="py-3.5 px-4 text-right">Free Stock</th>
                  {roleMeta.canViewCompanyProfit && (
                    <th className="py-3.5 px-4 text-right">Cost / kg</th>
                  )}
                  <th className="py-3.5 px-4">Expiry Date</th>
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
                      className="border-b transition-colors hover:bg-[var(--vb-panel-hover)]"
                      style={{ borderColor: 'var(--vb-line)' }}
                    >
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          {prod && (
                            <img
                              src={prod.imageUrl}
                              alt={prod.name}
                              className="w-9 h-9 rounded-xl object-cover border shrink-0"
                              style={{ borderColor: 'var(--vb-line-strong)' }}
                            />
                          )}
                          <div>
                            <p className="font-semibold">{prod?.name}</p>
                            <p className="font-mono text-[11px]" style={{ color: 'var(--vb-accent-strong)' }}>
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
                      <td className="py-3 px-4 text-right tabular-nums font-medium" style={{ color: 'var(--vb-warning)' }}>
                        {formatKg(batch.reservedKg)}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums font-bold" style={{ color: 'var(--vb-success)' }}>
                        {formatKg(freeKg)}
                      </td>
                      {roleMeta.canViewCompanyProfit && (
                        <td className="py-3 px-4 text-right tabular-nums">
                          {formatKes(batch.unitCostPerKg)}
                        </td>
                      )}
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
                      {roleMeta.canEditStockAndOrders && (
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => openReconcileModal(batch)}
                            className="px-3 py-1.5 rounded-full vb-btn-secondary text-[11px] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <SlidersHorizontal className="w-3 h-3" />
                            Update Count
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

      {/* HACCP Cold-Chain Compliance Log */}
      <section className="vb-card rounded-[20px] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Thermometer className="w-4 h-4" style={{ color: 'var(--vb-accent-strong)' }} />
              <h3 className="text-[15px] font-bold tracking-tight">
                Fridge Temperature Checks (±2.5°C Safe Range)
              </h3>
            </div>
            <p className="text-xs mt-0.5" style={{ color: 'var(--vb-text-muted)' }}>
              Each fridge should stay inside the ±2.5°C green band. Any alert needs Ops or Admin sign-off.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportHaccpCsv}
              className="px-3.5 py-1.5 text-xs vb-btn-secondary inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Download Temp CSV
            </button>
            <button
              type="button"
              onClick={() => openDocument({ kind: 'haccp_cold_chain' })}
              className="px-3.5 py-1.5 text-xs vb-btn-secondary inline-flex items-center gap-1.5 cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              Print Temp Report
            </button>
          </div>
        </div>

        <div className="space-y-2">
          {coldRoomReadings.slice(0, 8).map((r) => {
            const room = getColdRoom(r.coldRoomId);
            const delta = Number((r.tempC - r.targetTempC).toFixed(1));
            return (
              <div
                key={r.id}
                className="vb-card-solid p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold">{room?.name ?? r.coldRoomId}</span>
                    <StatusPill
                      label={r.isExcursion ? `▲ TEMP ALERT (${delta > 0 ? `+${delta}` : delta}°C)` : `● SAFE TEMP`}
                      tone={r.isExcursion ? (r.acknowledgedAt ? 'warning' : 'danger') : 'success'}
                    />
                    <span className="font-mono font-bold tabular-nums">
                      {r.tempC > 0 ? `+${r.tempC}` : r.tempC}°C
                    </span>
                    <span style={{ color: 'var(--vb-text-soft)' }}>
                      (Target {r.targetTempC > 0 ? `+${r.targetTempC}` : r.targetTempC}°C · {r.humidityPct}% RH)
                    </span>
                  </div>
                  <p className="mt-1" style={{ color: 'var(--vb-text-muted)' }}>
                    Logged by {r.recordedBy} · {formatNairobiTime(r.recordedAt)}
                    {r.triageNote ? ` · Action: "${r.triageNote}" (${r.acknowledgedBy})` : ''}
                  </p>
                </div>

                {r.isExcursion && !r.acknowledgedAt && roleMeta.canEditStockAndOrders ? (
                  <button
                    type="button"
                    onClick={() => {
                      setTriageError(null);
                      setTriageNote('');
                      setTriageTarget(r);
                    }}
                    className="px-3 py-1.5 rounded-full vb-btn-secondary text-[11px] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Mark Checked
                  </button>
                ) : r.acknowledgedAt ? (
                  <StatusPill label={`Checked · ${r.acknowledgedBy}`} tone="neutral" />
                ) : null}
              </div>
            );
          })}
        </div>
      </section>

      {/* Wastage & Adjustments Ledger */}
      <section className="vb-card rounded-[20px] p-5">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Flame className="w-4 h-4" style={{ color: 'var(--vb-warning)' }} />
            <h3 className="text-[15px] font-bold tracking-tight">
              Wastage &amp; Cold-Room Adjustments Log
            </h3>
          </div>
          <span className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
            Threshold: &gt; 15 kg routes to Finance/Admin
          </span>
        </div>
        <div className="space-y-2">
          {wastageAdjustments.map((w) => {
            const prod = getProduct(w.productId);
            return (
              <div
                key={w.id}
                className="vb-card-solid p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs"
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
                        ? 'Pending Finance (>15 kg)'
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
        subtitle="Adjustments over 15 kg automatically require Finance/Admin sign-off before deduction."
      >
        <form onSubmit={handleWastageSubmit} className="space-y-4">
          {formError && (
            <div
              className="p-3 rounded-xl border text-xs"
              style={{
                backgroundColor: 'var(--vb-danger-soft)',
                borderColor: 'var(--vb-danger)',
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
              className="w-full vb-input text-sm"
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
              className="w-full vb-input text-sm tabular-nums"
            />
            <p
              className="text-xs mt-1.5 font-medium"
              style={{
                color: quantityKg > 15 ? 'var(--vb-warning)' : 'var(--vb-success)',
              }}
            >
              {quantityKg > 15
                ? roleMeta.canApproveWastageOver15kg
                  ? 'Over 15 kg: Applied directly under Finance / Admin authority.'
                  : 'Over 15 kg: Will be held for Finance/Admin dual-control approval.'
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
              className="w-full vb-input text-sm"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setWastageOpen(false)}
              className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={wastageBusy}
              className="px-5 py-2 text-xs vb-btn-primary cursor-pointer disabled:opacity-50"
            >
              {wastageBusy ? 'Logging...' : 'Log Adjustment'}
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
                borderColor: 'var(--vb-danger)',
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
                className="w-full vb-input text-sm tabular-nums"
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
                className="w-full vb-input text-sm tabular-nums"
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
                className="w-full vb-input text-sm tabular-nums"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setTelemetryRoom(null)}
              className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={telemetryBusy}
              className="px-5 py-2 text-xs vb-btn-primary cursor-pointer disabled:opacity-50"
            >
              {telemetryBusy ? 'Saving...' : 'Save Sensor Reading'}
            </button>
          </div>
        </form>
      </ModalShell>

      {/* Physical Stock Take / Batch Transfer Modal */}
      <ModalShell
        open={Boolean(reconcileBatch)}
        onClose={() => setReconcileBatch(null)}
        title={`Count & Move Stock · ${reconcileBatch?.batchCode ?? ''}`}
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
                borderColor: 'var(--vb-danger)',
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
              className="w-full vb-input text-sm"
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
              className="w-full vb-input text-sm tabular-nums"
            />
            {reconcileBatch && !roleMeta.canEditFinance && countedKg > reconcileBatch.remainingKg + 0.001 && (
              <p className="text-xs mt-1.5 font-medium" style={{ color: 'var(--vb-warning)' }}>
                Upward gain (+{formatKg(countedKg - reconcileBatch.remainingKg)}): Will be queued for Finance/Admin dual-control approval.
              </p>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">Count / Transfer Reason</label>
            <input
              type="text"
              required
              value={reconcileReason}
              onChange={(e) => setReconcileReason(e.target.value)}
              placeholder="e.g. Evening physical stock count & transfer to dispatch chiller"
              className="w-full vb-input text-sm"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setReconcileBatch(null)}
              className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={reconcileBusy}
              className="px-5 py-2 text-xs vb-btn-primary cursor-pointer disabled:opacity-50"
            >
              {reconcileBusy ? 'Saving...' : 'Confirm Stock Take'}
            </button>
          </div>
        </form>
      </ModalShell>

      {/* Acknowledge Cold-Chain Excursion Modal */}
      <ModalShell
        open={Boolean(triageTarget)}
        onClose={() => setTriageTarget(null)}
        title={`Check Fridge Temp Alert · ${triageTarget ? (getColdRoom(triageTarget.coldRoomId)?.name ?? '') : ''}`}
        subtitle="Write down what you fixed so other staff know the fridge was checked."
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleTriageSubmit} className="space-y-4">
          {triageError && (
            <div
              className="p-3 rounded-xl border text-xs"
              style={{
                backgroundColor: 'var(--vb-danger-soft)',
                borderColor: 'var(--vb-danger)',
                color: 'var(--vb-danger)',
              }}
            >
              {triageError}
            </div>
          )}

          {triageTarget && (
            <div className="vb-card-solid p-3 text-xs space-y-1">
              <p>
                Peak Reading: <strong style={{ color: 'var(--vb-danger)' }}>{triageTarget.tempC}°C</strong>{' '}
                (Target {triageTarget.targetTempC}°C)
              </p>
              <p style={{ color: 'var(--vb-text-muted)' }}>
                Logged {formatNairobiTime(triageTarget.recordedAt)} by {triageTarget.recordedBy}
              </p>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold mb-1">What Was Fixed?</label>
            <input
              type="text"
              required
              value={triageNote}
              onChange={(e) => setTriageNote(e.target.value)}
              placeholder="e.g. Closed loading bay curtain, verified compressor defrost cycle"
              className="w-full vb-input text-sm"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setTriageTarget(null)}
              className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
            >
              Cancel
            </button>
            <button type="submit" disabled={triageBusy} className="px-5 py-2 text-xs vb-btn-primary cursor-pointer disabled:opacity-50">
              {triageBusy ? 'Saving...' : 'Save Check'}
            </button>
          </div>
        </form>
      </ModalShell>
    </div>
  );
}

