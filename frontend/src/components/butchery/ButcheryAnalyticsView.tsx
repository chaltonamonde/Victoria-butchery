import { BarChart3, Lock, Plus, Store, TrendingDown, TrendingUp } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  DEMO_CARCASS_COST_BREAKDOWN,
  DEMO_MONTHLY_PRODUCT_HISTORY,
  type DemoButcheryBranch,
  type DemoButcheryCategory,
  type DemoButcheryProduct,
  type DemoButcherySaleRecord,
  type DemoButcheryUnit,
} from '../../data/butcheryDemoData';
import { formatKes } from '../../utils/formatters';
import { ModalShell, StatusPill } from '../ui/MotionPrimitives';

export function ButcheryAnalyticsView({
  viewRole,
  branches,
  products,
  sales,
  onAddProduct,
}: {
  viewRole: 'salesperson' | 'main_office';
  branches: DemoButcheryBranch[];
  products: DemoButcheryProduct[];
  sales: DemoButcherySaleRecord[];
  onAddProduct: (input: {
    name: string;
    category: DemoButcheryCategory;
    unit: DemoButcheryUnit;
    sellingPriceKes: number;
    allocatedCostKes: number;
    openingQty: number;
  }) => void;
}) {
  const [period, setPeriod] = useState<'daily' | 'monthly'>('daily');
  const [addOpen, setAddOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newCat, setNewCat] = useState<DemoButcheryCategory>('other');
  const [newUnit, setNewUnit] = useState<DemoButcheryUnit>('cup');
  const [newPrice, setNewPrice] = useState(120);
  const [newCost, setNewCost] = useState(45);
  const [newOpening, setNewOpening] = useState(40);

  const productPerf = useMemo(() => {
    const rows = products.map((p) => {
      const dailyRevKes = Math.round(p.soldQty * p.sellingPriceKes);
      const dailyCostKes = Math.round((p.soldQty + p.lossQty) * p.allocatedCostKes);
      const monthlyMeta = DEMO_MONTHLY_PRODUCT_HISTORY[p.id];
      const monthRevKes = (monthlyMeta?.monthRevKes ?? dailyRevKes * 24) + dailyRevKes;
      const monthUnits = (monthlyMeta?.monthUnits ?? p.soldQty * 24) + p.soldQty;
      const revKes = period === 'daily' ? dailyRevKes : monthRevKes;
      const qtyVal = period === 'daily' ? p.soldQty : monthUnits;
      const costKes = period === 'daily' ? dailyCostKes : Math.round(monthUnits * p.allocatedCostKes);
      const profitKes = revKes - costKes;
      return {
        product: p,
        revKes,
        qtyVal,
        costKes,
        profitKes,
        marginPct: revKes > 0 ? Number(((profitKes / revKes) * 100).toFixed(1)) : 0,
      };
    });
    return [...rows].sort((a, b) => b.revKes - a.revKes);
  }, [period, products]);

  const maxRev = Math.max(1, ...productPerf.map((r) => r.revKes));
  const bestSellers = productPerf.slice(0, 3);
  const slowSellers = [...productPerf].reverse().slice(0, 3);

  const totalRevKes = productPerf.reduce((s, r) => s + r.revKes, 0);
  const totalCostKes = productPerf.reduce((s, r) => s + r.costKes, 0);
  const totalGrossProfitKes = totalRevKes - totalCostKes;
  const shopExpensesKes = period === 'daily' ? 4800 : 124000;
  const netProfitKes = totalGrossProfitKes - shopExpensesKes;

  return (
    <div className="space-y-5">
      {/* KPI & Period Switcher */}
      <section className="vb-card rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <BarChart3 className="w-4 h-4" style={{ color: 'var(--vb-gold)' }} />
          <div>
            <h3 className="text-sm font-bold">
              {viewRole === 'main_office'
                ? 'Gilgil Profit & Loss, Carcass Costing & Product Rankings'
                : 'Gilgil Best & Slow Sellers Summary'}
            </h3>
            <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
              Salesperson sees product movement; Main Office views full P&amp;L margins and controls products &amp; prices.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {(['daily', 'monthly'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setPeriod(tab)}
              className="px-3.5 py-1.5 rounded-xl border text-xs font-semibold cursor-pointer"
              style={{
                backgroundColor: period === tab ? 'var(--vb-accent-strong)' : 'var(--vb-bg-elevated)',
                borderColor: period === tab ? 'var(--vb-accent-strong)' : 'var(--vb-line)',
                color: period === tab ? '#fff' : 'var(--vb-text)',
              }}
            >
              {tab === 'daily' ? 'Daily View' : 'Monthly View'}
            </button>
          ))}
        </div>
      </section>

      {/* Profit & Loss Cards (Main Office Only) */}
      {viewRole === 'main_office' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="vb-card rounded-2xl p-4">
            <p className="text-[11px] uppercase tracking-wider" style={{ color: 'var(--vb-text-muted)' }}>
              {period === 'daily' ? 'Daily Sales' : 'Monthly Sales'} ({sales.length} recent receipts)
            </p>
            <p className="text-xl font-bold tabular-nums mt-1">{formatKes(totalRevKes)}</p>
          </div>
          <div className="vb-card rounded-2xl p-4">
            <p className="text-[11px] uppercase tracking-wider" style={{ color: 'var(--vb-text-muted)' }}>
              Allocated Cut Cost + Losses
            </p>
            <p className="text-xl font-bold tabular-nums mt-1" style={{ color: 'var(--vb-warning)' }}>
              {formatKes(totalCostKes)}
            </p>
          </div>
          <div className="vb-card rounded-2xl p-4">
            <p className="text-[11px] uppercase tracking-wider" style={{ color: 'var(--vb-text-muted)' }}>
              Shop Expenses (Rent, Prep, Bags)
            </p>
            <p className="text-xl font-bold tabular-nums mt-1">{formatKes(shopExpensesKes)}</p>
          </div>
          <div className="vb-card-gold rounded-2xl p-4">
            <p className="text-[11px] uppercase tracking-wider" style={{ color: 'var(--vb-text-muted)' }}>
              Net Butchery Profit
            </p>
            <p className="text-xl font-extrabold tabular-nums mt-1" style={{ color: 'var(--vb-success)' }}>
              {formatKes(netProfitKes)}
            </p>
          </div>
        </div>
      ) : (
        <div className="vb-card-solid rounded-2xl p-3.5 text-xs flex items-center gap-2" style={{ color: 'var(--vb-text-muted)' }}>
          <Lock className="w-4 h-4 shrink-0" style={{ color: 'var(--vb-gold)' }} />
          <span>
            Purchase costs and Net Profit margins are hidden in <strong>Salesperson View</strong>. Switch to <strong>Main Office View</strong> above to inspect Carcass Cut Costing P&amp;L and manage products.
          </span>
        </div>
      )}

      {/* Best Sellers & Slow Sellers Charts */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <section className="xl:col-span-7 vb-card rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-bold">
              Sales Chart by Product ({period === 'daily' ? 'Today' : 'This Month'})
            </h4>
            <StatusPill label={`${products.length} Products`} tone="gold" />
          </div>
          <div className="space-y-2.5">
            {productPerf.map((row) => (
              <div key={row.product.id} className="space-y-1 text-xs">
                <div className="flex justify-between gap-2">
                  <span className="font-semibold truncate">{row.product.name}</span>
                  <span className="tabular-nums font-bold shrink-0">
                    {row.qtyVal} {row.product.unit} · {formatKes(row.revKes)}
                  </span>
                </div>
                <div className="h-2.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--vb-panel-solid)' }}>
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${Math.max(4, Math.round((row.revKes / maxRev) * 100))}%`,
                      background: 'var(--vb-accent-gradient)',
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="xl:col-span-5 space-y-4">
          <div className="vb-card rounded-2xl p-4 space-y-2.5">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4" style={{ color: 'var(--vb-success)' }} />
              <h4 className="text-sm font-bold">Top 3 Best Sellers</h4>
            </div>
            {bestSellers.map((row, idx) => (
              <div key={row.product.id} className="vb-card-solid p-2.5 flex justify-between items-center text-xs">
                <span>
                  <strong>#{idx + 1}</strong> {row.product.name}
                </span>
                <StatusPill label={formatKes(row.revKes)} tone="success" />
              </div>
            ))}
          </div>

          <div className="vb-card rounded-2xl p-4 space-y-2.5">
            <div className="flex items-center gap-2">
              <TrendingDown className="w-4 h-4" style={{ color: 'var(--vb-warning)' }} />
              <h4 className="text-sm font-bold">Slowest 3 Movers (Watch Stock)</h4>
            </div>
            {slowSellers.map((row) => (
              <div key={row.product.id} className="vb-card-solid p-2.5 flex justify-between items-center text-xs">
                <span className="truncate">{row.product.name}</span>
                <StatusPill label={`${row.qtyVal} ${row.product.unit}`} tone="warning" />
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Main Office: Carcass-to-Cut Costing Method + Product/Price Control + Coming Soon Branches */}
      {viewRole === 'main_office' && (
        <div className="space-y-5">
          <section className="vb-card rounded-2xl p-5 space-y-3">
            <div>
              <h4 className="text-sm font-bold">
                Carcass-to-Cut Costing Method (150 kg Beef Carcass @ KSh 500/kg = KSh 75,000)
              </h4>
              <p className="text-xs mt-0.5" style={{ color: 'var(--vb-text-muted)' }}>
                Each cut absorbs carcass cost according to its share of total selling value, so high-price steaks carry more cost and soup bones remain accurately profitable. Cooked/cupped items like Bone Soup use a recipe cost override (KSh 35/cup).
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b text-[10px] uppercase tracking-wider" style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text-soft)' }}>
                    <th className="py-2 px-3">Cut Output</th>
                    <th className="py-2 px-3 text-right">Weight (kg)</th>
                    <th className="py-2 px-3 text-right">Sell Price / kg</th>
                    <th className="py-2 px-3 text-right">Sales Value</th>
                    <th className="py-2 px-3 text-right">Value Share %</th>
                    <th className="py-2 px-3 text-right">Allocated Cost / kg</th>
                    <th className="py-2 px-3 text-right">Margin %</th>
                  </tr>
                </thead>
                <tbody>
                  {DEMO_CARCASS_COST_BREAKDOWN.map((row) => (
                    <tr key={row.cutName} className="border-b" style={{ borderColor: 'var(--vb-line)' }}>
                      <td className="py-2 px-3 font-semibold">{row.cutName}</td>
                      <td className="py-2 px-3 text-right tabular-nums">{row.weightKg} kg</td>
                      <td className="py-2 px-3 text-right tabular-nums">{formatKes(row.sellingPricePerKg)}</td>
                      <td className="py-2 px-3 text-right tabular-nums">{formatKes(row.totalSalesValueKes)}</td>
                      <td className="py-2 px-3 text-right tabular-nums">{row.salesSharePct}%</td>
                      <td className="py-2 px-3 text-right tabular-nums font-bold" style={{ color: 'var(--vb-gold)' }}>
                        {formatKes(row.allocatedCostPerKg)}
                      </td>
                      <td className="py-2 px-3 text-right tabular-nums font-bold" style={{ color: row.marginPct > 0 ? 'var(--vb-success)' : 'var(--vb-text-muted)' }}>
                        {row.marginPct}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
            <section className="vb-card rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-bold">Main Office Product &amp; Price Control</h4>
                <button
                  type="button"
                  onClick={() => {
                    setNewName('');
                    setAddOpen(true);
                  }}
                  className="px-3.5 py-1.5 text-xs vb-btn-primary inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add New Product
                </button>
              </div>
              <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                Main Office can add Chicken, Beef, Goat, Bone Soup, or custom items sold by Weight (kg), Piece, or Cup. Changes appear on the Gilgil POS immediately.
              </p>
            </section>

            <section className="vb-card rounded-2xl p-5 space-y-3">
              <div className="flex items-center gap-2">
                <Store className="w-4 h-4" style={{ color: 'var(--vb-gold)' }} />
                <h4 className="text-sm font-bold">Butchery Retail Branches</h4>
              </div>
              <div className="space-y-2">
                {branches.map((br) => (
                  <div key={br.id} className="vb-card-solid p-2.5 flex items-center justify-between text-xs">
                    <div>
                      <strong>{br.name}</strong> ({br.code})
                      {br.tillNumber && (
                        <span className="ml-2 text-[11px]" style={{ color: 'var(--vb-text-muted)' }}>
                          Till {br.tillNumber}
                        </span>
                      )}
                    </div>
                    <StatusPill
                      label={br.status === 'active' ? 'Main Active Shop' : 'Coming Soon'}
                      tone={br.status === 'active' ? 'success' : 'neutral'}
                    />
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>
      )}

      {/* Main Office Add Product Modal */}
      <ModalShell
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Add Butchery Product (Main Office)"
        subtitle="Creates a new retail SKU sold by kg, piece, or cup with selling price & recipe cost."
        maxWidthClass="max-w-md"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!newName.trim()) return;
            onAddProduct({
              name: newName.trim(),
              category: newCat,
              unit: newUnit,
              sellingPriceKes: newPrice,
              allocatedCostKes: newCost,
              openingQty: newOpening,
            });
            setAddOpen(false);
          }}
          className="space-y-3 text-xs"
        >
          <div>
            <label className="block font-semibold mb-1">Product Name</label>
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g. Spiced Chicken Liver or Garlic Bone Soup"
              className="w-full vb-input text-xs"
            />
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block font-semibold mb-1">Category</label>
              <select value={newCat} onChange={(e) => setNewCat(e.target.value as DemoButcheryCategory)} className="w-full vb-input text-xs">
                <option value="beef">Beef</option>
                <option value="goat">Goat</option>
                <option value="chicken">Chicken</option>
                <option value="bone_soup">Bone Soup</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">Sold By</label>
              <select value={newUnit} onChange={(e) => setNewUnit(e.target.value as DemoButcheryUnit)} className="w-full vb-input text-xs">
                <option value="kg">Weight (kg)</option>
                <option value="piece">Piece</option>
                <option value="cup">Cup</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">Selling Price (KSh)</label>
              <input type="number" min={10} value={newPrice} onChange={(e) => setNewPrice(Number(e.target.value))} className="w-full vb-input text-xs tabular-nums" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Unit Cost Basis (KSh)</label>
              <input type="number" min={5} value={newCost} onChange={(e) => setNewCost(Number(e.target.value))} className="w-full vb-input text-xs tabular-nums" />
            </div>
          </div>
          <div>
            <label className="block font-semibold mb-1">Initial Shop Stock ({newUnit})</label>
            <input type="number" min={1} value={newOpening} onChange={(e) => setNewOpening(Number(e.target.value))} className="w-full vb-input text-xs tabular-nums" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setAddOpen(false)} className="px-3.5 py-2 vb-btn-secondary cursor-pointer">
              Cancel
            </button>
            <button type="submit" className="px-4 py-2 vb-btn-primary cursor-pointer">
              Save Product to Gilgil POS
            </button>
          </div>
        </form>
      </ModalShell>
    </div>
  );
}

