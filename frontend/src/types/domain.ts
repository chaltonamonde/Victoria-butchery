export type RoleId =
  | 'admin'
  | 'ops'
  | 'finance'
  | 'procurement'
  | 'cashier'
  | 'store'
  | 'production'
  | 'butchery_salesperson';

export type ModuleId =
  | 'dashboard'
  | 'orders'
  | 'stock'
  | 'processing'
  | 'purchases'
  | 'deliveries'
  | 'customers'
  | 'payments'
  | 'butchery_hub'
  | 'butchery_demo'
  | 'reports'
  | 'users'
  | 'audit';

export type ThemeMode = 'dark' | 'light';

export type ProductCategory = 'beef' | 'goat_lamb' | 'value_added' | 'chicken' | 'fish' | 'soup' | 'other';

export type SellingUnit = 'kg' | 'tray' | 'carton' | 'piece' | 'cup';

export type CustomerTier =
  | 'internal_branch'
  | 'key_supermarket'
  | 'corporate_hotel'
  | 'small_butchery';

export type OrderStatus =
  | 'pending_credit_override'
  | 'approved'
  | 'packing'
  | 'dispatched'
  | 'delivered'
  | 'cancelled';

export type PaymentMode = 'credit' | 'mpesa' | 'cash' | 'bank';

export interface RoleDefinition {
  id: RoleId;
  label: string;
  shortLabel: string;
  userName: string;
  branchName: string;
  tagline: string;
  allowedModules: ModuleId[];
  canViewCompanyProfit: boolean;
  canEditFinance: boolean;
  canEditStockAndOrders: boolean;
  canEditPurchases?: boolean;
  canManageStore?: boolean;
  canReceiveSupplierStock?: boolean;
  canManageProduction?: boolean;
  canApprovePOOver250k: boolean;
  canApproveLpoAndPayment?: boolean;
  canApproveCreditOverride: boolean;
  canApproveWastageOver15kg: boolean;
}

export interface Branch {
  id: string;
  code: string;
  name: string;
  city: string;
  isCentralPlant: boolean;
  retailStatus?: 'ACTIVE' | 'COMING_SOON' | 'PAUSED' | 'PLANT_ONLY';
  isMainButchery?: boolean;
  address: string;
  manager: string;
  phone: string;
}

export interface ColdRoom {
  id: string;
  branchId: string;
  name: string;
  zoneType: 'carcass_chiller' | 'primal_aging' | 'blast_freezer' | 'dispatch_chiller';
  targetTempC: number;
  currentTempC: number;
  humidityPct: number;
  capacityKg: number;
  status: 'optimal' | 'attention';
  sensorPulseOk: boolean;
}

export interface Product {
  id: string;
  sku: string;
  name: string;
  category: ProductCategory;
  isRawInput: boolean;
  unit: SellingUnit;
  unitWeightKg: number;
  standardCostPerKg: number;
  reorderLevelKg: number;
  taxCategory: 'EXEMPT' | 'VAT_16';
  etimsItemCode: string;
  imageUrl: string;
  tierPrices: Record<CustomerTier, number>;
}

export interface StockBatch {
  id: string;
  batchCode: string;
  productId: string;
  branchId: string;
  coldRoomId: string;
  initialKg: number;
  remainingKg: number;
  reservedKg: number;
  unitCostPerKg: number;
  receivedDate: string;
  expiryDate: string;
  sourceType: 'grn' | 'processing';
  locationStage?: 'STORE' | 'PRODUCTION' | 'BUTCHERY';
  qualityGrade: 'Prime A' | 'Choice B' | 'Standard';
}

export interface Customer {
  id: string;
  code: string;
  name: string;
  tier: CustomerTier;
  city: string;
  route: string;
  branchId: string;
  phone: string;
  kraPin: string;
  creditLimit: number;
  currentBalance: number;
  overdueDays: number;
}

export interface OrderItem {
  id?: string;
  productId: string;
  quantityUnits: number;
  weightKg: number;
  orderedWeightKg?: number;
  actualWeightKg?: number;
  unitPriceKes: number;
  lineTotalKes: number;
  taxCategory: 'EXEMPT' | 'VAT_16';
  vatKes: number;
}

