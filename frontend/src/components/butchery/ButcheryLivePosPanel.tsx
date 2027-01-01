import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  CloudOff,
  CloudUpload,
  CreditCard,
  Minus,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  Scale,
  ShoppingCart,
  Smartphone,
  Split,
  Trash2,
  X,
} from 'lucide-react';
import {
  victoriaApi,
  type ButcheryLiveProduct,
  type ButcheryMpesaPromptRecord,
  type ButcheryPaymentMethodApi,
  type ButcheryPosStateResponse,
  type ButcherySaleRecord,
  type CreateButcherySaleInput,
} from '../../api/victoriaApi';
import {
  enqueueOfflineSale,
  evaluateOfflineCreditGuard,
  isLikelyNetworkDisconnectError,
  listOfflineSales,
  removeOfflineSale,
  updateOfflineSaleStatus,
  type OfflineQueuedSale,
} from '../../lib/butcheryOfflineDb';
import { useVictoriaStore } from '../../store/storeContext';
import { formatKes } from '../../utils/formatters';
import { ButcheryScaleBar } from './ButcheryScaleBar';

interface CartLine {
  product: ButcheryLiveProduct;
  quantity: number;
  scaleMeasured: boolean;
}

interface Props {
  products: ButcheryLiveProduct[];
  posState: ButcheryPosStateResponse | null;
  branchId: string;
  isOffline: boolean;
  onSaleCompleted: () => Promise<void>;
}

const UNIT_LABEL: Record<ButcheryLiveProduct['unit'], string> = {
  KG: 'kg',
  PIECE: 'pc',
  CUP: 'cup',
  TRAY: 'tray',
  CARTON: 'ctn',
};

const CATEGORY_LABELS: Record<'ALL' | ButcheryLiveProduct['category'], string> = {
  ALL: 'All Cuts',
  BEEF: 'Beef',
  GOAT: 'Goat',
  LAMB: 'Lamb',
  MUTTON: 'Mutton',
  FISH: 'Fish',
  CHICKEN: 'Chicken',
  CAPON: 'Capon',
  PORK: 'Pork',
  GOAT_LAMB: 'Goat & Lamb',
  SOUP: 'Bone Soup',
  VALUE_ADDED: 'Value-Added',
  OTHER: 'Other',
};

