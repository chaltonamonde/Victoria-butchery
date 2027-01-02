import { createContext, useContext } from 'react';
import type {
  AuthSessionInfo,
  DeviceTrustMeta,
  LiveAuthUser,
  MfaChallengeResponse,
} from '../api/victoriaApi';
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
  Customer,
  CustomerOrderGuideItem,
  CustomerSpecialPrice,
  CustomerStatementReport,
  CustomerTier,
  CreditNoteItem,
  DeliveryDispatch,
  DeliveryStatus,
  ExpenseCategory,
  ExpenseRecord,
  GoodsReceivedNote,
  GuidedFocusTarget,
  ModuleId,
  MoneyRequestItem,
  MoneyRequestType,
  MpesaC2bTransactionItem,
  MpesaStkRequestItem,
  Order,
  OrderStatus,
  PaymentMode,
  PaymentRecord,
  PaymentVoucher,
  PnlSummaryReport,
  PrintableDocument,
  ProcessingRun,
  Product,
  ProductCategory,
  ProductionReturnReason,
  ProductionStockRequest,
  PurchaseOrder,
  PurchaseStatementReport,
  ReturnInspectionOutcome,
  NotificationCategory,
  RoleDefinition,
  RoleId,
  RoleNotification,
  SalesInvoice,
  SellingUnit,
  ShiftHandover,
  StaffUser,
  StockBatch,
  StockRequisition,
  StoreMovement,
  Supplier,
  SupplierInvoice,
  SupplierPayment,
  SupplierReturn,
  SupplierReturnReason,
  SupplierStatementReport,
  ThemeMode,
  ToastItem,
  WastageAdjustment,
} from '../types/domain';

export interface CreateOrderInput {
  customerId: string;
  branchId: string;
  deliveryDate: string;
  paymentMode: PaymentMode;
  notes?: string;
  lines: { productId: string; quantityUnits: number; unitPriceKes?: number }[];
}

export interface RecordWastageInput {
  batchId: string;
  quantityKg: number;
  reason: string;
}

export interface RecordProcessingInput {
  inputBatchId: string;
  inputWeightKg: number;
  targetColdRoomId?: string;
  keepInProduction?: boolean;
  trimWasteKg: number;
  notes?: string;
  outputs: { productId: string; outputWeightKg: number; trayCount: number }[];
}

export interface CreatePOInput {
  supplierId?: string;
  destinationBranchId: string;
  expectedDate: string;
  requisitionId?: string;
  requisitionIds?: string[];
  saveAsDraft?: boolean;
  notes?: string;
  items: {
    productId: string;
    supplierId?: string;
    orderedKg: number;
    orderedPieces?: number;
    unitCostPerKg: number;
  }[];
}

export interface SubmitPOInput {
  poId: string;
  supplierId?: string;
  destinationBranchId?: string;
  expectedDate?: string;
  notes?: string;
  items?: {
    productId: string;
    supplierId?: string;
    orderedKg: number;
    orderedPieces?: number;
    unitCostPerKg: number;
  }[];
}

export interface UploadSupplierInvoiceInput {
  poId: string;
  supplierInvoiceRef: string;
  amountKes: number;
  invoiceDate: string;
  dueDate?: string;
  notes?: string;
  submitNow: boolean;
  fileName?: string;
  mimeType?: string;
  fileSizeBytes?: number;
  fileDataBase64?: string;
}

export interface RecordGRNInput {
  poId: string;
  supplierId?: string;
  poItemId?: string;
  items?: Array<{
    poItemId: string;
    receivedWeightKg: number;
    acceptedKg?: number;
    rejectedKg?: number;
    orderedPieces?: number;
    receivedPieces?: number;
    acceptedPieces?: number;
    rejectedPieces?: number;
    unitCostPerKg?: number;
  }>;
  coldRoomId: string;
  receivedWeightKg?: number;
  acceptedKg?: number;
  rejectedKg?: number;
  receivedPieces?: number;
  acceptedPieces?: number;
  rejectedPieces?: number;
  unitCostPerKg?: number;
  isPartialDelivery?: boolean;
  receivedDate: string;
  deliveryNoteNumber: string;
  condition: string;
  conditionNotes?: string;
  tempAtIntakeC?: number;
  qualityGrade: 'Prime A' | 'Choice B' | 'Standard';
  qualityPassed: boolean;
  expiryDate: string;
  rejectionReason?: SupplierReturnReason;
}

