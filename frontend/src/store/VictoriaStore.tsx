import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  clearClientCsrfCache,
  mapDeliveryStatusToApi,
  mapOrderStatusToApi,
  mapPaymentModeToApi,
  mapServerRole,
  mapTierToApi,
  setApiAuthHandlers,
  victoriaApi,
  type ApiBootstrapState,
  type AuthSessionInfo,
  type AuthSessionResponse,
  type DeviceTrustMeta,
  type LiveAuthUser,
} from '../api/victoriaApi';
import { broadcastAuthEvent, subscribeAuthEvents } from '../lib/authChannel';
import {
  type AcknowledgeReadingInput,
  VictoriaStoreContext,
  type ActionResult,
  type AddCustomerInput,
  type AddProductInput,
  type AddStaffUserInput,
  type AddSupplierInput,
  type AssignDispatchInput,
  type CreateOrderInput,
  type CreatePOInput,
  type MatchMpesaC2bInput,
  type PaySupplierInput,
  type QuickSaleInput,
  type ReconcileBatchInput,
  type RecordCatchWeightInput,
  type RecordExpenseInput,
  type RecordGRNInput,
  type RecordPaymentInput,
  type RecordProcessingInput,
  type RecordWastageInput,
  type SaveOrderGuideInput,
  type SendStkPushInput,
  type SimulateMpesaC2bInput,
  type UpdateColdRoomInput,
  type UpdateProductPricesInput,
  type VictoriaStoreContextValue,
} from './storeContext';
import {
  INITIAL_APPROVALS,
  INITIAL_AUDIT_LOG,
  INITIAL_BRANCHES,
  INITIAL_COLD_ROOMS,
  INITIAL_COLD_ROOM_READINGS,
  INITIAL_CUSTOMERS,
  INITIAL_DELIVERIES,
  INITIAL_EXPENSES,
  INITIAL_GRNS,
  INITIAL_MPESA_C2B_INBOX,
  INITIAL_ORDERS,
  INITIAL_ORDER_GUIDES,
  INITIAL_PAYMENTS,
  INITIAL_PROCESSING_RUNS,
  INITIAL_PRODUCTS,
  INITIAL_PURCHASE_ORDERS,
  INITIAL_STOCK_BATCHES,
  INITIAL_SUPPLIERS,
  INITIAL_USERS,
  INITIAL_WASTAGE_ADJUSTMENTS,
  ROLE_DEFINITIONS,
} from '../data/seedData';
import type {
  ApprovalRequest,
  AuditEntry,
  Branch,
  ColdRoom,
  ColdRoomReading,
  Customer,
  CustomerOrderGuideItem,
  CustomerTier,
  DeliveryDispatch,
  DeliveryStatus,
  ExpenseRecord,
  GoodsReceivedNote,
  ModuleId,
  MpesaC2bTransactionItem,
  MpesaStkRequestItem,
  Order,
  OrderItem,
  OrderStatus,
  PaymentRecord,
  PnlSummaryReport,
  PrintableDocument,
  ProcessingOutputLine,
  ProcessingRun,
  Product,
  ProductCategory,
  PurchaseOrder,
  PurchaseOrderItem,
  RoleId,
  StaffUser,
  StockBatch,
  Supplier,
  ThemeMode,
  ToastItem,
  WastageAdjustment,
} from '../types/domain';
import { formatKes, formatKg } from '../utils/formatters';

const IS_DEMO_MODE_ALLOWED = import.meta.env.DEV && import.meta.env.VITE_DEMO_MODE === 'true';
const IDLE_LOCK_TIMEOUT_MS = 5 * 60 * 1000;

