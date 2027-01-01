import { Component, lazy, Suspense, type ErrorInfo, type ReactNode } from 'react';
import { ForcePasswordGate } from './components/auth/ForcePasswordGate';
import { StaffLoginGate } from './components/auth/LiveLoginModal';
import { LockScreenGate } from './components/auth/LockScreenGate';
import { VICTORIA_BRAND } from './components/brand/brandConstants';
import { BrandedAuthBackdrop, VictoriaCrest } from './components/brand/VictoriaCrest';
import { RoleDashboard } from './components/dashboard/RoleDashboard';
import { FirstLoginWorkOverlay } from './components/guided/MyWorkTodayPanel';
import { AppShell } from './components/layout/AppShell';
import { SkeletonDashboard, ToastStack } from './components/ui/MotionPrimitives';
import { VictoriaStoreProvider } from './store/VictoriaStore';
import { useVictoriaStore } from './store/storeContext';

const BrandedDocumentModal = lazy(() =>
  import('./components/documents/BrandedDocumentModal').then((m) => ({
    default: m.BrandedDocumentModal,
  }))
);

const RoleDashboardModule = lazy(() =>
  import('./components/modules/DirectorApprovalsModule').then((m) => ({
    default: m.DirectorApprovalsModule,
  }))
);

const OrdersModule = lazy(() =>
  import('./components/modules/OrdersModule').then((m) => ({ default: m.OrdersModule }))
);
const StockColdRoomsModule = lazy(() =>
  import('./components/modules/StockColdRoomsModule').then((m) => ({
    default: m.StockColdRoomsModule,
  }))
);
const ProcessingPackagingModule = lazy(() =>
  import('./components/modules/ProcessingPackagingModule').then((m) => ({
    default: m.ProcessingPackagingModule,
  }))
);
const PurchasesSuppliersModule = lazy(() =>
  import('./components/modules/PurchasesSuppliersModule').then((m) => ({
    default: m.PurchasesSuppliersModule,
  }))
);
const SuppliesServicesModule = lazy(() =>
  import('./components/modules/SuppliesServicesModule').then((m) => ({
    default: m.SuppliesServicesModule,
  }))
);
const DeliveriesModule = lazy(() =>
  import('./components/modules/DeliveriesModule').then((m) => ({ default: m.DeliveriesModule }))
);
const CustomersCreditModule = lazy(() =>
  import('./components/modules/CustomersCreditModule').then((m) => ({
    default: m.CustomersCreditModule,
  }))
);
const PaymentsCashierModule = lazy(() =>
  import('./components/modules/PaymentsCashierModule').then((m) => ({
    default: m.PaymentsCashierModule,
  }))
);
const AccountsReportsModule = lazy(() =>
  import('./components/modules/AccountsReportsModule').then((m) => ({
    default: m.AccountsReportsModule,
  }))
);
const UsersRolesModule = lazy(() =>
  import('./components/modules/UsersRolesModule').then((m) => ({ default: m.UsersRolesModule }))
);
const AuditTrailModule = lazy(() =>
  import('./components/modules/AuditTrailModule').then((m) => ({ default: m.AuditTrailModule }))
);
const ButcheryHubModule = lazy(() =>
  import('./components/butchery/ButcheryHubModule').then((m) => ({ default: m.ButcheryHubModule }))
);
const ButcheryDemoModule = lazy(() =>
  import('./components/butchery/ButcheryDemoModule').then((m) => ({ default: m.ButcheryDemoModule }))
);

function ActiveModuleView() {
  const { activeModule } = useVictoriaStore();

  switch (activeModule) {
    case 'dashboard':
      return <RoleDashboard />;
    case 'approvals':
      return <RoleDashboardModule />;
    case 'orders':
      return <OrdersModule />;
    case 'stock':
      return <StockColdRoomsModule />;
    case 'processing':
      return <ProcessingPackagingModule />;
    case 'purchases':
      return <PurchasesSuppliersModule />;
    case 'supplies':
      return <SuppliesServicesModule />;
    case 'deliveries':
      return <DeliveriesModule />;
    case 'customers':
      return <CustomersCreditModule />;
    case 'payments':
      return <PaymentsCashierModule />;
    case 'butchery_hub':
      return <ButcheryHubModule />;
    case 'butchery_demo':
      return <ButcheryDemoModule />;
    case 'reports':
      return <AccountsReportsModule />;
    case 'users':
      return <UsersRolesModule />;
    case 'audit':
      return <AuditTrailModule />;
    default:
      return <RoleDashboard />;
  }
}

