import { motion } from 'framer-motion';
import {
  BarChart3,
  Download,
  FileText,
  Plus,
  Receipt,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useVictoriaStore } from '../../store/storeContext';
import type { ExpenseCategory } from '../../types/domain';
import {
  EXPENSE_CATEGORY_LABELS,
  exportRowsToCsv,
  formatKes,
  formatKg,
  resolveOptionId,
} from '../../utils/formatters';
import { AnimatedNumber } from '../ui/AnimatedNumber';
import { ModalShell, StatusPill } from '../ui/MotionPrimitives';

type BreakdownTab = 'product' | 'customer' | 'route' | 'branch';

export function AccountsReportsModule() {
  const {
    roleMeta,
    orders,
    products,
    customers,
    branches,
    expenses,
    stockBatches,
    wastageAdjustments,
    pnlSummary,
    getCustomer,
    getProduct,
    getBranch,
    recordExpense,
    openDocument,
    pushToast,
  } = useVictoriaStore();

  const [tab, setTab] = useState<BreakdownTab>('product');
  const [expOpen, setExpOpen] = useState(false);

  const [expCategory, setExpCategory] = useState<ExpenseCategory>('cold_room_power');
  const [expBranchId, setExpBranchId] = useState('');
  const effectiveExpBranchId = resolveOptionId(expBranchId, branches);
  const [expDesc, setExpDesc] = useState('');
  const [expAmount, setExpAmount] = useState(18500);
  const [expBusy, setExpBusy] = useState(false);

  // Live revenue, actual COGS, wastage/stock shrinkage & operating profit
  const metrics = useMemo(() => {
    if (pnlSummary) {
      return {
        orderRevenue: pnlSummary.totalRevenueKes,
        orderCogs: pnlSummary.totalCogsKes,
        stockAdjustmentLoss: pnlSummary.netStockAdjustmentLossKes,
        grossProfit: pnlSummary.grossProfitKes,
        totalExpenses: pnlSummary.totalExpensesKes,
        netProfit: pnlSummary.netProfitKes,
      };
    }

    const activeOrders = orders.filter((o) => o.status !== 'cancelled');
    const orderRevenue = activeOrders.reduce((s, o) => s + o.subtotalKes, 0);
    const orderCogs = activeOrders.reduce(
      (s, o) =>
        s +
        (o.actualCogsKes !== undefined && o.actualCogsKes > 0
          ? o.actualCogsKes
          : o.items.reduce((itemSum, item) => {
            const p = getProduct(item.productId);
            return itemSum + item.weightKg * (p?.standardCostPerKg ?? 600);
          }, 0)),
      0
    );

    const stockAdjustmentLoss = wastageAdjustments
      .filter((w) => w.status === 'applied')
      .reduce((sum, w) => {
        const batch = stockBatches.find((b) => b.id === w.batchId);
        const unitCost = batch?.unitCostPerKg ?? getProduct(w.productId)?.standardCostPerKg ?? 0;
        return sum + Math.round(w.quantityKg * unitCost);
      }, 0);

    const totalExpenses = expenses.reduce((s, e) => s + e.amountKes, 0);
    const grossProfit = orderRevenue - orderCogs - stockAdjustmentLoss;
    const netProfit = grossProfit - totalExpenses;
    return {
      orderRevenue,
      orderCogs,
      stockAdjustmentLoss,
      grossProfit,
      totalExpenses,
      netProfit,
    };
  }, [expenses, getProduct, orders, pnlSummary, stockBatches, wastageAdjustments]);

  const breakdownRows = useMemo(() => {
    const activeOrders = orders.filter((o) => o.status !== 'cancelled');

    if (tab === 'product') {
      return products
        .filter((p) => !p.isRawInput)
        .map((p) => {
          let rev = 0;
          let cogs = 0;
          let kg = 0;
          for (const o of activeOrders) {
            for (const item of o.items) {
              if (item.productId === p.id) {
                rev += item.lineTotalKes;
                cogs += item.weightKg * p.standardCostPerKg;
                kg += item.weightKg;
              }
            }
          }
          const profit = rev - cogs;
          const margin = rev > 0 ? (profit / rev) * 100 : 0;
          return {
            key: p.id,
            name: p.name,
            meta: `${formatKg(kg, 0)} sold · ${p.taxCategory === 'VAT_16' ? '16% VAT' : 'Exempt'}`,
            rev,
            profit,
            margin,
          };
        })
        .sort((a, b) => b.rev - a.rev);
    }

    if (tab === 'customer') {
      return customers
        .map((c) => {
          const custOrders = activeOrders.filter((o) => o.customerId === c.id);
          const rev = custOrders.reduce((s, o) => s + o.subtotalKes, 0);
          const cogs = custOrders.reduce(
            (s, o) =>
              s +
              o.items.reduce(
                (x, i) => x + i.weightKg * (getProduct(i.productId)?.standardCostPerKg ?? 600),
                0
              ),
            0
          );
          const profit = rev - cogs;
          const margin = rev > 0 ? (profit / rev) * 100 : 0;
          return {
            key: c.id,
            name: c.name,
            meta: `${c.city} · Balance ${formatKes(c.currentBalance)}`,
            rev,
            profit,
            margin,
          };
        })
        .sort((a, b) => b.rev - a.rev);
    }

    if (tab === 'route') {
      const routeMap = new Map<string, { rev: number; cogs: number; count: number }>();
      for (const o of activeOrders) {
        const cust = getCustomer(o.customerId);
        const route = cust?.route ?? 'Nakuru Direct';
        const prev = routeMap.get(route) ?? { rev: 0, cogs: 0, count: 0 };
        const oCogs = o.items.reduce(
          (x, i) => x + i.weightKg * (getProduct(i.productId)?.standardCostPerKg ?? 600),
          0
        );
        routeMap.set(route, {
          rev: prev.rev + o.subtotalKes,
          cogs: prev.cogs + oCogs,
          count: prev.count + 1,
        });
      }
      return Array.from(routeMap.entries()).map(([route, data]) => {
        const profit = data.rev - data.cogs;
        const margin = data.rev > 0 ? (profit / data.rev) * 100 : 0;
        return {
          key: route,
          name: route,
          meta: `${data.count} active order(s)`,
          rev: data.rev,
          profit,
          margin,
        };
      });
    }

    // branch
    if (pnlSummary?.branchBreakdown?.length) {
      return pnlSummary.branchBreakdown
        .map((b) => {
          const br = getBranch(b.id);
          const profit = b.revKes - b.cogsKes;
          return {
            key: b.id,
            name: b.name,
            meta: `${br?.city ?? 'Kenya'} · Mgr: ${br?.manager ?? 'Branch Lead'}`,
            rev: b.revKes,
            profit,
            margin: b.marginPct,
          };
        })
        .sort((a, b) => b.rev - a.rev);
    }

    return branches.map((b) => {
      const brOrders = activeOrders.filter((o) => o.branchId === b.id);
      const rev = brOrders.reduce((s, o) => s + o.subtotalKes, 0);
      const cogs = brOrders.reduce(
        (s, o) =>
          s +
          (o.actualCogsKes !== undefined && o.actualCogsKes > 0
            ? o.actualCogsKes
            : o.items.reduce(
              (x, i) => x + i.weightKg * (getProduct(i.productId)?.standardCostPerKg ?? 600),
              0
            )),
        0
      );
      const profit = rev - cogs;
      const margin = rev > 0 ? (profit / rev) * 100 : 0;
      return {
        key: b.id,
        name: b.name,
        meta: `${b.city} · Mgr: ${b.manager}`,
        rev,
        profit,
        margin,
      };
    });
  }, [branches, customers, getBranch, getCustomer, getProduct, orders, pnlSummary, products, tab]);

  const maxRev = Math.max(1, ...breakdownRows.map((r) => r.rev));

  const handleExportOrdersCsv = () => {
    exportRowsToCsv(
      'victoria-butchery-sales-report.csv',
      ['Order #', 'Customer', 'Branch', 'Status', 'Subtotal (KSh)', 'VAT (KSh)', 'Total (KSh)'],
      orders.map((o) => [
        o.orderNumber,
        getCustomer(o.customerId)?.name ?? '',
        getBranch(o.branchId)?.name ?? '',
        o.status,
        o.subtotalKes,
        o.vatKes,
        o.totalKes,
      ])
    );
    pushToast({ tone: 'success', title: 'Exported Sales Ledger CSV (Excel Ready)' });
  };

  const handleExportAgingCsv = () => {
    exportRowsToCsv(
      'victoria-butchery-credit-aging.csv',
      ['Code', 'Customer', 'Tier', 'KRA PIN', 'Credit Limit (KSh)', 'Current Balance (KSh)', 'Overdue Days'],
      customers.map((c) => [
        c.code,
        c.name,
        c.tier,
        c.kraPin,
        c.creditLimit,
        c.currentBalance,
        c.overdueDays,
      ])
    );
    pushToast({ tone: 'success', title: 'Exported Customer Aging CSV (Excel Ready)' });
  };

  const handleExportStockCsv = () => {
    exportRowsToCsv(
      'victoria-butchery-stock-valuation.csv',
      ['Batch Code', 'Product', 'Remaining (kg)', 'Reserved (kg)', 'Unit Cost (KSh)', 'Total Value (KSh)', 'Expiry'],
      stockBatches.map((b) => [
        b.batchCode,
        getProduct(b.productId)?.name ?? '',
        b.remainingKg,
        b.reservedKg,
        b.unitCostPerKg,
        Math.round(b.remainingKg * b.unitCostPerKg),
        b.expiryDate,
      ])
    );
    pushToast({ tone: 'success', title: 'Exported Cold-Room Stock Valuation CSV' });
  };

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (expBusy) return;
    setExpBusy(true);
    try {
      const res = await recordExpense({
        category: expCategory,
        branchId: effectiveExpBranchId,
        description: expDesc,
        amountKes: expAmount,
      });
      if (res.ok) {
        setExpOpen(false);
        setExpDesc('');
      }
    } finally {
      setExpBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Executive P&L KPIs */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {[
          {
            label: 'Active Order Revenue',
            value: metrics.orderRevenue,
            sub: undefined,
            icon: TrendingUp,
          },
          {
            label: 'Dispatched COGS (FEFO)',
            value: metrics.orderCogs,
            sub:
              metrics.stockAdjustmentLoss !== 0
                ? `Stock loss/shrinkage: ${formatKes(metrics.stockAdjustmentLoss)}`
                : undefined,
            icon: BarChart3,
          },
          {
            label: 'Operating Expenses',
            value: metrics.totalExpenses,
            sub: undefined,
            icon: Receipt,
          },
          {
            label: 'Net Operating Margin',
            value: metrics.netProfit,
            sub: `Gross Profit: ${formatKes(metrics.grossProfit)}`,
            icon: Wallet,
          },
        ].map((k) => {
          const Icon = k.icon;
          return (
            <div key={k.label} className="vb-card vb-card-interactive rounded-2xl p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium" style={{ color: 'var(--vb-text-muted)' }}>
                  {k.label}
                </span>
                <Icon className="w-4 h-4" style={{ color: 'var(--vb-gold)' }} />
              </div>
              <p className="font-display text-2xl font-bold mt-2">
                <AnimatedNumber value={k.value} formatter={(v) => formatKes(v)} />
              </p>
              {k.sub && (
                <p className="text-[11px] mt-1 tabular-nums" style={{ color: 'var(--vb-text-soft)' }}>
                  {k.sub}
                </p>
              )}
            </div>
          );
        })}
      </section>

      {/* Branded Exports Bar */}
      <section className="vb-card-gold rounded-2xl p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-semibold">
            Profit Reports &amp; Daily Downloads
          </h2>
          <p className="text-xs mt-0.5" style={{ color: 'var(--vb-text-muted)' }}>
            Download Excel spreadsheets or print today&apos;s Victoria Butcheries Limited summary report.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => openDocument({ kind: 'daily_summary' })}
            className="px-4 py-2 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer"
          >
            <FileText className="w-4 h-4" />
            Print Daily Report (PDF)
          </button>
          <button
            type="button"
            onClick={handleExportOrdersCsv}
            className="px-3.5 py-2 text-xs vb-btn-secondary inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Sales CSV
          </button>
          <button
            type="button"
            onClick={handleExportAgingCsv}
            className="px-3.5 py-2 text-xs vb-btn-secondary inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Unpaid Bills CSV
          </button>
          <button
            type="button"
            onClick={handleExportStockCsv}
            className="px-3.5 py-2 text-xs vb-btn-secondary inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Stock CSV
          </button>
        </div>
      </section>

      {/* Profit Breakdown Analytics */}
      <section className="vb-card rounded-2xl p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-lg font-semibold">
              Profitability Analysis (Product · Customer · Route · Branch)
            </h3>
            <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
              Calculated dynamically from active order books and Nakuru batch unit costs.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5 p-1 rounded-full border" style={{ borderColor: 'var(--vb-line)', backgroundColor: 'var(--vb-bg-elevated)' }}>
            {([
              { id: 'product', label: 'Per Product' },
              { id: 'customer', label: 'Per Customer' },
              { id: 'route', label: 'Per Route' },
              { id: 'branch', label: 'Per Branch' },
            ] as const).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className="px-3.5 py-1.5 rounded-full text-xs font-semibold cursor-pointer transition-colors"
                style={{
                  backgroundColor: tab === t.id ? 'var(--vb-accent)' : 'transparent',
                  color: tab === t.id ? '#ffffff' : 'var(--vb-text-muted)',
                }}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-3">
          {breakdownRows.map((row) => (
            <div
              key={row.key}
              className="p-3.5 rounded-xl border space-y-2"
              style={{
                backgroundColor: 'var(--vb-bg-elevated)',
                borderColor: 'var(--vb-line)',
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <p className="font-semibold text-sm">{row.name}</p>
                  <p style={{ color: 'var(--vb-text-muted)' }}>{row.meta}</p>
                </div>
                <div className="text-right tabular-nums">
                  <p className="font-semibold" style={{ color: 'var(--vb-gold)' }}>
                    Revenue: {formatKes(row.rev)}
                  </p>
                  <p style={{ color: row.profit >= 0 ? 'var(--vb-success)' : 'var(--vb-danger)' }}>
                    Gross Profit: {formatKes(row.profit)} ({row.margin.toFixed(1)}%)
                  </p>
                </div>
              </div>
              <div
                className="h-2 rounded-full overflow-hidden"
                style={{ backgroundColor: 'var(--vb-panel)' }}
              >
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${Math.min(100, (row.rev / maxRev) * 100)}%` }}
                  transition={{ duration: 0.55 }}
                  className="h-full rounded-full"
                  style={{
                    background: 'var(--vb-accent-gradient)',
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Operating Expenses Ledger */}
      <section className="vb-card rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-lg font-semibold">Daily Shop &amp; Plant Expenses</h3>
            <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
              Cold-room power, Nakuru-Mombasa reefer diesel, vacuum packaging &amp; veterinary inspection fees.
            </p>
          </div>
          {roleMeta.canEditFinance && (
            <button
              type="button"
              onClick={() => setExpOpen(true)}
              className="px-4 py-2 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Log Expense
            </button>
          )}
        </div>

        <div className="space-y-2">
          {expenses.map((exp) => (
            <div
              key={exp.id}
              className="p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-xs"
              style={{
                backgroundColor: 'var(--vb-bg-elevated)',
                borderColor: 'var(--vb-line)',
              }}
            >
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono font-semibold" style={{ color: 'var(--vb-gold)' }}>
                    {exp.code}
                  </span>
                  <StatusPill label={EXPENSE_CATEGORY_LABELS[exp.category]} tone="neutral" />
                </div>
                <p className="font-medium mt-1">{exp.description}</p>
                <p style={{ color: 'var(--vb-text-muted)' }}>
                  {getBranch(exp.branchId)?.name} · {exp.date} · By {exp.recordedBy}
                </p>
              </div>
              <span className="font-display text-lg font-bold tabular-nums" style={{ color: 'var(--vb-danger)' }}>
                -{formatKes(exp.amountKes)}
              </span>
            </div>
          ))}
        </div>
      </section>

      {/* Log Expense Modal */}
      <ModalShell
        open={expOpen}
        onClose={() => setExpOpen(false)}
        title="Record Operating Expense"
        subtitle="Deducts from Net Operating Margin and writes an Audit Trail entry."
      >
        <form onSubmit={handleAddExpense} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Category</label>
              <select
                value={expCategory}
                onChange={(e) => setExpCategory(e.target.value as ExpenseCategory)}
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              >
                {Object.entries(EXPENSE_CATEGORY_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Branch</label>
              <select
                value={effectiveExpBranchId}
                onChange={(e) => setExpBranchId(e.target.value)}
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
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">Description</label>
            <input
              type="text"
              required
              value={expDesc}
              onChange={(e) => setExpDesc(e.target.value)}
              placeholder="e.g. Nakuru Freezer Compressor Maintenance"
              className="w-full px-3 py-2 rounded-xl border text-sm"
              style={{
                backgroundColor: 'var(--vb-bg-elevated)',
                borderColor: 'var(--vb-line)',
                color: 'var(--vb-text)',
              }}
            />
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">Amount (KSh)</label>
            <input
              type="number"
              min={100}
              value={expAmount}
              onChange={(e) => setExpAmount(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-xl border text-sm tabular-nums"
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
              onClick={() => setExpOpen(false)}
              className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={expBusy}
              className="px-5 py-2 text-xs vb-btn-primary cursor-pointer disabled:opacity-50"
            >
              {expBusy ? 'Saving...' : 'Save Expense'}
            </button>
          </div>
        </form>
      </ModalShell>
    </div>
  );
}

