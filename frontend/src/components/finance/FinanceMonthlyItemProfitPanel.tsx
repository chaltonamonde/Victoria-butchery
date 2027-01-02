import { Download, Printer, RefreshCw, TrendingUp } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { victoriaApi } from '../../api/victoriaApi';
import { useVictoriaStore } from '../../store/storeContext';
import type { MonthlyItemProfitResponse } from '../../types/domain';
import { exportRowsToCsv, formatKes, formatKg, getNairobiDateKey } from '../../utils/formatters';
import { StatusPill } from '../ui/MotionPrimitives';

export function FinanceMonthlyItemProfitPanel() {
  const { openDocument, pushToast, role } = useVictoriaStore();
  const today = getNairobiDateKey();
  const [fromDate, setFromDate] = useState(() => `${today.slice(0, 7)}-01`);
  const [toDate, setToDate] = useState(today);
  const [search, setSearch] = useState('');
  const [onlyActiveMovement, setOnlyActiveMovement] = useState(false);
  const [loading, setLoading] = useState(false);
  const [report, setReport] = useState<MonthlyItemProfitResponse | null>(null);

  const loadReport = useCallback(async () => {
    setLoading(true);
    try {
      const data = await victoriaApi.fetchMonthlyItemProfit({
        from: fromDate || undefined,
        to: toDate || undefined,
      });
      setReport(data);
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Monthly Item Profit Error',
        description: err instanceof Error ? err.message : 'Unable to load monthly item profit.',
      });
    } finally {
      setLoading(false);
    }
  }, [fromDate, pushToast, toDate]);

  useEffect(() => {
    let active = true;
    void victoriaApi
      .fetchMonthlyItemProfit({
        from: fromDate || undefined,
        to: toDate || undefined,
      })
      .then((data) => {
        if (active) setReport(data);
      })
      .catch((err) => {
        if (active) {
          pushToast({
            tone: 'danger',
            title: 'Monthly Item Profit Error',
            description: err instanceof Error ? err.message : 'Unable to load monthly item profit.',
          });
        }
      });
    return () => {
      active = false;
    };
  }, [fromDate, pushToast, toDate]);

  const rows = (report?.items ?? []).filter((item) => {
    if (onlyActiveMovement && item.kgBought <= 0 && item.kgSold <= 0) return false;
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return item.name.toLowerCase().includes(q) || item.sku.toLowerCase().includes(q);
  });

  const handleExportCsv = () => {
    if (!report) return;
    exportRowsToCsv(
      `victoria-item-profit-${report.from}-to-${report.to}.csv`,
      [
        'SKU',
        'Item Name',
        'Kg Bought',
        'Original Cost (KES)',
        'Original Cost/kg',
        'Listed Selling/kg',
        'Actual Selling Avg/kg',
        'Kg Sold',
        'Sales Revenue (KES)',
        'COGS of Goods Sold (KES)',
        'Profit on Sold Goods (KES)',
        'Margin %',
      ],
      rows.map((r) => [
        r.sku,
        r.name,
        r.kgBought,
        r.originalCostKes,
        r.originalBuyingPricePerKg,
        r.listedSellingPricePerKg,
        r.actualSellingAvgPerKg,
        r.kgSold,
        r.salesRevenueKes,
        r.cogsOfSoldGoodsKes,
        r.profitKes,
        r.marginPct,
      ])
    );
    pushToast({ tone: 'success', title: 'Exported Monthly Item Profit CSV' });
  };

  const canSeeProfit = role === 'finance' || role === 'admin' || role === 'ops';
  if (!canSeeProfit) {
    return (
      <div className="vb-card rounded-2xl p-6 text-sm" style={{ color: 'var(--vb-text-muted)' }}>
        Finance, Manager, or Director permissions required to view Monthly Item Profit &amp; COGS.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="vb-card rounded-2xl p-4 flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-[11px] font-bold mb-1" style={{ color: 'var(--vb-text-muted)' }}>
              From Date
            </label>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="vb-input text-xs"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold mb-1" style={{ color: 'var(--vb-text-muted)' }}>
              To Date
            </label>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="vb-input text-xs"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold mb-1" style={{ color: 'var(--vb-text-muted)' }}>
              Filter Item
            </label>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search cut or SKU..."
              className="vb-input text-xs min-w-[180px]"
            />
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-semibold pb-2 cursor-pointer">
            <input
              type="checkbox"
              checked={onlyActiveMovement}
              onChange={(e) => setOnlyActiveMovement(e.target.checked)}
            />
            Hide zero-movement items
          </label>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void loadReport()}
            disabled={loading}
            className="px-3.5 py-2 text-xs vb-btn-secondary inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={!report}
            className="px-3.5 py-2 text-xs vb-btn-secondary inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          {report && (
            <button
              type="button"
              onClick={() => openDocument({ kind: 'monthly_item_profit', report })}
              className="px-4 py-2 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Print Item Profit Report
            </button>
          )}
        </div>
      </div>

      {report && (
        <>
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="vb-card rounded-2xl p-4 space-y-1">
              <p className="text-[11px] uppercase font-bold" style={{ color: 'var(--vb-text-muted)' }}>
                Purchases in Period
              </p>
              <p className="text-xl font-extrabold tabular-nums">{formatKes(report.summary.totalBoughtCostKes)}</p>
              <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                {formatKg(report.summary.totalKgBought)} original GRN cost
              </p>
            </div>
            <div className="vb-card rounded-2xl p-4 space-y-1">
              <p className="text-[11px] uppercase font-bold" style={{ color: 'var(--vb-text-muted)' }}>
                Sales Revenue ({formatKg(report.summary.totalKgSold)} Sold)
              </p>
              <p className="text-xl font-extrabold tabular-nums">{formatKes(report.summary.totalSalesRevenueKes)}</p>
              <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                COGS (Goods Sold Only): {formatKes(report.summary.totalCogsKes)}
              </p>
            </div>
            <div className="vb-card rounded-2xl p-4 space-y-1">
              <p className="text-[11px] uppercase font-bold" style={{ color: 'var(--vb-text-muted)' }}>
                Gross Profit on Sold Stock
              </p>
              <p
                className="text-xl font-extrabold tabular-nums"
                style={{
                  color: report.summary.totalGrossProfitKes >= 0 ? 'var(--vb-success)' : 'var(--vb-danger)',
                }}
              >
                {formatKes(report.summary.totalGrossProfitKes)}
              </p>
              <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                Margin: {report.summary.grossMarginPct.toFixed(1)}% (unsold chiller stock excluded)
              </p>
            </div>
            <div className="vb-card rounded-2xl p-4 space-y-1">
              <p className="text-[11px] uppercase font-bold" style={{ color: 'var(--vb-text-muted)' }}>
                Overall Net Profit
              </p>
              <p
                className="text-xl font-extrabold tabular-nums"
                style={{
                  color: report.summary.overallNetProfitKes >= 0 ? 'var(--vb-success)' : 'var(--vb-danger)',
                }}
              >
                {formatKes(report.summary.overallNetProfitKes)}
              </p>
              <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                Less OpEx {formatKes(report.summary.operatingExpensesKes)} &amp; Loss{' '}
                {formatKes(report.summary.wastagePersonalUseKes)}
              </p>
            </div>
          </section>

          <section className="vb-card rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <TrendingUp className="w-4 h-4" style={{ color: 'var(--vb-gold)' }} />
                <div>
                  <h3 className="text-sm font-extrabold">
                    Per-Item Cost vs Selling Price &amp; Realized Profit ({report.from} → {report.to})
                  </h3>
                  <p className="text-[11px]" style={{ color: 'var(--vb-text-muted)' }}>
                    Profit per item = Sales Revenue − Original Cost of Goods Actually Sold (batch COGS).
                  </p>
                </div>
              </div>
              <StatusPill label={`${rows.length} Item(s)`} tone="gold" />
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b" style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text-muted)' }}>
                    <th className="py-2 px-2 text-left">Item</th>
                    <th className="py-2 px-2 text-right">Kg Bought</th>
                    <th className="py-2 px-2 text-right">Original Cost</th>
                    <th className="py-2 px-2 text-right">Buy/kg</th>
                    <th className="py-2 px-2 text-right">Sell/kg</th>
                    <th className="py-2 px-2 text-right">Kg Sold</th>
                    <th className="py-2 px-2 text-right">Sales Rev</th>
                    <th className="py-2 px-2 text-right">COGS (Sold)</th>
                    <th className="py-2 px-2 text-right">Item Profit</th>
                    <th className="py-2 px-2 text-right">Margin</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.productId} className="border-b" style={{ borderColor: 'var(--vb-line)' }}>
                      <td className="py-2 px-2">
                        <p className="font-bold">{r.name}</p>
                        <p className="text-[10px] font-mono" style={{ color: 'var(--vb-text-muted)' }}>
                          {r.sku}
                        </p>
                      </td>
                      <td className="py-2 px-2 text-right tabular-nums">{formatKg(r.kgBought)}</td>
                      <td className="py-2 px-2 text-right tabular-nums">{formatKes(r.originalCostKes)}</td>
                      <td className="py-2 px-2 text-right tabular-nums">{formatKes(r.originalBuyingPricePerKg)}</td>
                      <td className="py-2 px-2 text-right tabular-nums">{formatKes(r.listedSellingPricePerKg)}</td>
                      <td className="py-2 px-2 text-right tabular-nums font-semibold">{formatKg(r.kgSold)}</td>
                      <td className="py-2 px-2 text-right tabular-nums">{formatKes(r.salesRevenueKes)}</td>
                      <td className="py-2 px-2 text-right tabular-nums">{formatKes(r.cogsOfSoldGoodsKes)}</td>
                      <td
                        className="py-2 px-2 text-right tabular-nums font-extrabold"
                        style={{ color: r.profitKes >= 0 ? 'var(--vb-success)' : 'var(--vb-danger)' }}
                      >
                        {formatKes(r.profitKes)}
                      </td>
                      <td className="py-2 px-2 text-right tabular-nums">{r.marginPct.toFixed(1)}%</td>
                    </tr>
                  ))}
                  {rows.length === 0 && (
                    <tr>
                      <td colSpan={10} className="py-6 text-center" style={{ color: 'var(--vb-text-muted)' }}>
                        No products match the current filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}