function RecoveryCodesModal({
  codes,
  onDone,
}: {
  codes: string[];
  onDone: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs vb-print-backdrop">
      <div
        className="vb-shell-frame w-full max-w-md rounded-3xl p-6 space-y-4 shadow-2xl vb-print-sheet"
        style={{ backgroundColor: 'var(--vb-bg)' }}
      >
        <div className="space-y-1">
          <p className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--vb-accent-strong)' }}>
            Save These Backup Codes Now
          </p>
          <h2 className="text-lg font-bold">Your 8 Emergency Recovery Codes</h2>
          <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
            Print or write down these codes and keep them in a safe place. If you ever lose your phone, any one code will let you sign in once. These codes will not be shown again.
          </p>
        </div>

        <div
          className="grid grid-cols-2 gap-2 p-3.5 rounded-2xl border font-mono text-sm font-bold text-center"
          style={{ backgroundColor: 'var(--vb-surface)', borderColor: 'var(--vb-line-gold)' }}
        >
          {codes.map((c) => (
            <div key={c} className="py-1.5 rounded-lg border select-all" style={{ borderColor: 'var(--vb-line)' }}>
              {c}
            </div>
          ))}
        </div>

        <div className="flex items-center justify-between gap-2 pt-2 vb-no-print">
          <button
            type="button"
            onClick={() => window.print()}
            className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
          >
            Print Codes
          </button>
          <button
            type="button"
            onClick={onDone}
            className="px-5 py-2 text-xs vb-btn-primary cursor-pointer"
          >
            I Have Saved These Codes
          </button>
        </div>
      </div>
    </div>
  );
}

function AppContent() {
  const {
    isDemoModeAllowed,
    isAuthChecking,
    sessionMode,
    liveUser,
    isSessionLocked,
    freshRecoveryCodes,
    clearFreshRecoveryCodes,
    toasts,
    dismissToast,
  } = useVictoriaStore();

  if (!isDemoModeAllowed && isAuthChecking) {
    return (
      <BrandedAuthBackdrop>
        <div className="vb-shell-frame rounded-3xl px-8 py-7 flex flex-col items-center gap-3 max-w-sm text-center">
          <VictoriaCrest size={54} />
          <p className="text-xs font-bold uppercase tracking-[0.16em]" style={{ color: 'var(--vb-accent-strong)' }}>
            {VICTORIA_BRAND.legalName}
          </p>
          <p className="text-[11px] font-medium" style={{ color: 'var(--vb-text-muted)' }}>
            Verifying staff session...
          </p>
        </div>
      </BrandedAuthBackdrop>
    );
  }

  if (sessionMode === 'live' && isSessionLocked) {
    return (
      <>
        <LockScreenGate />
        <ToastStack toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  if (sessionMode === 'live' && liveUser?.usingDefaultPassword) {
    return (
      <>
        <ForcePasswordGate />
        <ToastStack toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  if (!isDemoModeAllowed && sessionMode !== 'live') {
    return (
      <>
        <StaffLoginGate />
        <ToastStack toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  return (
    <>
      <AppShell>
        <Suspense fallback={<SkeletonDashboard />}>
          <ActiveModuleView />
        </Suspense>
      </AppShell>
      <FirstLoginWorkOverlay
        enabledForRoles={[
          'store',
          'production',
          'procurement',
          'finance',
          'cashier',
          'butchery_salesperson',
          'ops',
          'admin',
        ]}
      />
      <Suspense fallback={null}>
        <BrandedDocumentModal />
      </Suspense>
      {freshRecoveryCodes && freshRecoveryCodes.length > 0 && (
        <RecoveryCodesModal
          codes={freshRecoveryCodes}
          onDone={clearFreshRecoveryCodes}
        />
      )}
    </>
  );
}

function PlainNotFound() {
  return (
    <main className="min-h-screen flex items-center justify-center bg-white text-zinc-900 p-8 text-center">
      <div>
        <h1 className="text-3xl font-bold mb-2">404</h1>
        <p className="text-sm text-zinc-600">The page you requested could not be found.</p>
      </div>
    </main>
  );
}

class AppErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || 'Unexpected display error.' };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Victoria Butchery UI error boundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <BrandedAuthBackdrop>
          <div
            className="vb-shell-frame rounded-3xl px-7 py-6 max-w-md text-center space-y-3"
            style={{ backgroundColor: 'var(--vb-bg)', color: 'var(--vb-text)' }}
          >
            <VictoriaCrest size={48} className="mx-auto" />
            <h1 className="text-lg font-bold">Something went wrong on this screen</h1>
            <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
              Your work saved on the server is safe. Reload the page to continue.
            </p>
            <p className="text-[11px] font-mono break-all" style={{ color: 'var(--vb-danger)' }}>
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-5 py-2.5 text-xs vb-btn-primary cursor-pointer"
            >
              Reload Screen
            </button>
          </div>
        </BrandedAuthBackdrop>
      );
    }
    return this.props.children;
  }
}

export function App() {
  if (typeof window !== 'undefined') {
    const p = window.location.pathname;
    if (p !== '/' && p !== '/index.html') {
      return <PlainNotFound />;
    }
  }
  return (
    <AppErrorBoundary>
      <VictoriaStoreProvider>
        <AppContent />
      </VictoriaStoreProvider>
    </AppErrorBoundary>
  );
}

export default App;
