import {
  Check,
  ClipboardCheck,
  FileText,
  PackagePlus,
  Plus,
  Star,
  Truck,
  Wallet,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useVictoriaStore } from '../../store/storeContext';
import type { PurchaseOrder, Supplier } from '../../types/domain';
import {
  formatKes,
  formatKg,
  formatNairobiTime,
  PO_STATUS_META,
  resolveOptionId,
} from '../../utils/formatters';
import { ModalShell, StatusPill } from '../ui/MotionPrimitives';

export function PurchasesSuppliersModule() {
  const {
    role,
    roleMeta,
    suppliers,
    purchaseOrders,
    grns,
    products,
    branches,
    coldRooms,
    approvals,
    getSupplier,
    getProduct,
    getBranch,
    getColdRoom,
    createPurchaseOrder,
    recordGoodsReceived,
    addSupplier,
    paySupplierBalance,
    resolveApproval,
    openDocument,
  } = useVictoriaStore();

  const [poModalOpen, setPoModalOpen] = useState(false);
  const [supplierModalOpen, setSupplierModalOpen] = useState(false);
  const [grnPo, setGrnPo] = useState<PurchaseOrder | null>(null);
  const [payTarget, setPayTarget] = useState<Supplier | null>(null);

  const rawProducts = useMemo(() => products.filter((p) => p.isRawInput), [products]);

  // Create PO form state
  const [supplierId, setSupplierId] = useState('');
  const [destinationBranchId, setDestinationBranchId] = useState('');
  const [expectedDate, setExpectedDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [productId, setProductId] = useState('');
  const [orderedKg, setOrderedKg] = useState(400);
  const [unitCostPerKg, setUnitCostPerKg] = useState(495);
  const [poNotes, setPoNotes] = useState('');
  const [poError, setPoError] = useState<string | null>(null);
  const [poBusy, setPoBusy] = useState(false);

  // Add Supplier form state
  const [supName, setSupName] = useState('');
  const [supRegion, setSupRegion] = useState('Rift Valley · Nakuru');
  const [supSpecialty, setSupSpecialty] = useState('Borana & Feedlot Beef Carcasses');
  const [supPhone, setSupPhone] = useState('+254 7');
  const [supKraPin, setSupKraPin] = useState('');
  const [supError, setSupError] = useState<string | null>(null);
  const [supBusy, setSupBusy] = useState(false);

  // Pay Supplier form state
  const [payAmountKes, setPayAmountKes] = useState(0);
  const [payMethod, setPayMethod] = useState<'bank' | 'mpesa' | 'cash'>('bank');
  const [payReference, setPayReference] = useState('');
  const [payNote, setPayNote] = useState('');
  const [payError, setPayError] = useState<string | null>(null);
  const [payBusy, setPayBusy] = useState(false);

  // GRN form state
  const [grnPoItemId, setGrnPoItemId] = useState('');
  const [coldRoomId, setColdRoomId] = useState('');
  const [receivedWeightKg, setReceivedWeightKg] = useState(380);
  const [tempAtIntakeC, setTempAtIntakeC] = useState(1.7);
  const [qualityGrade, setQualityGrade] = useState<'Prime A' | 'Choice B' | 'Standard'>('Prime A');
  const [qualityPassed, setQualityPassed] = useState(true);
  const [expiryDate, setExpiryDate] = useState(() => {
    const dt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    return dt.toISOString().slice(0, 10);
  });
  const [grnError, setGrnError] = useState<string | null>(null);
  const [grnBusy, setGrnBusy] = useState(false);

  const effectiveSupplierId = resolveOptionId(supplierId, suppliers);
  const effectiveDestBranchId = resolveOptionId(destinationBranchId, branches);
  const effectiveProductId = resolveOptionId(productId, rawProducts);
  const effectiveColdRoomId = resolveOptionId(coldRoomId, coldRooms);

  const poPreviewTotal = orderedKg * unitCostPerKg;
  const poNeedsFinance = poPreviewTotal > 250000;

  const handlePoSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (poBusy) return;
    setPoError(null);
    setPoBusy(true);
    try {
      const res = await createPurchaseOrder({
        supplierId: effectiveSupplierId,
        destinationBranchId: effectiveDestBranchId,
        expectedDate,
        notes: poNotes,
        items: [{ productId: effectiveProductId, orderedKg, unitCostPerKg }],
      });
      if (!res.ok) {
        setPoError(res.message);
        return;
      }
      setPoModalOpen(false);
      setPoNotes('');
    } finally {
      setPoBusy(false);
    }
  };

  const handleSupplierSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (supBusy) return;
    setSupError(null);
    if (
      supName.trim().length < 2 ||
      supRegion.trim().length < 2 ||
      supSpecialty.trim().length < 2 ||
      supPhone.trim().length < 8
    ) {
      setSupError('Supplier name, region, specialty, and valid phone (8+ chars) are required.');
      return;
    }
    setSupBusy(true);
    try {
      const res = await addSupplier({
        name: supName,
        region: supRegion,
        specialty: supSpecialty,
        phone: supPhone,
        kraPin: supKraPin || undefined,
      });
      if (!res.ok) {
        setSupError(res.message);
        return;
      }
      setSupplierModalOpen(false);
      setSupName('');
      setSupKraPin('');
      setSupPhone('+254 7');
    } finally {
      setSupBusy(false);
    }
  };

  const openPaySupplierModal = (sup: Supplier) => {
    setPayError(null);
    setPayAmountKes(sup.payableBalanceKes);
    setPayMethod('bank');
    setPayReference('');
    setPayNote('');
    setPayTarget(sup);
  };

  const handlePaySupplierSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payTarget || payBusy) return;
    setPayError(null);
    if (payAmountKes <= 0 || payAmountKes > payTarget.payableBalanceKes) {
      setPayError(
        `Amount must be between KSh 1 and ${formatKes(payTarget.payableBalanceKes)}.`
      );
      return;
    }
    if (payReference.trim().length < 2) {
      setPayError('Enter bank EFT / M-Pesa / voucher reference code.');
      return;
    }
    setPayBusy(true);
    try {
      const res = await paySupplierBalance({
        supplierId: payTarget.id,
        amountKes: payAmountKes,
        method: payMethod,
        referenceCode: payReference,
        note: payNote || undefined,
      });
      if (!res.ok) {
        setPayError(res.message);
        return;
      }
      setPayTarget(null);
    } finally {
      setPayBusy(false);
    }
  };

  const handleGrnSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!grnPo || grnBusy) return;
    setGrnError(null);
    setGrnBusy(true);
    try {
      const res = await recordGoodsReceived({
        poId: grnPo.id,
        poItemId: grnPoItemId || undefined,
        coldRoomId: effectiveColdRoomId,
        receivedWeightKg,
        tempAtIntakeC,
        qualityGrade,
        qualityPassed,
        expiryDate,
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

  return (
    <div className="space-y-6">
      {/* Suppliers Cards */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {suppliers.map((sup) => (
          <div key={sup.id} className="vb-card vb-card-interactive rounded-2xl p-5 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                  <span className="text-[10px] font-mono" style={{ color: 'var(--vb-gold)' }}>
                    {sup.code}
                    {roleMeta.canViewCompanyProfit && sup.kraPin ? ` · KRA ${sup.kraPin}` : ''}
                  </span>
                <h3 className="font-display text-lg font-semibold leading-snug mt-0.5">
                  {sup.name}
                </h3>
              </div>
              <span
                className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-full border"
                style={{
                  borderColor: 'var(--vb-line-gold)',
                  color: 'var(--vb-gold)',
                  backgroundColor: 'var(--vb-gold-soft)',
                }}
              >
                <Star className="w-3 h-3 fill-current" />
                {sup.rating}
              </span>
            </div>
            <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
              {sup.region} · {sup.specialty}
            </p>
            <div
              className="pt-3 border-t flex items-center justify-between gap-2 text-xs"
              style={{ borderColor: 'var(--vb-line)' }}
            >
              <div>
                <span className="block text-[11px]" style={{ color: 'var(--vb-text-soft)' }}>
                  {roleMeta.canViewCompanyProfit ? 'Payable Balance' : 'Settlement Desk'}
                </span>
                <span className="font-display text-base font-bold tabular-nums" style={{ color: 'var(--vb-gold)' }}>
                  {roleMeta.canViewCompanyProfit ? formatKes(sup.payableBalanceKes) : 'Finance Dept Only'}
                </span>
              </div>
              {roleMeta.canEditFinance && (
                <button
                  type="button"
                  disabled={sup.payableBalanceKes <= 0}
                  onClick={() => openPaySupplierModal(sup)}
                  className="px-3 py-1.5 rounded-xl border text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  style={{
                    borderColor: 'var(--vb-line-gold)',
                    backgroundColor: 'var(--vb-gold-soft)',
                    color: 'var(--vb-gold-bright)',
                  }}
                >
                  <Wallet className="w-3.5 h-3.5" />
                  Settle
                </button>
              )}
            </div>
          </div>
        ))}
      </section>

      {/* Toolbar */}
      <div className="vb-card rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-lg font-semibold">Supplier Purchase Orders</h3>
          <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
            Orders above KSh 250,000 wait for Finance approval. Click &quot;Receive Stock (GRN)&quot; when a supplier truck arrives.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={!(roleMeta.canEditPurchases ?? roleMeta.canEditStockAndOrders)}
            onClick={() => {
              setSupError(null);
              setSupplierModalOpen(true);
            }}
            className="px-3.5 py-2.5 rounded-xl text-xs font-semibold border inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            style={{
              borderColor: 'var(--vb-line-gold)',
              backgroundColor: 'var(--vb-gold-soft)',
              color: 'var(--vb-gold-bright)',
            }}
          >
            <Plus className="w-3.5 h-3.5" />
            Add Supplier
          </button>

          <button
            type="button"
            disabled={!(roleMeta.canEditPurchases ?? roleMeta.canEditStockAndOrders)}
            onClick={() => {
              setPoError(null);
              setPoModalOpen(true);
            }}
            className="px-4 py-2.5 text-xs vb-btn-primary inline-flex items-center gap-2 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <Plus className="w-4 h-4" />
            Order From Supplier
          </button>
        </div>
      </div>

      {/* Purchase Orders List */}
      <section className="space-y-3">
        {purchaseOrders.map((po) => {
          const sup = getSupplier(po.supplierId);
          const branch = getBranch(po.destinationBranchId);
          const meta = PO_STATUS_META[po.status];
          const pendingApproval = approvals.find(
            (a) => a.referenceId === po.id && a.status === 'pending'
          );

          return (
            <div key={po.id} className="vb-card rounded-2xl p-5 space-y-3">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-display text-lg font-bold">{po.poNumber}</span>
                    <StatusPill label={meta.label} tone={meta.tone} />
                  </div>
                  <p className="text-sm font-medium">
                    {sup?.name} → {branch?.name}
                  </p>
                  <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                    Raised by {po.createdBy} ({formatNairobiTime(po.createdAt)}) · Expected {po.expectedDate}
                    {po.approvedBy ? ` · ${po.approvedBy}` : ''}
                  </p>
                </div>

                <div className="text-left md:text-right">
                  <p className="font-display text-2xl font-bold tabular-nums" style={{ color: 'var(--vb-gold)' }}>
                    {formatKes(po.totalKes)}
                  </p>
                  <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                    {po.items
                      .map((i) => {
                        const rec = i.receivedKg ?? 0;
                        const recNote = rec > 0 ? ` · ${formatKg(rec)} received` : '';
                        return `${getProduct(i.productId)?.name} (${formatKg(i.orderedKg)}${recNote})`;
                      })
                      .join(', ')}
                  </p>
                </div>
              </div>

              <div
                className="pt-3 border-t flex flex-wrap items-center justify-between gap-2"
                style={{ borderColor: 'var(--vb-line)' }}
              >
                <span className="text-xs" style={{ color: 'var(--vb-text-soft)' }}>
                  {po.notes}
                </span>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => openDocument({ kind: 'purchase_order', poId: po.id })}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold border inline-flex items-center gap-1.5 cursor-pointer"
                    style={{
                      borderColor: 'var(--vb-line-gold)',
                      backgroundColor: 'var(--vb-gold-soft)',
                      color: 'var(--vb-gold-bright)',
                    }}
                  >
                    <FileText className="w-3.5 h-3.5" />
                    Print PO
                  </button>
                  {pendingApproval && (role === 'finance' || role === 'admin') && (
                    <>
                      <button
                        type="button"
                        onClick={() => void resolveApproval(pendingApproval.id, 'approved')}
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                        style={{
                          backgroundColor: 'var(--vb-success-soft)',
                          color: 'var(--vb-success)',
                          border: '1px solid rgba(70,196,134,0.35)',
                        }}
                      >
                        <Check className="w-3.5 h-3.5" />
                        Finance Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => void resolveApproval(pendingApproval.id, 'rejected')}
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                        style={{
                          backgroundColor: 'var(--vb-danger-soft)',
                          color: 'var(--vb-danger)',
                          border: '1px solid var(--vb-danger)',
                        }}
                      >
                        <X className="w-3.5 h-3.5" />
                        Reject
                      </button>
                    </>
                  )}

                  {(po.status === 'approved' || po.status === 'partially_received') &&
                    (roleMeta.canEditPurchases ?? roleMeta.canEditStockAndOrders) && (
                      <button
                        type="button"
                        onClick={() => {
                          setGrnError(null);
                          const nextItem =
                            po.items.find((i) => (i.receivedKg ?? 0) < i.orderedKg) ?? po.items[0];
                          const remKg = nextItem
                            ? Math.max(1, Number((nextItem.orderedKg - (nextItem.receivedKg ?? 0)).toFixed(2)))
                            : 300;
                          setGrnPoItemId(nextItem?.id ?? '');
                          setReceivedWeightKg(remKg);
                          setGrnPo(po);
                        }}
                        className="px-3.5 py-1.5 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <PackagePlus className="w-3.5 h-3.5" />
                        {po.status === 'partially_received' ? 'Receive Balance (GRN)' : 'Receive Stock (GRN)'}
                      </button>
                    )}
                </div>
              </div>
            </div>
          );
        })}
      </section>

      {/* Recent Goods Received Notes */}
      <section className="vb-card rounded-2xl p-5">
        <div className="flex items-center gap-2 mb-3">
          <ClipboardCheck className="w-4 h-4" style={{ color: 'var(--vb-gold)' }} />
          <h3 className="font-display text-lg font-semibold">Deliveries Received (GRN)</h3>
        </div>
        <div className="space-y-2.5">
          {grns.map((g) => {
            const sup = getSupplier(g.supplierId);
            const room = getColdRoom(g.coldRoomId);
            return (
              <div
                key={g.id}
                className="p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-xs"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                }}
              >
                <div>
                  <p className="font-semibold">
                    {g.grnNumber} · Batch {g.batchCode} ({formatKg(g.totalWeightKg)})
                  </p>
                  <p style={{ color: 'var(--vb-text-muted)' }}>
                    {sup?.name} → {room?.name} · Intake +{g.tempAtIntakeC}°C · Grade {g.qualityGrade} · Exp {g.expiryDate}
                  </p>
                </div>
                {roleMeta.canViewCompanyProfit ? (
                  <span className="font-bold tabular-nums" style={{ color: 'var(--vb-gold)' }}>
                    Payable +{formatKes(g.totalValueKes)}
                  </span>
                ) : (
                  <StatusPill label="GRN Stocked" tone="success" />
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Create PO Modal */}
      <ModalShell
        open={poModalOpen}
        onClose={() => setPoModalOpen(false)}
        title="Raise Purchase Order"
        subtitle="Orders above KSh 250,000 route automatically to Finance Manager for approval."
      >
        <form onSubmit={handlePoSubmit} className="space-y-4">
          {poError && (
            <div
              className="p-3 rounded-xl border text-xs"
              style={{
                backgroundColor: 'var(--vb-danger-soft)',
                borderColor: 'var(--vb-danger)',
                color: 'var(--vb-danger)',
              }}
            >
              {poError}
            </div>
          )}

          {grnPo && grnPo.items.length > 0 && (
            <div>
              <label className="block text-xs font-semibold mb-1">PO Line Item</label>
              <select
                value={grnPoItemId || grnPo.items[0]?.id || ''}
                onChange={(e) => {
                  const chosenId = e.target.value;
                  setGrnPoItemId(chosenId);
                  const chosen = grnPo.items.find((i) => i.id === chosenId);
                  if (chosen) {
                    setReceivedWeightKg(
                      Math.max(1, Number((chosen.orderedKg - (chosen.receivedKg ?? 0)).toFixed(2)))
                    );
                  }
                }}
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              >
                {grnPo.items.map((item, idx) => {
                  const prod = getProduct(item.productId);
                  const rec = item.receivedKg ?? 0;
                  const rem = Math.max(0, Number((item.orderedKg - rec).toFixed(2)));
                  return (
                    <option key={item.id ?? `${item.productId}-${idx}`} value={item.id ?? ''}>
                      {prod?.name ?? item.productId} — Ordered {formatKg(item.orderedKg)} · Received {formatKg(rec)} · Remaining {formatKg(rem)}
                    </option>
                  );
                })}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Livestock / Meat Supplier</label>
              <select
                value={effectiveSupplierId}
                onChange={(e) => setSupplierId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              >
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.region})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Receiving Hub</label>
              <select
                value={effectiveDestBranchId}
                onChange={(e) => setDestinationBranchId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Carcass / Primal Line</label>
              <select
                value={effectiveProductId}
                onChange={(e) => {
                  setProductId(e.target.value);
                  const prod = getProduct(e.target.value);
                  if (prod) setUnitCostPerKg(prod.standardCostPerKg);
                }}
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              >
                {rawProducts.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Expected Delivery Date</label>
              <input
                type="date"
                value={expectedDate}
                onChange={(e) => setExpectedDate(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Quantity (kg)</label>
              <input
                type="number"
                min={10}
                value={orderedKg}
                onChange={(e) => setOrderedKg(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border text-sm tabular-nums"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Agreed Price / kg (KSh)</label>
              <input
                type="number"
                min={100}
                value={unitCostPerKg}
                onChange={(e) => setUnitCostPerKg(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border text-sm tabular-nums"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              />
            </div>
          </div>

          <div
            className="p-3.5 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2"
            style={{
              backgroundColor: poNeedsFinance ? 'var(--vb-warning-soft)' : 'var(--vb-success-soft)',
              borderColor: poNeedsFinance ? 'var(--vb-warning)' : 'var(--vb-success)',
            }}
          >
            <span>
              {poNeedsFinance
                ? 'Exceeds KSh 250,000 limit: will route to Finance Manager before GRN.'
                : 'Within KSh 250,000 limit: auto-approved for supplier dispatch.'}
            </span>
            <strong className="font-display text-lg tabular-nums">{formatKes(poPreviewTotal)}</strong>
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">Sourcing Notes</label>
            <input
              type="text"
              value={poNotes}
              onChange={(e) => setPoNotes(e.target.value)}
              placeholder="e.g. Chilled abattoir haulage, max +2°C on arrival"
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
              onClick={() => setPoModalOpen(false)}
              className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={poBusy}
              className="px-5 py-2 text-xs vb-btn-primary cursor-pointer disabled:opacity-50"
            >
              {poBusy ? 'Submitting...' : 'Submit Purchase Order'}
            </button>
          </div>
        </form>
      </ModalShell>

      {/* Record GRN Modal */}
      <ModalShell
        open={Boolean(grnPo)}
        onClose={() => setGrnPo(null)}
        title={`Record Goods Received — ${grnPo?.poNumber ?? ''}`}
        subtitle="Verifies weight & temperature, increases cold-room stock, creates batch + expiry, and logs supplier payable."
      >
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

          {grnPo && grnPo.items.length > 0 && (
            <div>
              <label className="block text-xs font-semibold mb-1">PO Line Item</label>
              <select
                value={grnPoItemId || grnPo.items[0]?.id || ''}
                onChange={(e) => {
                  const chosenId = e.target.value;
                  setGrnPoItemId(chosenId);
                  const chosen = grnPo.items.find((i) => i.id === chosenId);
                  if (chosen) {
                    setReceivedWeightKg(
                      Math.max(1, Number((chosen.orderedKg - (chosen.receivedKg ?? 0)).toFixed(2)))
                    );
                  }
                }}
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              >
                {grnPo.items.map((item, idx) => {
                  const prod = getProduct(item.productId);
                  const rec = item.receivedKg ?? 0;
                  const rem = Math.max(0, Number((item.orderedKg - rec).toFixed(2)));
                  return (
                    <option key={item.id ?? `${item.productId}-${idx}`} value={item.id ?? ''}>
                      {prod?.name ?? item.productId} — Ordered {formatKg(item.orderedKg)} · Received {formatKg(rec)} · Remaining {formatKg(rem)}
                    </option>
                  );
                })}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Target Cold Room</label>
              <select
                value={effectiveColdRoomId}
                onChange={(e) => setColdRoomId(e.target.value)}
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
              <label className="block text-xs font-semibold mb-1">Actual Weighed Intake (kg)</label>
              <input
                type="number"
                min={1}
                step="0.5"
                value={receivedWeightKg}
                onChange={(e) => setReceivedWeightKg(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border text-sm tabular-nums"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Carcass Core Temp (°C)</label>
              <input
                type="number"
                step="0.1"
                value={tempAtIntakeC}
                onChange={(e) => setTempAtIntakeC(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border text-sm tabular-nums"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Quality Grade</label>
              <select
                value={qualityGrade}
                onChange={(e) =>
                  setQualityGrade(e.target.value as 'Prime A' | 'Choice B' | 'Standard')
                }
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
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
                value={expiryDate}
                onChange={(e) => setExpiryDate(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              />
            </div>

            <div className="flex items-end pb-2">
              <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={qualityPassed}
                  onChange={(e) => setQualityPassed(e.target.checked)}
                />
                Hygiene, Veterinary Stamp &amp; Cold-Chain Passed
              </label>
            </div>
          </div>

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
              className="px-5 py-2 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Truck className="w-3.5 h-3.5" />
              {grnBusy ? 'Stocking...' : 'Confirm GRN & Stock Batch'}
            </button>
          </div>
        </form>
      </ModalShell>

      {/* Onboard Supplier Modal */}
      <ModalShell
        open={supplierModalOpen}
        onClose={() => setSupplierModalOpen(false)}
        title="Onboard Abattoir / Farm Supplier"
        subtitle="Registers a verified meat or packaging vendor for Purchase Orders and payable ledger tracking."
      >
        <form onSubmit={handleSupplierSubmit} className="space-y-4">
          {supError && (
            <div
              className="p-3 rounded-xl border text-xs"
              style={{
                backgroundColor: 'var(--vb-danger-soft)',
                borderColor: 'var(--vb-danger)',
                color: 'var(--vb-danger)',
              }}
            >
              {supError}
            </div>
          )}

          {grnPo && grnPo.items.length > 0 && (
            <div>
              <label className="block text-xs font-semibold mb-1">PO Line Item</label>
              <select
                value={grnPoItemId || grnPo.items[0]?.id || ''}
                onChange={(e) => {
                  const chosenId = e.target.value;
                  setGrnPoItemId(chosenId);
                  const chosen = grnPo.items.find((i) => i.id === chosenId);
                  if (chosen) {
                    setReceivedWeightKg(
                      Math.max(1, Number((chosen.orderedKg - (chosen.receivedKg ?? 0)).toFixed(2)))
                    );
                  }
                }}
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              >
                {grnPo.items.map((item, idx) => {
                  const prod = getProduct(item.productId);
                  const rec = item.receivedKg ?? 0;
                  const rem = Math.max(0, Number((item.orderedKg - rec).toFixed(2)));
                  return (
                    <option key={item.id ?? `${item.productId}-${idx}`} value={item.id ?? ''}>
                      {prod?.name ?? item.productId} — Ordered {formatKg(item.orderedKg)} · Received {formatKg(rec)} · Remaining {formatKg(rem)}
                    </option>
                  );
                })}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold mb-1">Supplier / Abattoir Name</label>
              <input
                type="text"
                required
                value={supName}
                onChange={(e) => setSupName(e.target.value)}
                placeholder="e.g. Narok Highland Abattoir Ltd"
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Region / Corridor</label>
              <input
                type="text"
                required
                value={supRegion}
                onChange={(e) => setSupRegion(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Supply Specialty</label>
              <input
                type="text"
                required
                value={supSpecialty}
                onChange={(e) => setSupSpecialty(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Dispatch Phone</label>
              <input
                type="text"
                required
                value={supPhone}
                onChange={(e) => setSupPhone(e.target.value)}
                placeholder="+254 722 000 000"
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">KRA PIN (optional)</label>
              <input
                type="text"
                value={supKraPin}
                onChange={(e) => setSupKraPin(e.target.value.toUpperCase())}
                placeholder="P051..."
                className="w-full px-3 py-2 rounded-xl border text-sm font-mono"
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
              onClick={() => setSupplierModalOpen(false)}
              className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={supBusy}
              className="px-5 py-2 text-xs vb-btn-primary cursor-pointer disabled:opacity-50"
            >
              {supBusy ? 'Saving...' : 'Save Supplier'}
            </button>
          </div>
        </form>
      </ModalShell>

      {/* Settle Supplier Payable Modal */}
      <ModalShell
        open={Boolean(payTarget)}
        onClose={() => setPayTarget(null)}
        title={`Settle Supplier Payable · ${payTarget?.name ?? ''}`}
        subtitle={`Outstanding balance: ${formatKes(payTarget?.payableBalanceKes ?? 0)} · Posts directly to Financial Ledger.`}
      >
        <form onSubmit={handlePaySupplierSubmit} className="space-y-4">
          {payError && (
            <div
              className="p-3 rounded-xl border text-xs"
              style={{
                backgroundColor: 'var(--vb-danger-soft)',
                borderColor: 'var(--vb-danger)',
                color: 'var(--vb-danger)',
              }}
            >
              {payError}
            </div>
          )}

          {grnPo && grnPo.items.length > 0 && (
            <div>
              <label className="block text-xs font-semibold mb-1">PO Line Item</label>
              <select
                value={grnPoItemId || grnPo.items[0]?.id || ''}
                onChange={(e) => {
                  const chosenId = e.target.value;
                  setGrnPoItemId(chosenId);
                  const chosen = grnPo.items.find((i) => i.id === chosenId);
                  if (chosen) {
                    setReceivedWeightKg(
                      Math.max(1, Number((chosen.orderedKg - (chosen.receivedKg ?? 0)).toFixed(2)))
                    );
                  }
                }}
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              >
                {grnPo.items.map((item, idx) => {
                  const prod = getProduct(item.productId);
                  const rec = item.receivedKg ?? 0;
                  const rem = Math.max(0, Number((item.orderedKg - rec).toFixed(2)));
                  return (
                    <option key={item.id ?? `${item.productId}-${idx}`} value={item.id ?? ''}>
                      {prod?.name ?? item.productId} — Ordered {formatKg(item.orderedKg)} · Received {formatKg(rec)} · Remaining {formatKg(rem)}
                    </option>
                  );
                })}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Amount Paid (KSh)</label>
              <input
                type="number"
                min={1}
                max={payTarget?.payableBalanceKes ?? undefined}
                step={100}
                required
                value={payAmountKes}
                onChange={(e) => setPayAmountKes(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border text-sm tabular-nums"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Remittance Method</label>
              <select
                value={payMethod}
                onChange={(e) => setPayMethod(e.target.value as 'bank' | 'mpesa' | 'cash')}
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              >
                <option value="bank">Bank EFT / RTGS</option>
                <option value="mpesa">M-Pesa Paybill / B2B</option>
                <option value="cash">Cash Voucher</option>
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold mb-1">Bank / M-Pesa Reference</label>
              <input
                type="text"
                required
                value={payReference}
                onChange={(e) => setPayReference(e.target.value.toUpperCase())}
                placeholder="e.g. EFT-KCB-90421 or TKL88X12"
                className="w-full px-3 py-2 rounded-xl border text-sm font-mono"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold mb-1">Payment Note (optional)</label>
              <input
                type="text"
                value={payNote}
                onChange={(e) => setPayNote(e.target.value)}
                placeholder="e.g. Weekly abattoir settlement against GRN-2026-0195"
                className="w-full px-3 py-2 rounded-xl border text-sm"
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
              onClick={() => setPayTarget(null)}
              className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={payBusy}
              className="px-5 py-2 text-xs vb-btn-primary cursor-pointer disabled:opacity-50"
            >
              {payBusy ? 'Posting...' : 'Post Supplier Payment'}
            </button>
          </div>
        </form>
      </ModalShell>
    </div>
  );
}

