import {
  BarChart3,
  ClipboardCheck,
  RefreshCw,
  ShoppingCart,
  Store,
  Truck,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useState } from 'react';
import {
  DEMO_BUTCHERY_PRODUCTS,
  DEMO_CARCASS_ORDERS,
  DEMO_CREDIT_CUSTOMERS,
  DEMO_INITIAL_SALES,
  DEMO_RETAIL_BRANCHES,
  type DemoButcheryCategory,
  type DemoButcheryCreditCustomer,
  type DemoButcheryProduct,
  type DemoButcherySaleRecord,
  type DemoButcheryUnit,
  type DemoCarcassOrder,
  type DemoPaymentMethod,
} from '../../data/butcheryDemoData';
import { useVictoriaStore } from '../../store/storeContext';
import { StatusPill } from '../ui/MotionPrimitives';
import { ButcheryAnalyticsView } from './ButcheryAnalyticsView';
import { ButcheryOrdersDebtsView } from './ButcheryOrdersDebtsView';
import { ButcheryPosView } from './ButcheryPosView';
import { ButcheryStockView } from './ButcheryStockView';

type ButcheryTab = 'pos' | 'stock' | 'orders_debts' | 'analytics';

const OFFLINE_STORAGE_KEY = 'vb_butchery_demo_offline_outbox_v1';

