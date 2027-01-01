export type RoleId =
  | 'admin'
  | 'ops'
  | 'finance'
  | 'procurement'
  | 'cashier'
  | 'store'
  | 'production'
  | 'butchery_salesperson'
  | 'client';

export type ModuleId =
  | 'dashboard'
  | 'approvals'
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

export type SellingUnit = 'kg' | 'tray' | 'carton' | 'piece' | 'cup' | 'pack';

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
  active?: boolean;
  isStoreHub?: boolean;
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
  customerType?: string;
  tier: CustomerTier;
  city: string;
  route: string;
  branchId: string;
  contactPerson?: string | null;
  phone: string;
  email?: string | null;
  deliveryAddress?: string | null;
  kraPin: string;
  paymentTermsDays?: number | null;
  creditLimit: number;
  currentBalance: number;
  overdueDays: number;
  active?: boolean;
}

export interface CustomerSpecialPrice {
  id: string;
  customerId: string;
  productId: string;
  unitPriceKes: number;
  active: boolean;
  updatedByName?: string | null;
  updatedAt: string;
}

export interface OrderItem {
  id?: string;
  productId: string;
  unit?: SellingUnit;
  quantityUnits: number;
  weightKg: number;
  orderedWeightKg?: number;
  actualWeightKg?: number;
  unitPriceKes: number;
  lineTotalKes: number;
  taxCategory: 'EXEMPT' | 'VAT_16';
  vatKes: number;
  isAddition?: boolean;
  addedAt?: string;
  addedById?: string | null;
  addedByName?: string | null;
  addedByRole?: RoleId | null;
  invoiceLine?: { id: string; invoiceId: string } | null;
}

export interface OrderInvoiceSummary {
  id: string;
  invoiceNumber: string;
  isSupplementary: boolean;
  status: SalesInvoiceStatus;
  issueDate: string;
  dueDate: string;
  totalKes: number;
  paidKes: number;
  creditedKes: number;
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
  invoices?: OrderInvoiceSummary[];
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
  active?: boolean;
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

export type GrnWorkflowStatus =
  | 'RECORDED'
  | 'SENT_TO_PROCUREMENT'
  | 'RETURNED_TO_STORE'
  | 'PROCUREMENT_APPROVED';

export type PaymentVoucherStatus =
  | 'PENDING_ADMIN_APPROVAL'
  | 'REJECTED'
  | 'ADMIN_APPROVED'
  | 'PAID';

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
  paidKes?: number;
  receivedValueKes?: number;
  shortClosedAt?: string | null;
  shortClosedByName?: string | null;
  shortCloseReason?: string | null;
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
  hasLpoBudgetAccount?: boolean;
  lpoBudgetAccountId?: string | null;
  lpoBudgetBalanceKes?: number;
  lpoBudgetCreatedAt?: string | null;
  accounts: CashAccount[];
  totalCashKes: number;
  committedPendingKes: number;
  availableForLpoKes: number;
}

export type SalesInvoiceStatus = 'ISSUED' | 'PARTIALLY_PAID' | 'PAID' | 'CANCELLED';

export interface SalesInvoiceLine {
  id: string;
  invoiceId: string;
  orderItemId?: string | null;
  productId: string;
  productName: string;
  sku: string;
  unit: SellingUnit;
  quantity: number;
  weightKg: number;
  unitPriceKes: number;
  taxCategory: 'EXEMPT' | 'VAT_16';
  vatKes: number;
  lineTotalKes: number;
}

export interface CreditNoteItem {
  id: string;
  creditNoteNumber: string;
  invoiceId: string;
  customerId: string;
  branchId: string;
  amountKes: number;
  vatKes: number;
  totalKes: number;
  reason: string;
  issuedByName: string;
  issuedAt: string;
  invoice?: { invoiceNumber: string };
}

export interface PaymentAllocationItem {
  id: string;
  paymentId: string;
  invoiceId: string;
  amountKes: number;
  allocatedByName: string;
  allocatedAt: string;
  payment?: {
    id: string;
    receiptNumber: string;
    method: string;
    referenceCode: string;
    recordedAt: string;
  };
  invoice?: {
    id: string;
    invoiceNumber: string;
    totalKes: number;
    dueDate: string;
  };
}

export interface SalesInvoice {
  id: string;
  invoiceNumber: string;
  orderId: string;
  customerId: string;
  branchId: string;
  isSupplementary: boolean;
  parentInvoiceId?: string | null;
  status: SalesInvoiceStatus;
  issueDate: string;
  dueDate: string;
  paymentTermsDays: number;
  subtotalKes: number;
  vatKes: number;
  totalKes: number;
  paidKes: number;
  creditedKes: number;
  remainingBalanceKes: number;
  isOverdue?: boolean;
  daysOverdue?: number;
  isDueSoon?: boolean;
  daysUntilDue?: number;
  issuedByName: string;
  cancelledAt?: string | null;
  cancelledByName?: string | null;
  cancellationReason?: string | null;
  etimsStatus?: string;
  etimsReceiptNo?: string | null;
  etimsQrUrl?: string | null;
  etimsSubmittedAt?: string | null;
  notes?: string | null;
  createdAt: string;
  lines: SalesInvoiceLine[];
  creditNotes: CreditNoteItem[];
  allocations: PaymentAllocationItem[];
  order?: { id: string; orderNumber: string; paymentMode: string; deliveryDate: string; status: string };
  customer?: { id: string; code: string; name: string; city: string; phone: string; kraPin?: string | null; paymentTermsDays?: number };
  branch?: { id: string; code: string; name: string; city: string; address?: string; phone?: string };
}

