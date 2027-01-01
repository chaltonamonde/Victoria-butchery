import {
  Calendar,
  Download,
  FileText,
  Filter,
  Printer,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { victoriaApi } from '../../api/victoriaApi';
import { useVictoriaStore } from '../../store/storeContext';
import type { FinancePurchasesTrackingResponse } from '../../types/domain';
import { exportRowsToCsv, formatKes, formatKg } from '../../utils/formatters';
import { StatusPill } from '../ui/MotionPrimitives';

export function FinancePurchasesTrackingPanel() {
  const { openDocument, pushToast } = useVictoriaStore();
  const [data, setData] = useState<FinancePurchasesTrackingResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [monthFilter, setMonthFilter] = useState('');
  const [supplierFilter, setSupplierFilter] = useState('');
  const [productFilter, setProductFilter] = useState('');
  const [viewMode, setViewMode] = useState<'purchases' | 'items'>('purchases');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await victoriaApi.fetchFinancePurchasesTracking({
        month: monthFilter || undefined,
        supplierId: supplierFilter || undefined,
        productId: productFilter || undefined,
      });
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load purchases tracking report.');
    } finally {
      setLoading(false);
    }
  }, [monthFilter, productFilter, supplierFilter]);

  useEffect(() => {
    let active = true;
    const run = async () => {
      try {
        const res = await victoriaApi.fetchFinancePurchasesTracking({
          month: monthFilter || undefined,
          supplierId: supplierFilter || undefined,
          productId: productFilter || undefined,
        });
        if (active) {
          setData(res);
          setError(null);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Unable to load purchases tracking report.');
        }
      }
    };
    void run();
    return () => {
      active = false;
    };
  }, [monthFilter, productFilter, supplierFilter]);

  const handleExportCsv = () => {
    if (!data) return;
    if (viewMode === 'items') {
      exportRowsToCsv(
        `victoria-butchery-purchases-items-${monthFilter || 'all'}.csv`,
        [
          'Date',
          'Month',
          'LPO #',
          'GRN #',
          'Vouchers',
          'Supplier',
          'Item',
          'SKU',
          'Ordered (kg)',
          'Accepted (kg)',
          'Original Buying Price (KSh/kg)',
          'Bought Total (KSh)',
          'Allocated Paid (KSh)',
          'Balance (KSh)',
        ],
        data.itemLines.map((l) => [
          l.date,
          l.month,
          l.poNumber,
          l.grnNumber ?? 'Awaiting Delivery',
          l.voucherNumbers.join('; ') || '—',
          l.supplierName,
          l.productName,
          l.productSku,
          l.orderedKg,
          l.acceptedKg,
          l.buyingPricePerKg,
          l.totalBoughtKes,
          l.poPaidKes,
          l.poBalanceKes,
        ])
      );
    } else {
      exportRowsToCsv(
        `victoria-butchery-purchases-${monthFilter || 'all'}.csv`,
        [
          'Date',
          'Month',
          'LPO #',
          'GRN #(s)',
          'Voucher #(s)',
          'Supplier',
          'Items & Frozen Buying Prices',
          'Ordered (kg)',
          'Accepted (kg)',
          'Cost of Goods Bought (KSh)',
          'Paid (KSh)',
          'Balance (KSh)',
        ],
        data.purchases.map((p) => [
          p.date,
          p.month,
          p.poNumber,
          p.grnNumbers.join('; ') || 'Awaiting Delivery',
          p.voucherNumbers.join('; ') || '—',
          p.supplierName,
          p.items
            .map(
              (i) =>
                `${i.productName}: ${i.acceptedKg} kg @ KSh ${i.buyingPricePerKg}/${i.unit.toLowerCase()}`
            )
            .join(' | '),
          p.orderedKg,
          p.acceptedKg,
          p.boughtTotalKes,
          p.paidKes,
          p.balanceKes,
        ])
      );
    }
    pushToast({ tone: 'success', title: 'Exported Monthly Purchases CSV (Excel Ready)' });
  };

  return (
    <div className="space-y-4">
      <div className="vb-soft-glass rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--vb-accent)]">
            <Calendar className="w-4 h-4" />
            Cost of Goods Bought · Historical Prices Preserved
          </div>
          <h3 className="text-lg font-extrabold text-[var(--vb-text)] mt-0.5">
            Monthly Purchases, Statements &amp; Supplier Balances
          </h3>
          <p className="text-xs text-[var(--vb-text-muted)] mt-0.5">
            Every purchase keeps its original LPO/GRN buying price permanently — future price updates never alter past purchases.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!data}
            onClick={() => data && openDocument({ kind: 'monthly_purchases_report', report: data })}
            className="px-3.5 py-2 rounded-xl text-xs font-bold border border-[var(--vb-line-gold)] bg-[var(--vb-panel-solid)] text-[var(--vb-gold)] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
          >
            <Printer className="w-3.5 h-3.5" />
            Print Monthly Report (PDF)
          </button>
          <button
            type="button"
            disabled={!data}
            onClick={handleExportCsv}
            className="px-3.5 py-2 rounded-xl text-xs font-bold border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] text-[var(--vb-text)] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => void load()}
            className="px-3 py-2 rounded-xl border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] text-[var(--vb-text)] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="vb-card rounded-2xl p-4 flex flex-wrap items-end gap-3 text-xs">
        <div className="flex items-center gap-1.5 text-[var(--vb-text-muted)] font-bold uppercase tracking-wider text-[11px] pb-2">
          <Filter className="w-3.5 h-3.5 text-[var(--vb-accent)]" />
          Filters:
        </div>
        <div className="min-w-[160px] flex-1">
          <label className="block font-semibold mb-1 text-[var(--vb-text-muted)]">Month</label>
          <select
            value={monthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
            className="w-full vb-input text-xs"
          >
            <option value="">All Months</option>
            {(data?.filterOptions.months ?? []).map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </div>
        <div className="min-w-[190px] flex-1">
          <label className="block font-semibold mb-1 text-[var(--vb-text-muted)]">Supplier</label>
          <select
            value={supplierFilter}
            onChange={(e) => setSupplierFilter(e.target.value)}
            className="w-full vb-input text-xs"
          >
            <option value="">All Suppliers</option>
            {(data?.filterOptions.suppliers ?? []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.code})
              </option>
            ))}
          </select>
        </div>
        <div className="min-w-[190px] flex-1">
          <label className="block font-semibold mb-1 text-[var(--vb-text-muted)]">Item / Product</label>
          <select
            value={productFilter}
            onChange={(e) => setProductFilter(e.target.value)}
            className="w-full vb-input text-xs"
          >
            <option value="">All Items</option>
            {(data?.filterOptions.products ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.sku})
              </option>
            ))}
          </select>
        </div>
        {(monthFilter || supplierFilter || productFilter) && (
          <button
            type="button"
            onClick={() => {
              setMonthFilter('');
              setSupplierFilter('');
              setProductFilter('');
            }}
            className="px-3 py-2 rounded-xl border border-[var(--vb-line-strong)] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>
        )}
      </div>

      {error && (
        <div className="rounded-xl bg-[var(--vb-danger-soft)] border border-[var(--vb-task-red-border)] px-4 py-3 text-xs font-semibold text-[var(--vb-danger)]">
          {error}
        </div>
      )}

      {/* KPI Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="vb-card rounded-2xl p-4">
          <span className="text-xs font-medium text-[var(--vb-text-muted)]">
            Cost of Goods Bought
          </span>
          <p className="font-display text-2xl font-bold mt-1 tabular-nums text-[var(--vb-gold)]">
            {formatKes(data?.summary.totalBoughtKes ?? 0)}
          </p>
          <p className="text-[11px] text-[var(--vb-text-soft)] mt-0.5 tabular-nums">
            {data?.summary.purchaseCount ?? 0} LPO(s) · {data?.summary.grnCount ?? 0} GRN lot(s)
          </p>
        </div>
        <div className="vb-card rounded-2xl p-4">
          <span className="text-xs font-medium text-[var(--vb-text-muted)]">
            Accepted Quantity Bought
          </span>
          <p className="font-display text-2xl font-bold mt-1 tabular-nums">
            {formatKg(data?.summary.totalKgBought ?? 0)}
          </p>
          <p className="text-[11px] text-[var(--vb-text-soft)] mt-0.5 tabular-nums">
            Across {data?.summary.suppliersCount ?? 0} supplier(s)
          </p>
        </div>
        <div className="vb-card rounded-2xl p-4">
          <span className="text-xs font-medium text-[var(--vb-text-muted)]">
            Total Paid to Suppliers
          </span>
          <p className="font-display text-2xl font-bold mt-1 tabular-nums text-[var(--vb-success)]">
            {formatKes(data?.summary.totalPaidKes ?? 0)}
          </p>
          <p className="text-[11px] text-[var(--vb-text-soft)] mt-0.5">
            Via approved payment vouchers &amp; settlements
          </p>
        </div>
        <div className="vb-card rounded-2xl p-4">
          <span className="text-xs font-medium text-[var(--vb-text-muted)]">
            Unpaid Supplier Balance
          </span>
          <p
            className="font-display text-2xl font-bold mt-1 tabular-nums"
            style={{
              color:
                (data?.summary.totalBalanceKes ?? 0) > 0.01
                  ? 'var(--vb-warning)'
                  : 'var(--vb-success)',
            }}
          >
            {formatKes(data?.summary.totalBalanceKes ?? 0)}
          </p>
          <p className="text-[11px] text-[var(--vb-text-soft)] mt-0.5">
            Delivered value minus settled payments
          </p>
        </div>
      </section>

      {/* Monthly Cost of Goods Bought Summary */}
      <div className="vb-card rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="font-display text-base font-bold">Monthly Cost of Goods Bought</h4>
            <p className="text-xs text-[var(--vb-text-muted)]">
              Click any month row to filter purchases and item statements to that month.
            </p>
          </div>
          <StatusPill label={`${data?.monthlyTotals.length ?? 0} month(s)`} tone="neutral" />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr
                className="border-b uppercase tracking-wider text-[10px]"
                style={{
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text-soft)',
                  backgroundColor: 'var(--vb-bg-elevated)',
                }}
              >
                <th className="py-2.5 px-3">Month</th>
                <th className="py-2.5 px-3 text-right">LPOs</th>
                <th className="py-2.5 px-3 text-right">GRNs</th>
                <th className="py-2.5 px-3 text-right">Accepted Qty</th>
                <th className="py-2.5 px-3 text-right">Total Cost Bought</th>
                <th className="py-2.5 px-3 text-right">Paid</th>
                <th className="py-2.5 px-3 text-right">Balance</th>
              </tr>
            </thead>
            <tbody>
              {(data?.monthlyTotals ?? []).length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-[var(--vb-text-muted)]">
                    No purchases match the active supplier or item filter.
                  </td>
                </tr>
              ) : (
                (data?.monthlyTotals ?? []).map((m) => {
                  const selected = monthFilter === m.month;
                  return (
                    <tr
                      key={m.month}
                      onClick={() => setMonthFilter(selected ? '' : m.month)}
                      className="border-b cursor-pointer transition-colors hover:bg-[var(--vb-panel-hover)]"
                      style={{
                        borderColor: 'var(--vb-line)',
                        backgroundColor: selected ? 'var(--vb-accent-soft)' : undefined,
                      }}
                    >
                      <td className="py-2.5 px-3 font-bold">
                        <span className="font-mono text-[var(--vb-accent)] mr-1.5">{m.month}</span>
                        <span className="text-[var(--vb-text-muted)] font-normal">({m.label})</span>
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums">{m.purchaseCount}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums">{m.grnCount}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums">{formatKg(m.totalKg)}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-bold text-[var(--vb-gold)]">
                        {formatKes(m.totalBoughtKes)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[var(--vb-success)]">
                        {formatKes(m.totalPaidKes)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-bold">
                        {formatKes(m.totalBalanceKes)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Purchase Ledger & Itemized Original Buying Price Breakdown */}
      <div className="vb-card rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="font-display text-base font-bold">
              Purchases &amp; Individual Purchase Statements
            </h4>
            <p className="text-xs text-[var(--vb-text-muted)]">
              Open any Purchase Statement to inspect supplier, LPO, GRN, voucher(s), frozen buying price, paid amount, and balance.
            </p>
          </div>
          <div className="flex gap-1.5">
            {(
              [
                { id: 'purchases', label: `By Purchase (${data?.purchases.length ?? 0})` },
                { id: 'items', label: `Itemized GRN Lines (${data?.itemLines.length ?? 0})` },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setViewMode(t.id)}
                className="px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer"
                style={{
                  backgroundColor: viewMode === t.id ? 'var(--vb-accent)' : 'var(--vb-bg-elevated)',
                  color: viewMode === t.id ? '#ffffff' : 'var(--vb-text-muted)',
                }}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {viewMode === 'purchases' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr
                  className="border-b uppercase tracking-wider text-[10px]"
                  style={{
                    borderColor: 'var(--vb-line)',
                    color: 'var(--vb-text-soft)',
                    backgroundColor: 'var(--vb-bg-elevated)',
                  }}
                >
                  <th className="py-2.5 px-3">Date &amp; LPO</th>
                  <th className="py-2.5 px-3">Supplier</th>
                  <th className="py-2.5 px-3">GRN &amp; Vouchers</th>
                  <th className="py-2.5 px-3">Items &amp; Frozen Buying Price</th>
                  <th className="py-2.5 px-3 text-right">Bought Total</th>
                  <th className="py-2.5 px-3 text-right">Paid</th>
                  <th className="py-2.5 px-3 text-right">Balance</th>
                  <th className="py-2.5 px-3 text-right">Statement</th>
                </tr>
              </thead>
              <tbody>
                {(data?.purchases ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-6 text-center text-[var(--vb-text-muted)]">
                      No purchases found for these filters.
                    </td>
                  </tr>
                ) : (
                  (data?.purchases ?? []).map((p) => (
                    <tr key={p.poId} className="border-b" style={{ borderColor: 'var(--vb-line)' }}>
                      <td className="py-2.5 px-3 align-top">
                        <div className="font-mono font-bold text-[var(--vb-text)]">{p.poNumber}</div>
                        <div className="text-[11px] text-[var(--vb-text-muted)]">{p.date}</div>
                      </td>
                      <td className="py-2.5 px-3 align-top">
                        <div className="font-semibold">{p.supplierName}</div>
                        <div className="text-[10px] text-[var(--vb-text-muted)]">{p.supplierCode}</div>
                      </td>
                      <td className="py-2.5 px-3 align-top text-[11px]">
                        <div className="font-mono">
                          GRN: {p.grnNumbers.length > 0 ? p.grnNumbers.join(', ') : 'Awaiting delivery'}
                        </div>
                        <div className="font-mono text-[var(--vb-text-muted)]">
                          PV: {p.voucherNumbers.length > 0 ? p.voucherNumbers.join(', ') : '—'}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 align-top text-[11px]">
                        {p.items.map((it) => (
                          <div key={`${p.poId}-${it.productId}`} className="tabular-nums">
                            <strong>{it.productName}</strong>:{' '}
                            {it.acceptedKg > 0 ? formatKg(it.acceptedKg) : `${formatKg(it.orderedKg)} ord`} @{' '}
                            <span className="font-semibold text-[var(--vb-gold)]">
                              {formatKes(it.buyingPricePerKg)}/{it.unit.toLowerCase()}
                            </span>
                          </div>
                        ))}
                      </td>
                      <td className="py-2.5 px-3 align-top text-right tabular-nums font-bold">
                        {p.boughtTotalKes > 0 ? formatKes(p.boughtTotalKes) : `${formatKes(p.orderedTotalKes)} (Ord)`}
                      </td>
                      <td className="py-2.5 px-3 align-top text-right tabular-nums text-[var(--vb-success)] font-semibold">
                        {formatKes(p.paidKes)}
                      </td>
                      <td
                        className="py-2.5 px-3 align-top text-right tabular-nums font-bold"
                        style={{ color: p.balanceKes > 0.01 ? 'var(--vb-warning)' : 'var(--vb-success)' }}
                      >
                        {formatKes(p.balanceKes)}
                      </td>
                      <td className="py-2.5 px-3 align-top text-right">
                        <button
                          type="button"
                          onClick={() => openDocument({ kind: 'purchase_statement', poId: p.poId })}
                          className="px-2.5 py-1 rounded-lg text-[11px] font-bold border inline-flex items-center gap-1 cursor-pointer"
                          style={{
                            borderColor: 'var(--vb-line-gold)',
                            color: 'var(--vb-gold)',
                          }}
                        >
                          <FileText className="w-3 h-3" />
                          Statement
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr
                  className="border-b uppercase tracking-wider text-[10px]"
                  style={{
                    borderColor: 'var(--vb-line)',
                    color: 'var(--vb-text-soft)',
                    backgroundColor: 'var(--vb-bg-elevated)',
                  }}
                >
                  <th className="py-2.5 px-3">Date</th>
                  <th className="py-2.5 px-3">LPO / GRN / PV</th>
                  <th className="py-2.5 px-3">Supplier</th>
                  <th className="py-2.5 px-3">Item</th>
                  <th className="py-2.5 px-3 text-right">Accepted Qty</th>
                  <th className="py-2.5 px-3 text-right">Original Buy Price</th>
                  <th className="py-2.5 px-3 text-right">Bought Total</th>
                  <th className="py-2.5 px-3 text-right">Statement</th>
                </tr>
              </thead>
              <tbody>
                {(data?.itemLines ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-6 text-center text-[var(--vb-text-muted)]">
                      No received GRN buying lines match these filters.
                    </td>
                  </tr>
                ) : (
                  (data?.itemLines ?? []).map((l) => (
                    <tr key={l.id} className="border-b" style={{ borderColor: 'var(--vb-line)' }}>
                      <td className="py-2.5 px-3 whitespace-nowrap">{l.date}</td>
                      <td className="py-2.5 px-3 font-mono text-[11px]">
                        <div className="font-bold">{l.poNumber}</div>
                        <div className="text-[var(--vb-text-muted)]">{l.grnNumber}</div>
                      </td>
                      <td className="py-2.5 px-3 font-medium">{l.supplierName}</td>
                      <td className="py-2.5 px-3 font-bold">
                        {l.productName}{' '}
                        <span className="text-[10px] font-normal text-[var(--vb-text-muted)]">
                          ({l.productSku})
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums">{formatKg(l.acceptedKg)}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-bold text-[var(--vb-gold)]">
                        {formatKes(l.buyingPricePerKg)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-bold">
                        {formatKes(l.totalBoughtKes)}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => openDocument({ kind: 'purchase_statement', poId: l.poId })}
                          className="px-2.5 py-1 rounded-lg text-[11px] font-bold border inline-flex items-center gap-1 cursor-pointer"
                          style={{
                            borderColor: 'var(--vb-line-gold)',
                            color: 'var(--vb-gold)',
                          }}
                        >
                          <FileText className="w-3 h-3" />
                          View
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

