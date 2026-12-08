import { motion } from 'framer-motion';
import { Layers, Plus, Scissors, Sparkles, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useVictoriaStore } from '../../store/storeContext';
import { formatKes, formatKg, formatNairobiTime, resolveOptionId } from '../../utils/formatters';
import { ModalShell, StatusPill } from '../ui/MotionPrimitives';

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
    roleMeta,
    stockBatches,
    products,
    coldRooms,
    processingRuns,
    getProduct,
    getColdRoom,
    recordProcessingRun,
  } = useVictoriaStore();

  const [modalOpen, setModalOpen] = useState(false);

  const rawBatches = useMemo(
    () =>
      stockBatches.filter((b) => {
        const p = getProduct(b.productId);
        return p?.isRawInput && b.remainingKg - b.reservedKg > 0;
      }),
    [getProduct, stockBatches]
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

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!activeRawBatch) {
      setFormError('No raw carcass batch available.');
      return;
    }
    const res = recordProcessingRun({
      inputBatchId: activeRawBatch.id,
      inputWeightKg,
      targetColdRoomId: effectiveColdRoomId,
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
              <StatusPill label="Nakuru Deboning & Value-Add Line" tone="gold" pulse />
              {latestRun && <StatusPill label={`Latest: ${latestRun.runCode}`} tone="info" />}
            </div>
            <h2 className="font-display text-2xl font-semibold">
              Processing Yields &amp; Cost-Per-Cut Engine
            </h2>
            <p className="text-xs max-w-xl" style={{ color: 'var(--vb-text-muted)' }}>
              Deducts raw carcass batches, calculates yield %, trim waste &amp; cold-room shrinkage,
              allocates market-value-weighted KES cost per cut, and stocks packed trays automatically.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {!roleMeta.canEditStockAndOrders && (
            <StatusPill label="View-Only for Role" tone="info" />
          )}
          <button
            type="button"
            disabled={!roleMeta.canEditStockAndOrders}
            onClick={() => {
              setFormError(null);
              setModalOpen(true);
            }}
            className="px-4 py-2.5 rounded-xl text-xs font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            style={{ backgroundColor: 'var(--vb-wine)', color: '#f4e8dc' }}
          >
            <Scissors className="w-4 h-4" />
            Record Processing &amp; Packing Run
          </button>
        </div>
      </section>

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

                <div className="text-left md:text-right">
                  <p className="text-[11px] uppercase tracking-wider" style={{ color: 'var(--vb-text-soft)' }}>
                    Raw Batch Cost Absorbed
                  </p>
                  <p className="font-display text-xl font-bold tabular-nums" style={{ color: 'var(--vb-gold)' }}>
                    {formatKes(run.inputCostTotalKes)}
                  </p>
                </div>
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
                        <p className="font-semibold tabular-nums mt-0.5" style={{ color: 'var(--vb-gold)' }}>
                          Cost: {formatKes(out.allocatedCostPerKg, 2)}/kg
                        </p>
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
                borderColor: 'rgba(228,93,106,0.45)',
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
            <div>
              <span style={{ color: 'var(--vb-text-muted)' }}>Cost Allocated</span>
              <p className="font-bold tabular-nums" style={{ color: 'var(--vb-gold)' }}>
                {formatKes(liveMetrics.rawCostKes)}
              </p>
            </div>
          </div>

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
              className="px-4 py-2 rounded-xl border text-xs font-semibold cursor-pointer"
              style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text-muted)' }}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              style={{ backgroundColor: 'var(--vb-wine)', color: '#f4e8dc' }}
            >
              <Sparkles className="w-3.5 h-3.5" />
              Complete &amp; Stock Cuts
            </button>
          </div>
        </form>
      </ModalShell>
    </div>
  );
}