export interface Order {
  id: string;
  orderNumber: string;
  customerId: string;
  branchId: string;
  createdByRole: RoleId;
  createdByName: string;
  createdAt: string;
  deliveryDate: string;
  status: OrderStatus;
  paymentMode: PaymentMode;
  items: OrderItem[];
  subtotalKes: number;
  vatKes: number;
  totalKes: number;
  actualCogsKes?: number;
  creditFlagReason?: string;
  overrideApprovedBy?: string;
  etimsControlCode?: string;
  catchWeightRecordedAt?: string;
  catchWeightByName?: string;
  notes?: string;
}

export interface ProcessingOutputLine {
  productId: string;
  outputWeightKg: number;
  trayCount: number;
  allocatedCostPerKg: number;
  allocatedTotalKes: number;
}

export interface ProcessingRun {
  id: string;
  runCode: string;
  createdAt: string;
  operator: string;
  coldRoomId: string;
  inputBatchId: string;
  inputProductId: string;
  inputWeightKg: number;
  inputCostTotalKes: number;
  outputs: ProcessingOutputLine[];
  trimWasteKg: number;
  shrinkageLossKg: number;
  yieldPercent: number;
  notes?: string;
}

export interface Supplier {
  id: string;
  code: string;
  name: string;
  region: string;
  specialty: string;
  phone: string;
  kraPin: string;
  payableBalanceKes: number;
  rating: number;
}

export interface PurchaseOrderItem {
  id?: string;
  productId: string;
  orderedKg: number;
  receivedKg?: number;
  unitCostPerKg: number;
  lineTotalKes: number;
}

export type PurchaseOrderStatus =
  | 'pending_finance_approval'
  | 'approved'
  | 'partially_received'
  | 'received'
  | 'rejected';

export type RequisitionWorkflowStatus =
  | 'DRAFT'
  | 'PENDING_PROCUREMENT'
  | 'SENT_BACK_TO_STORE'
  | 'APPROVED_FOR_LPO'
  | 'LPO_CREATED'
  | 'FULFILLED'
  | 'REJECTED';

export type LpoWorkflowStatus =
  | 'DRAFT'
  | 'PENDING_FINANCE_APPROVAL'
  | 'PENDING_MANAGER_APPROVAL'
  | 'PENDING_DIRECTOR_APPROVAL'
  | 'PENDING_FINANCE_RELEASE'
  | 'READY_TO_SEND_SUPPLIER'
  | 'SENT_TO_SUPPLIER'
  | 'PARTIALLY_RECEIVED'
  | 'GOODS_RECEIVED'
  | 'CLOSED_PAID'
  | 'SENT_BACK_TO_PROCUREMENT'
  | 'REJECTED';

export type InvoiceWorkflowStatus =
  | 'DRAFT'
  | 'PENDING_FINANCE_APPROVAL'
  | 'SENT_BACK_TO_PROCUREMENT'
  | 'APPROVED_FOR_PAYMENT'
  | 'PAID'
  | 'REJECTED';

export interface PurchaseOrder {
  id: string;
  poNumber: string;
  supplierId: string;
  destinationBranchId: string;
  createdAt: string;
  expectedDate: string;
  createdById?: string | null;
  createdBy: string;
  status: PurchaseOrderStatus;
  docStatus?: DocumentStatus;
  workflowStatus?: LpoWorkflowStatus;
  requisitionId?: string | null;
  submittedAt?: string | null;
  reviewedByName?: string | null;
  reviewedAt?: string | null;
  rejectionReason?: string | null;
  sentToSupplierAt?: string | null;
  sentToSupplierBy?: string | null;
  supplierDispatchChannel?: string | null;
  financeApprovedById?: string | null;
  financeApprovedByName?: string | null;
  financeApprovedAt?: string | null;
  financeComment?: string | null;
  financeAvailableCashKes?: number | null;
  managerApprovedById?: string | null;
  managerApprovedByName?: string | null;
  managerApprovedAt?: string | null;
  managerComment?: string | null;
  directorApprovedById?: string | null;
  directorApprovedByName?: string | null;
  directorApprovedAt?: string | null;
  directorComment?: string | null;
  releasedToProcurementById?: string | null;
  releasedToProcurementByName?: string | null;
  releasedToProcurementAt?: string | null;
  printedAt?: string | null;
  printedByName?: string | null;
  sentBackByName?: string | null;
  sentBackByRole?: RoleId | null;
  sentBackAt?: string | null;
  rejectedByName?: string | null;
  rejectedByRole?: RoleId | null;
  rejectedAt?: string | null;
  items: PurchaseOrderItem[];
  totalKes: number;
  approvedBy?: string;
  notes?: string;
}