export interface RecordSupplierReturnInput {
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
}

export interface ReceiveGrnBalanceInput {
  grnId: string;
  coldRoomId: string;
  items: Array<{
    poItemId: string;
    receivedWeightKg: number;
    acceptedKg?: number;
    rejectedKg?: number;
    receivedPieces?: number;
    acceptedPieces?: number;
    rejectedPieces?: number;
    unitCostPerKg?: number;
  }>;
  receivedDate?: string;
  deliveryNoteNumber: string;
  condition?: string;
  conditionNotes?: string;
  tempAtIntakeC?: number;
  qualityGrade: 'Prime A' | 'Choice B' | 'Standard';
  qualityPassed: boolean;
  expiryDate: string;
  isPartialDelivery?: boolean;
}

export interface UpdateGrnDetailsInput {
  grnId: string;
  receivedDate?: string;
  deliveryNoteNumber?: string;
  condition?: string;
  conditionNotes?: string;
}

export interface DecideGrnProcurementInput {
  grnId: string;
  decision: 'APPROVED' | 'RETURNED' | 'FLAG_MISMATCH';
  reason?: string;
  mismatchReason?: string;
  comment?: string;
  supplierInvoiceId?: string;
  supplierInvoiceRef?: string;
  invoiceDate?: string;
  invoiceAmountKes?: number;
}

export interface ResolveGrnMismatchInput {
  grnId: string;
  supplierInvoiceRef?: string;
  invoiceDate?: string;
  invoiceAmountKes: number;
  resolutionNote: string;
  approveNow?: boolean;
}

export interface CreatePaymentVoucherInput {
  grnId: string;
  supplierInvoiceId?: string;
  amountKes: number;
  paymentMethod: 'MPESA' | 'BANK' | 'CASH';
  voucherDate?: string;
  notes?: string;
}

export interface PayPaymentVoucherInput {
  voucherId: string;
  amountKes: number;
  paymentDate: string;
  paymentMethod: 'MPESA' | 'BANK' | 'CASH';
  paymentReference: string;
  notes?: string;
}

export interface AssignDispatchInput {
  orderId: string;
  vehicleReg: string;
  driverName: string;
  driverPhone: string;
  coldBoxTempC: number;
  etaText: string;
  notes?: string;
}

export interface RecordPaymentInput {
  customerId: string;
  orderId?: string;
  amountKes: number;
  method: Exclude<PaymentMode, 'credit'>;
  referenceCode: string;
  note?: string;
  allocations?: Array<{ invoiceId: string; amountKes: number }>;
}

export interface QuickSaleInput {
  customerId: string;
  branchId: string;
  method: Exclude<PaymentMode, 'credit'>;
  referenceCode: string;
  lines: { productId: string; quantityUnits: number }[];
}

export interface AddCustomerInput {
  name: string;
  customerType?: string;
  tier?: CustomerTier;
  city?: string;
  location?: string;
  route?: string;
  deliveryAddress?: string;
  contactPerson?: string;
  branchId?: string;
  phone?: string;
  email?: string;
  kraPin?: string;
  paymentTermsDays?: number | null;
  creditLimit?: number;
}

export interface UpdateCustomerProfileInput {
  customerId: string;
  name?: string;
  customerType?: string;
  tier?: CustomerTier;
  phone?: string;
  email?: string | null;
  kraPin?: string | null;
  city?: string;
  location?: string;
  contactPerson?: string | null;
  deliveryAddress?: string | null;
  route?: string;
  branchId?: string;
  paymentTermsDays?: number | null;
  creditLimitKes?: number;
  active?: boolean;
}