function generateClientReceiptId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `POS-${crypto.randomUUID()}`;
  }
  return `POS-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function ButcheryLivePosPanel({
  products,
  posState,
  branchId,
  isOffline,
  onSaleCompleted,
}: Props) {
  const { pushToast, liveUser, isDemoModeAllowed } = useVictoriaStore();
  const [category, setCategory] = useState<'ALL' | ButcheryLiveProduct['category']>('ALL');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [customQtyByProd, setCustomQtyByProd] = useState<Record<string, string>>({});
  const [offlineQueue, setOfflineQueue] = useState<OfflineQueuedSale[]>([]);
  const [syncingQueue, setSyncingQueue] = useState(false);
  const [showQueueDrawer, setShowQueueDrawer] = useState(false);
  const prevOfflineRef = useRef(isOffline);

  // Payment fields
  const [paymentMethod, setPaymentMethod] = useState<ButcheryPaymentMethodApi>('CASH');
  const [cashTendered, setCashTendered] = useState('');
  const [mpesaCode, setMpesaCode] = useState('');
  const [mpesaPhone, setMpesaPhone] = useState('');
  const [mpesaPrompt, setMpesaPrompt] = useState<ButcheryMpesaPromptRecord | null>(null);
  const [mpesaBusy, setMpesaBusy] = useState(false);
  const [customerId, setCustomerId] = useState('');
  const [splitCash, setSplitCash] = useState('');
  const [splitMpesa, setSplitMpesa] = useState('');
  const [splitCredit, setSplitCredit] = useState('');
  const [notes, setNotes] = useState('');

  // Pending clientReceiptId stays stable across retries until cart succeeds or changes
  const [pendingClientReceiptId, setPendingClientReceiptId] = useState<string>(() =>
    generateClientReceiptId()
  );
  const [submitting, setSubmitting] = useState(false);
  const [lastReceipt, setLastReceipt] = useState<ButcherySaleRecord | null>(null);

  // Load persisted IndexedDB offline sales outbox on mount / branch switch
  useEffect(() => {
    let cancelled = false;
    listOfflineSales(branchId)
      .then((rows) => {
        if (!cancelled) setOfflineQueue(rows);
      })
      .catch(() => {
        // ignore storage errors
      });
    return () => {
      cancelled = true;
    };
  }, [branchId]);

  const syncInFlightRef = useRef(false);

  const syncPendingOfflineSales = useCallback(async () => {
    if (isOffline || syncInFlightRef.current) return;
    syncInFlightRef.current = true;
    let syncedCount = 0;
    let duplicateCount = 0;
    let failedCount = 0;
    try {
      const queued = await listOfflineSales(branchId);
      if (queued.length === 0) return;

      setSyncingQueue(true);

      for (const entry of queued) {
        await updateOfflineSaleStatus(entry.clientReceiptId, { status: 'SYNCING' });
        try {
          const res = await victoriaApi.createButcherySale({
            ...entry.payload,
            syncState: 'SYNCED_OFFLINE',
            offlineCreatedAt: entry.queuedAt,
          });
          await removeOfflineSale(entry.clientReceiptId);
          if (res.duplicate) {
            duplicateCount += 1;
          } else {
            syncedCount += 1;
          }
        } catch (err) {
          failedCount += 1;
          await updateOfflineSaleStatus(entry.clientReceiptId, {
            status: 'FAILED',
            attempts: entry.attempts + 1,
            lastError: err instanceof Error ? err.message : 'Sync failed',
          });
        }
      }

      const remaining = await listOfflineSales(branchId);
      setOfflineQueue(remaining);

      if (syncedCount > 0 || duplicateCount > 0) {
        pushToast({
          tone: 'success',
          title: `Offline Sync Complete (${syncedCount} uploaded${duplicateCount > 0 ? `, ${duplicateCount} duplicate skipped` : ''})`,
          description:
            failedCount > 0
              ? `${failedCount} receipt(s) still need review in the Offline Outbox.`
              : 'All offline counter sales synced cleanly to Neon & Main Office with zero duplicates.',
        });
        await onSaleCompleted();
      } else if (failedCount > 0) {
        pushToast({
          tone: 'warning',
          title: `Offline sync paused (${failedCount} failed)`,
          description: 'Open the Pending Offline Outbox to inspect, retry, or discard invalid receipts.',
        });
      }
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Offline sync error',
        description: err instanceof Error ? err.message : 'Unable to sync offline sales.',
      });
    } finally {
      syncInFlightRef.current = false;
      setSyncingQueue(false);
    }
  }, [branchId, isOffline, onSaleCompleted, pushToast]);

  // Auto-sync when connectivity returns (real online event or turning off Simulate Offline)
  useEffect(() => {
    const wasOffline = prevOfflineRef.current;
    prevOfflineRef.current = isOffline;
    if (wasOffline && !isOffline && offlineQueue.length > 0) {
      void syncPendingOfflineSales();
    }
  }, [isOffline, offlineQueue.length, syncPendingOfflineSales]);

  const stockMap = useMemo(() => {
    const m = new Map<string, ButcheryPosStateResponse['stockByProduct'][number]>();
    for (const s of posState?.stockByProduct ?? []) {
      m.set(s.productId, s);
    }
    return m;
  }, [posState]);

  const sellableProducts = useMemo(
    () =>
      products.filter(
        (p) => p.availableInButchery && (category === 'ALL' || p.category === category)
      ),
    [products, category]
  );

  const selectedCustomer = useMemo(
    () => (posState?.creditCustomers ?? []).find((c) => c.id === customerId) ?? null,
    [posState, customerId]
  );

  const cartTotalKes = useMemo(
    () =>
      Math.round(
        cart.reduce((sum, line) => sum + line.quantity * (line.product.retailPriceKes ?? 0), 0) * 100
      ) / 100,
    [cart]
  );

  const cartTotalKg = useMemo(
    () =>
      Math.round(
        cart.reduce(
          (sum, line) =>
            sum +
            (line.product.unit === 'KG'
              ? line.quantity
              : line.quantity * line.product.unitWeightKg),
          0
        ) * 1000
      ) / 1000,
    [cart]
  );

  const weightProducts = useMemo(
    () =>
      products.filter(
        (p) => p.availableInButchery && p.unit === 'KG' && p.retailPriceKes != null && p.retailPriceKes > 0
      ),
    [products]
  );

  const addToCart = (product: ButcheryLiveProduct, addQty: number, scaleMeasured = false) => {
    if (!(addQty > 0)) return;
    if (!(product.retailPriceKes != null && product.retailPriceKes > 0)) {
      pushToast({
        tone: 'warning',
        title: 'Price not set yet',
        description: `${product.name} cannot be sold until Finance sets its price.`,
      });
      return;
    }
    setPendingClientReceiptId(generateClientReceiptId());
    setCart((prev) => {
      const idx = prev.findIndex((c) => c.product.id === product.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = {
          ...next[idx],
          quantity: Math.round((next[idx].quantity + addQty) * 1000) / 1000,
          scaleMeasured: next[idx].scaleMeasured || scaleMeasured,
        };
        return next;
      }
      return [...prev, { product, quantity: Math.round(addQty * 1000) / 1000, scaleMeasured }];
    });
  };

  const updateLineQty = (productId: string, nextQty: number) => {
    setPendingClientReceiptId(generateClientReceiptId());
    if (!(nextQty > 0)) {
      setCart((prev) => prev.filter((c) => c.product.id !== productId));
      return;
    }
    setCart((prev) =>
      prev.map((c) =>
        c.product.id === productId ? { ...c, quantity: Math.round(nextQty * 1000) / 1000 } : c
      )
    );
  };

  const clearCart = () => {
    setCart([]);
    setCashTendered('');
    setMpesaCode('');
    setMpesaPrompt(null);
    setSplitCash('');
    setSplitMpesa('');
    setSplitCredit('');
    setNotes('');
    setPendingClientReceiptId(generateClientReceiptId());
  };

  const mpesaDueAmount =
    paymentMethod === 'MPESA' ? cartTotalKes : Number(splitMpesa) || 0;

  const handleSendBuyGoodsStk = async () => {
    if (!mpesaPhone.trim() || !(mpesaDueAmount > 0)) {
      pushToast({
        tone: 'warning',
        title: 'Enter phone & M-Pesa amount',
        description: 'Add items to cart and enter the customer Safaricom phone number first.',
      });
      return;
    }
    setMpesaBusy(true);
    try {
      const res = await victoriaApi.initiateButcheryBuyGoodsStk({
        branchId,
        phoneNumber: mpesaPhone.trim(),
        amountKes: mpesaDueAmount,
      });
      setMpesaPrompt(res.prompt);
      pushToast({
        tone: 'info',
        title: `BuyGoods Prompt Sent (${res.prompt.mpesaMode})`,
        description: res.prompt.customerMessage || 'Waiting for customer M-Pesa PIN confirmation.',
      });
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Could not send M-Pesa prompt',
        description: err instanceof Error ? err.message : 'Request failed.',
      });
    } finally {
      setMpesaBusy(false);
    }
  };

  const handleCheckBuyGoodsStatus = async () => {
    if (!mpesaPrompt) return;
    setMpesaBusy(true);
    try {
      const res = await victoriaApi.fetchButcheryMpesaPromptStatus(mpesaPrompt.checkoutRequestId);
      setMpesaPrompt(res.prompt);
      if (res.prompt.status === 'CONFIRMED' && res.prompt.mpesaReceiptCode) {
        setMpesaCode(res.prompt.mpesaReceiptCode);
        pushToast({
          tone: 'success',
          title: 'M-Pesa Till payment confirmed!',
          description: `Receipt code ${res.prompt.mpesaReceiptCode} auto-filled. Click Complete Sale.`,
        });
      }
    } catch (err) {
      pushToast({
        tone: 'warning',
        title: 'Status check failed',
        description: err instanceof Error ? err.message : 'Try again or enter SMS code manually.',
      });
    } finally {
      setMpesaBusy(false);
    }
  };

  const handleSimulateBuyGoods = async (succeed: boolean) => {
    if (!mpesaPrompt) return;
    setMpesaBusy(true);
    try {
      const res = await victoriaApi.simulateButcheryMpesaPrompt(
        mpesaPrompt.checkoutRequestId,
        succeed
      );
      setMpesaPrompt(res.prompt);
      if (res.prompt.status === 'CONFIRMED' && res.prompt.mpesaReceiptCode) {
        setMpesaCode(res.prompt.mpesaReceiptCode);
        pushToast({
          tone: 'success',
          title: 'Sandbox BuyGoods Paid!',
          description: `Code ${res.prompt.mpesaReceiptCode} auto-filled into receipt.`,
        });
      } else {
        pushToast({
          tone: 'warning',
          title: 'Sandbox Prompt Cancelled',
          description: res.prompt.resultDesc || 'Customer cancelled M-Pesa prompt.',
        });
      }
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Simulation failed',
        description: err instanceof Error ? err.message : 'Request failed.',
      });
    } finally {
      setMpesaBusy(false);
    }
  };

  const cashChange = useMemo(() => {
    const paid = Number(cashTendered);
    if (!cashTendered || Number.isNaN(paid)) return null;
    return Math.round((paid - cartTotalKes) * 100) / 100;
  }, [cashTendered, cartTotalKes]);

  const splitSum = useMemo(() => {
    return (
      Math.round(
        ((Number(splitCash) || 0) + (Number(splitMpesa) || 0) + (Number(splitCredit) || 0)) * 100
      ) / 100
    );
  }, [splitCash, splitMpesa, splitCredit]);

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cart.length === 0) {
      pushToast({
        tone: 'warning',
        title: 'Empty cart',
        description: 'Tap one or more meat cuts, chicken pieces, or bone soup cups first.',
      });
      return;
    }

    const usesCredit =
      paymentMethod === 'CREDIT' || (paymentMethod === 'SPLIT' && (Number(splitCredit) || 0) > 0);
    if (usesCredit && !customerId) {
      pushToast({
        tone: 'warning',
        title: 'Select approved credit customer',
        description: 'Credit sales require a Main-Office-approved credit account.',
      });
      return;
    }
    if (paymentMethod === 'SPLIT' && Math.abs(splitSum - cartTotalKes) > 0.05) {
      pushToast({
        tone: 'warning',
        title: 'Split payment mismatch',
        description: `Split amounts (${formatKes(splitSum)}) must equal ${formatKes(cartTotalKes)}.`,
      });
      return;
    }

    const creditPortion =
      paymentMethod === 'CREDIT'
        ? cartTotalKes
        : paymentMethod === 'SPLIT'
          ? Number(splitCredit) || 0
          : 0;

    const salePayload: CreateButcherySaleInput = {
      clientReceiptId: pendingClientReceiptId,
      branchId,
      paymentMethod,
      customerId: usesCredit ? customerId : null,
      ...(paymentMethod === 'SPLIT'
        ? {
            cashKes: Number(splitCash) || 0,
            mpesaKes: Number(splitMpesa) || 0,
            creditKes: Number(splitCredit) || 0,
          }
        : {}),
      mpesaReceiptCode: mpesaCode.trim() || null,
      mpesaPhone: mpesaPhone.trim() || null,
      notes: notes.trim() || null,
      items: cart.map((line) => ({
        productId: line.product.id,
        quantity: line.quantity,
        scaleMeasured: line.scaleMeasured,
      })),
    };

    const queueReceiptOffline = async () => {
      if (creditPortion > 0 && selectedCustomer) {
        const guard = evaluateOfflineCreditGuard({
          customer: selectedCustomer,
          queuedSales: offlineQueue,
          requestedCreditKes: creditPortion,
        });
        if (!guard.allowed) {
          pushToast({
            tone: 'danger',
            title: 'Offline credit limit guard',
            description: guard.reason || 'Credit limit exceeded.',
          });
          return;
        }
      }

      const queuedAt = new Date().toISOString();
      const lowStockLines = cart.filter((line) => {
        const avail = stockMap.get(line.product.id)?.availableQty ?? 0;
        return line.quantity > avail + 0.001;
      });

      const entry: OfflineQueuedSale = {
        clientReceiptId: pendingClientReceiptId,
        branchId,
        branchName: posState?.branch.name ?? 'Gilgil Main Butchery',
        payload: {
          ...salePayload,
          syncState: 'SYNCED_OFFLINE',
          offlineCreatedAt: queuedAt,
        },
        totalKes: cartTotalKes,
        totalWeightKg: cartTotalKg,
        customerName: selectedCustomer?.name ?? null,
        itemsSummary: cart
          .map((l) => `${l.quantity}${UNIT_LABEL[l.product.unit]} ${l.product.name}`)
          .join(', '),
        queuedAt,
        status: 'PENDING',
        attempts: 0,
        lastError: null,
      };

      await enqueueOfflineSale(entry);
      const nextQueue = await listOfflineSales(branchId);
      setOfflineQueue(nextQueue);

      setLastReceipt({
        id: pendingClientReceiptId,
        receiptNumber: `OFFLINE-${pendingClientReceiptId.slice(-6).toUpperCase()}`,
        clientReceiptId: pendingClientReceiptId,
        paymentMethod,
        cashKes: paymentMethod === 'CASH' ? cartTotalKes : Number(splitCash) || 0,
        mpesaKes: paymentMethod === 'MPESA' ? cartTotalKes : Number(splitMpesa) || 0,
        creditKes: creditPortion,
        totalKes: cartTotalKes,
        estimatedCogsKes: null,
        totalWeightKg: cartTotalKg,
        customerId: selectedCustomer?.id ?? null,
        customerName: selectedCustomer?.name ?? null,
        mpesaReceiptCode: mpesaCode.trim() || null,
        syncState: 'SYNCED_OFFLINE',
        soldByName: liveUser?.name ?? 'Counter Salesperson',
        soldAt: queuedAt,
        items: cart.map((line, idx) => ({
          id: `off-item-${idx}`,
          productId: line.product.id,
          productName: line.product.name,
          sku: line.product.sku,
          unit: line.product.unit,
          quantity: line.quantity,
          weightKg:
            line.product.unit === 'KG'
              ? line.quantity
              : Math.round(line.quantity * line.product.unitWeightKg * 1000) / 1000,
          unitPriceKes: line.product.retailPriceKes ?? 0,
          lineTotalKes: Math.round(line.quantity * (line.product.retailPriceKes ?? 0) * 100) / 100,
          scaleMeasured: line.scaleMeasured,
        })),
      });

      pushToast({
        tone: lowStockLines.length > 0 ? 'warning' : 'info',
        title: `Saved to Offline Outbox (${nextQueue.length} pending)`,
        description:
          lowStockLines.length > 0
            ? `Queued safely with soft low-stock warning on ${lowStockLines[0].product.name}. Will sync automatically when online.`
            : 'Saved in browser IndexedDB with unique receipt ID — will sync automatically with zero duplicates.',
      });
      clearCart();
    };

    setSubmitting(true);
    try {
      if (isOffline) {
        await queueReceiptOffline();
        return;
      }

      const res = await victoriaApi.createButcherySale(salePayload);

      setLastReceipt(res.sale);
      pushToast({
        tone: 'success',
        title: res.duplicate ? 'Duplicate prevented — receipt already saved' : `Receipt ${res.sale.receiptNumber} saved`,
        description: `${formatKes(res.sale.totalKes)} (${res.sale.paymentMethod}) · Stock deducted & synced to Main Office.`,
      });
      clearCart();
      await onSaleCompleted();
    } catch (err) {
      if (isLikelyNetworkDisconnectError(err)) {
        await queueReceiptOffline();
      } else {
        pushToast({
          tone: 'danger',
          title: 'Checkout blocked',
          description: err instanceof Error ? err.message : 'Unable to save receipt.',
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const today = posState?.todaySummary;

  return (
    <div className="space-y-5">
      {/* Offline Mode & IndexedDB Outbox Sync Bar */}
      {(isOffline || offlineQueue.length > 0) && (
        <div
          className={`rounded-3xl p-4 border space-y-3 ${
            isOffline
              ? 'border-amber-500/50 bg-amber-500/10'
              : 'border-sky-500/45 bg-sky-500/10'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              {isOffline ? (
                <CloudOff className="w-4 h-4 text-amber-400 shrink-0" />
              ) : (
                <CloudUpload className="w-4 h-4 text-sky-400 shrink-0" />
              )}
              <div>
                <strong style={{ color: 'var(--vb-text)' }}>
                  {isOffline
                    ? 'Offline Counter Mode Active (IndexedDB Protected)'
                    : `${offlineQueue.length} Offline Sale${offlineQueue.length === 1 ? '' : 's'} Ready to Sync`}
                </strong>
                <div style={{ color: 'var(--vb-text-muted)' }}>
                  {isOffline
                    ? 'Cash, manual M-Pesa SMS codes, and cached-limit Credit sales save locally and sync automatically with zero duplicates once back online.'
                    : 'Each queued receipt carries a unique idempotency key so syncing can never double-deduct stock or double-charge credit.'}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {offlineQueue.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowQueueDrawer((v) => !v)}
                  className="px-3 py-1.5 rounded-xl font-semibold border cursor-pointer"
                  style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                >
                  {showQueueDrawer ? 'Hide' : 'View'} Outbox ({offlineQueue.length})
                </button>
              )}
              {!isOffline && offlineQueue.length > 0 && (
                <button
                  type="button"
                  disabled={syncingQueue}
                  onClick={() => void syncPendingOfflineSales()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl font-bold bg-emerald-600 text-white hover:bg-emerald-500 disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncingQueue ? 'animate-spin' : ''}`} />
                  {syncingQueue ? 'Syncing...' : 'Sync Pending Sales Now'}
                </button>
              )}
            </div>
          </div>

          {showQueueDrawer && offlineQueue.length > 0 && (
            <div className="space-y-2 pt-2 border-t text-xs" style={{ borderColor: 'var(--vb-line)' }}>
              {offlineQueue.map((q) => (
                <div
                  key={q.clientReceiptId}
                  className="rounded-xl p-2.5 border flex flex-wrap items-center justify-between gap-2"
                  style={{ borderColor: 'var(--vb-line)', background: 'var(--vb-panel)' }}
                >
                  <div>
                    <div className="font-bold" style={{ color: 'var(--vb-text)' }}>
                      {q.itemsSummary} ·{' '}
                      <span className="text-emerald-400">{formatKes(q.totalKes)}</span> (
                      {q.payload.paymentMethod})
                    </div>
                    <div className="text-[11px]" style={{ color: 'var(--vb-text-muted)' }}>
                      ID: <span className="font-mono">{q.clientReceiptId.slice(0, 18)}</span> ·
                      Queued {new Date(q.queuedAt).toLocaleTimeString()}
                      {q.lastError ? ` · Error: ${q.lastError}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        q.status === 'FAILED'
                          ? 'bg-rose-500/20 text-rose-300'
                          : 'bg-amber-500/20 text-amber-300'
                      }`}
                    >
                      {q.status}
                    </span>
                    {q.status === 'FAILED' && (
                      <button
                        type="button"
                        onClick={async () => {
                          await removeOfflineSale(q.clientReceiptId);
                          setOfflineQueue(await listOfflineSales(branchId));
                        }}
                        className="px-2 py-0.5 rounded-lg text-[10px] font-bold border border-rose-500/40 text-rose-300 hover:bg-rose-500/15 cursor-pointer"
                      >
                        Discard
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      {/* Live Today Counter KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
        <div className="vb-card rounded-2xl p-3.5 border" style={{ borderColor: 'var(--vb-line-strong)' }}>
          <div className="text-[11px]" style={{ color: 'var(--vb-text-soft)' }}>Today&apos;s Sales</div>
          <div className="text-lg font-extrabold text-emerald-400 mt-0.5">
            {formatKes(today?.totalSalesKes ?? 0)}
          </div>
          <div className="text-[11px]" style={{ color: 'var(--vb-text-muted)' }}>
            {today?.receiptsCount ?? 0} receipts
          </div>
        </div>
        <div className="vb-card rounded-2xl p-3.5 border" style={{ borderColor: 'var(--vb-line)' }}>
          <div className="text-[11px]" style={{ color: 'var(--vb-text-soft)' }}>Cash Collected</div>
          <div className="text-base font-bold mt-0.5" style={{ color: 'var(--vb-text)' }}>
            {formatKes(today?.cashKes ?? 0)}
          </div>
        </div>
        <div className="vb-card rounded-2xl p-3.5 border" style={{ borderColor: 'var(--vb-line)' }}>
          <div className="text-[11px]" style={{ color: 'var(--vb-text-soft)' }}>M-Pesa Till</div>
          <div className="text-base font-bold text-emerald-300 mt-0.5">
            {formatKes(today?.mpesaKes ?? 0)}
          </div>
        </div>
        <div className="vb-card rounded-2xl p-3.5 border" style={{ borderColor: 'var(--vb-line)' }}>
          <div className="text-[11px]" style={{ color: 'var(--vb-text-soft)' }}>Approved Credit</div>
          <div className="text-base font-bold text-amber-300 mt-0.5">
            {formatKes(today?.creditKes ?? 0)}
          </div>
        </div>
        <div className="vb-card rounded-2xl p-3.5 border" style={{ borderColor: 'var(--vb-line)' }}>
          <div className="text-[11px]" style={{ color: 'var(--vb-text-soft)' }}>Volume Sold</div>
          <div className="text-base font-bold mt-0.5" style={{ color: 'var(--vb-text)' }}>
            {(today?.totalWeightKg ?? 0).toFixed(2)} kg
          </div>
        </div>
        <div className="vb-card rounded-2xl p-3.5 border" style={{ borderColor: 'var(--vb-line)' }}>
          <div className="text-[11px]" style={{ color: 'var(--vb-text-soft)' }}>Recorded Losses</div>
          <div className="text-base font-bold text-rose-300 mt-0.5">
            {(today?.lossesKg ?? 0).toFixed(2)} kg
          </div>
        </div>
      </div>

      {/* Live Counter Digital Scale Bar (Web Serial + Barcode + Simulator + Manual Backup) */}
      <ButcheryScaleBar
        branchScaleProtocol={posState?.branch.scaleProtocol ?? 'SIMULATOR'}
        weightProducts={weightProducts}
        onAddWeightedCut={(prod, weightKg, measured) => addToCart(prod, weightKg, measured)}
      />

      {/* Main Counter Grid: Products Left, Cart & Payment Right */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* LEFT: Product Quick-Tap Grid */}
        <div className="xl:col-span-7 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {(['ALL', 'BEEF', 'GOAT', 'LAMB', 'MUTTON', 'FISH', 'CHICKEN', 'CAPON', 'PORK', 'OTHER'] as const).map(
                (cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategory(cat)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer ${
                      category === cat
                        ? 'bg-rose-600 text-white border-rose-500'
                        : 'border-[var(--vb-line)]'
                    }`}
                    style={
                      category === cat
                        ? undefined
                        : { color: 'var(--vb-text-muted)', background: 'var(--vb-panel)' }
                    }
                  >
                    {CATEGORY_LABELS[cat]}
                  </button>
                )
              )}
            </div>
            <span className="inline-flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded-full border border-emerald-500/35 bg-emerald-500/10 text-emerald-300">
              <Scale className="w-3.5 h-3.5" />
              Scale + Manual Weight Active
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {sellableProducts.map((p) => {
              const stock = stockMap.get(p.id);
              const availQty = stock?.availableQty ?? 0;
              const availKg = stock?.remainingKg ?? 0;
              const outOfStock = availKg <= 0.001;
              const priceUnset = !(p.retailPriceKes != null && p.retailPriceKes > 0);
              const cannotSell = outOfStock || priceUnset;
              const customVal = customQtyByProd[p.id] ?? '';
              const quickPresets =
                p.unit === 'KG' ? [0.5, 1, 2] : [1, 2, 5];

              return (
                <div
                  key={p.id}
                  className={`vb-card rounded-2xl p-3.5 border flex flex-col justify-between gap-3 ${
                    cannotSell ? 'opacity-65' : ''
                  }`}
                  style={{ borderColor: stock?.isLowStock ? 'rgba(245, 158, 11, 0.5)' : 'var(--vb-line-strong)' }}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-sm font-bold leading-snug" style={{ color: 'var(--vb-text)' }}>
                        {p.name}
                      </h3>
                      <span
                        className={`shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                          priceUnset
                            ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                            : outOfStock
                              ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                              : stock?.isLowStock
                                ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                                : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                        }`}
                      >
                        {priceUnset
                          ? 'Price not set'
                          : outOfStock
                            ? 'Out of stock'
                            : `${availQty.toFixed(p.unit === 'KG' ? 1 : 0)} ${UNIT_LABEL[p.unit]} left`}
                      </span>
                    </div>
                    <div className="flex items-baseline justify-between">
                      {priceUnset ? (
                        <span className="text-xs font-bold text-amber-300">
                          Awaiting Finance price
                        </span>
                      ) : (
                        <span className="text-base font-extrabold text-emerald-400">
                          {formatKes(p.retailPriceKes!)}
                          <span className="text-[11px] font-normal ml-1" style={{ color: 'var(--vb-text-muted)' }}>
                            / {UNIT_LABEL[p.unit]}
                          </span>
                        </span>
                      )}
                      <span className="text-[10px] font-mono" style={{ color: 'var(--vb-text-soft)' }}>
                        {p.sku}
                      </span>
                    </div>
                  </div>

                  {/* Quick Tap Presets + Manual Exact Input */}
                  <div className="space-y-2">
                    <div className="flex gap-1.5">
                      {quickPresets.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          disabled={cannotSell}
                          onClick={() => addToCart(p, preset)}
                          className="flex-1 py-1.5 rounded-xl text-xs font-bold border cursor-pointer transition hover:bg-rose-600 hover:text-white hover:border-rose-500 disabled:opacity-40 disabled:cursor-not-allowed"
                          style={{
                            borderColor: 'var(--vb-line-strong)',
                            color: 'var(--vb-text)',
                            background: 'var(--vb-panel)',
                          }}
                        >
                          +{preset} {UNIT_LABEL[p.unit]}
                        </button>
                      ))}
                    </div>

                    <div className="flex gap-1.5">
                      <input
                        type="number"
                        step={p.unit === 'KG' ? '0.05' : '1'}
                        min={p.unit === 'KG' ? '0.05' : '1'}
                        disabled={cannotSell}
                        value={customVal}
                        onChange={(e) =>
                          setCustomQtyByProd((prev) => ({ ...prev, [p.id]: e.target.value }))
                        }
                        placeholder={
                          priceUnset
                            ? 'Price not set'
                            : p.unit === 'KG'
                              ? 'Exact kg (e.g. 1.35)'
                              : `Qty (${UNIT_LABEL[p.unit]})`
                        }
                        className="flex-1 px-2.5 py-1.5 rounded-xl border text-xs bg-transparent"
                        style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                      />
                      <button
                        type="button"
                        disabled={cannotSell || !(Number(customVal) > 0)}
                        onClick={() => {
                          addToCart(p, Number(customVal));
                          setCustomQtyByProd((prev) => ({ ...prev, [p.id]: '' }));
                        }}
                        className="px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-600 text-white hover:bg-emerald-500 disabled:opacity-40 cursor-pointer"
                      >
                        Add
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* RIGHT: Live Cart & Payment Checkout */}
        <form
          onSubmit={handleCheckout}
          className="xl:col-span-5 vb-card rounded-3xl p-5 border space-y-4 sticky top-4"
          style={{ borderColor: 'var(--vb-line-strong)' }}
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShoppingCart className="w-5 h-5 text-rose-400" />
              <h2 className="text-base font-bold" style={{ color: 'var(--vb-text)' }}>
                Counter Cart ({cart.length})
              </h2>
            </div>
            {cart.length > 0 && (
              <button
                type="button"
                onClick={clearCart}
                className="text-xs text-rose-400 hover:text-rose-300 cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>

          {cart.length === 0 ? (
            <div
              className="rounded-2xl p-6 text-center text-xs border border-dashed"
              style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text-muted)' }}
            >
              Tap quick buttons on the left (e.g., <strong>+1 kg Beef</strong>,{' '}
              <strong>+1 pc Whole Chicken</strong>, or <strong>+2 cups Bone Soup</strong>) to build
              a customer sale.
            </div>
          ) : (
            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
              {cart.map((line) => (
                <div
                  key={line.product.id}
                  className="rounded-2xl p-3 border flex items-center justify-between gap-2"
                  style={{ borderColor: 'var(--vb-line)', background: 'var(--vb-panel)' }}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-bold truncate" style={{ color: 'var(--vb-text)' }}>
                      {line.product.name}
                    </div>
                    <div className="text-[11px]" style={{ color: 'var(--vb-text-muted)' }}>
                      {line.quantity} {UNIT_LABEL[line.product.unit]} ×{' '}
                      {formatKes(line.product.retailPriceKes ?? 0)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        updateLineQty(
                          line.product.id,
                          line.quantity - (line.product.unit === 'KG' ? 0.25 : 1)
                        )
                      }
                      className="w-6 h-6 rounded-lg border flex items-center justify-center cursor-pointer"
                      style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <span className="text-xs font-bold w-16 text-right text-emerald-400">
                      {formatKes(line.quantity * (line.product.retailPriceKes ?? 0))}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        updateLineQty(
                          line.product.id,
                          line.quantity + (line.product.unit === 'KG' ? 0.25 : 1)
                        )
                      }
                      className="w-6 h-6 rounded-lg border flex items-center justify-center cursor-pointer"
                      style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => updateLineQty(line.product.id, 0)}
                      className="p-1 text-rose-400 hover:text-rose-300 cursor-pointer"
                      aria-label="Remove item"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Total Box */}
          <div
            className="rounded-2xl p-3.5 border flex items-center justify-between"
            style={{ borderColor: 'var(--vb-line-strong)', background: 'var(--vb-panel)' }}
          >
            <div>
              <div className="text-xs font-semibold" style={{ color: 'var(--vb-text-muted)' }}>
                Total Payable
              </div>
              <div className="text-[11px]" style={{ color: 'var(--vb-text-soft)' }}>
                Total weight deducted: {cartTotalKg.toFixed(2)} kg
              </div>
            </div>
            <div className="text-2xl font-black text-emerald-400">{formatKes(cartTotalKes)}</div>
          </div>

          {/* Payment Mode Selector */}
          <div className="space-y-2">
            <span className="text-xs font-semibold" style={{ color: 'var(--vb-text-muted)' }}>
              Payment Method
            </span>
            <div className="grid grid-cols-4 gap-1.5">
              {(
                [
                  { id: 'CASH', label: 'Cash', icon: Banknote },
                  { id: 'MPESA', label: 'M-Pesa', icon: Smartphone },
                  { id: 'CREDIT', label: 'Credit', icon: CreditCard },
                  { id: 'SPLIT', label: 'Split', icon: Split },
                ] as const
              ).map((m) => {
                const Icon = m.icon;
                const active = paymentMethod === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setPaymentMethod(m.id)}
                    className={`py-2 px-2 rounded-xl text-xs font-bold border flex flex-col items-center gap-1 cursor-pointer ${
                      active
                        ? 'bg-rose-600 text-white border-rose-500'
                        : 'border-[var(--vb-line-strong)]'
                    }`}
                    style={
                      active
                        ? undefined
                        : { color: 'var(--vb-text)', background: 'var(--vb-panel)' }
                    }
                  >
                    <Icon className="w-4 h-4" />
                    {m.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Cash Input */}
          {paymentMethod === 'CASH' && (
            <div className="space-y-1.5 text-xs">
              <label className="block space-y-1">
                <span style={{ color: 'var(--vb-text-muted)' }}>Cash Received (optional, for change)</span>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={cashTendered}
                  onChange={(e) => setCashTendered(e.target.value)}
                  placeholder={`e.g. ${Math.ceil(cartTotalKes / 100) * 100 || 1000}`}
                  className="w-full px-3 py-2 rounded-xl border bg-transparent"
                  style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                />
              </label>
              {cashChange != null && (
                <div
                  className={`font-bold ${cashChange >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}
                >
                  {cashChange >= 0
                    ? `Customer Change: ${formatKes(cashChange)}`
                    : `Short by: ${formatKes(Math.abs(cashChange))}`}
                </div>
              )}
            </div>
          )}

          {/* M-Pesa BuyGoods STK Push (Sandbox) + Manual SMS Code Backup */}
          {(paymentMethod === 'MPESA' || paymentMethod === 'SPLIT') && (
            <div
              className="rounded-2xl p-3 border space-y-2.5 text-xs"
              style={{ borderColor: 'rgba(16, 185, 129, 0.35)', background: 'var(--vb-panel)' }}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-emerald-300 flex items-center gap-1.5">
                  <Smartphone className="w-3.5 h-3.5" />
                  M-Pesa BuyGoods Till (Sandbox + Manual Backup)
                </span>
                {mpesaPrompt && (
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      mpesaPrompt.status === 'CONFIRMED'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : mpesaPrompt.status === 'PENDING'
                          ? 'bg-amber-500/20 text-amber-300'
                          : 'bg-rose-500/20 text-rose-300'
                    }`}
                  >
                    {mpesaPrompt.status}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label className="block space-y-1">
                  <span style={{ color: 'var(--vb-text-muted)' }}>Customer Safaricom Phone</span>
                  <input
                    value={mpesaPhone}
                    onChange={(e) => setMpesaPhone(e.target.value)}
                    placeholder="0712 345 678"
                    className="w-full px-3 py-2 rounded-xl border bg-transparent"
                    style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                  />
                </label>
                <label className="block space-y-1">
                  <span style={{ color: 'var(--vb-text-muted)' }}>
                    Confirmation Code (Auto or Manual)
                  </span>
                  <input
                    value={mpesaCode}
                    onChange={(e) => setMpesaCode(e.target.value.toUpperCase())}
                    placeholder="e.g. SLK78G4P2Q"
                    className="w-full px-3 py-2 rounded-xl border bg-transparent font-mono"
                    style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isOffline || mpesaBusy || !mpesaPhone.trim() || !(mpesaDueAmount > 0)}
                  onClick={() => void handleSendBuyGoodsStk()}
                  className="px-3 py-1.5 rounded-xl font-bold bg-emerald-600 text-white hover:bg-emerald-500 disabled:opacity-40 cursor-pointer"
                >
                  {isOffline
                    ? 'Offline: Use Manual SMS Code Above'
                    : mpesaBusy
                      ? 'Contacting Daraja...'
                      : `Send Till Prompt (${formatKes(mpesaDueAmount)})`}
                </button>

                {mpesaPrompt && mpesaPrompt.status === 'PENDING' && (
                  <>
                    <button
                      type="button"
                      disabled={mpesaBusy}
                      onClick={() => void handleCheckBuyGoodsStatus()}
                      className="px-2.5 py-1.5 rounded-xl border font-semibold cursor-pointer"
                      style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                    >
                      Check Status
                    </button>
                    {mpesaPrompt.mpesaMode === 'SANDBOX' && (isDemoModeAllowed || import.meta.env.DEV) && (
                      <>
                        <button
                          type="button"
                          disabled={mpesaBusy}
                          onClick={() => void handleSimulateBuyGoods(true)}
                          className="px-2.5 py-1.5 rounded-xl font-bold bg-sky-600 text-white hover:bg-sky-500 cursor-pointer"
                        >
                          Simulate Paid
                        </button>
                        <button
                          type="button"
                          disabled={mpesaBusy}
                          onClick={() => void handleSimulateBuyGoods(false)}
                          className="px-2.5 py-1.5 rounded-xl font-semibold border border-rose-500/40 text-rose-300 cursor-pointer"
                        >
                          Simulate Cancel
                        </button>
                      </>
                    )}
                  </>
                )}
              </div>

              {mpesaPrompt && (
                <div className="text-[11px]" style={{ color: 'var(--vb-text-muted)' }}>
                  Till <strong>{mpesaPrompt.tillNumber}</strong> ({mpesaPrompt.mpesaMode}) ·{' '}
                  {mpesaPrompt.status === 'CONFIRMED'
                    ? mpesaPrompt.mpesaReceiptCode
                      ? `Confirmed code ${mpesaPrompt.mpesaReceiptCode}`
                      : 'Confirmed (awaiting receipt code)'
                    : mpesaPrompt.resultDesc || mpesaPrompt.customerMessage}
                </div>
              )}
            </div>
          )}

          {/* Split Breakdown Inputs */}
          {paymentMethod === 'SPLIT' && (
            <div className="grid grid-cols-3 gap-2 text-xs">
              <label className="space-y-1">
                <span style={{ color: 'var(--vb-text-muted)' }}>Cash KES</span>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={splitCash}
                  onChange={(e) => setSplitCash(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl border bg-transparent"
                  style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                />
              </label>
              <label className="space-y-1">
                <span style={{ color: 'var(--vb-text-muted)' }}>M-Pesa KES</span>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={splitMpesa}
                  onChange={(e) => setSplitMpesa(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl border bg-transparent"
                  style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                />
              </label>
              <label className="space-y-1">
                <span style={{ color: 'var(--vb-text-muted)' }}>Credit KES</span>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={splitCredit}
                  onChange={(e) => setSplitCredit(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl border bg-transparent"
                  style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                />
              </label>
            </div>
          )}

          {/* Credit Customer Selector */}
          {(paymentMethod === 'CREDIT' ||
            (paymentMethod === 'SPLIT' && (Number(splitCredit) || 0) > 0)) && (
            <div className="space-y-2 text-xs">
              <label className="block space-y-1">
                <span style={{ color: 'var(--vb-text-muted)' }}>
                  Approved Credit Customer (Controlled by Main Office)
                </span>
                <select
                  value={customerId}
                  onChange={(e) => setCustomerId(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-xl border bg-[var(--vb-panel)]"
                  style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                >
                  <option value="">— Select approved credit account —</option>
                  {(posState?.creditCustomers ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} · Avail: {formatKes(c.availableCreditKes)}
                      {c.creditBlocked ? ' [HELD]' : ''}
                    </option>
                  ))}
                </select>
              </label>
              {selectedCustomer && (
                <div
                  className={`rounded-xl p-2.5 border ${
                    selectedCustomer.creditBlocked
                      ? 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                      : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
                  }`}
                >
                  <div className="flex justify-between font-semibold">
                    <span>Limit: {formatKes(selectedCustomer.creditLimitKes)}</span>
                    <span>Balance: {formatKes(selectedCustomer.currentBalanceKes)}</span>
                  </div>
                  <div className="mt-0.5 text-[11px]">
                    {selectedCustomer.creditBlocked ? (
                      <span className="inline-flex items-center gap-1">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        {selectedCustomer.blockReason}
                      </span>
                    ) : (
                      <span>
                        Available Credit: <strong>{formatKes(selectedCustomer.availableCreditKes)}</strong>
                      </span>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          <input
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Optional note (e.g. cut thinly for nyama choma)"
            className="w-full px-3 py-2 rounded-xl border bg-transparent text-xs"
            style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text)' }}
          />

          <button
            type="submit"
            disabled={submitting || cart.length === 0}
            className="w-full py-3 rounded-2xl text-sm font-extrabold bg-emerald-600 text-white hover:bg-emerald-500 disabled:opacity-45 cursor-pointer flex items-center justify-center gap-2"
          >
            <Receipt className="w-4 h-4" />
            {submitting
              ? 'Posting Receipt & Updating Stock...'
              : `Complete Sale · ${formatKes(cartTotalKes)}`}
          </button>
        </form>
      </div>

      {/* Recent Live Receipts History */}
      <div className="vb-card rounded-3xl p-5 border space-y-3" style={{ borderColor: 'var(--vb-line-strong)' }}>
        <h3 className="text-sm font-bold" style={{ color: 'var(--vb-text)' }}>
          Recent Live Counter Receipts ({posState?.recentSales.length ?? 0})
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b" style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text-soft)' }}>
                <th className="py-2 pr-3">Receipt #</th>
                <th className="py-2 pr-3">Time</th>
                <th className="py-2 pr-3">Items</th>
                <th className="py-2 pr-3">Payment</th>
                <th className="py-2 pr-3 text-right">Weight</th>
                <th className="py-2 pr-3 text-right">Total</th>
                <th className="py-2 text-right">Receipt</th>
              </tr>
            </thead>
            <tbody>
              {(posState?.recentSales ?? []).map((sale) => (
                <tr key={sale.id} className="border-b last:border-b-0" style={{ borderColor: 'var(--vb-line)' }}>
                  <td className="py-2.5 pr-3 font-mono font-semibold" style={{ color: 'var(--vb-text)' }}>
                    {sale.receiptNumber}
                  </td>
                  <td className="py-2.5 pr-3" style={{ color: 'var(--vb-text-muted)' }}>
                    {new Date(sale.soldAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </td>
                  <td className="py-2.5 pr-3" style={{ color: 'var(--vb-text)' }}>
                    {sale.items.map((i) => `${i.quantity}${UNIT_LABEL[i.unit]} ${i.productName}`).join(', ')}
                  </td>
                  <td className="py-2.5 pr-3">
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold border border-emerald-500/35 bg-emerald-500/10 text-emerald-300">
                      {sale.paymentMethod}
                    </span>
                    {sale.customerName && (
                      <span className="ml-1.5 text-[11px]" style={{ color: 'var(--vb-text-muted)' }}>
                        ({sale.customerName})
                      </span>
                    )}
                    {sale.mpesaReceiptCode && (
                      <span className="ml-1.5 text-[10px] font-mono text-amber-300">
                        {sale.mpesaReceiptCode}
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 pr-3 text-right" style={{ color: 'var(--vb-text-muted)' }}>
                    {sale.totalWeightKg.toFixed(2)} kg
                  </td>
                  <td className="py-2.5 pr-3 text-right font-bold text-emerald-400">
                    {formatKes(sale.totalKes)}
                  </td>
                  <td className="py-2.5 text-right">
                    <button
                      type="button"
                      onClick={() => setLastReceipt(sale)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] cursor-pointer hover:bg-[var(--vb-panel-hover)]"
                      style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                    >
                      <Printer className="w-3 h-3" />
                      View
                    </button>
                  </td>
                </tr>
              ))}
              {(posState?.recentSales.length ?? 0) === 0 && (
                <tr>
                  <td colSpan={7} className="py-6 text-center" style={{ color: 'var(--vb-text-muted)' }}>
                    No live sales recorded yet at {posState?.branch.name ?? 'Gilgil Main Butchery'}.
                    Complete a sale above to see stock deduct and Main Office totals update live.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Receipt Preview Modal — Portaled to body so AppShell's vb-no-print does not hide it */}
      {lastReceipt &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 vb-print-backdrop">
            <div
              className="vb-card rounded-3xl p-6 border w-full max-w-sm space-y-4 vb-print-sheet"
              style={{ borderColor: 'var(--vb-line-strong)' }}
            >
              <div className="flex items-center justify-between vb-no-print">
                <div className="flex items-center gap-2 text-emerald-400 font-bold text-sm">
                  <CheckCircle2 className="w-5 h-5" />
                  Receipt Saved &amp; Synced
                </div>
                <button
                  type="button"
                  onClick={() => setLastReceipt(null)}
                  className="p-1 cursor-pointer"
                  style={{ color: 'var(--vb-text-muted)' }}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="text-center border-b pb-3 space-y-0.5" style={{ borderColor: 'var(--vb-line)' }}>
                <div className="text-sm font-black tracking-wide" style={{ color: 'var(--vb-text)' }}>
                  VICTORIA BUTCHERIES LIMITED
                </div>
                <div className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                  {posState?.branch.name ?? 'Gilgil Main Butchery'}
                </div>
                <div className="text-[11px] font-mono text-amber-300">
                  {lastReceipt.receiptNumber} · {new Date(lastReceipt.soldAt).toLocaleString()}
                </div>
              </div>

              <div className="space-y-1.5 text-xs">
                {lastReceipt.items.map((item) => (
                  <div key={item.id} className="flex justify-between gap-2">
                    <span style={{ color: 'var(--vb-text)' }}>
                      {item.quantity} {UNIT_LABEL[item.unit]} × {item.productName}
                    </span>
                    <span className="font-semibold" style={{ color: 'var(--vb-text)' }}>
                      {formatKes(item.lineTotalKes)}
                    </span>
                  </div>
                ))}
              </div>

              <div
                className="border-t pt-3 space-y-1 text-xs"
                style={{ borderColor: 'var(--vb-line)' }}
              >
                <div className="flex justify-between text-base font-black text-emerald-400">
                  <span>TOTAL</span>
                  <span>{formatKes(lastReceipt.totalKes)}</span>
                </div>
                <div className="flex justify-between" style={{ color: 'var(--vb-text-muted)' }}>
                  <span>Payment Mode</span>
                  <span>{lastReceipt.paymentMethod}</span>
                </div>
                {lastReceipt.mpesaReceiptCode && (
                  <div className="flex justify-between" style={{ color: 'var(--vb-text-muted)' }}>
                    <span>M-Pesa Code</span>
                    <span className="font-mono">{lastReceipt.mpesaReceiptCode}</span>
                  </div>
                )}
                {lastReceipt.customerName && (
                  <div className="flex justify-between" style={{ color: 'var(--vb-text-muted)' }}>
                    <span>Credit Account</span>
                    <span>{lastReceipt.customerName}</span>
                  </div>
                )}
                <div className="flex justify-between" style={{ color: 'var(--vb-text-soft)' }}>
                  <span>Served By</span>
                  <span>{lastReceipt.soldByName}</span>
                </div>
              </div>

              <div className="flex gap-2 vb-no-print">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="flex-1 py-2 rounded-xl text-xs font-bold border cursor-pointer"
                  style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text)' }}
                >
                  Print Receipt
                </button>
                <button
                  type="button"
                  onClick={() => setLastReceipt(null)}
                  className="flex-1 py-2 rounded-xl text-xs font-bold bg-rose-600 text-white hover:bg-rose-500 cursor-pointer"
                >
                  New Sale
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}

