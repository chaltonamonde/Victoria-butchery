import { Building2, CreditCard, Plus, RefreshCw, Truck } from 'lucide-react';
import { useState } from 'react';
import type {
  DemoButcheryCreditCustomer,
  DemoCarcassOrder,
} from '../../data/butcheryDemoData';
import { formatKes, formatKg } from '../../utils/formatters';
import { ModalShell, StatusPill } from '../ui/MotionPrimitives';

export function ButcheryOrdersDebtsView({
  carcassOrders,
  creditCustomers,
  onCreateCarcassOrder,
  onRecordDebtPayment,
}: {
  carcassOrders: DemoCarcassOrder[];
  creditCustomers: DemoButcheryCreditCustomer[];
  onCreateCarcassOrder: (input: {
    destinationType: 'Hotel' | 'Gilgil Main Butchery';
    destinationName: string;
    carcassType: string;
    quantityKg: number;
    unitPriceKes: number;
  }) => void;
  onRecordDebtPayment: (customerId: string, amountKes: number, method: 'cash' | 'mpesa') => void;
}) {
  const [orderModalOpen, setOrderModalOpen] = useState(false);
  const [destType, setDestType] = useState<'Hotel' | 'Gilgil Main Butchery'>('Hotel');
  const [destName, setDestName] = useState('Enashipai Resort & Hotel');
  const [carcassType, setCarcassType] = useState('Grade A Beef Carcass Side');
  const [qtyKg, setQtyKg] = useState(140);
  const [unitPrice, setUnitPrice] = useState(585);

  const [payCust, setPayCust] = useState<DemoButcheryCreditCustomer | null>(null);
  const [payAmount, setPayAmount] = useState(10000);
  const [payMethod, setPayMethod] = useState<'cash' | 'mpesa'>('mpesa');

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
      {/* Left 6 Cols: Hotel & Gilgil Carcass Orders */}
      <section className="xl:col-span-6 vb-card rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <Truck className="w-4 h-4" style={{ color: 'var(--vb-gold)' }} />
              <h3 className="text-sm font-bold">Carcass Orders — Hotels &amp; Gilgil</h3>
            </div>
            <p className="text-xs mt-0.5" style={{ color: 'var(--vb-text-muted)' }}>
              Orders route directly to Nakuru Central System &amp; update branch stock on arrival.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setDestType('Hotel');
              setDestName('Enashipai Resort & Hotel');
              setQtyKg(140);
              setOrderModalOpen(true);
            }}
            className="px-3.5 py-2 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            New Carcass Order
          </button>
        </div>

        <div className="space-y-2.5">
          {carcassOrders.map((ord) => (
            <div key={ord.id} className="vb-card-solid p-3.5 space-y-1.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-mono font-bold">{ord.orderNumber}</span>
                  <StatusPill
                    label={ord.destinationType}
                    tone={ord.destinationType === 'Hotel' ? 'info' : 'gold'}
                  />
                </div>
                <StatusPill
                  label={ord.status}
                  tone={ord.status === 'Received at Gilgil' ? 'success' : ord.status === 'Dispatched' ? 'info' : 'warning'}
                />
              </div>
              <p className="font-semibold">{ord.destinationName}</p>
              <p style={{ color: 'var(--vb-text-muted)' }}>
                {ord.carcassType} · {formatKg(ord.quantityKg)} @ {formatKes(ord.unitPriceKes)}/kg
              </p>
              <div className="flex items-center justify-between pt-1 border-t" style={{ borderColor: 'var(--vb-line)' }}>
                <span className="inline-flex items-center gap-1 text-[11px]" style={{ color: 'var(--vb-success)' }}>
                  <RefreshCw className="w-3 h-3" />
                  Synced with Main System
                </span>
                <strong className="tabular-nums">{formatKes(ord.totalKes)}</strong>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Right 6 Cols: Debts & Payments */}
      <section className="xl:col-span-6 vb-card rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <Building2 className="w-4 h-4" style={{ color: 'var(--vb-accent-strong)' }} />
              <h3 className="text-sm font-bold">Gilgil Credit Debts &amp; Collections</h3>
            </div>
            <p className="text-xs mt-0.5" style={{ color: 'var(--vb-text-muted)' }}>
              Main Office sets credit limits; Salesperson collects Cash / M-Pesa Till payments against debts.
            </p>
          </div>
          <StatusPill
            label={`Total Owed: ${formatKes(creditCustomers.reduce((s, c) => s + c.currentDebtKes, 0))}`}
            tone="warning"
          />
        </div>

        <div className="space-y-2.5">
          {creditCustomers.map((c) => {
            const locked = c.overdueDays > 30 && c.currentDebtKes > 0;
            return (
              <div key={c.id} className="vb-card-solid p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold">{c.name}</span>
                    <StatusPill
                      label={locked ? `${c.overdueDays}d Overdue Lock` : `${c.overdueDays}d`}
                      tone={locked ? 'danger' : 'success'}
                    />
                  </div>
                  <p style={{ color: 'var(--vb-text-muted)' }}>
                    {c.type} · {c.phone} · Limit {formatKes(c.creditLimitKes)}
                  </p>
                  <p className="font-bold tabular-nums" style={{ color: c.currentDebtKes > 0 ? 'var(--vb-gold)' : 'var(--vb-success)' }}>
                    Current Debt: {formatKes(c.currentDebtKes)}
                  </p>
                </div>

                <button
                  type="button"
                  disabled={c.currentDebtKes <= 0}
                  onClick={() => {
                    setPayCust(c);
                    setPayAmount(Math.min(20000, c.currentDebtKes));
                    setPayMethod('mpesa');
                  }}
                  className="px-3.5 py-2 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
                >
                  <CreditCard className="w-3.5 h-3.5" />
                  Record Payment
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* New Carcass Order Modal */}
      <ModalShell
        open={orderModalOpen}
        onClose={() => setOrderModalOpen(false)}
        title="New Carcass Order (Hotels / Gilgil Restock)"
        subtitle="Automatically pushes order into Victoria Main System (Nakuru Plant) without duplicating data."
        maxWidthClass="max-w-md"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onCreateCarcassOrder({
              destinationType: destType,
              destinationName: destName,
              carcassType,
              quantityKg: qtyKg,
              unitPriceKes: unitPrice,
            });
            setOrderModalOpen(false);
          }}
          className="space-y-3 text-xs"
        >
          <div className="grid grid-cols-2 gap-2">
            {(['Hotel', 'Gilgil Main Butchery'] as const).map((dt) => (
              <button
                key={dt}
                type="button"
                onClick={() => {
                  setDestType(dt);
                  setDestName(dt === 'Hotel' ? 'Enashipai Resort & Hotel' : 'Gilgil Main Butchery (Restock)');
                  setUnitPrice(dt === 'Hotel' ? 585 : 500);
                }}
                className="py-2 px-3 rounded-xl border font-semibold cursor-pointer"
                style={{
                  backgroundColor: destType === dt ? 'var(--vb-accent-strong)' : 'var(--vb-bg-elevated)',
                  borderColor: destType === dt ? 'var(--vb-accent-strong)' : 'var(--vb-line)',
                  color: destType === dt ? '#fff' : 'var(--vb-text)',
                }}
              >
                {dt}
              </button>
            ))}
          </div>
          <div>
            <label className="block font-semibold mb-1">Destination Name</label>
            <input
              type="text"
              required
              value={destName}
              onChange={(e) => setDestName(e.target.value)}
              className="w-full vb-input text-xs"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1">Carcass Specification</label>
            <select
              value={carcassType}
              onChange={(e) => setCarcassType(e.target.value)}
              className="w-full vb-input text-xs"
            >
              <option value="Grade A Beef Carcass Side">Grade A Beef Carcass Side</option>
              <option value="Grade A Beef Hindquarter Carcass">Grade A Beef Hindquarter Carcass</option>
              <option value="Prime Baringo Goat Carcasses (Whole)">Prime Baringo Goat Carcasses (Whole)</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block font-semibold mb-1">Estimated Weight (kg)</label>
              <input
                type="number"
                min={10}
                value={qtyKg}
                onChange={(e) => setQtyKg(Number(e.target.value))}
                className="w-full vb-input text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">Price / kg (KSh)</label>
              <input
                type="number"
                min={100}
                value={unitPrice}
                onChange={(e) => setUnitPrice(Number(e.target.value))}
                className="w-full vb-input text-sm tabular-nums"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setOrderModalOpen(false)} className="px-3.5 py-2 vb-btn-secondary cursor-pointer">
              Cancel
            </button>
            <button type="submit" className="px-4 py-2 vb-btn-primary cursor-pointer">
              Send Carcass Order ({formatKes(qtyKg * unitPrice)})
            </button>
          </div>
        </form>
      </ModalShell>

      {/* Collect Debt Payment Modal */}
      <ModalShell
        open={Boolean(payCust)}
        onClose={() => setPayCust(null)}
        title={`Collect Debt Payment · ${payCust?.name ?? ''}`}
        subtitle="Automatically updates customer debt balance in Gilgil and Main Office Accounts."
        maxWidthClass="max-w-md"
      >
        {payCust && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              onRecordDebtPayment(payCust.id, payAmount, payMethod);
              setPayCust(null);
            }}
            className="space-y-3 text-xs"
          >
            <div>
              <label className="block font-semibold mb-1">
                Amount Paid (KSh · Balance {formatKes(payCust.currentDebtKes)})
              </label>
              <input
                type="number"
                min={100}
                max={payCust.currentDebtKes}
                value={payAmount}
                onChange={(e) => setPayAmount(Number(e.target.value))}
                className="w-full vb-input text-sm tabular-nums"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              {(['mpesa', 'cash'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setPayMethod(m)}
                  className="py-2 rounded-xl border font-semibold cursor-pointer"
                  style={{
                    backgroundColor: payMethod === m ? 'var(--vb-accent-strong)' : 'var(--vb-bg-elevated)',
                    borderColor: payMethod === m ? 'var(--vb-accent-strong)' : 'var(--vb-line)',
                    color: payMethod === m ? '#fff' : 'var(--vb-text)',
                  }}
                >
                  {m === 'mpesa' ? 'M-Pesa Till' : 'Cash'}
                </button>
              ))}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setPayCust(null)} className="px-3.5 py-2 vb-btn-secondary cursor-pointer">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 vb-btn-primary cursor-pointer">
                Save Payment
              </button>
            </div>
          </form>
        )}
      </ModalShell>
    </div>
  );
}

