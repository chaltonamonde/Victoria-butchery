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
  | 'supplies'
  | 'deliveries'
  | 'customers'
  | 'payments'
  | 'butchery_hub'
  | 'butchery_demo'
  | 'reports'
  | 'users'
  | 'audit';

export type ThemeMode = 'dark' | 'light';

export type ProductCategory =
  | 'beef'
  | 'goat'
  | 'lamb'
  | 'mutton'
  | 'fish'
  | 'chicken'
  | 'capon'
  | 'pork'
  | 'goat_lamb'
  | 'value_added'
  | 'soup'
  | 'other';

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
  canReturnSupplierOnArrival?: boolean;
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
  initialPieces?: number;
  remainingPieces?: number;
  reservedPieces?: number;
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
  supplierId?: string | null;
  orderedKg: number;
  receivedKg?: number;
  orderedPieces?: number;
  receivedPieces?: number;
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
  requisitionIds?: string[];
  submittedAt?: string | null;
  reviewedByName?: string | null;
  reviewedAt?: string | null;
  rejectionReason?: string | null;
  sentToSupplierAt?: string | null;
  sentToSupplierBy?: string | null;
  supplierDispatchChannel?: string | null;
  supplierDispatches?: Array<{
    supplierId: string;
    supplierName: string;
    sentAt: string;
    sentBy: string;
    channel: string;
  }>;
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

export interface PurchaseStatementReport {
  generatedAt: string;
  purchaseOrder: {
    id: string;
    poNumber: string;
    createdAt: string;
    expectedDate: string;
    workflowStatus: LpoWorkflowStatus;
    stageLabel: string;
    createdByName: string;
    financeApprovedByName?: string | null;
    managerApprovedByName?: string | null;
    directorApprovedByName?: string | null;
    releasedToProcurementByName?: string | null;
    sentToSupplierAt?: string | null;
    supplierDispatchChannel?: string | null;
    shortClosedAt?: string | null;
    shortCloseReason?: string | null;
    notes?: string | null;
    branchName: string;
    requisitionNumber?: string | null;
    requisitionNumbers?: string[];
  };
  supplier: {
    id: string;
    code: string;
    name: string;
    region: string;
    phone: string;
    kraPin?: string | null;
  };
  summary: {
    orderedKg: number;
    acceptedKg: number;
    rejectedKg: number;
    orderedTotalKes: number;
    deliveredValueKes: number;
    totalBoughtKes: number;
    voucheredKes: number;
    paidKes: number;
    balanceOnDeliveredKes: number;
    balanceOnOrderedKes: number;
    balanceKes: number;
    grnCount: number;
    voucherCount: number;
    returnCount?: number;
    returnedToSupplierKg?: number;
    paymentCount: number;
  };
  supplierReturns?: SupplierReturn[];
  items: Array<{
    id: string;
    productId: string;
    productSku: string;
    productName: string;
    category: string;
    unit: string;
    supplierId?: string;
    supplierName?: string;
    orderedKg: number;
    receivedKg: number;
    remainingKg: number;
    orderedPieces?: number;
    receivedPieces?: number;
    buyingPricePerKg: number;
    orderedTotalKes: number;
    deliveredValueKes: number;
  }>;
  grns: Array<{
    id: string;
    grnNumber: string;
    receivedDate: string;
    receivedAt: string;
    receivedByName: string;
    deliveryNoteNumber: string;
    condition: string;
    conditionNotes?: string | null;
    coldRoomName: string;
    productId?: string | null;
    productName: string;
    unit: string;
    orderedKg: number;
    receivedKg: number;
    acceptedKg: number;
    rejectedKg: number;
    totalPieces?: number;
    acceptedPieces?: number;
    rejectedPieces?: number;
    isPartialReceive?: boolean;
    invoiceMismatchFlag?: boolean;
    invoiceMismatchReason?: string | null;
    deliveryHistory?: Array<Record<string, unknown>>;
    supplierId?: string;
    supplierName?: string;
    buyingPricePerKg: number;
    totalValueKes: number;
    batchCode: string;
    grnStatus: GrnWorkflowStatus;
    grnStageLabel: string;
    procurementCheckedByName?: string | null;
    linkedSupplierInvoiceRef?: string | null;
    linkedSupplierInvoiceKes?: number | null;
    lines?: GoodsReceivedNoteLine[];
    printCount: number;
  }>;
  vouchers: Array<{
    id: string;
    voucherNumber: string;
    voucherDate: string;
    grnId: string;
    grnNumber: string;
    status: PaymentVoucherStatus;
    statusLabel: string;
    amountKes: number;
    acceptedGoodsKes: number;
    paidAmountKes?: number | null;
    paymentMethod: string;
    paymentDate?: string | null;
    paymentReference?: string | null;
    preparedByName: string;
    approvedByName?: string | null;
    rejectedReason?: string | null;
    paidByName?: string | null;
    printCount: number;
  }>;
  invoices: SupplierInvoice[];
  suppliersBreakdown?: Array<{
    supplierId: string;
    supplierCode: string;
    supplierName: string;
    itemCount: number;
    orderedTotalKes: number;
    deliveredValueKes: number;
    paidKes: number;
    balanceKes: number;
    grnCount: number;
    voucherCount: number;
  }>;
  payments: Array<{
    id: string;
    paymentCode: string;
    paymentDate: string;
    amountKes: number;
    paymentMethod: string;
    paymentReference: string;
    sourceType: string;
    sourceAccountName: string;
    voucherNumber?: string | null;
    recordedByName: string;
    notes?: string | null;
  }>;
}