export interface AddOrderItemsInput {
  orderId: string;
  lines: Array<{ productId: string; quantityUnits: number; unitPriceKes?: number }>;
  notes?: string;
}

export interface UpdateProductItemInput {
  productId: string;
  name?: string;
  unit?: SellingUnit;
  unitWeightKg?: number;
  reorderLevelKg?: number;
  taxCategory?: 'EXEMPT' | 'VAT_16';
  etimsItemCode?: string;
  reason?: string;
}

export interface SetCustomerSpecialPriceInput {
  customerId: string;
  productId: string;
  unitPriceKes: number | null;
  reason?: string;
}

export interface CreateMoneyRequestInput {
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
}

export interface RecordExpenseInput {
  category: ExpenseCategory;
  branchId: string;
  description: string;
  amountKes: number;
}

export interface AddStaffUserInput {
  name: string;
  username?: string;
  email: string;
  phone: string;
  password?: string;
  role: RoleId;
  branchId: string;
  customerId?: string | null;
}

export interface SendStkPushInput {
  customerId: string;
  orderId?: string;
  phoneNumber: string;
  amountKes: number;
}

export interface AddProductInput {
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
  tierPrices: Record<CustomerTier, number>;
}

export interface UpdateProductPricesInput {
  productId: string;
  standardCostPerKg?: number;
  reorderLevelKg?: number;
  tierPrices?: Partial<Record<CustomerTier, number>>;
}

export interface AddSupplierInput {
  name: string;
  region: string;
  specialty: string;
  phone: string;
  kraPin?: string;
}

export interface UpdateColdRoomInput {
  coldRoomId: string;
  currentTempC: number;
  targetTempC?: number;
  humidityPct?: number;
}

export interface ReconcileBatchInput {
  batchId: string;
  coldRoomId?: string;
  countedRemainingKg?: number;
  reason: string;
}

export interface PaySupplierInput {
  supplierId: string;
  amountKes: number;
  method: 'mpesa' | 'cash' | 'bank';
  referenceCode: string;
  note?: string;
}

export interface RecordCatchWeightInput {
  orderId: string;
  lines: { orderItemId?: string; productId: string; actualWeightKg: number }[];
  notes?: string;
}

export interface MatchMpesaC2bInput {
  c2bId: string;
  customerId: string;
  orderId?: string;
  note?: string;
}

export interface SimulateMpesaC2bInput {
  billRefNumber: string;
  payerName: string;
  msisdn: string;
  amountKes: number;
}

export interface SaveOrderGuideInput {
  customerId: string;
  items: {
    productId: string;
    defaultQuantityUnits: number;
    parLevelKg: number;
    notes?: string;
  }[];
}

export interface AcknowledgeReadingInput {
  readingId: string;
  triageNote: string;
}

export interface CreateRequisitionInput {
  title: string;
  targetBranchId: string;
  notes?: string;
  submitNow: boolean;
  items: { productId: string; requestedKg: number; requestedPieces?: number; purpose?: string }[];
}

export interface SubmitRequisitionPatchInput {
  title?: string;
  notes?: string;
  items?: { productId: string; requestedKg: number; requestedPieces?: number; purpose?: string }[];
}

export interface AddRequisitionItemsInput {
  requisitionId: string;
  title?: string;
  notes?: string;
  items: { productId: string; requestedKg: number; requestedPieces?: number; purpose?: string }[];
}

export interface SubmitShiftHandoverInput {
  doneItems: string[];
  unfinishedItems: string[];
  carryToTomorrow: string[];
  unfinishedReason?: string;
  notes?: string;
}

export interface IssueToProductionInput {
  batchId: string;
  quantityKg: number;
  pieces?: number;
  productionRequestId?: string;
  notes?: string;
}

