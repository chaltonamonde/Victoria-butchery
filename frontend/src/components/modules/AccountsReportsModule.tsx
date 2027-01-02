import { motion } from 'framer-motion';
import {
  ArrowDownLeft,
  ArrowUpRight,
  BarChart3,
  Calendar,
  Check,
  Clock,
  Download,
  FileText,
  Landmark,
  Plus,
  Receipt,
  RefreshCw,
  RotateCcw,
  Send,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useVictoriaStore } from '../../store/storeContext';
import type {
  ButcheryDailySale,
  CashFlowStatementReport,
  CashTransaction,
  DocumentStatus,
  ExpenseCategory,
} from '../../types/domain';
import {
  DOC_STATUS_META,
  EXPENSE_CATEGORY_LABELS,
  exportRowsToCsv,
  formatKes,
  formatKg,
  formatNairobiTime,
  getNairobiDateKey,
  resolveOptionId,
} from '../../utils/formatters';
import { formatWaitDuration } from '../guided/workTodayBuilder';
import {
  FinanceEmployeeAccountsPanel,
  FinanceItemsPricesPanel,
  FinancePeriodsPanel,
  FinanceStockControlPanel,
} from '../finance/FinanceControlsPanel';
import { FinanceAccountingBooksPanel } from '../finance/FinanceAccountingBooksPanel';
import { FinanceMonthlyItemProfitPanel } from '../finance/FinanceMonthlyItemProfitPanel';
import { FinancePettyCashPanel } from '../finance/FinancePettyCashPanel';
import { FinancePurchasesTrackingPanel } from '../finance/FinancePurchasesTrackingPanel';
import { FinanceRevenueAnalysisPanel } from '../finance/FinanceRevenueAnalysisPanel';
import { DirectorApprovalsModule } from './DirectorApprovalsModule';
import { AnimatedNumber } from '../ui/AnimatedNumber';
import { ModalShell, StatusPill } from '../ui/MotionPrimitives';

type FinanceTab =
  | 'pnl_sales'
  | 'accounting_books'
  | 'monthly_item_profit'
  | 'purchases_tracking'
  | 'money_approvals'
  | 'revenue_analysis'
  | 'petty_cash'
  | 'financial_periods'
  | 'stock_control'
  | 'items_prices'
  | 'employee_accounts'
  | 'cash_flow'
  | 'cash_register'
  | 'expenses';
type BreakdownTab = 'product' | 'customer' | 'route' | 'branch';
type SalesPeriodTab = 'daily' | 'monthly';