export interface FinancePurchasesTrackingResponse {
  filters: {
    month: string | null;
    supplierId: string | null;
    productId: string | null;
  };
  summary: {
    totalBoughtKes: number;
    totalKgBought: number;
    totalPaidKes: number;
    totalBalanceKes: number;
    purchaseCount: number;
    grnCount: number;
    suppliersCount: number;
  };
  monthlyTotals: Array<{
    month: string;
    label: string;
    purchaseCount: number;
    grnCount: number;
    totalKg: number;
    totalBoughtKes: number;
    totalPaidKes: number;
    totalBalanceKes: number;
  }>;
  purchases: Array<{
    poId: string;
    poNumber: string;
    date: string;
    month: string;
    supplierId: string;
    supplierCode: string;
    supplierName: string;
    branchName: string;
    workflowStatus: string;
    grnNumbers: string[];
    voucherNumbers: string[];
    orderedKg: number;
    acceptedKg: number;
    orderedTotalKes: number;
    deliveredValueKes: number;
    boughtTotalKes: number;
    paidKes: number;
    balanceKes: number;
    items: Array<{
      productId: string;
      productSku: string;
      productName: string;
      unit: string;
      orderedKg: number;
      acceptedKg: number;
      buyingPricePerKg: number;
      totalBoughtKes: number;
    }>;
  }>;
  itemLines: Array<{
    id: string;
    date: string;
    month: string;
    poId: string;
    poNumber: string;
    grnNumber: string | null;
    voucherNumbers: string[];
    supplierId: string;
    supplierName: string;
    productId: string;
    productSku: string;
    productName: string;
    unit: string;
    orderedKg: number;
    acceptedKg: number;
    buyingPricePerKg: number;
    totalBoughtKes: number;
    poPaidKes: number;
    poBalanceKes: number;
    workflowStatus: string;
  }>;
  filterOptions: {
    months: string[];
    suppliers: Array<{ id: string; code: string; name: string }>;
    products: Array<{ id: string; sku: string; name: string; isRawInput: boolean; unit: string }>;
  };
}