export interface DispatchStoreToButcheryInput {
  batchId: string;
  targetBranchId: string;
  toColdRoomId?: string;
  quantityKg: number;
  pieces?: number;
  notes?: string;
}

export interface DispatchStoreToOrderInput {
  batchId: string;
  targetOrderId: string;
  quantityKg: number;
  pieces?: number;
  notes?: string;
}

export interface PersonalUseMovementInput {
  batchId: string;
  quantityKg: number;
  pieces?: number;
  recipientName: string;
  reason: string;
  notes?: string;
}

export interface SendFromButcheryInput {
  batchId: string;
  destination: 'STORE' | 'PRODUCTION';
  quantityKg: number;
  pieces?: number;
  toColdRoomId?: string;
  targetOrderId?: string;
  purposeCategory?: 'COLD_ROOM_STORAGE' | 'CLIENT_ORDER_FULFILLMENT' | 'PROCESSING';
  notes?: string;
}

export interface ReleaseButcheryToOrderInput {
  movementId: string;
  targetOrderId?: string;
  notes?: string;
}

export interface CreateProductionRequestInput {
  productId: string;
  requestedKg: number;
  purpose: string;
  neededBy: string;
  notes?: string;
}

export interface ResubmitProductionRequestInput {
  requestId: string;
  requestedKg?: number;
  purpose?: string;
  neededBy?: string;
  notes?: string;
}

export interface DecideProductionRequestInput {
  requestId: string;
  decision: 'APPROVE' | 'PARTIAL_APPROVE' | 'SEND_BACK' | 'REJECT';
  approvedKg?: number;
  reason?: string;
  comment?: string;
}

export interface SendFromProductionInput {
  batchId: string;
  quantityKg: number;
  destination: 'STORE' | 'BUTCHERY' | 'ORDER';
  toColdRoomId?: string;
  targetBranchId?: string;
  targetOrderId?: string;
  returnReason?: ProductionReturnReason;
  notes?: string;
}

export interface ReceiveStoreMovementOptions {
  toColdRoomId?: string;
  notes?: string;
  receiverName?: string;
  receiverPhone?: string;
  inspectionOutcome?: ReturnInspectionOutcome;
  usableKg?: number;
  lossKg?: number;
  inspectionNotes?: string;
}

export interface PaySupplierInvoiceInput {
  invoiceId: string;
  cashAccountId: string;
  paymentMethod: 'BANK' | 'MPESA' | 'CASH';
  paymentReference: string;
  note?: string;
}

export interface RecordSupplierPaymentInput {
  poId: string;
  sourceType: 'EXTERNAL' | 'ACCOUNT';
  cashAccountId?: string;
  amountKes: number;
  paymentDate: string;
  paymentMethod: 'MPESA' | 'BANK' | 'CASH';
  paymentReference: string;
  supplierInvoiceId?: string;
  notes?: string;
}

export interface CreateCashTxInput {
  direction: 'IN' | 'OUT';
  category: string;
  cashAccountId: string;
  branchId?: string;
  amountKes: number;
  counterparty?: string;
  referenceCode?: string;
  description: string;
  transactionDate?: string;
  submitNow: boolean;
  postImmediately?: boolean;
}

export interface CreateClientDebtInput {
  customerId: string;
  branchId: string;
  referenceCode: string;
  description: string;
  amountKes: number;
  dueDate: string;
}

export interface SettleClientDebtInput {
  customerId: string;
  debtId: string;
  amountKes: number;
  cashAccountId?: string;
  method: 'BANK' | 'MPESA' | 'CASH';
  referenceCode: string;
  note?: string;
}

export interface CreateButcheryDailySaleInput {
  branchId: string;
  saleDate: string;
  cashKes: number;
  mpesaKes: number;
  bankKes: number;
  creditKes: number;
  estimatedCogsKes: number;
  totalKgSold: number;
  receiptsCount: number;
  cashAccountId?: string;
  notes?: string;
  saveAsDraft?: boolean;
  postImmediately?: boolean;
}

