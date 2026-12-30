import {
  CheckCircle2,
  FileText,
  MapPin,
  Phone,
  PlugZap,
  Plus,
  Truck,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useVictoriaStore } from '../../store/storeContext';
import type { DeliveryDispatch, DeliveryStatus } from '../../types/domain';
import {
  DELIVERY_STATUS_META,
  formatKes,
  formatKg,
  formatNairobiTime,
} from '../../utils/formatters';
import { StepFlowBar, type GuidedStepItem } from '../guided/StepFlowBar';
import { EmptyState, ModalShell, StatusPill } from '../ui/MotionPrimitives';

export function DeliveriesModule() {
  const {
    roleMeta,
    deliveries,
    orders,
    getCustomer,
    getOrder,
    assignDispatch,
    updateDeliveryStatus,
    openDocument,
    guidedFocus,
    clearGuidedFocus,
  } = useVictoriaStore();

  const [statusFilter, setStatusFilter] = useState<'all' | DeliveryStatus>('all');
  const [assignOpen, setAssignOpen] = useState(false);
  const [confirmDeliverTarget, setConfirmDeliverTarget] = useState<DeliveryDispatch | null>(null);

  const readyOrders = useMemo(
    () =>
      orders.filter(
        (o) =>
          (o.status === 'approved' || o.status === 'packing') &&
          !deliveries.some((d) => d.orderId === o.id)
      ),
    [deliveries, orders]
  );

  // Assign dispatch form state
  const [orderId, setOrderId] = useState(readyOrders[0]?.id ?? '');
  const [vehicleReg, setVehicleReg] = useState('KDP 618L (3T Reefer)');
  const [driverName, setDriverName] = useState('Peter Kamau');
  const [driverPhone, setDriverPhone] = useState('+254 722 908 114');
  const [etaText, setEtaText] = useState('14:30 EAT Today');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [assignBusy, setAssignBusy] = useState(false);

  // Receiver confirmation state
  const [receiverName, setReceiverName] = useState('');
  const [deliverError, setDeliverError] = useState<string | null>(null);
  const [deliverBusy, setDeliverBusy] = useState(false);
  const [statusBusyId, setStatusBusyId] = useState<string | null>(null);

  const filtered = useMemo(
    () =>
      deliveries.filter((d) => (statusFilter === 'all' ? true : d.status === statusFilter)),
    [deliveries, statusFilter]
  );

  const stagedCount = useMemo(
    () => deliveries.filter((d) => d.status === 'staged').length,
    [deliveries]
  );
  const inTransitCount = useMemo(
    () => deliveries.filter((d) => d.status === 'in_transit').length,
    [deliveries]
  );

  useEffect(() => {
    if (!guidedFocus) return;
    const section = guidedFocus.section;
    if (section !== 'assign_truck' && section !== 'confirm_delivery') return;
    const refId = guidedFocus.referenceId;
    const timer = window.setTimeout(() => {
      if (section === 'assign_truck' && roleMeta.canEditStockAndOrders && readyOrders.length > 0) {
        setFormError(null);
        const match = refId ? readyOrders.find((o) => o.id === refId) : undefined;
        setOrderId(match?.id ?? readyOrders[0].id);
        setAssignOpen(true);
      } else if (section === 'confirm_delivery') {
        setStatusFilter('in_transit');
      }
      clearGuidedFocus();
    }, 60);
    return () => window.clearTimeout(timer);
  }, [clearGuidedFocus, guidedFocus, readyOrders, roleMeta.canEditStockAndOrders]);

  const deliverySteps: GuidedStepItem[] = useMemo(() => {
    const hasDeliveries = deliveries.length > 0;
    return [
      {
        stepNumber: 1,
        title: 'Assign truck & driver',
        description:
          readyOrders.length > 0
            ? `${readyOrders.length} packed order ready to load`
            : 'No unassigned packed orders right now',
        status:
          readyOrders.length > 0
            ? 'current'
            : hasDeliveries
              ? 'done'
              : 'locked',
        lockReason:
          readyOrders.length === 0 && !hasDeliveries
            ? 'Weigh and pack a customer order in Orders first.'
            : undefined,
        actionLabel:
          roleMeta.canEditStockAndOrders && readyOrders.length > 0
            ? 'Assign truck'
            : undefined,
        onAction:
          roleMeta.canEditStockAndOrders && readyOrders.length > 0
            ? () => {
                setFormError(null);
                setOrderId(readyOrders[0].id);
                setAssignOpen(true);
              }
            : undefined,
      },
      {
        stepNumber: 2,
        title: 'Mark Left Plant',
        description:
          stagedCount > 0
            ? `${stagedCount} truck loaded and ready to depart`
            : 'No trucks waiting at the loading bay',
        status: !hasDeliveries
          ? 'locked'
          : stagedCount > 0
            ? 'current'
            : 'done',
        lockReason: !hasDeliveries ? 'Assign a truck in Step 1 first.' : undefined,
        actionLabel: stagedCount > 0 ? 'Show staged trucks' : undefined,
        onAction: stagedCount > 0 ? () => setStatusFilter('staged') : undefined,
      },
      {
        stepNumber: 3,
        title: 'Confirm Delivered',
        description:
          inTransitCount > 0
            ? `${inTransitCount} truck on the road — confirm once customer signs`
            : 'All departed deliveries signed off',
        status:
          !hasDeliveries || (stagedCount > 0 && inTransitCount === 0)
            ? 'locked'
            : inTransitCount > 0
              ? 'current'
              : 'done',
        lockReason: !hasDeliveries
          ? 'Assign a truck in Step 1 first.'
          : 'Mark the truck Left Plant in Step 2 first.',
        actionLabel: inTransitCount > 0 ? 'Show trucks on the road' : undefined,
        onAction: inTransitCount > 0 ? () => setStatusFilter('in_transit') : undefined,
      },
    ];
  }, [deliveries.length, inTransitCount, readyOrders, roleMeta.canEditStockAndOrders, stagedCount]);

  const handleAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (assignBusy) return;
    setFormError(null);
    const chosenId = orderId || readyOrders[0]?.id;
    if (!chosenId) {
      setFormError('No unassigned approved orders ready for dispatch.');
      return;
    }
    setAssignBusy(true);
    try {
      const res = await assignDispatch({
        orderId: chosenId,
        vehicleReg,
        driverName,
        driverPhone,
        coldBoxTempC: 1.5,
        etaText,
        notes,
      });
      if (!res.ok) {
        setFormError(res.message);
        return;
      }
      setAssignOpen(false);
      setNotes('');
    } finally {
      setAssignBusy(false);
    }
  };

  const handleConfirmDeliver = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmDeliverTarget || deliverBusy) return;
    setDeliverError(null);
    setDeliverBusy(true);
    try {
      const res = await updateDeliveryStatus(
        confirmDeliverTarget.id,
        'delivered',
        receiverName || 'Client Receiver'
      );
      if (!res.ok) {
        setDeliverError(res.message);
        return;
      }
      setConfirmDeliverTarget(null);
      setReceiverName('');
    } finally {
      setDeliverBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <StepFlowBar
        heading="Delivery Truck Steps"
        subheading="Load the order onto a truck, mark when it leaves the plant, then confirm customer sign-off."
        steps={deliverySteps}
      />

      {/* Architecture Banner: Manual Board + GPS Add-On Ready */}
      <section className="vb-card-gold rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div
            className="w-11 h-11 rounded-xl flex items-center justify-center border shrink-0"
            style={{
              backgroundColor: 'var(--vb-gold-soft)',
              borderColor: 'var(--vb-line-gold)',
              color: 'var(--vb-gold)',
            }}
          >
            <Truck className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-xl font-semibold">Truck Delivery Schedule</h2>
              <StatusPill label="GPS Ready" tone="gold" />
            </div>
            <p className="text-xs mt-1 max-w-2xl" style={{ color: 'var(--vb-text-muted)' }}>
              Assign a delivery truck, print Delivery Notes, and
              mark delivered once the customer signs.
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={!roleMeta.canEditStockAndOrders || readyOrders.length === 0}
          onClick={() => {
            setFormError(null);
            setOrderId(readyOrders[0]?.id ?? '');
            setAssignOpen(true);
          }}
          className="px-4 py-2.5 text-xs vb-btn-primary inline-flex items-center gap-2 shrink-0 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
        >
          <Plus className="w-4 h-4" />
          Send Order on Truck ({readyOrders.length} Ready)
        </button>
      </section>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        {(['all', 'staged', 'in_transit', 'delivered', 'issue'] as const).map((st) => {
          const active = statusFilter === st;
          return (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className="px-3.5 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer transition-colors"
              style={{
                backgroundColor: active ? 'var(--vb-gold-soft)' : 'var(--vb-panel)',
                borderColor: active ? 'var(--vb-line-gold)' : 'var(--vb-line)',
                color: active ? 'var(--vb-gold-bright)' : 'var(--vb-text-muted)',
              }}
            >
              {st === 'all' ? `All Dispatches (${deliveries.length})` : DELIVERY_STATUS_META[st].label}
            </button>
          );
        })}
      </div>

      {/* Dispatch Cards */}
      {filtered.length === 0 ? (
        <EmptyState
          icon={Truck}
          title="No dispatches in this status"
          description="Select All Dispatches or assign a truck to an approved Nakuru order."
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filtered.map((dsp) => {
            const cust = getCustomer(dsp.customerId);
            const ord = getOrder(dsp.orderId);
            const meta = DELIVERY_STATUS_META[dsp.status];
            const totalKg = ord?.items.reduce((s, i) => s + i.weightKg, 0) ?? 0;

            return (
              <div key={dsp.id} className="vb-card vb-card-interactive rounded-2xl p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display text-lg font-bold">{dsp.dispatchNumber}</span>
                      <StatusPill label={meta.label} tone={meta.tone} pulse={dsp.status === 'in_transit'} />
                    </div>
                    <p className="text-sm font-semibold mt-1">{cust?.name}</p>
                    <p className="text-xs flex items-center gap-1.5 mt-0.5" style={{ color: 'var(--vb-text-muted)' }}>
                      <MapPin className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--vb-gold)' }} />
                      {dsp.route}
                    </p>
                  </div>

                  <div className="text-right shrink-0">
                    <p className="text-xs font-mono font-bold">
                      {ord?.orderNumber}
                    </p>
                    <p className="text-[11px] mt-1 tabular-nums" style={{ color: 'var(--vb-text-soft)' }}>
                      {formatKg(totalKg)}
                    </p>
                  </div>
                </div>

                <div
                  className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-3 rounded-xl border text-xs"
                  style={{
                    backgroundColor: 'var(--vb-bg-elevated)',
                    borderColor: 'var(--vb-line)',
                  }}
                >
                  <div>
                    <span style={{ color: 'var(--vb-text-soft)' }}>Vehicle &amp; Driver</span>
                    <p className="font-semibold">{dsp.vehicleReg}</p>
                    <p className="flex items-center gap-1" style={{ color: 'var(--vb-text-muted)' }}>
                      <Phone className="w-3 h-3" />
                      {dsp.driverName} · {dsp.driverPhone}
                    </p>
                  </div>
                  <div>
                    <span style={{ color: 'var(--vb-text-soft)' }}>Schedule &amp; Value</span>
                    <p className="font-semibold">{dsp.etaText}</p>
                    <p style={{ color: 'var(--vb-gold)' }}>
                      Order Value: {formatKes(ord?.totalKes ?? 0)}
                    </p>
                  </div>
                </div>

                {dsp.notes && (
                  <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                    {dsp.notes}
                    {dsp.receiverName ? ` · Signed by ${dsp.receiverName}` : ''}
                    {dsp.deliveredAt ? ` (${formatNairobiTime(dsp.deliveredAt)})` : ''}
                  </p>
                )}

                <div
                  className="pt-3 border-t flex flex-wrap items-center justify-between gap-2"
                  style={{ borderColor: 'var(--vb-line)' }}
                >
                  <span
                    className="inline-flex items-center gap-1.5 text-[11px]"
                    style={{ color: 'var(--vb-text-soft)' }}
                  >
                    <PlugZap className="w-3.5 h-3.5" style={{ color: 'var(--vb-gold)' }} />
                    GPS Adapter: Manual Mode ({dsp.gpsPluginSlot.connected ? 'Live' : 'Unplugged'})
                  </span>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => openDocument({ kind: 'delivery_note', dispatchId: dsp.id })}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold border inline-flex items-center gap-1.5 cursor-pointer"
                      style={{
                        borderColor: 'var(--vb-line-gold)',
                        backgroundColor: 'var(--vb-gold-soft)',
                        color: 'var(--vb-gold-bright)',
                      }}
                    >
                      <FileText className="w-3.5 h-3.5" />
                      Delivery Note
                    </button>

                    {roleMeta.canEditStockAndOrders && dsp.status === 'staged' && (
                      <button
                        type="button"
                        disabled={statusBusyId === dsp.id}
                        onClick={async () => {
                          setStatusBusyId(dsp.id);
                          try {
                            await updateDeliveryStatus(dsp.id, 'in_transit');
                          } finally {
                            setStatusBusyId(null);
                          }
                        }}
                        className="px-3.5 py-1.5 text-xs vb-btn-primary cursor-pointer disabled:opacity-50"
                      >
                        {statusBusyId === dsp.id ? 'Updating...' : 'Mark Departed'}
                      </button>
                    )}

                    {roleMeta.canEditStockAndOrders &&
                      (dsp.status === 'in_transit' || dsp.status === 'staged') && (
                        <button
                          type="button"
                          onClick={() => {
                            setDeliverError(null);
                            setReceiverName(cust?.name.split(' ')[0] ?? '');
                            setConfirmDeliverTarget(dsp);
                          }}
                          className="px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                          style={{
                            backgroundColor: 'var(--vb-success-soft)',
                            color: 'var(--vb-success)',
                            border: '1px solid rgba(70,196,134,0.35)',
                          }}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Confirm Delivered
                        </button>
                      )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Assign Dispatch Modal */}
      <ModalShell
        open={assignOpen}
        onClose={() => setAssignOpen(false)}
        title="Assign Manual Reefer Dispatch"
        subtitle="Loads approved/packed order onto a refrigerated truck and deducts cold-room stock."
      >
        <form onSubmit={handleAssign} className="space-y-4">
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
            <label className="block text-xs font-semibold mb-1">Approved / Packed Order</label>
            <select
              value={orderId}
              onChange={(e) => setOrderId(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border text-sm"
              style={{
                backgroundColor: 'var(--vb-bg-elevated)',
                borderColor: 'var(--vb-line)',
                color: 'var(--vb-text)',
              }}
            >
              {readyOrders.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.orderNumber} — {getCustomer(o.customerId)?.name} ({formatKes(o.totalKes)})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold mb-1">Vehicle Registration</label>
              <input
                type="text"
                required
                value={vehicleReg}
                onChange={(e) => setVehicleReg(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Driver Name</label>
              <input
                type="text"
                required
                value={driverName}
                onChange={(e) => setDriverName(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Driver Phone</label>
              <input
                type="text"
                required
                value={driverPhone}
                onChange={(e) => setDriverPhone(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">Estimated Arrival / Route Note</label>
            <input
              type="text"
              value={etaText}
              onChange={(e) => setEtaText(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border text-sm"
              style={{
                backgroundColor: 'var(--vb-bg-elevated)',
                borderColor: 'var(--vb-line)',
                color: 'var(--vb-text)',
              }}
            />
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">Seal / Loading Notes</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Security seal #NKR-9012, crates strapped"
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
              onClick={() => setAssignOpen(false)}
              className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={assignBusy}
              className="px-5 py-2 text-xs vb-btn-primary cursor-pointer disabled:opacity-50"
            >
              {assignBusy ? 'Assigning Truck...' : 'Dispatch Truck & Deduct Stock'}
            </button>
          </div>
        </form>
      </ModalShell>

      {/* Confirm Delivered Modal */}
      <ModalShell
        open={Boolean(confirmDeliverTarget)}
        onClose={() => setConfirmDeliverTarget(null)}
        title={`Confirm Delivery — ${confirmDeliverTarget?.dispatchNumber ?? ''}`}
        subtitle="Logs client sign-off and marks the linked order as Delivered."
      >
        <form onSubmit={handleConfirmDeliver} className="space-y-4">
          {deliverError && (
            <div
              className="p-3 rounded-xl border text-xs"
              style={{
                backgroundColor: 'var(--vb-danger-soft)',
                borderColor: 'var(--vb-danger)',
                color: 'var(--vb-danger)',
              }}
            >
              {deliverError}
            </div>
          )}
          <div>
            <label className="block text-xs font-semibold mb-1">
              Receiver Name &amp; Title (Delivery Note Sign-Off)
            </label>
            <input
              type="text"
              required
              value={receiverName}
              onChange={(e) => setReceiverName(e.target.value)}
              placeholder="e.g. Mary Wambui (Receiving Manager)"
              className="w-full px-3 py-2 rounded-xl border text-sm"
              style={{
                backgroundColor: 'var(--vb-bg-elevated)',
                borderColor: 'var(--vb-line)',
                color: 'var(--vb-text)',
              }}
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setConfirmDeliverTarget(null)}
              className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={deliverBusy}
              className="px-5 py-2 text-xs vb-btn-primary cursor-pointer disabled:opacity-50"
            >
              {deliverBusy ? 'Confirming...' : 'Confirm Delivery Signed'}
            </button>
          </div>
        </form>
      </ModalShell>
    </div>
  );
}