export interface FinanceItemsPricesResponse {
  items: Array<{
    id: string;
    sku: string;
    name: string;
    category: string;
    isRawInput: boolean;
    unit: string;
    unitWeightKg: number;
    taxCategory: string;
    standardCostPerKg: number | null;
    latestBuyingPricePerKg?: number | null;
    latestBuyingDate?: string | null;
    latestBuyingPoNumber?: string | null;
    latestBuyingSupplierName?: string | null;
    effectiveCostPerKg?: number | null;
    reorderLevelKg: number;
    tierPrices: {
      INTERNAL_BRANCH: number | null;
      KEY_SUPERMARKET: number | null;
      CORPORATE_HOTEL: number | null;
      SMALL_BUTCHERY: number | null;
    };
    retailPriceKes: number | null;
    avgChargedPriceKes?: number | null;
    minChargedPriceKes?: number | null;
    maxChargedPriceKes?: number | null;
    chargedCount?: number;
    marginKes?: number | null;
    marginPct: number | null;
    belowCost?: boolean;
    belowCostReasons?: string[];
    lastChangedBy: string | null;
    lastChangedAt: string;
  }>;
  belowCostCount?: number;
  customerSpecialPrices?: Array<{
    id: string;
    customerId: string;
    customerCode: string;
    customerName: string;
    customerTier: string;
    productId: string;
    productSku: string;
    productName: string;
    unit: string;
    unitPriceKes: number;
    updatedByName: string | null;
    updatedAt: string;
  }>;
  chargedPrices?: Array<{
    id: string;
    source: 'ORDER' | 'BUTCHERY_POS';
    docNumber: string;
    customerName: string;
    customerTier: string;
    date: string;
    productId: string;
    productSku: string;
    productName: string;
    unit: string;
    quantity: number;
    weightKg: number;
    chargedUnitPriceKes: number;
    lineTotalKes: number;
    buyingCostPerKg: number | null;
    marginKes: number | null;
    marginPct: number | null;
    belowCost: boolean;
  }>;
  history: Array<{
    id: string;
    productId: string;
    productSku: string;
    productName: string;
    unit: string;
    priceType: string;
    oldPriceKes: number | null;
    newPriceKes: number;
    customerId?: string | null;
    customerName?: string | null;
    reason: string | null;
    changedByName: string;
    changedByRole: string;
    changedAt: string;
  }>;
}

export interface GoodsReceivedNoteLine {
  id: string;
  grnId?: string;
  poItemId?: string | null;
  productId: string;
  productName?: string;
  productSku?: string;
  unit?: string;
  orderedKg: number;
  receivedKg: number;
  acceptedKg: number;
  rejectedKg: number;
  orderedPieces?: number;
  receivedPieces?: number;
  acceptedPieces?: number;
  rejectedPieces?: number;
  unitCostPerKg: number;
  lineValueKes: number;
  batchCode?: string | null;
}

export type SupplierReturnReason =
  | 'SPOILT_BAD'
  | 'FAILED_VET_INSPECTION'
  | 'HIGH_TEMPERATURE'
  | 'CONTAMINATED_DAMAGED'
  | 'EXPIRED_OFF_SPEC';

export interface SupplierReturnLine {
  id: string;
  supplierReturnId?: string;
  poItemId?: string | null;
  productId: string;
  productName?: string;
  productSku?: string;
  unit?: string;
  returnedKg: number;
  returnedPieces: number;
  unitCostPerKg: number;
  lineValueKes: number;
  itemConditionNote?: string | null;
}

export interface SupplierReturn {
  id: string;
  returnNumber: string;
  poId: string;
  poNumber?: string;
  supplierId: string;
  supplierName?: string;
  supplierCode?: string;
  grnId?: string | null;
  grnNumber?: string | null;
  branchId?: string | null;
  deliveryNoteNumber: string;
  returnDate: string;
  tempAtInspectionC: number;
  inspectionReason: SupplierReturnReason;
  conditionNotes: string;
  totalReturnedKg: number;
  totalReturnedPieces: number;
  estimatedValueKes: number;
  returnedById: string;
  returnedByName: string;
  returnedAt: string;
  lines: SupplierReturnLine[];
}