export interface ActionResult {
  ok: boolean;
  message: string;
}

export interface IncomingNotificationEvent {
  notification: RoleNotification;
  nonce: number;
}

export interface VictoriaStoreContextValue {
  sessionMode: 'demo' | 'live';
  isDemoModeAllowed: boolean;
  isAuthChecking: boolean;
  liveUser: LiveAuthUser | null;
  authSession: AuthSessionInfo | null;
  isSessionLocked: boolean;
  deviceTrustMeta: DeviceTrustMeta | null;
  isLoginModalOpen: boolean;
  setLoginModalOpen: (open: boolean) => void;
  isSyncingApi: boolean;
  pendingMfaChallenge: MfaChallengeResponse | null;
  freshRecoveryCodes: string[] | null;
  clearFreshRecoveryCodes: () => void;
  loginToLiveServer: (email: string, password: string) => Promise<{ mfaRequired: boolean }>;
  submitMfaCode: (code: string) => Promise<void>;
  cancelMfaChallenge: () => void;
  logoutToDemo: () => Promise<void>;
  lockScreen: (reason?: 'manual' | 'idle') => Promise<void>;
  unlockScreen: (method: 'password' | 'pin', credential: string) => Promise<void>;
  changeOwnPassword: (currentPassword: string, newPassword: string) => Promise<void>;
  updateOwnPin: (currentPassword: string, newPin: string | null) => Promise<void>;
  resetUserPassword: (userId: string, password: string) => Promise<void>;
  adminResetUserPin: (userId: string) => Promise<void>;
  adminResetUser2fa: (userId: string) => Promise<void>;
  refreshLiveData: () => Promise<void>;
  role: RoleId;
  roleMeta: RoleDefinition;
  setRole: (role: RoleId) => void;
  isSwitchingRole: boolean;
  activeModule: ModuleId;
  setActiveModule: (module: ModuleId) => void;
  theme: ThemeMode;
  toggleTheme: () => void;

  branches: Branch[];
  coldRooms: ColdRoom[];
  products: Product[];
  stockBatches: StockBatch[];
  customers: Customer[];
  inactiveCustomers: Customer[];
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
  pnlSummary: PnlSummaryReport | null;
  staffUsers: StaffUser[];
  approvals: ApprovalRequest[];
  auditLog: AuditEntry[];
  orderGuideItems: CustomerOrderGuideItem[];
  coldRoomReadings: ColdRoomReading[];
  stockRequisitions: StockRequisition[];
  productionRequests: ProductionStockRequest[];
  storeMovements: StoreMovement[];
  notifications: RoleNotification[];
  latestIncomingNotification: IncomingNotificationEvent | null;
  incomingNotificationQueue: IncomingNotificationEvent[];
  dismissIncomingNotification: (notificationId?: string) => void;
  notificationSoundMuted: boolean;
  toggleNotificationSound: () => void;
  browserAlertsEnabled: boolean;
  browserAlertPermission: 'default' | 'granted' | 'denied' | 'unsupported';
  toggleBrowserAlerts: () => Promise<void>;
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
  guidedFocus: GuidedFocusTarget | null;
  openGuidedTask: (module: ModuleId, section?: string, referenceId?: string) => void;
  clearGuidedFocus: () => void;
  toasts: ToastItem[];
  activeDocument: PrintableDocument | null;
  openDocument: (doc: PrintableDocument) => void;
  closeDocument: () => void;
  dismissToast: (id: string) => void;
  pushToast: (toast: Omit<ToastItem, 'id'>) => void;

  getAvailableStockKg: (productId: string) => number;
  getTotalStockKg: (productId: string) => number;
  getProduct: (id: string) => Product | undefined;
  getCustomer: (id: string) => Customer | undefined;
  getBranch: (id: string) => Branch | undefined;
  getColdRoom: (id: string) => ColdRoom | undefined;
  getSupplier: (id: string) => Supplier | undefined;
  getOrder: (id: string) => Order | undefined;
  getEffectiveProductPrice: (customerId: string, productId: string) => number | null;

