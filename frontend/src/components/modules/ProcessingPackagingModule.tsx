import {
  ArrowRightLeft,
  CheckCircle2,
  ClipboardList,
  Clock,
  PackageCheck,
  Plus,
  Send,
  Store,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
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
import { StepFlowBar, type GuidedStepItem } from '../guided/StepFlowBar';
import { ProductionStoreOrdersPanel } from '../production/ProductionStoreOrdersPanel';
import {
  formatWaitDuration,
  getNairobiTodayKey,
  isSameNairobiDay,
} from '../guided/workTodayBuilder';
import { EmptyState, ModalShell, StatusPill } from '../ui/MotionPrimitives';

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
    guidedFocus,
    clearGuidedFocus,
    getProduct,
    getBranch,
    getCustomer,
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
        (m) =>
          (m.movementType === 'STORE_TO_PRODUCTION' || m.movementType === 'BUTCHERY_TO_PRODUCTION') &&
          m.status === 'pending'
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
        return b.locationStage === 'PRODUCTION';
      }),
    [getProduct, stockBatches]
  );

  const outputProducts = useMemo(() => products.filter((p) => !p.isRawInput), [products]);

  const [inputBatchId, setInputBatchId] = useState('');
  const [inputWeightKg, setInputWeightKg] = useState(100);
  const [trimWasteKg, setTrimWasteKg] = useState(0);
  const [notes, setNotes] = useState('');
  const [outputs, setOutputs] = useState<
    { productId: string; outputWeightKg: number }[]
  >([
    { productId: '', outputWeightKg: 50 },
    { productId: '', outputWeightKg: 45 },
  ]);
  const [formError, setFormError] = useState<string | null>(null);
  const [runBusy, setRunBusy] = useState(false);
  const [keepInProduction, setKeepInProduction] = useState(true);

  const [sendBatch, setSendBatch] = useState<StockBatch | null>(null);
  const [sendDestination, setSendDestination] = useState<'STORE' | 'BUTCHERY' | 'ORDER'>('BUTCHERY');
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

  const openOrders = useMemo(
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
    () => branches.filter((b) => !b.isCentralPlant && b.retailStatus === 'ACTIVE'),
    [branches]
  );
  const effectiveSendColdRoomId = resolveOptionId(sendColdRoomId, coldRooms);
  const effectiveSendBranchId = resolveOptionId(sendBranchId, butcheryBranches.length ? butcheryBranches : branches);
  const effectiveSendOrderId = resolveOptionId(sendOrderId, openOrders);

  const activeRawBatch = rawBatches.find((b) => b.id === inputBatchId) ?? rawBatches[0];
  const effectiveColdRoomId = activeRawBatch?.coldRoomId ?? coldRooms[0]?.id ?? '';
  const resolvedOutputs = useMemo(
    () =>
      outputs.map((out, idx) => ({
        productId: resolveOptionId(out.productId, outputProducts, idx),
        outputWeightKg: out.outputWeightKg,
      })),
    [outputProducts, outputs]
  );

  const liveMetrics = useMemo(() => {
    const outKg = resolvedOutputs.reduce((s, o) => s + (o.outputWeightKg || 0), 0);
    const shrinkKg = Math.max(0, inputWeightKg - outKg - trimWasteKg);
    const rawCostKes = (activeRawBatch?.unitCostPerKg ?? 495) * inputWeightKg;
    return { outKg, shrinkKg, rawCostKes };
  }, [activeRawBatch, inputWeightKg, resolvedOutputs, trimWasteKg]);

  const latestRun = processingRuns[0];

  useEffect(() => {
    if (!guidedFocus) return;
    const { section } = guidedFocus;
    const timer = window.setTimeout(() => {
      if (section === 'accept_from_store') {
        document
          .getElementById('prod-incoming-section')
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else if (section === 'cut_and_pack') {
        if (canManageProd && rawBatches.length > 0) {
          const first = rawBatches[0];
          const free = Math.max(1, Number((first.remainingKg - first.reservedKg).toFixed(2)));
          setInputBatchId(first.id);
          setInputWeightKg(Math.min(100, free));
          setFormError(null);
          setModalOpen(true);
        } else {
          document
            .getElementById('prod-incoming-section')
            ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      } else if (section === 'send_out' || section === 'floor_stock') {
        document
          .getElementById('prod-floor-section')
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      clearGuidedFocus();
    }, 60);
    return () => window.clearTimeout(timer);
  }, [canManageProd, clearGuidedFocus, guidedFocus, rawBatches]);

  const todayKey = getNairobiTodayKey();
  const acceptedToday = storeMovements.filter(
    (m) =>
      m.movementType === 'STORE_TO_PRODUCTION' &&
      m.status === 'completed' &&
      isSameNairobiDay(m.receivedAt ?? m.createdAt, todayKey)
  );
  const runsToday = processingRuns.filter((r) => isSameNairobiDay(r.createdAt, todayKey));
  const sentOutToday = storeMovements.filter(
    (m) =>
      (m.movementType === 'PRODUCTION_TO_STORE' ||
        m.movementType === 'PRODUCTION_TO_BUTCHERY' ||
        m.movementType === 'PRODUCTION_TO_ORDER') &&
      isSameNairobiDay(m.createdAt, todayKey)
  );

  const productionSteps: GuidedStepItem[] = (() => {
    const hasIncoming = pendingIncomingSupplies.length > 0;
    const hasRaw = rawBatches.length > 0;
    const hasFloor = productionFloorBatches.length > 0;
    const firstFinished =
      productionFloorBatches.find((b) => b.sourceType === 'processing') ??
      productionFloorBatches[0];

    const step1: GuidedStepItem = hasIncoming
      ? {
          stepNumber: 1,
          title: 'Accept meat from Store',
          description: 'Check the meat Store gave you and tap Accept meat to move it onto your floor.',
          status: 'current',
          statusNote: `${pendingIncomingSupplies.length} batch waiting (${formatWaitDuration(pendingIncomingSupplies[0].createdAt)})`,
          actionLabel: 'Accept meat from Store',
          onAction: () => {
            document
              .getElementById('prod-incoming-section')
              ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          },
        }
      : acceptedToday.length > 0 || hasFloor
        ? {
            stepNumber: 1,
            title: 'Accept meat from Store',
            description: 'Meat from Store has been confirmed onto the Production floor.',
            status: 'done',
            statusNote:
              acceptedToday.length > 0
                ? `${acceptedToday.length} accepted today`
                : `${productionFloorBatches.length} batch on floor`,
          }
        : {
            stepNumber: 1,
            title: 'Accept meat from Store',
            description: 'Confirm meat released by Store before you start cutting.',
            status: 'locked',
            lockReason: 'Locked: Wait for Store to give meat to Production first.',
          };

    const step2: GuidedStepItem = !hasRaw
      ? {
          stepNumber: 2,
          title: 'Cut & pack meat',
          description: 'Record how many kg you used and what cuts you produced.',
          status: runsToday.length > 0 ? 'done' : 'locked',
          statusNote: runsToday.length > 0 ? `${runsToday.length} log done today` : undefined,
          lockReason:
            runsToday.length > 0
              ? undefined
              : 'Locked: Accept raw meat from Store in Step 1 first.',
        }
      : runsToday.length > 0
        ? {
            stepNumber: 2,
            title: 'Cut & pack meat',
            description: 'Cutting log saved. You can cut more meat whenever needed.',
            status: 'done',
            statusNote: `${runsToday.length} cutting log saved today`,
            actionLabel: canManageProd ? 'Cut more meat' : undefined,
            onAction: canManageProd
              ? () => {
                  setFormError(null);
                  const first = rawBatches[0];
                  if (first) {
                    const free = Math.max(1, Number((first.remainingKg - first.reservedKg).toFixed(2)));
                    setInputBatchId(first.id);
                    setInputWeightKg(Math.min(100, free));
                  }
                  setModalOpen(true);
                }
              : undefined,
          }
        : {
            stepNumber: 2,
            title: 'Cut & pack meat',
            description: 'Weigh what you cut and pack so Store & Butcheries get exact weights.',
            status: hasIncoming ? 'next' : 'current',
            statusNote: `${rawBatches.length} raw batch ready`,
            actionLabel: canManageProd ? 'Cut & pack meat' : undefined,
            onAction: canManageProd
              ? () => {
                  setFormError(null);
                  const first = rawBatches[0];
                  if (first) {
                    const free = Math.max(1, Number((first.remainingKg - first.reservedKg).toFixed(2)));
                    setInputBatchId(first.id);
                    setInputWeightKg(Math.min(100, free));
                  }
                  setModalOpen(true);
                }
              : undefined,
          };

    const step3: GuidedStepItem = !hasFloor
      ? {
          stepNumber: 3,
          title: 'Send finished meat out',
          description: 'Send packed cuts to Butcheries, Customer Orders, or back to Store.',
          status: sentOutToday.length > 0 ? 'done' : 'locked',
          statusNote: sentOutToday.length > 0 ? `${sentOutToday.length} sent today` : undefined,
          lockReason:
            sentOutToday.length > 0
              ? undefined
              : 'Locked: Cut & pack meat in Step 2 first before sending it out.',
        }
      : {
          stepNumber: 3,
          title: 'Send finished meat out',
          description: 'Send packed cuts to Butcheries, Customer Orders, or back to Store.',
          status: firstFinished?.sourceType === 'processing' ? 'current' : 'next',
          statusNote: `${productionFloorBatches.length} batch on floor`,
          actionLabel: canManageProd && firstFinished ? 'Send meat out' : undefined,
          onAction:
            canManageProd && firstFinished
              ? () => {
                  const prod = getProduct(firstFinished.productId);
                  const freeKg = Math.max(
                    0.5,
                    Number((firstFinished.remainingKg - firstFinished.reservedKg).toFixed(2))
                  );
                  setSendBatch(firstFinished);
                  setSendDestination(prod?.isRawInput ? 'STORE' : 'BUTCHERY');
                  setSendQtyKg(Math.min(25, freeKg));
                  setSendNotes('');
                  setSendError(null);
                }
              : undefined,
        };

    return [step1, step2, step3];
  })();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (runBusy) return;
    setFormError(null);
    if (!activeRawBatch) {
      setFormError('No Store supply batch available on the Production floor.');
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
        outputs: resolvedOutputs.map((out) => ({
          ...out,
          trayCount: Math.max(1, Math.round(out.outputWeightKg)),
        })),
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
      {/* Guided Step-by-Step Flow for Production */}
      {canManageProd && (
        <StepFlowBar
          heading="Today's Production Steps (1 to 3)"
          subheading="Follow the steps in order: Accept meat from Store → Cut & pack → Send out."
          steps={productionSteps}
        />
      )}

      {/* Top Production Summary Hero */}
      <section className="vb-card-gold rounded-2xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill label="Nakuru Production Floor" tone="gold" pulse />
            {latestRun && <StatusPill label={`Latest: ${latestRun.runCode}`} tone="info" />}
            <StatusPill label={`${productionFloorBatches.length} On Floor`} tone="success" />
          </div>
          <h2 className="font-display text-2xl font-extrabold">
            Production &amp; Cutting Floor
          </h2>
          <p className="text-sm max-w-xl" style={{ color: 'var(--vb-text-muted)' }}>
            Accept meat given by Store, record what you cut and packed, and send finished cuts to Butcheries, Orders, or back to Store.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {!canManageProd && (
            <StatusPill label="View Only" tone="info" />
          )}
          <button
            type="button"
            disabled={!canManageProd || rawBatches.length === 0}
            onClick={() => {
              setFormError(null);
              if (rawBatches[0]) {
                const free = Math.max(1, Number((rawBatches[0].remainingKg - rawBatches[0].reservedKg).toFixed(2)));
                setInputBatchId(rawBatches[0].id);
                setInputWeightKg(Math.min(100, free));
              }
              setModalOpen(true);
            }}
            className="px-5 py-3 text-sm font-bold vb-btn-primary inline-flex items-center gap-2 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <ClipboardList className="w-4 h-4" />
            Cut &amp; pack meat
          </button>
        </div>
      </section>

      {/* B1/B2/B4: Production Stock Requests to Store & Damaged/Unused Returns */}
      <ProductionStoreOrdersPanel />

      {/* Incoming Store Supplies & Active Production Floor Stock */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <section id="prod-incoming-section" className="vb-card rounded-[20px] p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <PackageCheck className="w-5 h-5" style={{ color: 'var(--vb-accent-strong)' }} />
              <h3 className="text-base font-extrabold tracking-tight">
                Step 1: Meat Coming From Store
              </h3>
            </div>
            <StatusPill
              label={pendingIncomingSupplies.length > 0 ? `${pendingIncomingSupplies.length} waiting` : 'None waiting'}
              tone={pendingIncomingSupplies.length > 0 ? 'warning' : 'success'}
            />
          </div>
          {pendingIncomingSupplies.length === 0 ? (
            <p className="text-sm" style={{ color: 'var(--vb-text-muted)' }}>
              No meat waiting from Store right now. When Store gives you a batch, it will show up here.
            </p>
          ) : (
            <div className="space-y-2.5">
              {pendingIncomingSupplies.map((mov) => {
                const prod = getProduct(mov.productId);
                return (
                  <div key={mov.id} className="vb-card-solid p-4 space-y-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-bold">
                          {prod?.name} — {formatKg(mov.quantityKg)}
                          {(mov.pieces ?? 0) > 0 ? ` · ${mov.pieces} pcs` : ''}
                        </p>
                        <p className="text-xs mt-0.5 flex items-center gap-1.5" style={{ color: 'var(--vb-text-muted)' }}>
                          <Clock className="w-3.5 h-3.5" />
                          {mov.movementCode} ·{' '}
                          {mov.movementType === 'BUTCHERY_TO_PRODUCTION'
                            ? 'Sent from Butchery for processing'
                            : 'Given from Store'}{' '}
                          by {mov.createdByName} · Waited {formatWaitDuration(mov.createdAt)}
                        </p>
                        {mov.notes && (
                          <p className="text-xs mt-0.5" style={{ color: 'var(--vb-text-muted)' }}>
                            Note: {mov.notes}
                          </p>
                        )}
                      </div>
                      <StatusPill label="Waiting for You" tone="warning" />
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
                          className="px-4 py-2 text-sm font-bold vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          Accept meat
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRejectReason('');
                            setRejectError(null);
                            setRejectMovement(mov);
                          }}
                          className="px-4 py-2 text-sm rounded-full border font-bold inline-flex items-center gap-1.5 cursor-pointer"
                          style={{
                            borderColor: 'var(--vb-danger)',
                            color: 'var(--vb-danger)',
                            backgroundColor: 'var(--vb-danger-soft)',
                          }}
                        >
                          <XCircle className="w-4 h-4" />
                          Send back to Store
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section id="prod-floor-section" className="vb-card rounded-[20px] p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Store className="w-5 h-5" style={{ color: 'var(--vb-gold)' }} />
              <h3 className="text-base font-extrabold tracking-tight">
                Step 3: Meat on Floor — Send Out
              </h3>
            </div>
            <StatusPill label={`${productionFloorBatches.length} ready`} tone="gold" />
          </div>
          {productionFloorBatches.length === 0 ? (
            <EmptyState
              icon={PackageCheck}
              title="No meat on the Production floor right now"
              description="Accept meat from Store in Step 1, then cut & pack in Step 2."
            />
          ) : (
            <div className="space-y-2.5">
              {productionFloorBatches.map((batch) => {
                const prod = getProduct(batch.productId);
                const freeKg = Math.max(0, batch.remainingKg - batch.reservedKg);
                return (
                  <div
                    key={batch.id}
                    className="vb-card-solid p-4 flex flex-wrap items-center justify-between gap-3 text-sm"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold">{batch.batchCode}</span>
                        <StatusPill
                          label={prod?.isRawInput ? 'Raw Meat' : 'Ready Cut'}
                          tone={prod?.isRawInput ? 'info' : 'success'}
                        />
                      </div>
                      <p className="font-bold mt-0.5">{prod?.name}</p>
                      <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                        Ready to send: <strong>{formatKg(freeKg)}</strong> · Best before {batch.expiryDate}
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
                        className="px-4 py-2 text-sm font-bold vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Send className="w-4 h-4" />
                        Send meat out
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Production Usage & Output Log */}
      <div className="space-y-4">
        {processingRuns.map((run) => {
          const rawProd = getProduct(run.inputProductId);
          const totalOutKg = run.outputs.reduce((s, o) => s + o.outputWeightKg, 0);

          return (
            <section key={run.id} className="vb-card rounded-2xl p-5 space-y-4">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-display text-lg font-bold">{run.runCode}</span>
                    <StatusPill label={`Produced ${formatKg(totalOutKg)}`} tone="success" />
                    {run.shrinkageLossKg > 0 && (
                      <StatusPill label={`Loss ${formatKg(run.shrinkageLossKg)}`} tone="warning" />
                    )}
                  </div>
                  <p className="text-sm font-medium">
                    Supply Used: <strong>{rawProd?.name}</strong> ({formatKg(run.inputWeightKg)}) →{' '}
                    <strong>{formatKg(totalOutKg)}</strong> Produced
                  </p>
                  <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                    {formatNairobiTime(run.createdAt)} · Recorded by: {run.operator}
                    {run.trimWasteKg > 0 ? ` · Process Loss: ${formatKg(run.trimWasteKg)}` : ''}
                    {run.notes ? ` · ${run.notes}` : ''}
                  </p>
                </div>

                {roleMeta.canViewCompanyProfit && (
                  <div className="text-left md:text-right">
                    <p className="text-[11px] uppercase tracking-wider" style={{ color: 'var(--vb-text-soft)' }}>
                      Supply Value Used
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
                          {formatKg(out.outputWeightKg)} produced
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

      {/* Record Supplies Used & Products Produced Modal */}
      <ModalShell
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Record Supplies Used &amp; Products Produced"
        subtitle="Log Store supplies used and the finished products produced for Butcheries, Orders, or Store return."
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
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold mb-1">Store Supply Batch Used</label>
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
              <label className="block text-xs font-semibold mb-1">Supply Quantity Used (kg)</label>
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
              <label className="block text-xs font-semibold mb-1">Process Loss / Byproduct (kg)</label>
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
                <PackageCheck className="w-3.5 h-3.5" style={{ color: 'var(--vb-gold)' }} />
                Products Produced
              </label>
              <button
                type="button"
                onClick={() =>
                  setOutputs((prev) => [
                    ...prev,
                    { productId: outputProducts[0]?.id ?? '', outputWeightKg: 25 },
                  ])
                }
                className="text-xs font-semibold cursor-pointer inline-flex items-center gap-1"
                style={{ color: 'var(--vb-gold)' }}
              >
                <Plus className="w-3.5 h-3.5" />
                Add Product Output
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
                <div className="col-span-7">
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
                    {outputProducts.map((p) => (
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
            className="p-3.5 rounded-xl border grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs"
            style={{
              backgroundColor: 'var(--vb-gold-soft)',
              borderColor: 'var(--vb-line-gold)',
            }}
          >
            <div>
              <span style={{ color: 'var(--vb-text-muted)' }}>Total Produced</span>
              <p className="font-bold tabular-nums">{formatKg(liveMetrics.outKg)}</p>
            </div>
            <div>
              <span style={{ color: 'var(--vb-text-muted)' }}>Unaccounted Loss</span>
              <p className="font-bold tabular-nums" style={{ color: 'var(--vb-warning)' }}>
                {formatKg(liveMetrics.shrinkKg)}
              </p>
            </div>
            {roleMeta.canViewCompanyProfit && (
              <div>
                <span style={{ color: 'var(--vb-text-muted)' }}>Supply Value Used</span>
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
              Hold produced stock on Production floor first (then dispatch to Butcheries, Orders, or Store)
            </label>
          )}

          <div>
            <label className="block text-xs font-semibold mb-1">Production / Shift Notes</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Morning shift batch for Nakuru & Nairobi butcheries"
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
              <CheckCircle2 className="w-3.5 h-3.5" />
              {runBusy ? 'Saving...' : 'Save Usage & Output'}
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
        subtitle="Dispatch finished products to Butcheries, Customer Orders, or return to Store."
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
                <label className="block text-xs font-semibold mb-1">Destination Store Location</label>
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
                  {openOrders.map((ord) => (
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
                placeholder="Optional dispatch or Store return note"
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
              placeholder="e.g. Weight discrepancy or quality concern"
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