function makeId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 8)}`;
}

const CATEGORY_DEFAULT_IMAGE: Record<ProductCategory, string> = {
  beef: '/images/beef-primal.jpg',
  goat_lamb: '/images/goat-lamb.jpg',
  value_added: '/images/value-added.jpg',
};

function mapTierPricesToApi(
  prices: Partial<Record<CustomerTier, number>> | undefined
): Record<string, number> | undefined {
  if (!prices) return undefined;
  const out: Record<string, number> = {};
  if (typeof prices.internal_branch === 'number') out.INTERNAL_BRANCH = prices.internal_branch;
  if (typeof prices.key_supermarket === 'number') out.KEY_SUPERMARKET = prices.key_supermarket;
  if (typeof prices.corporate_hotel === 'number') out.CORPORATE_HOTEL = prices.corporate_hotel;
  if (typeof prices.small_butchery === 'number') out.SMALL_BUTCHERY = prices.small_butchery;
  return Object.keys(out).length > 0 ? out : undefined;
}

export function VictoriaStoreProvider({ children }: { children: ReactNode }) {
  const [sessionMode, setSessionMode] = useState<'demo' | 'live'>('demo');
  const [isAuthChecking, setIsAuthChecking] = useState(true);
  const [liveUser, setLiveUser] = useState<LiveAuthUser | null>(null);
  const [authSession, setAuthSession] = useState<AuthSessionInfo | null>(null);
  const [deviceTrustMeta, setDeviceTrustMeta] = useState<DeviceTrustMeta | null>(null);
  const [isLoginModalOpen, setLoginModalOpen] = useState(false);
  const [isSyncingApi, setIsSyncingApi] = useState(false);
  const lastActivityMsRef = useRef<number>(0);
  const lastActivityBroadcastMsRef = useRef<number>(0);
  const lockInFlightRef = useRef<boolean>(false);
  const [role, setRoleState] = useState<RoleId>('ops');
  const [isSwitchingRole, setIsSwitchingRole] = useState(false);
  const [activeModule, setActiveModuleState] = useState<ModuleId>('dashboard');
  const [theme, setTheme] = useState<ThemeMode>(() => {
    try {
      const saved = localStorage.getItem('vb_theme');
      return saved === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  const [branches, setBranches] = useState<Branch[]>(
    IS_DEMO_MODE_ALLOWED ? INITIAL_BRANCHES : []
  );
  const [coldRooms, setColdRooms] = useState<ColdRoom[]>(
    IS_DEMO_MODE_ALLOWED ? INITIAL_COLD_ROOMS : []
  );
  const [products, setProducts] = useState<Product[]>(
    IS_DEMO_MODE_ALLOWED ? INITIAL_PRODUCTS : []
  );
  const [stockBatches, setStockBatches] = useState<StockBatch[]>(
    IS_DEMO_MODE_ALLOWED ? INITIAL_STOCK_BATCHES : []
  );
  const [customers, setCustomers] = useState<Customer[]>(
    IS_DEMO_MODE_ALLOWED ? INITIAL_CUSTOMERS : []
  );
  const [orders, setOrders] = useState<Order[]>(IS_DEMO_MODE_ALLOWED ? INITIAL_ORDERS : []);
  const [processingRuns, setProcessingRuns] = useState<ProcessingRun[]>(
    IS_DEMO_MODE_ALLOWED ? INITIAL_PROCESSING_RUNS : []
  );
  const [suppliers, setSuppliers] = useState<Supplier[]>(
    IS_DEMO_MODE_ALLOWED ? INITIAL_SUPPLIERS : []
  );
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>(
    IS_DEMO_MODE_ALLOWED ? INITIAL_PURCHASE_ORDERS : []
  );
  const [grns, setGrns] = useState<GoodsReceivedNote[]>(
    IS_DEMO_MODE_ALLOWED ? INITIAL_GRNS : []
  );
  const [wastageAdjustments, setWastageAdjustments] = useState<WastageAdjustment[]>(
    IS_DEMO_MODE_ALLOWED ? INITIAL_WASTAGE_ADJUSTMENTS : []
  );
  const [deliveries, setDeliveries] = useState<DeliveryDispatch[]>(
    IS_DEMO_MODE_ALLOWED ? INITIAL_DELIVERIES : []
  );
  const [payments, setPayments] = useState<PaymentRecord[]>(
    IS_DEMO_MODE_ALLOWED ? INITIAL_PAYMENTS : []
  );
  const [mpesaRequests, setMpesaRequests] = useState<MpesaStkRequestItem[]>([]);
  const [mpesaC2bInbox, setMpesaC2bInbox] = useState<MpesaC2bTransactionItem[]>(
    IS_DEMO_MODE_ALLOWED ? INITIAL_MPESA_C2B_INBOX : []
  );
  const [expenses, setExpenses] = useState<ExpenseRecord[]>(
    IS_DEMO_MODE_ALLOWED ? INITIAL_EXPENSES : []
  );
  const [staffUsers, setStaffUsers] = useState<StaffUser[]>(
    IS_DEMO_MODE_ALLOWED ? INITIAL_USERS : []
  );
  const [approvals, setApprovals] = useState<ApprovalRequest[]>(
    IS_DEMO_MODE_ALLOWED ? INITIAL_APPROVALS : []
  );
  const [auditLog, setAuditLog] = useState<AuditEntry[]>(
    IS_DEMO_MODE_ALLOWED ? INITIAL_AUDIT_LOG : []
  );
  const [orderGuideItems, setOrderGuideItems] = useState<CustomerOrderGuideItem[]>(
    IS_DEMO_MODE_ALLOWED ? INITIAL_ORDER_GUIDES : []
  );
  const [coldRoomReadings, setColdRoomReadings] = useState<ColdRoomReading[]>(
    IS_DEMO_MODE_ALLOWED ? INITIAL_COLD_ROOM_READINGS : []
  );
  const [pnlSummary, setPnlSummary] = useState<PnlSummaryReport | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [activeDocument, setActiveDocument] = useState<PrintableDocument | null>(null);

  const openDocument = useCallback((doc: PrintableDocument) => setActiveDocument(doc), []);
  const closeDocument = useCallback(() => setActiveDocument(null), []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem('vb_theme', theme);
    } catch {
      // ignore storage quota errors
    }
  }, [theme]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (toast: Omit<ToastItem, 'id'>) => {
      const id = makeId('tst');
      setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
      window.setTimeout(() => {
        dismissToast(id);
      }, 4800);
    },
    [dismissToast]
  );

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const roleMeta = ROLE_DEFINITIONS[role];

  const applyBootstrapState = useCallback((data: ApiBootstrapState) => {
    setBranches(data.branches);
    setColdRooms(data.coldRooms);
    setProducts(data.products);
    setStockBatches(data.stockBatches);
    setCustomers(data.customers);
    setOrders(data.orders);
    setProcessingRuns(data.processingRuns);
    setSuppliers(data.suppliers);
    setPurchaseOrders(data.purchaseOrders);
    setGrns(data.grns);
    setWastageAdjustments(data.wastageAdjustments);
    setDeliveries(data.deliveries);
    setPayments(data.payments);
    setMpesaRequests(data.mpesaRequests);
    setMpesaC2bInbox(data.mpesaC2bInbox);
    setExpenses(data.expenses);
    setStaffUsers(data.staffUsers);
    setApprovals(data.approvals);
    setAuditLog(data.auditLog);
    setOrderGuideItems(data.orderGuideItems);
    setColdRoomReadings(data.coldRoomReadings);
  }, []);

  const setRole = useCallback(
    (nextRole: RoleId) => {
      if (!IS_DEMO_MODE_ALLOWED || sessionMode === 'live') {
        pushToast({
          tone: 'warning',
          title: 'Demo Switcher Disabled in Live Mode',
          description: 'Sign out and log in as another staff user to change server roles.',
        });
        return;
      }
      if (nextRole === role) return;
      setIsSwitchingRole(true);
      setRoleState(nextRole);
      const nextMeta = ROLE_DEFINITIONS[nextRole];
      setActiveModuleState((current) =>
        nextMeta.allowedModules.includes(current) ? current : 'dashboard'
      );
      window.setTimeout(() => {
        setIsSwitchingRole(false);
      }, 240);
      pushToast({
        tone: 'info',
        title: `Switched to ${nextMeta.label}`,
        description: `${nextMeta.userName} · ${nextMeta.branchName}`,
      });
    },
    [pushToast, role, sessionMode]
  );

  const setActiveModule = useCallback(
    (mod: ModuleId) => {
      if (!roleMeta.allowedModules.includes(mod)) {
        pushToast({
          tone: 'warning',
          title: 'Access restricted for this role',
          description: `${roleMeta.label} does not have permission to open ${mod}.`,
        });
        return;
      }
      setActiveModuleState(mod);
    },
    [pushToast, roleMeta]
  );

  const appendAudit = useCallback(
    (entry: Omit<AuditEntry, 'id' | 'timestamp' | 'actorRole' | 'actorName'>) => {
      setAuditLog((prev) => [
        {
          id: makeId('aud'),
          timestamp: new Date().toISOString(),
          actorRole: role,
          actorName: ROLE_DEFINITIONS[role].userName,
          ...entry,
        },
        ...prev,
      ]);
    },
    [role]
  );

  const getProduct = useCallback((id: string) => products.find((p) => p.id === id), [products]);
  const getCustomer = useCallback((id: string) => customers.find((c) => c.id === id), [customers]);
  const getBranch = useCallback((id: string) => branches.find((b) => b.id === id), [branches]);
  const getColdRoom = useCallback((id: string) => coldRooms.find((c) => c.id === id), [coldRooms]);
  const getSupplier = useCallback((id: string) => suppliers.find((s) => s.id === id), [suppliers]);
  const getOrder = useCallback((id: string) => orders.find((o) => o.id === id), [orders]);

  const getAvailableStockKg = useCallback(
    (productId: string) =>
      stockBatches
        .filter((b) => b.productId === productId)
        .reduce((sum, b) => sum + Math.max(0, b.remainingKg - b.reservedKg), 0),
    [stockBatches]
  );

  const getTotalStockKg = useCallback(
    (productId: string) =>
      stockBatches
        .filter((b) => b.productId === productId)
        .reduce((sum, b) => sum + Math.max(0, b.remainingKg), 0),
    [stockBatches]
  );

  const createOrder = useCallback(
    (input: CreateOrderInput): ActionResult => {
      if (!roleMeta.canEditStockAndOrders && role !== 'cashier') {
        return { ok: false, message: 'Finance Manager role has read-only access to order creation.' };
      }

      const customer = customers.find((c) => c.id === input.customerId);
      if (!customer) return { ok: false, message: 'Please select a valid customer.' };

      const validLines = input.lines.filter((l) => l.quantityUnits > 0);
      if (validLines.length === 0) {
        return { ok: false, message: 'Add at least one cut or product line to the order.' };
      }

      const items: OrderItem[] = [];
      for (const line of validLines) {
        const product = products.find((p) => p.id === line.productId);
        if (!product) continue;
        const neededKg = line.quantityUnits * product.unitWeightKg;
        const availableKg = getAvailableStockKg(product.id);
        if (neededKg > availableKg) {
          return {
            ok: false,
            message: `Insufficient unreserved stock for ${product.name}: requested ${formatKg(
              neededKg
            )}, available ${formatKg(availableKg)}.`,
          };
        }
        const unitPrice = product.tierPrices[customer.tier];
        const lineTotal = line.quantityUnits * unitPrice;
        const vatKes = product.taxCategory === 'VAT_16' ? Math.round(lineTotal * 0.16) : 0;
        items.push({
          productId: product.id,
          quantityUnits: line.quantityUnits,
          weightKg: neededKg,
          unitPriceKes: unitPrice,
          lineTotalKes: lineTotal,
          taxCategory: product.taxCategory,
          vatKes,
        });
      }

      const subtotalKes = items.reduce((s, i) => s + i.lineTotalKes, 0);
      const vatKes = items.reduce((s, i) => s + i.vatKes, 0);
      const totalKes = subtotalKes + vatKes;

      // Credit rule check: hard block if > 30 days overdue on credit orders with unpaid balance
      if (input.paymentMode === 'credit' && customer.overdueDays > 30 && customer.currentBalance > 0) {
        const msg = `HARD BLOCK: ${customer.name} has invoices ${customer.overdueDays} days overdue (>30-day limit). Collect payment before creating credit orders.`;
        pushToast({ tone: 'danger', title: 'Credit Hard Block Triggered', description: msg });
        return { ok: false, message: msg };
      }

      const projectedBalance = customer.currentBalance + totalKes;
      const exceedsLimit =
        input.paymentMode === 'credit' && projectedBalance > customer.creditLimit;

      const orderNumber = `VB-ORD-2026-${String(421 + orders.length).padStart(4, '0')}`;
      const orderId = makeId('ord');
      const status: OrderStatus = exceedsLimit ? 'pending_credit_override' : 'approved';
      const creditFlagReason = exceedsLimit
        ? `Projected balance (${formatKes(projectedBalance)}) exceeds limit (${formatKes(
            customer.creditLimit
          )}) by ${formatKes(projectedBalance - customer.creditLimit)}.`
        : undefined;

      // Reserve FEFO batches
      setStockBatches((prev) => {
        const next = prev.map((b) => ({ ...b }));
        for (const item of items) {
          let toReserve = item.weightKg;
          const matching = next
            .filter((b) => b.productId === item.productId && b.remainingKg - b.reservedKg > 0)
            .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
          for (const batch of matching) {
            if (toReserve <= 0) break;
            const free = batch.remainingKg - batch.reservedKg;
            const take = Math.min(free, toReserve);
            batch.reservedKg += take;
            toReserve -= take;
          }
        }
        return next;
      });

      const newOrder: Order = {
        id: orderId,
        orderNumber,
        customerId: customer.id,
        branchId: input.branchId,
        createdByRole: role,
        createdByName: roleMeta.userName,
        createdAt: new Date().toISOString(),
        deliveryDate: input.deliveryDate,
        status,
        paymentMode: input.paymentMode,
        items,
        subtotalKes,
        vatKes,
        totalKes,
        creditFlagReason,
        etimsControlCode: `ETIMS-PENDING-${orderNumber.slice(-4)}`,
        notes: input.notes,
      };

      setOrders((prev) => [newOrder, ...prev]);

      if (exceedsLimit) {
        setApprovals((prev) => [
          {
            id: makeId('apr'),
            type: 'credit_override',
            title: `Credit Override — ${customer.name} (${orderNumber})`,
            subtitle: `Order ${formatKes(totalKes)} exceeds ${formatKes(customer.creditLimit)} credit limit`,
            metricBadge: formatKes(totalKes),
            requestedBy: roleMeta.userName,
            requestedAt: new Date().toISOString(),
            requiredRole: 'finance',
            status: 'pending',
            referenceId: orderId,
          },
          ...prev,
        ]);
        appendAudit({
          module: 'orders',
          action: 'ORDER_CREDIT_FLAGGED',
          summary: `Created ${orderNumber} for ${customer.name}; stock reserved & flagged for Finance override.`,
          oldValue: `Balance ${formatKes(customer.currentBalance)}`,
          newValue: `Projected ${formatKes(projectedBalance)} (Pending Override)`,
        });
        pushToast({
          tone: 'warning',
          title: `${orderNumber} Flagged for Finance Override`,
          description: creditFlagReason,
        });
      } else {
        appendAudit({
          module: 'orders',
          action: 'ORDER_CREATED',
          summary: `Created ${orderNumber} for ${customer.name} (${formatKes(totalKes)}) and reserved cold-room stock.`,
          oldValue: 'Stock unreserved',
          newValue: `Reserved ${formatKg(items.reduce((s, i) => s + i.weightKg, 0))}`,
        });
        pushToast({
          tone: 'success',
          title: `Order ${orderNumber} Created`,
          description: `Stock reserved at tier pricing (${formatKes(totalKes)}).`,
        });
      }

      return { ok: true, message: `Order ${orderNumber} recorded.` };
    },
    [
      appendAudit,
      customers,
      getAvailableStockKg,
      orders.length,
      products,
      pushToast,
      role,
      roleMeta,
    ]
  );

  const advanceOrderStatus = useCallback(
    (orderId: string, nextStatus: OrderStatus): ActionResult => {
      if (!roleMeta.canEditStockAndOrders) {
        return {
          ok: false,
          message: `${roleMeta.label} cannot modify dispatch or packing statuses.`,
        };
      }
      const order = orders.find((o) => o.id === orderId);
      if (!order) return { ok: false, message: 'Order not found.' };
      if (order.status === 'pending_credit_override') {
        return {
          ok: false,
          message: 'Blocked: Finance Manager must approve credit override before releasing.',
        };
      }

      const wasNotDeducted = order.status === 'approved' || order.status === 'packing';
      const becomesDeducted = nextStatus === 'dispatched' || nextStatus === 'delivered';

      if (wasNotDeducted && becomesDeducted) {
        // Deduct physical remaining stock and release reservation, update customer receivable
        setStockBatches((prev) => {
          const next = prev.map((b) => ({ ...b }));
          for (const item of order.items) {
            let toDeduct = item.weightKg;
            const matching = next
              .filter((b) => b.productId === item.productId && b.remainingKg > 0)
              .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
            for (const batch of matching) {
              if (toDeduct <= 0) break;
              const take = Math.min(batch.remainingKg, toDeduct);
              batch.remainingKg = Math.max(0, batch.remainingKg - take);
              batch.reservedKg = Math.max(0, batch.reservedKg - Math.min(batch.reservedKg, take));
              toDeduct -= take;
            }
          }
          return next;
        });

        if (order.paymentMode === 'credit') {
          setCustomers((prev) =>
            prev.map((c) =>
              c.id === order.customerId
                ? { ...c, currentBalance: c.currentBalance + order.totalKes }
                : c
            )
          );
        }
      }

      setOrders((prev) =>
        prev.map((o) => (o.id === orderId ? { ...o, status: nextStatus } : o))
      );

      appendAudit({
        module: 'orders',
        action: `ORDER_${nextStatus.toUpperCase()}`,
        summary: `Updated ${order.orderNumber} from ${order.status} to ${nextStatus}.`,
        oldValue: order.status,
        newValue: nextStatus,
      });

      pushToast({
        tone: 'success',
        title: `${order.orderNumber} -> ${nextStatus.toUpperCase()}`,
        description:
          wasNotDeducted && becomesDeducted
            ? 'Cold-room stock deducted and receivable posted to customer ledger.'
            : 'Order workflow updated.',
      });

      return { ok: true, message: 'Order updated.' };
    },
    [appendAudit, orders, pushToast, roleMeta]
  );

  const recordWastage = useCallback(
    (input: RecordWastageInput): ActionResult => {
      if (!roleMeta.canEditStockAndOrders) {
        return { ok: false, message: 'This role cannot submit stock wastage adjustments.' };
      }
      const batch = stockBatches.find((b) => b.id === input.batchId);
      if (!batch) return { ok: false, message: 'Select a valid batch.' };
      if (input.quantityKg <= 0 || input.quantityKg > batch.remainingKg - batch.reservedKg) {
        return {
          ok: false,
          message: `Enter a valid quantity up to ${formatKg(
            batch.remainingKg - batch.reservedKg
          )} unreserved.`,
        };
      }

      const product = products.find((p) => p.id === batch.productId);
      const needsOpsApproval = input.quantityKg > 15 && !roleMeta.canApproveWastageOver15kg;
      const code = `WST-2026-${String(45 + wastageAdjustments.length).padStart(3, '0')}`;
      const wstId = makeId('wst');

      if (!needsOpsApproval) {
        setStockBatches((prev) =>
          prev.map((b) =>
            b.id === batch.id
              ? { ...b, remainingKg: Math.max(0, Number((b.remainingKg - input.quantityKg).toFixed(2))) }
              : b
          )
        );
      }

      const entry: WastageAdjustment = {
        id: wstId,
        code,
        batchId: batch.id,
        productId: batch.productId,
        coldRoomId: batch.coldRoomId,
        quantityKg: input.quantityKg,
        reason: input.reason.trim() || 'Cold-room trim / shrinkage adjustment',
        reportedBy: roleMeta.userName,
        createdAt: new Date().toISOString(),
        status: needsOpsApproval ? 'pending_ops_approval' : 'applied',
        approvedBy: needsOpsApproval
          ? undefined
          : input.quantityKg > 15
            ? `${roleMeta.userName} (Finance/Admin)`
            : 'Auto-applied (<= 15 kg)',
      };

      setWastageAdjustments((prev) => [entry, ...prev]);

      if (needsOpsApproval) {
        setApprovals((prev) => [
          {
            id: makeId('apr'),
            type: 'wastage_over_15kg',
            title: `Wastage Write-off — ${product?.name ?? batch.batchCode}`,
            subtitle: `${input.reason.trim()} (>15 kg requires Finance/Admin dual-control)`,
            metricBadge: formatKg(input.quantityKg),
            requestedBy: roleMeta.userName,
            requestedAt: new Date().toISOString(),
            requiredRole: 'finance',
            status: 'pending',
            referenceId: wstId,
          },
          ...prev,
        ]);
        appendAudit({
          module: 'stock',
          action: 'WASTAGE_APPROVAL_REQUESTED',
          summary: `Logged ${formatKg(input.quantityKg)} wastage on ${batch.batchCode} (>15 kg routed to Finance/Admin).`,
          oldValue: `Remaining ${formatKg(batch.remainingKg)}`,
          newValue: `Pending Finance/Admin write-off ${formatKg(input.quantityKg)}`,
        });
        pushToast({
          tone: 'warning',
          title: `${code} Sent for Finance/Admin Approval`,
          description: `Adjustments above 15 kg require Finance/Admin sign-off before stock deduction.`,
        });
      } else {
        appendAudit({
          module: 'stock',
          action: 'WASTAGE_APPLIED',
          summary: `Deducted ${formatKg(input.quantityKg)} wastage from ${batch.batchCode}.`,
          oldValue: `Remaining ${formatKg(batch.remainingKg)}`,
          newValue: `Remaining ${formatKg(batch.remainingKg - input.quantityKg)}`,
        });
        pushToast({
          tone: 'success',
          title: `${code} Applied to Stock`,
          description: `${formatKg(input.quantityKg)} deducted from ${batch.batchCode}.`,
        });
      }

      return { ok: true, message: `${code} logged.` };
    },
    [appendAudit, products, pushToast, roleMeta, stockBatches, wastageAdjustments.length]
  );

  const recordProcessingRun = useCallback(
    (input: RecordProcessingInput): ActionResult => {
      if (!roleMeta.canEditStockAndOrders) {
        return { ok: false, message: 'This role cannot execute processing runs.' };
      }
      const batch = stockBatches.find((b) => b.id === input.inputBatchId);
      if (!batch) return { ok: false, message: 'Select a valid raw carcass/primal batch.' };
      const available = batch.remainingKg - batch.reservedKg;
      if (input.inputWeightKg <= 0 || input.inputWeightKg > available) {
        return {
          ok: false,
          message: `Input weight exceeds available batch balance (${formatKg(available)}).`,
        };
      }

      const validOutputs = input.outputs.filter((o) => o.outputWeightKg > 0);
      if (validOutputs.length === 0) {
        return { ok: false, message: 'Enter at least one output cut weight.' };
      }

      const totalOutputKg = validOutputs.reduce((s, o) => s + o.outputWeightKg, 0);
      if (totalOutputKg + input.trimWasteKg > input.inputWeightKg) {
        return {
          ok: false,
          message: 'Output cuts + trim waste cannot exceed total raw input weight.',
        };
      }

      const shrinkageLossKg = Number(
        Math.max(0, input.inputWeightKg - totalOutputKg - input.trimWasteKg).toFixed(2)
      );
      const yieldPercent = Number(((totalOutputKg / input.inputWeightKg) * 100).toFixed(2));
      const inputCostTotalKes = Math.round(input.inputWeightKg * batch.unitCostPerKg);

      // Market-value-weighted joint cost allocation across finished cuts
      const weightedValues = validOutputs.map((out) => {
        const prod = products.find((p) => p.id === out.productId);
        const refPrice = prod ? prod.tierPrices.key_supermarket / prod.unitWeightKg : 750;
        return out.outputWeightKg * refPrice;
      });
      const totalMarketValue = weightedValues.reduce((s, v) => s + v, 0) || 1;

      const outputLines: ProcessingOutputLine[] = validOutputs.map((out, idx) => {
        const share = weightedValues[idx] / totalMarketValue;
        const allocatedTotalKes = Math.round(inputCostTotalKes * share);
        const allocatedCostPerKg = Number((allocatedTotalKes / out.outputWeightKg).toFixed(2));
        return {
          productId: out.productId,
          outputWeightKg: out.outputWeightKg,
          trayCount: out.trayCount || Math.round(out.outputWeightKg),
          allocatedCostPerKg,
          allocatedTotalKes,
        };
      });

      const runCode = `CUT-NKR-${String(1208 + processingRuns.length)}`;

      // Deduct raw batch and add new processed cut batches
      setStockBatches((prev) => {
        const updated = prev.map((b) =>
          b.id === batch.id
            ? { ...b, remainingKg: Number((b.remainingKg - input.inputWeightKg).toFixed(2)) }
            : b
        );
        const newBatches: StockBatch[] = outputLines.map((line, i) => ({
          id: makeId('bat'),
          batchCode: `PRC-${runCode.slice(-4)}-${i + 1}`,
          productId: line.productId,
          branchId: 'br-nakuru-hq',
          coldRoomId: input.targetColdRoomId,
          initialKg: line.outputWeightKg,
          remainingKg: line.outputWeightKg,
          reservedKg: 0,
          unitCostPerKg: line.allocatedCostPerKg,
          receivedDate: '2026-12-07',
          expiryDate: '2026-12-16',
          sourceType: 'processing',
          qualityGrade: batch.qualityGrade,
        }));
        return [...newBatches, ...updated];
      });

      const newRun: ProcessingRun = {
        id: makeId('prc'),
        runCode,
        createdAt: new Date().toISOString(),
        operator: roleMeta.userName,
        coldRoomId: input.targetColdRoomId,
        inputBatchId: batch.id,
        inputProductId: batch.productId,
        inputWeightKg: input.inputWeightKg,
        inputCostTotalKes,
        outputs: outputLines,
        trimWasteKg: input.trimWasteKg,
        shrinkageLossKg,
        yieldPercent,
        notes: input.notes,
      };

      setProcessingRuns((prev) => [newRun, ...prev]);

      appendAudit({
        module: 'processing',
        action: 'PROCESSING_RUN_COMPLETED',
        summary: `${runCode}: Processed ${formatKg(input.inputWeightKg)} into ${formatKg(
          totalOutputKg
        )} saleable cuts (${yieldPercent}% yield, ${formatKg(shrinkageLossKg)} shrinkage).`,
        oldValue: `${batch.batchCode} -${formatKg(input.inputWeightKg)}`,
        newValue: `${outputLines.length} new packed cut batches created`,
      });

      pushToast({
        tone: 'success',
        title: `Processing Run ${runCode} Completed`,
        description: `Yield ${yieldPercent}% · Cost per cut calculated & stock added to cold room.`,
      });

      return { ok: true, message: `${runCode} recorded.` };
    },
    [appendAudit, processingRuns.length, products, pushToast, roleMeta, stockBatches]
  );

  const createPurchaseOrder = useCallback(
    (input: CreatePOInput): ActionResult => {
      if (!(roleMeta.canEditPurchases ?? roleMeta.canEditStockAndOrders)) {
        return { ok: false, message: 'This role cannot raise purchase orders.' };
      }
      const supplier = suppliers.find((s) => s.id === input.supplierId);
      if (!supplier) return { ok: false, message: 'Select a valid supplier.' };

      const validItems: PurchaseOrderItem[] = input.items
        .filter((i) => i.orderedKg > 0 && i.unitCostPerKg > 0)
        .map((i) => ({
          productId: i.productId,
          orderedKg: i.orderedKg,
          unitCostPerKg: i.unitCostPerKg,
          lineTotalKes: Math.round(i.orderedKg * i.unitCostPerKg),
        }));

      if (validItems.length === 0) {
        return { ok: false, message: 'Add at least one meat line with kg and cost.' };
      }

      const totalKes = validItems.reduce((s, i) => s + i.lineTotalKes, 0);
      const needsFinance = totalKes > 250000;
      const poNumber = `VB-PO-2026-${String(195 + purchaseOrders.length).padStart(4, '0')}`;
      const poId = makeId('po');

      const newPo: PurchaseOrder = {
        id: poId,
        poNumber,
        supplierId: supplier.id,
        destinationBranchId: input.destinationBranchId,
        createdAt: new Date().toISOString(),
        expectedDate: input.expectedDate,
        createdBy: roleMeta.userName,
        status: needsFinance ? 'pending_finance_approval' : 'approved',
        items: validItems,
        totalKes,
        approvedBy: needsFinance ? undefined : 'Auto-approved (<= KSh 250k)',
        notes: input.notes,
      };

      setPurchaseOrders((prev) => [newPo, ...prev]);

      if (needsFinance) {
        setApprovals((prev) => [
          {
            id: makeId('apr'),
            type: 'po_over_250k',
            title: `Approve PO ${poNumber} — ${supplier.name}`,
            subtitle: `Total exceeds KSh 250,000 Finance approval limit`,
            metricBadge: formatKes(totalKes),
            requestedBy: roleMeta.userName,
            requestedAt: new Date().toISOString(),
            requiredRole: 'finance',
            status: 'pending',
            referenceId: poId,
          },
          ...prev,
        ]);
        appendAudit({
          module: 'purchases',
          action: 'PO_APPROVAL_REQUESTED',
          summary: `Created ${poNumber} (${formatKes(totalKes)}) with ${supplier.name}; routed to Finance Manager.`,
          oldValue: 'Draft',
          newValue: 'Pending Finance (>KSh 250k)',
        });
        pushToast({
          tone: 'warning',
          title: `${poNumber} Routed to Finance Manager`,
          description: `Amount ${formatKes(totalKes)} exceeds the KSh 250,000 approval limit.`,
        });
      } else {
        appendAudit({
          module: 'purchases',
          action: 'PO_CREATED_APPROVED',
          summary: `Created & auto-approved ${poNumber} (${formatKes(totalKes)}) with ${supplier.name}.`,
          oldValue: 'Draft',
          newValue: 'Approved for Delivery',
        });
        pushToast({
          tone: 'success',
          title: `${poNumber} Approved & Issued`,
          description: `Ready for GRN cold-room intake (${formatKes(totalKes)}).`,
        });
      }

      return { ok: true, message: `${poNumber} created.` };
    },
    [appendAudit, purchaseOrders.length, pushToast, roleMeta, suppliers]
  );

  const recordGoodsReceived = useCallback(
    (input: RecordGRNInput): ActionResult => {
      if (!(roleMeta.canEditPurchases ?? roleMeta.canEditStockAndOrders)) {
        return { ok: false, message: 'This role cannot record Goods Received Notes.' };
      }
      const po = purchaseOrders.find((p) => p.id === input.poId);
      if (!po) return { ok: false, message: 'Purchase Order not found.' };
      if (po.status !== 'approved' && po.status !== 'partially_received') {
        return { ok: false, message: 'Only Finance-approved Purchase Orders can be received.' };
      }
      if (!input.qualityPassed) {
        return {
          ok: false,
          message: 'Quality check failed — reject batch at dock or quarantine before stocking.',
        };
      }

      const mainItem =
        (input.poItemId ? po.items.find((i) => i.id === input.poItemId) : undefined) ??
        po.items.find((i) => (i.receivedKg ?? 0) < i.orderedKg) ??
        po.items[0];
      const unitCost = mainItem.unitCostPerKg;
      const totalValueKes = Math.round(input.receivedWeightKg * unitCost);
      const batchCode = `NKR-GRN-${String(12 + grns.length).padStart(2, '0')}`;
      const grnNumber = `VB-GRN-2026-${String(813 + grns.length).padStart(4, '0')}`;
      const supplier = suppliers.find((s) => s.id === po.supplierId);
      const nextReceivedKg = Number(((mainItem.receivedKg ?? 0) + input.receivedWeightKg).toFixed(3));
      const allLinesComplete = po.items.every((item) => {
        const rec = item === mainItem ? nextReceivedKg : (item.receivedKg ?? 0);
        return rec >= item.orderedKg * 0.9;
      });
      const nextPoStatus: PurchaseOrder['status'] = allLinesComplete
        ? 'received'
        : 'partially_received';

      // Increase cold-room stock
      setStockBatches((prev) => [
        {
          id: makeId('bat'),
          batchCode,
          productId: mainItem.productId,
          branchId: po.destinationBranchId,
          coldRoomId: input.coldRoomId,
          initialKg: input.receivedWeightKg,
          remainingKg: input.receivedWeightKg,
          reservedKg: 0,
          unitCostPerKg: unitCost,
          receivedDate: new Date().toISOString().slice(0, 10),
          expiryDate: input.expiryDate,
          sourceType: 'grn',
          qualityGrade: input.qualityGrade,
        },
        ...prev,
      ]);

      // Increase supplier payable balance
      setSuppliers((prev) =>
        prev.map((s) =>
          s.id === po.supplierId
            ? { ...s, payableBalanceKes: s.payableBalanceKes + totalValueKes }
            : s
        )
      );

      setPurchaseOrders((prev) =>
        prev.map((p) =>
          p.id === po.id
            ? {
                ...p,
                status: nextPoStatus,
                items: p.items.map((item) =>
                  item === mainItem ? { ...item, receivedKg: nextReceivedKg } : item
                ),
              }
            : p
        )
      );

      const newGrn: GoodsReceivedNote = {
        id: makeId('grn'),
        grnNumber,
        poId: po.id,
        poItemId: mainItem.id,
        supplierId: po.supplierId,
        coldRoomId: input.coldRoomId,
        receivedAt: new Date().toISOString(),
        receivedBy: roleMeta.userName,
        qualityPassed: true,
        qualityGrade: input.qualityGrade,
        tempAtIntakeC: input.tempAtIntakeC,
        totalWeightKg: input.receivedWeightKg,
        totalValueKes,
        batchCode,
        expiryDate: input.expiryDate,
      };
      setGrns((prev) => [newGrn, ...prev]);

      appendAudit({
        module: 'purchases',
        action: 'GRN_RECEIVED_STOCKED',
        summary: `${grnNumber} stocked ${formatKg(input.receivedWeightKg)} (${batchCode}) from ${
          supplier?.name ?? 'Supplier'
        } and posted ${formatKes(totalValueKes)} payable.`,
        oldValue: `PO ${po.poNumber} Approved`,
        newValue: `Batch ${batchCode} stocked · Payable +${formatKes(totalValueKes)}`,
      });

      pushToast({
        tone: 'success',
        title: `${grnNumber} Logged & Stocked`,
        description: `Added ${formatKg(input.receivedWeightKg)} (${batchCode}) & updated supplier payable.`,
      });

      return { ok: true, message: `${grnNumber} completed.` };
    },
    [appendAudit, grns.length, purchaseOrders, pushToast, roleMeta, suppliers]
  );

  const resolveApproval = useCallback(
    (approvalId: string, decision: 'approved' | 'rejected'): ActionResult => {
      const req = approvals.find((a) => a.id === approvalId);
      if (!req || req.status !== 'pending') {
        return { ok: false, message: 'Approval request already handled.' };
      }

      if (req.requiredRole === 'finance' && !roleMeta.canApprovePOOver250k && role !== 'admin') {
        return { ok: false, message: 'Only Finance Manager or Admin can decide this request.' };
      }
      if (req.type === 'wastage_over_15kg' && !roleMeta.canApproveWastageOver15kg && role !== 'admin') {
        return {
          ok: false,
          message: 'Only Finance Manager or Admin can decide wastage > 15 kg.',
        };
      }
      if (req.type === 'stock_reconcile_gain' && !roleMeta.canEditFinance) {
        return {
          ok: false,
          message: 'Only Finance Manager or Admin can approve upward stock reconciliation gains.',
        };
      }
      if (req.requiredRole === 'ops' && !roleMeta.canEditStockAndOrders && role !== 'admin') {
        return {
          ok: false,
          message: 'Only Operations Manager or Admin can decide this item.',
        };
      }

      setApprovals((prev) =>
        prev.map((a) => (a.id === approvalId ? { ...a, status: decision } : a))
      );

      if (req.type === 'po_over_250k') {
        setPurchaseOrders((prev) =>
          prev.map((po) =>
            po.id === req.referenceId
              ? {
                  ...po,
                  status: decision === 'approved' ? 'approved' : 'rejected',
                  approvedBy: roleMeta.userName,
                }
              : po
          )
        );
      } else if (req.type === 'credit_override') {
        setOrders((prev) =>
          prev.map((ord) =>
            ord.id === req.referenceId
              ? {
                  ...ord,
                  status: decision === 'approved' ? 'approved' : 'cancelled',
                  overrideApprovedBy: roleMeta.userName,
                }
              : ord
          )
        );
        if (decision === 'rejected') {
          // Release reserved stock if rejected
          const ord = orders.find((o) => o.id === req.referenceId);
          if (ord) {
            setStockBatches((prev) => {
              const next = prev.map((b) => ({ ...b }));
              for (const item of ord.items) {
                let toRelease = item.weightKg;
                for (const batch of next.filter((b) => b.productId === item.productId)) {
                  if (toRelease <= 0) break;
                  const rel = Math.min(batch.reservedKg, toRelease);
                  batch.reservedKg -= rel;
                  toRelease -= rel;
                }
              }
              return next;
            });
          }
        }
      } else if (req.type === 'wastage_over_15kg') {
        const wst = wastageAdjustments.find((w) => w.id === req.referenceId);
        setWastageAdjustments((prev) =>
          prev.map((w) =>
            w.id === req.referenceId
              ? {
                  ...w,
                  status: decision === 'approved' ? 'applied' : 'rejected',
                  approvedBy: roleMeta.userName,
                }
              : w
          )
        );
        if (decision === 'approved' && wst) {
          setStockBatches((prev) =>
            prev.map((b) =>
              b.id === wst.batchId
                ? {
                    ...b,
                    remainingKg: Math.max(0, Number((b.remainingKg - wst.quantityKg).toFixed(2))),
                  }
                : b
            )
          );
        }
      } else if (req.type === 'credit_limit_change') {
        if (decision === 'approved' && typeof req.proposedNumber === 'number') {
          const targetLimit = req.proposedNumber;
          setCustomers((prev) =>
            prev.map((c) => (c.id === req.referenceId ? { ...c, creditLimit: targetLimit } : c))
          );
        }
      } else if (req.type === 'stock_reconcile_gain' && decision === 'approved') {
        const meta = req.metadata ?? {};
        const targetBatchId = meta.batchId ?? req.referenceId;
        const batch = stockBatches.find((b) => b.id === targetBatchId);
        if (batch) {
          const nextRemaining = Number(
            meta.countedRemainingKg ?? batch.remainingKg + (req.proposedNumber ?? 0)
          );
          if (nextRemaining < batch.reservedKg) {
            return {
              ok: false,
              message: `Reconciled count (${formatKg(nextRemaining)}) cannot be below reserved orders (${formatKg(batch.reservedKg)}).`,
            };
          }
          const destRoom = meta.targetColdRoomId
            ? coldRooms.find((cr) => cr.id === meta.targetColdRoomId)
            : coldRooms.find((cr) => cr.id === batch.coldRoomId);
          setStockBatches((prev) =>
            prev.map((b) =>
              b.id === batch.id
                ? {
                    ...b,
                    remainingKg: Number(nextRemaining.toFixed(3)),
                    coldRoomId: destRoom?.id ?? b.coldRoomId,
                    branchId: destRoom?.branchId ?? b.branchId,
                  }
                : b
            )
          );
        }
      }

      appendAudit({
        module:
          req.type === 'po_over_250k'
            ? 'purchases'
            : req.type === 'credit_override'
              ? 'orders'
              : req.type === 'credit_limit_change'
                ? 'customers'
                : 'stock',
        action: `APPROVAL_${decision.toUpperCase()}`,
        summary: `${roleMeta.userName} ${decision} "${req.title}".`,
        oldValue: 'Pending Approval',
        newValue: decision === 'approved' ? `Approved by ${roleMeta.userName}` : 'Rejected',
      });

      pushToast({
        tone: decision === 'approved' ? 'success' : 'warning',
        title: `${decision === 'approved' ? 'Approved' : 'Rejected'}: ${req.metricBadge}`,
        description: req.title,
      });

      return { ok: true, message: `Request ${decision}.` };
    },
    [approvals, appendAudit, coldRooms, orders, pushToast, role, roleMeta, stockBatches, wastageAdjustments]
  );

  const assignDispatch = useCallback(
    (input: AssignDispatchInput): ActionResult => {
      if (!roleMeta.canEditStockAndOrders) {
        return { ok: false, message: 'Only Operations Manager or Admin can assign dispatches.' };
      }
      const order = orders.find((o) => o.id === input.orderId);
      if (!order) return { ok: false, message: 'Order not found.' };
      if (order.status === 'pending_credit_override') {
        return {
          ok: false,
          message: 'Blocked: Order is awaiting Finance credit override approval.',
        };
      }
      const customer = customers.find((c) => c.id === order.customerId);
      if (!customer) return { ok: false, message: 'Customer record missing.' };

      const dispatchNumber = `VB-DSP-2026-${String(303 + deliveries.length).padStart(4, '0')}`;
      const newDispatch: DeliveryDispatch = {
        id: makeId('dsp'),
        dispatchNumber,
        orderId: order.id,
        customerId: customer.id,
        originBranchId: 'br-nakuru-hq',
        destinationCity: customer.city,
        route: customer.route,
        vehicleReg: input.vehicleReg.trim(),
        driverName: input.driverName.trim(),
        driverPhone: input.driverPhone.trim(),
        coldBoxTempC: input.coldBoxTempC,
        departureTime: new Date().toISOString(),
        etaText: input.etaText.trim() || 'In Transit',
        status: 'in_transit',
        notes: input.notes?.trim(),
        gpsPluginSlot: { connected: false, providerName: null },
      };

      setDeliveries((prev) => [newDispatch, ...prev]);

      // Advance order to dispatched (deducts FEFO stock & posts balance if needed)
      if (order.status === 'approved' || order.status === 'packing') {
        advanceOrderStatus(order.id, 'dispatched');
      }

      appendAudit({
        module: 'deliveries',
        action: 'DISPATCH_ASSIGNED',
        summary: `Assigned ${dispatchNumber} (${input.vehicleReg}) for ${order.orderNumber} -> ${customer.city}.`,
        oldValue: 'Unassigned',
        newValue: `${input.driverName} (${input.vehicleReg})`,
      });

      pushToast({
        tone: 'success',
        title: `Dispatch ${dispatchNumber} In Transit`,
        description: `${order.orderNumber} loaded onto ${input.vehicleReg} (${input.driverName}).`,
      });
      return { ok: true, message: `${dispatchNumber} assigned.` };
    },
    [
      advanceOrderStatus,
      appendAudit,
      customers,
      deliveries.length,
      orders,
      pushToast,
      roleMeta.canEditStockAndOrders,
    ]
  );

  const updateDeliveryStatus = useCallback(
    (dispatchId: string, status: DeliveryStatus, receiverName?: string): ActionResult => {
      if (!roleMeta.canEditStockAndOrders) {
        return { ok: false, message: 'Only Operations Manager or Admin can update dispatch status.' };
      }
      const dispatch = deliveries.find((d) => d.id === dispatchId);
      if (!dispatch) return { ok: false, message: 'Dispatch record not found.' };

      setDeliveries((prev) =>
        prev.map((d) =>
          d.id === dispatchId
            ? {
                ...d,
                status,
                deliveredAt: status === 'delivered' ? new Date().toISOString() : d.deliveredAt,
                receiverName: receiverName?.trim() || d.receiverName,
                etaText: status === 'delivered' ? 'Delivered & Signed' : d.etaText,
              }
            : d
        )
      );

      if (status === 'delivered') {
        const order = orders.find((o) => o.id === dispatch.orderId);
        if (order && order.status !== 'delivered') {
          advanceOrderStatus(order.id, 'delivered');
        }
      }

      appendAudit({
        module: 'deliveries',
        action: `DELIVERY_${status.toUpperCase()}`,
        summary: `Updated ${dispatch.dispatchNumber} to ${status}${
          receiverName ? ` (Signed by ${receiverName})` : ''
        }.`,
        oldValue: dispatch.status,
        newValue: status,
      });

      pushToast({
        tone: status === 'issue' ? 'warning' : 'success',
        title: `${dispatch.dispatchNumber} -> ${status.toUpperCase()}`,
        description: receiverName ? `Signed by ${receiverName}` : undefined,
      });
      return { ok: true, message: 'Delivery updated.' };
    },
    [advanceOrderStatus, appendAudit, deliveries, orders, pushToast, roleMeta.canEditStockAndOrders]
  );

  const recordPayment = useCallback(
    (input: RecordPaymentInput): ActionResult => {
      if (role !== 'cashier' && role !== 'finance' && role !== 'admin') {
        return { ok: false, message: 'Only Cashier, Finance Manager, or Admin can record payments.' };
      }
      const customer = customers.find((c) => c.id === input.customerId);
      if (!customer) return { ok: false, message: 'Select a valid customer.' };
      if (input.amountKes <= 0) return { ok: false, message: 'Payment amount must exceed KSh 0.' };

      const receiptNumber = `VB-RCP-2026-${String(1107 + payments.length).padStart(4, '0')}`;
      const newBalance = Number((customer.currentBalance - input.amountKes).toFixed(2));
      const clearedArrears = newBalance <= 0;

      const payment: PaymentRecord = {
        id: makeId('pay'),
        receiptNumber,
        customerId: customer.id,
        orderId: input.orderId || undefined,
        amountKes: input.amountKes,
        method: input.method,
        referenceCode: input.referenceCode.trim() || `${input.method.toUpperCase()}-${Date.now().toString().slice(-6)}`,
        type: 'account_settlement',
        recordedBy: roleMeta.userName,
        recordedAt: new Date().toISOString(),
        note: input.note?.trim(),
      };

      setPayments((prev) => [payment, ...prev]);
      setCustomers((prev) =>
        prev.map((c) =>
          c.id === customer.id
            ? {
                ...c,
                currentBalance: newBalance,
                overdueDays: clearedArrears ? 0 : c.overdueDays,
              }
            : c
        )
      );

      appendAudit({
        module: 'payments',
        action: 'PAYMENT_RECORDED',
        summary: `Issued ${receiptNumber} (${input.method.toUpperCase()} ${formatKes(
          input.amountKes
        )}) for ${customer.name}.`,
        oldValue: `Balance ${formatKes(customer.currentBalance)}`,
        newValue: `Balance ${formatKes(newBalance)}`,
      });

      pushToast({
        tone: 'success',
        title: `Receipt ${receiptNumber} Issued`,
        description: `${customer.name} balance reduced to ${formatKes(newBalance)}.`,
      });

      return { ok: true, message: receiptNumber };
    },
    [appendAudit, customers, payments.length, pushToast, role, roleMeta.userName]
  );

  const createQuickSale = useCallback(
    (input: QuickSaleInput): ActionResult => {
      if (role !== 'cashier' && role !== 'finance' && role !== 'admin') {
        return { ok: false, message: 'Only Cashier, Finance, or Admin can run counter quick sales.' };
      }
      const customer = customers.find((c) => c.id === input.customerId);
      if (!customer) return { ok: false, message: 'Select a customer.' };
      const validLines = input.lines.filter((l) => l.quantityUnits > 0);
      if (validLines.length === 0) return { ok: false, message: 'Add at least one cut line.' };

      const items: OrderItem[] = [];
      for (const line of validLines) {
        const prod = products.find((p) => p.id === line.productId);
        if (!prod) continue;
        const neededKg = line.quantityUnits * prod.unitWeightKg;
        const avail = getAvailableStockKg(prod.id);
        if (neededKg > avail) {
          return {
            ok: false,
            message: `Insufficient stock for ${prod.name} (${formatKg(avail)} available).`,
          };
        }
        const unitPrice = prod.tierPrices[customer.tier];
        const lineTotal = unitPrice * line.quantityUnits;
        const vatKes = prod.taxCategory === 'VAT_16' ? Math.round(lineTotal * 0.16) : 0;
        items.push({
          productId: prod.id,
          quantityUnits: line.quantityUnits,
          weightKg: neededKg,
          unitPriceKes: unitPrice,
          lineTotalKes: lineTotal,
          taxCategory: prod.taxCategory,
          vatKes,
        });
      }

      const subtotalKes = items.reduce((s, i) => s + i.lineTotalKes, 0);
      const vatKes = items.reduce((s, i) => s + i.vatKes, 0);
      const totalKes = subtotalKes + vatKes;

      // Deduct physical FEFO stock immediately
      setStockBatches((prev) => {
        const next = prev.map((b) => ({ ...b }));
        for (const item of items) {
          let toDeduct = item.weightKg;
          const matching = next
            .filter((b) => b.productId === item.productId && b.remainingKg - b.reservedKg > 0)
            .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
          for (const batch of matching) {
            if (toDeduct <= 0) break;
            const take = Math.min(batch.remainingKg - batch.reservedKg, toDeduct);
            batch.remainingKg = Math.max(0, batch.remainingKg - take);
            toDeduct -= take;
          }
        }
        return next;
      });

      const orderNumber = `VB-POS-2026-${String(421 + orders.length).padStart(4, '0')}`;
      const orderId = makeId('ord');
      const receiptNumber = `VB-RCP-2026-${String(1107 + payments.length).padStart(4, '0')}`;

      const posOrder: Order = {
        id: orderId,
        orderNumber,
        customerId: customer.id,
        branchId: input.branchId,
        createdByRole: role,
        createdByName: roleMeta.userName,
        createdAt: new Date().toISOString(),
        deliveryDate: '2026-12-07',
        status: 'delivered',
        paymentMode: input.method,
        items,
        subtotalKes,
        vatKes,
        totalKes,
        etimsControlCode: `ETIMS-PENDING-${orderNumber.slice(-4)}`,
        notes: `Quick counter sale paid via ${input.method.toUpperCase()} (${receiptNumber}).`,
      };

      const summaryText = items
        .map((i) => `${i.quantityUnits} ${getProduct(i.productId)?.unit ?? 'units'} ${getProduct(i.productId)?.name ?? ''}`)
        .join(', ');

      const receipt: PaymentRecord = {
        id: makeId('pay'),
        receiptNumber,
        customerId: customer.id,
        orderId,
        amountKes: totalKes,
        method: input.method,
        referenceCode: input.referenceCode.trim() || `${input.method.toUpperCase()}-POS`,
        type: 'quick_sale',
        recordedBy: roleMeta.userName,
        recordedAt: new Date().toISOString(),
        note: `Quick counter sale ${orderNumber}`,
        itemsSummary: summaryText,
      };

      setOrders((prev) => [posOrder, ...prev]);
      setPayments((prev) => [receipt, ...prev]);

      appendAudit({
        module: 'payments',
        action: 'QUICK_SALE_COMPLETED',
        summary: `Completed Quick Sale ${orderNumber} (${formatKes(totalKes)}) & issued ${receiptNumber}.`,
        oldValue: 'Counter Stock',
        newValue: `Paid ${input.method.toUpperCase()} ${formatKes(totalKes)}`,
      });

      pushToast({
        tone: 'success',
        title: `Quick Sale ${receiptNumber} Paid`,
        description: `${formatKes(totalKes)} collected via ${input.method.toUpperCase()}; stock deducted.`,
      });

      return { ok: true, message: receiptNumber };
    },
    [
      appendAudit,
      customers,
      getAvailableStockKg,
      getProduct,
      orders.length,
      payments.length,
      products,
      pushToast,
      role,
      roleMeta.userName,
    ]
  );

  const updateCustomerCreditLimit = useCallback(
    (customerId: string, newLimit: number, clearOverdue?: boolean): ActionResult => {
      if (role === 'cashier' || role === 'ops' || role === 'procurement') {
        return {
          ok: false,
          message: 'Cashier & Ops roles cannot edit customer credit limits. Only Finance Manager or Admin can update credit limits.',
        };
      }
      const customer = customers.find((c) => c.id === customerId);
      if (!customer) return { ok: false, message: 'Customer not found.' };
      if (newLimit < 0) return { ok: false, message: 'Credit limit cannot be negative.' };

      setCustomers((prev) =>
        prev.map((c) =>
          c.id === customerId
            ? { ...c, creditLimit: newLimit, ...(clearOverdue ? { overdueDays: 0 } : {}) }
            : c
        )
      );

      appendAudit({
        module: 'customers',
        action: clearOverdue ? 'OVERDUE_ARREARS_OVERRIDDEN' : 'CREDIT_LIMIT_UPDATED',
        summary: clearOverdue
          ? `Updated credit limit and cleared overdue lock for ${customer.name}.`
          : `Updated credit limit for ${customer.name}.`,
        oldValue: `Limit ${formatKes(customer.creditLimit)} (${customer.overdueDays}d overdue)`,
        newValue: `Limit ${formatKes(newLimit)} (${clearOverdue ? 0 : customer.overdueDays}d overdue)`,
      });

      pushToast({
        tone: 'success',
        title: `Credit Limit Updated`,
        description: `${customer.name}: ${formatKes(customer.creditLimit)} -> ${formatKes(newLimit)}`,
      });

      return { ok: true, message: 'Credit limit updated.' };
    },
    [appendAudit, customers, pushToast, role]
  );

  const addCustomer = useCallback(
    (input: AddCustomerInput): ActionResult => {
      if (role === 'cashier') {
        return { ok: false, message: 'Cashier role cannot create new customer credit accounts.' };
      }
      if (!input.name.trim()) return { ok: false, message: 'Customer name is required.' };
      const code = `CLT-${String(101 + customers.length).padStart(3, '0')}`;
      const created: Customer = {
        id: makeId('cust'),
        code,
        name: input.name.trim(),
        tier: input.tier,
        city: input.city.trim(),
        route: input.route.trim(),
        branchId: input.branchId,
        phone: input.phone.trim(),
        kraPin: input.kraPin.trim().toUpperCase() || 'PENDING-PIN',
        creditLimit: roleMeta.canEditFinance ? input.creditLimit : 0,
        currentBalance: 0,
        overdueDays: 0,
      };
      setCustomers((prev) => [created, ...prev]);

      appendAudit({
        module: 'customers',
        action: 'CUSTOMER_ONBOARDED',
        summary: `Added ${created.name} (${created.tier}) on route ${created.route}.`,
        oldValue: 'New',
        newValue: `Limit ${formatKes(created.creditLimit)}`,
      });

      pushToast({
        tone: 'success',
        title: `Customer ${created.name} Added`,
        description: `Code ${code} · Tier pricing active.`,
      });
      return { ok: true, message: code };
    },
    [appendAudit, customers.length, pushToast, role, roleMeta.canEditFinance]
  );

  const addProduct = useCallback(
    (input: AddProductInput): ActionResult => {
      if (!roleMeta.canEditFinance) {
        return {
          ok: false,
          message: 'Only Owner / Admin or Finance Manager can create catalog cuts.',
        };
      }
      const sku = input.sku.trim().toUpperCase();
      const name = input.name.trim();
      const etimsItemCode = input.etimsItemCode.trim().toUpperCase();
      if (sku.length < 3 || name.length < 2 || etimsItemCode.length < 3) {
        return {
          ok: false,
          message: 'SKU (3+ chars), cut name (2+ chars), and eTIMS item code (3+ chars) are required.',
        };
      }
      if (products.some((p) => p.sku.toUpperCase() === sku)) {
        return { ok: false, message: `A catalog product with SKU ${sku} already exists.` };
      }
      if (
        input.unitWeightKg <= 0 ||
        input.standardCostPerKg <= 0 ||
        input.reorderLevelKg < 0 ||
        Object.values(input.tierPrices).some((price) => price <= 0)
      ) {
        return {
          ok: false,
          message: 'Unit weight, standard cost, and all 4 contract tier prices must be positive.',
        };
      }
      const created: Product = {
        id: makeId('prd'),
        sku,
        name,
        category: input.category,
        isRawInput: input.isRawInput,
        unit: input.unit,
        unitWeightKg: input.unitWeightKg,
        standardCostPerKg: input.standardCostPerKg,
        reorderLevelKg: input.reorderLevelKg,
        taxCategory: input.taxCategory,
        etimsItemCode,
        imageUrl: CATEGORY_DEFAULT_IMAGE[input.category],
        tierPrices: { ...input.tierPrices },
      };
      setProducts((prev) => [...prev, created]);

      appendAudit({
        module: 'customers',
        action: 'PRODUCT_CREATED',
        summary: `Added catalog cut ${created.name} (${created.sku}) with 4-tier pricing.`,
        oldValue: 'None',
        newValue: `Cost ${formatKes(created.standardCostPerKg)}/kg · Retail ${formatKes(created.tierPrices.key_supermarket)}`,
      });
      pushToast({
        tone: 'success',
        title: `Meat Cut ${created.name} Added`,
        description: `SKU ${created.sku} is now active across orders & inventory.`,
      });
      return { ok: true, message: created.sku };
    },
    [appendAudit, products, pushToast, roleMeta.canEditFinance]
  );

  const updateProductPrices = useCallback(
    (input: UpdateProductPricesInput): ActionResult => {
      if (!roleMeta.canEditFinance) {
        return {
          ok: false,
          message: 'Only Owner / Admin or Finance Manager can edit costs or tier pricing.',
        };
      }
      const target = products.find((p) => p.id === input.productId);
      if (!target) {
        return { ok: false, message: 'Selected product was not found.' };
      }
      if (
        (input.standardCostPerKg !== undefined && input.standardCostPerKg <= 0) ||
        (input.reorderLevelKg !== undefined && input.reorderLevelKg < 0) ||
        Object.values(input.tierPrices ?? {}).some((v) => v !== undefined && v <= 0)
      ) {
        return { ok: false, message: 'Cost and tier prices must be positive numbers.' };
      }
      const nextTierPrices = {
        ...target.tierPrices,
        ...input.tierPrices,
      };
      setProducts((prev) =>
        prev.map((p) =>
          p.id === input.productId
            ? {
                ...p,
                standardCostPerKg: input.standardCostPerKg ?? p.standardCostPerKg,
                reorderLevelKg: input.reorderLevelKg ?? p.reorderLevelKg,
                tierPrices: nextTierPrices,
              }
            : p
        )
      );

      appendAudit({
        module: 'customers',
        action: 'CATALOG_PRICES_UPDATED',
        summary: `Updated contract pricing/cost for ${target.name} (${target.sku}).`,
        oldValue: `Supermarket ${formatKes(target.tierPrices.key_supermarket)}`,
        newValue: `Supermarket ${formatKes(nextTierPrices.key_supermarket)}`,
      });
      pushToast({
        tone: 'success',
        title: `Prices Updated · ${target.name}`,
        description: `Standard cost ${formatKes(input.standardCostPerKg ?? target.standardCostPerKg)}/kg · Tier list synced.`,
      });
      return { ok: true, message: target.sku };
    },
    [appendAudit, products, pushToast, roleMeta.canEditFinance]
  );

  const addSupplier = useCallback(
    (input: AddSupplierInput): ActionResult => {
      if (!(roleMeta.canEditPurchases ?? roleMeta.canEditStockAndOrders)) {
        return {
          ok: false,
          message: 'Only Admin, Ops, or Procurement can onboard meat suppliers.',
        };
      }
      if (
        input.name.trim().length < 2 ||
        input.region.trim().length < 2 ||
        input.specialty.trim().length < 2 ||
        input.phone.trim().length < 8
      ) {
        return {
          ok: false,
          message: 'Supplier name, region, specialty, and valid phone (8+ chars) are required.',
        };
      }
      const code = `SUP-${String(101 + suppliers.length).padStart(3, '0')}`;
      const created: Supplier = {
        id: makeId('sup'),
        code,
        name: input.name.trim(),
        region: input.region.trim(),
        specialty: input.specialty.trim(),
        phone: input.phone.trim(),
        kraPin: input.kraPin?.trim().toUpperCase() || '',
        payableBalanceKes: 0,
        rating: 4.6,
      };
      setSuppliers((prev) => [created, ...prev]);

      appendAudit({
        module: 'purchases',
        action: 'SUPPLIER_ONBOARDED',
        summary: `Onboarded supplier ${created.name} (${code}) in ${created.region}.`,
        oldValue: 'None',
        newValue: `${code} · ${created.specialty}`,
      });
      pushToast({
        tone: 'success',
        title: `Supplier ${created.name} Onboarded`,
        description: `Code ${code} · Ready for Purchase Orders.`,
      });
      return { ok: true, message: code };
    },
    [appendAudit, pushToast, roleMeta.canEditPurchases, roleMeta.canEditStockAndOrders, suppliers.length]
  );

  const paySupplierBalance = useCallback(
    (input: PaySupplierInput): ActionResult => {
      if (!roleMeta.canEditFinance) {
        return {
          ok: false,
          message: 'Only Owner / Admin or Finance Manager can settle supplier payables.',
        };
      }
      const target = suppliers.find((s) => s.id === input.supplierId);
      if (!target) return { ok: false, message: 'Supplier not found.' };
      if (target.payableBalanceKes <= 0) {
        return { ok: false, message: `${target.name} has zero outstanding payable balance.` };
      }
      if (input.amountKes <= 0 || input.amountKes > target.payableBalanceKes) {
        return {
          ok: false,
          message: `Settlement amount must be between KSh 1 and ${formatKes(target.payableBalanceKes)}.`,
        };
      }
      if (input.referenceCode.trim().length < 2) {
        return { ok: false, message: 'Enter a bank/M-Pesa payment reference.' };
      }
      const newBal = Math.max(0, Number((target.payableBalanceKes - input.amountKes).toFixed(2)));
      const refCode = input.referenceCode.trim().toUpperCase();
      setSuppliers((prev) =>
        prev.map((s) => (s.id === input.supplierId ? { ...s, payableBalanceKes: newBal } : s))
      );

      appendAudit({
        module: 'purchases',
        action: 'SUPPLIER_PAYMENT_RECORDED',
        summary: `Paid ${target.name} ${formatKes(input.amountKes)} via ${input.method.toUpperCase()} (${refCode}).`,
        oldValue: `Payable ${formatKes(target.payableBalanceKes)}`,
        newValue: `Payable ${formatKes(newBal)}`,
      });
      pushToast({
        tone: 'success',
        title: `Supplier Paid · ${target.name}`,
        description: `${formatKes(input.amountKes)} (${refCode}) · Remaining ${formatKes(newBal)}`,
      });
      return { ok: true, message: refCode };
    },
    [appendAudit, pushToast, roleMeta.canEditFinance, suppliers]
  );

  const updateColdRoomTelemetry = useCallback(
    (input: UpdateColdRoomInput): ActionResult => {
      if (!roleMeta.canEditStockAndOrders) {
        return {
          ok: false,
          message: 'Only Admin, Ops, or Procurement can update cold-room telemetry.',
        };
      }
      const target = coldRooms.find((cr) => cr.id === input.coldRoomId);
      if (!target) return { ok: false, message: 'Cold room not found.' };
      const nextTargetTemp = input.targetTempC ?? target.targetTempC;
      const nextStatus: 'optimal' | 'attention' =
        Math.abs(input.currentTempC - nextTargetTemp) > 2.5 ? 'attention' : 'optimal';
      setColdRooms((prev) =>
        prev.map((cr) =>
          cr.id === input.coldRoomId
            ? {
                ...cr,
                currentTempC: input.currentTempC,
                targetTempC: nextTargetTemp,
                humidityPct: input.humidityPct ?? cr.humidityPct,
                status: nextStatus,
              }
            : cr
        )
      );
      setColdRoomReadings((prev) => [
        {
          id: makeId('crd'),
          coldRoomId: target.id,
          tempC: input.currentTempC,
          targetTempC: nextTargetTemp,
          humidityPct: input.humidityPct ?? target.humidityPct,
          isExcursion: nextStatus === 'attention',
          recordedBy: roleMeta.userName,
          recordedAt: new Date().toISOString(),
        },
        ...prev,
      ]);
      appendAudit({
        module: 'stock',
        action: nextStatus === 'attention' ? 'COLD_ROOM_EXCURSION_LOGGED' : 'COLD_ROOM_TELEMETRY_UPDATED',
        summary: `Logged ${target.name} reading: ${input.currentTempC}°C (target ${nextTargetTemp}°C) · ${nextStatus.toUpperCase()}.`,
        oldValue: `${target.currentTempC}°C (${target.status})`,
        newValue: `${input.currentTempC}°C (${nextStatus})`,
      });
      pushToast({
        tone: nextStatus === 'attention' ? 'warning' : 'success',
        title: `${target.name} Updated`,
        description: `Temp ${input.currentTempC}°C · Status ${nextStatus.toUpperCase()}`,
      });
      return { ok: true, message: nextStatus };
    },
    [appendAudit, coldRooms, pushToast, roleMeta.canEditStockAndOrders, roleMeta.userName]
  );

  const acknowledgeColdRoomReadingDemo = useCallback(
    (input: AcknowledgeReadingInput): ActionResult => {
      if (!roleMeta.canEditStockAndOrders) {
        return { ok: false, message: 'Only Admin, Ops, or Procurement can acknowledge cold-chain excursions.' };
      }
      if (input.triageNote.trim().length < 3) {
        return { ok: false, message: 'Enter a corrective action / triage note (3+ chars).' };
      }
      const target = coldRoomReadings.find((r) => r.id === input.readingId);
      if (!target) return { ok: false, message: 'Sensor reading not found.' };

      const room = coldRooms.find((c) => c.id === target.coldRoomId);
      setColdRoomReadings((prev) =>
        prev.map((r) =>
          r.id === input.readingId
            ? {
                ...r,
                acknowledgedBy: roleMeta.userName,
                acknowledgedAt: new Date().toISOString(),
                triageNote: input.triageNote.trim(),
              }
            : r
        )
      );
      appendAudit({
        module: 'stock',
        action: 'COLD_ROOM_EXCURSION_ACKNOWLEDGED',
        summary: `Acknowledged ${room?.name ?? target.coldRoomId} reading (${target.tempC}°C): ${input.triageNote.trim()}.`,
        oldValue: 'Unacknowledged Excursion',
        newValue: `Triaged by ${roleMeta.userName}`,
      });
      pushToast({
        tone: 'success',
        title: 'HACCP Excursion Acknowledged',
        description: `${room?.name ?? 'Cold Room'} triage logged.`,
      });
      return { ok: true, message: 'Acknowledged.' };
    },
    [appendAudit, coldRoomReadings, coldRooms, pushToast, roleMeta.canEditStockAndOrders, roleMeta.userName]
  );

  const reconcileStockBatch = useCallback(
    (input: ReconcileBatchInput): ActionResult => {
      if (!roleMeta.canEditStockAndOrders) {
        return {
          ok: false,
          message: 'Only Admin, Ops, or Procurement can transfer or reconcile stock batches.',
        };
      }
      const batch = stockBatches.find((b) => b.id === input.batchId);
      if (!batch) return { ok: false, message: 'Stock batch not found.' };
      if (input.reason.trim().length < 3) {
        return { ok: false, message: 'Provide a short physical count / transfer reason (3+ chars).' };
      }
      const destRoomId = input.coldRoomId || batch.coldRoomId;
      const destRoom = coldRooms.find((cr) => cr.id === destRoomId);
      if (!destRoom) return { ok: false, message: 'Destination cold room not found.' };

      const nextRemaining =
        input.countedRemainingKg !== undefined ? input.countedRemainingKg : batch.remainingKg;
      if (nextRemaining < batch.reservedKg) {
        return {
          ok: false,
          message: `Counted weight (${formatKg(nextRemaining)}) cannot be below reserved orders (${formatKg(batch.reservedKg)}).`,
        };
      }
      const deltaKg = Number((nextRemaining - batch.remainingKg).toFixed(3));
      if (deltaKg < -15 && !roleMeta.canApproveWastageOver15kg) {
        return {
          ok: false,
          message: 'Negative stock variance > 15 kg requires Finance/Admin sign-off or Record Wastage.',
        };
      }
      const oldRoom = coldRooms.find((cr) => cr.id === batch.coldRoomId);
      const prod = products.find((p) => p.id === batch.productId);
      if (deltaKg > 0.001 && !roleMeta.canEditFinance) {
        setApprovals((prev) => [
          {
            id: makeId('apr'),
            type: 'stock_reconcile_gain',
            title: `Stock Gain Verification (+${deltaKg.toFixed(1)} kg) — ${batch.batchCode}`,
            subtitle: `${prod?.name ?? batch.batchCode}: ${batch.remainingKg.toFixed(1)} -> ${nextRemaining.toFixed(1)} kg (${input.reason.trim()})`,
            metricBadge: `+${deltaKg.toFixed(1)} kg`,
            requestedBy: roleMeta.userName,
            requestedAt: new Date().toISOString(),
            requiredRole: 'finance',
            status: 'pending',
            referenceId: batch.id,
            proposedNumber: deltaKg,
            metadata: {
              batchId: batch.id,
              targetColdRoomId: destRoom.id,
              countedRemainingKg: Number(nextRemaining.toFixed(3)),
              oldKg: batch.remainingKg,
              deltaKg,
              reason: input.reason.trim(),
            },
          },
          ...prev,
        ]);
        appendAudit({
          module: 'stock',
          action: 'STOCK_RECONCILE_GAIN_REQUESTED',
          summary: `Requested Finance/Admin sign-off to add +${deltaKg.toFixed(1)} kg to ${batch.batchCode} (${input.reason.trim()}).`,
          oldValue: `${formatKg(batch.remainingKg)}`,
          newValue: `Pending +${deltaKg.toFixed(1)} kg -> ${formatKg(nextRemaining)}`,
        });
        pushToast({
          tone: 'warning',
          title: `Queued for Finance Approval`,
          description: `Upward gain (+${deltaKg.toFixed(1)} kg) on ${batch.batchCode} requires Finance/Admin sign-off.`,
        });
        return { ok: true, message: 'Upward stock adjustment queued for Finance/Admin approval.' };
      }
      setStockBatches((prev) =>
        prev.map((b) =>
          b.id === input.batchId
            ? {
                ...b,
                coldRoomId: destRoom.id,
                branchId: destRoom.branchId,
                remainingKg: Number(nextRemaining.toFixed(3)),
              }
            : b
        )
      );
      appendAudit({
        module: 'stock',
        action: 'STOCK_BATCH_RECONCILED',
        summary: `Reconciled ${batch.batchCode}: ${input.reason.trim()}.`,
        oldValue: `${oldRoom?.name ?? batch.coldRoomId} · ${formatKg(batch.remainingKg)}`,
        newValue: `${destRoom.name} · ${formatKg(nextRemaining)}`,
      });
      pushToast({
        tone: 'success',
        title: `Batch ${batch.batchCode} Reconciled`,
        description: `${destRoom.name} · Remaining ${formatKg(nextRemaining)}`,
      });
      return { ok: true, message: batch.batchCode };
    },
    [
      appendAudit,
      coldRooms,
      products,
      pushToast,
      roleMeta.canApproveWastageOver15kg,
      roleMeta.canEditFinance,
      roleMeta.canEditStockAndOrders,
      roleMeta.userName,
      stockBatches,
    ]
  );

  const recordExpense = useCallback(
    (input: RecordExpenseInput): ActionResult => {
      if (!roleMeta.canEditFinance) {
        return { ok: false, message: 'Only Finance Manager or Admin can log company expenses.' };
      }
      if (input.amountKes <= 0 || !input.description.trim()) {
        return { ok: false, message: 'Enter valid expense description and amount.' };
      }
      const code = `EXP-2026-${String(314 + expenses.length).padStart(3, '0')}`;
      const newExp: ExpenseRecord = {
        id: makeId('exp'),
        code,
        date: new Date().toISOString().slice(0, 10),
        category: input.category,
        branchId: input.branchId,
        description: input.description.trim(),
        amountKes: input.amountKes,
        recordedBy: roleMeta.userName,
      };
      setExpenses((prev) => [newExp, ...prev]);

      appendAudit({
        module: 'reports',
        action: 'EXPENSE_RECORDED',
        summary: `Logged ${code}: ${newExp.description} (${formatKes(input.amountKes)}).`,
        oldValue: 'Operating Ledger',
        newValue: `-${formatKes(input.amountKes)}`,
      });

      pushToast({
        tone: 'success',
        title: `Expense ${code} Recorded`,
        description: `${formatKes(input.amountKes)} added to P&L expense ledger.`,
      });
      return { ok: true, message: code };
    },
    [appendAudit, expenses.length, pushToast, roleMeta.canEditFinance, roleMeta.userName]
  );

  const addStaffUser = useCallback(
    (input: AddStaffUserInput): ActionResult => {
      if (role !== 'admin') {
        return { ok: false, message: 'Only Owner / Admin can provision user accounts.' };
      }
      if (!input.name.trim() || !input.email.trim()) {
        return { ok: false, message: 'Name and email are required.' };
      }
      const created: StaffUser = {
        id: makeId('usr'),
        name: input.name.trim(),
        email: input.email.trim().toLowerCase(),
        phone: input.phone.trim(),
        role: input.role,
        branchId: input.branchId,
        active: true,
        lastActiveAt: new Date().toISOString(),
      };
      setStaffUsers((prev) => [created, ...prev]);

      appendAudit({
        module: 'users',
        action: 'USER_PROVISIONED',
        summary: `Provisioned ${created.name} as ${ROLE_DEFINITIONS[created.role].label}.`,
        oldValue: 'None',
        newValue: `${created.email} (${created.role})`,
      });

      pushToast({
        tone: 'success',
        title: `Staff Account Created`,
        description: `${created.name} (${ROLE_DEFINITIONS[created.role].shortLabel})`,
      });
      return { ok: true, message: created.id };
    },
    [appendAudit, pushToast, role]
  );

  const toggleStaffActive = useCallback(
    (userId: string): ActionResult => {
      if (role !== 'admin') {
        return { ok: false, message: 'Only Owner / Admin can change user active status.' };
      }
      const target = staffUsers.find((u) => u.id === userId);
      if (!target) return { ok: false, message: 'User not found.' };
      setStaffUsers((prev) =>
        prev.map((u) => (u.id === userId ? { ...u, active: !u.active } : u))
      );
      appendAudit({
        module: 'users',
        action: 'USER_STATUS_CHANGED',
        summary: `${target.active ? 'Suspended' : 'Reactivated'} ${target.name}.`,
        oldValue: target.active ? 'Active' : 'Suspended',
        newValue: target.active ? 'Suspended' : 'Active',
      });
      return { ok: true, message: 'Updated.' };
    },
    [appendAudit, role, staffUsers]
  );

  const clearAllClientData = useCallback(() => {
    clearClientCsrfCache();
    setSessionMode('demo');
    setLiveUser(null);
    setAuthSession(null);
    setDeviceTrustMeta(null);
    setBranches(IS_DEMO_MODE_ALLOWED ? INITIAL_BRANCHES : []);
    setProducts(IS_DEMO_MODE_ALLOWED ? INITIAL_PRODUCTS : []);
    setColdRooms(IS_DEMO_MODE_ALLOWED ? INITIAL_COLD_ROOMS : []);
    setStockBatches(IS_DEMO_MODE_ALLOWED ? INITIAL_STOCK_BATCHES : []);
    setCustomers(IS_DEMO_MODE_ALLOWED ? INITIAL_CUSTOMERS : []);
    setOrders(IS_DEMO_MODE_ALLOWED ? INITIAL_ORDERS : []);
    setProcessingRuns(IS_DEMO_MODE_ALLOWED ? INITIAL_PROCESSING_RUNS : []);
    setSuppliers(IS_DEMO_MODE_ALLOWED ? INITIAL_SUPPLIERS : []);
    setPurchaseOrders(IS_DEMO_MODE_ALLOWED ? INITIAL_PURCHASE_ORDERS : []);
    setGrns(IS_DEMO_MODE_ALLOWED ? INITIAL_GRNS : []);
    setWastageAdjustments(IS_DEMO_MODE_ALLOWED ? INITIAL_WASTAGE_ADJUSTMENTS : []);
    setDeliveries(IS_DEMO_MODE_ALLOWED ? INITIAL_DELIVERIES : []);
    setPayments(IS_DEMO_MODE_ALLOWED ? INITIAL_PAYMENTS : []);
    setMpesaRequests([]);
    setMpesaC2bInbox(IS_DEMO_MODE_ALLOWED ? INITIAL_MPESA_C2B_INBOX : []);
    setExpenses(IS_DEMO_MODE_ALLOWED ? INITIAL_EXPENSES : []);
    setStaffUsers(IS_DEMO_MODE_ALLOWED ? INITIAL_USERS : []);
    setApprovals(IS_DEMO_MODE_ALLOWED ? INITIAL_APPROVALS : []);
    setAuditLog(IS_DEMO_MODE_ALLOWED ? INITIAL_AUDIT_LOG : []);
    setOrderGuideItems(IS_DEMO_MODE_ALLOWED ? INITIAL_ORDER_GUIDES : []);
    setColdRoomReadings(IS_DEMO_MODE_ALLOWED ? INITIAL_COLD_ROOM_READINGS : []);
    setPnlSummary(null);
    setActiveDocument(null);
    setRoleState('ops');
    setActiveModuleState('dashboard');
  }, []);

  const applyAuthSessionResponse = useCallback(
    async (res: AuthSessionResponse, options?: { resetModule?: boolean; loadBootstrap?: boolean }) => {
      const mappedRole = mapServerRole(res.user.role);
      const shouldLoadBootstrap =
        (options?.loadBootstrap ?? true) && !res.session.isLocked && !res.user.usingDefaultPassword;
      if (shouldLoadBootstrap) {
        const [bootstrap, pnl] = await Promise.all([
          victoriaApi.fetchBootstrap(),
          ROLE_DEFINITIONS[mappedRole].canViewCompanyProfit
            ? victoriaApi.fetchPnlSummary().catch(() => null)
            : Promise.resolve(null),
        ]);
        applyBootstrapState(bootstrap);
        setPnlSummary(pnl);
      } else if (res.session.isLocked || res.user.usingDefaultPassword) {
        // Keep company records cleared while locked or awaiting personal password setup
        setBranches([]);
        setProducts([]);
        setColdRooms([]);
        setStockBatches([]);
        setCustomers([]);
        setOrders([]);
        setProcessingRuns([]);
        setSuppliers([]);
        setPurchaseOrders([]);
        setGrns([]);
        setWastageAdjustments([]);
        setDeliveries([]);
        setPayments([]);
        setMpesaRequests([]);
        setMpesaC2bInbox([]);
        setExpenses([]);
        setStaffUsers([]);
        setApprovals([]);
        setAuditLog([]);
        setOrderGuideItems([]);
        setColdRoomReadings([]);
        setPnlSummary(null);
      }
      setLiveUser(res.user);
      setAuthSession(res.session);
      setDeviceTrustMeta(res.trustMeta);
      setSessionMode('live');
      setRoleState(mappedRole);
      lastActivityMsRef.current = Date.now();
      const allowed = ROLE_DEFINITIONS[mappedRole].allowedModules;
      setActiveModuleState((current) =>
        options?.resetModule || !allowed.includes(current) ? 'dashboard' : current
      );
      return mappedRole;
    },
    [applyBootstrapState]
  );

  const syncLiveSessionFromServer = useCallback(async () => {
    try {
      const me = await victoriaApi.fetchMe();
      await applyAuthSessionResponse(me);
      setLoginModalOpen(false);
    } catch {
      clearAllClientData();
    }
  }, [applyAuthSessionResponse, clearAllClientData]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const me = await victoriaApi.fetchMe();
        if (cancelled) return;
        await applyAuthSessionResponse(me, { resetModule: true });
      } catch {
        // Not signed in
      } finally {
        if (!cancelled) {
          setIsAuthChecking(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [applyAuthSessionResponse]);

  const resetDemoData = useCallback(() => {
    if (!IS_DEMO_MODE_ALLOWED || sessionMode === 'live') return;
    setBranches(INITIAL_BRANCHES);
    setProducts(INITIAL_PRODUCTS);
    setColdRooms(INITIAL_COLD_ROOMS);
    setStockBatches(INITIAL_STOCK_BATCHES);
    setCustomers(INITIAL_CUSTOMERS);
    setOrders(INITIAL_ORDERS);
    setProcessingRuns(INITIAL_PROCESSING_RUNS);
    setSuppliers(INITIAL_SUPPLIERS);
    setPurchaseOrders(INITIAL_PURCHASE_ORDERS);
    setGrns(INITIAL_GRNS);
    setWastageAdjustments(INITIAL_WASTAGE_ADJUSTMENTS);
    setDeliveries(INITIAL_DELIVERIES);
    setPayments(INITIAL_PAYMENTS);
    setMpesaRequests([]);
    setMpesaC2bInbox(INITIAL_MPESA_C2B_INBOX);
    setExpenses(INITIAL_EXPENSES);
    setStaffUsers(INITIAL_USERS);
    setApprovals(INITIAL_APPROVALS);
    setAuditLog(INITIAL_AUDIT_LOG);
    setOrderGuideItems(INITIAL_ORDER_GUIDES);
    setColdRoomReadings(INITIAL_COLD_ROOM_READINGS);
    setActiveDocument(null);
    pushToast({
      tone: 'info',
      title: 'Demo Data Reset',
      description: 'Restored Nakuru HQ baseline cold-room, order, dispatch, and financial records.',
    });
  }, [pushToast, sessionMode]);

  const loginToLiveServer = useCallback(
    async (email: string, password: string) => {
      setIsSyncingApi(true);
      try {
        const res = await victoriaApi.login(email, password);
        const mappedRole = await applyAuthSessionResponse(res, { resetModule: true });
        setLoginModalOpen(false);
        broadcastAuthEvent({ type: 'LOGIN', userId: res.user.id, userName: res.user.name });
        pushToast({
          tone: 'success',
          title: `Live Session Active: ${res.user.name}`,
          description: `Connected to PostgreSQL backend as ${ROLE_DEFINITIONS[mappedRole].label}.`,
        });
      } finally {
        setIsSyncingApi(false);
      }
    },
    [applyAuthSessionResponse, pushToast]
  );

  const lockScreen = useCallback(
    async (reason: 'manual' | 'idle' = 'manual') => {
      if (sessionMode !== 'live' || lockInFlightRef.current) return;
      lockInFlightRef.current = true;
      setAuthSession((prev) =>
        prev
          ? {
              ...prev,
              isLocked: true,
              lockedAt: new Date().toISOString(),
              lockedReason: reason,
            }
          : prev
      );
      broadcastAuthEvent({ type: 'LOCKED', reason });
      try {
        const res = await victoriaApi.lockSession(reason);
        setAuthSession(res.session);
        const me = await victoriaApi.fetchMe().catch(() => null);
        if (me) {
          setDeviceTrustMeta(me.trustMeta);
        }
        pushToast({
          tone: 'warning',
          title: reason === 'idle' ? 'Session Auto-Locked (5 Min Idle)' : 'Session Locked',
          description: 'Enter your Quick PIN or password to unlock your session.',
        });
      } catch {
        // Lock overlay stays active locally even on transient failure; server will reject calls
      } finally {
        lockInFlightRef.current = false;
      }
    },
    [pushToast, sessionMode]
  );

  const unlockScreen = useCallback(
    async (method: 'password' | 'pin', credential: string) => {
      setIsSyncingApi(true);
      try {
        const res = await victoriaApi.unlockSession(method, credential);
        const bootstrap = await victoriaApi.fetchBootstrap();
        applyBootstrapState(bootstrap);
        setLiveUser(res.user);
        setAuthSession(res.session);
        setDeviceTrustMeta(res.trustMeta);
        lastActivityMsRef.current = Date.now();
        broadcastAuthEvent({ type: 'UNLOCKED', userId: res.user.id });
        pushToast({
          tone: 'success',
          title: `Session Unlocked: ${res.user.name}`,
          description: 'All browser tabs restored.',
        });
      } catch (err) {
        const me = await victoriaApi.fetchMe().catch(() => null);
        if (me) {
          setDeviceTrustMeta(me.trustMeta);
          setAuthSession(me.session);
        }
        throw err;
      } finally {
        setIsSyncingApi(false);
      }
    },
    [applyBootstrapState, pushToast]
  );

  const logoutToDemo = useCallback(async () => {
    try {
      await victoriaApi.logout();
    } catch {
      // ignore network error on logout
    }
    clearAllClientData();
    setLoginModalOpen(false);
    broadcastAuthEvent({ type: 'LOGOUT' });
    pushToast({
      tone: 'info',
      title: IS_DEMO_MODE_ALLOWED ? 'Returned to Demo Mode' : 'Signed Out',
      description: IS_DEMO_MODE_ALLOWED
        ? 'Server session revoked and client preview data restored.'
        : 'Server session destroyed and cached records cleared.',
    });
  }, [clearAllClientData, pushToast]);

  const updateOwnPin = useCallback(
    async (currentPassword: string, newPin: string | null) => {
      if (sessionMode !== 'live') {
        throw new Error('Sign in to the live PostgreSQL backend first to manage your Quick PIN.');
      }
      setIsSyncingApi(true);
      try {
        const res = await victoriaApi.updatePin(currentPassword, newPin);
        setDeviceTrustMeta(res.trustMeta);
        setLiveUser((prev) =>
          prev
            ? {
                ...prev,
                hasPin: res.trustMeta.hasPin,
                pinUpdatedAt: res.trustMeta.pinUpdatedAt,
              }
            : prev
        );
        const fresh = await victoriaApi.fetchBootstrap();
        applyBootstrapState(fresh);
        pushToast({
          tone: 'success',
          title: newPin ? 'Quick PIN Saved' : 'Quick PIN Cleared',
          description: res.message,
        });
      } finally {
        setIsSyncingApi(false);
      }
    },
    [applyBootstrapState, pushToast, sessionMode]
  );

  const changeOwnPassword = useCallback(
    async (currentPassword: string, newPassword: string) => {
      if (sessionMode !== 'live') {
        throw new Error('Connect to the live PostgreSQL API first to update your password.');
      }
      setIsSyncingApi(true);
      try {
        const res = await victoriaApi.changeOwnPassword(currentPassword, newPassword);
        setLiveUser((prev) =>
          res.user
            ? { ...res.user, usingDefaultPassword: false }
            : prev
              ? { ...prev, usingDefaultPassword: false }
              : prev
        );
        const fresh = await victoriaApi.fetchBootstrap();
        applyBootstrapState(fresh);
        pushToast({
          tone: 'success',
          title: 'Password Updated',
          description: 'Your personal Victoria Butcheries Limited login password has been saved.',
        });
      } finally {
        setIsSyncingApi(false);
      }
    },
    [applyBootstrapState, pushToast, sessionMode]
  );

  const resetUserPassword = useCallback(
    async (userId: string, password: string) => {
      if (sessionMode !== 'live') {
        throw new Error('Connect to the live PostgreSQL API as Admin to reset staff passwords.');
      }
      setIsSyncingApi(true);
      try {
        const res = await victoriaApi.resetUserPassword(userId, password);
        const fresh = await victoriaApi.fetchBootstrap();
        applyBootstrapState(fresh);
        pushToast({
          tone: 'success',
          title: 'Staff Password Reset',
          description: res.message,
        });
      } finally {
        setIsSyncingApi(false);
      }
    },
    [applyBootstrapState, pushToast, sessionMode]
  );

  const adminResetUserPin = useCallback(
    async (userId: string) => {
      if (sessionMode !== 'live') {
        throw new Error('Connect to the live PostgreSQL API as Admin to clear staff Quick PINs.');
      }
      setIsSyncingApi(true);
      try {
        const res = await victoriaApi.adminResetUserPin(userId);
        const fresh = await victoriaApi.fetchBootstrap();
        applyBootstrapState(fresh);
        pushToast({
          tone: 'success',
          title: 'Staff PIN Cleared',
          description: res.message,
        });
      } finally {
        setIsSyncingApi(false);
      }
    },
    [applyBootstrapState, pushToast, sessionMode]
  );

  useEffect(() => {
    setApiAuthHandlers({
      onLocked: () => {
        if (sessionMode !== 'live') return;
        setAuthSession((prev) =>
          prev
            ? {
                ...prev,
                isLocked: true,
                lockedAt: prev.lockedAt ?? new Date().toISOString(),
                lockedReason: prev.lockedReason ?? 'idle',
              }
            : {
                id: 'locked',
                isLocked: true,
                lockedAt: new Date().toISOString(),
                lockedReason: 'idle',
                lastActivityAt: new Date().toISOString(),
                expiresAt: new Date(Date.now() + 60_000).toISOString(),
              }
        );
        broadcastAuthEvent({ type: 'LOCKED', reason: 'idle' });
        void victoriaApi
          .fetchMe()
          .then((me) => {
            setAuthSession(me.session);
            setDeviceTrustMeta(me.trustMeta);
          })
          .catch(() => {});
      },
      onUnauthorized: () => {
        if (sessionMode !== 'live') return;
        clearAllClientData();
        setLoginModalOpen(false);
        broadcastAuthEvent({ type: 'LOGOUT' });
        pushToast({
          tone: 'warning',
          title: 'Session Ended',
          description: 'Your server session expired or was revoked. Please sign in again.',
        });
      },
    });
    return () => setApiAuthHandlers({});
  }, [clearAllClientData, pushToast, sessionMode]);

  useEffect(() => {
    return subscribeAuthEvents((event) => {
      switch (event.type) {
        case 'ACTIVITY':
          lastActivityMsRef.current = Math.max(lastActivityMsRef.current, event.ts);
          break;
        case 'LOCKED':
          if (sessionMode === 'live') {
            setAuthSession((prev) =>
              prev
                ? {
                    ...prev,
                    isLocked: true,
                    lockedAt: new Date().toISOString(),
                    lockedReason: event.reason,
                  }
                : prev
            );
          }
          break;
        case 'LOGIN':
        case 'UNLOCKED':
          void syncLiveSessionFromServer();
          break;
        case 'LOGOUT':
          clearAllClientData();
          setLoginModalOpen(false);
          break;
      }
    });
  }, [clearAllClientData, sessionMode, syncLiveSessionFromServer]);

  useEffect(() => {
    if (sessionMode !== 'live' || authSession?.isLocked) return;
    if (lastActivityMsRef.current === 0) {
      lastActivityMsRef.current = Date.now();
    }

    const recordActivity = () => {
      const now = Date.now();
      if (now - lastActivityMsRef.current >= IDLE_LOCK_TIMEOUT_MS) {
        void lockScreen('idle');
        return;
      }
      lastActivityMsRef.current = now;
      if (now - lastActivityBroadcastMsRef.current >= 2500) {
        lastActivityBroadcastMsRef.current = now;
        broadcastAuthEvent({ type: 'ACTIVITY' });
      }
    };

    const onVisibilityOrFocus = () => {
      if (document.visibilityState === 'hidden') return;
      if (Date.now() - lastActivityMsRef.current >= IDLE_LOCK_TIMEOUT_MS) {
        void lockScreen('idle');
        return;
      }
      recordActivity();
      void syncLiveSessionFromServer();
    };

    const passiveEvents: Array<keyof WindowEventMap> = [
      'pointerdown',
      'keydown',
      'mousemove',
      'scroll',
      'touchstart',
    ];
    for (const evt of passiveEvents) {
      window.addEventListener(evt, recordActivity, { passive: true });
    }
    window.addEventListener('focus', onVisibilityOrFocus);
    document.addEventListener('visibilitychange', onVisibilityOrFocus);

    const idleCheckTimer = window.setInterval(() => {
      if (Date.now() - lastActivityMsRef.current >= IDLE_LOCK_TIMEOUT_MS) {
        void lockScreen('idle');
      }
    }, 5000);

    const heartbeatTimer = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      if (Date.now() - lastActivityMsRef.current < 50_000) {
        void victoriaApi.sendActivityHeartbeat().catch(() => {
          // 423 / 401 handled cleanly by apiRequest handlers
        });
      }
    }, 45_000);

    return () => {
      for (const evt of passiveEvents) {
        window.removeEventListener(evt, recordActivity);
      }
      window.removeEventListener('focus', onVisibilityOrFocus);
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
      window.clearInterval(idleCheckTimer);
      window.clearInterval(heartbeatTimer);
    };
  }, [authSession?.isLocked, lockScreen, sessionMode, syncLiveSessionFromServer]);

  const refreshLiveData = useCallback(async () => {
    if (sessionMode !== 'live') return;
    try {
      const [fresh, freshPnl] = await Promise.all([
        victoriaApi.fetchBootstrap(),
        roleMeta.canViewCompanyProfit
          ? victoriaApi.fetchPnlSummary().catch(() => null)
          : Promise.resolve(null),
      ]);
      applyBootstrapState(fresh);
      if (freshPnl) setPnlSummary(freshPnl);
    } catch {
      // Ignore transient poll errors while waiting on asynchronous webhooks
    }
  }, [applyBootstrapState, roleMeta.canViewCompanyProfit, sessionMode]);

  const runLiveMutation = useCallback(
    async (fn: () => Promise<unknown>, successTitle: string): Promise<ActionResult> => {
      setIsSyncingApi(true);
      try {
        const result = await fn();
        const [fresh, freshPnl] = await Promise.all([
          victoriaApi.fetchBootstrap(),
          roleMeta.canViewCompanyProfit
            ? victoriaApi.fetchPnlSummary().catch(() => null)
            : Promise.resolve(null),
        ]);
        applyBootstrapState(fresh);
        if (freshPnl) setPnlSummary(freshPnl);
        const pendingApproval =
          Boolean(
            result &&
              typeof result === 'object' &&
              'approvalRequired' in result &&
              (result as { approvalRequired?: boolean }).approvalRequired
          ) ||
          Boolean(
            result &&
              typeof result === 'object' &&
              'creditOverrideRequired' in result &&
              (result as { creditOverrideRequired?: boolean }).creditOverrideRequired
          );
        const serverMsg =
          result &&
          typeof result === 'object' &&
          'message' in result &&
          typeof (result as { message?: unknown }).message === 'string'
            ? (result as { message: string }).message
            : undefined;
        pushToast({
          tone: pendingApproval ? 'warning' : 'success',
          title: pendingApproval ? 'Queued for Finance Approval' : successTitle,
          ...(serverMsg ? { description: serverMsg } : {}),
        });
        return { ok: true, message: serverMsg || successTitle };
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : 'Request failed.';
        pushToast({
          tone: 'danger',
          title: 'Server Rejected Action',
          description: errMsg,
        });
        return { ok: false, message: errMsg };
      } finally {
        setIsSyncingApi(false);
      }
    },
    [applyBootstrapState, pushToast, roleMeta.canViewCompanyProfit]
  );

  const sendMpesaStkPushDemo = useCallback(
    (input: SendStkPushInput): ActionResult => {
      if (role !== 'cashier' && role !== 'finance' && role !== 'admin') {
        return { ok: false, message: 'Only Cashier, Finance Manager, or Admin can send STK Push.' };
      }
      const customer = customers.find((c) => c.id === input.customerId);
      if (!customer) return { ok: false, message: 'Select a valid customer.' };
      const digits = input.phoneNumber.replace(/[\s\-()+]/g, '');
      const phone254 =
        digits.startsWith('0') && digits.length === 10 ? `254${digits.slice(1)}` : digits;
      if (!/^254[71]\d{8}$/.test(phone254)) {
        return {
          ok: false,
          message: 'Enter a valid Kenyan mobile number (e.g. 0712345678 or 254712345678).',
        };
      }
      if (input.amountKes <= 0) {
        return { ok: false, message: 'STK Push amount must exceed KSh 0.' };
      }

      const checkoutRequestId = `ws_CO_VB_${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
      const req: MpesaStkRequestItem = {
        id: makeId('stk'),
        checkoutRequestId,
        customerId: customer.id,
        orderId: input.orderId || undefined,
        phoneNumber: phone254,
        amountKes: input.amountKes,
        status: 'PENDING',
        createdAt: new Date().toISOString(),
      };
      setMpesaRequests((prev) => [req, ...prev]);

      appendAudit({
        module: 'payments',
        action: 'MPESA_STK_INITIATED',
        summary: `Queued M-Pesa STK Push to ${phone254} for ${customer.name} (${formatKes(
          input.amountKes
        )}).`,
        oldValue: 'Pending Prompt',
        newValue: checkoutRequestId,
      });

      pushToast({
        tone: 'info',
        title: `M-Pesa Prompt Sent to ${phone254}`,
        description: `Use "Simulate PIN Paid" below to confirm callback for ${formatKes(
          input.amountKes
        )}.`,
      });
      return { ok: true, message: checkoutRequestId };
    },
    [appendAudit, customers, pushToast, role]
  );

  const simulateMpesaCallbackDemo = useCallback(
    (checkoutRequestId: string, succeed: boolean): ActionResult => {
      const target = mpesaRequests.find((r) => r.checkoutRequestId === checkoutRequestId);
      if (!target || target.status !== 'PENDING') {
        return { ok: false, message: 'STK Push request already resolved.' };
      }
      if (!succeed) {
        setMpesaRequests((prev) =>
          prev.map((r) =>
            r.checkoutRequestId === checkoutRequestId
              ? { ...r, status: 'FAILED', resultDesc: 'Customer cancelled M-Pesa prompt (1032).' }
              : r
          )
        );
        appendAudit({
          module: 'payments',
          action: 'MPESA_STK_FAILED',
          summary: `Customer cancelled STK ${checkoutRequestId}.`,
          oldValue: 'PENDING',
          newValue: 'FAILED (1032)',
        });
        pushToast({
          tone: 'warning',
          title: 'M-Pesa STK Cancelled (1032)',
          description: 'Customer balance unchanged.',
        });
        return { ok: true, message: 'Cancelled' };
      }

      const mpesaRef = `SBX${Math.random().toString(36).slice(2, 9).toUpperCase()}`;
      setMpesaRequests((prev) =>
        prev.map((r) =>
          r.checkoutRequestId === checkoutRequestId
            ? {
                ...r,
                status: 'COMPLETED',
                mpesaReceiptNumber: mpesaRef,
                resultDesc: 'The service request is processed successfully.',
              }
            : r
        )
      );
      recordPayment({
        customerId: target.customerId,
        orderId: target.orderId,
        amountKes: target.amountKes,
        method: 'mpesa',
        referenceCode: mpesaRef,
        note: `Daraja STK Push (${target.phoneNumber})`,
      });
      return { ok: true, message: mpesaRef };
    },
    [appendAudit, mpesaRequests, pushToast, recordPayment]
  );

  const queryMpesaStkStatusDemo = useCallback(
    (stkId: string): ActionResult => {
      const target = mpesaRequests.find((r) => r.id === stkId || r.checkoutRequestId === stkId);
      if (!target) return { ok: false, message: 'STK request not found.' };
      if (target.status === 'PENDING') {
        pushToast({
          tone: 'info',
          title: 'STK Push Query Checked',
          description: `${target.checkoutRequestId} is still awaiting M-Pesa PIN or Simulator action.`,
        });
      } else {
        pushToast({
          tone: target.status === 'COMPLETED' ? 'success' : 'warning',
          title: `STK Status: ${target.status}`,
          description: target.mpesaReceiptNumber || target.resultDesc,
        });
      }
      return { ok: true, message: target.status };
    },
    [mpesaRequests, pushToast]
  );

  const matchMpesaC2bDemo = useCallback(
    (input: MatchMpesaC2bInput): ActionResult => {
      if (role !== 'cashier' && role !== 'finance' && role !== 'admin') {
        return { ok: false, message: 'Only Cashier, Finance, or Admin can match Paybill slips.' };
      }
      const slip = mpesaC2bInbox.find((c) => c.id === input.c2bId);
      if (!slip) return { ok: false, message: 'Paybill slip not found.' };
      if (slip.status !== 'UNMATCHED') {
        return { ok: false, message: 'Paybill slip has already been reconciled.' };
      }
      const payRes = recordPayment({
        customerId: input.customerId,
        orderId: input.orderId,
        amountKes: slip.transAmount,
        method: 'mpesa',
        referenceCode: slip.transId,
        note: input.note?.trim() || `Matched C2B Paybill Ref "${slip.billRefNumber}" (${slip.payerName})`,
      });
      if (!payRes.ok) return payRes;

      setMpesaC2bInbox((prev) =>
        prev.map((c) =>
          c.id === slip.id
            ? {
                ...c,
                status: 'MATCHED',
                matchedCustomerId: input.customerId,
                matchedOrderId: input.orderId,
                matchedByName: roleMeta.userName,
                matchedAt: new Date().toISOString(),
              }
            : c
        )
      );
      return { ok: true, message: slip.transId };
    },
    [mpesaC2bInbox, recordPayment, role, roleMeta.userName]
  );

  const simulateIncomingMpesaC2bDemo = useCallback(
    (input: SimulateMpesaC2bInput): ActionResult => {
      if (role !== 'cashier' && role !== 'finance' && role !== 'admin') {
        return { ok: false, message: 'Only Cashier, Finance, or Admin can simulate Paybill notifications.' };
      }
      const digits = input.msisdn.replace(/[\s\-()+]/g, '');
      const phone254 =
        digits.startsWith('0') && digits.length === 10 ? `254${digits.slice(1)}` : digits;
      if (!/^254[71]\d{8}$/.test(phone254)) {
        return { ok: false, message: 'Enter a valid Kenyan mobile number.' };
      }
      const transId = `SBK${Math.random().toString(36).slice(2, 9).toUpperCase()}`;
      setMpesaC2bInbox((prev) => [
        {
          id: makeId('c2b'),
          transId,
          transTime: new Date().toISOString().replace(/\D/g, '').slice(0, 14),
          transAmount: Number(input.amountKes.toFixed(2)),
          businessShortCode: '522533',
          billRefNumber: input.billRefNumber.trim(),
          msisdn: phone254,
          payerName: input.payerName.trim().toUpperCase(),
          status: 'UNMATCHED',
          createdAt: new Date().toISOString(),
        },
        ...prev,
      ]);
      pushToast({
        tone: 'info',
        title: `New Paybill Slip ${transId}`,
        description: `Ref "${input.billRefNumber.trim()}" · ${formatKes(input.amountKes)} queued for matching.`,
      });
      return { ok: true, message: transId };
    },
    [pushToast, role]
  );

  const recordOrderCatchWeightDemo = useCallback(
    (input: RecordCatchWeightInput): ActionResult => {
      if (!roleMeta.canEditStockAndOrders) {
        return { ok: false, message: 'Only Admin, Ops, or Procurement can record catch-weight packs.' };
      }
      const order = orders.find((o) => o.id === input.orderId);
      if (!order) return { ok: false, message: 'Order not found.' };
      if (order.status !== 'approved' && order.status !== 'packing') {
        return {
          ok: false,
          message: `Catch-weight weighing is only allowed before dispatch (current: ${order.status}).`,
        };
      }

      const workingBatches = stockBatches.map((b) => ({ ...b }));
      const nextItems = order.items.map((item) => ({ ...item }));

      for (const weighed of input.lines) {
        if (weighed.actualWeightKg <= 0) {
          return { ok: false, message: 'Actual weighed kg must exceed 0 kg.' };
        }
        const item = nextItems.find(
          (i) => (weighed.orderItemId && i.id === weighed.orderItemId) || i.productId === weighed.productId
        );
        if (!item) continue;
        const prod = products.find((p) => p.id === item.productId);
        if (!prod) continue;

        const oldReservedWeight = item.weightKg;
        const orderedBaseline = item.orderedWeightKg ?? oldReservedWeight;
        const deltaKg = Number((weighed.actualWeightKg - oldReservedWeight).toFixed(3));

        if (deltaKg > 0.001) {
          const freeAvail = workingBatches
            .filter((b) => b.productId === item.productId && b.remainingKg - b.reservedKg > 0)
            .reduce((s, b) => s + (b.remainingKg - b.reservedKg), 0);
          if (deltaKg > freeAvail + 0.001) {
            return {
              ok: false,
              message: `Insufficient stock for ${prod.name}: need +${formatKg(deltaKg)}, only ${formatKg(freeAvail)} free.`,
            };
          }
          let need = deltaKg;
          const matches = workingBatches
            .filter((b) => b.productId === item.productId && b.remainingKg - b.reservedKg > 0)
            .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
          for (const b of matches) {
            if (need <= 0) break;
            const take = Math.min(b.remainingKg - b.reservedKg, need);
            b.reservedKg = Number((b.reservedKg + take).toFixed(3));
            need = Number((need - take).toFixed(3));
          }
        } else if (deltaKg < -0.001) {
          let rel = Math.abs(deltaKg);
          const matches = workingBatches
            .filter((b) => b.productId === item.productId && b.reservedKg > 0)
            .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
          for (const b of matches) {
            if (rel <= 0) break;
            const drop = Math.min(b.reservedKg, rel);
            b.reservedKg = Number((b.reservedKg - drop).toFixed(3));
            rel = Number((rel - drop).toFixed(3));
          }
        }

        const safeUnitKg = Math.max(0.001, prod.unitWeightKg);
        const nextQty = Number((weighed.actualWeightKg / safeUnitKg).toFixed(3));
        const nextLineTotal = Math.round(nextQty * item.unitPriceKes);
        const nextVat = item.taxCategory === 'VAT_16' ? Math.round(nextLineTotal * 0.16) : 0;

        item.orderedWeightKg = orderedBaseline;
        item.actualWeightKg = Number(weighed.actualWeightKg.toFixed(3));
        item.weightKg = Number(weighed.actualWeightKg.toFixed(3));
        item.quantityUnits = nextQty;
        item.lineTotalKes = nextLineTotal;
        item.vatKes = nextVat;
      }

      const oldWeightKg = order.items.reduce((s, i) => s + i.weightKg, 0);
      const nextSubtotal = nextItems.reduce((s, i) => s + i.lineTotalKes, 0);
      const nextVat = nextItems.reduce((s, i) => s + i.vatKes, 0);
      const nextTotal = nextSubtotal + nextVat;
      const nextWeightKg = nextItems.reduce((s, i) => s + i.weightKg, 0);

      setStockBatches(workingBatches);
      setOrders((prev) =>
        prev.map((o) =>
          o.id === order.id
            ? {
                ...o,
                status: 'packing',
                items: nextItems,
                subtotalKes: nextSubtotal,
                vatKes: nextVat,
                totalKes: nextTotal,
                catchWeightRecordedAt: new Date().toISOString(),
                catchWeightByName: roleMeta.userName,
                ...(input.notes?.trim() ? { notes: input.notes.trim() } : {}),
              }
            : o
        )
      );

      appendAudit({
        module: 'orders',
        action: 'ORDER_CATCH_WEIGHT_RECONCILED',
        summary: `Weighed ${order.orderNumber} in packhouse: ${formatKg(oldWeightKg)} -> ${formatKg(nextWeightKg)} (${formatKes(nextTotal)}).`,
        oldValue: `${formatKg(oldWeightKg)} · ${formatKes(order.totalKes)}`,
        newValue: `${formatKg(nextWeightKg)} · ${formatKes(nextTotal)}`,
      });
      pushToast({
        tone: 'success',
        title: `Catch-Weight Saved (${order.orderNumber})`,
        description: `Weighed ${formatKg(nextWeightKg)} · Invoice total updated to ${formatKes(nextTotal)}.`,
      });
      return { ok: true, message: order.orderNumber };
    },
    [appendAudit, orders, products, pushToast, roleMeta.canEditStockAndOrders, roleMeta.userName, stockBatches]
  );

  const saveCustomerOrderGuideDemo = useCallback(
    (input: SaveOrderGuideInput): ActionResult => {
      if (!roleMeta.canEditStockAndOrders && !roleMeta.canEditFinance) {
        return { ok: false, message: 'Cashier role cannot edit standing customer order guides.' };
      }
      const customer = customers.find((c) => c.id === input.customerId);
      if (!customer) return { ok: false, message: 'Customer not found.' };

      const validItems = input.items.filter(
        (it) => it.productId && it.defaultQuantityUnits > 0 && it.parLevelKg > 0
      );
      const deduped = new Map<string, CustomerOrderGuideItem>();
      for (const it of validItems) {
        deduped.set(it.productId, {
          id: makeId('og'),
          customerId: customer.id,
          productId: it.productId,
          defaultQuantityUnits: it.defaultQuantityUnits,
          parLevelKg: it.parLevelKg,
          notes: it.notes?.trim() || undefined,
        });
      }

      setOrderGuideItems((prev) => [
        ...prev.filter((g) => g.customerId !== customer.id),
        ...deduped.values(),
      ]);

      appendAudit({
        module: 'customers',
        action: 'ORDER_GUIDE_UPDATED',
        summary: `Updated standing order guide (${deduped.size} cuts) for ${customer.name}.`,
        oldValue: 'Standing Guide',
        newValue: `${deduped.size} PAR items`,
      });
      pushToast({
        tone: 'success',
        title: `Order Guide Saved (${customer.code})`,
        description: `${deduped.size} standing cut(s) configured for fast reordering.`,
      });
      return { ok: true, message: customer.code };
    },
    [appendAudit, customers, pushToast, roleMeta.canEditFinance, roleMeta.canEditStockAndOrders]
  );

  const value = useMemo<VictoriaStoreContextValue>(
    () => {
      const liveWrap = <TArgs extends unknown[]>(
        localFn: (...args: TArgs) => ActionResult,
        liveRunner: (...args: TArgs) => Promise<unknown>,
        successTitle: string
      ) => {
        return async (...args: TArgs): Promise<ActionResult> => {
          if (sessionMode === 'live') {
            return runLiveMutation(() => liveRunner(...args), successTitle);
          }
          return localFn(...args);
        };
      };

      const effectiveRoleMeta =
        sessionMode === 'live' && liveUser
          ? {
              ...roleMeta,
              userName: liveUser.name,
              branchName: liveUser.branch.name,
            }
          : roleMeta;

      return {
        sessionMode,
        isDemoModeAllowed: IS_DEMO_MODE_ALLOWED,
        isAuthChecking,
        liveUser,
        authSession,
        isSessionLocked: sessionMode === 'live' && Boolean(authSession?.isLocked),
        deviceTrustMeta,
        isLoginModalOpen,
        setLoginModalOpen,
        isSyncingApi,
        loginToLiveServer,
        logoutToDemo,
        lockScreen,
        unlockScreen,
        changeOwnPassword,
        updateOwnPin,
        resetUserPassword,
        adminResetUserPin,
        refreshLiveData,
        role,
        roleMeta: effectiveRoleMeta,
        setRole,
        isSwitchingRole,
        activeModule,
        setActiveModule,
        theme,
        toggleTheme,
        branches,
        coldRooms,
        products,
        stockBatches,
        customers,
        orders,
        processingRuns,
        suppliers,
        purchaseOrders,
        grns,
        wastageAdjustments,
        deliveries,
        payments,
        mpesaRequests,
        mpesaC2bInbox,
        expenses,
        pnlSummary,
        staffUsers,
        approvals,
        auditLog,
        orderGuideItems,
        coldRoomReadings,
        toasts,
        activeDocument,
        openDocument,
        closeDocument,
        dismissToast,
        pushToast,
        getAvailableStockKg,
        getTotalStockKg,
        getProduct,
        getCustomer,
        getBranch,
        getColdRoom,
        getSupplier,
        getOrder,
        createOrder: liveWrap(
          createOrder,
          (input) =>
            victoriaApi.createOrder({
              customerId: input.customerId,
              branchId: input.branchId,
              deliveryDate: input.deliveryDate,
              paymentMode: mapPaymentModeToApi(input.paymentMode),
              notes: input.notes,
              lines: input.lines,
            }),
          'Order Saved to PostgreSQL'
        ),
        advanceOrderStatus: liveWrap(
          advanceOrderStatus,
          (orderId, status) =>
            victoriaApi.advanceOrderStatus(orderId, status),
          'Order Status Updated'
        ),
        recordWastage: liveWrap(
          recordWastage,
          (input) => victoriaApi.recordWastage(input),
          'Wastage Adjustment Logged'
        ),
        recordProcessingRun: liveWrap(
          recordProcessingRun,
          (input) => victoriaApi.recordProcessingRun(input),
          'Processing Run Completed'
        ),
        createPurchaseOrder: liveWrap(
          createPurchaseOrder,
          (input) => victoriaApi.createPurchaseOrder(input),
          'Purchase Order Saved'
        ),
        recordGoodsReceived: liveWrap(
          recordGoodsReceived,
          (input) => victoriaApi.recordGrn(input),
          'GRN Logged & Stocked'
        ),
        assignDispatch: liveWrap(
          assignDispatch,
          (input) => victoriaApi.assignDispatch(input),
          'Truck Dispatch Assigned'
        ),
        updateDeliveryStatus: liveWrap(
          updateDeliveryStatus,
          (dispatchId, status, receiverName) =>
            victoriaApi.updateDeliveryStatus(dispatchId, status, receiverName),
          'Delivery Status Updated'
        ),
        recordPayment: liveWrap(
          recordPayment,
          (input) =>
            victoriaApi.recordPayment({
              ...input,
              method: input.method.toUpperCase(),
            }),
          'Payment Receipt Issued'
        ),
        createQuickSale: liveWrap(
          createQuickSale,
          (input) =>
            victoriaApi.createQuickSale({
              ...input,
              method: input.method.toUpperCase(),
            }),
          'Quick Sale Completed'
        ),
        updateCustomerCreditLimit: liveWrap(
          updateCustomerCreditLimit,
          (customerId, newLimit, clearOverdue) =>
            victoriaApi.updateCustomerCreditLimit(customerId, newLimit, clearOverdue),
          'Credit Limit Updated'
        ),
        addCustomer: liveWrap(
          addCustomer,
          (input) =>
            victoriaApi.addCustomer({
              name: input.name,
              tier: mapTierToApi(input.tier),
              city: input.city,
              route: input.route,
              branchId: input.branchId,
              phone: input.phone,
              kraPin: input.kraPin,
              creditLimitKes: input.creditLimit,
            }),
          'Customer Onboarded'
        ),
        addProduct: liveWrap(
          addProduct,
          (input) =>
            victoriaApi.createProduct({
              sku: input.sku.trim().toUpperCase(),
              name: input.name.trim(),
              category: input.category.toUpperCase(),
              isRawInput: input.isRawInput,
              unit: input.unit.toUpperCase(),
              unitWeightKg: input.unitWeightKg,
              standardCostPerKg: input.standardCostPerKg,
              reorderLevelKg: input.reorderLevelKg,
              taxCategory: input.taxCategory,
              etimsItemCode: input.etimsItemCode.trim().toUpperCase(),
              tierPrices: mapTierPricesToApi(input.tierPrices),
            }),
          'Catalog Cut Saved to PostgreSQL'
        ),
        updateProductPrices: liveWrap(
          updateProductPrices,
          (input) =>
            victoriaApi.updateProductPrices(input.productId, {
              ...(input.standardCostPerKg !== undefined
                ? { standardCostPerKg: input.standardCostPerKg }
                : {}),
              ...(input.reorderLevelKg !== undefined
                ? { reorderLevelKg: input.reorderLevelKg }
                : {}),
              ...(input.tierPrices ? { tierPrices: mapTierPricesToApi(input.tierPrices) } : {}),
            }),
          'Tier Pricing Updated'
        ),
        addSupplier: liveWrap(
          addSupplier,
          (input) =>
            victoriaApi.addSupplier({
              name: input.name.trim(),
              region: input.region.trim(),
              specialty: input.specialty.trim(),
              phone: input.phone.trim(),
              ...(input.kraPin?.trim() ? { kraPin: input.kraPin.trim().toUpperCase() } : {}),
            }),
          'Supplier Saved to PostgreSQL'
        ),
        paySupplierBalance: liveWrap(
          paySupplierBalance,
          (input) =>
            victoriaApi.paySupplierBalance(input.supplierId, {
              amountKes: input.amountKes,
              method: input.method.toUpperCase(),
              referenceCode: input.referenceCode.trim().toUpperCase(),
              ...(input.note?.trim() ? { note: input.note.trim() } : {}),
            }),
          'Supplier Payable Settled'
        ),
        updateColdRoomTelemetry: liveWrap(
          updateColdRoomTelemetry,
          (input) =>
            victoriaApi.updateColdRoomTelemetry(input.coldRoomId, {
              currentTempC: input.currentTempC,
              ...(input.targetTempC !== undefined ? { targetTempC: input.targetTempC } : {}),
              ...(input.humidityPct !== undefined ? { humidityPct: input.humidityPct } : {}),
            }),
          'Cold Room Telemetry Saved'
        ),
        reconcileStockBatch: liveWrap(
          reconcileStockBatch,
          (input) =>
            victoriaApi.reconcileStockBatch(input.batchId, {
              ...(input.coldRoomId ? { coldRoomId: input.coldRoomId } : {}),
              ...(input.countedRemainingKg !== undefined
                ? { countedRemainingKg: input.countedRemainingKg }
                : {}),
              reason: input.reason.trim(),
            }),
          'Stock Batch Reconciled'
        ),
        recordExpense: liveWrap(
          recordExpense,
          (input) => victoriaApi.recordExpense(input),
          'Expense Recorded'
        ),
        addStaffUser: liveWrap(
          addStaffUser,
          (input) =>
            victoriaApi.addStaffUser({
              name: input.name,
              email: input.email,
              phone: input.phone,
              password: input.password || 'Victoria#2026!',
              role: input.role.toUpperCase(),
              branchId: input.branchId,
            }),
          'Staff Account Created'
        ),
        toggleStaffActive: liveWrap(
          toggleStaffActive,
          (userId) => {
            const target = staffUsers.find((u) => u.id === userId);
            return victoriaApi.toggleStaffStatus(userId, !(target?.active ?? true));
          },
          'Staff Status Updated'
        ),
        resolveApproval: liveWrap(
          resolveApproval,
          (approvalId, decision) => victoriaApi.decideApproval(approvalId, decision),
          'Approval Decision Saved'
        ),
        sendMpesaStkPush: liveWrap(
          sendMpesaStkPushDemo,
          (input) => victoriaApi.initiateMpesaStk(input),
          'M-Pesa STK Push Sent to Phone'
        ),
        simulateMpesaCallback: liveWrap(
          simulateMpesaCallbackDemo,
          (checkoutRequestId, succeed) =>
            victoriaApi.simulateMpesaCallback(checkoutRequestId, succeed),
          'M-Pesa Callback Reconciled'
        ),
        recordOrderCatchWeight: liveWrap(
          recordOrderCatchWeightDemo,
          (input) =>
            victoriaApi.recordOrderCatchWeight(input.orderId, {
              lines: input.lines
                .filter((l): l is { orderItemId: string; productId: string; actualWeightKg: number } =>
                  Boolean(l.orderItemId)
                )
                .map((l) => ({ orderItemId: l.orderItemId, actualWeightKg: l.actualWeightKg })),
              notes: input.notes,
            }),
          'Catch-Weight Scale Reading Reconciled'
        ),
        queryMpesaStkStatus: liveWrap(
          queryMpesaStkStatusDemo,
          (stkId) => victoriaApi.queryMpesaStkStatus(stkId),
          'M-Pesa STK Status Refreshed'
        ),
        matchMpesaC2bTransaction: liveWrap(
          matchMpesaC2bDemo,
          (input) =>
            victoriaApi.matchMpesaC2b(input.c2bId, {
              customerId: input.customerId,
              orderId: input.orderId,
              note: input.note,
            }),
          'Paybill Payment Matched & Receipt Issued'
        ),
        simulateIncomingMpesaC2b: liveWrap(
          simulateIncomingMpesaC2bDemo,
          (input) => victoriaApi.simulateMpesaC2b(input),
          'C2B Paybill Notification Received'
        ),
        saveCustomerOrderGuide: liveWrap(
          saveCustomerOrderGuideDemo,
          (input) => victoriaApi.saveCustomerOrderGuide(input.customerId, input.items),
          'Customer Order Guide & PAR Levels Saved'
        ),
        acknowledgeColdRoomReading: liveWrap(
          acknowledgeColdRoomReadingDemo,
          (input) => victoriaApi.acknowledgeColdRoomReading(input.readingId, input.triageNote),
          'HACCP Cold-Chain Excursion Acknowledged'
        ),
        resetDemoData,
      };
    },
    [
      acknowledgeColdRoomReadingDemo,
      activeDocument,
      activeModule,
      addCustomer,
      addProduct,
      addStaffUser,
      addSupplier,
      advanceOrderStatus,
      approvals,
      assignDispatch,
      auditLog,
      branches,
      changeOwnPassword,
      closeDocument,
      coldRoomReadings,
      coldRooms,
      createOrder,
      createPurchaseOrder,
      createQuickSale,
      customers,
      deliveries,
      dismissToast,
      expenses,
      getAvailableStockKg,
      getBranch,
      getColdRoom,
      getCustomer,
      getOrder,
      getProduct,
      getSupplier,
      getTotalStockKg,
      grns,
      adminResetUserPin,
      authSession,
      deviceTrustMeta,
      isAuthChecking,
      isLoginModalOpen,
      isSwitchingRole,
      isSyncingApi,
      liveUser,
      lockScreen,
      loginToLiveServer,
      logoutToDemo,
      matchMpesaC2bDemo,
      mpesaC2bInbox,
      mpesaRequests,
      openDocument,
      orderGuideItems,
      orders,
      paySupplierBalance,
      payments,
      pnlSummary,
      processingRuns,
      products,
      purchaseOrders,
      pushToast,
      queryMpesaStkStatusDemo,
      recordExpense,
      recordGoodsReceived,
      recordOrderCatchWeightDemo,
      recordPayment,
      recordProcessingRun,
      recordWastage,
      reconcileStockBatch,
      refreshLiveData,
      resetDemoData,
      resetUserPassword,
      resolveApproval,
      role,
      roleMeta,
      runLiveMutation,
      saveCustomerOrderGuideDemo,
      sendMpesaStkPushDemo,
      sessionMode,
      setActiveModule,
      setRole,
      simulateIncomingMpesaC2bDemo,
      simulateMpesaCallbackDemo,
      staffUsers,
      stockBatches,
      suppliers,
      theme,
      toasts,
      toggleStaffActive,
      toggleTheme,
      unlockScreen,
      updateColdRoomTelemetry,
      updateCustomerCreditLimit,
      updateDeliveryStatus,
      updateOwnPin,
      updateProductPrices,
      wastageAdjustments,
    ]
  );

  void mapOrderStatusToApi;
  void mapDeliveryStatusToApi;

  return (
    <VictoriaStoreContext.Provider value={value}>{children}</VictoriaStoreContext.Provider>
  );
}

