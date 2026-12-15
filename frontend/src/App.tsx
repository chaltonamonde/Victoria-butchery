import { lazy, Suspense } from 'react';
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
    case 'orders':
      return <OrdersModule />;
    case 'stock':
      return <StockColdRoomsModule />;
    case 'processing':
      return <ProcessingPackagingModule />;
    case 'purchases':
      return <PurchasesSuppliersModule />;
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

function AppContent() {
  const {
    isDemoModeAllowed,
    isAuthChecking,
    sessionMode,
    liveUser,
    isSessionLocked,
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
    </>
  );
}

export function App() {
  return (
    <VictoriaStoreProvider>
      <AppContent />
    </VictoriaStoreProvider>
  );
}

export default App;