export function AccountsReportsModule() {
  const {
    role,
    roleMeta,
    orders,
    products,
    customers,
    branches,
    expenses,
    stockBatches,
    wastageAdjustments,
    cashAccounts,
    cashTransactions,
    butcheryDailySales,
    moneyRequests,
    pnlSummary,
    guidedFocus,
    clearGuidedFocus,
    getCustomer,
    getProduct,
    getBranch,
    recordExpense,
    getCashFlowStatement,
    recordCashTransaction,
    submitCashTransaction,
    decideCashTransaction,
    recordButcheryDailySale,
    submitButcheryDailySale,
    decideButcheryDailySale,
    openDocument,
    pushToast,
  } = useVictoriaStore();

  const [mainTab, setMainTab] = useState<FinanceTab>('pnl_sales');
  const [tab, setTab] = useState<BreakdownTab>('product');
  const [salesPeriodTab, setSalesPeriodTab] = useState<SalesPeriodTab>('daily');

  const operationalBranches = useMemo(
    () => branches.filter((b) => b.isCentralPlant || !b.retailStatus || b.retailStatus === 'ACTIVE'),
    [branches]
  );
  const activeButcheries = useMemo(
    () => branches.filter((b) => !b.isCentralPlant && b.retailStatus === 'ACTIVE'),
    [branches]
  );

  // Expense modal state
  const [expOpen, setExpOpen] = useState(false);
  const [expCategory, setExpCategory] = useState<ExpenseCategory>('cold_room_power');
  const [expBranchId, setExpBranchId] = useState('');
  const effectiveExpBranchId = resolveOptionId(expBranchId, operationalBranches);
  const [expDesc, setExpDesc] = useState('');
  const [expAmount, setExpAmount] = useState(18500);
  const [expError, setExpError] = useState<string | null>(null);
  const [expBusy, setExpBusy] = useState(false);

  // Cash flow state
  const [cfFrom, setCfFrom] = useState('');
  const [cfTo, setCfTo] = useState('');
  const [cashFlowReport, setCashFlowReport] = useState<CashFlowStatementReport | null>(null);
  const [cfLoading, setCfLoading] = useState(false);

  const loadCashFlow = useCallback(async () => {
    setCfLoading(true);
    try {
      const res = await getCashFlowStatement(cfFrom || undefined, cfTo || undefined);
      setCashFlowReport(res);
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Cash Flow Error',
        description: err instanceof Error ? err.message : 'Unable to load cash flow statement.',
      });
    } finally {
      setCfLoading(false);
    }
  }, [cfFrom, cfTo, getCashFlowStatement, pushToast]);

  useEffect(() => {
    if (mainTab !== 'cash_flow') return undefined;
    let active = true;
    void getCashFlowStatement(cfFrom || undefined, cfTo || undefined)
      .then((res) => {
        if (active) setCashFlowReport(res);
      })
      .catch((err) => {
        if (active) {
          pushToast({
            tone: 'danger',
            title: 'Cash Flow Error',
            description: err instanceof Error ? err.message : 'Unable to load cash flow statement.',
          });
        }
      });
    return () => {
      active = false;
    };
  }, [cfFrom, cfTo, getCashFlowStatement, mainTab, pushToast]);

  // Money In / Out modal & filters (default to Waiting first whenever any are pending)
  const [cashFilterOverride, setCashFilterOverride] = useState<'all' | DocumentStatus | null>(null);
  const [dailySaleFilterOverride, setDailySaleFilterOverride] = useState<'pending' | 'completed' | 'draft_rejected' | 'all' | null>(null);
  const [cashModalOpen, setCashModalOpen] = useState(false);
  const [cashDir, setCashDir] = useState<'IN' | 'OUT'>('IN');
  const [cashCategory, setCashCategory] = useState('BUTCHERY_SALE_REMITTANCE');
  const [cashAccId, setCashAccId] = useState('');
  const [cashBranchId, setCashBranchId] = useState('');
  const [cashAmountKes, setCashAmountKes] = useState(0);
  const [cashCounterparty, setCashCounterparty] = useState('');
  const [cashRefCode, setCashRefCode] = useState('');
  const [cashDesc, setCashDesc] = useState('');
  const [cashErr, setCashErr] = useState<string | null>(null);
  const [cashBusy, setCashBusy] = useState(false);
  const [cashBusyId, setCashBusyId] = useState<string | null>(null);

  // Send back / Reject Cash Transaction modal
  const [rejectCashTx, setRejectCashTx] = useState<{ tx: CashTransaction; decision: 'REJECTED' | 'SENT_BACK' } | null>(null);
  const [rejectCashReason, setRejectCashReason] = useState('');
  const [rejectCashErr, setRejectCashErr] = useState<string | null>(null);

  // Butchery Daily Sale modal & reject
  const [saleModalOpen, setSaleModalOpen] = useState(false);
  const [saleBranchId, setSaleBranchId] = useState('');
  const [saleDate, setSaleDate] = useState(() => getNairobiDateKey());
  const [saleCashKes, setSaleCashKes] = useState(0);
  const [saleMpesaKes, setSaleMpesaKes] = useState(0);
  const [saleBankKes, setSaleBankKes] = useState(0);
  const [saleCreditKes, setSaleCreditKes] = useState(0);
  const [saleCogsKes, setSaleCogsKes] = useState(0);
  const [saleKgSold, setSaleKgSold] = useState(0);
  const [saleReceipts, setSaleReceipts] = useState(0);
  const [saleCashAccId, setSaleCashAccId] = useState('');
  const [saleNotes, setSaleNotes] = useState('');
  const [saleErr, setSaleErr] = useState<string | null>(null);
  const [saleBusy, setSaleBusy] = useState(false);
  const [saleBusyId, setSaleBusyId] = useState<string | null>(null);

  const [rejectSaleTarget, setRejectSaleTarget] = useState<{ sale: ButcheryDailySale; decision: 'REJECTED' | 'SENT_BACK' } | null>(null);
  const [rejectSaleReason, setRejectSaleReason] = useState('');
  const [rejectSaleErr, setRejectSaleErr] = useState<string | null>(null);

  useEffect(() => {
    if (!guidedFocus) return;
    const { section } = guidedFocus;
    const timer = window.setTimeout(() => {
      if (section === 'approvals_section') {
        if (moneyRequests.some((m) => m.status === 'PENDING_DIRECTOR_APPROVAL' || m.status === 'APPROVED')) {
          setMainTab('money_approvals');
        } else if (cashTransactions.some((c) => c.status === 'pending')) {
          setMainTab('cash_register');
          setCashFilterOverride('pending');
        } else {
          setMainTab('pnl_sales');
          if (butcheryDailySales.some((s) => s.status === 'pending')) {
            setDailySaleFilterOverride('pending');
          }
        }
      }
      clearGuidedFocus();
    }, 60);
    return () => window.clearTimeout(timer);
  }, [butcheryDailySales, cashTransactions, clearGuidedFocus, guidedFocus]);

  const canApproveFinanceBackup = role === 'finance' || role === 'admin' || role === 'ops';
  const canPostDirectFinance = role === 'finance' || role === 'admin';

  // Live revenue, actual COGS, wastage/stock shrinkage & operating profit
  const metrics = useMemo(() => {
    if (pnlSummary) {
      return {
        orderRevenue: pnlSummary.totalRevenueKes,
        butcherySalesRevenue: pnlSummary.butcheryDailySalesRevenueKes ?? 0,
        orderCogs: pnlSummary.totalCogsKes,
        stockAdjustmentLoss: pnlSummary.netStockAdjustmentLossKes,
        grossProfit: pnlSummary.grossProfitKes,
        totalExpenses: pnlSummary.totalExpensesKes,
        netProfit: pnlSummary.netProfitKes,
      };
    }

    const activeOrders = orders.filter((o) => o.status !== 'cancelled');
    const orderRevenue = activeOrders.reduce((s, o) => s + o.subtotalKes, 0);
    const completedDailySales = butcheryDailySales.filter((s) => s.status === 'completed');
    const butcherySalesRevenue = completedDailySales.reduce((s, d) => s + d.totalSalesKes, 0);
    const dailyCogs = completedDailySales.reduce((s, d) => s + d.estimatedCogsKes, 0);
    const orderCogs =
      activeOrders.reduce(
        (s, o) =>
          s +
          (o.actualCogsKes !== undefined && o.actualCogsKes > 0
            ? o.actualCogsKes
            : o.items.reduce((itemSum, item) => {
                const p = getProduct(item.productId);
                return itemSum + item.weightKg * (p?.standardCostPerKg ?? 600);
              }, 0)),
        0
      ) + dailyCogs;

    const stockAdjustmentLoss = wastageAdjustments
      .filter((w) => w.status === 'applied')
      .reduce((sum, w) => {
        const batch = stockBatches.find((b) => b.id === w.batchId);
        const unitCost = batch?.unitCostPerKg ?? getProduct(w.productId)?.standardCostPerKg ?? 0;
        return sum + Math.round(w.quantityKg * unitCost);
      }, 0);

    const totalExpenses = expenses.reduce((s, e) => s + e.amountKes, 0);
    const totalRev = orderRevenue + butcherySalesRevenue;
    const grossProfit = totalRev - orderCogs - stockAdjustmentLoss;
    const netProfit = grossProfit - totalExpenses;
    return {
      orderRevenue: totalRev,
      butcherySalesRevenue,
      orderCogs,
      stockAdjustmentLoss,
      grossProfit,
      totalExpenses,
      netProfit,
    };
  }, [butcheryDailySales, expenses, getProduct, orders, pnlSummary, stockBatches, wastageAdjustments]);

  // Daily & Monthly Sales Series
  const { dailySeries, monthlySeries } = useMemo(() => {
    if (pnlSummary?.dailySalesSeries && pnlSummary?.monthlySalesSeries) {
      return {
        dailySeries: pnlSummary.dailySalesSeries,
        monthlySeries: pnlSummary.monthlySalesSeries,
      };
    }
    const dayMap = new Map<
      string,
      { date: string; orderSalesKes: number; dailySheetSalesKes: number; totalSalesKes: number; cogsKes: number }
    >();
    const monthMap = new Map<
      string,
      { month: string; revenueKes: number; cogsKes: number; expensesKes: number }
    >();

    const touchDay = (date: string) => {
      let row = dayMap.get(date);
      if (!row) {
        row = { date, orderSalesKes: 0, dailySheetSalesKes: 0, totalSalesKes: 0, cogsKes: 0 };
        dayMap.set(date, row);
      }
      return row;
    };
    const touchMonth = (month: string) => {
      let row = monthMap.get(month);
      if (!row) {
        row = { month, revenueKes: 0, cogsKes: 0, expensesKes: 0 };
        monthMap.set(month, row);
      }
      return row;
    };

    for (const o of orders.filter((x) => x.status !== 'cancelled')) {
      const dt = (o.deliveryDate || o.createdAt).slice(0, 10);
      const rev = o.subtotalKes;
      const cogs =
        o.actualCogsKes ??
        o.items.reduce((s, i) => s + i.weightKg * (getProduct(i.productId)?.standardCostPerKg ?? 600), 0);
      const d = touchDay(dt);
      d.orderSalesKes += rev;
      d.totalSalesKes += rev;
      d.cogsKes += cogs;
      const m = touchMonth(dt.slice(0, 7));
      m.revenueKes += rev;
      m.cogsKes += cogs;
    }

    for (const s of butcheryDailySales.filter((x) => x.status === 'completed')) {
      const dt = s.saleDate.slice(0, 10);
      const d = touchDay(dt);
      d.dailySheetSalesKes += s.totalSalesKes;
      d.totalSalesKes += s.totalSalesKes;
      d.cogsKes += s.estimatedCogsKes;
      const m = touchMonth(dt.slice(0, 7));
      m.revenueKes += s.totalSalesKes;
      m.cogsKes += s.estimatedCogsKes;
    }

    for (const e of expenses) {
      touchMonth(e.date.slice(0, 7)).expensesKes += e.amountKes;
    }

    return {
      dailySeries: Array.from(dayMap.values())
        .map((d) => ({
          ...d,
          estimatedProfitKes: Math.round(d.totalSalesKes - d.cogsKes),
        }))
        .sort((a, b) => b.date.localeCompare(a.date)),
      monthlySeries: Array.from(monthMap.values())
        .map((m) => {
          const gp = Math.round(m.revenueKes - m.cogsKes);
          const np = Math.round(gp - m.expensesKes);
          return {
            month: m.month,
            revenueKes: Math.round(m.revenueKes),
            cogsKes: Math.round(m.cogsKes),
            expensesKes: Math.round(m.expensesKes),
            grossProfitKes: gp,
            netProfitKes: np,
            marginPct: m.revenueKes > 0 ? Number(((gp / m.revenueKes) * 100).toFixed(1)) : 0,
          };
        })
        .sort((a, b) => b.month.localeCompare(a.month)),
    };
  }, [butcheryDailySales, expenses, getProduct, orders, pnlSummary]);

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
      const map = new Map<string, { rev: number; cogs: number; count: number }>();
      for (const o of activeOrders) {
        const cust = getCustomer(o.customerId);
        const routeName = cust?.route ?? 'Nakuru Local';
        const cur = map.get(routeName) ?? { rev: 0, cogs: 0, count: 0 };
        cur.rev += o.subtotalKes;
        cur.cogs += o.items.reduce(
          (x, i) => x + i.weightKg * (getProduct(i.productId)?.standardCostPerKg ?? 600),
          0
        );
        cur.count += 1;
        map.set(routeName, cur);
      }
      return Array.from(map.entries())
        .map(([routeName, d]) => ({
          key: routeName,
          name: routeName,
          meta: `${d.count} orders on corridor`,
          rev: d.rev,
          profit: d.rev - d.cogs,
          margin: d.rev > 0 ? ((d.rev - d.cogs) / d.rev) * 100 : 0,
        }))
        .sort((a, b) => b.rev - a.rev);
    }

    if (pnlSummary) {
      return pnlSummary.branchBreakdown.map((b) => ({
        key: b.id,
        name: b.name,
        meta: `${getBranch(b.id)?.city ?? 'Kenya'} · Realized FEFO COGS`,
        rev: b.revKes,
        profit: b.revKes - b.cogsKes,
        margin: b.marginPct,
      }));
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

  const sortedCashTxs = useMemo(() => {
    const rank = (c: CashTransaction) =>
      c.status === 'pending' ? 0 : c.status === 'draft' ? 1 : c.status === 'rejected' ? 2 : 3;
    return [...cashTransactions].sort((a, b) => {
      const diff = rank(a) - rank(b);
      if (diff !== 0) return diff;
      return new Date(b.submittedAt ?? b.createdAt).getTime() - new Date(a.submittedAt ?? a.createdAt).getTime();
    });
  }, [cashTransactions]);

  const pendingCashCount = useMemo(
    () => sortedCashTxs.filter((c) => c.status === 'pending').length,
    [sortedCashTxs]
  );
  const cashFilter: 'all' | DocumentStatus =
    cashFilterOverride ?? (pendingCashCount > 0 ? 'pending' : 'all');

  const filteredCashTxs = useMemo(() => {
    return sortedCashTxs.filter((c) => cashFilter === 'all' || c.status === cashFilter);
  }, [cashFilter, sortedCashTxs]);

  const sortedDailySales = useMemo(() => {
    const rank = (s: ButcheryDailySale) =>
      s.status === 'pending' ? 0 : s.status === 'draft' ? 1 : s.status === 'rejected' ? 2 : 3;
    return [...butcheryDailySales].sort((a, b) => {
      const diff = rank(a) - rank(b);
      if (diff !== 0) return diff;
      return new Date(b.submittedAt ?? b.createdAt).getTime() - new Date(a.submittedAt ?? a.createdAt).getTime();
    });
  }, [butcheryDailySales]);

  const pendingDailySalesCount = useMemo(
    () => sortedDailySales.filter((s) => s.status === 'pending').length,
    [sortedDailySales]
  );
  const activeDailySaleFilter: 'pending' | 'completed' | 'draft_rejected' | 'all' =
    dailySaleFilterOverride ?? (pendingDailySalesCount > 0 ? 'pending' : 'all');
  const filteredDailySales = useMemo(() => {
    if (activeDailySaleFilter === 'pending') return sortedDailySales.filter((s) => s.status === 'pending');
    if (activeDailySaleFilter === 'completed') return sortedDailySales.filter((s) => s.status === 'completed');
    if (activeDailySaleFilter === 'draft_rejected') {
      return sortedDailySales.filter((s) => s.status === 'draft' || s.status === 'rejected');
    }
    return sortedDailySales;
  }, [activeDailySaleFilter, sortedDailySales]);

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

  const handleExportCashFlowCsv = () => {
    if (!cashFlowReport) return;
    exportRowsToCsv(
      'victoria-butchery-cash-flow.csv',
      ['Date', 'Direction', 'Category', 'Reference', 'Description', 'Amount (KSh)'],
      cashFlowReport.entries.map((e) => [
        e.date.slice(0, 10),
        e.direction,
        e.category,
        e.reference,
        e.description,
        e.direction === 'IN' ? e.amountKes : -e.amountKes,
      ])
    );
    pushToast({ tone: 'success', title: 'Exported Company Cash Flow CSV' });
  };

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (expBusy) return;
    setExpError(null);
    setExpBusy(true);
    try {
      const res = await recordExpense({
        category: expCategory,
        branchId: effectiveExpBranchId,
        description: expDesc,
        amountKes: expAmount,
      });
      if (!res.ok) {
        setExpError(res.message);
        return;
      }
      setExpOpen(false);
      setExpDesc('');
    } finally {
      setExpBusy(false);
    }
  };

  const submitCashTxForm = async (mode: 'draft' | 'submit' | 'post') => {
    if (cashBusy) return;
    setCashErr(null);
    const accId = cashAccId || cashAccounts[0]?.id || '';
    if (!accId || cashAmountKes <= 0 || cashDesc.trim().length < 3) {
      setCashErr('Select a cash account, positive amount, and clear description.');
      return;
    }
    setCashBusy(true);
    try {
      const res = await recordCashTransaction({
        direction: cashDir,
        category: cashCategory,
        cashAccountId: accId,
        branchId: cashBranchId || operationalBranches[0]?.id || undefined,
        amountKes: cashAmountKes,
        counterparty: cashCounterparty.trim() || undefined,
        referenceCode: cashRefCode.trim() || undefined,
        description: cashDesc.trim(),
        submitNow: mode !== 'draft',
        postImmediately: mode === 'post',
      });
      if (!res.ok) {
        setCashErr(res.message);
        return;
      }
      setCashModalOpen(false);
    } finally {
      setCashBusy(false);
    }
  };

  const pendingSalesCount = pendingDailySalesCount;

  return (
    <div className="space-y-6">
      {/* Sub-navigation Tabs */}
      <div className="vb-card rounded-2xl p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {([
            { id: 'pnl_sales', label: 'Sales & P&L', badge: pendingSalesCount },
            { id: 'monthly_item_profit', label: 'Item Profit (COGS)', badge: 0 },
            { id: 'accounting_books', label: 'Ledger & Trial Balance', badge: 0 },
            { id: 'purchases_tracking', label: 'Purchases & Statements', badge: 0 },
            {
              id: 'money_approvals',
              label: 'Money Approvals & Ledger',
              badge: moneyRequests.filter((m) => m.status === 'PENDING_DIRECTOR_APPROVAL' || m.status === 'APPROVED').length,
            },
            { id: 'revenue_analysis', label: 'Revenue Analysis', badge: 0 },
            { id: 'petty_cash', label: 'Petty Cash', badge: 0 },
            { id: 'financial_periods', label: 'Financial Periods', badge: 0 },
            { id: 'stock_control', label: 'Stock Control', badge: 0 },
            { id: 'items_prices', label: 'Items & Prices', badge: 0 },
            { id: 'employee_accounts', label: "Employees' Accounts", badge: 0 },
            { id: 'cash_flow', label: 'Cash Flow', badge: 0 },
            { id: 'cash_register', label: 'Money In & Out', badge: pendingCashCount },
            { id: 'expenses', label: 'Expenses', badge: 0 },
          ] as const).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setMainTab(t.id)}
              className="px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors"
              style={{
                backgroundColor: mainTab === t.id ? 'var(--vb-accent)' : 'var(--vb-bg-elevated)',
                color: mainTab === t.id ? '#ffffff' : 'var(--vb-text-muted)',
              }}
            >
              <span>{t.label}</span>
              {t.badge > 0 && (
                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-black/25 text-white">
                  {t.badge}
                </span>
              )}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 text-xs">
          <StatusPill label="Finance & Accounts Hub" tone="gold" />
        </div>
      </div>

      {mainTab === 'money_approvals' && <DirectorApprovalsModule embedded />}
      {mainTab === 'monthly_item_profit' && <FinanceMonthlyItemProfitPanel />}
      {mainTab === 'accounting_books' && <FinanceAccountingBooksPanel />}
      {mainTab === 'purchases_tracking' && <FinancePurchasesTrackingPanel />}
      {mainTab === 'revenue_analysis' && <FinanceRevenueAnalysisPanel />}
      {mainTab === 'petty_cash' && <FinancePettyCashPanel />}
      {mainTab === 'financial_periods' && <FinancePeriodsPanel />}
      {mainTab === 'stock_control' && <FinanceStockControlPanel />}
      {mainTab === 'items_prices' && <FinanceItemsPricesPanel />}
      {mainTab === 'employee_accounts' && <FinanceEmployeeAccountsPanel />}

      {/* TAB 1: PROFIT & LOSS + DAILY / MONTHLY SALES */}
      {mainTab === 'pnl_sales' && (
        <>
          <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            {[
              {
                label: 'Total Sales Revenue',
                value: metrics.orderRevenue,
                sub:
                  metrics.butcherySalesRevenue > 0
                    ? `Incl. ${formatKes(metrics.butcherySalesRevenue)} butchery daily sheets`
                    : 'Wholesale + counter POS sales',
                icon: TrendingUp,
              },
              {
                label: 'Dispatched COGS (FEFO)',
                value: metrics.orderCogs,
                sub:
                  metrics.stockAdjustmentLoss !== 0
                    ? `Stock loss/shrinkage: ${formatKes(metrics.stockAdjustmentLoss)}`
                    : 'FIFO / FEFO carcass cost',
                icon: BarChart3,
              },
              {
                label: 'Operating Expenses',
                value: metrics.totalExpenses,
                sub: `${expenses.length} recorded operating bills`,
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
                Profit Reports &amp; Daily / Cash Flow Downloads
              </h2>
              <p className="text-xs mt-0.5" style={{ color: 'var(--vb-text-muted)' }}>
                Print official Victoria Butcheries Limited reports or export Excel spreadsheets.
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => openDocument({ kind: 'daily_summary' })}
                className="px-4 py-2 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer"
              >
                <FileText className="w-4 h-4" />
                Daily Summary (PDF)
              </button>
              <button
                type="button"
                onClick={() => openDocument({ kind: 'cash_flow_statement' })}
                className="px-3.5 py-2 text-xs vb-btn-secondary inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Landmark className="w-3.5 h-3.5" />
                Cash Flow (PDF)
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
                Debt Aging CSV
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

          {/* Daily & Monthly Sales + Butchery Sales Section */}
          <section className="vb-card rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-semibold">
                  Daily &amp; Monthly Sales and Profit Tracking
                </h3>
                <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                  Combines wholesale orders, POS quick sales, and verified butchery branch daily sales sheets.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div
                  className="flex gap-1 p-1 rounded-full border"
                  style={{ borderColor: 'var(--vb-line)', backgroundColor: 'var(--vb-bg-elevated)' }}
                >
                  <button
                    type="button"
                    onClick={() => setSalesPeriodTab('daily')}
                    className="px-3 py-1 rounded-full text-xs font-semibold cursor-pointer"
                    style={{
                      backgroundColor: salesPeriodTab === 'daily' ? 'var(--vb-accent)' : 'transparent',
                      color: salesPeriodTab === 'daily' ? '#fff' : 'var(--vb-text-muted)',
                    }}
                  >
                    Daily Sales
                  </button>
                  <button
                    type="button"
                    onClick={() => setSalesPeriodTab('monthly')}
                    className="px-3 py-1 rounded-full text-xs font-semibold cursor-pointer"
                    style={{
                      backgroundColor: salesPeriodTab === 'monthly' ? 'var(--vb-accent)' : 'transparent',
                      color: salesPeriodTab === 'monthly' ? '#fff' : 'var(--vb-text-muted)',
                    }}
                  >
                    Monthly P&amp;L
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setSaleErr(null);
                    setSaleBranchId(activeButcheries[0]?.id ?? '');
                    setSaleCashAccId(cashAccounts[0]?.id ?? '');
                    setSaleCashKes(0);
                    setSaleMpesaKes(0);
                    setSaleBankKes(0);
                    setSaleCreditKes(0);
                    setSaleCogsKes(0);
                    setSaleKgSold(0);
                    setSaleReceipts(0);
                    setSaleNotes('');
                    setSaleModalOpen(true);
                  }}
                  className="px-4 py-2 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Add Butchery Daily Sale
                </button>
              </div>
            </div>

            {salesPeriodTab === 'daily' ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr
                      className="border-b uppercase tracking-wider text-[10px]"
                      style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text-soft)', backgroundColor: 'var(--vb-bg-elevated)' }}
                    >
                      <th className="py-2.5 px-3">Date</th>
                      <th className="py-2.5 px-3 text-right">Order &amp; POS Sales</th>
                      <th className="py-2.5 px-3 text-right">Butchery Sheets</th>
                      <th className="py-2.5 px-3 text-right">Total Daily Sales</th>
                      <th className="py-2.5 px-3 text-right">COGS</th>
                      <th className="py-2.5 px-3 text-right">Est. Gross Profit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dailySeries.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-4 text-center" style={{ color: 'var(--vb-text-muted)' }}>
                          No daily sales entries yet.
                        </td>
                      </tr>
                    ) : (
                      dailySeries.map((d) => (
                        <tr key={d.date} className="border-b" style={{ borderColor: 'var(--vb-line)' }}>
                          <td className="py-2.5 px-3 font-mono font-semibold inline-flex items-center gap-1.5">
                            <Calendar className="w-3.5 h-3.5" style={{ color: 'var(--vb-gold)' }} />
                            {d.date}
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums">{formatKes(d.orderSalesKes)}</td>
                          <td className="py-2.5 px-3 text-right tabular-nums">{formatKes(d.dailySheetSalesKes)}</td>
                          <td className="py-2.5 px-3 text-right font-bold tabular-nums" style={{ color: 'var(--vb-gold)' }}>
                            {formatKes(d.totalSalesKes)}
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums">{formatKes(d.cogsKes)}</td>
                          <td
                            className="py-2.5 px-3 text-right font-bold tabular-nums"
                            style={{ color: d.estimatedProfitKes >= 0 ? 'var(--vb-success)' : 'var(--vb-danger)' }}
                          >
                            {formatKes(d.estimatedProfitKes)}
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
                      style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text-soft)', backgroundColor: 'var(--vb-bg-elevated)' }}
                    >
                      <th className="py-2.5 px-3">Month</th>
                      <th className="py-2.5 px-3 text-right">Revenue</th>
                      <th className="py-2.5 px-3 text-right">COGS</th>
                      <th className="py-2.5 px-3 text-right">Expenses</th>
                      <th className="py-2.5 px-3 text-right">Gross Profit</th>
                      <th className="py-2.5 px-3 text-right">Net Profit</th>
                      <th className="py-2.5 px-3 text-right">Gross %</th>
                    </tr>
                  </thead>
                  <tbody>
                    {monthlySeries.map((m) => (
                      <tr key={m.month} className="border-b" style={{ borderColor: 'var(--vb-line)' }}>
                        <td className="py-2.5 px-3 font-mono font-bold">{m.month}</td>
                        <td className="py-2.5 px-3 text-right font-semibold tabular-nums">{formatKes(m.revenueKes)}</td>
                        <td className="py-2.5 px-3 text-right tabular-nums">{formatKes(m.cogsKes)}</td>
                        <td className="py-2.5 px-3 text-right tabular-nums">{formatKes(m.expensesKes)}</td>
                        <td className="py-2.5 px-3 text-right tabular-nums">{formatKes(m.grossProfitKes)}</td>
                        <td
                          className="py-2.5 px-3 text-right font-bold tabular-nums"
                          style={{ color: m.netProfitKes >= 0 ? 'var(--vb-success)' : 'var(--vb-danger)' }}
                        >
                          {formatKes(m.netProfitKes)}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums">{m.marginPct.toFixed(1)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Submitted Butchery Daily Sales Sheets — Waiting shown first */}
            {sortedDailySales.length > 0 && (
              <div className="pt-3 border-t space-y-2.5" style={{ borderColor: 'var(--vb-line)' }}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--vb-text-soft)' }}>
                    Butchery Daily Sales Register ({sortedDailySales.length})
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { id: 'pending', label: 'Waiting', count: pendingDailySalesCount },
                        { id: 'completed', label: 'Completed', count: sortedDailySales.filter((s) => s.status === 'completed').length },
                        { id: 'draft_rejected', label: 'Draft & Returned', count: sortedDailySales.filter((s) => s.status === 'draft' || s.status === 'rejected').length },
                        { id: 'all', label: 'All', count: sortedDailySales.length },
                      ] as const
                    ).map((t) => {
                      const active = activeDailySaleFilter === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setDailySaleFilterOverride(t.id)}
                          className="px-3 py-1 rounded-full text-[11px] font-bold border inline-flex items-center gap-1.5 cursor-pointer"
                          style={{
                            backgroundColor: active
                              ? t.id === 'pending' && t.count > 0
                                ? 'var(--vb-accent)'
                                : 'var(--vb-charcoal)'
                              : 'var(--vb-panel-solid)',
                            borderColor: active ? 'transparent' : 'var(--vb-line-strong)',
                            color: active ? '#ffffff' : 'var(--vb-text)',
                          }}
                        >
                          <span>{t.label}</span>
                          <span className="tabular-nums opacity-85">({t.count})</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
                {filteredDailySales.length === 0 ? (
                  <p className="text-xs py-2 text-center" style={{ color: 'var(--vb-text-muted)' }}>
                    No daily sales sheets in this tab.
                  </p>
                ) : (
                filteredDailySales.map((s) => {
                  const meta = DOC_STATUS_META[s.status];
                  const br = getBranch(s.branchId);
                  return (
                    <div
                      key={s.id}
                      className="vb-card-solid rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-bold">{s.saleCode}</span>
                          <StatusPill label={meta.label} tone={meta.tone} />
                          {s.status === 'pending' && (
                            <span
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold border"
                              style={{
                                backgroundColor: 'var(--vb-bg-elevated)',
                                borderColor: 'var(--vb-line-strong)',
                                color: 'var(--vb-text-muted)',
                              }}
                            >
                              <Clock className="w-3 h-3" />
                              Waited {formatWaitDuration(s.submittedAt ?? s.createdAt)}
                            </span>
                          )}
                          <span className="font-semibold">{br?.name ?? s.branchId}</span>
                          <span style={{ color: 'var(--vb-text-muted)' }}>· {s.saleDate}</span>
                        </div>
                        <p style={{ color: 'var(--vb-text-muted)' }}>
                          Cash {formatKes(s.cashKes)} · M-Pesa {formatKes(s.mpesaKes)} · Bank{' '}
                          {formatKes(s.bankKes)} · Credit {formatKes(s.creditKes)} ·{' '}
                          {formatKg(s.totalKgSold)} ({s.receiptsCount} receipts)
                        </p>
                        <p style={{ color: 'var(--vb-text-soft)' }}>
                          By {s.recordedByName}
                          {s.reviewedByName ? ` · Verified by ${s.reviewedByName}` : ''}
                        </p>
                        {s.status === 'rejected' && s.rejectionReason && (
                          <p className="font-medium" style={{ color: 'var(--vb-danger)' }}>
                            Rejection reason: {s.rejectionReason}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-display text-base font-bold tabular-nums mr-1" style={{ color: 'var(--vb-gold)' }}>
                          {formatKes(s.totalSalesKes)}
                        </span>
                        {(s.status === 'draft' || s.status === 'rejected') && (
                          <button
                            type="button"
                            disabled={saleBusyId === s.id}
                            onClick={async () => {
                              setSaleBusyId(s.id);
                              try {
                                await submitButcheryDailySale(s.id);
                              } finally {
                                setSaleBusyId(null);
                              }
                            }}
                            className="px-3 py-1.5 text-xs vb-btn-primary inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Send className="w-3.5 h-3.5" />
                            Submit
                          </button>
                        )}
                        {s.status === 'pending' && canApproveFinanceBackup && (
                          <>
                            <button
                              type="button"
                              disabled={saleBusyId === s.id}
                              onClick={async () => {
                                setSaleBusyId(s.id);
                                try {
                                  await decideButcheryDailySale(s.id, 'APPROVED');
                                } finally {
                                  setSaleBusyId(null);
                                }
                              }}
                              className="px-3 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                              style={{ backgroundColor: 'var(--vb-success-soft)', color: 'var(--vb-success)', border: '1px solid var(--vb-success)' }}
                            >
                              <Check className="w-3.5 h-3.5" />
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setRejectSaleErr(null);
                                setRejectSaleReason('');
                                setRejectSaleTarget({ sale: s, decision: 'SENT_BACK' });
                              }}
                              className="px-3 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                              style={{ backgroundColor: 'var(--vb-warning-soft)', color: 'var(--vb-warning)', border: '1px solid var(--vb-warning)' }}
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              Send back
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setRejectSaleErr(null);
                                setRejectSaleReason('');
                                setRejectSaleTarget({ sale: s, decision: 'REJECTED' });
                              }}
                              className="px-3 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                              style={{ backgroundColor: 'var(--vb-danger-soft)', color: 'var(--vb-danger)', border: '1px solid var(--vb-danger)' }}
                            >
                              <X className="w-3.5 h-3.5" />
                              Reject
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                }))}
              </div>
            )}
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
                  style={{ backgroundColor: 'var(--vb-bg-elevated)', borderColor: 'var(--vb-line)' }}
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
                  <div className="h-2 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--vb-panel)' }}>
                    <motion.div
                      initial={{ width: 0 }}
                      animate={{ width: `${Math.min(100, (row.rev / maxRev) * 100)}%` }}
                      transition={{ duration: 0.55 }}
                      className="h-full rounded-full"
                      style={{ background: 'var(--vb-accent-gradient)' }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>
        </>
      )}

      {/* TAB 2: COMPANY CASH FLOW STATEMENT */}
      {mainTab === 'cash_flow' && (
        <div className="space-y-5">
          <section className="vb-card-gold rounded-2xl p-5 flex flex-wrap items-end justify-between gap-4">
            <div className="space-y-1">
              <h2 className="font-display text-xl font-semibold">
                Victoria Butcheries Company Cash Flow Statement
              </h2>
              <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                Live Bank, M-Pesa Paybill &amp; Cash Safe positions reconciled against receipts, supplier payments, and expenses.
              </p>
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <div>
                <label className="block text-[10px] font-semibold mb-1">From Date</label>
                <input
                  type="date"
                  value={cfFrom}
                  onChange={(e) => setCfFrom(e.target.value)}
                  className="vb-input text-xs py-1.5"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold mb-1">To Date</label>
                <input
                  type="date"
                  value={cfTo}
                  onChange={(e) => setCfTo(e.target.value)}
                  className="vb-input text-xs py-1.5"
                />
              </div>
              <button
                type="button"
                disabled={cfLoading}
                onClick={() => void loadCashFlow()}
                className="px-3.5 py-2 text-xs vb-btn-secondary inline-flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${cfLoading ? 'animate-spin' : ''}`} />
                Refresh
              </button>
              <button
                type="button"
                onClick={() =>
                  openDocument({
                    kind: 'cash_flow_statement',
                    fromDate: cfFrom || undefined,
                    toDate: cfTo || undefined,
                  })
                }
                className="px-4 py-2 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" />
                Print Statement (PDF)
              </button>
              <button
                type="button"
                onClick={handleExportCashFlowCsv}
                disabled={!cashFlowReport}
                className="px-3.5 py-2 text-xs vb-btn-secondary inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
              >
                <Download className="w-3.5 h-3.5" />
                Cash Flow CSV
              </button>
            </div>
          </section>

          {cashFlowReport && (
            <>
              <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {cashFlowReport.accounts.map((acc) => (
                  <div key={acc.id} className="vb-card rounded-2xl p-4">
                    <span className="text-[10px] font-mono uppercase" style={{ color: 'var(--vb-gold)' }}>
                      {acc.accountType} · {acc.code}
                    </span>
                    <p className="text-xs font-semibold truncate mt-0.5">{acc.name}</p>
                    <p className="font-display text-2xl font-bold mt-2 tabular-nums">
                      {formatKes(acc.balanceKes)}
                    </p>
                  </div>
                ))}
                <div className="vb-card rounded-2xl p-4">
                  <span className="text-[10px] uppercase font-semibold" style={{ color: 'var(--vb-text-soft)' }}>
                    Total Cash Position
                  </span>
                  <p className="font-display text-2xl font-bold mt-2 tabular-nums" style={{ color: 'var(--vb-gold)' }}>
                    {formatKes(cashFlowReport.totalCashKes)}
                  </p>
                  <p className="text-[11px] mt-1">
                    Period Net Flow: <strong>{formatKes(cashFlowReport.netCashFlowKes)}</strong>
                  </p>
                </div>
              </section>

              <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="vb-card rounded-2xl p-5 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-base font-semibold" style={{ color: 'var(--vb-success)' }}>
                      Operating Cash Inflows
                    </h3>
                    <span className="font-display text-lg font-bold tabular-nums" style={{ color: 'var(--vb-success)' }}>
                      +{formatKes(cashFlowReport.totalInflowsKes)}
                    </span>
                  </div>
                  <div className="flex justify-between pt-2 border-t" style={{ borderColor: 'var(--vb-line)' }}>
                    <span>Client Account Settlements</span>
                    <strong className="tabular-nums">{formatKes(cashFlowReport.breakdown.customerReceiptsKes)}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span>Counter POS Quick Sales</span>
                    <strong className="tabular-nums">{formatKes(cashFlowReport.breakdown.posQuickSalesKes)}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span>Butchery Daily Collections</span>
                    <strong className="tabular-nums">{formatKes(cashFlowReport.breakdown.dailySalesCollectionsKes)}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span>Other Approved Cash Inflows</span>
                    <strong className="tabular-nums">{formatKes(cashFlowReport.breakdown.otherCashInflowsKes)}</strong>
                  </div>
                </div>

                <div className="vb-card rounded-2xl p-5 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-base font-semibold" style={{ color: 'var(--vb-danger)' }}>
                      Operating Cash Outflows
                    </h3>
                    <span className="font-display text-lg font-bold tabular-nums" style={{ color: 'var(--vb-danger)' }}>
                      −{formatKes(cashFlowReport.totalOutflowsKes)}
                    </span>
                  </div>
                  <div className="flex justify-between pt-2 border-t" style={{ borderColor: 'var(--vb-line)' }}>
                    <span>Supplier Invoices Paid</span>
                    <strong className="tabular-nums">{formatKes(cashFlowReport.breakdown.supplierInvoicesPaidKes)}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span>Plant &amp; Shop Operating Expenses</span>
                    <strong className="tabular-nums">{formatKes(cashFlowReport.breakdown.operatingExpensesKes)}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span>Other Approved Cash Outflows</span>
                    <strong className="tabular-nums">{formatKes(cashFlowReport.breakdown.otherCashOutflowsKes)}</strong>
                  </div>
                </div>
              </section>

              <section className="vb-card rounded-2xl overflow-hidden">
                <div className="px-5 py-4 border-b" style={{ borderColor: 'var(--vb-line)' }}>
                  <h3 className="font-display text-base font-semibold">Cash Flow Ledger Entries</h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b uppercase text-[10px]" style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text-soft)', backgroundColor: 'var(--vb-bg-elevated)' }}>
                        <th className="py-2.5 px-4">Date</th>
                        <th className="py-2.5 px-4">Reference</th>
                        <th className="py-2.5 px-4">Category &amp; Particulars</th>
                        <th className="py-2.5 px-4 text-right">In / Out</th>
                      </tr>
                    </thead>
                    <tbody>
                      {cashFlowReport.entries.map((e) => (
                        <tr key={e.id} className="border-b" style={{ borderColor: 'var(--vb-line)' }}>
                          <td className="py-2.5 px-4 font-mono">{e.date.slice(0, 10)}</td>
                          <td className="py-2.5 px-4 font-mono font-semibold">{e.reference}</td>
                          <td className="py-2.5 px-4">
                            <strong>{e.category}</strong> · {e.description}
                          </td>
                          <td
                            className="py-2.5 px-4 text-right font-bold tabular-nums"
                            style={{ color: e.direction === 'IN' ? 'var(--vb-success)' : 'var(--vb-danger)' }}
                          >
                            {e.direction === 'IN' ? '+' : '−'}
                            {formatKes(e.amountKes)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}
        </div>
      )}

      {/* TAB 3: MONEY IN & OUT APPROVAL REGISTER */}
      {mainTab === 'cash_register' && (
        <section className="vb-card rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-lg font-semibold">
                Money In &amp; Out Approval Register
              </h3>
              <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                Approve or reject cash remittances and payouts from Cashiers / staff, or post direct Finance movements.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {(['pending', 'all', 'completed', 'rejected', 'draft'] as const).map((st) => {
                const count =
                  st === 'all'
                    ? sortedCashTxs.length
                    : sortedCashTxs.filter((c) => c.status === st).length;
                const active = cashFilter === st;
                return (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setCashFilterOverride(st)}
                    className="px-3 py-1.5 rounded-full text-xs font-bold border inline-flex items-center gap-1.5 cursor-pointer"
                    style={{
                      backgroundColor: active
                        ? st === 'pending' && count > 0
                          ? 'var(--vb-accent)'
                          : 'var(--vb-charcoal)'
                        : 'var(--vb-bg-elevated)',
                      borderColor: active ? 'transparent' : 'var(--vb-line-strong)',
                      color: active ? '#ffffff' : 'var(--vb-text)',
                    }}
                  >
                    <span>{st === 'pending' ? 'Waiting' : st === 'all' ? 'All' : DOC_STATUS_META[st].label}</span>
                    <span className="tabular-nums opacity-85">({count})</span>
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => {
                  setCashErr(null);
                  setCashDir('IN');
                  setCashCategory('BUTCHERY_SALE_REMITTANCE');
                  setCashAccId(cashAccounts[0]?.id ?? '');
                  setCashBranchId(operationalBranches[0]?.id ?? '');
                  setCashAmountKes(0);
                  setCashCounterparty('');
                  setCashRefCode('');
                  setCashDesc('');
                  setCashModalOpen(true);
                }}
                className="px-4 py-2 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Record Money In / Out
              </button>
            </div>
          </div>

          <div className="space-y-2.5">
            {filteredCashTxs.length === 0 ? (
              <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                No cash register entries match this filter.
              </p>
            ) : (
              filteredCashTxs.map((c) => {
                const meta = DOC_STATUS_META[c.status];
                const acc = cashAccounts.find((a) => a.id === c.cashAccountId);
                return (
                  <div
                    key={c.id}
                    className="vb-card-solid rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold">{c.txCode}</span>
                        <StatusPill label={meta.label} tone={meta.tone} />
                        {c.status === 'pending' && (
                          <span
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold border"
                            style={{
                              backgroundColor: 'var(--vb-bg-elevated)',
                              borderColor: 'var(--vb-line-strong)',
                              color: 'var(--vb-text-muted)',
                            }}
                          >
                            <Clock className="w-3 h-3" />
                            Waited {formatWaitDuration(c.submittedAt ?? c.createdAt)}
                          </span>
                        )}
                        <StatusPill
                          label={c.direction === 'IN' ? 'Money In' : 'Money Out'}
                          tone={c.direction === 'IN' ? 'success' : 'warning'}
                        />
                        <span className="font-semibold">{c.category}</span>
                      </div>
                      <p style={{ color: 'var(--vb-text)' }}>{c.description}</p>
                      <p style={{ color: 'var(--vb-text-muted)' }}>
                        Account: {acc?.name ?? c.cashAccountId}
                        {c.referenceCode ? ` · Ref ${c.referenceCode}` : ''}
                        {c.counterparty ? ` · ${c.counterparty}` : ''} · By {c.submittedByName} ({formatNairobiTime(c.createdAt)})
                      </p>
                      {c.status === 'rejected' && c.rejectionReason && (
                        <p className="font-medium" style={{ color: 'var(--vb-danger)' }}>
                          Returned reason: {c.rejectionReason}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className="font-display text-base font-bold tabular-nums mr-1 inline-flex items-center gap-1"
                        style={{ color: c.direction === 'IN' ? 'var(--vb-success)' : 'var(--vb-danger)' }}
                      >
                        {c.direction === 'IN' ? <ArrowDownLeft className="w-3.5 h-3.5" /> : <ArrowUpRight className="w-3.5 h-3.5" />}
                        {c.direction === 'IN' ? '+' : '−'}
                        {formatKes(c.amountKes)}
                      </span>

                      {(c.status === 'draft' || c.status === 'rejected') && (
                        <button
                          type="button"
                          disabled={cashBusyId === c.id}
                          onClick={async () => {
                            setCashBusyId(c.id);
                            try {
                              await submitCashTransaction(c.id);
                            } finally {
                              setCashBusyId(null);
                            }
                          }}
                          className="px-3 py-1.5 text-xs vb-btn-primary inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Send className="w-3.5 h-3.5" />
                          Resubmit
                        </button>
                      )}

                      {c.status === 'pending' && canApproveFinanceBackup && (
                        <>
                          <button
                            type="button"
                            disabled={cashBusyId === c.id}
                            onClick={async () => {
                              setCashBusyId(c.id);
                              try {
                                await decideCashTransaction(c.id, 'APPROVED');
                              } finally {
                                setCashBusyId(null);
                              }
                            }}
                            className="px-3 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                            style={{ backgroundColor: 'var(--vb-success-soft)', color: 'var(--vb-success)', border: '1px solid var(--vb-success)' }}
                          >
                            <Check className="w-3.5 h-3.5" />
                            {role === 'finance' ? 'Approve' : 'Backup Approve'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRejectCashErr(null);
                              setRejectCashReason('');
                              setRejectCashTx({ tx: c, decision: 'SENT_BACK' });
                            }}
                            className="px-3 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                            style={{ backgroundColor: 'var(--vb-warning-soft)', color: 'var(--vb-warning)', border: '1px solid var(--vb-warning)' }}
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            Send back
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRejectCashErr(null);
                              setRejectCashReason('');
                              setRejectCashTx({ tx: c, decision: 'REJECTED' });
                            }}
                            className="px-3 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                            style={{ backgroundColor: 'var(--vb-danger-soft)', color: 'var(--vb-danger)', border: '1px solid var(--vb-danger)' }}
                          >
                            <X className="w-3.5 h-3.5" />
                            Reject
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      )}

      {/* TAB 4: OPERATING EXPENSES */}
      {mainTab === 'expenses' && (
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
                style={{ backgroundColor: 'var(--vb-bg-elevated)', borderColor: 'var(--vb-line)' }}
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
      )}

      {/* Log Expense Modal */}
      <ModalShell
        open={expOpen}
        onClose={() => setExpOpen(false)}
        title="Record Operating Expense"
        subtitle="Deducts from Net Operating Margin and writes an Audit Trail entry."
      >
        <form onSubmit={handleAddExpense} className="space-y-4">
          {expError && (
            <div
              className="p-3 rounded-xl border text-xs"
              style={{
                backgroundColor: 'var(--vb-danger-soft)',
                borderColor: 'var(--vb-danger)',
                color: 'var(--vb-danger)',
              }}
            >
              {expError}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Category</label>
              <select
                value={expCategory}
                onChange={(e) => setExpCategory(e.target.value as ExpenseCategory)}
                className="w-full vb-input text-sm"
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
                className="w-full vb-input text-sm"
              >
                {operationalBranches.map((b) => (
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
              className="w-full vb-input text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">Amount (KSh)</label>
            <input
              type="number"
              min={100}
              value={expAmount}
              onChange={(e) => setExpAmount(Number(e.target.value))}
              className="w-full vb-input text-sm tabular-nums"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setExpOpen(false)} className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer">
              Cancel
            </button>
            <button type="submit" disabled={expBusy} className="px-5 py-2 text-xs vb-btn-primary cursor-pointer disabled:opacity-50">
              {expBusy ? 'Saving...' : 'Save Expense'}
            </button>
          </div>
        </form>
      </ModalShell>

      {/* Record Money In / Out Modal */}
      <ModalShell
        open={cashModalOpen}
        onClose={() => setCashModalOpen(false)}
        title="Record Money In / Out Movement"
        subtitle="Cashiers submit to Finance & Accounts; Finance/Admin can approve, reject, or post directly."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submitCashTxForm(canPostDirectFinance ? 'post' : 'submit');
          }}
          className="space-y-4"
        >
          {cashErr && (
            <div className="p-3 rounded-xl border text-xs" style={{ backgroundColor: 'var(--vb-danger-soft)', borderColor: 'var(--vb-danger)', color: 'var(--vb-danger)' }}>
              {cashErr}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Direction</label>
              <select
                value={cashDir}
                onChange={(e) => setCashDir(e.target.value as 'IN' | 'OUT')}
                className="w-full vb-input text-sm"
              >
                <option value="IN">Money In (Deposit / Remittance)</option>
                <option value="OUT">Money Out (Payout / Withdrawal)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Category</label>
              <select
                value={cashCategory}
                onChange={(e) => setCashCategory(e.target.value)}
                className="w-full vb-input text-sm"
              >
                <option value="BUTCHERY_SALE_REMITTANCE">Butchery Sale Remittance</option>
                <option value="PETTY_CASH">Petty Cash</option>
                <option value="BANK_DEPOSIT">Bank Deposit / Float Transfer</option>
                <option value="FLOAT_TOPUP">Float Top-Up</option>
                <option value="CLIENT_SETTLEMENT">Direct Client Settlement</option>
                <option value="OPERATING_EXPENSE">Operating Expense</option>
                <option value="OTHER_INFLOW">Other Inflow</option>
                <option value="OTHER_OUTFLOW">Other Outflow</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Cash Account</label>
              <select
                value={cashAccId || cashAccounts[0]?.id || ''}
                onChange={(e) => setCashAccId(e.target.value)}
                className="w-full vb-input text-sm"
              >
                {cashAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({formatKes(a.balanceKes)})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Amount (KSh)</label>
              <input
                type="number"
                min={1}
                required
                value={cashAmountKes}
                onChange={(e) => setCashAmountKes(Number(e.target.value))}
                className="w-full vb-input text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Branch</label>
              <select
                value={cashBranchId || operationalBranches[0]?.id || ''}
                onChange={(e) => setCashBranchId(e.target.value)}
                className="w-full vb-input text-sm"
              >
                {operationalBranches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Reference (Optional)</label>
              <input
                type="text"
                value={cashRefCode}
                onChange={(e) => setCashRefCode(e.target.value)}
                placeholder="e.g. TILL-01 / SLIP-44"
                className="w-full vb-input text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Payee / Payer (Optional)</label>
              <input
                type="text"
                value={cashCounterparty}
                onChange={(e) => setCashCounterparty(e.target.value)}
                placeholder="Name / Vendor / Staff"
                className="w-full vb-input text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Description</label>
              <input
                type="text"
                required
                value={cashDesc}
                onChange={(e) => setCashDesc(e.target.value)}
                placeholder="Reason for money in or out..."
                className="w-full vb-input text-sm"
              />
            </div>
          </div>

          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => setCashModalOpen(false)} className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer">
              Cancel
            </button>
            <button
              type="button"
              disabled={cashBusy}
              onClick={() => void submitCashTxForm('draft')}
              className="px-4 py-2 rounded-full border text-xs font-semibold cursor-pointer"
              style={{ borderColor: 'var(--vb-line-gold)', color: 'var(--vb-gold)' }}
            >
              Save Draft
            </button>
            <button
              type="button"
              disabled={cashBusy}
              onClick={() => void submitCashTxForm('submit')}
              className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
            >
              Submit for Approval
            </button>
            {canPostDirectFinance && (
              <button
                type="submit"
                disabled={cashBusy}
                className="px-5 py-2 text-xs vb-btn-primary cursor-pointer disabled:opacity-50"
              >
                {cashBusy ? 'Posting...' : 'Approve & Post Now'}
              </button>
            )}
          </div>
        </form>
      </ModalShell>

      {/* Send Back / Reject Money In/Out Modal */}
      <ModalShell
        open={Boolean(rejectCashTx)}
        onClose={() => setRejectCashTx(null)}
        title={
          rejectCashTx?.decision === 'SENT_BACK'
            ? `Send Back Money Entry — ${rejectCashTx.tx.txCode}`
            : `Reject Money Entry — ${rejectCashTx?.tx.txCode ?? ''}`
        }
        subtitle="Write a clear plain reason so the sender knows what to fix."
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!rejectCashTx) return;
            if (rejectCashReason.trim().length < 3) {
              setRejectCashErr('Please write at least 3 letters explaining what to fix.');
              return;
            }
            setCashBusyId(rejectCashTx.tx.id);
            setRejectCashErr(null);
            try {
              const res = await decideCashTransaction(
                rejectCashTx.tx.id,
                rejectCashTx.decision,
                rejectCashReason.trim()
              );
              if (!res.ok) {
                setRejectCashErr(res.message);
                return;
              }
              setRejectCashTx(null);
            } finally {
              setCashBusyId(null);
            }
          }}
          className="space-y-4"
        >
          {rejectCashErr && (
            <div className="p-3 rounded-xl border text-xs" style={{ backgroundColor: 'var(--vb-danger-soft)', borderColor: 'var(--vb-danger)', color: 'var(--vb-danger)' }}>
              {rejectCashErr}
            </div>
          )}
          <textarea
            rows={3}
            required
            value={rejectCashReason}
            onChange={(e) => setRejectCashReason(e.target.value)}
            placeholder="Write in plain words what is wrong and how to fix it..."
            className="w-full vb-input text-sm"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setRejectCashTx(null)} className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer">
              Cancel
            </button>
            <button
              type="submit"
              disabled={cashBusyId === rejectCashTx?.tx.id}
              className="px-5 py-2 text-xs rounded-full font-semibold cursor-pointer"
              style={{
                backgroundColor:
                  rejectCashTx?.decision === 'SENT_BACK' ? 'var(--vb-warning)' : 'var(--vb-danger)',
                color: '#fff',
              }}
            >
              {rejectCashTx?.decision === 'SENT_BACK' ? 'Send back to fix' : 'Confirm Reject'}
            </button>
          </div>
        </form>
      </ModalShell>

      {/* Add Butchery Daily Sale Modal */}
      <ModalShell
        open={saleModalOpen}
        onClose={() => setSaleModalOpen(false)}
        title="Record Butchery Daily Sales Sheet"
        subtitle="Logs daily Cash, M-Pesa, Bank & Credit sales per butchery branch into Daily/Monthly Sales & P&L."
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (saleBusy) return;
            setSaleErr(null);
            const total = saleCashKes + saleMpesaKes + saleBankKes + saleCreditKes;
            if (total <= 0) {
              setSaleErr('Total sales must be greater than KSh 0.');
              return;
            }
            setSaleBusy(true);
            try {
              const res = await recordButcheryDailySale({
                branchId: saleBranchId || activeButcheries[0]?.id || '',
                saleDate,
                cashKes: saleCashKes,
                mpesaKes: saleMpesaKes,
                bankKes: saleBankKes,
                creditKes: saleCreditKes,
                estimatedCogsKes: saleCogsKes,
                totalKgSold: saleKgSold,
                receiptsCount: saleReceipts,
                cashAccountId: saleCashAccId || undefined,
                notes: saleNotes.trim() || undefined,
                postImmediately: canPostDirectFinance,
              });
              if (!res.ok) {
                setSaleErr(res.message);
                return;
              }
              setSaleModalOpen(false);
            } finally {
              setSaleBusy(false);
            }
          }}
          className="space-y-4"
        >
          {saleErr && (
            <div className="p-3 rounded-xl border text-xs" style={{ backgroundColor: 'var(--vb-danger-soft)', borderColor: 'var(--vb-danger)', color: 'var(--vb-danger)' }}>
              {saleErr}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Butchery Branch</label>
              <select
                value={saleBranchId || activeButcheries[0]?.id || ''}
                onChange={(e) => setSaleBranchId(e.target.value)}
                className="w-full vb-input text-sm"
              >
                {activeButcheries.map((b) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Sale Date</label>
              <input
                type="date"
                required
                value={saleDate}
                onChange={(e) => setSaleDate(e.target.value)}
                className="w-full vb-input text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Cash Sales (KSh)</label>
              <input type="number" min={0} value={saleCashKes} onChange={(e) => setSaleCashKes(Number(e.target.value))} className="w-full vb-input text-sm tabular-nums" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">M-Pesa Sales (KSh)</label>
              <input type="number" min={0} value={saleMpesaKes} onChange={(e) => setSaleMpesaKes(Number(e.target.value))} className="w-full vb-input text-sm tabular-nums" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Bank / PDQ Card Sales (KSh)</label>
              <input type="number" min={0} value={saleBankKes} onChange={(e) => setSaleBankKes(Number(e.target.value))} className="w-full vb-input text-sm tabular-nums" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Credit Sales (KSh)</label>
              <input type="number" min={0} value={saleCreditKes} onChange={(e) => setSaleCreditKes(Number(e.target.value))} className="w-full vb-input text-sm tabular-nums" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Est. Meat Cost / COGS (KSh)</label>
              <input type="number" min={0} value={saleCogsKes} onChange={(e) => setSaleCogsKes(Number(e.target.value))} className="w-full vb-input text-sm tabular-nums" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Kg Sold / Receipts</label>
              <div className="grid grid-cols-2 gap-2">
                <input type="number" min={0} placeholder="Kg" value={saleKgSold} onChange={(e) => setSaleKgSold(Number(e.target.value))} className="vb-input text-sm tabular-nums" />
                <input type="number" min={0} placeholder="Count" value={saleReceipts} onChange={(e) => setSaleReceipts(Number(e.target.value))} className="vb-input text-sm tabular-nums" />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Deposit Collections Into Account (Optional)</label>
              <select value={saleCashAccId} onChange={(e) => setSaleCashAccId(e.target.value)} className="w-full vb-input text-sm">
                <option value="">— Track Sales Only —</option>
                {cashAccounts.map((a) => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Shift / Counter Notes</label>
              <input type="text" value={saleNotes} onChange={(e) => setSaleNotes(e.target.value)} placeholder="e.g. Evening Till Z-report" className="w-full vb-input text-sm" />
            </div>
          </div>

          <div className="flex justify-between items-center pt-1">
            <span className="text-xs font-semibold">
              Daily Total: <strong style={{ color: 'var(--vb-gold)' }}>{formatKes(saleCashKes + saleMpesaKes + saleBankKes + saleCreditKes)}</strong>
            </span>
            <div className="flex gap-2">
              <button type="button" onClick={() => setSaleModalOpen(false)} className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer">
                Cancel
              </button>
              <button type="submit" disabled={saleBusy} className="px-5 py-2 text-xs vb-btn-primary cursor-pointer disabled:opacity-50">
                {saleBusy ? 'Saving...' : canPostDirectFinance ? 'Post Daily Sales' : 'Submit to Finance'}
              </button>
            </div>
          </div>
        </form>
      </ModalShell>

      {/* Send Back / Reject Butchery Daily Sale Modal */}
      <ModalShell
        open={Boolean(rejectSaleTarget)}
        onClose={() => setRejectSaleTarget(null)}
        title={
          rejectSaleTarget?.decision === 'SENT_BACK'
            ? `Send Back Daily Sale — ${rejectSaleTarget.sale.saleCode}`
            : `Reject Daily Sale — ${rejectSaleTarget?.sale.saleCode ?? ''}`
        }
        subtitle="Write a clear plain reason so the Cashier knows what to fix."
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!rejectSaleTarget) return;
            if (rejectSaleReason.trim().length < 3) {
              setRejectSaleErr('Please write at least 3 letters explaining what to fix.');
              return;
            }
            setSaleBusyId(rejectSaleTarget.sale.id);
            setRejectSaleErr(null);
            try {
              const res = await decideButcheryDailySale(
                rejectSaleTarget.sale.id,
                rejectSaleTarget.decision,
                rejectSaleReason.trim()
              );
              if (!res.ok) {
                setRejectSaleErr(res.message);
                return;
              }
              setRejectSaleTarget(null);
            } finally {
              setSaleBusyId(null);
            }
          }}
          className="space-y-4"
        >
          {rejectSaleErr && (
            <div className="p-3 rounded-xl border text-xs" style={{ backgroundColor: 'var(--vb-danger-soft)', borderColor: 'var(--vb-danger)', color: 'var(--vb-danger)' }}>
              {rejectSaleErr}
            </div>
          )}
          <textarea
            rows={3}
            required
            value={rejectSaleReason}
            onChange={(e) => setRejectSaleReason(e.target.value)}
            placeholder="Write in plain words what is wrong and how to fix it..."
            className="w-full vb-input text-sm"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setRejectSaleTarget(null)} className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer">
              Cancel
            </button>
            <button
              type="submit"
              disabled={saleBusyId === rejectSaleTarget?.sale.id}
              className="px-5 py-2 text-xs rounded-full font-semibold cursor-pointer"
              style={{
                backgroundColor:
                  rejectSaleTarget?.decision === 'SENT_BACK' ? 'var(--vb-warning)' : 'var(--vb-danger)',
                color: '#fff',
              }}
            >
              {rejectSaleTarget?.decision === 'SENT_BACK' ? 'Send back to Cashier' : 'Confirm Reject'}
            </button>
          </div>
        </form>
      </ModalShell>
    </div>
  );
}
