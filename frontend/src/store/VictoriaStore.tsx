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
    mapApiCustomer,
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
    type MfaChallengeResponse,
} from '../api/victoriaApi';
import { broadcastAuthEvent, subscribeAuthEvents } from '../lib/authChannel';
import { getNairobiDateKey } from '../utils/formatters';
import {
    getNotificationSoundMuted,
    playNotificationTone,
    registerAudioUnlockListeners,
    setNotificationSoundMuted,
} from '../lib/notificationSound';
import {
    getBrowserAlertsEnabled,
    getBrowserNotificationPermission,
    requestBrowserNotificationPermission,
    setBrowserAlertsEnabled,
    showNativeBrowserNotification,
    type BrowserAlertPermissionState,
} from '../lib/browserNotifications';
import {
    computeAvailableCashForLpo,
    isLpoPrintable,
    LPO_ACTIVE_CASH_COMMITTED_STATUSES,
    LPO_PLAIN_LABELS,
    resolveInvoiceStatus,
    resolveLpoStatus,
    resolveRequisitionStatus,
} from '../lib/purchasingWorkflow';
import {
    type AcknowledgeReadingInput,
    type AddRequisitionItemsInput,
    type IncomingNotificationEvent,
    VictoriaStoreContext,
    type ActionResult,
    type AddCustomerInput,
    type AddOrderItemsInput,
    type AddProductInput,
    type AddStaffUserInput,
    type AddSupplierInput,
    type AssignDispatchInput,
    type CreateButcheryDailySaleInput,
    type CreateCashTxInput,
    type CreateClientDebtInput,
    type CreateMoneyRequestInput,
    type CreateOrderInput,
    type CreatePOInput,
    type CreatePaymentVoucherInput,
    type CreateProductionRequestInput,
    type CreateRequisitionInput,
    type DecideGrnProcurementInput,
    type DecideProductionRequestInput,
    type DispatchStoreToButcheryInput,
    type DispatchStoreToOrderInput,
    type IssueToProductionInput,
    type MatchMpesaC2bInput,
    type PayPaymentVoucherInput,
    type PaySupplierInvoiceInput,
    type PaySupplierInput,
    type PersonalUseMovementInput,
    type QuickSaleInput,
    type ReceiveGrnBalanceInput,
    type RecordSupplierPaymentInput,
    type ReceiveStoreMovementOptions,
    type ReconcileBatchInput,
    type RecordCatchWeightInput,
    type RecordExpenseInput,
    type RecordGRNInput,
    type RecordPaymentInput,
    type RecordProcessingInput,
    type RecordSupplierReturnInput,
    type RecordWastageInput,
    type ReleaseButcheryToOrderInput,
    type ResolveGrnMismatchInput,
    type ResubmitProductionRequestInput,
    type SaveOrderGuideInput,
    type SendFromButcheryInput,
    type SendFromProductionInput,
    type SendStkPushInput,
    type SettleClientDebtInput,
    type SetCustomerSpecialPriceInput,
    type SimulateMpesaC2bInput,
    type SubmitPOInput,
    type SubmitRequisitionPatchInput,
    type SubmitShiftHandoverInput,
    type UpdateColdRoomInput,
    type UpdateCustomerProfileInput,
    type UpdateGrnDetailsInput,
    type UpdateProductItemInput,
    type UpdateProductPricesInput,
    type UploadSupplierInvoiceInput,
    type VictoriaStoreContextValue,
} from './storeContext';
import {
    INITIAL_APPROVALS,
    INITIAL_AUDIT_LOG,
    INITIAL_BRANCHES,
    INITIAL_BUTCHERY_DAILY_SALES,
    INITIAL_CASH_ACCOUNTS,
    INITIAL_CASH_TRANSACTIONS,
    INITIAL_CLIENT_DEBTS,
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
    INITIAL_ROLE_NOTIFICATIONS,
    INITIAL_STOCK_BATCHES,
    INITIAL_STOCK_REQUISITIONS,
    INITIAL_STORE_MOVEMENTS,
    INITIAL_SUPPLIERS,
    INITIAL_SUPPLIER_INVOICES,
    INITIAL_USERS,
    INITIAL_WASTAGE_ADJUSTMENTS,
    ROLE_DEFINITIONS,
} from '../data/seedData';
import type {
    AccountCashSummary,
    ApprovalRequest,
    AuditEntry,
    Branch,
    ButcheryDailySale,
    CashAccount,
    CashFlowStatementReport,
    CashTransaction,
    ClientDebt,
    ColdRoom,
    ColdRoomReading,
    CreditNoteItem,
    Customer,
    CustomerOrderGuideItem,
    CustomerSpecialPrice,
    CustomerStatementReport,
    CustomerTier,
    DeliveryDispatch,
    DeliveryStatus,
    ExpenseRecord,
    GoodsReceivedNote,
    GuidedFocusTarget,
    ModuleId,
    MoneyRequestItem,
    MpesaC2bTransactionItem,
    MpesaStkRequestItem,
    NotificationCategory,
    NotificationSeverity,
    Order,
    OrderItem,
    OrderStatus,
    PaymentRecord,
    PaymentVoucher,
    PnlSummaryReport,
    PrintableDocument,
    ProcessingOutputLine,
    ProcessingRun,
    Product,
    ProductCategory,
    ProductionStockRequest,
    PurchaseOrder,
    PurchaseOrderItem,
    PurchaseStatementReport,
    RoleId,
    RoleNotification,
    SalesInvoice,
    ShiftHandover,
    StaffUser,
    StockBatch,
    StockRequisition,
    StoreMovement,
    Supplier,
    SupplierInvoice,
    SupplierPayment,
    SupplierReturn,
    SupplierStatementReport,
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
    goat: '/images/goat-lamb.jpg',
    lamb: '/images/goat-lamb.jpg',
    mutton: '/images/goat-lamb.jpg',
    fish: '/images/value-added.jpg',
    chicken: '/images/value-added.jpg',
    capon: '/images/value-added.jpg',
    pork: '/images/beef-primal.jpg',
    goat_lamb: '/images/goat-lamb.jpg',
    value_added: '/images/value-added.jpg',
    soup: '/images/value-added.jpg',
    other: '/images/beef-primal.jpg',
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

const ADMIN_SEEN_NOTIF_STORAGE_PREFIX = 'vb_admin_seen_notifs:';
const NOTIFICATION_POLL_VISIBLE_MS = 6_000;
const NOTIFICATION_POLL_HIDDEN_MS = 20_000;

const SEVERITY_PRIORITY: Record<NotificationSeverity, number> = {
    CRITICAL: 5,
    WARNING: 4,
    ACTION_REQUIRED: 3,
    SUCCESS: 2,
    INFO: 1,
};

function readAdminSeenNotifIds(userKey: string): Set<string> {
    if (typeof window === 'undefined') return new Set();
    try {
        const raw = window.localStorage.getItem(`${ADMIN_SEEN_NOTIF_STORAGE_PREFIX}${userKey}`);
        if (!raw) return new Set();
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
            return new Set(parsed.filter((item): item is string => typeof item === 'string'));
        }
    } catch {
        // Ignore storage access errors
    }
    return new Set();
}

function writeAdminSeenNotifIds(userKey: string, ids: Set<string>): void {
    if (typeof window === 'undefined') return;
    try {
        const capped = Array.from(ids).slice(-250);
        window.localStorage.setItem(
            `${ADMIN_SEEN_NOTIF_STORAGE_PREFIX}${userKey}`,
            JSON.stringify(capped)
        );
    } catch {
        // Ignore storage quota errors
    }
}

function applyAdminSeenOverlay(
    list: RoleNotification[],
    currentRole: RoleId,
    userKey: string
): RoleNotification[] {
    if (currentRole !== 'admin') return list;
    const seen = readAdminSeenNotifIds(userKey);
    if (seen.size === 0) return list;
    return list.map((n) =>
        n.targetRole !== 'admin' && !n.isRead && seen.has(n.id) ? { ...n, isRead: true } : n
    );
}

