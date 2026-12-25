import {
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Building2,
  Package,
  RefreshCw,
  Users,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  victoriaApi,
  type RevenueAnalysisResponse,
  type RevenueSeriesPoint,
} from '../../api/victoriaApi';
import { formatKes, formatKg } from '../../utils/formatters';

function DeltaBadge({ pct }: { pct: number | null }) {
  if (pct === null) {
    return (
      <span className="text-[11px] font-semibold text-[var(--vb-muted)]">
        No prior period yet
      </span>
    );
  }
  const positive = pct >= 0;
  return (
    <span
      className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[11px] font-bold ${positive ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
        }`}
    >
      {positive ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
      {positive ? '+' : ''}
      {pct}% vs prior
    </span>
  );
}

export function FinanceRevenueAnalysisPanel() {
  const [data, setData] = useState<RevenueAnalysisResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [horizon, setHorizon] = useState<'daily' | 'monthly' | 'yearly'>('monthly');
  const [breakdown, setBreakdown] = useState<'product' | 'outlet' | 'customer_type'>('product');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await victoriaApi.fetchRevenueAnalysis();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load revenue analysis.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    victoriaApi
      .fetchRevenueAnalysis()
      .then((res) => {
        if (active) {
          setData(res);
          setError(null);
        }
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Could not load revenue analysis.');
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const activeSeries: RevenueSeriesPoint[] = useMemo(() => {
    if (!data) return [];
    if (horizon === 'daily') return data.dailySeries;
    if (horizon === 'yearly') return data.yearlySeries;
    return data.monthlySeries;
  }, [data, horizon]);

  const maxChartVal = useMemo(() => {
    let m = 1;
    for (const pt of activeSeries) {
      m = Math.max(m, pt.revenueKes, Math.abs(pt.netProfitKes));
    }
    return m;
  }, [activeSeries]);

  const totalRevAll = useMemo(
    () => (data?.yearlySeries ?? []).reduce((s, y) => s + y.revenueKes, 0),
    [data]
  );
  const totalNetProfitAll = useMemo(
    () => (data?.yearlySeries ?? []).reduce((s, y) => s + y.netProfitKes, 0),
    [data]
  );

  return (
    <div className="space-y-4">
      <div className="glass-card rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--vb-accent)]">
            <BarChart3 className="w-4 h-4" />
            Unified Revenue &amp; Profit Analysis
          </div>
          <h3 className="text-lg font-extrabold text-[var(--vb-ink)] mt-0.5">
            Day, Month &amp; Year Performance — Wholesale + Retail Butcheries Combined
          </h3>
          <p className="text-xs text-[var(--vb-muted)] mt-0.5">
            Compare revenue, gross profit, net profit, and period-over-period growth by product, outlet, and customer type.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="px-3.5 py-2 rounded-xl border border-[var(--vb-border)] bg-white/80 text-xs font-bold text-[var(--vb-ink)] inline-flex items-center gap-1.5"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
          {error}
        </div>
      )}

      {/* Comparison KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="glass-card rounded-2xl p-4">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--vb-muted)]">
            Latest Month ({data?.comparisons.currentMonth?.periodKey ?? '—'})
          </div>
          <div className="text-xl font-extrabold text-[var(--vb-ink)] mt-1">
            {formatKes(data?.comparisons.currentMonth?.revenueKes ?? 0)}
          </div>
          <div className="mt-1">
            <DeltaBadge pct={data?.comparisons.monthOverMonthPct ?? null} />
          </div>
        </div>
        <div className="glass-card rounded-2xl p-4">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--vb-muted)]">
            Latest Year ({data?.comparisons.currentYear?.periodKey ?? '—'})
          </div>
          <div className="text-xl font-extrabold text-[var(--vb-ink)] mt-1">
            {formatKes(data?.comparisons.currentYear?.revenueKes ?? 0)}
          </div>
          <div className="mt-1">
            <DeltaBadge pct={data?.comparisons.yearOverYearPct ?? null} />
          </div>
        </div>
        <div className="glass-card rounded-2xl p-4">
          <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
            Cumulative Revenue
          </div>
          <div className="text-xl font-extrabold text-emerald-800 mt-1">
            {formatKes(totalRevAll)}
          </div>
          <div className="text-[11px] text-[var(--vb-muted)] mt-0.5">
            Wholesale + Gilgil &amp; Outlet Counters
          </div>
        </div>
        <div className="glass-card rounded-2xl p-4">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--vb-accent)]">
            Cumulative Net Profit
          </div>
          <div className="text-xl font-extrabold text-[var(--vb-accent)] mt-1">
            {formatKes(totalNetProfitAll)}
          </div>
          <div className="text-[11px] text-[var(--vb-muted)] mt-0.5">
            After COGS, losses &amp; expenses
          </div>
        </div>
      </div>

      {/* Interactive SVG Revenue & Profit Chart */}
      <div className="glass-card rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-extrabold text-[var(--vb-ink)]">
              Revenue vs Net Profit Trend
            </h4>
            <div className="flex items-center gap-4 text-[11px] text-[var(--vb-muted)] mt-0.5">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#7d192d] inline-block" /> Revenue
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#059669] inline-block" /> Net Profit
              </span>
            </div>
          </div>
          <div className="inline-flex rounded-xl border border-[var(--vb-border)] bg-white/80 p-1 gap-1">
            {(['daily', 'monthly', 'yearly'] as const).map((h) => (
              <button
                key={h}
                type="button"
                onClick={() => setHorizon(h)}
                className={`px-3 py-1 rounded-lg text-xs font-bold capitalize ${horizon === h ? 'bg-[var(--vb-accent)] text-white' : 'text-[var(--vb-ink)]'
                  }`}
              >
                {h === 'daily' ? 'By Day' : h === 'monthly' ? 'By Month' : 'By Year'}
              </button>
            ))}
          </div>
        </div>

        {activeSeries.length === 0 ? (
          <div className="py-10 text-center text-xs text-[var(--vb-muted)]">
            No sales records found for this horizon yet.
          </div>
        ) : (
          <div className="w-full overflow-x-auto">
            <svg
              viewBox={`0 0 ${Math.max(640, activeSeries.length * 64)} 220`}
              className="w-full min-w-[540px] h-56"
            >
              {[0.25, 0.5, 0.75, 1].map((frac) => {
                const y = 180 - frac * 150;
                return (
                  <g key={frac}>
                    <line
                      x1={10}
                      y1={y}
                      x2={Math.max(630, activeSeries.length * 64 - 10)}
                      y2={y}
                      stroke="#e7d9d4"
                      strokeDasharray="3,3"
                    />
                  </g>
                );
              })}
              {activeSeries.map((pt, idx) => {
                const xBase = 24 + idx * 60;
                const revH = Math.max(4, Math.round((pt.revenueKes / maxChartVal) * 150));
                const npH = Math.max(
                  4,
                  Math.round((Math.max(0, pt.netProfitKes) / maxChartVal) * 150)
                );
                return (
                  <g key={pt.periodKey}>
                    <rect
                      x={xBase}
                      y={180 - revH}
                      width={20}
                      height={revH}
                      rx={4}
                      fill="#7d192d"
                    >
                      <title>{`${pt.periodKey} Revenue: ${formatKes(pt.revenueKes)}`}</title>
                    </rect>
                    <rect
                      x={xBase + 22}
                      y={180 - npH}
                      width={18}
                      height={npH}
                      rx={4}
                      fill={pt.netProfitKes >= 0 ? '#059669' : '#e11d48'}
                    >
                      <title>{`${pt.periodKey} Net Profit: ${formatKes(pt.netProfitKes)}`}</title>
                    </rect>
                    <text
                      x={xBase + 20}
                      y={198}
                      textAnchor="middle"
                      fontSize="9"
                      fill="#5b4c4e"
                      fontWeight="700"
                    >
                      {pt.periodKey.length === 10 ? pt.periodKey.slice(5) : pt.periodKey}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        )}

        {/* Period-by-period comparison table */}
        <div className="overflow-x-auto border-t border-[var(--vb-border)] pt-3">
          <table className="w-full text-left text-xs">
            <thead className="text-[10px] uppercase tracking-wider text-[var(--vb-muted)]">
              <tr>
                <th className="py-2 pr-3">Period</th>
                <th className="py-2 px-3 text-right">Revenue</th>
                <th className="py-2 px-3 text-right">COGS + Losses</th>
                <th className="py-2 px-3 text-right">Expenses</th>
                <th className="py-2 px-3 text-right">Net Profit</th>
                <th className="py-2 pl-3 text-right">vs Prior Period</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--vb-border)]">
              {[...activeSeries].reverse().slice(0, 12).map((pt) => (
                <tr key={pt.periodKey}>
                  <td className="py-2 pr-3 font-bold text-[var(--vb-ink)]">{pt.periodKey}</td>
                  <td className="py-2 px-3 text-right font-bold">{formatKes(pt.revenueKes)}</td>
                  <td className="py-2 px-3 text-right text-[var(--vb-muted)]">
                    {formatKes(pt.cogsKes + pt.lossesKes)}
                  </td>
                  <td className="py-2 px-3 text-right text-[var(--vb-muted)]">
                    {formatKes(pt.expensesKes)}
                  </td>
                  <td
                    className={`py-2 px-3 text-right font-extrabold ${pt.netProfitKes >= 0 ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                  >
                    {formatKes(pt.netProfitKes)}
                  </td>
                  <td className="py-2 pl-3 text-right">
                    <DeltaBadge pct={pt.deltaRevenuePct} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Breakdown by Product / Outlet / Customer Type */}
      <div className="glass-card rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-extrabold text-[var(--vb-ink)]">Revenue &amp; Margin Breakdown</h4>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setBreakdown('product')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 ${breakdown === 'product'
                  ? 'bg-[var(--vb-accent)] text-white'
                  : 'bg-white/80 border border-[var(--vb-border)] text-[var(--vb-ink)]'
                }`}
            >
              <Package className="w-3.5 h-3.5" /> By Product
            </button>
            <button
              type="button"
              onClick={() => setBreakdown('outlet')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 ${breakdown === 'outlet'
                  ? 'bg-[var(--vb-accent)] text-white'
                  : 'bg-white/80 border border-[var(--vb-border)] text-[var(--vb-ink)]'
                }`}
            >
              <Building2 className="w-3.5 h-3.5" /> By Butchery / Outlet
            </button>
            <button
              type="button"
              onClick={() => setBreakdown('customer_type')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 ${breakdown === 'customer_type'
                  ? 'bg-[var(--vb-accent)] text-white'
                  : 'bg-white/80 border border-[var(--vb-border)] text-[var(--vb-ink)]'
                }`}
            >
              <Users className="w-3.5 h-3.5" /> By Customer Type
            </button>
          </div>
        </div>

        {breakdown === 'product' && (
          <div className="space-y-2">
            {(data?.byProduct ?? []).map((p) => {
              const topRev = Math.max(1, data?.byProduct[0]?.revenueKes ?? 1);
              return (
                <div key={p.productId} className="rounded-xl border border-[var(--vb-border)] bg-white/75 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div>
                      <span className="font-extrabold text-[var(--vb-ink)]">{p.name}</span>
                      <span className="ml-2 text-[11px] text-[var(--vb-muted)]">
                        {p.sku} · {formatKg(p.kgSold)} sold
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-extrabold text-[var(--vb-ink)]">{formatKes(p.revenueKes)}</span>
                      <span className="text-emerald-700 font-bold">
                        Profit {formatKes(p.profitKes)} ({p.marginPct}%)
                      </span>
                    </div>
                  </div>
                  <div className="h-2 rounded-full bg-[var(--vb-surface-2)] mt-2 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[var(--vb-accent)]"
                      style={{ width: `${Math.max(4, Math.round((p.revenueKes / topRev) * 100))}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {breakdown === 'outlet' && (
          <div className="space-y-2">
            {(data?.byOutlet ?? []).map((o) => {
              const topRev = Math.max(1, data?.byOutlet[0]?.revenueKes ?? 1);
              return (
                <div key={o.branchId} className="rounded-xl border border-[var(--vb-border)] bg-white/75 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div>
                      <span className="font-extrabold text-[var(--vb-ink)]">{o.branchName}</span>
                      <span className="ml-2 text-[11px] text-[var(--vb-muted)]">
                        Wholesale {formatKes(o.wholesaleRevKes)} · Counter {formatKes(o.retailRevKes)}
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-extrabold text-[var(--vb-ink)]">{formatKes(o.revenueKes)}</span>
                      <span className="text-emerald-700 font-bold">
                        Profit {formatKes(o.profitKes)} ({o.marginPct}%)
                      </span>
                    </div>
                  </div>
                  <div className="h-2 rounded-full bg-[var(--vb-surface-2)] mt-2 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-emerald-600"
                      style={{ width: `${Math.max(3, Math.round((o.revenueKes / topRev) * 100))}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {breakdown === 'customer_type' && (
          <div className="space-y-2">
            {(data?.byCustomerType ?? []).map((c) => {
              const topRev = Math.max(1, data?.byCustomerType[0]?.revenueKes ?? 1);
              return (
                <div key={c.customerType} className="rounded-xl border border-[var(--vb-border)] bg-white/75 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div>
                      <span className="font-extrabold text-[var(--vb-ink)]">{c.label}</span>
                      <span className="ml-2 text-[11px] text-[var(--vb-muted)]">
                        {c.count} sale(s)/order(s)
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-extrabold text-[var(--vb-ink)]">{formatKes(c.revenueKes)}</span>
                      <span className="text-emerald-700 font-bold">
                        Profit {formatKes(c.profitKes)} ({c.marginPct}%)
                      </span>
                    </div>
                  </div>
                  <div className="h-2 rounded-full bg-[var(--vb-surface-2)] mt-2 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-amber-600"
                      style={{ width: `${Math.max(4, Math.round((c.revenueKes / topRev) * 100))}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
