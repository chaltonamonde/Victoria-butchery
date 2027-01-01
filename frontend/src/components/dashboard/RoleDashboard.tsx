import { motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  Building2,
  Check,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Compass,
  CreditCard,
  DollarSign,
  Factory,
  FileText,
  Lock,
  Minus,
  Package,
  Plus,
  Scale,
  ShieldAlert,
  ShoppingBag,
  Snowflake,
  TrendingUp,
  Truck,
  Wallet,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useVictoriaStore } from '../../store/storeContext';
import {
  computeAvailableCashForLpo,
  getInvoicesReadyToPay,
  getInvoicesWaitingFinanceApproval,
  getLposReadyForStoreGrn,
  getLposWaitingDirectorApproval,
  getLposWaitingFinanceApproval,
  getLposWaitingFinanceRelease,
  getLposWaitingManagerApproval,
  getRequisitionsApprovedForLpo,
  getRequisitionsWaitingProcurement,
  resolveRequisitionStatus,
} from '../../lib/purchasingWorkflow';
import type { ModuleId } from '../../types/domain';
import {
  daysUntil,
  formatKes,
  formatKg,
  formatNairobiTime,
  ORDER_STATUS_META,
  TIER_LABELS,
} from '../../utils/formatters';
import { AnimatedNumber } from '../ui/AnimatedNumber';
import {
  MiniBarChart,
  MiniDotLineChart,
  MiniRangeChart,
  StatusPill,
} from '../ui/MotionPrimitives';
import { MyWorkTodayPanel } from '../guided/MyWorkTodayPanel';
import { formatWaitDuration } from '../guided/workTodayBuilder';
import { SupplyChainPulse } from './SupplyChainPulse';

function getCityShortCode(cityOrBranch?: string): string {
  const s = (cityOrBranch ?? '').toLowerCase();
  if (s.includes('nairobi')) return 'NBO';
  if (s.includes('kisumu')) return 'KSM';
  if (s.includes('eldoret')) return 'ELD';
  if (s.includes('mombasa')) return 'MBA';
  return 'NKR';
}

function getOrderCompletionPct(status: string): number {
  switch (status) {
    case 'pending_credit_override':
      return 15;
    case 'approved':
      return 35;
    case 'packing':
      return 60;
    case 'dispatched':
      return 82;
    case 'delivered':
      return 100;
    default:
      return 0;
  }
}

