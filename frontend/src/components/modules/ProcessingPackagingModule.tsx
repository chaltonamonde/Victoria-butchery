import { motion } from 'framer-motion';
import {
  ArrowRightLeft,
  CheckCircle2,
  Layers,
  PackageCheck,
  Plus,
  Scissors,
  Send,
  Sparkles,
  Store,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useVictoriaStore } from '../../store/storeContext';
import type { StockBatch, StoreMovement } from '../../types/domain';
import {
  DOC_STATUS_META,
  MOVEMENT_TYPE_LABELS,
  formatKes,
  formatKg,
  formatNairobiTime,
  resolveOptionId,
} from '../../utils/formatters';
import { EmptyState, ModalShell, StatusPill } from '../ui/MotionPrimitives';

function YieldRing({ yieldPct, trimPct }: { yieldPct: number; trimPct: number }) {
  const r = 42;
  const c = 2 * Math.PI * r;
  const saleLen = (Math.min(100, yieldPct) / 100) * c;
  const trimLen = (Math.min(100 - yieldPct, trimPct) / 100) * c;

  return (
    <div className="relative w-28 h-28 flex items-center justify-center shrink-0">
      <svg viewBox="0 0 100 100" className="w-full h-full -rotate-90">
        <circle
          cx="50"
          cy="50"
          r={r}
          fill="none"
          stroke="var(--vb-line)"
          strokeWidth="9"
        />
        <motion.circle
          cx="50"
          cy="50"
          r={r}
          fill="none"
          stroke="var(--vb-gold)"
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={`${saleLen} ${c}`}
          initial={{ strokeDashoffset: c }}
          animate={{ strokeDashoffset: 0 }}
          transition={{ duration: 0.9, ease: 'easeOut' }}
        />
        <circle
          cx="50"
          cy="50"
          r={r}
          fill="none"
          stroke="var(--vb-wine-bright)"
          strokeWidth="9"
          strokeDasharray={`${trimLen} ${c}`}
          strokeDashoffset={-saleLen}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="font-display text-xl font-bold tabular-nums">{yieldPct.toFixed(1)}%</span>
        <span className="text-[10px]" style={{ color: 'var(--vb-text-muted)' }}>
          Saleable
        </span>
      </div>
    </div>
  );
}