export function ButcheryDemoModule() {
  const { pushToast } = useVictoriaStore();

  const [tab, setTab] = useState<ButcheryTab>('pos');
  const [viewRole, setViewRole] = useState<'salesperson' | 'main_office'>('salesperson');
  const [isOffline, setIsOffline] = useState(false);

  const [products, setProducts] = useState<DemoButcheryProduct[]>(DEMO_BUTCHERY_PRODUCTS);
  const [creditCustomers, setCreditCustomers] =
    useState<DemoButcheryCreditCustomer[]>(DEMO_CREDIT_CUSTOMERS);
  const [carcassOrders, setCarcassOrders] = useState<DemoCarcassOrder[]>(DEMO_CARCASS_ORDERS);
  const [sales, setSales] = useState<DemoButcherySaleRecord[]>(DEMO_INITIAL_SALES);

  // Synced deduplication set (simulates server unique clientReceiptId guard)
  const [serverSyncedIds, setServerSyncedIds] = useState<Set<string>>(
    () => new Set(DEMO_INITIAL_SALES.map((s) => s.clientReceiptId))
  );

  const queuedOfflineCount = sales.filter((s) => !s.synced).length;

  const handleCompleteSale = (input: {
    items: { productId: string; qty: number }[];
    paymentMethod: DemoPaymentMethod;
    mpesaRef?: string;
    customerId?: string;
  }) => {
    const productMap = new Map(products.map((p) => [p.id, p]));
    const builtItems = input.items
      .map((line) => {
        const p = productMap.get(line.productId);
        if (!p) return null;
        return {
          productId: p.id,
          productName: p.name,
          unit: p.unit,
          qty: line.qty,
          unitPriceKes: p.sellingPriceKes,
          unitCostKes: p.allocatedCostKes,
          lineTotalKes: Math.round(line.qty * p.sellingPriceKes),
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    const totalKes = builtItems.reduce((s, it) => s + it.lineTotalKes, 0);
    const totalCostKes = builtItems.reduce(
      (s, it) => s + Math.round(it.qty * it.unitCostKes),
      0
    );

    let customerName = 'Walk-In Customer';
    if (input.paymentMethod === 'credit') {
      const cust = creditCustomers.find((c) => c.id === input.customerId);
      if (!cust) return { ok: false, message: 'Customer not found.' };
      if (cust.overdueDays > 30 && cust.currentDebtKes > 0) {
        return {
          ok: false,
          message: `Blocked: ${cust.name} has unpaid debt ${cust.overdueDays} days overdue (>30d lock). Finance approval required.`,
        };
      }
      if (cust.currentDebtKes + totalKes > cust.creditLimitKes) {
        return {
          ok: false,
          message: `Blocked: Sale exceeds ${cust.name} credit limit.`,
        };
      }
      customerName = cust.name;
      setCreditCustomers((prev) =>
        prev.map((c) =>
          c.id === cust.id ? { ...c, currentDebtKes: c.currentDebtKes + totalKes } : c
        )
      );
    }

    const seqNum = sales.length + 1;
    const clientReceiptId = `GLG-${isOffline ? 'OFF' : 'ON'}-${Date.now().toString(36).toUpperCase()}-${seqNum}`;
    const newSale: DemoButcherySaleRecord = {
      id: `sale-${seqNum}-${Date.now()}`,
      clientReceiptId,
      receiptNo: `GLG-2614-${String(seqNum).padStart(3, '0')}`,
      createdAt: 'Just now',
      paymentMethod: input.paymentMethod,
      mpesaRef: input.mpesaRef,
      customerId: input.customerId,
      customerName,
      items: builtItems,
      totalKes,
      totalCostKes,
      synced: !isOffline,
    };

    // Deduct sold quantities from shelf stock immediately
    const qtyByProd = new Map<string, number>();
    for (const it of builtItems) {
      qtyByProd.set(it.productId, (qtyByProd.get(it.productId) ?? 0) + it.qty);
    }
    setProducts((prev) =>
      prev.map((p) => {
        const soldDelta = qtyByProd.get(p.id) ?? 0;
        return soldDelta > 0 ? { ...p, soldQty: Number((p.soldQty + soldDelta).toFixed(3)) } : p;
      })
    );

    if (isOffline) {
      try {
        const existing = JSON.parse(localStorage.getItem(OFFLINE_STORAGE_KEY) || '[]');
        localStorage.setItem(OFFLINE_STORAGE_KEY, JSON.stringify([newSale, ...existing]));
      } catch {
        // ignore storage quota errors in demo
      }
      pushToast({
        tone: 'warning',
        title: `Saved Offline (${newSale.receiptNo})`,
        description: `Queued safely with key ${clientReceiptId} until internet returns.`,
      });
    } else {
      setServerSyncedIds((prev) => new Set(prev).add(clientReceiptId));
      pushToast({
        tone: 'success',
        title: `Sale Completed (${newSale.receiptNo})`,
        description: `${customerName} · Receipt posted & stock updated automatically.`,
      });
    }

    setSales((prev) => [newSale, ...prev]);
    return { ok: true, message: 'Sale recorded', sale: newSale };
  };

  const handleSyncOfflineQueue = () => {
    if (isOffline) {
      pushToast({
        tone: 'danger',
        title: 'Still Offline',
        description: 'Turn internet back ON before syncing queued receipts.',
      });
      return;
    }

    const pending = sales.filter((s) => !s.synced);
    if (pending.length === 0) {
      pushToast({
        tone: 'info',
        title: 'Already Up To Date',
        description: 'All receipts are synced. Re-running sync creates 0 duplicates.',
      });
      return;
    }

    let createdCount = 0;
    let skippedDupCount = 0;
    const nextIds = new Set(serverSyncedIds);
    for (const row of pending) {
      if (nextIds.has(row.clientReceiptId)) {
        skippedDupCount += 1;
      } else {
        nextIds.add(row.clientReceiptId);
        createdCount += 1;
      }
    }
    setServerSyncedIds(nextIds);
    setSales((prev) => prev.map((s) => ({ ...s, synced: true })));
    try {
      localStorage.removeItem(OFFLINE_STORAGE_KEY);
    } catch {
      // ignore
    }

    pushToast({
      tone: 'success',
      title: `Synced ${createdCount} Offline Receipt(s)`,
      description: `0 duplicates (${skippedDupCount} idempotent checks skipped cleanly).`,
    });
  };

  const handleRecordLoss = (productId: string, lossQty: number) => {
    setProducts((prev) =>
      prev.map((p) =>
        p.id === productId ? { ...p, lossQty: Number((p.lossQty + lossQty).toFixed(2)) } : p
      )
    );
    pushToast({
      tone: 'info',
      title: 'Loss Recorded',
      description: 'Shop stock balance & daily loss report updated.',
    });
  };

  const handleSavePhysicalCount = (counts: Record<string, number>) => {
    setProducts((prev) =>
      prev.map((p) => ({
        ...p,
        physicalCountQty: counts[p.id] ?? p.physicalCountQty,
      }))
    );
    pushToast({
      tone: 'success',
      title: 'End-of-Day Count Synced',
      description: 'Closing weights & variance synced to Main Office.',
    });
  };

  const handleCreateCarcassOrder = (input: {
    destinationType: 'Hotel' | 'Gilgil Main Butchery';
    destinationName: string;
    carcassType: string;
    quantityKg: number;
    unitPriceKes: number;
  }) => {
    const num = carcassOrders.length + 1;
    const order: DemoCarcassOrder = {
      id: `co-${Date.now()}`,
      orderNumber: `CARC-${input.destinationType === 'Hotel' ? 'HTL' : 'GLG'}-2614-0${num}`,
      destinationType: input.destinationType,
      destinationName: input.destinationName,
      carcassType: input.carcassType,
      quantityKg: input.quantityKg,
      unitPriceKes: input.unitPriceKes,
      totalKes: Math.round(input.quantityKg * input.unitPriceKes),
      status: 'Submitted',
      requestedAt: 'Just now',
      syncedToMainSystem: true,
    };
    setCarcassOrders((prev) => [order, ...prev]);
    pushToast({
      tone: 'success',
      title: `${order.orderNumber} Sent`,
      description: `Carcass order synced to Main System for ${input.destinationName}.`,
    });
  };

  const handleRecordDebtPayment = (
    customerId: string,
    amountKes: number,
    method: 'cash' | 'mpesa'
  ) => {
    setCreditCustomers((prev) =>
      prev.map((c) => {
        if (c.id !== customerId) return c;
        const nextDebt = Math.max(0, c.currentDebtKes - amountKes);
        return {
          ...c,
          currentDebtKes: nextDebt,
          overdueDays: nextDebt <= 0 ? 0 : c.overdueDays,
        };
      })
    );
    pushToast({
      tone: 'success',
      title: 'Debt Payment Recorded',
      description: `${method.toUpperCase()} collection posted to Gilgil & Main Office.`,
    });
  };

  const handleAddProduct = (input: {
    name: string;
    category: DemoButcheryCategory;
    unit: DemoButcheryUnit;
    sellingPriceKes: number;
    allocatedCostKes: number;
    openingQty: number;
  }) => {
    const newProd: DemoButcheryProduct = {
      id: `prd-glg-custom-${Date.now()}`,
      sku: `GLG-NEW-${products.length + 1}`,
      name: input.name,
      category: input.category,
      unit: input.unit,
      sellingPriceKes: input.sellingPriceKes,
      allocatedCostKes: input.allocatedCostKes,
      costMethod: 'recipe_override',
      openingQty: input.openingQty,
      receivedFromPlantQty: 0,
      soldQty: 0,
      lossQty: 0,
    };
    setProducts((prev) => [...prev, newProd]);
    pushToast({
      tone: 'success',
      title: `${input.name} Added`,
      description: 'Now available on the Gilgil POS & Analytics.',
    });
  };

  return (
    <div className="space-y-5">
      {/* Interactive Demo Banner & Switchers */}
      <section className="vb-card-gold rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill label="Step 4 Linked Demo · Sample Data Only" tone="gold" pulse />
            <StatusPill label="Gilgil Main Butchery (Active)" tone="success" />
            <StatusPill label="Other Branches: Coming Soon" tone="info" />
          </div>
          <h2 className="font-display text-xl sm:text-2xl font-bold flex items-center gap-2">
            <Store className="w-5 h-5" style={{ color: 'var(--vb-accent-strong)' }} />
            Butchery Subsystem Preview — Gilgil Main Shop
          </h2>
          <p className="text-xs max-w-2xl" style={{ color: 'var(--vb-text-muted)' }}>
            Interactive walkthrough using sample data (zero live database changes). Test the Salesperson POS, digital scale, M-Pesa Till Sandbox, offline sync, stock counts, carcass orders, debts, and cut costing P&amp;L.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Role Switcher (Salesperson vs Main Office) */}
          <div className="flex rounded-xl border overflow-hidden text-xs font-semibold" style={{ borderColor: 'var(--vb-line)' }}>
            <button
              type="button"
              onClick={() => setViewRole('salesperson')}
              className="px-3 py-2 cursor-pointer"
              style={{
                backgroundColor: viewRole === 'salesperson' ? 'var(--vb-accent-strong)' : 'var(--vb-panel)',
                color: viewRole === 'salesperson' ? '#fff' : 'var(--vb-text)',
              }}
            >
              Salesperson View
            </button>
            <button
              type="button"
              onClick={() => setViewRole('main_office')}
              className="px-3 py-2 cursor-pointer"
              style={{
                backgroundColor: viewRole === 'main_office' ? 'var(--vb-accent-strong)' : 'var(--vb-panel)',
                color: viewRole === 'main_office' ? '#fff' : 'var(--vb-text)',
              }}
            >
              Main Office View
            </button>
          </div>

          {/* Offline Simulator Toggle */}
          <button
            type="button"
            onClick={() => setIsOffline((v) => !v)}
            className="px-3 py-2 text-xs vb-btn-secondary inline-flex items-center gap-1.5 cursor-pointer"
          >
            {isOffline ? <WifiOff className="w-3.5 h-3.5" style={{ color: 'var(--vb-danger)' }} /> : <Wifi className="w-3.5 h-3.5" style={{ color: 'var(--vb-success)' }} />}
            {isOffline ? 'Offline Mode (Sim)' : 'Online'}
          </button>

          {/* Sync Offline Sales */}
          <button
            type="button"
            onClick={handleSyncOfflineQueue}
            className="px-3.5 py-2 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Sync Offline ({queuedOfflineCount})
          </button>
        </div>
      </section>

      {/* Butchery Subsystem Tabs */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: 'pos', label: '1. Fast Counter POS', icon: ShoppingCart },
            { id: 'stock', label: '2. Stock, Counts & Losses', icon: ClipboardCheck },
            { id: 'orders_debts', label: '3. Carcass Orders & Debts', icon: Truck },
            { id: 'analytics', label: '4. Cut Costing P&L & Best/Slow Sellers', icon: BarChart3 },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className="px-4 py-2.5 rounded-xl border text-xs font-bold inline-flex items-center gap-2 cursor-pointer transition-colors"
              style={{
                backgroundColor: active ? 'var(--vb-accent-strong)' : 'var(--vb-panel)',
                borderColor: active ? 'var(--vb-accent-strong)' : 'var(--vb-line)',
                color: active ? '#fff' : 'var(--vb-text)',
              }}
            >
              <Icon className="w-4 h-4" />
              {item.label}
            </button>
          );
        })}
      </div>

      {tab === 'pos' && (
        <ButcheryPosView
          products={products}
          creditCustomers={creditCustomers}
          sales={sales}
          isOffline={isOffline}
          onCompleteSale={handleCompleteSale}
        />
      )}

      {tab === 'stock' && (
        <ButcheryStockView
          products={products}
          onRecordLoss={handleRecordLoss}
          onSavePhysicalCount={handleSavePhysicalCount}
        />
      )}

      {tab === 'orders_debts' && (
        <ButcheryOrdersDebtsView
          carcassOrders={carcassOrders}
          creditCustomers={creditCustomers}
          onCreateCarcassOrder={handleCreateCarcassOrder}
          onRecordDebtPayment={handleRecordDebtPayment}
        />
      )}

      {tab === 'analytics' && (
        <ButcheryAnalyticsView
          viewRole={viewRole}
          branches={DEMO_RETAIL_BRANCHES}
          products={products}
          sales={sales}
          onAddProduct={handleAddProduct}
        />
      )}
    </div>
  );
}