export type MoneyRequestType =
  | 'SUPPLIER_PAYMENT'
  | 'DEBT_PAYOUT'
  | 'WAGES'
  | 'ACCOUNT_TRANSFER'
  | 'LPO_TOPUP'
  | 'PETTY_CASH_TOPUP'
  | 'EXPENSE_PAYOUT'
  | 'REVERSAL';

export type MoneyRequestStatus =
  | 'PENDING_DIRECTOR_APPROVAL'
  | 'APPROVED'
  | 'REJECTED'
  | 'EXECUTED';

export interface MoneyRequestItem {
  id: string;
  requestNumber: string;
  requestType: MoneyRequestType;
  status: MoneyRequestStatus;
  amountKes: number;
  reason: string;
  payeeName?: string | null;
  paymentMethod?: string | null;
  paymentReference?: string | null;
  paymentDate?: string | null;
  supplierInvoiceId?: string | null;
  purchaseOrderId?: string | null;
  clientDebtId?: string | null;
  expenseCategory?: string | null;
  reversalOfRequestId?: string | null;
  reversalOfLedgerId?: string | null;
  reversalOfCashTxId?: string | null;
  resultingCashTxId?: string | null;
  resultingLedgerId?: string | null;
  branchId?: string | null;
  sourceAccountId?: string | null;
  targetAccountId?: string | null;
  sourceAccount?: { id: string; code: string; name: string; accountType: string; balanceKes?: number } | null;
  targetAccount?: { id: string; code: string; name: string; accountType: string; balanceKes?: number } | null;
  requestedById: string;
  requestedByName: string;
  requestedAt: string;
  directorDecisionById?: string | null;
  directorDecisionByName?: string | null;
  directorDecisionAt?: string | null;
  rejectionReason?: string | null;
  executedById?: string | null;
  executedByName?: string | null;
  executedAt?: string | null;
  createdAt: string;
}

