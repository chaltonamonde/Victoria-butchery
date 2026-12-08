import { AnimatePresence, motion } from 'framer-motion';
import {
  BarChart3,
  Bell,
  Building2,
  ChevronRight,
  CreditCard,
  Factory,
  History,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  PackageCheck,
  Plus,
  RotateCcw,
  Server,
  ShoppingCart,
  Snowflake,
  Sun,
  Truck,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { ROLE_DEFINITIONS } from '../../data/seedData';
import { useVictoriaStore } from '../../store/storeContext';
import type { ModuleId, RoleId } from '../../types/domain';
import { ChangePasswordModal } from '../auth/ChangePasswordModal';
import { LiveLoginModal } from '../auth/LiveLoginModal';
import { VictoriaCrest } from '../brand/VictoriaCrest';
import { SkeletonDashboard, StatusPill, ToastStack } from '../ui/MotionPrimitives';

interface NavItem {
  id: ModuleId;
  label: string;
  icon: LucideIcon;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'orders', label: 'Orders', icon: ShoppingCart },
  { id: 'stock', label: 'Stock & Cold Rooms', icon: Snowflake },
  { id: 'processing', label: 'Processing & Packing', icon: Factory },
  { id: 'purchases', label: 'Purchases & Suppliers', icon: PackageCheck },
  { id: 'deliveries', label: 'Deliveries (Manual)', icon: Truck },
  { id: 'customers', label: 'Customers & Credit', icon: Building2 },
  { id: 'payments', label: 'Payments & Cashier', icon: CreditCard },
  { id: 'reports', label: 'Accounts & Reports', icon: BarChart3 },
  { id: 'users', label: 'Users & Roles', icon: Users },
  { id: 'audit', label: 'Audit Trail', icon: History },
];

