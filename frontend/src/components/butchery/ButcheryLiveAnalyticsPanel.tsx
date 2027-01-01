import { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Calculator,
  Flame,
  Lock,
  RefreshCw,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {
  victoriaApi,
  type ButcheryAnalyticsResponse,
  type CarcassCostPreviewResult,
} from '../../api/victoriaApi';
import { useVictoriaStore } from '../../store/storeContext';
import { formatKes } from '../../utils/formatters';

interface Props {
  branchId: string;
}

const CAT_LABELS: Record<string, string> = {
  BEEF: 'Beef',
  GOAT: 'Goat',
  LAMB: 'Lamb',
  MUTTON: 'Mutton',
  FISH: 'Fish',
  CHICKEN: 'Chicken',
  CAPON: 'Capon',
  PORK: 'Pork',
  GOAT_LAMB: 'Goat & Lamb',
  SOUP: 'Bone Soup',
  VALUE_ADDED: 'Value-Added',
  OTHER: 'Other',
};

const CAT_COLORS: Record<string, string> = {
  BEEF: '#f43f5e',
  GOAT: '#f59e0b',
  LAMB: '#fb923c',
  MUTTON: '#a855f7',
  FISH: '#06b6d4',
  CHICKEN: '#eab308',
  CAPON: '#84cc16',
  PORK: '#ec4899',
  GOAT_LAMB: '#f59e0b',
  SOUP: '#fb923c',
  VALUE_ADDED: '#38bdf8',
  OTHER: '#94a3b8',
};

interface EditableCutRow {
  productId?: string;
  name: string;
  yieldWeightKg: string;
  retailPricePerKgKes: string;
}

export function ButcheryLiveAnalyticsPanel({ branchId }: Props) {
  const { pushToast } = useVictoriaStore();
  const [period, setPeriod] = useState<'daily' | 'monthly'>('daily');
  const [analytics, setAnalytics] = useState<ButcheryAnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshNonce, setRefreshNonce] = useState(0);

  // Interactive Carcass-to-Cut Costing Calculator state (Main Office only)
  const [selectedTemplateIdx, setSelectedTemplateIdx] = useState(0);
  const [calcInputKg, setCalcInputKg] = useState('120');
  const [calcBuyPrice, setCalcBuyPrice] = useState('510');
  const [calcTrimKg, setCalcTrimKg] = useState('16.8');
  const [calcCuts, setCalcCuts] = useState<EditableCutRow[]>([]);
  const [calcPreview, setCalcPreview] = useState<CarcassCostPreviewResult | null>(null);
  const [calcRunning, setCalcRunning] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    victoriaApi
      .fetchButcheryAnalytics({ period, branchId })
      .then((res) => {
        if (cancelled) return;
        setAnalytics(res);
        setLoadError(null);
        if (res.carcassCostingTemplates.length > 0) {
          const tpl = res.carcassCostingTemplates[0];
          setSelectedTemplateIdx(0);
          setCalcInputKg(String(tpl.inputWeightKg));
          setCalcBuyPrice(String(tpl.purchaseCostPerKgKes));
          setCalcTrimKg(String(tpl.trimWasteKg));
          setCalcCuts(
            tpl.cuts.map((c) => ({
              productId: c.productId,
              name: c.name,
              yieldWeightKg: String(c.yieldWeightKg),
              retailPricePerKgKes: String(c.retailPricePerKgKes),
            }))
          );
          setCalcPreview(null);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : 'Request failed.';
        setLoadError(msg);
        pushToast({
          tone: 'danger',
          title: 'Could not load analytics',
          description: msg,
        });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [period, branchId, refreshNonce, pushToast]);

  const applyTemplate = (idx: number) => {
    const tpl = analytics?.carcassCostingTemplates[idx];
    if (!tpl) return;
    setSelectedTemplateIdx(idx);
    setCalcInputKg(String(tpl.inputWeightKg));
    setCalcBuyPrice(String(tpl.purchaseCostPerKgKes));
    setCalcTrimKg(String(tpl.trimWasteKg));
    setCalcCuts(
      tpl.cuts.map((c) => ({
        productId: c.productId,
        name: c.name,
        yieldWeightKg: String(c.yieldWeightKg),
        retailPricePerKgKes: String(c.retailPricePerKgKes),
      }))
    );
    setCalcPreview(null);
  };

  const handleRunCostPreview = async (e: React.FormEvent) => {
    e.preventDefault();
    const inputWeightKg = Number(calcInputKg);
    const purchaseCostPerKgKes = Number(calcBuyPrice);
    const trimWasteKg = Number(calcTrimKg) || 0;
    const cuts = calcCuts
      .map((c) => ({
        productId: c.productId,
        name: c.name.trim(),
        yieldWeightKg: Number(c.yieldWeightKg),
        retailPricePerKgKes: Number(c.retailPricePerKgKes),
      }))
      .filter((c) => c.name && c.yieldWeightKg > 0 && c.retailPricePerKgKes > 0);

    if (!(inputWeightKg > 0) || !(purchaseCostPerKgKes > 0) || cuts.length === 0) {
      pushToast({
        tone: 'warning',
        title: 'Check calculator inputs',
        description: 'Enter positive carcass weight, purchase price/kg, and at least one cut.',
      });
      return;
    }

    setCalcRunning(true);
    try {
      const res = await victoriaApi.previewCarcassCosting({
        inputWeightKg,
        purchaseCostPerKgKes,
        trimWasteKg,
        cuts,
      });
      setCalcPreview(res);
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Costing calculation error',
        description: err instanceof Error ? err.message : 'Unable to allocate carcass cost.',
      });
    } finally {
      setCalcRunning(false);
    }
  };

  const maxTrendRev = useMemo(() => {
    const vals = (analytics?.trendSeries ?? []).map((t) => t.revenueKes);
    return Math.max(1000, ...vals);
  }, [analytics]);

  const maxBestRev = useMemo(() => {
    const vals = (analytics?.bestSellers ?? []).map((b) => b.revenueKes);
    return Math.max(1, ...vals);
  }, [analytics]);

  const activeTemplate = analytics?.carcassCostingTemplates[selectedTemplateIdx] ?? null;
  const displayedCostResult = calcPreview ?? activeTemplate;

  const pnl = analytics?.pnlSummary;
  const paymentTotal =
    (pnl?.paymentMix.cashKes ?? 0) +
    (pnl?.paymentMix.mpesaKes ?? 0) +
    (pnl?.paymentMix.creditKes ?? 0);

  return (
    <div className="space-y-5">
      {/* Header & Period Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-extrabold flex items-center gap-2" style={{ color: 'var(--vb-text)' }}>
            <BarChart3 className="w-5 h-5 text-rose-400" />
            {analytics?.canViewProfit
              ? 'Butchery Profit & Loss, Carcass Costing & Sellers Analytics'
              : 'Best Sellers & Slow Sellers Performance'}
          </h2>
          <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
            {analytics?.canViewProfit
              ? 'Live Sales-Value Allocation costing + Manual Recipe margins + Daily & Monthly trend charts.'
              : 'Live counter sales rankings by volume and revenue (profit & cost margins stay restricted to Main Office).'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-xl border p-0.5" style={{ borderColor: 'var(--vb-line-strong)', background: 'var(--vb-panel)' }}>
            <button
              type="button"
              onClick={() => {
                if (period !== 'daily') {
                  setLoadError(null);
                  setLoading(true);
                  setPeriod('daily');
                }
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                period === 'daily' ? 'bg-rose-600 text-white' : ''
              }`}
              style={period === 'daily' ? undefined : { color: 'var(--vb-text-muted)' }}
            >
              Daily (14d)
            </button>
            <button
              type="button"
              onClick={() => {
                if (period !== 'monthly') {
                  setLoadError(null);
                  setLoading(true);
                  setPeriod('monthly');
                }
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                period === 'monthly' ? 'bg-rose-600 text-white' : ''
              }`}
              style={period === 'monthly' ? undefined : { color: 'var(--vb-text-muted)' }}
            >
              Monthly (6m)
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              setLoadError(null);
              setLoading(true);
              setRefreshNonce((n) => n + 1);
            }}
            className="p-2 rounded-xl border cursor-pointer"
            style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
            title="Refresh analytics"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Loading & Error states */}
      {loading && !analytics && (
        <div className="vb-card rounded-2xl p-6 border text-xs text-center" style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text-muted)' }}>
          Loading live butchery analytics...
        </div>
      )}
      {!loading && loadError && !analytics && (
        <div className="vb-card rounded-2xl p-5 border flex flex-wrap items-center justify-between gap-3 text-xs" style={{ borderColor: 'rgba(196, 22, 36, 0.35)', color: 'var(--vb-danger)' }}>
          <span>Failed to load analytics: {loadError}</span>
          <button
            type="button"
            onClick={() => {
              setLoadError(null);
              setLoading(true);
              setRefreshNonce((n) => n + 1);
            }}
            className="px-3 py-1.5 rounded-xl font-bold bg-rose-600 text-white cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* KPI Cards */}
      {pnl && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="vb-card rounded-2xl p-4 border" style={{ borderColor: 'var(--vb-line-strong)' }}>
            <div className="text-[11px]" style={{ color: 'var(--vb-text-soft)' }}>
              Total Revenue ({period === 'daily' ? '14d' : '6m'})
            </div>
            <div className="text-lg font-black text-emerald-400 mt-0.5">
              {formatKes(pnl.totalRevenueKes)}
            </div>
            <div className="text-[11px]" style={{ color: 'var(--vb-text-muted)' }}>
              {pnl.receiptsCount} sales · {pnl.totalWeightKgSold.toFixed(1)} kg
            </div>
          </div>

          {analytics?.canViewProfit ? (
            <>
              <div className="vb-card rounded-2xl p-4 border" style={{ borderColor: 'var(--vb-line)' }}>
                <div className="text-[11px]" style={{ color: 'var(--vb-text-soft)' }}>Allocated Cut &amp; Recipe COGS</div>
                <div className="text-lg font-extrabold text-amber-300 mt-0.5">
                  {formatKes(pnl.totalCogsKes ?? 0)}
                </div>
                <div className="text-[11px]" style={{ color: 'var(--vb-text-muted)' }}>
                  Gross Margin: {(pnl.grossMarginPct ?? 0).toFixed(1)}%
                </div>
              </div>

              <div className="vb-card rounded-2xl p-4 border" style={{ borderColor: 'var(--vb-line)' }}>
                <div className="text-[11px]" style={{ color: 'var(--vb-text-soft)' }}>Losses &amp; EOD Variance</div>
                <div className="text-lg font-extrabold text-rose-300 mt-0.5">
                  -{formatKes(pnl.lossesValueKes ?? 0)}
                </div>
                <div className="text-[11px]" style={{ color: 'var(--vb-text-muted)' }}>
                  {pnl.lossesKg.toFixed(2)} kg lost · EOD {pnl.eodVarianceKg >= 0 ? '+' : ''}
                  {pnl.eodVarianceKg.toFixed(2)} kg
                </div>
              </div>

              <div
                className="vb-card rounded-2xl p-4 border"
                style={{ borderColor: 'rgba(16, 185, 129, 0.45)' }}
              >
                <div className="text-[11px]" style={{ color: 'var(--vb-text-soft)' }}>Net Butchery Profit</div>
                <div
                  className={`text-lg font-black mt-0.5 ${
                    (pnl.netButcheryProfitKes ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {formatKes(pnl.netButcheryProfitKes ?? 0)}
                </div>
                <div className="text-[11px] font-semibold text-emerald-300">
                  Net Margin: {(pnl.netMarginPct ?? 0).toFixed(1)}%
                </div>
              </div>

              <div className="vb-card rounded-2xl p-4 border" style={{ borderColor: 'var(--vb-line)' }}>
                <div className="text-[11px]" style={{ color: 'var(--vb-text-soft)' }}>Hotel Carcass Share</div>
                <div className="text-lg font-extrabold text-sky-300 mt-0.5">
                  {formatKes(pnl.hotelCarcassRevenueKes)}
                </div>
                <div className="text-[11px]" style={{ color: 'var(--vb-text-muted)' }}>
                  Counter: {formatKes(pnl.counterRevenueKes)}
                </div>
              </div>
            </>
          ) : (
            <div
              className="col-span-1 lg:col-span-4 vb-card rounded-2xl p-4 border flex items-center gap-3 text-xs"
              style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text-muted)' }}
            >
              <Lock className="w-5 h-5 text-amber-400 shrink-0" />
              <div>
                <strong style={{ color: 'var(--vb-text)' }}>Main Office Financial Privacy Active:</strong>{' '}
                Carcass purchase costs, allocated COGS, and net profit margins are visible only to
                Main Office Admin &amp; Finance. Use the charts below to monitor fast-moving cuts
                and slow-moving stock.
              </div>
            </div>
          )}
        </div>
      )}

      {/* Trend Chart + Category & Payment Mix */}
      {analytics && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          {/* SVG Column Chart: Revenue & Profit Trend */}
          <div
            className="xl:col-span-8 vb-card rounded-3xl p-5 border space-y-3"
            style={{ borderColor: 'var(--vb-line-strong)' }}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold" style={{ color: 'var(--vb-text)' }}>
                {period === 'daily' ? 'Daily Sales Trend (Last 14 Days)' : 'Monthly Sales Trend (Last 6 Months)'}
              </h3>
              <div className="flex items-center gap-3 text-[11px]">
                <span className="inline-flex items-center gap-1 text-emerald-300">
                  <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" />
                  Revenue
                </span>
                {analytics.canViewProfit && (
                  <span className="inline-flex items-center gap-1 text-amber-300">
                    <span className="w-2.5 h-2.5 rounded-sm bg-amber-400" />
                    Net Profit
                  </span>
                )}
              </div>
            </div>

            <div className="w-full overflow-x-auto">
              <svg
                viewBox={`0 0 ${Math.max(520, analytics.trendSeries.length * 46)} 220`}
                className="w-full h-56"
                role="img"
                aria-label="Butchery sales and profit trend chart"
              >
                {[0, 0.25, 0.5, 0.75, 1].map((step) => {
                  const y = 180 - step * 150;
                  return (
                    <g key={step}>
                      <line
                        x1="44"
                        y1={y}
                        x2={Math.max(520, analytics.trendSeries.length * 46) - 10}
                        y2={y}
                        stroke="rgba(148,163,184,0.16)"
                        strokeDasharray="3 3"
                      />
                      <text x="4" y={y + 4} fontSize="9" fill="rgba(148,163,184,0.8)">
                        {Math.round((maxTrendRev * step) / 1000)}k
                      </text>
                    </g>
                  );
                })}

                {analytics.trendSeries.map((pt, idx) => {
                  const x = 52 + idx * 44;
                  const revH = Math.max(2, (pt.revenueKes / maxTrendRev) * 150);
                  const profVal = Math.max(0, pt.profitKes ?? 0);
                  const profH = analytics.canViewProfit
                    ? Math.max(pt.profitKes ? 2 : 0, (profVal / maxTrendRev) * 150)
                    : 0;
                  return (
                    <g key={pt.key}>
                      <title>
                        {`${pt.label}: Revenue ${formatKes(pt.revenueKes)}${
                          analytics.canViewProfit && pt.profitKes != null
                            ? ` | Profit ${formatKes(pt.profitKes)}`
                            : ''
                        } | ${pt.receiptsCount} sales (${pt.weightKg.toFixed(1)} kg)`}
                      </title>
                      <rect
                        x={x}
                        y={180 - revH}
                        width={analytics.canViewProfit ? 15 : 24}
                        height={revH}
                        rx="4"
                        fill="#10b981"
                      />
                      {analytics.canViewProfit && (
                        <rect
                          x={x + 17}
                          y={180 - profH}
                          width="13"
                          height={profH}
                          rx="4"
                          fill="#f59e0b"
                        />
                      )}
                      <text
                        x={x + 14}
                        y="198"
                        textAnchor="middle"
                        fontSize="9"
                        fill="rgba(203,213,225,0.85)"
                      >
                        {pt.label}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          </div>

          {/* Right Column: Category Share + Payment Mix */}
          <div className="xl:col-span-4 space-y-4">
            <div className="vb-card rounded-3xl p-5 border space-y-3" style={{ borderColor: 'var(--vb-line-strong)' }}>
              <h3 className="text-sm font-bold" style={{ color: 'var(--vb-text)' }}>
                Sales by Category
              </h3>
              <div className="space-y-2.5 text-xs">
                {analytics.categoryBreakdown.map((cat) => {
                  const pct =
                    pnl && pnl.totalRevenueKes > 0
                      ? Math.round((cat.revenueKes / pnl.totalRevenueKes) * 100)
                      : 0;
                  return (
                    <div key={cat.category} className="space-y-1">
                      <div className="flex justify-between">
                        <span className="font-semibold" style={{ color: 'var(--vb-text)' }}>
                          {CAT_LABELS[cat.category] ?? cat.category}
                        </span>
                        <span style={{ color: 'var(--vb-text-muted)' }}>
                          {formatKes(cat.revenueKes)} ({pct}%)
                        </span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${Math.max(4, pct)}%`,
                            backgroundColor: CAT_COLORS[cat.category] ?? '#10b981',
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
                {analytics.categoryBreakdown.length === 0 && (
                  <p style={{ color: 'var(--vb-text-muted)' }}>
                    Ring up sales in Fast POS Counter to populate category breakdown charts.
                  </p>
                )}
              </div>
            </div>

            <div className="vb-card rounded-3xl p-5 border space-y-3" style={{ borderColor: 'var(--vb-line)' }}>
              <h3 className="text-sm font-bold" style={{ color: 'var(--vb-text)' }}>
                Payment Mix (Cash / M-Pesa / Credit)
              </h3>
              <div className="space-y-2 text-xs">
                {(
                  [
                    { label: 'Cash', val: pnl?.paymentMix.cashKes ?? 0, color: '#38bdf8' },
                    { label: 'M-Pesa Till', val: pnl?.paymentMix.mpesaKes ?? 0, color: '#10b981' },
                    { label: 'Approved Credit', val: pnl?.paymentMix.creditKes ?? 0, color: '#f59e0b' },
                  ] as const
                ).map((row) => {
                  const pct = paymentTotal > 0 ? Math.round((row.val / paymentTotal) * 100) : 0;
                  return (
                    <div key={row.label} className="space-y-1">
                      <div className="flex justify-between">
                        <span style={{ color: 'var(--vb-text)' }}>{row.label}</span>
                        <span className="font-bold" style={{ color: 'var(--vb-text-muted)' }}>
                          {formatKes(row.val)} ({pct}%)
                        </span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-full"
                          style={{ width: `${pct}%`, backgroundColor: row.color }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Best Sellers vs Slow Sellers Side-by-Side */}
      {analytics && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Best Sellers */}
          <div className="vb-card rounded-3xl p-5 border space-y-3" style={{ borderColor: 'rgba(16,185,129,0.4)' }}>
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold flex items-center gap-2 text-emerald-300">
                <Flame className="w-4 h-4" />
                Top 5 Best Sellers ({period === 'daily' ? '14 Days' : '6 Months'})
              </h3>
              <TrendingUp className="w-4 h-4 text-emerald-400" />
            </div>
            <div className="space-y-2.5 text-xs">
              {analytics.bestSellers.map((item, idx) => {
                const widthPct = Math.max(6, Math.round((item.revenueKes / maxBestRev) * 100));
                return (
                  <div key={item.productId} className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold truncate" style={{ color: 'var(--vb-text)' }}>
                        #{idx + 1} {item.name}
                      </span>
                      <span className="font-extrabold text-emerald-400 shrink-0">
                        {formatKes(item.revenueKes)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--vb-text-muted)' }}>
                      <span>
                        Sold: {item.qtySold.toFixed(item.unit === 'KG' ? 1 : 0)} {item.unit.toLowerCase()} ·{' '}
                        Stock left: {item.currentStockKg.toFixed(1)} kg
                      </span>
                      {analytics.canViewProfit && item.marginPct != null && (
                        <span className="text-amber-300 font-semibold">
                          Margin {item.marginPct.toFixed(1)}%
                        </span>
                      )}
                    </div>
                    <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-emerald-500"
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Slow Sellers */}
          <div className="vb-card rounded-3xl p-5 border space-y-3" style={{ borderColor: 'rgba(245,158,11,0.4)' }}>
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold flex items-center gap-2 text-amber-300">
                <TrendingDown className="w-4 h-4" />
                Slowest Movers &amp; Stock Watch
              </h3>
              <span className="text-[11px]" style={{ color: 'var(--vb-text-soft)' }}>
                Actionable promo / reorder cues
              </span>
            </div>
            <div className="space-y-2.5 text-xs">
              {analytics.slowSellers.map((item) => (
                <div
                  key={item.productId}
                  className="rounded-2xl p-3 border flex items-center justify-between gap-2"
                  style={{ borderColor: 'var(--vb-line)', background: 'var(--vb-panel)' }}
                >
                  <div className="min-w-0">
                    <div className="font-bold truncate" style={{ color: 'var(--vb-text)' }}>
                      {item.name}
                    </div>
                    <div className="text-[11px]" style={{ color: 'var(--vb-text-muted)' }}>
                      Sold: {item.qtySold.toFixed(item.unit === 'KG' ? 1 : 0)} {item.unit.toLowerCase()} ·{' '}
                      In Chiller: <strong>{item.currentStockKg.toFixed(1)} kg</strong>
                      {item.lossesKg > 0 ? ` · Losses: ${item.lossesKg.toFixed(2)} kg` : ''}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-bold text-amber-300">{formatKes(item.revenueKes)}</div>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-200">
                      {item.qtySold === 0 ? 'Zero Sales' : 'Slow Mover'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* MAIN OFFICE ONLY: CARCASS-TO-CUT COSTING BREAKDOWN & CALCULATOR */}
      {analytics?.canViewProfit && (
        <div className="space-y-5">
          <div className="vb-card rounded-3xl p-5 border space-y-4" style={{ borderColor: 'var(--vb-line-strong)' }}>
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
              <div>
                <h3 className="text-sm font-extrabold flex items-center gap-2" style={{ color: 'var(--vb-text)' }}>
                  <Calculator className="w-4 h-4 text-amber-400" />
                  Carcass-to-Cut Costing Method (Hybrid Sales-Value Allocation)
                </h3>
                <p className="text-xs mt-0.5" style={{ color: 'var(--vb-text-muted)' }}>
                  When one carcass produces premium cuts (Ribeye, T-Bone) and value cuts (Stew Mix,
                  Matumbo), cost is split fairly by each cut&apos;s share of selling value—never a
                  flat per-kg cost that makes low-priced cuts look unprofitable.
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {analytics.carcassCostingTemplates.map((tpl, idx) => (
                  <button
                    key={tpl.carcassProductId}
                    type="button"
                    onClick={() => applyTemplate(idx)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer ${
                      selectedTemplateIdx === idx
                        ? 'bg-amber-600 text-white border-amber-500'
                        : 'border-[var(--vb-line-strong)]'
                    }`}
                    style={selectedTemplateIdx === idx ? undefined : { color: 'var(--vb-text)' }}
                  >
                    {tpl.carcassName}
                  </button>
                ))}
              </div>
            </div>

            {/* Interactive Inputs */}
            <form onSubmit={handleRunCostPreview} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <label className="space-y-1">
                  <span style={{ color: 'var(--vb-text-muted)' }}>Carcass Weight (kg)</span>
                  <input
                    type="number"
                    step="0.5"
                    min="1"
                    value={calcInputKg}
                    onChange={(e) => setCalcInputKg(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border bg-transparent"
                    style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                  />
                </label>
                <label className="space-y-1">
                  <span style={{ color: 'var(--vb-text-muted)' }}>Carcass Cost (KES / kg)</span>
                  <input
                    type="number"
                    step="1"
                    min="1"
                    value={calcBuyPrice}
                    onChange={(e) => setCalcBuyPrice(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border bg-transparent"
                    style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                  />
                </label>
                <label className="space-y-1">
                  <span style={{ color: 'var(--vb-text-muted)' }}>Bone / Trim Waste (kg)</span>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={calcTrimKg}
                    onChange={(e) => setCalcTrimKg(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border bg-transparent"
                    style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                  />
                </label>
                <div className="flex items-end">
                  <button
                    type="submit"
                    disabled={calcRunning}
                    className="w-full py-2 px-4 rounded-xl font-bold bg-amber-600 text-white hover:bg-amber-500 cursor-pointer"
                  >
                    {calcRunning ? 'Calculating...' : 'Recalculate Cut Costs'}
                  </button>
                </div>
              </div>

              {calcCuts.length > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {calcCuts.map((c, idx) => (
                    <div
                      key={`${c.name}-${idx}`}
                      className="rounded-xl p-2.5 border flex items-center gap-2"
                      style={{ borderColor: 'var(--vb-line)', background: 'var(--vb-panel)' }}
                    >
                      <span className="flex-1 font-semibold truncate" style={{ color: 'var(--vb-text)' }}>
                        {c.name}
                      </span>
                      <input
                        type="number"
                        step="any"
                        min="0.01"
                        value={c.yieldWeightKg}
                        onChange={(e) =>
                          setCalcCuts((prev) =>
                            prev.map((row, rIdx) =>
                              rIdx === idx ? { ...row, yieldWeightKg: e.target.value } : row
                            )
                          )
                        }
                        aria-label={`${c.name} yield kg`}
                        className="w-20 px-2 py-1 rounded-lg border bg-transparent text-right"
                        style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                      />
                      <span style={{ color: 'var(--vb-text-soft)' }}>kg @</span>
                      <input
                        type="number"
                        step="1"
                        min="1"
                        value={c.retailPricePerKgKes}
                        onChange={(e) =>
                          setCalcCuts((prev) =>
                            prev.map((row, rIdx) =>
                              rIdx === idx ? { ...row, retailPricePerKgKes: e.target.value } : row
                            )
                          )
                        }
                        aria-label={`${c.name} retail price`}
                        className="w-20 px-2 py-1 rounded-lg border bg-transparent text-right"
                        style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                      />
                    </div>
                  ))}
                </div>
              )}
            </form>

            {/* Allocation Output Table */}
            {displayedCostResult && (
              <div className="space-y-3 pt-2">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                  <div className="rounded-2xl p-3 border" style={{ borderColor: 'var(--vb-line)', background: 'var(--vb-panel)' }}>
                    <div style={{ color: 'var(--vb-text-soft)' }}>Carcass Purchase Cost</div>
                    <div className="font-extrabold text-amber-300 text-sm">
                      {formatKes(displayedCostResult.totalCarcassCostKes)}
                    </div>
                  </div>
                  <div className="rounded-2xl p-3 border" style={{ borderColor: 'var(--vb-line)', background: 'var(--vb-panel)' }}>
                    <div style={{ color: 'var(--vb-text-soft)' }}>Total Retail Value</div>
                    <div className="font-extrabold text-emerald-400 text-sm">
                      {formatKes(displayedCostResult.totalProjectedRevenueKes)}
                    </div>
                  </div>
                  <div className="rounded-2xl p-3 border" style={{ borderColor: 'var(--vb-line)', background: 'var(--vb-panel)' }}>
                    <div style={{ color: 'var(--vb-text-soft)' }}>Projected Carcass Profit</div>
                    <div className="font-extrabold text-emerald-300 text-sm">
                      {formatKes(displayedCostResult.projectedProfitKes)} (
                      {displayedCostResult.projectedMarginPct.toFixed(1)}%)
                    </div>
                  </div>
                  <div className="rounded-2xl p-3 border" style={{ borderColor: 'var(--vb-line)', background: 'var(--vb-panel)' }}>
                    <div style={{ color: 'var(--vb-text-soft)' }}>Sellable Meat Yield</div>
                    <div className="font-extrabold text-sky-300 text-sm">
                      {displayedCostResult.yieldPct.toFixed(1)}%
                    </div>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b" style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text-soft)' }}>
                        <th className="py-2 pr-3">Cut Name</th>
                        <th className="py-2 pr-3 text-right">Yield kg</th>
                        <th className="py-2 pr-3 text-right">Retail / kg</th>
                        <th className="py-2 pr-3 text-right">Value Share</th>
                        <th className="py-2 pr-3 text-right">Allocated Cost / kg</th>
                        <th className="py-2 pr-3 text-right">Total Cost</th>
                        <th className="py-2 text-right">Cut Profit &amp; Margin</th>
                      </tr>
                    </thead>
                    <tbody>
                      {displayedCostResult.cuts.map((c) => (
                        <tr key={c.name} className="border-b last:border-b-0" style={{ borderColor: 'var(--vb-line)' }}>
                          <td className="py-2.5 pr-3 font-bold" style={{ color: 'var(--vb-text)' }}>
                            {c.name}
                          </td>
                          <td className="py-2.5 pr-3 text-right" style={{ color: 'var(--vb-text-muted)' }}>
                            {c.yieldWeightKg.toFixed(1)} kg
                          </td>
                          <td className="py-2.5 pr-3 text-right" style={{ color: 'var(--vb-text)' }}>
                            {formatKes(c.retailPricePerKgKes)}
                          </td>
                          <td className="py-2.5 pr-3 text-right text-sky-300">
                            {c.salesSharePct.toFixed(1)}%
                          </td>
                          <td className="py-2.5 pr-3 text-right font-bold text-amber-300">
                            {formatKes(c.allocatedCostPerKgKes)}
                          </td>
                          <td className="py-2.5 pr-3 text-right" style={{ color: 'var(--vb-text-muted)' }}>
                            {formatKes(c.allocatedTotalCostKes)}
                          </td>
                          <td className="py-2.5 text-right font-bold text-emerald-400">
                            {formatKes(c.profitKes)} ({c.marginPct.toFixed(1)}%)
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          {/* Manual Recipe Costing Items (Bone Soup, Whole Chicken, etc.) */}
          {analytics.recipeCostItems.length > 0 && (
            <div className="vb-card rounded-3xl p-5 border space-y-3" style={{ borderColor: 'var(--vb-line)' }}>
              <h3 className="text-sm font-bold" style={{ color: 'var(--vb-text)' }}>
                Manual Recipe Costing Items (Piece / Cup Products)
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                {analytics.recipeCostItems.map((item) => (
                  <div
                    key={item.productId}
                    className="rounded-2xl p-3.5 border space-y-1"
                    style={{ borderColor: 'var(--vb-line)', background: 'var(--vb-panel)' }}
                  >
                    <div className="font-bold" style={{ color: 'var(--vb-text)' }}>
                      {item.name}
                    </div>
                    <div className="flex justify-between" style={{ color: 'var(--vb-text-muted)' }}>
                      <span>Sell / {item.unit.toLowerCase()}:</span>
                      <strong style={{ color: 'var(--vb-text)' }}>{formatKes(item.retailPriceKes)}</strong>
                    </div>
                    <div className="flex justify-between" style={{ color: 'var(--vb-text-muted)' }}>
                      <span>Recipe Cost:</span>
                      <strong className="text-amber-300">{formatKes(item.recipeCostKes)}</strong>
                    </div>
                    <div className="flex justify-between pt-1 border-t" style={{ borderColor: 'var(--vb-line)' }}>
                      <span className="text-emerald-300 font-bold">Unit Profit:</span>
                      <strong className="text-emerald-400">
                        {formatKes(item.profitPerUnitKes)} ({item.marginPct.toFixed(1)}%)
                      </strong>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