export interface SupplierInvoice {
  id: string;
  voucherNumber: string;
  supplierInvoiceRef: string;
  poId: string;
  supplierId: string;
  amountKes: number;
  paidKes?: number;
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

export interface SupplierPayment {
  id: string;
  paymentCode: string;
  amountKes: number;
  paymentDate: string;
  paymentMethod: 'MPESA' | 'BANK' | 'CASH' | string;
  paymentReference: string;
  sourceType: 'EXTERNAL' | 'ACCOUNT' | string;
  sourceAccountId?: string | null;
  sourceAccountName?: string | null;
  notes?: string | null;
  recordedById: string;
  recordedByName: string;
  moneyRequestId?: string | null;
  cashTransactionId?: string | null;
  supplierId: string;
  poId: string;
  supplierInvoiceId?: string | null;
  paymentVoucherId?: string | null;
  createdAt: string;
}

export interface SupplierStatementReport {
  supplier: Supplier;
  summary: {
    orderCount: number;
    grnCount: number;
    invoiceCount: number;
    paymentCount: number;
    totalOrderedKes: number;
    totalDeliveredValueKes: number;
    totalPaidKes: number;
    netPayableKes: number;
    advanceCreditKes: number;
    pendingApprovalKes: number;
  };
  orders: Array<{
    id: string;
    poNumber: string;
    createdAt: string;
    expectedDate: string;
    branchName: string;
    orderedKg: number;
    receivedKg: number;
    orderedTotalKes: number;
    deliveredValueKes: number;
    paidKes: number;
    balanceOwedKes: number;
    workflowStatus: LpoWorkflowStatus;
    stageLabel: string;
    shortClosedAt?: string | null;
    shortCloseReason?: string | null;
  }>;
  grns: GoodsReceivedNote[];
  invoices: SupplierInvoice[];
  payments: SupplierPayment[];
  pendingMoneyRequests: Array<{
    id: string;
    requestNumber: string;
    purchaseOrderId?: string | null;
    amountKes: number;
    status: string;
    paymentMethod?: string | null;
    createdAt: string;
  }>;
  transactions: Array<{
    id: string;
    date: string;
    type: 'GRN' | 'PAYMENT';
    code: string;
    poNumber: string;
    description: string;
    methodOrChannel: string;
    reference: string;
    debitKes: number;
    creditKes: number;
    runningBalanceKes: number;
  }>;
}

export interface GoodsReceivedNote {
  id: string;
  grnNumber: string;
  poId: string;
  poItemId?: string;
  supplierId: string;
  coldRoomId: string;
  receivedAt: string;
  receivedDate?: string;
  receivedBy: string;
  recordedById?: string | null;
  qualityPassed: boolean;
  qualityGrade: 'Prime A' | 'Choice B' | 'Standard';
  tempAtIntakeC: number;
  orderedKgSnapshot?: number;
  totalWeightKg: number;
  acceptedKg?: number;
  rejectedKg?: number;
  totalValueKes: number;
  batchCode: string;
  expiryDate: string;
  deliveryNoteNumber?: string;
  condition?: string;
  conditionNotes?: string | null;
  grnStatus?: GrnWorkflowStatus;
  sentToProcurementAt?: string | null;
  sentToProcurementByName?: string | null;
  procurementCheckedByName?: string | null;
  procurementCheckedAt?: string | null;
  procurementReturnReason?: string | null;
  procurementApprovalNote?: string | null;
  linkedSupplierInvoiceRef?: string | null;
  linkedSupplierInvoiceDate?: string | null;
  linkedSupplierInvoiceId?: string | null;
  linkedInvoiceAmountKes?: number | null;
  printCount?: number;
  lastPrintedAt?: string | null;
  lastPrintedByName?: string | null;
}

export interface PaymentVoucher {
  id: string;
  voucherNumber: string;
  supplierId: string;
  poId: string;
  grnId: string;
  supplierInvoiceId?: string | null;
  supplierInvoiceRef?: string | null;
  voucherDate: string;
  amountKes: number;
  paymentMethod: 'MPESA' | 'BANK' | 'CASH' | string;
  status: PaymentVoucherStatus;
  notes?: string | null;
  rejectionReason?: string | null;
  preparedById: string;
  preparedByName: string;
  preparedAt: string;
  approvedById?: string | null;
  approvedByName?: string | null;
  approvedAt?: string | null;
  rejectedByName?: string | null;
  rejectedAt?: string | null;
  paidAt?: string | null;
  paidById?: string | null;
  paidByName?: string | null;
  paidAmountKes?: number | null;
  paidMethod?: string | null;
  paymentReference?: string | null;
  printCount: number;
  lastPrintedAt?: string | null;
  lastPrintedByName?: string | null;
  createdAt: string;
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
  username?: string | null;
  email: string;
  phone: string;
  role: RoleId;
  branchId: string;
  customerId?: string | null;
  active: boolean;
  totpEnabled?: boolean;
  lastActiveAt: string | null;
}

export type PrintableDocument =
  | { kind: 'invoice'; orderId?: string; invoiceId?: string }
  | { kind: 'credit_note'; creditNoteId: string }
  | { kind: 'delivery_note'; dispatchId: string }
  | { kind: 'purchase_order'; poId: string }
  | { kind: 'receipt'; paymentId: string }
  | { kind: 'daily_summary' }
  | { kind: 'haccp_cold_chain' }
  | { kind: 'stock_sheet'; branchId?: string }
  | { kind: 'requisition'; requisitionId: string }
  | { kind: 'client_statement'; customerId: string; fromDate?: string; toDate?: string }
  | { kind: 'supplier_statement'; supplierId: string }
  | { kind: 'cash_flow_statement'; fromDate?: string; toDate?: string }
  | { kind: 'payment_reminder'; customerId: string }
  | { kind: 'petty_cash_voucher'; voucherId: string }
  | { kind: 'petty_cash_sheet'; mode: 'daily' | 'monthly'; periodKey: string }
  | { kind: 'store_dispatch_note'; movementId: string }
  | { kind: 'production_return_note'; movementId: string }
  | { kind: 'grn'; grnId: string; isCopy?: boolean }
  | { kind: 'payment_voucher'; voucherId: string; isCopy?: boolean };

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
  dueDate?: string | null;
  type: 'INVOICE' | 'ORDER' | 'CREDIT_NOTE' | 'DEBT' | 'PAYMENT';
  reference: string;
  description: string;
  debitKes: number;
  creditKes: number;
  runningBalanceKes: number;
  status: string;
}

export interface CustomerStatementReport {
  customerId: string;
  customer?: {
    id: string;
    code: string;
    name: string;
    city: string;
    phone: string;
    kraPin?: string | null;
    paymentTermsDays?: number;
    creditLimitKes?: number;
    currentBalanceKes?: number;
  };
  orders?: Array<{
    id: string;
    orderNumber: string;
    createdAt: string;
    deliveryDate: string;
    status: string;
    paymentMode: string;
    totalKes: number;
    invoicedKes: number;
    uninvoicedKes: number;
  }>;
  invoices?: SalesInvoice[];
  creditNotes?: CreditNoteItem[];
  payments?: Array<{
    id: string;
    receiptNumber: string;
    amountKes: number;
    method: string;
    referenceCode: string;
    recordedAt: string;
    note?: string | null;
  }>;
  statementLines: CustomerStatementLine[];
  totalDebitsKes: number;
  totalCreditsKes: number;
  closingBalanceKes: number;
  dueSoonKes?: number;
  overdueKes?: number;
  aging: {
    currentKes: number;
    dueSoonKes?: number;
    overdueKes?: number;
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