export interface CashAccount {
  id: string;
  code: string;
  name: string;
  accountType: 'BANK' | 'MPESA' | 'CASH' | string;
  balanceKes: number;
}

export interface AccountCashSummary {
  hasCashAccountsConfigured: boolean;
  accounts: CashAccount[];
  totalCashKes: number;
  committedPendingKes: number;
  availableForLpoKes: number;
}

export interface SupplierInvoice {
  id: string;
  voucherNumber: string;
  supplierInvoiceRef: string;
  poId: string;
  supplierId: string;
  amountKes: number;
  invoiceDate: string;
  dueDate?: string | null;
  status: DocumentStatus;
  workflowStatus?: InvoiceWorkflowStatus;
  notes?: string | null;
  rejectionReason?: string | null;
  reviewComment?: string | null;
  sentBackByName?: string | null;
  sentBackAt?: string | null;
  fileName?: string | null;
  mimeType?: string | null;
  fileSizeBytes?: number | null;
  uploadedById: string;
  uploadedByName: string;
  submittedAt?: string | null;
  reviewedById?: string | null;
  reviewedByName?: string | null;
  reviewedAt?: string | null;
  paidFromAccountId?: string | null;
  paidByName?: string | null;
  paidAt?: string | null;
  paymentMethod?: string | null;
  paymentReference?: string | null;
  createdAt: string;
}

export interface GoodsReceivedNote {
  id: string;
  grnNumber: string;
  poId: string;
  poItemId?: string;
  supplierId: string;
  coldRoomId: string;
  receivedAt: string;
  receivedBy: string;
  qualityPassed: boolean;
  qualityGrade: 'Prime A' | 'Choice B' | 'Standard';
  tempAtIntakeC: number;
  totalWeightKg: number;
  totalValueKes: number;
  batchCode: string;
  expiryDate: string;
}

export interface WastageAdjustment {
  id: string;
  code: string;
  batchId: string;
  productId: string;
  coldRoomId: string;
  quantityKg: number;
  reason: string;
  reportedBy: string;
  createdAt: string;
  status: 'applied' | 'pending_ops_approval' | 'rejected';
  approvedBy?: string;
}

export type ApprovalType =
  | 'po_over_250k'
  | 'wastage_over_15kg'
  | 'credit_override'
  | 'credit_limit_change'
  | 'stock_reconcile_gain';

export interface PnlBranchSummary {
  id: string;
  name: string;
  revKes: number;
  cogsKes: number;
  marginPct: number;
}

export interface PnlSummaryReport {
  totalRevenueKes: number;
  totalCogsKes: number;
  butcheryDailySalesRevenueKes?: number;
  totalWastageLossKes: number;
  netStockAdjustmentLossKes: number;
  grossProfitKes: number;
  totalExpensesKes: number;
  netProfitKes: number;
  totalReceivablesKes: number;
  totalPayablesKes: number;
  branchBreakdown: PnlBranchSummary[];
  dailySalesSeries?: {
    date: string;
    orderSalesKes: number;
    dailySheetSalesKes: number;
    totalSalesKes: number;
    cogsKes: number;
    estimatedProfitKes: number;
  }[];
  monthlySalesSeries?: {
    month: string;
    revenueKes: number;
    cogsKes: number;
    expensesKes: number;
    grossProfitKes: number;
    netProfitKes: number;
    marginPct: number;
  }[];
}

