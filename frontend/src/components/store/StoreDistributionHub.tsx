import {
  AlertTriangle,
  ArrowRight,
  Building2,
  Check,
  Clock,
  Factory,
  PackageCheck,
  Printer,
  RotateCcw,
  ShoppingBag,
  Truck,
  X,
  XCircle,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useVictoriaStore } from '../../store/storeContext';
import type {
  ProductionStockRequest,
  ReturnInspectionOutcome,
  StoreMovement,
} from '../../types/domain';
import { formatKg, formatNairobiTime } from '../../utils/formatters';
import {
  MovementHandoverTracker,
  ProductionRequestTracker,
} from '../guided/HandoverTracker';

export function StoreDistributionHub() {
  const {
    role,
    branches,
    coldRooms,
    products,
    stockBatches,
    orders,
    customers,
    productionRequests,
    storeMovements,
    decideProductionRequest,
    issueToProduction,
    dispatchStoreToButchery,
    dispatchStoreToOrder,
    receiveStoreMovement,
    rejectStoreMovement,
    openDocument,
  } = useVictoriaStore();

  const canOperateStore = role === 'store' || role === 'ops' || role === 'admin';

  // Store cold rooms & batches ONLY (includes single Gilgil Main Cold Room when isStoreHub=true, never retail-only counter batches!)
  const hqBranchIds = useMemo(
    () => new Set(branches.filter((b) => b.isCentralPlant).map((b) => b.id)),
    [branches]
  );
  const hqColdRooms = useMemo(
    () =>
      coldRooms.filter(
        (cr) =>
          cr.active !== false &&
          (cr.isStoreHub || hqBranchIds.size === 0 || hqBranchIds.has(cr.branchId))
      ),
    [coldRooms, hqBranchIds]
  );
  const hqColdRoomIds = useMemo(
    () => new Set(hqColdRooms.map((cr) => cr.id)),
    [hqColdRooms]
  );
  const dispatchableStoreBatches = useMemo(
    () =>
      stockBatches.filter((b) => {
        if (b.locationStage && b.locationStage !== 'STORE') return false;
        const free = b.remainingKg - b.reservedKg;
        if (free <= 0.01) return false;
        if (hqColdRoomIds.has(b.coldRoomId)) return true;
        if (hqBranchIds.size > 0 && !hqBranchIds.has(b.branchId)) return false;
        return true;
      }),
    [stockBatches, hqColdRoomIds, hqBranchIds]
  );

  const retailBranches = useMemo(
    () => branches.filter((b) => !b.isCentralPlant && b.retailStatus === 'ACTIVE'),
    [branches]
  );
  const activeOrdersForStore = useMemo(
    () => orders.filter((o) => o.status === 'approved' || o.status === 'packing'),
    [orders]
  );

  const pendingProdReqs = useMemo(
    () => productionRequests.filter((r) => r.status === 'PENDING_STORE_REVIEW'),
    [productionRequests]
  );
  const approvedProdReqs = useMemo(
    () =>
      productionRequests.filter(
        (r) => r.status === 'APPROVED' || r.status === 'PARTIALLY_FULFILLED'
      ),
    [productionRequests]
  );
  const pendingReturnsFromProd = useMemo(
    () =>
      storeMovements.filter(
        (m) => m.movementType === 'PRODUCTION_TO_STORE' && m.status === 'pending'
      ),
    [storeMovements]
  );
  const recentStoreDispatches = useMemo(
    () =>
      storeMovements
        .filter(
          (m) =>
            m.movementType === 'STORE_TO_BUTCHERY' ||
            m.movementType === 'STORE_TO_PRODUCTION' ||
            m.movementType === 'STORE_TO_ORDER'
        )
        .slice(0, 12),
    [storeMovements]
  );

  const productById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const branchById = useMemo(() => new Map(branches.map((b) => [b.id, b])), [branches]);
  const orderById = useMemo(() => new Map(orders.map((o) => [o.id, o])), [orders]);
  const customerById = useMemo(() => new Map(customers.map((c) => [c.id, c])), [customers]);

  const freeStoreKgByProduct = useMemo(() => {
    const map = new Map<string, number>();
    for (const b of dispatchableStoreBatches) {
      map.set(b.productId, (map.get(b.productId) ?? 0) + Math.max(0, b.remainingKg - b.reservedKg));
    }
    return map;
  }, [dispatchableStoreBatches]);

  // Modal states
  const [dispatchMode, setDispatchMode] = useState<'BUTCHERY' | 'PRODUCTION' | 'ORDER' | null>(null);
  const [linkedReq, setLinkedReq] = useState<ProductionStockRequest | null>(null);
  const [batchId, setBatchId] = useState('');
  const [targetBranchId, setTargetBranchId] = useState('');
  const [targetOrderId, setTargetOrderId] = useState('');
  const [qtyKg, setQtyKg] = useState('');
  const [notes, setNotes] = useState('');
  const [modalErr, setModalErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [rejectReturnMode, setRejectReturnMode] = useState(false);
  const [rejectReturnReason, setRejectReturnReason] = useState('');

  // Review Production Request modal
  const [reviewReq, setReviewReq] = useState<ProductionStockRequest | null>(null);
  const [reviewDecision, setReviewDecision] = useState<'APPROVE' | 'PARTIAL_APPROVE' | 'SEND_BACK' | 'REJECT'>('APPROVE');
  const [reviewPartialKg, setReviewPartialKg] = useState('');
  const [reviewNote, setReviewNote] = useState('');

  // Inspect Return modal (B5)
  const [inspectMov, setInspectMov] = useState<StoreMovement | null>(null);
  const [inspectOutcome, setInspectOutcome] = useState<ReturnInspectionOutcome>('RESTOCK_USABLE');
  const [inspectRoomId, setInspectRoomId] = useState('');
  const [inspectUsableKg, setInspectUsableKg] = useState('');
  const [inspectLossKg, setInspectLossKg] = useState('');
  const [inspectNotes, setInspectNotes] = useState('');

  const openDispatch = (mode: 'BUTCHERY' | 'PRODUCTION' | 'ORDER', req?: ProductionStockRequest) => {
    setModalErr(null);
    setDispatchMode(mode);
    setLinkedReq(req ?? null);
    setNotes('');
    if (req) {
      const matchingBatch = dispatchableStoreBatches.find((b) => b.productId === req.productId);
      setBatchId(matchingBatch?.id ?? '');
      const rem = Math.max(0, Number((req.approvedKg ?? req.requestedKg) - req.issuedKg));
      setQtyKg(rem > 0 ? String(rem) : '');
    } else {
      setBatchId(dispatchableStoreBatches[0]?.id ?? '');
      setQtyKg('');
    }
    setTargetBranchId(retailBranches[0]?.id ?? '');
    setTargetOrderId(activeOrdersForStore[0]?.id ?? '');
  };

  const handleDispatchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalErr(null);
    const kg = Number(qtyKg);
    if (!batchId || !Number.isFinite(kg) || kg <= 0) {
      setModalErr('Pick a Store batch and enter a valid weight in kg.');
      return;
    }
    setBusy(true);
    try {
      let res;
      if (dispatchMode === 'BUTCHERY') {
        if (!targetBranchId) {
          setModalErr('Select the destination Butchery.');
          return;
        }
        res = await dispatchStoreToButchery({
          batchId,
          targetBranchId,
          quantityKg: kg,
          notes: notes.trim() || undefined,
        });
      } else if (dispatchMode === 'ORDER') {
        if (!targetOrderId) {
          setModalErr('Select the Customer Order.');
          return;
        }
        res = await dispatchStoreToOrder({
          batchId,
          targetOrderId,
          quantityKg: kg,
          notes: notes.trim() || undefined,
        });
      } else {
        res = await issueToProduction({
          batchId,
          quantityKg: kg,
          productionRequestId: linkedReq?.id,
          notes: notes.trim() || undefined,
        });
      }
      if (!res.ok) {
        setModalErr(res.message);
      } else {
        setDispatchMode(null);
        setLinkedReq(null);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewReq) return;
    setModalErr(null);
    setBusy(true);
    try {
      const res = await decideProductionRequest({
        requestId: reviewReq.id,
        decision: reviewDecision,
        approvedKg: reviewDecision === 'PARTIAL_APPROVE' ? Number(reviewPartialKg) : undefined,
        reason:
          reviewDecision === 'SEND_BACK' || reviewDecision === 'REJECT'
            ? reviewNote.trim()
            : undefined,
        comment:
          reviewDecision === 'APPROVE' || reviewDecision === 'PARTIAL_APPROVE'
            ? reviewNote.trim() || undefined
            : undefined,
      });
      if (!res.ok) {
        setModalErr(res.message);
      } else {
        setReviewReq(null);
        setReviewNote('');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleInspectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inspectMov) return;
    setModalErr(null);
    setBusy(true);
    try {
      const res = await receiveStoreMovement(
        inspectMov.id,
        inspectOutcome === 'WRITE_OFF_LOSS' ? undefined : inspectRoomId || hqColdRooms[0]?.id,
        inspectNotes.trim() || undefined,
        {
          inspectionOutcome: inspectOutcome,
          usableKg:
            inspectOutcome === 'PARTIAL_SPLIT'
              ? Number(inspectUsableKg)
              : inspectOutcome === 'RESTOCK_USABLE'
                ? inspectMov.quantityKg
                : 0,
          lossKg:
            inspectOutcome === 'PARTIAL_SPLIT'
              ? Number(inspectLossKg)
              : inspectOutcome === 'WRITE_OFF_LOSS'
                ? inspectMov.quantityKg
                : 0,
          inspectionNotes: inspectNotes.trim() || undefined,
        }
      );
      if (!res.ok) {
        setModalErr(res.message);
      } else {
        setInspectMov(null);
      }
    } finally {
      setBusy(false);
    }
  };

  const openInspectModal = (mov: StoreMovement) => {
    setModalErr(null);
    setInspectMov(mov);
    const isUnusable = mov.returnReason === 'DAMAGED' || mov.returnReason === 'SPOILED';
    setInspectOutcome(isUnusable ? 'WRITE_OFF_LOSS' : 'RESTOCK_USABLE');
    setInspectRoomId(mov.toColdRoomId || hqColdRooms[0]?.id || '');
    setInspectUsableKg(isUnusable ? '0' : String(mov.quantityKg));
    setInspectLossKg(isUnusable ? String(mov.quantityKg) : '0');
    setInspectNotes('');
  };

  return (
    <section id="store-distribution-hub" className="space-y-4">
      {/* 3-Destination Store Distribution Bar (A1, A2, A3) */}
      <div className="vb-card rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--vb-accent)]">
              Store Stock Distribution (3 Destinations)
            </div>
            <h3 className="text-base sm:text-lg font-extrabold text-[var(--vb-text)]">
              Send Meat From Store to Butcheries, Production, or Customer Orders
            </h3>
            <p className="text-xs text-[var(--vb-text-muted)]">
              Store stock reduces immediately when you dispatch. The receiving side must confirm receipt before their stock increases.
            </p>
          </div>
        </div>

        {canOperateStore && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <button
              type="button"
              onClick={() => openDispatch('BUTCHERY')}
              className="rounded-2xl border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] text-[var(--vb-text)] hover:bg-[var(--vb-panel-hover)] p-4 text-left transition shadow-xs group"
            >
              <div className="flex items-center justify-between">
                <span className="w-9 h-9 rounded-xl bg-[var(--vb-danger-soft)] text-[var(--vb-accent)] flex items-center justify-center">
                  <Building2 className="w-5 h-5" />
                </span>
                <ArrowRight className="w-4 h-4 text-[var(--vb-text-muted)] group-hover:translate-x-0.5 transition" />
              </div>
              <div className="text-sm font-extrabold text-[var(--vb-text)] mt-2.5">
                1. Send to Butchery
              </div>
              <div className="text-xs text-[var(--vb-text-muted)] mt-0.5">
                Gilgil Main Butchery, Nakuru Flagship &amp; outlets ({retailBranches.length} branch
                {retailBranches.length === 1 ? '' : 'es'})
              </div>
            </button>

            <button
              type="button"
              onClick={() => openDispatch('PRODUCTION')}
              className="rounded-2xl border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] text-[var(--vb-text)] hover:bg-[var(--vb-panel-hover)] p-4 text-left transition shadow-xs group"
            >
              <div className="flex items-center justify-between">
                <span className="w-9 h-9 rounded-xl bg-[var(--vb-warning-soft)] text-[var(--vb-warning)] flex items-center justify-center">
                  <Factory className="w-5 h-5" />
                </span>
                <ArrowRight className="w-4 h-4 text-[var(--vb-text-muted)] group-hover:translate-x-0.5 transition" />
              </div>
              <div className="text-sm font-extrabold text-[var(--vb-text)] mt-2.5">
                2. Send to Production
              </div>
              <div className="text-xs text-[var(--vb-text-muted)] mt-0.5">
                Issue meat to cutting room ({pendingProdReqs.length} request waiting ·{' '}
                {approvedProdReqs.length} approved to issue)
              </div>
            </button>

            <button
              type="button"
              onClick={() => openDispatch('ORDER')}
              className="rounded-2xl border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] text-[var(--vb-text)] hover:bg-[var(--vb-panel-hover)] p-4 text-left transition shadow-xs group"
            >
              <div className="flex items-center justify-between">
                <span className="w-9 h-9 rounded-xl bg-[var(--vb-success-soft)] text-[var(--vb-success)] flex items-center justify-center">
                  <ShoppingBag className="w-5 h-5" />
                </span>
                <ArrowRight className="w-4 h-4 text-[var(--vb-text-muted)] group-hover:translate-x-0.5 transition" />
              </div>
              <div className="text-sm font-extrabold text-[var(--vb-text)] mt-2.5">
                3. Send to Customer Order
              </div>
              <div className="text-xs text-[var(--vb-text-muted)] mt-0.5">
                Hotels, Naivas, Quickmart, NYS ({activeOrdersForStore.length} open order
                {activeOrdersForStore.length === 1 ? '' : 's'})
              </div>
            </button>
          </div>
        )}
      </div>

      {/* B2: Production Stock Requests Inbox */}
      {productionRequests.length > 0 && (
        <div id="store-production-requests" className="vb-card rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-extrabold text-[var(--vb-text)]">
                Meat Requests From Production ({pendingProdReqs.length} waiting review ·{' '}
                {approvedProdReqs.length} ready to issue)
              </h4>
              <p className="text-xs text-[var(--vb-text-muted)]">
                Check Store stock before approving, partly fulfilling, sending back, or rejecting with a reason.
              </p>
            </div>
          </div>

          <div className="space-y-2.5">
            {productionRequests.slice(0, 8).map((req) => {
              const prod = productById.get(req.productId);
              const freeKg = freeStoreKgByProduct.get(req.productId) ?? 0;
              const remainingToIssue = Math.max(
                0,
                Number(((req.approvedKg ?? req.requestedKg) - req.issuedKg).toFixed(2))
              );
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
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[var(--vb-bg-elevated)]">
                          {req.status.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <p className="text-xs text-[var(--vb-text-muted)] mt-0.5">
                        Purpose: <strong>{req.purpose}</strong> · Needed by:{' '}
                        <strong>{formatNairobiTime(req.neededBy)}</strong> · By {req.requestedByName}
                      </p>
                      <p className="text-[11px] font-semibold mt-0.5 text-[var(--vb-success)]">
                        Free in Store right now: {formatKg(freeKg)}
                        {req.approvedKg != null
                          ? ` · Approved: ${formatKg(req.approvedKg)} · Issued: ${formatKg(req.issuedKg)}`
                          : ''}
                      </p>
                      {req.rejectionReason && (
                        <p className="text-xs text-[var(--vb-danger)] font-semibold mt-1">
                          Reason: &ldquo;{req.rejectionReason}&rdquo;
                        </p>
                      )}
                    </div>

                    {canOperateStore && (
                      <div className="flex flex-wrap gap-1.5">
                        {req.status === 'PENDING_STORE_REVIEW' && (
                          <button
                            type="button"
                            onClick={() => {
                              setModalErr(null);
                              setReviewReq(req);
                              setReviewDecision(freeKg >= req.requestedKg ? 'APPROVE' : 'PARTIAL_APPROVE');
                              setReviewPartialKg(
                                freeKg > 0 ? String(Math.min(freeKg, req.requestedKg - 1)) : ''
                              );
                              setReviewNote('');
                            }}
                            className="px-3 py-1.5 rounded-xl bg-[var(--vb-accent)] text-white text-xs font-bold"
                          >
                            Review Request
                          </button>
                        )}
                        {(req.status === 'APPROVED' || req.status === 'PARTIALLY_FULFILLED') &&
                          remainingToIssue > 0 && (
                            <button
                              type="button"
                              onClick={() => openDispatch('PRODUCTION', req)}
                              className="px-3 py-1.5 rounded-xl bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1"
                            >
                              <Truck className="w-3.5 h-3.5" />
                              Issue {formatKg(remainingToIssue)} Now
                            </button>
                          )}
                      </div>
                    )}
                  </div>
                  <ProductionRequestTracker req={req} />
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* B5: Inspect Returned Meat From Production (Usable vs Damaged/Spoiled Write-Off) */}
      {pendingReturnsFromProd.length > 0 && (
        <div id="store-inspect-returns" className="vb-card rounded-2xl p-4 sm:p-5 border-2 border-[var(--vb-warning)]/40 space-y-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-[var(--vb-warning)]" />
            <div>
              <h4 className="text-sm font-extrabold text-[var(--vb-text)]">
                Returned Meat From Production — Inspect &amp; Decide ({pendingReturnsFromProd.length}{' '}
                waiting)
              </h4>
              <p className="text-xs text-[var(--vb-text-muted)]">
                Inspect each return: put usable meat back into Store stock, or record damaged/spoiled meat as a Loss / Write-Off.
              </p>
            </div>
          </div>

          <div className="space-y-2.5">
            {pendingReturnsFromProd.map((mov) => {
              const prod = productById.get(mov.productId);
              const isDamaged = mov.returnReason === 'DAMAGED' || mov.returnReason === 'SPOILED';
              return (
                <div
                  key={mov.id}
                  className="rounded-2xl border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] text-[var(--vb-text)] p-3.5 space-y-2"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-extrabold text-[var(--vb-accent)]">
                          {mov.movementCode}
                        </span>
                        <span className="text-sm font-extrabold text-[var(--vb-text)]">
                          {prod?.name ?? mov.productId} · {formatKg(mov.quantityKg)}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            isDamaged
                              ? 'bg-[var(--vb-danger-soft)] text-[var(--vb-danger)]'
                              : 'bg-[var(--vb-success-soft)] text-[var(--vb-success)]'
                          }`}
                        >
                          {(mov.returnReason ?? 'EXCESS_UNUSED').replace(/_/g, ' ')}
                        </span>
                      </div>
                      <p className="text-xs text-[var(--vb-text-muted)] mt-0.5">
                        Returned by {mov.createdByName} on {formatNairobiTime(mov.createdAt)}
                        {mov.notes ? ` · Note: "${mov.notes}"` : ''}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => openDocument({ kind: 'production_return_note', movementId: mov.id })}
                        className="px-2.5 py-1.5 rounded-xl border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] text-[var(--vb-text)] text-xs font-bold inline-flex items-center gap-1"
                      >
                        <Printer className="w-3.5 h-3.5" /> Return Note
                      </button>
                      {canOperateStore && (
                        <button
                          type="button"
                          onClick={() => openInspectModal(mov)}
                          className="px-3.5 py-1.5 rounded-xl bg-[var(--vb-accent)] text-white text-xs font-bold inline-flex items-center gap-1"
                        >
                          <PackageCheck className="w-3.5 h-3.5" /> Inspect &amp; Confirm
                        </button>
                      )}
                    </div>
                  </div>
                  <MovementHandoverTracker mov={mov} />
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Recent Store Dispatches & Waiting Statuses (OPT-1 + OPT-3) */}
      {recentStoreDispatches.length > 0 && (
        <div className="vb-card rounded-2xl p-4 sm:p-5 space-y-2.5">
          <h4 className="text-sm font-extrabold text-[var(--vb-text)]">
            Recent Store Dispatches &amp; Receipt Status
          </h4>
          <div className="space-y-2">
            {recentStoreDispatches.map((m) => {
              const prod = productById.get(m.productId);
              const destText =
                m.movementType === 'STORE_TO_ORDER'
                  ? `Order ${orderById.get(m.targetOrderId ?? '')?.orderNumber ?? m.targetOrderId ?? ''}`
                  : m.movementType === 'STORE_TO_BUTCHERY'
                    ? branchById.get(m.targetBranchId ?? '')?.name ?? 'Butchery'
                    : 'Production Floor';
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
                      <strong className="text-[var(--vb-text)]">
                        {prod?.name ?? m.productId} ({formatKg(m.quantityKg)})
                      </strong>{' '}
                      &rarr; <strong>{destText}</strong>
                      <div className="text-[11px] text-[var(--vb-text-muted)]">
                        Sent by {m.createdByName} · {formatNairobiTime(m.createdAt)}
                        {m.receivedByName ? ` · Confirmed by ${m.receivedByName}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {m.status === 'pending' ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[var(--vb-warning-soft)] text-[var(--vb-warning)] text-[10px] font-bold">
                          <Clock className="w-3 h-3" /> Waiting for {destText}
                        </span>
                      ) : m.status === 'completed' ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[var(--vb-success-soft)] text-[var(--vb-success)] text-[10px] font-bold">
                          <Check className="w-3 h-3" /> Confirmed
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[var(--vb-danger-soft)] text-[var(--vb-danger)] text-[10px] font-bold">
                          <XCircle className="w-3 h-3" /> Rejected
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => openDocument({ kind: 'store_dispatch_note', movementId: m.id })}
                        className="px-2.5 py-1 rounded-lg border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] text-[var(--vb-text)] text-[11px] font-bold inline-flex items-center gap-1"
                      >
                        <Printer className="w-3 h-3" /> Print Note
                      </button>
                    </div>
                  </div>
                  <MovementHandoverTracker mov={m} />
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Dispatch Modal (A1 / A2 / A3) */}
      {dispatchMode && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleDispatchSubmit}
            className="w-full max-w-lg rounded-2xl bg-[var(--vb-panel-solid)] border border-[var(--vb-line-strong)] shadow-2xl p-5 space-y-3.5"
          >
            <div className="flex items-center justify-between border-b border-[var(--vb-line-strong)] pb-3">
              <h4 className="text-base font-extrabold text-[var(--vb-text)]">
                {dispatchMode === 'BUTCHERY'
                  ? 'Dispatch Stock From Store to Butchery'
                  : dispatchMode === 'ORDER'
                    ? 'Dispatch Stock From Store to Customer Order'
                    : linkedReq
                      ? `Issue Stock for ${linkedReq.requestCode}`
                      : 'Dispatch Stock From Store to Production'}
              </h4>
              <button type="button" onClick={() => setDispatchMode(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>

            {modalErr && (
              <div className="rounded-xl bg-[var(--vb-danger-soft)] border border-[var(--vb-task-red-border)] px-3 py-2 text-xs font-semibold text-[var(--vb-danger)]">
                {modalErr}
              </div>
            )}

            {dispatchMode === 'BUTCHERY' && (
              <div>
                <label className="block text-[11px] font-bold text-[var(--vb-text-muted)] mb-1">
                  Destination Butchery Outlet *
                </label>
                <select
                  required
                  value={targetBranchId}
                  onChange={(e) => setTargetBranchId(e.target.value)}
                  className="w-full rounded-xl border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] text-[var(--vb-text)] px-3 py-2 text-xs font-semibold"
                >
                  {retailBranches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.city})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {dispatchMode === 'ORDER' && (
              <div>
                <label className="block text-[11px] font-bold text-[var(--vb-text-muted)] mb-1">
                  Customer Order (Hotels, Naivas, Quickmart, NYS) *
                </label>
                <select
                  required
                  value={targetOrderId}
                  onChange={(e) => setTargetOrderId(e.target.value)}
                  className="w-full rounded-xl border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] text-[var(--vb-text)] px-3 py-2 text-xs font-semibold"
                >
                  {activeOrdersForStore.map((o) => {
                    const cust = customerById.get(o.customerId);
                    return (
                      <option key={o.id} value={o.id}>
                        {o.orderNumber} — {cust?.name ?? 'Customer'} ({o.items.length} item(s))
                      </option>
                    );
                  })}
                </select>
              </div>
            )}

            <div>
              <label className="block text-[11px] font-bold text-[var(--vb-text-muted)] mb-1">
                Central Store Batch (Free Stock) *
              </label>
              <select
                required
                value={batchId}
                onChange={(e) => setBatchId(e.target.value)}
                className="w-full rounded-xl border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] text-[var(--vb-text)] px-3 py-2 text-xs font-semibold"
              >
                {dispatchableStoreBatches
                  .filter((b) => !linkedReq || b.productId === linkedReq.productId)
                  .map((b) => {
                    const prod = productById.get(b.productId);
                    const free = Math.max(0, b.remainingKg - b.reservedKg);
                    return (
                      <option key={b.id} value={b.id}>
                        {b.batchCode} · {prod?.name ?? b.productId} ({formatKg(free)} free)
                      </option>
                    );
                  })}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-[var(--vb-text-muted)] mb-1">
                Weight to Dispatch (kg) *
              </label>
              <input
                type="number"
                step="0.1"
                min="0.1"
                required
                value={qtyKg}
                onChange={(e) => setQtyKg(e.target.value)}
                placeholder="e.g. 50"
                className="w-full rounded-xl border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] text-[var(--vb-text)] px-3 py-2 text-xs font-semibold"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-[var(--vb-text-muted)] mb-1">
                Dispatch Notes (Optional)
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Morning chilled van dispatch"
                className="w-full rounded-xl border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] text-[var(--vb-text)] px-3 py-2 text-xs font-semibold"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDispatchMode(null)}
                className="px-4 py-2 rounded-xl border border-[var(--vb-line-strong)] text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 rounded-xl bg-[var(--vb-accent)] text-white text-xs font-bold disabled:opacity-50"
              >
                {busy ? 'Dispatching...' : 'Dispatch & Reduce Store Stock'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Review Production Stock Request Modal (B2) */}
      {reviewReq && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleReviewSubmit}
            className="w-full max-w-md rounded-2xl bg-[var(--vb-panel-solid)] border border-[var(--vb-line-strong)] shadow-2xl p-5 space-y-3.5"
          >
            <div className="flex items-center justify-between border-b border-[var(--vb-line-strong)] pb-3">
              <h4 className="text-base font-extrabold text-[var(--vb-text)]">
                Review {reviewReq.requestCode}
              </h4>
              <button type="button" onClick={() => setReviewReq(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-[var(--vb-text-muted)]">
              Production asked for <strong>{formatKg(reviewReq.requestedKg)}</strong> of{' '}
              <strong>{productById.get(reviewReq.productId)?.name}</strong>. Free in Store:{' '}
              <strong>{formatKg(freeStoreKgByProduct.get(reviewReq.productId) ?? 0)}</strong>.
            </p>

            {modalErr && (
              <div className="rounded-xl bg-[var(--vb-danger-soft)] border border-[var(--vb-task-red-border)] px-3 py-2 text-xs font-semibold text-[var(--vb-danger)]">
                {modalErr}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ['APPROVE', 'Approve Full'],
                  ['PARTIAL_APPROVE', 'Partly Fulfil'],
                  ['SEND_BACK', 'Send Back'],
                  ['REJECT', 'Reject'],
                ] as const
              ).map(([d, lbl]) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setReviewDecision(d)}
                  className={`py-2 rounded-xl text-xs font-bold border ${
                    reviewDecision === d
                      ? 'bg-[var(--vb-accent)] text-white border-[var(--vb-accent)]'
                      : 'bg-[var(--vb-panel-solid)] text-[var(--vb-text)] border-[var(--vb-line-strong)]'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>

            {reviewDecision === 'PARTIAL_APPROVE' && (
              <div>
                <label className="block text-[11px] font-bold text-[var(--vb-text-muted)] mb-1">
                  Quantity Store Can Supply (kg) *
                </label>
                <input
                  type="number"
                  step="0.1"
                  min="0.1"
                  required
                  value={reviewPartialKg}
                  onChange={(e) => setReviewPartialKg(e.target.value)}
                  className="w-full rounded-xl border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] text-[var(--vb-text)] px-3 py-2 text-xs font-semibold"
                />
              </div>
            )}

            <div>
              <label className="block text-[11px] font-bold text-[var(--vb-text-muted)] mb-1">
                {reviewDecision === 'SEND_BACK' || reviewDecision === 'REJECT'
                  ? 'Reason (Required) *'
                  : 'Comment for Production (Optional)'}
              </label>
              <textarea
                rows={2}
                required={reviewDecision === 'SEND_BACK' || reviewDecision === 'REJECT'}
                value={reviewNote}
                onChange={(e) => setReviewNote(e.target.value)}
                placeholder="Write clear plain-language note..."
                className="w-full rounded-xl border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] text-[var(--vb-text)] px-3 py-2 text-xs font-semibold"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReviewReq(null)}
                className="px-4 py-2 rounded-xl border border-[var(--vb-line-strong)] text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 rounded-xl bg-[var(--vb-accent)] text-white text-xs font-bold"
              >
                Save Decision
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Store Inspect Return Modal (B5) */}
      {inspectMov && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleInspectSubmit}
            className="w-full max-w-lg rounded-2xl bg-[var(--vb-panel-solid)] border border-[var(--vb-line-strong)] shadow-2xl p-5 space-y-3.5"
          >
            <div className="flex items-center justify-between border-b border-[var(--vb-line-strong)] pb-3">
              <h4 className="text-base font-extrabold text-[var(--vb-text)]">
                Inspect Returned Meat — {inspectMov.movementCode} ({formatKg(inspectMov.quantityKg)})
              </h4>
              <button type="button" onClick={() => setInspectMov(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>

            {modalErr && (
              <div className="rounded-xl bg-[var(--vb-danger-soft)] border border-[var(--vb-task-red-border)] px-3 py-2 text-xs font-semibold text-[var(--vb-danger)]">
                {modalErr}
              </div>
            )}

            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  ['RESTOCK_USABLE', 'All Usable (Restock)'],
                  ['WRITE_OFF_LOSS', 'Damaged / Loss Write-Off'],
                  ['PARTIAL_SPLIT', 'Split Usable + Loss'],
                ] as const
              ).map(([o, lbl]) => (
                <button
                  key={o}
                  type="button"
                  onClick={() => setInspectOutcome(o)}
                  className={`py-2 px-2 rounded-xl text-[11px] font-bold border ${
                    inspectOutcome === o
                      ? o === 'WRITE_OFF_LOSS'
                        ? 'bg-rose-700 text-white border-rose-700'
                        : 'bg-[var(--vb-accent)] text-white border-[var(--vb-accent)]'
                      : 'bg-[var(--vb-panel-solid)] text-[var(--vb-text)] border-[var(--vb-line-strong)]'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>

            {inspectOutcome === 'PARTIAL_SPLIT' && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-[var(--vb-success)] mb-1">
                    Usable Weight to Restock (kg) *
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    required
                    value={inspectUsableKg}
                    onChange={(e) => {
                      setInspectUsableKg(e.target.value);
                      const rem = Math.max(0, Number((inspectMov.quantityKg - Number(e.target.value || 0)).toFixed(2)));
                      setInspectLossKg(String(rem));
                    }}
                    className="w-full rounded-xl border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] text-[var(--vb-text)] px-3 py-2 text-xs font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[var(--vb-danger)] mb-1">
                    Unusable Weight to Write Off (kg) *
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    required
                    value={inspectLossKg}
                    onChange={(e) => setInspectLossKg(e.target.value)}
                    className="w-full rounded-xl border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] text-[var(--vb-text)] px-3 py-2 text-xs font-semibold"
                  />
                </div>
              </div>
            )}

            {inspectOutcome !== 'WRITE_OFF_LOSS' && (
              <div>
                <label className="block text-[11px] font-bold text-[var(--vb-text-muted)] mb-1">
                  Store Cold Room for Usable Meat *
                </label>
                <select
                  required
                  value={inspectRoomId}
                  onChange={(e) => setInspectRoomId(e.target.value)}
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
                Inspection Findings / Notes
              </label>
              <textarea
                rows={2}
                value={inspectNotes}
                onChange={(e) => setInspectNotes(e.target.value)}
                placeholder="e.g. Checked odour & temperature; bruised cut written off to Loss Report"
                className="w-full rounded-xl border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] text-[var(--vb-text)] px-3 py-2 text-xs font-semibold"
              />
            </div>

            {rejectReturnMode && (
              <div>
                <label className="block text-[11px] font-bold text-[var(--vb-danger)] mb-1">
                  Reason for rejecting return back to Production
                </label>
                <input
                  type="text"
                  value={rejectReturnReason}
                  onChange={(e) => setRejectReturnReason(e.target.value)}
                  placeholder="Enter at least 3 characters explaining why"
                  className="w-full rounded-xl border border-[var(--vb-task-red-border)] bg-[var(--vb-panel-solid)] text-[var(--vb-text)] px-3 py-2 text-xs font-semibold"
                />
              </div>
            )}

            <div className="flex justify-between items-center gap-2 pt-2">
              {rejectReturnMode ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busy || rejectReturnReason.trim().length < 3}
                    onClick={async () => {
                      setBusy(true);
                      await rejectStoreMovement(inspectMov.id, rejectReturnReason.trim());
                      setBusy(false);
                      setRejectReturnMode(false);
                      setRejectReturnReason('');
                      setInspectMov(null);
                    }}
                    className="px-3 py-2 rounded-xl bg-[var(--vb-danger)] text-white text-xs font-bold disabled:opacity-45"
                  >
                    Confirm Reject Return
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRejectReturnMode(false);
                      setRejectReturnReason('');
                    }}
                    className="px-3 py-2 rounded-xl border border-[var(--vb-line-strong)] text-xs font-bold"
                  >
                    Keep Inspecting
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setRejectReturnMode(true);
                    setRejectReturnReason('');
                  }}
                  className="px-3 py-2 rounded-xl border border-[var(--vb-task-red-border)] text-[var(--vb-danger)] text-xs font-bold inline-flex items-center gap-1"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Reject Return
                </button>
              )}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setRejectReturnMode(false);
                    setInspectMov(null);
                  }}
                  className="px-4 py-2 rounded-xl border border-[var(--vb-line-strong)] text-xs font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 rounded-xl bg-[var(--vb-accent)] text-white text-xs font-bold"
                >
                  {busy ? 'Saving...' : 'Confirm Inspection'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}