export function VictoriaStoreProvider({ children }: { children: ReactNode }) {
    const [sessionMode, setSessionMode] = useState<'demo' | 'live'>('demo');
    const [isAuthChecking, setIsAuthChecking] = useState(true);
    const [liveUser, setLiveUser] = useState<LiveAuthUser | null>(null);
    const [authSession, setAuthSession] = useState<AuthSessionInfo | null>(null);
    const [deviceTrustMeta, setDeviceTrustMeta] = useState<DeviceTrustMeta | null>(null);
    const [isLoginModalOpen, setLoginModalOpen] = useState(false);
    const [isSyncingApi, setIsSyncingApi] = useState(false);
    const [pendingMfaChallenge, setPendingMfaChallenge] = useState<MfaChallengeResponse | null>(null);
    const [freshRecoveryCodes, setFreshRecoveryCodes] = useState<string[] | null>(null);
    const clearFreshRecoveryCodes = useCallback(() => setFreshRecoveryCodes(null), []);
    const cancelMfaChallenge = useCallback(() => setPendingMfaChallenge(null), []);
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
    const [inactiveCustomers, setInactiveCustomers] = useState<Customer[]>([]);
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
    const [supplierReturns, setSupplierReturns] = useState<SupplierReturn[]>([]);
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
    const [stockRequisitions, setStockRequisitions] = useState<StockRequisition[]>(
        IS_DEMO_MODE_ALLOWED ? INITIAL_STOCK_REQUISITIONS : []
    );
    const [productionRequests, setProductionRequests] = useState<ProductionStockRequest[]>([]);
    const [storeMovements, setStoreMovements] = useState<StoreMovement[]>(
        IS_DEMO_MODE_ALLOWED ? INITIAL_STORE_MOVEMENTS : []
    );
    const [notifications, setNotifications] = useState<RoleNotification[]>(
        IS_DEMO_MODE_ALLOWED ? INITIAL_ROLE_NOTIFICATIONS : []
    );
    const [incomingNotificationQueue, setIncomingNotificationQueue] = useState<
        IncomingNotificationEvent[]
    >([]);
    const latestIncomingNotification =
        incomingNotificationQueue.length > 0 ? incomingNotificationQueue[0] : null;
    const [soundMutedByUser, setSoundMutedByUser] = useState<Record<string, boolean>>({});
    const [browserAlertsByUser, setBrowserAlertsByUser] = useState<Record<string, boolean>>({});
    const [browserAlertPermission, setBrowserAlertPermission] =
        useState<BrowserAlertPermissionState>(() => getBrowserNotificationPermission());
    const seenNotifIdsRef = useRef<Set<string>>(new Set());
    const hasSeededNotifsRef = useRef(false);
    const notifUserKeyRef = useRef<string>('');
    const [cashAccounts, setCashAccounts] = useState<CashAccount[]>(
        IS_DEMO_MODE_ALLOWED ? INITIAL_CASH_ACCOUNTS : []
    );
    const [cashSummaryServer, setCashSummaryServer] = useState<AccountCashSummary | null>(null);
    const [supplierInvoices, setSupplierInvoices] = useState<SupplierInvoice[]>(
        IS_DEMO_MODE_ALLOWED ? INITIAL_SUPPLIER_INVOICES : []
    );
    const [supplierPayments, setSupplierPayments] = useState<SupplierPayment[]>([]);
    const [paymentVouchers, setPaymentVouchers] = useState<PaymentVoucher[]>([]);
    const [cashTransactions, setCashTransactions] = useState<CashTransaction[]>(
        IS_DEMO_MODE_ALLOWED ? INITIAL_CASH_TRANSACTIONS : []
    );
    const [clientDebts, setClientDebts] = useState<ClientDebt[]>(
        IS_DEMO_MODE_ALLOWED ? INITIAL_CLIENT_DEBTS : []
    );
    const [butcheryDailySales, setButcheryDailySales] = useState<ButcheryDailySale[]>(
        IS_DEMO_MODE_ALLOWED ? INITIAL_BUTCHERY_DAILY_SALES : []
    );
    const [customerSpecialPrices, setCustomerSpecialPrices] = useState<CustomerSpecialPrice[]>([]);
    const [invoices, setInvoices] = useState<SalesInvoice[]>([]);
    const [creditNotes, setCreditNotes] = useState<CreditNoteItem[]>([]);
    const [moneyRequests, setMoneyRequests] = useState<MoneyRequestItem[]>([]);
    const [pendingDirectorApprovalCount, setPendingDirectorApprovalCount] = useState<number>(0);
    const [todayHandover, setTodayHandover] = useState<ShiftHandover | null>(null);
    const [teamHandoversToday, setTeamHandoversToday] = useState<ShiftHandover[]>([]);
    const [guidedFocus, setGuidedFocus] = useState<GuidedFocusTarget | null>(null);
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
    const activeUserKey = liveUser?.id ?? `demo:${role}`;
    const notificationSoundMuted =
        soundMutedByUser[activeUserKey] ?? getNotificationSoundMuted(activeUserKey);
    const browserAlertsEnabled =
        browserAlertPermission === 'granted' &&
        (browserAlertsByUser[activeUserKey] ?? getBrowserAlertsEnabled(activeUserKey));

    const activeRoleRef = useRef<RoleId>(role);
    const activeUserKeyRef = useRef<string>(activeUserKey);
    const soundMutedRef = useRef<boolean>(notificationSoundMuted);
    const browserAlertsEnabledRef = useRef<boolean>(browserAlertsEnabled);

    useEffect(() => {
        activeRoleRef.current = role;
        activeUserKeyRef.current = activeUserKey;
    }, [activeUserKey, role]);

    useEffect(() => {
        soundMutedRef.current = notificationSoundMuted;
    }, [notificationSoundMuted]);

    useEffect(() => {
        browserAlertsEnabledRef.current = browserAlertsEnabled;
    }, [browserAlertsEnabled]);

    useEffect(() => registerAudioUnlockListeners(), []);

    const dismissIncomingNotification = useCallback((notificationId?: string) => {
        setIncomingNotificationQueue((prev) =>
            notificationId ? prev.filter((item) => item.notification.id !== notificationId) : prev.slice(1)
        );
    }, []);

    const toggleNotificationSound = useCallback(() => {
        const nextMuted = !notificationSoundMuted;
        setNotificationSoundMuted(activeUserKey, nextMuted);
        setSoundMutedByUser((prev) => ({ ...prev, [activeUserKey]: nextMuted }));
        if (!nextMuted) {
            playNotificationTone('ACTION_REQUIRED', true);
        }
    }, [activeUserKey, notificationSoundMuted]);

    const toggleBrowserAlerts = useCallback(async () => {
        const perm = getBrowserNotificationPermission();
        setBrowserAlertPermission(perm);
        if (perm === 'unsupported') {
            pushToast({
                tone: 'warning',
                title: 'Desktop/Phone Alerts Not Supported',
                description: 'This browser does not support native OS notifications. In-app bell & sound remain active.',
            });
            return;
        }
        if (perm === 'denied') {
            pushToast({
                tone: 'warning',
                title: 'Browser Notifications Blocked',
                description: 'Allow notifications for this site in your browser lock/site settings to enable OS alerts.',
            });
            return;
        }
        if (perm === 'default') {
            const result = await requestBrowserNotificationPermission(activeUserKey);
            setBrowserAlertPermission(result);
            if (result === 'granted') {
                setBrowserAlertsByUser((prev) => ({ ...prev, [activeUserKey]: true }));
                pushToast({
                    tone: 'success',
                    title: 'Desktop & Phone Alerts Enabled',
                    description: 'You will now get instant alerts even when working in another browser tab.',
                });
            }
            return;
        }
        const nextEnabled = !browserAlertsEnabled;
        setBrowserAlertsEnabled(activeUserKey, nextEnabled);
        setBrowserAlertsByUser((prev) => ({ ...prev, [activeUserKey]: nextEnabled }));
        pushToast({
            tone: 'info',
            title: nextEnabled ? 'Desktop & Phone Alerts On' : 'Desktop & Phone Alerts Paused',
            description: nextEnabled
                ? 'Urgent and off-tab alerts will pop up on your screen.'
                : 'Only in-app bell alerts will appear.',
        });
    }, [activeUserKey, browserAlertsEnabled, pushToast]);

    const applyBootstrapState = useCallback(
        (
            data: ApiBootstrapState,
            context?: { role?: RoleId; userKey?: string; seedNotifications?: boolean }
        ) => {
            const effectiveRole = context?.role ?? activeRoleRef.current;
            const effectiveUserKey = context?.userKey ?? activeUserKeyRef.current;
            const mergedNotifications = applyAdminSeenOverlay(
                data.notifications ?? [],
                effectiveRole,
                effectiveUserKey
            );

            if (
                context?.seedNotifications ||
                !hasSeededNotifsRef.current ||
                notifUserKeyRef.current !== effectiveUserKey
            ) {
                seenNotifIdsRef.current = new Set(mergedNotifications.map((n) => n.id));
                hasSeededNotifsRef.current = true;
                notifUserKeyRef.current = effectiveUserKey;
            } else {
                for (const n of mergedNotifications) {
                    seenNotifIdsRef.current.add(n.id);
                }
            }

            setBranches(data.branches);
            setColdRooms(data.coldRooms);
            setProducts(data.products);
            setStockBatches(data.stockBatches);
            setCustomers(data.customers);
            setInactiveCustomers(data.inactiveCustomers ?? []);
            setOrders(data.orders);
            setProcessingRuns(data.processingRuns);
            setSuppliers(data.suppliers);
            setPurchaseOrders(data.purchaseOrders);
            setGrns(data.grns);
            setSupplierReturns(data.supplierReturns ?? []);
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
            setStockRequisitions(data.stockRequisitions ?? []);
            setProductionRequests(data.productionRequests ?? []);
            setStoreMovements(data.storeMovements ?? []);
            setNotifications(mergedNotifications);
            setCashAccounts(data.cashAccounts ?? []);
            setCashSummaryServer(data.cashSummary ?? null);
            setSupplierInvoices(data.supplierInvoices ?? []);
            setSupplierPayments(data.supplierPayments ?? []);
            setPaymentVouchers(data.paymentVouchers ?? []);
            setCashTransactions(data.cashTransactions ?? []);
            setClientDebts(data.clientDebts ?? []);
            setButcheryDailySales(data.butcheryDailySales ?? []);
            setCustomerSpecialPrices(data.customerSpecialPrices ?? []);
            setInvoices(data.invoices ?? []);
            setCreditNotes(data.creditNotes ?? []);
            setMoneyRequests(data.moneyRequests ?? []);
            setPendingDirectorApprovalCount(data.pendingDirectorApprovalCount ?? 0);
            setTodayHandover(data.todayHandover ?? null);
            setTeamHandoversToday(data.teamHandoversToday ?? []);
        },
        []
    );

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
                nextMeta.allowedModules.includes(current)
                    ? current
                    : (nextMeta.allowedModules[0] ?? 'dashboard')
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

    const openGuidedTask = useCallback(
        (mod: ModuleId, section?: string, referenceId?: string) => {
            if (!roleMeta.allowedModules.includes(mod)) {
                pushToast({
                    tone: 'warning',
                    title: 'This screen is not for your role',
                    description: 'Please open a task from your own work list.',
                });
                return;
            }
            setActiveModuleState(mod);
            if (section) {
                setGuidedFocus({ section, referenceId, nonce: Date.now() });
            }
        },
        [pushToast, roleMeta]
    );

    const clearGuidedFocus = useCallback(() => {
        setGuidedFocus(null);
    }, []);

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
    const getEffectiveProductPrice = useCallback(
        (customerId: string, productId: string): number | null => {
            const special = customerSpecialPrices.find(
                (sp) => sp.customerId === customerId && sp.productId === productId && sp.active
            );
            if (special && special.unitPriceKes > 0) return special.unitPriceKes;
            const cust = customers.find((c) => c.id === customerId);
            const prod = products.find((p) => p.id === productId);
            if (!cust || !prod) return null;
            const tierVal = prod.tierPrices[cust.tier];
            return tierVal && tierVal > 0 ? tierVal : null;
        },
        [customerSpecialPrices, customers, products]
    );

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
                return { ok: false, message: 'Finance & Accounts role has read-only access to order creation.' };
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
                const unitPrice =
                    typeof line.unitPriceKes === 'number' && line.unitPriceKes > 0
                        ? Number(line.unitPriceKes.toFixed(2))
                        : product.tierPrices[customer.tier];
                if (!(unitPrice > 0)) {
                    return {
                        ok: false,
                        message: `${product.name} has no selling price set. Enter a price per kg above 0.`,
                    };
                }
                const lineTotal = Number((line.quantityUnits * unitPrice).toFixed(2));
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
                    message: 'Blocked: Finance & Accounts must approve credit override before releasing.',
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
            if (!roleMeta.canEditStockAndOrders && !roleMeta.canManageProduction) {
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
            const targetRoomId = input.targetColdRoomId ?? batch.coldRoomId;
            const outputStage: 'STORE' | 'PRODUCTION' =
                role === 'production' || input.keepInProduction ? 'PRODUCTION' : 'STORE';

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
                    coldRoomId: targetRoomId,
                    initialKg: line.outputWeightKg,
                    remainingKg: line.outputWeightKg,
                    reservedKg: 0,
                    unitCostPerKg: line.allocatedCostPerKg,
                    receivedDate: getNairobiDateKey(),
                    expiryDate: batch.expiryDate,
                    sourceType: 'processing',
                    locationStage: outputStage,
                    qualityGrade: batch.qualityGrade,
                }));
                return [...newBatches, ...updated];
            });

            const newRun: ProcessingRun = {
                id: makeId('prc'),
                runCode,
                createdAt: new Date().toISOString(),
                operator: roleMeta.userName,
                coldRoomId: targetRoomId,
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
        [appendAudit, processingRuns.length, products, pushToast, role, roleMeta, stockBatches]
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

            const targetReqIds =
                input.requisitionIds && input.requisitionIds.length > 0
                    ? Array.from(new Set(input.requisitionIds))
                    : input.requisitionId
                      ? [input.requisitionId]
                      : [];
            const linkedReqs: StockRequisition[] = [];
            for (const rid of targetReqIds) {
                const req = stockRequisitions.find((r) => r.id === rid);
                if (!req) {
                    return { ok: false, message: 'Referenced store requisition not found.' };
                }
                if (req.status !== 'approved' && resolveRequisitionStatus(req) !== 'APPROVED_FOR_LPO') {
                    return {
                        ok: false,
                        message: `Requisition ${req.reqNumber} must be approved before converting to an LPO.`,
                    };
                }
                linkedReqs.push(req);
            }
            const linkedReq = linkedReqs[0];

            if (!input.saveAsDraft && cashAccounts.length > 0) {
                const totalCashKes = cashAccounts.reduce((s, a) => s + a.balanceKes, 0);
                const committedPendingKes = purchaseOrders
                    .filter((po) => po.status !== 'rejected' && po.docStatus !== 'rejected')
                    .reduce((sum, po) => {
                        const settled = supplierInvoices
                            .filter(
                                (inv) =>
                                    inv.poId === po.id && (inv.status === 'completed' || Boolean(inv.paidAt))
                            )
                            .reduce((s, inv) => s + inv.amountKes, 0);
                        return sum + Math.max(0, po.totalKes - settled);
                    }, 0);
                const availableForLpoKes = totalCashKes - committedPendingKes;
                if (totalKes > availableForLpoKes) {
                    return {
                        ok: false,
                        message: `LPO value (${formatKes(totalKes)}) exceeds available uncommitted cash (${formatKes(availableForLpoKes)}).`,
                    };
                }
            }

            const poNumber = `VB-PO-2026-${String(195 + purchaseOrders.length).padStart(4, '0')}`;
            const poId = makeId('po');
            const now = new Date().toISOString();
            const saveAsDraft = Boolean(input.saveAsDraft);

            const newPo: PurchaseOrder = {
                id: poId,
                poNumber,
                supplierId: supplier.id,
                destinationBranchId: input.destinationBranchId,
                createdAt: now,
                expectedDate: input.expectedDate,
                createdBy: roleMeta.userName,
                status: 'pending_finance_approval',
                docStatus: saveAsDraft ? 'draft' : 'pending',
                workflowStatus: saveAsDraft ? 'DRAFT' : 'PENDING_FINANCE_APPROVAL',
                requisitionId: linkedReq?.id ?? input.requisitionId ?? null,
                requisitionIds: targetReqIds,
                submittedAt: saveAsDraft ? null : now,
                items: validItems,
                totalKes,
                notes: input.notes,
            };

            setPurchaseOrders((prev) => [newPo, ...prev]);

            if (linkedReqs.length > 0) {
                const linkedIdSet = new Set(linkedReqs.map((r) => r.id));
                setStockRequisitions((prev) =>
                    prev.map((r) =>
                        linkedIdSet.has(r.id)
                            ? { ...r, status: 'completed', workflowStatus: 'LPO_CREATED', updatedAt: now }
                            : r
                    )
                );
            }

            if (!saveAsDraft) {
                setNotifications((prev) => [
                    {
                        id: makeId('ntf'),
                        targetRole: 'finance',
                        title: `New LPO ${poNumber} Pending Funds Check`,
                        message: `${roleMeta.userName} submitted ${poNumber} for ${supplier.name} (${formatKes(totalKes)}).`,
                        module: 'purchases',
                        referenceType: 'purchase_order',
                        referenceId: poId,
                        isRead: false,
                        createdAt: now,
                    },
                    ...prev,
                ]);
                appendAudit({
                    module: 'purchases',
                    action: 'PO_APPROVAL_REQUESTED',
                    summary: `Submitted ${poNumber} (${formatKes(totalKes)}) with ${supplier.name} to Finance & Accounts.`,
                    oldValue: linkedReq ? `Requisition ${linkedReq.reqNumber}` : 'Draft',
                    newValue: 'Pending Finance Approval',
                });
                pushToast({
                    tone: 'warning',
                    title: `${poNumber} Sent to Finance`,
                    description: `Step 4: Finance must check funds (${formatKes(totalKes)}), then Manager and Director approve.`,
                });
            } else {
                appendAudit({
                    module: 'purchases',
                    action: 'PO_DRAFT_SAVED',
                    summary: `Saved draft ${poNumber} (${formatKes(totalKes)}) for ${supplier.name}.`,
                    oldValue: 'New',
                    newValue: 'Draft',
                });
                pushToast({
                    tone: 'info',
                    title: `${poNumber} Saved as Draft`,
                    description: `Review quantities and submit to Finance & Accounts when ready.`,
                });
            }

            return { ok: true, message: `${poNumber} saved.` };
        },
        [
            appendAudit,
            cashAccounts,
            purchaseOrders,
            pushToast,
            roleMeta,
            stockRequisitions,
            supplierInvoices,
            suppliers,
        ]
    );

    const recordGoodsReceived = useCallback(
        (input: RecordGRNInput): ActionResult => {
            if (!(roleMeta.canReceiveSupplierStock ?? roleMeta.canEditStockAndOrders)) {
                return { ok: false, message: 'Only Store Officer, Manager, or CEO can receive supplier deliveries.' };
            }
            const po = purchaseOrders.find((p) => p.id === input.poId);
            if (!po) return { ok: false, message: 'Purchase Order not found.' };
            const wf = resolveLpoStatus(po);
            if (wf !== 'SENT_TO_SUPPLIER' && wf !== 'PARTIALLY_RECEIVED' && po.status !== 'approved' && po.status !== 'partially_received') {
                return { ok: false, message: 'Only Awaiting Delivery Purchase Orders can be received.' };
            }
            const requestedLines =
                input.items && input.items.length > 0
                    ? input.items
                    : [
                        {
                            poItemId:
                                (input.poItemId ? po.items.find((i) => i.id === input.poItemId)?.id : undefined) ??
                                po.items.find((i) => (i.receivedKg ?? 0) < i.orderedKg)?.id ??
                                po.items[0]?.id ??
                                '',
                            receivedWeightKg: Number(input.receivedWeightKg ?? 0),
                            acceptedKg: input.acceptedKg,
                            rejectedKg: input.rejectedKg,
                        },
                    ];

            const resolvedLines: Array<{
                targetItem: PurchaseOrderItem;
                receivedKg: number;
                acceptedKg: number;
                rejectedKg: number;
                lineValueKes: number;
                batchCode: string;
            }> = [];

            for (let idx = 0; idx < requestedLines.length; idx++) {
                const rawLine = requestedLines[idx];
                const targetItem =
                    (rawLine.poItemId ? po.items.find((i) => i.id === rawLine.poItemId) : undefined) ??
                    po.items.find((i) => (i.receivedKg ?? 0) < i.orderedKg) ??
                    po.items[0];
                if (!targetItem) {
                    return { ok: false, message: 'No matching LPO item line found.' };
                }
                const recKg = Number((rawLine.receivedWeightKg ?? 0).toFixed(3));
                const accKg = Number((rawLine.acceptedKg ?? recKg).toFixed(3));
                const rejKg = Number((rawLine.rejectedKg ?? Math.max(0, recKg - accKg)).toFixed(3));
                if (accKg <= 0) continue;
                resolvedLines.push({
                    targetItem,
                    receivedKg: recKg,
                    acceptedKg: accKg,
                    rejectedKg: rejKg,
                    lineValueKes: Math.round(accKg * targetItem.unitCostPerKg),
                    batchCode: `NKR-GRN-${String(12 + grns.length).padStart(2, '0')}${requestedLines.length > 1 ? `-${idx + 1}` : ''}`,
                });
            }

            if (resolvedLines.length === 0) {
                return {
                    ok: false,
                    message: 'Accepted quantity must be above 0 kg before posting to stock.',
                };
            }

            const totalOrderedSnapshotKg = Number(
                resolvedLines.reduce((s, l) => s + l.targetItem.orderedKg, 0).toFixed(3)
            );
            const totalReceivedKg = Number(
                resolvedLines.reduce((s, l) => s + l.receivedKg, 0).toFixed(3)
            );
            const acceptedKg = Number(
                resolvedLines.reduce((s, l) => s + l.acceptedKg, 0).toFixed(3)
            );
            const rejectedKg = Number(
                resolvedLines.reduce((s, l) => s + l.rejectedKg, 0).toFixed(3)
            );
            const totalValueKes = resolvedLines.reduce((s, l) => s + l.lineValueKes, 0);
            const mainItem = resolvedLines[0].targetItem;
            const batchCode = resolvedLines[0].batchCode;
            const grnNumber = `VB-GRN-2026-${String(813 + grns.length).padStart(4, '0')}`;
            const supplier = suppliers.find((s) => s.id === po.supplierId);
            const addedByItemId = new Map<string, number>();
            for (const l of resolvedLines) {
                if (l.targetItem.id) {
                    addedByItemId.set(
                        l.targetItem.id,
                        (addedByItemId.get(l.targetItem.id) ?? 0) + l.acceptedKg
                    );
                }
            }
            const allLinesComplete = po.items.every((item) => {
                const added = item.id ? (addedByItemId.get(item.id) ?? 0) : 0;
                return (item.receivedKg ?? 0) + added >= item.orderedKg * 0.9;
            });
            const nextPoStatus: PurchaseOrder['status'] = allLinesComplete
                ? 'received'
                : 'partially_received';

            // Increase cold-room stock by acceptedKg ONCE ONLY per line item
            const grnId = makeId('grn');
            setStockBatches((prev) => [
                ...resolvedLines.map((l) => ({
                    id: makeId('bat'),
                    batchCode: l.batchCode,
                    productId: l.targetItem.productId,
                    branchId: po.destinationBranchId,
                    coldRoomId: input.coldRoomId,
                    initialKg: l.acceptedKg,
                    remainingKg: l.acceptedKg,
                    reservedKg: 0,
                    unitCostPerKg: l.targetItem.unitCostPerKg,
                    receivedDate: input.receivedDate || getNairobiDateKey(),
                    expiryDate: input.expiryDate,
                    sourceType: 'grn' as const,
                    locationStage: 'STORE' as const,
                    qualityGrade: input.qualityGrade,
                })),
                ...prev,
            ]);

            // Increase supplier payable balance by accepted value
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
                            workflowStatus: allLinesComplete ? 'GOODS_RECEIVED' : 'PARTIALLY_RECEIVED',
                            docStatus: allLinesComplete ? 'completed' : (p.docStatus ?? 'approved'),
                            items: p.items.map((item) => {
                                const added = item.id ? (addedByItemId.get(item.id) ?? 0) : 0;
                                return added > 0
                                    ? { ...item, receivedKg: Number(((item.receivedKg ?? 0) + added).toFixed(3)) }
                                    : item;
                            }),
                        }
                        : p
                )
            );

            const newGrn: GoodsReceivedNote = {
                id: grnId,
                grnNumber,
                poId: po.id,
                poItemId: mainItem.id,
                lines: resolvedLines.map((l, idx) => ({
                    id: makeId(`grnl_${idx}`),
                    grnId,
                    poItemId: l.targetItem.id ?? null,
                    productId: l.targetItem.productId,
                    orderedKg: l.targetItem.orderedKg,
                    receivedKg: l.receivedKg,
                    acceptedKg: l.acceptedKg,
                    rejectedKg: l.rejectedKg,
                    unitCostPerKg: l.targetItem.unitCostPerKg,
                    lineValueKes: l.lineValueKes,
                    batchCode: l.batchCode,
                })),
                supplierId: po.supplierId,
                coldRoomId: input.coldRoomId,
                receivedAt: new Date().toISOString(),
                receivedDate: input.receivedDate || getNairobiDateKey(),
                receivedBy: roleMeta.userName,
                qualityPassed: input.qualityPassed,
                qualityGrade: input.qualityGrade,
                tempAtIntakeC: input.tempAtIntakeC ?? 2,
                orderedKgSnapshot: totalOrderedSnapshotKg,
                totalWeightKg: totalReceivedKg,
                acceptedKg,
                rejectedKg,
                totalValueKes,
                batchCode,
                expiryDate: input.expiryDate,
                deliveryNoteNumber: input.deliveryNoteNumber,
                condition: input.condition,
                conditionNotes: input.conditionNotes ?? null,
                grnStatus: 'RECORDED',
                printCount: 0,
            };
            setGrns((prev) => [newGrn, ...prev]);

            setStoreMovements((prev) => [
                ...resolvedLines.map((l, idx) => ({
                    id: makeId(`mov_${idx}`),
                    movementCode: `VB-MOV-2026-${String(102 + prev.length + idx).padStart(4, '0')}`,
                    movementType: 'SUPPLIER_TO_STORE' as const,
                    status: 'completed' as const,
                    productId: l.targetItem.productId,
                    toColdRoomId: input.coldRoomId,
                    targetBranchId: po.destinationBranchId,
                    poId: po.id,
                    grnId: newGrn.id,
                    quantityKg: l.receivedKg,
                    unitCostPerKg: l.targetItem.unitCostPerKg,
                    notes: `Received against ${po.poNumber} from ${supplier?.name ?? 'Supplier'}`,
                    createdById: role,
                    createdByName: roleMeta.userName,
                    receivedByName: roleMeta.userName,
                    receivedAt: new Date().toISOString(),
                    createdAt: new Date().toISOString(),
                })),
                ...prev,
            ]);

            setNotifications((prev) => [
                {
                    id: makeId('ntf'),
                    targetRole: 'procurement',
                    title: `Supplier Delivery Received (${grnNumber})`,
                    message: `${roleMeta.userName} checked in ${formatKg(totalReceivedKg)} (${resolvedLines.length} item(s)) against ${po.poNumber}.`,
                    module: 'purchases',
                    referenceType: 'grn',
                    referenceId: newGrn.id,
                    isRead: false,
                    createdAt: new Date().toISOString(),
                },
                ...prev,
            ]);

            appendAudit({
                module: 'purchases',
                action: 'GRN_RECEIVED_STOCKED',
                summary: `${grnNumber} stocked ${formatKg(acceptedKg)} across ${resolvedLines.length} line(s) from ${supplier?.name ?? 'Supplier'
                    } and posted ${formatKes(totalValueKes)} payable.`,
                oldValue: `PO ${po.poNumber} Approved`,
                newValue: `Batch ${batchCode} stocked · Payable +${formatKes(totalValueKes)}`,
            });

            pushToast({
                tone: 'success',
                title: `${grnNumber} Logged & Stocked`,
                description: `Added ${formatKg(acceptedKg)} (${resolvedLines.length} cut(s)) & updated supplier payable.`,
            });

            return { ok: true, message: `${grnNumber} completed.` };
        },
        [appendAudit, grns.length, purchaseOrders, pushToast, role, roleMeta, suppliers]
    );

    const resolveApproval = useCallback(
        (
            approvalId: string,
            decision: 'approved' | 'rejected',
            rejectionReason?: string
        ): ActionResult => {
            const req = approvals.find((a) => a.id === approvalId);
            if (!req || req.status !== 'pending') {
                return { ok: false, message: 'Approval request already handled.' };
            }

            const canDecideLpo =
                req.type === 'po_over_250k' &&
                (Boolean(roleMeta.canApproveLpoAndPayment) ||
                    roleMeta.canApprovePOOver250k ||
                    role === 'admin' ||
                    role === 'ops');

            if (req.requiredRole === 'finance' && !canDecideLpo && !roleMeta.canApprovePOOver250k && role !== 'admin') {
                return {
                    ok: false,
                    message: 'Only Finance & Accounts (or CEO / Manager backup) can decide this request.',
                };
            }
            if (req.type === 'po_over_250k' && decision === 'rejected' && (!rejectionReason || rejectionReason.trim().length < 3)) {
                return {
                    ok: false,
                    message: 'Please provide a rejection reason (at least 3 characters) to return the LPO.',
                };
            }
            if (req.type === 'wastage_over_15kg' && !roleMeta.canApproveWastageOver15kg && role !== 'admin') {
                return {
                    ok: false,
                    message: 'Only Finance & Accounts or Admin can decide wastage > 15 kg.',
                };
            }
            if (req.type === 'stock_reconcile_gain' && !roleMeta.canEditFinance) {
                return {
                    ok: false,
                    message: 'Only Finance & Accounts or Admin can approve upward stock reconciliation gains.',
                };
            }
            if (req.requiredRole === 'ops' && !roleMeta.canEditStockAndOrders && role !== 'admin') {
                return {
                    ok: false,
                    message: 'Only Operations Manager or Admin can decide this item.',
                };
            }

            const now = new Date().toISOString();
            const backupTag = role === 'admin' || role === 'ops' ? ' [Backup Approver]' : '';
            const cleanReason = rejectionReason?.trim() || 'Returned by approver for revision';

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
                                docStatus: decision === 'approved' ? 'approved' : 'rejected',
                                approvedBy:
                                    decision === 'approved'
                                        ? `${roleMeta.userName}${backupTag}`
                                        : undefined,
                                reviewedByName: `${roleMeta.userName}${backupTag}`,
                                reviewedAt: now,
                                rejectionReason: decision === 'rejected' ? cleanReason : null,
                            }
                            : po
                    )
                );
                setNotifications((prev) => [
                    {
                        id: makeId('ntf'),
                        targetRole: 'procurement',
                        title:
                            decision === 'approved'
                                ? `${req.title} Approved`
                                : `${req.title} Rejected`,
                        message:
                            decision === 'approved'
                                ? `Approved by ${roleMeta.userName}${backupTag}. Ready to print & send to supplier.`
                                : `Returned by ${roleMeta.userName}${backupTag}: ${cleanReason}`,
                        module: 'purchases',
                        referenceType: 'purchase_order',
                        referenceId: req.referenceId,
                        isRead: false,
                        createdAt: now,
                    },
                    ...prev,
                ]);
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
                summary: `Updated ${dispatch.dispatchNumber} to ${status}${receiverName ? ` (Signed by ${receiverName})` : ''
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
                return { ok: false, message: 'Only Cashier, Finance & Accounts, or Admin can record payments.' };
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
                    message: 'Cashier & Ops roles cannot edit customer credit limits. Only Finance & Accounts or Admin can update credit limits.',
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
        (input: AddCustomerInput): ActionResult & { customer?: Customer } => {
            if (role === 'cashier') {
                return { ok: false, message: 'Cashier role cannot create new customer credit accounts.' };
            }
            if (!input.name.trim()) return { ok: false, message: 'Customer name is required.' };
            const code = `CLT-${String(101 + customers.length).padStart(3, '0')}`;
            const location = (input.location ?? input.city ?? '').trim();
            const created: Customer = {
                id: makeId('cust'),
                code,
                name: input.name.trim(),
                customerType: input.customerType?.trim() || 'Other',
                tier: input.tier ?? 'corporate_hotel',
                city: location,
                route: (input.route ?? input.deliveryAddress ?? location).trim(),
                contactPerson: input.contactPerson?.trim() || null,
                branchId: input.branchId || branches[0]?.id || '',
                phone: (input.phone ?? '').trim(),
                email: input.email?.trim().toLowerCase() || null,
                deliveryAddress: input.deliveryAddress?.trim() || null,
                kraPin: (input.kraPin ?? '').trim().toUpperCase(),
                paymentTermsDays: input.paymentTermsDays ?? null,
                creditLimit: roleMeta.canEditFinance ? (input.creditLimit ?? 0) : 0,
                currentBalance: 0,
                overdueDays: 0,
                active: true,
            };
            setCustomers((prev) => [created, ...prev]);

            appendAudit({
                module: 'customers',
                action: 'CUSTOMER_ONBOARDED',
                summary: `Added ${created.name} (${created.customerType || created.tier}).`,
                oldValue: 'New',
                newValue: `Limit ${formatKes(created.creditLimit)}`,
            });

            pushToast({
                tone: 'success',
                title: `Customer ${created.name} Added`,
                description: `Code ${code} saved.`,
            });
            return { ok: true, message: code, customer: created };
        },
        [appendAudit, branches, customers.length, pushToast, role, roleMeta.canEditFinance]
    );

    const addProduct = useCallback(
        (input: AddProductInput): ActionResult => {
            if (!roleMeta.canEditFinance) {
                return {
                    ok: false,
                    message: 'Only Owner / Admin or Finance & Accounts can create catalog cuts.',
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
                    message: 'Only Owner / Admin or Finance & Accounts can edit costs or tier pricing.',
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

    const toggleSupplierStatusDemo = useCallback(
        (supplierId: string, active: boolean, reason?: string): ActionResult => {
            if (role !== 'admin' && role !== 'ops') {
                return { ok: false, message: 'Only Director or Manager can activate or deactivate suppliers.' };
            }
            const target = suppliers.find((s) => s.id === supplierId);
            if (!target) return { ok: false, message: 'Supplier not found.' };
            setSuppliers((prev) =>
                prev.map((s) => (s.id === supplierId ? { ...s, active } : s))
            );
            appendAudit({
                module: 'purchases',
                action: active ? 'SUPPLIER_REACTIVATED' : 'SUPPLIER_DEACTIVATED',
                summary: `${roleMeta.userName} ${active ? 'reactivated' : 'deactivated'} ${target.name} (${target.code})${reason ? `: "${reason}"` : ''}.`,
                oldValue: target.active === false ? 'INACTIVE' : 'ACTIVE',
                newValue: active ? 'ACTIVE' : 'INACTIVE',
            });
            return {
                ok: true,
                message: active ? `${target.name} reactivated.` : `${target.name} deactivated.`,
            };
        },
        [appendAudit, role, roleMeta.userName, suppliers]
    );

    const removeSupplierDemo = useCallback(
        (supplierId: string, reason?: string): ActionResult => {
            if (role !== 'admin' && role !== 'ops') {
                return { ok: false, message: 'Only Director or Manager can remove suppliers.' };
            }
            const target = suppliers.find((s) => s.id === supplierId);
            if (!target) return { ok: false, message: 'Supplier not found.' };
            const hasHistory =
                purchaseOrders.some((p) => p.supplierId === supplierId) ||
                grns.some((g) => g.supplierId === supplierId) ||
                supplierInvoices.some((i) => i.supplierId === supplierId) ||
                Math.abs(target.payableBalanceKes) > 0.01;
            if (hasHistory) {
                setSuppliers((prev) =>
                    prev.map((s) => (s.id === supplierId ? { ...s, active: false } : s))
                );
                return {
                    ok: true,
                    message: `${target.name} has linked history so they were deactivated instead of deleted.`,
                };
            }
            setSuppliers((prev) => prev.filter((s) => s.id !== supplierId));
            appendAudit({
                module: 'purchases',
                action: 'SUPPLIER_REMOVED',
                summary: `${roleMeta.userName} removed supplier ${target.name} (${target.code})${reason ? `: "${reason}"` : ''}.`,
                oldValue: `${target.code} · ${target.name}`,
                newValue: 'REMOVED',
            });
            return { ok: true, message: `Removed supplier ${target.name}.` };
        },
        [appendAudit, grns, purchaseOrders, role, roleMeta.userName, supplierInvoices, suppliers]
    );

    const paySupplierBalance = useCallback(
        (input: PaySupplierInput): ActionResult => {
            if (!roleMeta.canEditFinance) {
                return {
                    ok: false,
                    message: 'Only Owner / Admin or Finance & Accounts can settle supplier payables.',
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
                return { ok: false, message: 'Only Finance & Accounts or Admin can log company expenses.' };
            }
            if (input.amountKes <= 0 || !input.description.trim()) {
                return { ok: false, message: 'Enter valid expense description and amount.' };
            }
            const code = `EXP-2026-${String(314 + expenses.length).padStart(3, '0')}`;
            const newExp: ExpenseRecord = {
                id: makeId('exp'),
                code,
                date: getNairobiDateKey(),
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
            const cleanUsername = input.username?.trim().toLowerCase() || '';
            if (cleanUsername && (cleanUsername.length < 3 || !/^[a-zA-Z0-9._-]+$/.test(cleanUsername))) {
                return {
                    ok: false,
                    message: 'Login Username: Use 3-50 letters, numbers, dots (.), dashes (-), or underscores (_).',
                };
            }
            const created: StaffUser = {
                id: makeId('usr'),
                name: input.name.trim(),
                username: cleanUsername || null,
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

    const updateStaffNameDemo = useCallback(
        (userId: string, nextName: string, nextUsername?: string | null): ActionResult => {
            if (role !== 'admin') {
                return { ok: false, message: 'Only Owner / Admin can rename user accounts.' };
            }
            const trimmed = nextName.trim();
            if (trimmed.length < 2) {
                return { ok: false, message: 'User name must be at least 2 characters.' };
            }
            let resolvedUsername: string | null | undefined = undefined;
            if (nextUsername !== undefined) {
                const rawUser = (nextUsername ?? '').trim().toLowerCase();
                if (!rawUser) {
                    resolvedUsername = null;
                } else {
                    if (rawUser.length < 3 || rawUser.length > 50 || !/^[a-z0-9._-]+$/.test(rawUser)) {
                        return {
                            ok: false,
                            message: 'Login Username: Use 3-50 letters, numbers, dots (.), dashes (-), or underscores (_).',
                        };
                    }
                    const conflict = staffUsers.find(
                        (u) => u.id !== userId && u.username?.toLowerCase() === rawUser
                    );
                    if (conflict) {
                        return {
                            ok: false,
                            message: `Login username "${rawUser}" is already used by ${conflict.name}.`,
                        };
                    }
                    resolvedUsername = rawUser;
                }
            }
            const target = staffUsers.find((u) => u.id === userId);
            if (!target) return { ok: false, message: 'User not found.' };
            setStaffUsers((prev) =>
                prev.map((u) =>
                    u.id === userId
                        ? {
                            ...u,
                            name: trimmed,
                            ...(resolvedUsername !== undefined ? { username: resolvedUsername } : {}),
                        }
                        : u
                )
            );
            appendAudit({
                module: 'users',
                action: 'USER_NAME_CHANGED',
                summary: `Updated user ${target.name}${resolvedUsername !== undefined ? ` (login: ${resolvedUsername ?? 'none'})` : ''}.`,
                oldValue: target.username ? `${target.name} (${target.username})` : target.name,
                newValue: resolvedUsername ? `${trimmed} (${resolvedUsername})` : trimmed,
            });
            pushToast({
                tone: 'success',
                title: 'User Profile Updated',
                description: resolvedUsername
                    ? `${trimmed} can sign in as ${resolvedUsername}.`
                    : `${target.name} updated to ${trimmed}.`,
            });
            return { ok: true, message: `Updated user profile for ${trimmed}.` };
        },
        [appendAudit, pushToast, role, staffUsers]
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
        setStockRequisitions(IS_DEMO_MODE_ALLOWED ? INITIAL_STOCK_REQUISITIONS : []);
        setProductionRequests([]);
        setStoreMovements(IS_DEMO_MODE_ALLOWED ? INITIAL_STORE_MOVEMENTS : []);
        setNotifications(IS_DEMO_MODE_ALLOWED ? INITIAL_ROLE_NOTIFICATIONS : []);
        setIncomingNotificationQueue([]);
        seenNotifIdsRef.current = new Set();
        hasSeededNotifsRef.current = false;
        notifUserKeyRef.current = '';
        setCashAccounts(IS_DEMO_MODE_ALLOWED ? INITIAL_CASH_ACCOUNTS : []);
        setCashSummaryServer(null);
        setSupplierInvoices(IS_DEMO_MODE_ALLOWED ? INITIAL_SUPPLIER_INVOICES : []);
        setSupplierPayments([]);
        setPaymentVouchers([]);
        setCashTransactions(IS_DEMO_MODE_ALLOWED ? INITIAL_CASH_TRANSACTIONS : []);
        setClientDebts(IS_DEMO_MODE_ALLOWED ? INITIAL_CLIENT_DEBTS : []);
        setButcheryDailySales(IS_DEMO_MODE_ALLOWED ? INITIAL_BUTCHERY_DAILY_SALES : []);
        setTodayHandover(null);
        setTeamHandoversToday([]);
        setGuidedFocus(null);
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
                applyBootstrapState(bootstrap, {
                    role: mappedRole,
                    userKey: res.user.id,
                    seedNotifications: true,
                });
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
                setSupplierReturns([]);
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
                setStockRequisitions([]);
                setProductionRequests([]);
                setStoreMovements([]);
                setNotifications([]);
                setCashAccounts([]);
                setCashSummaryServer(null);
                setSupplierInvoices([]);
                setSupplierPayments([]);
                setPaymentVouchers([]);
                setCashTransactions([]);
                setClientDebts([]);
                setButcheryDailySales([]);
                setTodayHandover(null);
                setTeamHandoversToday([]);
                setGuidedFocus(null);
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
                options?.resetModule || !allowed.includes(current)
                    ? (allowed[0] ?? 'dashboard')
                    : current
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
        setSupplierReturns([]);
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
        setStockRequisitions(INITIAL_STOCK_REQUISITIONS);
        setProductionRequests([]);
        setStoreMovements(INITIAL_STORE_MOVEMENTS);
        setNotifications(INITIAL_ROLE_NOTIFICATIONS);
        setCashAccounts(INITIAL_CASH_ACCOUNTS);
        setCashSummaryServer(null);
        setSupplierInvoices(INITIAL_SUPPLIER_INVOICES);
        setSupplierPayments([]);
        setPaymentVouchers([]);
        setCashTransactions(INITIAL_CASH_TRANSACTIONS);
        setClientDebts(INITIAL_CLIENT_DEBTS);
        setButcheryDailySales(INITIAL_BUTCHERY_DAILY_SALES);
        setActiveDocument(null);
        pushToast({
            tone: 'info',
            title: 'Demo Data Reset',
            description: 'Restored Nakuru HQ baseline cold-room, order, dispatch, and financial records.',
        });
    }, [pushToast, sessionMode]);

    const loginToLiveServer = useCallback(
        async (identifier: string, password: string): Promise<{ mfaRequired: boolean }> => {
            setIsSyncingApi(true);
            try {
                const res = await victoriaApi.login(identifier.trim(), password);
                if ('mfaRequired' in res) {
                    setPendingMfaChallenge(res);
                    return { mfaRequired: true };
                }
                setPendingMfaChallenge(null);
                const mappedRole = await applyAuthSessionResponse(res, { resetModule: true });
                setLoginModalOpen(false);
                broadcastAuthEvent({ type: 'LOGIN', userId: res.user.id, userName: res.user.name });
                pushToast({
                    tone: 'success',
                    title: `Live Session Active: ${res.user.name}`,
                    description: `Connected to PostgreSQL backend as ${ROLE_DEFINITIONS[mappedRole].label}.`,
                });
                return { mfaRequired: false };
            } finally {
                setIsSyncingApi(false);
            }
        },
        [applyAuthSessionResponse, pushToast]
    );

    const submitMfaCode = useCallback(
        async (code: string) => {
            if (!pendingMfaChallenge) {
                throw new Error('Your sign-in step expired. Please enter your email and password again.');
            }
            setIsSyncingApi(true);
            try {
                const res =
                    pendingMfaChallenge.mfaMode === 'ENROLL'
                        ? await victoriaApi.completeMfaEnroll(pendingMfaChallenge.challengeToken, code)
                        : await victoriaApi.verifyMfaCode(pendingMfaChallenge.challengeToken, code);

                setPendingMfaChallenge(null);
                if (Array.isArray(res.recoveryCodes) && res.recoveryCodes.length > 0) {
                    setFreshRecoveryCodes(res.recoveryCodes);
                }
                const mappedRole = await applyAuthSessionResponse(res, { resetModule: true });
                setLoginModalOpen(false);
                broadcastAuthEvent({ type: 'LOGIN', userId: res.user.id, userName: res.user.name });
                pushToast({
                    tone: 'success',
                    title: `Signed In: ${res.user.name}`,
                    description: res.usedRecoveryCode
                        ? `Signed in with a backup code (${res.remainingRecoveryCodes ?? 0} backup codes left).`
                        : `2-step verification complete (${ROLE_DEFINITIONS[mappedRole].label}).`,
                });
            } finally {
                setIsSyncingApi(false);
            }
        },
        [applyAuthSessionResponse, pendingMfaChallenge, pushToast]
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
                const mappedRole = mapServerRole(res.user.role);
                if (!res.user.usingDefaultPassword) {
                    const [bootstrap, pnl] = await Promise.all([
                        victoriaApi.fetchBootstrap(),
                        ROLE_DEFINITIONS[mappedRole].canViewCompanyProfit
                            ? victoriaApi.fetchPnlSummary().catch(() => null)
                            : Promise.resolve(null),
                    ]);
                    applyBootstrapState(bootstrap, {
                        role: mappedRole,
                        userKey: res.user.id,
                        seedNotifications: true,
                    });
                    setPnlSummary(pnl);
                }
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
                const nextRole = res.user ? mapServerRole(res.user.role) : role;
                const [fresh, freshPnl] = await Promise.all([
                    victoriaApi.fetchBootstrap(),
                    ROLE_DEFINITIONS[nextRole].canViewCompanyProfit
                        ? victoriaApi.fetchPnlSummary().catch(() => null)
                        : Promise.resolve(null),
                ]);
                applyBootstrapState(fresh);
                if (freshPnl) setPnlSummary(freshPnl);
                setLiveUser((prev) =>
                    res.user
                        ? { ...res.user, usingDefaultPassword: false }
                        : prev
                            ? { ...prev, usingDefaultPassword: false }
                            : prev
                );
                pushToast({
                    tone: 'success',
                    title: 'Password Updated',
                    description: 'Your personal Victoria Butcheries Limited login password has been saved.',
                });
            } finally {
                setIsSyncingApi(false);
            }
        },
        [applyBootstrapState, pushToast, role, sessionMode]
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

    const adminResetUser2fa = useCallback(
        async (userId: string) => {
            if (sessionMode !== 'live') {
                throw new Error('Sign in as Admin to reset 2-step login.');
            }
            setIsSyncingApi(true);
            try {
                const res = await victoriaApi.adminResetUser2fa(userId);
                const fresh = await victoriaApi.fetchBootstrap();
                applyBootstrapState(fresh);
                pushToast({
                    tone: 'success',
                    title: '2-Step Login Reset',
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
                    .catch(() => { });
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

    // Live adaptive smart polling (6s visible / 20s hidden for off-tab OS alerts + immediate on focus)
    useEffect(() => {
        if (
            sessionMode !== 'live' ||
            !liveUser ||
            authSession?.isLocked ||
            liveUser.usingDefaultPassword
        ) {
            return;
        }

        let cancelled = false;
        let inFlight = false;
        let timeoutId: number | null = null;

        const scheduleNext = () => {
            if (cancelled) return;
            if (timeoutId !== null) window.clearTimeout(timeoutId);
            const isHidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
            const delay = isHidden ? NOTIFICATION_POLL_HIDDEN_MS : NOTIFICATION_POLL_VISIBLE_MS;
            timeoutId = window.setTimeout(() => {
                void pollFeed();
            }, delay);
        };

        const pollFeed = async () => {
            if (cancelled || inFlight) return;
            inFlight = true;
            try {
                const feed = await victoriaApi.fetchNotificationFeed({ limit: 80 });
                if (cancelled) return;

                const currentRole = activeRoleRef.current;
                const currentUserKey = activeUserKeyRef.current;
                const merged = feed.hasPerUserTracking
                    ? feed.notifications
                    : applyAdminSeenOverlay(feed.notifications, currentRole, currentUserKey);

                // Seed silently on first observation — NEVER play chime for existing alerts
                if (!hasSeededNotifsRef.current || notifUserKeyRef.current !== currentUserKey) {
                    seenNotifIdsRef.current = new Set(merged.map((n) => n.id));
                    hasSeededNotifsRef.current = true;
                    notifUserKeyRef.current = currentUserKey;
                    setNotifications(merged);
                    return;
                }

                const newlyArrived = merged.filter(
                    (n) => !seenNotifIdsRef.current.has(n.id) && !n.isRead
                );
                for (const n of merged) {
                    seenNotifIdsRef.current.add(n.id);
                }

                setNotifications(merged);

                if (newlyArrived.length > 0) {
                    const baseNonce = Date.now();
                    const incomingBatch: IncomingNotificationEvent[] = newlyArrived
                        .slice(0, 3)
                        .map((notification, idx) => ({
                            notification,
                            nonce: baseNonce + idx,
                        }));

                    setIncomingNotificationQueue((prev) => {
                        const existingIds = new Set(incomingBatch.map((i) => i.notification.id));
                        const kept = prev.filter((item) => !existingIds.has(item.notification.id));
                        return [...incomingBatch, ...kept].slice(0, 3);
                    });

                    // Pick the highest-priority severity sound from newly arrived batch
                    let topSeverity: NotificationSeverity = 'INFO';
                    for (const n of newlyArrived) {
                        const sev: NotificationSeverity = n.severity ?? 'ACTION_REQUIRED';
                        if (SEVERITY_PRIORITY[sev] > SEVERITY_PRIORITY[topSeverity]) {
                            topSeverity = sev;
                        }
                    }

                    if (!soundMutedRef.current) {
                        playNotificationTone(topSeverity, false);
                    }

                    // Mirror to Native Browser / Android OS notification when enabled
                    if (browserAlertsEnabledRef.current) {
                        for (const n of newlyArrived.slice(0, 2)) {
                            showNativeBrowserNotification(n, (clicked) => {
                                openGuidedTask(clicked.module, 'top', clicked.referenceId);
                            });
                        }
                    }

                    // Quietly refresh operational data so Daily Task Reminder & Waiting tabs update live
                    void refreshLiveData();
                }
            } catch {
                // Transient network issues ignored; 401/423 handled by apiAuthHandlers
            } finally {
                inFlight = false;
                scheduleNext();
            }
        };

        scheduleNext();

        const onResumeFocus = () => {
            if (document.visibilityState === 'visible') {
                void pollFeed();
            }
        };

        window.addEventListener('focus', onResumeFocus);
        document.addEventListener('visibilitychange', onResumeFocus);

        return () => {
            cancelled = true;
            if (timeoutId !== null) window.clearTimeout(timeoutId);
            window.removeEventListener('focus', onResumeFocus);
            document.removeEventListener('visibilitychange', onResumeFocus);
        };
    }, [authSession?.isLocked, liveUser, openGuidedTask, refreshLiveData, sessionMode]);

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
                const isValidation = errMsg.toLowerCase().includes('validation failed') || errMsg.toLowerCase().includes('fix ');
                pushToast({
                    tone: 'danger',
                    title: isValidation ? 'Please Check Highlighted Field' : 'Action Failed',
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
                return { ok: false, message: 'Only Cashier, Finance & Accounts, or Admin can send STK Push.' };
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

    const createRequisitionDemo = useCallback(
        (input: CreateRequisitionInput): ActionResult => {
            if (!roleMeta.canManageStore && !roleMeta.canEditStockAndOrders) {
                return { ok: false, message: 'Only Store Officer, Manager, or CEO can raise requisitions.' };
            }
            const validLines = input.items.filter((i) => i.productId && i.requestedKg > 0);
            if (validLines.length === 0) {
                return { ok: false, message: 'Add at least one item with requested weight > 0 kg.' };
            }
            const reqId = makeId('req');
            const reqNumber = `VB-REQ-2026-${String(102 + stockRequisitions.length).padStart(4, '0')}`;
            const now = new Date().toISOString();
            const newReq: StockRequisition = {
                id: reqId,
                reqNumber,
                status: input.submitNow ? 'pending' : 'draft',
                title: input.title.trim(),
                notes: input.notes?.trim() || undefined,
                targetBranchId: input.targetBranchId,
                requestedById: role,
                requestedByName: roleMeta.userName,
                submittedAt: input.submitNow ? now : undefined,
                createdAt: now,
                updatedAt: now,
                items: validLines.map((line) => {
                    const freeKg = stockBatches
                        .filter((b) => b.productId === line.productId && b.locationStage !== 'PRODUCTION')
                        .reduce((s, b) => s + Math.max(0, b.remainingKg - b.reservedKg), 0);
                    return {
                        id: makeId('reqi'),
                        requisitionId: reqId,
                        productId: line.productId,
                        requestedKg: line.requestedKg,
                        currentStockKg: Number(freeKg.toFixed(2)),
                        purpose: line.purpose?.trim() || undefined,
                    };
                }),
            };
            setStockRequisitions((prev) => [newReq, ...prev]);
            if (input.submitNow) {
                setNotifications((prev) => [
                    {
                        id: makeId('ntf'),
                        targetRole: 'procurement',
                        title: `New Store Requisition ${reqNumber}`,
                        message: `${roleMeta.userName} submitted ${reqNumber} (${newReq.title}) for ${validLines.length} item(s).`,
                        module: 'purchases',
                        referenceType: 'requisition',
                        referenceId: reqId,
                        isRead: false,
                        createdAt: now,
                    },
                    ...prev,
                ]);
            }
            appendAudit({
                module: 'stock',
                action: input.submitNow ? 'REQUISITION_SUBMITTED' : 'REQUISITION_DRAFTED',
                summary: `${reqNumber}: ${newReq.title} (${validLines.length} items).`,
                oldValue: 'New',
                newValue: input.submitNow ? 'PENDING Procurement' : 'DRAFT',
            });
            pushToast({
                tone: 'success',
                title: input.submitNow ? `${reqNumber} Sent to Procurement` : `${reqNumber} Saved as Draft`,
                description: newReq.title,
            });
            return { ok: true, message: reqNumber };
        },
        [appendAudit, pushToast, role, roleMeta, stockBatches, stockRequisitions.length]
    );

    const submitRequisitionDemo = useCallback(
        (requisitionId: string, patch?: SubmitRequisitionPatchInput): ActionResult => {
            if (!roleMeta.canManageStore && !roleMeta.canEditStockAndOrders) {
                return { ok: false, message: 'Only Store Officer, Manager, or CEO can send requests to buy.' };
            }
            const existing = stockRequisitions.find((r) => r.id === requisitionId);
            if (!existing) return { ok: false, message: 'Request to buy was not found.' };
            const now = new Date().toISOString();
            const nextTitle = patch?.title?.trim() || existing.title;
            const nextNotes = patch?.notes !== undefined ? patch.notes.trim() || undefined : existing.notes;
            const nextItems =
                patch?.items && patch.items.length > 0
                    ? patch.items.map((line) => {
                        const freeKg = stockBatches
                            .filter((b) => b.productId === line.productId && b.locationStage !== 'PRODUCTION')
                            .reduce((s, b) => s + Math.max(0, b.remainingKg - b.reservedKg), 0);
                        return {
                            id: makeId('reqi'),
                            requisitionId,
                            productId: line.productId,
                            requestedKg: line.requestedKg,
                            currentStockKg: Number(freeKg.toFixed(2)),
                            purpose: line.purpose?.trim() || undefined,
                        };
                    })
                    : existing.items;
            setStockRequisitions((prev) =>
                prev.map((r) =>
                    r.id === requisitionId
                        ? {
                            ...r,
                            title: nextTitle,
                            notes: nextNotes,
                            items: nextItems,
                            status: 'pending',
                            rejectionReason: undefined,
                            submittedAt: now,
                            updatedAt: now,
                        }
                        : r
                )
            );
            setNotifications((prev) => [
                {
                    id: makeId('ntf'),
                    targetRole: 'procurement',
                    title: `Request to buy ${existing.reqNumber} is waiting for you`,
                    message: `${roleMeta.userName} sent ${existing.reqNumber} (${nextTitle}) to Procurement.`,
                    module: 'purchases',
                    referenceType: 'requisition',
                    referenceId: existing.id,
                    isRead: false,
                    createdAt: now,
                },
                ...prev,
            ]);
            appendAudit({
                module: 'stock',
                action: 'REQUISITION_SUBMITTED',
                summary: `Submitted ${existing.reqNumber} to Procurement.`,
                oldValue: existing.status.toUpperCase(),
                newValue: 'PENDING',
            });
            pushToast({
                tone: 'success',
                title: `Sent to Procurement (${existing.reqNumber})`,
                description: 'Please wait. You will be told when it is approved.',
            });
            return { ok: true, message: existing.reqNumber };
        },
        [appendAudit, pushToast, roleMeta, stockBatches, stockRequisitions]
    );

    const addItemsToRequisitionDemo = useCallback(
        (input: AddRequisitionItemsInput): ActionResult => {
            if (!roleMeta.canManageStore && !roleMeta.canEditStockAndOrders) {
                return { ok: false, message: 'Only Store Officer, Manager, or CEO can add items to requisitions.' };
            }
            const existing = stockRequisitions.find((r) => r.id === input.requisitionId);
            if (!existing) return { ok: false, message: 'Open requisition sheet not found.' };
            const validLines = input.items.filter((i) => i.productId && i.requestedKg > 0);
            if (validLines.length === 0) {
                return { ok: false, message: 'Add at least one item with requested weight > 0 kg.' };
            }
            const now = new Date().toISOString();
            const mergedMap = new Map(existing.items.map((it) => [it.productId, { ...it }]));
            for (const line of validLines) {
                const cur = mergedMap.get(line.productId);
                if (cur) {
                    cur.requestedKg = Number((cur.requestedKg + line.requestedKg).toFixed(3));
                    if (line.purpose?.trim()) {
                        cur.purpose = cur.purpose ? `${cur.purpose}; ${line.purpose.trim()}` : line.purpose.trim();
                    }
                } else {
                    const freeKg = stockBatches
                        .filter((b) => b.productId === line.productId && b.locationStage !== 'PRODUCTION')
                        .reduce((s, b) => s + Math.max(0, b.remainingKg - b.reservedKg), 0);
                    mergedMap.set(line.productId, {
                        id: makeId('reqi'),
                        requisitionId: existing.id,
                        productId: line.productId,
                        requestedKg: line.requestedKg,
                        currentStockKg: Number(freeKg.toFixed(2)),
                        purpose: line.purpose?.trim() || undefined,
                    });
                }
            }
            setStockRequisitions((prev) =>
                prev.map((r) =>
                    r.id === existing.id
                        ? {
                            ...r,
                            title: input.title?.trim() || r.title,
                            notes: input.notes?.trim() || r.notes,
                            items: Array.from(mergedMap.values()),
                            updatedAt: now,
                        }
                        : r
                )
            );
            pushToast({
                tone: 'success',
                title: `Added ${validLines.length} item(s) to ${existing.reqNumber}`,
                description: `Combined onto 1 sheet (${mergedMap.size} cut(s) total).`,
            });
            return { ok: true, message: existing.reqNumber };
        },
        [pushToast, roleMeta, stockBatches, stockRequisitions]
    );

    const decideRequisitionDemo = useCallback(
        (
            requisitionId: string,
            decision: 'APPROVED' | 'REJECTED' | 'SENT_BACK',
            rejectionReason?: string,
            comment?: string
        ): ActionResult => {
            if (role !== 'procurement') {
                return { ok: false, message: 'No skipping steps: only Procurement can review Store requests (Step 2).' };
            }
            if (
                (decision === 'REJECTED' || decision === 'SENT_BACK') &&
                (!rejectionReason || rejectionReason.trim().length < 3)
            ) {
                return { ok: false, message: 'Write a clear reason so Store knows what to fix.' };
            }
            const existing = stockRequisitions.find((r) => r.id === requisitionId);
            if (!existing) return { ok: false, message: 'Request to buy was not found.' };
            if (resolveRequisitionStatus(existing) !== 'PENDING_PROCUREMENT') {
                return { ok: false, message: 'This Store request is not waiting for Procurement review.' };
            }
            const now = new Date().toISOString();
            const nextWf =
                decision === 'APPROVED'
                    ? 'APPROVED_FOR_LPO'
                    : decision === 'SENT_BACK'
                        ? 'SENT_BACK_TO_STORE'
                        : 'REJECTED';
            const nextStatus =
                decision === 'APPROVED' ? 'approved' : decision === 'SENT_BACK' ? 'draft' : 'rejected';
            setStockRequisitions((prev) =>
                prev.map((r) =>
                    r.id === requisitionId
                        ? {
                            ...r,
                            status: nextStatus,
                            workflowStatus: nextWf,
                            rejectionReason: decision === 'APPROVED' ? undefined : rejectionReason!.trim(),
                            reviewComment: comment?.trim() || (decision === 'APPROVED' ? undefined : rejectionReason!.trim()),
                            reviewedByName: roleMeta.userName,
                            reviewedAt: now,
                            updatedAt: now,
                        }
                        : r
                )
            );
            setNotifications((prev) => [
                {
                    id: makeId('ntf'),
                    targetRole: 'store',
                    title:
                        decision === 'APPROVED'
                            ? `Request ${existing.reqNumber} Approved`
                            : decision === 'SENT_BACK'
                                ? `Fix & Send Again: Request ${existing.reqNumber}`
                                : `Request ${existing.reqNumber} Rejected & Closed`,
                    message:
                        decision === 'APPROVED'
                            ? `${roleMeta.userName} approved ${existing.reqNumber}. Procurement will now make the LPO.`
                            : decision === 'SENT_BACK'
                                ? `${roleMeta.userName} sent back ${existing.reqNumber}: "${rejectionReason!.trim()}". Open Store & Stock to fix and send again.`
                                : `${roleMeta.userName} rejected ${existing.reqNumber}: "${rejectionReason!.trim()}". This request is closed.`,
                    module: 'stock',
                    referenceType: 'requisition',
                    referenceId: existing.id,
                    isRead: false,
                    createdAt: now,
                },
                ...prev,
            ]);
            appendAudit({
                module: 'purchases',
                action:
                    decision === 'APPROVED'
                        ? 'REQUISITION_APPROVED'
                        : decision === 'SENT_BACK'
                            ? 'REQUISITION_SENT_BACK'
                            : 'REQUISITION_REJECTED',
                summary: `${decision} ${existing.reqNumber}${rejectionReason ? ` (${rejectionReason.trim()})` : ''}.`,
                oldValue: 'PENDING_PROCUREMENT',
                newValue: nextWf,
            });
            pushToast({
                tone: decision === 'APPROVED' ? 'success' : 'warning',
                title:
                    decision === 'APPROVED'
                        ? `${existing.reqNumber} Approved`
                        : decision === 'SENT_BACK'
                            ? `${existing.reqNumber} Sent Back to Store`
                            : `${existing.reqNumber} Rejected & Closed`,
                description: decision === 'APPROVED' ? 'Ready for Step 3: make LPO.' : rejectionReason!.trim(),
            });
            return { ok: true, message: existing.reqNumber };
        },
        [appendAudit, pushToast, role, roleMeta, stockRequisitions]
    );

    const submitShiftHandoverDemo = useCallback(
        (input: SubmitShiftHandoverInput): ActionResult => {
            if (
                input.unfinishedItems.length > 0 &&
                (!input.unfinishedReason || input.unfinishedReason.trim().length < 5)
            ) {
                return {
                    ok: false,
                    message:
                        'Please write why some work is not finished today (at least 5 characters) so your Manager knows what to follow up.',
                };
            }
            const now = new Date().toISOString();
            const dateKey = new Intl.DateTimeFormat('en-CA', {
                timeZone: 'Africa/Nairobi',
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
            }).format(new Date());
            const created: ShiftHandover = {
                id: makeId('hnd'),
                actorId: liveUser?.id ?? role,
                actorName: roleMeta.userName,
                actorRole: role,
                dateKey,
                doneItems: input.doneItems,
                unfinishedItems: input.unfinishedItems,
                carryToTomorrow: input.carryToTomorrow,
                unfinishedReason: input.unfinishedReason?.trim() || null,
                notes: input.notes?.trim() || null,
                submittedAt: now,
            };
            setTodayHandover(created);
            setTeamHandoversToday((prev) => [created, ...prev.filter((h) => h.actorId !== created.actorId)]);
            const total = input.doneItems.length + input.unfinishedItems.length;
            setNotifications((prev) => [
                {
                    id: makeId('ntf'),
                    targetRole: 'ops',
                    title: `End of Day: ${roleMeta.userName} (${input.doneItems.length}/${total} done)`,
                    message:
                        input.unfinishedItems.length > 0
                            ? `Not finished: ${input.unfinishedItems.join(', ')}. Reason: ${created.unfinishedReason}`
                            : 'All tasks for today are done.',
                    module: 'dashboard',
                    referenceType: 'shift_handover',
                    referenceId: created.id,
                    isRead: false,
                    createdAt: now,
                },
                ...prev,
            ]);
            appendAudit({
                module: 'dashboard',
                action: 'SHIFT_HANDOVER',
                summary: `${roleMeta.userName} finished their day (${input.doneItems.length} of ${total} done).`,
                oldValue: `${input.doneItems.length}/${total} done`,
                newValue: JSON.stringify(created),
            });
            pushToast({
                tone: 'success',
                title: 'Your day is finished',
                description: 'Summary sent to your Manager. See you tomorrow!',
            });
            return { ok: true, message: 'Summary sent to Manager.' };
        },
        [appendAudit, liveUser?.id, pushToast, role, roleMeta.userName]
    );

    const issueToProductionDemo = useCallback(
        (input: IssueToProductionInput): ActionResult => {
            if (!roleMeta.canManageStore) {
                return { ok: false, message: 'Only Store Officer, Manager, or CEO can issue stock to Production.' };
            }
            const batch = stockBatches.find((b) => b.id === input.batchId);
            if (!batch || batch.locationStage === 'PRODUCTION') {
                return { ok: false, message: 'Select a Store cold-room batch.' };
            }
            const freeKg = batch.remainingKg - batch.reservedKg;
            if (input.quantityKg <= 0 || input.quantityKg > freeKg + 0.001) {
                return {
                    ok: false,
                    message: `Issue weight exceeds free Store balance (${formatKg(freeKg)}).`,
                };
            }
            const prod = products.find((p) => p.id === batch.productId);
            const now = new Date().toISOString();
            const movementCode = `VB-MOV-2026-${String(102 + storeMovements.length).padStart(4, '0')}`;
            setStockBatches((prev) =>
                prev.map((b) =>
                    b.id === batch.id
                        ? { ...b, reservedKg: Number((b.reservedKg + input.quantityKg).toFixed(3)) }
                        : b
                )
            );
            const movId = makeId('mov');
            setStoreMovements((prev) => [
                {
                    id: movId,
                    movementCode,
                    movementType: 'STORE_TO_PRODUCTION',
                    status: 'pending',
                    batchId: batch.id,
                    productId: batch.productId,
                    fromColdRoomId: batch.coldRoomId,
                    quantityKg: input.quantityKg,
                    unitCostPerKg: batch.unitCostPerKg,
                    notes: input.notes?.trim() || `Issued ${batch.batchCode} to Production`,
                    createdById: role,
                    createdByName: roleMeta.userName,
                    createdAt: now,
                },
                ...prev,
            ]);
            setNotifications((prev) => [
                {
                    id: makeId('ntf'),
                    targetRole: 'production',
                    title: `Supplies Issued From Store (${movementCode})`,
                    message: `${roleMeta.userName} issued ${formatKg(input.quantityKg)} of ${prod?.name ?? 'Meat'} (${batch.batchCode}). Confirm receipt to begin processing.`,
                    module: 'processing',
                    referenceType: 'movement',
                    referenceId: movId,
                    isRead: false,
                    createdAt: now,
                },
                ...prev,
            ]);
            appendAudit({
                module: 'stock',
                action: 'STORE_ISSUED_TO_PRODUCTION',
                summary: `${movementCode}: issued ${formatKg(input.quantityKg)} of ${prod?.name ?? batch.productId} (${batch.batchCode}) to Production.`,
                oldValue: `Free ${formatKg(freeKg)}`,
                newValue: 'Pending Production receipt',
            });
            pushToast({
                tone: 'success',
                title: `${movementCode} Issued to Production`,
                description: `${formatKg(input.quantityKg)} awaiting Production confirmation.`,
            });
            return { ok: true, message: movementCode };
        },
        [appendAudit, products, pushToast, role, roleMeta, stockBatches, storeMovements.length]
    );

    const sendFromProductionDemo = useCallback(
        (input: SendFromProductionInput): ActionResult => {
            if (!roleMeta.canManageProduction) {
                return { ok: false, message: 'Only Production, Manager, or CEO can dispatch from Production.' };
            }
            const sourceBatch = stockBatches.find((b) => b.id === input.batchId);
            if (!sourceBatch) return { ok: false, message: 'Select a Production batch.' };
            const freeKg = sourceBatch.remainingKg - sourceBatch.reservedKg;
            if (input.quantityKg <= 0 || input.quantityKg > freeKg + 0.001) {
                return { ok: false, message: `Quantity exceeds Production balance (${formatKg(freeKg)}).` };
            }
            const prod = products.find((p) => p.id === sourceBatch.productId);
            const now = new Date().toISOString();
            const movementCode = `VB-MOV-2026-${String(102 + storeMovements.length).padStart(4, '0')}`;
            const movId = makeId('mov');

            if (input.destination === 'STORE') {
                if (!input.toColdRoomId) return { ok: false, message: 'Select target Store cold room.' };
                const room = coldRooms.find((c) => c.id === input.toColdRoomId);
                setStockBatches((prev) =>
                    prev.map((b) =>
                        b.id === sourceBatch.id
                            ? { ...b, reservedKg: Number((b.reservedKg + input.quantityKg).toFixed(3)) }
                            : b
                    )
                );
                setStoreMovements((prev) => [
                    {
                        id: movId,
                        movementCode,
                        movementType: 'PRODUCTION_TO_STORE',
                        status: 'pending',
                        batchId: sourceBatch.id,
                        productId: sourceBatch.productId,
                        toColdRoomId: input.toColdRoomId,
                        targetBranchId: room?.branchId,
                        quantityKg: input.quantityKg,
                        unitCostPerKg: sourceBatch.unitCostPerKg,
                        notes: input.notes?.trim() || `Returned to ${room?.name ?? 'Store'}`,
                        createdById: role,
                        createdByName: roleMeta.userName,
                        createdAt: now,
                    },
                    ...prev,
                ]);
                setNotifications((prev) => [
                    {
                        id: makeId('ntf'),
                        targetRole: 'store',
                        title: `Products Returned From Production (${movementCode})`,
                        message: `${roleMeta.userName} returned ${formatKg(input.quantityKg)} of ${prod?.name ?? 'Cut'} for storage.`,
                        module: 'stock',
                        referenceType: 'movement',
                        referenceId: movId,
                        isRead: false,
                        createdAt: now,
                    },
                    ...prev,
                ]);
                appendAudit({
                    module: 'processing',
                    action: 'PRODUCTION_RETURNED_TO_STORE',
                    summary: `${movementCode}: returned ${formatKg(input.quantityKg)} of ${prod?.name ?? ''} to Store.`,
                    oldValue: sourceBatch.batchCode,
                    newValue: 'Pending Store check-in',
                });
                pushToast({
                    tone: 'success',
                    title: `${movementCode} Sent to Store`,
                    description: 'Store notified to confirm cold-room storage.',
                });
                return { ok: true, message: movementCode };
            }

            if (input.destination === 'BUTCHERY') {
                const branch = branches.find((b) => b.id === input.targetBranchId);
                if (!branch) return { ok: false, message: 'Select target Butchery branch.' };
                const destRoom = coldRooms.find((c) => c.branchId === branch.id) ?? coldRooms[0];
                const destCode = `PRC-BUT-${String(200 + stockBatches.length)}`;
                setStockBatches((prev) => [
                    {
                        id: makeId('bat'),
                        batchCode: destCode,
                        productId: sourceBatch.productId,
                        branchId: branch.id,
                        coldRoomId: destRoom?.id ?? sourceBatch.coldRoomId,
                        initialKg: input.quantityKg,
                        remainingKg: input.quantityKg,
                        reservedKg: 0,
                        unitCostPerKg: sourceBatch.unitCostPerKg,
                        receivedDate: now.slice(0, 10),
                        expiryDate: sourceBatch.expiryDate,
                        sourceType: 'processing',
                        locationStage: 'STORE',
                        qualityGrade: sourceBatch.qualityGrade,
                    },
                    ...prev.map((b) =>
                        b.id === sourceBatch.id
                            ? { ...b, remainingKg: Number((b.remainingKg - input.quantityKg).toFixed(3)) }
                            : b
                    ),
                ]);
                setStoreMovements((prev) => [
                    {
                        id: movId,
                        movementCode,
                        movementType: 'PRODUCTION_TO_BUTCHERY',
                        status: 'completed',
                        batchId: sourceBatch.id,
                        productId: sourceBatch.productId,
                        toColdRoomId: destRoom?.id,
                        targetBranchId: branch.id,
                        quantityKg: input.quantityKg,
                        unitCostPerKg: sourceBatch.unitCostPerKg,
                        notes: input.notes?.trim() || `Delivered to ${branch.name}`,
                        createdById: role,
                        createdByName: roleMeta.userName,
                        receivedByName: `${branch.name} Counter`,
                        receivedAt: now,
                        createdAt: now,
                    },
                    ...prev,
                ]);
                setNotifications((prev) => [
                    {
                        id: makeId('ntf'),
                        targetRole: 'cashier',
                        title: `Fresh Stock Arrived at ${branch.name}`,
                        message: `${formatKg(input.quantityKg)} of ${prod?.name ?? 'Cuts'} sent from Production.`,
                        module: 'payments',
                        referenceType: 'movement',
                        referenceId: movId,
                        isRead: false,
                        createdAt: now,
                    },
                    ...prev,
                ]);
                appendAudit({
                    module: 'processing',
                    action: 'PRODUCTION_SENT_TO_BUTCHERY',
                    summary: `${movementCode}: sent ${formatKg(input.quantityKg)} to ${branch.name}.`,
                    oldValue: sourceBatch.batchCode,
                    newValue: `${branch.code} +${formatKg(input.quantityKg)}`,
                });
                pushToast({
                    tone: 'success',
                    title: `Sent to ${branch.name}`,
                    description: `${formatKg(input.quantityKg)} added to butchery counter stock.`,
                });
                return { ok: true, message: movementCode };
            }

            const order = orders.find((o) => o.id === input.targetOrderId);
            if (!order) return { ok: false, message: 'Select a customer order.' };
            setStockBatches((prev) =>
                prev.map((b) =>
                    b.id === sourceBatch.id
                        ? { ...b, remainingKg: Number((b.remainingKg - input.quantityKg).toFixed(3)) }
                        : b
                )
            );
            setOrders((prev) =>
                prev.map((o) =>
                    o.id === order.id
                        ? {
                            ...o,
                            status: 'packing',
                            notes: o.notes
                                ? `${o.notes} | Production packed ${input.quantityKg} kg`
                                : `Production packed ${input.quantityKg} kg`,
                        }
                        : o
                )
            );
            setStoreMovements((prev) => [
                {
                    id: movId,
                    movementCode,
                    movementType: 'PRODUCTION_TO_ORDER',
                    status: 'completed',
                    batchId: sourceBatch.id,
                    productId: sourceBatch.productId,
                    targetBranchId: order.branchId,
                    targetOrderId: order.id,
                    quantityKg: input.quantityKg,
                    unitCostPerKg: sourceBatch.unitCostPerKg,
                    notes: input.notes?.trim() || `Packed for ${order.orderNumber}`,
                    createdById: role,
                    createdByName: roleMeta.userName,
                    receivedByName: order.orderNumber,
                    receivedAt: now,
                    createdAt: now,
                },
                ...prev,
            ]);
            setNotifications((prev) => [
                {
                    id: makeId('ntf'),
                    targetRole: 'ops',
                    title: `Production Packed ${order.orderNumber}`,
                    message: `${roleMeta.userName} allocated ${formatKg(input.quantityKg)} of ${prod?.name ?? 'Cuts'}.`,
                    module: 'orders',
                    referenceType: 'order',
                    referenceId: order.id,
                    isRead: false,
                    createdAt: now,
                },
                ...prev,
            ]);
            appendAudit({
                module: 'processing',
                action: 'PRODUCTION_SENT_TO_ORDER',
                summary: `${movementCode}: allocated ${formatKg(input.quantityKg)} to ${order.orderNumber}.`,
                oldValue: order.status.toUpperCase(),
                newValue: 'PACKING',
            });
            pushToast({
                tone: 'success',
                title: `Packed for ${order.orderNumber}`,
                description: `${formatKg(input.quantityKg)} deducted & linked to order.`,
            });
            return { ok: true, message: movementCode };
        },
        [
            appendAudit,
            branches,
            coldRooms,
            orders,
            products,
            pushToast,
            role,
            roleMeta,
            stockBatches,
            storeMovements.length,
        ]
    );

    const receiveStoreMovementDemo = useCallback(
        (movementId: string, toColdRoomId?: string, notes?: string): ActionResult => {
            const mov = storeMovements.find((m) => m.id === movementId);
            if (!mov || mov.status !== 'pending') {
                return { ok: false, message: 'Movement is no longer pending.' };
            }
            const srcBatch = stockBatches.find((b) => b.id === mov.batchId);
            if (!srcBatch) return { ok: false, message: 'Source batch missing.' };
            const prod = products.find((p) => p.id === mov.productId);
            const now = new Date().toISOString();

            if (mov.movementType === 'STORE_TO_PRODUCTION') {
                if (!roleMeta.canManageProduction) {
                    return { ok: false, message: 'Only Production, Manager, or CEO can confirm supplies.' };
                }
                const prodCode = `PRD-${String(102 + stockBatches.length)}`;
                setStockBatches((prev) => [
                    {
                        id: makeId('bat'),
                        batchCode: prodCode,
                        productId: srcBatch.productId,
                        branchId: srcBatch.branchId,
                        coldRoomId: srcBatch.coldRoomId,
                        initialKg: mov.quantityKg,
                        remainingKg: mov.quantityKg,
                        reservedKg: 0,
                        unitCostPerKg: srcBatch.unitCostPerKg,
                        receivedDate: now.slice(0, 10),
                        expiryDate: srcBatch.expiryDate,
                        sourceType: 'grn',
                        locationStage: 'PRODUCTION',
                        qualityGrade: srcBatch.qualityGrade,
                    },
                    ...prev.map((b) =>
                        b.id === srcBatch.id
                            ? {
                                ...b,
                                remainingKg: Number((b.remainingKg - mov.quantityKg).toFixed(3)),
                                reservedKg: Math.max(0, Number((b.reservedKg - mov.quantityKg).toFixed(3))),
                            }
                            : b
                    ),
                ]);
                setStoreMovements((prev) =>
                    prev.map((m) =>
                        m.id === mov.id
                            ? {
                                ...m,
                                status: 'completed',
                                receivedById: role,
                                receivedByName: roleMeta.userName,
                                receivedAt: now,
                            }
                            : m
                    )
                );
                setNotifications((prev) => [
                    {
                        id: makeId('ntf'),
                        targetRole: 'store',
                        title: `Production Received ${mov.movementCode}`,
                        message: `${roleMeta.userName} confirmed ${formatKg(mov.quantityKg)} of ${prod?.name ?? 'Supply'}.`,
                        module: 'stock',
                        referenceType: 'movement',
                        referenceId: mov.id,
                        isRead: false,
                        createdAt: now,
                    },
                    ...prev,
                ]);
                appendAudit({
                    module: 'processing',
                    action: 'PRODUCTION_RECEIVED_SUPPLIES',
                    summary: `${mov.movementCode}: Production confirmed ${formatKg(mov.quantityKg)} (${prodCode}).`,
                    oldValue: 'Pending',
                    newValue: 'Completed',
                });
                pushToast({
                    tone: 'success',
                    title: `${mov.movementCode} Confirmed`,
                    description: `${formatKg(mov.quantityKg)} moved into Production floor (${prodCode}).`,
                });
                return { ok: true, message: prodCode };
            }

            if (mov.movementType === 'PRODUCTION_TO_STORE') {
                if (!roleMeta.canManageStore) {
                    return { ok: false, message: 'Only Store Officer, Manager, or CEO can check in returns.' };
                }
                const roomId = toColdRoomId ?? mov.toColdRoomId ?? coldRooms[0]?.id;
                const room = coldRooms.find((c) => c.id === roomId);
                const storeCode = `STR-${String(102 + stockBatches.length)}`;
                setStockBatches((prev) => [
                    {
                        id: makeId('bat'),
                        batchCode: storeCode,
                        productId: srcBatch.productId,
                        branchId: room?.branchId ?? srcBatch.branchId,
                        coldRoomId: roomId ?? srcBatch.coldRoomId,
                        initialKg: mov.quantityKg,
                        remainingKg: mov.quantityKg,
                        reservedKg: 0,
                        unitCostPerKg: srcBatch.unitCostPerKg,
                        receivedDate: now.slice(0, 10),
                        expiryDate: srcBatch.expiryDate,
                        sourceType: 'processing',
                        locationStage: 'STORE',
                        qualityGrade: srcBatch.qualityGrade,
                    },
                    ...prev.map((b) =>
                        b.id === srcBatch.id
                            ? {
                                ...b,
                                remainingKg: Number((b.remainingKg - mov.quantityKg).toFixed(3)),
                                reservedKg: Math.max(0, Number((b.reservedKg - mov.quantityKg).toFixed(3))),
                            }
                            : b
                    ),
                ]);
                setStoreMovements((prev) =>
                    prev.map((m) =>
                        m.id === mov.id
                            ? {
                                ...m,
                                status: 'completed',
                                toColdRoomId: roomId,
                                receivedById: role,
                                receivedByName: roleMeta.userName,
                                receivedAt: now,
                                notes: notes?.trim() || m.notes,
                            }
                            : m
                    )
                );
                setNotifications((prev) => [
                    {
                        id: makeId('ntf'),
                        targetRole: 'production',
                        title: `Store Stored Return ${mov.movementCode}`,
                        message: `${roleMeta.userName} checked in ${formatKg(mov.quantityKg)} into ${room?.name ?? 'Cold Room'}.`,
                        module: 'processing',
                        referenceType: 'movement',
                        referenceId: mov.id,
                        isRead: false,
                        createdAt: now,
                    },
                    ...prev,
                ]);
                appendAudit({
                    module: 'stock',
                    action: 'STORE_RECEIVED_FROM_PRODUCTION',
                    summary: `${mov.movementCode}: Store stored ${formatKg(mov.quantityKg)} into ${room?.name ?? 'Cold Room'}.`,
                    oldValue: 'Pending Store check-in',
                    newValue: storeCode,
                });
                pushToast({
                    tone: 'success',
                    title: `${mov.movementCode} Stored in Cold Room`,
                    description: `${formatKg(mov.quantityKg)} added to ${room?.name ?? 'Store'}.`,
                });
                return { ok: true, message: storeCode };
            }

            return { ok: false, message: 'Unsupported movement confirmation.' };
        },
        [appendAudit, coldRooms, products, pushToast, role, roleMeta, stockBatches, storeMovements]
    );

    const rejectStoreMovementDemo = useCallback(
        (movementId: string, rejectionReason: string): ActionResult => {
            if (!rejectionReason || rejectionReason.trim().length < 3) {
                return { ok: false, message: 'Enter a clear rejection reason before returning.' };
            }
            const mov = storeMovements.find((m) => m.id === movementId);
            if (!mov || mov.status !== 'pending') {
                return { ok: false, message: 'Movement is no longer pending.' };
            }
            const now = new Date().toISOString();
            if (mov.batchId) {
                setStockBatches((prev) =>
                    prev.map((b) =>
                        b.id === mov.batchId
                            ? { ...b, reservedKg: Math.max(0, Number((b.reservedKg - mov.quantityKg).toFixed(3))) }
                            : b
                    )
                );
            }
            setStoreMovements((prev) =>
                prev.map((m) =>
                    m.id === mov.id
                        ? {
                            ...m,
                            status: 'rejected',
                            rejectionReason: rejectionReason.trim(),
                            receivedById: role,
                            receivedByName: roleMeta.userName,
                            receivedAt: now,
                        }
                        : m
                )
            );
            const returnRole: RoleId = mov.movementType === 'STORE_TO_PRODUCTION' ? 'store' : 'production';
            setNotifications((prev) => [
                {
                    id: makeId('ntf'),
                    targetRole: returnRole,
                    title: `Transfer ${mov.movementCode} Rejected`,
                    message: `Returned by ${roleMeta.userName}: ${rejectionReason.trim()}`,
                    module: returnRole === 'store' ? 'stock' : 'processing',
                    referenceType: 'movement',
                    referenceId: mov.id,
                    isRead: false,
                    createdAt: now,
                },
                ...prev,
            ]);
            appendAudit({
                module: 'stock',
                action: 'MOVEMENT_REJECTED',
                summary: `${mov.movementCode} rejected by ${roleMeta.userName}: ${rejectionReason.trim()}.`,
                oldValue: 'Pending',
                newValue: 'Rejected & returned',
            });
            pushToast({
                tone: 'warning',
                title: `${mov.movementCode} Rejected`,
                description: `Returned to ${returnRole === 'store' ? 'Store' : 'Production'}: ${rejectionReason.trim()}`,
            });
            return { ok: true, message: mov.movementCode };
        },
        [appendAudit, pushToast, role, roleMeta, storeMovements]
    );

    const markNotificationReadAction = useCallback(
        async (notificationId: string): Promise<ActionResult> => {
            const now = new Date().toISOString();
            const target = notifications.find((n) => n.id === notificationId);

            // Persist local-only seen state when Admin views another role's notification
            if (role === 'admin' && target && target.targetRole !== 'admin') {
                const seen = readAdminSeenNotifIds(activeUserKey);
                seen.add(notificationId);
                writeAdminSeenNotifIds(activeUserKey, seen);
            }

            setNotifications((prev) =>
                prev.map((n) =>
                    n.id === notificationId ? { ...n, isRead: true, readAt: n.readAt ?? now } : n
                )
            );
            setIncomingNotificationQueue((prev) =>
                prev.filter((item) => item.notification.id !== notificationId)
            );

            if (sessionMode === 'live') {
                void victoriaApi.markNotificationRead(notificationId).catch(() => undefined);
            }
            return { ok: true, message: 'Read' };
        },
        [activeUserKey, notifications, role, sessionMode]
    );

    const markAllNotificationsReadAction = useCallback(
        async (category?: NotificationCategory): Promise<ActionResult> => {
            const now = new Date().toISOString();

            if (role === 'admin') {
                const seen = readAdminSeenNotifIds(activeUserKey);
                for (const n of notifications) {
                    if (n.targetRole !== 'admin' && (!category || n.category === category)) {
                        seen.add(n.id);
                    }
                }
                writeAdminSeenNotifIds(activeUserKey, seen);
            }

            setNotifications((prev) =>
                prev.map((n) => {
                    const matchesRole = role === 'admin' || n.targetRole === role;
                    const matchesCat = !category || n.category === category;
                    return matchesRole && matchesCat
                        ? { ...n, isRead: true, readAt: n.readAt ?? now }
                        : n;
                })
            );
            setIncomingNotificationQueue((prev) =>
                category ? prev.filter((item) => item.notification.category !== category) : []
            );

            if (sessionMode === 'live') {
                void victoriaApi.markAllNotificationsRead(category).catch(() => undefined);
            }
            return { ok: true, message: 'All read' };
        },
        [activeUserKey, notifications, role, sessionMode]
    );

    const cashSummary = useMemo<AccountCashSummary | null>(() => {
        if (sessionMode === 'live') {
            return cashSummaryServer;
        }
        if (role === 'store') {
            return null;
        }
        const totalCashKes = cashAccounts.reduce((s, a) => s + a.balanceKes, 0);
        const committedPendingKes = purchaseOrders
            .filter((po) => LPO_ACTIVE_CASH_COMMITTED_STATUSES.has(resolveLpoStatus(po)))
            .reduce((sum, po) => {
                const settled = supplierInvoices
                    .filter((inv) => inv.poId === po.id && resolveInvoiceStatus(inv) === 'PAID')
                    .reduce((s, inv) => s + inv.amountKes, 0);
                return sum + Math.max(0, po.totalKes - settled);
            }, 0);
        return {
            hasCashAccountsConfigured: cashAccounts.length > 0,
            accounts: cashAccounts,
            totalCashKes,
            committedPendingKes,
            availableForLpoKes: Math.max(0, totalCashKes - committedPendingKes),
        };
    }, [cashAccounts, cashSummaryServer, purchaseOrders, role, sessionMode, supplierInvoices]);

    const submitPurchaseOrderDemo = useCallback(
        (input: SubmitPOInput): ActionResult => {
            if (role !== 'procurement') {
                return { ok: false, message: 'Only Procurement can submit LPOs to Finance.' };
            }
            const existing = purchaseOrders.find((p) => p.id === input.poId);
            if (!existing) return { ok: false, message: 'Purchase Order not found.' };
            const curWf = resolveLpoStatus(existing);
            if (curWf === 'REJECTED') {
                return { ok: false, message: `${existing.poNumber} was rejected and is permanently closed.` };
            }
            if (curWf !== 'DRAFT' && curWf !== 'SENT_BACK_TO_PROCUREMENT') {
                return { ok: false, message: 'Only Draft or Sent-Back LPOs can be submitted to Finance.' };
            }

            const nextItems: PurchaseOrderItem[] = input.items
                ? input.items
                    .filter((i) => i.orderedKg > 0 && i.unitCostPerKg > 0)
                    .map((i) => ({
                        productId: i.productId,
                        orderedKg: i.orderedKg,
                        unitCostPerKg: i.unitCostPerKg,
                        lineTotalKes: Math.round(i.orderedKg * i.unitCostPerKg),
                    }))
                : existing.items;
            if (nextItems.length === 0) {
                return { ok: false, message: 'Add at least one meat line with kg and cost.' };
            }
            const nextTotalKes = nextItems.reduce((s, i) => s + i.lineTotalKes, 0);
            const nextSupplierId = input.supplierId ?? existing.supplierId;
            const supplier = suppliers.find((s) => s.id === nextSupplierId);
            const now = new Date().toISOString();

            setPurchaseOrders((prev) =>
                prev.map((p) =>
                    p.id === existing.id
                        ? {
                            ...p,
                            supplierId: nextSupplierId,
                            destinationBranchId: input.destinationBranchId ?? p.destinationBranchId,
                            expectedDate: input.expectedDate ?? p.expectedDate,
                            notes: input.notes !== undefined ? input.notes : p.notes,
                            items: nextItems,
                            totalKes: nextTotalKes,
                            workflowStatus: 'PENDING_FINANCE_APPROVAL',
                            status: 'pending_finance_approval',
                            docStatus: 'pending',
                            submittedAt: now,
                            rejectionReason: null,
                            financeApprovedByName: null,
                            financeApprovedAt: null,
                            financeComment: null,
                            financeAvailableCashKes: null,
                            managerApprovedByName: null,
                            managerApprovedAt: null,
                            managerComment: null,
                            directorApprovedByName: null,
                            directorApprovedAt: null,
                            directorComment: null,
                            releasedToProcurementByName: null,
                            releasedToProcurementAt: null,
                            sentBackByName: null,
                            sentBackByRole: null,
                            sentBackAt: null,
                        }
                        : p
                )
            );

            setNotifications((prev) => [
                {
                    id: makeId('ntf'),
                    targetRole: 'finance',
                    title: `Step 4: Check Funds & Approve LPO ${existing.poNumber}`,
                    message: `${roleMeta.userName} submitted ${existing.poNumber} (${supplier?.name ?? 'Supplier'}, ${formatKes(nextTotalKes)}) to Finance.`,
                    module: 'purchases',
                    referenceType: 'purchase_order',
                    referenceId: existing.id,
                    isRead: false,
                    createdAt: now,
                },
                ...prev,
            ]);

            appendAudit({
                module: 'purchases',
                action: 'PO_SUBMITTED_TO_FINANCE',
                summary: `Submitted ${existing.poNumber} (${formatKes(nextTotalKes)}) to Finance (Step 4).`,
                oldValue: curWf,
                newValue: 'PENDING_FINANCE_APPROVAL',
            });
            pushToast({
                tone: 'warning',
                title: `${existing.poNumber} Sent to Finance`,
                description: `Waiting for Finance funds check (Step 4).`,
            });
            return { ok: true, message: `${existing.poNumber} submitted.` };
        },
        [appendAudit, purchaseOrders, pushToast, role, roleMeta, suppliers]
    );

    const decidePurchaseOrderDemo = useCallback(
        (
            poId: string,
            decision: 'APPROVED' | 'REJECTED' | 'SENT_BACK',
            rejectionReason?: string,
            comment?: string
        ): ActionResult => {
            const po = purchaseOrders.find((p) => p.id === poId);
            if (!po) return { ok: false, message: 'Supplier order not found.' };
            const curWf = resolveLpoStatus(po);

            const requiredRoleByWf: Partial<Record<typeof curWf, RoleId>> = {
                PENDING_FINANCE_APPROVAL: 'finance',
                PENDING_MANAGER_APPROVAL: 'ops',
                PENDING_DIRECTOR_APPROVAL: 'admin',
            };
            const reqRole = requiredRoleByWf[curWf];
            if (!reqRole) {
                return { ok: false, message: `LPO ${po.poNumber} cannot be decided right now (${LPO_PLAIN_LABELS[curWf]}).` };
            }
            if (role !== reqRole) {
                const who = reqRole === 'finance' ? 'Finance' : reqRole === 'ops' ? 'Manager' : 'Director';
                return { ok: false, message: `No skipping steps: ${po.poNumber} is waiting ONLY for ${who} approval.` };
            }

            const cleanReason = rejectionReason?.trim() ?? '';
            if ((decision === 'REJECTED' || decision === 'SENT_BACK') && cleanReason.length < 3) {
                return { ok: false, message: 'Please write a clear reason (at least 3 letters) so Procurement knows what to fix.' };
            }

            let availableCashSnapshot: number | null = null;
            if (decision === 'APPROVED' && curWf === 'PENDING_FINANCE_APPROVAL') {
                const funds = computeAvailableCashForLpo(cashSummary, purchaseOrders, supplierInvoices, po);
                if (!funds.hasCashAccountsConfigured || !funds.sufficient) {
                    return {
                        ok: false,
                        message: `Not enough money in accounts: available ${formatKes(funds.availableForThisLpoKes)} vs LPO ${formatKes(funds.lpoTotalKes)}.`,
                    };
                }
                availableCashSnapshot = funds.availableForThisLpoKes;
            }

            const now = new Date().toISOString();
            const cleanComment = comment?.trim() || null;
            const nextWf =
                decision === 'APPROVED'
                    ? curWf === 'PENDING_FINANCE_APPROVAL'
                        ? 'PENDING_MANAGER_APPROVAL'
                        : curWf === 'PENDING_MANAGER_APPROVAL'
                            ? 'PENDING_DIRECTOR_APPROVAL'
                            : 'PENDING_FINANCE_RELEASE'
                    : decision === 'SENT_BACK'
                        ? 'SENT_BACK_TO_PROCUREMENT'
                        : 'REJECTED';

            setPurchaseOrders((prev) =>
                prev.map((p) => {
                    if (p.id !== poId) return p;
                    if (decision === 'APPROVED') {
                        return {
                            ...p,
                            workflowStatus: nextWf,
                            status: 'pending_finance_approval',
                            docStatus: 'pending',
                            reviewedByName: roleMeta.userName,
                            reviewedAt: now,
                            rejectionReason: null,
                            ...(curWf === 'PENDING_FINANCE_APPROVAL'
                                ? {
                                    financeApprovedByName: roleMeta.userName,
                                    financeApprovedAt: now,
                                    financeComment: cleanComment,
                                    financeAvailableCashKes: availableCashSnapshot,
                                }
                                : curWf === 'PENDING_MANAGER_APPROVAL'
                                    ? {
                                        managerApprovedByName: roleMeta.userName,
                                        managerApprovedAt: now,
                                        managerComment: cleanComment,
                                    }
                                    : {
                                        directorApprovedByName: roleMeta.userName,
                                        directorApprovedAt: now,
                                        directorComment: cleanComment,
                                        approvedBy: roleMeta.userName,
                                    }),
                        };
                    }
                    if (decision === 'SENT_BACK') {
                        return {
                            ...p,
                            workflowStatus: 'SENT_BACK_TO_PROCUREMENT',
                            status: 'pending_finance_approval',
                            docStatus: 'draft',
                            reviewedByName: roleMeta.userName,
                            reviewedAt: now,
                            rejectionReason: cleanReason,
                            financeApprovedByName: null,
                            financeApprovedAt: null,
                            financeComment: null,
                            financeAvailableCashKes: null,
                            managerApprovedByName: null,
                            managerApprovedAt: null,
                            managerComment: null,
                            directorApprovedByName: null,
                            directorApprovedAt: null,
                            directorComment: null,
                            releasedToProcurementByName: null,
                            releasedToProcurementAt: null,
                            sentBackByName: roleMeta.userName,
                            sentBackByRole: role,
                            sentBackAt: now,
                        };
                    }
                    return {
                        ...p,
                        workflowStatus: 'REJECTED',
                        status: 'rejected',
                        docStatus: 'rejected',
                        reviewedByName: roleMeta.userName,
                        reviewedAt: now,
                        rejectionReason: cleanReason,
                        rejectedByName: roleMeta.userName,
                        rejectedByRole: role,
                        rejectedAt: now,
                    };
                })
            );

            if (decision === 'REJECTED' && po.requisitionId) {
                setStockRequisitions((prev) =>
                    prev.map((r) =>
                        r.id === po.requisitionId
                            ? { ...r, workflowStatus: 'APPROVED_FOR_LPO', status: 'approved' }
                            : r
                    )
                );
            }

            const nextTargetRole: RoleId =
                decision !== 'APPROVED'
                    ? 'procurement'
                    : nextWf === 'PENDING_MANAGER_APPROVAL'
                        ? 'ops'
                        : nextWf === 'PENDING_DIRECTOR_APPROVAL'
                            ? 'admin'
                            : 'finance';

            setNotifications((prev) => [
                {
                    id: makeId('ntf'),
                    targetRole: nextTargetRole,
                    title:
                        decision === 'APPROVED'
                            ? nextWf === 'PENDING_MANAGER_APPROVAL'
                                ? `Step 5: Manager Approval Needed — ${po.poNumber}`
                                : nextWf === 'PENDING_DIRECTOR_APPROVAL'
                                    ? `Step 6: Director Approval Needed — ${po.poNumber}`
                                    : `Step 7: Release Director-Approved ${po.poNumber} to Procurement`
                            : decision === 'SENT_BACK'
                                ? `Fix & Resend ${po.poNumber}`
                                : `${po.poNumber} Rejected & Closed`,
                    message:
                        decision === 'APPROVED'
                            ? `${roleMeta.userName} approved ${po.poNumber}. Open Buying & Suppliers for the next step.`
                            : `${roleMeta.userName}: ${cleanReason}`,
                    module: 'purchases',
                    referenceType: 'purchase_order',
                    referenceId: po.id,
                    isRead: false,
                    createdAt: now,
                },
                ...prev,
            ]);

            appendAudit({
                module: 'purchases',
                action:
                    decision === 'APPROVED'
                        ? curWf === 'PENDING_FINANCE_APPROVAL'
                            ? 'PO_FINANCE_APPROVED'
                            : curWf === 'PENDING_MANAGER_APPROVAL'
                                ? 'PO_MANAGER_APPROVED'
                                : 'PO_DIRECTOR_APPROVED'
                        : decision === 'SENT_BACK'
                            ? 'PO_SENT_BACK'
                            : 'PO_REJECTED',
                summary: `${po.poNumber} ${decision.toLowerCase()} by ${roleMeta.userName}${cleanReason ? `: ${cleanReason}` : ''}.`,
                oldValue: curWf,
                newValue: nextWf,
            });
            pushToast({
                tone: decision === 'APPROVED' ? 'success' : 'warning',
                title: `${po.poNumber} ${decision === 'APPROVED' ? 'Approved' : decision === 'SENT_BACK' ? 'Sent Back to Procurement' : 'Rejected & Closed'}`,
                description: LPO_PLAIN_LABELS[nextWf],
            });
            return { ok: true, message: `${po.poNumber} updated.` };
        },
        [appendAudit, cashSummary, purchaseOrders, pushToast, role, roleMeta, supplierInvoices]
    );

    const releasePurchaseOrderDemo = useCallback(
        (poId: string, comment?: string): ActionResult => {
            if (role !== 'finance') {
                return { ok: false, message: 'Only Finance can release Director-approved LPOs to Procurement (Step 7).' };
            }
            const po = purchaseOrders.find((p) => p.id === poId);
            if (!po) return { ok: false, message: 'Purchase Order not found.' };
            const curWf = resolveLpoStatus(po);
            if (curWf !== 'PENDING_FINANCE_RELEASE') {
                return { ok: false, message: `LPO ${po.poNumber} cannot be released yet — Director approval must finish first.` };
            }
            const now = new Date().toISOString();
            setPurchaseOrders((prev) =>
                prev.map((p) =>
                    p.id === po.id
                        ? {
                            ...p,
                            workflowStatus: 'READY_TO_SEND_SUPPLIER',
                            status: 'approved',
                            docStatus: 'approved',
                            releasedToProcurementByName: roleMeta.userName,
                            releasedToProcurementAt: now,
                        }
                        : p
                )
            );
            setNotifications((prev) => [
                {
                    id: makeId('ntf'),
                    targetRole: 'procurement',
                    title: `LPO ${po.poNumber} Released by Finance — Print & Send Now`,
                    message: `Finance (${roleMeta.userName}) released Director-approved ${po.poNumber}${comment?.trim() ? ` — Note: "${comment.trim()}"` : ''}. Print and send to supplier.`,
                    module: 'purchases',
                    referenceType: 'purchase_order',
                    referenceId: po.id,
                    isRead: false,
                    createdAt: now,
                },
                ...prev,
            ]);
            appendAudit({
                module: 'purchases',
                action: 'PO_RELEASED_TO_PROCUREMENT',
                summary: `Finance (${roleMeta.userName}) released ${po.poNumber} back to Procurement (Step 7).`,
                oldValue: curWf,
                newValue: 'READY_TO_SEND_SUPPLIER',
            });
            pushToast({
                tone: 'success',
                title: `${po.poNumber} Released to Procurement`,
                description: 'Procurement can now print the signed LPO and send it to the supplier.',
            });
            return { ok: true, message: `${po.poNumber} released.` };
        },
        [appendAudit, purchaseOrders, pushToast, role, roleMeta]
    );

    const printApprovedPurchaseOrderDemo = useCallback(
        (poId: string, _supplierId?: string): ActionResult => {
            const po = purchaseOrders.find((p) => p.id === poId);
            if (!po) return { ok: false, message: 'Purchase Order not found.' };
            if (!isLpoPrintable(po)) {
                return {
                    ok: false,
                    message: `${po.poNumber} cannot be printed yet. Finance, Manager, Director approval and Finance release must finish first.`,
                };
            }
            appendAudit({
                module: 'purchases',
                action: 'LPO_PRINTED',
                summary: `Verified & opened printable ${po.poNumber} (${formatKes(po.totalKes)}).`,
            });
            return { ok: true, message: `${po.poNumber} printable.` };
        },
        [appendAudit, purchaseOrders]
    );

    const sendPoToSupplierDemo = useCallback(
        (
            poId: string,
            channel: 'WhatsApp' | 'Email' | 'Printed Hand-off',
            _supplierId?: string
        ): ActionResult => {
            if (role !== 'procurement') {
                return { ok: false, message: 'Only Procurement can send approved LPOs to suppliers.' };
            }
            const po = purchaseOrders.find((p) => p.id === poId);
            if (!po) return { ok: false, message: 'Purchase Order not found.' };
            if (resolveLpoStatus(po) !== 'READY_TO_SEND_SUPPLIER') {
                return {
                    ok: false,
                    message: `${po.poNumber} cannot be sent until Director approves and Finance releases it back to Procurement.`,
                };
            }
            const now = new Date().toISOString();
            const supplier = suppliers.find((s) => s.id === po.supplierId);
            setPurchaseOrders((prev) =>
                prev.map((p) =>
                    p.id === po.id
                        ? {
                            ...p,
                            workflowStatus: 'SENT_TO_SUPPLIER',
                            sentToSupplierAt: now,
                            sentToSupplierBy: roleMeta.userName,
                            supplierDispatchChannel: channel,
                        }
                        : p
                )
            );
            setNotifications((prev) => [
                {
                    id: makeId('ntf'),
                    targetRole: 'store',
                    title: `LPO ${po.poNumber} Sent to Supplier — Ready to Receive`,
                    message: `${supplier?.name ?? 'Supplier'} order sent via ${channel}. Receive & weigh the meat (GRN) when the truck arrives.`,
                    module: 'stock',
                    referenceType: 'purchase_order',
                    referenceId: po.id,
                    isRead: false,
                    createdAt: now,
                },
                ...prev,
            ]);
            appendAudit({
                module: 'purchases',
                action: 'LPO_SENT_TO_SUPPLIER',
                summary: `Sent ${po.poNumber} to ${supplier?.name ?? 'Supplier'} via ${channel}.`,
                oldValue: 'READY_TO_SEND_SUPPLIER',
                newValue: 'SENT_TO_SUPPLIER',
            });
            pushToast({
                tone: 'success',
                title: `${po.poNumber} Sent to Supplier`,
                description: `Dispatched via ${channel}. Store notified to receive meat.`,
            });
            return { ok: true, message: `${po.poNumber} sent via ${channel}.` };
        },
        [appendAudit, purchaseOrders, pushToast, role, roleMeta, suppliers]
    );

    const uploadSupplierInvoiceDemo = useCallback(
        (input: UploadSupplierInvoiceInput): ActionResult => {
            if (!(roleMeta.canEditPurchases ?? roleMeta.canEditStockAndOrders)) {
                return { ok: false, message: 'Only Procurement can upload supplier invoices.' };
            }
            const po = purchaseOrders.find((p) => p.id === input.poId);
            if (!po) return { ok: false, message: 'Purchase Order not found.' };
            const isApproved =
                (po.docStatus === 'approved' || po.docStatus === 'completed') &&
                po.status !== 'pending_finance_approval' &&
                po.status !== 'rejected';
            if (!isApproved) {
                return {
                    ok: false,
                    message: `${po.poNumber} must be approved before uploading a supplier invoice.`,
                };
            }
            if (!input.supplierInvoiceRef.trim() || input.amountKes <= 0) {
                return { ok: false, message: 'Enter valid invoice reference and amount.' };
            }
            const now = new Date().toISOString();
            const invId = makeId('sinv');
            const voucherNumber = `VB-SINV-2026-${String(101 + supplierInvoices.length).padStart(4, '0')}`;
            const status = input.submitNow ? 'pending' : 'draft';

            const newInv: SupplierInvoice = {
                id: invId,
                voucherNumber,
                supplierInvoiceRef: input.supplierInvoiceRef.trim(),
                poId: po.id,
                supplierId: po.supplierId,
                amountKes: input.amountKes,
                invoiceDate: input.invoiceDate,
                dueDate: input.dueDate ?? null,
                status,
                notes: input.notes ?? null,
                fileName: input.fileName ?? null,
                mimeType: input.mimeType ?? null,
                fileSizeBytes: input.fileSizeBytes ?? null,
                uploadedById: role,
                uploadedByName: roleMeta.userName,
                submittedAt: input.submitNow ? now : null,
                createdAt: now,
            };
            setSupplierInvoices((prev) => [newInv, ...prev]);

            if (input.submitNow) {
                setNotifications((prev) => [
                    {
                        id: makeId('ntf'),
                        targetRole: 'finance',
                        title: `Supplier Invoice ${voucherNumber} Pending Payment Approval`,
                        message: `${roleMeta.userName} uploaded supplier invoice ${input.supplierInvoiceRef} (${formatKes(input.amountKes)}) for ${po.poNumber}.`,
                        module: 'purchases',
                        referenceType: 'supplier_invoice',
                        referenceId: invId,
                        isRead: false,
                        createdAt: now,
                    },
                    ...prev,
                ]);
            }

            appendAudit({
                module: 'purchases',
                action: input.submitNow ? 'SUPPLIER_INVOICE_SUBMITTED' : 'SUPPLIER_INVOICE_DRAFTED',
                summary: `Uploaded ${voucherNumber} (${input.supplierInvoiceRef}, ${formatKes(input.amountKes)}) against ${po.poNumber}.`,
                newValue: input.submitNow ? 'Pending Payment Approval' : 'Draft',
            });
            pushToast({
                tone: input.submitNow ? 'warning' : 'info',
                title: `${voucherNumber} ${input.submitNow ? 'Sent to Finance' : 'Saved as Draft'}`,
                description: `${po.poNumber} · ${formatKes(input.amountKes)}`,
            });
            return { ok: true, message: `${voucherNumber} saved.` };
        },
        [appendAudit, purchaseOrders, pushToast, role, roleMeta, supplierInvoices.length]
    );

    const submitSupplierInvoiceDemo = useCallback(
        (
            invoiceId: string,
            patch?: { supplierInvoiceRef?: string; amountKes?: number; notes?: string }
        ): ActionResult => {
            if (!(roleMeta.canEditPurchases ?? roleMeta.canEditStockAndOrders)) {
                return { ok: false, message: 'Only Procurement can send supplier bills to Finance.' };
            }
            const inv = supplierInvoices.find((i) => i.id === invoiceId);
            if (!inv) return { ok: false, message: 'Supplier bill not found.' };
            if (inv.status !== 'draft' && inv.status !== 'rejected') {
                return { ok: false, message: 'Only saved drafts or sent-back bills can be sent again.' };
            }
            const now = new Date().toISOString();
            const nextRef = patch?.supplierInvoiceRef?.trim() || inv.supplierInvoiceRef;
            const nextAmount = patch?.amountKes ?? inv.amountKes;
            const nextNotes = patch?.notes !== undefined ? patch.notes.trim() || null : inv.notes;
            setSupplierInvoices((prev) =>
                prev.map((i) =>
                    i.id === inv.id
                        ? {
                            ...i,
                            supplierInvoiceRef: nextRef,
                            amountKes: nextAmount,
                            notes: nextNotes,
                            status: 'pending',
                            submittedAt: now,
                            rejectionReason: null,
                        }
                        : i
                )
            );
            setNotifications((prev) => [
                {
                    id: makeId('ntf'),
                    targetRole: 'finance',
                    title: `Supplier Bill ${inv.voucherNumber} Waiting for Payment Approval`,
                    message: `${roleMeta.userName} sent ${nextRef} (${formatKes(nextAmount)}) for payment approval.`,
                    module: 'purchases',
                    referenceType: 'supplier_invoice',
                    referenceId: inv.id,
                    isRead: false,
                    createdAt: now,
                },
                ...prev,
            ]);
            appendAudit({
                module: 'purchases',
                action: 'SUPPLIER_INVOICE_SUBMITTED',
                summary: `Submitted ${inv.voucherNumber} (${formatKes(nextAmount)}) for payment approval.`,
                oldValue: inv.status,
                newValue: 'Pending Payment Approval',
            });
            return { ok: true, message: `${inv.voucherNumber} sent to Finance.` };
        },
        [appendAudit, roleMeta, supplierInvoices]
    );

    const decideSupplierInvoiceDemo = useCallback(
        (
            invoiceId: string,
            decision: 'APPROVED' | 'REJECTED' | 'SENT_BACK',
            rejectionReason?: string,
            comment?: string
        ): ActionResult => {
            if (role !== 'finance') {
                return {
                    ok: false,
                    message: 'Only Finance & Accounts can approve supplier bill payments.',
                };
            }
            const inv = supplierInvoices.find((i) => i.id === invoiceId);
            if (!inv) return { ok: false, message: 'Supplier bill not found.' };
            if (resolveInvoiceStatus(inv) !== 'PENDING_FINANCE_APPROVAL') {
                return { ok: false, message: 'Supplier bill is not waiting for Finance approval.' };
            }
            const cleanReason = rejectionReason?.trim() ?? '';
            if ((decision === 'REJECTED' || decision === 'SENT_BACK') && cleanReason.length < 3) {
                return { ok: false, message: 'Please write a clear reason (at least 3 letters) so Procurement knows what to fix.' };
            }
            const now = new Date().toISOString();
            const nextWf =
                decision === 'APPROVED'
                    ? 'APPROVED_FOR_PAYMENT'
                    : decision === 'SENT_BACK'
                        ? 'SENT_BACK_TO_PROCUREMENT'
                        : 'REJECTED';
            const nextStatus =
                decision === 'APPROVED' ? 'approved' : decision === 'SENT_BACK' ? 'draft' : 'rejected';

            setSupplierInvoices((prev) =>
                prev.map((i) =>
                    i.id === inv.id
                        ? {
                            ...i,
                            status: nextStatus,
                            workflowStatus: nextWf,
                            reviewedByName: roleMeta.userName,
                            reviewedAt: now,
                            rejectionReason: decision === 'APPROVED' ? null : cleanReason,
                            reviewComment: comment?.trim() || (decision === 'APPROVED' ? null : cleanReason),
                        }
                        : i
                )
            );
            setNotifications((prev) => [
                {
                    id: makeId('ntf'),
                    targetRole: 'procurement',
                    title:
                        decision === 'APPROVED'
                            ? `Payment Approved: ${inv.voucherNumber}`
                            : decision === 'SENT_BACK'
                                ? `Fix & Send Again: ${inv.voucherNumber}`
                                : `Supplier Bill Rejected & Closed: ${inv.voucherNumber}`,
                    message:
                        decision === 'APPROVED'
                            ? `${inv.supplierInvoiceRef} (${formatKes(inv.amountKes)}) approved by ${roleMeta.userName}.`
                            : `Returned by ${roleMeta.userName}: ${cleanReason}`,
                    module: 'purchases',
                    referenceType: 'supplier_invoice',
                    referenceId: inv.id,
                    isRead: false,
                    createdAt: now,
                },
                ...prev,
            ]);
            appendAudit({
                module: 'purchases',
                action:
                    decision === 'APPROVED'
                        ? 'SUPPLIER_INVOICE_APPROVED'
                        : decision === 'SENT_BACK'
                            ? 'SUPPLIER_INVOICE_SENT_BACK'
                            : 'SUPPLIER_INVOICE_REJECTED',
                summary: `${inv.voucherNumber} (${formatKes(inv.amountKes)}) ${decision.toLowerCase()} by ${roleMeta.userName}.`,
                oldValue: 'PENDING_FINANCE_APPROVAL',
                newValue: nextWf,
            });
            pushToast({
                tone: decision === 'APPROVED' ? 'success' : 'warning',
                title: `${inv.voucherNumber} ${decision === 'APPROVED' ? 'Payment Approved' : decision === 'SENT_BACK' ? 'Sent Back to Procurement' : 'Rejected & Closed'}`,
                description: decision === 'APPROVED' ? `${formatKes(inv.amountKes)} cleared for payment.` : cleanReason,
            });
            return { ok: true, message: `${inv.voucherNumber} updated.` };
        },
        [appendAudit, pushToast, role, roleMeta, supplierInvoices]
    );

    const paySupplierInvoiceDemo = useCallback(
        (input: PaySupplierInvoiceInput): ActionResult => {
            if (role !== 'finance') {
                return { ok: false, message: 'Only Finance & Accounts can pay supplier invoices.' };
            }
            const inv = supplierInvoices.find((i) => i.id === input.invoiceId);
            if (!inv) return { ok: false, message: 'Supplier invoice not found.' };
            if (inv.status !== 'approved' || inv.paidAt) {
                return { ok: false, message: 'Invoice must be approved and unpaid before disbursement.' };
            }
            const acc = cashAccounts.find((a) => a.id === input.cashAccountId);
            if (!acc) return { ok: false, message: 'Select a valid payment account.' };
            if (inv.amountKes > acc.balanceKes) {
                return {
                    ok: false,
                    message: `${acc.name} (${formatKes(acc.balanceKes)}) has insufficient balance for ${formatKes(inv.amountKes)}.`,
                };
            }
            const now = new Date().toISOString();
            const sup = suppliers.find((s) => s.id === inv.supplierId);
            const po = purchaseOrders.find((p) => p.id === inv.poId);
            const ref = input.paymentReference.trim().toUpperCase();

            setCashAccounts((prev) =>
                prev.map((a) => (a.id === acc.id ? { ...a, balanceKes: a.balanceKes - inv.amountKes } : a))
            );
            if (sup && sup.payableBalanceKes > 0) {
                setSuppliers((prev) =>
                    prev.map((s) =>
                        s.id === sup.id
                            ? { ...s, payableBalanceKes: Math.max(0, s.payableBalanceKes - inv.amountKes) }
                            : s
                    )
                );
            }
            setSupplierInvoices((prev) =>
                prev.map((i) =>
                    i.id === inv.id
                        ? {
                            ...i,
                            status: 'completed',
                            paidFromAccountId: acc.id,
                            paidByName: roleMeta.userName,
                            paidAt: now,
                            paymentMethod: input.paymentMethod,
                            paymentReference: ref,
                        }
                        : i
                )
            );
            setCashTransactions((prev) => [
                {
                    id: makeId('csh'),
                    txCode: `VB-CSH-2026-${String(102 + cashTransactions.length).padStart(4, '0')}`,
                    direction: 'OUT',
                    category: 'SUPPLIER_PAYMENT',
                    status: 'completed',
                    amountKes: inv.amountKes,
                    cashAccountId: acc.id,
                    counterparty: sup?.name ?? null,
                    referenceCode: ref,
                    description: `Paid ${sup?.name ?? 'Supplier'} (${inv.voucherNumber} / ${po?.poNumber ?? inv.poId})`,
                    submittedById: role,
                    submittedByName: roleMeta.userName,
                    submittedByRole: role,
                    submittedAt: now,
                    reviewedByName: roleMeta.userName,
                    reviewedAt: now,
                    createdAt: now,
                },
                ...prev,
            ]);
            setNotifications((prev) => [
                {
                    id: makeId('ntf'),
                    targetRole: 'procurement',
                    title: `Supplier Paid: ${inv.voucherNumber}`,
                    message: `${roleMeta.userName} paid ${sup?.name ?? 'Supplier'} ${formatKes(inv.amountKes)} from ${acc.name} (${ref}).`,
                    module: 'purchases',
                    referenceType: 'supplier_invoice',
                    referenceId: inv.id,
                    isRead: false,
                    createdAt: now,
                },
                ...prev,
            ]);
            appendAudit({
                module: 'purchases',
                action: 'SUPPLIER_INVOICE_PAID',
                summary: `Disbursed ${formatKes(inv.amountKes)} for ${inv.voucherNumber} from ${acc.code} (${ref}).`,
                oldValue: `${acc.name}: ${formatKes(acc.balanceKes)}`,
                newValue: `${acc.name}: ${formatKes(acc.balanceKes - inv.amountKes)}`,
            });
            pushToast({
                tone: 'success',
                title: `${inv.voucherNumber} Paid`,
                description: `${formatKes(inv.amountKes)} paid from ${acc.name}.`,
            });
            return { ok: true, message: `${inv.voucherNumber} paid.` };
        },
        [
            appendAudit,
            cashAccounts,
            cashTransactions.length,
            purchaseOrders,
            pushToast,
            role,
            roleMeta,
            supplierInvoices,
            suppliers,
        ]
    );

    const recordCashTransactionDemo = useCallback(
        (input: CreateCashTxInput): ActionResult => {
            if (input.amountKes <= 0 || input.description.trim().length < 3) {
                return { ok: false, message: 'Enter positive amount and clear description.' };
            }
            const acc = cashAccounts.find((a) => a.id === input.cashAccountId);
            if (!acc) return { ok: false, message: 'Select a valid cash account.' };
            const canPostDirect = role === 'finance' || role === 'admin';
            const postImmediately = canPostDirect && Boolean(input.postImmediately);
            if (postImmediately && input.direction === 'OUT' && input.amountKes > acc.balanceKes) {
                return {
                    ok: false,
                    message: `${acc.name} (${formatKes(acc.balanceKes)}) cannot cover ${formatKes(input.amountKes)}.`,
                };
            }
            const now = new Date().toISOString();
            const txCode = `VB-CSH-2026-${String(102 + cashTransactions.length).padStart(4, '0')}`;
            const status = postImmediately ? 'completed' : input.submitNow ? 'pending' : 'draft';

            if (postImmediately) {
                setCashAccounts((prev) =>
                    prev.map((a) =>
                        a.id === acc.id
                            ? {
                                ...a,
                                balanceKes:
                                    input.direction === 'IN'
                                        ? a.balanceKes + input.amountKes
                                        : a.balanceKes - input.amountKes,
                            }
                            : a
                    )
                );
            }

            const txId = makeId('csh');
            setCashTransactions((prev) => [
                {
                    id: txId,
                    txCode,
                    direction: input.direction,
                    category: input.category,
                    status,
                    amountKes: input.amountKes,
                    cashAccountId: acc.id,
                    branchId: input.branchId ?? branches[0]?.id ?? null,
                    counterparty: input.counterparty ?? null,
                    referenceCode: input.referenceCode?.toUpperCase() ?? null,
                    description: input.description.trim(),
                    submittedById: role,
                    submittedByName: roleMeta.userName,
                    submittedByRole: role,
                    submittedAt: status === 'draft' ? null : now,
                    reviewedByName: postImmediately ? roleMeta.userName : null,
                    reviewedAt: postImmediately ? now : null,
                    createdAt: now,
                },
                ...prev,
            ]);

            if (status === 'pending') {
                setNotifications((prev) => [
                    {
                        id: makeId('ntf'),
                        targetRole: 'finance',
                        title: `Cash ${input.direction} ${txCode} Pending`,
                        message: `${roleMeta.userName} submitted ${formatKes(input.amountKes)} for ${acc.name}.`,
                        module: 'reports',
                        referenceType: 'cash_transaction',
                        referenceId: txId,
                        isRead: false,
                        createdAt: now,
                    },
                    ...prev,
                ]);
            }

            appendAudit({
                module: 'reports',
                action: postImmediately ? 'CASH_TX_POSTED' : 'CASH_TX_SUBMITTED',
                summary: `${txCode} (${input.direction} ${formatKes(input.amountKes)}): ${input.description}.`,
                newValue: status,
            });
            pushToast({
                tone: postImmediately ? 'success' : 'info',
                title: `${txCode} ${postImmediately ? 'Posted' : status === 'pending' ? 'Submitted' : 'Saved Draft'}`,
                description: `${acc.name} · ${formatKes(input.amountKes)}`,
            });
            return { ok: true, message: txCode };
        },
        [appendAudit, branches, cashAccounts, cashTransactions.length, pushToast, role, roleMeta]
    );

    const submitCashTransactionDemo = useCallback(
        (
            id: string,
            patch?: {
                amountKes?: number;
                cashAccountId?: string;
                description?: string;
                referenceCode?: string;
                counterparty?: string;
            }
        ): ActionResult => {
            const existing = cashTransactions.find((c) => c.id === id);
            if (!existing) return { ok: false, message: 'Cash transaction not found.' };
            if (existing.status !== 'draft' && existing.status !== 'rejected') {
                return { ok: false, message: 'Only Draft or Rejected items can be submitted.' };
            }
            const nextAmt = patch?.amountKes ?? existing.amountKes;
            const now = new Date().toISOString();
            setCashTransactions((prev) =>
                prev.map((c) =>
                    c.id === id
                        ? {
                            ...c,
                            amountKes: nextAmt,
                            cashAccountId: patch?.cashAccountId ?? c.cashAccountId,
                            description: patch?.description?.trim() ?? c.description,
                            referenceCode: patch?.referenceCode ?? c.referenceCode,
                            counterparty: patch?.counterparty ?? c.counterparty,
                            status: 'pending',
                            rejectionReason: null,
                            submittedAt: now,
                        }
                        : c
                )
            );
            setNotifications((prev) => [
                {
                    id: makeId('ntf'),
                    targetRole: 'finance',
                    title: `Cash Entry ${existing.txCode} Resubmitted`,
                    message: `${roleMeta.userName} submitted ${formatKes(nextAmt)} to Finance & Accounts.`,
                    module: 'reports',
                    referenceType: 'cash_transaction',
                    referenceId: id,
                    isRead: false,
                    createdAt: now,
                },
                ...prev,
            ]);
            return { ok: true, message: `${existing.txCode} submitted.` };
        },
        [cashTransactions, roleMeta]
    );

    const decideCashTransactionDemo = useCallback(
        (
            id: string,
            decision: 'APPROVED' | 'REJECTED' | 'SENT_BACK',
            rejectionReason?: string
        ): ActionResult => {
            if (role !== 'finance' && role !== 'admin' && role !== 'ops') {
                return { ok: false, message: 'Only Finance & Accounts (or CEO/Manager backup) can decide.' };
            }
            const existing = cashTransactions.find((c) => c.id === id);
            if (!existing || existing.status !== 'pending') {
                return { ok: false, message: 'Entry is not waiting for approval.' };
            }
            const cleanReason = rejectionReason?.trim() ?? '';
            if ((decision === 'REJECTED' || decision === 'SENT_BACK') && cleanReason.length < 3) {
                return { ok: false, message: 'Write a clear reason (at least 3 letters) so the sender knows what to fix.' };
            }
            const acc = cashAccounts.find((a) => a.id === existing.cashAccountId);
            if (decision === 'APPROVED' && existing.direction === 'OUT' && acc && existing.amountKes > acc.balanceKes) {
                return {
                    ok: false,
                    message: `${acc.name} balance (${formatKes(acc.balanceKes)}) cannot cover ${formatKes(existing.amountKes)}.`,
                };
            }
            const now = new Date().toISOString();
            const backupTag = role !== 'finance' ? ' [Backup Approver]' : '';
            const nextStatus =
                decision === 'APPROVED' ? 'completed' : decision === 'SENT_BACK' ? 'draft' : 'rejected';
            if (decision === 'APPROVED' && acc) {
                setCashAccounts((prev) =>
                    prev.map((a) =>
                        a.id === acc.id
                            ? {
                                ...a,
                                balanceKes:
                                    existing.direction === 'IN'
                                        ? a.balanceKes + existing.amountKes
                                        : a.balanceKes - existing.amountKes,
                            }
                            : a
                    )
                );
            }
            setCashTransactions((prev) =>
                prev.map((c) =>
                    c.id === id
                        ? {
                            ...c,
                            status: nextStatus,
                            reviewedByName: `${roleMeta.userName}${backupTag}`,
                            reviewedAt: now,
                            rejectionReason: decision === 'APPROVED' ? null : cleanReason,
                        }
                        : c
                )
            );
            setNotifications((prev) => [
                {
                    id: makeId('ntf'),
                    targetRole: existing.submittedByRole,
                    title:
                        decision === 'APPROVED'
                            ? `Money Entry ${existing.txCode} Approved`
                            : decision === 'SENT_BACK'
                                ? `Fix & Send Again: ${existing.txCode}`
                                : `Money Entry ${existing.txCode} Rejected`,
                    message:
                        decision === 'APPROVED'
                            ? `${roleMeta.userName}${backupTag} approved ${formatKes(existing.amountKes)}.`
                            : `Returned by ${roleMeta.userName}${backupTag}: ${cleanReason}`,
                    module: existing.submittedByRole === 'cashier' ? 'payments' : 'reports',
                    referenceType: 'cash_transaction',
                    referenceId: id,
                    isRead: false,
                    createdAt: now,
                },
                ...prev,
            ]);
            appendAudit({
                module: 'reports',
                action:
                    decision === 'APPROVED'
                        ? 'CASH_TX_APPROVED'
                        : decision === 'SENT_BACK'
                            ? 'CASH_TX_SENT_BACK'
                            : 'CASH_TX_REJECTED',
                summary: `${existing.txCode} ${decision.toLowerCase()} by ${roleMeta.userName}${backupTag}.`,
                oldValue: 'Pending',
                newValue: decision === 'APPROVED' ? 'Completed' : decision === 'SENT_BACK' ? 'Sent Back' : 'Rejected',
            });
            pushToast({
                tone: decision === 'APPROVED' ? 'success' : 'warning',
                title: `${existing.txCode} ${decision === 'APPROVED' ? 'Approved' : decision === 'SENT_BACK' ? 'Sent Back' : 'Rejected'}`,
                description: decision === 'APPROVED' ? formatKes(existing.amountKes) : cleanReason,
            });
            return { ok: true, message: existing.txCode };
        },
        [appendAudit, cashAccounts, cashTransactions, pushToast, role, roleMeta]
    );

    const recordClientDebtDemo = useCallback(
        (input: CreateClientDebtInput): ActionResult => {
            if (!roleMeta.canEditFinance) {
                return { ok: false, message: 'Only Finance & Accounts or Admin can record client debt entries.' };
            }
            const cust = customers.find((c) => c.id === input.customerId);
            if (!cust) return { ok: false, message: 'Customer not found.' };
            if (input.amountKes <= 0) return { ok: false, message: 'Amount must exceed 0.' };
            const now = new Date().toISOString();
            const debtCode = `VB-DBT-2026-${String(101 + clientDebts.length).padStart(4, '0')}`;
            setClientDebts((prev) => [
                {
                    id: makeId('dbt'),
                    debtCode,
                    customerId: cust.id,
                    branchId: input.branchId,
                    referenceCode: input.referenceCode.trim().toUpperCase(),
                    description: input.description.trim(),
                    amountKes: input.amountKes,
                    paidKes: 0,
                    dueDate: input.dueDate,
                    status: 'pending',
                    recordedById: role,
                    recordedByName: roleMeta.userName,
                    createdAt: now,
                },
                ...prev,
            ]);
            setCustomers((prev) =>
                prev.map((c) =>
                    c.id === cust.id ? { ...c, currentBalance: c.currentBalance + input.amountKes } : c
                )
            );
            appendAudit({
                module: 'customers',
                action: 'CLIENT_DEBT_RECORDED',
                summary: `Recorded ${debtCode} (${formatKes(input.amountKes)}) for ${cust.name}.`,
            });
            pushToast({
                tone: 'warning',
                title: `${debtCode} Recorded`,
                description: `${cust.name} balance increased by ${formatKes(input.amountKes)}.`,
            });
            return { ok: true, message: debtCode };
        },
        [appendAudit, clientDebts.length, customers, pushToast, role, roleMeta]
    );

    const settleClientDebtDemo = useCallback(
        (input: SettleClientDebtInput): ActionResult => {
            if (!roleMeta.canEditFinance) {
                return { ok: false, message: 'Only Finance & Accounts or Admin can settle client debt records.' };
            }
            const debt = clientDebts.find((d) => d.id === input.debtId);
            if (!debt) return { ok: false, message: 'Client debt entry not found.' };
            const rem = debt.amountKes - debt.paidKes;
            if (input.amountKes <= 0 || input.amountKes > rem) {
                return { ok: false, message: `Amount must be within remaining debt (${formatKes(rem)}).` };
            }
            const now = new Date().toISOString();
            const receiptNumber = `VB-RCP-2026-${String(1108 + payments.length).padStart(4, '0')}`;
            setClientDebts((prev) =>
                prev.map((d) =>
                    d.id === debt.id
                        ? {
                            ...d,
                            paidKes: d.paidKes + input.amountKes,
                            status: d.paidKes + input.amountKes >= d.amountKes ? 'completed' : 'pending',
                        }
                        : d
                )
            );
            setCustomers((prev) =>
                prev.map((c) =>
                    c.id === input.customerId
                        ? {
                            ...c,
                            currentBalance: Math.max(0, c.currentBalance - input.amountKes),
                            overdueDays: c.currentBalance - input.amountKes <= 0 ? 0 : c.overdueDays,
                        }
                        : c
                )
            );
            setPayments((prev) => [
                {
                    id: makeId('pay'),
                    receiptNumber,
                    customerId: input.customerId,
                    amountKes: input.amountKes,
                    method: input.method.toLowerCase() as 'bank' | 'mpesa' | 'cash',
                    referenceCode: input.referenceCode.trim().toUpperCase(),
                    type: 'account_settlement',
                    recordedBy: roleMeta.userName,
                    recordedAt: now,
                    note: input.note ?? `Settled ${debt.debtCode}`,
                },
                ...prev,
            ]);
            if (input.cashAccountId) {
                setCashAccounts((prev) =>
                    prev.map((a) =>
                        a.id === input.cashAccountId ? { ...a, balanceKes: a.balanceKes + input.amountKes } : a
                    )
                );
            }
            appendAudit({
                module: 'customers',
                action: 'CLIENT_DEBT_SETTLED',
                summary: `Settled ${formatKes(input.amountKes)} on ${debt.debtCode} (${receiptNumber}).`,
            });
            return { ok: true, message: receiptNumber };
        },
        [appendAudit, clientDebts, payments.length, roleMeta]
    );

    const logCustomerReminderDemo = useCallback(
        (customerId: string, channel: 'WHATSAPP' | 'PDF_DOWNLOAD', note?: string): ActionResult => {
            if (!roleMeta.canEditFinance) {
                return { ok: false, message: 'Only Finance & Accounts or Admin can send payment reminders.' };
            }
            const cust = customers.find((c) => c.id === customerId);
            if (!cust) return { ok: false, message: 'Customer not found.' };
            const now = new Date().toISOString();
            setClientDebts((prev) =>
                prev.map((d) =>
                    d.customerId === customerId && d.status !== 'completed'
                        ? {
                            ...d,
                            lastReminderAt: now,
                            lastReminderChannel: channel,
                            lastReminderByName: roleMeta.userName,
                        }
                        : d
                )
            );
            appendAudit({
                module: 'customers',
                action: 'PAYMENT_REMINDER_SENT',
                summary: `Sent ${channel} payment reminder to ${cust.name} (${formatKes(cust.currentBalance)})${note ? `: ${note}` : ''}.`,
            });
            pushToast({
                tone: 'success',
                title: `Reminder Logged (${channel === 'WHATSAPP' ? 'WhatsApp' : 'PDF'})`,
                description: `${cust.name} · Balance ${formatKes(cust.currentBalance)}`,
            });
            return { ok: true, message: 'Reminder logged' };
        },
        [appendAudit, customers, pushToast, roleMeta]
    );

    const getCustomerStatement = useCallback(
        async (
            customerId: string,
            fromDate?: string,
            toDate?: string
        ): Promise<CustomerStatementReport> => {
            if (sessionMode === 'live') {
                return victoriaApi.fetchCustomerStatement(customerId, fromDate, toDate);
            }
            const cust = customers.find((c) => c.id === customerId);
            const rawLines = [
                ...orders
                    .filter((o) => o.customerId === customerId && o.status !== 'cancelled')
                    .map((o) => ({
                        id: `ord-${o.id}`,
                        date: o.createdAt,
                        type: 'INVOICE' as const,
                        reference: o.orderNumber,
                        description: `Meat order (${o.paymentMode}) · Delivery ${o.deliveryDate}`,
                        debitKes: o.totalKes,
                        creditKes: 0,
                        status: o.status.toUpperCase(),
                    })),
                ...clientDebts
                    .filter((d) => d.customerId === customerId)
                    .map((d) => ({
                        id: `dbt-${d.id}`,
                        date: d.createdAt,
                        type: 'DEBT' as const,
                        reference: d.debtCode,
                        description: `${d.description} (${d.referenceCode} · Due ${d.dueDate})`,
                        debitKes: d.amountKes,
                        creditKes: 0,
                        status: d.status.toUpperCase(),
                    })),
                ...payments
                    .filter((p) => p.customerId === customerId)
                    .map((p) => ({
                        id: `pay-${p.id}`,
                        date: p.recordedAt,
                        type: 'PAYMENT' as const,
                        reference: p.receiptNumber,
                        description: `${p.method.toUpperCase()} (${p.referenceCode})${p.note ? ` · ${p.note}` : ''}`,
                        debitKes: 0,
                        creditKes: p.amountKes,
                        status: 'COMPLETED',
                    })),
            ].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

            let running = 0;
            const filtered = rawLines
                .filter((l) => {
                    const d = l.date.slice(0, 10);
                    if (fromDate && d < fromDate) {
                        running += l.debitKes - l.creditKes;
                        return false;
                    }
                    if (toDate && d > toDate) return false;
                    return true;
                })
                .map((l) => {
                    running += l.debitKes - l.creditKes;
                    return { ...l, runningBalanceKes: running };
                });

            const curBal = cust?.currentBalance ?? running;
            const ov = cust?.overdueDays ?? 0;
            return {
                customerId,
                statementLines: filtered,
                totalDebitsKes: filtered.reduce((s, l) => s + l.debitKes, 0),
                totalCreditsKes: filtered.reduce((s, l) => s + l.creditKes, 0),
                closingBalanceKes: curBal,
                aging: {
                    currentKes: ov <= 0 ? Math.max(0, curBal) : 0,
                    days1to30Kes: ov >= 1 && ov <= 30 ? Math.max(0, curBal) : 0,
                    days31to60Kes: ov >= 31 && ov <= 60 ? Math.max(0, curBal) : 0,
                    over60Kes: ov > 60 ? Math.max(0, curBal) : 0,
                },
                openDebts: clientDebts.filter((d) => d.customerId === customerId && d.status !== 'completed'),
            };
        },
        [clientDebts, customers, orders, payments, sessionMode]
    );

    const recordSupplierPaymentDemo = useCallback(
        (input: RecordSupplierPaymentInput): ActionResult => {
            if (role !== 'finance') {
                return { ok: false, message: 'Only Finance can record supplier payments.' };
            }
            if (input.sourceType === 'ACCOUNT') {
                return {
                    ok: false,
                    message: 'In-app account payments require a Supplier Payment Money Request with Director approval.',
                };
            }
            const po = purchaseOrders.find((p) => p.id === input.poId);
            if (!po) return { ok: false, message: 'Purchase Order not found.' };
            const amount = Number(input.amountKes.toFixed(2));
            if (!(amount > 0)) return { ok: false, message: 'Enter a valid amount.' };
            const paymentCode = `SPAY-2026-${String(100 + supplierPayments.length).padStart(4, '0')}`;
            const nextPaid = Number(((po.paidKes ?? 0) + amount).toFixed(2));
            const deliveredVal = po.receivedValueKes ?? grns.filter((g) => g.poId === po.id).reduce((s, g) => s + g.totalValueKes, 0);
            const wf = resolveLpoStatus(po);
            const shouldClose = wf === 'GOODS_RECEIVED' && nextPaid + 0.01 >= (deliveredVal > 0 ? deliveredVal : po.totalKes);
            setSupplierPayments((prev) => [
                {
                    id: makeId('spay'),
                    paymentCode,
                    amountKes: amount,
                    paymentDate: new Date(input.paymentDate).toISOString(),
                    paymentMethod: input.paymentMethod,
                    paymentReference: input.paymentReference.trim().toUpperCase(),
                    sourceType: 'EXTERNAL',
                    sourceAccountName: 'Paid Outside System',
                    notes: input.notes ?? null,
                    recordedById: roleMeta.userName,
                    recordedByName: roleMeta.userName,
                    supplierId: po.supplierId,
                    poId: po.id,
                    supplierInvoiceId: input.supplierInvoiceId ?? null,
                    createdAt: new Date().toISOString(),
                },
                ...prev,
            ]);
            setPurchaseOrders((prev) =>
                prev.map((x) =>
                    x.id === po.id
                        ? {
                            ...x,
                            paidKes: nextPaid,
                            ...(shouldClose ? { workflowStatus: 'CLOSED_PAID' as const } : {}),
                        }
                        : x
                )
            );
            setSuppliers((prev) =>
                prev.map((s) =>
                    s.id === po.supplierId
                        ? { ...s, payableBalanceKes: Number((s.payableBalanceKes - amount).toFixed(2)) }
                        : s
                )
            );
            pushToast({
                tone: 'success',
                title: `${paymentCode} Recorded Outside System`,
                description: `${formatKes(amount)} (${input.paymentMethod} ${input.paymentReference})`,
            });
            return { ok: true, message: paymentCode };
        },
        [grns, purchaseOrders, pushToast, role, roleMeta.userName, supplierPayments.length]
    );

    const closePoShortDemo = useCallback(
        (poId: string, reason: string): ActionResult => {
            const po = purchaseOrders.find((p) => p.id === poId);
            if (!po) return { ok: false, message: 'Purchase Order not found.' };
            const deliveredVal = grns.filter((g) => g.poId === po.id).reduce((s, g) => s + g.totalValueKes, 0);
            const alreadySettled = (po.paidKes ?? 0) + 0.01 >= deliveredVal && deliveredVal > 0;
            const nextWf = alreadySettled ? ('CLOSED_PAID' as const) : ('GOODS_RECEIVED' as const);
            setPurchaseOrders((prev) =>
                prev.map((x) =>
                    x.id === poId
                        ? {
                            ...x,
                            workflowStatus: nextWf,
                            status: 'received',
                            receivedValueKes: deliveredVal,
                            shortClosedAt: new Date().toISOString(),
                            shortClosedByName: roleMeta.userName,
                            shortCloseReason: reason,
                        }
                        : x
                )
            );
            pushToast({ tone: 'warning', title: `Short Delivery Closed (${po.poNumber})`, description: reason });
            return { ok: true, message: po.poNumber };
        },
        [grns, purchaseOrders, pushToast, roleMeta.userName]
    );

    const updateGrnDetailsDemo = useCallback(
        (input: UpdateGrnDetailsInput): ActionResult => {
            if (role !== 'store') return { ok: false, message: 'Only Store can update GRN intake notes.' };
            setGrns((prev) =>
                prev.map((g) =>
                    g.id === input.grnId
                        ? {
                            ...g,
                            ...(input.receivedDate ? { receivedDate: input.receivedDate } : {}),
                            ...(input.deliveryNoteNumber ? { deliveryNoteNumber: input.deliveryNoteNumber } : {}),
                            ...(input.condition ? { condition: input.condition } : {}),
                            ...(input.conditionNotes !== undefined ? { conditionNotes: input.conditionNotes } : {}),
                        }
                        : g
                )
            );
            return { ok: true, message: 'GRN details updated.' };
        },
        [role]
    );

    const sendGrnToProcurementDemo = useCallback(
        (grnId: string): ActionResult => {
            if (role !== 'store') return { ok: false, message: 'Only Store can send GRNs to Procurement.' };
            const target = grns.find((g) => g.id === grnId);
            if (!target) return { ok: false, message: 'GRN not found.' };
            const po = purchaseOrders.find((p) => p.id === target.poId);
            const sup = suppliers.find((s) => s.id === target.supplierId);
            const now = new Date().toISOString();
            setGrns((prev) =>
                prev.map((g) =>
                    g.id === grnId
                        ? {
                            ...g,
                            grnStatus: 'SENT_TO_PROCUREMENT',
                            sentToProcurementAt: now,
                            sentToProcurementByName: roleMeta.userName,
                            procurementReturnReason: null,
                        }
                        : g
                )
            );
            setNotifications((prev) => [
                {
                    id: makeId('ntf'),
                    targetRole: 'procurement',
                    severity: 'ACTION_REQUIRED',
                    category: 'PURCHASING',
                    actionLabel: 'Check LPO, GRN & Invoice',
                    title: `Step 5: Check GRN ${target.grnNumber} (${po?.poNumber ?? target.poId})`,
                    message: `${roleMeta.userName} (Store) sent ${target.grnNumber} (${formatKg(target.acceptedKg ?? target.totalWeightKg)} accepted, DN #${target.deliveryNoteNumber || '—'}) for ${sup?.name ?? 'Supplier'}. Check LPO, GRN & supplier invoice, then approve or return.`,
                    module: 'purchases',
                    referenceType: 'grn',
                    referenceId: target.id,
                    isRead: false,
                    createdAt: now,
                },
                ...prev,
            ]);
            return { ok: true, message: 'GRN sent to Procurement.' };
        },
        [grns, purchaseOrders, role, roleMeta.userName, suppliers]
    );

    const decideGrnProcurementDemo = useCallback(
        (input: DecideGrnProcurementInput): ActionResult => {
            if (role !== 'procurement') return { ok: false, message: 'Only Procurement can check GRNs.' };
            const target = grns.find((g) => g.id === input.grnId);
            if (!target) return { ok: false, message: 'GRN not found.' };
            const po = purchaseOrders.find((p) => p.id === target.poId);
            const now = new Date().toISOString();
            setGrns((prev) =>
                prev.map((g) =>
                    g.id === input.grnId
                        ? {
                            ...g,
                            grnStatus: input.decision === 'APPROVED' ? 'PROCUREMENT_APPROVED' : 'RETURNED_TO_STORE',
                            procurementCheckedByName: roleMeta.userName,
                            procurementCheckedAt: now,
                            procurementReturnReason: input.decision === 'RETURNED' ? (input.reason ?? '') : null,
                            procurementApprovalNote: input.decision === 'APPROVED' ? (input.comment ?? null) : null,
                            linkedSupplierInvoiceRef: input.supplierInvoiceRef ?? g.linkedSupplierInvoiceRef ?? null,
                            linkedSupplierInvoiceDate: input.invoiceDate ?? g.linkedSupplierInvoiceDate ?? null,
                            linkedInvoiceAmountKes: input.invoiceAmountKes ?? g.linkedInvoiceAmountKes ?? null,
                        }
                        : g
                )
            );
            setNotifications((prev) => [
                input.decision === 'RETURNED'
                    ? {
                        id: makeId('ntf'),
                        targetRole: 'store',
                        severity: 'WARNING',
                        category: 'PURCHASING',
                        actionLabel: 'Fix & Resend GRN',
                        title: `GRN ${target.grnNumber} Returned by Procurement`,
                        message: `${roleMeta.userName} (Procurement) returned ${target.grnNumber}: "${input.reason ?? ''}".`,
                        module: 'stock',
                        referenceType: 'grn',
                        referenceId: target.id,
                        isRead: false,
                        createdAt: now,
                    }
                    : {
                        id: makeId('ntf'),
                        targetRole: 'finance',
                        severity: 'ACTION_REQUIRED',
                        category: 'FINANCE',
                        actionLabel: 'Create Payment Voucher',
                        title: `Step 6: Create Payment Voucher for ${target.grnNumber}`,
                        message: `Procurement (${roleMeta.userName}) checked LPO ${po?.poNumber ?? ''}, GRN ${target.grnNumber}, and Invoice ${input.supplierInvoiceRef ?? ''}. Create a Payment Voucher for accepted goods and send to Admin.`,
                        module: 'purchases',
                        referenceType: 'grn',
                        referenceId: target.id,
                        isRead: false,
                        createdAt: now,
                    },
                ...prev,
            ]);
            return { ok: true, message: input.decision === 'APPROVED' ? 'GRN approved.' : 'GRN returned to Store.' };
        },
        [grns, purchaseOrders, role, roleMeta.userName]
    );

    const createPaymentVoucherDemo = useCallback(
        (input: CreatePaymentVoucherInput): ActionResult => {
            if (role !== 'finance') return { ok: false, message: 'Only Finance can prepare Payment Vouchers.' };
            const grn = grns.find((g) => g.id === input.grnId);
            if (!grn) return { ok: false, message: 'GRN not found.' };
            const po = purchaseOrders.find((p) => p.id === grn.poId);
            const sup = suppliers.find((s) => s.id === grn.supplierId);
            const now = new Date().toISOString();
            const voucherNumber = `PV-2027-${String(paymentVouchers.length + 1).padStart(4, '0')}`;
            const nextVoucher: PaymentVoucher = {
                id: makeId('pv'),
                voucherNumber,
                supplierId: grn.supplierId,
                poId: grn.poId,
                grnId: grn.id,
                supplierInvoiceId: input.supplierInvoiceId ?? grn.linkedSupplierInvoiceId ?? null,
                supplierInvoiceRef: grn.linkedSupplierInvoiceRef ?? null,
                voucherDate: input.voucherDate || getNairobiDateKey(),
                amountKes: Number(input.amountKes.toFixed(2)),
                paymentMethod: input.paymentMethod,
                status: 'PENDING_ADMIN_APPROVAL',
                notes: input.notes ?? null,
                preparedById: role,
                preparedByName: roleMeta.userName,
                preparedAt: now,
                printCount: 0,
                createdAt: now,
            };
            setPaymentVouchers((prev) => [nextVoucher, ...prev]);
            setNotifications((prev) => [
                {
                    id: makeId('ntf'),
                    targetRole: 'admin',
                    severity: 'ACTION_REQUIRED',
                    category: 'FINANCE',
                    actionLabel: 'Approve Payment Voucher',
                    title: `Step 7: Approve Payment Voucher ${voucherNumber}`,
                    message: `Finance (${roleMeta.userName}) created Payment Voucher ${voucherNumber} for ${sup?.name ?? 'Supplier'} (${grn.grnNumber} · ${po?.poNumber ?? ''}) for ${formatKes(nextVoucher.amountKes)}.`,
                    module: 'approvals',
                    referenceType: 'payment_voucher',
                    referenceId: nextVoucher.id,
                    isRead: false,
                    createdAt: now,
                },
                ...prev,
            ]);
            return { ok: true, message: `${voucherNumber} sent to Admin.` };
        },
        [grns, paymentVouchers.length, purchaseOrders, role, roleMeta.userName, suppliers]
    );

    const decidePaymentVoucherDemo = useCallback(
        (voucherId: string, decision: 'APPROVED' | 'REJECTED', reason?: string): ActionResult => {
            if (role !== 'admin') return { ok: false, message: 'Only Admin / Director can approve or reject vouchers.' };
            const voucher = paymentVouchers.find((v) => v.id === voucherId);
            if (!voucher) return { ok: false, message: 'Voucher not found.' };
            const now = new Date().toISOString();
            setPaymentVouchers((prev) =>
                prev.map((v) =>
                    v.id === voucherId
                        ? {
                            ...v,
                            status: decision === 'APPROVED' ? 'ADMIN_APPROVED' : 'REJECTED',
                            approvedByName: decision === 'APPROVED' ? roleMeta.userName : v.approvedByName,
                            approvedAt: decision === 'APPROVED' ? now : v.approvedAt,
                            rejectedByName: decision === 'REJECTED' ? roleMeta.userName : null,
                            rejectedAt: decision === 'REJECTED' ? now : null,
                            rejectionReason: decision === 'REJECTED' ? (reason ?? '') : null,
                        }
                        : v
                )
            );
            setNotifications((prev) => [
                {
                    id: makeId('ntf'),
                    targetRole: 'finance',
                    severity: decision === 'APPROVED' ? 'SUCCESS' : 'WARNING',
                    category: 'FINANCE',
                    actionLabel: decision === 'APPROVED' ? 'Print & Pay Voucher' : 'Create Corrected Voucher',
                    title:
                        decision === 'APPROVED'
                            ? `Step 8: Payment Voucher ${voucher.voucherNumber} Approved by Admin`
                            : `Payment Voucher ${voucher.voucherNumber} Rejected by Admin`,
                    message:
                        decision === 'APPROVED'
                            ? `Admin (${roleMeta.userName}) approved ${voucher.voucherNumber}. Print, stamp, pay outside the system, and record reference.`
                            : `Admin (${roleMeta.userName}) rejected ${voucher.voucherNumber}: "${reason ?? ''}".`,
                    module: 'purchases',
                    referenceType: 'payment_voucher',
                    referenceId: voucher.id,
                    isRead: false,
                    createdAt: now,
                },
                ...prev,
            ]);
            return { ok: true, message: decision === 'APPROVED' ? 'Voucher approved.' : 'Voucher rejected.' };
        },
        [paymentVouchers, role, roleMeta.userName]
    );

    const payPaymentVoucherDemo = useCallback(
        (input: PayPaymentVoucherInput): ActionResult => {
            if (role !== 'finance') return { ok: false, message: 'Only Finance can record external payment.' };
            const voucher = paymentVouchers.find((v) => v.id === input.voucherId);
            if (!voucher) return { ok: false, message: 'Voucher not found.' };
            if (voucher.status !== 'ADMIN_APPROVED') return { ok: false, message: 'Voucher must be Admin approved first.' };
            if (voucher.printCount < 1) return { ok: false, message: 'Print the approved voucher before marking it Paid.' };
            const now = new Date().toISOString();
            const po = purchaseOrders.find((p) => p.id === voucher.poId);
            const poDeliveredKes = grns
                .filter((g) => g.poId === voucher.poId)
                .reduce((s, g) => s + g.totalValueKes, 0);
            const newPaidKes = Number(((po?.paidKes ?? 0) + input.amountKes).toFixed(2));
            const shouldClosePaid =
                po &&
                (resolveLpoStatus(po) === 'GOODS_RECEIVED' || Boolean(po.shortClosedAt)) &&
                poDeliveredKes > 0 &&
                newPaidKes + 0.01 >= poDeliveredKes;

            setPaymentVouchers((prev) =>
                prev.map((v) =>
                    v.id === input.voucherId
                        ? {
                            ...v,
                            status: 'PAID',
                            paidAt: now,
                            paidByName: roleMeta.userName,
                            paidAmountKes: input.amountKes,
                            paidMethod: input.paymentMethod,
                            paymentReference: input.paymentReference,
                        }
                        : v
                )
            );
            setPurchaseOrders((prev) =>
                prev.map((p) =>
                    p.id === voucher.poId
                        ? {
                            ...p,
                            paidKes: newPaidKes,
                            ...(shouldClosePaid
                                ? { workflowStatus: 'CLOSED_PAID', status: 'received', docStatus: 'completed' }
                                : {}),
                        }
                        : p
                )
            );
            setNotifications((prev) => [
                {
                    id: makeId('ntf'),
                    targetRole: 'procurement',
                    severity: 'SUCCESS',
                    category: 'PURCHASING',
                    actionLabel: 'View Paid Voucher',
                    title: `Payment Voucher ${voucher.voucherNumber} Paid`,
                    message: `Finance (${roleMeta.userName}) paid ${formatKes(input.amountKes)} (${input.paymentMethod} Ref: ${input.paymentReference}) under ${voucher.voucherNumber}.`,
                    module: 'purchases',
                    referenceType: 'payment_voucher',
                    referenceId: voucher.id,
                    isRead: false,
                    createdAt: now,
                },
                ...prev,
            ]);
            return { ok: true, message: `${voucher.voucherNumber} marked Paid.` };
        },
        [grns, paymentVouchers, purchaseOrders, role, roleMeta.userName]
    );

    const getSupplierStatement = useCallback(
        async (supplierId: string): Promise<SupplierStatementReport> => {
            if (sessionMode === 'live') {
                return victoriaApi.fetchSupplierStatement(supplierId);
            }
            const supplier = suppliers.find((s) => s.id === supplierId)!;
            const supPos = purchaseOrders.filter((p) => p.supplierId === supplierId);
            const supGrns = grns.filter((g) => g.supplierId === supplierId);
            const supInvs = supplierInvoices.filter((i) => i.supplierId === supplierId);
            const supPays = supplierPayments.filter((p) => p.supplierId === supplierId);
            const orderRows = supPos.map((po) => {
                const poGrns = supGrns.filter((g) => g.poId === po.id);
                const poPays = supPays.filter((p) => p.poId === po.id);
                const deliveredValueKes = poGrns.reduce((s, g) => s + g.totalValueKes, 0);
                const paidKes = Math.max(po.paidKes ?? 0, poPays.reduce((s, p) => s + p.amountKes, 0));
                const wf = resolveLpoStatus(po);
                return {
                    id: po.id,
                    poNumber: po.poNumber,
                    createdAt: po.createdAt,
                    expectedDate: po.expectedDate,
                    branchName: branches.find((b) => b.id === po.destinationBranchId)?.name ?? 'Main',
                    orderedKg: po.items.reduce((s, i) => s + i.orderedKg, 0),
                    receivedKg: poGrns.reduce((s, g) => s + g.totalWeightKg, 0),
                    orderedTotalKes: po.totalKes,
                    deliveredValueKes,
                    paidKes,
                    balanceOwedKes: Number((deliveredValueKes - paidKes).toFixed(2)),
                    workflowStatus: wf,
                    stageLabel: LPO_PLAIN_LABELS[wf],
                    shortClosedAt: po.shortClosedAt ?? null,
                    shortCloseReason: po.shortCloseReason ?? null,
                };
            });
            const rawTx = [
                ...supGrns.map((g) => ({
                    id: `grn-${g.id}`,
                    date: g.receivedAt,
                    type: 'GRN' as const,
                    code: g.grnNumber,
                    poNumber: supPos.find((p) => p.id === g.poId)?.poNumber ?? g.poId,
                    description: `Goods Received (${g.totalWeightKg} kg · ${g.batchCode})`,
                    methodOrChannel: g.qualityGrade,
                    reference: g.batchCode,
                    debitKes: g.totalValueKes,
                    creditKes: 0,
                })),
                ...supPays.map((p) => ({
                    id: `spay-${p.id}`,
                    date: p.paymentDate,
                    type: 'PAYMENT' as const,
                    code: p.paymentCode,
                    poNumber: supPos.find((po) => po.id === p.poId)?.poNumber ?? p.poId,
                    description: p.sourceAccountName ?? 'Paid Outside System',
                    methodOrChannel: p.paymentMethod,
                    reference: p.paymentReference,
                    debitKes: 0,
                    creditKes: p.amountKes,
                })),
            ].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
            let run = 0;
            const transactions = rawTx.map((t) => {
                run = Number((run + t.debitKes - t.creditKes).toFixed(2));
                return { ...t, runningBalanceKes: run };
            });
            const totalDeliveredValueKes = orderRows.reduce((s, r) => s + r.deliveredValueKes, 0);
            const totalPaidKes = orderRows.reduce((s, r) => s + r.paidKes, 0);
            const netPayableKes = Number((totalDeliveredValueKes - totalPaidKes).toFixed(2));
            return {
                supplier,
                summary: {
                    orderCount: orderRows.length,
                    grnCount: supGrns.length,
                    invoiceCount: supInvs.length,
                    paymentCount: supPays.length,
                    totalOrderedKes: orderRows.reduce((s, r) => s + r.orderedTotalKes, 0),
                    totalDeliveredValueKes,
                    totalPaidKes,
                    netPayableKes,
                    advanceCreditKes: Math.max(0, -netPayableKes),
                    pendingApprovalKes: 0,
                },
                orders: orderRows,
                grns: supGrns,
                invoices: supInvs,
                payments: supPays,
                pendingMoneyRequests: [],
                transactions,
            };
        },
        [branches, grns, purchaseOrders, sessionMode, supplierInvoices, supplierPayments, suppliers]
    );

    const getPurchaseStatement = useCallback(
        async (poId: string): Promise<PurchaseStatementReport> => {
            if (sessionMode === 'live') {
                return victoriaApi.fetchPurchaseStatement(poId);
            }
            const po = purchaseOrders.find((p) => p.id === poId)!;
            const supplier = suppliers.find((s) => s.id === po.supplierId)!;
            const poGrns = grns.filter((g) => g.poId === po.id);
            const poVouchers = paymentVouchers.filter((v) => v.poId === po.id);
            const poInvs = supplierInvoices.filter((i) => i.poId === po.id);
            const poPays = supplierPayments.filter((p) => p.poId === po.id);
            const wf = resolveLpoStatus(po);
            const orderedTotalKes = Number(po.totalKes ?? 0);
            const deliveredValueKes = Number(
                poGrns.reduce((s, g) => s + Number(g.totalValueKes ?? 0), 0).toFixed(2)
            );
            const paidKes = Number(
                Math.max(Number(po.paidKes ?? 0), poPays.reduce((s, p) => s + Number(p.amountKes ?? 0), 0)).toFixed(2)
            );
            const balanceOnDeliveredKes = Number((deliveredValueKes - paidKes).toFixed(2));
            const balanceOnOrderedKes = Number((orderedTotalKes - paidKes).toFixed(2));
            const items = po.items.map((item) => {
                const prod = products.find((p) => p.id === item.productId);
                const receivedKg = poGrns
                    .filter((g) => (g.poItemId ?? po.items[0]?.id) === item.id)
                    .reduce((s, g) => s + Number(g.acceptedKg ?? g.totalWeightKg ?? 0), 0);
                return {
                    id: item.id ?? `${po.id}-${item.productId}`,
                    productId: item.productId,
                    productSku: prod?.sku ?? '',
                    productName: prod?.name ?? item.productId,
                    category: prod?.category ?? 'BEEF',
                    unit: prod?.unit ?? 'KG',
                    orderedKg: item.orderedKg,
                    receivedKg,
                    remainingKg: Math.max(0, item.orderedKg - receivedKg),
                    buyingPricePerKg: item.unitCostPerKg,
                    orderedTotalKes: item.lineTotalKes,
                    deliveredValueKes: Number((receivedKg * item.unitCostPerKg).toFixed(2)),
                };
            });
            return {
                generatedAt: new Date().toISOString(),
                purchaseOrder: {
                    id: po.id,
                    poNumber: po.poNumber,
                    createdAt: po.createdAt,
                    expectedDate: po.expectedDate,
                    workflowStatus: wf,
                    stageLabel: LPO_PLAIN_LABELS[wf],
                    createdByName: po.createdBy,
                    financeApprovedByName: po.financeApprovedByName ?? null,
                    managerApprovedByName: po.managerApprovedByName ?? null,
                    directorApprovedByName: po.directorApprovedByName ?? null,
                    releasedToProcurementByName: po.releasedToProcurementByName ?? null,
                    sentToSupplierAt: po.sentToSupplierAt ?? null,
                    supplierDispatchChannel: po.supplierDispatchChannel ?? null,
                    shortClosedAt: po.shortClosedAt ?? null,
                    shortCloseReason: po.shortCloseReason ?? null,
                    notes: po.notes ?? null,
                    branchName: branches.find((b) => b.id === po.destinationBranchId)?.name ?? 'Main',
                    requisitionNumber: stockRequisitions.find((r) => r.id === po.requisitionId)?.reqNumber ?? null,
                },
                supplier: {
                    id: supplier.id,
                    code: supplier.code,
                    name: supplier.name,
                    region: supplier.region,
                    phone: supplier.phone,
                    kraPin: supplier.kraPin ?? null,
                },
                summary: {
                    orderedKg: items.reduce((s, i) => s + i.orderedKg, 0),
                    acceptedKg: poGrns.reduce((s, g) => s + Number(g.acceptedKg ?? g.totalWeightKg ?? 0), 0),
                    rejectedKg: poGrns.reduce((s, g) => s + Number(g.rejectedKg ?? 0), 0),
                    orderedTotalKes,
                    deliveredValueKes,
                    totalBoughtKes: poGrns.length > 0 ? deliveredValueKes : orderedTotalKes,
                    voucheredKes: poVouchers.filter((v) => v.status !== 'REJECTED').reduce((s, v) => s + v.amountKes, 0),
                    paidKes,
                    balanceOnDeliveredKes,
                    balanceOnOrderedKes,
                    balanceKes: poGrns.length > 0 ? balanceOnDeliveredKes : balanceOnOrderedKes,
                    grnCount: poGrns.length,
                    voucherCount: poVouchers.length,
                    paymentCount: poPays.length,
                },
                items,
                grns: poGrns.map((g) => {
                    const poIt = po.items.find((i) => i.id === g.poItemId) ?? po.items[0];
                    const prod = poIt ? products.find((p) => p.id === poIt.productId) : undefined;
                    return {
                        id: g.id,
                        grnNumber: g.grnNumber,
                        receivedDate: g.receivedDate || g.receivedAt.slice(0, 10),
                        receivedAt: g.receivedAt,
                        receivedByName: g.receivedBy,
                        deliveryNoteNumber: g.deliveryNoteNumber || '',
                        condition: g.condition || 'Good',
                        conditionNotes: g.conditionNotes ?? null,
                        coldRoomName: coldRooms.find((c) => c.id === g.coldRoomId)?.name ?? 'Cold Room',
                        productId: poIt?.productId ?? null,
                        productName: prod?.name ?? 'Carcass Lot',
                        unit: prod?.unit ?? 'KG',
                        orderedKg: g.orderedKgSnapshot ?? poIt?.orderedKg ?? g.totalWeightKg,
                        receivedKg: g.totalWeightKg,
                        acceptedKg: g.acceptedKg ?? g.totalWeightKg,
                        rejectedKg: g.rejectedKg ?? 0,
                        buyingPricePerKg: poIt?.unitCostPerKg ?? 0,
                        totalValueKes: g.totalValueKes,
                        batchCode: g.batchCode,
                        grnStatus: g.grnStatus ?? 'RECORDED',
                        grnStageLabel: g.grnStatus ?? 'RECORDED',
                        procurementCheckedByName: g.procurementCheckedByName ?? null,
                        linkedSupplierInvoiceRef: g.linkedSupplierInvoiceRef ?? null,
                        linkedSupplierInvoiceKes: g.linkedInvoiceAmountKes ?? null,
                        printCount: g.printCount ?? 0,
                    };
                }),
                vouchers: poVouchers.map((v) => ({
                    id: v.id,
                    voucherNumber: v.voucherNumber,
                    voucherDate: v.voucherDate,
                    grnId: v.grnId,
                    grnNumber: poGrns.find((g) => g.id === v.grnId)?.grnNumber ?? v.grnId,
                    status: v.status,
                    statusLabel: v.status,
                    amountKes: v.amountKes,
                    acceptedGoodsKes: poGrns.find((g) => g.id === v.grnId)?.totalValueKes ?? v.amountKes,
                    paidAmountKes: v.paidAmountKes ?? null,
                    paymentMethod: v.paymentMethod,
                    paymentDate: v.paidAt ? v.paidAt.slice(0, 10) : null,
                    paymentReference: v.paymentReference ?? null,
                    preparedByName: v.preparedByName,
                    approvedByName: v.approvedByName ?? null,
                    rejectedReason: v.rejectionReason ?? null,
                    paidByName: v.paidByName ?? null,
                    printCount: v.printCount ?? 0,
                })),
                invoices: poInvs,
                payments: poPays.map((p) => ({
                    id: p.id,
                    paymentCode: p.paymentCode,
                    paymentDate: p.paymentDate,
                    amountKes: p.amountKes,
                    paymentMethod: p.paymentMethod,
                    paymentReference: p.paymentReference,
                    sourceType: p.sourceType ?? 'EXTERNAL',
                    sourceAccountName: p.sourceAccountName ?? 'Paid Outside System',
                    voucherNumber: poVouchers.find((v) => v.id === p.paymentVoucherId)?.voucherNumber ?? null,
                    recordedByName: p.recordedByName,
                    notes: p.notes ?? null,
                })),
            };
        },
        [branches, coldRooms, grns, paymentVouchers, products, purchaseOrders, sessionMode, stockRequisitions, supplierInvoices, supplierPayments, suppliers]
    );

    const getCashFlowStatement = useCallback(
        async (fromDate?: string, toDate?: string): Promise<CashFlowStatementReport> => {
            if (sessionMode === 'live') {
                return victoriaApi.fetchCashFlowStatement(fromDate, toDate);
            }
            const inRange = (iso: string) => {
                const d = iso.slice(0, 10);
                if (fromDate && d < fromDate) return false;
                if (toDate && d > toDate) return false;
                return true;
            };
            const rangePays = payments.filter((p) => inRange(p.recordedAt));
            const rangeDailySales = butcheryDailySales.filter(
                (s) => s.status === 'completed' && inRange(s.saleDate)
            );
            const rangeCashTxs = cashTransactions.filter(
                (c) => c.status === 'completed' && inRange(c.createdAt)
            );
            const rangePaidInvs = supplierInvoices.filter(
                (i) => i.status === 'completed' && Boolean(i.paidAt) && inRange(i.paidAt!)
            );
            const rangeExps = expenses.filter((e) => inRange(e.date));

            const customerReceiptsKes = rangePays
                .filter((p) => p.type === 'account_settlement')
                .reduce((s, p) => s + p.amountKes, 0);
            const posQuickSalesKes = rangePays
                .filter((p) => p.type === 'quick_sale')
                .reduce((s, p) => s + p.amountKes, 0);
            const dailySalesCollectionsKes = rangeDailySales.reduce(
                (s, d) => s + d.cashKes + d.mpesaKes + d.bankKes,
                0
            );
            const otherCashInflowsKes = rangeCashTxs
                .filter((c) => c.direction === 'IN' && c.category !== 'BUTCHERY_SALE_REMITTANCE')
                .reduce((s, c) => s + c.amountKes, 0);

            const supplierInvoicesPaidKes = rangePaidInvs.reduce((s, i) => s + i.amountKes, 0);
            const operatingExpensesKes = rangeExps.reduce((s, e) => s + e.amountKes, 0);
            const otherCashOutflowsKes = rangeCashTxs
                .filter((c) => c.direction === 'OUT' && c.category !== 'SUPPLIER_PAYMENT')
                .reduce((s, c) => s + c.amountKes, 0);

            const totalInflowsKes =
                customerReceiptsKes + posQuickSalesKes + dailySalesCollectionsKes + otherCashInflowsKes;
            const totalOutflowsKes =
                supplierInvoicesPaidKes + operatingExpensesKes + otherCashOutflowsKes;

            const entries = [
                ...rangePays.map((p) => ({
                    id: p.id,
                    date: p.recordedAt,
                    direction: 'IN' as const,
                    category: p.type === 'quick_sale' ? 'Quick Counter Sale' : 'Client Settlement',
                    reference: p.receiptNumber,
                    description: `${customers.find((c) => c.id === p.customerId)?.name ?? 'Client'} (${p.referenceCode})`,
                    amountKes: p.amountKes,
                })),
                ...rangeDailySales.map((d) => ({
                    id: d.id,
                    date: d.saleDate,
                    direction: 'IN' as const,
                    category: 'Butchery Daily Sale',
                    reference: d.saleCode,
                    description: `${branches.find((b) => b.id === d.branchId)?.name ?? 'Branch'} counter collections`,
                    amountKes: d.cashKes + d.mpesaKes + d.bankKes,
                })),
                ...rangeCashTxs
                    .filter(
                        (c) => c.category !== 'SUPPLIER_PAYMENT' && c.category !== 'BUTCHERY_SALE_REMITTANCE'
                    )
                    .map((c) => ({
                        id: c.id,
                        date: c.createdAt,
                        direction: c.direction,
                        category: c.category,
                        reference: c.txCode,
                        description: c.description,
                        amountKes: c.amountKes,
                    })),
                ...rangePaidInvs.map((inv) => ({
                    id: inv.id,
                    date: inv.paidAt!,
                    direction: 'OUT' as const,
                    category: 'Supplier Payment',
                    reference: inv.voucherNumber,
                    description: `${suppliers.find((s) => s.id === inv.supplierId)?.name ?? 'Supplier'} (${inv.supplierInvoiceRef})`,
                    amountKes: inv.amountKes,
                })),
                ...rangeExps.map((e) => ({
                    id: e.id,
                    date: e.date,
                    direction: 'OUT' as const,
                    category: e.category,
                    reference: e.code,
                    description: e.description,
                    amountKes: e.amountKes,
                })),
            ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

            return {
                fromDate: fromDate ?? null,
                toDate: toDate ?? null,
                accounts: cashAccounts,
                totalCashKes: cashAccounts.reduce((s, a) => s + a.balanceKes, 0),
                totalInflowsKes,
                totalOutflowsKes,
                netCashFlowKes: totalInflowsKes - totalOutflowsKes,
                breakdown: {
                    customerReceiptsKes,
                    posQuickSalesKes,
                    dailySalesCollectionsKes,
                    otherCashInflowsKes,
                    supplierInvoicesPaidKes,
                    operatingExpensesKes,
                    otherCashOutflowsKes,
                },
                entries,
            };
        },
        [
            branches,
            butcheryDailySales,
            cashAccounts,
            cashTransactions,
            customers,
            expenses,
            payments,
            sessionMode,
            supplierInvoices,
            suppliers,
        ]
    );

    const recordButcheryDailySaleDemo = useCallback(
        (input: CreateButcheryDailySaleInput): ActionResult => {
            const total = input.cashKes + input.mpesaKes + input.bankKes + input.creditKes;
            if (total <= 0) return { ok: false, message: 'Daily sales total must exceed KSh 0.' };
            const canPostDirect = role === 'finance' || role === 'admin';
            const postImmediately = canPostDirect && !input.saveAsDraft && (input.postImmediately ?? true);
            const status = input.saveAsDraft ? 'draft' : postImmediately ? 'completed' : 'pending';
            const now = new Date().toISOString();
            const saleCode = `VB-DSL-2026-${String(101 + butcheryDailySales.length).padStart(4, '0')}`;
            setButcheryDailySales((prev) => [
                {
                    id: makeId('dsl'),
                    saleCode,
                    saleDate: input.saleDate,
                    branchId: input.branchId,
                    status,
                    cashKes: input.cashKes,
                    mpesaKes: input.mpesaKes,
                    bankKes: input.bankKes,
                    creditKes: input.creditKes,
                    totalSalesKes: total,
                    estimatedCogsKes: input.estimatedCogsKes,
                    totalKgSold: input.totalKgSold,
                    receiptsCount: input.receiptsCount,
                    cashAccountId: input.cashAccountId ?? null,
                    notes: input.notes ?? null,
                    recordedById: role,
                    recordedByName: roleMeta.userName,
                    recordedByRole: role,
                    submittedAt: status === 'draft' ? null : now,
                    reviewedByName: postImmediately ? roleMeta.userName : null,
                    reviewedAt: postImmediately ? now : null,
                    createdAt: now,
                },
                ...prev,
            ]);
            const collections = input.cashKes + input.mpesaKes + input.bankKes;
            if (postImmediately && input.cashAccountId && collections > 0) {
                setCashAccounts((prev) =>
                    prev.map((a) =>
                        a.id === input.cashAccountId ? { ...a, balanceKes: a.balanceKes + collections } : a
                    )
                );
            }
            appendAudit({
                module: 'reports',
                action: 'BUTCHERY_DAILY_SALE_RECORDED',
                summary: `Recorded daily sale ${saleCode} (${formatKes(total)}).`,
            });
            pushToast({
                tone: 'success',
                title: `${saleCode} ${postImmediately ? 'Posted' : 'Saved'}`,
                description: `Daily total ${formatKes(total)}`,
            });
            return { ok: true, message: saleCode };
        },
        [appendAudit, butcheryDailySales.length, pushToast, role, roleMeta]
    );

    const submitButcheryDailySaleDemo = useCallback(
        (
            id: string,
            patch?: {
                cashKes?: number;
                mpesaKes?: number;
                bankKes?: number;
                creditKes?: number;
                totalKgSold?: number;
                receiptsCount?: number;
                cashAccountId?: string;
                notes?: string;
            }
        ): ActionResult => {
            const s = butcheryDailySales.find((x) => x.id === id);
            if (!s) return { ok: false, message: 'Daily sale sheet not found.' };
            if (s.status !== 'draft' && s.status !== 'rejected') {
                return { ok: false, message: 'Only Draft or Rejected sheets can be submitted.' };
            }
            const nextCash = patch?.cashKes ?? s.cashKes;
            const nextMpesa = patch?.mpesaKes ?? s.mpesaKes;
            const nextBank = patch?.bankKes ?? s.bankKes;
            const nextCredit = patch?.creditKes ?? s.creditKes;
            const nextTotal = nextCash + nextMpesa + nextBank + nextCredit;
            if (nextTotal <= 0) return { ok: false, message: 'Daily sales total must exceed KSh 0.' };
            const now = new Date().toISOString();
            setButcheryDailySales((prev) =>
                prev.map((x) =>
                    x.id === id
                        ? {
                            ...x,
                            cashKes: nextCash,
                            mpesaKes: nextMpesa,
                            bankKes: nextBank,
                            creditKes: nextCredit,
                            totalSalesKes: nextTotal,
                            totalKgSold: patch?.totalKgSold ?? x.totalKgSold,
                            receiptsCount: patch?.receiptsCount ?? x.receiptsCount,
                            cashAccountId: patch?.cashAccountId ?? x.cashAccountId,
                            notes: patch?.notes ?? x.notes,
                            status: 'pending',
                            submittedAt: now,
                            rejectionReason: null,
                        }
                        : x
                )
            );
            setNotifications((prev) => [
                {
                    id: makeId('ntf'),
                    targetRole: 'finance',
                    title: `Daily Sale ${s.saleCode} Submitted`,
                    message: `${roleMeta.userName} submitted ${formatKes(nextTotal)} daily butchery sales to Finance & Accounts.`,
                    module: 'reports',
                    referenceType: 'butchery_sale',
                    referenceId: id,
                    isRead: false,
                    createdAt: now,
                },
                ...prev,
            ]);
            return { ok: true, message: `${s.saleCode} submitted.` };
        },
        [butcheryDailySales, roleMeta]
    );

    const decideButcheryDailySaleDemo = useCallback(
        (
            id: string,
            decision: 'APPROVED' | 'REJECTED' | 'SENT_BACK',
            rejectionReason?: string
        ): ActionResult => {
            if (role !== 'finance' && role !== 'admin' && role !== 'ops') {
                return { ok: false, message: 'Only Finance & Accounts (or CEO/Manager backup) can decide.' };
            }
            const s = butcheryDailySales.find((x) => x.id === id);
            if (!s || s.status !== 'pending') return { ok: false, message: 'Not waiting for approval.' };
            if ((decision === 'REJECTED' || decision === 'SENT_BACK') && (!rejectionReason || rejectionReason.trim().length < 3)) {
                return { ok: false, message: 'Write a clear reason (at least 3 letters) so Cashier knows what to fix.' };
            }
            const now = new Date().toISOString();
            const nextStatus =
                decision === 'APPROVED' ? 'completed' : decision === 'SENT_BACK' ? 'draft' : 'rejected';
            setButcheryDailySales((prev) =>
                prev.map((x) =>
                    x.id === id
                        ? {
                            ...x,
                            status: nextStatus,
                            reviewedByName: roleMeta.userName,
                            reviewedAt: now,
                            rejectionReason: decision === 'APPROVED' ? null : rejectionReason!.trim(),
                        }
                        : x
                )
            );
            const col = s.cashKes + s.mpesaKes + s.bankKes;
            if (decision === 'APPROVED' && s.cashAccountId && col > 0) {
                setCashAccounts((prev) =>
                    prev.map((a) => (a.id === s.cashAccountId ? { ...a, balanceKes: a.balanceKes + col } : a))
                );
            }
            return { ok: true, message: s.saleCode };
        },
        [butcheryDailySales, role, roleMeta]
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
                pendingMfaChallenge,
                freshRecoveryCodes,
                clearFreshRecoveryCodes,
                loginToLiveServer,
                submitMfaCode,
                cancelMfaChallenge,
                logoutToDemo,
                lockScreen,
                unlockScreen,
                changeOwnPassword,
                updateOwnPin,
                resetUserPassword,
                adminResetUserPin,
                adminResetUser2fa,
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
                inactiveCustomers,
                orders,
                processingRuns,
                suppliers,
                purchaseOrders,
                grns,
                supplierReturns,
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
                stockRequisitions,
                productionRequests,
                storeMovements,
                notifications,
                latestIncomingNotification,
                incomingNotificationQueue,
                dismissIncomingNotification,
                notificationSoundMuted,
                toggleNotificationSound,
                browserAlertsEnabled,
                browserAlertPermission,
                toggleBrowserAlerts,
                cashAccounts,
                cashSummary,
                supplierInvoices,
                supplierPayments,
                paymentVouchers,
                cashTransactions,
                clientDebts,
                butcheryDailySales,
                customerSpecialPrices,
                invoices,
                creditNotes,
                moneyRequests,
                pendingDirectorApprovalCount,
                todayHandover,
                teamHandoversToday,
                guidedFocus,
                openGuidedTask,
                clearGuidedFocus,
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
                getEffectiveProductPrice,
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
                recordSupplierReturn: liveWrap(
                    (input: RecordSupplierReturnInput): ActionResult => {
                        if (role !== 'store' && !roleMeta.canReturnSupplierOnArrival) {
                            return {
                                ok: false,
                                message: 'Only the Store Manager has rights to return spoilt or bad goods on arrival.',
                            };
                        }
                        const po = purchaseOrders.find((p) => p.id === input.poId);
                        if (!po) return { ok: false, message: 'Purchase Order not found.' };
                        const supId = input.supplierId ?? po.supplierId;
                        const sup = suppliers.find((s) => s.id === supId);
                        const num = `RTS-2027-${String(supplierReturns.length + 1).padStart(4, '0')}`;
                        const totalReturnedKg = Number(
                            input.items.reduce((s, i) => s + Number(i.returnedKg ?? 0), 0).toFixed(3)
                        );
                        const totalReturnedPieces = input.items.reduce(
                            (s, i) => s + Math.round(Number(i.returnedPieces ?? 0)),
                            0
                        );
                        const estimatedValueKes = input.items.reduce(
                            (s, i) => s + Math.round(Number(i.returnedKg ?? 0) * Number(i.unitCostPerKg ?? 0)),
                            0
                        );
                        const nowIso = new Date().toISOString();
                        const newRet: SupplierReturn = {
                            id: makeId('sret'),
                            returnNumber: num,
                            poId: po.id,
                            poNumber: po.poNumber,
                            supplierId: supId,
                            supplierName: sup?.name,
                            supplierCode: sup?.code,
                            grnId: input.grnId ?? null,
                            grnNumber: null,
                            branchId: po.destinationBranchId,
                            deliveryNoteNumber: input.deliveryNoteNumber ?? '',
                            returnDate: input.returnDate ?? nowIso.slice(0, 10),
                            tempAtInspectionC: input.tempAtInspectionC ?? 1.7,
                            inspectionReason: input.inspectionReason,
                            conditionNotes: input.conditionNotes,
                            totalReturnedKg,
                            totalReturnedPieces,
                            estimatedValueKes,
                            returnedById: 'demo-store',
                            returnedByName: roleMeta.userName,
                            returnedAt: nowIso,
                            lines: input.items.map((ln, idx) => ({
                                id: makeId(`sretl-${idx}`),
                                poItemId: ln.poItemId ?? null,
                                productId: ln.productId,
                                returnedKg: ln.returnedKg,
                                returnedPieces: ln.returnedPieces ?? 0,
                                unitCostPerKg: ln.unitCostPerKg ?? 0,
                                lineValueKes: Math.round(ln.returnedKg * (ln.unitCostPerKg ?? 0)),
                                itemConditionNote: ln.itemConditionNote ?? null,
                            })),
                        };
                        setSupplierReturns((prev) => [newRet, ...prev]);
                        pushToast({
                            tone: 'warning',
                            title: `Returned to Supplier (${num})`,
                            description: `${totalReturnedKg} kg spoilt/bad goods returned to ${sup?.name ?? 'supplier'}. Zero stock or payable added.`,
                        });
                        return { ok: true, message: num };
                    },
                    (input) => victoriaApi.recordSupplierReturn(input),
                    'Spoilt / Bad Goods Returned to Supplier (Zero Stock & Payable Added)'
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
                            ...(input.allocations && input.allocations.length > 0
                                ? { allocations: input.allocations }
                                : {}),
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
                addCustomer: async (input: AddCustomerInput) => {
                    if (sessionMode !== 'live') {
                        return addCustomer(input);
                    }
                    setIsSyncingApi(true);
                    try {
                        const res = await victoriaApi.addCustomer({
                            name: input.name.trim(),
                            ...(input.customerType ? { customerType: input.customerType } : {}),
                            ...(input.tier ? { tier: mapTierToApi(input.tier) } : {}),
                            ...(input.location !== undefined || input.city !== undefined
                                ? { location: (input.location ?? input.city ?? '').trim() }
                                : {}),
                            ...(input.route ? { route: input.route.trim() } : {}),
                            ...(input.deliveryAddress !== undefined
                                ? { deliveryAddress: input.deliveryAddress.trim() || null }
                                : {}),
                            ...(input.contactPerson !== undefined
                                ? { contactPerson: input.contactPerson.trim() || null }
                                : {}),
                            ...(input.branchId ? { branchId: input.branchId } : {}),
                            ...(input.phone !== undefined ? { phone: input.phone.trim() } : {}),
                            ...(input.email?.trim() ? { email: input.email.trim().toLowerCase() } : {}),
                            ...(input.kraPin?.trim() ? { kraPin: input.kraPin.trim().toUpperCase() } : {}),
                            ...(input.paymentTermsDays !== undefined
                                ? { paymentTermsDays: input.paymentTermsDays }
                                : {}),
                            ...(input.creditLimit !== undefined
                                ? { creditLimitKes: input.creditLimit }
                                : {}),
                        });
                        const fresh = await victoriaApi.fetchBootstrap();
                        applyBootstrapState(fresh);
                        const mapped = mapApiCustomer(res.customer);
                        pushToast({
                            tone: 'success',
                            title: 'Customer Saved',
                            description: `${mapped.name} (${mapped.customerType || 'Customer'}) added.`,
                        });
                        return { ok: true, message: mapped.name, customer: mapped };
                    } catch (err) {
                        const errMsg = err instanceof Error ? err.message : 'Unable to save customer.';
                        pushToast({
                            tone: 'danger',
                            title: 'Could Not Save Customer',
                            description: errMsg,
                        });
                        return { ok: false, message: errMsg };
                    } finally {
                        setIsSyncingApi(false);
                    }
                },
                updateCustomerProfile: async (input: UpdateCustomerProfileInput) =>
                    runLiveMutation(
                        () =>
                            victoriaApi.updateCustomerProfile(input.customerId, {
                                ...(input.name !== undefined ? { name: input.name } : {}),
                                ...(input.customerType !== undefined
                                    ? { customerType: input.customerType }
                                    : {}),
                                ...(input.tier !== undefined ? { tier: mapTierToApi(input.tier) } : {}),
                                ...(input.phone !== undefined ? { phone: input.phone } : {}),
                                ...(input.email !== undefined ? { email: input.email } : {}),
                                ...(input.kraPin !== undefined ? { kraPin: input.kraPin } : {}),
                                ...(input.location !== undefined
                                    ? { location: input.location }
                                    : input.city !== undefined
                                        ? { city: input.city }
                                        : {}),
                                ...(input.contactPerson !== undefined
                                    ? { contactPerson: input.contactPerson }
                                    : {}),
                                ...(input.deliveryAddress !== undefined
                                    ? { deliveryAddress: input.deliveryAddress }
                                    : {}),
                                ...(input.route !== undefined ? { route: input.route } : {}),
                                ...(input.branchId !== undefined ? { branchId: input.branchId } : {}),
                                ...(input.paymentTermsDays !== undefined
                                    ? { paymentTermsDays: input.paymentTermsDays }
                                    : {}),
                                ...(input.creditLimitKes !== undefined
                                    ? { creditLimitKes: input.creditLimitKes }
                                    : {}),
                                ...(input.active !== undefined ? { active: input.active } : {}),
                            }),
                        input.active === false
                            ? 'Customer Deactivated'
                            : input.active === true
                                ? 'Customer Reactivated'
                                : 'Customer Updated'
                    ),
                addOrderItems: async (input: AddOrderItemsInput) =>
                    runLiveMutation(
                        () =>
                            victoriaApi.addOrderItems(input.orderId, {
                                lines: input.lines,
                                ...(input.notes?.trim() ? { notes: input.notes.trim() } : {}),
                            }),
                        'Added Items to Existing Order'
                    ),
                generateInvoiceFromOrder: async (
                    orderId: string,
                    opts?: { issueDate?: string; paymentTermsDays?: number; notes?: string }
                ): Promise<ActionResult & { invoice?: SalesInvoice }> => {
                    if (sessionMode !== 'live') {
                        return { ok: false, message: 'Live server connection required to issue invoices.' };
                    }
                    setIsSyncingApi(true);
                    try {
                        const res = await victoriaApi.generateInvoiceFromOrder(orderId, opts);
                        const fresh = await victoriaApi.fetchBootstrap();
                        applyBootstrapState(fresh);
                        pushToast({
                            tone: 'success',
                            title: res.invoice.isSupplementary
                                ? `Supplementary Invoice ${res.invoice.invoiceNumber} Issued`
                                : `Invoice ${res.invoice.invoiceNumber} Issued`,
                            description: `Due ${String(res.invoice.dueDate).slice(0, 10)} (${res.invoice.paymentTermsDays}d terms)`,
                        });
                        return { ok: true, message: res.invoice.invoiceNumber, invoice: res.invoice };
                    } catch (err) {
                        const msg = err instanceof Error ? err.message : 'Unable to generate invoice.';
                        pushToast({ tone: 'danger', title: 'Invoice Blocked', description: msg });
                        return { ok: false, message: msg };
                    } finally {
                        setIsSyncingApi(false);
                    }
                },
                issueCreditNote: async (
                    invoiceId: string,
                    amountKes: number,
                    reason: string,
                    vatKes?: number
                ) =>
                    runLiveMutation(
                        () => victoriaApi.issueCreditNote(invoiceId, { amountKes, vatKes, reason }),
                        'Credit Note Issued'
                    ),
                cancelInvoice: async (invoiceId: string, reason: string) =>
                    runLiveMutation(
                        () => victoriaApi.cancelInvoice(invoiceId, reason),
                        'Invoice Cancelled'
                    ),
                submitInvoiceToEtims: async (invoiceId: string) =>
                    runLiveMutation(
                        () => victoriaApi.submitInvoiceToEtims(invoiceId),
                        'eTIMS Invoice Synced'
                    ),
                updateProductItem: async (input: UpdateProductItemInput) =>
                    runLiveMutation(
                        () =>
                            victoriaApi.updateProductItem(input.productId, {
                                ...(input.name !== undefined ? { name: input.name } : {}),
                                ...(input.unit !== undefined ? { unit: input.unit.toUpperCase() } : {}),
                                ...(input.unitWeightKg !== undefined
                                    ? { unitWeightKg: input.unitWeightKg }
                                    : {}),
                                ...(input.reorderLevelKg !== undefined
                                    ? { reorderLevelKg: input.reorderLevelKg }
                                    : {}),
                                ...(input.taxCategory !== undefined
                                    ? { taxCategory: input.taxCategory }
                                    : {}),
                                ...(input.etimsItemCode !== undefined
                                    ? { etimsItemCode: input.etimsItemCode }
                                    : {}),
                                ...(input.reason ? { reason: input.reason } : {}),
                            }),
                        'Product Item Updated'
                    ),
                setCustomerSpecialPrice: async (input: SetCustomerSpecialPriceInput) =>
                    runLiveMutation(
                        () =>
                            victoriaApi.upsertCustomerSpecialPrice({
                                customerId: input.customerId,
                                productId: input.productId,
                                unitPriceKes: input.unitPriceKes,
                                ...(input.reason ? { reason: input.reason } : {}),
                            }),
                        input.unitPriceKes === null
                            ? 'Client Special Price Cleared'
                            : 'Client Special Price Saved'
                    ),
                createMoneyRequest: async (
                    input: CreateMoneyRequestInput
                ): Promise<ActionResult & { moneyRequest?: MoneyRequestItem }> => {
                    if (sessionMode !== 'live') {
                        return { ok: false, message: 'Live server connection required for money requests.' };
                    }
                    setIsSyncingApi(true);
                    try {
                        const res = await victoriaApi.createMoneyRequest(input);
                        const fresh = await victoriaApi.fetchBootstrap();
                        applyBootstrapState(fresh);
                        pushToast({
                            tone: 'warning',
                            title:
                                input.requestType === 'LPO_TOPUP'
                                    ? `Top-Up Request ${res.moneyRequest.requestNumber} Submitted (Not Added Yet)`
                                    : `Approval Request ${res.moneyRequest.requestNumber} Submitted`,
                            description:
                                input.requestType === 'LPO_TOPUP'
                                    ? 'LPO Budget balance is STILL unchanged. Next: Director approves in Pending Approvals -> Finance clicks Execute.'
                                    : 'No money balance changed yet. Waiting for Director approval & Finance execution.',
                        });
                        return {
                            ok: true,
                            message: res.moneyRequest.requestNumber,
                            moneyRequest: res.moneyRequest,
                        };
                    } catch (err) {
                        const msg = err instanceof Error ? err.message : 'Unable to submit request.';
                        pushToast({ tone: 'danger', title: 'Request Blocked', description: msg });
                        return { ok: false, message: msg };
                    } finally {
                        setIsSyncingApi(false);
                    }
                },
                decideMoneyRequest: async (
                    requestId: string,
                    decision: 'APPROVED' | 'REJECTED',
                    rejectionReason?: string
                ) =>
                    runLiveMutation(
                        () => victoriaApi.decideMoneyRequest(requestId, decision, rejectionReason),
                        decision === 'APPROVED'
                            ? 'Request Approved (Ready for Finance Execution)'
                            : 'Request Rejected'
                    ),
                executeMoneyRequest: async (
                    requestId: string,
                    opts?: { paymentReference?: string; note?: string }
                ) =>
                    runLiveMutation(
                        () => victoriaApi.executeMoneyRequest(requestId, opts),
                        'Money Request Executed & Posted to Ledger'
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
                toggleSupplierStatus: liveWrap(
                    toggleSupplierStatusDemo,
                    (supplierId, active, reason) =>
                        victoriaApi.toggleSupplierStatus(supplierId, active, reason),
                    'Supplier Status Updated'
                ),
                removeSupplier: liveWrap(
                    removeSupplierDemo,
                    (supplierId, reason) => victoriaApi.removeSupplier(supplierId, reason),
                    'Supplier Updated'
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
                            ...(input.username?.trim()
                                ? { username: input.username.trim().toLowerCase() }
                                : {}),
                            email: input.email,
                            phone: input.phone,
                            password: input.password ?? '',
                            role: input.role.toUpperCase(),
                            branchId: input.branchId,
                            ...(input.customerId ? { customerId: input.customerId } : {}),
                        }),
                    'Staff Account Created'
                ),
                updateStaffName: async (
                    userId: string,
                    nextName: string,
                    nextUsername?: string | null
                ) => {
                    if (sessionMode !== 'live') {
                        return updateStaffNameDemo(userId, nextName, nextUsername);
                    }
                    setIsSyncingApi(true);
                    try {
                        const normalizedUsername =
                            nextUsername === undefined
                                ? undefined
                                : nextUsername === null || !nextUsername.trim()
                                    ? null
                                    : nextUsername.trim().toLowerCase();
                        const res = await victoriaApi.updateStaffName(
                            userId,
                            nextName.trim(),
                            normalizedUsername
                        );
                        const fresh = await victoriaApi.fetchBootstrap();
                        applyBootstrapState(fresh);
                        if (liveUser && liveUser.id === userId) {
                            setLiveUser((prev) =>
                                prev
                                    ? {
                                        ...prev,
                                        name: res.user.name,
                                        username:
                                            res.user.username !== undefined
                                                ? res.user.username
                                                : (prev.username ?? null),
                                    }
                                    : prev
                            );
                        }
                        pushToast({
                            tone: 'success',
                            title: 'User Profile Updated',
                            description: res.message,
                        });
                        return { ok: true, message: res.message };
                    } catch (err) {
                        const errMsg =
                            err instanceof Error ? err.message : 'Unable to update user profile.';
                        pushToast({
                            tone: 'danger',
                            title: 'Could Not Update User Profile',
                            description: errMsg,
                        });
                        return { ok: false, message: errMsg };
                    } finally {
                        setIsSyncingApi(false);
                    }
                },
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
                    (approvalId, decision, rejectionReason) =>
                        victoriaApi.decideApproval(approvalId, decision, rejectionReason),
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
                createRequisition: liveWrap(
                    createRequisitionDemo,
                    (input) => victoriaApi.createRequisition(input),
                    'Stock Requisition Saved'
                ),
                addItemsToRequisition: liveWrap(
                    addItemsToRequisitionDemo,
                    (input) =>
                        victoriaApi.addItemsToRequisition(input.requisitionId, {
                            title: input.title,
                            notes: input.notes,
                            items: input.items,
                        }),
                    'Items Added to Requisition Sheet'
                ),
                submitRequisition: liveWrap(
                    submitRequisitionDemo,
                    (requisitionId, patch) => victoriaApi.submitRequisition(requisitionId, patch),
                    'Sent to Procurement — Please Wait'
                ),
                decideRequisition: liveWrap(
                    decideRequisitionDemo,
                    (requisitionId, decision, rejectionReason, comment) =>
                        victoriaApi.decideRequisition(requisitionId, decision, rejectionReason, comment),
                    'Request Decision Saved'
                ),
                submitShiftHandover: liveWrap(
                    submitShiftHandoverDemo,
                    (input) => victoriaApi.submitShiftHandover(input),
                    'Your Day Is Finished — Sent to Manager'
                ),
                issueToProduction: liveWrap(
                    issueToProductionDemo,
                    (input) => victoriaApi.issueToProduction(input),
                    'Supplies Issued to Production'
                ),
                dispatchStoreToButchery: liveWrap(
                    (_input: DispatchStoreToButcheryInput): ActionResult => ({
                        ok: false,
                        message: 'Connect to live server to dispatch to butcheries.',
                    }),
                    (input) => victoriaApi.dispatchStoreToButchery(input),
                    'Dispatched to Butchery — Waiting for Confirmation'
                ),
                dispatchStoreToOrder: liveWrap(
                    (_input: DispatchStoreToOrderInput): ActionResult => ({
                        ok: false,
                        message: 'Connect to live server to dispatch to customer orders.',
                    }),
                    (input) => victoriaApi.dispatchStoreToOrder(input),
                    'Dispatched for Customer Order — Waiting for Delivery Receipt'
                ),
                recordPersonalUse: liveWrap(
                    (_input: PersonalUseMovementInput): ActionResult => ({
                        ok: false,
                        message: 'Connect to live server to record personal use issues.',
                    }),
                    (input) => victoriaApi.recordPersonalUse(input),
                    'Personal Use Logged & Stock Updated'
                ),
                sendFromButchery: liveWrap(
                    (_input: SendFromButcheryInput): ActionResult => ({
                        ok: false,
                        message: 'Connect to live server to send stock from Butchery.',
                    }),
                    (input) => victoriaApi.sendFromButchery(input),
                    'Butchery Transfer Sent — Waiting for Confirmation'
                ),
                releaseButcheryMovementToOrder: liveWrap(
                    (_input: ReleaseButcheryToOrderInput): ActionResult => ({
                        ok: false,
                        message: 'Connect to live server to release received Butchery stock to an order.',
                    }),
                    (input) =>
                        victoriaApi.releaseButcheryMovementToOrder(input.movementId, {
                            targetOrderId: input.targetOrderId,
                            notes: input.notes,
                        }),
                    'Released Against Client Order'
                ),
                createProductionRequest: liveWrap(
                    (_input: CreateProductionRequestInput): ActionResult => ({
                        ok: false,
                        message: 'Connect to live server to raise a Production request.',
                    }),
                    (input) => victoriaApi.createProductionRequest(input),
                    'Stock Request Sent to Store — Please Wait'
                ),
                resubmitProductionRequest: liveWrap(
                    (_input: ResubmitProductionRequestInput): ActionResult => ({
                        ok: false,
                        message: 'Connect to live server to resubmit a Production request.',
                    }),
                    (input) =>
                        victoriaApi.resubmitProductionRequest(input.requestId, {
                            requestedKg: input.requestedKg,
                            purpose: input.purpose,
                            neededBy: input.neededBy,
                            notes: input.notes,
                        }),
                    'Updated Stock Request Re-Sent to Store'
                ),
                decideProductionRequest: liveWrap(
                    (_input: DecideProductionRequestInput): ActionResult => ({
                        ok: false,
                        message: 'Connect to live server to review Production requests.',
                    }),
                    (input) =>
                        victoriaApi.decideProductionRequest(input.requestId, {
                            decision: input.decision,
                            approvedKg: input.approvedKg,
                            reason: input.reason,
                            comment: input.comment,
                        }),
                    'Production Request Decision Saved'
                ),
                sendFromProduction: liveWrap(
                    sendFromProductionDemo,
                    (input) => victoriaApi.sendFromProduction(input),
                    'Production Handover Sent — Waiting for Confirmation'
                ),
                receiveStoreMovement: liveWrap(
                    (
                        movementId: string,
                        toColdRoomId?: string,
                        notes?: string,
                        _options?: ReceiveStoreMovementOptions
                    ): ActionResult => receiveStoreMovementDemo(movementId, toColdRoomId, notes),
                    (movementId, toColdRoomId, notes, options) =>
                        victoriaApi.receiveStoreMovement(movementId, {
                            toColdRoomId,
                            notes,
                            ...(options ?? {}),
                        }),
                    'Transfer Receipt Confirmed'
                ),
                rejectStoreMovement: liveWrap(
                    rejectStoreMovementDemo,
                    (movementId, rejectionReason) =>
                        victoriaApi.rejectStoreMovement(movementId, rejectionReason),
                    'Transfer Rejected & Returned'
                ),
                markNotificationRead: markNotificationReadAction,
                markAllNotificationsRead: markAllNotificationsReadAction,
                submitPurchaseOrder: liveWrap(
                    submitPurchaseOrderDemo,
                    (input) => victoriaApi.submitPurchaseOrder(input.poId, input),
                    'LPO Submitted to Finance & Accounts'
                ),
                decidePurchaseOrder: liveWrap(
                    decidePurchaseOrderDemo,
                    (poId, decision, rejectionReason, comment) =>
                        victoriaApi.decidePurchaseOrder(poId, decision, rejectionReason, comment),
                    'LPO Decision Recorded'
                ),
                releasePurchaseOrder: liveWrap(
                    releasePurchaseOrderDemo,
                    (poId, comment) => victoriaApi.releasePurchaseOrder(poId, comment),
                    'LPO Released Back to Procurement'
                ),
                printApprovedPurchaseOrder: liveWrap(
                    printApprovedPurchaseOrderDemo,
                    (poId, supplierId) => victoriaApi.verifyPoPrintable(poId, supplierId),
                    'Approved LPO Ready to Print'
                ),
                sendPoToSupplier: liveWrap(
                    sendPoToSupplierDemo,
                    (poId, channel, supplierId) =>
                        victoriaApi.sendPoToSupplier(poId, channel, supplierId),
                    'LPO Sent to Supplier'
                ),
                uploadSupplierInvoice: liveWrap(
                    uploadSupplierInvoiceDemo,
                    (input) => victoriaApi.uploadSupplierInvoice(input.poId, input),
                    'Supplier Invoice Saved'
                ),
                submitSupplierInvoice: liveWrap(
                    submitSupplierInvoiceDemo,
                    (invoiceId, patch) => victoriaApi.submitSupplierInvoice(invoiceId, patch),
                    'Supplier Bill Sent to Finance — Please Wait'
                ),
                decideSupplierInvoice: liveWrap(
                    decideSupplierInvoiceDemo,
                    (invoiceId, decision, rejectionReason, comment) =>
                        victoriaApi.decideSupplierInvoice(invoiceId, decision, rejectionReason, comment),
                    'Payment Approval Decision Recorded'
                ),
                paySupplierInvoice: liveWrap(
                    paySupplierInvoiceDemo,
                    (input) =>
                        victoriaApi.paySupplierInvoice(input.invoiceId, {
                            cashAccountId: input.cashAccountId,
                            paymentMethod: input.paymentMethod,
                            paymentReference: input.paymentReference,
                            note: input.note,
                        }),
                    'Supplier Invoice Paid & Ledger Updated'
                ),
                recordSupplierPayment: liveWrap(
                    recordSupplierPaymentDemo,
                    (input) =>
                        victoriaApi.recordSupplierPayment(input.poId, {
                            sourceType: input.sourceType,
                            cashAccountId: input.cashAccountId,
                            amountKes: input.amountKes,
                            paymentDate: input.paymentDate,
                            paymentMethod: input.paymentMethod,
                            paymentReference: input.paymentReference,
                            supplierInvoiceId: input.supplierInvoiceId,
                            notes: input.notes,
                        }),
                    'Supplier Payment Recorded'
                ),
                closePoShort: liveWrap(
                    closePoShortDemo,
                    (poId, reason) => victoriaApi.closePoShort(poId, reason),
                    'Short Delivery Closed'
                ),
                receiveGrnBalance: liveWrap(
                    (_input: ReceiveGrnBalanceInput): ActionResult => ({
                        ok: false,
                        message: 'Connect to live server to receive GRN balance.',
                    }),
                    (input) =>
                        victoriaApi.receiveGrnBalance(input.grnId, {
                            coldRoomId: input.coldRoomId,
                            items: input.items,
                            receivedDate: input.receivedDate,
                            deliveryNoteNumber: input.deliveryNoteNumber,
                            condition: input.condition,
                            conditionNotes: input.conditionNotes,
                            tempAtIntakeC: input.tempAtIntakeC,
                            qualityGrade: input.qualityGrade,
                            qualityPassed: input.qualityPassed,
                            expiryDate: input.expiryDate,
                            isPartialDelivery: input.isPartialDelivery,
                        }),
                    'GRN Balance Received & Stocked Under Same GRN'
                ),
                updateGrnDetails: liveWrap(
                    updateGrnDetailsDemo,
                    (input) =>
                        victoriaApi.updateGrnDetails(input.grnId, {
                            receivedDate: input.receivedDate,
                            deliveryNoteNumber: input.deliveryNoteNumber,
                            condition: input.condition,
                            conditionNotes: input.conditionNotes,
                        }),
                    'GRN Details Updated'
                ),
                printGrn: async (grnId: string) => {
                    if (sessionMode === 'live') {
                        let meta: { isCopy?: boolean; printCount?: number } = {};
                        const res = await runLiveMutation(async () => {
                            const r = await victoriaApi.printGrn(grnId);
                            meta = { isCopy: r.isCopy, printCount: r.printCount };
                            return r;
                        }, 'GRN Print Recorded');
                        return { ...res, ...meta };
                    }
                    const current = grns.find((g) => g.id === grnId);
                    const nextCount = (current?.printCount ?? 0) + 1;
                    setGrns((prev) =>
                        prev.map((g) => (g.id === grnId ? { ...g, printCount: nextCount } : g))
                    );
                    return { ok: true, message: 'Printed', isCopy: nextCount > 1, printCount: nextCount };
                },
                sendGrnToProcurement: liveWrap(
                    sendGrnToProcurementDemo,
                    (grnId) => victoriaApi.sendGrnToProcurement(grnId),
                    'GRN Sent to Procurement'
                ),
                decideGrnProcurement: liveWrap(
                    decideGrnProcurementDemo,
                    (input) =>
                        victoriaApi.decideGrnProcurement(input.grnId, {
                            decision: input.decision,
                            reason: input.reason,
                            mismatchReason: input.mismatchReason,
                            comment: input.comment,
                            supplierInvoiceId: input.supplierInvoiceId,
                            supplierInvoiceRef: input.supplierInvoiceRef,
                            invoiceDate: input.invoiceDate,
                            invoiceAmountKes: input.invoiceAmountKes,
                        }),
                    'Procurement GRN Check Recorded'
                ),
                resolveGrnMismatch: liveWrap(
                    (_input: ResolveGrnMismatchInput): ActionResult => ({
                        ok: false,
                        message: 'Connect to live server to resolve GRN invoice mismatch.',
                    }),
                    (input) =>
                        victoriaApi.resolveGrnMismatch(input.grnId, {
                            supplierInvoiceRef: input.supplierInvoiceRef,
                            invoiceDate: input.invoiceDate,
                            invoiceAmountKes: input.invoiceAmountKes,
                            resolutionNote: input.resolutionNote,
                            approveNow: input.approveNow,
                        }),
                    'GRN Mismatch Resolved & Payment Unblocked'
                ),
                createPaymentVoucher: liveWrap(
                    createPaymentVoucherDemo,
                    (input) => victoriaApi.createPaymentVoucher(input),
                    'Payment Voucher Sent to Admin'
                ),
                decidePaymentVoucher: liveWrap(
                    decidePaymentVoucherDemo,
                    (voucherId, decision, reason) =>
                        victoriaApi.decidePaymentVoucher(voucherId, decision, reason),
                    'Payment Voucher Decision Recorded'
                ),
                printPaymentVoucher: async (voucherId: string) => {
                    if (sessionMode === 'live') {
                        let meta: { isCopy?: boolean; printCount?: number } = {};
                        const res = await runLiveMutation(async () => {
                            const r = await victoriaApi.printPaymentVoucher(voucherId);
                            meta = { isCopy: r.isCopy, printCount: r.printCount };
                            return r;
                        }, 'Payment Voucher Print Logged');
                        return { ...res, ...meta };
                    }
                    const current = paymentVouchers.find((v) => v.id === voucherId);
                    const nextCount = (current?.printCount ?? 0) + 1;
                    setPaymentVouchers((prev) =>
                        prev.map((v) => (v.id === voucherId ? { ...v, printCount: nextCount } : v))
                    );
                    return { ok: true, message: 'Printed', isCopy: nextCount > 1, printCount: nextCount };
                },
                payPaymentVoucher: liveWrap(
                    payPaymentVoucherDemo,
                    (input) =>
                        victoriaApi.payPaymentVoucher(input.voucherId, {
                            amountKes: input.amountKes,
                            paymentDate: input.paymentDate,
                            paymentMethod: input.paymentMethod,
                            paymentReference: input.paymentReference,
                            notes: input.notes,
                        }),
                    'Voucher Paid & Supplier Balance Updated'
                ),
                getPurchaseStatement,
                getSupplierStatement,
                recordCashTransaction: liveWrap(
                    recordCashTransactionDemo,
                    (input) => victoriaApi.recordCashTransaction(input),
                    'Cash Register Entry Saved'
                ),
                submitCashTransaction: liveWrap(
                    submitCashTransactionDemo,
                    (id, patch) => victoriaApi.submitCashTransaction(id, patch),
                    'Cash Entry Sent to Finance & Accounts'
                ),
                decideCashTransaction: liveWrap(
                    decideCashTransactionDemo,
                    (id, decision, rejectionReason) =>
                        victoriaApi.decideCashTransaction(id, decision, rejectionReason),
                    'Money In / Out Decision Recorded'
                ),
                recordClientDebt: liveWrap(
                    recordClientDebtDemo,
                    (input) =>
                        victoriaApi.recordClientDebt(input.customerId, {
                            branchId: input.branchId,
                            referenceCode: input.referenceCode,
                            description: input.description,
                            amountKes: input.amountKes,
                            dueDate: input.dueDate,
                        }),
                    'Client Debt Recorded'
                ),
                settleClientDebt: liveWrap(
                    settleClientDebtDemo,
                    (input) =>
                        victoriaApi.settleClientDebt(input.customerId, input.debtId, {
                            amountKes: input.amountKes,
                            cashAccountId: input.cashAccountId,
                            method: input.method,
                            referenceCode: input.referenceCode,
                            note: input.note,
                        }),
                    'Client Debt Settlement Recorded'
                ),
                getCustomerStatement,
                logCustomerReminder: liveWrap(
                    logCustomerReminderDemo,
                    (customerId, channel, note) =>
                        victoriaApi.logCustomerReminder(customerId, channel, note),
                    'Payment Reminder Logged'
                ),
                getCashFlowStatement,
                recordButcheryDailySale: liveWrap(
                    recordButcheryDailySaleDemo,
                    (input) => victoriaApi.recordButcheryDailySale(input),
                    'Butchery Daily Sale Saved'
                ),
                submitButcheryDailySale: liveWrap(
                    submitButcheryDailySaleDemo,
                    (id, patch) => victoriaApi.submitButcheryDailySale(id, patch),
                    'Daily Sale Submitted for Review'
                ),
                decideButcheryDailySale: liveWrap(
                    decideButcheryDailySaleDemo,
                    (id, decision, rejectionReason) =>
                        victoriaApi.decideButcheryDailySale(id, decision, rejectionReason),
                    'Daily Sale Decision Recorded'
                ),
                resetDemoData,
            };
        },
        [
            acknowledgeColdRoomReadingDemo,
            activeDocument,
            activeModule,
            addCustomer,
            addItemsToRequisitionDemo,
            addProduct,
            addStaffUser,
            addSupplier,
            advanceOrderStatus,
            approvals,
            assignDispatch,
            auditLog,
            branches,
            butcheryDailySales,
            cashAccounts,
            cashSummary,
            cashTransactions,
            closePoShortDemo,
            createPaymentVoucherDemo,
            changeOwnPassword,
            clearGuidedFocus,
            clientDebts,
            closeDocument,
            coldRoomReadings,
            coldRooms,
            customerSpecialPrices,
            getEffectiveProductPrice,
            invoices,
            creditNotes,
            moneyRequests,
            paymentVouchers,
            pendingDirectorApprovalCount,
            createOrder,
            createPurchaseOrder,
            createQuickSale,
            createRequisitionDemo,
            customers,
            inactiveCustomers,
            decideButcheryDailySaleDemo,
            decideCashTransactionDemo,
            decideGrnProcurementDemo,
            decidePaymentVoucherDemo,
            decidePurchaseOrderDemo,
            decideRequisitionDemo,
            decideSupplierInvoiceDemo,
            deliveries,
            dismissIncomingNotification,
            dismissToast,
            expenses,
            getAvailableStockKg,
            getBranch,
            getCashFlowStatement,
            getColdRoom,
            getCustomer,
            getCustomerStatement,
            getOrder,
            getProduct,
            getPurchaseStatement,
            getSupplier,
            getSupplierStatement,
            getTotalStockKg,
            grns,
            guidedFocus,
            adminResetUserPin,
            adminResetUser2fa,
            authSession,
            cancelMfaChallenge,
            clearFreshRecoveryCodes,
            freshRecoveryCodes,
            pendingMfaChallenge,
            submitMfaCode,
            browserAlertPermission,
            browserAlertsEnabled,
            deviceTrustMeta,
            incomingNotificationQueue,
            isAuthChecking,
            isLoginModalOpen,
            isSwitchingRole,
            isSyncingApi,
            issueToProductionDemo,
            latestIncomingNotification,
            liveUser,
            lockScreen,
            logCustomerReminderDemo,
            loginToLiveServer,
            logoutToDemo,
            markAllNotificationsReadAction,
            markNotificationReadAction,
            matchMpesaC2bDemo,
            mpesaC2bInbox,
            mpesaRequests,
            notificationSoundMuted,
            notifications,
            openDocument,
            openGuidedTask,
            orderGuideItems,
            orders,
            payPaymentVoucherDemo,
            paySupplierBalance,
            paySupplierInvoiceDemo,
            payments,
            pnlSummary,
            processingRuns,
            printApprovedPurchaseOrderDemo,
            products,
            productionRequests,
            purchaseOrders,
            pushToast,
            queryMpesaStkStatusDemo,
            receiveStoreMovementDemo,
            recordButcheryDailySaleDemo,
            recordCashTransactionDemo,
            recordClientDebtDemo,
            recordExpense,
            recordGoodsReceived,
            recordOrderCatchWeightDemo,
            recordPayment,
            recordProcessingRun,
            recordSupplierPaymentDemo,
            recordWastage,
            reconcileStockBatch,
            refreshLiveData,
            rejectStoreMovementDemo,
            releasePurchaseOrderDemo,
            resetDemoData,
            resetUserPassword,
            resolveApproval,
            role,
            roleMeta,
            runLiveMutation,
            saveCustomerOrderGuideDemo,
            sendFromProductionDemo,
            sendGrnToProcurementDemo,
            sendMpesaStkPushDemo,
            sessionMode,
            setActiveModule,
            setRole,
            settleClientDebtDemo,
            removeSupplierDemo,
            simulateIncomingMpesaC2bDemo,
            simulateMpesaCallbackDemo,
            staffUsers,
            stockBatches,
            stockRequisitions,
            storeMovements,
            submitButcheryDailySaleDemo,
            submitCashTransactionDemo,
            submitPurchaseOrderDemo,
            submitRequisitionDemo,
            submitShiftHandoverDemo,
            submitSupplierInvoiceDemo,
            sendPoToSupplierDemo,
            supplierInvoices,
            supplierPayments,
            supplierReturns,
            suppliers,
            teamHandoversToday,
            theme,
            toasts,
            todayHandover,
            toggleBrowserAlerts,
            toggleNotificationSound,
            toggleStaffActive,
            toggleSupplierStatusDemo,
            toggleTheme,
            unlockScreen,
            updateStaffNameDemo,
            updateColdRoomTelemetry,
            updateCustomerCreditLimit,
            updateDeliveryStatus,
            updateGrnDetailsDemo,
            updateOwnPin,
            updateProductPrices,
            uploadSupplierInvoiceDemo,
            wastageAdjustments,
        ]
    );

    void mapOrderStatusToApi;
    void mapDeliveryStatusToApi;

    return (
        <VictoriaStoreContext.Provider value={value}>{children}</VictoriaStoreContext.Provider>
    );
}