const ROLE_ORDER: RoleId[] = ['ops', 'finance', 'procurement', 'cashier', 'admin'];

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
    isDemoModeAllowed,
    liveUser,
    isSyncingApi,
    logoutToDemo,
    role,
    roleMeta,
    setRole,
    isSwitchingRole,
    activeModule,
    setActiveModule,
    theme,
    toggleTheme,
    approvals,
    deliveries,
    auditLog,
    toasts,
    dismissToast,
    resetDemoData,
  } = useVictoriaStore();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [loginModalOpen, setLoginModalOpen] = useState(false);
  const [changePwdOpen, setChangePwdOpen] = useState(false);

  const visibleNav = NAV_ITEMS.filter((item) => roleMeta.allowedModules.includes(item.id));
  const pendingForRole = approvals.filter(
    (a) => a.status === 'pending' && (role === 'admin' || a.requiredRole === role)
  ).length;
  const activeDeliveriesCount = deliveries.filter((d) => d.status === 'in_transit').length;
  const firstName = (liveUser?.name ?? roleMeta.userName).split(' ')[0] || 'Team';

  const activeNavMeta = NAV_ITEMS.find((n) => n.id === activeModule) ?? NAV_ITEMS[0];

  const primaryHeaderCta: { label: string; module: ModuleId } = (() => {
    if (role === 'procurement') return { label: 'New Purchase', module: 'purchases' };
    if (role === 'finance') return { label: 'P&L Reports', module: 'reports' };
    if (role === 'cashier') return { label: 'Quick POS', module: 'payments' };
    return { label: 'Create order', module: 'orders' };
  })();

  const handleThemeSwitch = (target: 'light' | 'dark') => {
    if (theme !== target) toggleTheme();
  };

  const renderSidebarContent = (onNavigate?: () => void) => (
    <div className="flex flex-col h-full justify-between gap-4">
      <div className="space-y-5 min-h-0 flex-1 flex flex-col">
        {/* Brand Block */}
        <div className="flex items-center justify-between gap-3 px-1 pt-1">
          <div className="flex items-center gap-2.5 min-w-0">
            <VictoriaCrest size={36} className="shrink-0" />
            <div className="min-w-0">
              <p className="text-[14px] font-bold tracking-tight leading-tight truncate">
                VICTORIA BUTCHERY
              </p>
              <p className="text-[11px] font-medium truncate" style={{ color: 'var(--vb-text-muted)' }}>
                Nakuru Cold Hub · KES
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
            const isActive = item.id === activeModule;
            const badgeCount =
              item.id === 'dashboard' && pendingForRole > 0
                ? pendingForRole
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
                className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-full text-[13px] font-semibold transition-all duration-200 cursor-pointer border ${
                  isActive ? 'vb-nav-active' : 'border-transparent hover:bg-[var(--vb-panel-hover)]'
                }`}
                style={{
                  color: isActive ? '#ffffff' : 'var(--vb-text)',
                }}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon
                    className="w-4 h-4 shrink-0"
                    strokeWidth={1.65}
                    style={{ color: isActive ? '#ffffff' : 'var(--vb-text-muted)' }}
                  />
                  <span className="truncate">{item.label}</span>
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
      className="min-h-screen p-2 sm:p-4 lg:p-6 flex items-stretch justify-center vb-no-print"
    >
      <div className="vb-shell-frame rounded-[24px] w-full max-w-[1440px] flex min-h-[calc(100vh-1rem)] sm:min-h-[calc(100vh-2rem)] lg:min-h-[calc(100vh-3rem)] overflow-x-clip">
        {/* Desktop Sidebar Rail */}
        <aside
          className="hidden lg:flex lg:sticky lg:top-6 lg:h-[calc(100vh-3rem)] lg:w-[244px] lg:shrink-0 lg:flex-col p-4 border-r"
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
                      ? `Welcome back, ${firstName}!`
                      : activeNavMeta.label}
                  </h1>
                  {sessionMode === 'live' && (
                    <StatusPill
                      label={isSyncingApi ? 'Syncing DB...' : 'Live PostgreSQL'}
                      tone="success"
                      pulse
                    />
                  )}
                </div>
                <p className="text-xs truncate" style={{ color: 'var(--vb-text-muted)' }}>
                  {activeModule === 'dashboard'
                    ? `${pendingForRole} actionable approval(s) · ${activeDeliveriesCount} truck(s) in transit · ${roleMeta.branchName}`
                    : roleMeta.tagline}
                </p>
              </div>
            </div>

            {/* Right Quick Actions & Primary Pill CTA */}
            <div className="flex items-center gap-2 flex-wrap">
              {sessionMode === 'demo' && isDemoModeAllowed && (
                <>
                  <div
                    className="hidden xl:flex items-center gap-1 p-1 rounded-full border"
                    style={{
                      backgroundColor: 'var(--vb-bg-elevated)',
                      borderColor: 'var(--vb-line)',
                    }}
                    aria-label="Demo role switcher"
                  >
                    {ROLE_ORDER.map((rId) => {
                      const def = ROLE_DEFINITIONS[rId];
                      const active = role === rId;
                      return (
                        <button
                          key={rId}
                          type="button"
                          onClick={() => setRole(rId)}
                          className="px-2.5 py-1 rounded-full text-[11px] font-semibold transition-all duration-150 cursor-pointer"
                          style={{
                            backgroundColor: active ? 'var(--vb-charcoal)' : 'transparent',
                            color: active ? '#ffffff' : 'var(--vb-text-muted)',
                          }}
                        >
                          {def.shortLabel}
                        </button>
                      );
                    })}
                  </div>

                  <div className="xl:hidden">
                    <select
                      aria-label="Switch demo role"
                      value={role}
                      onChange={(e) => setRole(e.target.value as RoleId)}
                      className="px-3 py-2 rounded-full text-xs font-semibold vb-input cursor-pointer"
                    >
                      {ROLE_ORDER.map((rId) => (
                        <option key={rId} value={rId}>
                          {ROLE_DEFINITIONS[rId].shortLabel}
                        </option>
                      ))}
                    </select>
                  </div>
                </>
              )}

              {/* Circular Dark Icon Quick Actions */}
              <button
                type="button"
                onClick={() => setActiveModule('dashboard')}
                aria-label="View approval notifications"
                title={`${pendingForRole} pending approval(s)`}
                className="relative w-10 h-10 vb-icon-circle inline-flex items-center justify-center cursor-pointer"
              >
                <Bell className="w-4 h-4" strokeWidth={1.65} />
                {pendingForRole > 0 && (
                  <span
                    className="absolute -top-0.5 -right-0.5 w-4 h-4 rounded-full text-[9px] font-bold flex items-center justify-center text-white"
                    style={{ backgroundColor: 'var(--vb-accent-strong)' }}
                  >
                    {pendingForRole}
                  </span>
                )}
              </button>

              {roleMeta.allowedModules.includes('audit') && (
                <button
                  type="button"
                  onClick={() => setActiveModule('audit')}
                  aria-label="Open Audit Trail"
                  title="Open Audit Trail"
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
                onClick={() => setActiveModule(primaryHeaderCta.module)}
                className="vb-btn-primary px-4 sm:px-5 h-10 text-xs inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" strokeWidth={2} />
                <span>{primaryHeaderCta.label}</span>
              </button>
            </div>
          </header>

          {/* Main Workspace Body */}
          <main className="flex-1 px-4 sm:px-7 py-6 space-y-5 min-w-0">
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
      <LiveLoginModal open={loginModalOpen} onClose={() => setLoginModalOpen(false)} />
      <ChangePasswordModal open={changePwdOpen} onClose={() => setChangePwdOpen(false)} />
    </div>
  );
}