export interface GoodsReceivedNote {
  id: string;
  grnNumber: string;
  poId: string;
  poItemId?: string;
  lines?: GoodsReceivedNoteLine[];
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
  totalPieces?: number;
  acceptedPieces?: number;
  rejectedPieces?: number;
  isPartialReceive?: boolean;
  invoiceMismatchFlag?: boolean;
  invoiceMismatchReason?: string | null;
  deliveryHistory?: Array<Record<string, unknown>>;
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
  | 'branch_ops'
  | 'company_supplies'
  | 'maintenance_repairs';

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
  | { kind: 'purchase_order'; poId: string; supplierScopeId?: string }
  | { kind: 'supplier_invoice_doc'; grnId: string }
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
  | { kind: 'supplier_return_note'; returnId: string }
  | { kind: 'payment_voucher'; voucherId: string; isCopy?: boolean }
  | { kind: 'supply_grn'; grn: SupplyGrn; po?: SupplyLpo; isCopy?: boolean }
  | { kind: 'supply_issue'; movement: SupplyStockMovement; item?: SupplyItem }
  | { kind: 'supply_voucher'; voucher: SupplyPaymentVoucher; isCopy?: boolean }
  | { kind: 'supply_invoice'; voucher?: SupplyPaymentVoucher; lpo?: SupplyLpo; grn?: SupplyGrn; fuelLog?: SupplyFuelLog; repairJob?: SupplyRepairJob }
  | { kind: 'supply_receipt'; voucher: SupplyPaymentVoucher }
  | { kind: 'supply_spend_report'; report: SupplySpendReport; filterLabel?: string }
  | { kind: 'purchase_statement'; poId: string }
  | { kind: 'monthly_purchases_report'; report: FinancePurchasesTrackingResponse }
  | { kind: 'items_margin_report'; report: FinanceItemsPricesResponse; belowCostOnly?: boolean }
  | { kind: 'monthly_item_profit'; report: MonthlyItemProfitResponse }
  | { kind: 'accounting_books'; report: AccountingBooksResponse; section?: string };

export type DocumentStatus = 'draft' | 'pending' | 'approved' | 'rejected' | 'completed';

export type StoreMovementType =
  | 'SUPPLIER_TO_STORE'
  | 'STORE_TO_PRODUCTION'
  | 'STORE_TO_BUTCHERY'
  | 'STORE_TO_ORDER'
  | 'PRODUCTION_TO_STORE'
  | 'PRODUCTION_TO_BUTCHERY'
  | 'PRODUCTION_TO_ORDER'
  | 'PERSONAL_USE'
  | 'BUTCHERY_TO_STORE'
  | 'BUTCHERY_TO_PRODUCTION';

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
  requestedPieces?: number;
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
  pieces?: number;
  recipientName?: string | null;
  purposeCategory?: string | null;
  releasedToOrderAt?: string | null;
  releasedByName?: string | null;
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

// ============================================================================
// COMPANY SUPPLIES & SERVICES TYPES (Separate from Meat Flow)
// ============================================================================

export type SupplyRecordType = 'ITEM_PURCHASE' | 'FUEL' | 'EQUIPMENT_REPAIR' | 'SERVICE';
export type SupplyStockState = 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK';

export interface SupplyCategory {
  id: string;
  name: string;
  codePrefix: string;
  description?: string | null;
  nextSeq: number;
  isDefault: boolean;
  active: boolean;
}

export interface SupplyItem {
  id: string;
  code: string;
  name: string;
  unit: string;
  reorderLevel: number;
  currentQty: number;
  defaultUnitCostKes: number;
  departmentDefault?: string | null;
  notes?: string | null;
  active: boolean;
  categoryId: string;
  category: SupplyCategory;
  stockState: SupplyStockState;
  createdAt: string;
  updatedAt: string;
}

export interface SupplyVendor {
  id: string;
  code: string;
  name: string;
  branch: string;
  exactLocation: string;
  phone: string;
  suppliesWhat: string;
  notes?: string | null;
  active: boolean;
  payableBalanceKes: number;
}

export interface SupplyStockMovement {
  id: string;
  movementCode: string;
  movementType: 'OPENING' | 'RECEIPT_GRN' | 'ISSUE_RELEASED' | 'ADJUSTMENT';
  status: string;
  qtyDelta: number;
  qtyBefore: number;
  qtyAfter: number;
  unitCostKes: number;
  recipientName?: string | null;
  department?: string | null;
  movementDate: string;
  reason?: string | null;
  notes?: string | null;
  referenceCode?: string | null;
  actorName: string;
  itemId: string;
  item?: { id: string; code: string; name: string; unit: string; categoryId: string };
}

export interface SupplyEquipment {
  id: string;
  equipmentCode: string;
  name: string;
  categoryName: string;
  serialOrReg?: string | null;
  location: string;
  department?: string | null;
  status: string;
  notes?: string | null;
  active: boolean;
  createdAt: string;
}

export interface SupplyRequisition {
  id: string;
  reqNumber: string;
  requestType: SupplyRecordType;
  title: string;
  department: string;
  workflowStatus: string;
  notes?: string | null;
  rejectionReason?: string | null;
  comment?: string | null;
  requestedById: string;
  requestedByName: string;
  requestedAt: string;
  reviewedByName?: string | null;
  reviewedAt?: string | null;
  vendorId?: string | null;
  vendor?: SupplyVendor | null;
  equipmentId?: string | null;
  equipment?: SupplyEquipment | null;
  items: Array<{
    id: string;
    supplyItemId?: string | null;
    description: string;
    unit: string;
    requestedQty: number | string;
    estimatedUnitCostKes: number | string;
    supplyItem?: { id: string; code: string; name: string; unit: string } | null;
  }>;
}

export interface SupplyLpo {
  id: string;
  poNumber: string;
  requestType: SupplyRecordType;
  workflowStatus: string;
  expectedDate: string;
  department: string;
  location?: string | null;
  description?: string | null;
  totalKes: number | string;
  paidKes: number | string;
  finalCostKes?: number | string | null;
  financeApprovedByName?: string | null;
  financeApprovedAt?: string | null;
  managerApprovedByName?: string | null;
  managerApprovedAt?: string | null;
  directorApprovedByName?: string | null;
  directorApprovedAt?: string | null;
  releasedToProcurementByName?: string | null;
  releasedToProcurementAt?: string | null;
  sentToVendorByName?: string | null;
  sentToVendorAt?: string | null;
  dispatchChannel?: string | null;
  rejectionReason?: string | null;
  serviceDoneConfirmedAt?: string | null;
  serviceDoneByName?: string | null;
  serviceReceiptRef?: string | null;
  serviceCompletionNote?: string | null;
  createdByName: string;
  createdAt: string;
  vendorId: string;
  vendor: SupplyVendor;
  equipmentId?: string | null;
  equipment?: SupplyEquipment | null;
  items: Array<{
    id: string;
    supplyItemId?: string | null;
    description: string;
    unit: string;
    orderedQty: number | string;
    receivedQty: number | string;
    unitCostKes: number | string;
    lineTotalKes: number | string;
    supplyItem?: { id: string; code: string; name: string; unit: string } | null;
  }>;
}

export interface SupplyGrn {
  id: string;
  grnNumber: string;
  poId: string;
  vendorId: string;
  vendor: SupplyVendor;
  po?: { id: string; poNumber: string; department: string };
  receivedByName: string;
  receivedDate: string;
  deliveryNoteNumber: string;
  condition: string;
  conditionNotes?: string | null;
  orderedQtySnapshot: number | string;
  receivedQty: number | string;
  acceptedQty: number | string;
  rejectedQty: number | string;
  acceptedValueKes: number | string;
  grnStatus: 'RECORDED' | 'SENT_TO_PROCUREMENT' | 'RETURNED_TO_STORE' | 'PROCUREMENT_APPROVED';
  procurementCheckedByName?: string | null;
  procurementReturnReason?: string | null;
  supplierInvoiceRef?: string | null;
  supplierInvoiceDate?: string | null;
  printCount: number;
  lines: Array<{
    id: string;
    poItemId: string;
    supplyItemId?: string | null;
    description: string;
    unit: string;
    orderedQty: number | string;
    receivedQty: number | string;
    acceptedQty: number | string;
    rejectedQty: number | string;
    unitCostKes: number | string;
    acceptedValueKes: number | string;
  }>;
}

export interface SupplyFuelLog {
  id: string;
  fuelCode: string;
  stationName: string;
  location: string;
  vehicleOrMachine: string;
  litres: number | string;
  pricePerLitreKes: number | string;
  totalKes: number | string;
  receiptNumber: string;
  fuelledByName: string;
  fuelDate: string;
  department: string;
  notes?: string | null;
  serviceDone: boolean;
  confirmedByName?: string | null;
  vendorId: string;
  vendor: SupplyVendor;
  equipmentId?: string | null;
  equipment?: SupplyEquipment | null;
  requisitionId?: string | null;
  lpoId?: string | null;
}

export interface SupplyRepairJob {
  id: string;
  repairCode: string;
  faultDescription: string;
  location: string;
  costKes: number | string;
  receiptNumber?: string | null;
  department: string;
  serviceDone: boolean;
  completedAt?: string | null;
  completedByName?: string | null;
  completionNotes?: string | null;
  repairDate: string;
  equipmentId: string;
  equipment: SupplyEquipment;
  vendorId: string;
  vendor: SupplyVendor;
  requisitionId?: string | null;
  lpoId?: string | null;
}

export interface SupplyPaymentVoucher {
  id: string;
  voucherNumber: string;
  receiptNumber?: string | null;
  voucherType: SupplyRecordType;
  status: 'PENDING_ADMIN_APPROVAL' | 'ADMIN_APPROVED' | 'REJECTED' | 'PAID';
  voucherDate: string;
  department: string;
  supplierInvoiceRef?: string | null;
  supplierInvoiceDate?: string | null;
  amountKes: number | string;
  amountInWords: string;
  paymentMethod: string;
  paymentMode: string;
  sourceAccountId?: string | null;
  sourceAccountName?: string | null;
  paymentReference?: string | null;
  notes?: string | null;
  preparedById: string;
  preparedByName: string;
  preparedAt: string;
  approvedByName?: string | null;
  approvedAt?: string | null;
  rejectedByName?: string | null;
  rejectionReason?: string | null;
  printCount: number;
  paidAmountKes?: number | string | null;
  paymentDate?: string | null;
  paidByName?: string | null;
  paidAt?: string | null;
  poId: string;
  po?: { id: string; poNumber: string; requestType: SupplyRecordType };
  grnId?: string | null;
  grn?: { id: string; grnNumber: string; deliveryNoteNumber: string } | null;
  fuelLogId?: string | null;
  fuelLog?: { id: string; fuelCode: string; vehicleOrMachine: string; litres: number | string } | null;
  repairJobId?: string | null;
  repairJob?: { id: string; repairCode: string; faultDescription: string; equipmentId: string } | null;
  vendorId: string;
  vendor: SupplyVendor;
}

export interface SupplyOverviewResponse {
  categories: SupplyCategory[];
  items: SupplyItem[];
  lowStockAlerts: SupplyItem[];
  vendors: SupplyVendor[];
  movements: SupplyStockMovement[];
  equipment: SupplyEquipment[];
  requisitions: SupplyRequisition[];
  lpos: SupplyLpo[];
  grns: SupplyGrn[];
  fuelLogs: SupplyFuelLog[];
  repairJobs: SupplyRepairJob[];
  vouchers: SupplyPaymentVoucher[];
  cashAccounts: Array<{ id: string; code: string; name: string; accountType: string; balanceKes: number | string }>;
}

export interface SupplySpendReport {
  period: 'month' | 'year';
  periodKey: string;
  grandTotalKes: number;
  voucherCount: number;
  byCategory: Array<{ label: string; totalKes: number; count: number }>;
  byVendor: Array<{ vendorId: string; label: string; totalKes: number; count: number }>;
  byDepartment: Array<{ label: string; totalKes: number; count: number }>;
  byItem: Array<{ code: string; label: string; qty: number; totalKes: number }>;
  movements: SupplyStockMovement[];
  vouchers: SupplyPaymentVoucher[];
}

export interface MonthlyItemProfitResponse {
  from: string;
  to: string;
  summary: {
    totalKgBought: number;
    totalBoughtCostKes: number;
    totalKgSold: number;
    totalSalesRevenueKes: number;
    totalCogsKes: number;
    totalGrossProfitKes: number;
    operatingExpensesKes: number;
    wastagePersonalUseKes: number;
    overallNetProfitKes: number;
    grossMarginPct: number;
  };
  items: Array<{
    productId: string;
    sku: string;
    name: string;
    category: string;
    unit: string;
    kgBought: number;
    originalCostKes: number;
    originalBuyingPricePerKg: number;
    listedSellingPricePerKg: number;
    actualSellingAvgPerKg: number;
    kgSold: number;
    wholesaleKgSold: number;
    retailKgSold: number;
    salesRevenueKes: number;
    cogsOfSoldGoodsKes: number;
    profitKes: number;
    marginPct: number;
  }>;
}

export interface AccountingBooksResponse {
  from: string;
  to: string;
  chartOfAccounts: Array<{
    id: string;
    code: string;
    name: string;
    accountType: string;
    normalBalance: string;
  }>;
  trialBalance: {
    rows: Array<{
      accountId: string;
      code: string;
      name: string;
      accountType: string;
      normalBalance: string;
      openingDrKes: number;
      openingCrKes: number;
      periodDrKes: number;
      periodCrKes: number;
      closingDrKes: number;
      closingCrKes: number;
    }>;
    totals: {
      openingDebitsKes: number;
      openingCreditsKes: number;
      periodDebitsKes: number;
      periodCreditsKes: number;
      closingDebitsKes: number;
      closingCreditsKes: number;
      balanced: boolean;
      periodBalanced: boolean;
    };
  };
  generalLedger: Array<{
    id: string;
    entryNumber: string;
    entryDate: string;
    sourceType: string;
    referenceCode: string;
    description: string;
    totalDebitKes: number;
    totalCreditKes: number;
    createdByName: string;
    lines: Array<{
      id: string;
      accountCode: string;
      accountName: string;
      debitKes: number;
      creditKes: number;
      memo: string | null;
    }>;
  }>;
  salesDaybook: {
    rows: Array<{
      id: string;
      date: string;
      channel: string;
      documentNumber: string;
      orderNumber: string;
      customerName: string;
      paymentType: string;
      subtotalKes: number;
      vatKes: number;
      totalKes: number;
      paidKes: number;
      balanceDueKes: number;
    }>;
    totalKes: number;
    vatKes: number;
  };
  purchaseDaybook: {
    rows: Array<{
      id: string;
      date: string;
      grnNumber: string;
      poNumber: string;
      supplierName: string;
      supplierCode: string;
      deliveryNoteNumber: string;
      acceptedKg: number;
      totalPieces: number;
      totalKes: number;
      invoiceRef: string | null;
      invoiceAmountKes: number | null;
      mismatchBlocked: boolean;
      grnStatus: string;
    }>;
    totalKes: number;
    totalKg: number;
  };
  cashBookReceipts: {
    rows: Array<{
      id: string;
      date: string;
      reference: string;
      source: string;
      counterparty: string;
      accountOrMethod: string;
      notes: string;
      amountKes: number;
    }>;
    totalKes: number;
  };
  cashBookPayments: {
    rows: Array<{
      id: string;
      date: string;
      reference: string;
      paymentReference: string;
      source: string;
      counterparty: string;
      accountOrMethod: string;
      notes: string;
      amountKes: number;
    }>;
    totalKes: number;
  };
  accountsReceivable: {
    totalBalanceKes: number;
    totalOverdueKes: number;
    listing: Array<{
      customerId: string;
      code: string;
      name: string;
      clientType: string;
      creditDays: number;
      totalBilledKes: number;
      totalCollectedKes: number;
      overdueKes: number;
      glBalanceKes: number;
      balanceKes: number;
    }>;
  };
  accountsPayable: {
    totalBalanceKes: number;
    listing: Array<{
      supplierId: string;
      code: string;
      name: string;
      region: string;
      active: boolean;
      totalSuppliedKes: number;
      totalPaidKes: number;
      voucheredPendingKes: number;
      glBalanceKes: number;
      balanceKes: number;
    }>;
  };
}



