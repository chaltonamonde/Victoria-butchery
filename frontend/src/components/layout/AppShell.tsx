import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight,
  BarChart3,
  Bell,
  Building2,
  ChevronRight,
  Compass,
  CreditCard,
  Factory,
  History,
  KeyRound,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Moon,
  PackageCheck,
  Plus,
  RotateCcw,
  Server,
  ShoppingCart,
  Snowflake,
  Store,
  Sun,
  Truck,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useVictoriaStore } from '../../store/storeContext';
import type { ModuleId } from '../../types/domain';
import { ChangePasswordModal } from '../auth/ChangePasswordModal';
import { LiveLoginModal } from '../auth/LiveLoginModal';
import { VICTORIA_BRAND } from '../brand/brandConstants';
import { VictoriaCrest } from '../brand/VictoriaCrest';
import { SkeletonDashboard, StatusPill, ToastStack } from '../ui/MotionPrimitives';

interface NavItem {
  id: ModuleId;
  label: string;
  shortHint: string;
  summary: string;
  stepsHint: string;
  nextAction?: { label: string; module: ModuleId };
  icon: LucideIcon;
}

const NAV_ITEMS: NavItem[] = [
  {
    id: 'dashboard',
    label: 'Home',
    shortHint: 'Tasks & today',
    summary: 'Your starting point — pending tasks, quick shortcuts, and today’s status',
    stepsHint: 'Pick any quick task below to jump straight to what you need.',
    icon: LayoutDashboard,
  },
  {
    id: 'orders',
    label: 'Orders',
    shortHint: 'Take & weigh',
    summary: 'Create customer orders, enter scale weights, print invoices, and send orders',
    stepsHint: '1. Click "New Order" → 2. Enter actual scale weight → 3. Click "Send Order & Make Invoice"',
    nextAction: { label: 'Send Truck', module: 'deliveries' },
    icon: ShoppingCart,
  },
  {
    id: 'stock',
    label: 'Store & Stock',
    shortHint: 'Stock & requests',
    summary: 'Receive supplier deliveries against LPOs, issue stock to Production, and manage requisitions',
    stepsHint: '1. Receive approved LPOs → 2. Issue supplies to Production → 3. Print stock sheets & requisitions',
    nextAction: { label: 'Open Production', module: 'processing' },
    icon: Snowflake,
  },
  {
    id: 'processing',
    label: 'Production',
    shortHint: 'Used & produced',
    summary: 'Confirm Store supplies, record what was used and produced, and send products to Butcheries, Orders, or Store',
    stepsHint: '1. Confirm incoming Store supplies → 2. Record what was used & produced → 3. Send products to Butcheries, Orders, or Store',
    nextAction: { label: 'Check Store Stock', module: 'stock' },
    icon: Factory,
  },
  {
    id: 'purchases',
    label: 'Buying & Suppliers',
    shortHint: 'Buy meat & GRN',
    summary: 'Order meat from suppliers, record deliveries when trucks arrive, and pay suppliers',
    stepsHint: '1. Click "Order From Supplier" → 2. When truck arrives click "Receive Stock (GRN)" → 3. Settle unpaid bills',
    nextAction: { label: 'Check Stock', module: 'stock' },
    icon: PackageCheck,
  },
  {
    id: 'deliveries',
    label: 'Truck Dispatch',
    shortHint: 'Load & deliver',
    summary: 'Assign delivery trucks to ready orders and confirm delivery',
    stepsHint: '1. Pick a ready order and assign a driver/truck → 2. Mark "Left Plant" when leaving → 3. Mark "Delivered" on sign-off',
    nextAction: { label: 'Check Balance First', module: 'payments' },
    icon: Truck,
  },
  {
    id: 'customers',
    label: 'Customers & Credit',
    shortHint: 'Balances & prices',
    summary: 'View buyer balances, check overdue locks, edit meat price tiers, and save usual cuts',
    stepsHint: 'Check who owes money, click "Edit Meat Prices" to update rates, or save "Usual Cuts" for 1-click reorders',
    nextAction: { label: 'Take Payment', module: 'payments' },
    icon: Building2,
  },
  {
    id: 'payments',
    label: 'Cashier & M-Pesa',
    shortHint: 'Cash, POS & Paybill',
    summary: 'Check customer balance before loading, record cash/M-Pesa receipts, and match Paybill slips',
    stepsHint: 'Always verify customer balance before loading · Use "Request M-Pesa" or "Quick Counter Sale" for walk-ins',
    nextAction: { label: 'Customer Credit', module: 'customers' },
    icon: CreditCard,
  },
  {
    id: 'butchery_hub',
    label: 'Gilgil Butchery',
    shortHint: 'Live Counter & Setup',
    summary: 'Live Gilgil Main Butchery Subsystem: counter catalog, Main Office price/user controls & retail rollout',
    stepsHint: 'Gilgil Main Butchery is LIVE (Phase 1) · Main Office manages retail products, prices & salespersons here',
    icon: Store,
  },
  {
    id: 'butchery_demo',
    label: 'Butchery Demo',
    shortHint: 'Sample Preview',
    summary: 'Interactive preview of the full Gilgil Main Butchery POS, Stock, Carcass Orders, Debts & P&L',
    stepsHint: 'Sample demo workspace — test Salesperson vs Main Office views without affecting live data',
    icon: Store,
  },
  {
    id: 'reports',
    label: 'Money & Reports',
    shortHint: 'Profit & costs',
    summary: 'Track profit vs shop/plant expenses, daily sales, cash flow, and download Excel or PDF reports',
    stepsHint: 'Download Excel/PDF reports at the top, or record daily cash flow, sales, and expenses below',
    icon: BarChart3,
  },
  {
    id: 'users',
    label: 'Staff & Roles',
    shortHint: 'Logins & access',
    summary: 'Add staff accounts, reset passwords, and see what each role can access',
    stepsHint: 'Admin only: add new staff logins, pause leavers, or reset a staff member’s password',
    icon: Users,
  },
  {
    id: 'audit',
    label: 'Activity Log',
    shortHint: 'Who did what',
    summary: 'Search who created, changed, approved, or paid anything and when',
    stepsHint: 'Search by staff name, order number, or batch code to verify any past action',
    icon: History,
  },
];

function getInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

export function AppShell({ children }: { children: ReactNode }) {
  const {
    sessionMode,
    liveUser,
    isSyncingApi,
    isLoginModalOpen,
    setLoginModalOpen,
    lockScreen,
    logoutToDemo,
    role,
    roleMeta,
    isSwitchingRole,
    activeModule,
    setActiveModule,
    openGuidedTask,
    theme,
    toggleTheme,
    approvals,
    auditLog,
    stockRequisitions,
    storeMovements,
    notifications,
    markNotificationRead,
    markAllNotificationsRead,
    toasts,
    dismissToast,
    pushToast,
    resetDemoData,
  } = useVictoriaStore();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [changePwdOpen, setChangePwdOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);

  const visibleNav = NAV_ITEMS.filter((item) => roleMeta.allowedModules.includes(item.id));
  const pendingForRole = approvals.filter(
    (a) => a.status === 'pending' && (role === 'admin' || a.requiredRole === role)
  ).length;
  const myNotifications = notifications.filter(
    (n) => role === 'admin' || n.targetRole === role
  );
  const unreadNotifCount = myNotifications.filter((n) => !n.isRead).length;
  const pendingProductionSuppliesCount = storeMovements.filter(
    (m) => m.movementType === 'STORE_TO_PRODUCTION' && m.status === 'pending'
  ).length;
  const pendingStoreReturnsCount = storeMovements.filter(
    (m) => m.movementType === 'PRODUCTION_TO_STORE' && m.status === 'pending'
  ).length;
  const pendingReqForProcCount = stockRequisitions.filter((r) => r.status === 'pending').length;
  const activeUserName = liveUser?.name ?? roleMeta.userName;
  const firstName = activeUserName.split(' ')[0] || 'Team';

  const activeNavMeta = NAV_ITEMS.find((n) => n.id === activeModule) ?? NAV_ITEMS[0];
  const isGuidedSimpleRole =
    role === 'store' ||
    role === 'production' ||
    role === 'procurement' ||
    role === 'cashier' ||
    role === 'butchery_salesperson';

  const getRoleNavDisplay = (item: NavItem) => {
    if (item.id === 'dashboard') {
      return {
        label: 'My Home',
        shortHint: 'My work today',
        summary: 'Your tasks for today, checklist, waiting items, and end-of-day handover',
        stepsHint: 'Start at the top with your Do Now task.',
      };
    }
    if (item.id === 'stock') {
      return {
        label: 'Store & Meat Stock',
        shortHint: 'Receive, give & buy',
        summary: 'Receive meat from suppliers, give meat to Production, and ask to buy stock',
        stepsHint: 'Follow Steps 1 to 4 below. Tap the big red button on the step marked "You are here".',
      };
    }
    if (item.id === 'processing') {
      return {
        label: 'Production Floor',
        shortHint: 'Accept, cut & send',
        summary: 'Accept meat from Store, cut & pack meat, and send finished cuts out',
        stepsHint: 'Follow Steps 1 to 3 below: 1. Accept meat from Store → 2. Cut & pack → 3. Send out.',
      };
    }
    if (item.id === 'purchases') {
      return {
        label: 'Buying & Suppliers',
        shortHint: 'Orders & bills',
        summary: 'Review Store Requests to buy, create supplier orders, send approved orders, and upload bills',
        stepsHint: 'Follow Steps 1 to 6 below. Nothing goes to a supplier before Finance approves.',
      };
    }
    if (item.id === 'payments') {
      return {
        label: 'Cashier & M-Pesa',
        shortHint: 'Sales, cash & Paybill',
        summary: 'Take customer payments, match M-Pesa Paybill, log Money In/Out, and submit daily sales',
        stepsHint: 'Follow Steps 1 to 4 below. Send Money In/Out and Daily Sales to Finance before leaving.',
      };
    }
    if (item.id === 'orders') {
      return {
        label: 'Customer Orders',
        shortHint: 'Take & weigh',
        summary: 'Take customer orders, enter scale weight, and get meat ready for delivery',
        stepsHint: '1. Take Order → 2. Enter Scale Weight → 3. Mark Ready for Truck.',
      };
    }
    if (item.id === 'deliveries') {
      return {
        label: 'Truck Deliveries',
        shortHint: 'Load & deliver',
        summary: 'Pick a packed order, assign a truck & driver, mark Left Plant, and confirm delivery',
        stepsHint: '1. Assign Truck → 2. Mark Left Plant → 3. Confirm Delivered.',
      };
    }
    if (item.id === 'butchery_hub') {
      return {
        label: 'Gilgil Butchery',
        shortHint: 'Sell meat & stock',
        summary: 'Accept meat from Plant, sell at the counter, log trim loss, and count stock at closing',
        stepsHint: '1. Accept Plant meat → 2. Sell at Counter → 3. Count stock at end of day.',
      };
    }
    return {
      label: item.label,
      shortHint: item.shortHint,
      summary: item.summary,
      stepsHint: item.stepsHint,
    };
  };
  const activeNavDisplay = getRoleNavDisplay(activeNavMeta);

  const primaryHeaderCta: { label: string; module: ModuleId; section?: string } = (() => {
    if (role === 'store') return { label: 'Receive meat', module: 'stock', section: 'receive_meat' };
    if (role === 'production') return { label: 'Cut & pack meat', module: 'processing', section: 'cut_and_pack' };
    if (role === 'procurement') return { label: 'Make supplier order', module: 'purchases', section: 'make_po' };
    if (role === 'finance') return { label: 'Money & Approvals', module: 'reports', section: 'approvals_section' };
    if (role === 'cashier') return { label: 'Take payment / Sale', module: 'payments', section: 'take_payment' };
    if (role === 'butchery_salesperson') return { label: 'Sell meat', module: 'butchery_hub', section: 'pos' };
    return { label: 'New Order', module: 'orders', section: 'new_order' };
  })();

  const handleThemeSwitch = (target: 'light' | 'dark') => {
    if (theme !== target) toggleTheme();
  };

  const renderSidebarContent = (onNavigate?: () => void) => (
    <div className="flex flex-col h-full justify-between gap-4">
      <div className="space-y-5 min-h-0 flex-1 flex flex-col">
        {/* Brand Block */}
        <div className="flex items-center justify-between gap-2.5 px-1 pt-1">
          <div className="flex items-center gap-2.5 min-w-0">
            <VictoriaCrest size={38} className="shrink-0" />
            <div className="min-w-0">
              <p className="text-[13px] font-bold tracking-tight leading-tight truncate">
                VICTORIA BUTCHERIES
              </p>
              <p
                className="text-[10.5px] font-semibold truncate"
                style={{ color: 'var(--vb-accent-strong)' }}
                title={VICTORIA_BRAND.slogan}
              >
                Limited · Nakuru Plant
              </p>
            </div>
          </div>
          {onNavigate && (
            <button
              type="button"
              onClick={onNavigate}
              aria-label="Close navigation drawer"
              className="lg:hidden w-8 h-8 rounded-full border flex items-center justify-center cursor-pointer"
              style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text-muted)' }}
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Navigation */}
        <nav className="flex-1 overflow-y-auto space-y-1 pr-0.5" aria-label="Primary modules">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const navDisplay = getRoleNavDisplay(item);
            const isActive = item.id === activeModule;
            const badgeCount =
              item.id === 'dashboard' && pendingForRole + unreadNotifCount > 0
                ? pendingForRole + unreadNotifCount
                : item.id === 'stock' && pendingStoreReturnsCount > 0
                  ? pendingStoreReturnsCount
                  : item.id === 'processing' && pendingProductionSuppliesCount > 0
                    ? pendingProductionSuppliesCount
                    : item.id === 'purchases' && pendingReqForProcCount > 0
                      ? pendingReqForProcCount
                      : item.id === 'audit'
                        ? auditLog.length
                        : 0;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveModule(item.id);
                  onNavigate?.();
                }}
                aria-current={isActive ? 'page' : undefined}
                title={navDisplay.summary}
                className={`w-full flex items-center justify-between gap-2 px-3 ${
                  isGuidedSimpleRole ? 'py-3 text-sm' : 'py-2.5 text-[13px]'
                } rounded-2xl font-semibold transition-all duration-200 cursor-pointer border ${isActive ? 'vb-nav-active' : 'border-transparent hover:bg-[var(--vb-panel-hover)]'
                  }`}
                style={{
                  color: isActive ? '#ffffff' : 'var(--vb-text)',
                }}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon
                    className={isGuidedSimpleRole ? 'w-5 h-5 shrink-0' : 'w-4 h-4 shrink-0'}
                    strokeWidth={1.75}
                    style={{ color: isActive ? '#ffffff' : 'var(--vb-text-muted)' }}
                  />
                  <span className="min-w-0 text-left">
                    <span className="block truncate leading-tight">{navDisplay.label}</span>
                    <span
                      className={`block truncate ${isGuidedSimpleRole ? 'text-[11px]' : 'text-[10px]'} font-normal mt-0.5`}
                      style={{
                        color: isActive ? 'rgba(255,255,255,0.82)' : 'var(--vb-text-soft)',
                      }}
                    >
                      {navDisplay.shortHint}
                    </span>
                  </span>
                </span>

                <span className="flex items-center gap-1.5 shrink-0">
                  {badgeCount > 0 && (
                    <span
                      className="text-[10px] font-bold min-w-[20px] h-5 px-1.5 rounded-full inline-flex items-center justify-center tabular-nums"
                      style={{
                        backgroundColor: isActive ? 'rgba(255,255,255,0.22)' : 'var(--vb-accent-strong)',
                        color: '#ffffff',
                      }}
                    >
                      {badgeCount}
                    </span>
                  )}
                  {isActive && <ChevronRight className="w-3.5 h-3.5 text-white/90" strokeWidth={2} />}
                </span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Bottom User Profile + Session Controls + Light/Dark Switch */}
      <div className="space-y-3 pt-3 border-t" style={{ borderColor: 'var(--vb-line)' }}>
        <div
          className="rounded-2xl p-3 border"
          style={{
            backgroundColor: 'var(--vb-panel)',
            borderColor: 'var(--vb-line)',
          }}
        >
          <div className="flex items-center gap-2.5">
            <div className="relative shrink-0">
              <div
                className="w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold text-white"
                style={{ background: 'var(--vb-accent-gradient)' }}
              >
                {getInitials(liveUser?.name ?? roleMeta.userName)}
              </div>
              <span
                className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2"
                style={{
                  backgroundColor: sessionMode === 'live' ? 'var(--vb-success)' : 'var(--vb-accent-strong)',
                  borderColor: 'var(--vb-panel)',
                }}
              />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-bold leading-tight truncate">
                {liveUser?.name ?? roleMeta.userName}
              </p>
              <p className="text-[11px] truncate mt-0.5" style={{ color: 'var(--vb-text-muted)' }}>
                {roleMeta.shortLabel} · {roleMeta.branchName.split(' ')[0]}
              </p>
            </div>
          </div>

          <div className="mt-2.5 flex items-center gap-1.5">
            {sessionMode === 'demo' ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setLoginModalOpen(true);
                    onNavigate?.();
                  }}
                  className="flex-1 py-1.5 px-2.5 rounded-full text-[11px] font-semibold vb-btn-secondary inline-flex items-center justify-center gap-1 cursor-pointer"
                >
                  <Server className="w-3 h-3" strokeWidth={1.75} />
                  Live DB
                </button>
                <button
                  type="button"
                  onClick={resetDemoData}
                  aria-label="Reset demo seed data"
                  title="Reset Nakuru demo data"
                  className="py-1.5 px-2.5 rounded-full text-[11px] font-semibold vb-btn-secondary inline-flex items-center justify-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" strokeWidth={1.75} />
                  Reset
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setChangePwdOpen(true);
                    onNavigate?.();
                  }}
                  className="flex-1 py-1.5 px-2.5 rounded-full text-[11px] font-semibold vb-btn-secondary inline-flex items-center justify-center gap-1 cursor-pointer"
                >
                  <KeyRound className="w-3 h-3" strokeWidth={1.75} />
                  Password
                </button>
                <button
                  type="button"
                  onClick={() => void logoutToDemo()}
                  className="py-1.5 px-2.5 rounded-full text-[11px] font-semibold border inline-flex items-center justify-center gap-1 cursor-pointer transition-colors hover:opacity-90"
                  style={{
                    borderColor: 'rgba(185, 43, 59, 0.35)',
                    backgroundColor: 'var(--vb-danger-soft)',
                    color: 'var(--vb-danger)',
                  }}
                >
                  <LogOut className="w-3 h-3" strokeWidth={1.75} />
                  Sign Out
                </button>
              </>
            )}
          </div>
        </div>

        {/* Light / Dark Segmented Pill Toggle */}
        <div
          role="group"
          aria-label="Theme mode switcher"
          className="grid grid-cols-2 p-1 rounded-full border"
          style={{
            backgroundColor: 'var(--vb-bg-elevated)',
            borderColor: 'var(--vb-line)',
          }}
        >
          <button
            type="button"
            onClick={() => handleThemeSwitch('light')}
            className="py-1.5 rounded-full text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all duration-200 cursor-pointer"
            style={{
              backgroundColor: theme === 'light' ? 'var(--vb-charcoal)' : 'transparent',
              color: theme === 'light' ? '#ffffff' : 'var(--vb-text-muted)',
            }}
          >
            <Sun className="w-3.5 h-3.5" strokeWidth={1.75} />
            Light
          </button>
          <button
            type="button"
            onClick={() => handleThemeSwitch('dark')}
            className="py-1.5 rounded-full text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all duration-200 cursor-pointer"
            style={{
              backgroundColor: theme === 'dark' ? 'var(--vb-accent-strong)' : 'transparent',
              color: theme === 'dark' ? '#ffffff' : 'var(--vb-text-muted)',
            }}
          >
            <Moon className="w-3.5 h-3.5" strokeWidth={1.75} />
            Dark
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div
      data-vb-screen={activeModule}
      className="min-h-screen w-full flex vb-no-print"
      style={{ backgroundColor: 'var(--vb-bg)' }}
    >
      <div className="w-full min-h-screen flex overflow-x-clip">
        {/* Desktop Sidebar Rail */}
        <aside
          className="hidden lg:flex lg:sticky lg:top-0 lg:h-screen lg:w-[252px] lg:shrink-0 lg:flex-col p-4 border-r"
          style={{
            backgroundColor: 'var(--vb-bg)',
            borderColor: 'var(--vb-line)',
          }}
        >
          {renderSidebarContent()}
        </aside>

        {/* Main Shell Area */}
        <div className="flex-1 min-w-0 flex flex-col">
          {/* Header Top Bar */}
          <header
            className="px-4 sm:px-7 py-4 border-b flex flex-wrap items-center justify-between gap-3"
            style={{
              backgroundColor: 'var(--vb-bg)',
              borderColor: 'var(--vb-line)',
            }}
          >
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Open navigation menu"
                className="lg:hidden w-10 h-10 rounded-full border flex items-center justify-center cursor-pointer shrink-0"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line-strong)',
                  color: 'var(--vb-text)',
                }}
              >
                <Menu className="w-4 h-4" strokeWidth={1.75} />
              </button>

              <div className="min-w-0">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <h1 className="text-lg sm:text-[22px] font-bold tracking-tight leading-snug truncate">
                    {activeModule === 'dashboard'
                      ? `Hello, ${firstName}!`
                      : activeNavDisplay.label}
                  </h1>
                  {sessionMode === 'live' && (
                    <StatusPill
                      label={isSyncingApi ? 'Saving...' : 'Online'}
                      tone="success"
                      pulse
                    />
                  )}
                </div>
                <p className="text-xs truncate" style={{ color: 'var(--vb-text-muted)' }}>
                  {activeModule === 'dashboard'
                    ? `${roleMeta.shortLabel} · ${roleMeta.branchName} · Start with your "Do Now" job below`
                    : activeNavDisplay.summary}
                </p>
              </div>
            </div>

            {/* Right Identity, Session Controls, Quick Actions & Primary CTA */}
            <div className="flex items-center gap-2 flex-wrap">
              {/* Logged-in User Name & Role Pill + Lock / Switch user / Logout */}
              <div
                data-testid="topbar-session-bar"
                className="flex flex-wrap items-center gap-1.5 px-2 py-1 rounded-full border"
                style={{
                  backgroundColor: 'var(--vb-panel)',
                  borderColor: 'var(--vb-line)',
                }}
              >
                <div className="flex items-center gap-2 pl-0.5 pr-1.5 min-w-0">
                  <span
                    className="w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-bold text-white shrink-0"
                    style={{ background: 'var(--vb-accent-gradient)' }}
                  >
                    {getInitials(activeUserName)}
                  </span>
                  <div className="min-w-0 leading-tight">
                    <span className="block text-xs font-bold truncate max-w-[160px]">
                      {activeUserName}
                    </span>
                    <span
                      className="block text-[10px] font-semibold truncate max-w-[160px]"
                      style={{ color: 'var(--vb-accent-strong)' }}
                    >
                      {roleMeta.label}
                    </span>
                  </div>
                </div>

                <div
                  className="hidden sm:block w-px h-5"
                  style={{ backgroundColor: 'var(--vb-line-strong)' }}
                />

                <button
                  type="button"
                  onClick={() => {
                    if (sessionMode !== 'live') {
                      pushToast({
                        tone: 'info',
                        title: 'Live Session Required',
                        description: 'Sign in with a live staff account to lock and unlock the terminal.',
                      });
                      return;
                    }
                    void lockScreen('manual');
                  }}
                  aria-label="Lock session"
                  title="Lock screen"
                  className="h-8 px-2.5 rounded-full text-[11px] font-semibold vb-btn-secondary inline-flex items-center gap-1 cursor-pointer"
                >
                  <Lock className="w-3.5 h-3.5" strokeWidth={1.75} />
                  <span>Lock</span>
                </button>

                <button
                  type="button"
                  onClick={() => void logoutToDemo()}
                  aria-label="Logout"
                  title="Log out"
                  className="h-8 px-2.5 rounded-full text-[11px] font-semibold border inline-flex items-center gap-1 cursor-pointer transition-opacity hover:opacity-90"
                  style={{
                    borderColor: 'rgba(185, 43, 59, 0.35)',
                    backgroundColor: 'var(--vb-danger-soft)',
                    color: 'var(--vb-danger)',
                  }}
                >
                  <LogOut className="w-3.5 h-3.5" strokeWidth={1.75} />
                  <span>Logout</span>
                </button>
              </div>

              {/* Notifications Bell + Popover for All Roles */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setNotifOpen((prev) => !prev)}
                  aria-label="View role notifications"
                  title={`${unreadNotifCount} unread alert(s) · ${pendingForRole} pending approval(s)`}
                  className="relative w-10 h-10 vb-icon-circle inline-flex items-center justify-center cursor-pointer"
                >
                  <Bell className="w-4 h-4" strokeWidth={1.65} />
                  {pendingForRole + unreadNotifCount > 0 && (
                    <span
                      className="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 rounded-full text-[9px] font-bold flex items-center justify-center text-white"
                      style={{ backgroundColor: 'var(--vb-accent-strong)' }}
                    >
                      {pendingForRole + unreadNotifCount}
                    </span>
                  )}
                </button>

                {notifOpen && (
                  <div
                    className="absolute right-0 mt-2 w-80 sm:w-96 rounded-2xl border shadow-2xl p-3.5 z-50 space-y-2.5"
                    style={{
                      backgroundColor: 'var(--vb-panel)',
                      borderColor: 'var(--vb-line-strong)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2 pb-2 border-b" style={{ borderColor: 'var(--vb-line)' }}>
                      <span className="text-xs font-bold">
                        Alerts for {roleMeta.shortLabel} ({unreadNotifCount} unread)
                      </span>
                      <div className="flex items-center gap-2">
                        {unreadNotifCount > 0 && (
                          <button
                            type="button"
                            onClick={() => void markAllNotificationsRead()}
                            className="text-[11px] font-semibold cursor-pointer hover:underline"
                            style={{ color: 'var(--vb-accent-strong)' }}
                          >
                            Mark all read
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setNotifOpen(false)}
                          className="text-xs cursor-pointer"
                          style={{ color: 'var(--vb-text-muted)' }}
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {myNotifications.length === 0 ? (
                      <p className="text-xs py-3 text-center" style={{ color: 'var(--vb-text-muted)' }}>
                        No workflow alerts yet.
                      </p>
                    ) : (
                      <div className="max-h-72 overflow-y-auto space-y-1.5">
                        {myNotifications.slice(0, 12).map((n) => (
                          <button
                            key={n.id}
                            type="button"
                            onClick={() => {
                              if (!n.isRead) void markNotificationRead(n.id);
                              if (roleMeta.allowedModules.includes(n.module)) {
                                const section =
                                  n.module === 'stock'
                                    ? n.referenceType === 'requisition'
                                      ? 'ask_to_buy'
                                      : n.referenceType === 'movement'
                                        ? 'accept_returns'
                                        : n.referenceType === 'purchase_order'
                                          ? 'receive_meat'
                                          : 'stock_list'
                                    : n.module === 'processing'
                                      ? 'accept_from_store'
                                      : n.module === 'purchases'
                                        ? n.referenceType === 'requisition'
                                          ? 'store_requests'
                                          : n.referenceType === 'supplier_invoice'
                                            ? 'invoices_list'
                                            : 'orders_list'
                                        : n.module === 'payments'
                                          ? n.referenceType === 'butchery_sale'
                                            ? 'daily_sales'
                                            : 'money_in_out'
                                          : n.module === 'reports'
                                            ? 'approvals_section'
                                            : undefined;
                                if (section) {
                                  openGuidedTask(n.module, section, n.referenceId);
                                } else {
                                  setActiveModule(n.module);
                                }
                              }
                              setNotifOpen(false);
                            }}
                            className="w-full text-left p-2.5 rounded-xl border transition-colors cursor-pointer"
                            style={{
                              backgroundColor: n.isRead ? 'var(--vb-bg-elevated)' : 'var(--vb-gold-soft)',
                              borderColor: n.isRead ? 'var(--vb-line)' : 'var(--vb-line-gold)',
                            }}
                          >
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-bold truncate">{n.title}</span>
                              {!n.isRead && (
                                <span
                                  className="w-2 h-2 rounded-full shrink-0"
                                  style={{ backgroundColor: 'var(--vb-accent-strong)' }}
                                />
                              )}
                            </div>
                            <p className="text-[11px] mt-0.5" style={{ color: 'var(--vb-text-muted)' }}>
                              {n.message}
                            </p>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {roleMeta.allowedModules.includes('audit') && (
                <button
                  type="button"
                  onClick={() => setActiveModule('audit')}
                  aria-label="Open Activity Log"
                  title="Open Activity Log"
                  className="hidden sm:inline-flex w-10 h-10 vb-icon-circle items-center justify-center cursor-pointer"
                >
                  <History className="w-4 h-4" strokeWidth={1.65} />
                </button>
              )}

              <button
                type="button"
                onClick={() =>
                  sessionMode === 'live' ? setChangePwdOpen(true) : setLoginModalOpen(true)
                }
                aria-label={sessionMode === 'live' ? 'Change password' : 'Staff Login'}
                title={sessionMode === 'live' ? 'Change password' : 'Connect Live PostgreSQL'}
                className="w-10 h-10 vb-icon-circle inline-flex items-center justify-center cursor-pointer"
              >
                {sessionMode === 'live' ? (
                  <KeyRound className="w-4 h-4" strokeWidth={1.65} />
                ) : (
                  <Server className="w-4 h-4" strokeWidth={1.65} />
                )}
              </button>

              {/* Single Prominent Pill Primary CTA */}
              <button
                type="button"
                onClick={() =>
                  primaryHeaderCta.section
                    ? openGuidedTask(primaryHeaderCta.module, primaryHeaderCta.section)
                    : setActiveModule(primaryHeaderCta.module)
                }
                className={`vb-btn-primary px-4 sm:px-5 ${
                  isGuidedSimpleRole ? 'h-11 text-sm font-bold' : 'h-10 text-xs font-bold'
                } inline-flex items-center gap-1.5 cursor-pointer`}
              >
                <Plus className="w-4 h-4" strokeWidth={2} />
                <span>{primaryHeaderCta.label}</span>
              </button>
            </div>
          </header>

          {/* Main Workspace Body */}
          <main className="flex-1 px-4 sm:px-6 lg:px-8 py-5 space-y-5 min-w-0">
            {activeModule !== 'dashboard' && (
              <div
                className="vb-card rounded-2xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                style={{
                  backgroundColor: 'var(--vb-panel)',
                  borderColor: 'var(--vb-line)',
                }}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Compass
                    className="w-4 h-4 shrink-0"
                    style={{ color: 'var(--vb-accent-strong)' }}
                  />
                  <span style={{ color: 'var(--vb-text)' }}>
                    <strong className="font-semibold">What to do here:</strong>{' '}
                    <span style={{ color: 'var(--vb-text-muted)' }}>
                      {activeNavDisplay.stepsHint}
                    </span>
                  </span>
                </div>
                {activeNavMeta.nextAction &&
                  roleMeta.allowedModules.includes(activeNavMeta.nextAction.module) && (
                    <button
                      type="button"
                      onClick={() => setActiveModule(activeNavMeta.nextAction!.module)}
                      className="px-3 py-1 rounded-full vb-btn-secondary text-[11px] inline-flex items-center gap-1 shrink-0 cursor-pointer"
                    >
                      <span>{activeNavMeta.nextAction.label}</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  )}
              </div>
            )}
            {sessionMode === 'live' && liveUser?.usingDefaultPassword && (
              <div
                className="rounded-2xl p-3.5 border flex flex-wrap items-center justify-between gap-3 text-xs"
                style={{
                  backgroundColor: 'var(--vb-warning-soft)',
                  borderColor: 'rgba(154, 91, 0, 0.35)',
                  color: 'var(--vb-warning)',
                }}
              >
                <div className="flex items-center gap-2.5 font-medium">
                  <KeyRound className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                  <span>
                    <strong>Security Notice:</strong> This account still uses the initial onboarding
                    password. Rotate it before switching to live production payments.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setChangePwdOpen(true)}
                  className="vb-btn-primary px-4 py-2 text-xs cursor-pointer"
                >
                  Change Password Now
                </button>
              </div>
            )}

            {isSwitchingRole ? (
              <SkeletonDashboard />
            ) : (
              <AnimatePresence mode="wait">
                <motion.div
                  key={`${role}-${activeModule}`}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.18 }}
                >
                  {children}
                </motion.div>
              </AnimatePresence>
            )}
          </main>
        </div>
      </div>

      {/* Responsive Mobile Navigation Drawer */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <div className="lg:hidden fixed inset-0 z-50 flex">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileMenuOpen(false)}
              className="fixed inset-0 bg-black/45 backdrop-blur-xs"
            />
            <motion.aside
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ duration: 0.22, ease: 'easeOut' }}
              className="relative z-10 w-72 max-w-[85vw] h-full p-5 border-r overflow-y-auto"
              style={{
                backgroundColor: 'var(--vb-bg)',
                borderColor: 'var(--vb-line)',
              }}
            >
              {renderSidebarContent(() => setMobileMenuOpen(false))}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      <ToastStack toasts={toasts} onDismiss={dismissToast} />
      <LiveLoginModal
        open={isLoginModalOpen}
        onClose={() => setLoginModalOpen(false)}
      />
      <ChangePasswordModal open={changePwdOpen} onClose={() => setChangePwdOpen(false)} />
    </div>
  );
}
