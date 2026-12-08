import { AnimatePresence, motion } from 'framer-motion';
import {
  BarChart3,
  Building2,
  ClipboardCheck,
  CreditCard,
  Factory,
  History,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  PackageCheck,
  RotateCcw,
  Server,
  ShieldCheck,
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
import { VictoriaCrest } from '../brand/VictoriaCrest';
import { ChangePasswordModal } from '../auth/ChangePasswordModal';
import { LiveLoginModal } from '../auth/LiveLoginModal';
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
    auditLog,
    toasts,
    dismissToast,
    resetDemoData,
  } = useVictoriaStore();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [loginModalOpen, setLoginModalOpen] = useState(false);
  const [changePwdOpen, setChangePwdOpen] = useState(false);

  const visibleNav = NAV_ITEMS.filter((item) => roleMeta.allowedModules.includes(item.id));
  const primaryMobileNav = visibleNav.slice(0, 4);
  const pendingForRole = approvals.filter(
    (a) =>
      a.status === 'pending' &&
      (role === 'admin' || a.requiredRole === role)
  ).length;

  const activeNavMeta = NAV_ITEMS.find((n) => n.id === activeModule) ?? NAV_ITEMS[0];

  return (
    <div data-vb-screen={activeModule} className="vb-shell-root min-h-screen flex flex-col md:flex-row vb-no-print">
      {/* Desktop Sidebar */}
      <aside
        className="vb-shell-sidebar hidden md:flex md:w-72 md:flex-col md:fixed md:inset-y-0 border-r z-30"
        style={{
          backgroundColor: 'var(--vb-bg-elevated)',
          borderColor: 'var(--vb-line)',
        }}
      >
        {/* Brand Block */}
        <div
          className="vb-shell-brand px-5 py-5 border-b flex items-center gap-3.5"
          style={{ borderColor: 'var(--vb-line)' }}
        >
          <motion.div
            whileHover={{ rotate: [-2, 2, 0] }}
            transition={{ duration: 0.4 }}
            className="shrink-0"
          >
            <VictoriaCrest size={44} />
          </motion.div>
          <div className="min-w-0">
            <h1 className="vb-shell-brand-title font-display text-[15px] font-bold tracking-wide leading-tight whitespace-nowrap">
              VICTORIA BUTCHERY
            </h1>
            <p className="vb-shell-brand-sub text-[10px] font-medium tracking-wider uppercase" style={{ color: 'var(--vb-gold)' }}>
              Nakuru Cold-Chain ERP
            </p>
          </div>
        </div>

        {/* Active Role Identity Strip */}
        <div
          className="vb-shell-session mx-4 mt-4 p-3 rounded-xl border"
          style={{
            backgroundColor: 'var(--vb-panel)',
            borderColor: 'var(--vb-line-gold)',
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="vb-shell-session-label text-[10px] font-semibold uppercase tracking-widest" style={{ color: 'var(--vb-gold)' }}>
              Active Session
            </span>
            <span className="vb-shell-session-pill">
              <StatusPill label={roleMeta.shortLabel} tone="gold" pulse />
            </span>
          </div>
          <p className="vb-shell-session-name text-sm font-semibold mt-1">{roleMeta.userName}</p>
          <p className="vb-shell-session-branch text-[11px] truncate" style={{ color: 'var(--vb-text-muted)' }}>
            {roleMeta.branchName}
          </p>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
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
                onClick={() => setActiveModule(item.id)}
                className={`vb-shell-nav-btn ${isActive ? 'is-active' : ''} w-full flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all cursor-pointer border`}
                style={{
                  backgroundColor: isActive ? 'var(--vb-gold-soft)' : 'transparent',
                  borderColor: isActive ? 'var(--vb-line-gold)' : 'transparent',
                  color: isActive ? 'var(--vb-gold-bright)' : 'var(--vb-text)',
                }}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon
                    className="vb-shell-nav-icon w-4 h-4 shrink-0"
                    style={{ color: isActive ? 'var(--vb-gold)' : 'var(--vb-text-muted)' }}
                  />
                  <span className="truncate">{item.label}</span>
                </span>

                <span className="flex items-center gap-1.5 shrink-0">
                  {badgeCount > 0 && (
                    <span
                      className="vb-shell-nav-badge text-[10px] font-bold px-1.5 py-0.5 rounded-full tabular-nums"
                      style={{
                        backgroundColor: 'var(--vb-wine)',
                        color: '#f4e8dc',
                      }}
                    >
                      {badgeCount}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </nav>

        {/* Footer Controls */}
        <div
          className="vb-shell-footer p-4 border-t space-y-2.5"
          style={{ borderColor: 'var(--vb-line)' }}
        >
          <div className="vb-shell-footer-meta flex items-center justify-between text-[11px]" style={{ color: 'var(--vb-text-muted)' }}>
            <span className="flex items-center gap-1.5">
              <ShieldCheck className="vb-shell-footer-icon w-3.5 h-3.5" style={{ color: 'var(--vb-gold)' }} />
              {sessionMode === 'live' ? 'Live PostgreSQL DB' : 'Client Demo Mode'}
            </span>
            <span>KES · EAT</span>
          </div>
          {sessionMode === 'demo' ? (
            <>
              <button
                type="button"
                onClick={() => setLoginModalOpen(true)}
                className="vb-shell-sidebar-btn vb-shell-sidebar-btn-primary w-full flex items-center justify-center gap-2 py-2 px-3 rounded-xl text-xs font-semibold border transition-colors cursor-pointer"
                style={{
                  borderColor: 'var(--vb-line-gold)',
                  color: 'var(--vb-gold)',
                  backgroundColor: 'var(--vb-gold-soft)',
                }}
              >
                <Server className="w-3.5 h-3.5" />
                Connect Live Server
              </button>
              <button
                type="button"
                onClick={resetDemoData}
                className="vb-shell-sidebar-btn vb-shell-sidebar-btn-secondary w-full flex items-center justify-center gap-2 py-2 px-3 rounded-xl text-xs font-semibold border transition-colors cursor-pointer"
                style={{
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text-muted)',
                  backgroundColor: 'var(--vb-panel)',
                }}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset Nakuru Seed Data
              </button>
            </>
          ) : (
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => setChangePwdOpen(true)}
                className="vb-shell-sidebar-btn vb-shell-sidebar-btn-primary w-full flex items-center justify-center gap-2 py-2 px-3 rounded-xl text-xs font-semibold border transition-colors cursor-pointer"
                style={{
                  borderColor: 'var(--vb-line-gold)',
                  color: 'var(--vb-gold)',
                  backgroundColor: 'var(--vb-gold-soft)',
                }}
              >
                <KeyRound className="w-3.5 h-3.5" />
                Change Password
              </button>
              <button
                type="button"
                onClick={() => void logoutToDemo()}
                className="vb-shell-sidebar-btn vb-shell-sidebar-btn-danger w-full flex items-center justify-center gap-2 py-2 px-3 rounded-xl text-xs font-semibold border transition-colors cursor-pointer"
                style={{
                  borderColor: 'rgba(228,93,106,0.4)',
                  color: 'var(--vb-danger)',
                  backgroundColor: 'var(--vb-danger-soft)',
                }}
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out ({liveUser?.role})
              </button>
            </div>
          )}
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 md:pl-72 flex flex-col min-h-screen pb-20 md:pb-6">
        {/* Top Bar */}
        <header
          className="vb-shell-topbar sticky top-0 z-20 backdrop-blur-md border-b px-4 sm:px-6 py-3"
          style={{
            backgroundColor: theme === 'dark' ? 'rgba(26, 13, 18, 0.86)' : 'rgba(251, 246, 239, 0.88)',
            borderColor: 'var(--vb-line)',
          }}
        >
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
            {/* Left: Mobile crest + Page title */}
            <div className="flex items-center gap-3 min-w-0">
              <div className="md:hidden shrink-0">
                <VictoriaCrest size={34} />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h2 className="vb-shell-title font-display text-xl sm:text-2xl font-semibold truncate">
                    {activeNavMeta.label}
                  </h2>
                </div>
                <p className="vb-shell-tagline text-xs truncate hidden sm:block" style={{ color: 'var(--vb-text-muted)' }}>
                  {roleMeta.tagline}
                </p>
              </div>
            </div>

            {/* Right: Live Session or Demo Role Switcher + Theme Toggle */}
            <div className="flex items-center gap-2 flex-wrap">
              {sessionMode === 'live' ? (
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="vb-shell-livedb-pill">
                    <StatusPill
                      label={
                        isSyncingApi
                          ? 'Syncing DB...'
                          : `Live DB · ${liveUser?.name ?? roleMeta.userName}`
                      }
                      tone="success"
                      pulse
                    />
                  </span>
                  <button
                    type="button"
                    onClick={() => setChangePwdOpen(true)}
                    className="vb-shell-top-btn px-3 py-1.5 rounded-xl text-xs font-semibold border inline-flex items-center gap-1.5 cursor-pointer"
                    style={{
                      borderColor: 'var(--vb-line-gold)',
                      color: 'var(--vb-gold)',
                    }}
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    Password
                  </button>
                  <button
                    type="button"
                    onClick={() => void logoutToDemo()}
                    className="vb-shell-top-btn px-3 py-1.5 rounded-xl text-xs font-semibold border inline-flex items-center gap-1.5 cursor-pointer"
                    style={{
                      borderColor: 'var(--vb-line)',
                      color: 'var(--vb-text-muted)',
                    }}
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Sign Out
                  </button>
                </div>
              ) : (
                <>
                  {/* Desktop Pill Role Switcher */}
                  <div
                    className="hidden lg:flex items-center gap-1 p-1 rounded-xl border"
                    style={{
                      backgroundColor: 'var(--vb-panel)',
                      borderColor: 'var(--vb-line)',
                    }}
                    aria-label="Demo role switcher"
                  >
                    <span
                      className="text-[10px] font-bold uppercase tracking-wider px-2"
                      style={{ color: 'var(--vb-gold)' }}
                    >
                      Demo Role
                    </span>
                    {ROLE_ORDER.map((rId) => {
                      const def = ROLE_DEFINITIONS[rId];
                      const active = role === rId;
                      return (
                        <button
                          key={rId}
                          type="button"
                          onClick={() => setRole(rId)}
                          className="px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer"
                          style={{
                            backgroundColor: active ? 'var(--vb-wine)' : 'transparent',
                            color: active ? '#f4e8dc' : 'var(--vb-text-muted)',
                          }}
                        >
                          {def.shortLabel}
                        </button>
                      );
                    })}
                  </div>

                  {/* Compact Select Role Switcher on smaller viewports */}
                  <div className="lg:hidden">
                    <select
                      aria-label="Switch demo role"
                      value={role}
                      onChange={(e) => setRole(e.target.value as RoleId)}
                      className="px-2.5 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer"
                      style={{
                        backgroundColor: 'var(--vb-panel)',
                        borderColor: 'var(--vb-line-gold)',
                        color: 'var(--vb-text)',
                      }}
                    >
                      {ROLE_ORDER.map((rId) => (
                        <option key={rId} value={rId}>
                          Role: {ROLE_DEFINITIONS[rId].shortLabel}
                        </option>
                      ))}
                    </select>
                  </div>

                  <button
                    type="button"
                    onClick={() => setLoginModalOpen(true)}
                    className="vb-shell-top-btn hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold cursor-pointer"
                    style={{
                      backgroundColor: 'var(--vb-gold-soft)',
                      borderColor: 'var(--vb-line-gold)',
                      color: 'var(--vb-gold-bright)',
                    }}
                  >
                    <Server className="w-3.5 h-3.5" />
                    Staff Login
                  </button>
                </>
              )}

              {/* Theme Toggle */}
              <button
                type="button"
                onClick={toggleTheme}
                className="vb-shell-top-btn vb-shell-theme-btn p-2 rounded-xl border transition-colors cursor-pointer flex items-center gap-1.5 text-xs font-semibold"
                style={{
                  backgroundColor: 'var(--vb-panel)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-gold)',
                }}
                title={theme === 'dark' ? 'Switch to Cream & Burgundy Light' : 'Switch to Dark Merlot'}
                aria-label="Toggle color theme"
              >
                {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                <span className="hidden sm:inline">
                  {theme === 'dark' ? 'Light' : 'Dark'}
                </span>
              </button>
            </div>
          </div>
        </header>

        {/* Main Workspace Body */}
        <main className="flex-1 px-4 sm:px-6 py-6 max-w-7xl w-full mx-auto space-y-4">
          {sessionMode === 'live' && liveUser?.usingDefaultPassword && (
            <div
              className="vb-shell-security-banner rounded-2xl p-3.5 border flex flex-wrap items-center justify-between gap-3 text-xs"
              style={{
                backgroundColor: 'var(--vb-warning-soft)',
                borderColor: 'rgba(234, 179, 73, 0.45)',
              }}
            >
              <div className="flex items-center gap-2.5">
                <KeyRound className="vb-shell-security-icon w-4 h-4 shrink-0" style={{ color: 'var(--vb-warning)' }} />
                <span>
                  <strong>Security Notice:</strong> This account is still using the initial onboarding
                  password. Rotate it now before activating live M-Pesa/eTIMS credentials.
                </span>
              </div>
              <button
                type="button"
                onClick={() => setChangePwdOpen(true)}
                className="vb-shell-security-btn px-3 py-1.5 rounded-xl font-semibold cursor-pointer"
                style={{ backgroundColor: 'var(--vb-wine)', color: '#f4e8dc' }}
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
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.2 }}
              >
                {children}
              </motion.div>
            </AnimatePresence>
          )}
        </main>
      </div>

      {/* Mobile Bottom Tab Bar */}
      <nav
        className="vb-shell-mobile-bar md:hidden fixed bottom-0 inset-x-0 z-30 border-t px-2 py-1.5 flex items-center justify-around backdrop-blur-md"
        style={{
          backgroundColor: theme === 'dark' ? 'rgba(34, 16, 23, 0.95)' : 'rgba(255, 250, 244, 0.95)',
          borderColor: 'var(--vb-line)',
        }}
      >
        {primaryMobileNav.map((item) => {
          const Icon = item.icon;
          const active = item.id === activeModule;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveModule(item.id)}
              className="flex flex-col items-center gap-0.5 px-2.5 py-1 rounded-xl text-[10px] font-semibold cursor-pointer"
              style={{ color: active ? 'var(--vb-gold)' : 'var(--vb-text-muted)' }}
            >
              <Icon className="w-4 h-4" />
              <span className="truncate max-w-[68px]">{item.label.split(' ')[0]}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          className="flex flex-col items-center gap-0.5 px-2.5 py-1 rounded-xl text-[10px] font-semibold cursor-pointer"
          style={{ color: 'var(--vb-text-muted)' }}
        >
          <Menu className="w-4 h-4" />
          <span>More</span>
        </button>
      </nav>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="md:hidden fixed inset-0 z-50 flex flex-col justify-end">
          <div
            onClick={() => setMobileMenuOpen(false)}
            className="fixed inset-0 bg-black/70 backdrop-blur-sm"
          />
          <div
            className="relative z-10 rounded-t-3xl border-t p-5 space-y-3 max-h-[80vh] overflow-y-auto"
            style={{
              backgroundColor: 'var(--vb-panel)',
              borderColor: 'var(--vb-line-gold)',
            }}
          >
            <div className="flex items-center justify-between">
              <span className="font-display text-lg font-semibold">All Permitted Modules</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 rounded-lg border"
                style={{ borderColor: 'var(--vb-line)' }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {visibleNav.map((item) => {
                const Icon = item.icon;
                const active = item.id === activeModule;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveModule(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className="flex items-center gap-2 p-3 rounded-xl border text-left text-xs font-semibold"
                    style={{
                      backgroundColor: active ? 'var(--vb-gold-soft)' : 'var(--vb-bg-elevated)',
                      borderColor: active ? 'var(--vb-line-gold)' : 'var(--vb-line)',
                      color: active ? 'var(--vb-gold)' : 'var(--vb-text)',
                    }}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
            {isDemoModeAllowed && sessionMode === 'demo' && (
              <button
                type="button"
                onClick={() => {
                  resetDemoData();
                  setMobileMenuOpen(false);
                }}
                className="w-full py-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2"
                style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text-muted)' }}
              >
                <ClipboardCheck className="w-4 h-4" />
                Reset Nakuru Demo Data
              </button>
            )}
          </div>
        </div>
      )}

      <ToastStack toasts={toasts} onDismiss={dismissToast} />
      <LiveLoginModal open={loginModalOpen} onClose={() => setLoginModalOpen(false)} />
      <ChangePasswordModal open={changePwdOpen} onClose={() => setChangePwdOpen(false)} />
    </div>
  );
}

