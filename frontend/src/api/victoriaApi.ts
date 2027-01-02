import type {
  AccountingBooksResponse,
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
  DocumentStatus,
  ExpenseCategory,
  ExpenseRecord,
  GoodsReceivedNote,
  GrnWorkflowStatus,
  InvoiceWorkflowStatus,
  LpoWorkflowStatus,
  ModuleId,
  MoneyRequestItem,
  MoneyRequestType,
  MonthlyItemProfitResponse,
  MpesaC2bTransactionItem,
  MpesaStkRequestItem,
  Order,
  OrderStatus,
  PaymentMode,
  PaymentRecord,
  PaymentVoucher,
  PaymentVoucherStatus,
  PnlSummaryReport,
  ProcessingRun,
  Product,
  ProductCategory,
  ProductionStockRequest,
  PurchaseOrder,
  PurchaseOrderStatus,
  PurchaseStatementReport,
  FinanceItemsPricesResponse,
  FinancePurchasesTrackingResponse,
  NotificationCategory,
  NotificationSeverity,
  RequisitionWorkflowStatus,
  RoleId,
  RoleNotification,
  SalesInvoice,
  SellingUnit,
  ShiftHandover,
  StaffUser,
  StockBatch,
  StockRequisition,
  StoreMovement,
  StoreMovementType,
  Supplier,
  SupplierInvoice,
  SupplierPayment,
  SupplierReturn,
  SupplierReturnReason,
  SupplierStatementReport,
  SupplyCategory,
  SupplyEquipment,
  SupplyFuelLog,
  SupplyGrn,
  SupplyItem,
  SupplyLpo,
  SupplyOverviewResponse,
  SupplyPaymentVoucher,
  SupplyRecordType,
  SupplyRepairJob,
  SupplyRequisition,
  SupplySpendReport,
  SupplyVendor,
  WastageAdjustment,
} from '../types/domain';

const configuredApiUrl = (import.meta.env.VITE_API_URL as string | undefined)?.trim();
const API_BASE =
  configuredApiUrl &&
    !(
      import.meta.env.PROD &&
      /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(configuredApiUrl)
    )
    ? configuredApiUrl.replace(/\/+$/, '')
    : '/api';

let csrfTokenCache: string | null = null;

function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${escaped}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

export function clearClientCsrfCache() {
  csrfTokenCache = null;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly details?: Record<string, unknown>;

  constructor(
    status: number,
    message: string,
    code?: string,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

interface ApiAuthHandlers {
  onLocked?: (err: ApiError) => void;
  onUnauthorized?: (err: ApiError) => void;
}

let apiAuthHandlers: ApiAuthHandlers = {};

export function setApiAuthHandlers(handlers: ApiAuthHandlers) {
  apiAuthHandlers = handlers;
}

export interface LiveAuthUser {
  id: string;
  name: string;
  username?: string | null;
  email: string;
  phone: string;
  role: string;
  customerId?: string | null;
  branch: { id: string; code: string; name: string; city: string };
  usingDefaultPassword?: boolean;
  hasPin?: boolean;
  totpEnabled?: boolean;
  requiresMfa?: boolean;
  pinUpdatedAt?: string | null;
}

export interface MfaChallengeResponse {
  mfaRequired: true;
  mfaMode: 'VERIFY' | 'ENROLL';
  challengeToken: string;
  manualKey?: string;
  qrCodeDataUrl?: string;
  userHint: { name: string; email: string; role: string };
}

export interface AuthSessionInfo {
  id: string;
  isLocked: boolean;
  lockedAt: string | null;
  lockedReason: 'MANUAL' | 'IDLE_TIMEOUT' | 'manual' | 'idle' | null;
  lastActivityAt: string;
  expiresAt: string;
}

export interface DeviceTrustMeta {
  hasPin: boolean;
  pinUpdatedAt: string | null;
  deviceTrusted: boolean;
  requiresPasswordToday: boolean;
  pinBlockedUntilPassword: boolean;
  pinFailedAttempts: number;
  pinAttemptsRemaining: number;
  canUsePinNow: boolean;
}

export interface AuthSessionResponse {
  user: LiveAuthUser;
  session: AuthSessionInfo;
  trustMeta: DeviceTrustMeta;
  csrfToken: string;
  recoveryCodes?: string[];
  usedRecoveryCode?: boolean;
  remainingRecoveryCodes?: number;
}

export type LoginApiResponse = AuthSessionResponse | MfaChallengeResponse;

export interface NotificationFeedResponse {
  notifications: RoleNotification[];
  unreadCount: number;
  unreadByCategory: Record<string, number>;
  hasPerUserTracking: boolean;
  serverTime: string;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapServerNotification(n: any): RoleNotification {
  return {
    id: n.id,
    targetRole: mapServerRole(n.targetRole),
    severity: (n.severity as NotificationSeverity | undefined) ?? undefined,
    category: (n.category as NotificationCategory | undefined) ?? undefined,
    actionLabel: n.actionLabel ?? null,
    actorName: n.actorName ?? null,
    branchId: n.branchId ?? null,
    title: n.title,
    message: n.message,
    module: n.module as ModuleId,
    referenceType: n.referenceType,
    referenceId: n.referenceId,
    isRead: Boolean(n.isRead),
    readAt: n.readAt ?? undefined,
    createdAt: n.createdAt,
  };
}

export interface ApiBootstrapState {
  branches: Branch[];
  coldRooms: ColdRoom[];
  products: Product[];
  stockBatches: StockBatch[];
  customers: Customer[];
  inactiveCustomers?: Customer[];
  orders: Order[];
  processingRuns: ProcessingRun[];
  suppliers: Supplier[];
  purchaseOrders: PurchaseOrder[];
  grns: GoodsReceivedNote[];
  supplierReturns: SupplierReturn[];
  wastageAdjustments: WastageAdjustment[];
  deliveries: DeliveryDispatch[];
  payments: PaymentRecord[];
  mpesaRequests: MpesaStkRequestItem[];
  mpesaC2bInbox: MpesaC2bTransactionItem[];
  expenses: ExpenseRecord[];
  staffUsers: StaffUser[];
  approvals: ApprovalRequest[];
  auditLog: AuditEntry[];
  orderGuideItems: CustomerOrderGuideItem[];
  coldRoomReadings: ColdRoomReading[];
  stockRequisitions: StockRequisition[];
  productionRequests: ProductionStockRequest[];
  storeMovements: StoreMovement[];
  notifications: RoleNotification[];
  cashAccounts: CashAccount[];
  cashSummary: AccountCashSummary | null;
  supplierInvoices: SupplierInvoice[];
  supplierPayments: SupplierPayment[];
  paymentVouchers: PaymentVoucher[];
  cashTransactions: CashTransaction[];
  clientDebts: ClientDebt[];
  butcheryDailySales: ButcheryDailySale[];
  customerSpecialPrices: CustomerSpecialPrice[];
  invoices: SalesInvoice[];
  creditNotes: CreditNoteItem[];
  moneyRequests: MoneyRequestItem[];
  pendingDirectorApprovalCount: number;
  todayHandover: ShiftHandover | null;
  teamHandoversToday: ShiftHandover[];
}

async function ensureCsrfToken(): Promise<string | null> {
  const fromCookie = readCookie('vb_csrf');
  if (fromCookie) {
    csrfTokenCache = fromCookie;
    return fromCookie;
  }
  if (csrfTokenCache) return csrfTokenCache;

  try {
    const res = await fetch(`${API_BASE}/auth/csrf`, {
      method: 'GET',
      credentials: 'include',
    });
    const data = (await res.json().catch(() => ({}))) as { csrfToken?: string };
    const refreshed = readCookie('vb_csrf') || data.csrfToken || null;
    if (refreshed) csrfTokenCache = refreshed;
    return refreshed;
  } catch {
    return null;
  }
}

export async function apiRequest<T>(
  path: string,
  init: RequestInit = {},
  hasRetriedCsrf = false
): Promise<T> {
  const method = (init.method ?? 'GET').toUpperCase();
  const isMutation = !['GET', 'HEAD', 'OPTIONS'].includes(method);
  const csrfToken = isMutation ? await ensureCsrfToken() : readCookie('vb_csrf') || csrfTokenCache;

  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(isMutation && csrfToken ? { 'X-CSRF-Token': csrfToken } : {}),
      ...(init.headers ?? {}),
    },
  });

  const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (typeof payload.csrfToken === 'string' && payload.csrfToken) {
    csrfTokenCache = payload.csrfToken;
  }

  if (!res.ok) {
    const errObj = (payload.error as Record<string, unknown> | undefined) ?? {};
    const code = typeof errObj.code === 'string' ? errObj.code : undefined;
    let msg =
      (typeof errObj.message === 'string' ? errObj.message : undefined) ||
      `Request failed (${res.status})`;

    if (
      (msg === 'Request validation failed' || msg === 'Action request validation failed') &&
      errObj.details &&
      typeof errObj.details === 'object' &&
      !Array.isArray(errObj.details)
    ) {
      const labelMap: Record<string, string> = {
        customerId: 'Customer',
        branchId: 'Dispatch Branch',
        deliveryDate: 'Delivery Date',
        paymentMode: 'Payment Mode',
        lines: 'Order Items',
        productId: 'Product',
        quantityUnits: 'Quantity',
        unitPriceKes: 'Price per kg',
        standardCostPerKg: 'Standard Cost',
        tierPrices: 'Tier Prices',
        creditLimitKes: 'Credit Limit',
        paymentTermsDays: 'Credit Days',
        customerType: 'Customer Type',
        contactPerson: 'Contact Person',
        deliveryAddress: 'Delivery Address',
        location: 'Location',
        city: 'Location',
        username: 'Login Username',
        receivedWeightKg: 'Received Quantity (kg)',
        acceptedKg: 'Accepted Quantity (kg)',
        rejectedKg: 'Rejected Quantity (kg)',
        receivedDate: 'Delivery Date',
        deliveryNoteNumber: 'Delivery Note Number',
        condition: 'Delivery Condition',
        supplierInvoiceRef: 'Supplier Invoice Number',
        amountKes: 'Amount (KSh)',
        paymentReference: 'Payment Reference',
        paymentDate: 'Payment Date',
        paymentMethod: 'Payment Method',
        reason: 'Reason',
        categoryId: 'Category',
        reorderLevel: 'Reorder Level',
        openingQty: 'Opening Quantity',
        exactLocation: 'Exact Location',
        suppliesWhat: 'What They Supply',
        recipientName: 'Issued To (Recipient)',
        department: 'Department',
        litres: 'Litres',
        pricePerLitreKes: 'Price per Litre (KSh)',
        vehicleOrMachine: 'Vehicle or Machine',
        faultDescription: 'Fault Description',
        equipmentId: 'Equipment',
        vendorId: 'Supplier / Place',
        receiptNumber: 'Receipt Number',
        sourceAccountId: 'Company Account',
      };
      const fieldHints = Object.entries(errObj.details as Record<string, unknown>)
        .flatMap(([field, issues]) => {
          if (!Array.isArray(issues) || issues.length === 0) return [];
          const label = labelMap[field] ?? field;
          return [`${label}: ${String(issues[0])}`];
        })
        .slice(0, 3);
      if (fieldHints.length > 0) {
        msg = `Request validation failed — Fix ${fieldHints.join('; ')}`;
      }
    }

    if (!hasRetriedCsrf && isMutation && res.status === 403 && code === 'CSRF_INVALID') {
      csrfTokenCache = null;
      const refreshed = await ensureCsrfToken();
      if (refreshed) {
        return apiRequest<T>(path, init, true);
      }
    }

    const apiErr = new ApiError(res.status, msg, code, errObj);
    if (res.status === 423 || code === 'SESSION_LOCKED') {
      apiAuthHandlers.onLocked?.(apiErr);
    } else if (
      res.status === 401 &&
      (code === 'AUTH_REQUIRED' ||
        code === 'UNAUTHORIZED' ||
        code === 'SESSION_INVALID' ||
        code === 'SESSION_EXPIRED' ||
        code === 'SESSION_REVOKED' ||
        (!code && !path.startsWith('/auth/')))
    ) {
      apiAuthHandlers.onUnauthorized?.(apiErr);
    }
    throw apiErr;
  }
  return payload as T;
}

export function mapOptionalServerRole(role: string | null | undefined): RoleId | null {
  if (!role) return null;
  const lower = role.toLowerCase();
  if (
    lower === 'admin' ||
    lower === 'ops' ||
    lower === 'finance' ||
    lower === 'procurement' ||
    lower === 'cashier' ||
    lower === 'store' ||
    lower === 'production' ||
    lower === 'butchery_salesperson' ||
    lower === 'client'
  ) {
    return lower;
  }
  return null;
}

export function mapServerRole(role: string): RoleId {
  return mapOptionalServerRole(role) ?? 'ops';
}

export function mapTierToApi(tier: CustomerTier): string {
  return tier.toUpperCase();
}

export function mapPaymentModeToApi(mode: PaymentMode): string {
  return mode.toUpperCase();
}

export function mapOrderStatusToApi(status: OrderStatus): string {
  return status.toUpperCase();
}

