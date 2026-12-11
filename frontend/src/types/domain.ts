export type RoleId = 'admin' | 'ops' | 'finance' | 'procurement' | 'cashier';

export type ModuleId =
  | 'dashboard'
  | 'orders'
  | 'stock'
  | 'processing'
  | 'purchases'
  | 'deliveries'
  | 'customers'
  | 'payments'
  | 'reports'
  | 'users'
  | 'audit';

export type ThemeMode = 'dark' | 'light';

export type ProductCategory = 'beef' | 'goat_lamb' | 'value_added';

export type SellingUnit = 'kg' | 'tray' | 'carton';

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
  canApprovePOOver250k: boolean;
  canApproveCreditOverride: boolean;
  canApproveWastageOver15kg: boolean;
}

export interface Branch {
  id: string;
  code: string;
  name: string;
  city: 'Nakuru' | 'Nairobi' | 'Kisumu' | 'Eldoret' | 'Mombasa';
  isCentralPlant: boolean;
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

export interface PurchaseOrder {
  id: string;
  poNumber: string;
  supplierId: string;
  destinationBranchId: string;
  createdAt: string;
  expectedDate: string;
  createdBy: string;
  status: PurchaseOrderStatus;
  items: PurchaseOrderItem[];
  totalKes: number;
  approvedBy?: string;
  notes?: string;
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
  totalWastageLossKes: number;
  netStockAdjustmentLossKes: number;
  grossProfitKes: number;
  totalExpensesKes: number;
  netProfitKes: number;
  totalReceivablesKes: number;
  totalPayablesKes: number;
  branchBreakdown: PnlBranchSummary[];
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
  lastActiveAt: string;
}

export type PrintableDocument =
  | { kind: 'invoice'; orderId: string }
  | { kind: 'delivery_note'; dispatchId: string }
  | { kind: 'purchase_order'; poId: string }
  | { kind: 'receipt'; paymentId: string }
  | { kind: 'daily_summary' }
  | { kind: 'haccp_cold_chain' };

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

