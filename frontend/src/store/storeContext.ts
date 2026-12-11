import { createContext, useContext } from 'react';
import type { AuthSessionInfo, DeviceTrustMeta, LiveAuthUser } from '../api/victoriaApi';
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
  ExpenseCategory,
  ExpenseRecord,
  GoodsReceivedNote,
  ModuleId,
  MpesaC2bTransactionItem,
  MpesaStkRequestItem,
  Order,
  OrderStatus,
  PaymentMode,
  PaymentRecord,
  PnlSummaryReport,
  PrintableDocument,
  ProcessingRun,
  Product,
  ProductCategory,
  PurchaseOrder,
  RoleDefinition,
  RoleId,
  SellingUnit,
  StaffUser,
  StockBatch,
  Supplier,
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
  lines: { productId: string; quantityUnits: number }[];
}

export interface RecordWastageInput {
  batchId: string;
  quantityKg: number;
  reason: string;
}

export interface RecordProcessingInput {
  inputBatchId: string;
  inputWeightKg: number;
  targetColdRoomId: string;
  trimWasteKg: number;
  notes?: string;
  outputs: { productId: string; outputWeightKg: number; trayCount: number }[];
}

export interface CreatePOInput {
  supplierId: string;
  destinationBranchId: string;
  expectedDate: string;
  notes?: string;
  items: { productId: string; orderedKg: number; unitCostPerKg: number }[];
}

export interface RecordGRNInput {
  poId: string;
  poItemId?: string;
  coldRoomId: string;
  receivedWeightKg: number;
  tempAtIntakeC: number;
  qualityGrade: 'Prime A' | 'Choice B' | 'Standard';
  qualityPassed: boolean;
  expiryDate: string;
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
  tier: CustomerTier;
  city: string;
  route: string;
  branchId: string;
  phone: string;
  kraPin: string;
  creditLimit: number;
}

export interface RecordExpenseInput {
  category: ExpenseCategory;
  branchId: string;
  description: string;
  amountKes: number;
}

export interface AddStaffUserInput {
  name: string;
  email: string;
  phone: string;
  password?: string;
  role: RoleId;
  branchId: string;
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

export interface ActionResult {
  ok: boolean;
  message: string;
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
  loginToLiveServer: (email: string, password: string) => Promise<void>;
  logoutToDemo: () => Promise<void>;
  lockScreen: (reason?: 'manual' | 'idle') => Promise<void>;
  unlockScreen: (method: 'password' | 'pin', credential: string) => Promise<void>;
  changeOwnPassword: (currentPassword: string, newPassword: string) => Promise<void>;
  updateOwnPin: (currentPassword: string, newPin: string | null) => Promise<void>;
  resetUserPassword: (userId: string, password: string) => Promise<void>;
  adminResetUserPin: (userId: string) => Promise<void>;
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
  orders: Order[];
  processingRuns: ProcessingRun[];
  suppliers: Supplier[];
  purchaseOrders: PurchaseOrder[];
  grns: GoodsReceivedNote[];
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

  createOrder: (input: CreateOrderInput) => Promise<ActionResult>;
  advanceOrderStatus: (orderId: string, nextStatus: OrderStatus) => Promise<ActionResult>;
  recordWastage: (input: RecordWastageInput) => Promise<ActionResult>;
  recordProcessingRun: (input: RecordProcessingInput) => Promise<ActionResult>;
  createPurchaseOrder: (input: CreatePOInput) => Promise<ActionResult>;
  recordGoodsReceived: (input: RecordGRNInput) => Promise<ActionResult>;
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
  addCustomer: (input: AddCustomerInput) => Promise<ActionResult>;
  addProduct: (input: AddProductInput) => Promise<ActionResult>;
  updateProductPrices: (input: UpdateProductPricesInput) => Promise<ActionResult>;
  addSupplier: (input: AddSupplierInput) => Promise<ActionResult>;
  paySupplierBalance: (input: PaySupplierInput) => Promise<ActionResult>;
  updateColdRoomTelemetry: (input: UpdateColdRoomInput) => Promise<ActionResult>;
  reconcileStockBatch: (input: ReconcileBatchInput) => Promise<ActionResult>;
  recordExpense: (input: RecordExpenseInput) => Promise<ActionResult>;
  addStaffUser: (input: AddStaffUserInput) => Promise<ActionResult>;
  toggleStaffActive: (userId: string) => Promise<ActionResult>;
  resolveApproval: (approvalId: string, decision: 'approved' | 'rejected') => Promise<ActionResult>;
  sendMpesaStkPush: (input: SendStkPushInput) => Promise<ActionResult>;
  simulateMpesaCallback: (checkoutRequestId: string, succeed: boolean) => Promise<ActionResult>;
  recordOrderCatchWeight: (input: RecordCatchWeightInput) => Promise<ActionResult>;
  queryMpesaStkStatus: (stkId: string) => Promise<ActionResult>;
  matchMpesaC2bTransaction: (input: MatchMpesaC2bInput) => Promise<ActionResult>;
  simulateIncomingMpesaC2b: (input: SimulateMpesaC2bInput) => Promise<ActionResult>;
  saveCustomerOrderGuide: (input: SaveOrderGuideInput) => Promise<ActionResult>;
  acknowledgeColdRoomReading: (input: AcknowledgeReadingInput) => Promise<ActionResult>;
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