export function mapDeliveryStatusToApi(status: DeliveryStatus): string {
  return status.toUpperCase();
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function mapApiCustomer(c: any): Customer {
  return {
    id: c.id,
    code: c.code,
    name: c.name,
    customerType: c.customerType ?? undefined,
    tier: String(c.tier ?? 'CORPORATE_HOTEL').toLowerCase() as CustomerTier,
    city: c.city ?? '',
    route: c.route ?? '',
    contactPerson: c.contactPerson ?? null,
    branchId: c.branchId,
    phone: c.phone ?? '',
    email: c.email ?? null,
    deliveryAddress: c.deliveryAddress ?? null,
    kraPin: c.kraPin || '',
    paymentTermsDays:
      c.paymentTermsDays !== null && c.paymentTermsDays !== undefined
        ? Number(c.paymentTermsDays)
        : null,
    creditLimit: Number(c.creditLimitKes ?? 0),
    currentBalance: Number(c.currentBalanceKes ?? 0),
    overdueDays: Number(c.overdueDays ?? 0),
    active: c.active !== false,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function mapBootstrapResponse(raw: Record<string, any>): ApiBootstrapState {
  const branches: Branch[] = (raw.branches ?? []).map((b: any) => ({
    id: b.id,
    code: b.code,
    name: b.name,
    city: b.city,
    isCentralPlant: Boolean(b.isCentralPlant),
    retailStatus: b.retailStatus ?? b.butcheryConfig?.retailStatus ?? (b.isCentralPlant ? 'PLANT_ONLY' : 'ACTIVE'),
    isMainButchery: Boolean(b.isMainButchery ?? b.butcheryConfig?.isMainButchery),
    address: b.address,
    manager: b.managerName,
    phone: b.phone,
  }));

  const coldRooms: ColdRoom[] = (raw.coldRooms ?? []).map((cr: any) => ({
    id: cr.id,
    branchId: cr.branchId,
    name: cr.name,
    zoneType: String(cr.zoneType).toLowerCase() as ColdRoom['zoneType'],
    targetTempC: Number(cr.targetTempC),
    currentTempC: Number(cr.currentTempC),
    humidityPct: Number(cr.humidityPct),
    capacityKg: Number(cr.capacityKg),
    status: cr.status === 'attention' ? 'attention' : 'optimal',
    sensorPulseOk: true,
    active: cr.active !== false,
    isStoreHub: Boolean(cr.isStoreHub),
  }));

  const products: Product[] = (raw.products ?? []).map((p: any) => {
    const tierPrices: Record<CustomerTier, number> = {
      internal_branch: 0,
      key_supermarket: 0,
      corporate_hotel: 0,
      small_butchery: 0,
    };
    for (const tp of p.tierPrices ?? []) {
      const k = String(tp.tier).toLowerCase() as CustomerTier;
      tierPrices[k] = Number(tp.priceKes);
    }
    return {
      id: p.id,
      sku: p.sku,
      name: p.name,
      category: String(p.category).toLowerCase() as ProductCategory,
      isRawInput: Boolean(p.isRawInput),
      unit: String(p.unit).toLowerCase() as SellingUnit,
      unitWeightKg: Number(p.unitWeightKg),
      standardCostPerKg: Number(p.standardCostPerKg ?? 0),
      reorderLevelKg: Number(p.reorderLevelKg),
      taxCategory: p.taxCategory === 'VAT_16' ? 'VAT_16' : 'EXEMPT',
      etimsItemCode: p.etimsItemCode,
      imageUrl: p.imageUrl || '/images/beef-primal.jpg',
      tierPrices,
    };
  });

  const stockBatches: StockBatch[] = (raw.stockBatches ?? []).map((b: any) => ({
    id: b.id,
    batchCode: b.batchCode,
    productId: b.productId,
    branchId: b.branchId,
    coldRoomId: b.coldRoomId,
    initialKg: Number(b.initialKg),
    remainingKg: Number(b.remainingKg),
    reservedKg: Number(b.reservedKg),
    initialPieces: b.initialPieces != null ? Number(b.initialPieces) : 0,
    remainingPieces: b.remainingPieces != null ? Number(b.remainingPieces) : 0,
    reservedPieces: b.reservedPieces != null ? Number(b.reservedPieces) : 0,
    unitCostPerKg: Number(b.unitCostPerKg ?? 0),
    receivedDate: String(b.receivedDate).slice(0, 10),
    expiryDate: String(b.expiryDate).slice(0, 10),
    sourceType: b.sourceType === 'processing' ? 'processing' : 'grn',
    locationStage:
      b.locationStage === 'PRODUCTION'
        ? 'PRODUCTION'
        : b.locationStage === 'BUTCHERY'
          ? 'BUTCHERY'
          : 'STORE',
    qualityGrade: b.qualityGrade,
  }));

  const customers: Customer[] = (raw.customers ?? []).map(mapApiCustomer);
  const inactiveCustomers: Customer[] = (raw.inactiveCustomers ?? []).map(mapApiCustomer);

  const orders: Order[] = (raw.orders ?? []).map((o: any) => ({
    id: o.id,
    orderNumber: o.orderNumber,
    customerId: o.customerId,
    branchId: o.branchId,
    createdByRole: mapServerRole(o.createdBy?.role ?? 'ops'),
    createdByName: o.createdBy?.name ?? 'Staff',
    createdAt: o.createdAt,
    deliveryDate: String(o.deliveryDate).slice(0, 10),
    status: String(o.status).toLowerCase() as OrderStatus,
    paymentMode: String(o.paymentMode).toLowerCase() as PaymentMode,
    items: (o.items ?? []).map((i: any) => ({
      id: i.id,
      productId: i.productId,
      unit: i.unit ? (String(i.unit).toLowerCase() as SellingUnit) : undefined,
      quantityUnits: Number(i.quantity),
      weightKg: Number(i.weightKg),
      orderedWeightKg: i.orderedWeightKg !== null && i.orderedWeightKg !== undefined ? Number(i.orderedWeightKg) : undefined,
      actualWeightKg: i.actualWeightKg !== null && i.actualWeightKg !== undefined ? Number(i.actualWeightKg) : undefined,
      unitPriceKes: Number(i.unitPriceKes),
      lineTotalKes: Number(i.lineTotalKes),
      taxCategory: i.taxCategory === 'VAT_16' ? 'VAT_16' : 'EXEMPT',
      vatKes: Number(i.vatKes),
      isAddition: Boolean(i.isAddition),
      addedAt: i.addedAt ?? undefined,
      addedById: i.addedById ?? null,
      addedByName: i.addedByName ?? null,
      addedByRole: mapOptionalServerRole(i.addedByRole),
      invoiceLine: i.invoiceLine ?? null,
    })),
    invoices: (o.invoices ?? []).map((inv: any) => ({
      id: inv.id,
      invoiceNumber: inv.invoiceNumber,
      isSupplementary: Boolean(inv.isSupplementary),
      status: inv.status,
      issueDate: inv.issueDate,
      dueDate: inv.dueDate,
      totalKes: Number(inv.totalKes),
      paidKes: Number(inv.paidKes ?? 0),
      creditedKes: Number(inv.creditedKes ?? 0),
    })),
    subtotalKes: Number(o.subtotalKes),
    vatKes: Number(o.vatKes),
    totalKes: Number(o.totalKes),
    actualCogsKes:
      o.actualCogsKes !== null && o.actualCogsKes !== undefined
        ? Number(o.actualCogsKes)
        : undefined,
    creditFlagReason: o.creditFlagReason ?? undefined,
    overrideApprovedBy: o.overrideApprovedBy ?? undefined,
    etimsControlCode: o.etimsControlCode ?? undefined,
    catchWeightRecordedAt: o.catchWeightRecordedAt ?? undefined,
    catchWeightByName: o.catchWeightByName ?? undefined,
    notes: o.notes ?? undefined,
  }));

  const processingRuns: ProcessingRun[] = (raw.processingRuns ?? []).map((r: any) => ({
    id: r.id,
    runCode: r.runCode,
    createdAt: r.createdAt,
    operator: r.operatorName,
    coldRoomId: r.coldRoomId,
    inputBatchId: r.inputBatchId,
    inputProductId: r.inputProductId,
    inputWeightKg: Number(r.inputWeightKg),
    inputCostTotalKes: Number(r.inputCostTotalKes),
    outputs: (r.outputs ?? []).map((o: any) => ({
      productId: o.productId,
      outputWeightKg: Number(o.outputWeightKg),
      trayCount: Number(o.trayCount),
      allocatedCostPerKg: Number(o.allocatedCostPerKg),
      allocatedTotalKes: Number(o.allocatedTotalKes),
    })),
    trimWasteKg: Number(r.trimWasteKg),
    shrinkageLossKg: Number(r.shrinkageLossKg),
    yieldPercent: Number(r.yieldPercent),
    notes: r.notes ?? undefined,
  }));

  const suppliers: Supplier[] = (raw.suppliers ?? []).map((s: any) => ({
    id: s.id,
    code: s.code,
    name: s.name,
    region: s.region,
    specialty: s.specialty,
    phone: s.phone,
    kraPin: s.kraPin || '',
    payableBalanceKes: Number(s.payableBalanceKes),
    rating: Number(s.rating),
    active: s.active !== false,
  }));

  const purchaseOrders: PurchaseOrder[] = (raw.purchaseOrders ?? []).map((po: any) => ({
    id: po.id,
    poNumber: po.poNumber,
    supplierId: po.supplierId,
    destinationBranchId: po.destinationBranchId,
    createdAt: po.createdAt,
    expectedDate: String(po.expectedDate).slice(0, 10),
    createdById: po.createdById ?? undefined,
    createdBy: po.createdByName,
    status: String(po.status).toLowerCase() as PurchaseOrderStatus,
    docStatus: po.docStatus ? (String(po.docStatus).toLowerCase() as DocumentStatus) : undefined,
    workflowStatus: po.workflowStatus ? (String(po.workflowStatus) as LpoWorkflowStatus) : undefined,
    requisitionId: po.requisitionId ?? undefined,
    requisitionIds: Array.isArray(po.requisitionIds)
      ? po.requisitionIds.map((id: any) => String(id))
      : po.requisitionId
        ? [String(po.requisitionId)]
        : [],
    submittedAt: po.submittedAt ?? undefined,
    reviewedByName: po.reviewedByName ?? undefined,
    reviewedAt: po.reviewedAt ?? undefined,
    rejectionReason: po.rejectionReason ?? undefined,
    sentToSupplierAt: po.sentToSupplierAt ?? undefined,
    sentToSupplierBy: po.sentToSupplierBy ?? undefined,
    supplierDispatchChannel: po.supplierDispatchChannel ?? undefined,
    supplierDispatches: Array.isArray(po.supplierDispatches) ? po.supplierDispatches : [],
    financeApprovedById: po.financeApprovedById ?? undefined,
    financeApprovedByName: po.financeApprovedByName ?? undefined,
    financeApprovedAt: po.financeApprovedAt ?? undefined,
    financeComment: po.financeComment ?? undefined,
    financeAvailableCashKes:
      po.financeAvailableCashKes !== null && po.financeAvailableCashKes !== undefined
        ? Number(po.financeAvailableCashKes)
        : undefined,
    managerApprovedById: po.managerApprovedById ?? undefined,
    managerApprovedByName: po.managerApprovedByName ?? undefined,
    managerApprovedAt: po.managerApprovedAt ?? undefined,
    managerComment: po.managerComment ?? undefined,
    directorApprovedById: po.directorApprovedById ?? undefined,
    directorApprovedByName: po.directorApprovedByName ?? undefined,
    directorApprovedAt: po.directorApprovedAt ?? undefined,
    directorComment: po.directorComment ?? undefined,
    releasedToProcurementById: po.releasedToProcurementById ?? undefined,
    releasedToProcurementByName: po.releasedToProcurementByName ?? undefined,
    releasedToProcurementAt: po.releasedToProcurementAt ?? undefined,
    printedAt: po.printedAt ?? undefined,
    printedByName: po.printedByName ?? undefined,
    sentBackByName: po.sentBackByName ?? undefined,
    sentBackByRole: mapOptionalServerRole(po.sentBackByRole),
    sentBackAt: po.sentBackAt ?? undefined,
    rejectedByName: po.rejectedByName ?? undefined,
    rejectedByRole: mapOptionalServerRole(po.rejectedByRole),
    rejectedAt: po.rejectedAt ?? undefined,
    items: (po.items ?? []).map((i: any) => ({
      id: i.id,
      productId: i.productId,
      supplierId: i.supplierId ?? null,
      orderedKg: Number(i.orderedKg),
      receivedKg:
        i.receivedKg !== null && i.receivedKg !== undefined ? Number(i.receivedKg) : undefined,
      orderedPieces: i.orderedPieces != null ? Number(i.orderedPieces) : 0,
      receivedPieces: i.receivedPieces != null ? Number(i.receivedPieces) : 0,
      unitCostPerKg: Number(i.unitCostPerKg),
      lineTotalKes: Number(i.lineTotalKes),
    })),
    totalKes: Number(po.totalKes),
    paidKes: po.paidKes !== null && po.paidKes !== undefined ? Number(po.paidKes) : 0,
    receivedValueKes:
      po.receivedValueKes !== null && po.receivedValueKes !== undefined
        ? Number(po.receivedValueKes)
        : 0,
    shortClosedAt: po.shortClosedAt ?? null,
    shortClosedByName: po.shortClosedByName ?? null,
    shortCloseReason: po.shortCloseReason ?? null,
    approvedBy: po.approvedByName ?? undefined,
    notes: po.notes ?? undefined,
  }));

  const grns: GoodsReceivedNote[] = (raw.grns ?? []).map((g: any) => ({
    id: g.id,
    grnNumber: g.grnNumber,
    poId: g.poId,
    poItemId: g.poItemId ?? undefined,
    lines: Array.isArray(g.lines)
      ? g.lines.map((ln: any) => ({
        id: ln.id,
        poItemId: ln.poItemId ?? null,
        productId: ln.productId,
        productName: ln.product?.name ?? ln.productName ?? undefined,
        productSku: ln.product?.sku ?? ln.productSku ?? undefined,
        unit: ln.product?.unit ?? ln.unit ?? undefined,
        orderedKg: Number(ln.orderedKg ?? 0),
        receivedKg: Number(ln.receivedKg ?? 0),
        acceptedKg: Number(ln.acceptedKg ?? 0),
        rejectedKg: Number(ln.rejectedKg ?? 0),
        orderedPieces: Number(ln.orderedPieces ?? 0),
        receivedPieces: Number(ln.receivedPieces ?? 0),
        acceptedPieces: Number(ln.acceptedPieces ?? 0),
        rejectedPieces: Number(ln.rejectedPieces ?? 0),
        unitCostPerKg: Number(ln.unitCostPerKg ?? 0),
        lineValueKes: Number(ln.lineValueKes ?? 0),
        batchCode: ln.batchCode ?? null,
      }))
      : [],
    supplierId: g.supplierId,
    coldRoomId: g.coldRoomId,
    receivedAt: g.receivedAt,
    receivedDate: g.receivedDate ? String(g.receivedDate).slice(0, 10) : String(g.receivedAt).slice(0, 10),
    receivedBy: g.receivedByName,
    recordedById: g.recordedById ?? null,
    qualityPassed: Boolean(g.qualityPassed),
    qualityGrade: g.qualityGrade,
    tempAtIntakeC: Number(g.tempAtIntakeC),
    orderedKgSnapshot: g.orderedKgSnapshot != null ? Number(g.orderedKgSnapshot) : undefined,
    totalWeightKg: Number(g.totalWeightKg),
    acceptedKg: g.acceptedKg != null ? Number(g.acceptedKg) : Number(g.totalWeightKg),
    rejectedKg: g.rejectedKg != null ? Number(g.rejectedKg) : 0,
    totalPieces: g.totalPieces != null ? Number(g.totalPieces) : 0,
    acceptedPieces: g.acceptedPieces != null ? Number(g.acceptedPieces) : 0,
    rejectedPieces: g.rejectedPieces != null ? Number(g.rejectedPieces) : 0,
    isPartialReceive: Boolean(g.isPartialReceive),
    invoiceMismatchFlag: Boolean(g.invoiceMismatchFlag),
    invoiceMismatchReason: g.invoiceMismatchReason ?? null,
    deliveryHistory: Array.isArray(g.deliveryHistory) ? g.deliveryHistory : [],
    totalValueKes: Number(g.totalValueKes),
    batchCode: g.batchCode,
    expiryDate: String(g.expiryDate).slice(0, 10),
    deliveryNoteNumber: g.deliveryNoteNumber ?? '',
    condition: g.condition ?? 'Good',
    conditionNotes: g.conditionNotes ?? null,
    grnStatus: (g.grnStatus as GrnWorkflowStatus) ?? 'RECORDED',
    sentToProcurementAt: g.sentToProcurementAt ?? null,
    sentToProcurementByName: g.sentToProcurementByName ?? null,
    procurementCheckedByName: g.procurementCheckedByName ?? null,
    procurementCheckedAt: g.procurementCheckedAt ?? null,
    procurementReturnReason: g.procurementReturnReason ?? null,
    procurementApprovalNote: g.procurementApprovalNote ?? null,
    linkedSupplierInvoiceRef: g.linkedSupplierInvoiceRef ?? null,
    linkedSupplierInvoiceDate: g.linkedSupplierInvoiceDate ? String(g.linkedSupplierInvoiceDate).slice(0, 10) : null,
    linkedSupplierInvoiceId: g.linkedSupplierInvoiceId ?? null,
    linkedInvoiceAmountKes:
      g.linkedSupplierInvoiceKes != null
        ? Number(g.linkedSupplierInvoiceKes)
        : g.linkedInvoiceAmountKes != null
          ? Number(g.linkedInvoiceAmountKes)
          : null,
    printCount: Number(g.printCount ?? 0),
    lastPrintedAt: g.lastPrintedAt ?? null,
    lastPrintedByName: g.lastPrintedByName ?? null,
  }));

  const supplierReturns: SupplierReturn[] = (raw.supplierReturns ?? []).map((sr: any) => ({
    id: sr.id,
    returnNumber: sr.returnNumber,
    poId: sr.poId,
    poNumber: sr.po?.poNumber ?? undefined,
    supplierId: sr.supplierId,
    supplierName: sr.supplier?.name ?? undefined,
    supplierCode: sr.supplier?.code ?? undefined,
    grnId: sr.grnId ?? null,
    grnNumber: sr.grn?.grnNumber ?? null,
    branchId: sr.branchId ?? null,
    deliveryNoteNumber: sr.deliveryNoteNumber ?? '',
    returnDate: sr.returnDate ? String(sr.returnDate).slice(0, 10) : String(sr.returnedAt).slice(0, 10),
    tempAtInspectionC: Number(sr.tempAtInspectionC ?? 1.7),
    inspectionReason: (sr.inspectionReason ?? 'SPOILT_BAD') as SupplierReturnReason,
    conditionNotes: sr.conditionNotes ?? '',
    totalReturnedKg: Number(sr.totalReturnedKg ?? 0),
    totalReturnedPieces: Number(sr.totalReturnedPieces ?? 0),
    estimatedValueKes: Number(sr.estimatedValueKes ?? 0),
    returnedById: sr.returnedById ?? '',
    returnedByName: sr.returnedByName ?? '',
    returnedAt: sr.returnedAt ?? sr.createdAt ?? '',
    lines: Array.isArray(sr.lines)
      ? sr.lines.map((ln: any) => ({
        id: ln.id,
        supplierReturnId: ln.supplierReturnId,
        poItemId: ln.poItemId ?? null,
        productId: ln.productId,
        productName: ln.product?.name ?? undefined,
        productSku: ln.product?.sku ?? undefined,
        unit: ln.product?.unit ? String(ln.product.unit).toLowerCase() : 'kg',
        returnedKg: Number(ln.returnedKg ?? 0),
        returnedPieces: Number(ln.returnedPieces ?? 0),
        unitCostPerKg: Number(ln.unitCostPerKg ?? 0),
        lineValueKes: Number(ln.lineValueKes ?? 0),
        itemConditionNote: ln.itemConditionNote ?? null,
      }))
      : [],
  }));

  const wastageAdjustments: WastageAdjustment[] = (raw.wastageAdjustments ?? []).map(
    (w: any) => ({
      id: w.id,
      code: w.code,
      batchId: w.batchId,
      productId: w.productId,
      coldRoomId: w.coldRoomId,
      quantityKg: Number(w.quantityKg),
      reason: w.reason,
      reportedBy: w.reportedByName,
      createdAt: w.createdAt,
      status: String(w.status).toLowerCase() as WastageAdjustment['status'],
      approvedBy: w.approvedByName ?? undefined,
    })
  );

  const deliveries: DeliveryDispatch[] = (raw.deliveries ?? []).map((d: any) => ({
    id: d.id,
    dispatchNumber: d.dispatchNumber,
    orderId: d.orderId,
    customerId: d.customerId,
    originBranchId: d.originBranchId,
    destinationCity: d.destinationCity,
    route: d.route,
    vehicleReg: d.vehicleReg,
    driverName: d.driverName,
    driverPhone: d.driverPhone,
    coldBoxTempC: Number(d.coldBoxTempC),
    departureTime: d.departureTime,
    etaText: d.etaText,
    deliveredAt: d.deliveredAt ?? undefined,
    receiverName: d.receiverName ?? undefined,
    status: String(d.status).toLowerCase() as DeliveryStatus,
    notes: d.notes ?? undefined,
    gpsPluginSlot: { connected: false, providerName: null },
  }));

  const payments: PaymentRecord[] = (raw.payments ?? []).map((p: any) => ({
    id: p.id,
    receiptNumber: p.receiptNumber,
    customerId: p.customerId,
    orderId: p.orderId ?? undefined,
    amountKes: Number(p.amountKes),
    method: String(p.method).toLowerCase() as PaymentRecord['method'],
    referenceCode: p.referenceCode,
    type: p.paymentType === 'quick_sale' ? 'quick_sale' : 'account_settlement',
    recordedBy: p.recordedBy?.name ?? 'Cashier',
    recordedAt: p.recordedAt,
    note: p.note ?? undefined,
    itemsSummary: p.itemsSummary ?? undefined,
  }));

  const mpesaRequests: MpesaStkRequestItem[] = (raw.mpesaRequests ?? []).map((m: any) => ({
    id: m.id,
    checkoutRequestId: m.checkoutRequestId,
    customerId: m.customerId,
    orderId: m.orderId ?? undefined,
    phoneNumber: m.phoneNumber,
    amountKes: Number(m.amountKes),
    status: m.status === 'COMPLETED' ? 'COMPLETED' : m.status === 'FAILED' ? 'FAILED' : 'PENDING',
    mpesaReceiptNumber: m.mpesaReceiptNumber ?? undefined,
    resultDesc: m.resultDesc ?? undefined,
    createdAt: m.createdAt,
  }));

  const expenses: ExpenseRecord[] = (raw.expenses ?? []).map((e: any) => ({
    id: e.id,
    code: e.code,
    date: String(e.expenseDate).slice(0, 10),
    category: e.category as ExpenseCategory,
    branchId: e.branchId,
    description: e.description,
    amountKes: Number(e.amountKes),
    recordedBy: e.recordedByName,
  }));

  const staffUsers: StaffUser[] = (raw.staffUsers ?? []).map((u: any) => ({
    id: u.id,
    name: u.name,
    username: u.username ?? null,
    email: u.email,
    phone: u.phone,
    role: mapServerRole(u.role),
    branchId: u.branchId,
    customerId: u.customerId ?? null,
    active: Boolean(u.active),
    totpEnabled: Boolean(u.totpEnabled),
    lastActiveAt: u.lastLoginAt ?? null,
  }));

  const approvals: ApprovalRequest[] = (raw.approvals ?? []).map((a: any) => ({
    id: a.id,
    type: String(a.type).toLowerCase() as ApprovalRequest['type'],
    title: a.title,
    subtitle: a.subtitle,
    metricBadge: a.metricBadge,
    requestedBy: a.requestedByName,
    requestedAt: a.createdAt,
    requiredRole: mapServerRole(a.requiredRole) === 'ops' ? 'ops' : 'finance',
    status: String(a.status).toLowerCase() as ApprovalRequest['status'],
    referenceId: a.referenceId,
    proposedNumber: a.proposedAmount ? Number(a.proposedAmount) : undefined,
  }));

  const auditLog: AuditEntry[] = (raw.auditLog ?? []).map((a: any) => ({
    id: a.id,
    timestamp: a.createdAt,
    actorRole: mapOptionalServerRole(a.actorRole),
    actorName: a.actorName,
    module: a.module as ModuleId,
    action: a.action,
    summary: a.summary,
    oldValue: a.oldValue ?? undefined,
    newValue: a.newValue ?? undefined,
  }));

  const mpesaC2bInbox: MpesaC2bTransactionItem[] = (raw.mpesaC2bInbox ?? []).map((c: any) => ({
    id: c.id,
    transId: c.transId,
    transTime: c.transTime,
    transAmount: Number(c.transAmount),
    businessShortCode: c.businessShortCode,
    billRefNumber: c.billRefNumber,
    msisdn: c.msisdn,
    payerName: c.payerName,
    status: c.status === 'MATCHED' ? 'MATCHED' : c.status === 'IGNORED' ? 'IGNORED' : 'UNMATCHED',
    matchedCustomerId: c.matchedCustomerId ?? undefined,
    matchedOrderId: c.matchedOrderId ?? undefined,
    paymentId: c.paymentId ?? undefined,
    matchedByName: c.matchedByName ?? undefined,
    matchedAt: c.matchedAt ?? undefined,
    createdAt: c.createdAt,
  }));

  const orderGuideItems: CustomerOrderGuideItem[] = (raw.orderGuideItems ?? []).map((g: any) => ({
    id: g.id,
    customerId: g.customerId,
    productId: g.productId,
    defaultQuantityUnits: Number(g.defaultQuantityUnits),
    parLevelKg: Number(g.parLevelKg),
    notes: g.notes ?? undefined,
  }));

  const coldRoomReadings: ColdRoomReading[] = (raw.coldRoomReadings ?? []).map((r: any) => ({
    id: r.id,
    coldRoomId: r.coldRoomId,
    tempC: Number(r.tempC),
    targetTempC: Number(r.targetTempC),
    humidityPct: Number(r.humidityPct),
    isExcursion: Boolean(r.isExcursion),
    recordedBy: r.recordedByName,
    acknowledgedBy: r.acknowledgedByName ?? undefined,
    acknowledgedAt: r.acknowledgedAt ?? undefined,
    triageNote: r.triageNote ?? undefined,
    recordedAt: r.recordedAt,
  }));

  return {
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
    staffUsers,
    approvals,
    auditLog,
    orderGuideItems,
    coldRoomReadings,
    stockRequisitions: (raw.stockRequisitions ?? []).map((r: any) => ({
      id: r.id,
      reqNumber: r.reqNumber,
      status: String(r.status).toLowerCase() as DocumentStatus,
      workflowStatus: r.workflowStatus
        ? (String(r.workflowStatus) as RequisitionWorkflowStatus)
        : undefined,
      title: r.title,
      notes: r.notes ?? undefined,
      rejectionReason: r.rejectionReason ?? undefined,
      reviewComment: r.reviewComment ?? undefined,
      targetBranchId: r.targetBranchId,
      requestedById: r.requestedById,
      requestedByName: r.requestedByName,
      reviewedById: r.reviewedById ?? undefined,
      reviewedByName: r.reviewedByName ?? undefined,
      reviewedAt: r.reviewedAt ?? undefined,
      submittedAt: r.submittedAt ?? undefined,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      items: (r.items ?? []).map((it: any) => ({
        id: it.id,
        requisitionId: it.requisitionId,
        productId: it.productId,
        requestedKg: Number(it.requestedKg),
        requestedPieces: it.requestedPieces != null ? Number(it.requestedPieces) : 0,
        currentStockKg: Number(it.currentStockKg),
        purpose: it.purpose ?? undefined,
      })),
    })),
    productionRequests: (raw.productionRequests ?? []).map((pr: any) => ({
      id: pr.id,
      requestCode: pr.requestCode,
      status: pr.status,
      productId: pr.productId,
      requestedKg: Number(pr.requestedKg),
      approvedKg: pr.approvedKg != null ? Number(pr.approvedKg) : null,
      issuedKg: Number(pr.issuedKg ?? 0),
      purpose: pr.purpose,
      neededBy: pr.neededBy,
      notes: pr.notes ?? undefined,
      reviewComment: pr.reviewComment ?? undefined,
      rejectionReason: pr.rejectionReason ?? undefined,
      requestedById: pr.requestedById,
      requestedByName: pr.requestedByName,
      reviewedById: pr.reviewedById ?? undefined,
      reviewedByName: pr.reviewedByName ?? undefined,
      reviewedAt: pr.reviewedAt ?? undefined,
      submittedAt: pr.submittedAt ?? undefined,
      createdAt: pr.createdAt,
      updatedAt: pr.updatedAt,
    })),
    storeMovements: (raw.storeMovements ?? []).map((m: any) => ({
      id: m.id,
      movementCode: m.movementCode,
      movementType: m.movementType as StoreMovementType,
      status: String(m.status).toLowerCase() as DocumentStatus,
      batchId: m.batchId ?? undefined,
      productId: m.productId,
      fromColdRoomId: m.fromColdRoomId ?? undefined,
      toColdRoomId: m.toColdRoomId ?? undefined,
      targetBranchId: m.targetBranchId ?? undefined,
      targetOrderId: m.targetOrderId ?? undefined,
      poId: m.poId ?? undefined,
      grnId: m.grnId ?? undefined,
      processingRunId: m.processingRunId ?? undefined,
      productionRequestId: m.productionRequestId ?? undefined,
      deductedOnDispatch: Boolean(m.deductedOnDispatch),
      returnReason: m.returnReason ?? undefined,
      inspectionOutcome: m.inspectionOutcome ?? undefined,
      usableKg: m.usableKg != null ? Number(m.usableKg) : undefined,
      lossKg: m.lossKg != null ? Number(m.lossKg) : undefined,
      inspectionNotes: m.inspectionNotes ?? undefined,
      inspectedByName: m.inspectedByName ?? undefined,
      inspectedAt: m.inspectedAt ?? undefined,
      linkedWastageId: m.linkedWastageId ?? undefined,
      receiverPhone: m.receiverPhone ?? undefined,
      quantityKg: Number(m.quantityKg),
      pieces: m.pieces != null ? Number(m.pieces) : 0,
      recipientName: m.recipientName ?? null,
      purposeCategory: m.purposeCategory ?? null,
      releasedToOrderAt: m.releasedToOrderAt ?? null,
      releasedByName: m.releasedByName ?? null,
      unitCostPerKg:
        m.unitCostPerKg !== null && m.unitCostPerKg !== undefined
          ? Number(m.unitCostPerKg)
          : undefined,
      notes: m.notes ?? undefined,
      rejectionReason: m.rejectionReason ?? undefined,
      createdById: m.createdById,
      createdByName: m.createdByName,
      receivedById: m.receivedById ?? undefined,
      receivedByName: m.receivedByName ?? undefined,
      receivedAt: m.receivedAt ?? undefined,
      createdAt: m.createdAt,
    })),
    notifications: (raw.notifications ?? []).map(mapServerNotification),
    cashAccounts: (raw.cashAccounts ?? []).map((a: any) => ({
      id: a.id,
      code: a.code,
      name: a.name,
      accountType: a.accountType,
      balanceKes: Number(a.balanceKes),
    })),
    cashSummary: raw.cashSummary
      ? {
        hasCashAccountsConfigured: Boolean(raw.cashSummary.hasCashAccountsConfigured),
        hasLpoBudgetAccount: Boolean(raw.cashSummary.hasLpoBudgetAccount),
        lpoBudgetAccountId: raw.cashSummary.lpoBudgetAccountId ?? null,
        lpoBudgetBalanceKes: Number(raw.cashSummary.lpoBudgetBalanceKes ?? 0),
        lpoBudgetCreatedAt: raw.cashSummary.lpoBudgetCreatedAt ?? null,
        accounts: (raw.cashSummary.accounts ?? []).map((a: any) => ({
          id: a.id,
          code: a.code,
          name: a.name,
          accountType: a.accountType,
          balanceKes: Number(a.balanceKes),
        })),
        totalCashKes: Number(raw.cashSummary.totalCashKes ?? 0),
        committedPendingKes: Number(raw.cashSummary.committedPendingKes ?? 0),
        availableForLpoKes: Number(raw.cashSummary.availableForLpoKes ?? 0),
      }
      : null,
    supplierInvoices: (raw.supplierInvoices ?? []).map((i: any) => ({
      id: i.id,
      voucherNumber: i.voucherNumber,
      supplierInvoiceRef: i.supplierInvoiceRef,
      poId: i.poId,
      supplierId: i.supplierId,
      amountKes: Number(i.amountKes),
      paidKes: i.paidKes !== null && i.paidKes !== undefined ? Number(i.paidKes) : 0,
      invoiceDate: String(i.invoiceDate).slice(0, 10),
      dueDate: i.dueDate ? String(i.dueDate).slice(0, 10) : undefined,
      status: String(i.status).toLowerCase() as DocumentStatus,
      workflowStatus: i.workflowStatus
        ? (String(i.workflowStatus) as InvoiceWorkflowStatus)
        : undefined,
      notes: i.notes ?? undefined,
      rejectionReason: i.rejectionReason ?? undefined,
      reviewComment: i.reviewComment ?? undefined,
      sentBackByName: i.sentBackByName ?? undefined,
      sentBackAt: i.sentBackAt ?? undefined,
      fileName: i.fileName ?? undefined,
      mimeType: i.mimeType ?? undefined,
      fileSizeBytes: i.fileSizeBytes !== null && i.fileSizeBytes !== undefined ? Number(i.fileSizeBytes) : undefined,
      uploadedById: i.uploadedById,
      uploadedByName: i.uploadedByName,
      submittedAt: i.submittedAt ?? undefined,
      reviewedById: i.reviewedById ?? undefined,
      reviewedByName: i.reviewedByName ?? undefined,
      reviewedAt: i.reviewedAt ?? undefined,
      paidFromAccountId: i.paidFromAccountId ?? undefined,
      paidByName: i.paidByName ?? undefined,
      paidAt: i.paidAt ?? undefined,
      paymentMethod: i.paymentMethod ?? undefined,
      paymentReference: i.paymentReference ?? undefined,
      createdAt: i.createdAt,
    })),
    supplierPayments: (raw.supplierPayments ?? []).map((sp: any) => ({
      id: sp.id,
      paymentCode: sp.paymentCode,
      amountKes: Number(sp.amountKes),
      paymentDate: String(sp.paymentDate),
      paymentMethod: String(sp.paymentMethod),
      paymentReference: String(sp.paymentReference),
      sourceType: String(sp.sourceType ?? 'EXTERNAL'),
      sourceAccountId: sp.sourceAccountId ?? null,
      sourceAccountName: sp.sourceAccountName ?? null,
      notes: sp.notes ?? null,
      recordedById: sp.recordedById,
      recordedByName: sp.recordedByName,
      moneyRequestId: sp.moneyRequestId ?? null,
      cashTransactionId: sp.cashTransactionId ?? null,
      supplierId: sp.supplierId,
      poId: sp.poId,
      supplierInvoiceId: sp.supplierInvoiceId ?? null,
      paymentVoucherId: sp.paymentVoucherId ?? null,
      createdAt: sp.createdAt,
    })),
    paymentVouchers: (raw.paymentVouchers ?? []).map((v: any) => ({
      id: v.id,
      voucherNumber: v.voucherNumber,
      supplierId: v.supplierId,
      poId: v.poId,
      grnId: v.grnId,
      supplierInvoiceId: v.supplierInvoiceId ?? null,
      supplierInvoiceRef: v.supplierInvoiceRef ?? null,
      voucherDate: String(v.voucherDate).slice(0, 10),
      amountKes: Number(v.amountKes),
      paymentMethod: String(v.paymentMethod),
      status: v.status as PaymentVoucherStatus,
      notes: v.notes ?? null,
      rejectionReason: v.rejectionReason ?? null,
      preparedById: v.preparedById,
      preparedByName: v.preparedByName,
      preparedAt: v.preparedAt,
      approvedById: v.approvedById ?? null,
      approvedByName: v.approvedByName ?? null,
      approvedAt: v.approvedAt ?? null,
      rejectedByName: v.rejectedByName ?? null,
      rejectedAt: v.rejectedAt ?? null,
      paidAt: v.paidAt ?? null,
      paidById: v.paidById ?? null,
      paidByName: v.paidByName ?? null,
      paidAmountKes: v.paidAmountKes != null ? Number(v.paidAmountKes) : null,
      paidMethod: v.paidMethod ?? null,
      paymentReference: v.paymentReference ?? null,
      printCount: Number(v.printCount ?? 0),
      lastPrintedAt: v.lastPrintedAt ?? null,
      lastPrintedByName: v.lastPrintedByName ?? null,
      createdAt: v.createdAt,
    })),
    cashTransactions: (raw.cashTransactions ?? []).map((c: any) => ({
      id: c.id,
      txCode: c.txCode,
      direction: c.direction as 'IN' | 'OUT',
      category: c.category,
      status: String(c.status).toLowerCase() as DocumentStatus,
      amountKes: Number(c.amountKes),
      cashAccountId: c.cashAccountId,
      branchId: c.branchId ?? undefined,
      counterparty: c.counterparty ?? undefined,
      referenceCode: c.referenceCode ?? undefined,
      description: c.description,
      rejectionReason: c.rejectionReason ?? undefined,
      submittedById: c.submittedById,
      submittedByName: c.submittedByName,
      submittedByRole: mapServerRole(c.submittedByRole),
      submittedAt: c.submittedAt ?? undefined,
      reviewedByName: c.reviewedByName ?? undefined,
      reviewedAt: c.reviewedAt ?? undefined,
      createdAt: c.createdAt,
    })),
    clientDebts: (raw.clientDebts ?? []).map((d: any) => ({
      id: d.id,
      debtCode: d.debtCode,
      customerId: d.customerId,
      branchId: d.branchId,
      orderId: d.orderId ?? undefined,
      referenceCode: d.referenceCode,
      description: d.description,
      amountKes: Number(d.amountKes),
      paidKes: Number(d.paidKes ?? 0),
      dueDate: String(d.dueDate).slice(0, 10),
      status: String(d.status).toLowerCase() as DocumentStatus,
      lastReminderAt: d.lastReminderAt ?? undefined,
      lastReminderChannel: d.lastReminderChannel ?? undefined,
      lastReminderByName: d.lastReminderByName ?? undefined,
      recordedById: d.recordedById,
      recordedByName: d.recordedByName,
      createdAt: d.createdAt,
    })),
    butcheryDailySales: (raw.butcheryDailySales ?? []).map((s: any) => ({
      id: s.id,
      saleCode: s.saleCode,
      saleDate: String(s.saleDate).slice(0, 10),
      branchId: s.branchId,
      status: String(s.status).toLowerCase() as DocumentStatus,
      cashKes: Number(s.cashKes ?? 0),
      mpesaKes: Number(s.mpesaKes ?? 0),
      bankKes: Number(s.bankKes ?? 0),
      creditKes: Number(s.creditKes ?? 0),
      totalSalesKes: Number(s.totalSalesKes),
      estimatedCogsKes: Number(s.estimatedCogsKes ?? 0),
      totalKgSold: Number(s.totalKgSold ?? 0),
      receiptsCount: Number(s.receiptsCount ?? 0),
      cashAccountId: s.cashAccountId ?? undefined,
      notes: s.notes ?? undefined,
      rejectionReason: s.rejectionReason ?? undefined,
      recordedById: s.recordedById,
      recordedByName: s.recordedByName,
      recordedByRole: mapServerRole(s.recordedByRole),
      submittedAt: s.submittedAt ?? undefined,
      reviewedByName: s.reviewedByName ?? undefined,
      reviewedAt: s.reviewedAt ?? undefined,
      createdAt: s.createdAt,
    })),
    customerSpecialPrices: (raw.customerSpecialPrices ?? []).map((sp: any) => ({
      id: sp.id,
      customerId: sp.customerId,
      productId: sp.productId,
      unitPriceKes: Number(sp.unitPriceKes),
      active: Boolean(sp.active),
      updatedByName: sp.updatedByName ?? null,
      updatedAt: sp.updatedAt,
    })),
    invoices: (raw.invoices ?? []).map((inv: any) => ({
      id: inv.id,
      invoiceNumber: inv.invoiceNumber,
      orderId: inv.orderId,
      customerId: inv.customerId,
      branchId: inv.branchId,
      isSupplementary: Boolean(inv.isSupplementary),
      parentInvoiceId: inv.parentInvoiceId ?? null,
      status: inv.status,
      issueDate: inv.issueDate,
      dueDate: inv.dueDate,
      paymentTermsDays: Number(inv.paymentTermsDays ?? 30),
      subtotalKes: Number(inv.subtotalKes),
      vatKes: Number(inv.vatKes),
      totalKes: Number(inv.totalKes),
      paidKes: Number(inv.paidKes ?? 0),
      creditedKes: Number(inv.creditedKes ?? 0),
      remainingBalanceKes: Math.max(
        0,
        Number((Number(inv.totalKes) - Number(inv.paidKes ?? 0) - Number(inv.creditedKes ?? 0)).toFixed(2))
      ),
      issuedByName: inv.issuedByName,
      cancelledAt: inv.cancelledAt ?? null,
      cancelledByName: inv.cancelledByName ?? null,
      cancellationReason: inv.cancellationReason ?? null,
      etimsStatus: inv.etimsStatus ?? 'PENDING',
      etimsReceiptNo: inv.etimsReceiptNo ?? null,
      etimsQrUrl: inv.etimsQrUrl ?? null,
      etimsSubmittedAt: inv.etimsSubmittedAt ?? null,
      notes: inv.notes ?? null,
      createdAt: inv.createdAt,
      lines: (inv.lines ?? []).map((l: any) => ({
        id: l.id,
        invoiceId: l.invoiceId,
        orderItemId: l.orderItemId ?? null,
        productId: l.productId,
        productName: l.productName,
        sku: l.sku,
        unit: String(l.unit).toLowerCase() as SellingUnit,
        quantity: Number(l.quantity),
        weightKg: Number(l.weightKg),
        unitPriceKes: Number(l.unitPriceKes),
        taxCategory: l.taxCategory === 'VAT_16' ? 'VAT_16' : 'EXEMPT',
        vatKes: Number(l.vatKes),
        lineTotalKes: Number(l.lineTotalKes),
      })),
      creditNotes: (inv.creditNotes ?? []).map((cn: any) => ({
        id: cn.id,
        creditNoteNumber: cn.creditNoteNumber,
        invoiceId: cn.invoiceId,
        customerId: cn.customerId,
        branchId: cn.branchId,
        amountKes: Number(cn.amountKes),
        vatKes: Number(cn.vatKes ?? 0),
        totalKes: Number(cn.totalKes),
        reason: cn.reason,
        issuedByName: cn.issuedByName,
        issuedAt: cn.issuedAt,
      })),
      allocations: (inv.allocations ?? []).map((al: any) => ({
        id: al.id,
        paymentId: al.paymentId,
        invoiceId: al.invoiceId,
        amountKes: Number(al.amountKes),
        allocatedByName: al.allocatedByName,
        allocatedAt: al.allocatedAt,
      })),
    })),
    creditNotes: (raw.creditNotes ?? []).map((cn: any) => ({
      id: cn.id,
      creditNoteNumber: cn.creditNoteNumber,
      invoiceId: cn.invoiceId,
      customerId: cn.customerId,
      branchId: cn.branchId,
      amountKes: Number(cn.amountKes),
      vatKes: Number(cn.vatKes ?? 0),
      totalKes: Number(cn.totalKes),
      reason: cn.reason,
      issuedByName: cn.issuedByName,
      issuedAt: cn.issuedAt,
    })),
    moneyRequests: (raw.moneyRequests ?? []).map((mr: any) => ({
      id: mr.id,
      requestNumber: mr.requestNumber,
      requestType: mr.requestType as MoneyRequestType,
      status: mr.status,
      amountKes: Number(mr.amountKes),
      reason: mr.reason,
      payeeName: mr.payeeName ?? null,
      paymentMethod: mr.paymentMethod ?? null,
      paymentReference: mr.paymentReference ?? null,
      supplierInvoiceId: mr.supplierInvoiceId ?? null,
      purchaseOrderId: mr.purchaseOrderId ?? null,
      clientDebtId: mr.clientDebtId ?? null,
      expenseCategory: mr.expenseCategory ?? null,
      reversalOfRequestId: mr.reversalOfRequestId ?? null,
      reversalOfLedgerId: mr.reversalOfLedgerId ?? null,
      reversalOfCashTxId: mr.reversalOfCashTxId ?? null,
      resultingCashTxId: mr.resultingCashTxId ?? null,
      resultingLedgerId: mr.resultingLedgerId ?? null,
      branchId: mr.branchId ?? null,
      sourceAccountId: mr.sourceAccountId ?? null,
      targetAccountId: mr.targetAccountId ?? null,
      sourceAccount: mr.sourceAccount ?? null,
      targetAccount: mr.targetAccount ?? null,
      requestedById: mr.requestedById,
      requestedByName: mr.requestedByName,
      requestedAt: mr.requestedAt,
      directorDecisionById: mr.directorDecisionById ?? null,
      directorDecisionByName: mr.directorDecisionByName ?? null,
      directorDecisionAt: mr.directorDecisionAt ?? null,
      rejectionReason: mr.rejectionReason ?? null,
      executedById: mr.executedById ?? null,
      executedByName: mr.executedByName ?? null,
      executedAt: mr.executedAt ?? null,
      createdAt: mr.createdAt,
    })),
    pendingDirectorApprovalCount: Number(raw.pendingDirectorApprovalCount ?? 0),
    todayHandover: raw.todayHandover
      ? {
        id: raw.todayHandover.id,
        actorId: raw.todayHandover.actorId ?? '',
        actorName: raw.todayHandover.actorName ?? '',
        actorRole: mapServerRole(raw.todayHandover.actorRole ?? 'store'),
        dateKey: raw.todayHandover.dateKey ?? '',
        doneItems: Array.isArray(raw.todayHandover.doneItems) ? raw.todayHandover.doneItems : [],
        unfinishedItems: Array.isArray(raw.todayHandover.unfinishedItems)
          ? raw.todayHandover.unfinishedItems
          : [],
        carryToTomorrow: Array.isArray(raw.todayHandover.carryToTomorrow)
          ? raw.todayHandover.carryToTomorrow
          : [],
        unfinishedReason: raw.todayHandover.unfinishedReason ?? null,
        notes: raw.todayHandover.notes ?? null,
        submittedAt: raw.todayHandover.submittedAt ?? new Date().toISOString(),
      }
      : null,
    teamHandoversToday: (raw.teamHandoversToday ?? []).map((h: any) => ({
      id: h.id,
      actorId: h.actorId ?? '',
      actorName: h.actorName ?? '',
      actorRole: mapServerRole(h.actorRole ?? 'store'),
      dateKey: h.dateKey ?? '',
      doneItems: Array.isArray(h.doneItems) ? h.doneItems : [],
      unfinishedItems: Array.isArray(h.unfinishedItems) ? h.unfinishedItems : [],
      carryToTomorrow: Array.isArray(h.carryToTomorrow) ? h.carryToTomorrow : [],
      unfinishedReason: h.unfinishedReason ?? null,
      notes: h.notes ?? null,
      submittedAt: h.submittedAt ?? new Date().toISOString(),
    })),
  };
}

export const victoriaApi = {
  baseUrl: API_BASE,
  fetchCsrf: () => apiRequest<{ csrfToken: string }>('/auth/csrf'),
  login: async (identifier: string, password: string) =>
    apiRequest<LoginApiResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: identifier, identifier, password }),
    }),
  completeMfaEnroll: (challengeToken: string, code: string) =>
    apiRequest<AuthSessionResponse>('/auth/2fa/enroll', {
      method: 'POST',
      body: JSON.stringify({ challengeToken, code }),
    }),
  verifyMfaCode: (challengeToken: string, code: string) =>
    apiRequest<AuthSessionResponse>('/auth/2fa/verify', {
      method: 'POST',
      body: JSON.stringify({ challengeToken, code }),
    }),
  fetchMe: () => apiRequest<AuthSessionResponse>('/auth/me'),
  sendActivityHeartbeat: () =>
    apiRequest<{ ok: boolean; lastActivityAt: string }>('/auth/activity', { method: 'POST' }),
  lockSession: (reason: 'manual' | 'idle' = 'manual') =>
    apiRequest<{ ok: boolean; session: AuthSessionInfo }>('/auth/lock', {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  unlockSession: (method: 'password' | 'pin', credential: string) =>
    apiRequest<{
      ok: boolean;
      user: LiveAuthUser;
      session: AuthSessionInfo;
      trustMeta: DeviceTrustMeta;
    }>('/auth/unlock', {
      method: 'POST',
      body: JSON.stringify({ method, credential }),
    }),
  changeOwnPassword: (currentPassword: string, newPassword: string) =>
    apiRequest<{ ok: boolean; user?: LiveAuthUser; message: string }>('/auth/password', {
      method: 'PATCH',
      body: JSON.stringify({ currentPassword, newPassword }),
    }),
  updatePin: (currentPassword: string, newPin: string | null) =>
    apiRequest<{ ok: boolean; trustMeta: DeviceTrustMeta; message: string }>('/auth/pin', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPin }),
    }),
  logout: async () => apiRequest<{ ok: boolean; csrfToken?: string }>('/auth/logout', { method: 'POST' }),
  adminResetUserPin: (userId: string) =>
    apiRequest<{ ok: boolean; message: string }>(`/users/${userId}/pin`, { method: 'DELETE' }),
  adminResetUser2fa: (userId: string) =>
    apiRequest<{ ok: boolean; message: string }>(`/users/${userId}/2fa`, { method: 'DELETE' }),
  fetchBootstrap: async (): Promise<ApiBootstrapState> => {
    const raw = await apiRequest<Record<string, unknown[]>>('/bootstrap');
    return mapBootstrapResponse(raw);
  },
  fetchPnlSummary: () => apiRequest<PnlSummaryReport>('/reports/pnl'),
  initiateMpesaStk: (body: {
    customerId: string;
    orderId?: string;
    phoneNumber: string;
    amountKes: number;
  }) =>
    apiRequest<{
      stkRequest: MpesaStkRequestItem;
      simulated: boolean;
      customerMessage: string;
    }>('/payments/mpesa/stk-push', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  simulateMpesaCallback: (checkoutRequestId: string, succeed: boolean) =>
    apiRequest('/payments/mpesa/simulate-callback', {
      method: 'POST',
      body: JSON.stringify({ checkoutRequestId, succeed }),
    }),
  fetchOrderEtimsPreview: (orderId: string) =>
    apiRequest(`/orders/${orderId}/etims-preview`),
  createOrder: (body: unknown) =>
    apiRequest('/orders', { method: 'POST', body: JSON.stringify(body) }),
  advanceOrderStatus: (orderId: string, status: OrderStatus) =>
    apiRequest(`/orders/${orderId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: mapOrderStatusToApi(status) }),
    }),
  recordOrderCatchWeight: (
    orderId: string,
    body: { lines: { orderItemId: string; actualWeightKg: number }[]; notes?: string }
  ) =>
    apiRequest<{ order?: unknown; creditOverrideRequired?: boolean }>(
      `/orders/${orderId}/catch-weight`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      }
    ),
  queryMpesaStkStatus: (stkId: string) =>
    apiRequest(`/payments/mpesa/stk-push/${stkId}/query`, { method: 'POST' }),
  matchMpesaC2b: (
    c2bId: string,
    body: { customerId: string; orderId?: string; note?: string }
  ) =>
    apiRequest(`/payments/mpesa/c2b-inbox/${c2bId}/match`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  simulateMpesaC2b: (body: {
    billRefNumber: string;
    payerName: string;
    msisdn: string;
    amountKes: number;
  }) =>
    apiRequest('/payments/mpesa/c2b-simulate', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  saveCustomerOrderGuide: (
    customerId: string,
    items: {
      productId: string;
      defaultQuantityUnits: number;
      parLevelKg: number;
      notes?: string;
    }[]
  ) =>
    apiRequest(`/customers/${customerId}/order-guide`, {
      method: 'PUT',
      body: JSON.stringify({ items }),
    }),
  acknowledgeColdRoomReading: (readingId: string, triageNote: string) =>
    apiRequest(`/stock/cold-rooms/readings/${readingId}/acknowledge`, {
      method: 'PATCH',
      body: JSON.stringify({ triageNote }),
    }),
  recordWastage: (body: unknown) =>
    apiRequest('/stock/wastage', { method: 'POST', body: JSON.stringify(body) }),
  recordProcessingRun: (body: unknown) =>
    apiRequest('/processing/runs', { method: 'POST', body: JSON.stringify(body) }),
  createPurchaseOrder: (body: unknown) =>
    apiRequest('/purchases/orders', { method: 'POST', body: JSON.stringify(body) }),
  recordGrn: (body: unknown) =>
    apiRequest<{
      grn?: unknown;
      supplierReturn?: unknown;
      purchaseOrderStatus?: string;
      approvalRequired?: boolean;
      message?: string;
    }>('/purchases/grn', { method: 'POST', body: JSON.stringify(body) }),
  recordSupplierReturn: (body: {
    poId: string;
    supplierId?: string;
    grnId?: string;
    returnDate?: string;
    deliveryNoteNumber?: string;
    tempAtInspectionC?: number;
    inspectionReason: SupplierReturnReason;
    conditionNotes: string;
    items: Array<{
      poItemId?: string;
      productId: string;
      returnedKg: number;
      returnedPieces?: number;
      unitCostPerKg?: number;
      itemConditionNote?: string;
    }>;
  }) =>
    apiRequest<{ supplierReturn: unknown }>('/purchases/supplier-returns', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  assignDispatch: (body: unknown) =>
    apiRequest('/deliveries', { method: 'POST', body: JSON.stringify(body) }),
  updateDeliveryStatus: (dispatchId: string, status: DeliveryStatus, receiverName?: string) =>
    apiRequest(`/deliveries/${dispatchId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: mapDeliveryStatusToApi(status), receiverName }),
    }),
  recordPayment: (body: unknown) =>
    apiRequest('/payments', { method: 'POST', body: JSON.stringify(body) }),
  createQuickSale: (body: unknown) =>
    apiRequest('/payments/quick-sale', { method: 'POST', body: JSON.stringify(body) }),
  updateCustomerCreditLimit: (customerId: string, creditLimitKes: number, clearOverdue?: boolean) =>
    apiRequest(`/customers/${customerId}/credit-limit`, {
      method: 'PATCH',
      body: JSON.stringify({
        creditLimitKes,
        ...(clearOverdue !== undefined ? { clearOverdue } : {}),
      }),
    }),
  addCustomer: (body: unknown) =>
    apiRequest<{ customer: any }>('/customers', { method: 'POST', body: JSON.stringify(body) }),
  createProduct: (body: unknown) =>
    apiRequest('/catalog/products', { method: 'POST', body: JSON.stringify(body) }),
  updateProductPrices: (productId: string, body: unknown) =>
    apiRequest(`/catalog/products/${productId}/prices`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  updateProductItem: (productId: string, body: unknown) =>
    apiRequest<{ product: unknown }>(`/catalog/products/${productId}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  fetchCustomerSpecialPrices: (customerId?: string) =>
    apiRequest<{ customerSpecialPrices: CustomerSpecialPrice[] }>(
      `/catalog/customer-prices${customerId ? `?customerId=${encodeURIComponent(customerId)}` : ''}`
    ),
  upsertCustomerSpecialPrice: (body: {
    customerId: string;
    productId: string;
    unitPriceKes: number | null;
    reason?: string;
  }) =>
    apiRequest<{ customerSpecialPrice: CustomerSpecialPrice | null }>('/catalog/customer-prices', {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  updateCustomerProfile: (customerId: string, body: unknown) =>
    apiRequest<{ customer: unknown }>(`/customers/${customerId}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  addOrderItems: (
    orderId: string,
    body: { lines: Array<{ productId: string; quantityUnits: number; unitPriceKes?: number }>; notes?: string }
  ) =>
    apiRequest<{
      order: unknown;
      addedItems: unknown[];
      alreadyInvoiced: boolean;
      needsSupplementaryInvoice: boolean;
    }>(`/orders/${orderId}/items`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  fetchInvoices: (params?: { customerId?: string; orderId?: string }) => {
    const q = new URLSearchParams();
    if (params?.customerId) q.set('customerId', params.customerId);
    if (params?.orderId) q.set('orderId', params.orderId);
    const qs = q.toString();
    return apiRequest<{ invoices: SalesInvoice[]; etimsReadiness: unknown }>(
      `/invoices${qs ? `?${qs}` : ''}`
    );
  },
  generateInvoiceFromOrder: (
    orderId: string,
    body?: { issueDate?: string; paymentTermsDays?: number; notes?: string }
  ) =>
    apiRequest<{ invoice: SalesInvoice }>(`/invoices/from-order/${orderId}`, {
      method: 'POST',
      body: JSON.stringify(body ?? {}),
    }),
  issueCreditNote: (
    invoiceId: string,
    body: { amountKes: number; vatKes?: number; reason: string }
  ) =>
    apiRequest<{ creditNote: CreditNoteItem; invoice: SalesInvoice }>(
      `/invoices/${invoiceId}/credit-notes`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      }
    ),
  cancelInvoice: (invoiceId: string, reason: string) =>
    apiRequest<{ invoice: SalesInvoice }>(`/invoices/${invoiceId}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  submitInvoiceToEtims: (invoiceId: string) =>
    apiRequest<{ invoice: unknown; etims: unknown; readiness: unknown }>(
      `/invoices/${invoiceId}/etims-submit`,
      { method: 'POST', body: JSON.stringify({}) }
    ),
  fetchLpoFundsCheck: (poId: string, totalKes: number) =>
    apiRequest<{ funds: Record<string, unknown> }>(
      `/purchases/lpo-funds-check?poId=${encodeURIComponent(poId)}&totalKes=${totalKes}`
    ),
  fetchMoneyRequests: (status?: string) =>
    apiRequest<{
      moneyRequests: MoneyRequestItem[];
      pendingDirectorApprovalCount: number;
      approvedReadyToExecuteCount: number;
      ledgerEntries: Array<{
        id: string;
        entryType: string;
        referenceCode: string;
        amountKes: number;
        note?: string | null;
        createdByName?: string | null;
        createdAt: string;
      }>;
      auditLogs: Array<{
        id: string;
        actorName: string;
        actorRole: string | null;
        action: string;
        summary: string;
        createdAt: string;
      }>;
    }>(`/finance/money-requests${status ? `?status=${encodeURIComponent(status)}` : ''}`),
  createMoneyRequest: (body: {
    requestType: MoneyRequestType;
    sourceAccountId?: string;
    targetAccountId?: string;
    amountKes: number;
    reason: string;
    payeeName?: string;
    paymentMethod?: 'BANK' | 'MPESA' | 'CASH';
    paymentReference?: string;
    paymentDate?: string;
    supplierInvoiceId?: string;
    purchaseOrderId?: string;
    expenseCategory?: string;
    branchId?: string;
    reversalOfRequestId?: string;
    reversalOfCashTxId?: string;
  }) =>
    apiRequest<{ moneyRequest: MoneyRequestItem }>('/finance/money-requests', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  decideMoneyRequest: (
    requestId: string,
    decision: 'APPROVED' | 'REJECTED',
    rejectionReason?: string
  ) =>
    apiRequest<{ moneyRequest: MoneyRequestItem }>(
      `/finance/money-requests/${requestId}/decision`,
      {
        method: 'POST',
        body: JSON.stringify({ decision, ...(rejectionReason ? { rejectionReason } : {}) }),
      }
    ),
  executeMoneyRequest: (
    requestId: string,
    body?: { paymentReference?: string; note?: string }
  ) =>
    apiRequest<{ moneyRequest: MoneyRequestItem }>(
      `/finance/money-requests/${requestId}/execute`,
      {
        method: 'POST',
        body: JSON.stringify(body ?? {}),
      }
    ),
  addSupplier: (body: unknown) =>
    apiRequest('/purchases/suppliers', { method: 'POST', body: JSON.stringify(body) }),
  toggleSupplierStatus: (supplierId: string, active: boolean, reason?: string) =>
    apiRequest<{ supplier: unknown; message: string }>(
      `/purchases/suppliers/${supplierId}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify({
          active,
          ...(reason?.trim() ? { reason: reason.trim() } : {}),
        }),
      }
    ),
  removeSupplier: (supplierId: string, reason?: string) =>
    apiRequest<{
      deleted: boolean;
      deactivated: boolean;
      id?: string;
      supplier?: unknown;
      message: string;
    }>(`/purchases/suppliers/${supplierId}`, {
      method: 'DELETE',
      body: JSON.stringify(reason?.trim() ? { reason: reason.trim() } : {}),
    }),
  paySupplierBalance: (supplierId: string, body: unknown) =>
    apiRequest(`/purchases/suppliers/${supplierId}/pay`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateColdRoomTelemetry: (coldRoomId: string, body: unknown) =>
    apiRequest(`/stock/cold-rooms/${coldRoomId}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  reconcileStockBatch: (batchId: string, body: unknown) =>
    apiRequest<{ batch?: unknown; approvalRequired?: boolean; message?: string }>(
      `/stock/batches/${batchId}/reconcile`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      }
    ),
  recordExpense: (body: unknown) =>
    apiRequest('/reports/expenses', { method: 'POST', body: JSON.stringify(body) }),
  addStaffUser: (body: unknown) =>
    apiRequest('/users', { method: 'POST', body: JSON.stringify(body) }),
  updateStaffName: (userId: string, name: string, username?: string | null) =>
    apiRequest<{
      ok: boolean;
      user: { id: string; name: string; username?: string | null; email: string; role: string };
      message: string;
    }>(`/users/${userId}/name`, {
      method: 'PATCH',
      body: JSON.stringify({
        name,
        ...(username !== undefined ? { username } : {}),
      }),
    }),
  updateStaffProfile: (userId: string, body: { name?: string; username?: string | null }) =>
    apiRequest<{
      ok: boolean;
      user: { id: string; name: string; username?: string | null; email: string; role: string };
      message: string;
    }>(`/users/${userId}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  toggleStaffStatus: (userId: string, active: boolean) =>
    apiRequest(`/users/${userId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ active }),
    }),
  resetUserPassword: (userId: string, password: string) =>
    apiRequest<{ ok: boolean; message: string }>(`/users/${userId}/password`, {
      method: 'PATCH',
      body: JSON.stringify({ password }),
    }),
  decideApproval: (approvalId: string, decision: 'approved' | 'rejected', rejectionReason?: string) =>
    apiRequest(`/approvals/${approvalId}/decision`, {
      method: 'POST',
      body: JSON.stringify({
        decision: decision.toUpperCase(),
        ...(rejectionReason ? { rejectionReason } : {}),
      }),
    }),
  submitPurchaseOrder: (poId: string, body?: unknown) =>
    apiRequest<{ purchaseOrder: unknown }>(`/purchases/orders/${poId}/submit`, {
      method: 'PATCH',
      body: JSON.stringify(body ?? {}),
    }),
  decidePurchaseOrder: (
    poId: string,
    decision: 'APPROVED' | 'REJECTED' | 'SENT_BACK',
    rejectionReason?: string,
    comment?: string
  ) =>
    apiRequest<{ purchaseOrder: unknown }>(`/purchases/orders/${poId}/decision`, {
      method: 'POST',
      body: JSON.stringify({
        decision,
        ...(rejectionReason ? { rejectionReason } : {}),
        ...(comment?.trim() ? { comment: comment.trim() } : {}),
      }),
    }),
  releasePurchaseOrder: (poId: string, comment?: string) =>
    apiRequest<{ purchaseOrder: unknown }>(`/purchases/orders/${poId}/release`, {
      method: 'POST',
      body: JSON.stringify(comment?.trim() ? { comment: comment.trim() } : {}),
    }),
  verifyPoPrintable: (poId: string, supplierId?: string) =>
    apiRequest<{ purchaseOrder: unknown }>(
      `/purchases/orders/${poId}/printable${supplierId ? `?supplierId=${encodeURIComponent(supplierId)}` : ''}`
    ),
  sendPoToSupplier: (
    poId: string,
    channel: 'WhatsApp' | 'Email' | 'Printed Hand-off',
    supplierId?: string
  ) =>
    apiRequest<{ purchaseOrder: unknown }>(`/purchases/orders/${poId}/send-to-supplier`, {
      method: 'POST',
      body: JSON.stringify({ channel, ...(supplierId ? { supplierId } : {}) }),
    }),
  uploadSupplierInvoice: (poId: string, body: unknown) =>
    apiRequest<{ invoice: unknown }>(`/purchases/orders/${poId}/invoices`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  submitSupplierInvoice: (
    invoiceId: string,
    patch?: { supplierInvoiceRef?: string; amountKes?: number; notes?: string }
  ) =>
    apiRequest<{ invoice: unknown }>(`/purchases/invoices/${invoiceId}/submit`, {
      method: 'PATCH',
      ...(patch ? { body: JSON.stringify(patch) } : {}),
    }),
  decideSupplierInvoice: (
    invoiceId: string,
    decision: 'APPROVED' | 'REJECTED' | 'SENT_BACK',
    rejectionReason?: string,
    comment?: string
  ) =>
    apiRequest<{ invoice: unknown }>(`/purchases/invoices/${invoiceId}/decision`, {
      method: 'POST',
      body: JSON.stringify({
        decision,
        ...(rejectionReason ? { rejectionReason } : {}),
        ...(comment?.trim() ? { comment: comment.trim() } : {}),
      }),
    }),
  getInvoiceAttachmentUrl: (invoiceId: string) =>
    `${API_BASE}/purchases/invoices/${invoiceId}/file`,
  createRequisition: (body: unknown) =>
    apiRequest<{ requisition: unknown }>('/store/requisitions', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  addItemsToRequisition: (
    requisitionId: string,
    body: {
      title?: string;
      notes?: string;
      items: { productId: string; requestedKg: number; requestedPieces?: number; purpose?: string }[];
    }
  ) =>
    apiRequest<{ requisition: unknown }>(`/store/requisitions/${requisitionId}/add-items`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  submitRequisition: (
    requisitionId: string,
    patch?: {
      title?: string;
      notes?: string;
      items?: { productId: string; requestedKg: number; requestedPieces?: number; purpose?: string }[];
    }
  ) =>
    apiRequest<{ requisition: unknown }>(`/store/requisitions/${requisitionId}/submit`, {
      method: 'PATCH',
      ...(patch ? { body: JSON.stringify(patch) } : {}),
    }),
  decideRequisition: (
    requisitionId: string,
    decision: 'APPROVED' | 'REJECTED' | 'SENT_BACK',
    rejectionReason?: string,
    comment?: string
  ) =>
    apiRequest<{ requisition: unknown }>(`/store/requisitions/${requisitionId}/decision`, {
      method: 'POST',
      body: JSON.stringify({
        decision,
        ...(rejectionReason ? { rejectionReason } : {}),
        ...(comment?.trim() ? { comment: comment.trim() } : {}),
      }),
    }),
  submitShiftHandover: (body: {
    doneItems: string[];
    unfinishedItems: string[];
    carryToTomorrow: string[];
    unfinishedReason?: string;
    notes?: string;
  }) =>
    apiRequest<{ handover: ShiftHandover; message: string }>('/store/handover', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  issueToProduction: (body: unknown) =>
    apiRequest<{ movement: unknown }>('/store/movements/issue-to-production', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  dispatchStoreToButchery: (body: {
    batchId: string;
    targetBranchId: string;
    toColdRoomId?: string;
    quantityKg: number;
    pieces?: number;
    notes?: string;
  }) =>
    apiRequest<{ movement: unknown }>('/store/movements/dispatch-to-butchery', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  dispatchStoreToOrder: (body: {
    batchId: string;
    targetOrderId: string;
    quantityKg: number;
    pieces?: number;
    notes?: string;
  }) =>
    apiRequest<{ movement: unknown }>('/store/movements/dispatch-to-order', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  recordPersonalUse: (body: {
    batchId: string;
    quantityKg: number;
    pieces?: number;
    recipientName: string;
    reason: string;
    notes?: string;
  }) =>
    apiRequest<{ movement: unknown }>('/store/movements/personal-use', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  sendFromButchery: (body: {
    batchId: string;
    destination: 'STORE' | 'PRODUCTION';
    quantityKg: number;
    pieces?: number;
    toColdRoomId?: string;
    targetOrderId?: string;
    purposeCategory?: 'COLD_ROOM_STORAGE' | 'CLIENT_ORDER_FULFILLMENT' | 'PROCESSING';
    notes?: string;
  }) =>
    apiRequest<{ movement: unknown }>('/store/movements/from-butchery', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  releaseButcheryMovementToOrder: (
    movementId: string,
    body?: { targetOrderId?: string; notes?: string }
  ) =>
    apiRequest<{ movement: unknown; dispatchMovement: unknown }>(
      `/store/movements/${movementId}/release-to-order`,
      {
        method: 'POST',
        body: JSON.stringify(body ?? {}),
      }
    ),
  createProductionRequest: (body: {
    productId: string;
    requestedKg: number;
    purpose: string;
    neededBy: string;
    notes?: string;
  }) =>
    apiRequest<{ request: unknown }>('/store/production-requests', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  resubmitProductionRequest: (
    requestId: string,
    body: { requestedKg?: number; purpose?: string; neededBy?: string; notes?: string }
  ) =>
    apiRequest<{ request: unknown }>(`/store/production-requests/${requestId}/resubmit`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  decideProductionRequest: (
    requestId: string,
    body: {
      decision: 'APPROVE' | 'PARTIAL_APPROVE' | 'SEND_BACK' | 'REJECT';
      approvedKg?: number;
      reason?: string;
      comment?: string;
    }
  ) =>
    apiRequest<{ request: unknown }>(`/store/production-requests/${requestId}/decision`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  sendFromProduction: (body: unknown) =>
    apiRequest<{ movement: unknown }>('/store/movements/from-production', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  receiveStoreMovement: (
    movementId: string,
    body?: {
      toColdRoomId?: string;
      notes?: string;
      receiverName?: string;
      receiverPhone?: string;
      inspectionOutcome?: 'RESTOCK_USABLE' | 'WRITE_OFF_LOSS' | 'PARTIAL_SPLIT';
      usableKg?: number;
      lossKg?: number;
      inspectionNotes?: string;
    }
  ) =>
    apiRequest<{ movement: unknown; batch?: unknown; linkedWastageId?: string | null }>(
      `/store/movements/${movementId}/receive`,
      {
        method: 'POST',
        body: JSON.stringify(body ?? {}),
      }
    ),
  fetchPettyCashRegister: (mode: 'daily' | 'monthly', period?: string) =>
    apiRequest<PettyCashRegisterResponse>(
      `/finance/petty-cash?mode=${mode}${period ? `&period=${encodeURIComponent(period)}` : ''}`
    ),
  topUpPettyCash: (body: {
    fromAccountId: string;
    amountKes: number;
    transactionDate?: string;
    notes?: string;
  }) =>
    apiRequest<{ voucher: unknown; nextPettyBal: number }>('/finance/petty-cash/topup', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  fetchRevenueAnalysis: () =>
    apiRequest<RevenueAnalysisResponse>('/reports/revenue-analysis'),
  fetchEmployeeAccountsReadOnly: () =>
    apiRequest<{ readOnly: true; accounts: FinanceEmployeeAccount[] }>('/finance/employee-accounts'),
  fetchFinancialPeriods: () =>
    apiRequest<{ periods: FinancialPeriodItem[] }>('/finance/periods'),
  openFinancialPeriod: (body: { periodType: 'MONTHLY' | 'ANNUAL'; periodKey: string; notes?: string }) =>
    apiRequest<{ period: unknown }>('/finance/periods', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  closeFinancialPeriod: (periodId: string, notes?: string) =>
    apiRequest<{ period: unknown }>(`/finance/periods/${periodId}/close`, {
      method: 'POST',
      body: JSON.stringify({ ...(notes ? { notes } : {}) }),
    }),
  reopenFinancialPeriod: (periodId: string, reason: string) =>
    apiRequest<{ period: unknown }>(`/finance/periods/${periodId}/reopen`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  fetchFinanceStockControl: () =>
    apiRequest<FinanceStockControlResponse>('/finance/stock-control'),
  fetchFinanceItemsPrices: () =>
    apiRequest<FinanceItemsPricesResponse>('/finance/items-prices'),
  fetchFinancePurchasesTracking: (params?: {
    month?: string;
    supplierId?: string;
    productId?: string;
  }) => {
    const qs = new URLSearchParams();
    if (params?.month) qs.set('month', params.month);
    if (params?.supplierId) qs.set('supplierId', params.supplierId);
    if (params?.productId) qs.set('productId', params.productId);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return apiRequest<FinancePurchasesTrackingResponse>(`/finance/purchases-tracking${suffix}`);
  },
  fetchMonthlyItemProfit: (params?: {
    from?: string;
    to?: string;
    month?: string;
    productId?: string;
  }) => {
    const qs = new URLSearchParams();
    if (params?.from) qs.set('from', params.from);
    if (params?.to) qs.set('to', params.to);
    if (params?.month) qs.set('month', params.month);
    if (params?.productId) qs.set('productId', params.productId);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return apiRequest<MonthlyItemProfitResponse>(`/finance/monthly-item-profit${suffix}`);
  },
  fetchAccountingBooks: (params?: {
    from?: string;
    to?: string;
    month?: string;
    accountCode?: string;
    sync?: boolean;
  }) => {
    const qs = new URLSearchParams();
    if (params?.from) qs.set('from', params.from);
    if (params?.to) qs.set('to', params.to);
    if (params?.month) qs.set('month', params.month);
    if (params?.accountCode) qs.set('accountCode', params.accountCode);
    if (params?.sync) qs.set('sync', 'true');
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return apiRequest<AccountingBooksResponse>(`/finance/accounting-books${suffix}`);
  },
  rejectStoreMovement: (movementId: string, rejectionReason: string) =>
    apiRequest<{ movement: unknown }>(`/store/movements/${movementId}/reject`, {
      method: 'POST',
      body: JSON.stringify({ rejectionReason }),
    }),
  fetchNotificationFeed: async (params?: {
    category?: NotificationCategory;
    severity?: NotificationSeverity;
    unreadOnly?: boolean;
    search?: string;
    limit?: number;
  }): Promise<NotificationFeedResponse> => {
    const qs = new URLSearchParams();
    if (params?.category) qs.set('category', params.category);
    if (params?.severity) qs.set('severity', params.severity);
    if (params?.unreadOnly) qs.set('unreadOnly', '1');
    if (params?.search?.trim()) qs.set('search', params.search.trim());
    if (params?.limit) qs.set('limit', String(params.limit));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const raw = await apiRequest<{
      notifications: any[];
      unreadCount: number;
      unreadByCategory?: Record<string, number>;
      hasPerUserTracking?: boolean;
      serverTime: string;
    }>(`/notifications/feed${suffix}`);
    return {
      notifications: (raw.notifications ?? []).map(mapServerNotification),
      unreadCount: Number(raw.unreadCount ?? 0),
      unreadByCategory: raw.unreadByCategory ?? {},
      hasPerUserTracking: Boolean(raw.hasPerUserTracking),
      serverTime: raw.serverTime,
    };
  },
  markNotificationRead: (notificationId: string) =>
    apiRequest<{ notification?: unknown; localOnly?: boolean; perUser?: boolean }>(
      `/store/notifications/${notificationId}/read`,
      { method: 'POST' }
    ),
  markAllNotificationsRead: (category?: NotificationCategory) =>
    apiRequest<{ ok: boolean; markedCount?: number; perUser?: boolean }>(
      '/store/notifications/read-all',
      {
        method: 'POST',
        ...(category ? { body: JSON.stringify({ category }) } : {}),
      }
    ),
  paySupplierInvoice: (
    invoiceId: string,
    body: {
      cashAccountId: string;
      paymentMethod: 'BANK' | 'MPESA' | 'CASH';
      paymentReference: string;
      note?: string;
    }
  ) =>
    apiRequest<{ invoice: unknown }>(`/purchases/invoices/${invoiceId}/pay`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  recordSupplierPayment: (
    poId: string,
    body: {
      sourceType: 'EXTERNAL' | 'ACCOUNT';
      cashAccountId?: string;
      amountKes: number;
      paymentDate: string;
      paymentMethod: 'MPESA' | 'BANK' | 'CASH';
      paymentReference: string;
      supplierInvoiceId?: string;
      notes?: string;
    }
  ) =>
    apiRequest<{ payment: SupplierPayment; workflowStatus: string }>(
      `/purchases/orders/${poId}/payments`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      }
    ),
  closePoShort: (poId: string, reason: string) =>
    apiRequest<{ purchaseOrder: unknown; deliveredValueKes: number; releasedCommitmentKes: number }>(
      `/purchases/orders/${poId}/close-short`,
      {
        method: 'POST',
        body: JSON.stringify({ reason }),
      }
    ),
  updateGrnDetails: (
    grnId: string,
    body: {
      receivedDate?: string;
      deliveryNoteNumber?: string;
      condition?: string;
      conditionNotes?: string;
    }
  ) =>
    apiRequest<{ grn: unknown }>(`/purchases/grns/${grnId}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  printGrn: (grnId: string) =>
    apiRequest<{ grn: unknown; isCopy: boolean; printCount: number }>(
      `/purchases/grns/${grnId}/print`,
      { method: 'POST' }
    ),
  sendGrnToProcurement: (grnId: string) =>
    apiRequest<{ grn: unknown }>(`/purchases/grns/${grnId}/send-to-procurement`, {
      method: 'POST',
    }),
  receiveGrnBalance: (grnId: string, body: unknown) =>
    apiRequest<{ grn: unknown; workflowStatus: string }>(
      `/purchases/grns/${grnId}/receive-balance`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      }
    ),
  decideGrnProcurement: (
    grnId: string,
    body: {
      decision: 'APPROVED' | 'RETURNED' | 'FLAG_MISMATCH';
      reason?: string;
      mismatchReason?: string;
      comment?: string;
      supplierInvoiceId?: string;
      supplierInvoiceRef?: string;
      invoiceDate?: string;
      invoiceAmountKes?: number;
    }
  ) =>
    apiRequest<{ grn: unknown; linkedInvoice?: unknown }>(
      `/purchases/grns/${grnId}/procurement-decision`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      }
    ),
  resolveGrnMismatch: (
    grnId: string,
    body: {
      supplierInvoiceRef?: string;
      invoiceDate?: string;
      invoiceAmountKes: number;
      resolutionNote: string;
      approveNow?: boolean;
    }
  ) =>
    apiRequest<{ grn: unknown }>(`/purchases/grns/${grnId}/resolve-mismatch`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  createPaymentVoucher: (body: {
    grnId: string;
    supplierInvoiceId?: string;
    amountKes: number;
    paymentMethod: 'MPESA' | 'BANK' | 'CASH';
    voucherDate?: string;
    notes?: string;
  }) =>
    apiRequest<{ voucher: PaymentVoucher }>('/purchases/vouchers', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  decidePaymentVoucher: (
    voucherId: string,
    decision: 'APPROVED' | 'REJECTED',
    reason?: string
  ) =>
    apiRequest<{ voucher: PaymentVoucher }>(`/purchases/vouchers/${voucherId}/decision`, {
      method: 'POST',
      body: JSON.stringify({ decision, ...(reason ? { reason } : {}) }),
    }),
  printPaymentVoucher: (voucherId: string) =>
    apiRequest<{ voucher: PaymentVoucher; isCopy: boolean; printCount: number }>(
      `/purchases/vouchers/${voucherId}/print`,
      { method: 'POST' }
    ),
  payPaymentVoucher: (
    voucherId: string,
    body: {
      amountKes: number;
      paymentDate: string;
      paymentMethod: 'MPESA' | 'BANK' | 'CASH';
      paymentReference: string;
      notes?: string;
    }
  ) =>
    apiRequest<{
      voucher: PaymentVoucher;
      payment: SupplierPayment;
      purchaseOrder: unknown;
      workflowStatus: string;
      supplierPayableBalanceKes: number;
    }>(`/purchases/vouchers/${voucherId}/pay`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  fetchSupplierStatement: (supplierId: string) =>
    apiRequest<SupplierStatementReport>(`/purchases/suppliers/${supplierId}/statement`),
  fetchPurchaseStatement: (poId: string) =>
    apiRequest<PurchaseStatementReport>(`/purchases/orders/${poId}/statement`),
  recordCashTransaction: (body: unknown) =>
    apiRequest<{ cashTransaction: unknown }>('/finance/cash-transactions', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  submitCashTransaction: (
    id: string,
    body?: {
      amountKes?: number;
      cashAccountId?: string;
      description?: string;
      referenceCode?: string;
      counterparty?: string;
    }
  ) =>
    apiRequest<{ cashTransaction: unknown }>(`/finance/cash-transactions/${id}/submit`, {
      method: 'PATCH',
      body: JSON.stringify(body ?? {}),
    }),
  decideCashTransaction: (
    id: string,
    decision: 'APPROVED' | 'REJECTED' | 'SENT_BACK',
    rejectionReason?: string
  ) =>
    apiRequest<{ cashTransaction: unknown }>(`/finance/cash-transactions/${id}/decision`, {
      method: 'POST',
      body: JSON.stringify({ decision, ...(rejectionReason ? { rejectionReason } : {}) }),
    }),
  recordClientDebt: (
    customerId: string,
    body: {
      branchId: string;
      referenceCode: string;
      description: string;
      amountKes: number;
      dueDate: string;
    }
  ) =>
    apiRequest<{ debt: unknown; newBalanceKes: number }>(`/finance/customers/${customerId}/debts`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  settleClientDebt: (
    customerId: string,
    debtId: string,
    body: {
      amountKes: number;
      cashAccountId?: string;
      method: 'BANK' | 'MPESA' | 'CASH';
      referenceCode: string;
      note?: string;
    }
  ) =>
    apiRequest<{ debt: unknown; payment: unknown }>(
      `/finance/customers/${customerId}/debts/${debtId}/settle`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      }
    ),
  fetchCustomerStatement: (customerId: string, fromDate?: string, toDate?: string) => {
    const q = new URLSearchParams();
    if (fromDate) q.set('from', fromDate);
    if (toDate) q.set('to', toDate);
    const qs = q.toString();
    return apiRequest<CustomerStatementReport>(
      `/finance/customers/${customerId}/statement${qs ? `?${qs}` : ''}`
    );
  },
  logCustomerReminder: (customerId: string, channel: 'WHATSAPP' | 'PDF_DOWNLOAD', note?: string) =>
    apiRequest(`/finance/customers/${customerId}/reminder`, {
      method: 'POST',
      body: JSON.stringify({ channel, ...(note ? { note } : {}) }),
    }),
  fetchCashFlowStatement: (fromDate?: string, toDate?: string) => {
    const q = new URLSearchParams();
    if (fromDate) q.set('from', fromDate);
    if (toDate) q.set('to', toDate);
    const qs = q.toString();
    return apiRequest<CashFlowStatementReport>(`/finance/cash-flow${qs ? `?${qs}` : ''}`);
  },
  recordButcheryDailySale: (body: unknown) =>
    apiRequest<{ butcherySale: unknown }>('/finance/butchery-sales', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  submitButcheryDailySale: (
    id: string,
    body?: {
      cashKes?: number;
      mpesaKes?: number;
      bankKes?: number;
      creditKes?: number;
      totalKgSold?: number;
      receiptsCount?: number;
      cashAccountId?: string;
      notes?: string;
    }
  ) =>
    apiRequest<{ butcherySale: unknown }>(`/finance/butchery-sales/${id}/submit`, {
      method: 'PATCH',
      body: JSON.stringify(body ?? {}),
    }),
  decideButcheryDailySale: (
    id: string,
    decision: 'APPROVED' | 'REJECTED' | 'SENT_BACK',
    rejectionReason?: string
  ) =>
    apiRequest<{ butcherySale: unknown }>(`/finance/butchery-sales/${id}/decision`, {
      method: 'POST',
      body: JSON.stringify({ decision, ...(rejectionReason ? { rejectionReason } : {}) }),
    }),
  fetchButcheryOverview: () =>
    apiRequest<ButcheryOverviewResponse>('/butchery/overview'),
  createButcheryProduct: (body: CreateButcheryProductInput) =>
    apiRequest<{ product: ButcheryLiveProduct }>('/butchery/products', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateButcheryProduct: (productId: string, body: UpdateButcheryProductInput) =>
    apiRequest<{ productId: string }>(`/butchery/products/${productId}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  createButcheryBranch: (body: CreateButcheryBranchInput) =>
    apiRequest<{ branch: ButcheryLiveBranch }>('/butchery/branches', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateButcheryBranchConfig: (branchId: string, body: UpdateButcheryBranchInput) =>
    apiRequest<{ branchConfig: unknown }>(`/butchery/branches/${branchId}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  createButcherySalesperson: (body: CreateButcherySalespersonInput) =>
    apiRequest<{ salesperson: ButcherySalespersonSummary }>('/butchery/salespersons', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateButcherySalesperson: (userId: string, body: UpdateButcherySalespersonInput) =>
    apiRequest<{ salesperson: ButcherySalespersonSummary }>(`/butchery/salespersons/${userId}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  fetchButcheryPosState: (branchId?: string) => {
    const qs = branchId ? `?branchId=${encodeURIComponent(branchId)}` : '';
    return apiRequest<ButcheryPosStateResponse>(`/butchery/pos-state${qs}`);
  },
  createButcherySale: (body: CreateButcherySaleInput) =>
    apiRequest<{ duplicate: boolean; sale: ButcherySaleRecord }>('/butchery/sales', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  receiveButcheryStock: (body: ReceiveButcheryStockInput) =>
    apiRequest<{ batch: unknown }>('/butchery/stock/receive', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  recordButcheryLoss: (body: RecordButcheryLossInput) =>
    apiRequest<{ loss: unknown }>('/butchery/stock/losses', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  submitButcheryEodCount: (body: SubmitButcheryEodInput) =>
    apiRequest<{ eodCount: ButcheryEodCountRecord }>('/butchery/stock/eod-count', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  fetchButcheryOrdersDebts: (branchId?: string) => {
    const qs = branchId ? `?branchId=${encodeURIComponent(branchId)}` : '';
    return apiRequest<ButcheryOrdersDebtsResponse>(`/butchery/orders-debts${qs}`);
  },
  createButcheryCarcassOrder: (body: CreateButcheryCarcassOrderInput) =>
    apiRequest<{ carcassOrder: ButcheryCarcassOrderItem }>('/butchery/carcass-orders', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  transitionButcheryCarcassOrder: (orderId: string, body: TransitionButcheryCarcassOrderInput) =>
    apiRequest<{ carcassOrder: ButcheryCarcassOrderItem }>(
      `/butchery/carcass-orders/${orderId}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify(body),
      }
    ),
  collectButcheryDebt: (debtId: string, body: CollectButcheryDebtInput) =>
    apiRequest<CollectButcheryDebtResponse>(`/butchery/debts/${debtId}/collect`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  fetchButcheryAnalytics: (params: { period: 'daily' | 'monthly'; branchId?: string }) => {
    const q = new URLSearchParams();
    q.set('period', params.period);
    if (params.branchId) q.set('branchId', params.branchId);
    return apiRequest<ButcheryAnalyticsResponse>(`/butchery/analytics?${q.toString()}`);
  },
  previewCarcassCosting: (body: CarcassCostPreviewInput) =>
    apiRequest<CarcassCostPreviewResult>('/butchery/analytics/carcass-cost-preview', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  initiateButcheryBuyGoodsStk: (body: { branchId?: string; phoneNumber: string; amountKes: number }) =>
    apiRequest<{ prompt: ButcheryMpesaPromptRecord }>('/butchery/mpesa/stk-push', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  fetchButcheryMpesaPromptStatus: (checkoutRequestId: string) =>
    apiRequest<{ prompt: ButcheryMpesaPromptRecord }>(
      `/butchery/mpesa/prompts/${encodeURIComponent(checkoutRequestId)}`
    ),
  simulateButcheryMpesaPrompt: (checkoutRequestId: string, succeed: boolean) =>
    apiRequest<{ prompt: ButcheryMpesaPromptRecord }>('/butchery/mpesa/simulate', {
      method: 'POST',
      body: JSON.stringify({ checkoutRequestId, succeed }),
    }),
  fetchSuppliesOverview: () => apiRequest<SupplyOverviewResponse>('/supplies/overview'),
  checkSimilarSupplyItems: (name: string, excludeId?: string) => {
    const qs = new URLSearchParams({ name });
    if (excludeId) qs.set('excludeId', excludeId);
    return apiRequest<{ matches: SupplyItem[] }>(`/supplies/items/similar?${qs.toString()}`);
  },
  createSupplyCategory: (body: { name: string; codePrefix?: string; description?: string }) =>
    apiRequest<{ category: SupplyCategory }>('/supplies/categories', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  createSupplyItem: (body: {
    name: string;
    categoryId: string;
    unit: string;
    reorderLevel: number;
    openingQty?: number;
    defaultUnitCostKes?: number;
    departmentDefault?: string;
    notes?: string;
    allowSimilar?: boolean;
  }) =>
    apiRequest<{ item: SupplyItem; similarWarningCount?: number }>('/supplies/items', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateSupplyItem: (
    id: string,
    body: {
      name?: string;
      categoryId?: string;
      unit?: string;
      reorderLevel?: number;
      defaultUnitCostKes?: number;
      departmentDefault?: string | null;
      notes?: string | null;
      active?: boolean;
    }
  ) =>
    apiRequest<{ item: SupplyItem }>(`/supplies/items/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  adjustSupplyItemStock: (
    id: string,
    body: { deltaQty: number; reason: string; department?: string; referenceCode?: string }
  ) =>
    apiRequest<{ item: SupplyItem; movement: unknown }>(`/supplies/items/${id}/adjust`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  issueSupplyItem: (
    id: string,
    body: { quantity: number; recipientName: string; department: string; issueDate?: string; notes?: string }
  ) =>
    apiRequest<{ item: SupplyItem; movement: unknown }>(`/supplies/items/${id}/issue`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  createSupplyVendor: (body: {
    name: string;
    branch: string;
    exactLocation: string;
    phone: string;
    suppliesWhat: string;
    notes?: string;
  }) =>
    apiRequest<{ vendor: SupplyVendor }>('/supplies/vendors', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateSupplyVendor: (
    id: string,
    body: {
      name?: string;
      branch?: string;
      exactLocation?: string;
      phone?: string;
      suppliesWhat?: string;
      notes?: string | null;
      active?: boolean;
    }
  ) =>
    apiRequest<{ vendor: SupplyVendor }>(`/supplies/vendors/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  createSupplyEquipment: (body: {
    name: string;
    categoryName: string;
    serialOrReg?: string;
    location: string;
    department?: string;
    notes?: string;
  }) =>
    apiRequest<{ equipment: SupplyEquipment }>('/supplies/equipment', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  createSupplyFuelLog: (body: {
    vendorId: string;
    equipmentId?: string;
    stationName?: string;
    location: string;
    vehicleOrMachine: string;
    litres: number;
    pricePerLitreKes: number;
    receiptNumber: string;
    fuelledByName: string;
    fuelDate?: string;
    department: string;
    notes?: string;
  }) =>
    apiRequest<{ fuelLog: SupplyFuelLog; requisition: SupplyRequisition }>('/supplies/fuel', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  createSupplyRepairJob: (body: {
    equipmentId: string;
    vendorId: string;
    faultDescription: string;
    location: string;
    costKes: number;
    receiptNumber?: string;
    repairDate?: string;
    department: string;
  }) =>
    apiRequest<{ repairJob: SupplyRepairJob; requisition: SupplyRequisition }>('/supplies/repairs', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  createSupplyRequisition: (body: {
    title: string;
    requestType?: SupplyRecordType;
    department: string;
    vendorId?: string;
    equipmentId?: string;
    notes?: string;
    submitNow?: boolean;
    items: Array<{
      supplyItemId?: string;
      description: string;
      unit: string;
      requestedQty: number;
      estimatedUnitCostKes: number;
    }>;
  }) =>
    apiRequest<{ requisition: SupplyRequisition }>('/supplies/requisitions', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  decideSupplyRequisition: (
    id: string,
    body: { decision: 'APPROVED' | 'SENT_BACK' | 'REJECTED'; reason?: string; comment?: string }
  ) =>
    apiRequest<{ requisition: SupplyRequisition }>(`/supplies/requisitions/${id}/decision`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  createSupplyLpo: (body: {
    requisitionId: string;
    vendorId: string;
    expectedDate: string;
    department?: string;
    location?: string;
    description?: string;
    items: Array<{
      supplyItemId?: string;
      description: string;
      unit: string;
      orderedQty: number;
      unitCostKes: number;
    }>;
  }) =>
    apiRequest<{ lpo: SupplyLpo }>('/supplies/lpos', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  decideSupplyLpo: (
    id: string,
    body: { decision: 'APPROVED' | 'SENT_BACK' | 'REJECTED'; rejectionReason?: string; comment?: string }
  ) =>
    apiRequest<{ lpo: SupplyLpo }>(`/supplies/lpos/${id}/decision`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  releaseSupplyLpo: (id: string) =>
    apiRequest<{ lpo: SupplyLpo }>(`/supplies/lpos/${id}/release`, { method: 'POST', body: '{}' }),
  sendSupplyLpoToVendor: (id: string, channel: 'WhatsApp' | 'Email' | 'Printed Hand-off') =>
    apiRequest<{ lpo: SupplyLpo }>(`/supplies/lpos/${id}/send-to-vendor`, {
      method: 'POST',
      body: JSON.stringify({ channel }),
    }),
  createSupplyGrn: (body: {
    poId: string;
    receivedDate: string;
    deliveryNoteNumber: string;
    condition: string;
    conditionNotes?: string;
    lines: Array<{ poItemId: string; receivedQty: number; acceptedQty: number; rejectedQty: number }>;
  }) =>
    apiRequest<{ grn: SupplyGrn; workflowStatus: string }>('/supplies/grns', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateSupplyGrn: (
    id: string,
    body: { receivedDate?: string; deliveryNoteNumber?: string; condition?: string; conditionNotes?: string }
  ) =>
    apiRequest<{ grn: SupplyGrn }>(`/supplies/grns/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  printSupplyGrn: (id: string) =>
    apiRequest<{ grn: SupplyGrn; isCopy: boolean; printCount: number }>(`/supplies/grns/${id}/print`, {
      method: 'POST',
    }),
  sendSupplyGrnToProcurement: (id: string) =>
    apiRequest<{ grn: SupplyGrn }>(`/supplies/grns/${id}/send-to-procurement`, { method: 'POST' }),
  decideSupplyGrnProcurement: (
    id: string,
    body: {
      decision: 'APPROVED' | 'RETURNED';
      reason?: string;
      comment?: string;
      supplierInvoiceRef?: string;
      supplierInvoiceDate?: string;
      supplierInvoiceKes?: number;
    }
  ) =>
    apiRequest<{ grn: SupplyGrn }>(`/supplies/grns/${id}/procurement-decision`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  confirmSupplyServiceDone: (
    lpoId: string,
    body: { receiptNumber: string; completionDate?: string; finalCostKes?: number; completionNote?: string }
  ) =>
    apiRequest<{ lpo: SupplyLpo }>(`/supplies/lpos/${lpoId}/confirm-service`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  reviewSupplyServiceProcurement: (
    lpoId: string,
    body: {
      supplierInvoiceRef: string;
      supplierInvoiceDate?: string;
      finalAmountKes: number;
      comment?: string;
    }
  ) =>
    apiRequest<{ lpo: SupplyLpo }>(`/supplies/lpos/${lpoId}/procurement-review-service`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  createSupplyPaymentVoucher: (body: {
    poId: string;
    grnId?: string;
    fuelLogId?: string;
    repairJobId?: string;
    supplierInvoiceRef: string;
    supplierInvoiceDate?: string;
    voucherDate?: string;
    amountKes: number;
    paymentMethod: 'MPESA' | 'BANK' | 'CASH';
    paymentMode: 'ACCOUNT' | 'EXTERNAL';
    sourceAccountId?: string;
    notes?: string;
  }) =>
    apiRequest<{ voucher: SupplyPaymentVoucher }>('/supplies/vouchers', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  decideSupplyPaymentVoucher: (id: string, decision: 'APPROVED' | 'REJECTED', reason?: string) =>
    apiRequest<{ voucher: SupplyPaymentVoucher }>(`/supplies/vouchers/${id}/decision`, {
      method: 'POST',
      body: JSON.stringify({ decision, ...(reason ? { reason } : {}) }),
    }),
  printSupplyPaymentVoucher: (id: string) =>
    apiRequest<{ voucher: SupplyPaymentVoucher; isCopy: boolean; printCount: number }>(
      `/supplies/vouchers/${id}/print`,
      { method: 'POST' }
    ),
  paySupplyPaymentVoucher: (
    id: string,
    body: {
      amountKes: number;
      paymentDate: string;
      paymentMethod: 'MPESA' | 'BANK' | 'CASH';
      paymentMode: 'ACCOUNT' | 'EXTERNAL';
      sourceAccountId?: string;
      paymentReference: string;
      supplierInvoiceRef?: string;
      notes?: string;
    }
  ) =>
    apiRequest<{ voucher: SupplyPaymentVoucher; receiptNumber: string }>(`/supplies/vouchers/${id}/pay`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  fetchSupplySpendReport: (params: {
    period: 'month' | 'year';
    year?: string;
    month?: string;
    department?: string;
    categoryId?: string;
    vendorId?: string;
  }) => {
    const qs = new URLSearchParams({ period: params.period });
    if (params.year) qs.set('year', params.year);
    if (params.month) qs.set('month', params.month);
    if (params.department) qs.set('department', params.department);
    if (params.categoryId) qs.set('categoryId', params.categoryId);
    if (params.vendorId) qs.set('vendorId', params.vendorId);
    return apiRequest<SupplySpendReport>(`/supplies/reports/spend?${qs.toString()}`);
  },
};

export type RetailButcheryStatusApi = 'ACTIVE' | 'COMING_SOON' | 'PAUSED' | 'PLANT_ONLY';
export type CutCostingMethodApi = 'SALES_VALUE_ALLOCATION' | 'MANUAL_RECIPE' | 'STANDARD_COST';

export interface ButcheryLiveBranch {
  id: string;
  code: string;
  name: string;
  city: string;
  address: string;
  phone: string;
  managerName: string;
  isCentralPlant: boolean;
  retailStatus: RetailButcheryStatusApi;
  isMainButchery: boolean;
  mpesaMode: string;
  mpesaTransactionType: string;
  mpesaTillNumber: string | null;
  mpesaStoreNumber: string | null;
  scaleProtocol: string;
  allowOfflineSales: boolean;
  notes: string | null;
}

export interface ButcheryLiveProduct {
  id: string;
  sku: string;
  name: string;
  category:
  | 'BEEF'
  | 'GOAT'
  | 'LAMB'
  | 'MUTTON'
  | 'FISH'
  | 'CHICKEN'
  | 'CAPON'
  | 'PORK'
  | 'GOAT_LAMB'
  | 'VALUE_ADDED'
  | 'SOUP'
  | 'OTHER';
  unit: 'KG' | 'TRAY' | 'CARTON' | 'PIECE' | 'CUP';
  unitWeightKg: number;
  reorderLevelKg: number;
  imageUrl: string;
  availableInButchery: boolean;
  retailPriceKes: number | null;
  costingMethod: CutCostingMethodApi;
  standardCostPerKg: number | null;
  manualRecipeCostKes: number | null;
  carcassSourceProductId: string | null;
  displayOrder: number;
  quickSalePinned: boolean;
  updatedByName: string | null;
}

export interface ButcheryRawCarcassOption {
  id: string;
  sku: string;
  name: string;
  category: string;
  standardCostPerKg: number;
}

export interface ButcherySalespersonSummary {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: string;
  active: boolean;
  branchId: string;
  lastLoginAt: string | null;
  branch: { id: string; code: string; name: string; city: string };
}

export interface ButcheryOverviewResponse {
  actorScope: {
    role: string;
    branchId: string;
    activeBranchId: string;
    isSalespersonLocked: boolean;
    canManageSetup: boolean;
    canManageUsers: boolean;
    canViewCosts: boolean;
  };
  branches: ButcheryLiveBranch[];
  products: ButcheryLiveProduct[];
  rawCarcassProducts: ButcheryRawCarcassOption[];
  salespersons: ButcherySalespersonSummary[];
}

export interface CreateButcheryProductInput {
  sku: string;
  name: string;
  category: ButcheryLiveProduct['category'];
  unit: ButcheryLiveProduct['unit'];
  unitWeightKg: number;
  retailPriceKes: number;
  standardCostPerKg: number;
  costingMethod: CutCostingMethodApi;
  manualRecipeCostKes?: number | null;
  carcassSourceProductId?: string | null;
  reorderLevelKg?: number;
  quickSalePinned?: boolean;
}

export interface UpdateButcheryProductInput {
  name?: string;
  retailPriceKes?: number;
  standardCostPerKg?: number;
  availableInButchery?: boolean;
  costingMethod?: CutCostingMethodApi;
  manualRecipeCostKes?: number | null;
  carcassSourceProductId?: string | null;
  quickSalePinned?: boolean;
}

export interface CreateButcheryBranchInput {
  code: string;
  name: string;
  city: string;
  address: string;
  managerName: string;
  phone: string;
  retailStatus?: 'ACTIVE' | 'COMING_SOON' | 'PAUSED';
  notes?: string | null;
}

export interface UpdateButcheryBranchInput {
  retailStatus?: RetailButcheryStatusApi;
  mpesaTillNumber?: string | null;
  mpesaStoreNumber?: string | null;
  scaleProtocol?: string;
  allowOfflineSales?: boolean;
  notes?: string | null;
}

export interface CreateButcherySalespersonInput {
  name: string;
  email: string;
  phone: string;
  password: string;
  branchId: string;
}

export interface UpdateButcherySalespersonInput {
  active?: boolean;
  branchId?: string;
  password?: string;
}

export type ButcheryPaymentMethodApi = 'CASH' | 'MPESA' | 'CREDIT' | 'SPLIT';
export type ButcheryLossReasonApi = 'TRIM_BONE' | 'SHRINKAGE' | 'SPOILAGE' | 'SPILLAGE' | 'OTHER';

export interface ButcheryProductStockSummary {
  productId: string;
  remainingKg: number;
  availableQty: number;
  unit: ButcheryLiveProduct['unit'];
  batchCount: number;
  earliestExpiryDate: string | null;
  isLowStock: boolean;
}

export interface ButcheryStockBatchItem {
  id: string;
  batchCode: string;
  productId: string;
  productSku: string;
  productName: string;
  unit: ButcheryLiveProduct['unit'];
  initialKg: number;
  remainingKg: number;
  remainingQty: number;
  unitCostPerKg: number | null;
  receivedDate: string;
  expiryDate: string;
  sourceType: string;
  qualityGrade: string;
}

export interface ButcheryIncomingTransfer {
  id: string;
  movementCode: string;
  movementType?: string;
  status?: string;
  productId: string;
  productName: string;
  quantityKg: number;
  notes: string | null;
  createdByName: string;
  receivedByName?: string | null;
  receivedAt?: string | null;
  rejectionReason?: string | null;
  createdAt: string;
}

export interface ButcheryCreditCustomer {
  id: string;
  code: string;
  name: string;
  phone: string;
  city: string;
  creditLimitKes: number;
  currentBalanceKes: number;
  availableCreditKes: number;
  overdueDays: number;
  creditBlocked: boolean;
  blockReason: string | null;
}

export interface ButcherySaleLineItem {
  id: string;
  productId: string;
  productName: string;
  sku: string;
  category?: ButcheryLiveProduct['category'];
  unit: ButcheryLiveProduct['unit'];
  quantity: number;
  weightKg: number;
  unitPriceKes: number;
  lineTotalKes: number;
  unitCostKes?: number | null;
  lineCostKes?: number | null;
  scaleMeasured?: boolean;
}

export interface ButcherySaleRecord {
  id: string;
  receiptNumber: string;
  clientReceiptId: string;
  paymentMethod: ButcheryPaymentMethodApi;
  cashKes: number;
  mpesaKes: number;
  creditKes: number;
  totalKes: number;
  estimatedCogsKes: number | null;
  totalWeightKg: number;
  customerId: string | null;
  customerName: string | null;
  mpesaReceiptCode: string | null;
  mpesaPhone?: string | null;
  syncState: 'SYNCED_LIVE' | 'SYNCED_OFFLINE';
  soldByName: string;
  soldAt: string;
  notes?: string | null;
  items: ButcherySaleLineItem[];
}

export interface ButcheryLossItem {
  id: string;
  lossCode: string;
  productId: string;
  productSku: string;
  productName: string;
  reason: ButcheryLossReasonApi;
  quantity: number;
  unit: ButcheryLiveProduct['unit'];
  weightKg: number;
  estimatedLossKes: number | null;
  notes: string | null;
  recordedByName: string;
  recordedAt: string;
}

export interface ButcheryEodCountLineRecord {
  id: string;
  productId: string;
  productName: string;
  unit: ButcheryLiveProduct['unit'];
  expectedQty: number;
  physicalQty: number;
  expectedWeightKg: number;
  physicalWeightKg: number;
  varianceWeightKg: number;
  varianceValueKes: number | null;
  notes?: string | null;
}

export interface ButcheryEodCountRecord {
  id: string;
  countCode: string;
  countDateKey: string;
  expectedTotalKg: number;
  physicalTotalKg: number;
  varianceTotalKg: number;
  varianceValueKes: number | null;
  reconciledStock: boolean;
  notes?: string | null;
  countedByName: string;
  countedAt: string;
  lines: ButcheryEodCountLineRecord[];
}

export interface ButcheryPosStateResponse {
  branch: {
    id: string;
    code: string;
    name: string;
    retailStatus: RetailButcheryStatusApi;
    scaleProtocol?: string;
  };
  stockByProduct: ButcheryProductStockSummary[];
  batches: ButcheryStockBatchItem[];
  incomingPlantTransfers: ButcheryIncomingTransfer[];
  creditCustomers: ButcheryCreditCustomer[];
  todaySummary: {
    dateKey: string;
    receiptsCount: number;
    totalSalesKes: number;
    cashKes: number;
    mpesaKes: number;
    creditKes: number;
    totalWeightKg: number;
    estimatedCogsKes: number | null;
    lossesKg: number;
    lossesValueKes: number | null;
  };
  recentSales: ButcherySaleRecord[];
  recentLosses: ButcheryLossItem[];
  recentEodCounts: ButcheryEodCountRecord[];
}

export interface CreateButcherySaleInput {
  clientReceiptId: string;
  branchId?: string;
  paymentMethod: ButcheryPaymentMethodApi;
  customerId?: string | null;
  cashKes?: number;
  mpesaKes?: number;
  creditKes?: number;
  mpesaReceiptCode?: string | null;
  mpesaPhone?: string | null;
  syncState?: 'SYNCED_LIVE' | 'SYNCED_OFFLINE';
  offlineCreatedAt?: string | null;
  notes?: string | null;
  items: Array<{
    productId: string;
    quantity: number;
    scaleMeasured?: boolean;
  }>;
}

export interface ReceiveButcheryStockInput {
  branchId?: string;
  productId: string;
  quantity: number;
  sourceType?: 'central_plant_transfer' | 'local_poultry_delivery' | 'butchery_kitchen_pot' | 'direct_supplier';
  expiryDays?: number;
  unitCostPerKg?: number;
  qualityGrade?: string;
  notes?: string;
}

export interface RecordButcheryLossInput {
  branchId?: string;
  productId: string;
  reason: ButcheryLossReasonApi;
  quantity: number;
  notes?: string;
}

export interface SubmitButcheryEodInput {
  branchId?: string;
  reconcileStock?: boolean;
  notes?: string;
  lines: Array<{
    productId: string;
    physicalQty: number;
    notes?: string;
  }>;
}

export type CarcassDestinationTypeApi = 'HOTEL_CLIENT' | 'GILGIL_MAIN_BUTCHERY';
export type CarcassOrderStatusApi =
  | 'REQUESTED'
  | 'APPROVED'
  | 'WEIGHED_DISPATCHED'
  | 'DELIVERED'
  | 'CANCELLED';

export interface ButcheryCarcassProductOption {
  id: string;
  sku: string;
  name: string;
  category: string;
  unitWeightKg: number;
  hotelPricePerKgKes: number;
  internalTransferPerKgKes: number;
}

export interface ButcheryCarcassOrderItem {
  id: string;
  orderCode: string;
  destinationType: CarcassDestinationTypeApi;
  status: CarcassOrderStatusApi;
  customerId: string | null;
  customerName: string | null;
  carcassProductId: string;
  carcassProductName: string;
  carcassSku: string;
  carcassCount: number;
  estimatedWeightKg: number;
  actualWeightKg: number | null;
  pricePerKgKes: number;
  estimatedTotalKes: number;
  actualTotalKes: number | null;
  paymentMethod: ButcheryPaymentMethodApi;
  requestedDeliveryDate: string;
  vehicleReg: string | null;
  driverName: string | null;
  notes: string | null;
  rejectionReason: string | null;
  requestedByName: string;
  approvedByName: string | null;
  dispatchedByName: string | null;
  deliveredByName: string | null;
  linkedDebtId: string | null;
  linkedStockBatchId: string | null;
  createdAt: string;
}

export interface ButcheryDebtItem {
  id: string;
  debtCode: string;
  referenceCode: string;
  description: string;
  amountKes: number;
  paidKes: number;
  remainingKes: number;
  dueDate: string;
  status: string;
  isSettled: boolean;
  isOverdue: boolean;
  daysPastDue: number;
  recordedByName: string;
  createdAt: string;
  customer: {
    id: string;
    code: string;
    name: string;
    phone: string;
    creditLimitKes: number;
    currentBalanceKes: number;
    overdueDays: number;
  };
}

export interface ButcheryDebtPaymentItem {
  id: string;
  receiptNumber: string;
  amountKes: number;
  method: string;
  referenceCode: string;
  note: string | null;
  recordedAt: string;
  recordedByName: string;
  customerName: string;
  customerPhone: string;
}

export interface ButcheryOrdersDebtsResponse {
  branch: { id: string; code: string; name: string };
  canApproveOrders: boolean;
  summary: {
    openCarcassOrdersCount: number;
    dispatchedCarcassOrdersCount: number;
    openDebtsCount: number;
    overdueDebtsCount: number;
    totalReceivableKes: number;
    collectedTodayKes: number;
  };
  carcassProducts: ButcheryCarcassProductOption[];
  hotelCustomers: Array<{
    id: string;
    code: string;
    name: string;
    tier: string;
    city: string;
    phone: string;
    creditLimitKes: number;
    currentBalanceKes: number;
    availableCreditKes: number;
    overdueDays: number;
  }>;
  carcassOrders: ButcheryCarcassOrderItem[];
  debts: ButcheryDebtItem[];
  recentDebtPayments: ButcheryDebtPaymentItem[];
}

export interface CreateButcheryCarcassOrderInput {
  branchId?: string;
  destinationType: CarcassDestinationTypeApi;
  customerId?: string | null;
  carcassProductId: string;
  carcassCount: number;
  estimatedWeightKg: number;
  customPricePerKgKes?: number;
  paymentMethod?: 'CREDIT' | 'CASH' | 'MPESA';
  requestedDeliveryDate: string;
  notes?: string;
}

export interface TransitionButcheryCarcassOrderInput {
  status: 'APPROVED' | 'WEIGHED_DISPATCHED' | 'DELIVERED' | 'CANCELLED';
  actualWeightKg?: number;
  vehicleReg?: string;
  driverName?: string;
  rejectionReason?: string;
}

export interface CollectButcheryDebtInput {
  amountKes: number;
  method: 'CASH' | 'MPESA' | 'BANK';
  referenceCode?: string;
  note?: string;
}

export interface CollectButcheryDebtResponse {
  receiptNumber: string;
  amountKes: number;
  method: string;
  referenceCode: string;
  debtStatus: string;
  remainingDebtKes: number;
  customerBalanceKes: number;
}

export interface ButcheryAnalyticsProductRow {
  productId: string;
  sku: string;
  name: string;
  category: ButcheryLiveProduct['category'];
  unit: string;
  costingMethod: CutCostingMethodApi;
  retailPriceKes: number;
  qtySold: number;
  weightKgSold: number;
  revenueKes: number;
  cogsKes: number | null;
  grossProfitKes: number | null;
  marginPct: number | null;
  lossesKg: number;
  lossesValueKes: number | null;
  currentStockKg: number;
  lastSoldAt: string | null;
}

export interface ButcheryCarcassCostTemplate {
  carcassProductId: string;
  carcassSku: string;
  carcassName: string;
  inputWeightKg: number;
  purchaseCostPerKgKes: number;
  totalCarcassCostKes: number;
  trimWasteKg: number;
  yieldPct: number;
  totalProjectedRevenueKes: number;
  projectedProfitKes: number;
  projectedMarginPct: number;
  cuts: Array<{
    productId: string;
    sku: string;
    name: string;
    yieldWeightKg: number;
    retailPricePerKgKes: number;
    salesValueKes: number;
    salesSharePct: number;
    allocatedCostPerKgKes: number;
    allocatedTotalCostKes: number;
    profitKes: number;
    marginPct: number;
  }>;
}

export interface ButcheryMpesaPromptRecord {
  id: string;
  branchId: string;
  checkoutRequestId: string;
  merchantRequestId: string;
  phone254: string;
  amountKes: number;
  tillNumber: string;
  storeNumber: string;
  transactionType: string;
  mpesaMode: string;
  simulated: boolean;
  status: 'PENDING' | 'CONFIRMED' | 'FAILED' | 'CANCELLED';
  mpesaReceiptCode: string | null;
  resultDesc: string | null;
  customerMessage: string | null;
  linkedSaleId: string | null;
  requestedByName: string;
  confirmedAt: string | null;
  createdAt: string;
}

export interface ButcheryAnalyticsResponse {
  branch: { id: string; code: string; name: string };
  period: 'daily' | 'monthly';
  canViewProfit: boolean;
  pnlSummary: {
    receiptsCount: number;
    counterRevenueKes: number;
    hotelCarcassRevenueKes: number;
    totalRevenueKes: number;
    totalWeightKgSold: number;
    totalCogsKes: number | null;
    lossesKg: number;
    lossesValueKes: number | null;
    eodVarianceKg: number;
    eodVarianceKes: number | null;
    grossProfitKes: number | null;
    netButcheryProfitKes: number | null;
    grossMarginPct: number | null;
    netMarginPct: number | null;
    paymentMix: {
      cashKes: number;
      mpesaKes: number;
      creditKes: number;
    };
  };
  trendSeries: Array<{
    key: string;
    label: string;
    revenueKes: number;
    profitKes: number | null;
    weightKg: number;
    receiptsCount: number;
    lossesKg: number;
  }>;
  categoryBreakdown: Array<{
    category: ButcheryLiveProduct['category'];
    revenueKes: number;
    weightKg: number;
    unitsCount: number;
    cogsKes: number | null;
    grossProfitKes: number | null;
    marginPct: number | null;
  }>;
  bestSellers: ButcheryAnalyticsProductRow[];
  slowSellers: ButcheryAnalyticsProductRow[];
  productPerformance: ButcheryAnalyticsProductRow[];
  carcassCostingTemplates: ButcheryCarcassCostTemplate[];
  recipeCostItems: Array<{
    productId: string;
    sku: string;
    name: string;
    unit: string;
    retailPriceKes: number;
    recipeCostKes: number;
    profitPerUnitKes: number;
    marginPct: number;
  }>;
}

export interface CarcassCostPreviewInput {
  inputWeightKg: number;
  purchaseCostPerKgKes: number;
  trimWasteKg: number;
  cuts: Array<{
    productId?: string;
    name: string;
    yieldWeightKg: number;
    retailPricePerKgKes: number;
  }>;
}

export interface CarcassCostPreviewResult {
  inputWeightKg: number;
  purchaseCostPerKgKes: number;
  totalCarcassCostKes: number;
  trimWasteKg: number;
  totalOutputKg: number;
  shrinkageLossKg: number;
  yieldPct: number;
  totalProjectedRevenueKes: number;
  projectedProfitKes: number;
  projectedMarginPct: number;
  cuts: Array<{
    name: string;
    yieldWeightKg: number;
    retailPricePerKgKes: number;
    salesValueKes: number;
    salesSharePct: number;
    allocatedCostPerKgKes: number;
    allocatedTotalCostKes: number;
    profitKes: number;
    marginPct: number;
  }>;
}

export interface PettyCashVoucherItem {
  id: string;
  txCode: string;
  direction: 'IN' | 'OUT';
  category: string;
  status: string;
  amountKes: number;
  counterparty: string;
  referenceCode: string | null;
  description: string;
  transactionDate: string;
  createdAt: string;
  submittedByName: string;
  reviewedByName: string | null;
  cashAccountId: string;
  cashAccountName: string;
  branchName: string;
  runningBalanceKes: number;
}

export interface PettyCashRegisterResponse {
  mode: 'daily' | 'monthly';
  periodKey: string;
  pettyCashAccount: { id: string; code: string; name: string; balanceKes: number } | null;
  openingBalanceKes: number;
  totalInKes: number;
  totalOutKes: number;
  closingBalanceKes: number;
  vouchers: PettyCashVoucherItem[];
}

export interface RevenueSeriesPoint {
  periodKey: string;
  revenueKes: number;
  cogsKes: number;
  lossesKes: number;
  expensesKes: number;
  grossProfitKes: number;
  netProfitKes: number;
  marginPct: number;
  ordersCount: number;
  previousRevenueKes: number | null;
  deltaRevenueKes: number | null;
  deltaRevenuePct: number | null;
}

export interface RevenueAnalysisResponse {
  generatedAt: string;
  comparisons: {
    currentMonth: RevenueSeriesPoint | null;
    previousMonth: RevenueSeriesPoint | null;
    monthOverMonthPct: number | null;
    currentYear: RevenueSeriesPoint | null;
    previousYear: RevenueSeriesPoint | null;
    yearOverYearPct: number | null;
  };
  dailySeries: RevenueSeriesPoint[];
  monthlySeries: RevenueSeriesPoint[];
  yearlySeries: RevenueSeriesPoint[];
  byProduct: Array<{
    productId: string;
    sku: string;
    name: string;
    category: string;
    kgSold: number;
    revenueKes: number;
    cogsKes: number;
    profitKes: number;
    marginPct: number;
  }>;
  byOutlet: Array<{
    branchId: string;
    branchCode: string;
    branchName: string;
    wholesaleRevKes: number;
    retailRevKes: number;
    revenueKes: number;
    cogsKes: number;
    profitKes: number;
    marginPct: number;
  }>;
  byCustomerType: Array<{
    customerType: string;
    label: string;
    revenueKes: number;
    cogsKes: number;
    profitKes: number;
    marginPct: number;
    count: number;
  }>;
}

export interface FinanceEmployeeAccount {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: string;
  active: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  branchId: string;
  branchCode: string;
  branchName: string;
  branchCity: string;
}

export interface FinancialPeriodItem {
  id: string;
  periodKey: string;
  periodType: 'MONTHLY' | 'ANNUAL';
  label: string;
  startDate: string;
  endDate: string;
  status: 'OPEN' | 'CLOSED';
  revenueKes: number;
  cogsKes: number;
  grossProfitKes: number;
  expensesKes: number;
  lossesKes: number;
  netProfitKes: number;
  cashInKes: number;
  cashOutKes: number;
  pendingBlockers: {
    pendingCashTransactions: number;
    pendingDailySales: number;
    pendingSupplierInvoices: number;
    openChildMonths: number;
  };
  closedByName: string | null;
  closedAt: string | null;
  reopenCount: number;
  lastReopenedByName: string | null;
  lastReopenedAt: string | null;
  lastReopenReason: string | null;
  notes: string | null;
  events: Array<{
    id: string;
    action: string;
    actorName: string;
    actorRole: string;
    reason: string | null;
    createdAt: string;
  }>;
}

export interface FinanceStockControlResponse {
  readOnly: true;
  summary: {
    totalStockKg: number;
    totalStockValueKes: number;
    lowStockCount: number;
    totalLossKg: number;
    totalLossValueKes: number;
    byStage: Array<{
      stage: string;
      totalKg: number;
      reservedKg: number;
      valueKes: number;
      batchCount: number;
    }>;
  };
  batches: Array<{
    id: string;
    batchCode: string;
    locationStage: string;
    productId: string;
    productSku: string;
    productName: string;
    category: string;
    branchName: string;
    coldRoomName: string;
    remainingKg: number;
    reservedKg: number;
    unitCostPerKg: number;
    stockValueKes: number;
    expiryDate: string;
  }>;
  lowStockItems: Array<{
    productId: string;
    sku: string;
    name: string;
    category: string;
    freeStoreKg: number;
    reorderLevelKg: number;
    shortfallKg: number;
  }>;
  movements: Array<{
    id: string;
    movementCode: string;
    movementType: string;
    direction: 'IN' | 'OUT';
    status: string;
    productName: string;
    quantityKg: number;
    unitCostPerKg: number | null;
    valueKes: number | null;
    fromColdRoomName: string | null;
    toColdRoomName: string | null;
    targetBranchName: string | null;
    returnReason: string | null;
    inspectionOutcome: string | null;
    usableKg: number | null;
    lossKg: number | null;
    createdByName: string;
    receivedByName: string | null;
    createdAt: string;
    receivedAt: string | null;
    notes: string | null;
  }>;
  lossesByReason: Array<{
    reasonGroup: string;
    count: number;
    totalKg: number;
    totalValueKes: number;
  }>;
  losses: Array<{
    id: string;
    code: string;
    source: 'STORE_WASTAGE' | 'PRODUCTION_RETURN' | 'PRODUCTION_TRIM' | 'BUTCHERY_LOSS';
    reasonGroup: string;
    detail: string;
    productName: string;
    location: string;
    weightKg: number;
    valueKes: number;
    recordedBy: string;
    recordedAt: string;
    status: string;
  }>;
}

export type { FinanceItemsPricesResponse, FinancePurchasesTrackingResponse };

