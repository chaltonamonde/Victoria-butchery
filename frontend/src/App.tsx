import { lazy, Suspense } from 'react';
import { RoleDashboard } from './components/dashboard/RoleDashboard';
import { AppShell } from './components/layout/AppShell';
import { SkeletonDashboard } from './components/ui/MotionPrimitives';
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

export function App() {
  return (
    <VictoriaStoreProvider>
      <AppShell>
        <Suspense fallback={<SkeletonDashboard />}>
          <ActiveModuleView />
        </Suspense>
      </AppShell>
      <Suspense fallback={null}>
        <BrandedDocumentModal />
      </Suspense>
    </VictoriaStoreProvider>
  );
}

export default App;
