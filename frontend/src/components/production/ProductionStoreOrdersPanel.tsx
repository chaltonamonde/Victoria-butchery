import {
  AlertTriangle,
  Clock,
  Plus,
  Printer,
  RotateCcw,
  Send,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useVictoriaStore } from '../../store/storeContext';
import type { ProductionReturnReason, ProductionStockRequest } from '../../types/domain';
import { formatKg, formatNairobiTime } from '../../utils/formatters';
import {
  MovementHandoverTracker,
  ProductionRequestTracker,
} from '../guided/HandoverTracker';

function defaultNeededByValue(): string {
  const d = new Date(Date.now() + 2 * 60 * 60 * 1000 + 3 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 16);
}

export function ProductionStoreOrdersPanel() {
  const {
    role,
    products,
    coldRooms,
    branches,
    stockBatches,
    productionRequests,
    storeMovements,
    createProductionRequest,
    resubmitProductionRequest,
    sendFromProduction,
    openDocument,
  } = useVictoriaStore();

  const canManageProd = role === 'production' || role === 'ops' || role === 'admin';
  const productById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const hqBranchIds = useMemo(
    () => new Set(branches.filter((b) => b.isCentralPlant).map((b) => b.id)),
    [branches]
  );
  const hqColdRooms = useMemo(
    () => coldRooms.filter((cr) => hqBranchIds.size === 0 || hqBranchIds.has(cr.branchId)),
    [coldRooms, hqBranchIds]
  );
  const prodBatches = useMemo(
    () =>
      stockBatches.filter(
        (b) => b.locationStage === 'PRODUCTION' && b.remainingKg - b.reservedKg > 0.01
      ),
    [stockBatches]
  );
  const myReturns = useMemo(
    () =>
      storeMovements
        .filter((m) => m.movementType === 'PRODUCTION_TO_STORE')
        .slice(0, 8),
    [storeMovements]
  );

  // Request Stock modal (B1)
  const [reqOpen, setReqOpen] = useState(false);
  const [editingReq, setEditingReq] = useState<ProductionStockRequest | null>(null);
  const [reqProductId, setReqProductId] = useState('');
  const [reqKg, setReqKg] = useState('');
  const [reqPurpose, setReqPurpose] = useState('');
  const [reqNeededBy, setReqNeededBy] = useState('');
  const [reqNotes, setReqNotes] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Return Meat to Store modal (B4)
  const [retOpen, setRetOpen] = useState(false);
  const [retBatchId, setRetBatchId] = useState('');
  const [retKg, setRetKg] = useState('');
  const [retReason, setRetReason] = useState<ProductionReturnReason>('DAMAGED');
  const [retColdRoomId, setRetColdRoomId] = useState('');
  const [retNotes, setRetNotes] = useState('');

  const openNewRequest = () => {
    setErr(null);
    setEditingReq(null);
    const defaultRaw = products.find((p) => p.isRawInput) ?? products[0];
    setReqProductId(defaultRaw?.id ?? '');
    setReqKg('');
    setReqPurpose('');
    setReqNeededBy(defaultNeededByValue());
    setReqNotes('');
    setReqOpen(true);
  };

  const openFixRequest = (req: ProductionStockRequest) => {
    setErr(null);
    setEditingReq(req);
    setReqProductId(req.productId);
    setReqKg(String(req.requestedKg));
    setReqPurpose(req.purpose);
    setReqNeededBy(new Date(new Date(req.neededBy).getTime() + 3 * 3600_000).toISOString().slice(0, 16));
    setReqNotes(req.notes ?? '');
    setReqOpen(true);
  };

  const handleRequestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    const kg = Number(reqKg);
    if (!Number.isFinite(kg) || kg <= 0) {
      setErr('Enter a valid weight in kg.');
      return;
    }
    const isoNeededBy = `${reqNeededBy}:00+03:00`;
    setBusy(true);
    try {
      const res = editingReq
        ? await resubmitProductionRequest({
            requestId: editingReq.id,
            requestedKg: kg,
            purpose: reqPurpose.trim(),
            neededBy: isoNeededBy,
            notes: reqNotes.trim() || undefined,
          })
        : await createProductionRequest({
            productId: reqProductId,
            requestedKg: kg,
            purpose: reqPurpose.trim(),
            neededBy: isoNeededBy,
            notes: reqNotes.trim() || undefined,
          });
      if (!res.ok) {
        setErr(res.message);
      } else {
        setReqOpen(false);
        setEditingReq(null);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleReturnSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    const kg = Number(retKg);
    if (!retBatchId || !Number.isFinite(kg) || kg <= 0) {
      setErr('Pick a Production batch and enter a valid weight in kg.');
      return;
    }
    const isUnusable = retReason === 'DAMAGED' || retReason === 'SPOILED';
    setBusy(true);
    try {
      const res = await sendFromProduction({
        batchId: retBatchId,
        quantityKg: kg,
        destination: 'STORE',
        returnReason: retReason,
        toColdRoomId: isUnusable ? undefined : retColdRoomId || hqColdRooms[0]?.id,
        notes: retNotes.trim() || undefined,
      });
      if (!res.ok) {
        setErr(res.message);
      } else {
        setRetOpen(false);
        setRetNotes('');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <section id="production-store-orders" className="space-y-4">
      {/* Top Action Bar */}
      <div className="vb-card rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--vb-accent)]">
            Production &harr; Store Handover
          </div>
          <h3 className="text-base sm:text-lg font-extrabold text-[var(--vb-text)]">
            Order Meat From Store or Return Damaged / Unused Meat
          </h3>
          <p className="text-xs text-[var(--vb-text-muted)]">
            Step 1: Order stock from Store &rarr; Step 2: Store approves &amp; issues &rarr; Step 3: You confirm receipt. Any damaged, spoiled, or excess meat returns to Store for inspection.
          </p>
        </div>
        {canManageProd && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={openNewRequest}
              className="px-4 py-2.5 rounded-xl bg-[var(--vb-accent)] text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm"
            >
              <Plus className="w-4 h-4" /> Order Stock From Store
            </button>
            <button
              type="button"
              disabled={prodBatches.length === 0}
              onClick={() => {
                setErr(null);
                setRetBatchId(prodBatches[0]?.id ?? '');
                setRetKg('');
                setRetReason('DAMAGED');
                setRetColdRoomId(hqColdRooms[0]?.id ?? '');
                setRetNotes('');
                setRetOpen(true);
              }}
              className="px-4 py-2.5 rounded-xl border border-[var(--vb-warning)]/40 bg-[var(--vb-warning-soft)] hover:bg-[var(--vb-warning-soft)] text-[var(--vb-warning)] text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-45"
            >
              <RotateCcw className="w-4 h-4" /> Return Damaged / Unused Meat
            </button>
          </div>
        )}
      </div>

      {/* Production Stock Requests List (B1/B2/B3) */}
      {productionRequests.length > 0 && (
        <div className="vb-card rounded-2xl p-4 sm:p-5 space-y-2.5">
          <h4 className="text-sm font-extrabold text-[var(--vb-text)]">
            My Stock Requests to Store ({productionRequests.length})
          </h4>
          {productionRequests.slice(0, 8).map((req) => {
            const prod = productById.get(req.productId);
            return (
              <div
                key={req.id}
                className="rounded-2xl border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] text-[var(--vb-text)] p-3.5 space-y-2"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-extrabold text-[var(--vb-accent)]">
                        {req.requestCode}
                      </span>
                      <span className="text-sm font-extrabold text-[var(--vb-text)]">
                        {prod?.name ?? req.productId} — {formatKg(req.requestedKg)}
                      </span>
                      {req.status === 'PENDING_STORE_REVIEW' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--vb-warning-soft)] text-[var(--vb-warning)] text-[10px] font-bold">
                          <Clock className="w-3 h-3" /> Waiting for Store approval
                        </span>
                      )}
                      {req.status === 'SENT_BACK_TO_PRODUCTION' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--vb-danger-soft)] text-[var(--vb-danger)] text-[10px] font-bold">
                          <AlertTriangle className="w-3 h-3" /> Sent Back by Store
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[var(--vb-text-muted)] mt-0.5">
                      Purpose: <strong>{req.purpose}</strong> · Needed by:{' '}
                      <strong>{formatNairobiTime(req.neededBy)}</strong>
                    </p>
                    {req.rejectionReason && (
                      <p className="text-xs text-[var(--vb-danger)] font-semibold mt-1">
                        Store wrote: &ldquo;{req.rejectionReason}&rdquo;
                      </p>
                    )}
                    {req.reviewComment && !req.rejectionReason && (
                      <p className="text-xs text-[var(--vb-success)] font-semibold mt-1">
                        Store note: &ldquo;{req.reviewComment}&rdquo;
                      </p>
                    )}
                  </div>
                  {canManageProd && req.status === 'SENT_BACK_TO_PRODUCTION' && (
                    <button
                      type="button"
                      onClick={() => openFixRequest(req)}
                      className="px-3 py-1.5 rounded-xl bg-[var(--vb-accent)] text-white text-xs font-bold inline-flex items-center gap-1"
                    >
                      <Send className="w-3.5 h-3.5" /> Fix &amp; Send Again
                    </button>
                  )}
                </div>
                <ProductionRequestTracker req={req} />
              </div>
            );
          })}
        </div>
      )}

      {/* Recent Returns to Store (B4/B5 + OPT-3) */}
      {myReturns.length > 0 && (
        <div className="vb-card rounded-2xl p-4 sm:p-5 space-y-2.5">
          <h4 className="text-sm font-extrabold text-[var(--vb-text)]">
            Meat Returns Sent to Store ({myReturns.length})
          </h4>
          {myReturns.map((m) => {
            const prod = productById.get(m.productId);
            return (
              <div
                key={m.id}
                className="rounded-xl border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] text-[var(--vb-text)] p-3 space-y-1.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <span className="font-mono font-extrabold text-[var(--vb-accent)]">
                      {m.movementCode}
                    </span>{' '}
                    <strong>
                      {prod?.name ?? m.productId} ({formatKg(m.quantityKg)})
                    </strong>{' '}
                    ·{' '}
                    <span className="font-bold">
                      {(m.returnReason ?? 'EXCESS_UNUSED').replace(/_/g, ' ')}
                    </span>
                    <div className="text-[11px] text-[var(--vb-text-muted)]">
                      Sent {formatNairobiTime(m.createdAt)}
                      {m.inspectionOutcome
                        ? ` · Store inspected: ${formatKg(m.usableKg ?? 0)} usable, ${formatKg(m.lossKg ?? 0)} loss`
                        : ' · Waiting for Store inspection'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => openDocument({ kind: 'production_return_note', movementId: m.id })}
                    className="px-2.5 py-1 rounded-lg border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] text-[var(--vb-text)] text-[11px] font-bold inline-flex items-center gap-1"
                  >
                    <Printer className="w-3 h-3" /> Return Note
                  </button>
                </div>
                <MovementHandoverTracker mov={m} />
              </div>
            );
          })}
        </div>
      )}

      {/* Request Stock Modal (B1) */}
      {reqOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleRequestSubmit}
            className="w-full max-w-md rounded-2xl bg-[var(--vb-panel-solid)] border border-[var(--vb-line-strong)] shadow-2xl p-5 space-y-3.5"
          >
            <div className="flex items-center justify-between border-b border-[var(--vb-line-strong)] pb-3">
              <h4 className="text-base font-extrabold text-[var(--vb-text)]">
                {editingReq ? `Fix & Re-Send ${editingReq.requestCode}` : 'Order Stock From Store'}
              </h4>
              <button type="button" onClick={() => setReqOpen(false)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            {err && (
              <div className="rounded-xl bg-[var(--vb-danger-soft)] border border-[var(--vb-task-red-border)] px-3 py-2 text-xs font-semibold text-[var(--vb-danger)]">
                {err}
              </div>
            )}
            <div>
              <label className="block text-[11px] font-bold text-[var(--vb-text-muted)] mb-1">
                Meat Item *
              </label>
              <select
                required
                disabled={Boolean(editingReq)}
                value={reqProductId}
                onChange={(e) => setReqProductId(e.target.value)}
                className="w-full rounded-xl border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] text-[var(--vb-text)] px-3 py-2 text-xs font-semibold"
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.sku})
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-[var(--vb-text-muted)] mb-1">
                  Weight Needed (kg) *
                </label>
                <input
                  type="number"
                  step="0.1"
                  min="0.1"
                  required
                  value={reqKg}
                  onChange={(e) => setReqKg(e.target.value)}
                  placeholder="e.g. 80"
                  className="w-full rounded-xl border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] text-[var(--vb-text)] px-3 py-2 text-xs font-semibold"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-[var(--vb-text-muted)] mb-1">
                  Needed By *
                </label>
                <input
                  type="datetime-local"
                  required
                  value={reqNeededBy}
                  onChange={(e) => setReqNeededBy(e.target.value)}
                  className="w-full rounded-xl border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] text-[var(--vb-text)] px-3 py-2 text-xs font-semibold"
                />
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-[var(--vb-text-muted)] mb-1">
                Purpose *
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Afternoon hotel steak & mincemeat batch"
                value={reqPurpose}
                onChange={(e) => setReqPurpose(e.target.value)}
                className="w-full rounded-xl border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] text-[var(--vb-text)] px-3 py-2 text-xs font-semibold"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-[var(--vb-text-muted)] mb-1">
                Extra Notes (Optional)
              </label>
              <input
                type="text"
                value={reqNotes}
                onChange={(e) => setReqNotes(e.target.value)}
                className="w-full rounded-xl border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] text-[var(--vb-text)] px-3 py-2 text-xs font-semibold"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setReqOpen(false)}
                className="px-4 py-2 rounded-xl border border-[var(--vb-line-strong)] text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 rounded-xl bg-[var(--vb-accent)] text-white text-xs font-bold"
              >
                {busy ? 'Sending...' : 'Send Request to Store'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Return Damaged / Spoiled / Excess Meat Modal (B4) */}
      {retOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleReturnSubmit}
            className="w-full max-w-md rounded-2xl bg-[var(--vb-panel-solid)] border border-[var(--vb-line-strong)] shadow-2xl p-5 space-y-3.5"
          >
            <div className="flex items-center justify-between border-b border-[var(--vb-line-strong)] pb-3">
              <h4 className="text-base font-extrabold text-[var(--vb-text)]">
                Return Meat to Store for Inspection
              </h4>
              <button type="button" onClick={() => setRetOpen(false)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            {err && (
              <div className="rounded-xl bg-[var(--vb-danger-soft)] border border-[var(--vb-task-red-border)] px-3 py-2 text-xs font-semibold text-[var(--vb-danger)]">
                {err}
              </div>
            )}
            <div>
              <label className="block text-[11px] font-bold text-[var(--vb-text-muted)] mb-1">
                Production Floor Batch *
              </label>
              <select
                required
                value={retBatchId}
                onChange={(e) => setRetBatchId(e.target.value)}
                className="w-full rounded-xl border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] text-[var(--vb-text)] px-3 py-2 text-xs font-semibold"
              >
                {prodBatches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.batchCode} · {productById.get(b.productId)?.name} (
                    {formatKg(b.remainingKg - b.reservedKg)} free)
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-[var(--vb-text-muted)] mb-1">
                  Return Reason *
                </label>
                <select
                  value={retReason}
                  onChange={(e) => setRetReason(e.target.value as ProductionReturnReason)}
                  className="w-full rounded-xl border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] text-[var(--vb-text)] px-3 py-2 text-xs font-semibold"
                >
                  <option value="DAMAGED">Damaged Meat</option>
                  <option value="SPOILED">Spoiled / Unusable</option>
                  <option value="EXCESS_UNUSED">Unused / Excess Meat</option>
                  <option value="FINISHED_GOODS">Packed Finished Cuts</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-[var(--vb-text-muted)] mb-1">
                  Weight (kg) *
                </label>
                <input
                  type="number"
                  step="0.1"
                  min="0.1"
                  required
                  value={retKg}
                  onChange={(e) => setRetKg(e.target.value)}
                  className="w-full rounded-xl border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] text-[var(--vb-text)] px-3 py-2 text-xs font-semibold"
                />
              </div>
            </div>
            {retReason !== 'DAMAGED' && retReason !== 'SPOILED' && (
              <div>
                <label className="block text-[11px] font-bold text-[var(--vb-text-muted)] mb-1">
                  Store Cold Room *
                </label>
                <select
                  required
                  value={retColdRoomId}
                  onChange={(e) => setRetColdRoomId(e.target.value)}
                  className="w-full rounded-xl border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] text-[var(--vb-text)] px-3 py-2 text-xs font-semibold"
                >
                  {hqColdRooms.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label className="block text-[11px] font-bold text-[var(--vb-text-muted)] mb-1">
                Notes for Store Inspection *
              </label>
              <textarea
                rows={2}
                required
                placeholder="Explain condition of meat (e.g. bruised shoulder, unused excess cuts)..."
                value={retNotes}
                onChange={(e) => setRetNotes(e.target.value)}
                className="w-full rounded-xl border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] text-[var(--vb-text)] px-3 py-2 text-xs font-semibold"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRetOpen(false)}
                className="px-4 py-2 rounded-xl border border-[var(--vb-line-strong)] text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 rounded-xl bg-amber-700 text-white text-xs font-bold"
              >
                {busy ? 'Sending...' : 'Send Return to Store'}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}