  createOrder: (input: CreateOrderInput) => Promise<ActionResult>;
  addOrderItems: (input: AddOrderItemsInput) => Promise<ActionResult>;
  generateInvoiceFromOrder: (
    orderId: string,
    opts?: { issueDate?: string; paymentTermsDays?: number; notes?: string }
  ) => Promise<ActionResult & { invoice?: SalesInvoice }>;
  issueCreditNote: (
    invoiceId: string,
    amountKes: number,
    reason: string,
    vatKes?: number
  ) => Promise<ActionResult>;
  cancelInvoice: (invoiceId: string, reason: string) => Promise<ActionResult>;
  submitInvoiceToEtims: (invoiceId: string) => Promise<ActionResult>;
  updateCustomerProfile: (input: UpdateCustomerProfileInput) => Promise<ActionResult>;
  updateProductItem: (input: UpdateProductItemInput) => Promise<ActionResult>;
  setCustomerSpecialPrice: (input: SetCustomerSpecialPriceInput) => Promise<ActionResult>;
  createMoneyRequest: (input: CreateMoneyRequestInput) => Promise<ActionResult & { moneyRequest?: MoneyRequestItem }>;
  decideMoneyRequest: (
    requestId: string,
    decision: 'APPROVED' | 'REJECTED',
    rejectionReason?: string
  ) => Promise<ActionResult>;
  executeMoneyRequest: (
    requestId: string,
    opts?: { paymentReference?: string; note?: string }
  ) => Promise<ActionResult>;
  advanceOrderStatus: (orderId: string, nextStatus: OrderStatus) => Promise<ActionResult>;
  recordWastage: (input: RecordWastageInput) => Promise<ActionResult>;
  recordProcessingRun: (input: RecordProcessingInput) => Promise<ActionResult>;
  createPurchaseOrder: (input: CreatePOInput) => Promise<ActionResult>;
  recordGoodsReceived: (input: RecordGRNInput) => Promise<ActionResult>;
  recordSupplierReturn: (input: RecordSupplierReturnInput) => Promise<ActionResult>;
  assignDispatch: (input: AssignDispatchInput) => Promise<ActionResult>;
  updateDeliveryStatus: (
    dispatchId: string,
    status: DeliveryStatus,
    receiverName?: string
  ) => Promise<ActionResult>;
  recordPayment: (input: RecordPaymentInput) => Promise<ActionResult>;
  createQuickSale: (input: QuickSaleInput) => Promise<ActionResult>;
  updateCustomerCreditLimit: (
    customerId: string,
    newLimit: number,
    clearOverdue?: boolean
  ) => Promise<ActionResult>;
  addCustomer: (input: AddCustomerInput) => Promise<ActionResult & { customer?: Customer }>;
  addProduct: (input: AddProductInput) => Promise<ActionResult>;
  updateProductPrices: (input: UpdateProductPricesInput) => Promise<ActionResult>;
  addSupplier: (input: AddSupplierInput) => Promise<ActionResult>;
  toggleSupplierStatus: (
    supplierId: string,
    active: boolean,
    reason?: string
  ) => Promise<ActionResult>;
  removeSupplier: (supplierId: string, reason?: string) => Promise<ActionResult>;
  paySupplierBalance: (input: PaySupplierInput) => Promise<ActionResult>;
  updateColdRoomTelemetry: (input: UpdateColdRoomInput) => Promise<ActionResult>;
  reconcileStockBatch: (input: ReconcileBatchInput) => Promise<ActionResult>;
  recordExpense: (input: RecordExpenseInput) => Promise<ActionResult>;
  addStaffUser: (input: AddStaffUserInput) => Promise<ActionResult>;
  updateStaffName: (userId: string, name: string, username?: string | null) => Promise<ActionResult>;
  toggleStaffActive: (userId: string) => Promise<ActionResult>;
  resolveApproval: (
    approvalId: string,
    decision: 'approved' | 'rejected',
    rejectionReason?: string
  ) => Promise<ActionResult>;
  sendMpesaStkPush: (input: SendStkPushInput) => Promise<ActionResult>;
  simulateMpesaCallback: (checkoutRequestId: string, succeed: boolean) => Promise<ActionResult>;
  recordOrderCatchWeight: (input: RecordCatchWeightInput) => Promise<ActionResult>;
  queryMpesaStkStatus: (stkId: string) => Promise<ActionResult>;
  matchMpesaC2bTransaction: (input: MatchMpesaC2bInput) => Promise<ActionResult>;
  simulateIncomingMpesaC2b: (input: SimulateMpesaC2bInput) => Promise<ActionResult>;
  saveCustomerOrderGuide: (input: SaveOrderGuideInput) => Promise<ActionResult>;
  acknowledgeColdRoomReading: (input: AcknowledgeReadingInput) => Promise<ActionResult>;
  createRequisition: (input: CreateRequisitionInput) => Promise<ActionResult>;
  addItemsToRequisition: (input: AddRequisitionItemsInput) => Promise<ActionResult>;
  submitRequisition: (
    requisitionId: string,
    patch?: SubmitRequisitionPatchInput
  ) => Promise<ActionResult>;
  decideRequisition: (
    requisitionId: string,
    decision: 'APPROVED' | 'REJECTED' | 'SENT_BACK',
    rejectionReason?: string,
    comment?: string
  ) => Promise<ActionResult>;
  submitShiftHandover: (input: SubmitShiftHandoverInput) => Promise<ActionResult>;
  issueToProduction: (input: IssueToProductionInput) => Promise<ActionResult>;
  dispatchStoreToButchery: (input: DispatchStoreToButcheryInput) => Promise<ActionResult>;
  dispatchStoreToOrder: (input: DispatchStoreToOrderInput) => Promise<ActionResult>;
  recordPersonalUse: (input: PersonalUseMovementInput) => Promise<ActionResult>;
  sendFromButchery: (input: SendFromButcheryInput) => Promise<ActionResult>;
  releaseButcheryMovementToOrder: (input: ReleaseButcheryToOrderInput) => Promise<ActionResult>;
  createProductionRequest: (input: CreateProductionRequestInput) => Promise<ActionResult>;
  resubmitProductionRequest: (input: ResubmitProductionRequestInput) => Promise<ActionResult>;
  decideProductionRequest: (input: DecideProductionRequestInput) => Promise<ActionResult>;
  sendFromProduction: (input: SendFromProductionInput) => Promise<ActionResult>;
  receiveStoreMovement: (
    movementId: string,
    toColdRoomId?: string,
    notes?: string,
    options?: ReceiveStoreMovementOptions
  ) => Promise<ActionResult>;
  rejectStoreMovement: (movementId: string, rejectionReason: string) => Promise<ActionResult>;
  markNotificationRead: (notificationId: string) => Promise<ActionResult>;
  markAllNotificationsRead: (category?: NotificationCategory) => Promise<ActionResult>;
  submitPurchaseOrder: (input: SubmitPOInput) => Promise<ActionResult>;
  decidePurchaseOrder: (
    poId: string,
    decision: 'APPROVED' | 'REJECTED' | 'SENT_BACK',
    rejectionReason?: string,
    comment?: string
  ) => Promise<ActionResult>;
  releasePurchaseOrder: (poId: string, comment?: string) => Promise<ActionResult>;
  printApprovedPurchaseOrder: (poId: string, supplierId?: string) => Promise<ActionResult>;
  sendPoToSupplier: (
    poId: string,
    channel: 'WhatsApp' | 'Email' | 'Printed Hand-off',
    supplierId?: string
  ) => Promise<ActionResult>;
  uploadSupplierInvoice: (input: UploadSupplierInvoiceInput) => Promise<ActionResult>;
  submitSupplierInvoice: (
    invoiceId: string,
    patch?: { supplierInvoiceRef?: string; amountKes?: number; notes?: string }
  ) => Promise<ActionResult>;
  decideSupplierInvoice: (
    invoiceId: string,
    decision: 'APPROVED' | 'REJECTED' | 'SENT_BACK',
    rejectionReason?: string,
    comment?: string
  ) => Promise<ActionResult>;
  paySupplierInvoice: (input: PaySupplierInvoiceInput) => Promise<ActionResult>;
  recordSupplierPayment: (input: RecordSupplierPaymentInput) => Promise<ActionResult>;
  closePoShort: (poId: string, reason: string) => Promise<ActionResult>;
  receiveGrnBalance: (input: ReceiveGrnBalanceInput) => Promise<ActionResult>;
  updateGrnDetails: (input: UpdateGrnDetailsInput) => Promise<ActionResult>;
  printGrn: (grnId: string) => Promise<ActionResult & { isCopy?: boolean; printCount?: number }>;
  sendGrnToProcurement: (grnId: string) => Promise<ActionResult>;
  decideGrnProcurement: (input: DecideGrnProcurementInput) => Promise<ActionResult>;
  resolveGrnMismatch: (input: ResolveGrnMismatchInput) => Promise<ActionResult>;
  createPaymentVoucher: (input: CreatePaymentVoucherInput) => Promise<ActionResult>;
  decidePaymentVoucher: (
    voucherId: string,
    decision: 'APPROVED' | 'REJECTED',
    reason?: string
  ) => Promise<ActionResult>;
  printPaymentVoucher: (
    voucherId: string
  ) => Promise<ActionResult & { isCopy?: boolean; printCount?: number }>;
  payPaymentVoucher: (input: PayPaymentVoucherInput) => Promise<ActionResult>;
  getSupplierStatement: (supplierId: string) => Promise<SupplierStatementReport>;
  getPurchaseStatement: (poId: string) => Promise<PurchaseStatementReport>;
  recordCashTransaction: (input: CreateCashTxInput) => Promise<ActionResult>;
  submitCashTransaction: (
    id: string,
    patch?: {
      amountKes?: number;
      cashAccountId?: string;
      description?: string;
      referenceCode?: string;
      counterparty?: string;
    }
  ) => Promise<ActionResult>;
  decideCashTransaction: (
    id: string,
    decision: 'APPROVED' | 'REJECTED' | 'SENT_BACK',
    rejectionReason?: string
  ) => Promise<ActionResult>;
  recordClientDebt: (input: CreateClientDebtInput) => Promise<ActionResult>;
  settleClientDebt: (input: SettleClientDebtInput) => Promise<ActionResult>;
  getCustomerStatement: (
    customerId: string,
    fromDate?: string,
    toDate?: string
  ) => Promise<CustomerStatementReport>;
  logCustomerReminder: (
    customerId: string,
    channel: 'WHATSAPP' | 'PDF_DOWNLOAD',
    note?: string
  ) => Promise<ActionResult>;
  getCashFlowStatement: (fromDate?: string, toDate?: string) => Promise<CashFlowStatementReport>;
  recordButcheryDailySale: (input: CreateButcheryDailySaleInput) => Promise<ActionResult>;
  submitButcheryDailySale: (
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
  ) => Promise<ActionResult>;
  decideButcheryDailySale: (
    id: string,
    decision: 'APPROVED' | 'REJECTED' | 'SENT_BACK',
    rejectionReason?: string
  ) => Promise<ActionResult>;
  resetDemoData: () => void;
}

export const VictoriaStoreContext = createContext<VictoriaStoreContextValue | null>(null);

export function useVictoriaStore(): VictoriaStoreContextValue {
  const ctx = useContext(VictoriaStoreContext);
  if (!ctx) {
    throw new Error('useVictoriaStore must be used inside VictoriaStoreProvider');
  }
  return ctx;
}