export interface ApprovalRequest {
  id: string;
  type: ApprovalType;
  title: string;
  subtitle: string;
  metricBadge: string;
  requestedBy: string;
  requestedAt: string;
  requiredRole: 'finance' | 'ops';
  status: 'pending' | 'approved' | 'rejected';
  referenceId: string;
  proposedNumber?: number;
  metadata?: {
    batchId?: string;
    targetColdRoomId?: string;
    countedRemainingKg?: number;
    oldKg?: number;
    deltaKg?: number;
    reason?: string;
  };
}

export type DeliveryStatus = 'staged' | 'in_transit' | 'delivered' | 'issue';

export interface DeliveryDispatch {
  id: string;
  dispatchNumber: string;
  orderId: string;
  customerId: string;
  originBranchId: string;
  destinationCity: string;
  route: string;
  vehicleReg: string;
  driverName: string;
  driverPhone: string;
  coldBoxTempC: number;
  departureTime: string;
  etaText: string;
  deliveredAt?: string;
  receiverName?: string;
  status: DeliveryStatus;
  notes?: string;
  /** Extensible plug-in contract for future Phase 5 GPS telemetry provider */
  gpsPluginSlot: {
    connected: false;
    providerName: string | null;
  };
}

export interface PaymentRecord {
  id: string;
  receiptNumber: string;
  customerId: string;
  orderId?: string;
  amountKes: number;
  method: Exclude<PaymentMode, 'credit'>;
  referenceCode: string;
  type: 'account_settlement' | 'quick_sale';
  recordedBy: string;
  recordedAt: string;
  note?: string;
  itemsSummary?: string;
}

export type ExpenseCategory =
  | 'cold_room_power'
  | 'reefer_fuel'
  | 'packaging'
  | 'veterinary_levy'
  | 'branch_ops';

export interface ExpenseRecord {
  id: string;
  code: string;
  date: string;
  category: ExpenseCategory;
  branchId: string;
  description: string;
  amountKes: number;
  recordedBy: string;
}

export interface StaffUser {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: RoleId;
  branchId: string;
  active: boolean;
  totpEnabled?: boolean;
  lastActiveAt: string | null;
}

export type PrintableDocument =
  | { kind: 'invoice'; orderId: string }
  | { kind: 'delivery_note'; dispatchId: string }
  | { kind: 'purchase_order'; poId: string }
  | { kind: 'receipt'; paymentId: string }
  | { kind: 'daily_summary' }
  | { kind: 'haccp_cold_chain' }
  | { kind: 'stock_sheet'; branchId?: string }
  | { kind: 'requisition'; requisitionId: string }
  | { kind: 'client_statement'; customerId: string; fromDate?: string; toDate?: string }
  | { kind: 'cash_flow_statement'; fromDate?: string; toDate?: string }
  | { kind: 'payment_reminder'; customerId: string }
  | { kind: 'petty_cash_voucher'; voucherId: string }
  | { kind: 'petty_cash_sheet'; mode: 'daily' | 'monthly'; periodKey: string }
  | { kind: 'store_dispatch_note'; movementId: string }
  | { kind: 'production_return_note'; movementId: string };

export type DocumentStatus = 'draft' | 'pending' | 'approved' | 'rejected' | 'completed';

export type StoreMovementType =
  | 'SUPPLIER_TO_STORE'
  | 'STORE_TO_PRODUCTION'
  | 'STORE_TO_BUTCHERY'
  | 'STORE_TO_ORDER'
  | 'PRODUCTION_TO_STORE'
  | 'PRODUCTION_TO_BUTCHERY'
  | 'PRODUCTION_TO_ORDER';

export type ProductionRequestStatus =
  | 'DRAFT'
  | 'PENDING_STORE_REVIEW'
  | 'SENT_BACK_TO_PRODUCTION'
  | 'APPROVED'
  | 'PARTIALLY_FULFILLED'
  | 'FULFILLED'
  | 'REJECTED';

export type ProductionReturnReason = 'EXCESS_UNUSED' | 'FINISHED_GOODS' | 'DAMAGED' | 'SPOILED';

export type ReturnInspectionOutcome = 'RESTOCK_USABLE' | 'WRITE_OFF_LOSS' | 'PARTIAL_SPLIT';