export function RoleDashboard() {
  const {
    role,
    roleMeta,
    branches,
    coldRooms,
    products,
    stockBatches,
    customers,
    orders,
    invoices,
    deliveries,
    processingRuns,
    suppliers,
    purchaseOrders,
    grns,
    approvals,
    auditLog,
    stockRequisitions,
    storeMovements,
    wastageAdjustments,
    cashSummary,
    supplierInvoices,
    cashTransactions,
    butcheryDailySales,
    payments,
    pnlSummary,
    pendingDirectorApprovalCount,
    teamHandoversToday,
    guidedFocus,
    clearGuidedFocus,
    resolveApproval,
    releasePurchaseOrder,
    setActiveModule,
    openGuidedTask,
    openDocument,
    getCustomer,
    getBranch,
    getProduct,
    getSupplier,
  } = useVictoriaStore();

  const [selectedOrderId, setSelectedOrderId] = useState<string>('');
  const [mapZoom, setMapZoom] = useState<1 | 1.15>(1);
  const [inboxBusyId, setInboxBusyId] = useState<string | null>(null);
  const [rejectConfirmId, setRejectConfirmId] = useState<string | null>(null);

  useEffect(() => {
    if (!guidedFocus) return;
    const section = guidedFocus.section;
    if (section !== 'approvals_inbox' && section !== 'team_handovers') return;
    const timer = window.setTimeout(() => {
      if (section === 'approvals_inbox') {
        document.getElementById('dashboard-approvals')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else if (section === 'team_handovers') {
        document.getElementById('dashboard-team-handovers')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      clearGuidedFocus();
    }, 80);
    return () => window.clearTimeout(timer);
  }, [clearGuidedFocus, guidedFocus]);

  const totalColdKg = stockBatches.reduce((s, b) => s + b.remainingKg, 0);
  const totalReservedKg = stockBatches.reduce((s, b) => s + b.reservedKg, 0);
  const totalStockValueKes = stockBatches.reduce(
    (s, b) => s + b.remainingKg * b.unitCostPerKg,
    0
  );
  const totalOrderBookKes = orders
    .filter((o) => o.status !== 'cancelled')
    .reduce((s, o) => s + o.totalKes, 0);
  const totalReceivablesKes = customers.reduce((s, c) => s + c.currentBalance, 0);
  const totalPayablesKes = suppliers.reduce((s, sp) => s + sp.payableBalanceKes, 0);
  const totalProductionOutKg = processingRuns.reduce(
    (s, r) => s + r.outputs.reduce((x, o) => x + o.outputWeightKg, 0),
    0
  );

  // Live branch P&L breakdown & gross profit (strictly visible only to Finance & Admin)
  const { branchPnl, companyGrossProfitKes, companyGrossMarginPct } = useMemo(() => {
    if (pnlSummary) {
      const sorted = [...pnlSummary.branchBreakdown].sort((a, b) => b.revKes - a.revKes);
      const rev = pnlSummary.totalRevenueKes;
      const gp = pnlSummary.grossProfitKes;
      const pct = rev > 0 ? Number(((gp / rev) * 100).toFixed(1)) : 0;
      return {
        branchPnl: sorted,
        companyGrossProfitKes: gp,
        companyGrossMarginPct: pct,
      };
    }

    const activeOrders = orders.filter((o) => o.status !== 'cancelled');
    let totalRev = 0;
    let totalCogs = 0;
    const perBranch = branches.map((b) => {
      const brOrders = activeOrders.filter((o) => o.branchId === b.id);
      const revKes = brOrders.reduce((s, o) => s + o.subtotalKes, 0);
      const cogsKes = brOrders.reduce(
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
      totalRev += revKes;
      totalCogs += cogsKes;
      const marginPct = revKes > 0 ? Number((((revKes - cogsKes) / revKes) * 100).toFixed(1)) : 0;
      return { id: b.id, name: b.name, revKes: Math.round(revKes), marginPct };
    });

    const wastageLoss = wastageAdjustments
      .filter((w) => w.status === 'applied')
      .reduce((sum, w) => {
        const batch = stockBatches.find((b) => b.id === w.batchId);
        const unitCost = batch?.unitCostPerKg ?? getProduct(w.productId)?.standardCostPerKg ?? 0;
        return sum + Math.round(w.quantityKg * unitCost);
      }, 0);

    const gp = Math.round(totalRev - totalCogs - wastageLoss);
    const pct = totalRev > 0 ? Number(((gp / totalRev) * 100).toFixed(1)) : 0;
    return {
      branchPnl: perBranch.sort((a, b) => b.revKes - a.revKes),
      companyGrossProfitKes: gp,
      companyGrossMarginPct: pct,
    };
  }, [branches, getProduct, orders, pnlSummary, stockBatches, wastageAdjustments]);

  const expiringBatches = stockBatches.filter(
    (b) => daysUntil(b.expiryDate) <= 4 && b.remainingKg > 0
  );
  const lowStockProducts = products.filter((p) => {
    const kg = stockBatches
      .filter((b) => b.productId === p.id)
      .reduce((s, b) => s + (b.remainingKg - b.reservedKg), 0);
    return kg < p.reorderLevelKg;
  });

  // Single-source-of-truth Role-Specific Approval Inbox (OPT-3)
  const pendingApprovals = approvals.filter(
    (a) => a.status === 'pending' && a.type !== 'po_over_250k'
  );
  const myPendingApprovals = pendingApprovals.filter(
    (a) => role === 'admin' || a.requiredRole === role
  );
  const myLposForApproval =
    role === 'finance'
      ? getLposWaitingFinanceApproval(purchaseOrders)
      : role === 'ops'
        ? getLposWaitingManagerApproval(purchaseOrders)
        : role === 'admin'
          ? getLposWaitingDirectorApproval(purchaseOrders)
          : [];
  const myLposForRelease =
    role === 'finance' ? getLposWaitingFinanceRelease(purchaseOrders) : [];
  const nonGrnInvoices = useMemo(() => {
    const grnPoIds = new Set(grns.map((g) => g.poId));
    return supplierInvoices.filter((inv) => !grnPoIds.has(inv.poId));
  }, [grns, supplierInvoices]);
  const pendingSupplierInvoices = getInvoicesWaitingFinanceApproval(nonGrnInvoices);
  const readyToPayInvoices = getInvoicesReadyToPay(nonGrnInvoices);
  const myTotalInboxCount =
    myLposForApproval.length +
    myLposForRelease.length +
    myPendingApprovals.length +
    (role === 'finance' ? pendingSupplierInvoices.length + readyToPayInvoices.length : 0);

  // Real data series for KPI mini charts
  const coldRoomFillSeries = useMemo(() => {
    const list = coldRooms.slice(0, 5).map((cr) => {
      const kg = stockBatches
        .filter((b) => b.coldRoomId === cr.id)
        .reduce((s, b) => s + b.remainingKg, 0);
      return cr.capacityKg > 0 ? Math.max(15, Math.round((kg / cr.capacityKg) * 100)) : 20;
    });
    return {
      values: list.length > 0 ? list : [40, 62, 55, 78, 86],
      labels: coldRooms.slice(0, 5).map((c) => c.name.slice(0, 2).toUpperCase()),
    };
  }, [coldRooms, stockBatches]);

  const orderTotalsSeries = useMemo(() => {
    const vals = orders
      .slice(0, 6)
      .map((o) => Math.max(1, Math.round(o.totalKes / 1000)))
      .reverse();
    return vals.length >= 2 ? vals : [85, 110, 96, 145, 132, 168];
  }, [orders]);

  // Featured order for Bento cards
  const featuredOrder = orders.find((o) => o.id === selectedOrderId) ?? orders[0];
  const featuredCustomer = featuredOrder ? getCustomer(featuredOrder.customerId) : undefined;
  const featuredBranch = featuredOrder ? getBranch(featuredOrder.branchId) : undefined;
  const featuredDispatch = featuredOrder
    ? deliveries.find((d) => d.orderId === featuredOrder.id)
    : deliveries[0];
  const featuredOrderWeightKg =
    featuredOrder?.items.reduce((s, i) => s + i.weightKg, 0) ?? 0;
  const featuredOrderCompletion = featuredOrder
    ? getOrderCompletionPct(featuredOrder.status)
    : 0;

  // Corridor hubs derived cleanly from real branches + deliveries
  const corridorCities = ['Eldoret', 'Kisumu', 'Nakuru', 'Nairobi', 'Mombasa'];
  const activeDispatchCities = new Set(
    deliveries
      .filter((d) => d.status === 'in_transit' || d.status === 'staged')
      .map((d) => d.destinationCity)
  );
  if (featuredCustomer?.city) {
    activeDispatchCities.add(featuredCustomer.city);
  }

  // Role-specific KPI cards (strictly enforces role visibility)
  const kpiCards = (() => {
    if (role === 'finance' || role === 'admin') {
      return [
        {
          label: role === 'admin' ? 'Company Gross Profit (MTD)' : 'Net Gross Margin (MTD)',
          value: companyGrossProfitKes,
          format: (v: number) => formatKes(v),
          sub: `${companyGrossMarginPct}% avg across Nakuru & ${Math.max(1, branches.length - 1)} hubs`,
          icon: TrendingUp,
          chart: 'bar' as const,
        },
        {
          label: 'Customer Receivables',
          value: totalReceivablesKes,
          format: (v: number) => formatKes(v),
          sub: `${customers.filter((c) => c.overdueDays > 30 && c.currentBalance > 0).length} account >30d locked`,
          icon: Wallet,
          chart: 'dot' as const,
        },
        {
          label: 'Supplier Payables',
          value: totalPayablesKes,
          format: (v: number) => formatKes(v),
          sub: `${suppliers.length} Rift Valley partner(s)`,
          icon: DollarSign,
          chart: 'range' as const,
        },
        {
          label: 'Store Stock Value',
          value: totalStockValueKes,
          format: (v: number) => formatKes(v),
          sub: `${formatKg(totalColdKg, 0)} on hand`,
          icon: Snowflake,
          chart: 'bar' as const,
        },
      ];
    }

    if (role === 'ops') {
      return [
        {
          label: 'Nakuru & Branch Stock',
          value: totalColdKg,
          format: (v: number) => formatKg(v, 0),
          sub: `${formatKg(totalReservedKg, 0)} reserved for orders`,
          icon: Snowflake,
          chart: 'bar' as const,
        },
        {
          label: 'Production Output',
          value: totalProductionOutKg,
          format: (v: number) => formatKg(v, 0),
          sub: `${processingRuns.length} production log(s)`,
          icon: Factory,
          chart: 'range' as const,
        },
        {
          label: 'Active Orders Queue',
          value: orders.filter((o) => o.status !== 'delivered' && o.status !== 'cancelled').length,
          format: (v: number) => `${Math.round(v)} Orders`,
          sub: `${orders.filter((o) => o.status === 'pending_credit_override').length} held on credit`,
          icon: ShoppingBag,
          chart: 'dot' as const,
        },
        {
          label: 'Batches Expiring Soon (<=4d)',
          value: expiringBatches.length,
          format: (v: number) => `${Math.round(v)} Batches`,
          sub: 'Oldest batches ship first',
          icon: AlertTriangle,
          chart: 'range' as const,
        },
      ];
    }

    if (role === 'store') {
      const storeBatches = stockBatches.filter((b) => b.locationStage !== 'PRODUCTION');
      const freeStoreKg = storeBatches.reduce(
        (s, b) => s + Math.max(0, b.remainingKg - b.reservedKg),
        0
      );
      const pendingLpoCount = getLposReadyForStoreGrn(purchaseOrders).length;
      const pendingReturnsCount = storeMovements.filter(
        (m) => m.movementType === 'PRODUCTION_TO_STORE' && m.status === 'pending'
      ).length;
      const activeReqs = stockRequisitions.filter((r) => {
        const wf = resolveRequisitionStatus(r);
        return wf === 'PENDING_PROCUREMENT' || wf === 'SENT_BACK_TO_STORE' || wf === 'DRAFT';
      }).length;
      return [
        {
          label: 'Store Free Stock',
          value: freeStoreKg,
          format: (v: number) => formatKg(v, 0),
          sub: `${storeBatches.length} active batch(es) in Store`,
          icon: Snowflake,
          chart: 'bar' as const,
        },
        {
          label: 'Supplier LPOs to Receive',
          value: pendingLpoCount,
          format: (v: number) => `${Math.round(v)} LPO(s)`,
          sub: 'Verify weight & quality on arrival',
          icon: Truck,
          chart: 'range' as const,
        },
        {
          label: 'Production Returns',
          value: pendingReturnsCount,
          format: (v: number) => `${Math.round(v)} Waiting`,
          sub: 'Pending Store check-in',
          icon: Package,
          chart: 'dot' as const,
        },
        {
          label: 'Requisitions Active',
          value: activeReqs,
          format: (v: number) => `${Math.round(v)} Open`,
          sub: 'Draft / Pending Procurement / Returned',
          icon: FileText,
          chart: 'bar' as const,
        },
      ];
    }

    if (role === 'production') {
      const prodBatches = stockBatches.filter(
        (b) => b.locationStage === 'PRODUCTION' && b.remainingKg - b.reservedKg > 0
      );
      const pendingSupplies = storeMovements.filter(
        (m) => m.movementType === 'STORE_TO_PRODUCTION' && m.status === 'pending'
      ).length;
      return [
        {
          label: 'Incoming Store Supplies',
          value: pendingSupplies,
          format: (v: number) => `${Math.round(v)} Pending`,
          sub: 'Confirm weight receipt from Store',
          icon: Truck,
          chart: 'range' as const,
        },
        {
          label: 'Floor Stock Available',
          value: prodBatches.reduce((s, b) => s + Math.max(0, b.remainingKg - b.reservedKg), 0),
          format: (v: number) => formatKg(v, 0),
          sub: `${prodBatches.length} batch(es) on Production floor`,
          icon: Scale,
          chart: 'bar' as const,
        },
        {
          label: 'Production Output',
          value: totalProductionOutKg,
          format: (v: number) => formatKg(v, 0),
          sub: `${processingRuns.length} usage & output log(s)`,
          icon: Factory,
          chart: 'dot' as const,
        },
        {
          label: 'Dispatched From Floor',
          value: storeMovements.filter(
            (m) =>
              m.movementType === 'PRODUCTION_TO_BUTCHERY' ||
              m.movementType === 'PRODUCTION_TO_ORDER' ||
              m.movementType === 'PRODUCTION_TO_STORE'
          ).length,
          format: (v: number) => `${Math.round(v)} Transfers`,
          sub: 'Sent to Butcheries, Orders & Store',
          icon: BadgeCheck,
          chart: 'bar' as const,
        },
      ];
    }

    if (role === 'procurement') {
      const approvedReqsCount = getRequisitionsApprovedForLpo(stockRequisitions).length;
      const pendingReqsCount = getRequisitionsWaitingProcurement(stockRequisitions).length;
      const pendingLpoCount =
        getLposWaitingFinanceApproval(purchaseOrders).length +
        getLposWaitingManagerApproval(purchaseOrders).length +
        getLposWaitingDirectorApproval(purchaseOrders).length +
        getLposWaitingFinanceRelease(purchaseOrders).length;
      return [
        {
          label: 'Available Cash Headroom',
          value: cashSummary?.availableForLpoKes ?? 0,
          format: (v: number) => formatKes(v),
          sub: cashSummary
            ? `${formatKes(cashSummary.totalCashKes)} cash − ${formatKes(cashSummary.committedPendingKes)} committed`
            : `${suppliers.length} suppliers configured`,
          icon: Wallet,
          chart: 'bar' as const,
        },
        {
          label: 'Open Supplier LPOs',
          value: purchaseOrders
            .filter(
              (p) =>
                p.status !== 'received' &&
                p.status !== 'rejected' &&
                p.docStatus !== 'rejected'
            )
            .reduce((s, p) => s + p.totalKes, 0),
          format: (v: number) => formatKes(v),
          sub: `${pendingLpoCount} awaiting Finance approval`,
          icon: Package,
          chart: 'bar' as const,
        },
        {
          label: 'Store Requisitions',
          value: approvedReqsCount + pendingReqsCount,
          format: (v: number) => `${Math.round(v)} Active`,
          sub: `${approvedReqsCount} approved (ready for LPO) · ${pendingReqsCount} pending`,
          icon: FileText,
          chart: 'dot' as const,
        },
        {
          label: 'Supplier Invoices',
          value: pendingSupplierInvoices.length,
          format: (v: number) => `${Math.round(v)} Pending Pay`,
          sub: `${supplierInvoices.filter((i) => i.status === 'approved').length} approved · ${lowStockProducts.length} cuts low`,
          icon: AlertTriangle,
          chart: 'range' as const,
        },
      ];
    }

    if (role === 'cashier') {
      const cashierSalesTotal = butcheryDailySales
        .filter((s) => s.status === 'completed' || s.status === 'pending')
        .reduce((sum, s) => sum + s.totalSalesKes, 0);
      const pendingCashSubs = cashTransactions.filter(
        (c) => c.status === 'pending' || c.status === 'rejected'
      ).length;
      const receiptTotal = payments.reduce((sum, p) => sum + p.amountKes, 0);
      return [
        {
          label: 'Butchery Daily Sales',
          value: cashierSalesTotal,
          format: (v: number) => formatKes(v),
          sub: `${butcheryDailySales.length} daily shift sheet(s)`,
          icon: ShoppingBag,
          chart: 'bar' as const,
        },
        {
          label: 'Counter & Paybill Collections',
          value: receiptTotal,
          format: (v: number) => formatKes(v),
          sub: `${payments.length} receipt(s) recorded`,
          icon: CreditCard,
          chart: 'dot' as const,
        },
        {
          label: 'Money In / Out Queue',
          value: pendingCashSubs,
          format: (v: number) => `${Math.round(v)} Submitted`,
          sub: 'Pending Finance verification or returned',
          icon: Wallet,
          chart: 'range' as const,
        },
        {
          label: 'Overdue Locked Accounts',
          value: customers.filter((c) => c.overdueDays > 30 && c.currentBalance > 0).length,
          format: (v: number) => `${Math.round(v)} Locked`,
          sub: '>30d overdue — M-Pesa/Cash only',
          icon: Lock,
          chart: 'range' as const,
        },
      ];
    }

    return [
      {
        label: 'Orders Ready / Staging',
        value: orders.filter((o) => o.status === 'approved' || o.status === 'packing').length,
        format: (v: number) => `${Math.round(v)} Orders`,
        sub: 'Check balance before release',
        icon: ShoppingBag,
        chart: 'bar' as const,
      },
      {
        label: 'Overdue Locked Accounts',
        value: customers.filter((c) => c.overdueDays > 30 && c.currentBalance > 0).length,
        format: (v: number) => `${Math.round(v)} Locked`,
        sub: '>30d overdue — M-Pesa/Cash only',
        icon: Lock,
        chart: 'range' as const,
      },
      {
        label: 'Active Order Book Today',
        value: totalOrderBookKes,
        format: (v: number) => formatKes(v),
        sub: 'Includes 16% VAT on packs',
        icon: CreditCard,
        chart: 'dot' as const,
      },
      {
        label: 'Branches Connected',
        value: branches.length,
        format: (v: number) => `${Math.round(v)} Hubs`,
        sub: 'Nakuru, Nairobi, Kisumu, Eldoret, Mombasa',
        icon: BadgeCheck,
        chart: 'bar' as const,
      },
    ];
  })();

  const orderSteps = [
    {
      key: 'approved',
      label: 'Approved',
      meta: featuredOrder?.paymentMode.toUpperCase() ?? 'CREDIT',
      done: Boolean(
        featuredOrder &&
        ['approved', 'packing', 'dispatched', 'delivered'].includes(featuredOrder.status)
      ),
      current: featuredOrder?.status === 'approved' || featuredOrder?.status === 'pending_credit_override',
    },
    {
      key: 'packing',
      label: 'Ready',
      meta: formatKg(featuredOrderWeightKg),
      done: Boolean(
        featuredOrder && ['packing', 'dispatched', 'delivered'].includes(featuredOrder.status)
      ),
      current: featuredOrder?.status === 'packing',
    },
    {
      key: 'dispatched',
      label: 'Dispatch',
      meta: featuredDispatch?.vehicleReg.split(' ')[0] ?? 'Reefer',
      done: Boolean(featuredOrder && ['dispatched', 'delivered'].includes(featuredOrder.status)),
      current: featuredOrder?.status === 'dispatched',
    },
    {
      key: 'delivered',
      label: 'Receiving',
      meta: featuredOrder?.deliveryDate ?? 'Today',
      done: featuredOrder?.status === 'delivered',
      current: featuredOrder?.status === 'delivered',
    },
  ];

  const quickTasks: Array<{
    step: string;
    title: string;
    hint: string;
    target: ModuleId | 'approvals';
    icon: typeof Compass;
    badge?: string;
  }> = (() => {
    if (role === 'cashier') {
      const returnedItems =
        cashTransactions.filter((c) => c.status === 'rejected').length +
        butcheryDailySales.filter((s) => s.status === 'rejected').length;
      return [
        {
          step: 'Step 1',
          title: 'Record Butchery Sales',
          hint: 'Take POS quick sales & submit daily butchery sales sheets',
          target: 'payments',
          icon: ShoppingBag,
        },
        {
          step: 'Step 2',
          title: 'Record Money In & Out',
          hint: 'Log cash/till inflows or payouts & submit to Finance & Accounts',
          target: 'payments',
          icon: Wallet,
          badge: returnedItems > 0 ? `${returnedItems} returned` : undefined,
        },
        {
          step: 'Step 3',
          title: 'Check Balance & Collect Receipts',
          hint: 'Verify customer arrears before dispatch & record payments',
          target: 'payments',
          icon: CreditCard,
        },
        {
          step: 'Step 4',
          title: 'View Customer Orders & Debts',
          hint: 'See >30d locks and packed orders waiting for release',
          target: 'orders',
          icon: FileText,
        },
      ];
    }
    if (role === 'store') {
      const pendingLpo = purchaseOrders.filter(
        (po) => po.status === 'approved' || po.status === 'partially_received'
      ).length;
      const pendingRet = storeMovements.filter(
        (m) => m.movementType === 'PRODUCTION_TO_STORE' && m.status === 'pending'
      ).length;
      return [
        {
          step: 'Step 1',
          title: 'Receive Supplier LPO Stock',
          hint: 'Verify delivered weight & quality grade against LPO',
          target: 'stock',
          icon: Truck,
          badge: pendingLpo > 0 ? `${pendingLpo} open` : undefined,
        },
        {
          step: 'Step 2',
          title: 'Issue Supplies to Production',
          hint: 'Allocate stock batches from Store inventory',
          target: 'stock',
          icon: Package,
        },
        {
          step: 'Step 3',
          title: 'Receive Production Returns',
          hint: 'Check in products returned from Production to Store',
          target: 'stock',
          icon: Snowflake,
          badge: pendingRet > 0 ? `${pendingRet} waiting` : undefined,
        },
        {
          step: 'Step 4',
          title: 'Print Stock Sheet & Requisitions',
          hint: 'Submit replenishment requests straight to Procurement',
          target: 'stock',
          icon: FileText,
        },
      ];
    }
    if (role === 'production') {
      const pendingIn = storeMovements.filter(
        (m) => m.movementType === 'STORE_TO_PRODUCTION' && m.status === 'pending'
      ).length;
      return [
        {
          step: 'Step 1',
          title: 'Confirm Supplies From Store',
          hint: 'Accept arriving Store batches or return with reason',
          target: 'processing',
          icon: Truck,
          badge: pendingIn > 0 ? `${pendingIn} waiting` : undefined,
        },
        {
          step: 'Step 2',
          title: 'Record Used & Produced',
          hint: 'Log Store supplies used and products produced',
          target: 'processing',
          icon: Factory,
        },
        {
          step: 'Step 3',
          title: 'Send to Butcheries / Orders',
          hint: 'Dispatch finished products directly or return to Store',
          target: 'processing',
          icon: ShoppingBag,
        },
        {
          step: 'Step 4',
          title: 'Review Production Log',
          hint: 'Track supplies used, outputs & branch transfers',
          target: 'processing',
          icon: Scale,
        },
      ];
    }
    if (role === 'procurement') {
      const pendingOrApprovedReqs = stockRequisitions.filter(
        (r) => r.status === 'pending' || r.status === 'approved'
      ).length;
      const readyToPrintLpos = purchaseOrders.filter(
        (p) =>
          (p.docStatus === 'approved' || p.status === 'approved') && !p.sentToSupplierAt
      ).length;
      return [
        {
          step: 'Step 1',
          title: 'Review Store Requisitions',
          hint: 'Approve Store stock requests & check account cash headroom',
          target: 'purchases',
          icon: FileText,
          badge: pendingOrApprovedReqs > 0 ? `${pendingOrApprovedReqs} req` : undefined,
        },
        {
          step: 'Step 2',
          title: 'Create & Submit LPO',
          hint: 'Raise LPO within available cash & route to Finance',
          target: 'purchases',
          icon: Package,
        },
        {
          step: 'Step 3',
          title: 'Print & Send Approved LPO',
          hint: 'Print signed LPO and dispatch to supplier (notifies Store)',
          target: 'purchases',
          icon: Truck,
          badge: readyToPrintLpos > 0 ? `${readyToPrintLpos} ready` : undefined,
        },
        {
          step: 'Step 4',
          title: 'Upload Supplier Invoice',
          hint: 'Submit supplier invoice to Finance for payment approval',
          target: 'purchases',
          icon: Wallet,
          badge:
            pendingSupplierInvoices.length > 0
              ? `${pendingSupplierInvoices.length} inv`
              : undefined,
        },
      ];
    }
    if (role === 'ops') {
      return [
        {
          step: 'Step 1',
          title: 'Weigh & Send Orders',
          hint: 'Enter scale kg, print invoices, mark ready',
          target: 'orders',
          icon: Scale,
        },
        {
          step: 'Step 2',
          title: 'Send Delivery Trucks',
          hint: 'Assign driver & mark left plant or delivered',
          target: 'deliveries',
          icon: Truck,
        },
        {
          step: 'Step 3',
          title: 'Check Store & Stock',
          hint: 'Verify batches, expiring stock & requisitions',
          target: 'stock',
          icon: Snowflake,
        },
        {
          step: 'Step 4',
          title: 'Production Floor',
          hint: 'Confirm supplies, usage & outward dispatches',
          target: 'processing',
          icon: Factory,
        },
      ];
    }
    if (role === 'finance') {
      return [
        {
          step: 'Step 1',
          title: 'Approve LPOs, Payments & Cash',
          hint: 'Decide LPOs, supplier invoices & Money In/Out submissions',
          target: 'purchases',
          icon: ShieldAlert,
          badge: myTotalInboxCount > 0 ? `${myTotalInboxCount} waiting` : undefined,
        },
        {
          step: 'Step 2',
          title: 'Client Statements & Debts',
          hint: 'Track unpaid balances & share WhatsApp / PDF reminders',
          target: 'customers',
          icon: Building2,
        },
        {
          step: 'Step 3',
          title: 'Cashier & Butchery POS',
          hint: 'Record sales, receipts, STK Push & match Paybill slips',
          target: 'payments',
          icon: Wallet,
        },
        {
          step: 'Step 4',
          title: 'Cash Flow, Sales & P&L',
          hint: 'Company cash flow, daily/monthly sales & profit statements',
          target: 'reports',
          icon: FileText,
        },
      ];
    }
    if (role === 'client') {
      const ownCustomer = customers[0];
      const unpaidInvs = invoices.filter(
        (i) => i.status === 'ISSUED' || i.status === 'PARTIALLY_PAID'
      );
      return [
        {
          step: 'Step 1',
          title: 'Place Order / Add to Open Order',
          hint: 'Start a new wholesale order or add cuts to an existing open order',
          target: 'orders',
          icon: ShoppingBag,
          badge: `${orders.length} order(s)`,
        },
        {
          step: 'Step 2',
          title: 'Track Invoices & Due Dates',
          hint: ownCustomer
            ? `Terms: Net ${ownCustomer.paymentTermsDays ?? 30}d · Open: ${unpaidInvs.length} invoice(s)`
            : 'View issued tax invoices and payment schedule',
          target: 'orders',
          icon: FileText,
          badge: unpaidInvs.length > 0 ? `${unpaidInvs.length} due` : undefined,
        },
      ];
    }
    const dirWaitingCount = myPendingApprovals.length + pendingDirectorApprovalCount;
    return [
      {
        step: 'Step 1',
        title: 'Approve Waiting Items',
        hint: 'Clear money approvals, credit overrides & POs',
        target: 'approvals',
        icon: ShieldAlert,
        badge: dirWaitingCount > 0 ? `${dirWaitingCount} waiting` : undefined,
      },
      {
        step: 'Step 2',
        title: 'Take or Weigh Orders',
        hint: 'Create orders, enter scale kg & print invoices',
        target: 'orders',
        icon: ShoppingBag,
      },
      {
        step: 'Step 3',
        title: 'Check Store & Stock',
        hint: 'Monitor inventory batches, expiry & requisitions',
        target: 'stock',
        icon: Snowflake,
      },
      {
        step: 'Step 4',
        title: 'Money, Expenses & Reports',
        hint: 'View branch profit, expenses & daily PDFs',
        target: 'reports',
        icon: FileText,
      },
    ];
  })();

  if (role === 'client') {
    const ownCustomer = customers[0];
    const openInvoices = invoices.filter(
      (i) => i.status === 'ISSUED' || i.status === 'PARTIALLY_PAID'
    );
    const openOrderCount = orders.filter(
      (o) => o.status !== 'delivered' && o.status !== 'cancelled'
    ).length;

    return (
      <div className="space-y-5">
        <section className="vb-card rounded-[20px] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <span
                className="text-[11px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full"
                style={{
                  backgroundColor: 'var(--vb-accent-soft)',
                  color: 'var(--vb-accent-strong)',
                }}
              >
                Client Ordering Portal
              </span>
              <h1 className="text-xl font-extrabold tracking-tight mt-2">
                {ownCustomer?.name ?? 'Your Client Account'}
              </h1>
              <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                {ownCustomer
                  ? `${ownCustomer.code} · Terms: Net ${ownCustomer.paymentTermsDays ?? 30} Days · Credit Limit ${formatKes(ownCustomer.creditLimit)}`
                  : 'Place orders and view your own invoices and consolidated statement.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveModule('orders')}
                className="px-4 py-2.5 rounded-xl text-xs font-bold text-white cursor-pointer"
                style={{ backgroundColor: 'var(--vb-accent-strong)' }}
              >
                Place / Manage Orders
              </button>
              {ownCustomer && (
                <button
                  type="button"
                  onClick={() => openDocument({ kind: 'client_statement', customerId: ownCustomer.id })}
                  className="px-4 py-2.5 rounded-xl border text-xs font-bold cursor-pointer"
                  style={{ borderColor: 'var(--vb-border)', backgroundColor: 'var(--vb-bg-card)' }}
                >
                  Print Account Statement
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="vb-card-solid rounded-2xl p-4">
              <p className="text-[11px] uppercase tracking-wider" style={{ color: 'var(--vb-text-muted)' }}>
                Unpaid Account Balance
              </p>
              <p className="font-display text-2xl font-bold mt-1 tabular-nums text-[#b30d15]">
                {formatKes(ownCustomer?.currentBalance ?? 0)}
              </p>
            </div>
            <div className="vb-card-solid rounded-2xl p-4">
              <p className="text-[11px] uppercase tracking-wider" style={{ color: 'var(--vb-text-muted)' }}>
                Open Orders
              </p>
              <p className="font-display text-2xl font-bold mt-1 tabular-nums">
                {openOrderCount}
              </p>
            </div>
            <div className="vb-card-solid rounded-2xl p-4">
              <p className="text-[11px] uppercase tracking-wider" style={{ color: 'var(--vb-text-muted)' }}>
                Unpaid Invoices
              </p>
              <p className="font-display text-2xl font-bold mt-1 tabular-nums">
                {openInvoices.length}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="vb-card-solid rounded-2xl p-4 space-y-2">
              <h3 className="text-sm font-bold">Recent Orders</h3>
              {orders.length === 0 ? (
                <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                  No orders yet. Click Place / Manage Orders to submit your first order.
                </p>
              ) : (
                orders.slice(0, 5).map((ord) => (
                  <div
                    key={ord.id}
                    className="flex items-center justify-between gap-2 text-xs py-1.5 border-b last:border-b-0"
                    style={{ borderColor: 'var(--vb-border)' }}
                  >
                    <div>
                      <span className="font-mono font-bold">{ord.orderNumber}</span>
                      <span className="ml-2 text-[11px]" style={{ color: 'var(--vb-text-muted)' }}>
                        Delivery {ord.deliveryDate}
                      </span>
                    </div>
                    <span className="font-bold tabular-nums">{formatKes(ord.totalKes)}</span>
                  </div>
                ))
              )}
            </div>

            <div className="vb-card-solid rounded-2xl p-4 space-y-2">
              <h3 className="text-sm font-bold">Invoices &amp; Due Dates</h3>
              {invoices.length === 0 ? (
                <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                  No invoices issued yet.
                </p>
              ) : (
                invoices.slice(0, 5).map((inv) => (
                  <div
                    key={inv.id}
                    className="flex items-center justify-between gap-2 text-xs py-1.5 border-b last:border-b-0"
                    style={{ borderColor: 'var(--vb-border)' }}
                  >
                    <div>
                      <span className="font-mono font-bold">{inv.invoiceNumber}</span>
                      <span className="ml-2 text-[11px]" style={{ color: 'var(--vb-text-muted)' }}>
                        Due {String(inv.dueDate).slice(0, 10)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold tabular-nums">
                        {formatKes(inv.remainingBalanceKes)}
                      </span>
                      <button
                        type="button"
                        onClick={() => openDocument({ kind: 'invoice', invoiceId: inv.id, orderId: inv.orderId })}
                        className="text-[11px] font-bold underline cursor-pointer"
                        style={{ color: 'var(--vb-accent-strong)' }}
                      >
                        View PDF
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </section>
      </div>
    );
  }

  if (role === 'store') {
    const storeBatches = stockBatches.filter(
      (b) => (!b.locationStage || b.locationStage === 'STORE') && b.remainingKg > 0
    );
    const freeStoreKg = storeBatches.reduce(
      (s, b) => s + Math.max(0, b.remainingKg - b.reservedKg),
      0
    );
    const pendingDeliveriesCount = getLposReadyForStoreGrn(purchaseOrders).length;
    const pendingReturnsCount = storeMovements.filter(
      (m) => m.movementType === 'PRODUCTION_TO_STORE' && m.status === 'pending'
    ).length;
    const openRequestsCount = stockRequisitions.filter((r) => {
      const wf = resolveRequisitionStatus(r);
      return wf === 'PENDING_PROCUREMENT' || wf === 'SENT_BACK_TO_STORE' || wf === 'DRAFT';
    }).length;
    const storeExpiringSoon = storeBatches
      .filter((b) => daysUntil(b.expiryDate) <= 4)
      .sort((a, b) => daysUntil(a.expiryDate) - daysUntil(b.expiryDate));

    const storeQuickButtons = [
      {
        title: 'Receive meat',
        subtitle:
          pendingDeliveriesCount > 0
            ? `${pendingDeliveriesCount} approved supplier order${pendingDeliveriesCount > 1 ? 's' : ''} ready`
            : 'Check supplier deliveries',
        badge: pendingDeliveriesCount > 0 ? `${pendingDeliveriesCount} ready` : undefined,
        tone: pendingDeliveriesCount > 0 ? ('warning' as const) : ('neutral' as const),
        icon: Truck,
        section: 'receive_meat',
      },
      {
        title: 'Give meat to Production',
        subtitle: `${formatKg(freeStoreKg, 0)} ready in Store cold rooms`,
        badge: undefined,
        tone: 'neutral' as const,
        icon: Package,
        section: 'issue_production',
      },
      {
        title: 'Accept returned meat',
        subtitle:
          pendingReturnsCount > 0
            ? `${pendingReturnsCount} waiting from Production`
            : 'No meat waiting right now',
        badge: pendingReturnsCount > 0 ? `${pendingReturnsCount} waiting` : undefined,
        tone: pendingReturnsCount > 0 ? ('warning' as const) : ('neutral' as const),
        icon: Snowflake,
        section: 'accept_returns',
      },
      {
        title: 'Ask to buy stock',
        subtitle:
          openRequestsCount > 0
            ? `${openRequestsCount} open Request to buy`
            : 'Send a new Request to buy to Procurement',
        badge: openRequestsCount > 0 ? `${openRequestsCount} open` : undefined,
        tone: openRequestsCount > 0 ? ('gold' as const) : ('neutral' as const),
        icon: FileText,
        section: 'ask_to_buy',
      },
    ];

    return (
      <div className="space-y-6">
        {/* 1. Pinned Top Panel — My Work Today */}
        <MyWorkTodayPanel />

        {/* 2. Big Plain-Language Store Action Buttons */}
        <section className="vb-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-extrabold tracking-tight">Quick Store Jobs</h2>
              <p className="text-sm" style={{ color: 'var(--vb-text-muted)' }}>
                Tap any big button below to open that exact job.
              </p>
            </div>
            <button
              type="button"
              onClick={() => openDocument({ kind: 'stock_sheet' })}
              className="vb-btn-secondary px-4 py-2.5 text-sm font-bold inline-flex items-center gap-2 cursor-pointer"
            >
              <FileText className="w-4 h-4" />
              Print Stock Sheet
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
            {storeQuickButtons.map((btn) => {
              const Icon = btn.icon;
              return (
                <button
                  key={btn.title}
                  type="button"
                  onClick={() => openGuidedTask('stock', btn.section)}
                  className="vb-card-solid rounded-2xl p-4 sm:p-5 text-left border-2 transition-all hover:border-[var(--vb-accent)] hover:bg-[var(--vb-panel-hover)] cursor-pointer flex flex-col justify-between gap-3"
                  style={{ borderColor: 'var(--vb-line-strong)' }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div
                      className="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0"
                      style={{
                        backgroundColor: 'var(--vb-accent-soft)',
                        color: 'var(--vb-accent-strong)',
                      }}
                    >
                      <Icon className="w-6 h-6" />
                    </div>
                    {btn.badge && <StatusPill label={btn.badge} tone={btn.tone} />}
                  </div>
                  <div>
                    <p className="text-base font-extrabold leading-snug">{btn.title}</p>
                    <p className="text-xs mt-1 leading-relaxed" style={{ color: 'var(--vb-text-muted)' }}>
                      {btn.subtitle}
                    </p>
                  </div>
                  <span
                    className="text-sm font-bold inline-flex items-center gap-1.5"
                    style={{ color: 'var(--vb-accent-strong)' }}
                  >
                    Open job
                    <ArrowRight className="w-4 h-4" />
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* 3. Cold Rooms Overview + Use Soon Alert */}
        <section className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          <div className="xl:col-span-7 vb-card p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-extrabold tracking-tight">Meat in Cold Rooms</h2>
                <p className="text-sm" style={{ color: 'var(--vb-text-muted)' }}>
                  Total ready to use in Store: <strong>{formatKg(freeStoreKg, 0)}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => openGuidedTask('stock', 'stock_list')}
                className="vb-btn-secondary px-4 py-2 text-xs font-bold cursor-pointer"
              >
                See all meat
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {coldRooms.map((cr) => {
                const roomBatches = storeBatches.filter((b) => b.coldRoomId === cr.id);
                const kg = roomBatches.reduce((s, b) => s + b.remainingKg, 0);
                const fillPct = cr.capacityKg > 0 ? Math.min(100, Math.round((kg / cr.capacityKg) * 100)) : 0;
                return (
                  <button
                    key={cr.id}
                    type="button"
                    onClick={() => openGuidedTask('stock', 'stock_list')}
                    className="vb-card-solid p-4 rounded-2xl border text-left hover:border-[var(--vb-accent)] transition-colors cursor-pointer space-y-2"
                    style={{ borderColor: 'var(--vb-line)' }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold">{cr.name}</span>
                      <Snowflake className="w-4 h-4" style={{ color: 'var(--vb-accent-strong)' }} />
                    </div>
                    <p className="text-2xl font-extrabold tabular-nums">{formatKg(kg, 0)}</p>
                    <div className="flex items-center justify-between text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                      <span>{roomBatches.length} batch{roomBatches.length === 1 ? '' : 'es'}</span>
                      <span>{fillPct}% full</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="xl:col-span-5 vb-card p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-extrabold tracking-tight">Use First (Short Shelf Life)</h2>
              <StatusPill
                label={
                  storeExpiringSoon.length === 0
                    ? 'All fresh'
                    : `${storeExpiringSoon.length} use soon`
                }
                tone={storeExpiringSoon.length === 0 ? 'success' : 'warning'}
              />
            </div>
            {storeExpiringSoon.length === 0 ? (
              <div
                className="rounded-2xl p-4 text-sm font-medium border"
                style={{
                  backgroundColor: 'var(--vb-success-soft)',
                  borderColor: 'rgba(20, 122, 80, 0.25)',
                  color: 'var(--vb-success)',
                }}
              >
                All meat in Store has plenty of shelf life left.
              </div>
            ) : (
              <div className="space-y-2.5">
                {storeExpiringSoon.slice(0, 5).map((b) => {
                  const prod = getProduct(b.productId);
                  const days = daysUntil(b.expiryDate);
                  return (
                    <div
                      key={b.id}
                      className="vb-card-solid p-3.5 rounded-2xl border flex items-center justify-between gap-3"
                      style={{ borderColor: 'var(--vb-line)' }}
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-bold truncate">{prod?.name ?? b.batchCode}</p>
                        <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                          {b.batchCode} · {formatKg(b.remainingKg)} left
                        </p>
                      </div>
                      <StatusPill
                        label={days <= 0 ? 'Check today!' : `${days} day${days === 1 ? '' : 's'} left`}
                        tone={days <= 2 ? 'danger' : 'warning'}
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Pinned Top Panel — My Work Today (visible for every role) */}
      <MyWorkTodayPanel />

      {/* Team End-of-Day Handovers Today (Manager / CEO view) */}
      {(role === 'ops' || role === 'admin') && (
        <section
          id="dashboard-team-handovers"
          className="vb-card rounded-[20px] p-5 space-y-3.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div
                className="w-10 h-10 rounded-2xl flex items-center justify-center shrink-0"
                style={{
                  backgroundColor: 'var(--vb-accent-soft)',
                  color: 'var(--vb-accent-strong)',
                }}
              >
                <ClipboardCheck className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-extrabold tracking-tight">
                  Team End-of-Day Reports Today
                </h2>
                <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                  Every staff member sends a closing summary when they tap &ldquo;Finish my day&rdquo;.
                </p>
              </div>
            </div>
            <StatusPill
              label={`${teamHandoversToday.length} submitted today`}
              tone={
                teamHandoversToday.some((h) => h.unfinishedItems.length > 0)
                  ? 'warning'
                  : teamHandoversToday.length > 0
                    ? 'success'
                    : 'neutral'
              }
            />
          </div>

          {teamHandoversToday.length === 0 ? (
            <div
              className="vb-card-solid rounded-2xl p-4 text-sm"
              style={{ color: 'var(--vb-text-muted)' }}
            >
              No staff have tapped &ldquo;Finish my day&rdquo; yet today. Reports will appear here as shifts close.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {teamHandoversToday.map((h) => {
                const hasMissing = h.unfinishedItems.length > 0;
                return (
                  <div
                    key={h.id}
                    className="vb-card-solid rounded-2xl p-4 border space-y-2.5"
                    style={{
                      borderColor: hasMissing ? 'var(--vb-warning)' : 'var(--vb-line)',
                    }}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-extrabold">{h.actorName}</p>
                        <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                          {h.actorRole.toUpperCase()} · Sent at {formatNairobiTime(h.submittedAt)}
                        </p>
                      </div>
                      <StatusPill
                        label={`${h.doneItems.length} of ${h.doneItems.length + h.unfinishedItems.length} done`}
                        tone={hasMissing ? 'warning' : 'success'}
                      />
                    </div>

                    {hasMissing && (
                      <div
                        className="rounded-xl p-3 border text-xs space-y-1.5"
                        style={{
                          backgroundColor: 'var(--vb-warning-soft)',
                          borderColor: 'var(--vb-warning)',
                        }}
                      >
                        <p className="font-bold" style={{ color: 'var(--vb-warning)' }}>
                          Not finished today ({h.unfinishedItems.length}):
                        </p>
                        <ul className="list-disc pl-4 space-y-0.5">
                          {h.unfinishedItems.map((item, idx) => (
                            <li key={idx}>{item}</li>
                          ))}
                        </ul>
                        {h.unfinishedReason && (
                          <p className="pt-1 border-t" style={{ borderColor: 'rgba(180,83,9,0.25)' }}>
                            <strong>Staff reason:</strong> {h.unfinishedReason}
                          </p>
                        )}
                      </div>
                    )}

                    {h.carryToTomorrow.length > 0 && (
                      <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                        <strong>Carries to tomorrow:</strong> {h.carryToTomorrow.join(' · ')}
                      </p>
                    )}
                    {h.notes && (
                      <p className="text-xs italic" style={{ color: 'var(--vb-text-soft)' }}>
                        Note: {h.notes}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Quick Tasks for Role */}
      <section className="vb-card rounded-[20px] p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full vb-icon-circle flex items-center justify-center shrink-0">
              <Compass className="w-4 h-4" strokeWidth={1.7} />
            </div>
            <div>
              <h2 className="text-[15px] font-bold tracking-tight">
                Start Here — Quick Tasks for {roleMeta.shortLabel}
              </h2>
              <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                Not sure where to go? Click any box below to open that job right away.
              </p>
            </div>
          </div>
          {myPendingApprovals.length > 0 && (
            <StatusPill label={`${myPendingApprovals.length} waiting approval`} tone="warning" />
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          {quickTasks
            .filter((t) => t.target === 'approvals' || roleMeta.allowedModules.includes(t.target))
            .map((task) => {
              const Icon = task.icon;
              return (
                <button
                  key={`${task.step}-${task.title}`}
                  type="button"
                  onClick={() => {
                    if (task.target === 'approvals') {
                      document
                        .getElementById('dashboard-approvals')
                        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      return;
                    }
                    setActiveModule(task.target);
                  }}
                  className="vb-card-solid rounded-2xl p-3.5 text-left transition-all border hover:border-[var(--vb-accent-strong)] hover:bg-[var(--vb-panel-hover)] cursor-pointer flex flex-col justify-between gap-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full"
                      style={{
                        backgroundColor: 'var(--vb-accent-soft)',
                        color: 'var(--vb-accent-strong)',
                      }}
                    >
                      {task.step}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {task.badge && <StatusPill label={task.badge} tone="warning" />}
                      <Icon className="w-4 h-4" style={{ color: 'var(--vb-accent-strong)' }} />
                    </div>
                  </div>
                  <div>
                    <p className="text-[13px] font-bold leading-snug">{task.title}</p>
                    <p className="text-[11px] mt-0.5 leading-snug" style={{ color: 'var(--vb-text-muted)' }}>
                      {task.hint}
                    </p>
                  </div>
                  <span
                    className="text-[11px] font-semibold inline-flex items-center gap-1"
                    style={{ color: 'var(--vb-accent-strong)' }}
                  >
                    Open
                    <ArrowRight className="w-3 h-3" />
                  </span>
                </button>
              );
            })}
        </div>
      </section>

      {/* Row 1: KPI Cards with Mini Charts */}
      <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {kpiCards.map((card, i) => {
          const Icon = card.icon;
          return (
            <motion.div
              key={card.label}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.04, duration: 0.2 }}
              className="vb-card vb-card-interactive rounded-[20px] p-5 flex flex-col justify-between gap-3"
            >
              <p className="text-xs font-medium" style={{ color: 'var(--vb-text-muted)' }}>
                {card.label}
              </p>

              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 vb-icon-circle flex items-center justify-center shrink-0">
                    <Icon className="w-4 h-4" strokeWidth={1.65} />
                  </div>
                  <p className="text-[17px] sm:text-[18px] font-bold tracking-tight whitespace-nowrap tabular-nums">
                    <AnimatedNumber value={card.value} formatter={card.format} />
                  </p>
                </div>

                {card.chart === 'bar' && (
                  <MiniBarChart values={coldRoomFillSeries.values} labels={coldRoomFillSeries.labels} />
                )}
                {card.chart === 'range' && (
                  <MiniRangeChart
                    values={coldRoomFillSeries.values}
                    labels={coldRoomFillSeries.labels}
                  />
                )}
                {card.chart === 'dot' && <MiniDotLineChart values={orderTotalsSeries} />}
              </div>

              <p className="text-[11px] font-medium truncate" style={{ color: 'var(--vb-text-soft)' }}>
                {card.sub}
              </p>
            </motion.div>
          );
        })}
      </section>

      {/* Row 2: Strictly Role-Scoped Operational Bento Grid */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Left Stack */}
        <div className="xl:col-span-4 flex flex-col gap-5">
          {roleMeta.allowedModules.includes('orders') ? (
            <div className="vb-card rounded-[20px] p-5 space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-[15px] font-bold tracking-tight">Current Focus Order</h2>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--vb-text-muted)' }}>
                    {featuredCustomer ? TIER_LABELS[featuredCustomer.tier] : 'Cold Chain'} ·{' '}
                    {featuredOrder ? ORDER_STATUS_META[featuredOrder.status].label : 'Ready'}
                  </p>
                </div>
                {!roleMeta.canViewCompanyProfit && (
                  <StatusPill label="Costs Hidden" tone="neutral" />
                )}
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div className="vb-card-solid rounded-2xl p-3">
                  <p className="text-sm font-bold tabular-nums">{formatKg(featuredOrderWeightKg, 0)}</p>
                  <p className="text-[11px] mt-0.5" style={{ color: 'var(--vb-text-soft)' }}>
                    Order Weight
                  </p>
                </div>
                <div className="vb-card-solid rounded-2xl p-3">
                  <p className="text-sm font-bold tabular-nums">
                    {featuredOrder?.items.length ?? 0} SKUs
                  </p>
                  <p className="text-[11px] mt-0.5" style={{ color: 'var(--vb-text-soft)' }}>
                    Cut Lines
                  </p>
                </div>
                <div className="vb-card-solid rounded-2xl p-3">
                  <p className="text-sm font-bold tabular-nums uppercase">
                    {featuredOrder?.paymentMode ?? 'CREDIT'}
                  </p>
                  <p className="text-[11px] mt-0.5" style={{ color: 'var(--vb-text-soft)' }}>
                    Payment Mode
                  </p>
                </div>
              </div>

              <div
                className="pt-3 border-t flex items-center justify-between gap-3"
                style={{ borderColor: 'var(--vb-line)' }}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className="w-10 h-10 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0"
                    style={{ backgroundColor: 'var(--vb-charcoal)' }}
                  >
                    {(featuredCustomer?.name ?? 'VB').slice(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <p className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--vb-text-soft)' }}>
                      Customer Account
                    </p>
                    <p className="text-xs font-bold truncate">
                      {featuredCustomer?.name ?? 'Nakuru Counter'}
                    </p>
                    <p className="text-[11px] truncate" style={{ color: 'var(--vb-text-muted)' }}>
                      {featuredCustomer?.phone ?? 'Counter account'}
                    </p>
                  </div>
                </div>

                {featuredOrder && (
                  <button
                    type="button"
                    onClick={() => openDocument({ kind: 'invoice', orderId: featuredOrder.id })}
                    title="Preview Branded Tax Invoice"
                    aria-label="Preview Branded Tax Invoice"
                    className="w-10 h-10 rounded-full vb-btn-primary inline-flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    <FileText className="w-4 h-4" strokeWidth={1.75} />
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="vb-card rounded-[20px] p-5 space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-[15px] font-bold tracking-tight">Inbound Purchase Orders</h2>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--vb-text-muted)' }}>
                    Procurement &amp; Abattoir Sourcing Queue
                  </p>
                </div>
                <StatusPill label={`${purchaseOrders.length} POs`} tone="gold" />
              </div>
              <div className="space-y-2">
                {purchaseOrders.slice(0, 3).map((po) => (
                  <div
                    key={po.id}
                    className="vb-card-solid rounded-2xl p-3 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-bold truncate">{po.poNumber}</p>
                      <p className="text-[11px] truncate" style={{ color: 'var(--vb-text-muted)' }}>
                        Expected {po.expectedDate}
                      </p>
                    </div>
                    <StatusPill label={po.status.replace(/_/g, ' ')} tone="neutral" />
                  </div>
                ))}
                {purchaseOrders.length === 0 && (
                  <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                    No active supplier purchase orders yet.
                  </p>
                )}
              </div>
            </div>
          )}

          {(roleMeta.allowedModules.includes('stock') ||
            roleMeta.allowedModules.includes('processing')) && (
              <div className="vb-card rounded-[20px] p-5 flex-1 flex flex-col justify-between gap-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-[15px] font-bold tracking-tight">
                    {role === 'production' ? 'Production Floor Summary' : 'Store & Stock Summary'}
                  </h2>
                  <StatusPill
                    label={`${stockBatches.filter((b) => b.remainingKg > 0).length} Batches`}
                    tone="gold"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="vb-card-solid rounded-2xl p-3">
                    <p className="text-base font-bold tabular-nums">{formatKg(totalColdKg, 0)}</p>
                    <p className="text-[11px] mt-0.5" style={{ color: 'var(--vb-text-muted)' }}>
                      Total Stocked
                    </p>
                  </div>
                  <div className="vb-card-solid rounded-2xl p-3">
                    <p className="text-base font-bold tabular-nums" style={{ color: 'var(--vb-success)' }}>
                      {formatKg(Math.max(0, totalColdKg - totalReservedKg), 0)}
                    </p>
                    <p className="text-[11px] mt-0.5" style={{ color: 'var(--vb-text-muted)' }}>
                      Unreserved Free
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between text-xs pt-1" style={{ color: 'var(--vb-text-muted)' }}>
                  <span>
                    {processingRuns.length} production log(s) · {stockRequisitions.length} req(s)
                  </span>
                  {roleMeta.allowedModules.includes('stock') ? (
                    <button
                      type="button"
                      onClick={() => setActiveModule('stock')}
                      className="font-semibold hover:underline cursor-pointer"
                      style={{ color: 'var(--vb-accent-strong)' }}
                    >
                      Open Store
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setActiveModule('processing')}
                      className="font-semibold hover:underline cursor-pointer"
                      style={{ color: 'var(--vb-accent-strong)' }}
                    >
                      Production
                    </button>
                  )}
                </div>
              </div>
            )}
        </div>

        {/* Center Column */}
        {roleMeta.allowedModules.includes('orders') ? (
          <div className="xl:col-span-4 vb-card rounded-[20px] p-5 flex flex-col justify-between gap-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[15px] font-bold tracking-tight">Order Progress</h2>
              <button
                type="button"
                onClick={() => setActiveModule('orders')}
                className="text-xs font-semibold inline-flex items-center gap-0.5 cursor-pointer hover:underline"
                style={{ color: 'var(--vb-text-muted)' }}
              >
                View more
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-[0.95fr_1.25fr] gap-3 flex-1">
              {/* Purple Gradient Highlight Sub-Card */}
              <div
                className="rounded-2xl p-4 text-white flex flex-col justify-between gap-4"
                style={{ background: 'var(--vb-accent-gradient)' }}
              >
                <div className="flex items-center justify-between text-base font-bold tracking-tight">
                  <span>
                    {featuredBranch?.city === featuredCustomer?.city
                      ? 'NKR'
                      : getCityShortCode(featuredBranch?.city ?? 'Nakuru')}
                  </span>
                  <span className="text-xs font-normal opacity-80">→</span>
                  <span>{getCityShortCode(featuredCustomer?.city)}</span>
                </div>

                <div className="flex flex-col items-center justify-center py-2 gap-2">
                  <Truck className="w-9 h-9 text-white/95" strokeWidth={1.5} />
                  <div className="w-full h-1 rounded-full bg-white/30 relative overflow-hidden">
                    <div
                      className="h-full rounded-full bg-white transition-all duration-300"
                      style={{ width: `${featuredOrderCompletion}%` }}
                    />
                  </div>
                  <span className="text-[11px] font-medium text-white/90 text-center">
                    {featuredDispatch ? featuredDispatch.vehicleReg : 'Nakuru Cold Hub'}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 text-[11px] pt-2 border-t border-white/20">
                  <div>
                    <span className="block text-white/75 text-[10px]">Delivery</span>
                    <span className="font-semibold whitespace-nowrap">{featuredOrder?.deliveryDate ?? 'Today'}</span>
                  </div>
                  <div className="text-right">
                    <span className="block text-white/75 text-[10px]">Value</span>
                    <span className="font-semibold whitespace-nowrap">
                      {featuredOrder ? formatKes(featuredOrder.totalKes) : '—'}
                    </span>
                  </div>
                </div>
              </div>

              {/* White Lifecycle Timeline Card */}
              <div className="vb-card-solid rounded-2xl p-4 flex flex-col justify-between">
                <p className="text-sm font-bold tracking-tight truncate">
                  {featuredOrder?.orderNumber ?? 'No Orders'}
                </p>

                <div className="space-y-3 my-3">
                  {orderSteps.map((step) => (
                    <div key={step.key} className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-3 h-3 rounded-full shrink-0 border-2 flex items-center justify-center"
                          style={{
                            borderColor:
                              step.done || step.current
                                ? 'var(--vb-accent-strong)'
                                : 'var(--vb-line-strong)',
                            backgroundColor: step.current
                              ? 'var(--vb-accent-strong)'
                              : step.done
                                ? 'var(--vb-accent-soft)'
                                : 'transparent',
                          }}
                        />
                        <span
                          className={`truncate ${step.done || step.current ? 'font-semibold' : ''}`}
                          style={{
                            color:
                              step.done || step.current ? 'var(--vb-text)' : 'var(--vb-text-soft)',
                          }}
                        >
                          {step.label}
                        </span>
                      </div>
                      <span className="text-[10px] font-mono shrink-0" style={{ color: 'var(--vb-text-soft)' }}>
                        {step.meta}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Completion Bar & Selector */}
            <div className="vb-card-solid rounded-2xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold">
                <span
                  className="w-4 h-4 rounded-full border-2 inline-block shrink-0"
                  style={{
                    borderColor: 'var(--vb-accent-strong)',
                    background: `conic-gradient(var(--vb-accent-strong) ${featuredOrderCompletion}%, var(--vb-line) 0)`,
                  }}
                />
                <span>{featuredOrderCompletion}% Completed</span>
              </div>

              {orders.length > 0 && (
                <select
                  aria-label="Select order to inspect"
                  value={featuredOrder?.id ?? ''}
                  onChange={(e) => setSelectedOrderId(e.target.value)}
                  className="text-xs font-semibold bg-transparent cursor-pointer focus:outline-none"
                  style={{ color: 'var(--vb-text-muted)' }}
                >
                  {orders.slice(0, 8).map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.orderNumber}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>
        ) : role === 'production' ? (
          <div className="xl:col-span-4 vb-card rounded-[20px] p-5 flex flex-col justify-between gap-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-[15px] font-bold tracking-tight">Production Floor Queue</h2>
                <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                  Incoming Store supplies &amp; floor dispatches
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveModule('processing')}
                className="text-xs font-semibold inline-flex items-center gap-0.5 cursor-pointer hover:underline"
                style={{ color: 'var(--vb-accent-strong)' }}
              >
                Open Line
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="space-y-2.5 flex-1">
              {storeMovements
                .filter(
                  (m) =>
                    m.movementType === 'STORE_TO_PRODUCTION' ||
                    m.movementType === 'PRODUCTION_TO_STORE' ||
                    m.movementType === 'PRODUCTION_TO_BUTCHERY' ||
                    m.movementType === 'PRODUCTION_TO_ORDER'
                )
                .slice(0, 4)
                .map((mov) => (
                  <div
                    key={mov.id}
                    className="vb-card-solid rounded-2xl p-3 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-bold truncate">{mov.movementCode}</p>
                      <p className="text-[11px] truncate" style={{ color: 'var(--vb-text-muted)' }}>
                        {getProduct(mov.productId)?.name} · {formatKg(mov.quantityKg)}
                      </p>
                    </div>
                    <StatusPill
                      label={mov.status.toUpperCase()}
                      tone={mov.status === 'pending' ? 'warning' : mov.status === 'rejected' ? 'danger' : 'success'}
                    />
                  </div>
                ))}
            </div>
          </div>
        ) : (
          <div className="xl:col-span-4 vb-card rounded-[20px] p-5 flex flex-col justify-between gap-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[15px] font-bold tracking-tight">Low-Stock Reorder Watch</h2>
              <button
                type="button"
                onClick={() => setActiveModule('purchases')}
                className="text-xs font-semibold inline-flex items-center gap-0.5 cursor-pointer hover:underline"
                style={{ color: 'var(--vb-accent-strong)' }}
              >
                Create PO
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="space-y-2.5 flex-1">
              {lowStockProducts.slice(0, 5).map((p) => {
                const freeKg = stockBatches
                  .filter((b) => b.productId === p.id)
                  .reduce((s, b) => s + Math.max(0, b.remainingKg - b.reservedKg), 0);
                return (
                  <div
                    key={p.id}
                    className="vb-card-solid rounded-2xl p-3 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-bold truncate">{p.name}</p>
                      <p className="text-[11px]" style={{ color: 'var(--vb-text-muted)' }}>
                        Reorder at {formatKg(p.reorderLevelKg, 0)}
                      </p>
                    </div>
                    <StatusPill label={`${formatKg(freeKg, 0)} free`} tone="warning" />
                  </div>
                );
              })}
              {lowStockProducts.length === 0 && (
                <div className="vb-card-solid rounded-2xl p-6 text-center text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                  All inventory cuts meet current safety thresholds.
                </div>
              )}
            </div>
          </div>
        )}

        {/* Right Column: Deliveries map for Admin/Ops, Supplier directory for Procurement, Collections watch for Finance/Cashier */}
        {roleMeta.allowedModules.includes('deliveries') ? (
          <div className="xl:col-span-4 vb-card rounded-[20px] p-5 flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-[15px] font-bold tracking-tight">Kenya Delivery Routes</h2>
                <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                  Nakuru Central Plant to {branches.length} Kenyan Hubs
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveModule('deliveries')}
                className="text-xs font-semibold inline-flex items-center gap-0.5 cursor-pointer hover:underline"
                style={{ color: 'var(--vb-accent-strong)' }}
              >
                Dispatch
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div
              className="relative rounded-2xl border overflow-hidden h-56 flex items-center justify-center"
              style={{
                backgroundColor: 'var(--vb-panel-solid)',
                borderColor: 'var(--vb-line)',
              }}
            >
              <img
                src="/images/nakuru-plant.jpg"
                alt="Victoria Butcheries Limited Nakuru Central Cold Hub"
                className="absolute inset-0 w-full h-full object-cover opacity-12 pointer-events-none"
              />

              <svg
                viewBox="0 0 320 220"
                className="w-full h-full transition-transform duration-200 relative z-10"
                style={{ transform: `scale(${mapZoom})` }}
                aria-label="Nakuru cold-chain regional hub connections"
              >
                <defs>
                  <pattern id="vbGrid" width="24" height="24" patternUnits="userSpaceOnUse">
                    <path
                      d="M 24 0 L 0 0 0 24"
                      fill="none"
                      stroke="var(--vb-line)"
                      strokeWidth="0.7"
                    />
                  </pattern>
                </defs>
                <rect width="320" height="220" fill="url(#vbGrid)" opacity="0.65" />

                {[
                  { city: 'Eldoret', x: 75, y: 58, code: 'ELD' },
                  { city: 'Kisumu', x: 48, y: 120, code: 'KSM' },
                  { city: 'Nairobi', x: 196, y: 136, code: 'NBO' },
                  { city: 'Mombasa', x: 248, y: 168, code: 'MBA' },
                ].map((hub) => {
                  const isActive = activeDispatchCities.has(hub.city);
                  return (
                    <g key={hub.code}>
                      <path
                        d={`M 145 108 Q ${(145 + hub.x) / 2} ${(108 + hub.y) / 2 - 14}, ${hub.x} ${hub.y}`}
                        fill="none"
                        stroke={isActive ? 'var(--vb-accent-strong)' : 'var(--vb-line-strong)'}
                        strokeWidth={isActive ? '2.5' : '1.4'}
                        strokeDasharray={isActive ? undefined : '4 4'}
                      />
                      <circle
                        cx={hub.x}
                        cy={hub.y}
                        r={isActive ? '6' : '4.5'}
                        fill={isActive ? 'var(--vb-accent-strong)' : 'var(--vb-text-muted)'}
                      />
                      <text
                        x={hub.x + 8}
                        y={hub.y + 4}
                        fontSize="10"
                        fontWeight="700"
                        fill="var(--vb-text)"
                      >
                        {hub.code}
                      </text>
                    </g>
                  );
                })}

                <circle cx="145" cy="108" r="10" fill="var(--vb-accent-soft)" />
                <circle cx="145" cy="108" r="6" fill="var(--vb-charcoal)" />
                <text x="158" y="102" fontSize="10.5" fontWeight="800" fill="var(--vb-text)">
                  NKR HQ
                </text>
              </svg>

              <div className="absolute bottom-3 right-3 z-20 flex flex-col gap-1.5">
                <button
                  type="button"
                  aria-label="Zoom in hub map"
                  onClick={() => setMapZoom(1.15)}
                  className="w-7 h-7 rounded-full border flex items-center justify-center cursor-pointer"
                  style={{
                    backgroundColor: 'var(--vb-bg)',
                    borderColor: 'var(--vb-line-strong)',
                    color: 'var(--vb-text)',
                  }}
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Reset hub map zoom"
                  onClick={() => setMapZoom(1)}
                  className="w-7 h-7 rounded-full border flex items-center justify-center cursor-pointer"
                  style={{
                    backgroundColor: 'var(--vb-bg)',
                    borderColor: 'var(--vb-line-strong)',
                    color: 'var(--vb-text)',
                  }}
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold tabular-nums">
                {deliveries.length} Dispatch(es) · {corridorCities.length} Hubs
              </span>
              <StatusPill
                label={`${deliveries.filter((d) => d.status === 'in_transit').length} In Transit`}
                tone="success"
                pulse
              />
            </div>
          </div>
        ) : role === 'procurement' ? (
          <div className="xl:col-span-4 vb-card rounded-[20px] p-5 flex flex-col justify-between gap-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-[15px] font-bold tracking-tight">Verified Suppliers</h2>
                <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                  Approved Ranch &amp; Abattoir Partners
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveModule('purchases')}
                className="text-xs font-semibold inline-flex items-center gap-0.5 cursor-pointer hover:underline"
                style={{ color: 'var(--vb-accent-strong)' }}
              >
                Suppliers
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="space-y-2.5 flex-1">
              {suppliers.slice(0, 4).map((sp) => (
                <div
                  key={sp.id}
                  className="vb-card-solid rounded-2xl p-3 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-bold truncate">{sp.name}</p>
                    <p className="text-[11px] truncate" style={{ color: 'var(--vb-text-muted)' }}>
                      {sp.region} · {sp.specialty}
                    </p>
                  </div>
                  <StatusPill label={`${sp.rating} ★`} tone="gold" />
                </div>
              ))}
            </div>
          </div>
        ) : role === 'production' ? (
          <div className="xl:col-span-4 vb-card rounded-[20px] p-5 flex flex-col justify-between gap-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-[15px] font-bold tracking-tight">Production Floor Stock</h2>
                <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                  Ready to send to Butcheries, Orders &amp; Store
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveModule('processing')}
                className="text-xs font-semibold inline-flex items-center gap-0.5 cursor-pointer hover:underline"
                style={{ color: 'var(--vb-accent-strong)' }}
              >
                Send Out
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="space-y-2.5 flex-1">
              {stockBatches
                .filter((b) => b.locationStage === 'PRODUCTION' && b.remainingKg > b.reservedKg)
                .slice(0, 4)
                .map((b) => (
                  <div
                    key={b.id}
                    className="vb-card-solid rounded-2xl p-3 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-bold truncate">{b.batchCode}</p>
                      <p className="text-[11px] truncate" style={{ color: 'var(--vb-text-muted)' }}>
                        {getProduct(b.productId)?.name} · {formatKg(b.remainingKg - b.reservedKg)}
                      </p>
                    </div>
                    <StatusPill label="ON FLOOR" tone="gold" />
                  </div>
                ))}
            </div>
          </div>
        ) : (
          <div className="xl:col-span-4 vb-card rounded-[20px] p-5 flex flex-col justify-between gap-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-[15px] font-bold tracking-tight">Customer Credit Watch</h2>
                <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                  Overdue locks &amp; receivable balances
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveModule('payments')}
                className="text-xs font-semibold inline-flex items-center gap-0.5 cursor-pointer hover:underline"
                style={{ color: 'var(--vb-accent-strong)' }}
              >
                Payments
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="space-y-2.5 flex-1">
              {customers.slice(0, 4).map((c) => (
                <div
                  key={c.id}
                  className="vb-card-solid rounded-2xl p-3 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-bold truncate">{c.name}</p>
                    <p className="text-[11px]" style={{ color: 'var(--vb-text-muted)' }}>
                      Balance {formatKes(c.currentBalance)}
                    </p>
                  </div>
                  <StatusPill
                    label={c.overdueDays > 30 ? `>30d Lock` : `${c.overdueDays}d`}
                    tone={c.overdueDays > 30 ? 'danger' : 'success'}
                  />
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Row 3: Interactive 9-Stage Supply Chain */}
      <SupplyChainPulse />

      {/* Row 4: Strictly Scoped Manager Approvals & Departmental Panels */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Left 7 cols */}
        <div className="xl:col-span-7 space-y-5">
          {(role === 'admin' || role === 'finance' || role === 'ops' || myTotalInboxCount > 0) && (
            <section id="dashboard-approvals" className="vb-card rounded-[20px] p-5">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-full vb-icon-circle flex items-center justify-center shrink-0">
                    <ShieldAlert className="w-4 h-4" strokeWidth={1.65} />
                  </div>
                  <div>
                    <h3 className="text-[15px] font-bold tracking-tight">
                      Waiting for My Approval ({role === 'finance' ? 'Finance' : role === 'ops' ? 'Manager' : 'Director'})
                    </h3>
                    <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                      {role === 'finance'
                        ? 'Step 4 funds check, Step 7 LPO release, supplier bills, credit limits & wastage > 15 kg'
                        : role === 'ops'
                          ? 'Step 5 Manager LPO approvals (already funds-checked by Finance)'
                          : 'Step 6 Director final LPO approvals (already signed by Finance & Manager)'}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {role === 'admin' && pendingDirectorApprovalCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setActiveModule('approvals')}
                      className="px-2.5 py-1 rounded-full text-[11px] font-semibold cursor-pointer"
                      style={{
                        backgroundColor: 'var(--vb-danger-soft)',
                        color: 'var(--vb-danger)',
                      }}
                    >
                      {pendingDirectorApprovalCount} Money Request(s) →
                    </button>
                  )}
                  {role === 'finance' &&
                    cashTransactions.filter((c) => c.status === 'pending').length +
                      butcheryDailySales.filter((s) => s.status === 'pending').length >
                      0 && (
                      <button
                        type="button"
                        onClick={() => openGuidedTask('reports', 'approvals_section')}
                        className="px-2.5 py-1 rounded-full text-[11px] font-semibold cursor-pointer"
                        style={{
                          backgroundColor: 'var(--vb-gold-soft)',
                          color: 'var(--vb-gold-bright)',
                        }}
                      >
                        {cashTransactions.filter((c) => c.status === 'pending').length +
                          butcheryDailySales.filter((s) => s.status === 'pending').length}{' '}
                        Cashier Item(s) →
                      </button>
                    )}
                  <StatusPill
                    label={`${myTotalInboxCount} For You`}
                    tone={myTotalInboxCount > 0 ? 'warning' : 'success'}
                  />
                </div>
              </div>

              {myTotalInboxCount === 0 ? (
                <div
                  className="vb-card-solid rounded-2xl p-6 text-center text-sm"
                  style={{ color: 'var(--vb-text-muted)' }}
                >
                  Nothing is waiting for your approval right now.
                </div>
              ) : (
                <div className="space-y-3">
                  {/* Step 7 Finance Release LPOs */}
                  {myLposForRelease.map((po) => {
                    const sup = getSupplier(po.supplierId);
                    return (
                      <div
                        key={`rel-${po.id}`}
                        className="vb-card-solid rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        style={{ borderColor: 'var(--vb-success)' }}
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <StatusPill label="Step 7 · Release to Procurement" tone="success" />
                            <StatusPill label={formatKes(po.totalKes)} tone="gold" />
                            <span
                              className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full"
                              style={{ backgroundColor: 'var(--vb-warning-soft)', color: 'var(--vb-warning)' }}
                            >
                              <Clock className="w-3 h-3" />
                              Waited {formatWaitDuration(po.directorApprovedAt ?? po.createdAt)}
                            </span>
                          </div>
                          <p className="text-sm font-bold">
                            {po.poNumber} · {sup?.name ?? 'Supplier'}
                          </p>
                          <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                            Finance, Manager &amp; Director ({po.directorApprovedByName ?? 'Director'}) all approved. Release back to Procurement to print &amp; send.
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={inboxBusyId === po.id}
                            onClick={async () => {
                              setInboxBusyId(po.id);
                              try {
                                await releasePurchaseOrder(po.id);
                              } finally {
                                setInboxBusyId(null);
                              }
                            }}
                            className="px-4 py-2 rounded-full text-xs font-bold vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            <Check className="w-3.5 h-3.5" />
                            Release to Procurement
                          </button>
                          <button
                            type="button"
                            onClick={() => openGuidedTask('purchases', 'orders_list', po.id)}
                            className="px-3 py-2 rounded-full text-xs font-bold vb-btn-secondary cursor-pointer"
                          >
                            Open LPO
                          </button>
                        </div>
                      </div>
                    );
                  })}

                  {/* Step 4 (Finance), Step 5 (Manager), Step 6 (Director) LPOs */}
                  {myLposForApproval.map((po) => {
                    const sup = getSupplier(po.supplierId);
                    const funds =
                      role === 'finance'
                        ? computeAvailableCashForLpo(cashSummary, purchaseOrders, supplierInvoices, po)
                        : null;
                    const stepBadge =
                      role === 'finance'
                        ? 'Step 4 · Finance Funds Check'
                        : role === 'ops'
                          ? 'Step 5 · Manager Approval'
                          : 'Step 6 · Director Final Approval';
                    return (
                      <div
                        key={`lpo-${po.id}`}
                        className="vb-card-solid rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        style={{ borderColor: 'var(--vb-line-gold)' }}
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <StatusPill label={stepBadge} tone="warning" />
                            <StatusPill label={formatKes(po.totalKes)} tone="gold" />
                            {funds && (
                              <StatusPill
                                label={
                                  funds.sufficient
                                    ? `Cash OK (${formatKes(funds.availableForThisLpoKes)} avail)`
                                    : `Short by ${formatKes(funds.shortfallKes)}`
                                }
                                tone={funds.sufficient ? 'success' : 'danger'}
                              />
                            )}
                            <span
                              className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full"
                              style={{ backgroundColor: 'var(--vb-warning-soft)', color: 'var(--vb-warning)' }}
                            >
                              <Clock className="w-3 h-3" />
                              Waited {formatWaitDuration(po.reviewedAt ?? po.submittedAt ?? po.createdAt)}
                            </span>
                          </div>
                          <p className="text-sm font-bold">
                            {po.poNumber} · {sup?.name ?? 'Supplier'}
                          </p>
                          <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                            Raised by {po.createdBy}
                            {po.financeApprovedByName ? ` · Finance OK (${po.financeApprovedByName})` : ''}
                            {po.managerApprovedByName ? ` · Manager OK (${po.managerApprovedByName})` : ''}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => openGuidedTask('purchases', 'orders_list', po.id)}
                            className="px-4 py-2 rounded-full text-xs font-bold vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            Review &amp; Decide
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}

                  {/* Finance Supplier Bills Waiting Approval / Payment */}
                  {role === 'finance' &&
                    [...pendingSupplierInvoices, ...readyToPayInvoices].map((inv) => {
                      const sup = getSupplier(inv.supplierId);
                      const isPay = inv.status === 'approved';
                      return (
                        <div
                          key={`inv-${inv.id}`}
                          className="vb-card-solid rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                          style={{ borderColor: 'var(--vb-line-gold)' }}
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <StatusPill
                                label={isPay ? 'Step 8 · Pay Approved Bill' : 'Step 8 · Approve Supplier Bill'}
                                tone={isPay ? 'success' : 'warning'}
                              />
                              <StatusPill label={formatKes(inv.amountKes)} tone="gold" />
                            </div>
                            <p className="text-sm font-bold">
                              {inv.voucherNumber} ({inv.supplierInvoiceRef}) · {sup?.name ?? 'Supplier'}
                            </p>
                            <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                              Uploaded by {inv.uploadedByName} · Waited{' '}
                              {formatWaitDuration(inv.submittedAt ?? inv.createdAt)}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => openGuidedTask('purchases', 'invoices_list', inv.id)}
                            className="px-4 py-2 rounded-full text-xs font-bold vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                          >
                            {isPay ? 'Open & Pay' : 'Review Bill'}
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    })}

                  {/* Non-LPO Approvals (Credit Overrides, Wastage > 15 kg, Stock Gain Checks) */}
                  {myPendingApprovals.map((req) => (
                    <div
                      key={req.id}
                      className="vb-card-solid rounded-2xl p-4 space-y-3"
                      style={{ borderColor: 'var(--vb-line-gold)' }}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <StatusPill label={req.metricBadge} tone="gold" />
                            <span
                              className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full"
                              style={{
                                backgroundColor: 'var(--vb-warning-soft)',
                                color: 'var(--vb-warning)',
                              }}
                            >
                              <Clock className="w-3 h-3" />
                              Waited {formatWaitDuration(req.requestedAt)}
                            </span>
                            <span
                              className="text-[11px] uppercase tracking-wider font-semibold"
                              style={{ color: 'var(--vb-text-soft)' }}
                            >
                              {req.requiredRole === 'finance' ? 'Finance / Director' : 'Manager'}
                            </span>
                          </div>
                          <p className="text-sm font-semibold mt-1.5">{req.title}</p>
                          <p className="text-xs mt-0.5" style={{ color: 'var(--vb-text-muted)' }}>
                            {req.subtitle} · Requested by {req.requestedBy}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={inboxBusyId === req.id}
                            onClick={async () => {
                              setInboxBusyId(req.id);
                              try {
                                await resolveApproval(req.id, 'approved');
                              } finally {
                                setInboxBusyId(null);
                              }
                            }}
                            className="px-3.5 py-2 rounded-full text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                            style={{
                              backgroundColor: 'var(--vb-success-soft)',
                              color: 'var(--vb-success)',
                              border: '1px solid rgba(20, 122, 80, 0.28)',
                            }}
                          >
                            <Check className="w-3.5 h-3.5" />
                            {inboxBusyId === req.id ? 'Working...' : 'Approve'}
                          </button>
                          {rejectConfirmId === req.id ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={inboxBusyId === req.id}
                                onClick={async () => {
                                  setInboxBusyId(req.id);
                                  try {
                                    await resolveApproval(req.id, 'rejected');
                                    setRejectConfirmId(null);
                                  } finally {
                                    setInboxBusyId(null);
                                  }
                                }}
                                className="px-3 py-2 rounded-full text-xs font-bold cursor-pointer disabled:opacity-45"
                                style={{
                                  backgroundColor: 'var(--vb-danger)',
                                  color: '#ffffff',
                                }}
                              >
                                {inboxBusyId === req.id ? 'Rejecting...' : 'Confirm Reject'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setRejectConfirmId(null)}
                                className="px-2.5 py-2 rounded-full text-xs font-semibold border cursor-pointer"
                                style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text-muted)' }}
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={inboxBusyId === req.id}
                              onClick={() => setRejectConfirmId(req.id)}
                              className="px-3.5 py-2 rounded-full text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                              style={{
                                backgroundColor: 'var(--vb-danger-soft)',
                                color: 'var(--vb-danger)',
                                border: '1px solid rgba(185, 43, 59, 0.28)',
                              }}
                            >
                              <X className="w-3.5 h-3.5" />
                              Reject
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Finance/Admin Branch P&L OR Operational Order Queue */}
          {roleMeta.canViewCompanyProfit ? (
            <section className="vb-card rounded-[20px] p-5">
              <div className="flex items-center justify-between gap-2 mb-4">
                <div>
                  <h3 className="text-[15px] font-bold tracking-tight">
                    Profitability by Branch &amp; Hub
                  </h3>
                  <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                    Visible exclusively to Finance &amp; Accounts &amp; CEO / Admin
                  </p>
                </div>
                <StatusPill label="Margin Watch" tone="gold" />
              </div>
              <div className="space-y-3">
                {(() => {
                  const maxBranchRev = Math.max(1, ...branchPnl.map((b) => b.revKes));
                  return branchPnl.slice(0, 6).map((row) => (
                    <div key={row.name} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold">{row.name}</span>
                        <span className="tabular-nums font-bold">
                          {formatKes(row.revKes)}{' '}
                          <span style={{ color: 'var(--vb-success)' }}>({row.marginPct}% GP)</span>
                        </span>
                      </div>
                      <div
                        className="h-2.5 rounded-full overflow-hidden"
                        style={{ backgroundColor: 'var(--vb-panel-solid)' }}
                      >
                        <motion.div
                          initial={{ width: 0 }}
                          animate={{ width: `${Math.min(100, (row.revKes / maxBranchRev) * 100)}%` }}
                          transition={{ duration: 0.65 }}
                          className="h-full rounded-full"
                          style={{ background: 'var(--vb-accent-gradient)' }}
                        />
                      </div>
                    </div>
                  ));
                })()}
              </div>
            </section>
          ) : roleMeta.allowedModules.includes('orders') ? (
            <section className="vb-card rounded-[20px] p-5">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-[15px] font-bold tracking-tight">
                    Recent Orders &amp; Balance Checks
                  </h3>
                  <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                    Live orders across Nakuru, Nairobi, Kisumu, Eldoret &amp; Mombasa
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveModule('orders')}
                  className="text-xs font-semibold cursor-pointer hover:underline"
                  style={{ color: 'var(--vb-accent-strong)' }}
                >
                  Manage All
                </button>
              </div>
              <div className="space-y-2.5">
                {orders.slice(0, 4).map((ord) => {
                  const cust = getCustomer(ord.customerId);
                  const meta = ORDER_STATUS_META[ord.status];
                  return (
                    <div
                      key={ord.id}
                      className="vb-card-solid p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <p className="font-bold">
                          {ord.orderNumber} · {cust?.name}
                        </p>
                        <p style={{ color: 'var(--vb-text-muted)' }}>
                          {ord.items.reduce((s, i) => s + i.weightKg, 0)} kg · {formatKes(ord.totalKes)}
                          {cust && cust.overdueDays > 30 ? ' · >30d OVERDUE LOCK' : ''}
                        </p>
                      </div>
                      <StatusPill label={meta.label} tone={meta.tone} />
                    </div>
                  );
                })}
              </div>
            </section>
          ) : (
            <section className="vb-card rounded-[20px] p-5">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-[15px] font-bold tracking-tight">
                    Deliveries Received (GRN)
                  </h3>
                  <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                    Physical intake batches logged at cold-room dock
                  </p>
                </div>
                {roleMeta.allowedModules.includes('purchases') && (
                  <button
                    type="button"
                    onClick={() => setActiveModule('purchases')}
                    className="text-xs font-semibold cursor-pointer hover:underline"
                    style={{ color: 'var(--vb-accent-strong)' }}
                  >
                    Open Sourcing
                  </button>
                )}
              </div>
              <div className="space-y-2.5">
                {purchaseOrders.slice(0, 4).map((po) => (
                  <div
                    key={po.id}
                    className="vb-card-solid p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <p className="font-bold">{po.poNumber}</p>
                      <p style={{ color: 'var(--vb-text-muted)' }}>
                        Expected {po.expectedDate} · {po.items.reduce((s, i) => s + i.orderedKg, 0)} kg
                      </p>
                    </div>
                    <StatusPill label={po.status.replace(/_/g, ' ')} tone="gold" />
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>

        {/* Right 5 cols */}
        <div className="xl:col-span-5 space-y-5">
          {roleMeta.allowedModules.includes('stock') && (
            <section className="vb-card rounded-[20px] p-5">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-[15px] font-bold tracking-tight">Store Stock Bays</h3>
                  <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                    Active inventory weight across storage locations
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveModule('stock')}
                  className="text-xs font-semibold cursor-pointer hover:underline"
                  style={{ color: 'var(--vb-accent-strong)' }}
                >
                  View Store
                </button>
              </div>

              <div className="space-y-3">
                {coldRooms.slice(0, 4).map((cr) => {
                  const bayBatches = stockBatches.filter(
                    (b) => b.coldRoomId === cr.id && b.locationStage !== 'PRODUCTION' && b.remainingKg > 0
                  );
                  const roomKg = bayBatches.reduce((s, b) => s + b.remainingKg, 0);
                  return (
                    <div
                      key={cr.id}
                      className="vb-card-solid p-3.5 flex items-center justify-between gap-2"
                    >
                      <div>
                        <p className="text-xs font-bold">{cr.name}</p>
                        <p className="text-[11px]" style={{ color: 'var(--vb-text-muted)' }}>
                          {bayBatches.length} active batch(es)
                        </p>
                      </div>
                      <p className="text-sm font-bold tabular-nums" style={{ color: 'var(--vb-gold)' }}>
                        {formatKg(roomKg, 0)}
                      </p>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {roleMeta.allowedModules.includes('audit') && (
            <section className="vb-card rounded-[20px] p-5">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-[15px] font-bold tracking-tight">Recent Activity (Admin)</h3>
                <span className="text-[11px] font-semibold" style={{ color: 'var(--vb-accent-strong)' }}>
                  {auditLog.length} events
                </span>
              </div>
              <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
                {auditLog.slice(0, 6).map((entry) => (
                  <div key={entry.id} className="vb-card-solid p-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold" style={{ color: 'var(--vb-accent-strong)' }}>
                        {entry.action}
                      </span>
                      <span className="text-[10px]" style={{ color: 'var(--vb-text-soft)' }}>
                        {formatNairobiTime(entry.timestamp)}
                      </span>
                    </div>
                    <p className="mt-1 leading-relaxed">{entry.summary}</p>
                    <p className="text-[11px] mt-1" style={{ color: 'var(--vb-text-muted)' }}>
                      By {entry.actorName} · {entry.oldValue} → {entry.newValue}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
