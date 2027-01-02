import {
  ArrowRight,
  Ban,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Edit3,
  FileText,
  Lock,
  PackagePlus,
  Paperclip,
  Plus,
  Printer,
  Receipt,
  RotateCcw,
  Send,
  Star,
  Trash2,
  Truck,
  Upload,
  Wallet,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { victoriaApi } from '../../api/victoriaApi';
import {
  canLpoUploadInvoice,
  computeAvailableCashForLpo,
  getInvoicesDraft,
  getInvoicesReadyToPay,
  getInvoicesSentBackToProcurement,
  getInvoicesWaitingFinanceApproval,
  getLposDraft,
  getLposReadyForStoreGrn,
  getLposReadyToSendSupplier,
  getLposSentBackToProcurement,
  getLposWaitingDirectorApproval,
  getLposWaitingFinanceApproval,
  getLposWaitingFinanceRelease,
  getLposWaitingManagerApproval,
  getRequisitionsApprovedForLpo,
  getRequisitionsWaitingProcurement,
  getGrnsApprovedForVoucher,
  getGrnRemainingVoucherableKes,
  getGrnsReadyToSend,
  getGrnsWaitingProcurement,
  getVouchersPendingAdmin,
  getVouchersReadyToPay,
  getVouchersRejected,
  GRN_STATUS_PLAIN_LABELS,
  INV_PLAIN_LABELS,
  isLpoPrintable,
  LPO_PLAIN_LABELS,
  REQ_PLAIN_LABELS,
  resolveGrnStatus,
  resolveInvoiceStatus,
  resolveLpoStatus,
  resolveRequisitionStatus,
  rolePlainLabel,
  VOUCHER_STATUS_PLAIN_LABELS,
} from '../../lib/purchasingWorkflow';
import { formatKesAmountInWords } from '../../utils/amountInWords';
import { useVictoriaStore } from '../../store/storeContext';
import type {
  GoodsReceivedNote,
  PaymentVoucher,
  PurchaseOrder,
  StockRequisition,
  SupplierInvoice,
  SupplierStatementReport,
} from '../../types/domain';
import {
  DOC_STATUS_META,
  formatKes,
  formatKg,
  formatNairobiTime,
  getNairobiDateKey,
  getNairobiDateOffsetKey,
  PO_STATUS_META,
  resolveOptionId,
} from '../../utils/formatters';
import { PurchasingProgressTracker } from '../guided/PurchasingProgressTracker';
import { StepFlowBar, type GuidedStepItem } from '../guided/StepFlowBar';
import { formatWaitDuration } from '../guided/workTodayBuilder';
import { ModalShell, StatusPill } from '../ui/MotionPrimitives';

export function PurchasesSuppliersModule() {
  const {
    sessionMode,
    role,
    roleMeta,
    suppliers,
    purchaseOrders,
    stockRequisitions,
    cashSummary,
    supplierInvoices,
    supplierPayments,
    paymentVouchers,
    grns,
    supplierReturns,
    products,
    branches,
    coldRooms,
    guidedFocus,
    clearGuidedFocus,
    getSupplier,
    getProduct,
    getBranch,
    getColdRoom,
    createPurchaseOrder,
    submitPurchaseOrder,
    decidePurchaseOrder,
    releasePurchaseOrder,
    printApprovedPurchaseOrder,
    sendPoToSupplier,
    uploadSupplierInvoice,
    submitSupplierInvoice,
    decideSupplierInvoice,
    recordSupplierPayment,
    closePoShort,
    updateGrnDetails,
    sendGrnToProcurement,
    decideGrnProcurement,
    resolveGrnMismatch,
    createPaymentVoucher,
    decidePaymentVoucher,
    printPaymentVoucher,
    payPaymentVoucher,
    getSupplierStatement,
    recordGoodsReceived,
    decideRequisition,
    addSupplier,
    toggleSupplierStatus,
    removeSupplier,
    createMoneyRequest,
    executeMoneyRequest,
    moneyRequests,
    setActiveModule,
    openDocument,
    pushToast,
  } = useVictoriaStore();

  // Add funds to LPO budget modal (returning to the same LPO!)
  const [lpoTopUpOpen, setLpoTopUpOpen] = useState(false);
  const [lpoTopUpReturnPoId, setLpoTopUpReturnPoId] = useState<string | null>(null);
  const [lpoTopUpSourceId, setLpoTopUpSourceId] = useState('');
  const [lpoTopUpAmount, setLpoTopUpAmount] = useState<number>(0);
  const [lpoTopUpReason, setLpoTopUpReason] = useState('');
  const [lpoTopUpError, setLpoTopUpError] = useState<string | null>(null);
  const [lpoTopUpBusy, setLpoTopUpBusy] = useState(false);
  const [execTopUpBusyId, setExecTopUpBusyId] = useState<string | null>(null);

  const [poModalOpen, setPoModalOpen] = useState(false);
  const [editingPoId, setEditingPoId] = useState<string | null>(null);
  const [sourceReq, setSourceReq] = useState<StockRequisition | null>(null);
  const [selectedReqId, setSelectedReqId] = useState<string>('');
  const [selectedReqIds, setSelectedReqIds] = useState<string[]>([]);
  const [supplierModalOpen, setSupplierModalOpen] = useState(false);
  const [grnPo, setGrnPo] = useState<PurchaseOrder | null>(null);
  const [reqTabOverride, setReqTabOverride] = useState<'waiting' | 'ready_draft' | 'history' | 'all' | null>(null);
  const [poTabOverride, setPoTabOverride] = useState<'waiting' | 'active' | 'history' | 'all' | null>(null);
  const [invTabOverride, setInvTabOverride] = useState<'waiting' | 'draft' | 'history' | 'all' | null>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [poCommentById, setPoCommentById] = useState<Record<string, string>>({});

  const rawProducts = useMemo(() => products.filter((p) => p.isRawInput), [products]);

  // Strict role capabilities matching the 8-step server state machine
  const isProcurement = role === 'procurement';
  const isFinance = role === 'finance';
  const isManager = role === 'ops';
  const isDirector = role === 'admin';
  const isStore = role === 'store';
  const canProcure = isProcurement;
  const canOnboardSupplier = isProcurement || isManager || isDirector;
  const canManageSuppliers = isDirector || isManager;

  const [showInactiveSuppliers, setShowInactiveSuppliers] = useState(false);
  const [supManageTarget, setSupManageTarget] = useState<{
    supplier: (typeof suppliers)[number];
    mode: 'remove' | 'deactivate' | 'reactivate';
  } | null>(null);
  const [supManageReason, setSupManageReason] = useState('');
  const [supManageError, setSupManageError] = useState<string | null>(null);
  const [supManageBusy, setSupManageBusy] = useState(false);

  // Create / Edit PO form state
  const [supplierId, setSupplierId] = useState('');
  const [destinationBranchId, setDestinationBranchId] = useState('');
  const [expectedDate, setExpectedDate] = useState(() => getNairobiDateKey());
  const [poLines, setPoLines] = useState<
    { productId: string; supplierId?: string; orderedKg: number; orderedPieces?: number; unitCostPerKg: number }[]
  >([]);
  const [poNotes, setPoNotes] = useState('');
  const [poError, setPoError] = useState<string | null>(null);
  const [poBusy, setPoBusy] = useState(false);
  const [poActionBusyId, setPoActionBusyId] = useState<string | null>(null);

  // Reject or Send back LPO modal
  const [rejectPo, setRejectPo] = useState<{ po: PurchaseOrder; decision: 'REJECTED' | 'SENT_BACK' } | null>(null);
  const [rejectPoReason, setRejectPoReason] = useState('');
  const [rejectPoError, setRejectPoError] = useState<string | null>(null);

  // Send PO to supplier modal (supports per-supplier scope on multi-supplier LPOs)
  const [sendPoTarget, setSendPoTarget] = useState<PurchaseOrder | null>(null);
  const [sendSupplierId, setSendSupplierId] = useState<string>('');
  const [sendChannel, setSendChannel] = useState<'WhatsApp' | 'Email' | 'Printed Hand-off'>('WhatsApp');
  const [sendError, setSendError] = useState<string | null>(null);

  // Upload supplier invoice modal
  const [invoicePoTarget, setInvoicePoTarget] = useState<PurchaseOrder | null>(null);
  const [invRef, setInvRef] = useState('');
  const [invAmountKes, setInvAmountKes] = useState(0);
  const [invDate, setInvDate] = useState(() => getNairobiDateKey());
  const [invDueDate, setInvDueDate] = useState('');
  const [invNotes, setInvNotes] = useState('');
  const [invFileMeta, setInvFileMeta] = useState<{
    fileName: string;
    mimeType: string;
    fileSizeBytes: number;
    fileDataBase64: string;
  } | null>(null);
  const [invError, setInvError] = useState<string | null>(null);
  const [invBusy, setInvBusy] = useState(false);

  // Reject or Send back supplier invoice modal
  const [rejectInv, setRejectInv] = useState<{ inv: SupplierInvoice; decision: 'REJECTED' | 'SENT_BACK' } | null>(null);
  const [rejectInvReason, setRejectInvReason] = useState('');
  const [rejectInvError, setRejectInvError] = useState<string | null>(null);
  const [invActionBusyId, setInvActionBusyId] = useState<string | null>(null);

  // Pay approved supplier invoice from CashAccount / External modal
  const [payInvTarget, setPayInvTarget] = useState<SupplierInvoice | null>(null);
  const [payInvSource, setPayInvSource] = useState<string>('EXTERNAL');
  const [payInvDate, setPayInvDate] = useState(() => getNairobiDateKey());
  const [payInvAmountKes, setPayInvAmountKes] = useState<number>(0);
  const [payInvMethod, setPayInvMethod] = useState<'BANK' | 'MPESA' | 'CASH'>('BANK');
  const [payInvRef, setPayInvRef] = useState('');
  const [payInvNote, setPayInvNote] = useState('');
  const [payInvError, setPayInvError] = useState<string | null>(null);
  const [payInvBusy, setPayInvBusy] = useState(false);

  // Record PO payment modal (Finance — External outside system OR In-app CashAccount request)
  const [recordPayPoTarget, setRecordPayPoTarget] = useState<PurchaseOrder | null>(null);
  const [recordPaySource, setRecordPaySource] = useState<string>('EXTERNAL');
  const [recordPayAmountKes, setRecordPayAmountKes] = useState<number>(0);
  const [recordPayDate, setRecordPayDate] = useState(() => getNairobiDateKey());
  const [recordPayMethod, setRecordPayMethod] = useState<'MPESA' | 'BANK' | 'CASH'>('MPESA');
  const [recordPayRef, setRecordPayRef] = useState('');
  const [recordPayInvId, setRecordPayInvId] = useState('');
  const [recordPayNotes, setRecordPayNotes] = useState('');
  const [recordPayError, setRecordPayError] = useState<string | null>(null);
  const [recordPayBusy, setRecordPayBusy] = useState(false);

  // Close short delivery modal
  const [shortClosePoTarget, setShortClosePoTarget] = useState<PurchaseOrder | null>(null);
  const [shortCloseReason, setShortCloseReason] = useState('');
  const [shortCloseError, setShortCloseError] = useState<string | null>(null);
  const [shortCloseBusy, setShortCloseBusy] = useState(false);

  // Supplier statement modal
  const [statementSupId, setStatementSupId] = useState<string | null>(null);
  const [statementData, setStatementData] = useState<SupplierStatementReport | null>(null);
  const [statementLoading, setStatementLoading] = useState(false);

  const openSupplierStatement = (supId: string) => {
    setStatementSupId(supId);
    setStatementData(null);
    setStatementLoading(true);
    void getSupplierStatement(supId)
      .then((res) => setStatementData(res))
      .catch(() => setStatementData(null))
      .finally(() => setStatementLoading(false));
  };

  const [rejectReq, setRejectReq] = useState<{ req: StockRequisition; decision: 'REJECTED' | 'SENT_BACK' } | null>(null);
  const [rejectReqReason, setRejectReqReason] = useState('');
  const [rejectReqError, setRejectReqError] = useState<string | null>(null);
  const [reqActionBusyId, setReqActionBusyId] = useState<string | null>(null);

  // Add Supplier form state
  const [supName, setSupName] = useState('');
  const [supRegion, setSupRegion] = useState('Rift Valley · Nakuru');
  const [supSpecialty, setSupSpecialty] = useState('Borana & Feedlot Beef Carcasses');
  const [supPhone, setSupPhone] = useState('+254 7');
  const [supKraPin, setSupKraPin] = useState('');
  const [supError, setSupError] = useState<string | null>(null);
  const [supBusy, setSupBusy] = useState(false);

  // GRN form state (multi-item 1-sheet + per-supplier + pieces/price support)
  const [grnSupplierId, setGrnSupplierId] = useState('');
  const [grnIsPartial, setGrnIsPartial] = useState(false);
  const [grnLineRows, setGrnLineRows] = useState<
    Array<{
      poItemId: string;
      productId: string;
      supplierId?: string;
      orderedKg: number;
      orderedPieces: number;
      alreadyReceivedKg: number;
      unitCostPerKg: number;
      receivedKg: number;
      acceptedKg: number;
      rejectedKg: number;
      acceptedPieces: number;
    }>
  >([]);
  const [coldRoomId, setColdRoomId] = useState('');
  const [grnReceivedDate, setGrnReceivedDate] = useState(() => getNairobiDateKey());
  const [grnDeliveryNoteNumber, setGrnDeliveryNoteNumber] = useState('');
  const [grnCondition, setGrnCondition] = useState('Fresh / Good');
  const [grnConditionNotes, setGrnConditionNotes] = useState('');
  const [qualityGrade, setQualityGrade] = useState<'Prime A' | 'Choice B' | 'Standard'>('Prime A');
  const [qualityPassed, setQualityPassed] = useState(true);
  const [expiryDate, setExpiryDate] = useState(() => getNairobiDateOffsetKey(7));
  const [grnError, setGrnError] = useState<string | null>(null);
  const [grnBusy, setGrnBusy] = useState(false);

  // Part 4 Strict GRN -> Procurement 3-Way Check -> Payment Voucher -> Admin -> Paid state
  const [pvTabOverride, setPvTabOverride] = useState<'grn_flow' | 'vouchers_pending' | 'vouchers_pay' | 'history' | null>(null);
  const [pvActionBusyId, setPvActionBusyId] = useState<string | null>(null);
  const [editGrnTarget, setEditGrnTarget] = useState<GoodsReceivedNote | null>(null);
  const [editGrnDate, setEditGrnDate] = useState('');
  const [editGrnDn, setEditGrnDn] = useState('');
  const [editGrnCond, setEditGrnCond] = useState('Fresh / Good');
  const [editGrnNotes, setEditGrnNotes] = useState('');
  const [editGrnError, setEditGrnError] = useState<string | null>(null);

  const [checkGrnTarget, setCheckGrnTarget] = useState<GoodsReceivedNote | null>(null);
  const [checkDecision, setCheckDecision] = useState<'APPROVED' | 'RETURNED' | 'FLAG_MISMATCH'>('APPROVED');
  const [checkReason, setCheckReason] = useState('');
  const [checkComment, setCheckComment] = useState('');
  const [checkInvRef, setCheckInvRef] = useState('');
  const [checkInvDate, setCheckInvDate] = useState(() => getNairobiDateKey());
  const [checkInvAmt, setCheckInvAmt] = useState<number>(0);
  const [checkError, setCheckError] = useState<string | null>(null);

  const [resolveMismatchGrn, setResolveMismatchGrn] = useState<GoodsReceivedNote | null>(null);
  const [resInvRef, setResInvRef] = useState('');
  const [resInvDate, setResInvDate] = useState(() => getNairobiDateKey());
  const [resInvAmt, setResInvAmt] = useState<number>(0);
  const [resNote, setResNote] = useState('');
  const [resErr, setResErr] = useState<string | null>(null);

  const [createVoucherGrn, setCreateVoucherGrn] = useState<GoodsReceivedNote | null>(null);
  const [voucherAmountKes, setVoucherAmountKes] = useState<number>(0);
  const [voucherMethod, setVoucherMethod] = useState<'MPESA' | 'BANK' | 'CASH'>('BANK');
  const [voucherDate, setVoucherDate] = useState(() => getNairobiDateKey());
  const [voucherNotes, setVoucherNotes] = useState('');
  const [voucherError, setVoucherError] = useState<string | null>(null);

  const [rejectVoucherTarget, setRejectVoucherTarget] = useState<PaymentVoucher | null>(null);
  const [rejectVoucherReason, setRejectVoucherReason] = useState('');
  const [rejectVoucherError, setRejectVoucherError] = useState<string | null>(null);

  const [payVoucherTarget, setPayVoucherTarget] = useState<PaymentVoucher | null>(null);
  const [payVoucherAmt, setPayVoucherAmt] = useState<number>(0);
  const [payVoucherDate, setPayVoucherDate] = useState(() => getNairobiDateKey());
  const [payVoucherMethod, setPayVoucherMethod] = useState<'MPESA' | 'BANK' | 'CASH'>('MPESA');
  const [payVoucherRef, setPayVoucherRef] = useState('');
  const [payVoucherNotes, setPayVoucherNotes] = useState('');
  const [payVoucherError, setPayVoucherError] = useState<string | null>(null);

  const activeSuppliers = useMemo(
    () => suppliers.filter((s) => s.active !== false),
    [suppliers]
  );
  const inactiveSuppliers = useMemo(
    () => suppliers.filter((s) => s.active === false),
    [suppliers]
  );
  const visibleSuppliers = showInactiveSuppliers ? suppliers : activeSuppliers;

  const activeColdRooms = useMemo(
    () => coldRooms.filter((c) => c.active !== false),
    [coldRooms]
  );
  const defaultStoreBranchId = useMemo(
    () =>
      activeColdRooms.find((c) => c.isStoreHub)?.branchId ??
      activeColdRooms[0]?.branchId ??
      branches[0]?.id ??
      '',
    [activeColdRooms, branches]
  );

  const effectiveSupplierId = resolveOptionId(supplierId, activeSuppliers);
  const effectiveDestBranchId = resolveOptionId(destinationBranchId || defaultStoreBranchId, branches);
  const defaultRawProd = rawProducts[0] ?? products[0];
  const effectiveColdRoomId = resolveOptionId(coldRoomId, activeColdRooms);

  const activePoLines = useMemo(() => {
    if (poLines.length > 0) return poLines;
    if (!defaultRawProd) return [];
    return [
      {
        productId: defaultRawProd.id,
        orderedKg: 400,
        unitCostPerKg: defaultRawProd.standardCostPerKg,
      },
    ];
  }, [defaultRawProd, poLines]);

  const poPreviewTotal = activePoLines.reduce(
    (sum, line) => sum + Math.round((line.orderedKg || 0) * (line.unitCostPerKg || 0)),
    0
  );
  const exceedsAvailableCash = Boolean(
    cashSummary?.hasCashAccountsConfigured && poPreviewTotal > cashSummary.availableForLpoKes
  );

  const buildPoLinesFromReqs = (reqs: StockRequisition[]) => {
    const byProd = new Map<
      string,
      { productId: string; supplierId?: string; orderedKg: number; orderedPieces: number; unitCostPerKg: number }
    >();
    for (const r of reqs) {
      for (const item of r.items) {
        const prod = getProduct(item.productId);
        const existing = byProd.get(item.productId);
        if (existing) {
          existing.orderedKg = Number((existing.orderedKg + item.requestedKg).toFixed(2));
          existing.orderedPieces += item.requestedPieces ?? 0;
        } else {
          byProd.set(item.productId, {
            productId: item.productId,
            orderedKg: item.requestedKg,
            orderedPieces: item.requestedPieces ?? 0,
            unitCostPerKg: prod && prod.standardCostPerKg > 0 ? prod.standardCostPerKg : 495,
          });
        }
      }
    }
    return Array.from(byProd.values());
  };

  const buildGrnRowsForPo = (po: PurchaseOrder, filterSupId?: string) => {
    const scoped = filterSupId
      ? po.items.filter((i) => (i.supplierId ?? po.supplierId) === filterSupId)
      : po.items;
    const hasRemaining = scoped.some((i) => i.orderedKg - (i.receivedKg ?? 0) > 0.01);
    return scoped.map((item, idx) => {
      const already = item.receivedKg ?? 0;
      const rem = Math.max(0, Number((item.orderedKg - already).toFixed(2)));
      const remPcs = Math.max(0, (item.orderedPieces ?? 0) - (item.receivedPieces ?? 0));
      const defaultKg = rem > 0 ? rem : !hasRemaining && idx === 0 ? 1 : 0;
      return {
        poItemId: item.id ?? '',
        productId: item.productId,
        supplierId: item.supplierId ?? po.supplierId,
        orderedKg: item.orderedKg,
        orderedPieces: item.orderedPieces ?? 0,
        alreadyReceivedKg: already,
        unitCostPerKg: item.unitCostPerKg,
        receivedKg: defaultKg,
        acceptedKg: defaultKg,
        rejectedKg: 0,
        acceptedPieces: remPcs,
      };
    });
  };

  const openNewPoModal = (fromReq?: StockRequisition) => {
    const chosenReq =
      fromReq ?? getRequisitionsApprovedForLpo(stockRequisitions)[0] ?? null;
    const chosenIds = chosenReq ? [chosenReq.id] : [];
    setPoError(null);
    setEditingPoId(null);
    setSourceReq(chosenReq);
    setSelectedReqId(chosenReq?.id ?? '');
    setSelectedReqIds(chosenIds);
    setSupplierId(activeSuppliers[0]?.id ?? '');
    setDestinationBranchId(chosenReq?.targetBranchId ?? defaultStoreBranchId);
    setExpectedDate(getNairobiDateKey());
    if (chosenReq && chosenReq.items.length > 0) {
      setPoLines(buildPoLinesFromReqs([chosenReq]));
      setPoNotes(`Fulfilling Store Requisition ${chosenReq.reqNumber}: ${chosenReq.title}`);
    } else if (defaultRawProd) {
      setPoLines([
        {
          productId: defaultRawProd.id,
          orderedKg: 400,
          unitCostPerKg: defaultRawProd.standardCostPerKg,
        },
      ]);
      setPoNotes('');
    }
    setPoModalOpen(true);
  };

  const openEditPoModal = (po: PurchaseOrder) => {
    const linkedIds =
      po.requisitionIds && po.requisitionIds.length > 0
        ? po.requisitionIds
        : po.requisitionId
          ? [po.requisitionId]
          : [];
    setPoError(null);
    setEditingPoId(po.id);
    setSourceReq(null);
    setSelectedReqId(linkedIds[0] ?? '');
    setSelectedReqIds(linkedIds);
    setSupplierId(po.supplierId);
    setDestinationBranchId(po.destinationBranchId);
    setExpectedDate(po.expectedDate);
    setPoLines(
      po.items.map((item) => ({
        productId: item.productId,
        supplierId: item.supplierId ?? po.supplierId,
        orderedKg: item.orderedKg,
        orderedPieces: item.orderedPieces ?? 0,
        unitCostPerKg: item.unitCostPerKg,
      }))
    );
    setPoNotes(po.notes ?? '');
    setPoModalOpen(true);
  };

  const submitPoForm = async (saveAsDraft: boolean) => {
    if (poBusy) return;
    setPoError(null);
    const cleanedLines = activePoLines.filter((l) => l.productId && l.orderedKg > 0 && l.unitCostPerKg > 0);
    if (!effectiveSupplierId) {
      setPoError('No active supplier available. Add a supplier or ask the Director / Manager to reactivate one first.');
      return;
    }
    if (cleanedLines.length === 0) {
      setPoError('Add at least one meat cut line with positive weight (kg) and cost per kg.');
      return;
    }
    const combinedReqIds =
      selectedReqIds.length > 0
        ? Array.from(new Set(selectedReqIds))
        : sourceReq?.id || selectedReqId
          ? [sourceReq?.id || selectedReqId]
          : [];
    const targetReqId = combinedReqIds[0] || '';
    if (!editingPoId && combinedReqIds.length === 0) {
      setPoError('Select an approved Store Request first. Every LPO must link to a Store Request approved in Step 2.');
      return;
    }
    setPoBusy(true);
    try {
      const res = editingPoId
        ? await submitPurchaseOrder({
          poId: editingPoId,
          supplierId: effectiveSupplierId,
          destinationBranchId: effectiveDestBranchId,
          expectedDate,
          notes: poNotes,
          items: cleanedLines.map((l) => ({
            productId: l.productId,
            supplierId: (l as { supplierId?: string }).supplierId || effectiveSupplierId,
            orderedKg: l.orderedKg,
            orderedPieces: (l as { orderedPieces?: number }).orderedPieces ?? 0,
            unitCostPerKg: l.unitCostPerKg,
          })),
        })
        : await createPurchaseOrder({
          supplierId: effectiveSupplierId,
          destinationBranchId: effectiveDestBranchId,
          expectedDate,
          requisitionId: targetReqId,
          requisitionIds: combinedReqIds,
          saveAsDraft,
          notes: poNotes,
          items: cleanedLines.map((l) => ({
            productId: l.productId,
            supplierId: (l as { supplierId?: string }).supplierId || effectiveSupplierId,
            orderedKg: l.orderedKg,
            orderedPieces: (l as { orderedPieces?: number }).orderedPieces ?? 0,
            unitCostPerKg: l.unitCostPerKg,
          })),
        });
      if (!res.ok) {
        setPoError(res.message);
        return;
      }
      setPoModalOpen(false);
      setEditingPoId(null);
      setSourceReq(null);
      setSelectedReqId('');
      setSelectedReqIds([]);
      setPoNotes('');
    } finally {
      setPoBusy(false);
    }
  };

  const handleInvoiceFileSelect = (file: File | undefined) => {
    if (!file) {
      setInvFileMeta(null);
      return;
    }
    const allowedTypes = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];
    if (!allowedTypes.includes(file.type)) {
      setInvError('Allowed invoice file formats: PDF, PNG, JPEG, or WebP.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setInvError('Invoice attachment cannot exceed 5 MB.');
      return;
    }
    setInvError(null);
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      setInvFileMeta({
        fileName: file.name,
        mimeType: file.type,
        fileSizeBytes: file.size,
        fileDataBase64: base64,
      });
    };
    reader.readAsDataURL(file);
  };

  const handleSupplierSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (supBusy) return;
    setSupError(null);
    if (
      supName.trim().length < 2 ||
      supRegion.trim().length < 2 ||
      supSpecialty.trim().length < 2 ||
      supPhone.trim().length < 8
    ) {
      setSupError('Supplier name, region, specialty, and valid phone (8+ chars) are required.');
      return;
    }
    setSupBusy(true);
    try {
      const res = await addSupplier({
        name: supName,
        region: supRegion,
        specialty: supSpecialty,
        phone: supPhone,
        kraPin: supKraPin || undefined,
      });
      if (!res.ok) {
        setSupError(res.message);
        return;
      }
      setSupplierModalOpen(false);
      setSupName('');
      setSupKraPin('');
      setSupPhone('+254 7');
    } finally {
      setSupBusy(false);
    }
  };

  const handleGrnSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!grnPo || grnBusy) return;
    setGrnError(null);
    const activeLines = grnLineRows.filter((l) => l.receivedKg > 0 || l.acceptedKg > 0 || l.rejectedKg > 0);
    if (activeLines.length === 0) {
      setGrnError('Enter received weight (> 0 kg) for at least one LPO product line.');
      return;
    }
    for (const ln of activeLines) {
      const pname = getProduct(ln.productId)?.name ?? ln.productId;
      if (ln.receivedKg <= 0 || ln.acceptedKg <= 0) {
        setGrnError(`${pname}: Total received and accepted weights must both be greater than 0 kg (or set row to 0).`);
        return;
      }
      if (Math.abs(ln.acceptedKg + ln.rejectedKg - ln.receivedKg) > 0.02) {
        setGrnError(`${pname}: Accepted kg + Rejected kg must equal Total Received Weight (kg).`);
        return;
      }
    }
    if (!grnDeliveryNoteNumber.trim()) {
      setGrnError('Enter the supplier Delivery Note number.');
      return;
    }
    const totalReceivedKg = Number(activeLines.reduce((s, l) => s + l.receivedKg, 0).toFixed(3));
    const totalAcceptedKg = Number(activeLines.reduce((s, l) => s + l.acceptedKg, 0).toFixed(3));
    const totalRejectedKg = Number(activeLines.reduce((s, l) => s + l.rejectedKg, 0).toFixed(3));
    setGrnBusy(true);
    try {
      const res = await recordGoodsReceived({
        poId: grnPo.id,
        supplierId: grnSupplierId || undefined,
        poItemId: activeLines[0]?.poItemId || undefined,
        items: activeLines.map((l) => ({
          poItemId: l.poItemId,
          receivedWeightKg: l.receivedKg,
          acceptedKg: l.acceptedKg,
          rejectedKg: l.rejectedKg,
          orderedPieces: l.orderedPieces,
          receivedPieces: l.acceptedPieces,
          acceptedPieces: l.acceptedPieces,
          rejectedPieces: 0,
          unitCostPerKg: l.unitCostPerKg,
        })),
        coldRoomId: effectiveColdRoomId,
        receivedWeightKg: totalReceivedKg,
        acceptedKg: totalAcceptedKg,
        rejectedKg: totalRejectedKg,
        isPartialDelivery: grnIsPartial,
        receivedDate: grnReceivedDate || getNairobiDateKey(),
        deliveryNoteNumber: grnDeliveryNoteNumber.trim(),
        condition: grnCondition,
        conditionNotes: grnConditionNotes.trim() || undefined,
        tempAtIntakeC: 1.7,
        qualityGrade,
        qualityPassed,
        expiryDate,
      });
      if (!res.ok) {
        setGrnError(res.message);
        return;
      }
      setGrnPo(null);
    } finally {
      setGrnBusy(false);
    }
  };

  // SINGLE SOURCE OF TRUTH SELECTORS (exact match with Daily Reminder & Role Dashboard)
  const sortedRequisitions = useMemo(() => {
    const rank = (r: StockRequisition) => {
      const wf = resolveRequisitionStatus(r);
      if (wf === 'PENDING_PROCUREMENT') return 0;
      if (wf === 'APPROVED_FOR_LPO') return 1;
      if (wf === 'SENT_BACK_TO_STORE') return 2;
      if (wf === 'DRAFT') return 3;
      if (wf === 'LPO_CREATED') return 4;
      if (wf === 'REJECTED') return 5;
      return 6;
    };
    return [...stockRequisitions].sort((a, b) => {
      const diff = rank(a) - rank(b);
      if (diff !== 0) return diff;
      const ta = new Date(a.submittedAt ?? a.createdAt).getTime();
      const tb = new Date(b.submittedAt ?? b.createdAt).getTime();
      return tb - ta;
    });
  }, [stockRequisitions]);

  const pendingReqList = useMemo(
    () => getRequisitionsWaitingProcurement(sortedRequisitions),
    [sortedRequisitions]
  );
  const approvedReqList = useMemo(
    () => getRequisitionsApprovedForLpo(sortedRequisitions),
    [sortedRequisitions]
  );
  const readyDraftReqList = useMemo(
    () =>
      sortedRequisitions.filter((r) => {
        const wf = resolveRequisitionStatus(r);
        return wf === 'APPROVED_FOR_LPO' || wf === 'DRAFT' || wf === 'SENT_BACK_TO_STORE';
      }),
    [sortedRequisitions]
  );
  const historyReqList = useMemo(
    () =>
      sortedRequisitions.filter((r) => {
        const wf = resolveRequisitionStatus(r);
        return wf === 'LPO_CREATED' || wf === 'FULFILLED' || wf === 'REJECTED';
      }),
    [sortedRequisitions]
  );

  const activeReqTab: 'waiting' | 'ready_draft' | 'history' | 'all' =
    reqTabOverride ?? (pendingReqList.length > 0 ? 'waiting' : readyDraftReqList.length > 0 ? 'ready_draft' : 'all');

  const visibleRequisitions = useMemo(() => {
    if (activeReqTab === 'waiting') return pendingReqList;
    if (activeReqTab === 'ready_draft') return readyDraftReqList;
    if (activeReqTab === 'history') return historyReqList;
    return sortedRequisitions;
  }, [activeReqTab, historyReqList, pendingReqList, readyDraftReqList, sortedRequisitions]);

  const sortedPurchaseOrders = useMemo(() => {
    const rank = (po: PurchaseOrder) => {
      const wf = resolveLpoStatus(po);
      // Put items requiring THIS role's immediate action at the very top!
      if (isFinance && (wf === 'PENDING_FINANCE_RELEASE' || wf === 'PENDING_FINANCE_APPROVAL')) return 0;
      if (isManager && wf === 'PENDING_MANAGER_APPROVAL') return 0;
      if (isDirector && wf === 'PENDING_DIRECTOR_APPROVAL') return 0;
      if (isProcurement && (wf === 'SENT_BACK_TO_PROCUREMENT' || wf === 'READY_TO_SEND_SUPPLIER')) return 0;
      if (wf === 'PENDING_FINANCE_RELEASE') return 1;
      if (wf === 'PENDING_FINANCE_APPROVAL') return 2;
      if (wf === 'PENDING_MANAGER_APPROVAL') return 3;
      if (wf === 'PENDING_DIRECTOR_APPROVAL') return 4;
      if (wf === 'SENT_BACK_TO_PROCUREMENT') return 5;
      if (wf === 'READY_TO_SEND_SUPPLIER') return 6;
      if (wf === 'SENT_TO_SUPPLIER' || wf === 'PARTIALLY_RECEIVED') return 7;
      if (wf === 'GOODS_RECEIVED') return 8;
      if (wf === 'DRAFT') return 9;
      if (wf === 'REJECTED') return 10;
      return 11;
    };
    return [...purchaseOrders].sort((a, b) => {
      const diff = rank(a) - rank(b);
      if (diff !== 0) return diff;
      const ta = new Date(a.reviewedAt ?? a.submittedAt ?? a.createdAt).getTime();
      const tb = new Date(b.reviewedAt ?? b.submittedAt ?? b.createdAt).getTime();
      return tb - ta;
    });
  }, [isDirector, isFinance, isManager, isProcurement, purchaseOrders]);

  const step4FinancePoList = useMemo(
    () => getLposWaitingFinanceApproval(sortedPurchaseOrders),
    [sortedPurchaseOrders]
  );
  const step5ManagerPoList = useMemo(
    () => getLposWaitingManagerApproval(sortedPurchaseOrders),
    [sortedPurchaseOrders]
  );
  const step6DirectorPoList = useMemo(
    () => getLposWaitingDirectorApproval(sortedPurchaseOrders),
    [sortedPurchaseOrders]
  );
  const step7ReleasePoList = useMemo(
    () => getLposWaitingFinanceRelease(sortedPurchaseOrders),
    [sortedPurchaseOrders]
  );
  const readyToSendPoList = useMemo(
    () => getLposReadyToSendSupplier(sortedPurchaseOrders),
    [sortedPurchaseOrders]
  );
  const sentBackPoList = useMemo(
    () => getLposSentBackToProcurement(sortedPurchaseOrders),
    [sortedPurchaseOrders]
  );
  const draftPoList = useMemo(
    () => getLposDraft(sortedPurchaseOrders),
    [sortedPurchaseOrders]
  );
  const receivablePoList = useMemo(
    () => getLposReadyForStoreGrn(sortedPurchaseOrders),
    [sortedPurchaseOrders]
  );

  const waitingActionPoList = useMemo(
    () =>
      sortedPurchaseOrders.filter((po) => {
        const wf = resolveLpoStatus(po);
        return (
          wf === 'PENDING_FINANCE_APPROVAL' ||
          wf === 'PENDING_MANAGER_APPROVAL' ||
          wf === 'PENDING_DIRECTOR_APPROVAL' ||
          wf === 'PENDING_FINANCE_RELEASE' ||
          wf === 'SENT_BACK_TO_PROCUREMENT'
        );
      }),
    [sortedPurchaseOrders]
  );
  const activeOpenPoList = useMemo(
    () =>
      sortedPurchaseOrders.filter((po) => {
        const wf = resolveLpoStatus(po);
        return (
          wf === 'READY_TO_SEND_SUPPLIER' ||
          wf === 'SENT_TO_SUPPLIER' ||
          wf === 'PARTIALLY_RECEIVED' ||
          wf === 'GOODS_RECEIVED' ||
          wf === 'DRAFT'
        );
      }),
    [sortedPurchaseOrders]
  );
  const historyPoList = useMemo(
    () =>
      sortedPurchaseOrders.filter((po) => {
        const wf = resolveLpoStatus(po);
        return wf === 'CLOSED_PAID' || wf === 'REJECTED';
      }),
    [sortedPurchaseOrders]
  );

  const activePoTab: 'waiting' | 'active' | 'history' | 'all' =
    poTabOverride ?? (waitingActionPoList.length > 0 ? 'waiting' : activeOpenPoList.length > 0 ? 'active' : 'all');

  const visiblePurchaseOrders = useMemo(() => {
    if (activePoTab === 'waiting') return waitingActionPoList;
    if (activePoTab === 'active') return activeOpenPoList;
    if (activePoTab === 'history') return historyPoList;
    return sortedPurchaseOrders;
  }, [activeOpenPoList, activePoTab, historyPoList, sortedPurchaseOrders, waitingActionPoList]);

  const sortedInvoices = useMemo(() => {
    const rank = (inv: SupplierInvoice) => {
      const wf = resolveInvoiceStatus(inv);
      if (wf === 'PENDING_FINANCE_APPROVAL') return 0;
      if (wf === 'APPROVED_FOR_PAYMENT') return 1;
      if (wf === 'SENT_BACK_TO_PROCUREMENT') return 2;
      if (wf === 'DRAFT') return 3;
      if (wf === 'REJECTED') return 4;
      return 5;
    };
    return [...supplierInvoices].sort((a, b) => {
      const diff = rank(a) - rank(b);
      if (diff !== 0) return diff;
      const ta = new Date(a.submittedAt ?? a.createdAt).getTime();
      const tb = new Date(b.submittedAt ?? b.createdAt).getTime();
      return tb - ta;
    });
  }, [supplierInvoices]);

  const nonGrnInvoices = useMemo(() => {
    const grnPoIds = new Set(grns.map((g) => g.poId));
    return sortedInvoices.filter((inv) => !grnPoIds.has(inv.poId));
  }, [grns, sortedInvoices]);

  const pendingInvList = useMemo(
    () => getInvoicesWaitingFinanceApproval(nonGrnInvoices),
    [nonGrnInvoices]
  );
  const approvedUnpaidInvList = useMemo(
    () => getInvoicesReadyToPay(nonGrnInvoices),
    [nonGrnInvoices]
  );
  const waitingInvList = useMemo(
    () => [...pendingInvList, ...approvedUnpaidInvList],
    [approvedUnpaidInvList, pendingInvList]
  );
  const draftInvList = useMemo(
    () => [...getInvoicesSentBackToProcurement(sortedInvoices), ...getInvoicesDraft(sortedInvoices)],
    [sortedInvoices]
  );
  const historyInvList = useMemo(
    () =>
      sortedInvoices.filter((i) => {
        const wf = resolveInvoiceStatus(i);
        return wf === 'PAID' || wf === 'REJECTED';
      }),
    [sortedInvoices]
  );

  const activeInvTab: 'waiting' | 'draft' | 'history' | 'all' =
    invTabOverride ?? (waitingInvList.length > 0 ? 'waiting' : draftInvList.length > 0 ? 'draft' : 'all');

  const visibleInvoices = useMemo(() => {
    if (activeInvTab === 'waiting') return waitingInvList;
    if (activeInvTab === 'draft') return draftInvList;
    if (activeInvTab === 'history') return historyInvList;
    return sortedInvoices;
  }, [activeInvTab, draftInvList, historyInvList, sortedInvoices, waitingInvList]);

  useEffect(() => {
    if (!guidedFocus) return;
    const { section, referenceId } = guidedFocus;
    const timer = window.setTimeout(() => {
      if (section === 'store_requests') {
        const refReq = referenceId ? stockRequisitions.find((r) => r.id === referenceId) : undefined;
        if (refReq) {
          setReqTabOverride(
            refReq.status === 'pending'
              ? 'waiting'
              : refReq.status === 'approved' || refReq.status === 'draft'
                ? 'ready_draft'
                : 'all'
          );
          setHighlightedId(refReq.id);
        } else {
          setReqTabOverride('waiting');
        }
        window.setTimeout(() => {
          const el =
            (refReq ? document.getElementById(`req-card-${refReq.id}`) : null) ??
            document.getElementById('proc-requests-section');
          el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 40);
      } else if (section === 'orders_list') {
        const refPo = referenceId ? purchaseOrders.find((p) => p.id === referenceId) : undefined;
        if (refPo) {
          const inWaiting = waitingActionPoList.some((p) => p.id === refPo.id);
          const inActive = activeOpenPoList.some((p) => p.id === refPo.id);
          setPoTabOverride(inWaiting ? 'waiting' : inActive ? 'active' : 'all');
          setHighlightedId(refPo.id);
        } else if (waitingActionPoList.length > 0) {
          setPoTabOverride('waiting');
        } else {
          setPoTabOverride('all');
        }
        window.setTimeout(() => {
          const el =
            (refPo ? document.getElementById(`po-card-${refPo.id}`) : null) ??
            document.getElementById('proc-orders-section');
          el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 40);
      } else if (
        section === 'grn_flow' ||
        section === 'vouchers_pending' ||
        section === 'vouchers_pay' ||
        section === 'vouchers_history' ||
        section === 'invoices_list'
      ) {
        const refGrn = referenceId ? grns.find((g) => g.id === referenceId) : undefined;
        const refVoucher = referenceId ? paymentVouchers.find((v) => v.id === referenceId) : undefined;
        const refInv = referenceId ? supplierInvoices.find((i) => i.id === referenceId) : undefined;
        if (refVoucher) {
          setPvTabOverride(
            refVoucher.status === 'PENDING_ADMIN_APPROVAL' || refVoucher.status === 'REJECTED'
              ? 'vouchers_pending'
              : refVoucher.status === 'ADMIN_APPROVED'
                ? 'vouchers_pay'
                : 'history'
          );
          setHighlightedId(refVoucher.id);
        } else if (refGrn) {
          setPvTabOverride('grn_flow');
          setHighlightedId(refGrn.id);
        } else if (section === 'vouchers_pending') {
          setPvTabOverride('vouchers_pending');
        } else if (section === 'vouchers_pay') {
          setPvTabOverride('vouchers_pay');
        } else if (section === 'vouchers_history') {
          setPvTabOverride('history');
        } else if (section === 'grn_flow') {
          setPvTabOverride('grn_flow');
        } else if (refInv) {
          const inWaiting = waitingInvList.some((i) => i.id === refInv.id);
          setInvTabOverride(inWaiting ? 'waiting' : refInv.status === 'draft' ? 'draft' : 'all');
          setHighlightedId(refInv.id);
        } else if (waitingInvList.length > 0) {
          setInvTabOverride('waiting');
        } else {
          setInvTabOverride('all');
        }
        window.setTimeout(() => {
          const el =
            (refVoucher
              ? (document.getElementById(`voucher-card-${refVoucher.id}`) ??
                document.getElementById('proc-vouchers-section'))
              : refGrn
                ? (document.getElementById(`grn-card-${refGrn.id}`) ??
                  document.getElementById('proc-vouchers-section'))
                : section === 'grn_flow' ||
                  section === 'vouchers_pending' ||
                  section === 'vouchers_pay' ||
                  section === 'vouchers_history'
                  ? document.getElementById('proc-vouchers-section')
                  : refInv
                    ? document.getElementById(`inv-card-${refInv.id}`)
                    : document.getElementById('proc-vouchers-section')) ??
            document.getElementById('proc-invoices-section');
          el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 40);
      } else if (section === 'make_po' && canProcure) {
        const matchedReq = referenceId
          ? stockRequisitions.find((r) => r.id === referenceId)
          : getRequisitionsApprovedForLpo(stockRequisitions)[0];
        setPoError(null);
        setEditingPoId(null);
        setSourceReq(matchedReq ?? null);
        setSelectedReqId(matchedReq?.id ?? '');
        setSelectedReqIds(matchedReq ? [matchedReq.id] : []);
        const activeList = suppliers.filter((s) => s.active !== false);
        setSupplierId(activeList[0]?.id ?? '');
        setDestinationBranchId(matchedReq?.targetBranchId ?? branches[0]?.id ?? '');
        setExpectedDate(getNairobiDateKey());
        if (matchedReq && matchedReq.items.length > 0) {
          setPoLines(
            matchedReq.items.map((item) => {
              const prod = getProduct(item.productId);
              return {
                productId: item.productId,
                supplierId: activeList[0]?.id ?? '',
                orderedKg: item.requestedKg,
                orderedPieces: item.requestedPieces ?? 0,
                unitCostPerKg: prod && prod.standardCostPerKg > 0 ? prod.standardCostPerKg : 495,
              };
            })
          );
          setPoNotes(`Fulfilling Store Request ${matchedReq.reqNumber}: ${matchedReq.title}`);
        } else if (defaultRawProd) {
          setPoLines([
            {
              productId: defaultRawProd.id,
              orderedKg: 400,
              unitCostPerKg: defaultRawProd.standardCostPerKg,
            },
          ]);
          setPoNotes('');
        }
        setPoModalOpen(true);
      }
      clearGuidedFocus();
    }, 60);
    return () => window.clearTimeout(timer);
  }, [
    activeOpenPoList,
    branches,
    canProcure,
    clearGuidedFocus,
    defaultRawProd,
    getProduct,
    grns,
    guidedFocus,
    paymentVouchers,
    purchaseOrders,
    stockRequisitions,
    supplierInvoices,
    suppliers,
    waitingActionPoList,
    waitingInvList,
  ]);

  const buyingFlowSteps: GuidedStepItem[] = [
    {
      stepNumber: 1,
      title: 'Store Request → Procurement',
      description: 'Store requests stock; Procurement approves, sends back, or rejects (Steps 1–2).',
      status: pendingReqList.length > 0 ? 'current' : 'done',
      statusNote:
        pendingReqList.length > 0
          ? `${pendingReqList.length} waiting (${formatWaitDuration(pendingReqList[0].submittedAt ?? pendingReqList[0].createdAt)})`
          : 'All Store requests reviewed',
      actionLabel: pendingReqList.length > 0 ? 'Review Store requests' : undefined,
      onAction:
        pendingReqList.length > 0
          ? () => {
            setReqTabOverride('waiting');
            window.setTimeout(() => {
              document
                .getElementById('proc-requests-section')
                ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }, 30);
          }
          : undefined,
    },
    {
      stepNumber: 2,
      title: 'Procurement Makes LPO (Step 3)',
      description: 'Turn an approved Store request into an LPO and send it to Finance.',
      status:
        approvedReqList.length > 0 || sentBackPoList.length > 0 || draftPoList.length > 0
          ? 'current'
          : purchaseOrders.length > 0
            ? 'done'
            : 'next',
      statusNote:
        sentBackPoList.length > 0
          ? `${sentBackPoList.length} sent back to fix`
          : approvedReqList.length > 0
            ? `${approvedReqList.length} approved request ready`
            : `${purchaseOrders.length} LPO(s)`,
      actionLabel: isProcurement && approvedReqList.length > 0 ? 'Make supplier order' : undefined,
      onAction:
        isProcurement && approvedReqList.length > 0
          ? () => openNewPoModal(approvedReqList[0])
          : undefined,
    },
    {
      stepNumber: 3,
      title: 'Finance Funds Check (Step 4)',
      description: 'Finance checks available KSh cash in accounts. Blocked if cash is short.',
      status:
        step4FinancePoList.length > 0
          ? 'current'
          : step5ManagerPoList.length > 0 ||
            step6DirectorPoList.length > 0 ||
            step7ReleasePoList.length > 0 ||
            activeOpenPoList.length > 0
            ? 'done'
            : 'locked',
      statusNote:
        step4FinancePoList.length > 0
          ? `${step4FinancePoList.length} waiting on Finance (${formatWaitDuration(step4FinancePoList[0].submittedAt ?? step4FinancePoList[0].createdAt)})`
          : 'Funds checked',
      lockReason: 'Locked: Submit an LPO from an approved Store request first.',
      actionLabel: step4FinancePoList.length > 0 && isFinance ? 'Check funds & approve' : undefined,
      onAction:
        step4FinancePoList.length > 0 && isFinance
          ? () => {
            setPoTabOverride('waiting');
            window.setTimeout(() => {
              document
                .getElementById('proc-orders-section')
                ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }, 30);
          }
          : undefined,
    },
    {
      stepNumber: 4,
      title: 'Manager & Director Approve (Steps 5–6)',
      description: 'Manager signs Step 5 first, then Director signs Step 6. No skipping.',
      status:
        step5ManagerPoList.length > 0 || step6DirectorPoList.length > 0
          ? 'current'
          : step7ReleasePoList.length > 0 || readyToSendPoList.length > 0 || receivablePoList.length > 0
            ? 'done'
            : 'locked',
      statusNote:
        step5ManagerPoList.length > 0 && step6DirectorPoList.length > 0
          ? `${step5ManagerPoList.length} Manager · ${step6DirectorPoList.length} Director`
          : step5ManagerPoList.length > 0
            ? `${step5ManagerPoList.length} waiting on Manager`
            : step6DirectorPoList.length > 0
              ? `${step6DirectorPoList.length} waiting on Director`
              : 'Manager & Director signed',
      lockReason: 'Locked: Finance must confirm funds in Step 4 first.',
      actionLabel:
        (isManager && step5ManagerPoList.length > 0) || (isDirector && step6DirectorPoList.length > 0)
          ? isManager
            ? 'Manager review'
            : 'Director sign-off'
          : undefined,
      onAction:
        (isManager && step5ManagerPoList.length > 0) || (isDirector && step6DirectorPoList.length > 0)
          ? () => {
            setPoTabOverride('waiting');
            window.setTimeout(() => {
              document
                .getElementById('proc-orders-section')
                ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }, 30);
          }
          : undefined,
    },
    {
      stepNumber: 5,
      title: 'Finance Releases → Send LPO',
      description: 'Finance releases LPO; Procurement sends to supplier ("Awaiting delivery").',
      status:
        (isFinance && step7ReleasePoList.length > 0) || (isProcurement && readyToSendPoList.length > 0)
          ? 'current'
          : step7ReleasePoList.length > 0 || readyToSendPoList.length > 0
            ? 'next'
            : purchaseOrders.some((p) => Boolean(p.sentToSupplierAt))
              ? 'done'
              : 'locked',
      statusNote:
        step7ReleasePoList.length > 0
          ? `Waiting on Finance Release (${step7ReleasePoList.length})`
          : readyToSendPoList.length > 0
            ? `Waiting on Procurement to send (${readyToSendPoList.length})`
            : purchaseOrders.some((p) => resolveLpoStatus(p) === 'SENT_TO_SUPPLIER')
              ? 'Sent — Awaiting delivery'
              : undefined,
      lockReason: 'Locked: Director approval and Finance release must complete first.',
      actionLabel:
        isFinance && step7ReleasePoList.length > 0
          ? 'Release to Procurement'
          : isProcurement && readyToSendPoList.length > 0
            ? 'Send to supplier'
            : undefined,
      onAction:
        isFinance && step7ReleasePoList.length > 0
          ? () => {
            setPoTabOverride('waiting');
            window.setTimeout(() => {
              document
                .getElementById('proc-orders-section')
                ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }, 30);
          }
          : isProcurement && readyToSendPoList.length > 0
            ? () => {
              setSendError(null);
              setSendChannel('WhatsApp');
              setSendPoTarget(readyToSendPoList[0]);
            }
            : undefined,
    },
    (() => {
      const storeReadyGrns = getGrnsReadyToSend(grns);
      const procCheckGrns = getGrnsWaitingProcurement(grns);
      const finVoucherGrns = getGrnsApprovedForVoucher(grns, paymentVouchers);
      const adminPendingVouchers = getVouchersPendingAdmin(paymentVouchers);
      const finPayVouchers = getVouchersReadyToPay(paymentVouchers);
      const awaitingDeliveryCount = purchaseOrders.filter((p) => resolveLpoStatus(p) === 'SENT_TO_SUPPLIER').length;

      const myTurnNow =
        (isStore && (awaitingDeliveryCount > 0 || storeReadyGrns.length > 0)) ||
        (isProcurement && procCheckGrns.length > 0) ||
        (isFinance && (finVoucherGrns.length > 0 || finPayVouchers.length > 0)) ||
        (isDirector && adminPendingVouchers.length > 0);

      const anyInFlight =
        awaitingDeliveryCount > 0 ||
        storeReadyGrns.length > 0 ||
        procCheckGrns.length > 0 ||
        finVoucherGrns.length > 0 ||
        adminPendingVouchers.length > 0 ||
        finPayVouchers.length > 0;

      const anyPaid =
        paymentVouchers.some((v) => v.status === 'PAID') ||
        purchaseOrders.some((p) => resolveLpoStatus(p) === 'CLOSED_PAID') ||
        supplierPayments.length > 0;

      const waitingWho = finPayVouchers.length > 0
        ? `Waiting on Finance to print & pay (${finPayVouchers.length})`
        : adminPendingVouchers.length > 0
          ? `Waiting on Admin to approve voucher (${adminPendingVouchers.length})`
          : finVoucherGrns.length > 0
            ? `Waiting on Finance to create voucher (${finVoucherGrns.length})`
            : procCheckGrns.length > 0
              ? `Waiting on Procurement 3-way check (${procCheckGrns.length})`
              : storeReadyGrns.length > 0
                ? `Waiting on Store to send GRN (${storeReadyGrns.length})`
                : awaitingDeliveryCount > 0
                  ? `Awaiting delivery at Store (${awaitingDeliveryCount})`
                  : anyPaid
                    ? `${paymentVouchers.filter((v) => v.status === 'PAID').length + supplierPayments.length} settled & Paid`
                    : undefined;

      return {
        stepNumber: 6,
        title: 'GRN → 3-Way Check → Voucher → Paid',
        description: 'Store logs GRN → Procurement checks → Finance prepares voucher → Admin approves → Print & Paid.',
        status: myTurnNow
          ? 'current'
          : anyInFlight
            ? 'next'
            : anyPaid
              ? 'done'
              : 'locked',
        statusNote: waitingWho,
        lockReason: 'Locked: Send LPO to supplier first before receiving goods or preparing payment.',
        actionLabel: myTurnNow ? 'Open GRN & Vouchers' : undefined,
        onAction: anyInFlight
          ? () => {
            setPvTabOverride(
              isDirector && adminPendingVouchers.length > 0
                ? 'vouchers_pending'
                : isFinance && finPayVouchers.length > 0 && finVoucherGrns.length === 0
                  ? 'vouchers_pay'
                  : 'grn_flow'
            );
            window.setTimeout(() => {
              document
                .getElementById('proc-vouchers-section')
                ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }, 30);
          }
          : undefined,
      };
    })(),
  ];

  const readyToSendGrns = getGrnsReadyToSend(grns);
  const waitingProcGrns = getGrnsWaitingProcurement(grns);
  const approvedForVoucherGrns = getGrnsApprovedForVoucher(grns, paymentVouchers);
  const pendingAdminVouchers = getVouchersPendingAdmin(paymentVouchers);
  const readyToPayVouchers = getVouchersReadyToPay(paymentVouchers);
  const rejectedVouchers = getVouchersRejected(paymentVouchers);
  const paidVouchers = paymentVouchers.filter((v) => v.status === 'PAID');

  const prioritizedGrns = [...grns].sort((a, b) => {
    const rankGrn = (g: GoodsReceivedNote) => {
      const st = resolveGrnStatus(g);
      const rem = getGrnRemainingVoucherableKes(g, paymentVouchers);
      const hasOpenVoucher = paymentVouchers.some(
        (v) =>
          v.grnId === g.id &&
          (v.status === 'PENDING_ADMIN_APPROVAL' || v.status === 'ADMIN_APPROVED')
      );
      if (st === 'SENT_TO_PROCUREMENT') return 0;
      if (st === 'PROCUREMENT_APPROVED' && rem > 0.01 && !hasOpenVoucher) return 1;
      if (st === 'RETURNED_TO_STORE') return 2;
      if (st === 'RECORDED') return 3;
      if (hasOpenVoucher) return 4;
      return 5;
    };
    const diff = rankGrn(a) - rankGrn(b);
    if (diff !== 0) return diff;
    return new Date(b.receivedAt).getTime() - new Date(a.receivedAt).getTime();
  });

  const activePvTab: 'grn_flow' | 'vouchers_pending' | 'vouchers_pay' | 'history' =
    pvTabOverride ??
    (isProcurement && waitingProcGrns.length > 0
      ? 'grn_flow'
      : isDirector && pendingAdminVouchers.length > 0
        ? 'vouchers_pending'
        : isFinance && readyToPayVouchers.length > 0 && approvedForVoucherGrns.length === 0
          ? 'vouchers_pay'
          : 'grn_flow');

  const hasActivePostDeliveryForRole =
    (isProcurement && waitingProcGrns.length > 0) ||
    (isFinance && (approvedForVoucherGrns.length > 0 || readyToPayVouchers.length > 0)) ||
    (isDirector && pendingAdminVouchers.length > 0);

  const jumpToPostDelivery = (
    tab: 'grn_flow' | 'vouchers_pending' | 'vouchers_pay' | 'history',
    highlightItemId?: string
  ) => {
    setPvTabOverride(tab);
    if (highlightItemId) setHighlightedId(highlightItemId);
    window.setTimeout(() => {
      const targetEl = highlightItemId
        ? ((tab === 'grn_flow'
          ? document.getElementById(`grn-card-${highlightItemId}`)
          : document.getElementById(`voucher-card-${highlightItemId}`)) ??
          document.getElementById('proc-vouchers-section'))
        : document.getElementById('proc-vouchers-section');
      targetEl?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 40);
  };

  const renderPostDeliverySection = () => (
    <section
      id="proc-vouchers-section"
      className="vb-card rounded-2xl p-5 space-y-4 border"
      style={{
        borderColor: hasActivePostDeliveryForRole ? 'var(--vb-accent)' : undefined,
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill label="POST-DELIVERY GRN & PAYMENT FLOW" tone="info" />
            {waitingProcGrns.length > 0 && isProcurement && (
              <StatusPill label={`${waitingProcGrns.length} GRN waiting Procurement`} tone="warning" />
            )}
          </div>
          <h3 className="font-display text-lg font-extrabold mt-1">
            Goods Received Notes (GRN) → Procurement Review → Payment Vouchers → Paid
          </h3>
          <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
            LPO stays linked for reference only (stock increases once at Store receiving). Store prints &amp; sends GRN → Procurement reviews LPO vs GRN vs Invoice → Finance prepares Payment Voucher for accepted goods → Admin approves → Finance prints, stamps &amp; records payment.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <StatusPill label={`1. Store GRN: ${readyToSendGrns.length}`} tone={readyToSendGrns.length > 0 ? 'warning' : 'neutral'} />
          <StatusPill label={`2. Proc Review: ${waitingProcGrns.length}`} tone={waitingProcGrns.length > 0 ? 'warning' : 'neutral'} />
          <StatusPill label={`3. Finance Voucher: ${approvedForVoucherGrns.length}`} tone={approvedForVoucherGrns.length > 0 ? 'info' : 'neutral'} />
          <StatusPill label={`4. Admin Approval: ${pendingAdminVouchers.length}`} tone={pendingAdminVouchers.length > 0 ? 'warning' : 'neutral'} />
          <StatusPill label={`5. Print & Pay: ${readyToPayVouchers.length}`} tone={readyToPayVouchers.length > 0 ? 'success' : 'neutral'} />
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {(
          [
            {
              id: 'grn_flow',
              label: `1. Goods Received Notes — GRN (${waitingProcGrns.length + approvedForVoucherGrns.length + readyToSendGrns.length} active · ${grns.length} total)`,
            },
            {
              id: 'vouchers_pending',
              label: `2. Vouchers Waiting Admin (${pendingAdminVouchers.length + rejectedVouchers.length})`,
            },
            {
              id: 'vouchers_pay',
              label: `3. Approved Vouchers · Print, Stamp & Pay (${readyToPayVouchers.length})`,
            },
            {
              id: 'history',
              label: `4. Paid Vouchers (${paidVouchers.length})`,
            },
          ] as const
        ).map((t) => {
          const active = activePvTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setPvTabOverride(t.id)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-bold border cursor-pointer transition-colors ${active
                ? 'bg-[var(--vb-charcoal)] text-white border-transparent'
                : 'bg-[var(--vb-panel-solid)] border-[var(--vb-line-strong)]'
                }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {activePvTab === 'grn_flow' && (
        <div className="space-y-2.5">
          {prioritizedGrns.length === 0 ? (
            <p className="text-xs py-2" style={{ color: 'var(--vb-text-muted)' }}>
              No Store GRNs recorded yet. Once an LPO is Awaiting Delivery, Store records the scale intake GRN.
            </p>
          ) : (
            prioritizedGrns.slice(0, 30).map((g) => {
              const po = purchaseOrders.find((p) => p.id === g.poId);
              const poItem = po?.items.find((i) => i.id === g.poItemId) ?? po?.items[0];
              const prod = poItem ? getProduct(poItem.productId) : undefined;
              const sup = getSupplier(g.supplierId);
              const st = resolveGrnStatus(g);
              const accepted = g.acceptedKg ?? g.totalWeightKg;
              const rejected = g.rejectedKg ?? 0;
              const remKes = getGrnRemainingVoucherableKes(g, paymentVouchers);
              const gLines = g.lines && g.lines.length > 0 ? g.lines : [];
              const grnVouchers = paymentVouchers.filter((v) => v.grnId === g.id);
              const pendingVoucherOnGrn = grnVouchers.find((v) => v.status === 'PENDING_ADMIN_APPROVAL');
              const approvedVoucherOnGrn = grnVouchers.find((v) => v.status === 'ADMIN_APPROVED');
              const waitingOn =
                st === 'RECORDED' || st === 'RETURNED_TO_STORE'
                  ? 'Waiting on: Store to print & send GRN'
                  : st === 'SENT_TO_PROCUREMENT'
                    ? 'Waiting on: Procurement Review (LPO vs GRN vs Invoice)'
                    : approvedVoucherOnGrn
                      ? `Waiting on: Finance to print, stamp & pay ${approvedVoucherOnGrn.voucherNumber}`
                      : pendingVoucherOnGrn
                        ? `Waiting on: Admin to approve ${pendingVoucherOnGrn.voucherNumber}`
                        : remKes > 0.01
                          ? 'Waiting on: Finance to prepare Payment Voucher'
                          : grnVouchers.some((v) => v.status === 'PAID')
                            ? 'Voucher Paid & Closed'
                            : 'Vouchered / Settled';
              const tone =
                st === 'PROCUREMENT_APPROVED'
                  ? ('success' as const)
                  : st === 'RETURNED_TO_STORE'
                    ? ('danger' as const)
                    : ('warning' as const);
              const isHighlighted = highlightedId === g.id;
              const isActionCard =
                (isProcurement && st === 'SENT_TO_PROCUREMENT') ||
                (isFinance && st === 'PROCUREMENT_APPROVED' && remKes > 0.01);

              return (
                <div
                  key={g.id}
                  id={`grn-card-${g.id}`}
                  className="vb-card-solid p-4 rounded-xl flex flex-wrap items-start justify-between gap-3 text-xs transition-all"
                  style={{
                    borderColor: isHighlighted
                      ? 'var(--vb-accent)'
                      : isActionCard
                        ? 'var(--vb-line-gold)'
                        : undefined,
                    boxShadow: isHighlighted ? '0 0 0 3px var(--vb-accent-soft)' : undefined,
                  }}
                >
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusPill label="GRN" tone="info" />
                      <span className="font-mono font-extrabold text-sm">{g.grnNumber}</span>
                      <StatusPill label={GRN_STATUS_PLAIN_LABELS[st]} tone={tone} />
                      {g.invoiceMismatchFlag && (
                        <StatusPill label="INVOICE MISMATCH BLOCKED" tone="danger" />
                      )}
                      {g.isPartialReceive && (
                        <StatusPill label="Partial Delivery Open" tone="warning" />
                      )}
                      <StatusPill label={waitingOn} tone={isActionCard ? 'warning' : 'neutral'} />
                      <StatusPill
                        label={(g.printCount ?? 0) > 0 ? `Store Printed ${g.printCount}x` : 'Store Print: Previewed / Optional'}
                        tone="neutral"
                      />
                    </div>
                    <p className="font-bold">
                      Supplier: {sup?.name ?? 'Supplier'} · Linked LPO (Ref only):{' '}
                      <span className="font-mono">{po?.poNumber ?? g.poId}</span> · Delivery Note:{' '}
                      <span className="font-mono">{g.deliveryNoteNumber || '—'}</span>
                      {gLines.length > 1
                        ? ` · ${gLines.length} Items Combined`
                        : prod
                          ? ` · Item: ${prod.name}`
                          : ''}
                    </p>
                    {gLines.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 py-0.5">
                        {gLines.map((ln) => (
                          <span
                            key={ln.id}
                            className="px-2 py-0.5 rounded-md border text-[11px]"
                            style={{ borderColor: 'var(--vb-line)', backgroundColor: 'var(--vb-bg-elevated)' }}
                          >
                            {ln.productName ?? getProduct(ln.productId)?.name ?? ln.productId}: <strong>{formatKg(ln.acceptedKg)}</strong> ({formatKes(ln.lineValueKes)})
                          </span>
                        ))}
                      </div>
                    )}
                    <p style={{ color: 'var(--vb-text-muted)' }}>
                      Ordered <strong>{formatKg(g.orderedKgSnapshot ?? poItem?.orderedKg ?? g.totalWeightKg)}</strong> · Received{' '}
                      <strong>{formatKg(g.totalWeightKg)}</strong> · Accepted{' '}
                      <strong style={{ color: 'var(--vb-success)' }}>{formatKg(accepted)}</strong> · Rejected{' '}
                      <strong style={{ color: 'var(--vb-danger)' }}>{formatKg(rejected)}</strong> · Accepted Value{' '}
                      <strong style={{ color: 'var(--vb-gold)' }}>{formatKes(g.totalValueKes)}</strong> · Remaining to Voucher{' '}
                      <strong>{formatKes(remKes)}</strong>
                    </p>
                    <p style={{ color: 'var(--vb-text-muted)' }}>
                      Supplier Invoice:{' '}
                      {g.linkedSupplierInvoiceRef ? (
                        <>
                          <strong className="font-mono">{g.linkedSupplierInvoiceRef}</strong>
                          {g.linkedSupplierInvoiceDate ? ` (${g.linkedSupplierInvoiceDate})` : ''}
                          {g.linkedInvoiceAmountKes ? ` · ${formatKes(g.linkedInvoiceAmountKes)}` : ''}
                        </>
                      ) : (
                        <span>Pending — enter Invoice Number during Procurement review</span>
                      )}
                    </p>
                    {st === 'RETURNED_TO_STORE' && g.procurementReturnReason && (
                      <p className="font-semibold" style={{ color: 'var(--vb-danger)' }}>
                        Returned to Store: {g.procurementReturnReason}
                      </p>
                    )}
                    {grnVouchers.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        {grnVouchers.map((v) => (
                          <button
                            key={v.id}
                            type="button"
                            onClick={() =>
                              jumpToPostDelivery(
                                v.status === 'PENDING_ADMIN_APPROVAL' || v.status === 'REJECTED'
                                  ? 'vouchers_pending'
                                  : v.status === 'ADMIN_APPROVED'
                                    ? 'vouchers_pay'
                                    : 'history',
                                v.id
                              )
                            }
                            className="px-2.5 py-0.5 rounded-full text-[11px] font-bold border cursor-pointer"
                            style={{ borderColor: 'var(--vb-line-strong)', backgroundColor: 'var(--vb-bg-elevated)' }}
                          >
                            {v.voucherNumber} · {VOUCHER_STATUS_PLAIN_LABELS[v.status]}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => openDocument({ kind: 'grn', grnId: g.id })}
                      className="px-3 py-1.5 rounded-lg font-bold border inline-flex items-center gap-1 cursor-pointer"
                      style={{ borderColor: 'var(--vb-line-gold)', color: 'var(--vb-gold)' }}
                    >
                      <Printer className="w-3.5 h-3.5" /> Print GRN
                    </button>

                    <button
                      type="button"
                      onClick={() => openDocument({ kind: 'supplier_invoice_doc', grnId: g.id })}
                      className="px-3 py-1.5 rounded-lg font-bold border inline-flex items-center gap-1 cursor-pointer"
                      style={{ borderColor: 'var(--vb-line-strong)' }}
                    >
                      View Invoice
                    </button>

                    {g.invoiceMismatchFlag && (isProcurement || isFinance || isDirector) && (
                      <button
                        type="button"
                        onClick={() => {
                          setResErr(null);
                          setResInvRef(g.linkedSupplierInvoiceRef || '');
                          setResInvDate(g.linkedSupplierInvoiceDate || getNairobiDateKey());
                          setResInvAmt(g.totalValueKes);
                          setResNote('');
                          setResolveMismatchGrn(g);
                        }}
                        className="px-3 py-1.5 rounded-lg font-bold border cursor-pointer"
                        style={{
                          borderColor: 'var(--vb-danger)',
                          backgroundColor: 'var(--vb-danger-soft)',
                          color: 'var(--vb-danger)',
                        }}
                      >
                        Resolve Mismatch
                      </button>
                    )}

                    {isStore && (st === 'RECORDED' || st === 'RETURNED_TO_STORE') && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setEditGrnError(null);
                            setEditGrnDate(g.receivedDate || getNairobiDateKey());
                            setEditGrnDn(g.deliveryNoteNumber || '');
                            setEditGrnCond(g.condition || 'Fresh / Good');
                            setEditGrnNotes(g.conditionNotes || '');
                            setEditGrnTarget(g);
                          }}
                          className="px-3 py-1.5 rounded-lg font-bold border cursor-pointer"
                          style={{ borderColor: 'var(--vb-line-strong)' }}
                        >
                          Fix Details
                        </button>
                        <button
                          type="button"
                          disabled={pvActionBusyId === g.id}
                          onClick={async () => {
                            setPvActionBusyId(g.id);
                            try {
                              await sendGrnToProcurement(g.id);
                            } finally {
                              setPvActionBusyId(null);
                            }
                          }}
                          className="px-3.5 py-1.5 vb-btn-primary inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
                        >
                          <Send className="w-3.5 h-3.5" /> Send to Procurement
                        </button>
                      </>
                    )}

                    {isProcurement && st === 'SENT_TO_PROCUREMENT' && (
                      <button
                        type="button"
                        onClick={() => {
                          setCheckError(null);
                          setCheckDecision('APPROVED');
                          setCheckReason('');
                          setCheckComment('');
                          setCheckInvRef(g.linkedSupplierInvoiceRef || '');
                          setCheckInvDate(g.linkedSupplierInvoiceDate || getNairobiDateKey());
                          setCheckInvAmt(g.totalValueKes);
                          setCheckGrnTarget(g);
                        }}
                        className="px-3.5 py-1.5 vb-btn-primary inline-flex items-center gap-1 cursor-pointer"
                      >
                        <ClipboardCheck className="w-3.5 h-3.5" /> Review GRN &amp; Send to Finance
                      </button>
                    )}

                    {isFinance && st === 'PROCUREMENT_APPROVED' && !g.invoiceMismatchFlag && remKes > 0.01 && (
                      <button
                        type="button"
                        onClick={() => {
                          setVoucherError(null);
                          setVoucherAmountKes(remKes);
                          setVoucherMethod('BANK');
                          setVoucherDate(getNairobiDateKey());
                          setVoucherNotes(`Accepted ${formatKg(accepted)} under ${g.grnNumber}`);
                          setCreateVoucherGrn(g);
                        }}
                        className="px-3.5 py-1.5 vb-btn-primary inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" /> Create Payment Voucher
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
          {readyToSendGrns.length > 0 && isStore && (
            <p className="text-[11px]" style={{ color: 'var(--vb-warning)' }}>
              Tip: Print each recorded GRN and send it to Procurement so they can review LPO + GRN + Supplier Invoice before Finance creates the Payment Voucher.
            </p>
          )}
        </div>
      )}

      {(activePvTab === 'vouchers_pending' || activePvTab === 'vouchers_pay' || activePvTab === 'history') && (
        <div className="space-y-2.5">
          {(() => {
            const rows =
              activePvTab === 'vouchers_pending'
                ? [...pendingAdminVouchers, ...rejectedVouchers]
                : activePvTab === 'vouchers_pay'
                  ? readyToPayVouchers
                  : paidVouchers;

            if (rows.length === 0) {
              return (
                <p className="text-xs py-2" style={{ color: 'var(--vb-text-muted)' }}>
                  No Payment Vouchers in this queue yet.
                </p>
              );
            }

            return rows.map((v) => {
              const po = purchaseOrders.find((p) => p.id === v.poId);
              const grn = grns.find((g) => g.id === v.grnId);
              const sup = getSupplier(v.supplierId);
              const tone =
                v.status === 'PAID'
                  ? ('success' as const)
                  : v.status === 'ADMIN_APPROVED'
                    ? ('info' as const)
                    : v.status === 'REJECTED'
                      ? ('danger' as const)
                      : ('warning' as const);
              const remOnGrn = grn ? getGrnRemainingVoucherableKes(grn, paymentVouchers) : 0;
              const isHighlighted = highlightedId === v.id;

              return (
                <div
                  key={v.id}
                  id={`voucher-card-${v.id}`}
                  className="vb-card-solid p-4 rounded-xl flex flex-wrap items-start justify-between gap-3 text-xs transition-all"
                  style={{
                    borderColor: isHighlighted ? 'var(--vb-accent)' : undefined,
                    boxShadow: isHighlighted ? '0 0 0 3px var(--vb-accent-soft)' : undefined,
                  }}
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusPill label="PAYMENT VOUCHER" tone="gold" />
                      <span className="font-mono font-extrabold text-sm">{v.voucherNumber}</span>
                      <StatusPill label={VOUCHER_STATUS_PLAIN_LABELS[v.status]} tone={tone} />
                      {v.status === 'ADMIN_APPROVED' && (
                        <StatusPill label="Locked · Print, Stamp & Pay" tone="info" />
                      )}
                      {v.printCount > 0 && (
                        <StatusPill
                          label={v.printCount > 1 ? `Printed ${v.printCount}x (Reprints: COPY)` : 'Original Printed'}
                          tone="neutral"
                        />
                      )}
                    </div>
                    <p className="font-bold">
                      {sup?.name ?? 'Supplier'} · GRN {grn?.grnNumber ?? v.grnId} · Linked LPO (Ref): {po?.poNumber ?? v.poId} · Inv{' '}
                      <span className="font-mono">{v.supplierInvoiceRef || grn?.linkedSupplierInvoiceRef || 'Matched'}</span>
                    </p>
                    <p>
                      Amount: <strong style={{ color: 'var(--vb-gold)' }}>{formatKes(v.amountKes)}</strong> ({formatKesAmountInWords(v.amountKes)})
                    </p>
                    <p style={{ color: 'var(--vb-text-muted)' }}>
                      Method: <strong>{v.paymentMethod}</strong> · Prepared by {v.preparedByName} ({formatNairobiTime(v.preparedAt)})
                      {v.approvedByName ? ` · Approved by ${v.approvedByName}` : ''}
                    </p>
                    {v.status === 'REJECTED' && v.rejectionReason && (
                      <p className="font-semibold" style={{ color: 'var(--vb-danger)' }}>
                        Rejected by Admin ({v.rejectedByName}): {v.rejectionReason}
                      </p>
                    )}
                    {v.status === 'PAID' && (
                      <p className="font-semibold" style={{ color: 'var(--vb-success)' }}>
                        Paid {formatKes(v.paidAmountKes ?? v.amountKes)} via {v.paidMethod ?? v.paymentMethod} · Ref {v.paymentReference} · Date {v.paidAt ? v.paidAt.slice(0, 10) : ''}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {(v.status === 'ADMIN_APPROVED' || v.status === 'PAID') && (
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await printPaymentVoucher(v.id);
                          openDocument({
                            kind: 'payment_voucher',
                            voucherId: v.id,
                            isCopy: Boolean(res.isCopy),
                          });
                        }}
                        className="px-3 py-1.5 rounded-lg font-bold border inline-flex items-center gap-1 cursor-pointer"
                        style={{ borderColor: 'var(--vb-line-gold)', color: 'var(--vb-gold)' }}
                      >
                        <Printer className="w-3.5 h-3.5" />
                        {v.printCount > 0 ? 'Reprint A4 Voucher (COPY)' : 'Print A4 Voucher'}
                      </button>
                    )}

                    {v.status === 'PENDING_ADMIN_APPROVAL' && (
                      <button
                        type="button"
                        onClick={() => openDocument({ kind: 'payment_voucher', voucherId: v.id })}
                        className="px-3 py-1.5 rounded-lg font-bold border cursor-pointer"
                        style={{ borderColor: 'var(--vb-line-strong)' }}
                      >
                        Preview Voucher
                      </button>
                    )}

                    {isDirector && v.status === 'PENDING_ADMIN_APPROVAL' && (
                      <>
                        <button
                          type="button"
                          disabled={pvActionBusyId === v.id}
                          onClick={() => {
                            setRejectVoucherError(null);
                            setRejectVoucherReason('');
                            setRejectVoucherTarget(v);
                          }}
                          className="px-3 py-1.5 rounded-lg font-bold border cursor-pointer"
                          style={{ borderColor: 'var(--vb-danger)', color: 'var(--vb-danger)' }}
                        >
                          Reject with Reason
                        </button>
                        <button
                          type="button"
                          disabled={pvActionBusyId === v.id}
                          onClick={async () => {
                            setPvActionBusyId(v.id);
                            try {
                              await decidePaymentVoucher(v.id, 'APPROVED');
                            } finally {
                              setPvActionBusyId(null);
                            }
                          }}
                          className="px-3.5 py-1.5 vb-btn-primary inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
                        >
                          <Check className="w-3.5 h-3.5" /> Approve Voucher
                        </button>
                      </>
                    )}

                    {isFinance && v.status === 'ADMIN_APPROVED' && (
                      <button
                        type="button"
                        onClick={() => {
                          setPayVoucherError(null);
                          setPayVoucherAmt(v.amountKes);
                          setPayVoucherDate(getNairobiDateKey());
                          setPayVoucherMethod(
                            v.paymentMethod === 'CASH' || v.paymentMethod === 'BANK'
                              ? v.paymentMethod
                              : 'MPESA'
                          );
                          setPayVoucherRef('');
                          setPayVoucherNotes('');
                          setPayVoucherTarget(v);
                        }}
                        className="px-3.5 py-1.5 vb-btn-primary inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Wallet className="w-3.5 h-3.5" /> Record Payment (Mark Paid)
                      </button>
                    )}

                    {isFinance && v.status === 'REJECTED' && grn && remOnGrn > 0.01 && (
                      <button
                        type="button"
                        onClick={() => {
                          setVoucherError(null);
                          setVoucherAmountKes(remOnGrn);
                          setVoucherMethod('BANK');
                          setVoucherDate(getNairobiDateKey());
                          setVoucherNotes(`Corrected voucher after ${v.voucherNumber} rejection`);
                          setCreateVoucherGrn(grn);
                        }}
                        className="px-3.5 py-1.5 vb-btn-primary inline-flex items-center gap-1 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" /> Create Corrected Voucher
                      </button>
                    )}
                  </div>
                </div>
              );
            });
          })()}
        </div>
      )}
    </section>
  );

  return (
    <div className="space-y-6">
      {/* Guided Strict 8-Step Buying & Approval Flow */}
      <StepFlowBar
        heading="Strict Stock Purchasing Flow (Store → Proc → Finance → Manager → Director → Finance Release → Supplier)"
        subheading="No skipping steps: every role signs its own step in exact order. Director approval & Finance release are required before printing or sending."
        steps={buyingFlowSteps}
      />

      {/* Quick Stage Navigator so GRNs & Payment Vouchers never get lost behind Purchase Orders */}
      <div className="flex flex-wrap items-center gap-2">
        {sortedRequisitions.length > 0 && (
          <button
            type="button"
            onClick={() => document.getElementById('proc-requests-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
            className="px-3.5 py-1.5 rounded-full text-xs font-bold border inline-flex items-center gap-1.5 cursor-pointer"
            style={{ backgroundColor: 'var(--vb-panel-solid)', borderColor: 'var(--vb-line-strong)' }}
          >
            <span>Store Requests</span>
            <StatusPill label={`${pendingReqList.length} waiting`} tone={pendingReqList.length > 0 ? 'warning' : 'neutral'} />
          </button>
        )}
        <button
          type="button"
          onClick={() => document.getElementById('proc-orders-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
          className="px-3.5 py-1.5 rounded-full text-xs font-bold border inline-flex items-center gap-1.5 cursor-pointer"
          style={{ backgroundColor: 'var(--vb-panel-solid)', borderColor: 'var(--vb-line-strong)' }}
        >
          <span>Supplier Orders (LPOs)</span>
          <StatusPill label={`${waitingActionPoList.length} active`} tone={waitingActionPoList.length > 0 ? 'info' : 'neutral'} />
        </button>
        <button
          type="button"
          onClick={() => jumpToPostDelivery('grn_flow', waitingProcGrns[0]?.id ?? approvedForVoucherGrns[0]?.id)}
          className="px-3.5 py-1.5 rounded-full text-xs font-bold border inline-flex items-center gap-1.5 cursor-pointer"
          style={{
            backgroundColor: waitingProcGrns.length > 0 || approvedForVoucherGrns.length > 0 ? 'var(--vb-accent-soft)' : 'var(--vb-panel-solid)',
            borderColor: waitingProcGrns.length > 0 || approvedForVoucherGrns.length > 0 ? 'var(--vb-accent)' : 'var(--vb-line-strong)',
          }}
        >
          <span>Goods Received Notes (GRN)</span>
          <StatusPill
            label={`${waitingProcGrns.length + approvedForVoucherGrns.length} active`}
            tone={waitingProcGrns.length > 0 || approvedForVoucherGrns.length > 0 ? 'warning' : 'neutral'}
          />
        </button>
        <button
          type="button"
          onClick={() =>
            jumpToPostDelivery(
              isDirector && pendingAdminVouchers.length > 0 ? 'vouchers_pending' : 'vouchers_pay',
              pendingAdminVouchers[0]?.id ?? readyToPayVouchers[0]?.id
            )
          }
          className="px-3.5 py-1.5 rounded-full text-xs font-bold border inline-flex items-center gap-1.5 cursor-pointer"
          style={{
            backgroundColor: pendingAdminVouchers.length > 0 || readyToPayVouchers.length > 0 ? 'var(--vb-gold-soft)' : 'var(--vb-panel-solid)',
            borderColor: pendingAdminVouchers.length > 0 || readyToPayVouchers.length > 0 ? 'var(--vb-line-gold)' : 'var(--vb-line-strong)',
          }}
        >
          <span>Payment Vouchers</span>
          <StatusPill
            label={`${pendingAdminVouchers.length + readyToPayVouchers.length} active`}
            tone={pendingAdminVouchers.length > 0 || readyToPayVouchers.length > 0 ? 'warning' : 'neutral'}
          />
        </button>
      </div>

      {/* Promote Post-Delivery GRN & Payment Voucher Section to the top when current user has GRNs or Vouchers waiting */}
      {hasActivePostDeliveryForRole && renderPostDeliverySection()}
      {/* Available Cash in Accounts Strip (Procurement, Finance, CEO & Manager; hidden for Store) */}
      {cashSummary && role !== 'store' && (
        <section className="vb-card rounded-2xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-lg font-semibold">Available Cash in Accounts</h3>
              <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                New LPOs submitted to Finance &amp; Accounts must remain within uncommitted account cash headroom.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <div className="text-right">
                <span className="block text-[10px] uppercase tracking-wider font-semibold" style={{ color: 'var(--vb-text-soft)' }}>
                  Available in LPO Budget
                </span>
                <span
                  className="font-display text-2xl font-bold tabular-nums"
                  style={{
                    color:
                      cashSummary.availableForLpoKes > 0 ? 'var(--vb-success)' : 'var(--vb-danger)',
                  }}
                >
                  {formatKes(cashSummary.availableForLpoKes)}
                </span>
              </div>
              {isFinance && (
                <button
                  type="button"
                  onClick={() => {
                    const nonLpo = cashSummary.accounts.filter((a) => a.code !== 'LPO-BUDGET');
                    setLpoTopUpError(null);
                    setLpoTopUpReturnPoId(null);
                    setLpoTopUpSourceId(nonLpo[0]?.id ?? '');
                    setLpoTopUpAmount(100000);
                    setLpoTopUpReason('Replenish LPO procurement budget');
                    setLpoTopUpOpen(true);
                  }}
                  className="px-3.5 py-2 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Funds to LPO Budget
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            {cashSummary.accounts.map((acc) => (
              <div key={acc.id} className="vb-card-solid rounded-xl p-3 text-xs">
                <span className="text-[10px] font-mono uppercase" style={{ color: 'var(--vb-gold)' }}>
                  {acc.accountType} · {acc.code}
                </span>
                <p className="font-semibold truncate mt-0.5">{acc.name}</p>
                <p className="font-display text-base font-bold tabular-nums mt-1">
                  {formatKes(acc.balanceKes)}
                </p>
              </div>
            ))}
            <div className="vb-card-solid rounded-xl p-3 text-xs">
              <span className="text-[10px] uppercase font-semibold" style={{ color: 'var(--vb-text-soft)' }}>
                Total Account Cash
              </span>
              <p className="font-display text-base font-bold tabular-nums mt-1.5">
                {formatKes(cashSummary.totalCashKes)}
              </p>
            </div>
            <div className="vb-card-solid rounded-xl p-3 text-xs">
              <span className="text-[10px] uppercase font-semibold" style={{ color: 'var(--vb-text-soft)' }}>
                Committed Open LPOs
              </span>
              <p className="font-display text-base font-bold tabular-nums mt-1.5" style={{ color: 'var(--vb-warning)' }}>
                −{formatKes(cashSummary.committedPendingKes)}
              </p>
            </div>
          </div>

          {(() => {
            const topUpWaitingDirector = moneyRequests.filter(
              (r) => r.requestType === 'LPO_TOPUP' && r.status === 'PENDING_DIRECTOR_APPROVAL'
            );
            const topUpReadyToExecute = moneyRequests.filter(
              (r) => r.requestType === 'LPO_TOPUP' && r.status === 'APPROVED'
            );
            if (topUpWaitingDirector.length === 0 && topUpReadyToExecute.length === 0) return null;
            return (
              <div
                className="p-3 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2"
                style={{
                  backgroundColor:
                    topUpReadyToExecute.length > 0 ? 'var(--vb-success-soft)' : 'var(--vb-warning-soft)',
                  borderColor:
                    topUpReadyToExecute.length > 0 ? 'rgba(20, 122, 80, 0.35)' : 'var(--vb-warning)',
                }}
              >
                <div className="space-y-0.5">
                  {topUpReadyToExecute.length > 0 && (
                    <p className="font-bold" style={{ color: 'var(--vb-success)' }}>
                      {topUpReadyToExecute.length} Director-approved LPO Top-Up(s) ready to execute:{' '}
                      {topUpReadyToExecute
                        .map((r) => `${r.requestNumber} (+${formatKes(r.amountKes)})`)
                        .join(', ')}
                    </p>
                  )}
                  {topUpWaitingDirector.length > 0 && (
                    <p className="font-semibold" style={{ color: 'var(--vb-warning)' }}>
                      {topUpWaitingDirector.length} LPO Top-Up Request(s) waiting for Director approval (LPO Budget unchanged until approved &amp; executed):{' '}
                      {topUpWaitingDirector
                        .map((r) => `${r.requestNumber} (${formatKes(r.amountKes)})`)
                        .join(', ')}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {isFinance &&
                    topUpReadyToExecute.map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        disabled={execTopUpBusyId === r.id}
                        onClick={async () => {
                          setExecTopUpBusyId(r.id);
                          try {
                            await executeMoneyRequest(r.id);
                          } finally {
                            setExecTopUpBusyId(null);
                          }
                        }}
                        className="px-3 py-1.5 rounded-lg text-xs font-bold vb-btn-primary inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <Check className="w-3.5 h-3.5" />
                        {execTopUpBusyId === r.id
                          ? 'Executing...'
                          : `Execute ${r.requestNumber} (+${formatKes(r.amountKes)})`}
                      </button>
                    ))}
                  {isDirector && topUpWaitingDirector.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setActiveModule('approvals')}
                      className="px-3 py-1.5 rounded-lg text-xs font-bold vb-btn-primary inline-flex items-center gap-1 cursor-pointer"
                    >
                      Review in Pending Approvals <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })()}
        </section>
      )}

      {/* Suppliers Cards */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-semibold" style={{ color: 'var(--vb-text-muted)' }}>
            Active Suppliers: <strong style={{ color: 'var(--vb-text)' }}>{activeSuppliers.length}</strong>
            {inactiveSuppliers.length > 0 ? ` · Deactivated: ${inactiveSuppliers.length}` : ''}
            {canManageSuppliers ? ' · Director & Manager can remove or deactivate suppliers' : ''}
          </p>
          {inactiveSuppliers.length > 0 && (
            <button
              type="button"
              onClick={() => setShowInactiveSuppliers((v) => !v)}
              className="px-3 py-1 rounded-full text-xs font-semibold border cursor-pointer"
              style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-text-muted)' }}
            >
              {showInactiveSuppliers
                ? `Hide deactivated (${inactiveSuppliers.length})`
                : `Show deactivated (${inactiveSuppliers.length})`}
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {visibleSuppliers.map((sup) => {
            const isInactive = sup.active === false;
            const supDetailText = [sup.region, sup.specialty].filter(Boolean).join(' · ');
            return (
              <div
                key={sup.id}
                className="vb-card vb-card-interactive rounded-2xl p-5 space-y-3"
                style={isInactive ? { opacity: 0.72 } : undefined}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-[10px] font-mono" style={{ color: 'var(--vb-gold)' }}>
                      {sup.code}
                      {roleMeta.canViewCompanyProfit && sup.kraPin ? ` · KRA ${sup.kraPin}` : ''}
                    </span>
                    <h3 className="font-display text-lg font-semibold leading-snug mt-0.5">
                      {sup.name}
                    </h3>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {isInactive && <StatusPill label="Deactivated" tone="warning" />}
                    <span
                      className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-full border"
                      style={{
                        borderColor: 'var(--vb-line-gold)',
                        color: 'var(--vb-gold)',
                        backgroundColor: 'var(--vb-gold-soft)',
                      }}
                    >
                      <Star className="w-3 h-3 fill-current" />
                      {sup.rating}
                    </span>
                  </div>
                </div>
                {supDetailText ? (
                  <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                    {supDetailText}
                  </p>
                ) : (
                  <p className="text-xs" style={{ color: 'var(--vb-text-soft)' }}>
                    Active supplier
                  </p>
                )}
                <div
                  className="pt-3 border-t flex flex-wrap items-center justify-between gap-2 text-xs"
                  style={{ borderColor: 'var(--vb-line)' }}
                >
                  <div>
                    <span className="block text-[11px]" style={{ color: 'var(--vb-text-soft)' }}>
                      {roleMeta.canViewCompanyProfit
                        ? sup.payableBalanceKes < -0.01
                          ? 'Advance Credit'
                          : 'Payable Balance'
                        : 'Settlement Desk'}
                    </span>
                    <span
                      className="font-display text-base font-bold tabular-nums"
                      style={{
                        color:
                          roleMeta.canViewCompanyProfit && sup.payableBalanceKes < -0.01
                            ? 'var(--vb-success)'
                            : 'var(--vb-gold)',
                      }}
                    >
                      {roleMeta.canViewCompanyProfit
                        ? formatKes(Math.abs(sup.payableBalanceKes))
                        : 'Finance Dept Only'}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {!isStore && (
                      <button
                        type="button"
                        onClick={() => openSupplierStatement(sup.id)}
                        className="px-2.5 py-1 rounded-full text-[11px] font-bold border inline-flex items-center gap-1 cursor-pointer"
                        style={{
                          borderColor: 'var(--vb-line-gold)',
                          backgroundColor: 'var(--vb-gold-soft)',
                          color: 'var(--vb-gold)',
                        }}
                      >
                        <FileText className="w-3 h-3" />
                        Statement
                      </button>
                    )}
                    {canManageSuppliers && isInactive && (
                      <button
                        type="button"
                        onClick={() => {
                          setSupManageReason('');
                          setSupManageError(null);
                          setSupManageTarget({ supplier: sup, mode: 'reactivate' });
                        }}
                        className="px-2.5 py-1 rounded-full text-[11px] font-bold border inline-flex items-center gap-1 cursor-pointer"
                        style={{
                          borderColor: 'var(--vb-success)',
                          backgroundColor: 'var(--vb-success-soft)',
                          color: 'var(--vb-success)',
                        }}
                      >
                        <RotateCcw className="w-3 h-3" />
                        Reactivate
                      </button>
                    )}
                    {canManageSuppliers && !isInactive && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setSupManageReason('');
                            setSupManageError(null);
                            setSupManageTarget({ supplier: sup, mode: 'deactivate' });
                          }}
                          className="px-2.5 py-1 rounded-full text-[11px] font-semibold border inline-flex items-center gap-1 cursor-pointer"
                          style={{
                            borderColor: 'var(--vb-warning)',
                            backgroundColor: 'var(--vb-warning-soft)',
                            color: 'var(--vb-warning)',
                          }}
                        >
                          <Ban className="w-3 h-3" />
                          Deactivate
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSupManageReason('');
                            setSupManageError(null);
                            setSupManageTarget({ supplier: sup, mode: 'remove' });
                          }}
                          className="px-2.5 py-1 rounded-full text-[11px] font-semibold border inline-flex items-center gap-1 cursor-pointer"
                          style={{
                            borderColor: 'var(--vb-danger)',
                            backgroundColor: 'var(--vb-danger-soft)',
                            color: 'var(--vb-danger)',
                          }}
                        >
                          <Trash2 className="w-3 h-3" />
                          Remove
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Incoming Store Requests to Buy Queue — Single Source of Truth (NO .slice truncation) */}
      {sortedRequisitions.length > 0 && (
        <section id="proc-requests-section" className="vb-card rounded-2xl p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-lg font-extrabold">
                Step 1: Requests to Buy From Store
              </h3>
              <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                Sent directly from Store. Approve to make a supplier order, or Send back / Reject with a plain reason.
              </p>
            </div>
            <StatusPill
              label={`${pendingReqList.length} waiting`}
              tone={pendingReqList.length > 0 ? 'warning' : 'success'}
            />
          </div>

          {/* Waiting-First Filter Tabs */}
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: 'waiting', label: 'Waiting', count: pendingReqList.length },
                { id: 'ready_draft', label: 'Approved & Draft', count: readyDraftReqList.length },
                { id: 'history', label: 'Completed & History', count: historyReqList.length },
                { id: 'all', label: 'All', count: sortedRequisitions.length },
              ] as const
            ).map((t) => {
              const active = activeReqTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setReqTabOverride(t.id)}
                  className="px-3.5 py-1.5 rounded-full text-xs font-bold border inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                  style={{
                    backgroundColor: active
                      ? t.id === 'waiting' && t.count > 0
                        ? 'var(--vb-accent)'
                        : 'var(--vb-charcoal)'
                      : 'var(--vb-panel-solid)',
                    borderColor: active ? 'transparent' : 'var(--vb-line-strong)',
                    color: active ? '#ffffff' : 'var(--vb-text)',
                  }}
                >
                  <span>{t.label}</span>
                  <span
                    className="px-1.5 py-0.5 rounded-full text-[10px] font-extrabold tabular-nums"
                    style={{
                      backgroundColor: active
                        ? 'rgba(255,255,255,0.22)'
                        : t.id === 'waiting' && t.count > 0
                          ? 'var(--vb-accent-soft)'
                          : 'var(--vb-bg-elevated)',
                      color: active
                        ? '#ffffff'
                        : t.id === 'waiting' && t.count > 0
                          ? 'var(--vb-accent-strong)'
                          : 'var(--vb-text-muted)',
                    }}
                  >
                    {t.count}
                  </span>
                </button>
              );
            })}
          </div>

          {visibleRequisitions.length === 0 ? (
            <div
              className="vb-card-solid rounded-xl p-4 text-sm text-center"
              style={{ color: 'var(--vb-text-muted)' }}
            >
              {activeReqTab === 'waiting'
                ? 'No Store requests are waiting right now. Switch tabs above to see completed requests.'
                : 'No Store requests in this tab.'}
            </div>
          ) : (
            <div className="space-y-2.5">
              {visibleRequisitions.map((req) => {
                const reqWf = resolveRequisitionStatus(req);
                const isSentBack = reqWf === 'SENT_BACK_TO_STORE';
                const isPending = reqWf === 'PENDING_PROCUREMENT';
                const isApprovedForLpo = reqWf === 'APPROVED_FOR_LPO';
                const meta = isSentBack
                  ? { label: 'Sent Back to Store', tone: 'warning' as const }
                  : isPending
                    ? { label: 'Waiting Procurement', tone: 'warning' as const }
                    : isApprovedForLpo
                      ? { label: REQ_PLAIN_LABELS[reqWf], tone: 'success' as const }
                      : reqWf === 'REJECTED'
                        ? { label: 'Rejected & Closed', tone: 'danger' as const }
                        : DOC_STATUS_META[req.status];
                const isHighlighted = highlightedId === req.id;
                return (
                  <div
                    key={req.id}
                    id={`req-card-${req.id}`}
                    className="vb-card-solid rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm transition-all"
                    style={{
                      borderColor: isHighlighted
                        ? 'var(--vb-accent)'
                        : isPending
                          ? 'var(--vb-line-gold)'
                          : 'var(--vb-line)',
                      boxShadow: isHighlighted ? '0 0 0 3px var(--vb-accent-soft)' : undefined,
                    }}
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold">{req.reqNumber}</span>
                        <StatusPill label={meta.label} tone={meta.tone} />
                        {isPending && (
                          <span
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold border"
                            style={{
                              backgroundColor: 'var(--vb-bg-elevated)',
                              borderColor: 'var(--vb-line-strong)',
                              color: 'var(--vb-text-muted)',
                            }}
                          >
                            <Clock className="w-3 h-3" />
                            Waited {formatWaitDuration(req.submittedAt ?? req.createdAt)}
                          </span>
                        )}
                      </div>
                      <p className="font-bold">{req.title}</p>
                      <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                        From {req.requestedByName} ·{' '}
                        {req.items
                          .map((i) => `${getProduct(i.productId)?.name ?? i.productId} (${formatKg(i.requestedKg)})`)
                          .join(', ')}
                      </p>
                      {(reqWf === 'REJECTED' || isSentBack) && req.rejectionReason && (
                        <p className="text-xs font-semibold" style={{ color: 'var(--vb-danger)' }}>
                          Reason: {req.rejectionReason}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openDocument({ kind: 'requisition', requisitionId: req.id })}
                        className="px-3 py-1.5 text-xs font-bold vb-btn-secondary inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        Print slip
                      </button>
                      {isApprovedForLpo && isProcurement && (
                        <button
                          type="button"
                          onClick={() => openNewPoModal(req)}
                          className="px-3.5 py-2 text-xs font-bold vb-btn-primary inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Make LPO (Step 3)
                        </button>
                      )}
                      {isPending && isProcurement && (
                        <>
                          <button
                            type="button"
                            disabled={reqActionBusyId === req.id}
                            onClick={async () => {
                              setReqActionBusyId(req.id);
                              try {
                                await decideRequisition(req.id, 'APPROVED');
                              } finally {
                                setReqActionBusyId(null);
                              }
                            }}
                            className="px-3.5 py-2 rounded-full text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                            style={{
                              backgroundColor: 'var(--vb-success-soft)',
                              color: 'var(--vb-success)',
                              border: '1px solid var(--vb-success)',
                            }}
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRejectReqReason('');
                              setRejectReqError(null);
                              setRejectReq({ req, decision: 'SENT_BACK' });
                            }}
                            className="px-3.5 py-2 rounded-full text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                            style={{
                              backgroundColor: 'var(--vb-warning-soft)',
                              color: 'var(--vb-warning)',
                              border: '1px solid var(--vb-warning)',
                            }}
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            Send back
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRejectReqReason('');
                              setRejectReqError(null);
                              setRejectReq({ req, decision: 'REJECTED' });
                            }}
                            className="px-3.5 py-2 rounded-full text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                            style={{
                              backgroundColor: 'var(--vb-danger-soft)',
                              color: 'var(--vb-danger)',
                              border: '1px solid var(--vb-danger)',
                            }}
                          >
                            <X className="w-3.5 h-3.5" />
                            Reject
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Toolbar */}
      <div id="proc-orders-section" className="vb-card rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-lg font-extrabold">
            Steps 3–8: Supplier Orders (Official print: LPO)
          </h3>
          <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
            Exact order: Finance funds check (Step 4) → Manager (Step 5) → Director (Step 6) → Finance Release (Step 7) → Print &amp; Send.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={!canOnboardSupplier}
            onClick={() => {
              setSupError(null);
              setSupplierModalOpen(true);
            }}
            className="px-4 py-2.5 rounded-full text-xs font-bold border inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            style={{
              borderColor: 'var(--vb-line-gold)',
              backgroundColor: 'var(--vb-gold-soft)',
              color: 'var(--vb-gold-bright)',
            }}
          >
            <Plus className="w-3.5 h-3.5" />
            Add Supplier
          </button>

          <button
            type="button"
            disabled={!isProcurement || approvedReqList.length === 0}
            title={
              !isProcurement
                ? 'Only Procurement can create LPOs (Step 3)'
                : approvedReqList.length === 0
                  ? 'Approve a Store Request in Step 2 first before creating an LPO'
                  : 'Create LPO from an approved Store Request'
            }
            onClick={() => openNewPoModal(approvedReqList[0])}
            className="px-5 py-2.5 text-sm font-bold vb-btn-primary inline-flex items-center gap-2 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <Plus className="w-4 h-4" />
            Make supplier order
          </button>
        </div>
      </div>

      {/* Purchase Orders Overview Table (Every Order & Current Stage) + Filter Tabs */}
      <section className="space-y-3">
        {sortedPurchaseOrders.length > 0 && (
          <div className="vb-card rounded-2xl p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="font-display text-base font-extrabold">
                  All Purchase Orders — Current Stage Overview
                </h4>
                <p className="text-[11px]" style={{ color: 'var(--vb-text-muted)' }}>
                  Every supplier order at a glance: ordered vs delivered weight, paid vs balance, and active step.
                </p>
              </div>
              <StatusPill label={`${sortedPurchaseOrders.length} orders`} tone="neutral" />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b" style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text-muted)' }}>
                    <th className="py-2 pr-3 font-semibold">LPO #</th>
                    <th className="py-2 pr-3 font-semibold">Supplier</th>
                    <th className="py-2 pr-3 font-semibold text-right">Ordered / Rec</th>
                    {!isStore && <th className="py-2 pr-3 font-semibold text-right">Delivered Value</th>}
                    {!isStore && <th className="py-2 pr-3 font-semibold text-right">Paid</th>}
                    {!isStore && <th className="py-2 pr-3 font-semibold text-right">Balance</th>}
                    <th className="py-2 pr-3 font-semibold">Current Stage</th>
                    <th className="py-2 text-right font-semibold">Open</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedPurchaseOrders.map((po) => {
                    const wfRow = resolveLpoStatus(po);
                    const supRow = getSupplier(po.supplierId);
                    const ordKg = po.items.reduce((s, i) => s + i.orderedKg, 0);
                    const recKg = po.items.reduce((s, i) => s + (i.receivedKg ?? 0), 0);
                    const recVal =
                      po.receivedValueKes ??
                      grns.filter((g) => g.poId === po.id).reduce((s, g) => s + g.totalValueKes, 0);
                    const paidVal = Math.max(
                      po.paidKes ?? 0,
                      supplierPayments.filter((sp) => sp.poId === po.id).reduce((s, p) => s + p.amountKes, 0)
                    );
                    const balVal = Number((recVal - paidVal).toFixed(2));
                    const rowTone =
                      wfRow === 'REJECTED'
                        ? ('danger' as const)
                        : wfRow === 'CLOSED_PAID' || wfRow === 'GOODS_RECEIVED' || wfRow === 'READY_TO_SEND_SUPPLIER'
                          ? ('success' as const)
                          : wfRow === 'SENT_TO_SUPPLIER' || wfRow === 'PARTIALLY_RECEIVED'
                            ? ('info' as const)
                            : ('warning' as const);
                    return (
                      <tr key={`ovr-${po.id}`} className="border-b" style={{ borderColor: 'var(--vb-line)' }}>
                        <td className="py-2 pr-3 font-mono font-bold whitespace-nowrap">{po.poNumber}</td>
                        <td className="py-2 pr-3 font-medium">{supRow?.name ?? 'Supplier'}</td>
                        <td className="py-2 pr-3 text-right tabular-nums whitespace-nowrap">
                          {formatKg(ordKg)} / {formatKg(recKg)}
                        </td>
                        {!isStore && (
                          <td className="py-2 pr-3 text-right tabular-nums whitespace-nowrap">
                            {recVal > 0 ? formatKes(recVal) : <span style={{ color: 'var(--vb-text-soft)' }}>Ord {formatKes(po.totalKes)}</span>}
                          </td>
                        )}
                        {!isStore && (
                          <td className="py-2 pr-3 text-right tabular-nums font-semibold whitespace-nowrap" style={{ color: paidVal > 0 ? 'var(--vb-success)' : 'var(--vb-text-soft)' }}>
                            {formatKes(paidVal)}
                          </td>
                        )}
                        {!isStore && (
                          <td className="py-2 pr-3 text-right tabular-nums font-bold whitespace-nowrap" style={{ color: balVal < -0.01 ? 'var(--vb-success)' : balVal > 0.01 ? 'var(--vb-gold)' : 'var(--vb-text-muted)' }}>
                            {balVal < -0.01 ? `Adv ${formatKes(Math.abs(balVal))}` : formatKes(balVal)}
                          </td>
                        )}
                        <td className="py-2 pr-3">
                          <StatusPill label={LPO_PLAIN_LABELS[wfRow]} tone={rowTone} />
                        </td>
                        <td className="py-2 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              setPoTabOverride('all');
                              setHighlightedId(po.id);
                              window.setTimeout(() => {
                                document
                                  .getElementById(`po-card-${po.id}`)
                                  ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                              }, 50);
                            }}
                            className="px-2.5 py-1 rounded-full text-[11px] font-bold border cursor-pointer"
                            style={{ borderColor: 'var(--vb-line-strong)', color: 'var(--vb-accent-strong)' }}
                          >
                            View
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: 'waiting', label: 'Waiting Approval / Fix', count: waitingActionPoList.length },
              { id: 'active', label: 'Approved & Open', count: activeOpenPoList.length },
              { id: 'history', label: 'Completed & History', count: historyPoList.length },
              { id: 'all', label: 'All Orders', count: sortedPurchaseOrders.length },
            ] as const
          ).map((t) => {
            const active = activePoTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setPoTabOverride(t.id)}
                className="px-3.5 py-1.5 rounded-full text-xs font-bold border inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                style={{
                  backgroundColor: active
                    ? t.id === 'waiting' && t.count > 0
                      ? 'var(--vb-accent)'
                      : 'var(--vb-charcoal)'
                    : 'var(--vb-panel-solid)',
                  borderColor: active ? 'transparent' : 'var(--vb-line-strong)',
                  color: active ? '#ffffff' : 'var(--vb-text)',
                }}
              >
                <span>{t.label}</span>
                <span
                  className="px-1.5 py-0.5 rounded-full text-[10px] font-extrabold tabular-nums"
                  style={{
                    backgroundColor: active
                      ? 'rgba(255,255,255,0.22)'
                      : t.id === 'waiting' && t.count > 0
                        ? 'var(--vb-accent-soft)'
                        : 'var(--vb-bg-elevated)',
                    color: active
                      ? '#ffffff'
                      : t.id === 'waiting' && t.count > 0
                        ? 'var(--vb-accent-strong)'
                        : 'var(--vb-text-muted)',
                  }}
                >
                  {t.count}
                </span>
              </button>
            );
          })}
        </div>

        {visiblePurchaseOrders.length === 0 ? (
          <div
            className="vb-card rounded-2xl p-5 text-sm text-center"
            style={{ color: 'var(--vb-text-muted)' }}
          >
            No supplier orders in this tab.
          </div>
        ) : (
          visiblePurchaseOrders.map((po) => {
            const sup = getSupplier(po.supplierId);
            const branch = getBranch(po.destinationBranchId);
            const wf = resolveLpoStatus(po);
            const printableNow = isLpoPrintable(po);
            const invoiceableNow = canLpoUploadInvoice(po, grns);
            const deliveryMeta = PO_STATUS_META[po.status];
            const linkedReqIds =
              po.requisitionIds && po.requisitionIds.length > 0
                ? po.requisitionIds
                : po.requisitionId
                  ? [po.requisitionId]
                  : [];
            const linkedReqs = linkedReqIds
              .map((rid) => stockRequisitions.find((r) => r.id === rid))
              .filter((r): r is NonNullable<typeof r> => Boolean(r));
            const poInvoices = supplierInvoices.filter((inv) => inv.poId === po.id);
            const poPayments = supplierPayments.filter((sp) => sp.poId === po.id);
            const poGrns = grns.filter((g) => g.poId === po.id);
            const poVouchers = paymentVouchers.filter((v) => v.poId === po.id);
            const deliveredValKes =
              po.receivedValueKes && po.receivedValueKes > 0
                ? po.receivedValueKes
                : poGrns.reduce((s, g) => s + g.totalValueKes, 0);
            const paidKes = Math.max(
              po.paidKes ?? 0,
              poPayments.reduce((s, p) => s + p.amountKes, 0)
            );
            const targetSettlementKes =
              wf === 'CLOSED_PAID' || wf === 'GOODS_RECEIVED' || Boolean(po.shortClosedAt)
                ? deliveredValKes > 0
                  ? deliveredValKes
                  : po.totalKes
                : po.totalKes;
            const paymentStatusLabel =
              wf === 'CLOSED_PAID' || poInvoices.some((i) => resolveInvoiceStatus(i) === 'PAID')
                ? { label: `Paid (${formatKes(paidKes > 0 ? paidKes : targetSettlementKes)})`, tone: 'success' as const }
                : paidKes > 0
                  ? wf === 'SENT_TO_SUPPLIER' || wf === 'PARTIALLY_RECEIVED'
                    ? { label: `Advance Paid · ${formatKes(paidKes)}`, tone: 'warning' as const }
                    : { label: `Part Paid · ${formatKes(paidKes)} / ${formatKes(targetSettlementKes)}`, tone: 'warning' as const }
                  : poVouchers.some((v) => v.status === 'ADMIN_APPROVED')
                    ? { label: 'Voucher Approved — Print & Pay', tone: 'success' as const }
                    : poVouchers.some((v) => v.status === 'PENDING_ADMIN_APPROVAL')
                      ? { label: 'Voucher Waiting Admin', tone: 'warning' as const }
                      : poGrns.some((g) => resolveGrnStatus(g) === 'PROCUREMENT_APPROVED')
                        ? { label: 'GRN Checked — Ready for Voucher', tone: 'info' as const }
                        : poGrns.some((g) => resolveGrnStatus(g) === 'SENT_TO_PROCUREMENT')
                          ? { label: 'GRN Waiting Procurement Review', tone: 'warning' as const }
                          : poGrns.length > 0
                            ? { label: 'GRN Logged at Store', tone: 'info' as const }
                            : poInvoices.some((i) => resolveInvoiceStatus(i) === 'APPROVED_FOR_PAYMENT')
                              ? { label: 'Bill Approved — Ready to Pay', tone: 'success' as const }
                              : poInvoices.some((i) => resolveInvoiceStatus(i) === 'PENDING_FINANCE_APPROVAL')
                                ? { label: 'Bill Waiting Finance', tone: 'warning' as const }
                                : poInvoices.some((i) => resolveInvoiceStatus(i) === 'SENT_BACK_TO_PROCUREMENT')
                                  ? { label: 'Bill Sent Back', tone: 'warning' as const }
                                  : { label: 'Unpaid', tone: 'neutral' as const };

            const fundsCheck =
              cashSummary && wf === 'PENDING_FINANCE_APPROVAL'
                ? computeAvailableCashForLpo(cashSummary, purchaseOrders, supplierInvoices, po)
                : null;

            const isMyApprovalTurn =
              (wf === 'PENDING_FINANCE_APPROVAL' && isFinance) ||
              (wf === 'PENDING_MANAGER_APPROVAL' && isManager) ||
              (wf === 'PENDING_DIRECTOR_APPROVAL' && isDirector);

            const isMyReleaseTurn = wf === 'PENDING_FINANCE_RELEASE' && isFinance;

            const wfTone =
              wf === 'REJECTED'
                ? ('danger' as const)
                : wf === 'CLOSED_PAID' || wf === 'GOODS_RECEIVED' || wf === 'READY_TO_SEND_SUPPLIER'
                  ? ('success' as const)
                  : wf === 'SENT_TO_SUPPLIER' || wf === 'PARTIALLY_RECEIVED'
                    ? ('info' as const)
                    : ('warning' as const);

            return (
              <div
                key={po.id}
                id={`po-card-${po.id}`}
                className="vb-card rounded-2xl p-5 space-y-3.5 transition-all"
                style={{
                  borderColor:
                    highlightedId === po.id || isMyApprovalTurn || isMyReleaseTurn
                      ? 'var(--vb-accent)'
                      : undefined,
                  boxShadow: highlightedId === po.id ? '0 0 0 3px var(--vb-accent-soft)' : undefined,
                }}
              >
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display text-lg font-bold">{po.poNumber}</span>
                      <StatusPill label={LPO_PLAIN_LABELS[wf]} tone={wfTone} />
                      {printableNow && (
                        <StatusPill label={`Delivery: ${deliveryMeta.label}`} tone={deliveryMeta.tone} />
                      )}
                      {!isStore && (
                        <StatusPill label={`Pay: ${paymentStatusLabel.label}`} tone={paymentStatusLabel.tone} />
                      )}
                      {po.sentToSupplierAt && (
                        <StatusPill
                          label={`Sent (${po.supplierDispatchChannel ?? 'Supplier'})`}
                          tone="info"
                        />
                      )}
                    </div>
                    <p className="text-sm font-medium">
                      {Array.from(new Set(po.items.map((i) => getSupplier(i.supplierId ?? po.supplierId)?.name).filter(Boolean))).join(', ') || sup?.name} → {branch?.name}
                      {linkedReqs.length > 0
                        ? ` · From ${linkedReqs.map((r) => r.reqNumber).join(', ')}`
                        : ''}
                    </p>
                    <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                      Raised by {po.createdBy} ({formatNairobiTime(po.createdAt)}) · Expected {po.expectedDate}
                    </p>
                    {(() => {
                      const supIds = Array.from(new Set(po.items.map((i) => i.supplierId ?? po.supplierId)));
                      if (supIds.length <= 1) return null;
                      return (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {supIds.map((sid) => {
                            const sItems = po.items.filter((i) => (i.supplierId ?? po.supplierId) === sid);
                            const sVal = sItems.reduce((sum, i) => sum + i.lineTotalKes, 0);
                            const sName = getSupplier(sid)?.name ?? sid;
                            const isSent = Boolean(po.supplierDispatches?.some((d) => d.supplierId === sid));
                            return (
                              <span
                                key={sid}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px]"
                                style={{ borderColor: 'var(--vb-line-gold)', backgroundColor: 'var(--vb-bg-elevated)' }}
                              >
                                <strong>{sName}:</strong> {sItems.length} item(s)
                                {!isStore && ` (${formatKes(sVal)})`}
                                {printableNow && (
                                  <button
                                    type="button"
                                    onClick={() => openDocument({ kind: 'purchase_order', poId: po.id, supplierScopeId: sid })}
                                    className="underline font-bold cursor-pointer ml-1"
                                    style={{ color: 'var(--vb-gold)' }}
                                  >
                                    Print Section
                                  </button>
                                )}
                                {isProcurement && printableNow && !isSent && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSendError(null);
                                      setSendSupplierId(sid);
                                      setSendChannel('WhatsApp');
                                      setSendPoTarget(po);
                                    }}
                                    className="underline font-bold cursor-pointer ml-1"
                                    style={{ color: 'var(--vb-accent-strong)' }}
                                  >
                                    Send
                                  </button>
                                )}
                                {isSent && (
                                  <span className="font-bold" style={{ color: 'var(--vb-success)' }}>· Sent</span>
                                )}
                              </span>
                            );
                          })}
                        </div>
                      );
                    })()}
                  </div>

                  <div className="text-left md:text-right">
                    <p className="font-display text-2xl font-bold tabular-nums" style={{ color: 'var(--vb-gold)' }}>
                      {isStore ? `${po.items.length} line(s)` : formatKes(po.totalKes)}
                    </p>
                    <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                      {po.items
                        .map((i) => {
                          const rec = i.receivedKg ?? 0;
                          const recNote = rec > 0 ? ` · ${formatKg(rec)} received` : '';
                          return `${getProduct(i.productId)?.name} (${formatKg(i.orderedKg)}${recNote})`;
                        })
                        .join(', ')}
                    </p>
                  </div>
                </div>

                {/* OPT-1 + OPT-4: 8-Step Visual Progress Tracker + Approver Comments & Stamps Timeline */}
                <PurchasingProgressTracker po={po} linkedReq={linkedReqs[0]} poInvoices={poInvoices} />

                {/* Live Ksh Funds Check Banner at Step 4 (Finance Approval) */}
                {fundsCheck && !isStore && (() => {
                  const linkedTopUps = moneyRequests.filter(
                    (r) => r.requestType === 'LPO_TOPUP' && r.purchaseOrderId === po.id
                  );
                  const readyTopUp =
                    linkedTopUps.find((r) => r.status === 'APPROVED') ??
                    moneyRequests.find((r) => r.requestType === 'LPO_TOPUP' && r.status === 'APPROVED');
                  const pendingTopUps = linkedTopUps.filter(
                    (r) => r.status === 'PENDING_DIRECTOR_APPROVAL'
                  );
                  const rejectedTopUp = linkedTopUps.find((r) => r.status === 'REJECTED');

                  return (
                    <div
                      className="p-3 rounded-xl border text-xs space-y-2"
                      style={{
                        backgroundColor: fundsCheck.sufficient
                          ? 'var(--vb-success-soft)'
                          : 'var(--vb-danger-soft)',
                        borderColor: fundsCheck.sufficient
                          ? 'rgba(20, 122, 80, 0.35)'
                          : 'var(--vb-danger)',
                        color: fundsCheck.sufficient ? 'var(--vb-success)' : 'var(--vb-danger)',
                      }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="space-y-0.5">
                          <p className="font-extrabold">
                            {fundsCheck.sufficient
                              ? 'Step 4 Funds Check: ENOUGH MONEY IN ACCOUNTS'
                              : !fundsCheck.hasCashAccountsConfigured
                                ? 'Step 4 Funds Check BLOCKED: No Active Cash Accounts Configured'
                                : `Step 4 Funds Check BLOCKED: Short by ${formatKes(fundsCheck.shortfallKes)}`}
                          </p>
                          <p style={{ color: 'var(--vb-text)' }}>
                            Available for this LPO: <strong>{formatKes(fundsCheck.availableForThisLpoKes)}</strong>{' '}
                            (LPO Budget {formatKes(fundsCheck.totalCashKes)} − Open Committed LPOs{' '}
                            {formatKes(fundsCheck.committedOtherPosKes)}) vs. LPO Total{' '}
                            <strong>{formatKes(fundsCheck.lpoTotalKes)}</strong>
                            {!fundsCheck.sufficient
                              ? ' — Requires LPO Budget top-up (Finance Request -> Director Approve -> Finance Execute) or smaller quantities.'
                              : ''}
                          </p>
                        </div>
                        {!fundsCheck.sufficient && isFinance && cashSummary && (
                          <button
                            type="button"
                            onClick={() => {
                              const nonLpo = cashSummary.accounts.filter((a) => a.code !== 'LPO-BUDGET');
                              setLpoTopUpError(null);
                              setLpoTopUpReturnPoId(po.id);
                              setLpoTopUpSourceId(nonLpo[0]?.id ?? '');
                              setLpoTopUpAmount(Math.ceil(fundsCheck.shortfallKes));
                              setLpoTopUpReason(`Cover shortfall for ${po.poNumber}`);
                              setLpoTopUpOpen(true);
                            }}
                            className="px-3.5 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer bg-white border"
                            style={{ borderColor: 'var(--vb-danger)', color: 'var(--vb-danger)' }}
                          >
                            <Plus className="w-3.5 h-3.5" /> Add Funds ({formatKes(fundsCheck.shortfallKes)} Short)
                          </button>
                        )}
                      </div>

                      {!fundsCheck.sufficient && readyTopUp && (
                        <div
                          className="p-2.5 rounded-lg border bg-white flex flex-wrap items-center justify-between gap-2"
                          style={{ borderColor: 'rgba(20, 122, 80, 0.45)', color: 'var(--vb-text)' }}
                        >
                          <div>
                            <span className="font-bold text-[#147a50]">
                              Approved by Director — Ready to Execute: {readyTopUp.requestNumber} (+{formatKes(readyTopUp.amountKes)})
                            </span>
                            <p className="text-[11px]" style={{ color: 'var(--vb-text-muted)' }}>
                              Click Execute now to move {formatKes(readyTopUp.amountKes)} into LPO Budget and unlock Step 4 approval.
                            </p>
                          </div>
                          {isFinance && (
                            <button
                              type="button"
                              disabled={execTopUpBusyId === readyTopUp.id}
                              onClick={async () => {
                                setExecTopUpBusyId(readyTopUp.id);
                                try {
                                  await executeMoneyRequest(readyTopUp.id);
                                } finally {
                                  setExecTopUpBusyId(null);
                                }
                              }}
                              className="px-3.5 py-1.5 rounded-lg text-xs font-bold vb-btn-primary inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                            >
                              <Check className="w-3.5 h-3.5" />
                              {execTopUpBusyId === readyTopUp.id
                                ? 'Executing...'
                                : `Execute Top-Up (+${formatKes(readyTopUp.amountKes)})`}
                            </button>
                          )}
                        </div>
                      )}

                      {!fundsCheck.sufficient && pendingTopUps.length > 0 && (
                        <div
                          className="p-2.5 rounded-lg border bg-white flex flex-wrap items-center justify-between gap-2"
                          style={{ borderColor: 'var(--vb-warning)', color: 'var(--vb-text)' }}
                        >
                          <div>
                            <span className="font-bold" style={{ color: 'var(--vb-warning)' }}>
                              Top-Up Waiting for Director Approval:{' '}
                              {pendingTopUps.map((r) => `${r.requestNumber} (${formatKes(r.amountKes)})`).join(', ')}
                            </span>
                            <p className="text-[11px]" style={{ color: 'var(--vb-text-muted)' }}>
                              No money has moved yet. Next step: Director approves in Pending Approvals, then Finance clicks Execute.
                            </p>
                          </div>
                          {isDirector && (
                            <button
                              type="button"
                              onClick={() => setActiveModule('approvals')}
                              className="px-3 py-1.5 rounded-lg text-xs font-bold vb-btn-primary inline-flex items-center gap-1 cursor-pointer"
                            >
                              Approve in Pending Approvals <ArrowRight className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      )}

                      {!fundsCheck.sufficient && pendingTopUps.length === 0 && !readyTopUp && rejectedTopUp && (
                        <div
                          className="p-2 rounded-lg border bg-white text-[11px]"
                          style={{ borderColor: 'var(--vb-danger)', color: 'var(--vb-danger)' }}
                        >
                          Last top-up request {rejectedTopUp.requestNumber} was rejected by Director
                          {rejectedTopUp.rejectionReason ? `: "${rejectedTopUp.rejectionReason}"` : '.'}
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Clear Waiting / Action Banner */}
                {(wf === 'PENDING_FINANCE_APPROVAL' ||
                  wf === 'PENDING_MANAGER_APPROVAL' ||
                  wf === 'PENDING_DIRECTOR_APPROVAL' ||
                  wf === 'PENDING_FINANCE_RELEASE') &&
                  !isMyApprovalTurn &&
                  !isMyReleaseTurn && (
                    <div
                      className="p-2.5 rounded-xl border text-xs font-semibold flex items-center gap-2"
                      style={{
                        backgroundColor: 'var(--vb-warning-soft)',
                        borderColor: 'rgba(154, 91, 0, 0.3)',
                        color: 'var(--vb-warning)',
                      }}
                    >
                      <Clock className="w-4 h-4 shrink-0" />
                      <span>
                        {LPO_PLAIN_LABELS[wf]}. Please wait — no one can skip this step. (Waited{' '}
                        {formatWaitDuration(po.reviewedAt ?? po.submittedAt ?? po.createdAt)})
                      </span>
                    </div>
                  )}

                {wf === 'READY_TO_SEND_SUPPLIER' && (
                  <div
                    className="p-2.5 rounded-xl border text-xs font-semibold flex items-center gap-2"
                    style={{
                      backgroundColor: 'var(--vb-success-soft)',
                      borderColor: 'rgba(20, 122, 80, 0.3)',
                      color: 'var(--vb-success)',
                    }}
                  >
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>
                      Finance, Manager, and Director all approved &amp; Finance released this LPO! Next step: Print the signed LPO and tap &ldquo;Send to Supplier&rdquo;.
                    </span>
                  </div>
                )}

                {wf === 'SENT_BACK_TO_PROCUREMENT' && po.rejectionReason && (
                  <div
                    className="p-2.5 rounded-xl border text-xs font-semibold"
                    style={{
                      backgroundColor: 'var(--vb-warning-soft)',
                      borderColor: 'var(--vb-warning)',
                      color: 'var(--vb-warning)',
                    }}
                  >
                    Sent back to fix by {po.sentBackByName ?? po.reviewedByName ?? rolePlainLabel(po.sentBackByRole)}:{' '}
                    &ldquo;{po.rejectionReason}&rdquo;. All prior stamps were cleared — tap{' '}
                    <strong>Edit &amp; Resubmit</strong> to fix and restart from Finance (Step 4).
                  </div>
                )}

                {wf === 'REJECTED' && po.rejectionReason && (
                  <div
                    className="p-2.5 rounded-xl border text-xs font-semibold"
                    style={{
                      backgroundColor: 'var(--vb-danger-soft)',
                      borderColor: 'var(--vb-danger)',
                      color: 'var(--vb-danger)',
                    }}
                  >
                    Rejected &amp; Permanently Closed by {po.rejectedByName ?? po.reviewedByName ?? rolePlainLabel(po.rejectedByRole)}:{' '}
                    &ldquo;{po.rejectionReason}&rdquo;. Rejected LPOs cannot be reopened — make a fresh LPO from the reopened Store Request if still needed.
                  </div>
                )}

                {/* Optional Approver Note Input (OPT-4) when it's YOUR turn */}
                {(isMyApprovalTurn || isMyReleaseTurn) && (
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    <input
                      type="text"
                      value={poCommentById[po.id] ?? ''}
                      onChange={(e) =>
                        setPoCommentById((prev) => ({ ...prev, [po.id]: e.target.value }))
                      }
                      placeholder={
                        isMyReleaseTurn
                          ? 'Optional Finance release note (printed on audit trail)...'
                          : 'Optional approval note (printed on LPO stamp & audit trail)...'
                      }
                      className="vb-input flex-1 px-3 py-1.5 text-xs"
                    />
                  </div>
                )}

                <div
                  className="pt-3 border-t flex flex-wrap items-center justify-between gap-2"
                  style={{ borderColor: 'var(--vb-line)' }}
                >
                  <span className="text-xs" style={{ color: 'var(--vb-text-soft)' }}>
                    {po.notes}
                  </span>

                  <div className="flex flex-wrap gap-2">
                    {/* Edit / Resubmit ONLY when DRAFT or SENT_BACK_TO_PROCUREMENT (NEVER REJECTED!) */}
                    {(wf === 'DRAFT' || wf === 'SENT_BACK_TO_PROCUREMENT') && isProcurement && (
                      <>
                        <button
                          type="button"
                          onClick={() => openEditPoModal(po)}
                          className="px-3 py-1.5 rounded-lg text-xs font-semibold border inline-flex items-center gap-1 cursor-pointer"
                          style={{
                            borderColor: 'var(--vb-line)',
                            color: 'var(--vb-text)',
                          }}
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          Edit &amp; Resubmit
                        </button>
                        <button
                          type="button"
                          disabled={poActionBusyId === po.id}
                          onClick={async () => {
                            setPoActionBusyId(po.id);
                            try {
                              await submitPurchaseOrder({ poId: po.id });
                            } finally {
                              setPoActionBusyId(null);
                            }
                          }}
                          className="px-3 py-1.5 text-xs vb-btn-primary inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          <Send className="w-3.5 h-3.5" />
                          Submit to Finance
                        </button>
                      </>
                    )}

                    {/* Step 4 (Finance), Step 5 (Manager), Step 6 (Director) Strict Role Controls */}
                    {isMyApprovalTurn && (
                      <>
                        <button
                          type="button"
                          disabled={
                            poActionBusyId === po.id ||
                            (wf === 'PENDING_FINANCE_APPROVAL' && Boolean(fundsCheck && !fundsCheck.sufficient))
                          }
                          title={
                            wf === 'PENDING_FINANCE_APPROVAL' && fundsCheck && !fundsCheck.sufficient
                              ? `Blocked: Available money (${formatKes(fundsCheck.availableForThisLpoKes)}) is below LPO total (${formatKes(po.totalKes)})`
                              : 'Approve and send to next step'
                          }
                          onClick={async () => {
                            setPoActionBusyId(po.id);
                            try {
                              const res = await decidePurchaseOrder(
                                po.id,
                                'APPROVED',
                                undefined,
                                poCommentById[po.id]
                              );
                              if (res.ok) {
                                setPoCommentById((prev) => ({ ...prev, [po.id]: '' }));
                              }
                            } finally {
                              setPoActionBusyId(null);
                            }
                          }}
                          className="px-3.5 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                          style={{
                            backgroundColor: 'var(--vb-success-soft)',
                            color: 'var(--vb-success)',
                            border: '1px solid rgba(20, 122, 80, 0.4)',
                          }}
                        >
                          <Check className="w-3.5 h-3.5" />
                          {wf === 'PENDING_FINANCE_APPROVAL'
                            ? 'Step 4: Finance Approve → Manager'
                            : wf === 'PENDING_MANAGER_APPROVAL'
                              ? 'Step 5: Manager Approve → Director'
                              : 'Step 6: Director Approve → Finance Release'}
                        </button>
                        <button
                          type="button"
                          disabled={poActionBusyId === po.id}
                          onClick={() => {
                            setRejectPoError(null);
                            setRejectPoReason('');
                            setRejectPo({ po, decision: 'SENT_BACK' });
                          }}
                          className="px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                          style={{
                            backgroundColor: 'var(--vb-warning-soft)',
                            color: 'var(--vb-warning)',
                            border: '1px solid var(--vb-warning)',
                          }}
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          Send back
                        </button>
                        <button
                          type="button"
                          disabled={poActionBusyId === po.id}
                          onClick={() => {
                            setRejectPoError(null);
                            setRejectPoReason('');
                            setRejectPo({ po, decision: 'REJECTED' });
                          }}
                          className="px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                          style={{
                            backgroundColor: 'var(--vb-danger-soft)',
                            color: 'var(--vb-danger)',
                            border: '1px solid var(--vb-danger)',
                          }}
                        >
                          <X className="w-3.5 h-3.5" />
                          Reject &amp; Close
                        </button>
                      </>
                    )}

                    {/* Step 7: Finance Release Director-Approved LPO Back to Procurement */}
                    {isMyReleaseTurn && (
                      <button
                        type="button"
                        disabled={poActionBusyId === po.id}
                        onClick={async () => {
                          setPoActionBusyId(po.id);
                          try {
                            const res = await releasePurchaseOrder(po.id, poCommentById[po.id]);
                            if (res.ok) {
                              setPoCommentById((prev) => ({ ...prev, [po.id]: '' }));
                            }
                          } finally {
                            setPoActionBusyId(null);
                          }
                        }}
                        className="px-4 py-1.5 text-xs font-bold vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <Send className="w-3.5 h-3.5" />
                        Step 7: Release Approved LPO to Procurement
                      </button>
                    )}

                    {/* Print PO — Strictly Locked until Director approves & Finance releases (Step 7) */}
                    <button
                      type="button"
                      disabled={!printableNow || poActionBusyId === po.id}
                      title={
                        printableNow
                          ? 'Print signed LPO with Finance, Manager & Director stamps'
                          : 'Locked until Finance, Manager, Director approve AND Finance releases (Step 7)'
                      }
                      onClick={async () => {
                        setPoActionBusyId(po.id);
                        try {
                          const res = await printApprovedPurchaseOrder(po.id);
                          if (res.ok) {
                            openDocument({ kind: 'purchase_order', poId: po.id });
                          } else {
                            pushToast({
                              tone: 'warning',
                              title: 'LPO Print Locked',
                              description: res.message,
                            });
                          }
                        } finally {
                          setPoActionBusyId(null);
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold border inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                      style={{
                        borderColor: printableNow ? 'var(--vb-line-gold)' : 'var(--vb-line)',
                        backgroundColor: printableNow ? 'var(--vb-gold-soft)' : 'transparent',
                        color: printableNow ? 'var(--vb-gold-bright)' : 'var(--vb-text-soft)',
                      }}
                    >
                      {printableNow ? <FileText className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                      {printableNow ? 'Print Signed LPO' : 'Print Locked'}
                    </button>

                    {/* Per-Purchase Statement (LPO + GRN + Vouchers + Items + Payments + Balance) */}
                    {!isStore && wf !== 'DRAFT' && (
                      <button
                        type="button"
                        onClick={() => openDocument({ kind: 'purchase_statement', poId: po.id })}
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold border inline-flex items-center gap-1.5 cursor-pointer"
                        style={{
                          borderColor: 'var(--vb-line-strong)',
                          backgroundColor: 'var(--vb-bg-elevated)',
                          color: 'var(--vb-text)',
                        }}
                      >
                        <Receipt className="w-3.5 h-3.5" />
                        Purchase Statement
                      </button>
                    )}

                    {/* Send to Supplier — Only Procurement, Only after Finance Release (Step 7) */}
                    {isProcurement && (
                      <button
                        type="button"
                        disabled={wf !== 'READY_TO_SEND_SUPPLIER'}
                        title={
                          wf === 'READY_TO_SEND_SUPPLIER'
                            ? 'Dispatch signed LPO to supplier'
                            : wf === 'SENT_TO_SUPPLIER' || wf === 'PARTIALLY_RECEIVED' || wf === 'GOODS_RECEIVED' || wf === 'CLOSED_PAID'
                              ? 'Already sent to supplier'
                              : 'Locked until Director approves and Finance releases (Step 7)'
                        }
                        onClick={() => {
                          setSendError(null);
                          setSendSupplierId('');
                          setSendChannel('WhatsApp');
                          setSendPoTarget(po);
                        }}
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold border inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        style={{
                          borderColor: wf === 'READY_TO_SEND_SUPPLIER' ? 'var(--vb-accent)' : 'var(--vb-line)',
                          backgroundColor: wf === 'READY_TO_SEND_SUPPLIER' ? 'var(--vb-accent-soft)' : 'transparent',
                          color: wf === 'READY_TO_SEND_SUPPLIER' ? 'var(--vb-accent-strong)' : 'var(--vb-text)',
                        }}
                      >
                        <Send className="w-3.5 h-3.5" />
                        {po.sentToSupplierAt ? 'Sent to Supplier' : 'Send to Supplier'}
                      </button>
                    )}

                    {/* Post-delivery payment runs on the GRN (LPO stays linked as reference only) */}
                    {poGrns.length > 0 && !isStore && (
                      <button
                        type="button"
                        onClick={() => jumpToPostDelivery('grn_flow', poGrns[0].id)}
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold border inline-flex items-center gap-1.5 cursor-pointer"
                        style={{
                          borderColor: 'var(--vb-accent)',
                          backgroundColor: 'var(--vb-accent-soft)',
                          color: 'var(--vb-accent-strong)',
                        }}
                      >
                        <ClipboardCheck className="w-3.5 h-3.5" />
                        Open Linked GRN ({poGrns[0].grnNumber}{poGrns.length > 1 ? ` +${poGrns.length - 1}` : ''})
                      </button>
                    )}

                    {/* Legacy Upload Supplier Bill ONLY for older POs with zero GRNs */}
                    {isProcurement && poGrns.length === 0 && invoiceableNow && wf !== 'CLOSED_PAID' && wf !== 'REJECTED' && wf !== 'DRAFT' && (
                      <button
                        type="button"
                        title="Upload supplier bill for Finance payment approval"
                        onClick={() => {
                          setInvError(null);
                          setInvRef('');
                          setInvAmountKes(deliveredValKes > 0 ? deliveredValKes : po.totalKes);
                          setInvDate(getNairobiDateKey());
                          setInvDueDate('');
                          setInvNotes('');
                          setInvFileMeta(null);
                          setInvoicePoTarget(po);
                        }}
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold border inline-flex items-center gap-1.5 cursor-pointer"
                        style={{
                          borderColor: 'var(--vb-line-gold)',
                          color: 'var(--vb-gold)',
                        }}
                      >
                        <Upload className="w-3.5 h-3.5" />
                        Upload Supplier Bill
                      </button>
                    )}

                    {/* Payment Vouchers handle supplier settlement cleanly after 3-Way GRN & Admin Approval */}
                    {isFinance &&
                      (wf === 'SENT_TO_SUPPLIER' ||
                        wf === 'PARTIALLY_RECEIVED' ||
                        wf === 'GOODS_RECEIVED') && (
                        <button
                          type="button"
                          onClick={() => {
                            document
                              .getElementById('proc-vouchers-section')
                              ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                          }}
                          className="px-3 py-1.5 rounded-lg text-xs font-semibold border inline-flex items-center gap-1.5 cursor-pointer"
                          style={{
                            borderColor: 'var(--vb-line-gold)',
                            color: 'var(--vb-gold)',
                          }}
                        >
                          <Wallet className="w-3.5 h-3.5" />
                          Go to GRN &amp; Payment Vouchers
                        </button>
                      )}

                    {/* Close Short Delivery — PARTIALLY_RECEIVED LPOs */}
                    {(isStore || isProcurement || isManager || isDirector) &&
                      wf === 'PARTIALLY_RECEIVED' &&
                      poGrns.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setShortCloseReason('');
                            setShortCloseError(null);
                            setShortClosePoTarget(po);
                          }}
                          className="px-3 py-1.5 rounded-lg text-xs font-bold border inline-flex items-center gap-1.5 cursor-pointer"
                          style={{
                            borderColor: 'var(--vb-warning)',
                            backgroundColor: 'var(--vb-warning-soft)',
                            color: 'var(--vb-warning)',
                          }}
                        >
                          Close Short Delivery
                        </button>
                      )}

                    {/* Record GRN — Store ONLY, strictly after SENT_TO_SUPPLIER */}
                    {(wf === 'SENT_TO_SUPPLIER' || wf === 'PARTIALLY_RECEIVED') && isStore && (
                      <button
                        type="button"
                        onClick={() => {
                          setGrnError(null);
                          setGrnSupplierId(po.items[0]?.supplierId ?? po.supplierId);
                          setGrnIsPartial(false);
                          setGrnLineRows(buildGrnRowsForPo(po, po.items[0]?.supplierId ?? po.supplierId));
                          setGrnReceivedDate(getNairobiDateKey());
                          setGrnDeliveryNoteNumber('');
                          setGrnCondition('Fresh / Good');
                          setGrnConditionNotes('');
                          setGrnPo(po);
                        }}
                        className="px-3.5 py-1.5 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <PackagePlus className="w-3.5 h-3.5" />
                        {wf === 'PARTIALLY_RECEIVED' ? 'Receive Balance (GRN)' : 'Receive Stock (GRN)'}
                      </button>
                    )}
                  </div>

                  {/* Settlement Breakdown & Recorded Payments Strip */}
                  {!isStore && (deliveredValKes > 0 || paidKes > 0 || poPayments.length > 0) && (
                    <div
                      className="w-full mt-2 p-3 rounded-xl border text-xs space-y-2"
                      style={{
                        backgroundColor: 'var(--vb-bg-elevated)',
                        borderColor: 'var(--vb-line)',
                      }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span>
                          Delivered GRN Value: <strong>{formatKes(deliveredValKes)}</strong>
                          {' · '}Total Paid: <strong style={{ color: 'var(--vb-success)' }}>{formatKes(paidKes)}</strong>
                          {deliveredValKes - paidKes < -0.01 ? (
                            <>
                              {' · '}Advance Credit:{' '}
                              <strong style={{ color: 'var(--vb-success)' }}>
                                {formatKes(paidKes - deliveredValKes)}
                              </strong>
                            </>
                          ) : (
                            <>
                              {' · '}Balance Due:{' '}
                              <strong style={{ color: 'var(--vb-gold)' }}>
                                {formatKes(Math.max(0, deliveredValKes - paidKes))}
                              </strong>
                            </>
                          )}
                        </span>
                        {sup && (
                          <button
                            type="button"
                            onClick={() => openSupplierStatement(sup.id)}
                            className="text-[11px] font-bold underline cursor-pointer"
                            style={{ color: 'var(--vb-accent-strong)' }}
                          >
                            View {sup.name} Statement
                          </button>
                        )}
                      </div>
                      {poPayments.length > 0 && (
                        <div className="space-y-1 pt-1 border-t" style={{ borderColor: 'var(--vb-line)' }}>
                          {poPayments.map((pay) => (
                            <div key={pay.id} className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                              <span>
                                <strong className="font-mono">{pay.paymentCode}</strong> · {pay.paymentDate.slice(0, 10)} ·{' '}
                                {pay.paymentMethod} ({pay.paymentReference}) ·{' '}
                                <span style={{ color: 'var(--vb-text-muted)' }}>
                                  {pay.sourceAccountName || (pay.sourceType === 'EXTERNAL' ? 'Paid Outside System' : 'Cash Account')}
                                </span>
                              </span>
                              <span className="font-bold tabular-nums" style={{ color: 'var(--vb-success)' }}>
                                {formatKes(pay.amountKes)}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          }))}
      </section>

      {/* Render Post-Delivery GRN & Payment Voucher Section here when not already promoted to top */}
      {!hasActivePostDeliveryForRole && renderPostDeliverySection()}

      {/* Linked Supplier Invoices Archive (only shown when records exist; new bills are linked inside GRN Review) */}
      {role !== 'store' && sortedInvoices.length > 0 && (
        <section id="proc-invoices-section" className="vb-card rounded-2xl p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-lg font-extrabold">
                Linked Supplier Invoices &amp; Legacy Bills
              </h3>
              <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                Invoices attached during Procurement GRN 3-way review or legacy bills. New post-delivery settlements run through Payment Vouchers above.
              </p>
            </div>
            <StatusPill
              label={`${waitingInvList.length} waiting`}
              tone={waitingInvList.length > 0 ? 'warning' : 'success'}
            />
          </div>

          {sortedInvoices.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { id: 'waiting', label: 'Waiting Approval & Pay', count: waitingInvList.length },
                  { id: 'draft', label: 'Draft & Sent Back', count: draftInvList.length },
                  { id: 'history', label: 'Paid & History', count: historyInvList.length },
                  { id: 'all', label: 'All Bills', count: sortedInvoices.length },
                ] as const
              ).map((t) => {
                const active = activeInvTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setInvTabOverride(t.id)}
                    className="px-3.5 py-1.5 rounded-full text-xs font-bold border inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                    style={{
                      backgroundColor: active
                        ? t.id === 'waiting' && t.count > 0
                          ? 'var(--vb-accent)'
                          : 'var(--vb-charcoal)'
                        : 'var(--vb-panel-solid)',
                      borderColor: active ? 'transparent' : 'var(--vb-line-strong)',
                      color: active ? '#ffffff' : 'var(--vb-text)',
                    }}
                  >
                    <span>{t.label}</span>
                    <span
                      className="px-1.5 py-0.5 rounded-full text-[10px] font-extrabold tabular-nums"
                      style={{
                        backgroundColor: active
                          ? 'rgba(255,255,255,0.22)'
                          : t.id === 'waiting' && t.count > 0
                            ? 'var(--vb-accent-soft)'
                            : 'var(--vb-bg-elevated)',
                        color: active
                          ? '#ffffff'
                          : t.id === 'waiting' && t.count > 0
                            ? 'var(--vb-accent-strong)'
                            : 'var(--vb-text-muted)',
                      }}
                    >
                      {t.count}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {sortedInvoices.length === 0 ? (
            <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
              No supplier invoices uploaded yet. Approve an LPO and click &quot;Upload Invoice&quot; when ready.
            </p>
          ) : visibleInvoices.length === 0 ? (
            <p className="text-xs text-center py-3" style={{ color: 'var(--vb-text-muted)' }}>
              No supplier bills in this tab.
            </p>
          ) : (
            <div className="space-y-2.5">
              {visibleInvoices.map((inv) => {
                const invWf = resolveInvoiceStatus(inv);
                const invTone =
                  invWf === 'PAID' || invWf === 'APPROVED_FOR_PAYMENT'
                    ? ('success' as const)
                    : invWf === 'REJECTED'
                      ? ('danger' as const)
                      : ('warning' as const);
                const po = purchaseOrders.find((p) => p.id === inv.poId);
                const sup = getSupplier(inv.supplierId);
                return (
                  <div
                    key={inv.id}
                    id={`inv-card-${inv.id}`}
                    className="vb-card-solid rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs transition-all"
                    style={{
                      borderColor: highlightedId === inv.id ? 'var(--vb-accent)' : undefined,
                      boxShadow: highlightedId === inv.id ? '0 0 0 3px var(--vb-accent-soft)' : undefined,
                    }}
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold">{inv.voucherNumber}</span>
                        <StatusPill label={INV_PLAIN_LABELS[invWf]} tone={invTone} />
                        <span className="font-semibold">Ref: {inv.supplierInvoiceRef}</span>
                      </div>
                      <p style={{ color: 'var(--vb-text-muted)' }}>
                        {sup?.name ?? 'Supplier'} · LPO {po?.poNumber ?? inv.poId} · Invoice Date{' '}
                        {inv.invoiceDate}
                        {inv.dueDate ? ` · Due ${inv.dueDate}` : ''}
                      </p>
                      <p style={{ color: 'var(--vb-text-soft)' }}>
                        Uploaded by {inv.uploadedByName}
                        {inv.reviewedByName ? ` · Reviewed by ${inv.reviewedByName}` : ''}
                      </p>
                      {invWf === 'PENDING_FINANCE_APPROVAL' && (
                        <p className="font-semibold flex items-center gap-1.5 mt-1" style={{ color: 'var(--vb-warning)' }}>
                          <Clock className="w-3.5 h-3.5 shrink-0" />
                          Sent to Finance. Please wait. You will be told when it is approved. (Waited{' '}
                          {formatWaitDuration(inv.submittedAt ?? inv.createdAt)})
                        </p>
                      )}
                      {(invWf === 'REJECTED' || invWf === 'SENT_BACK_TO_PROCUREMENT') &&
                        inv.rejectionReason && (
                          <p className="font-semibold mt-1" style={{ color: 'var(--vb-danger)' }}>
                            {invWf === 'REJECTED' ? 'Rejected & Closed' : 'Sent back to fix'}:{' '}
                            {inv.rejectionReason}
                          </p>
                        )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className="font-display text-base font-bold tabular-nums mr-1"
                        style={{ color: 'var(--vb-gold)' }}
                      >
                        {formatKes(inv.amountKes)}
                      </span>

                      {inv.fileName && sessionMode === 'live' && (
                        <a
                          href={victoriaApi.getInvoiceAttachmentUrl(inv.id)}
                          target="_blank"
                          rel="noreferrer"
                          className="px-2.5 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1"
                          style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text)' }}
                        >
                          <Paperclip className="w-3.5 h-3.5" />
                          {inv.fileName}
                        </a>
                      )}
                      {inv.fileName && sessionMode !== 'live' && (
                        <span
                          className="px-2.5 py-1.5 rounded-lg border text-[11px] inline-flex items-center gap-1"
                          style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text-muted)' }}
                        >
                          <Paperclip className="w-3 h-3" />
                          {inv.fileName}
                        </span>
                      )}

                      {/* Resubmit ONLY when DRAFT or SENT_BACK_TO_PROCUREMENT (NEVER REJECTED!) */}
                      {(invWf === 'DRAFT' || invWf === 'SENT_BACK_TO_PROCUREMENT') && isProcurement && (
                        <button
                          type="button"
                          disabled={invActionBusyId === inv.id}
                          onClick={async () => {
                            setInvActionBusyId(inv.id);
                            try {
                              await submitSupplierInvoice(inv.id);
                            } finally {
                              setInvActionBusyId(null);
                            }
                          }}
                          className="px-3 py-1.5 text-xs vb-btn-primary inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          <Send className="w-3.5 h-3.5" />
                          Submit for Payment
                        </button>
                      )}

                      {invWf === 'PENDING_FINANCE_APPROVAL' && isFinance && (
                        <>
                          <button
                            type="button"
                            disabled={invActionBusyId === inv.id}
                            onClick={async () => {
                              setInvActionBusyId(inv.id);
                              try {
                                await decideSupplierInvoice(inv.id, 'APPROVED');
                              } finally {
                                setInvActionBusyId(null);
                              }
                            }}
                            className="px-3 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                            style={{
                              backgroundColor: 'var(--vb-success-soft)',
                              color: 'var(--vb-success)',
                              border: '1px solid var(--vb-success)',
                            }}
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Approve Payment
                          </button>
                          <button
                            type="button"
                            disabled={invActionBusyId === inv.id}
                            onClick={() => {
                              setRejectInvError(null);
                              setRejectInvReason('');
                              setRejectInv({ inv, decision: 'SENT_BACK' });
                            }}
                            className="px-3 py-1.5 rounded-full text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                            style={{
                              backgroundColor: 'var(--vb-warning-soft)',
                              color: 'var(--vb-warning)',
                              border: '1px solid var(--vb-warning)',
                            }}
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            Send back
                          </button>
                          <button
                            type="button"
                            disabled={invActionBusyId === inv.id}
                            onClick={() => {
                              setRejectInvError(null);
                              setRejectInvReason('');
                              setRejectInv({ inv, decision: 'REJECTED' });
                            }}
                            className="px-3 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                            style={{
                              backgroundColor: 'var(--vb-danger-soft)',
                              color: 'var(--vb-danger)',
                              border: '1px solid var(--vb-danger)',
                            }}
                          >
                            <X className="w-3.5 h-3.5" />
                            Reject &amp; Close
                          </button>
                        </>
                      )}

                      {invWf === 'APPROVED_FOR_PAYMENT' && isFinance && (() => {
                        const approvedMr = moneyRequests.find(
                          (mr) => mr.supplierInvoiceId === inv.id && mr.status === 'APPROVED'
                        );
                        const pendingMr = moneyRequests.find(
                          (mr) =>
                            mr.supplierInvoiceId === inv.id &&
                            mr.status === 'PENDING_DIRECTOR_APPROVAL'
                        );
                        if (approvedMr) {
                          return (
                            <button
                              type="button"
                              disabled={invActionBusyId === inv.id}
                              onClick={async () => {
                                setInvActionBusyId(inv.id);
                                try {
                                  await executeMoneyRequest(approvedMr.id);
                                } finally {
                                  setInvActionBusyId(null);
                                }
                              }}
                              className="px-3 py-1.5 text-xs vb-btn-primary inline-flex items-center gap-1 cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Director Approved ({approvedMr.requestNumber}) — Execute Pay
                            </button>
                          );
                        }
                        if (pendingMr) {
                          return (
                            <StatusPill
                              label={`Waiting Director Sign-Off (${pendingMr.requestNumber})`}
                              tone="warning"
                            />
                          );
                        }
                        return (
                          <button
                            type="button"
                            onClick={() => {
                              setPayInvError(null);
                              setPayInvSource('EXTERNAL');
                              setPayInvDate(getNairobiDateKey());
                              setPayInvAmountKes(Math.max(1, inv.amountKes - (inv.paidKes ?? 0)));
                              setPayInvMethod('MPESA');
                              setPayInvRef('');
                              setPayInvNote('');
                              setPayInvTarget(inv);
                            }}
                            className="px-3 py-1.5 text-xs vb-btn-primary inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Wallet className="w-3.5 h-3.5" />
                            Request Payment Approval
                          </button>
                        );
                      })()}
                      {invWf === 'PAID' && (
                        <StatusPill
                          label={`Paid (${inv.paymentReference ?? 'Settled'})`}
                          tone="success"
                        />
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Goods Returned to Suppliers on Arrival (Store Rejections) */}
      {supplierReturns.length > 0 && (
        <section className="vb-card rounded-2xl p-5 space-y-3" style={{ borderColor: 'var(--vb-danger)' }}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-lg font-semibold" style={{ color: 'var(--vb-danger)' }}>
                Returned to Suppliers on Arrival (Spoilt / Bad Goods)
              </h3>
              <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                Deliveries rejected by the Store Manager upon arrival inspection. Zero stock added and zero payable owed for returned quantities.
              </p>
            </div>
            <StatusPill label={`${supplierReturns.length} return note(s)`} tone="danger" />
          </div>
          <div className="space-y-2">
            {supplierReturns.slice(0, 10).map((sr) => {
              const sup = getSupplier(sr.supplierId);
              const po = purchaseOrders.find((p) => p.id === sr.poId);
              return (
                <div
                  key={sr.id}
                  className="p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-xs"
                  style={{ backgroundColor: 'var(--vb-bg-elevated)', borderColor: 'var(--vb-line)' }}
                >
                  <div className="space-y-0.5">
                    <p className="font-bold">
                      <span className="font-mono" style={{ color: 'var(--vb-danger)' }}>{sr.returnNumber}</span> · {sup?.name ?? sr.supplierName} · LPO {po?.poNumber ?? sr.poNumber}
                    </p>
                    <p style={{ color: 'var(--vb-text-muted)' }}>
                      Returned <strong>{formatKg(sr.totalReturnedKg)}</strong>
                      {sr.totalReturnedPieces > 0 ? ` (${sr.totalReturnedPieces} pcs)` : ''} · {sr.inspectionReason.replace(/_/g, ' ')} · &ldquo;{sr.conditionNotes}&rdquo; (By {sr.returnedByName})
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => openDocument({ kind: 'supplier_return_note', returnId: sr.id })}
                    className="px-3 py-1.5 rounded-lg border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    style={{ borderColor: 'var(--vb-danger)', color: 'var(--vb-danger)' }}
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Print Return Note
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Recent Goods Received Notes */}
      <section className="vb-card rounded-2xl p-5">
        <div className="flex items-center gap-2 mb-3">
          <ClipboardCheck className="w-4 h-4" style={{ color: 'var(--vb-gold)' }} />
          <h3 className="font-display text-lg font-semibold">Deliveries Received (GRN)</h3>
        </div>
        <div className="space-y-2.5">
          {grns.map((g) => {
            const sup = getSupplier(g.supplierId);
            const room = getColdRoom(g.coldRoomId);
            return (
              <div
                key={g.id}
                className="p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-xs"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                }}
              >
                <div>
                  <p className="font-semibold">
                    {g.grnNumber} · Batch {g.batchCode} ({formatKg(g.totalWeightKg)})
                  </p>
                  <p style={{ color: 'var(--vb-text-muted)' }}>
                    {sup?.name} → {room?.name} · Grade {g.qualityGrade} · Exp {g.expiryDate}
                  </p>
                </div>
                {roleMeta.canViewCompanyProfit ? (
                  <span className="font-bold tabular-nums" style={{ color: 'var(--vb-gold)' }}>
                    Payable +{formatKes(g.totalValueKes)}
                  </span>
                ) : (
                  <StatusPill label="GRN Stocked" tone="success" />
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Create / Edit LPO Modal */}
      <ModalShell
        open={poModalOpen}
        onClose={() => {
          setPoModalOpen(false);
          setEditingPoId(null);
          setSourceReq(null);
        }}
        title={
          editingPoId
            ? 'Edit & Resubmit Local Purchase Order'
            : sourceReq
              ? `Convert Requisition ${sourceReq.reqNumber} to LPO`
              : 'Create Local Purchase Order (LPO)'
        }
        subtitle="Every LPO is checked against available account cash and submitted to Finance & Accounts for approval."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submitPoForm(false);
          }}
          className="space-y-4"
        >
          {poError && (
            <div
              className="p-3 rounded-xl border text-xs"
              style={{
                backgroundColor: 'var(--vb-danger-soft)',
                borderColor: 'var(--vb-danger)',
                color: 'var(--vb-danger)',
              }}
            >
              {poError}
            </div>
          )}

          {!editingPoId && (
            <div className="space-y-2.5">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                  <label className="block text-xs font-semibold">
                    Approved Store Request{approvedReqList.length > 1 ? 's (1 Combined LPO Sheet)' : ' (Required — Step 2)'}
                  </label>
                  {approvedReqList.length > 1 && (
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          const allIds = approvedReqList.map((r) => r.id);
                          setSelectedReqIds(allIds);
                          setSelectedReqId(allIds[0] ?? '');
                          setSourceReq(approvedReqList[0] ?? null);
                          setDestinationBranchId(approvedReqList[0]?.targetBranchId ?? defaultStoreBranchId);
                          setPoLines(buildPoLinesFromReqs(approvedReqList));
                          setPoNotes(`Combined LPO for ${approvedReqList.map((r) => r.reqNumber).join(', ')}`);
                        }}
                        className="px-2 py-0.5 rounded-md border text-[11px] font-bold cursor-pointer"
                        style={{ borderColor: 'var(--vb-line-gold)', color: 'var(--vb-gold)' }}
                      >
                        Combine All ({approvedReqList.length})
                      </button>
                    </div>
                  )}
                </div>
                <select
                  required={selectedReqIds.length === 0}
                  value={sourceReq?.id || selectedReqId}
                  onChange={(e) => {
                    const chosen = approvedReqList.find((r) => r.id === e.target.value) ?? null;
                    setSourceReq(chosen);
                    setSelectedReqId(e.target.value);
                    setSelectedReqIds(chosen ? [chosen.id] : []);
                    if (chosen) {
                      setDestinationBranchId(chosen.targetBranchId);
                      if (chosen.items.length > 0) {
                        setPoLines(buildPoLinesFromReqs([chosen]));
                      }
                      setPoNotes(`Fulfilling Store Requisition ${chosen.reqNumber}: ${chosen.title}`);
                    }
                  }}
                  className="w-full px-3 py-2 rounded-xl border text-sm"
                  style={{
                    backgroundColor: 'var(--vb-bg-elevated)',
                    borderColor: 'var(--vb-line)',
                    color: 'var(--vb-text)',
                  }}
                >
                  {approvedReqList.length === 0 && (
                    <option value="">No approved Store Request available — approve one in Step 2 first</option>
                  )}
                  {approvedReqList.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.reqNumber} — {r.title} ({r.items.map((i) => `${getProduct(i.productId)?.name ?? i.productId} ${i.requestedKg}kg`).join(', ')})
                    </option>
                  ))}
                </select>
              </div>
              {approvedReqList.length > 1 && (
                <div className="p-2.5 rounded-xl border space-y-1.5 text-xs" style={{ backgroundColor: 'var(--vb-bg-elevated)', borderColor: 'var(--vb-line)' }}>
                  <p className="font-bold text-[11px]" style={{ color: 'var(--vb-gold)' }}>
                    Or check multiple approved requests below to merge them onto this single LPO sheet:
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {approvedReqList.map((r) => {
                      const checked = selectedReqIds.includes(r.id);
                      return (
                        <label
                          key={r.id}
                          className="flex items-start gap-2 p-2 rounded-lg border cursor-pointer"
                          style={{
                            borderColor: checked ? 'var(--vb-line-gold)' : 'var(--vb-line)',
                            backgroundColor: checked ? 'var(--vb-gold-soft)' : 'var(--vb-panel)',
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              const nextIds = e.target.checked
                                ? Array.from(new Set([...selectedReqIds, r.id]))
                                : selectedReqIds.filter((id) => id !== r.id);
                              setSelectedReqIds(nextIds);
                              const chosenList = approvedReqList.filter((req) => nextIds.includes(req.id));
                              setSourceReq(chosenList[0] ?? null);
                              setSelectedReqId(chosenList[0]?.id ?? '');
                              if (chosenList.length > 0) {
                                setDestinationBranchId(chosenList[0].targetBranchId);
                                setPoLines(buildPoLinesFromReqs(chosenList));
                                setPoNotes(
                                  chosenList.length === 1
                                    ? `Fulfilling Store Requisition ${chosenList[0].reqNumber}: ${chosenList[0].title}`
                                    : `Combined LPO for ${chosenList.map((req) => req.reqNumber).join(', ')}`
                                );
                              }
                            }}
                            className="mt-0.5"
                          />
                          <span className="min-w-0">
                            <strong className="font-mono">{r.reqNumber}</strong> · {r.title}
                            <span className="block text-[11px]" style={{ color: 'var(--vb-text-muted)' }}>
                              {r.items.map((i) => `${getProduct(i.productId)?.name ?? i.productId} ${i.requestedKg}kg`).join(', ')}
                            </span>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Livestock / Meat Supplier</label>
              <select
                value={effectiveSupplierId}
                onChange={(e) => setSupplierId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              >
                {activeSuppliers.length === 0 && (
                  <option value="">No active suppliers — add or reactivate a supplier first</option>
                )}
                {activeSuppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.region ? `${s.name} (${s.region})` : s.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Receiving Hub</label>
              <select
                value={effectiveDestBranchId}
                onChange={(e) => setDestinationBranchId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              >
                {branches
                  .filter((b) => b.isCentralPlant || !b.retailStatus || b.retailStatus === 'ACTIVE')
                  .map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold mb-1">Expected Delivery Date</label>
              <input
                type="date"
                value={expectedDate}
                onChange={(e) => setExpectedDate(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold">LPO Meat Cut Lines</label>
              <button
                type="button"
                onClick={() => {
                  if (!defaultRawProd) return;
                  setPoLines((prev) => [
                    ...(prev.length > 0 ? prev : activePoLines),
                    {
                      productId: defaultRawProd.id,
                      orderedKg: 100,
                      unitCostPerKg: defaultRawProd.standardCostPerKg,
                    },
                  ]);
                }}
                className="text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                style={{ color: 'var(--vb-gold)' }}
              >
                <Plus className="w-3.5 h-3.5" />
                Add Line
              </button>
            </div>

            {activePoLines.map((line, idx) => (
              <div
                key={`${idx}-${line.productId}`}
                className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end vb-card-solid rounded-xl p-2.5"
              >
                <div className="sm:col-span-3">
                  <label className="block text-[10px] font-semibold mb-1">Carcass / Cut</label>
                  <select
                    value={line.productId}
                    onChange={(e) => {
                      const chosenId = e.target.value;
                      const prod = getProduct(chosenId);
                      setPoLines((prev) => {
                        const base = prev.length > 0 ? [...prev] : [...activePoLines];
                        base[idx] = {
                          ...base[idx],
                          productId: chosenId,
                          unitCostPerKg: prod?.standardCostPerKg ?? base[idx].unitCostPerKg,
                        };
                        return base;
                      });
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg border text-xs"
                    style={{
                      backgroundColor: 'var(--vb-bg-elevated)',
                      borderColor: 'var(--vb-line)',
                      color: 'var(--vb-text)',
                    }}
                  >
                    {products
                      .slice()
                      .sort((a, b) => Number(b.isRawInput) - Number(a.isRawInput) || a.name.localeCompare(b.name))
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                  </select>
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-[10px] font-semibold mb-1">Supplier for Item</label>
                  <select
                    value={(line as { supplierId?: string }).supplierId || effectiveSupplierId}
                    onChange={(e) => {
                      const supVal = e.target.value;
                      setPoLines((prev) => {
                        const base = prev.length > 0 ? [...prev] : [...activePoLines];
                        base[idx] = { ...base[idx], supplierId: supVal };
                        return base;
                      });
                    }}
                    className="w-full px-2 py-1.5 rounded-lg border text-xs"
                    style={{
                      backgroundColor: 'var(--vb-bg-elevated)',
                      borderColor: 'var(--vb-line)',
                      color: 'var(--vb-text)',
                    }}
                  >
                    {activeSuppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[10px] font-semibold mb-1">Qty (kg)</label>
                  <input
                    type="number"
                    min={1}
                    step="0.5"
                    value={line.orderedKg}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setPoLines((prev) => {
                        const base = prev.length > 0 ? [...prev] : [...activePoLines];
                        base[idx] = { ...base[idx], orderedKg: val };
                        return base;
                      });
                    }}
                    className="w-full px-2 py-1.5 rounded-lg border text-xs tabular-nums"
                    style={{
                      backgroundColor: 'var(--vb-bg-elevated)',
                      borderColor: 'var(--vb-line)',
                      color: 'var(--vb-text)',
                    }}
                  />
                </div>
                <div className="sm:col-span-1">
                  <label className="block text-[10px] font-semibold mb-1">Pcs</label>
                  <input
                    type="number"
                    min={0}
                    step="1"
                    value={(line as { orderedPieces?: number }).orderedPieces ?? 0}
                    onChange={(e) => {
                      const val = Math.max(0, Math.round(Number(e.target.value) || 0));
                      setPoLines((prev) => {
                        const base = prev.length > 0 ? [...prev] : [...activePoLines];
                        base[idx] = { ...base[idx], orderedPieces: val };
                        return base;
                      });
                    }}
                    className="w-full px-1.5 py-1.5 rounded-lg border text-xs tabular-nums"
                    style={{
                      backgroundColor: 'var(--vb-bg-elevated)',
                      borderColor: 'var(--vb-line)',
                      color: 'var(--vb-text)',
                    }}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[10px] font-semibold mb-1">Rate / kg (KSh)</label>
                  <input
                    type="number"
                    min={1}
                    value={line.unitCostPerKg}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setPoLines((prev) => {
                        const base = prev.length > 0 ? [...prev] : [...activePoLines];
                        base[idx] = { ...base[idx], unitCostPerKg: val };
                        return base;
                      });
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg border text-xs tabular-nums"
                    style={{
                      backgroundColor: 'var(--vb-bg-elevated)',
                      borderColor: 'var(--vb-line)',
                      color: 'var(--vb-text)',
                    }}
                  />
                </div>
                <div className="sm:col-span-1 flex justify-end">
                  {activePoLines.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setPoLines((prev) =>
                          (prev.length > 0 ? prev : activePoLines).filter((_, i) => i !== idx)
                        )
                      }
                      className="p-1.5 rounded-lg text-xs cursor-pointer"
                      style={{ color: 'var(--vb-danger)' }}
                      aria-label="Remove line"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}

            {(() => {
              const supGroups = new Map<string, number>();
              for (const ln of activePoLines) {
                const sid = (ln as { supplierId?: string }).supplierId || effectiveSupplierId;
                const val = Math.round((ln.orderedKg || 0) * (ln.unitCostPerKg || 0));
                supGroups.set(sid, (supGroups.get(sid) ?? 0) + val);
              }
              if (supGroups.size <= 1) return null;
              return (
                <div className="p-2.5 rounded-xl border text-xs space-y-1" style={{ backgroundColor: 'var(--vb-bg-elevated)', borderColor: 'var(--vb-line-gold)' }}>
                  <p className="text-[10px] font-extrabold uppercase" style={{ color: 'var(--vb-gold)' }}>
                    Grouped Supplier Subtotals ({supGroups.size} Suppliers on 1 LPO Sheet)
                  </p>
                  {Array.from(supGroups.entries()).map(([sid, val]) => (
                    <div key={sid} className="flex justify-between">
                      <span>{getSupplier(sid)?.name ?? sid}</span>
                      <strong className="tabular-nums">{formatKes(val)}</strong>
                    </div>
                  ))}
                </div>
              );
            })()}
          </div>

          <div
            className="p-3.5 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2"
            style={{
              backgroundColor: 'var(--vb-warning-soft)',
              borderColor: exceedsAvailableCash ? 'var(--vb-warning)' : 'var(--vb-line-gold)',
            }}
          >
            <div>
              {exceedsAvailableCash && cashSummary ? (
                <p className="font-semibold" style={{ color: 'var(--vb-warning)' }}>
                  Cash alert: Current headroom is {formatKes(cashSummary.availableForLpoKes)}. You may still send to Finance — Finance will run the official KSh funds check in Step 4 and can send back or top up accounts.
                </p>
              ) : (
                <p>
                  {cashSummary
                    ? `Current cash headroom: ${formatKes(cashSummary.availableForLpoKes)}. `
                    : ''}
                  Goes in strict order: Finance (Step 4) → Manager (Step 5) → Director (Step 6) → Finance Release (Step 7).
                </p>
              )}
            </div>
            <strong className="font-display text-lg tabular-nums">{formatKes(poPreviewTotal)}</strong>
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">Sourcing Notes</label>
            <input
              type="text"
              value={poNotes}
              onChange={(e) => setPoNotes(e.target.value)}
              placeholder="e.g. Chilled abattoir haulage, max +2°C on arrival"
              className="w-full px-3 py-2 rounded-xl border text-sm"
              style={{
                backgroundColor: 'var(--vb-bg-elevated)',
                borderColor: 'var(--vb-line)',
                color: 'var(--vb-text)',
              }}
            />
          </div>

          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setPoModalOpen(false);
                setEditingPoId(null);
              }}
              className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
            >
              Cancel
            </button>
            {!editingPoId && (
              <button
                type="button"
                disabled={poBusy}
                onClick={() => void submitPoForm(true)}
                className="px-4 py-2 rounded-full border text-xs font-semibold cursor-pointer disabled:opacity-50"
                style={{ borderColor: 'var(--vb-line-gold)', color: 'var(--vb-gold)' }}
              >
                Save Draft
              </button>
            )}
            <button
              type="submit"
              disabled={poBusy || (!editingPoId && selectedReqIds.length === 0 && !(sourceReq?.id || selectedReqId))}
              className="px-5 py-2 text-xs vb-btn-primary cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {poBusy ? 'Submitting...' : 'Submit to Finance (Step 4)'}
            </button>
          </div>
        </form>
      </ModalShell>

      {/* Record GRN Modal */}
      <ModalShell
        open={Boolean(grnPo)}
        onClose={() => setGrnPo(null)}
        title={`Record Goods Received — ${grnPo?.poNumber ?? ''}`}
        subtitle="Verifies weight, increases Store stock, creates batch + expiry, and logs supplier payable."
      >
        <form onSubmit={handleGrnSubmit} className="space-y-4">
          {grnError && (
            <div
              className="p-3 rounded-xl border text-xs"
              style={{
                backgroundColor: 'var(--vb-danger-soft)',
                borderColor: 'var(--vb-danger)',
                color: 'var(--vb-danger)',
              }}
            >
              {grnError}
            </div>
          )}

          {grnPo && grnLineRows.length > 0 && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="block text-xs font-bold">
                  All LPO Product Lines (Recorded Together on 1 Combined GRN Sheet)
                </label>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => setGrnLineRows(buildGrnRowsForPo(grnPo))}
                    className="px-2 py-0.5 rounded-md border text-[11px] font-bold cursor-pointer"
                    style={{ borderColor: 'var(--vb-line-gold)', color: 'var(--vb-gold)' }}
                  >
                    Fill All Remaining
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setGrnLineRows((prev) =>
                        prev.map((l) => ({ ...l, receivedKg: 0, acceptedKg: 0, rejectedKg: 0 }))
                      )
                    }
                    className="px-2 py-0.5 rounded-md border text-[11px] font-bold cursor-pointer"
                    style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text-muted)' }}
                  >
                    Zero All
                  </button>
                </div>
              </div>
              <div className="rounded-xl border overflow-x-auto" style={{ borderColor: 'var(--vb-line)' }}>
                <table className="w-full text-xs">
                  <thead style={{ backgroundColor: 'var(--vb-bg-elevated)' }}>
                    <tr>
                      <th className="text-left p-2 font-bold">Product</th>
                      <th className="text-right p-2 font-bold">Due</th>
                      <th className="text-right p-2 font-bold">Rec (kg)</th>
                      <th className="text-right p-2 font-bold">Acc (kg)</th>
                      <th className="text-right p-2 font-bold">Rej (kg)</th>
                      <th className="text-right p-2 font-bold">Pieces</th>
                      <th className="text-right p-2 font-bold">Price / kg</th>
                      <th className="text-right p-2 font-bold">Value</th>
                    </tr>
                  </thead>
                  <tbody>
                    {grnLineRows.map((ln, idx) => {
                      const prod = getProduct(ln.productId);
                      const rem = Math.max(0, Number((ln.orderedKg - ln.alreadyReceivedKg).toFixed(2)));
                      const val = Math.round(ln.acceptedKg * ln.unitCostPerKg);
                      return (
                        <tr key={ln.poItemId || `${ln.productId}-${idx}`} className="border-t" style={{ borderColor: 'var(--vb-line)' }}>
                          <td className="p-2">
                            <p className="font-bold">{prod?.name ?? ln.productId}</p>
                            <p className="text-[11px]" style={{ color: 'var(--vb-text-muted)' }}>
                              Ordered {formatKg(ln.orderedKg)} · Prev {formatKg(ln.alreadyReceivedKg)}
                            </p>
                          </td>
                          <td className="p-2 text-right font-bold tabular-nums">{formatKg(rem)}</td>
                          <td className="p-2 text-right">
                            <input
                              type="number"
                              min={0}
                              step="0.5"
                              value={ln.receivedKg}
                              onChange={(e) => {
                                const next = Math.max(0, Number(e.target.value));
                                setGrnLineRows((prev) =>
                                  prev.map((row, rIdx) =>
                                    rIdx === idx
                                      ? {
                                          ...row,
                                          receivedKg: next,
                                          acceptedKg: Math.max(0, Number((next - row.rejectedKg).toFixed(2))),
                                        }
                                      : row
                                  )
                                );
                              }}
                              className="w-18 px-1.5 py-1 rounded-lg border text-right tabular-nums"
                              style={{ backgroundColor: 'var(--vb-bg-elevated)', borderColor: 'var(--vb-line)', color: 'var(--vb-text)' }}
                            />
                          </td>
                          <td className="p-2 text-right">
                            <input
                              type="number"
                              min={0}
                              step="0.5"
                              value={ln.acceptedKg}
                              onChange={(e) => {
                                const acc = Math.max(0, Number(e.target.value));
                                setGrnLineRows((prev) =>
                                  prev.map((row, rIdx) =>
                                    rIdx === idx
                                      ? {
                                          ...row,
                                          acceptedKg: acc,
                                          rejectedKg: Math.max(0, Number((row.receivedKg - acc).toFixed(2))),
                                        }
                                      : row
                                  )
                                );
                              }}
                              className="w-18 px-1.5 py-1 rounded-lg border text-right tabular-nums font-bold"
                              style={{ backgroundColor: 'var(--vb-bg-elevated)', borderColor: 'var(--vb-line)', color: 'var(--vb-success)' }}
                            />
                          </td>
                          <td className="p-2 text-right">
                            <input
                              type="number"
                              min={0}
                              step="0.5"
                              value={ln.rejectedKg}
                              onChange={(e) => {
                                const rej = Math.max(0, Number(e.target.value));
                                setGrnLineRows((prev) =>
                                  prev.map((row, rIdx) =>
                                    rIdx === idx
                                      ? {
                                          ...row,
                                          rejectedKg: rej,
                                          acceptedKg: Math.max(0, Number((row.receivedKg - rej).toFixed(2))),
                                        }
                                      : row
                                  )
                                );
                              }}
                              className="w-18 px-1.5 py-1 rounded-lg border text-right tabular-nums"
                              style={{ backgroundColor: 'var(--vb-bg-elevated)', borderColor: 'var(--vb-line)', color: 'var(--vb-danger)' }}
                            />
                          </td>
                          <td className="p-2 text-right">
                            <input
                              type="number"
                              min={0}
                              step="1"
                              value={ln.acceptedPieces}
                              onChange={(e) => {
                                const pcs = Math.max(0, Math.round(Number(e.target.value) || 0));
                                setGrnLineRows((prev) =>
                                  prev.map((row, rIdx) =>
                                    rIdx === idx ? { ...row, acceptedPieces: pcs } : row
                                  )
                                );
                              }}
                              className="w-14 px-1.5 py-1 rounded-lg border text-right tabular-nums"
                              style={{ backgroundColor: 'var(--vb-bg-elevated)', borderColor: 'var(--vb-line)', color: 'var(--vb-text)' }}
                            />
                          </td>
                          <td className="p-2 text-right">
                            <input
                              type="number"
                              min={1}
                              step="1"
                              value={ln.unitCostPerKg}
                              onChange={(e) => {
                                const cost = Math.max(0, Number(e.target.value));
                                setGrnLineRows((prev) =>
                                  prev.map((row, rIdx) =>
                                    rIdx === idx ? { ...row, unitCostPerKg: cost } : row
                                  )
                                );
                              }}
                              className="w-20 px-1.5 py-1 rounded-lg border text-right tabular-nums font-bold"
                              style={{ backgroundColor: 'var(--vb-bg-elevated)', borderColor: 'var(--vb-line-gold)', color: 'var(--vb-gold)' }}
                            />
                          </td>
                          <td className="p-2 text-right font-bold tabular-nums">{formatKes(val)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="flex flex-wrap justify-between gap-2 px-3 py-2 rounded-xl border text-xs font-bold" style={{ backgroundColor: 'var(--vb-bg-elevated)', borderColor: 'var(--vb-line)' }}>
                <span>Received: {formatKg(grnLineRows.reduce((s, l) => s + l.receivedKg, 0))}</span>
                <span style={{ color: 'var(--vb-success)' }}>Accepted: {formatKg(grnLineRows.reduce((s, l) => s + l.acceptedKg, 0))}</span>
                <span style={{ color: 'var(--vb-danger)' }}>Rejected: {formatKg(grnLineRows.reduce((s, l) => s + l.rejectedKg, 0))}</span>
                <span style={{ color: 'var(--vb-gold)' }}>Total Value: {formatKes(grnLineRows.reduce((s, l) => s + Math.round(l.acceptedKg * l.unitCostPerKg), 0))}</span>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Target Storage Bay</label>
              <select
                value={effectiveColdRoomId}
                onChange={(e) => setColdRoomId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              >
                {activeColdRooms.map((cr) => (
                  <option key={cr.id} value={cr.id}>
                    {cr.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Delivery Date</label>
              <input
                type="date"
                value={grnReceivedDate}
                onChange={(e) => setGrnReceivedDate(e.target.value)}
                required
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Delivery Note Number</label>
              <input
                type="text"
                value={grnDeliveryNoteNumber}
                onChange={(e) => setGrnDeliveryNoteNumber(e.target.value)}
                placeholder="e.g. DN-2027-014"
                required
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Condition</label>
              <select
                value={grnCondition}
                onChange={(e) => setGrnCondition(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              >
                <option value="Fresh / Good">Fresh / Good</option>
                <option value="Chilled OK">Chilled OK</option>
                <option value="Partial Trim / Damage">Partial Trim / Damage</option>
                <option value="Rejected Load">Rejected Load</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Quality Grade</label>
              <select
                value={qualityGrade}
                onChange={(e) =>
                  setQualityGrade(e.target.value as 'Prime A' | 'Choice B' | 'Standard')
                }
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              >
                <option value="Prime A">Prime A</option>
                <option value="Choice B">Choice B</option>
                <option value="Standard">Standard</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Batch Expiry Date</label>
              <input
                type="date"
                value={expiryDate}
                onChange={(e) => setExpiryDate(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              />
            </div>

            <div className="flex items-end pb-2">
              <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={qualityPassed}
                  onChange={(e) => setQualityPassed(e.target.checked)}
                />
                Hygiene &amp; Veterinary Inspection Passed
              </label>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold mb-1">Condition / Intake Notes (optional)</label>
              <input
                type="text"
                value={grnConditionNotes}
                onChange={(e) => setGrnConditionNotes(e.target.value)}
                placeholder="Note short delivery, trim loss, or seal observation"
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setGrnPo(null)}
              className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={grnBusy}
              className="px-5 py-2 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Truck className="w-3.5 h-3.5" />
              {grnBusy ? 'Stocking...' : 'Confirm GRN & Stock Batch'}
            </button>
          </div>
        </form>
      </ModalShell>

      {/* Onboard Supplier Modal */}
      <ModalShell
        open={supplierModalOpen}
        onClose={() => setSupplierModalOpen(false)}
        title="Onboard Abattoir / Farm Supplier"
        subtitle="Registers a verified supplier for Purchase Orders and payable ledger tracking."
      >
        <form onSubmit={handleSupplierSubmit} className="space-y-4">
          {supError && (
            <div
              className="p-3 rounded-xl border text-xs"
              style={{
                backgroundColor: 'var(--vb-danger-soft)',
                borderColor: 'var(--vb-danger)',
                color: 'var(--vb-danger)',
              }}
            >
              {supError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold mb-1">Supplier / Abattoir Name</label>
              <input
                type="text"
                required
                value={supName}
                onChange={(e) => setSupName(e.target.value)}
                placeholder="e.g. Narok Highland Abattoir Ltd"
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Region / Corridor</label>
              <input
                type="text"
                required
                value={supRegion}
                onChange={(e) => setSupRegion(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Supply Specialty</label>
              <input
                type="text"
                required
                value={supSpecialty}
                onChange={(e) => setSupSpecialty(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Dispatch Phone</label>
              <input
                type="text"
                required
                value={supPhone}
                onChange={(e) => setSupPhone(e.target.value)}
                placeholder="+254 722 000 000"
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">KRA PIN (optional)</label>
              <input
                type="text"
                value={supKraPin}
                onChange={(e) => setSupKraPin(e.target.value.toUpperCase())}
                placeholder="P051..."
                className="w-full px-3 py-2 rounded-xl border text-sm font-mono"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setSupplierModalOpen(false)}
              className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={supBusy}
              className="px-5 py-2 text-xs vb-btn-primary cursor-pointer disabled:opacity-50"
            >
              {supBusy ? 'Saving...' : 'Save Supplier'}
            </button>
          </div>
        </form>
      </ModalShell>

      {/* Send Back / Reject Requisition Modal */}
      <ModalShell
        open={Boolean(rejectReq)}
        onClose={() => setRejectReq(null)}
        title={
          rejectReq?.decision === 'SENT_BACK'
            ? `Send Back Request to Fix · ${rejectReq.req.reqNumber}`
            : `Reject Request · ${rejectReq?.req.reqNumber ?? ''}`
        }
        subtitle="Write a clear plain reason so Store knows exactly what to fix."
        maxWidthClass="max-w-md"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!rejectReq) return;
            setRejectReqError(null);
            if (rejectReqReason.trim().length < 3) {
              setRejectReqError('Please write a reason (at least 3 letters) so Store knows what to fix.');
              return;
            }
            setReqActionBusyId(rejectReq.req.id);
            try {
              const res = await decideRequisition(
                rejectReq.req.id,
                rejectReq.decision,
                rejectReqReason.trim()
              );
              if (!res.ok) {
                setRejectReqError(res.message);
                return;
              }
              setRejectReq(null);
              setRejectReqReason('');
            } finally {
              setReqActionBusyId(null);
            }
          }}
          className="space-y-4"
        >
          {rejectReqError && (
            <div
              className="p-3 rounded-xl border text-xs"
              style={{
                backgroundColor: 'var(--vb-danger-soft)',
                borderColor: 'var(--vb-danger)',
                color: 'var(--vb-danger)',
              }}
            >
              {rejectReqError}
            </div>
          )}
          <div>
            <label className="block text-xs font-semibold mb-1">Reason (Required)</label>
            <textarea
              rows={3}
              required
              value={rejectReqReason}
              onChange={(e) => setRejectReqReason(e.target.value)}
              placeholder="Write in plain words what Store needs to fix..."
              className="w-full vb-input text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setRejectReq(null)}
              className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={reqActionBusyId === rejectReq?.req.id}
              className="px-5 py-2 text-xs rounded-full font-semibold cursor-pointer disabled:opacity-50"
              style={{
                backgroundColor:
                  rejectReq?.decision === 'SENT_BACK' ? 'var(--vb-warning)' : 'var(--vb-danger)',
                color: '#fff',
              }}
            >
              {rejectReq?.decision === 'SENT_BACK' ? 'Send back to Store' : 'Confirm Reject & Return'}
            </button>
          </div>
        </form>
      </ModalShell>

      {/* Send Back / Reject LPO Modal (Mandatory Reason) */}
      <ModalShell
        open={Boolean(rejectPo)}
        onClose={() => setRejectPo(null)}
        title={
          rejectPo?.decision === 'SENT_BACK'
            ? `Send Back Order to Fix — ${rejectPo.po.poNumber}`
            : `Reject Supplier Order — ${rejectPo?.po.poNumber ?? ''}`
        }
        subtitle="Write a clear plain reason so Procurement knows what to fix."
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!rejectPo) return;
            if (rejectPoReason.trim().length < 3) {
              setRejectPoError('Please write at least 3 letters explaining what to fix.');
              return;
            }
            setPoActionBusyId(rejectPo.po.id);
            setRejectPoError(null);
            try {
              const res = await decidePurchaseOrder(
                rejectPo.po.id,
                rejectPo.decision,
                rejectPoReason.trim()
              );
              if (!res.ok) {
                setRejectPoError(res.message);
                return;
              }
              setRejectPo(null);
              setRejectPoReason('');
            } finally {
              setPoActionBusyId(null);
            }
          }}
          className="space-y-4"
        >
          {rejectPoError && (
            <div
              className="p-3 rounded-xl border text-xs"
              style={{
                backgroundColor: 'var(--vb-danger-soft)',
                borderColor: 'var(--vb-danger)',
                color: 'var(--vb-danger)',
              }}
            >
              {rejectPoError}
            </div>
          )}
          <div>
            <label className="block text-xs font-semibold mb-1">Reason (Required)</label>
            <textarea
              rows={3}
              required
              value={rejectPoReason}
              onChange={(e) => setRejectPoReason(e.target.value)}
              placeholder="e.g. Price per kg is too high — reduce to KSh 490/kg and resend"
              className="w-full vb-input text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setRejectPo(null)}
              className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={poActionBusyId === rejectPo?.po.id}
              className="px-5 py-2 text-xs rounded-full font-semibold cursor-pointer disabled:opacity-50"
              style={{
                backgroundColor:
                  rejectPo?.decision === 'SENT_BACK' ? 'var(--vb-warning)' : 'var(--vb-danger)',
                color: '#fff',
              }}
            >
              {rejectPo?.decision === 'SENT_BACK' ? 'Send back to Procurement' : 'Confirm Reject & Return'}
            </button>
          </div>
        </form>
      </ModalShell>

      {/* Send Approved LPO to Supplier Modal */}
      <ModalShell
        open={Boolean(sendPoTarget)}
        onClose={() => setSendPoTarget(null)}
        title={`Dispatch Approved LPO — ${sendPoTarget?.poNumber ?? ''}`}
        subtitle="Logs dispatch channel & time, and alerts Store to expect incoming supplier stock."
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!sendPoTarget) return;
            setPoActionBusyId(sendPoTarget.id);
            setSendError(null);
            try {
              const res = await sendPoToSupplier(
                sendPoTarget.id,
                sendChannel,
                sendSupplierId || undefined
              );
              if (!res.ok) {
                setSendError(res.message);
                return;
              }
              setSendPoTarget(null);
            } finally {
              setPoActionBusyId(null);
            }
          }}
          className="space-y-4"
        >
          {sendError && (
            <div
              className="p-3 rounded-xl border text-xs"
              style={{
                backgroundColor: 'var(--vb-danger-soft)',
                borderColor: 'var(--vb-danger)',
                color: 'var(--vb-danger)',
              }}
            >
              {sendError}
            </div>
          )}
          {sendSupplierId && (
            <div className="p-2.5 rounded-xl border text-xs font-semibold" style={{ backgroundColor: 'var(--vb-bg-elevated)', borderColor: 'var(--vb-line-gold)' }}>
              Sending section for <strong>{getSupplier(sendSupplierId)?.name ?? sendSupplierId}</strong> only (other suppliers&apos; prices remain private).
            </div>
          )}
          <div>
            <label className="block text-xs font-semibold mb-1">Supplier Dispatch Channel</label>
            <select
              value={sendChannel}
              onChange={(e) =>
                setSendChannel(e.target.value as 'WhatsApp' | 'Email' | 'Printed Hand-off')
              }
              className="w-full px-3 py-2 rounded-xl border text-sm"
              style={{
                backgroundColor: 'var(--vb-bg-elevated)',
                borderColor: 'var(--vb-line)',
                color: 'var(--vb-text)',
              }}
            >
              <option value="WhatsApp">WhatsApp</option>
              <option value="Email">Email</option>
              <option value="Printed Hand-off">Printed Hand-off</option>
            </select>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setSendPoTarget(null)}
              className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={poActionBusyId === sendPoTarget?.id}
              className="px-5 py-2 text-xs vb-btn-primary cursor-pointer disabled:opacity-50"
            >
              Mark Sent &amp; Notify Store
            </button>
          </div>
        </form>
      </ModalShell>

      {/* Upload Supplier Invoice Modal */}
      <ModalShell
        open={Boolean(invoicePoTarget)}
        onClose={() => setInvoicePoTarget(null)}
        title={`Upload Supplier Invoice — ${invoicePoTarget?.poNumber ?? ''}`}
        subtitle="Attaches the supplier invoice document and sends it to Finance & Accounts for payment approval."
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!invoicePoTarget || invBusy) return;
            setInvError(null);
            if (!invRef.trim() || invAmountKes <= 0) {
              setInvError('Enter supplier invoice number and positive amount.');
              return;
            }
            setInvBusy(true);
            try {
              const res = await uploadSupplierInvoice({
                poId: invoicePoTarget.id,
                supplierInvoiceRef: invRef.trim(),
                amountKes: invAmountKes,
                invoiceDate: invDate,
                dueDate: invDueDate || undefined,
                notes: invNotes.trim() || undefined,
                submitNow: true,
                ...(invFileMeta ?? {}),
              });
              if (!res.ok) {
                setInvError(res.message);
                return;
              }
              setInvoicePoTarget(null);
            } finally {
              setInvBusy(false);
            }
          }}
          className="space-y-4"
        >
          {invError && (
            <div
              className="p-3 rounded-xl border text-xs"
              style={{
                backgroundColor: 'var(--vb-danger-soft)',
                borderColor: 'var(--vb-danger)',
                color: 'var(--vb-danger)',
              }}
            >
              {invError}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Supplier Invoice Ref #</label>
              <input
                type="text"
                required
                value={invRef}
                onChange={(e) => setInvRef(e.target.value)}
                placeholder="e.g. ABT-INV-2026-441"
                className="w-full vb-input text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Invoice Amount (KSh)</label>
              <input
                type="number"
                min={1}
                required
                value={invAmountKes}
                onChange={(e) => setInvAmountKes(Number(e.target.value))}
                className="w-full vb-input text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Invoice Date</label>
              <input
                type="date"
                required
                value={invDate}
                onChange={(e) => setInvDate(e.target.value)}
                className="w-full vb-input text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Due Date (Optional)</label>
              <input
                type="date"
                value={invDueDate}
                onChange={(e) => setInvDueDate(e.target.value)}
                className="w-full vb-input text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">
              Invoice Attachment (PDF / PNG / JPEG / WebP, max 5 MB)
            </label>
            <input
              type="file"
              accept=".pdf,image/png,image/jpeg,image/webp"
              onChange={(e) => handleInvoiceFileSelect(e.target.files?.[0])}
              className="w-full text-xs"
            />
            {invFileMeta && (
              <p className="text-[11px] mt-1" style={{ color: 'var(--vb-success)' }}>
                Attached: {invFileMeta.fileName} ({Math.round(invFileMeta.fileSizeBytes / 1024)} KB)
              </p>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">Verification Notes</label>
            <input
              type="text"
              value={invNotes}
              onChange={(e) => setInvNotes(e.target.value)}
              placeholder="e.g. Matches approved LPO pricing and weighbridge slip"
              className="w-full vb-input text-sm"
            />
          </div>

          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() => setInvoicePoTarget(null)}
              className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={invBusy}
              onClick={async () => {
                if (!invoicePoTarget || invBusy) return;
                if (!invRef.trim() || invAmountKes <= 0) {
                  setInvError('Enter supplier invoice number and positive amount.');
                  return;
                }
                setInvBusy(true);
                try {
                  const res = await uploadSupplierInvoice({
                    poId: invoicePoTarget.id,
                    supplierInvoiceRef: invRef.trim(),
                    amountKes: invAmountKes,
                    invoiceDate: invDate,
                    dueDate: invDueDate || undefined,
                    notes: invNotes.trim() || undefined,
                    submitNow: false,
                    ...(invFileMeta ?? {}),
                  });
                  if (!res.ok) {
                    setInvError(res.message);
                    return;
                  }
                  setInvoicePoTarget(null);
                } finally {
                  setInvBusy(false);
                }
              }}
              className="px-4 py-2 rounded-full border text-xs font-semibold cursor-pointer disabled:opacity-50"
              style={{ borderColor: 'var(--vb-line-gold)', color: 'var(--vb-gold)' }}
            >
              Save Draft
            </button>
            <button
              type="submit"
              disabled={invBusy}
              className="px-5 py-2 text-xs vb-btn-primary cursor-pointer disabled:opacity-50"
            >
              {invBusy ? 'Uploading...' : 'Send for Payment Approval'}
            </button>
          </div>
        </form>
      </ModalShell>

      {/* Send Back / Reject Supplier Invoice Modal */}
      <ModalShell
        open={Boolean(rejectInv)}
        onClose={() => setRejectInv(null)}
        title={
          rejectInv?.decision === 'SENT_BACK'
            ? `Send Back Supplier Bill — ${rejectInv.inv.voucherNumber}`
            : `Reject Supplier Bill — ${rejectInv?.inv.voucherNumber ?? ''}`
        }
        subtitle="Write a clear plain reason so Procurement knows what to fix."
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!rejectInv) return;
            if (rejectInvReason.trim().length < 3) {
              setRejectInvError('Please write at least 3 letters explaining what to fix.');
              return;
            }
            setInvActionBusyId(rejectInv.inv.id);
            setRejectInvError(null);
            try {
              const res = await decideSupplierInvoice(
                rejectInv.inv.id,
                rejectInv.decision,
                rejectInvReason.trim()
              );
              if (!res.ok) {
                setRejectInvError(res.message);
                return;
              }
              setRejectInv(null);
              setRejectInvReason('');
            } finally {
              setInvActionBusyId(null);
            }
          }}
          className="space-y-4"
        >
          {rejectInvError && (
            <div
              className="p-3 rounded-xl border text-xs"
              style={{
                backgroundColor: 'var(--vb-danger-soft)',
                borderColor: 'var(--vb-danger)',
                color: 'var(--vb-danger)',
              }}
            >
              {rejectInvError}
            </div>
          )}
          <div>
            <label className="block text-xs font-semibold mb-1">Reason (Required)</label>
            <textarea
              rows={3}
              required
              value={rejectInvReason}
              onChange={(e) => setRejectInvReason(e.target.value)}
              placeholder="e.g. Amount does not match the order — fix and send again"
              className="w-full vb-input text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setRejectInv(null)}
              className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={invActionBusyId === rejectInv?.inv.id}
              className="px-5 py-2 text-xs rounded-full font-semibold cursor-pointer disabled:opacity-50"
              style={{
                backgroundColor:
                  rejectInv?.decision === 'SENT_BACK' ? 'var(--vb-warning)' : 'var(--vb-danger)',
                color: '#fff',
              }}
            >
              {rejectInv?.decision === 'SENT_BACK'
                ? 'Send back to Procurement'
                : 'Confirm Reject & Return'}
            </button>
          </div>
        </form>
      </ModalShell>

      {/* Pay Approved Supplier Invoice Modal (Dropdown: Outside System OR Cash Account Request) */}
      <ModalShell
        open={Boolean(payInvTarget)}
        onClose={() => setPayInvTarget(null)}
        title={`Pay Supplier Bill — ${payInvTarget?.voucherNumber ?? ''}`}
        subtitle="Choose 'Paid Outside System' to record immediately without touching app accounts, or choose a Cash Account for Director approval."
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!payInvTarget || payInvBusy) return;
            setPayInvError(null);
            const remainingInv = Math.max(0, payInvTarget.amountKes - (payInvTarget.paidKes ?? 0));
            if (payInvAmountKes <= 0 || payInvAmountKes > remainingInv + 0.01) {
              setPayInvError(`Enter an amount between KSh 1 and ${formatKes(remainingInv)}.`);
              return;
            }
            if (payInvRef.trim().length < 2) {
              setPayInvError('Enter the M-Pesa code, bank reference, or voucher number.');
              return;
            }
            setPayInvBusy(true);
            try {
              if (payInvSource === 'EXTERNAL') {
                const res = await recordSupplierPayment({
                  poId: payInvTarget.poId,
                  sourceType: 'EXTERNAL',
                  amountKes: payInvAmountKes,
                  paymentDate: payInvDate,
                  paymentMethod: payInvMethod,
                  paymentReference: payInvRef.trim(),
                  supplierInvoiceId: payInvTarget.id,
                  notes: payInvNote.trim() || `Bill ${payInvTarget.supplierInvoiceRef}`,
                });
                if (!res.ok) {
                  setPayInvError(res.message);
                  return;
                }
                setPayInvTarget(null);
                return;
              }

              const chosenAcc = cashSummary?.accounts?.find((a) => a.id === payInvSource);
              if (!chosenAcc) {
                setPayInvError('Select a valid source account.');
                return;
              }
              if (payInvAmountKes > chosenAcc.balanceKes + 0.01) {
                setPayInvError(
                  `${chosenAcc.name} (${formatKes(chosenAcc.balanceKes)}) cannot cover ${formatKes(payInvAmountKes)}.`
                );
                return;
              }
              const sup = getSupplier(payInvTarget.supplierId);
              const res = await createMoneyRequest({
                requestType: 'SUPPLIER_PAYMENT',
                sourceAccountId: chosenAcc.id,
                amountKes: payInvAmountKes,
                paymentDate: payInvDate,
                supplierInvoiceId: payInvTarget.id,
                purchaseOrderId: payInvTarget.poId,
                payeeName: sup?.name ?? 'Supplier',
                paymentMethod: payInvMethod,
                paymentReference: payInvRef.trim(),
                reason: payInvNote.trim() || `Pay supplier bill ${payInvTarget.supplierInvoiceRef}`,
              });
              if (!res.ok) {
                setPayInvError(res.message);
                return;
              }
              setPayInvTarget(null);
            } finally {
              setPayInvBusy(false);
            }
          }}
          className="space-y-4"
        >
          {payInvError && (
            <div
              className="p-3 rounded-xl border text-xs"
              style={{
                backgroundColor: 'var(--vb-danger-soft)',
                borderColor: 'var(--vb-danger)',
                color: 'var(--vb-danger)',
              }}
            >
              {payInvError}
            </div>
          )}

          <div
            className="p-3 rounded-xl border text-xs flex justify-between"
            style={{ backgroundColor: 'var(--vb-bg-elevated)', borderColor: 'var(--vb-line)' }}
          >
            <span>Supplier Ref: <strong>{payInvTarget?.supplierInvoiceRef}</strong></span>
            <span>
              Remaining:{' '}
              <strong style={{ color: 'var(--vb-gold)' }}>
                {formatKes(Math.max(0, (payInvTarget?.amountKes ?? 0) - (payInvTarget?.paidKes ?? 0)))}
              </strong>
            </span>
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">Money Source</label>
            <select
              value={payInvSource}
              onChange={(e) => {
                const chosenId = e.target.value;
                setPayInvSource(chosenId);
                if (chosenId !== 'EXTERNAL') {
                  const acc = cashSummary?.accounts?.find((a) => a.id === chosenId);
                  if (acc?.accountType === 'MPESA') setPayInvMethod('MPESA');
                  else if (acc?.accountType === 'CASH') setPayInvMethod('CASH');
                  else setPayInvMethod('BANK');
                }
              }}
              className="w-full vb-input text-sm"
            >
              <option value="EXTERNAL">Paid Outside System (do not change app cash accounts)</option>
              {(cashSummary?.accounts ?? [])
                .filter((acc) => acc.code !== 'LPO-BUDGET')
                .map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name} ({formatKes(acc.balanceKes)} available — needs Director approval)
                  </option>
                ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Amount Paid (KSh)</label>
              <input
                type="number"
                min={1}
                step="0.01"
                required
                value={payInvAmountKes || ''}
                onChange={(e) => setPayInvAmountKes(Number(e.target.value))}
                className="w-full vb-input text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Payment Date</label>
              <input
                type="date"
                required
                value={payInvDate}
                onChange={(e) => setPayInvDate(e.target.value)}
                className="w-full vb-input text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Method</label>
              <select
                value={payInvMethod}
                onChange={(e) => setPayInvMethod(e.target.value as 'BANK' | 'MPESA' | 'CASH')}
                className="w-full vb-input text-sm"
              >
                <option value="MPESA">M-Pesa Paybill / Till</option>
                <option value="BANK">Bank EFT / RTGS</option>
                <option value="CASH">Cash Safe</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">M-Pesa / Bank Reference</label>
              <input
                type="text"
                required
                value={payInvRef}
                onChange={(e) => setPayInvRef(e.target.value)}
                placeholder="e.g. UB91KXYZ or KCB-EFT-9104"
                className="w-full vb-input text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">Payment Note (Optional)</label>
            <input
              type="text"
              value={payInvNote}
              onChange={(e) => setPayInvNote(e.target.value)}
              placeholder="e.g. Part or full settlement per supplier statement"
              className="w-full vb-input text-sm"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setPayInvTarget(null)}
              className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={payInvBusy}
              className="px-5 py-2 text-xs vb-btn-primary cursor-pointer disabled:opacity-50"
            >
              {payInvBusy
                ? 'Saving...'
                : payInvSource === 'EXTERNAL'
                  ? 'Record Outside Payment'
                  : 'Submit for Director Approval'}
            </button>
          </div>
        </form>
      </ModalShell>

      {/* Add Funds to LPO Budget Modal (returns seamlessly to the same LPO!) */}
      <ModalShell
        open={lpoTopUpOpen}
        onClose={() => setLpoTopUpOpen(false)}
        title="Request Top-Up for LPO Budget Account"
        subtitle="Step 1 of 3: Finance requests -> Step 2: Director approves -> Step 3: Finance executes. LPO Budget stays unchanged until approved & executed."
        maxWidthClass="max-w-md"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (lpoTopUpBusy) return;
            setLpoTopUpError(null);
            const nonLpo = (cashSummary?.accounts ?? []).filter((a) => a.code !== 'LPO-BUDGET');
            const srcId = resolveOptionId(lpoTopUpSourceId, nonLpo);
            const srcAcc = nonLpo.find((a) => a.id === srcId);
            if (!srcAcc || lpoTopUpAmount <= 0 || lpoTopUpReason.trim().length < 3) {
              setLpoTopUpError('Select source account, enter positive amount, and write reason.');
              return;
            }
            if (lpoTopUpAmount > srcAcc.balanceKes + 0.01) {
              setLpoTopUpError(
                `Transfer amount (${formatKes(lpoTopUpAmount)}) cannot exceed ${srcAcc.name} balance (${formatKes(srcAcc.balanceKes)}).`
              );
              return;
            }
            setLpoTopUpBusy(true);
            try {
              const res = await createMoneyRequest({
                requestType: 'LPO_TOPUP',
                sourceAccountId: srcAcc.id,
                amountKes: lpoTopUpAmount,
                reason: lpoTopUpReason.trim(),
                ...(lpoTopUpReturnPoId ? { purchaseOrderId: lpoTopUpReturnPoId } : {}),
              });
              if (!res.ok) {
                setLpoTopUpError(res.message);
                return;
              }
              setLpoTopUpOpen(false);
              if (lpoTopUpReturnPoId) {
                setHighlightedId(lpoTopUpReturnPoId);
                window.setTimeout(() => {
                  document
                    .getElementById(`po-card-${lpoTopUpReturnPoId}`)
                    ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                }, 60);
              }
            } finally {
              setLpoTopUpBusy(false);
            }
          }}
          className="space-y-4"
        >
          {lpoTopUpError && (
            <div
              className="p-3 rounded-xl border text-xs"
              style={{
                backgroundColor: 'var(--vb-danger-soft)',
                borderColor: 'var(--vb-danger)',
                color: 'var(--vb-danger)',
              }}
            >
              {lpoTopUpError}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold mb-1">Source Account (Bank / M-Pesa / Cash)</label>
            <select
              value={lpoTopUpSourceId}
              onChange={(e) => setLpoTopUpSourceId(e.target.value)}
              className="w-full vb-input text-sm"
            >
              {(cashSummary?.accounts ?? [])
                .filter((a) => a.code !== 'LPO-BUDGET')
                .map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name} ({formatKes(acc.balanceKes)} available)
                  </option>
                ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">Top-Up Amount (KSh)</label>
            <input
              type="number"
              min={1}
              step="1"
              required
              value={lpoTopUpAmount || ''}
              onChange={(e) => setLpoTopUpAmount(Number(e.target.value))}
              className="w-full vb-input text-sm tabular-nums"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">Reason / Reference</label>
            <input
              type="text"
              required
              minLength={3}
              value={lpoTopUpReason}
              onChange={(e) => setLpoTopUpReason(e.target.value)}
              className="w-full vb-input text-sm"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setLpoTopUpOpen(false)}
              className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
            >
              Back to LPO
            </button>
            <button
              type="submit"
              disabled={lpoTopUpBusy}
              className="px-5 py-2 text-xs vb-btn-primary cursor-pointer disabled:opacity-50"
            >
              {lpoTopUpBusy ? 'Submitting Request...' : 'Submit Top-Up Request & Return to LPO'}
            </button>
          </div>
        </form>
      </ModalShell>

      {/* Director / Manager Remove or Deactivate Supplier Modal */}
      <ModalShell
        open={Boolean(supManageTarget)}
        onClose={() => setSupManageTarget(null)}
        title={
          supManageTarget?.mode === 'reactivate'
            ? `Reactivate Supplier — ${supManageTarget.supplier.name}`
            : supManageTarget?.mode === 'deactivate'
              ? `Deactivate Supplier — ${supManageTarget.supplier.name}`
              : `Remove Supplier — ${supManageTarget?.supplier.name ?? ''}`
        }
        subtitle={
          supManageTarget?.mode === 'reactivate'
            ? 'Makes this supplier available again for new Purchase Orders.'
            : supManageTarget?.mode === 'deactivate'
              ? 'Hides this supplier from new Purchase Orders while keeping all past LPOs and bills intact.'
              : 'Deletes the supplier permanently if no LPOs or bills exist; otherwise safely deactivates them so history stays intact.'
        }
        maxWidthClass="max-w-md"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!supManageTarget || supManageBusy) return;
            setSupManageError(null);
            setSupManageBusy(true);
            try {
              const res =
                supManageTarget.mode === 'remove'
                  ? await removeSupplier(supManageTarget.supplier.id, supManageReason)
                  : await toggleSupplierStatus(
                    supManageTarget.supplier.id,
                    supManageTarget.mode === 'reactivate',
                    supManageReason
                  );
              if (!res.ok) {
                setSupManageError(res.message);
                return;
              }
              setSupManageTarget(null);
              setSupManageReason('');
            } finally {
              setSupManageBusy(false);
            }
          }}
          className="space-y-4"
        >
          {supManageError && (
            <div
              className="p-3 rounded-xl border text-xs"
              style={{
                backgroundColor: 'var(--vb-danger-soft)',
                borderColor: 'var(--vb-danger)',
                color: 'var(--vb-danger)',
              }}
            >
              {supManageError}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold mb-1">Reason (Optional — Logged in Audit Trail)</label>
            <input
              type="text"
              maxLength={300}
              value={supManageReason}
              onChange={(e) => setSupManageReason(e.target.value)}
              placeholder={
                supManageTarget?.mode === 'reactivate'
                  ? 'e.g. Resumed livestock supply contract'
                  : 'e.g. No longer supplying or entered in error'
              }
              className="w-full vb-input text-sm"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setSupManageTarget(null)}
              className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={supManageBusy}
              className="px-5 py-2 text-xs rounded-full font-semibold cursor-pointer disabled:opacity-50"
              style={{
                backgroundColor:
                  supManageTarget?.mode === 'reactivate'
                    ? 'var(--vb-success)'
                    : supManageTarget?.mode === 'deactivate'
                      ? 'var(--vb-warning)'
                      : 'var(--vb-danger)',
                color: '#fff',
              }}
            >
              {supManageBusy
                ? 'Saving...'
                : supManageTarget?.mode === 'reactivate'
                  ? 'Confirm Reactivate'
                  : supManageTarget?.mode === 'deactivate'
                    ? 'Confirm Deactivate'
                    : 'Confirm Remove'}
            </button>
          </div>
        </form>
      </ModalShell>

      {/* Finance Record PO Payment Modal (Source Dropdown: Paid Outside System vs App CashAccount) */}
      <ModalShell
        open={Boolean(recordPayPoTarget)}
        onClose={() => setRecordPayPoTarget(null)}
        title={`Record Supplier Payment — ${recordPayPoTarget?.poNumber ?? ''}`}
        subtitle="Record full, partial, or advance supplier payments. Choose 'Paid Outside System' when settled off-app."
      >
        {recordPayPoTarget && (() => {
          const recVal =
            recordPayPoTarget.receivedValueKes && recordPayPoTarget.receivedValueKes > 0
              ? recordPayPoTarget.receivedValueKes
              : grns
                .filter((g) => g.poId === recordPayPoTarget.id)
                .reduce((s, g) => s + g.totalValueKes, 0);
          const alreadyPaid = Math.max(
            recordPayPoTarget.paidKes ?? 0,
            supplierPayments
              .filter((sp) => sp.poId === recordPayPoTarget.id)
              .reduce((s, p) => s + p.amountKes, 0)
          );
          const capKes =
            resolveLpoStatus(recordPayPoTarget) === 'GOODS_RECEIVED' ||
              Boolean(recordPayPoTarget.shortClosedAt)
              ? recVal > 0
                ? recVal
                : recordPayPoTarget.totalKes
              : Math.max(recordPayPoTarget.totalKes, recVal);
          const maxPayAllowed = Number(Math.max(0, capKes - alreadyPaid).toFixed(2));
          const linkedPoBills = supplierInvoices.filter(
            (i) =>
              i.poId === recordPayPoTarget.id &&
              resolveInvoiceStatus(i) !== 'REJECTED' &&
              resolveInvoiceStatus(i) !== 'PAID'
          );

          return (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (recordPayBusy) return;
                setRecordPayError(null);
                if (recordPayAmountKes <= 0 || recordPayAmountKes > maxPayAllowed + 0.01) {
                  setRecordPayError(
                    `Enter a valid amount between KSh 1 and ${formatKes(maxPayAllowed)}.`
                  );
                  return;
                }
                if (recordPayRef.trim().length < 2) {
                  setRecordPayError('Enter M-Pesa confirmation code, bank ref, or voucher number.');
                  return;
                }
                setRecordPayBusy(true);
                try {
                  if (recordPaySource === 'EXTERNAL') {
                    const res = await recordSupplierPayment({
                      poId: recordPayPoTarget.id,
                      sourceType: 'EXTERNAL',
                      amountKes: recordPayAmountKes,
                      paymentDate: recordPayDate,
                      paymentMethod: recordPayMethod,
                      paymentReference: recordPayRef.trim(),
                      ...(recordPayInvId ? { supplierInvoiceId: recordPayInvId } : {}),
                      notes: recordPayNotes.trim() || undefined,
                    });
                    if (!res.ok) {
                      setRecordPayError(res.message);
                      return;
                    }
                    setRecordPayPoTarget(null);
                    return;
                  }

                  const chosenAcc = cashSummary?.accounts?.find((a) => a.id === recordPaySource);
                  if (!chosenAcc) {
                    setRecordPayError('Select a valid cash account or Paid Outside System.');
                    return;
                  }
                  if (recordPayAmountKes > chosenAcc.balanceKes + 0.01) {
                    setRecordPayError(
                      `${chosenAcc.name} (${formatKes(chosenAcc.balanceKes)}) cannot cover ${formatKes(recordPayAmountKes)}.`
                    );
                    return;
                  }
                  const sup = getSupplier(recordPayPoTarget.supplierId);
                  const res = await createMoneyRequest({
                    requestType: 'SUPPLIER_PAYMENT',
                    sourceAccountId: chosenAcc.id,
                    amountKes: recordPayAmountKes,
                    paymentDate: recordPayDate,
                    purchaseOrderId: recordPayPoTarget.id,
                    ...(recordPayInvId ? { supplierInvoiceId: recordPayInvId } : {}),
                    payeeName: sup?.name ?? 'Supplier',
                    paymentMethod: recordPayMethod,
                    paymentReference: recordPayRef.trim(),
                    reason:
                      recordPayNotes.trim() ||
                      `Supplier payment for ${recordPayPoTarget.poNumber} (${sup?.name ?? ''})`,
                  });
                  if (!res.ok) {
                    setRecordPayError(res.message);
                    return;
                  }
                  setRecordPayPoTarget(null);
                } finally {
                  setRecordPayBusy(false);
                }
              }}
              className="space-y-4"
            >
              {recordPayError && (
                <div
                  className="p-3 rounded-xl border text-xs"
                  style={{
                    backgroundColor: 'var(--vb-danger-soft)',
                    borderColor: 'var(--vb-danger)',
                    color: 'var(--vb-danger)',
                  }}
                >
                  {recordPayError}
                </div>
              )}

              <div
                className="p-3 rounded-xl border text-xs grid grid-cols-2 gap-2"
                style={{ backgroundColor: 'var(--vb-bg-elevated)', borderColor: 'var(--vb-line)' }}
              >
                <span>
                  LPO Ordered: <strong>{formatKes(recordPayPoTarget.totalKes)}</strong>
                </span>
                <span>
                  Delivered (GRN): <strong>{formatKes(recVal)}</strong>
                </span>
                <span>
                  Already Paid: <strong style={{ color: 'var(--vb-success)' }}>{formatKes(alreadyPaid)}</strong>
                </span>
                <span>
                  Max Remaining: <strong style={{ color: 'var(--vb-gold)' }}>{formatKes(maxPayAllowed)}</strong>
                </span>
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1">Where Is This Money Coming From?</label>
                <select
                  value={recordPaySource}
                  onChange={(e) => {
                    const v = e.target.value;
                    setRecordPaySource(v);
                    if (v !== 'EXTERNAL') {
                      const acc = cashSummary?.accounts?.find((a) => a.id === v);
                      if (acc?.accountType === 'MPESA') setRecordPayMethod('MPESA');
                      else if (acc?.accountType === 'CASH') setRecordPayMethod('CASH');
                      else setRecordPayMethod('BANK');
                    }
                  }}
                  className="w-full vb-input text-sm font-semibold"
                >
                  <option value="EXTERNAL">Paid Outside System (do not change app cash accounts)</option>
                  {(cashSummary?.accounts ?? [])
                    .filter((a) => a.code !== 'LPO-BUDGET')
                    .map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.name} ({formatKes(acc.balanceKes)} — Director approval required)
                      </option>
                    ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Amount Paid (KSh)</label>
                  <input
                    type="number"
                    min={1}
                    max={maxPayAllowed > 0 ? maxPayAllowed : undefined}
                    step="0.01"
                    required
                    value={recordPayAmountKes || ''}
                    onChange={(e) => setRecordPayAmountKes(Number(e.target.value))}
                    className="w-full vb-input text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Payment Date</label>
                  <input
                    type="date"
                    required
                    value={recordPayDate}
                    onChange={(e) => setRecordPayDate(e.target.value)}
                    className="w-full vb-input text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Method</label>
                  <select
                    value={recordPayMethod}
                    onChange={(e) => setRecordPayMethod(e.target.value as 'MPESA' | 'BANK' | 'CASH')}
                    className="w-full vb-input text-sm"
                  >
                    <option value="MPESA">M-Pesa Paybill / Till</option>
                    <option value="BANK">Bank EFT / RTGS / Cheque</option>
                    <option value="CASH">Cash</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">M-Pesa / Bank Ref</label>
                  <input
                    type="text"
                    required
                    value={recordPayRef}
                    onChange={(e) => setRecordPayRef(e.target.value)}
                    placeholder="e.g. UB49H8K2P or KCB-9912"
                    className="w-full vb-input text-sm"
                  />
                </div>
              </div>

              {linkedPoBills.length > 0 && (
                <div>
                  <label className="block text-xs font-semibold mb-1">Link to Uploaded Bill (Optional)</label>
                  <select
                    value={recordPayInvId}
                    onChange={(e) => setRecordPayInvId(e.target.value)}
                    className="w-full vb-input text-sm"
                  >
                    <option value="">Direct LPO Payment (no specific bill)</option>
                    {linkedPoBills.map((inv) => (
                      <option key={inv.id} value={inv.id}>
                        {inv.voucherNumber} ({inv.supplierInvoiceRef}) · Rem {formatKes(Math.max(0, inv.amountKes - (inv.paidKes ?? 0)))}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold mb-1">Notes (Optional)</label>
                <input
                  type="text"
                  value={recordPayNotes}
                  onChange={(e) => setRecordPayNotes(e.target.value)}
                  placeholder="e.g. Paid part deposit via director's personal M-Pesa"
                  className="w-full vb-input text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRecordPayPoTarget(null)}
                  className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={recordPayBusy}
                  className="px-5 py-2 text-xs vb-btn-primary cursor-pointer disabled:opacity-50"
                >
                  {recordPayBusy
                    ? 'Saving...'
                    : recordPaySource === 'EXTERNAL'
                      ? 'Record Payment Now'
                      : 'Submit for Director Approval'}
                </button>
              </div>
            </form>
          );
        })()}
      </ModalShell>

      {/* Close Short Delivery Modal */}
      <ModalShell
        open={Boolean(shortClosePoTarget)}
        onClose={() => setShortClosePoTarget(null)}
        title={`Close Short Delivery — ${shortClosePoTarget?.poNumber ?? ''}`}
        subtitle="Lock LPO to the actual delivered weight. Unused LPO commitment releases automatically."
      >
        {shortClosePoTarget && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (shortCloseBusy) return;
              if (shortCloseReason.trim().length < 5) {
                setShortCloseError('Enter a reason at least 5 characters long.');
                return;
              }
              setShortCloseBusy(true);
              setShortCloseError(null);
              try {
                const res = await closePoShort(shortClosePoTarget.id, shortCloseReason.trim());
                if (!res.ok) {
                  setShortCloseError(res.message);
                  return;
                }
                setShortClosePoTarget(null);
              } finally {
                setShortCloseBusy(false);
              }
            }}
            className="space-y-4"
          >
            {shortCloseError && (
              <div
                className="p-3 rounded-xl border text-xs"
                style={{
                  backgroundColor: 'var(--vb-danger-soft)',
                  borderColor: 'var(--vb-danger)',
                  color: 'var(--vb-danger)',
                }}
              >
                {shortCloseError}
              </div>
            )}
            <div
              className="p-3 rounded-xl border text-xs space-y-1"
              style={{ backgroundColor: 'var(--vb-bg-elevated)', borderColor: 'var(--vb-line)' }}
            >
              <p>
                Ordered:{' '}
                <strong>{formatKg(shortClosePoTarget.items.reduce((s, i) => s + i.orderedKg, 0))}</strong>
                {' · '}Received:{' '}
                <strong>{formatKg(shortClosePoTarget.items.reduce((s, i) => s + (i.receivedKg ?? 0), 0))}</strong>
              </p>
              <p>
                Ordered Total: <strong>{formatKes(shortClosePoTarget.totalKes)}</strong>
                {' · '}Delivered Value:{' '}
                <strong style={{ color: 'var(--vb-gold)' }}>
                  {formatKes(
                    shortClosePoTarget.receivedValueKes ||
                    grns
                      .filter((g) => g.poId === shortClosePoTarget.id)
                      .reduce((s, g) => s + g.totalValueKes, 0)
                  )}
                </strong>
              </p>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Reason Supplier Won&apos;t Deliver Balance</label>
              <input
                type="text"
                required
                minLength={5}
                value={shortCloseReason}
                onChange={(e) => setShortCloseReason(e.target.value)}
                placeholder="e.g. Supplier supplied all available goats for this order"
                className="w-full vb-input text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShortClosePoTarget(null)}
                className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={shortCloseBusy}
                className="px-5 py-2 text-xs vb-btn-primary cursor-pointer disabled:opacity-50"
              >
                {shortCloseBusy ? 'Closing...' : 'Confirm Short-Close'}
              </button>
            </div>
          </form>
        )}
      </ModalShell>

      {/* Supplier Account Statement Modal */}
      <ModalShell
        open={Boolean(statementSupId)}
        onClose={() => setStatementSupId(null)}
        title={`Supplier Statement — ${statementData?.supplier.name ?? getSupplier(statementSupId ?? '')?.name ?? ''}`}
        subtitle="Full history of Purchase Orders, Goods Received (GRNs), Payments, and Net Payable Balance."
      >
        {statementLoading ? (
          <p className="text-sm py-6 text-center" style={{ color: 'var(--vb-text-muted)' }}>
            Loading supplier account statement...
          </p>
        ) : !statementData ? (
          <p className="text-sm py-6 text-center" style={{ color: 'var(--vb-danger)' }}>
            Unable to load statement right now.
          </p>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
              <div className="p-3 rounded-xl border" style={{ backgroundColor: 'var(--vb-bg-elevated)', borderColor: 'var(--vb-line)' }}>
                <span className="block text-[10px]" style={{ color: 'var(--vb-text-muted)' }}>Delivered Value</span>
                <strong className="text-sm tabular-nums">{formatKes(statementData.summary.totalDeliveredValueKes)}</strong>
              </div>
              <div className="p-3 rounded-xl border" style={{ backgroundColor: 'var(--vb-bg-elevated)', borderColor: 'var(--vb-line)' }}>
                <span className="block text-[10px]" style={{ color: 'var(--vb-text-muted)' }}>Total Paid</span>
                <strong className="text-sm tabular-nums" style={{ color: 'var(--vb-success)' }}>{formatKes(statementData.summary.totalPaidKes)}</strong>
              </div>
              <div className="p-3 rounded-xl border" style={{ backgroundColor: 'var(--vb-bg-elevated)', borderColor: 'var(--vb-line)' }}>
                <span className="block text-[10px]" style={{ color: 'var(--vb-text-muted)' }}>
                  {statementData.summary.netPayableKes < -0.01 ? 'Advance Credit' : 'Net Payable'}
                </span>
                <strong
                  className="text-sm tabular-nums"
                  style={{ color: statementData.summary.netPayableKes < -0.01 ? 'var(--vb-success)' : 'var(--vb-gold)' }}
                >
                  {formatKes(Math.abs(statementData.summary.netPayableKes))}
                </strong>
              </div>
              <div className="p-3 rounded-xl border" style={{ backgroundColor: 'var(--vb-bg-elevated)', borderColor: 'var(--vb-line)' }}>
                <span className="block text-[10px]" style={{ color: 'var(--vb-text-muted)' }}>Orders / Payments</span>
                <strong className="text-sm tabular-nums">
                  {statementData.summary.orderCount} / {statementData.summary.paymentCount}
                </strong>
              </div>
            </div>

            <div className="overflow-x-auto max-h-48 overflow-y-auto border rounded-xl" style={{ borderColor: 'var(--vb-line)' }}>
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b" style={{ backgroundColor: 'var(--vb-bg-elevated)', borderColor: 'var(--vb-line)' }}>
                    <th className="p-2">LPO #</th>
                    <th className="p-2">Stage</th>
                    <th className="p-2 text-right">Ord / Rec</th>
                    <th className="p-2 text-right">Delivered</th>
                    <th className="p-2 text-right">Paid</th>
                    <th className="p-2 text-right">Balance</th>
                  </tr>
                </thead>
                <tbody>
                  {statementData.orders.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-3 text-center" style={{ color: 'var(--vb-text-muted)' }}>
                        No LPOs for this supplier yet.
                      </td>
                    </tr>
                  ) : (
                    statementData.orders.map((ord) => (
                      <tr key={ord.id} className="border-b" style={{ borderColor: 'var(--vb-line)' }}>
                        <td className="p-2 font-mono font-bold">{ord.poNumber}</td>
                        <td className="p-2">{ord.stageLabel}</td>
                        <td className="p-2 text-right tabular-nums">{formatKg(ord.orderedKg)} / {formatKg(ord.receivedKg)}</td>
                        <td className="p-2 text-right tabular-nums">{formatKes(ord.deliveredValueKes)}</td>
                        <td className="p-2 text-right tabular-nums" style={{ color: 'var(--vb-success)' }}>{formatKes(ord.paidKes)}</td>
                        <td className="p-2 text-right tabular-nums font-bold">{formatKes(ord.balanceOwedKes)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="overflow-x-auto max-h-56 overflow-y-auto border rounded-xl" style={{ borderColor: 'var(--vb-line)' }}>
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b" style={{ backgroundColor: 'var(--vb-bg-elevated)', borderColor: 'var(--vb-line)' }}>
                    <th className="p-2">Date</th>
                    <th className="p-2">Ref / Code</th>
                    <th className="p-2">Details</th>
                    <th className="p-2 text-right">GRN (+)</th>
                    <th className="p-2 text-right">Paid (-)</th>
                    <th className="p-2 text-right">Running</th>
                  </tr>
                </thead>
                <tbody>
                  {statementData.transactions.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-3 text-center" style={{ color: 'var(--vb-text-muted)' }}>
                        No GRN deliveries or payments logged yet.
                      </td>
                    </tr>
                  ) : (
                    statementData.transactions.map((line) => (
                      <tr key={line.id} className="border-b" style={{ borderColor: 'var(--vb-line)' }}>
                        <td className="p-2 whitespace-nowrap">{line.date.slice(0, 10)}</td>
                        <td className="p-2 font-mono">{line.code}</td>
                        <td className="p-2">{line.description} ({line.methodOrChannel} · {line.reference})</td>
                        <td className="p-2 text-right tabular-nums">{line.debitKes > 0 ? formatKes(line.debitKes) : '—'}</td>
                        <td className="p-2 text-right tabular-nums" style={{ color: 'var(--vb-success)' }}>{line.creditKes > 0 ? formatKes(line.creditKes) : '—'}</td>
                        <td className="p-2 text-right tabular-nums font-bold">{formatKes(line.runningBalanceKes)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setStatementSupId(null)}
                className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  const id = statementData.supplier.id;
                  setStatementSupId(null);
                  openDocument({ kind: 'supplier_statement', supplierId: id });
                }}
                className="px-4 py-2 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                Print / Save PDF Statement
              </button>
            </div>
          </div>
        )}
      </ModalShell>

      {/* Store Edit GRN Non-Stock Details Modal */}
      <ModalShell
        open={Boolean(editGrnTarget)}
        onClose={() => setEditGrnTarget(null)}
        title={`Edit GRN Intake Details · ${editGrnTarget?.grnNumber ?? ''}`}
        subtitle="Update Delivery Date, Delivery Note No., or Condition Notes before resending to Procurement."
        maxWidthClass="max-w-md"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!editGrnTarget) return;
            setEditGrnError(null);
            const res = await updateGrnDetails({
              grnId: editGrnTarget.id,
              receivedDate: editGrnDate,
              deliveryNoteNumber: editGrnDn.trim(),
              condition: editGrnCond,
              conditionNotes: editGrnNotes.trim(),
            });
            if (!res.ok) {
              setEditGrnError(res.message);
              return;
            }
            setEditGrnTarget(null);
          }}
          className="space-y-3"
        >
          {editGrnError && (
            <div className="p-2.5 rounded-xl border text-xs font-semibold" style={{ backgroundColor: 'var(--vb-danger-soft)', borderColor: 'var(--vb-danger)', color: 'var(--vb-danger)' }}>
              {editGrnError}
            </div>
          )}
          <div>
            <label className="block text-xs font-semibold mb-1">Delivery Date</label>
            <input type="date" value={editGrnDate} onChange={(e) => setEditGrnDate(e.target.value)} required className="w-full vb-input text-sm" />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Delivery Note Number</label>
            <input type="text" value={editGrnDn} onChange={(e) => setEditGrnDn(e.target.value)} required className="w-full vb-input text-sm" />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Condition</label>
            <select value={editGrnCond} onChange={(e) => setEditGrnCond(e.target.value)} className="w-full vb-input text-sm">
              <option value="Fresh / Good">Fresh / Good</option>
              <option value="Chilled OK">Chilled OK</option>
              <option value="Partial Trim / Damage">Partial Trim / Damage</option>
              <option value="Rejected Load">Rejected Load</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Condition Notes</label>
            <input type="text" value={editGrnNotes} onChange={(e) => setEditGrnNotes(e.target.value)} className="w-full vb-input text-sm" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setEditGrnTarget(null)} className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer">Cancel</button>
            <button type="submit" className="px-5 py-2 text-xs vb-btn-primary cursor-pointer">Save Changes</button>
          </div>
        </form>
      </ModalShell>

      {/* Procurement 3-Way Match Check Modal (LPO vs GRN vs Invoice) */}
      <ModalShell
        open={Boolean(checkGrnTarget)}
        onClose={() => setCheckGrnTarget(null)}
        title={`GRN Review (LPO vs GRN vs Invoice) · ${checkGrnTarget?.grnNumber ?? ''}`}
        subtitle="Compare Linked LPO (Reference Only) vs Store GRN Accepted/Rejected vs Supplier Invoice before sending to Finance."
        maxWidthClass="max-w-lg"
      >
        {checkGrnTarget && (() => {
          const gPo = purchaseOrders.find((p) => p.id === checkGrnTarget.poId);
          const gPoItem = gPo?.items.find((i) => i.id === checkGrnTarget.poItemId) ?? gPo?.items[0];
          const gProd = gPoItem ? getProduct(gPoItem.productId) : undefined;
          const gSup = getSupplier(checkGrnTarget.supplierId);
          return (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setCheckError(null);
                setPvActionBusyId(checkGrnTarget.id);
                try {
                  const res = await decideGrnProcurement({
                    grnId: checkGrnTarget.id,
                    decision: checkDecision,
                    ...(checkDecision === 'RETURNED'
                      ? { reason: checkReason.trim() }
                      : checkDecision === 'FLAG_MISMATCH'
                        ? {
                            mismatchReason: checkReason.trim() || undefined,
                            supplierInvoiceRef: checkInvRef.trim() || undefined,
                            invoiceDate: checkInvDate,
                            invoiceAmountKes: checkInvAmt > 0 ? checkInvAmt : undefined,
                          }
                        : {
                            comment: checkComment.trim() || undefined,
                            supplierInvoiceRef: checkInvRef.trim(),
                            invoiceDate: checkInvDate,
                            invoiceAmountKes: checkInvAmt,
                          }),
                  });
                  if (!res.ok) {
                    setCheckError(res.message);
                    return;
                  }
                  setCheckGrnTarget(null);
                } finally {
                  setPvActionBusyId(null);
                }
              }}
              className="space-y-3 text-xs"
            >
              {checkError && (
                <div className="p-2.5 rounded-xl border font-semibold" style={{ backgroundColor: 'var(--vb-danger-soft)', borderColor: 'var(--vb-danger)', color: 'var(--vb-danger)' }}>
                  {checkError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 p-3 rounded-xl border" style={{ backgroundColor: 'var(--vb-bg-elevated)', borderColor: 'var(--vb-line)' }}>
                <div>
                  <p className="text-[10px] uppercase font-bold" style={{ color: 'var(--vb-text-muted)' }}>GRN &amp; Linked LPO</p>
                  <p className="font-mono font-bold">{checkGrnTarget.grnNumber}</p>
                  <p>Supplier: <strong>{gSup?.name ?? 'Supplier'}</strong></p>
                  <p>Linked LPO (Ref): <strong className="font-mono">{gPo?.poNumber}</strong></p>
                </div>
                <div>
                  <p className="text-[10px] uppercase font-bold" style={{ color: 'var(--vb-text-muted)' }}>
                    {checkGrnTarget.lines && checkGrnTarget.lines.length > 0
                      ? `Quantities · ${checkGrnTarget.lines.length} Item(s)`
                      : `Quantities ${gProd ? `· ${gProd.name}` : ''}`}
                  </p>
                  <p>Ordered: <strong>{formatKg(checkGrnTarget.orderedKgSnapshot ?? gPoItem?.orderedKg ?? checkGrnTarget.totalWeightKg)}</strong></p>
                  <p>Received: <strong>{formatKg(checkGrnTarget.totalWeightKg)}</strong></p>
                  <p className="font-bold" style={{ color: 'var(--vb-success)' }}>Accepted: {formatKg(checkGrnTarget.acceptedKg ?? checkGrnTarget.totalWeightKg)} · Rejected: {formatKg(checkGrnTarget.rejectedKg ?? 0)}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase font-bold" style={{ color: 'var(--vb-text-muted)' }}>Accepted Value &amp; DN</p>
                  <p className="font-bold" style={{ color: 'var(--vb-gold)' }}>{formatKes(checkGrnTarget.totalValueKes)}</p>
                  <p>DN #: <strong className="font-mono">{checkGrnTarget.deliveryNoteNumber || '—'}</strong></p>
                  <p>Store Print: {(checkGrnTarget.printCount ?? 0) > 0 ? `Printed ${checkGrnTarget.printCount}x` : 'Previewed'}</p>
                </div>
              </div>

              {checkGrnTarget.lines && checkGrnTarget.lines.length > 0 && (
                <div className="p-2.5 rounded-xl border space-y-1" style={{ backgroundColor: 'var(--vb-bg-elevated)', borderColor: 'var(--vb-line)' }}>
                  <p className="text-[10px] uppercase font-bold" style={{ color: 'var(--vb-text-muted)' }}>Items on This GRN Sheet</p>
                  {checkGrnTarget.lines.map((ln) => (
                    <div key={ln.id} className="flex justify-between gap-2 text-[11px]">
                      <span className="font-semibold">{ln.productName ?? getProduct(ln.productId)?.name ?? ln.productId}</span>
                      <span className="tabular-nums">
                        {formatKg(ln.acceptedKg)} acc @ {formatKes(ln.unitCostPerKg)} = <strong>{formatKes(ln.lineValueKes)}</strong>
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                {(['APPROVED', 'FLAG_MISMATCH', 'RETURNED'] as const).map((dec) => (
                  <button
                    key={dec}
                    type="button"
                    onClick={() => setCheckDecision(dec)}
                    className={`flex-1 py-2 px-3 rounded-xl border font-bold cursor-pointer ${checkDecision === dec
                      ? dec === 'APPROVED'
                        ? 'bg-[var(--vb-success)] text-white border-transparent'
                        : dec === 'FLAG_MISMATCH'
                          ? 'bg-[var(--vb-warning)] text-white border-transparent'
                          : 'bg-[var(--vb-danger)] text-white border-transparent'
                      : ''
                      }`}
                  >
                    {dec === 'APPROVED'
                      ? 'Match & Approve → Finance'
                      : dec === 'FLAG_MISMATCH'
                        ? 'Flag Invoice Mismatch (Block)'
                        : 'Return to Store'}
                  </button>
                ))}
              </div>

              {checkDecision === 'APPROVED' || checkDecision === 'FLAG_MISMATCH' ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold mb-1">Supplier Invoice Ref {checkDecision === 'APPROVED' ? '*' : ''}</label>
                    <input type="text" value={checkInvRef} onChange={(e) => setCheckInvRef(e.target.value)} placeholder="e.g. INV-SUP-2027-01" required={checkDecision === 'APPROVED'} className="w-full vb-input text-sm" />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Invoice Date {checkDecision === 'APPROVED' ? '*' : ''}</label>
                    <input type="date" value={checkInvDate} onChange={(e) => setCheckInvDate(e.target.value)} required={checkDecision === 'APPROVED'} className="w-full vb-input text-sm" />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Invoice Amount (KES) *</label>
                    <input type="number" min={1} step="0.01" value={checkInvAmt} onChange={(e) => setCheckInvAmt(Number(e.target.value))} required className="w-full vb-input text-sm tabular-nums" />
                    {Math.abs(checkInvAmt - checkGrnTarget.totalValueKes) > 0.01 && (
                      <p className="text-[11px] font-bold mt-1" style={{ color: 'var(--vb-danger)' }}>
                        Differs from GRN accepted value ({formatKes(checkGrnTarget.totalValueKes)}). Payment is blocked unless matched or flagged.
                      </p>
                    )}
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">
                      {checkDecision === 'FLAG_MISMATCH' ? 'Mismatch Details *' : 'Check Comment (optional)'}
                    </label>
                    {checkDecision === 'FLAG_MISMATCH' ? (
                      <input type="text" required value={checkReason} onChange={(e) => setCheckReason(e.target.value)} placeholder="e.g. Supplier billed wrong weight or price" className="w-full vb-input text-sm" />
                    ) : (
                      <input type="text" value={checkComment} onChange={(e) => setCheckComment(e.target.value)} placeholder="e.g. Quantities verified" className="w-full vb-input text-sm" />
                    )}
                  </div>
                </div>
              ) : (
                <div>
                  <label className="block font-semibold mb-1">Reason for Returning to Store *</label>
                  <textarea rows={3} required minLength={3} value={checkReason} onChange={(e) => setCheckReason(e.target.value)} placeholder="Explain what Store needs to fix (e.g. wrong Delivery Note # or condition note)..." className="w-full vb-input text-sm" />
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setCheckGrnTarget(null)} className="px-4 py-2 vb-btn-secondary cursor-pointer">Cancel</button>
                <button type="submit" disabled={pvActionBusyId === checkGrnTarget.id} className="px-5 py-2 vb-btn-primary cursor-pointer disabled:opacity-45">
                  {checkDecision === 'APPROVED'
                    ? 'Approve & Forward to Finance'
                    : checkDecision === 'FLAG_MISMATCH'
                      ? 'Flag Mismatch & Block Pay'
                      : 'Return GRN to Store'}
                </button>
              </div>
            </form>
          );
        })()}
      </ModalShell>

      {/* Resolve GRN Invoice Mismatch Modal */}
      <ModalShell
        open={Boolean(resolveMismatchGrn)}
        onClose={() => setResolveMismatchGrn(null)}
        title={`Resolve Invoice Mismatch · ${resolveMismatchGrn?.grnNumber ?? ''}`}
        subtitle="Enter corrected supplier invoice matching GRN accepted value to unblock payment."
        maxWidthClass="max-w-md"
      >
        {resolveMismatchGrn && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setResErr(null);
              const res = await resolveGrnMismatch({
                grnId: resolveMismatchGrn.id,
                supplierInvoiceRef: resInvRef.trim() || undefined,
                invoiceDate: resInvDate,
                invoiceAmountKes: resInvAmt,
                resolutionNote: resNote.trim(),
                approveNow: true,
              });
              if (!res.ok) {
                setResErr(res.message);
                return;
              }
              setResolveMismatchGrn(null);
            }}
            className="space-y-3 text-xs"
          >
            {resErr && (
              <div className="p-2.5 rounded-xl border font-semibold" style={{ backgroundColor: 'var(--vb-danger-soft)', borderColor: 'var(--vb-danger)', color: 'var(--vb-danger)' }}>
                {resErr}
              </div>
            )}
            <p>Required GRN Matched Value: <strong style={{ color: 'var(--vb-gold)' }}>{formatKes(resolveMismatchGrn.totalValueKes)}</strong></p>
            <div>
              <label className="block font-bold mb-1">Corrected Invoice Ref</label>
              <input type="text" value={resInvRef} onChange={(e) => setResInvRef(e.target.value)} className="w-full vb-input text-xs" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-bold mb-1">Invoice Date</label>
                <input type="date" value={resInvDate} onChange={(e) => setResInvDate(e.target.value)} className="w-full vb-input text-xs" />
              </div>
              <div>
                <label className="block font-bold mb-1">Corrected Amount (KES)</label>
                <input type="number" step="0.01" required value={resInvAmt} onChange={(e) => setResInvAmt(Number(e.target.value))} className="w-full vb-input text-xs font-bold" />
              </div>
            </div>
            <div>
              <label className="block font-bold mb-1">Resolution Note *</label>
              <input type="text" required minLength={3} value={resNote} onChange={(e) => setResNote(e.target.value)} placeholder="e.g. Supplier issued credit note matching GRN weight" className="w-full vb-input text-xs" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setResolveMismatchGrn(null)} className="px-4 py-2 vb-btn-secondary cursor-pointer">Cancel</button>
              <button type="submit" className="px-5 py-2 vb-btn-primary cursor-pointer">Resolve &amp; Unblock Pay</button>
            </div>
          </form>
        )}
      </ModalShell>

      {/* Finance Prepare Payment Voucher Modal */}
      <ModalShell
        open={Boolean(createVoucherGrn)}
        onClose={() => setCreateVoucherGrn(null)}
        title={`Prepare Payment Voucher · ${createVoucherGrn?.grnNumber ?? ''}`}
        subtitle="Voucher is strictly capped to Accepted Goods Value only and must be approved by Admin."
        maxWidthClass="max-w-md"
      >
        {createVoucherGrn && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setVoucherError(null);
              setPvActionBusyId(createVoucherGrn.id);
              try {
                const res = await createPaymentVoucher({
                  grnId: createVoucherGrn.id,
                  supplierInvoiceId: createVoucherGrn.linkedSupplierInvoiceId ?? undefined,
                  amountKes: voucherAmountKes,
                  paymentMethod: voucherMethod,
                  voucherDate,
                  notes: voucherNotes.trim() || undefined,
                });
                if (!res.ok) {
                  setVoucherError(res.message);
                  return;
                }
                setCreateVoucherGrn(null);
              } finally {
                setPvActionBusyId(null);
              }
            }}
            className="space-y-3 text-xs"
          >
            {voucherError && (
              <div className="p-2.5 rounded-xl border font-semibold" style={{ backgroundColor: 'var(--vb-danger-soft)', borderColor: 'var(--vb-danger)', color: 'var(--vb-danger)' }}>
                {voucherError}
              </div>
            )}
            <div className="p-3 rounded-xl border space-y-1.5" style={{ backgroundColor: 'var(--vb-bg-elevated)', borderColor: 'var(--vb-line)' }}>
              <p>Accepted Value: <strong>{formatKes(createVoucherGrn.totalValueKes)}</strong> ({formatKg(createVoucherGrn.acceptedKg ?? createVoucherGrn.totalWeightKg)})</p>
              <p>Amount in Words: <strong>{formatKesAmountInWords(voucherAmountKes)}</strong></p>
              {createVoucherGrn.lines && createVoucherGrn.lines.length > 0 && (
                <div className="pt-1 border-t space-y-0.5 text-[11px]" style={{ borderColor: 'var(--vb-line)' }}>
                  {createVoucherGrn.lines.map((ln) => (
                    <div key={ln.id} className="flex justify-between gap-2">
                      <span>{ln.productName ?? getProduct(ln.productId)?.name ?? ln.productId}</span>
                      <span className="tabular-nums">{formatKg(ln.acceptedKg)} · {formatKes(ln.lineValueKes)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold mb-1">Voucher Amount (KES) *</label>
                <input type="number" min={1} step="0.01" value={voucherAmountKes} onChange={(e) => setVoucherAmountKes(Number(e.target.value))} required className="w-full vb-input text-sm tabular-nums" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Payment Method *</label>
                <select value={voucherMethod} onChange={(e) => setVoucherMethod(e.target.value as 'MPESA' | 'BANK' | 'CASH')} className="w-full vb-input text-sm">
                  <option value="BANK">Bank Transfer</option>
                  <option value="MPESA">M-Pesa</option>
                  <option value="CASH">Cash</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block font-semibold mb-1">Voucher Date *</label>
              <input type="date" value={voucherDate} onChange={(e) => setVoucherDate(e.target.value)} required className="w-full vb-input text-sm" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Notes</label>
              <input type="text" value={voucherNotes} onChange={(e) => setVoucherNotes(e.target.value)} className="w-full vb-input text-sm" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setCreateVoucherGrn(null)} className="px-4 py-2 vb-btn-secondary cursor-pointer">Cancel</button>
              <button type="submit" disabled={pvActionBusyId === createVoucherGrn.id} className="px-5 py-2 vb-btn-primary cursor-pointer disabled:opacity-45">
                Send Voucher to Admin
              </button>
            </div>
          </form>
        )}
      </ModalShell>

      {/* Admin Reject Payment Voucher Modal */}
      <ModalShell
        open={Boolean(rejectVoucherTarget)}
        onClose={() => setRejectVoucherTarget(null)}
        title={`Reject Voucher ${rejectVoucherTarget?.voucherNumber ?? ''}`}
        subtitle="Provide a clear reason so Finance can prepare a corrected Payment Voucher."
        maxWidthClass="max-w-md"
      >
        {rejectVoucherTarget && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setRejectVoucherError(null);
              setPvActionBusyId(rejectVoucherTarget.id);
              try {
                const res = await decidePaymentVoucher(rejectVoucherTarget.id, 'REJECTED', rejectVoucherReason);
                if (!res.ok) {
                  setRejectVoucherError(res.message);
                  return;
                }
                setRejectVoucherTarget(null);
              } finally {
                setPvActionBusyId(null);
              }
            }}
            className="space-y-3 text-xs"
          >
            {rejectVoucherError && (
              <div className="p-2.5 rounded-xl border font-semibold" style={{ backgroundColor: 'var(--vb-danger-soft)', borderColor: 'var(--vb-danger)', color: 'var(--vb-danger)' }}>
                {rejectVoucherError}
              </div>
            )}
            <textarea rows={3} required minLength={3} value={rejectVoucherReason} onChange={(e) => setRejectVoucherReason(e.target.value)} placeholder="Why is this Payment Voucher rejected?" className="w-full vb-input text-sm" />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setRejectVoucherTarget(null)} className="px-4 py-2 vb-btn-secondary cursor-pointer">Cancel</button>
              <button type="submit" disabled={pvActionBusyId === rejectVoucherTarget.id} className="px-5 py-2 rounded-full font-bold text-white cursor-pointer" style={{ backgroundColor: 'var(--vb-danger)' }}>
                Confirm Reject Voucher
              </button>
            </div>
          </form>
        )}
      </ModalShell>

      {/* Finance Record External Payment Against Approved & Printed Voucher */}
      <ModalShell
        open={Boolean(payVoucherTarget)}
        onClose={() => setPayVoucherTarget(null)}
        title={`Record External Payment · ${payVoucherTarget?.voucherNumber ?? ''}`}
        subtitle="Record the payment made outside the system after printing and stamping the A4 voucher."
        maxWidthClass="max-w-md"
      >
        {payVoucherTarget && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setPayVoucherError(null);
              setPvActionBusyId(payVoucherTarget.id);
              try {
                const res = await payPaymentVoucher({
                  voucherId: payVoucherTarget.id,
                  amountKes: payVoucherAmt,
                  paymentDate: payVoucherDate,
                  paymentMethod: payVoucherMethod,
                  paymentReference: payVoucherRef.trim(),
                  notes: payVoucherNotes.trim() || undefined,
                });
                if (!res.ok) {
                  setPayVoucherError(res.message);
                  return;
                }
                setPayVoucherTarget(null);
              } finally {
                setPvActionBusyId(null);
              }
            }}
            className="space-y-3 text-xs"
          >
            {payVoucherError && (
              <div className="p-2.5 rounded-xl border font-semibold" style={{ backgroundColor: 'var(--vb-danger-soft)', borderColor: 'var(--vb-danger)', color: 'var(--vb-danger)' }}>
                {payVoucherError}
              </div>
            )}
            <div className="p-3 rounded-xl border" style={{ backgroundColor: 'var(--vb-bg-elevated)', borderColor: 'var(--vb-line)' }}>
              <p>Voucher Total: <strong>{formatKes(payVoucherTarget.amountKes)}</strong></p>
              <p>Print Count: <strong>{payVoucherTarget.printCount}</strong> {payVoucherTarget.printCount < 1 ? '— You must print the A4 voucher first!' : '(Ready)'}</p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold mb-1">Amount Paid (KES) *</label>
                <input type="number" min={1} step="0.01" value={payVoucherAmt} onChange={(e) => setPayVoucherAmt(Number(e.target.value))} required className="w-full vb-input text-sm tabular-nums" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Payment Date *</label>
                <input type="date" value={payVoucherDate} onChange={(e) => setPayVoucherDate(e.target.value)} required className="w-full vb-input text-sm" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold mb-1">Method *</label>
                <select value={payVoucherMethod} onChange={(e) => setPayVoucherMethod(e.target.value as 'MPESA' | 'BANK' | 'CASH')} className="w-full vb-input text-sm">
                  <option value="MPESA">M-Pesa</option>
                  <option value="BANK">Bank Transfer</option>
                  <option value="CASH">Cash</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">Payment Reference *</label>
                <input type="text" value={payVoucherRef} onChange={(e) => setPayVoucherRef(e.target.value)} placeholder="e.g. MPESA-REF-991" required className="w-full vb-input text-sm" />
              </div>
            </div>
            <div>
              <label className="block font-semibold mb-1">Payment Notes (optional)</label>
              <input type="text" value={payVoucherNotes} onChange={(e) => setPayVoucherNotes(e.target.value)} className="w-full vb-input text-sm" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setPayVoucherTarget(null)} className="px-4 py-2 vb-btn-secondary cursor-pointer">Cancel</button>
              <button type="submit" disabled={pvActionBusyId === payVoucherTarget.id} className="px-5 py-2 vb-btn-primary cursor-pointer disabled:opacity-45">
                Confirm &amp; Mark Voucher Paid
              </button>
            </div>
          </form>
        )}
      </ModalShell>
    </div>
  );
}

