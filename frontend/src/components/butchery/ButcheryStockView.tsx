import { AlertTriangle, CheckCircle2, ClipboardCheck, Flame, PackageCheck } from 'lucide-react';
import { useState } from 'react';
import type { DemoButcheryProduct } from '../../data/butcheryDemoData';
import { formatKes } from '../../utils/formatters';
import { ModalShell, StatusPill } from '../ui/MotionPrimitives';

export function ButcheryStockView({
  products,
  onRecordLoss,
  onSavePhysicalCount,
}: {
  products: DemoButcheryProduct[];
  onRecordLoss: (productId: string, lossQty: number, reason: string) => void;
  onSavePhysicalCount: (counts: Record<string, number>) => void;
}) {
  const [lossProdId, setLossProdId] = useState(products[0]?.id ?? '');
  const [lossQty, setLossQty] = useState(1.0);
  const [lossReason, setLossReason] = useState('');
  const [lossModalOpen, setLossModalOpen] = useState(false);

  const [physicalDraft, setPhysicalDraft] = useState<Record<string, number>>(() => {
    const init: Record<string, number> = {};
    for (const p of products) {
      init[p.id] = Number(
        (p.openingQty + p.receivedFromPlantQty - p.soldQty - p.lossQty).toFixed(2)
      );
    }
    return init;
  });
  const [countSubmittedMsg, setCountSubmittedMsg] = useState<string | null>(null);

  const expectedOf = (p: DemoButcheryProduct) =>
    Number((p.openingQty + p.receivedFromPlantQty - p.soldQty - p.lossQty).toFixed(2));

  const totalVarianceKes = products.reduce((sum, p) => {
    const exp = expectedOf(p);
    const counted = p.physicalCountQty ?? physicalDraft[p.id] ?? exp;
    return sum + Math.round((counted - exp) * p.allocatedCostKes);
  }, 0);

  return (
    <div className="space-y-5">
      {/* Top Action Strip */}
      <section className="vb-card rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <PackageCheck className="w-4 h-4" style={{ color: 'var(--vb-gold)' }} />
            <h3 className="text-sm font-bold">
              Gilgil Shop Stock, Sales Reduction &amp; End-of-Day Count
            </h3>
          </div>
          <p className="text-xs mt-0.5" style={{ color: 'var(--vb-text-muted)' }}>
            Received from Nakuru Plant (`PRODUCTION_TO_BUTCHERY`) − Counter Sales − Recorded Losses = Expected Closing Balance.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              setLossProdId(products[0]?.id ?? '');
              setLossQty(1);
              setLossReason('');
              setLossModalOpen(true);
            }}
            className="px-3.5 py-2 text-xs vb-btn-secondary inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Flame className="w-3.5 h-3.5" />
            Record Loss / Spoilage
          </button>
          <button
            type="button"
            onClick={() => {
              onSavePhysicalCount(physicalDraft);
              setCountSubmittedMsg('End-of-day stock count saved & sent to Main Office.');
            }}
            className="px-4 py-2 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer"
          >
            <ClipboardCheck className="w-3.5 h-3.5" />
            Save End-of-Day Count
          </button>
        </div>
      </section>

      {countSubmittedMsg && (
        <div
          className="p-3 rounded-xl border text-xs flex items-center gap-2"
          style={{
            backgroundColor: 'var(--vb-success-soft)',
            borderColor: 'var(--vb-success)',
            color: 'var(--vb-success)',
          }}
        >
          <CheckCircle2 className="w-4 h-4" />
          <span>{countSubmittedMsg}</span>
        </div>
      )}

      {/* Variance Summary Banner */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="vb-card rounded-2xl p-4">
          <p className="text-[11px] uppercase tracking-wider" style={{ color: 'var(--vb-text-muted)' }}>
            Active SKUs at Gilgil
          </p>
          <p className="text-xl font-bold tabular-nums mt-1">{products.length} Products</p>
        </div>
        <div className="vb-card rounded-2xl p-4">
          <p className="text-[11px] uppercase tracking-wider" style={{ color: 'var(--vb-text-muted)' }}>
            Total Recorded Losses Today
          </p>
          <p className="text-xl font-bold tabular-nums mt-1" style={{ color: 'var(--vb-warning)' }}>
            {products.reduce((s, p) => s + p.lossQty, 0).toFixed(1)} units
          </p>
        </div>
        <div className="vb-card rounded-2xl p-4">
          <p className="text-[11px] uppercase tracking-wider" style={{ color: 'var(--vb-text-muted)' }}>
            Count Variance Value
          </p>
          <p
            className="text-xl font-bold tabular-nums mt-1"
            style={{ color: totalVarianceKes < 0 ? 'var(--vb-danger)' : 'var(--vb-success)' }}
          >
            {formatKes(totalVarianceKes)}
          </p>
        </div>
      </div>

      {/* Stock Movement & End-of-Day Count Table */}
      <section className="vb-card rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr
                className="border-b uppercase tracking-wider text-[10px]"
                style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text-soft)' }}
              >
                <th className="py-3 px-4">Product</th>
                <th className="py-3 px-3 text-right">Opening</th>
                <th className="py-3 px-3 text-right">+ Received</th>
                <th className="py-3 px-3 text-right">&minus; Sold</th>
                <th className="py-3 px-3 text-right">&minus; Losses</th>
                <th className="py-3 px-3 text-right">Expected</th>
                <th className="py-3 px-3 text-right">Physical Count</th>
                <th className="py-3 px-4 text-right">Variance</th>
              </tr>
            </thead>
            <tbody>
              {products.map((p) => {
                const exp = expectedOf(p);
                const phys = physicalDraft[p.id] ?? p.physicalCountQty ?? exp;
                const diff = Number((phys - exp).toFixed(2));
                return (
                  <tr key={p.id} className="border-b" style={{ borderColor: 'var(--vb-line)' }}>
                    <td className="py-2.5 px-4">
                      <p className="font-semibold">{p.name}</p>
                      <p className="text-[10px] font-mono" style={{ color: 'var(--vb-text-muted)' }}>
                        {p.sku} · {p.unit.toUpperCase()}
                      </p>
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums">{p.openingQty}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums font-semibold" style={{ color: 'var(--vb-success)' }}>
                      +{p.receivedFromPlantQty}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums font-semibold" style={{ color: 'var(--vb-accent-strong)' }}>
                      {p.soldQty}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums" style={{ color: 'var(--vb-warning)' }}>
                      {p.lossQty}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums font-bold">{exp}</td>
                    <td className="py-2.5 px-3 text-right">
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        value={phys}
                        onChange={(e) =>
                          setPhysicalDraft((prev) => ({
                            ...prev,
                            [p.id]: Number(e.target.value),
                          }))
                        }
                        className="w-20 vb-input text-xs text-right tabular-nums py-1 px-2"
                      />
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <StatusPill
                        label={`${diff > 0 ? '+' : ''}${diff} ${p.unit}`}
                        tone={Math.abs(diff) <= 0.1 ? 'success' : diff < 0 ? 'danger' : 'warning'}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <ModalShell
        open={lossModalOpen}
        onClose={() => setLossModalOpen(false)}
        title="Record Retail Stock Loss / Spoilage"
        subtitle="Logs bone trim, drip shrinkage, or spilled soup cups so end-of-day variance stays accurate."
        maxWidthClass="max-w-md"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!lossProdId || lossQty <= 0) return;
            onRecordLoss(lossProdId, lossQty, lossReason || 'Counter trim / shrinkage');
            setLossModalOpen(false);
          }}
          className="space-y-3 text-xs"
        >
          <div>
            <label className="block font-semibold mb-1">Product</label>
            <select
              value={lossProdId}
              onChange={(e) => setLossProdId(e.target.value)}
              className="w-full vb-input text-xs"
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.unit})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-semibold mb-1">Loss Quantity</label>
            <input
              type="number"
              step="0.1"
              min="0.1"
              value={lossQty}
              onChange={(e) => setLossQty(Number(e.target.value))}
              className="w-full vb-input text-sm tabular-nums"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1">Reason</label>
            <input
              type="text"
              required
              value={lossReason}
              onChange={(e) => setLossReason(e.target.value)}
              placeholder="e.g. Bone trim waste or spilled cup"
              className="w-full vb-input text-xs"
            />
          </div>
          <div className="flex items-center gap-2 p-2.5 rounded-xl border" style={{ borderColor: 'var(--vb-line)' }}>
            <AlertTriangle className="w-4 h-4 shrink-0" style={{ color: 'var(--vb-warning)' }} />
            <span>Losses &gt; 15 kg automatically trigger Main Office approval in real build.</span>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setLossModalOpen(false)} className="px-3.5 py-2 vb-btn-secondary cursor-pointer">
              Cancel
            </button>
            <button type="submit" className="px-4 py-2 vb-btn-primary cursor-pointer">
              Save Loss
            </button>
          </div>
        </form>
      </ModalShell>
    </div>
  );
}

