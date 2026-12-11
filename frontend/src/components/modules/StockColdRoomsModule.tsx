import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  ClipboardList,
  Download,
  FileText,
  Flame,
  PackageCheck,
  Plus,
  Printer,
  Search,
  Send,
  ShieldAlert,
  SlidersHorizontal,
  Snowflake,
  Thermometer,
  Trash2,
  Truck,
  XCircle,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useVictoriaStore } from '../../store/storeContext';
import type {
  ColdRoom,
  ColdRoomReading,
  Product,
  ProductCategory,
  PurchaseOrder,
  StockBatch,
  StockRequisition,
  StoreMovement,
} from '../../types/domain';
import {
  CATEGORY_LABELS,
  DOC_STATUS_META,
  MOVEMENT_TYPE_LABELS,
  PO_STATUS_META,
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
    role,
    roleMeta,
    branches,
    coldRooms,
    coldRoomReadings,
    products,
    stockBatches,
    purchaseOrders,
    stockRequisitions,
    storeMovements,
    wastageAdjustments,
    getProduct,
    getBranch,
    getColdRoom,
    getSupplier,
    getTotalStockKg,
    getAvailableStockKg,
    recordWastage,
    recordGoodsReceived,
    updateColdRoomTelemetry,
    acknowledgeColdRoomReading,
    reconcileStockBatch,
    createRequisition,
    submitRequisition,
    decideRequisition,
    issueToProduction,
    receiveStoreMovement,
    rejectStoreMovement,
    openDocument,
  } = useVictoriaStore();

  const canManageStore = roleMeta.canManageStore ?? roleMeta.canEditStockAndOrders;
  const canReceiveSupplier = roleMeta.canReceiveSupplierStock ?? roleMeta.canEditStockAndOrders;
  const canReviewRequisition = Boolean(roleMeta.canEditPurchases || role === 'admin' || role === 'ops');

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

  // Store Supplier GRN intake vs approved LPO
  const [grnPo, setGrnPo] = useState<PurchaseOrder | null>(null);
  const [grnPoItemId, setGrnPoItemId] = useState('');
  const [grnColdRoomId, setGrnColdRoomId] = useState('');
  const [grnWeightKg, setGrnWeightKg] = useState(250);
  const [grnTempC, setGrnTempC] = useState(1.6);
  const [grnQualityGrade, setGrnQualityGrade] = useState<'Prime A' | 'Choice B' | 'Standard'>('Prime A');
  const [grnQualityPassed, setGrnQualityPassed] = useState(true);
  const [grnExpiryDate, setGrnExpiryDate] = useState('2026-12-22');
  const [grnError, setGrnError] = useState<string | null>(null);
  const [grnBusy, setGrnBusy] = useState(false);

  // Issue supplies from Store to Production
  const [issueModalOpen, setIssueModalOpen] = useState(false);
  const [issueBatchId, setIssueBatchId] = useState('');
  const [issueQtyKg, setIssueQtyKg] = useState(40);
  const [issueNotes, setIssueNotes] = useState('');
  const [issueError, setIssueError] = useState<string | null>(null);
  const [issueBusy, setIssueBusy] = useState(false);

  // Store Requisition creation
  const [reqModalOpen, setReqModalOpen] = useState(false);
  const [reqTitle, setReqTitle] = useState('');
  const [reqBranchId, setReqBranchId] = useState('');
  const [reqNotes, setReqNotes] = useState('');
  const [reqItems, setReqItems] = useState<{ productId: string; requestedKg: number; purpose: string }[]>([
    { productId: '', requestedKg: 100, purpose: '' },
  ]);
  const [reqError, setReqError] = useState<string | null>(null);
  const [reqBusy, setReqBusy] = useState(false);

  // Reject reason modal (Production return or Requisition)
  const [rejectTarget, setRejectTarget] = useState<
    | { kind: 'movement'; movement: StoreMovement }
    | { kind: 'requisition'; requisition: StockRequisition }
    | null
  >(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectError, setRejectError] = useState<string | null>(null);
  const [rejectBusy, setRejectBusy] = useState(false);

  // Store check-in cold room override per pending return
  const [returnColdRoomByMovId, setReturnColdRoomByMovId] = useState<Record<string, string>>({});
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);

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
    () =>
      stockBatches.filter(
        (b) => b.locationStage !== 'PRODUCTION' && b.remainingKg - b.reservedKg > 0
      ),
    [stockBatches]
  );
  const effectiveBatchId = resolveOptionId(batchId, freeBatches);
  const effectiveIssueBatchId = resolveOptionId(issueBatchId, freeBatches);
  const effectiveGrnColdRoomId = resolveOptionId(grnColdRoomId, coldRooms);
  const effectiveReqBranchId = resolveOptionId(reqBranchId, branches);

  const openDeliveriesFromSuppliers = useMemo(
    () => purchaseOrders.filter((po) => po.status === 'approved' || po.status === 'partially_received'),
    [purchaseOrders]
  );

  const pendingReturnsFromProduction = useMemo(
    () =>
      storeMovements.filter(
        (m) => m.movementType === 'PRODUCTION_TO_STORE' && m.status === 'pending'
      ),
    [storeMovements]
  );

  const lowStockProducts = useMemo(
    () => products.filter((p) => getAvailableStockKg(p.id) < p.reorderLevelKg),
    [getAvailableStockKg, products]
  );

  const filteredBatches = useMemo(() => {
    return stockBatches.filter((batch) => {
      if (batch.locationStage === 'PRODUCTION') return false;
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

  const openIssueModal = (presetBatch?: StockBatch) => {
    const target = presetBatch ?? freeBatches[0];
    if (target) {
      const freeKg = Math.max(0.5, Number((target.remainingKg - target.reservedKg).toFixed(2)));
      setIssueBatchId(target.id);
      setIssueQtyKg(Math.min(40, freeKg));
    }
    setIssueNotes('');
    setIssueError(null);
    setIssueModalOpen(true);
  };

  const handleGrnSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!grnPo || grnBusy) return;
    setGrnError(null);
    if (!effectiveGrnColdRoomId) {
      setGrnError('Select the destination Store cold room.');
      return;
    }
    if (grnWeightKg <= 0) {
      setGrnError('Received weight must exceed 0 kg.');
      return;
    }
    setGrnBusy(true);
    try {
      const res = await recordGoodsReceived({
        poId: grnPo.id,
        poItemId: grnPoItemId || grnPo.items[0]?.id,
        coldRoomId: effectiveGrnColdRoomId,
        receivedWeightKg: grnWeightKg,
        tempAtIntakeC: grnTempC,
        qualityGrade: grnQualityGrade,
        qualityPassed: grnQualityPassed,
        expiryDate: grnExpiryDate,
      });
      if (!res.ok) {
        setGrnError(res.message);
        return;
      }
      setGrnPo(null);
    } finally {
      setGrnBusy(false);
    }
  };

  const handleIssueSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (issueBusy) return;
    setIssueError(null);
    if (!effectiveIssueBatchId) {
      setIssueError('Select an available Store cold-room batch.');
      return;
    }
    setIssueBusy(true);
    try {
      const res = await issueToProduction({
        batchId: effectiveIssueBatchId,
        quantityKg: issueQtyKg,
        notes: issueNotes,
      });
      if (!res.ok) {
        setIssueError(res.message);
        return;
      }
      setIssueModalOpen(false);
    } finally {
      setIssueBusy(false);
    }
  };

  const handleCreateRequisition = async (submitNow: boolean) => {
    if (reqBusy) return;
    setReqError(null);
    if (reqTitle.trim().length < 3) {
      setReqError('Enter a clear requisition title (min 3 characters).');
      return;
    }
    const cleanItems = reqItems
      .map((line) => ({
        productId: line.productId || products[0]?.id || '',
        requestedKg: Number(line.requestedKg),
        purpose: line.purpose.trim() || undefined,
      }))
      .filter((l) => l.productId && l.requestedKg > 0);
    if (cleanItems.length === 0) {
      setReqError('Add at least one meat cut with requested weight > 0 kg.');
      return;
    }
    setReqBusy(true);
    try {
      const res = await createRequisition({
        title: reqTitle.trim(),
        targetBranchId: effectiveReqBranchId,
        notes: reqNotes.trim() || undefined,
        submitNow,
        items: cleanItems,
      });
      if (!res.ok) {
        setReqError(res.message);
        return;
      }
      setReqModalOpen(false);
      setReqTitle('');
      setReqNotes('');
      setReqItems([{ productId: products[0]?.id ?? '', requestedKg: 100, purpose: '' }]);
    } finally {
      setReqBusy(false);
    }
  };

  const handleRejectConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget || rejectBusy) return;
    setRejectError(null);
    if (rejectReason.trim().length < 3) {
      setRejectError('Enter a clear rejection reason (at least 3 characters).');
      return;
    }
    setRejectBusy(true);
    try {
      const res =
        rejectTarget.kind === 'movement'
          ? await rejectStoreMovement(rejectTarget.movement.id, rejectReason.trim())
          : await decideRequisition(rejectTarget.requisition.id, 'REJECTED', rejectReason.trim());
      if (!res.ok) {
        setRejectError(res.message);
        return;
      }
      setRejectTarget(null);
      setRejectReason('');
    } finally {
      setRejectBusy(false);
    }
  };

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
          {!canManageStore && !roleMeta.canEditPurchases && (
            <StatusPill label="Read-Only Inspection Mode" tone="info" />
          )}
          <button
            type="button"
            onClick={() => openDocument({ kind: 'stock_sheet' })}
            className="px-3.5 py-2.5 text-xs vb-btn-secondary inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            Print Stock Sheet
          </button>
          {canManageStore && (
            <>
              <button
                type="button"
                onClick={() => openIssueModal()}
                disabled={freeBatches.length === 0}
                className="px-3.5 py-2.5 text-xs vb-btn-secondary inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
              >
                <ArrowRightLeft className="w-3.5 h-3.5" />
                Issue to Production
              </button>
              <button
                type="button"
                onClick={() => {
                  setReqError(null);
                  setReqTitle('');
                  setReqNotes('');
                  setReqItems([{ productId: products[0]?.id ?? '', requestedKg: 100, purpose: '' }]);
                  setReqModalOpen(true);
                }}
                className="px-3.5 py-2.5 text-xs vb-btn-secondary inline-flex items-center gap-1.5 cursor-pointer"
              >
                <ClipboardList className="w-3.5 h-3.5" />
                New Requisition
              </button>
            </>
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
            disabled={!canManageStore}
            onClick={() => {
              setFormError(null);
              setWastageOpen(true);
            }}
            className="px-4 py-2.5 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
          >
            <Plus className="w-4 h-4" />
            Record Wastage / Shrinkage
          </button>
        </div>
      </div>

      {/* Store Workflow Queues: Approved LPOs awaiting Delivery & Production Returns */}
      {(openDeliveriesFromSuppliers.length > 0 || pendingReturnsFromProduction.length > 0) && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {/* Incoming Supplier LPO Deliveries */}
          <section className="vb-card rounded-[20px] p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Truck className="w-4 h-4" style={{ color: 'var(--vb-accent-strong)' }} />
                <h3 className="text-[15px] font-bold tracking-tight">
                  Approved LPOs Awaiting Supplier Delivery
                </h3>
              </div>
              <StatusPill
                label={`${openDeliveriesFromSuppliers.length} open`}
                tone={openDeliveriesFromSuppliers.length > 0 ? 'warning' : 'success'}
              />
            </div>
            {openDeliveriesFromSuppliers.length === 0 ? (
              <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                No approved supplier LPOs waiting at the Store receiving bay.
              </p>
            ) : (
              <div className="space-y-2.5">
                {openDeliveriesFromSuppliers.map((po) => {
                  const sup = getSupplier(po.supplierId);
                  const destBranch = getBranch(po.destinationBranchId);
                  const poMeta = PO_STATUS_META[po.status];
                  const orderedKg = po.items.reduce((s, i) => s + i.orderedKg, 0);
                  const receivedKg = po.items.reduce((s, i) => s + (i.receivedKg ?? 0), 0);

                  return (
                    <div
                      key={po.id}
                      className="vb-card-solid p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-bold">{po.poNumber}</span>
                          <StatusPill label={poMeta.label} tone={poMeta.tone} />
                        </div>
                        <p className="font-semibold truncate">
                          {sup?.name ?? 'Supplier'} → {destBranch?.name ?? 'Nakuru HQ'}
                        </p>
                        <p style={{ color: 'var(--vb-text-muted)' }}>
                          Ordered {formatKg(orderedKg)} · Received {formatKg(receivedKg)} · Expected{' '}
                          {po.expectedDate}
                        </p>
                      </div>
                      {canReceiveSupplier && (
                        <button
                          type="button"
                          onClick={() => {
                            const nextItem =
                              po.items.find((i) => (i.receivedKg ?? 0) < i.orderedKg) ?? po.items[0];
                            const remKg = nextItem
                              ? Math.max(
                                  1,
                                  Number((nextItem.orderedKg - (nextItem.receivedKg ?? 0)).toFixed(2))
                                )
                              : 200;
                            setGrnPoItemId(nextItem?.id ?? '');
                            setGrnWeightKg(remKg);
                            setGrnColdRoomId(coldRooms[0]?.id ?? '');
                            setGrnError(null);
                            setGrnPo(po);
                          }}
                          className="px-3.5 py-2 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <PackageCheck className="w-3.5 h-3.5" />
                          Receive vs LPO
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Pending Returns from Production for Storage */}
          <section className="vb-card rounded-[20px] p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ArrowRightLeft className="w-4 h-4" style={{ color: 'var(--vb-gold)' }} />
                <h3 className="text-[15px] font-bold tracking-tight">
                  Returns From Production (Store Check-In)
                </h3>
              </div>
              <StatusPill
                label={`${pendingReturnsFromProduction.length} waiting`}
                tone={pendingReturnsFromProduction.length > 0 ? 'warning' : 'success'}
              />
            </div>
            {pendingReturnsFromProduction.length === 0 ? (
              <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                No packed cuts or finished goods currently awaiting cold-room storage from Production.
              </p>
            ) : (
              <div className="space-y-2.5">
                {pendingReturnsFromProduction.map((mov) => {
                  const prod = getProduct(mov.productId);
                  const chosenRoomId =
                    returnColdRoomByMovId[mov.id] ?? mov.toColdRoomId ?? coldRooms[0]?.id ?? '';
                  return (
                    <div
                      key={mov.id}
                      className="vb-card-solid p-3.5 space-y-2.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-mono font-bold">{mov.movementCode}</span> ·{' '}
                          <strong>{prod?.name}</strong> ({formatKg(mov.quantityKg)})
                          <p style={{ color: 'var(--vb-text-muted)' }}>
                            Sent by {mov.createdByName} · {mov.notes || 'Ready for cold storage'}
                          </p>
                        </div>
                        <StatusPill label="Pending Check-In" tone="warning" />
                      </div>
                      {canManageStore && (
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            value={chosenRoomId}
                            onChange={(e) =>
                              setReturnColdRoomByMovId((prev) => ({
                                ...prev,
                                [mov.id]: e.target.value,
                              }))
                            }
                            className="px-2.5 py-1.5 rounded-xl border text-xs flex-1 min-w-[170px]"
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
                          <button
                            type="button"
                            disabled={actionBusyId === mov.id}
                            onClick={async () => {
                              setActionBusyId(mov.id);
                              try {
                                await receiveStoreMovement(mov.id, chosenRoomId);
                              } finally {
                                setActionBusyId(null);
                              }
                            }}
                            className="px-3 py-1.5 text-xs vb-btn-primary inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Check In
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRejectReason('');
                              setRejectError(null);
                              setRejectTarget({ kind: 'movement', movement: mov });
                            }}
                            className="px-3 py-1.5 text-xs rounded-full border font-semibold inline-flex items-center gap-1 cursor-pointer"
                            style={{
                              borderColor: 'var(--vb-danger)',
                              color: 'var(--vb-danger)',
                              backgroundColor: 'var(--vb-danger-soft)',
                            }}
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            Reject
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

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
                  {canManageStore && (
                    <th className="py-3.5 px-4 text-right">Store Actions</th>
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
                      {canManageStore && (
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center justify-end gap-1.5 flex-wrap">
                            {freeKg > 0 && (
                              <button
                                type="button"
                                onClick={() => openIssueModal(batch)}
                                className="px-3 py-1.5 rounded-full vb-btn-primary text-[11px] inline-flex items-center gap-1 cursor-pointer"
                              >
                                <ArrowRightLeft className="w-3 h-3" />
                                Issue to Prod
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openReconcileModal(batch)}
                              className="px-3 py-1.5 rounded-full vb-btn-secondary text-[11px] inline-flex items-center gap-1 cursor-pointer"
                            >
                              <SlidersHorizontal className="w-3 h-3" />
                              Update Count
                            </button>
                          </div>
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

      {/* Store Stock Requisitions */}
      <section className="vb-card rounded-[20px] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <ClipboardList className="w-4 h-4" style={{ color: 'var(--vb-accent-strong)' }} />
              <h3 className="text-[15px] font-bold tracking-tight">
                Store Stock Requisitions → Procurement
              </h3>
            </div>
            <p className="text-xs mt-0.5" style={{ color: 'var(--vb-text-muted)' }}>
              Draft, submit straight to Procurement, print signed requisition slips, or review returned reasons.
            </p>
          </div>
          {canManageStore && (
            <button
              type="button"
              onClick={() => {
                setReqError(null);
                setReqTitle('');
                setReqNotes('');
                setReqItems([{ productId: products[0]?.id ?? '', requestedKg: 100, purpose: '' }]);
                setReqModalOpen(true);
              }}
              className="px-4 py-2 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Create Requisition
            </button>
          )}
        </div>

        {stockRequisitions.length === 0 ? (
          <EmptyState
            icon={ClipboardList}
            title="No requisitions created yet"
            description="Create a Store stock requisition whenever cold-room balances run low."
          />
        ) : (
          <div className="space-y-3">
            {stockRequisitions.map((req) => {
              const statusMeta = DOC_STATUS_META[req.status];
              const destBranch = getBranch(req.targetBranchId);
              return (
                <div key={req.id} className="vb-card-solid p-4 space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold text-sm">{req.reqNumber}</span>
                        <StatusPill label={statusMeta.label} tone={statusMeta.tone} />
                      </div>
                      <p className="font-semibold">{req.title}</p>
                      <p style={{ color: 'var(--vb-text-muted)' }}>
                        Requested by {req.requestedByName} · Branch: {destBranch?.name ?? 'Nakuru HQ'} ·{' '}
                        {formatNairobiTime(req.createdAt)}
                        {req.reviewedByName ? ` · Reviewed by ${req.reviewedByName}` : ''}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openDocument({ kind: 'requisition', requisitionId: req.id })}
                        className="px-3 py-1.5 text-xs vb-btn-secondary inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        Print
                      </button>
                      {canManageStore && (req.status === 'draft' || req.status === 'rejected') && (
                        <button
                          type="button"
                          disabled={actionBusyId === req.id}
                          onClick={async () => {
                            setActionBusyId(req.id);
                            try {
                              await submitRequisition(req.id);
                            } finally {
                              setActionBusyId(null);
                            }
                          }}
                          className="px-3 py-1.5 text-xs vb-btn-primary inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
                        >
                          <Send className="w-3.5 h-3.5" />
                          {req.status === 'rejected' ? 'Resubmit to Procurement' : 'Submit to Procurement'}
                        </button>
                      )}
                      {canReviewRequisition && req.status === 'pending' && (
                        <>
                          <button
                            type="button"
                            disabled={actionBusyId === req.id}
                            onClick={async () => {
                              setActionBusyId(req.id);
                              try {
                                await decideRequisition(req.id, 'APPROVED');
                              } finally {
                                setActionBusyId(null);
                              }
                            }}
                            className="px-3 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                            style={{
                              backgroundColor: 'var(--vb-success-soft)',
                              color: 'var(--vb-success)',
                              border: '1px solid var(--vb-success)',
                            }}
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRejectReason('');
                              setRejectError(null);
                              setRejectTarget({ kind: 'requisition', requisition: req });
                            }}
                            className="px-3 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                            style={{
                              backgroundColor: 'var(--vb-danger-soft)',
                              color: 'var(--vb-danger)',
                              border: '1px solid var(--vb-danger)',
                            }}
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            Reject
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                  {req.status === 'rejected' && req.rejectionReason && (
                    <div
                      className="p-2.5 rounded-xl border text-xs"
                      style={{
                        backgroundColor: 'var(--vb-danger-soft)',
                        borderColor: 'var(--vb-danger)',
                        color: 'var(--vb-danger)',
                      }}
                    >
                      <strong>Rejection Reason:</strong> {req.rejectionReason}
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2">
                    {req.items.map((item) => {
                      const prod = getProduct(item.productId);
                      return (
                        <span
                          key={item.id}
                          className="px-2.5 py-1 rounded-lg border text-[11px]"
                          style={{
                            borderColor: 'var(--vb-line)',
                            backgroundColor: 'var(--vb-bg-elevated)',
                          }}
                        >
                          <strong>{prod?.name ?? item.productId}</strong>: {formatKg(item.requestedKg)}{' '}
                          <span style={{ color: 'var(--vb-text-muted)' }}>
                            (Store on hand: {formatKg(item.currentStockKg)})
                          </span>
                        </span>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Store & Production Stock Movement Log */}
      <section className="vb-card rounded-[20px] p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ArrowRightLeft className="w-4 h-4" style={{ color: 'var(--vb-gold)' }} />
            <h3 className="text-[15px] font-bold tracking-tight">
              Store Movement Audit Trail
            </h3>
          </div>
          <span className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
            Supplier GRNs · Store → Production · Returns
          </span>
        </div>
        {storeMovements.length === 0 ? (
          <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
            No Store stock movements logged yet.
          </p>
        ) : (
          <div className="space-y-2">
            {storeMovements.slice(0, 12).map((mov) => {
              const prod = getProduct(mov.productId);
              const meta = DOC_STATUS_META[mov.status];
              return (
                <div
                  key={mov.id}
                  className="vb-card-solid p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <p className="font-semibold">
                      <span className="font-mono">{mov.movementCode}</span> ·{' '}
                      {MOVEMENT_TYPE_LABELS[mov.movementType]} · {prod?.name} ({formatKg(mov.quantityKg)})
                    </p>
                    <p style={{ color: 'var(--vb-text-muted)' }}>
                      By {mov.createdByName} ({formatNairobiTime(mov.createdAt)})
                      {mov.receivedByName ? ` · Confirmed by ${mov.receivedByName}` : ''}
                      {mov.rejectionReason ? ` · Rejected: ${mov.rejectionReason}` : ''}
                    </p>
                  </div>
                  <StatusPill label={meta.label} tone={meta.tone} />
                </div>
              );
            })}
          </div>
        )}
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

      {/* Store Receive Supplier Stock vs LPO (GRN) Modal */}
      <ModalShell
        open={Boolean(grnPo)}
        onClose={() => setGrnPo(null)}
        title={`Store Intake vs LPO · ${grnPo?.poNumber ?? ''}`}
        subtitle="Check delivered meat against the approved LPO, enter weighed intake kg & temperature, and store into cold room."
      >
        {grnPo && (
          <form onSubmit={handleGrnSubmit} className="space-y-4">
            {grnError && (
              <div
                className="p-3 rounded-xl border text-xs"
                style={{
                  backgroundColor: 'var(--vb-danger-soft)',
                  borderColor: 'var(--vb-danger)',
                  color: 'var(--vb-danger)',
                }}
              >
                {grnError}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">LPO Product Line</label>
                <select
                  value={grnPoItemId || grnPo.items[0]?.id || ''}
                  onChange={(e) => {
                    setGrnPoItemId(e.target.value);
                    const found = grnPo.items.find((i) => i.id === e.target.value);
                    if (found) {
                      setGrnWeightKg(
                        Math.max(1, Number((found.orderedKg - (found.receivedKg ?? 0)).toFixed(2)))
                      );
                    }
                  }}
                  className="w-full vb-input text-sm"
                >
                  {grnPo.items.map((item) => {
                    const prod = getProduct(item.productId);
                    const remaining = Math.max(0, item.orderedKg - (item.receivedKg ?? 0));
                    return (
                      <option key={item.id} value={item.id}>
                        {prod?.name ?? item.productId} ({formatKg(remaining)} left of {formatKg(item.orderedKg)})
                      </option>
                    );
                  })}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Destination Cold Room</label>
                <select
                  value={effectiveGrnColdRoomId}
                  onChange={(e) => setGrnColdRoomId(e.target.value)}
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
                <label className="block text-xs font-semibold mb-1">Actual Quantity Received (kg)</label>
                <input
                  type="number"
                  min={0.5}
                  step="0.5"
                  value={grnWeightKg}
                  onChange={(e) => setGrnWeightKg(Number(e.target.value))}
                  className="w-full vb-input text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Intake Core Temp (°C)</label>
                <input
                  type="number"
                  step="0.1"
                  value={grnTempC}
                  onChange={(e) => setGrnTempC(Number(e.target.value))}
                  className="w-full vb-input text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Inspection Grade</label>
                <select
                  value={grnQualityGrade}
                  onChange={(e) =>
                    setGrnQualityGrade(e.target.value as 'Prime A' | 'Choice B' | 'Standard')
                  }
                  className="w-full vb-input text-sm"
                >
                  <option value="Prime A">Prime A</option>
                  <option value="Choice B">Choice B</option>
                  <option value="Standard">Standard</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Batch Expiry Date</label>
                <input
                  type="date"
                  value={grnExpiryDate}
                  onChange={(e) => setGrnExpiryDate(e.target.value)}
                  className="w-full vb-input text-sm"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={grnQualityPassed}
                onChange={(e) => setGrnQualityPassed(e.target.checked)}
              />
              Veterinary seal, cold-chain temp (&lt;= 4.0°C) &amp; carcass quality passed inspection
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setGrnPo(null)}
                className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={grnBusy}
                className="px-5 py-2 text-xs vb-btn-primary cursor-pointer disabled:opacity-50"
              >
                {grnBusy ? 'Saving GRN...' : 'Confirm Intake & Stock'}
              </button>
            </div>
          </form>
        )}
      </ModalShell>

      {/* Issue Supplies from Store to Production Modal */}
      <ModalShell
        open={issueModalOpen}
        onClose={() => setIssueModalOpen(false)}
        title="Issue Supplies From Store to Production"
        subtitle="Select the Store cold-room batch and weight to release to Production. Production will confirm receipt."
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleIssueSubmit} className="space-y-4">
          {issueError && (
            <div
              className="p-3 rounded-xl border text-xs"
              style={{
                backgroundColor: 'var(--vb-danger-soft)',
                borderColor: 'var(--vb-danger)',
                color: 'var(--vb-danger)',
              }}
            >
              {issueError}
            </div>
          )}
          <div>
            <label className="block text-xs font-semibold mb-1">Store Cold-Room Batch</label>
            <select
              value={effectiveIssueBatchId}
              onChange={(e) => setIssueBatchId(e.target.value)}
              className="w-full vb-input text-sm"
            >
              {freeBatches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.batchCode} — {getProduct(b.productId)?.name} ({formatKg(b.remainingKg - b.reservedKg)} free)
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Quantity to Issue (kg)</label>
            <input
              type="number"
              min={0.5}
              step="0.5"
              value={issueQtyKg}
              onChange={(e) => setIssueQtyKg(Number(e.target.value))}
              className="w-full vb-input text-sm tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Shift / Purpose Note</label>
            <input
              type="text"
              value={issueNotes}
              onChange={(e) => setIssueNotes(e.target.value)}
              placeholder="e.g. Morning cutting line shift — steak & mince allocation"
              className="w-full vb-input text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setIssueModalOpen(false)}
              className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={issueBusy}
              className="px-5 py-2 text-xs vb-btn-primary cursor-pointer disabled:opacity-50"
            >
              {issueBusy ? 'Issuing...' : 'Issue to Production'}
            </button>
          </div>
        </form>
      </ModalShell>

      {/* Create Store Requisition Modal */}
      <ModalShell
        open={reqModalOpen}
        onClose={() => setReqModalOpen(false)}
        title="New Store Stock Requisition"
        subtitle="Save as a Draft or submit straight to Procurement with automatic Store on-hand counts."
      >
        <div className="space-y-4">
          {reqError && (
            <div
              className="p-3 rounded-xl border text-xs"
              style={{
                backgroundColor: 'var(--vb-danger-soft)',
                borderColor: 'var(--vb-danger)',
                color: 'var(--vb-danger)',
              }}
            >
              {reqError}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Requisition Title</label>
              <input
                type="text"
                value={reqTitle}
                onChange={(e) => setReqTitle(e.target.value)}
                placeholder="e.g. Weekly Carcass & Grill Stock Replenishment"
                className="w-full vb-input text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Destination Branch</label>
              <select
                value={effectiveReqBranchId}
                onChange={(e) => setReqBranchId(e.target.value)}
                className="w-full vb-input text-sm"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold">Requested Stock Items</label>
              <button
                type="button"
                onClick={() =>
                  setReqItems((prev) => [
                    ...prev,
                    { productId: products[0]?.id ?? '', requestedKg: 50, purpose: '' },
                  ])
                }
                className="text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                style={{ color: 'var(--vb-gold)' }}
              >
                <Plus className="w-3.5 h-3.5" />
                Add Item
              </button>
            </div>
            {reqItems.map((line, idx) => (
              <div
                key={idx}
                className="grid grid-cols-12 gap-2 items-center p-2.5 rounded-xl border"
                style={{ backgroundColor: 'var(--vb-bg-elevated)', borderColor: 'var(--vb-line)' }}
              >
                <div className="col-span-5">
                  <select
                    value={line.productId || products[0]?.id || ''}
                    onChange={(e) =>
                      setReqItems((prev) =>
                        prev.map((it, i) => (i === idx ? { ...it, productId: e.target.value } : it))
                      )
                    }
                    className="w-full px-2 py-1.5 rounded-lg border text-xs"
                    style={{
                      backgroundColor: 'var(--vb-panel)',
                      borderColor: 'var(--vb-line)',
                      color: 'var(--vb-text)',
                    }}
                  >
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="col-span-3">
                  <input
                    type="number"
                    min={1}
                    step="0.5"
                    value={line.requestedKg}
                    onChange={(e) =>
                      setReqItems((prev) =>
                        prev.map((it, i) =>
                          i === idx ? { ...it, requestedKg: Number(e.target.value) } : it
                        )
                      )
                    }
                    placeholder="kg"
                    className="w-full px-2 py-1.5 rounded-lg border text-xs tabular-nums"
                    style={{
                      backgroundColor: 'var(--vb-panel)',
                      borderColor: 'var(--vb-line)',
                      color: 'var(--vb-text)',
                    }}
                  />
                </div>
                <div className="col-span-3">
                  <input
                    type="text"
                    value={line.purpose}
                    onChange={(e) =>
                      setReqItems((prev) =>
                        prev.map((it, i) => (i === idx ? { ...it, purpose: e.target.value } : it))
                      )
                    }
                    placeholder="Reason"
                    className="w-full px-2 py-1.5 rounded-lg border text-xs"
                    style={{
                      backgroundColor: 'var(--vb-panel)',
                      borderColor: 'var(--vb-line)',
                      color: 'var(--vb-text)',
                    }}
                  />
                </div>
                <div className="col-span-1 flex justify-end">
                  <button
                    type="button"
                    disabled={reqItems.length === 1}
                    onClick={() => setReqItems((prev) => prev.filter((_, i) => i !== idx))}
                    className="p-1.5 rounded-lg border disabled:opacity-30 cursor-pointer"
                    style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-danger)' }}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">Additional Notes</label>
            <input
              type="text"
              value={reqNotes}
              onChange={(e) => setReqNotes(e.target.value)}
              placeholder="Optional delivery timing or urgent butchery allocation notes"
              className="w-full vb-input text-sm"
            />
          </div>

          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setReqModalOpen(false)}
              className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={reqBusy}
              onClick={() => void handleCreateRequisition(false)}
              className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer disabled:opacity-50"
            >
              Save Draft
            </button>
            <button
              type="button"
              disabled={reqBusy}
              onClick={() => void handleCreateRequisition(true)}
              className="px-5 py-2 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              {reqBusy ? 'Sending...' : 'Submit to Procurement'}
            </button>
          </div>
        </div>
      </ModalShell>

      {/* Reject Reason Modal (Production Return or Requisition) */}
      <ModalShell
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        title={
          rejectTarget?.kind === 'movement'
            ? `Reject Transfer · ${rejectTarget.movement.movementCode}`
            : `Reject Requisition · ${rejectTarget?.requisition.reqNumber ?? ''}`
        }
        subtitle="A written reason is required and will be sent back to the originating department."
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleRejectConfirm} className="space-y-4">
          {rejectError && (
            <div
              className="p-3 rounded-xl border text-xs"
              style={{
                backgroundColor: 'var(--vb-danger-soft)',
                borderColor: 'var(--vb-danger)',
                color: 'var(--vb-danger)',
              }}
            >
              {rejectError}
            </div>
          )}
          <div>
            <label className="block text-xs font-semibold mb-1">Rejection Reason (Required)</label>
            <textarea
              rows={3}
              required
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Explain why this document/transfer is being returned..."
              className="w-full vb-input text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setRejectTarget(null)}
              className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={rejectBusy}
              className="px-5 py-2 text-xs rounded-full font-semibold cursor-pointer disabled:opacity-50"
              style={{
                backgroundColor: 'var(--vb-danger)',
                color: '#fff',
              }}
            >
              {rejectBusy ? 'Returning...' : 'Confirm Reject & Return'}
            </button>
          </div>
        </form>
      </ModalShell>
    </div>
  );
}