export interface ProductionStockRequest {
  id: string;
  requestCode: string;
  status: ProductionRequestStatus;
  productId: string;
  requestedKg: number;
  approvedKg?: number | null;
  issuedKg: number;
  purpose: string;
  neededBy: string;
  notes?: string | null;
  reviewComment?: string | null;
  rejectionReason?: string | null;
  requestedById: string;
  requestedByName: string;
  reviewedById?: string | null;
  reviewedByName?: string | null;
  reviewedAt?: string | null;
  submittedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StockRequisitionItem {
  id: string;
  requisitionId: string;
  productId: string;
  requestedKg: number;
  currentStockKg: number;
  purpose?: string | null;
}

export interface StockRequisition {
  id: string;
  reqNumber: string;
  status: DocumentStatus;
  workflowStatus?: RequisitionWorkflowStatus;
  title: string;
  notes?: string | null;
  rejectionReason?: string | null;
  reviewComment?: string | null;
  targetBranchId: string;
  requestedById: string;
  requestedByName: string;
  reviewedById?: string | null;
  reviewedByName?: string | null;
  reviewedAt?: string | null;
  submittedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  items: StockRequisitionItem[];
}

export interface StoreMovement {
  id: string;
  movementCode: string;
  movementType: StoreMovementType;
  status: DocumentStatus;
  batchId?: string | null;
  productId: string;
  fromColdRoomId?: string | null;
  toColdRoomId?: string | null;
  targetBranchId?: string | null;
  targetOrderId?: string | null;
  poId?: string | null;
  grnId?: string | null;
  processingRunId?: string | null;
  productionRequestId?: string | null;
  deductedOnDispatch?: boolean;
  returnReason?: ProductionReturnReason | null;
  inspectionOutcome?: ReturnInspectionOutcome | null;
  usableKg?: number | null;
  lossKg?: number | null;
  inspectionNotes?: string | null;
  inspectedByName?: string | null;
  inspectedAt?: string | null;
  linkedWastageId?: string | null;
  receiverPhone?: string | null;
  quantityKg: number;
  unitCostPerKg?: number | null;
  notes?: string | null;
  rejectionReason?: string | null;
  createdById: string;
  createdByName: string;
  receivedById?: string | null;
  receivedByName?: string | null;
  receivedAt?: string | null;
  createdAt: string;
}

export type NotificationSeverity =
  | 'INFO'
  | 'SUCCESS'
  | 'ACTION_REQUIRED'
  | 'WARNING'
  | 'CRITICAL';

export type NotificationCategory =
  | 'PURCHASING'
  | 'STOCK'
  | 'PRODUCTION'
  | 'ORDERS'
  | 'DELIVERIES'
  | 'FINANCE'
  | 'MPESA'
  | 'BUTCHERY'
  | 'PRICING'
  | 'SECURITY'
  | 'GENERAL';

export interface RoleNotification {
  id: string;
  targetRole: RoleId;
  severity?: NotificationSeverity;
  category?: NotificationCategory;
  actionLabel?: string | null;
  actorName?: string | null;
  branchId?: string | null;
  title: string;
  message: string;
  module: ModuleId;
  referenceType: string;
  referenceId: string;
  isRead: boolean;
  readAt?: string | null;
  createdAt: string;
}

export interface AuditEntry {
  id: string;
  timestamp: string;
  actorRole: RoleId | null;
  actorName: string;
  module: ModuleId;
  action: string;
  summary: string;
  oldValue?: string;
  newValue?: string;
}

export interface MpesaStkRequestItem {
  id: string;
  checkoutRequestId: string;
  customerId: string;
  orderId?: string;
  phoneNumber: string;
  amountKes: number;
  status: 'PENDING' | 'COMPLETED' | 'FAILED';
  mpesaReceiptNumber?: string;
  resultDesc?: string;
  createdAt: string;
}

export interface MpesaC2bTransactionItem {
  id: string;
  transId: string;
  transTime: string;
  transAmount: number;
  businessShortCode: string;
  billRefNumber: string;
  msisdn: string;
  payerName: string;
  status: 'UNMATCHED' | 'MATCHED' | 'IGNORED';
  matchedCustomerId?: string;
  matchedOrderId?: string;
  paymentId?: string;
  matchedByName?: string;
  matchedAt?: string;
  createdAt: string;
}

export interface CustomerOrderGuideItem {
  id: string;
  customerId: string;
  productId: string;
  defaultQuantityUnits: number;
  parLevelKg: number;
  notes?: string;
}

export interface ColdRoomReading {
  id: string;
  coldRoomId: string;
  tempC: number;
  targetTempC: number;
  humidityPct: number;
  isExcursion: boolean;
  recordedBy: string;
  acknowledgedBy?: string;
  acknowledgedAt?: string;
  triageNote?: string;
  recordedAt: string;
}

export interface ToastItem {
  id: string;
  title: string;
  description?: string;
  tone: 'success' | 'warning' | 'danger' | 'info';
}

export interface CashTransaction {
  id: string;
  txCode: string;
  direction: 'IN' | 'OUT';
  category: string;
  status: DocumentStatus;
  amountKes: number;
  cashAccountId: string;
  branchId?: string | null;
  counterparty?: string | null;
  referenceCode?: string | null;
  description: string;
  rejectionReason?: string | null;
  submittedById: string;
  submittedByName: string;
  submittedByRole: RoleId;
  submittedAt?: string | null;
  reviewedByName?: string | null;
  reviewedAt?: string | null;
  createdAt: string;
}

export interface ClientDebt {
  id: string;
  debtCode: string;
  customerId: string;
  branchId: string;
  orderId?: string | null;
  referenceCode: string;
  description: string;
  amountKes: number;
  paidKes: number;
  dueDate: string;
  status: DocumentStatus;
  lastReminderAt?: string | null;
  lastReminderChannel?: string | null;
  lastReminderByName?: string | null;
  recordedById: string;
  recordedByName: string;
  createdAt: string;
}

export interface ButcheryDailySale {
  id: string;
  saleCode: string;
  saleDate: string;
  branchId: string;
  status: DocumentStatus;
  cashKes: number;
  mpesaKes: number;
  bankKes: number;
  creditKes: number;
  totalSalesKes: number;
  estimatedCogsKes: number;
  totalKgSold: number;
  receiptsCount: number;
  cashAccountId?: string | null;
  notes?: string | null;
  rejectionReason?: string | null;
  recordedById: string;
  recordedByName: string;
  recordedByRole: RoleId;
  submittedAt?: string | null;
  reviewedByName?: string | null;
  reviewedAt?: string | null;
  createdAt: string;
}

export interface CustomerStatementLine {
  id: string;
  date: string;
  type: 'INVOICE' | 'DEBT' | 'PAYMENT';
  reference: string;
  description: string;
  debitKes: number;
  creditKes: number;
  runningBalanceKes: number;
  status: string;
}

export interface CustomerStatementReport {
  customerId: string;
  statementLines: CustomerStatementLine[];
  totalDebitsKes: number;
  totalCreditsKes: number;
  closingBalanceKes: number;
  aging: {
    currentKes: number;
    days1to30Kes: number;
    days31to60Kes: number;
    over60Kes: number;
  };
  openDebts: ClientDebt[];
}

export interface CashFlowEntryItem {
  id: string;
  date: string;
  direction: 'IN' | 'OUT';
  category: string;
  reference: string;
  description: string;
  amountKes: number;
}

export interface CashFlowStatementReport {
  fromDate: string | null;
  toDate: string | null;
  accounts: CashAccount[];
  totalCashKes: number;
  totalInflowsKes: number;
  totalOutflowsKes: number;
  netCashFlowKes: number;
  breakdown: {
    customerReceiptsKes: number;
    posQuickSalesKes: number;
    dailySalesCollectionsKes: number;
    otherCashInflowsKes: number;
    supplierInvoicesPaidKes: number;
    operatingExpensesKes: number;
    otherCashOutflowsKes: number;
  };
  entries: CashFlowEntryItem[];
}

export interface ShiftHandover {
  id: string;
  actorId: string;
  actorName: string;
  actorRole: RoleId;
  dateKey: string;
  doneItems: string[];
  unfinishedItems: string[];
  carryToTomorrow: string[];
  unfinishedReason?: string | null;
  notes?: string | null;
  submittedAt: string;
}

export interface GuidedFocusTarget {
  section: string;
  referenceId?: string;
  nonce: number;
}


