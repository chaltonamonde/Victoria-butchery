import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  CreditCard,
  Minus,
  Plus,
  Receipt,
  Scale,
  ShoppingBag,
  Smartphone,
  Trash2,
  WifiOff,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import type {
  DemoButcheryCategory,
  DemoButcheryCreditCustomer,
  DemoButcheryProduct,
  DemoButcherySaleRecord,
  DemoPaymentMethod,
} from '../../data/butcheryDemoData';
import { formatKes } from '../../utils/formatters';
import { ModalShell, StatusPill } from '../ui/MotionPrimitives';

interface CartLine {
  productId: string;
  qty: number;
}

const CATEGORY_TABS: { id: 'all' | DemoButcheryCategory; label: string }[] = [
  { id: 'all', label: 'All Cuts' },
  { id: 'beef', label: 'Beef' },
  { id: 'goat', label: 'Goat (Mbuzi)' },
  { id: 'chicken', label: 'Chicken' },
  { id: 'bone_soup', label: 'Bone Soup' },
  { id: 'other', label: 'Others' },
];

export function ButcheryPosView({
  products,
  creditCustomers,
  sales,
  isOffline,
  onCompleteSale,
}: {
  products: DemoButcheryProduct[];
  creditCustomers: DemoButcheryCreditCustomer[];
  sales: DemoButcherySaleRecord[];
  isOffline: boolean;
  onCompleteSale: (input: {
    items: { productId: string; qty: number }[];
    paymentMethod: DemoPaymentMethod;
    mpesaRef?: string;
    customerId?: string;
    cashTenderedKes?: number;
  }) => { ok: boolean; message: string; sale?: DemoButcherySaleRecord };
}) {
  const [catFilter, setCatFilter] = useState<'all' | DemoButcheryCategory>('all');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [selectedProductForScale, setSelectedProductForScale] = useState<string>('');
  const [scaleConnected, setScaleConnected] = useState(false);
  const [scaleReadingKg, setScaleReadingKg] = useState<number>(1.45);
  const [manualWeightKg, setManualWeightKg] = useState<number>(1.0);

  const [paymentMethod, setPaymentMethod] = useState<DemoPaymentMethod>('cash');
  const [cashTendered, setCashTendered] = useState<number>(0);
  const [mpesaMode, setMpesaMode] = useState<'stk' | 'manual'>('stk');
  const [mpesaPhone, setMpesaPhone] = useState('0712 345 678');
  const [mpesaRef, setMpesaRef] = useState('');
  const [stkBusy, setStkBusy] = useState(false);
  const [stkConfirmedCode, setStkConfirmedCode] = useState<string | null>(null);
  const [creditCustomerId, setCreditCustomerId] = useState(creditCustomers[0]?.id ?? '');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [receiptModalSale, setReceiptModalSale] = useState<DemoButcherySaleRecord | null>(null);

  const productMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const weightProducts = useMemo(() => products.filter((p) => p.unit === 'kg'), [products]);
  const activeScaleProd =
    productMap.get(selectedProductForScale) ?? weightProducts[0] ?? products[0];

  const filteredProducts = useMemo(
    () =>
      catFilter === 'all'
        ? products
        : products.filter((p) => p.category === catFilter),
    [catFilter, products]
  );

  const availableQty = (p: DemoButcheryProduct) =>
    Number((p.openingQty + p.receivedFromPlantQty - p.soldQty - p.lossQty).toFixed(2));

  const addOrIncrementCart = (productId: string, qtyToAdd: number) => {
    setErrorMsg(null);
    setCart((prev) => {
      const idx = prev.findIndex((c) => c.productId === productId);
      if (idx >= 0) {
        return prev.map((c, i) =>
          i === idx ? { ...c, qty: Number((c.qty + qtyToAdd).toFixed(3)) } : c
        );
      }
      return [...prev, { productId, qty: Number(qtyToAdd.toFixed(3)) }];
    });
  };

  const cartDetailed = useMemo(() => {
    return cart
      .map((line) => {
        const prod = productMap.get(line.productId);
        if (!prod) return null;
        const lineTotalKes = Math.round(line.qty * prod.sellingPriceKes);
        const stockLeft = availableQty(prod);
        return { ...line, prod, lineTotalKes, stockLeft };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
  }, [cart, productMap]);

  const cartTotalKes = cartDetailed.reduce((s, x) => s + x.lineTotalKes, 0);
  const selectedCreditCust = creditCustomers.find((c) => c.id === creditCustomerId);
  const lowStockWarning = cartDetailed.some((item) => item.qty > item.stockLeft);

  const handleSimulateScaleRead = () => {
    const sampleWeights = [0.75, 1.25, 1.45, 2.1, 2.65, 3.4];
    const nextW = sampleWeights[Math.floor(Math.random() * sampleWeights.length)];
    setScaleReadingKg(nextW);
    setManualWeightKg(nextW);
  };

  const handleTriggerSandboxStk = () => {
    if (isOffline) {
      setErrorMsg('Internet is offline. Switch to Manual M-Pesa Code or Cash.');
      return;
    }
    setErrorMsg(null);
    setStkBusy(true);
    window.setTimeout(() => {
      const code = `SBX${Math.floor(100000 + Math.random() * 899999)}`;
      setStkConfirmedCode(code);
      setMpesaRef(code);
      setStkBusy(false);
    }, 650);
  };

  const handleCheckout = () => {
    setErrorMsg(null);
    if (cartDetailed.length === 0) {
      setErrorMsg('Tap at least one meat product, chicken piece, or soup cup first.');
      return;
    }
    if (paymentMethod === 'mpesa') {
      const ref = (mpesaMode === 'stk' ? stkConfirmedCode ?? mpesaRef : mpesaRef).trim();
      if (!ref || ref.length < 4) {
        setErrorMsg('Complete the Sandbox Till STK push or enter the customer M-Pesa code.');
        return;
      }
    }
    if (paymentMethod === 'credit' && !selectedCreditCust) {
      setErrorMsg('Select an approved credit customer.');
      return;
    }

    const res = onCompleteSale({
      items: cart.map((c) => ({ ...c })),
      paymentMethod,
      mpesaRef: paymentMethod === 'mpesa' ? (stkConfirmedCode ?? mpesaRef).trim() : undefined,
      customerId: paymentMethod === 'credit' ? creditCustomerId : undefined,
      cashTenderedKes: paymentMethod === 'cash' ? cashTendered : undefined,
    });

    if (!res.ok) {
      setErrorMsg(res.message);
      return;
    }

    setCart([]);
    setStkConfirmedCode(null);
    setMpesaRef('');
    setCashTendered(0);
    if (res.sale) {
      setReceiptModalSale(res.sale);
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
      {/* Left 7 Cols: Scale Bar + Category Tabs + Product Grid */}
      <div className="xl:col-span-7 space-y-4">
        {/* Digital Scale & Manual Backup Strip */}
        <section className="vb-card rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Scale className="w-4 h-4" style={{ color: 'var(--vb-gold)' }} />
              <h3 className="text-sm font-bold">Digital Scale &amp; Manual Weight Entry</h3>
              <StatusPill
                label={scaleConnected ? 'Scale Connected (Demo)' : 'Manual Backup Ready'}
                tone={scaleConnected ? 'success' : 'info'}
              />
            </div>
            <button
              type="button"
              onClick={() => setScaleConnected((v) => !v)}
              className="px-3 py-1.5 text-xs vb-btn-secondary cursor-pointer"
            >
              {scaleConnected ? 'Disconnect Scale' : 'Connect Scale (Demo)'}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
            <div className="sm:col-span-5">
              <label className="block text-[11px] font-semibold mb-1">Weighed Cut (kg)</label>
              <select
                value={activeScaleProd?.id ?? ''}
                onChange={(e) => setSelectedProductForScale(e.target.value)}
                className="w-full vb-input text-xs"
              >
                {weightProducts.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({formatKes(p.sellingPriceKes)}/kg)
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-3">
              <label className="block text-[11px] font-semibold mb-1">
                {scaleConnected ? `Scale (${scaleReadingKg.toFixed(2)} kg)` : 'Manual Weight (kg)'}
              </label>
              <input
                type="number"
                step="0.05"
                min="0.1"
                value={manualWeightKg}
                onChange={(e) => setManualWeightKg(Number(e.target.value))}
                className="w-full vb-input text-sm font-bold tabular-nums"
              />
            </div>

            <div className="sm:col-span-4 flex gap-2">
              {scaleConnected && (
                <button
                  type="button"
                  onClick={handleSimulateScaleRead}
                  className="px-3 py-2 text-xs vb-btn-secondary cursor-pointer whitespace-nowrap"
                >
                  Read Scale
                </button>
              )}
              <button
                type="button"
                disabled={!activeScaleProd || manualWeightKg <= 0}
                onClick={() => activeScaleProd && addOrIncrementCart(activeScaleProd.id, manualWeightKg)}
                className="flex-1 px-3 py-2 text-xs vb-btn-primary cursor-pointer disabled:opacity-45"
              >
                + Add {manualWeightKg} kg
              </button>
            </div>
          </div>
        </section>

        {/* Category Filter Tabs */}
        <div className="flex flex-wrap gap-2">
          {CATEGORY_TABS.map((t) => {
            const active = catFilter === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setCatFilter(t.id)}
                className="px-3.5 py-2 rounded-xl text-xs font-semibold border cursor-pointer transition-colors"
                style={{
                  backgroundColor: active ? 'var(--vb-accent-strong)' : 'var(--vb-panel)',
                  borderColor: active ? 'var(--vb-accent-strong)' : 'var(--vb-line)',
                  color: active ? '#ffffff' : 'var(--vb-text)',
                }}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Fast Counter Product Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {filteredProducts.map((prod) => {
            const avail = availableQty(prod);
            const quickAmt = prod.unit === 'kg' ? 1.0 : 1;
            return (
              <div
                key={prod.id}
                className="vb-card vb-card-interactive rounded-2xl p-3.5 flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded-full border"
                      style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text-muted)' }}>
                      {prod.unit.toUpperCase()}
                    </span>
                    <StatusPill
                      label={`${avail} ${prod.unit}`}
                      tone={avail <= 10 ? 'warning' : 'success'}
                    />
                  </div>
                  <p className="font-bold text-sm mt-2 leading-snug">{prod.name}</p>
                  <p className="text-base font-extrabold tabular-nums mt-1" style={{ color: 'var(--vb-gold)' }}>
                    {formatKes(prod.sellingPriceKes)} / {prod.unit}
                  </p>
                </div>

                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => addOrIncrementCart(prod.id, quickAmt)}
                    className="flex-1 py-2 px-2.5 text-xs vb-btn-primary cursor-pointer inline-flex items-center justify-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add {quickAmt} {prod.unit}
                  </button>
                  {prod.unit === 'kg' && (
                    <button
                      type="button"
                      onClick={() => addOrIncrementCart(prod.id, 0.5)}
                      className="py-2 px-2.5 text-xs vb-btn-secondary cursor-pointer"
                    >
                      +0.5
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Right 5 Cols: Cart + Payment Checkout + Today's Counter Receipts */}
      <div className="xl:col-span-5 space-y-4">
        <section className="vb-card rounded-2xl p-4 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShoppingBag className="w-4 h-4" style={{ color: 'var(--vb-accent-strong)' }} />
              <h3 className="text-sm font-bold">Gilgil Counter Cart</h3>
            </div>
            {cartDetailed.length > 0 && (
              <button
                type="button"
                onClick={() => setCart([])}
                className="text-xs font-semibold cursor-pointer hover:underline"
                style={{ color: 'var(--vb-danger)' }}
              >
                Clear Cart
              </button>
            )}
          </div>

          {errorMsg && (
            <div
              className="p-2.5 rounded-xl border text-xs"
              style={{
                backgroundColor: 'var(--vb-danger-soft)',
                borderColor: 'var(--vb-danger)',
                color: 'var(--vb-danger)',
              }}
            >
              {errorMsg}
            </div>
          )}

          {lowStockWarning && (
            <div
              className="p-2.5 rounded-xl border text-xs flex items-center gap-2"
              style={{
                backgroundColor: 'var(--vb-warning-soft)',
                borderColor: 'var(--vb-warning)',
                color: 'var(--vb-warning)',
              }}
            >
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>
                Quantity exceeds cached shelf stock — allowed with soft warning for Main Office review.
              </span>
            </div>
          )}

          {cartDetailed.length === 0 ? (
            <p className="text-xs py-6 text-center" style={{ color: 'var(--vb-text-muted)' }}>
              Tap a meat cut, chicken piece, or soup cup on the left to ring up a sale.
            </p>
          ) : (
            <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
              {cartDetailed.map(({ prod, qty, lineTotalKes }) => (
                <div
                  key={prod.id}
                  className="vb-card-solid p-2.5 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold truncate">{prod.name}</p>
                    <p style={{ color: 'var(--vb-text-muted)' }}>
                      {qty} {prod.unit} × {formatKes(prod.sellingPriceKes)}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        setCart((prev) =>
                          prev
                            .map((c) =>
                              c.productId === prod.id
                                ? { ...c, qty: Number((c.qty - (prod.unit === 'kg' ? 0.5 : 1)).toFixed(2)) }
                                : c
                            )
                            .filter((c) => c.qty > 0)
                        )
                      }
                      className="p-1 rounded border cursor-pointer"
                      style={{ borderColor: 'var(--vb-line)' }}
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <span className="font-bold tabular-nums w-20 text-right">
                      {formatKes(lineTotalKes)}
                    </span>
                    <button
                      type="button"
                      onClick={() => setCart((prev) => prev.filter((c) => c.productId !== prod.id))}
                      className="p-1 rounded border cursor-pointer"
                      style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-danger)' }}
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div
            className="p-3 rounded-xl border flex items-center justify-between"
            style={{ backgroundColor: 'var(--vb-gold-soft)', borderColor: 'var(--vb-line-gold)' }}
          >
            <span className="text-xs font-bold uppercase tracking-wider">Total Due</span>
            <span className="font-display text-2xl font-extrabold tabular-nums">
              {formatKes(cartTotalKes)}
            </span>
          </div>

          {/* Payment Method Selector */}
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'cash', label: 'Cash', icon: Banknote },
                { id: 'mpesa', label: 'M-Pesa Till', icon: Smartphone },
                { id: 'credit', label: 'Credit', icon: CreditCard },
              ] as const
            ).map((m) => {
              const Icon = m.icon;
              const active = paymentMethod === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setPaymentMethod(m.id);
                    setErrorMsg(null);
                  }}
                  className="py-2 px-2 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                  style={{
                    backgroundColor: active ? 'var(--vb-accent-strong)' : 'var(--vb-bg-elevated)',
                    borderColor: active ? 'var(--vb-accent-strong)' : 'var(--vb-line)',
                    color: active ? '#ffffff' : 'var(--vb-text)',
                  }}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {m.label}
                </button>
              );
            })}
          </div>

          {paymentMethod === 'cash' && (
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div>
                <label className="block font-semibold mb-1">Cash Tendered (KSh)</label>
                <input
                  type="number"
                  min={0}
                  value={cashTendered || ''}
                  placeholder={String(cartTotalKes)}
                  onChange={(e) => setCashTendered(Number(e.target.value))}
                  className="w-full vb-input text-sm tabular-nums"
                />
              </div>
              <div className="vb-card-solid p-2.5 flex flex-col justify-center">
                <span style={{ color: 'var(--vb-text-muted)' }}>Change Due</span>
                <strong className="text-sm tabular-nums" style={{ color: 'var(--vb-success)' }}>
                  {formatKes(Math.max(0, (cashTendered || cartTotalKes) - cartTotalKes))}
                </strong>
              </div>
            </div>
          )}

          {paymentMethod === 'mpesa' && (
            <div className="vb-card-solid p-3 space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold">BuyGoods Till: 5598120 (Sandbox)</span>
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => setMpesaMode('stk')}
                    className="px-2 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer"
                    style={{
                      backgroundColor: mpesaMode === 'stk' ? 'var(--vb-accent-soft)' : 'transparent',
                      borderColor: 'var(--vb-line)',
                    }}
                  >
                    STK Push
                  </button>
                  <button
                    type="button"
                    onClick={() => setMpesaMode('manual')}
                    className="px-2 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer"
                    style={{
                      backgroundColor: mpesaMode === 'manual' ? 'var(--vb-accent-soft)' : 'transparent',
                      borderColor: 'var(--vb-line)',
                    }}
                  >
                    SMS Code
                  </button>
                </div>
              </div>

              {mpesaMode === 'stk' ? (
                <div className="space-y-2">
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={mpesaPhone}
                      onChange={(e) => setMpesaPhone(e.target.value)}
                      placeholder="07XX XXX XXX"
                      className="flex-1 vb-input text-xs"
                    />
                    <button
                      type="button"
                      disabled={stkBusy || cartTotalKes <= 0}
                      onClick={handleTriggerSandboxStk}
                      className="px-3 py-1.5 vb-btn-secondary text-xs cursor-pointer disabled:opacity-45"
                    >
                      {stkBusy ? 'Sending...' : 'Send Sandbox Prompt'}
                    </button>
                  </div>
                  {stkConfirmedCode && (
                    <p className="font-semibold flex items-center gap-1" style={{ color: 'var(--vb-success)' }}>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Sandbox Confirmed: {stkConfirmedCode}
                    </p>
                  )}
                </div>
              ) : (
                <div>
                  <label className="block font-semibold mb-1">M-Pesa SMS Confirmation Code</label>
                  <input
                    type="text"
                    value={mpesaRef}
                    onChange={(e) => setMpesaRef(e.target.value.toUpperCase())}
                    placeholder="e.g. UBL4R82KMP"
                    className="w-full vb-input text-xs font-mono"
                  />
                </div>
              )}
            </div>
          )}

          {paymentMethod === 'credit' && (
            <div className="vb-card-solid p-3 space-y-2 text-xs">
              <label className="block font-semibold">Select Main-Office Credit Customer</label>
              <select
                value={creditCustomerId}
                onChange={(e) => setCreditCustomerId(e.target.value)}
                className="w-full vb-input text-xs"
              >
                {creditCustomers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} (Debt {formatKes(c.currentDebtKes)} / Limit {formatKes(c.creditLimitKes)})
                  </option>
                ))}
              </select>
              {selectedCreditCust && (
                <div className="flex items-center justify-between text-[11px]">
                  <span style={{ color: 'var(--vb-text-muted)' }}>
                    Available: {formatKes(Math.max(0, selectedCreditCust.creditLimitKes - selectedCreditCust.currentDebtKes))}
                  </span>
                  <StatusPill
                    label={
                      selectedCreditCust.overdueDays > 30
                        ? `BLOCKED (${selectedCreditCust.overdueDays}d overdue)`
                        : `${selectedCreditCust.overdueDays}d current`
                    }
                    tone={selectedCreditCust.overdueDays > 30 ? 'danger' : 'success'}
                  />
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            disabled={cartDetailed.length === 0}
            onClick={handleCheckout}
            className="w-full py-3 text-xs vb-btn-primary font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45"
          >
            {isOffline ? <WifiOff className="w-4 h-4" /> : <Receipt className="w-4 h-4" />}
            {isOffline ? 'Save Offline Receipt (Will Auto-Sync)' : 'Complete Sale & Print Receipt'}
          </button>
        </section>

        {/* Recent Counter Receipts */}
        <section className="vb-card rounded-2xl p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider">Recent Gilgil Receipts</h3>
            <span className="text-[11px]" style={{ color: 'var(--vb-text-muted)' }}>
              {sales.length} total
            </span>
          </div>
          <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
            {sales.slice(0, 8).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setReceiptModalSale(s)}
                className="w-full text-left vb-card-solid p-2.5 flex items-center justify-between gap-2 text-xs cursor-pointer hover:border-[var(--vb-accent-strong)]"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono font-bold">{s.receiptNo}</span>
                    <StatusPill
                      label={s.synced ? 'Synced' : 'Queued Offline'}
                      tone={s.synced ? 'success' : 'warning'}
                    />
                  </div>
                  <p className="truncate mt-0.5" style={{ color: 'var(--vb-text-muted)' }}>
                    {s.customerName} · {s.paymentMethod.toUpperCase()}
                    {s.mpesaRef ? ` (${s.mpesaRef})` : ''}
                  </p>
                </div>
                <strong className="tabular-nums shrink-0">{formatKes(s.totalKes)}</strong>
              </button>
            ))}
          </div>
        </section>
      </div>

      {/* Receipt Preview Modal */}
      <ModalShell
        open={Boolean(receiptModalSale)}
        onClose={() => setReceiptModalSale(null)}
        title={`Gilgil Counter Receipt · ${receiptModalSale?.receiptNo ?? ''}`}
        subtitle={
          receiptModalSale?.synced
            ? 'Synced to Victoria Main System.'
            : 'Saved offline locally with duplicate-safe Receipt ID.'
        }
        maxWidthClass="max-w-md"
      >
        {receiptModalSale && (
          <div className="space-y-3 text-xs">
            <div className="vb-card-solid p-3 space-y-1">
              <p className="font-bold">VICTORIA BUTCHERIES LIMITED — GILGIL</p>
              <p style={{ color: 'var(--vb-text-muted)' }}>
                {receiptModalSale.createdAt} · {receiptModalSale.customerName}
              </p>
              <p style={{ color: 'var(--vb-text-muted)' }}>
                Payment: <strong>{receiptModalSale.paymentMethod.toUpperCase()}</strong>
                {receiptModalSale.mpesaRef ? ` · Ref ${receiptModalSale.mpesaRef}` : ''}
              </p>
              <p className="font-mono text-[10px]" style={{ color: 'var(--vb-text-soft)' }}>
                Idempotency Key: {receiptModalSale.clientReceiptId}
              </p>
            </div>
            <div className="space-y-1.5">
              {receiptModalSale.items.map((it) => (
                <div key={it.productId} className="flex justify-between border-b pb-1" style={{ borderColor: 'var(--vb-line)' }}>
                  <span>
                    {it.productName} ({it.qty} {it.unit})
                  </span>
                  <strong className="tabular-nums">{formatKes(it.lineTotalKes)}</strong>
                </div>
              ))}
            </div>
            <div className="flex justify-between text-sm font-bold pt-1">
              <span>Total Paid</span>
              <span style={{ color: 'var(--vb-gold)' }}>{formatKes(receiptModalSale.totalKes)}</span>
            </div>
          </div>
        )}
      </ModalShell>
    </div>
  );
}

