import { motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  Building2,
  Check,
  ChevronRight,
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
import { useMemo, useState } from 'react';
import { useVictoriaStore } from '../../store/storeContext';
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
  ColdRoomSparkline,
  MiniBarChart,
  MiniDotLineChart,
  MiniRangeChart,
  SegmentedGauge,
  StatusPill,
} from '../ui/MotionPrimitives';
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
    deliveries,
    processingRuns,
    suppliers,
    purchaseOrders,
    approvals,
    auditLog,
    wastageAdjustments,
    pnlSummary,
    resolveApproval,
    setActiveModule,
    openDocument,
    getCustomer,
    getBranch,
    getProduct,
  } = useVictoriaStore();

  const [selectedOrderId, setSelectedOrderId] = useState<string>('');
  const [mapZoom, setMapZoom] = useState<1 | 1.15>(1);

  const totalColdKg = stockBatches.reduce((s, b) => s + b.remainingKg, 0);
  const totalCapacityKg = coldRooms.reduce((s, c) => s + c.capacityKg, 0);
  const coldFillPct = totalCapacityKg > 0 ? Math.min(100, (totalColdKg / totalCapacityKg) * 100) : 0;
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
  const avgYieldPct =
    processingRuns.length > 0
      ? processingRuns.reduce((s, r) => s + r.yieldPercent, 0) / processingRuns.length
      : coldFillPct;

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

  const pendingApprovals = approvals.filter((a) => a.status === 'pending');
  const myPendingApprovals = pendingApprovals.filter(
    (a) => role === 'admin' || a.requiredRole === role
  );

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
          label: 'Cold-Room Stock Value',
          value: totalStockValueKes,
          format: (v: number) => formatKes(v),
          sub: `${formatKg(totalColdKg, 0)} chilled & frozen`,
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
          label: 'Average Cutting Yield',
          value: avgYieldPct,
          format: (v: number) => `${v.toFixed(1)}%`,
          sub: `${processingRuns.length} de-boning run(s)`,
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

    if (role === 'procurement') {
      return [
        {
          label: 'Open Supplier Orders',
          value: purchaseOrders
            .filter((p) => p.status !== 'received' && p.status !== 'rejected')
            .reduce((s, p) => s + p.totalKes, 0),
          format: (v: number) => formatKes(v),
          sub: `${purchaseOrders.filter((p) => p.status === 'pending_finance_approval').length} waiting Finance (>250k)`,
          icon: Package,
          chart: 'bar' as const,
        },
        {
          label: 'Reorder Alerts',
          value: lowStockProducts.length,
          format: (v: number) => `${Math.round(v)} Cuts Low`,
          sub: 'Below Nakuru safety threshold',
          icon: AlertTriangle,
          chart: 'range' as const,
        },
        {
          label: 'Raw Carcass Stock',
          value: stockBatches
            .filter((b) => getProduct(b.productId)?.isRawInput)
            .reduce((s, b) => s + b.remainingKg, 0),
          format: (v: number) => formatKg(v, 0),
          sub: 'Beef sides, Baringo goats & Dorper',
          icon: Snowflake,
          chart: 'dot' as const,
        },
        {
          label: 'Active Suppliers',
          value: suppliers.length,
          format: (v: number) => `${Math.round(v)} Partners`,
          sub: 'Nakuru, Naivasha, Baringo & Eldoret',
          icon: BadgeCheck,
          chart: 'bar' as const,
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
      label: 'Packing',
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
      return [
        {
          step: 'Step 1',
          title: 'Take Counter Sale (POS)',
          hint: 'Ring up walk-in buyers in Cash or M-Pesa',
          target: 'payments',
          icon: ShoppingBag,
        },
        {
          step: 'Step 2',
          title: 'Check Balance Before Loading',
          hint: 'Verify arrears & send M-Pesa phone prompt',
          target: 'payments',
          icon: Wallet,
        },
        {
          step: 'Step 3',
          title: 'See Who Owes Money',
          hint: 'Check credit limits & overdue >30d locks',
          target: 'customers',
          icon: Building2,
        },
        {
          step: 'Step 4',
          title: 'View Customer Orders',
          hint: 'See packed orders waiting for release',
          target: 'orders',
          icon: FileText,
        },
      ];
    }
    if (role === 'procurement') {
      return [
        {
          step: 'Step 1',
          title: 'Order From Supplier',
          hint: 'Create a purchase order for cattle, goats, or cuts',
          target: 'purchases',
          icon: Package,
        },
        {
          step: 'Step 2',
          title: 'Receive Delivery (GRN)',
          hint: 'Log arriving meat weights into cold rooms',
          target: 'purchases',
          icon: Truck,
        },
        {
          step: 'Step 3',
          title: 'Check Low Stock Alerts',
          hint: `${lowStockProducts.length} cut(s) below reorder target`,
          target: 'stock',
          icon: Snowflake,
          badge: lowStockProducts.length > 0 ? `${lowStockProducts.length} low` : undefined,
        },
        {
          step: 'Step 4',
          title: 'Inspect Fridge Rooms',
          hint: 'Review free chilled & frozen carcass stock',
          target: 'stock',
          icon: Scale,
        },
      ];
    }
    if (role === 'ops') {
      return [
        {
          step: 'Step 1',
          title: 'Weigh & Pack Orders',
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
          title: 'Check Fridges & Temps',
          hint: 'Log fridge temps & check expiring batches',
          target: 'stock',
          icon: Snowflake,
        },
        {
          step: 'Step 4',
          title: 'Cut Carcasses',
          hint: 'Record meat cutting & packed tray yields',
          target: 'processing',
          icon: Factory,
        },
      ];
    }
    if (role === 'finance') {
      return [
        {
          step: 'Step 1',
          title: 'Approve Waiting Requests',
          hint: 'Clear large POs & customer credit overrides',
          target: 'approvals',
          icon: ShieldAlert,
          badge: myPendingApprovals.length > 0 ? `${myPendingApprovals.length} waiting` : undefined,
        },
        {
          step: 'Step 2',
          title: 'Check Customer Credit',
          hint: 'Review balances, >30d locks & price tiers',
          target: 'customers',
          icon: Building2,
        },
        {
          step: 'Step 3',
          title: 'Match M-Pesa & Receipts',
          hint: 'Verify Paybill slips & recorded payments',
          target: 'payments',
          icon: Wallet,
        },
        {
          step: 'Step 4',
          title: 'Profit & Daily Reports',
          hint: 'Record expenses & download Excel / PDFs',
          target: 'reports',
          icon: FileText,
        },
      ];
    }
    return [
      {
        step: 'Step 1',
        title: 'Approve Waiting Items',
        hint: 'Clear credit overrides, POs & wastage requests',
        target: 'approvals',
        icon: ShieldAlert,
        badge: myPendingApprovals.length > 0 ? `${myPendingApprovals.length} waiting` : undefined,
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
        title: 'Check Fridges & Stock',
        hint: 'Monitor cold rooms, batches & temp alerts',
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

  return (
    <div className="space-y-5">
      {/* Start Here: Plain-English Role Quick Tasks */}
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
                  <p className="text-sm font-bold tabular-nums">
                    +
                    {featuredDispatch
                      ? featuredDispatch.coldBoxTempC
                      : coldRooms[0]?.currentTempC ?? 1.4}
                    °C
                  </p>
                  <p className="text-[11px] mt-0.5" style={{ color: 'var(--vb-text-soft)' }}>
                    Chiller Temp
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
                  {roleMeta.allowedModules.includes('processing') && processingRuns.length > 0
                    ? 'Carcass Cutting Yield'
                    : 'Fridge Space Used'}
                </h2>
                <div className="flex items-center gap-3 text-[11px]" style={{ color: 'var(--vb-text-muted)' }}>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full" style={{ backgroundColor: 'var(--vb-text)' }} />
                    {roleMeta.allowedModules.includes('processing') && processingRuns.length > 0
                      ? 'Yield'
                      : 'Stocked'}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full" style={{ backgroundColor: 'var(--vb-accent)' }} />
                    Cold Fill
                  </span>
                </div>
              </div>

              <SegmentedGauge
                valuePct={roleMeta.allowedModules.includes('processing') ? avgYieldPct : coldFillPct}
                centerLabel={`${(roleMeta.allowedModules.includes('processing') ? avgYieldPct : coldFillPct).toFixed(1)}%`}
                subLabel={
                  roleMeta.allowedModules.includes('processing') && processingRuns.length > 0
                    ? 'cut yield avg'
                    : 'cold capacity'
                }
              />

              <div className="flex items-center justify-between text-xs pt-1" style={{ color: 'var(--vb-text-muted)' }}>
                <span>Cold storage occupied: {Math.round(coldFillPct)}%</span>
                {roleMeta.allowedModules.includes('processing') && (
                  <button
                    type="button"
                    onClick={() => setActiveModule('processing')}
                    className="font-semibold hover:underline cursor-pointer"
                    style={{ color: 'var(--vb-accent-strong)' }}
                  >
                    Cutting Runs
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
                label={`Chiller A1: +${coldRooms[0]?.currentTempC ?? 1.4}°C`}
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
          {(role === 'admin' || role === 'finance' || myPendingApprovals.length > 0) && (
            <section id="dashboard-approvals" className="vb-card rounded-[20px] p-5">
              <div className="flex items-center justify-between gap-3 mb-4">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-full vb-icon-circle flex items-center justify-center shrink-0">
                    <ShieldAlert className="w-4 h-4" strokeWidth={1.65} />
                  </div>
                  <div>
                    <h3 className="text-[15px] font-bold tracking-tight">Waiting for Approval</h3>
                    <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                      {role === 'finance'
                        ? 'Supplier orders > KSh 250k, credit overrides, wastage > 15 kg & stock gains'
                        : role === 'ops'
                          ? 'Operations items routed for review'
                          : 'Supplier orders > KSh 250k, credit overrides, wastage > 15 kg & stock gains'}
                    </p>
                  </div>
                </div>
                <StatusPill
                  label={`${myPendingApprovals.length} For You`}
                  tone={myPendingApprovals.length > 0 ? 'warning' : 'success'}
                />
              </div>

              {myPendingApprovals.length === 0 ? (
                <div
                  className="vb-card-solid rounded-2xl p-6 text-center text-sm"
                  style={{ color: 'var(--vb-text-muted)' }}
                >
                  All pending approvals for your role are resolved.
                </div>
              ) : (
                <div className="space-y-3">
                  {myPendingApprovals.map((req) => (
                    <div
                      key={req.id}
                      className="vb-card-solid rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      style={{ borderColor: 'var(--vb-line-gold)' }}
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <StatusPill label={req.metricBadge} tone="gold" />
                          <span
                            className="text-[11px] uppercase tracking-wider font-semibold"
                            style={{ color: 'var(--vb-text-soft)' }}
                          >
                            Requires {req.requiredRole === 'finance' ? 'Finance Manager' : 'Ops Manager'}
                          </span>
                        </div>
                        <p className="text-sm font-semibold mt-1.5">{req.title}</p>
                        <p className="text-xs mt-0.5" style={{ color: 'var(--vb-text-muted)' }}>
                          {req.subtitle} · Requested by {req.requestedBy}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => void resolveApproval(req.id, 'approved')}
                          className="px-3.5 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                          style={{
                            backgroundColor: 'var(--vb-success-soft)',
                            color: 'var(--vb-success)',
                            border: '1px solid rgba(20, 122, 80, 0.28)',
                          }}
                        >
                          <Check className="w-3.5 h-3.5" />
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => void resolveApproval(req.id, 'rejected')}
                          className="px-3.5 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                          style={{
                            backgroundColor: 'var(--vb-danger-soft)',
                            color: 'var(--vb-danger)',
                            border: '1px solid rgba(185, 43, 59, 0.28)',
                          }}
                        >
                          <X className="w-3.5 h-3.5" />
                          Reject
                        </button>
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
                    Visible exclusively to Finance Manager &amp; Owner/Admin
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
                <button
                  type="button"
                  onClick={() => setActiveModule('purchases')}
                  className="text-xs font-semibold cursor-pointer hover:underline"
                  style={{ color: 'var(--vb-accent-strong)' }}
                >
                  Open Sourcing
                </button>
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
                  <h3 className="text-[15px] font-bold tracking-tight">Fridge Temperatures</h3>
                  <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                    Latest temperature checks across cold rooms
                  </p>
                </div>
                <StatusPill label="Live" tone="success" pulse />
              </div>

              <div className="space-y-3">
                {coldRooms.slice(0, 4).map((cr) => {
                  const roomKg = stockBatches
                    .filter((b) => b.coldRoomId === cr.id)
                    .reduce((s, b) => s + b.remainingKg, 0);
                  const isOptimal = cr.status === 'optimal';
                  return (
                    <div
                      key={cr.id}
                      className="vb-card-solid p-3.5"
                      style={{
                        borderColor: isOptimal ? 'var(--vb-line)' : 'rgba(154, 91, 0, 0.38)',
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="text-xs font-bold">{cr.name}</p>
                          <p className="text-[11px]" style={{ color: 'var(--vb-text-muted)' }}>
                            {formatKg(roomKg, 0)} / {formatKg(cr.capacityKg, 0)} · {cr.humidityPct}% RH
                          </p>
                        </div>
                        <div className="text-right">
                          <p
                            className="text-sm font-bold tabular-nums"
                            style={{ color: isOptimal ? 'var(--vb-success)' : 'var(--vb-warning)' }}
                          >
                            {cr.currentTempC > 0 ? `+${cr.currentTempC}` : cr.currentTempC}°C
                          </p>
                          <p className="text-[10px]" style={{ color: 'var(--vb-text-soft)' }}>
                            Target {cr.targetTempC > 0 ? `+${cr.targetTempC}` : cr.targetTempC}°C
                          </p>
                        </div>
                      </div>
                      <div className="mt-1">
                        <ColdRoomSparkline
                          targetTempC={cr.targetTempC}
                          currentTempC={cr.currentTempC}
                          isOptimal={isOptimal}
                        />
                      </div>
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