export function ProcessingPackagingModule() {
  const {
    role,
    roleMeta,
    branches,
    orders,
    stockBatches,
    products,
    coldRooms,
    processingRuns,
    storeMovements,
    getProduct,
    getBranch,
    getCustomer,
    getColdRoom,
    recordProcessingRun,
    receiveStoreMovement,
    rejectStoreMovement,
    sendFromProduction,
  } = useVictoriaStore();

  const canManageProd = roleMeta.canManageProduction ?? roleMeta.canEditStockAndOrders;
  const [modalOpen, setModalOpen] = useState(false);

  const pendingIncomingSupplies = useMemo(
    () =>
      storeMovements.filter(
        (m) => m.movementType === 'STORE_TO_PRODUCTION' && m.status === 'pending'
      ),
    [storeMovements]
  );

  const productionFloorBatches = useMemo(
    () =>
      stockBatches.filter(
        (b) => b.locationStage === 'PRODUCTION' && b.remainingKg - b.reservedKg > 0
      ),
    [stockBatches]
  );

  const rawBatches = useMemo(
    () =>
      stockBatches.filter((b) => {
        const p = getProduct(b.productId);
        if (!p?.isRawInput || b.remainingKg - b.reservedKg <= 0) return false;
        return role === 'production' ? b.locationStage === 'PRODUCTION' : true;
      }),
    [getProduct, role, stockBatches]
  );

  const cutProducts = useMemo(() => products.filter((p) => !p.isRawInput), [products]);

  const [inputBatchId, setInputBatchId] = useState('');
  const [inputWeightKg, setInputWeightKg] = useState(300);
  const [targetColdRoomId, setTargetColdRoomId] = useState('');
  const [trimWasteKg, setTrimWasteKg] = useState(42);
  const [notes, setNotes] = useState('');
  const [outputs, setOutputs] = useState<
    { productId: string; outputWeightKg: number; trayCount: number }[]
  >([
    { productId: '', outputWeightKg: 54, trayCount: 54 },
    { productId: '', outputWeightKg: 90, trayCount: 90 },
    { productId: '', outputWeightKg: 100, trayCount: 100 },
  ]);
  const [formError, setFormError] = useState<string | null>(null);
  const [runBusy, setRunBusy] = useState(false);
  const [keepInProduction, setKeepInProduction] = useState(true);

  const [sendBatch, setSendBatch] = useState<StockBatch | null>(null);
  const [sendDestination, setSendDestination] = useState<'STORE' | 'BUTCHERY' | 'ORDER'>('STORE');
  const [sendQtyKg, setSendQtyKg] = useState(20);
  const [sendColdRoomId, setSendColdRoomId] = useState('');
  const [sendBranchId, setSendBranchId] = useState('');
  const [sendOrderId, setSendOrderId] = useState('');
  const [sendNotes, setSendNotes] = useState('');
  const [sendError, setSendError] = useState<string | null>(null);
  const [sendBusy, setSendBusy] = useState(false);

  const [rejectMovement, setRejectMovement] = useState<StoreMovement | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectError, setRejectError] = useState<string | null>(null);
  const [rejectBusy, setRejectBusy] = useState(false);
  const [movActionBusyId, setMovActionBusyId] = useState<string | null>(null);

  const packableOrders = useMemo(
    () =>
      orders.filter(
        (o) =>
          o.status !== 'delivered' &&
          o.status !== 'cancelled' &&
          o.status !== 'pending_credit_override'
      ),
    [orders]
  );
  const butcheryBranches = useMemo(
    () => branches.filter((b) => !b.isCentralPlant),
    [branches]
  );
  const effectiveSendColdRoomId = resolveOptionId(sendColdRoomId, coldRooms);
  const effectiveSendBranchId = resolveOptionId(sendBranchId, butcheryBranches.length ? butcheryBranches : branches);
  const effectiveSendOrderId = resolveOptionId(sendOrderId, packableOrders);

  const effectiveColdRoomId = resolveOptionId(targetColdRoomId, coldRooms);
  const resolvedOutputs = useMemo(
    () =>
      outputs.map((out, idx) => ({
        ...out,
        productId: resolveOptionId(out.productId, cutProducts, idx),
      })),
    [cutProducts, outputs]
  );

  const activeRawBatch = rawBatches.find((b) => b.id === inputBatchId) ?? rawBatches[0];

  const liveMetrics = useMemo(() => {
    const outKg = resolvedOutputs.reduce((s, o) => s + (o.outputWeightKg || 0), 0);
    const shrinkKg = Math.max(0, inputWeightKg - outKg - trimWasteKg);
    const yieldPct = inputWeightKg > 0 ? (outKg / inputWeightKg) * 100 : 0;
    const rawCostKes = (activeRawBatch?.unitCostPerKg ?? 495) * inputWeightKg;
    return { outKg, shrinkKg, yieldPct, rawCostKes };
  }, [activeRawBatch, inputWeightKg, resolvedOutputs, trimWasteKg]);

  const latestRun = processingRuns[0];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (runBusy) return;
    setFormError(null);
    if (!activeRawBatch) {
      setFormError('No raw carcass batch available.');
      return;
    }
    setRunBusy(true);
    try {
      const res = await recordProcessingRun({
        inputBatchId: activeRawBatch.id,
        inputWeightKg,
        targetColdRoomId: effectiveColdRoomId,
        keepInProduction: role === 'production' ? true : keepInProduction,
        trimWasteKg,
        notes,
        outputs: resolvedOutputs,
      });
      if (!res.ok) {
        setFormError(res.message);
        return;
      }
      setModalOpen(false);
      setNotes('');
    } finally {
      setRunBusy(false);
    }
  };

  const handleSendSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sendBatch || sendBusy) return;
    setSendError(null);
    setSendBusy(true);
    try {
      const res = await sendFromProduction({
        batchId: sendBatch.id,
        quantityKg: sendQtyKg,
        destination: sendDestination,
        toColdRoomId: sendDestination === 'STORE' ? effectiveSendColdRoomId : undefined,
        targetBranchId: sendDestination === 'BUTCHERY' ? effectiveSendBranchId : undefined,
        targetOrderId: sendDestination === 'ORDER' ? effectiveSendOrderId : undefined,
        notes: sendNotes,
      });
      if (!res.ok) {
        setSendError(res.message);
        return;
      }
      setSendBatch(null);
      setSendNotes('');
    } finally {
      setSendBusy(false);
    }
  };

  const handleRejectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectMovement || rejectBusy) return;
    setRejectError(null);
    if (rejectReason.trim().length < 3) {
      setRejectError('Enter a clear rejection reason (min 3 characters).');
      return;
    }
    setRejectBusy(true);
    try {
      const res = await rejectStoreMovement(rejectMovement.id, rejectReason.trim());
      if (!res.ok) {
        setRejectError(res.message);
        return;
      }
      setRejectMovement(null);
      setRejectReason('');
    } finally {
      setRejectBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Yield Summary Hero */}
      <section className="vb-card-gold rounded-2xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="flex flex-col sm:flex-row sm:items-center gap-5">
          {latestRun && (
            <YieldRing
              yieldPct={latestRun.yieldPercent}
              trimPct={(latestRun.trimWasteKg / latestRun.inputWeightKg) * 100}
            />
          )}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <StatusPill label="Nakuru Cutting Line" tone="gold" pulse />
              {latestRun && <StatusPill label={`Latest: ${latestRun.runCode}`} tone="info" />}
            </div>
            <h2 className="font-display text-2xl font-semibold">
              Meat Cutting &amp; Packing
            </h2>
            <p className="text-xs max-w-xl" style={{ color: 'var(--vb-text-muted)' }}>
              Pick a raw carcass from stock, enter the weights of packed cuts produced, and add them straight to your cold rooms.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {!canManageProd && (
            <StatusPill label="View-Only for Role" tone="info" />
          )}
          <button
            type="button"
            disabled={!canManageProd || rawBatches.length === 0}
            onClick={() => {
              setFormError(null);
              if (rawBatches[0]) {
                const free = Math.max(1, Number((rawBatches[0].remainingKg - rawBatches[0].reservedKg).toFixed(2)));
                setInputBatchId(rawBatches[0].id);
                setInputWeightKg(Math.min(300, free));
              }
              setModalOpen(true);
            }}
            className="px-4 py-2.5 text-xs vb-btn-primary inline-flex items-center gap-2 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <Scissors className="w-4 h-4" />
            New Cutting Run
          </button>
        </div>
      </section>

      {/* Incoming Store Supplies & Active Production Floor Stock */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <section className="vb-card rounded-[20px] p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <PackageCheck className="w-4 h-4" style={{ color: 'var(--vb-accent-strong)' }} />
              <h3 className="text-[15px] font-bold tracking-tight">
                Incoming Supplies Issued From Store
              </h3>
            </div>
            <StatusPill
              label={`${pendingIncomingSupplies.length} waiting`}
              tone={pendingIncomingSupplies.length > 0 ? 'warning' : 'success'}
            />
          </div>
          {pendingIncomingSupplies.length === 0 ? (
            <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
              No supplies awaiting Production confirmation right now.
            </p>
          ) : (
            <div className="space-y-2.5">
              {pendingIncomingSupplies.map((mov) => {
                const prod = getProduct(mov.productId);
                return (
                  <div key={mov.id} className="vb-card-solid p-3.5 space-y-2.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-mono font-bold">{mov.movementCode}</span> ·{' '}
                        <strong>{prod?.name}</strong> ({formatKg(mov.quantityKg)})
                        <p style={{ color: 'var(--vb-text-muted)' }}>
                          Issued by {mov.createdByName} · {mov.notes || 'From Store cold room'}
                        </p>
                      </div>
                      <StatusPill label="Pending Receipt" tone="warning" />
                    </div>
                    {canManageProd && (
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={movActionBusyId === mov.id}
                          onClick={async () => {
                            setMovActionBusyId(mov.id);
                            try {
                              await receiveStoreMovement(mov.id);
                            } finally {
                              setMovActionBusyId(null);
                            }
                          }}
                          className="px-3 py-1.5 text-xs vb-btn-primary inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Confirm Receipt
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRejectReason('');
                            setRejectError(null);
                            setRejectMovement(mov);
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

        <section className="vb-card rounded-[20px] p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Store className="w-4 h-4" style={{ color: 'var(--vb-gold)' }} />
              <h3 className="text-[15px] font-bold tracking-tight">
                Production Floor Batches &amp; Outward Dispatch
              </h3>
            </div>
            <StatusPill label={`${productionFloorBatches.length} active`} tone="gold" />
          </div>
          {productionFloorBatches.length === 0 ? (
            <EmptyState
              icon={Scissors}
              title="No stock currently on Production floor"
              description="Confirm incoming Store supplies or log a cutting run to prepare cuts for Butcheries, Orders, or Store return."
            />
          ) : (
            <div className="space-y-2.5">
              {productionFloorBatches.map((batch) => {
                const prod = getProduct(batch.productId);
                const freeKg = Math.max(0, batch.remainingKg - batch.reservedKg);
                return (
                  <div
                    key={batch.id}
                    className="vb-card-solid p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold">{batch.batchCode}</span>
                        <StatusPill
                          label={prod?.isRawInput ? 'Raw Supply' : 'Processed Cut'}
                          tone={prod?.isRawInput ? 'info' : 'success'}
                        />
                      </div>
                      <p className="font-semibold mt-0.5">{prod?.name}</p>
                      <p style={{ color: 'var(--vb-text-muted)' }}>
                        Free on floor: <strong>{formatKg(freeKg)}</strong> · Expiry {batch.expiryDate}
                      </p>
                    </div>
                    {canManageProd && (
                      <button
                        type="button"
                        onClick={() => {
                          setSendBatch(batch);
                          setSendDestination(prod?.isRawInput ? 'STORE' : 'BUTCHERY');
                          setSendQtyKg(Math.min(25, freeKg));
                          setSendNotes('');
                          setSendError(null);
                        }}
                        className="px-3.5 py-2 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Send className="w-3.5 h-3.5" />
                        Send Products
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Processing Runs History */}
      <div className="space-y-4">
        {processingRuns.map((run) => {
          const rawProd = getProduct(run.inputProductId);
          const room = getColdRoom(run.coldRoomId);
          const totalOutKg = run.outputs.reduce((s, o) => s + o.outputWeightKg, 0);

          return (
            <section key={run.id} className="vb-card rounded-2xl p-5 space-y-4">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-display text-lg font-bold">{run.runCode}</span>
                    <StatusPill label={`${run.yieldPercent}% Yield`} tone="success" />
                    <StatusPill label={`Loss ${formatKg(run.shrinkageLossKg)}`} tone="warning" />
                  </div>
                  <p className="text-sm font-medium">
                    Raw Input: <strong>{rawProd?.name}</strong> ({formatKg(run.inputWeightKg)}) →{' '}
                    <strong>{formatKg(totalOutKg)}</strong> Saleable Cuts
                  </p>
                  <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                    {formatNairobiTime(run.createdAt)} · Operator: {run.operator} · Destination:{' '}
                    {room?.name} · Trim/Bone: {formatKg(run.trimWasteKg)}
                    {run.notes ? ` · ${run.notes}` : ''}
                  </p>
                </div>

                {roleMeta.canViewCompanyProfit && (
                  <div className="text-left md:text-right">
                    <p className="text-[11px] uppercase tracking-wider" style={{ color: 'var(--vb-text-soft)' }}>
                      Raw Batch Cost Absorbed
                    </p>
                    <p className="font-display text-xl font-bold tabular-nums" style={{ color: 'var(--vb-gold)' }}>
                      {formatKes(run.inputCostTotalKes)}
                    </p>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {run.outputs.map((out) => {
                  const cut = getProduct(out.productId);
                  return (
                    <div
                      key={out.productId}
                      className="p-3 rounded-xl border flex items-center gap-3"
                      style={{
                        backgroundColor: 'var(--vb-bg-elevated)',
                        borderColor: 'var(--vb-line)',
                      }}
                    >
                      {cut && (
                        <img
                          src={cut.imageUrl}
                          alt={cut.name}
                          className="w-12 h-12 rounded-lg object-cover border shrink-0"
                          style={{ borderColor: 'var(--vb-line-gold)' }}
                        />
                      )}
                      <div className="min-w-0 flex-1 text-xs">
                        <p className="font-semibold truncate">{cut?.name}</p>
                        <p style={{ color: 'var(--vb-text-muted)' }}>
                          {formatKg(out.outputWeightKg)} · {out.trayCount} packed units
                        </p>
                        {roleMeta.canViewCompanyProfit && (
                          <p className="font-semibold tabular-nums mt-0.5" style={{ color: 'var(--vb-gold)' }}>
                            Cost: {formatKes(out.allocatedCostPerKg, 2)}/kg
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>

      {/* Record Processing Run Modal */}
      <ModalShell
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="New Nakuru Processing & Packaging Run"
        subtitle="Converts raw carcass/primal stock into priced cuts with live yield % and cost-per-cut allocation."
      >
        <form onSubmit={handleSubmit} className="space-y-4">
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Raw Input Batch</label>
              <select
                value={activeRawBatch?.id ?? ''}
                onChange={(e) => setInputBatchId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              >
                {rawBatches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.batchCode} — {getProduct(b.productId)?.name} (
                    {formatKg(b.remainingKg - b.reservedKg)} free)
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Target Chiller / Cold Room</label>
              <select
                value={effectiveColdRoomId}
                onChange={(e) => setTargetColdRoomId(e.target.value)}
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
              <label className="block text-xs font-semibold mb-1">Raw Input Weight Used (kg)</label>
              <input
                type="number"
                min={1}
                step="0.5"
                value={inputWeightKg}
                onChange={(e) => setInputWeightKg(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border text-sm tabular-nums"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Bone / Fat Trim Waste (kg)</label>
              <input
                type="number"
                min={0}
                step="0.5"
                value={trimWasteKg}
                onChange={(e) => setTrimWasteKg(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border text-sm tabular-nums"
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
              <label className="text-xs font-semibold flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5" style={{ color: 'var(--vb-gold)' }} />
                Output Cuts &amp; Packed Trays
              </label>
              <button
                type="button"
                onClick={() =>
                  setOutputs((prev) => [
                    ...prev,
                    { productId: cutProducts[0]?.id ?? '', outputWeightKg: 25, trayCount: 25 },
                  ])
                }
                className="text-xs font-semibold cursor-pointer inline-flex items-center gap-1"
                style={{ color: 'var(--vb-gold)' }}
              >
                <Plus className="w-3.5 h-3.5" />
                Add Cut Output
              </button>
            </div>

            {resolvedOutputs.map((out, idx) => (
              <div
                key={idx}
                className="grid grid-cols-12 gap-2 items-center p-2.5 rounded-xl border"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                }}
              >
                <div className="col-span-6">
                  <select
                    value={out.productId}
                    onChange={(e) =>
                      setOutputs((prev) =>
                        prev.map((o, i) => (i === idx ? { ...o, productId: e.target.value } : o))
                      )
                    }
                    className="w-full px-2 py-1.5 rounded-lg border text-xs"
                    style={{
                      backgroundColor: 'var(--vb-panel)',
                      borderColor: 'var(--vb-line)',
                      color: 'var(--vb-text)',
                    }}
                  >
                    {cutProducts.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="col-span-2">
                  <input
                    type="number"
                    min={1}
                    step="0.5"
                    value={out.outputWeightKg}
                    onChange={(e) =>
                      setOutputs((prev) =>
                        prev.map((o, i) =>
                          i === idx ? { ...o, outputWeightKg: Number(e.target.value) } : o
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
                <div className="col-span-2">
                  <input
                    type="number"
                    min={1}
                    value={out.trayCount}
                    onChange={(e) =>
                      setOutputs((prev) =>
                        prev.map((o, i) =>
                          i === idx ? { ...o, trayCount: Number(e.target.value) } : o
                        )
                      )
                    }
                    placeholder="Trays"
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
                    disabled={outputs.length === 1}
                    onClick={() => setOutputs((prev) => prev.filter((_, i) => i !== idx))}
                    className="p-1.5 rounded-lg border disabled:opacity-30 cursor-pointer"
                    style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-danger)' }}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div
            className="p-3.5 rounded-xl border grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs"
            style={{
              backgroundColor: 'var(--vb-gold-soft)',
              borderColor: 'var(--vb-line-gold)',
            }}
          >
            <div>
              <span style={{ color: 'var(--vb-text-muted)' }}>Output Weight</span>
              <p className="font-bold tabular-nums">{formatKg(liveMetrics.outKg)}</p>
            </div>
            <div>
              <span style={{ color: 'var(--vb-text-muted)' }}>Yield %</span>
              <p className="font-bold tabular-nums" style={{ color: 'var(--vb-success)' }}>
                {liveMetrics.yieldPct.toFixed(1)}%
              </p>
            </div>
            <div>
              <span style={{ color: 'var(--vb-text-muted)' }}>Shrinkage Loss</span>
              <p className="font-bold tabular-nums" style={{ color: 'var(--vb-warning)' }}>
                {formatKg(liveMetrics.shrinkKg)}
              </p>
            </div>
            {roleMeta.canViewCompanyProfit && (
              <div>
                <span style={{ color: 'var(--vb-text-muted)' }}>Cost Allocated</span>
                <p className="font-bold tabular-nums" style={{ color: 'var(--vb-gold)' }}>
                  {formatKes(liveMetrics.rawCostKes)}
                </p>
              </div>
            )}
          </div>

          {role !== 'production' && (
            <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={keepInProduction}
                onChange={(e) => setKeepInProduction(e.target.checked)}
              />
              Hold finished cuts on Production floor first (then dispatch to Butcheries, Orders, or Store)
            </label>
          )}

          <div>
            <label className="block text-xs font-semibold mb-1">Shift / Hygiene Notes</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Morning Shift 2, vacuum-packed for Naivas delivery"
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
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={runBusy}
              className="px-5 py-2 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {runBusy ? 'Saving...' : 'Complete & Stock Cuts'}
            </button>
          </div>
        </form>
      </ModalShell>
      {/* Recent Production Movement Log */}
      <section className="vb-card rounded-[20px] p-5 space-y-3">
        <div className="flex items-center gap-2">
          <ArrowRightLeft className="w-4 h-4" style={{ color: 'var(--vb-gold)' }} />
          <h3 className="text-[15px] font-bold tracking-tight">
            Production Supplies &amp; Dispatch History
          </h3>
        </div>
        <div className="space-y-2">
          {storeMovements
            .filter((m) => m.movementType !== 'SUPPLIER_TO_STORE')
            .slice(0, 10)
            .map((mov) => {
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
                      {mov.createdByName} ({formatNairobiTime(mov.createdAt)})
                      {mov.receivedByName ? ` · Handled by ${mov.receivedByName}` : ''}
                      {mov.rejectionReason ? ` · Rejected: ${mov.rejectionReason}` : ''}
                    </p>
                  </div>
                  <StatusPill label={meta.label} tone={meta.tone} />
                </div>
              );
            })}
        </div>
      </section>

      {/* Send Products from Production Modal */}
      <ModalShell
        open={Boolean(sendBatch)}
        onClose={() => setSendBatch(null)}
        title={`Send Products · ${sendBatch?.batchCode ?? ''}`}
        subtitle="Dispatch finished cuts to Butcheries, Customer Orders, or return to Store cold room for storage."
        maxWidthClass="max-w-lg"
      >
        {sendBatch && (
          <form onSubmit={handleSendSubmit} className="space-y-4">
            {sendError && (
              <div
                className="p-3 rounded-xl border text-xs"
                style={{
                  backgroundColor: 'var(--vb-danger-soft)',
                  borderColor: 'var(--vb-danger)',
                  color: 'var(--vb-danger)',
                }}
              >
                {sendError}
              </div>
            )}
            <div className="grid grid-cols-3 gap-2">
              {(['BUTCHERY', 'ORDER', 'STORE'] as const).map((dest) => (
                <button
                  key={dest}
                  type="button"
                  onClick={() => setSendDestination(dest)}
                  className="py-2 px-3 rounded-xl border text-xs font-semibold cursor-pointer"
                  style={
                    sendDestination === dest
                      ? {
                        backgroundColor: 'var(--vb-accent-strong)',
                        borderColor: 'var(--vb-accent-strong)',
                        color: '#fff',
                      }
                      : {
                        backgroundColor: 'var(--vb-bg-elevated)',
                        borderColor: 'var(--vb-line)',
                        color: 'var(--vb-text)',
                      }
                  }
                >
                  {dest === 'BUTCHERY' ? 'To Butchery' : dest === 'ORDER' ? 'To Order' : 'Return to Store'}
                </button>
              ))}
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">
                Quantity to Send (kg · max {formatKg(sendBatch.remainingKg - sendBatch.reservedKg)})
              </label>
              <input
                type="number"
                min={0.5}
                step="0.5"
                value={sendQtyKg}
                onChange={(e) => setSendQtyKg(Number(e.target.value))}
                className="w-full vb-input text-sm tabular-nums"
              />
            </div>

            {sendDestination === 'STORE' && (
              <div>
                <label className="block text-xs font-semibold mb-1">Destination Store Cold Room</label>
                <select
                  value={effectiveSendColdRoomId}
                  onChange={(e) => setSendColdRoomId(e.target.value)}
                  className="w-full vb-input text-sm"
                >
                  {coldRooms.map((cr) => (
                    <option key={cr.id} value={cr.id}>
                      {cr.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {sendDestination === 'BUTCHERY' && (
              <div>
                <label className="block text-xs font-semibold mb-1">Destination Butchery Branch</label>
                <select
                  value={effectiveSendBranchId}
                  onChange={(e) => setSendBranchId(e.target.value)}
                  className="w-full vb-input text-sm"
                >
                  {(butcheryBranches.length ? butcheryBranches : branches).map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {sendDestination === 'ORDER' && (
              <div>
                <label className="block text-xs font-semibold mb-1">Destination Customer Order</label>
                <select
                  value={effectiveSendOrderId}
                  onChange={(e) => setSendOrderId(e.target.value)}
                  className="w-full vb-input text-sm"
                >
                  {packableOrders.map((ord) => (
                    <option key={ord.id} value={ord.id}>
                      {ord.orderNumber} — {getCustomer(ord.customerId)?.name ?? 'Customer'} ({getBranch(ord.branchId)?.code})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold mb-1">Dispatch / Storage Notes</label>
              <input
                type="text"
                value={sendNotes}
                onChange={(e) => setSendNotes(e.target.value)}
                placeholder="Optional packing crate or cold-room handling note"
                className="w-full vb-input text-sm"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSendBatch(null)}
                className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={sendBusy}
                className="px-5 py-2 text-xs vb-btn-primary cursor-pointer disabled:opacity-50"
              >
                {sendBusy ? 'Sending...' : 'Confirm Dispatch'}
              </button>
            </div>
          </form>
        )}
      </ModalShell>

      {/* Reject Supplies Issued From Store Modal */}
      <ModalShell
        open={Boolean(rejectMovement)}
        onClose={() => setRejectMovement(null)}
        title={`Reject Store Supply · ${rejectMovement?.movementCode ?? ''}`}
        subtitle="Provide a clear reason to release the reservation and notify Store."
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleRejectSubmit} className="space-y-4">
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
              placeholder="e.g. Carcass weight discrepancy or temperature out of spec"
              className="w-full vb-input text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setRejectMovement(null)}
              className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={rejectBusy}
              className="px-5 py-2 text-xs rounded-full font-semibold cursor-pointer disabled:opacity-50"
              style={{ backgroundColor: 'var(--vb-danger)', color: '#fff' }}
            >
              {rejectBusy ? 'Returning...' : 'Reject & Return to Store'}
            </button>
          </div>
        </form>
      </ModalShell>
    </div>
  );
}
