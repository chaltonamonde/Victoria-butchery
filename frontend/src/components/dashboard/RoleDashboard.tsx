import { motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowUpRight,
  BadgeCheck,
  Check,
  CreditCard,
  DollarSign,
  Factory,
  Lock,
  Package,
  ShieldAlert,
  ShoppingBag,
  Snowflake,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import { useVictoriaStore } from '../../store/storeContext';
import {
  daysUntil,
  formatKes,
  formatKg,
  formatNairobiTime,
  ORDER_STATUS_META,
} from '../../utils/formatters';
import { AnimatedNumber } from '../ui/AnimatedNumber';
import { ColdRoomSparkline, StatusPill } from '../ui/MotionPrimitives';
import { SupplyChainPulse } from './SupplyChainPulse';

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
    processingRuns,
    suppliers,
    purchaseOrders,
    approvals,
    auditLog,
    resolveApproval,
    setActiveModule,
    getCustomer,
    getProduct,
  } = useVictoriaStore();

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
  const avgYieldPct =
    processingRuns.length > 0
      ? processingRuns.reduce((s, r) => s + r.yieldPercent, 0) / processingRuns.length
      : 0;

  // Simulated branch P&L breakdown (strictly visible only to Finance & Admin!)
  const branchPnl = [
    { name: 'Nakuru Plant & Flagship', revKes: 1985000, marginPct: 24.8 },
    { name: 'Nairobi CBD & Kilimani', revKes: 2420000, marginPct: 22.1 },
    { name: 'Mombasa Coastal Hub', revKes: 1180000, marginPct: 20.4 },
    { name: 'Kisumu & Eldoret Depots', revKes: 940000, marginPct: 19.6 },
  ];
  const companyGrossProfitKes = 1482400;

  const expiringBatches = stockBatches.filter((b) => daysUntil(b.expiryDate) <= 4 && b.remainingKg > 0);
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

  // Role-specific KPI cards (strictly enforces role visibility!)
  const kpiCards = (() => {
    if (role === 'finance' || role === 'admin') {
      return [
        {
          label: role === 'admin' ? 'Company Gross Profit (MTD)' : 'Net Gross Margin (MTD)',
          value: companyGrossProfitKes,
          format: (v: number) => formatKes(v),
          sub: '22.7% avg across Nakuru & 4 branches',
          icon: TrendingUp,
          tone: 'gold' as const,
        },
        {
          label: 'Customer Receivables',
          value: totalReceivablesKes,
          format: (v: number) => formatKes(v),
          sub: `${customers.filter((c) => c.overdueDays > 30).length} account >30d hard-locked`,
          icon: Wallet,
          tone: 'warning' as const,
        },
        {
          label: 'Supplier Payables',
          value: totalPayablesKes,
          format: (v: number) => formatKes(v),
          sub: `${suppliers.length} Rift Valley livestock suppliers`,
          icon: DollarSign,
          tone: 'info' as const,
        },
        {
          label: 'Cold-Room Stock Valuation',
          value: totalStockValueKes,
          format: (v: number) => formatKes(v),
          sub: `${formatKg(totalColdKg, 0)} chilled & frozen inventory`,
          icon: Snowflake,
          tone: 'success' as const,
        },
      ];
    }

    if (role === 'ops') {
      return [
        {
          label: 'Nakuru & Branch Stock On Hand',
          value: totalColdKg,
          format: (v: number) => formatKg(v, 0),
          sub: `${formatKg(totalReservedKg, 0)} reserved for active orders`,
          icon: Snowflake,
          tone: 'gold' as const,
        },
        {
          label: 'Average Cutting Yield',
          value: avgYieldPct,
          format: (v: number) => `${v.toFixed(1)}%`,
          sub: `${processingRuns.length} logged runs at Nakuru Plant`,
          icon: Factory,
          tone: 'success' as const,
        },
        {
          label: 'Active Orders Queue',
          value: orders.filter((o) => o.status !== 'delivered' && o.status !== 'cancelled').length,
          format: (v: number) => `${Math.round(v)} Orders`,
          sub: `${orders.filter((o) => o.status === 'pending_credit_override').length} held on credit`,
          icon: ShoppingBag,
          tone: 'warning' as const,
        },
        {
          label: 'Batches Expiring <= 4 Days',
          value: expiringBatches.length,
          format: (v: number) => `${Math.round(v)} Batches`,
          sub: 'FEFO priority dispatch recommended',
          icon: AlertTriangle,
          tone: 'danger' as const,
        },
      ];
    }

    if (role === 'procurement') {
      return [
        {
          label: 'Pending POs Value',
          value: purchaseOrders
            .filter((p) => p.status !== 'received' && p.status !== 'rejected')
            .reduce((s, p) => s + p.totalKes, 0),
          format: (v: number) => formatKes(v),
          sub: `${purchaseOrders.filter((p) => p.status === 'pending_finance_approval').length} awaiting Finance (>KSh 250k)`,
          icon: Package,
          tone: 'gold' as const,
        },
        {
          label: 'Reorder Alerts',
          value: lowStockProducts.length,
          format: (v: number) => `${Math.round(v)} Cuts Low`,
          sub: 'Below Nakuru safety stock threshold',
          icon: AlertTriangle,
          tone: 'warning' as const,
        },
        {
          label: 'Raw Carcass Stock',
          value: stockBatches
            .filter((b) => getProduct(b.productId)?.isRawInput)
            .reduce((s, b) => s + b.remainingKg, 0),
          format: (v: number) => formatKg(v, 0),
          sub: 'Beef sides, Baringo goats & Dorper lamb',
          icon: Snowflake,
          tone: 'success' as const,
        },
        {
          label: 'Active Suppliers',
          value: suppliers.length,
          format: (v: number) => `${Math.round(v)} Partners`,
          sub: 'Nakuru, Naivasha, Baringo & Eldoret',
          icon: BadgeCheck,
          tone: 'info' as const,
        },
      ];
    }

    // Cashier
    return [
      {
        label: 'Orders Ready / Awaiting Release',
        value: orders.filter((o) => o.status === 'approved' || o.status === 'packing').length,
        format: (v: number) => `${Math.round(v)} Orders`,
        sub: 'Check customer balance before release',
        icon: ShoppingBag,
        tone: 'gold' as const,
      },
      {
        label: 'Overdue Locked Accounts',
        value: customers.filter((c) => c.overdueDays > 30).length,
        format: (v: number) => `${Math.round(v)} Hard-Locked`,
        sub: '>30 days overdue — cash/M-Pesa only',
        icon: Lock,
        tone: 'danger' as const,
      },
      {
        label: 'Active Order Book Today',
        value: totalOrderBookKes,
        format: (v: number) => formatKes(v),
        sub: 'Includes VAT on value-added packs',
        icon: CreditCard,
        tone: 'info' as const,
      },
      {
        label: 'Branches Connected',
        value: branches.length,
        format: (v: number) => `${Math.round(v)} Locations`,
        sub: 'Nakuru, Nairobi, Kisumu, Eldoret, Mombasa',
        icon: BadgeCheck,
        tone: 'success' as const,
      },
    ];
  })();

  return (
    <div className="space-y-6">
      {/* Nakuru Plant Hero Strip */}
      <section className="vb-card-gold rounded-2xl overflow-hidden relative">
        <div className="grid grid-cols-1 lg:grid-cols-12">
          <div className="lg:col-span-8 p-6 flex flex-col justify-between gap-4 relative z-10">
            <div className="flex flex-wrap items-center gap-2">
              <StatusPill label="Nakuru Central Processing Plant" tone="gold" pulse />
              <StatusPill
                label={`${branches.length} Kenyan Branches Connected`}
                tone="info"
              />
              {!roleMeta.canViewCompanyProfit && (
                <StatusPill label="Finance P&L Restricted for Role" tone="neutral" />
              )}
            </div>
            <div>
              <h2 className="font-display text-2xl sm:text-3xl font-semibold leading-snug">
                Karibu, {roleMeta.userName}
              </h2>
              <p className="text-sm mt-1 max-w-2xl" style={{ color: 'var(--vb-text-muted)' }}>
                {role === 'ops' &&
                  'Manage Nakuru cutting runs, cold-room integrity, dispatch queues, and wastage approvals (>15 kg). Company-wide profit figures remain hidden per policy.'}
                {role === 'finance' &&
                  'Review Nakuru & branch margins, approve Purchase Orders > KSh 250,000, authorize credit overrides, and track receivables. Stock/orders are read-only.'}
                {role === 'procurement' &&
                  'Monitor Rift Valley livestock sourcing, raise Purchase Orders, log cold-intake GRNs, and watch reorder alerts.'}
                {role === 'cashier' &&
                  'Verify customer balances before dispatch release, process quick counter orders, and protect against >30-day overdue accounts.'}
                {role === 'admin' &&
                  'Complete executive command across Nakuru HQ Plant, 4 regional depots, cold-chain yields, approvals, P&L, and immutable audit history.'}
              </p>
            </div>
            <div className="flex flex-wrap gap-2.5 pt-1">
              {roleMeta.allowedModules.includes('orders') && (
                <button
                  type="button"
                  onClick={() => setActiveModule('orders')}
                  className="px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-transform hover:scale-[1.01]"
                  style={{ backgroundColor: 'var(--vb-wine)', color: '#f4e8dc' }}
                >
                  Open Orders Queue
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              )}
              {roleMeta.allowedModules.includes('stock') && (
                <button
                  type="button"
                  onClick={() => setActiveModule('stock')}
                  className="px-4 py-2 rounded-xl text-xs font-semibold border inline-flex items-center gap-1.5 cursor-pointer"
                  style={{
                    borderColor: 'var(--vb-line-gold)',
                    backgroundColor: 'var(--vb-gold-soft)',
                    color: 'var(--vb-gold-bright)',
                  }}
                >
                  Inspect Cold Rooms
                </button>
              )}
              {roleMeta.allowedModules.includes('purchases') && (
                <button
                  type="button"
                  onClick={() => setActiveModule('purchases')}
                  className="px-4 py-2 rounded-xl text-xs font-semibold border inline-flex items-center gap-1.5 cursor-pointer"
                  style={{
                    borderColor: 'var(--vb-line)',
                    color: 'var(--vb-text)',
                  }}
                >
                  Suppliers &amp; POs
                </button>
              )}
            </div>
          </div>

          <div className="lg:col-span-4 relative min-h-[190px] lg:min-h-full">
            <img
              src="./images/nakuru-plant.jpg"
              alt="Victoria Butchery Nakuru Central Processing Plant & Cold Rooms"
              className="absolute inset-0 w-full h-full object-cover"
            />
            <div
              className="absolute inset-0"
              style={{
                background:
                  'linear-gradient(90deg, var(--vb-panel) 0%, rgba(26,13,18,0.28) 55%, rgba(26,13,18,0.68) 100%)',
              }}
            />
            <div className="relative z-10 h-full p-5 flex flex-col justify-end items-end text-right">
              <div
                className="px-3 py-2 rounded-xl backdrop-blur-md border text-xs"
                style={{
                  backgroundColor: 'rgba(26, 13, 18, 0.78)',
                  borderColor: 'var(--vb-line-gold)',
                  color: '#f4e8dc',
                }}
              >
                <p className="font-semibold" style={{ color: '#e7c27c' }}>
                  Nakuru Chiller A1 · +1.4°C
                </p>
                <p className="text-[11px] opacity-85">5 Cold Rooms Online · FEFO Active</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Animated KPI Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {kpiCards.map((card, i) => {
          const Icon = card.icon;
          return (
            <motion.div
              key={card.label}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.05 }}
              className="vb-card vb-card-interactive rounded-2xl p-5"
            >
              <div className="flex items-start justify-between gap-3">
                <p className="text-xs font-medium" style={{ color: 'var(--vb-text-muted)' }}>
                  {card.label}
                </p>
                <div
                  className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border"
                  style={{
                    backgroundColor: 'var(--vb-gold-soft)',
                    borderColor: 'var(--vb-line-gold)',
                    color: 'var(--vb-gold)',
                  }}
                >
                  <Icon className="w-4 h-4" />
                </div>
              </div>
              <p className="font-display text-2xl sm:text-[26px] font-bold mt-2.5 leading-tight">
                <AnimatedNumber value={card.value} formatter={card.format} />
              </p>
              <p className="text-xs mt-1.5" style={{ color: 'var(--vb-text-soft)' }}>
                {card.sub}
              </p>
            </motion.div>
          );
        })}
      </section>

      {/* Live 9-stage supply chain */}
      <SupplyChainPulse />

      {/* Main Split Grid: Approvals & Role Specifics */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Left 7 cols */}
        <div className="xl:col-span-7 space-y-6">
          {/* Actionable Approval Queue */}
          <section className="vb-card rounded-2xl p-5">
            <div className="flex items-center justify-between gap-3 mb-4">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-5 h-5" style={{ color: 'var(--vb-gold)' }} />
                <div>
                  <h3 className="font-display text-lg font-semibold">
                    Manager Approval Inbox
                  </h3>
                  <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                    POs &gt; KSh 250k, Credit Overrides &amp; Wastage &gt; 15 kg
                  </p>
                </div>
              </div>
              <StatusPill
                label={`${myPendingApprovals.length} Actionable`}
                tone={myPendingApprovals.length > 0 ? 'warning' : 'success'}
              />
            </div>

            {pendingApprovals.length === 0 ? (
              <div
                className="rounded-xl p-6 text-center border text-sm"
                style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text-muted)' }}
              >
                All pending approvals are resolved. Zero blocked workflows.
              </div>
            ) : (
              <div className="space-y-3">
                {pendingApprovals.map((req) => {
                  const canAct =
                    role === 'admin' ||
                    (req.requiredRole === 'finance' && role === 'finance') ||
                    (req.requiredRole === 'ops' && role === 'ops');

                  return (
                    <div
                      key={req.id}
                      className="rounded-xl p-4 border flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      style={{
                        backgroundColor: 'var(--vb-bg-elevated)',
                        borderColor: canAct ? 'var(--vb-line-gold)' : 'var(--vb-line)',
                      }}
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

                      {canAct ? (
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => resolveApproval(req.id, 'approved')}
                            className="px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                            style={{
                              backgroundColor: 'var(--vb-success-soft)',
                              color: 'var(--vb-success)',
                              border: '1px solid rgba(70,196,134,0.35)',
                            }}
                          >
                            <Check className="w-3.5 h-3.5" />
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => resolveApproval(req.id, 'rejected')}
                            className="px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                            style={{
                              backgroundColor: 'var(--vb-danger-soft)',
                              color: 'var(--vb-danger)',
                              border: '1px solid rgba(228,93,106,0.35)',
                            }}
                          >
                            <X className="w-3.5 h-3.5" />
                            Reject
                          </button>
                        </div>
                      ) : (
                        <StatusPill
                          label={`Awaiting ${req.requiredRole === 'finance' ? 'Finance' : 'Ops'}`}
                          tone="neutral"
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Finance/Admin Branch P&L OR Operational Order Snapshot */}
          {roleMeta.canViewCompanyProfit ? (
            <section className="vb-card rounded-2xl p-5">
              <div className="flex items-center justify-between gap-2 mb-4">
                <div>
                  <h3 className="font-display text-lg font-semibold">
                    Profitability by Branch &amp; Hub
                  </h3>
                  <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                    Visible exclusively to Finance Manager &amp; Owner/Admin
                  </p>
                </div>
                <StatusPill label="Margin Watch" tone="gold" />
              </div>
              <div className="space-y-3">
                {branchPnl.map((row) => (
                  <div key={row.name} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium">{row.name}</span>
                      <span className="tabular-nums font-semibold">
                        {formatKes(row.revKes)}{' '}
                        <span style={{ color: 'var(--vb-success)' }}>({row.marginPct}% GP)</span>
                      </span>
                    </div>
                    <div
                      className="h-2 rounded-full overflow-hidden"
                      style={{ backgroundColor: 'var(--vb-bg-elevated)' }}
                    >
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${Math.min(100, (row.revKes / 2500000) * 100)}%` }}
                        transition={{ duration: 0.7 }}
                        className="h-full rounded-full"
                        style={{
                          background: 'linear-gradient(90deg, var(--vb-wine), var(--vb-gold))',
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ) : (
            <section className="vb-card rounded-2xl p-5">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="font-display text-lg font-semibold">
                    Active Dispatch &amp; Balance Check Queue
                  </h3>
                  <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                    Live orders across Nakuru, Nairobi, Kisumu, Eldoret &amp; Mombasa
                  </p>
                </div>
                {roleMeta.allowedModules.includes('orders') && (
                  <button
                    type="button"
                    onClick={() => setActiveModule('orders')}
                    className="text-xs font-semibold cursor-pointer hover:underline"
                    style={{ color: 'var(--vb-gold)' }}
                  >
                    Manage All
                  </button>
                )}
              </div>
              <div className="space-y-2.5">
                {orders.slice(0, 4).map((ord) => {
                  const cust = getCustomer(ord.customerId);
                  const meta = ORDER_STATUS_META[ord.status];
                  return (
                    <div
                      key={ord.id}
                      className="p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-xs"
                      style={{
                        backgroundColor: 'var(--vb-bg-elevated)',
                        borderColor: 'var(--vb-line)',
                      }}
                    >
                      <div>
                        <p className="font-semibold">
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
          )}
        </div>

        {/* Right 5 cols: Cold-Room Telemetry + Live Audit Stream */}
        <div className="xl:col-span-5 space-y-6">
          <section className="vb-card rounded-2xl p-5">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="font-display text-lg font-semibold">Cold-Room Telemetry</h3>
                <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                  Nakuru Plant &amp; Nairobi Transit sensors
                </p>
              </div>
              <StatusPill label="Live Pulse" tone="success" pulse />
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
                    className="p-3.5 rounded-xl border"
                    style={{
                      backgroundColor: 'var(--vb-bg-elevated)',
                      borderColor: isOptimal ? 'var(--vb-line)' : 'rgba(234,179,73,0.45)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold">{cr.name}</p>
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

          {/* Live Audit Trail Feed */}
          <section className="vb-card rounded-2xl p-5">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-display text-lg font-semibold">Live Audit Trail</h3>
              <span className="text-[11px]" style={{ color: 'var(--vb-gold)' }}>
                {auditLog.length} events
              </span>
            </div>
            <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
              {auditLog.slice(0, 6).map((entry) => (
                <div
                  key={entry.id}
                  className="p-3 rounded-xl border text-xs"
                  style={{
                    backgroundColor: 'var(--vb-bg-elevated)',
                    borderColor: 'var(--vb-line)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold" style={{ color: 'var(--vb-gold)' }}>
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
        </div>
      </div>
    </div>
  );
}
