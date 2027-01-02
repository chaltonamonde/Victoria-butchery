import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  ClipboardList,
  Clock,
  Flame,
  PackageCheck,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Send,
  SlidersHorizontal,
  Snowflake,
  Trash2,
  Truck,
  XCircle,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useVictoriaStore } from '../../store/storeContext';
import {
  getLposReadyForStoreGrn,
  GRN_STATUS_PLAIN_LABELS,
  LPO_PLAIN_LABELS,
  REQ_PLAIN_LABELS,
  resolveGrnStatus,
  resolveLpoStatus,
  resolveRequisitionStatus,
} from '../../lib/purchasingWorkflow';
import type {
  GoodsReceivedNote,
  Product,
  ProductCategory,
  PurchaseOrder,
  StockBatch,
  StockRequisition,
  StoreMovement,
  SupplierReturnReason,
} from '../../types/domain';
import {
  CATEGORY_LABELS,
  DOC_STATUS_META,
  MOVEMENT_TYPE_LABELS,
  PO_STATUS_META,
  daysUntil,
  formatKes,
  formatKg,
  formatNairobiTime,
  getNairobiDateOffsetKey,
  resolveOptionId,
} from '../../utils/formatters';
import { StoreDistributionHub } from '../store/StoreDistributionHub';
import { MeatCategoryIcon } from '../brand/VictoriaCrest';
import { StepFlowBar, type GuidedStepItem } from '../guided/StepFlowBar';
import {
  formatWaitDuration,
  getNairobiTodayKey,
  isSameNairobiDay,
} from '../guided/workTodayBuilder';
import {
  EmptyState,
  ModalShell,
  StatusPill,
} from '../ui/MotionPrimitives';
import { CatalogProductModal } from './CatalogProductModal';

export function StockColdRoomsModule() {
  const {
    role,
    roleMeta,
    branches,
    coldRooms,
    products,
    orders,
    stockBatches,
    purchaseOrders,
    grns,
    supplierReturns,
    supplierInvoices,
    stockRequisitions,
    storeMovements,
    wastageAdjustments,
    guidedFocus,
    clearGuidedFocus,
    getProduct,
    getBranch,
    getColdRoom,
    getSupplier,
    getTotalStockKg,
    getAvailableStockKg,
    recordWastage,
    recordGoodsReceived,
    recordSupplierReturn,
    receiveGrnBalance,
    updateGrnDetails,
    sendGrnToProcurement,
    closePoShort,
    reconcileStockBatch,
    createRequisition,
    addItemsToRequisition,
    submitRequisition,
    decideRequisition,
    issueToProduction,
    recordPersonalUse,
    releaseButcheryMovementToOrder,
    receiveStoreMovement,
    rejectStoreMovement,
    openDocument,
  } = useVictoriaStore();

  const canManageStore = roleMeta.canManageStore ?? roleMeta.canEditStockAndOrders;
  const isStoreOfficer = role === 'store';
  const canReceiveSupplier = role === 'store';
  const canReturnToSupplier = isStoreOfficer && (roleMeta.canReturnSupplierOnArrival ?? true);
  const canReviewRequisition = role === 'procurement';

  const [categoryFilter, setCategoryFilter] = useState<'all' | ProductCategory>('all');
  const [coldRoomFilter, setColdRoomFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [wastageOpen, setWastageOpen] = useState(false);
  const [catalogModal, setCatalogModal] = useState<{ product: Product | null } | null>(null);

  const [reconcileBatch, setReconcileBatch] = useState<StockBatch | null>(null);
  const [destRoomId, setDestRoomId] = useState('');
  const [countedKg, setCountedKg] = useState(0);
  const [reconcileReason, setReconcileReason] = useState('');
  const [reconcileError, setReconcileError] = useState<string | null>(null);

  const [batchId, setBatchId] = useState('');
  const [quantityKg, setQuantityKg] = useState<number>(6);
  const [reason, setReason] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const [wastageBusy, setWastageBusy] = useState(false);
  const [reconcileBusy, setReconcileBusy] = useState(false);

  // Store Supplier GRN intake vs approved LPO (multi-item + partial same-GRN support)
  const [grnPo, setGrnPo] = useState<PurchaseOrder | null>(null);
  const [appendToGrnTarget, setAppendToGrnTarget] = useState<GoodsReceivedNote | null>(null);
  const [grnSupplierId, setGrnSupplierId] = useState('');
  const [grnIsPartial, setGrnIsPartial] = useState(false);
  const [grnLineInputs, setGrnLineInputs] = useState<
    Array<{
      poItemId: string;
      productId: string;
      supplierId?: string;
      orderedKg: number;
      orderedPieces: number;
      alreadyReceivedKg: number;
      alreadyReceivedPieces: number;
      unitCostPerKg: number;
      receivedKg: number;
      acceptedKg: number;
      rejectedKg: number;
      receivedPieces: number;
      acceptedPieces: number;
      rejectedPieces: number;
    }>
  >([]);
  const [grnColdRoomId, setGrnColdRoomId] = useState('');
  const [grnReceivedDate, setGrnReceivedDate] = useState(() => getNairobiTodayKey());
  const [grnDeliveryNoteNumber, setGrnDeliveryNoteNumber] = useState('');
  const [grnCondition, setGrnCondition] = useState('Fresh / Good');
  const [grnConditionNotes, setGrnConditionNotes] = useState('');
  const [grnQualityGrade, setGrnQualityGrade] = useState<'Prime A' | 'Choice B' | 'Standard'>('Prime A');
  const [grnQualityPassed, setGrnQualityPassed] = useState(true);
  const [grnRejectionReason, setGrnRejectionReason] = useState<SupplierReturnReason>('SPOILT_BAD');
  const [grnExpiryDate, setGrnExpiryDate] = useState(() => getNairobiDateOffsetKey(7));
  const [grnError, setGrnError] = useState<string | null>(null);
  const [grnBusy, setGrnBusy] = useState(false);

  // Store Manager Return-to-Supplier on Arrival Inspection modal (spoilt / bad goods)
  const [returnSupPo, setReturnSupPo] = useState<PurchaseOrder | null>(null);
  const [returnSupSupplierId, setReturnSupSupplierId] = useState('');
  const [returnSupDate, setReturnSupDate] = useState(() => getNairobiTodayKey());
  const [returnSupDn, setReturnSupDn] = useState('');
  const [returnSupTemp, setReturnSupTemp] = useState<number>(6.5);
  const [returnSupReason, setReturnSupReason] = useState<SupplierReturnReason>('SPOILT_BAD');
  const [returnSupNotes, setReturnSupNotes] = useState('');
  const [returnSupLines, setReturnSupLines] = useState<
    Array<{
      poItemId: string;
      productId: string;
      supplierId?: string;
      orderedKg: number;
      remainingKg: number;
      orderedPieces: number;
      unitCostPerKg: number;
      returnedKg: number;
      returnedPieces: number;
      itemConditionNote: string;
    }>
  >([]);
  const [returnSupError, setReturnSupError] = useState<string | null>(null);
  const [returnSupBusy, setReturnSupBusy] = useState(false);
  const [editingGrn, setEditingGrn] = useState<GoodsReceivedNote | null>(null);
  const [editGrnDate, setEditGrnDate] = useState('');
  const [editGrnDn, setEditGrnDn] = useState('');
  const [editGrnCond, setEditGrnCond] = useState('');
  const [editGrnNotes, setEditGrnNotes] = useState('');
  const [editGrnError, setEditGrnError] = useState<string | null>(null);
  const [grnActionBusyId, setGrnActionBusyId] = useState<string | null>(null);
  const [shortClosePo, setShortClosePo] = useState<PurchaseOrder | null>(null);
  const [shortCloseReason, setShortCloseReason] = useState('');
  const [shortCloseError, setShortCloseError] = useState<string | null>(null);
  const [shortCloseBusy, setShortCloseBusy] = useState(false);

  // Issue supplies from Store to Production
  const [issueModalOpen, setIssueModalOpen] = useState(false);
  const [issueBatchId, setIssueBatchId] = useState('');
  const [issueQtyKg, setIssueQtyKg] = useState(40);
  const [issueNotes, setIssueNotes] = useState('');
  const [issueError, setIssueError] = useState<string | null>(null);
  const [issueBusy, setIssueBusy] = useState(false);

  // Store Request to Buy creation / fix & resend / add to existing open sheet
  const [reqModalOpen, setReqModalOpen] = useState(false);
  const [editingReq, setEditingReq] = useState<StockRequisition | null>(null);
  const [appendToReqId, setAppendToReqId] = useState('');
  const [reqTitle, setReqTitle] = useState('');
  const [reqBranchId, setReqBranchId] = useState('');
  const [reqNotes, setReqNotes] = useState('');
  const [reqItems, setReqItems] = useState<
    { productId: string; requestedKg: number; requestedPieces: number; purpose: string }[]
  >([{ productId: '', requestedKg: 100, requestedPieces: 0, purpose: '' }]);
  const [reqError, setReqError] = useState<string | null>(null);
  const [reqBusy, setReqBusy] = useState(false);

  // Personal Use issue modal (B1)
  const [personalUseOpen, setPersonalUseOpen] = useState(false);
  const [puBatchId, setPuBatchId] = useState('');
  const [puKg, setPuKg] = useState('2');
  const [puPieces, setPuPieces] = useState('0');
  const [puRecipient, setPuRecipient] = useState('');
  const [puReason, setPuReason] = useState('');
  const [puError, setPuError] = useState<string | null>(null);
  const [puBusy, setPuBusy] = useState(false);

  // Release Butchery-to-Store stock against Order modal (B2)
  const [releaseOrderMov, setReleaseOrderMov] = useState<StoreMovement | null>(null);
  const [releaseOrderId, setReleaseOrderId] = useState('');
  const [releaseNotes, setReleaseNotes] = useState('');
  const [releaseError, setReleaseError] = useState<string | null>(null);
  const [releaseBusy, setReleaseBusy] = useState(false);

  // Reject or Send Back reason modal (Production return or Request to buy)
  const [rejectTarget, setRejectTarget] = useState<
    | { kind: 'movement'; movement: StoreMovement }
    | { kind: 'requisition'; requisition: StockRequisition; decision: 'REJECTED' | 'SENT_BACK' }
    | null
  >(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectError, setRejectError] = useState<string | null>(null);
  const [rejectBusy, setRejectBusy] = useState(false);

  // Store check-in storage location override per pending return
  const [returnColdRoomByMovId, setReturnColdRoomByMovId] = useState<Record<string, string>>({});
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [reqTabOverride, setReqTabOverride] = useState<'waiting' | 'approved' | 'history' | 'all' | null>(null);

  const sortedStoreRequisitions = useMemo(() => {
    const rank = (r: StockRequisition) => {
      const wf = resolveRequisitionStatus(r);
      if (wf === 'SENT_BACK_TO_STORE') return 0;
      if (wf === 'PENDING_PROCUREMENT') return 1;
      if (wf === 'DRAFT') return 2;
      if (wf === 'APPROVED_FOR_LPO' || wf === 'LPO_CREATED') return 3;
      if (wf === 'REJECTED') return 4;
      return 5;
    };
    return [...stockRequisitions].sort((a, b) => {
      const diff = rank(a) - rank(b);
      if (diff !== 0) return diff;
      const ta = new Date(a.submittedAt ?? a.createdAt).getTime();
      const tb = new Date(b.submittedAt ?? b.createdAt).getTime();
      return tb - ta;
    });
  }, [stockRequisitions]);

  const storeWaitingReqs = useMemo(
    () =>
      sortedStoreRequisitions.filter((r) => {
        const wf = resolveRequisitionStatus(r);
        return wf === 'PENDING_PROCUREMENT' || wf === 'SENT_BACK_TO_STORE' || wf === 'DRAFT';
      }),
    [sortedStoreRequisitions]
  );
  const storeApprovedReqs = useMemo(
    () =>
      sortedStoreRequisitions.filter((r) => {
        const wf = resolveRequisitionStatus(r);
        return wf === 'APPROVED_FOR_LPO' || wf === 'LPO_CREATED';
      }),
    [sortedStoreRequisitions]
  );
  const storeCompletedReqs = useMemo(
    () =>
      sortedStoreRequisitions.filter((r) => {
        const wf = resolveRequisitionStatus(r);
        return wf === 'FULFILLED' || wf === 'REJECTED';
      }),
    [sortedStoreRequisitions]
  );
  const activeStoreReqTab: 'waiting' | 'approved' | 'history' | 'all' =
    reqTabOverride ??
    (storeWaitingReqs.length > 0
      ? 'waiting'
      : storeApprovedReqs.length > 0
        ? 'approved'
        : 'all');
  const visibleStoreRequisitions = useMemo(() => {
    if (activeStoreReqTab === 'waiting') return storeWaitingReqs;
    if (activeStoreReqTab === 'approved') return storeApprovedReqs;
    if (activeStoreReqTab === 'history') return storeCompletedReqs;
    return sortedStoreRequisitions;
  }, [
    activeStoreReqTab,
    sortedStoreRequisitions,
    storeApprovedReqs,
    storeCompletedReqs,
    storeWaitingReqs,
  ]);

  const freeBatches = useMemo(
    () =>
      stockBatches.filter(
        (b) => b.locationStage !== 'PRODUCTION' && b.remainingKg - b.reservedKg > 0
      ),
    [stockBatches]
  );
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
  const effectiveBatchId = resolveOptionId(batchId, freeBatches);
  const effectiveIssueBatchId = resolveOptionId(issueBatchId, freeBatches);
  const effectiveGrnColdRoomId = resolveOptionId(grnColdRoomId, activeColdRooms);
  const effectiveReqBranchId = resolveOptionId(reqBranchId || defaultStoreBranchId, branches);

  const openDeliveriesFromSuppliers = useMemo(
    () => getLposReadyForStoreGrn(purchaseOrders),
    [purchaseOrders]
  );

  const pendingReturnsFromProduction = useMemo(
    () =>
      storeMovements.filter(
        (m) => m.movementType === 'PRODUCTION_TO_STORE' && m.status === 'pending'
      ),
    [storeMovements]
  );

  const incomingFromButchery = useMemo(
    () =>
      storeMovements.filter(
        (m) =>
          m.movementType === 'BUTCHERY_TO_STORE' &&
          (m.status === 'pending' || (m.status === 'completed' && !m.releasedToOrderAt))
      ),
    [storeMovements]
  );

  const lowStockProducts = useMemo(
    () => products.filter((p) => getAvailableStockKg(p.id) < p.reorderLevelKg),
    [getAvailableStockKg, products]
  );

  const filteredBatches = useMemo(() => {
    return stockBatches.filter((batch) => {
      if (batch.locationStage === 'PRODUCTION') return false;
      if (batch.remainingKg <= 0) return false;
      const prod = getProduct(batch.productId);
      if (categoryFilter !== 'all' && prod?.category !== categoryFilter) return false;
      if (coldRoomFilter !== 'all' && batch.coldRoomId !== coldRoomFilter) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        batch.batchCode.toLowerCase().includes(q) ||
        (prod?.name.toLowerCase().includes(q) ?? false) ||
        (prod?.sku.toLowerCase().includes(q) ?? false)
      );
    });
  }, [categoryFilter, coldRoomFilter, getProduct, search, stockBatches]);

  const appendableStoreReqs = useMemo(
    () =>
      stockRequisitions.filter((r) => {
        const wf = resolveRequisitionStatus(r);
        return wf === 'DRAFT' || wf === 'PENDING_PROCUREMENT' || wf === 'SENT_BACK_TO_STORE';
      }),
    [stockRequisitions]
  );

  const buildGrnLinesForPo = (po: PurchaseOrder, filterSupplierId?: string) => {
    const scopedItems = filterSupplierId
      ? po.items.filter((i) => (i.supplierId ?? po.supplierId) === filterSupplierId)
      : po.items;
    const hasRemaining = scopedItems.some((i) => i.orderedKg - (i.receivedKg ?? 0) > 0.01);
    return scopedItems.map((item, idx) => {
      const already = item.receivedKg ?? 0;
      const alreadyPcs = item.receivedPieces ?? 0;
      const rem = Math.max(0, Number((item.orderedKg - already).toFixed(2)));
      const remPcs = Math.max(0, (item.orderedPieces ?? 0) - alreadyPcs);
      const defaultKg = rem > 0 ? rem : !hasRemaining && idx === 0 ? 1 : 0;
      return {
        poItemId: item.id ?? '',
        productId: item.productId,
        supplierId: item.supplierId ?? po.supplierId,
        orderedKg: item.orderedKg,
        orderedPieces: item.orderedPieces ?? 0,
        alreadyReceivedKg: already,
        alreadyReceivedPieces: alreadyPcs,
        unitCostPerKg: item.unitCostPerKg,
        receivedKg: defaultKg,
        acceptedKg: defaultKg,
        rejectedKg: 0,
        receivedPieces: remPcs,
        acceptedPieces: remPcs,
        rejectedPieces: 0,
      };
    });
  };

  const buildReturnLinesForPo = (po: PurchaseOrder, filterSupplierId?: string) => {
    const scopedItems = filterSupplierId
      ? po.items.filter((i) => (i.supplierId ?? po.supplierId) === filterSupplierId)
      : po.items;
    return scopedItems.map((item) => {
      const already = item.receivedKg ?? 0;
      const rem = Math.max(0, Number((item.orderedKg - already).toFixed(2)));
      const remPcs = Math.max(0, (item.orderedPieces ?? 0) - (item.receivedPieces ?? 0));
      return {
        poItemId: item.id ?? '',
        productId: item.productId,
        supplierId: item.supplierId ?? po.supplierId,
        orderedKg: item.orderedKg,
        remainingKg: rem > 0 ? rem : item.orderedKg,
        orderedPieces: item.orderedPieces ?? 0,
        unitCostPerKg: item.unitCostPerKg,
        returnedKg: rem > 0 ? rem : item.orderedKg,
        returnedPieces: remPcs,
        itemConditionNote: '',
      };
    });
  };

  const openReturnSupModalForPo = (po: PurchaseOrder, presetSupId?: string, presetNotes?: string, presetDn?: string) => {
    const distinctSups = Array.from(new Set(po.items.map((i) => i.supplierId ?? po.supplierId)));
    const targetSup = presetSupId || distinctSups[0] || po.supplierId;
    setReturnSupSupplierId(targetSup);
    setReturnSupDate(getNairobiTodayKey());
    setReturnSupDn(presetDn ?? '');
    setReturnSupTemp(6.5);
    setReturnSupReason('SPOILT_BAD');
    setReturnSupNotes(presetNotes ?? '');
    setReturnSupLines(buildReturnLinesForPo(po, targetSup));
    setReturnSupError(null);
    setReturnSupPo(po);
  };

  const openGrnModalForPo = (po: PurchaseOrder, presetSupId?: string) => {
    const distinctSups = Array.from(new Set(po.items.map((i) => i.supplierId ?? po.supplierId)));
    const targetSup = presetSupId || distinctSups[0] || po.supplierId;
    setAppendToGrnTarget(null);
    setGrnSupplierId(targetSup);
    setGrnIsPartial(false);
    setGrnQualityPassed(true);
    setGrnRejectionReason('SPOILT_BAD');
    setGrnLineInputs(buildGrnLinesForPo(po, targetSup));
    setGrnReceivedDate(getNairobiTodayKey());
    setGrnDeliveryNoteNumber('');
    setGrnCondition('Fresh / Good');
    setGrnConditionNotes('');
    setGrnColdRoomId(activeColdRooms[0]?.id ?? '');
    setGrnError(null);
    setGrnPo(po);
  };

  const openReceiveBalanceForGrn = (g: GoodsReceivedNote) => {
    const po = purchaseOrders.find((p) => p.id === g.poId);
    if (!po) return;
    setAppendToGrnTarget(g);
    setGrnSupplierId(g.supplierId);
    setGrnIsPartial(false);
    setGrnLineInputs(buildGrnLinesForPo(po, g.supplierId));
    setGrnReceivedDate(getNairobiTodayKey());
    setGrnDeliveryNoteNumber('');
    setGrnCondition('Fresh / Good');
    setGrnConditionNotes(`Balance under ${g.grnNumber}`);
    setGrnColdRoomId(g.coldRoomId || activeColdRooms[0]?.id || '');
    setGrnError(null);
    setGrnPo(po);
  };

  const openNewRequestModal = (prefillLowStock = false) => {
    setEditingReq(null);
    setAppendToReqId('');
    setReqError(null);
    setReqBranchId(defaultStoreBranchId);
    if (prefillLowStock && lowStockProducts.length > 0) {
      setReqTitle('Restock low meat cuts');
      setReqItems(
        lowStockProducts.slice(0, 4).map((p) => ({
          productId: p.id,
          requestedKg: Math.max(20, Math.round(p.reorderLevelKg * 2)),
          requestedPieces: 0,
          purpose: 'Running low in Store',
        }))
      );
    } else {
      setReqTitle('');
      setReqItems([
        { productId: products[0]?.id ?? '', requestedKg: 100, requestedPieces: 0, purpose: '' },
      ]);
    }
    setReqNotes('');
    setReqModalOpen(true);
  };

  const openFixRequestModal = (req: StockRequisition) => {
    setEditingReq(req);
    setAppendToReqId('');
    setReqError(null);
    setReqTitle(req.title);
    setReqBranchId(req.targetBranchId);
    setReqNotes(req.notes ?? '');
    setReqItems(
      req.items.length > 0
        ? req.items.map((it) => ({
          productId: it.productId,
          requestedKg: it.requestedKg,
          requestedPieces: it.requestedPieces ?? 0,
          purpose: it.purpose ?? '',
        }))
        : [{ productId: products[0]?.id ?? '', requestedKg: 100, requestedPieces: 0, purpose: '' }]
    );
    setReqModalOpen(true);
  };

  const openIssueModal = (presetBatch?: StockBatch) => {
    const target = presetBatch ?? freeBatches[0];
    if (target) {
      const freeKg = Math.max(0.5, Number((target.remainingKg - target.reservedKg).toFixed(2)));
      setIssueBatchId(target.id);
      setIssueQtyKg(Math.min(40, freeKg));
    }
    setIssueNotes('');
    setIssueError(null);
    setIssueModalOpen(true);
  };

  // Deep-link from "My Work Today" panel or notification alerts
  useEffect(() => {
    if (!guidedFocus) return;
    const { section, referenceId } = guidedFocus;
    const timer = window.setTimeout(() => {
      if (section === 'receive_meat') {
        const targetPo =
          (referenceId
            ? openDeliveriesFromSuppliers.find((p) => p.id === referenceId)
            : undefined) ?? openDeliveriesFromSuppliers[0];
        document
          .getElementById('store-receive-section')
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        if (targetPo && canReceiveSupplier) {
          setGrnLineInputs(buildGrnLinesForPo(targetPo));
          setGrnReceivedDate(getNairobiTodayKey());
          setGrnDeliveryNoteNumber('');
          setGrnColdRoomId(activeColdRooms[0]?.id ?? '');
          setGrnError(null);
          setGrnPo(targetPo);
        }
      } else if (section === 'issue_production') {
        if (freeBatches.length > 0 && canManageStore) {
          const target = freeBatches[0];
          const freeKg = Math.max(0.5, Number((target.remainingKg - target.reservedKg).toFixed(2)));
          setIssueBatchId(target.id);
          setIssueQtyKg(Math.min(40, freeKg));
          setIssueNotes('');
          setIssueError(null);
          setIssueModalOpen(true);
        } else {
          document
            .getElementById('store-stock-list')
            ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      } else if (section === 'accept_returns') {
        document
          .getElementById('store-returns-section')
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else if (section === 'fix_requisition') {
        const targetReq =
          (referenceId ? stockRequisitions.find((r) => r.id === referenceId) : undefined) ??
          stockRequisitions.find((r) => resolveRequisitionStatus(r) === 'SENT_BACK_TO_STORE');
        document
          .getElementById('store-requests-section')
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        if (targetReq && isStoreOfficer && resolveRequisitionStatus(targetReq) === 'SENT_BACK_TO_STORE') {
          setEditingReq(targetReq);
          setReqError(null);
          setReqTitle(targetReq.title);
          setReqBranchId(targetReq.targetBranchId);
          setReqNotes(targetReq.notes ?? '');
          setReqItems(
            targetReq.items.length > 0
              ? targetReq.items.map((it) => ({
                productId: it.productId,
                requestedKg: it.requestedKg,
                requestedPieces: it.requestedPieces ?? 0,
                purpose: it.purpose ?? '',
              }))
              : [{ productId: products[0]?.id ?? '', requestedKg: 100, requestedPieces: 0, purpose: '' }]
          );
          setReqModalOpen(true);
        }
      } else if (section === 'ask_to_buy') {
        document
          .getElementById('store-requests-section')
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        if (!referenceId && isStoreOfficer && lowStockProducts.length > 0) {
          setEditingReq(null);
          setAppendToReqId('');
          setReqError(null);
          setReqTitle('Restock low meat cuts');
          setReqNotes('');
          setReqItems(
            lowStockProducts.slice(0, 4).map((p) => ({
              productId: p.id,
              requestedKg: Math.max(20, Math.round(p.reorderLevelKg * 2)),
              requestedPieces: 0,
              purpose: 'Running low in Store',
            }))
          );
          setReqModalOpen(true);
        }
      } else if (section === 'wastage') {
        document
          .getElementById('store-wastage-section')
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else if (section === 'stock_list') {
        document
          .getElementById('store-stock-list')
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      clearGuidedFocus();
    }, 60);
    return () => window.clearTimeout(timer);
  }, [
    activeColdRooms,
    canManageStore,
    canReceiveSupplier,
    clearGuidedFocus,
    coldRooms,
    freeBatches,
    guidedFocus,
    isStoreOfficer,
    lowStockProducts,
    openDeliveriesFromSuppliers,
    products,
    stockRequisitions,
  ]);

  const handleGrnSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!grnPo || grnBusy) return;
    setGrnError(null);
    if (!effectiveGrnColdRoomId) {
      setGrnError('Cold room is missing. Pick the cold room where you will store this meat.');
      return;
    }
    const activeLines = grnLineInputs.filter((l) => l.receivedKg > 0 || l.acceptedKg > 0 || l.rejectedKg > 0);
    if (activeLines.length === 0) {
      setGrnError('Enter received weight (more than 0 kg) for at least one meat cut.');
      return;
    }
    for (const ln of activeLines) {
      const pname = getProduct(ln.productId)?.name ?? ln.productId;
      if (ln.receivedKg <= 0 || ln.acceptedKg <= 0) {
        setGrnError(`${pname}: Received and Accepted weight must both be greater than 0 kg (or set row to 0 if not delivered).`);
        return;
      }
      if (Math.abs(ln.acceptedKg + ln.rejectedKg - ln.receivedKg) > 0.02) {
        setGrnError(`${pname}: Accepted kg + Rejected kg must equal Received kg.`);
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
      const res = appendToGrnTarget
        ? await receiveGrnBalance({
            grnId: appendToGrnTarget.id,
            coldRoomId: effectiveGrnColdRoomId,
            items: activeLines.map((l) => ({
              poItemId: l.poItemId,
              receivedWeightKg: l.receivedKg,
              acceptedKg: l.acceptedKg,
              rejectedKg: l.rejectedKg,
              receivedPieces: l.receivedPieces,
              acceptedPieces: l.acceptedPieces,
              rejectedPieces: l.rejectedPieces,
              unitCostPerKg: l.unitCostPerKg,
            })),
            receivedDate: grnReceivedDate || getNairobiTodayKey(),
            deliveryNoteNumber: grnDeliveryNoteNumber.trim(),
            condition: grnCondition,
            conditionNotes: grnConditionNotes.trim() || undefined,
            tempAtIntakeC: 1.6,
            qualityGrade: grnQualityGrade,
            qualityPassed: grnQualityPassed,
            expiryDate: grnExpiryDate,
            isPartialDelivery: grnIsPartial,
            ...(totalRejectedKg > 0 ? { rejectionReason: grnRejectionReason } : {}),
          })
        : await recordGoodsReceived({
            poId: grnPo.id,
            supplierId: grnSupplierId || undefined,
            poItemId: activeLines[0]?.poItemId || grnPo.items[0]?.id,
            items: activeLines.map((l) => ({
              poItemId: l.poItemId,
              receivedWeightKg: l.receivedKg,
              acceptedKg: l.acceptedKg,
              rejectedKg: l.rejectedKg,
              orderedPieces: l.orderedPieces,
              receivedPieces: l.receivedPieces,
              acceptedPieces: l.acceptedPieces,
              rejectedPieces: l.rejectedPieces,
              unitCostPerKg: l.unitCostPerKg,
            })),
            coldRoomId: effectiveGrnColdRoomId,
            receivedWeightKg: totalReceivedKg,
            acceptedKg: totalAcceptedKg,
            rejectedKg: totalRejectedKg,
            isPartialDelivery: grnIsPartial,
            receivedDate: grnReceivedDate || getNairobiTodayKey(),
            deliveryNoteNumber: grnDeliveryNoteNumber.trim(),
            condition: grnCondition,
            conditionNotes: grnConditionNotes.trim() || undefined,
            tempAtIntakeC: 1.6,
            qualityGrade: grnQualityGrade,
            qualityPassed: grnQualityPassed,
            expiryDate: grnExpiryDate,
            ...(totalRejectedKg > 0 ? { rejectionReason: grnRejectionReason } : {}),
          });
      if (!res.ok) {
        setGrnError(res.message);
        return;
      }
      setGrnPo(null);
      setAppendToGrnTarget(null);
    } finally {
      setGrnBusy(false);
    }
  };

  const handleReturnToSupplierSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!returnSupPo || returnSupBusy) return;
    setReturnSupError(null);
    const activeLines = returnSupLines.filter(
      (l) => l.returnedKg > 0 || l.returnedPieces > 0
    );
    if (activeLines.length === 0) {
      setReturnSupError('Enter returned weight (kg) or pieces greater than 0 for at least one spoilt/bad item.');
      return;
    }
    if (returnSupNotes.trim().length < 3) {
      setReturnSupError('Describe why the goods were rejected on arrival (at least 3 letters, e.g. bad smell, slimy surface, warm load).');
      return;
    }
    setReturnSupBusy(true);
    try {
      const res = await recordSupplierReturn({
        poId: returnSupPo.id,
        supplierId: returnSupSupplierId || undefined,
        returnDate: returnSupDate || getNairobiTodayKey(),
        deliveryNoteNumber: returnSupDn.trim() || undefined,
        tempAtInspectionC: returnSupTemp,
        inspectionReason: returnSupReason,
        conditionNotes: returnSupNotes.trim(),
        items: activeLines.map((l) => ({
          poItemId: l.poItemId || undefined,
          productId: l.productId,
          returnedKg: l.returnedKg,
          returnedPieces: l.returnedPieces,
          unitCostPerKg: l.unitCostPerKg,
          itemConditionNote: l.itemConditionNote.trim() || undefined,
        })),
      });
      if (!res.ok) {
        setReturnSupError(res.message);
        return;
      }
      setReturnSupPo(null);
    } finally {
      setReturnSupBusy(false);
    }
  };

  const handleIssueSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (issueBusy) return;
    setIssueError(null);
    if (!effectiveIssueBatchId) {
      setIssueError('No meat batch selected. Pick a meat batch from Store first.');
      return;
    }
    if (issueQtyKg <= 0) {
      setIssueError('Weight must be more than 0 kg. Type how many kg you are giving to Production.');
      return;
    }
    setIssueBusy(true);
    try {
      const res = await issueToProduction({
        batchId: effectiveIssueBatchId,
        quantityKg: issueQtyKg,
        notes: issueNotes,
      });
      if (!res.ok) {
        setIssueError(res.message);
        return;
      }
      setIssueModalOpen(false);
    } finally {
      setIssueBusy(false);
    }
  };

  const handleCreateRequisition = async (submitNow: boolean) => {
    if (reqBusy) return;
    setReqError(null);
    const isAddingToExisting = !editingReq && Boolean(appendToReqId);
    if (!isAddingToExisting && reqTitle.trim().length < 3) {
      setReqError('Please write a short title (at least 3 letters), e.g. "Need beef for weekend".');
      return;
    }
    const cleanItems = reqItems
      .map((line) => ({
        productId: line.productId || products[0]?.id || '',
        requestedKg: Number(line.requestedKg) || 0,
        requestedPieces: Math.max(0, Math.round(Number(line.requestedPieces) || 0)),
        purpose: line.purpose.trim() || undefined,
      }))
      .filter((l) => l.productId && (l.requestedKg > 0 || l.requestedPieces > 0));
    if (cleanItems.length === 0) {
      setReqError('Add at least one meat cut and enter kg or pieces greater than 0.');
      return;
    }
    setReqBusy(true);
    try {
      const res = editingReq
        ? await submitRequisition(editingReq.id, {
          title: reqTitle.trim(),
          notes: reqNotes.trim() || undefined,
          items: cleanItems,
        })
        : isAddingToExisting
          ? await addItemsToRequisition({
            requisitionId: appendToReqId,
            title: reqTitle.trim().length >= 3 ? reqTitle.trim() : undefined,
            notes: reqNotes.trim() || undefined,
            items: cleanItems,
          })
          : await createRequisition({
            title: reqTitle.trim(),
            targetBranchId: effectiveReqBranchId,
            notes: reqNotes.trim() || undefined,
            submitNow,
            items: cleanItems,
          });
      if (!res.ok) {
        setReqError(res.message);
        return;
      }
      setReqModalOpen(false);
      setEditingReq(null);
      setAppendToReqId('');
      setReqTitle('');
      setReqNotes('');
      setReqItems([{ productId: products[0]?.id ?? '', requestedKg: 100, requestedPieces: 0, purpose: '' }]);
    } finally {
      setReqBusy(false);
    }
  };

  const handleRejectConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget || rejectBusy) return;
    setRejectError(null);
    if (rejectReason.trim().length < 3) {
      setRejectError('Please write a clear reason (at least 3 letters) so the sender knows what to fix.');
      return;
    }
    setRejectBusy(true);
    try {
      const res =
        rejectTarget.kind === 'movement'
          ? await rejectStoreMovement(rejectTarget.movement.id, rejectReason.trim())
          : await decideRequisition(
            rejectTarget.requisition.id,
            rejectTarget.decision,
            rejectReason.trim()
          );
      if (!res.ok) {
        setRejectError(res.message);
        return;
      }
      setRejectTarget(null);
      setRejectReason('');
    } finally {
      setRejectBusy(false);
    }
  };

  const selectedBatch = stockBatches.find((b) => b.id === effectiveBatchId);

  const handleWastageSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (wastageBusy) return;
    setFormError(null);
    if (!effectiveBatchId) {
      setFormError('Pick the meat batch that was spoilt or lost.');
      return;
    }
    if (quantityKg <= 0) {
      setFormError('Type how many kg was spoilt or lost (must be more than 0).');
      return;
    }
    if (reason.trim().length < 3) {
      setFormError('Write why the meat was spoilt or lost (at least 3 letters).');
      return;
    }
    setWastageBusy(true);
    try {
      const res = await recordWastage({ batchId: effectiveBatchId, quantityKg, reason });
      if (!res.ok) {
        setFormError(res.message);
        return;
      }
      setWastageOpen(false);
      setReason('');
      setQuantityKg(6);
    } finally {
      setWastageBusy(false);
    }
  };

  const openReconcileModal = (batch: StockBatch) => {
    setReconcileError(null);
    setDestRoomId(batch.coldRoomId);
    setCountedKg(batch.remainingKg);
    setReconcileReason('');
    setReconcileBatch(batch);
  };

  const handleReconcileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reconcileBatch || reconcileBusy) return;
    setReconcileError(null);
    if (reconcileReason.trim().length < 3) {
      setReconcileError('Write why you changed the count or moved this meat (at least 3 letters).');
      return;
    }
    if (countedKg < reconcileBatch.reservedKg) {
      setReconcileError(
        `You typed ${formatKg(countedKg)}, but ${formatKg(reconcileBatch.reservedKg)} is already reserved for orders. Check the scale again or speak to your Manager.`
      );
      return;
    }
    const deltaKg = countedKg - reconcileBatch.remainingKg;
    if (deltaKg < -15 && !roleMeta.canApproveWastageOver15kg) {
      setReconcileError(
        'A drop over 15 kg needs Finance approval. Use "Record spoilt / lost meat" instead so it goes to Finance.'
      );
      return;
    }
    setReconcileBusy(true);
    try {
      const res = await reconcileStockBatch({
        batchId: reconcileBatch.id,
        coldRoomId: destRoomId,
        countedRemainingKg: countedKg,
        reason: reconcileReason,
      });
      if (!res.ok) {
        setReconcileError(res.message);
        return;
      }
      setReconcileBatch(null);
    } finally {
      setReconcileBusy(false);
    }
  };

  // Step-by-step flow builders for Store
  const todayKey = getNairobiTodayKey();
  const grnsReceivedToday = grns.filter((g) => isSameNairobiDay(g.receivedAt, todayKey));
  const issuedTodayToProduction = storeMovements.filter(
    (m) => m.movementType === 'STORE_TO_PRODUCTION' && isSameNairobiDay(m.createdAt, todayKey)
  );
  const pendingSentToProduction = storeMovements.filter(
    (m) => m.movementType === 'STORE_TO_PRODUCTION' && m.status === 'pending'
  );
  const returnsAcceptedToday = storeMovements.filter(
    (m) =>
      m.movementType === 'PRODUCTION_TO_STORE' &&
      m.status === 'completed' &&
      isSameNairobiDay(m.receivedAt ?? m.createdAt, todayKey)
  );

  const meatFlowSteps: GuidedStepItem[] = (() => {
    const hasOpenDeliveries = openDeliveriesFromSuppliers.length > 0;
    const unsentOrReturnedGrns = grns.filter((g) => {
      const st = resolveGrnStatus(g);
      return st === 'RECORDED' || st === 'RETURNED_TO_STORE';
    });
    const hasReturns = pendingReturnsFromProduction.length > 0;
    const hasFreeMeat = freeBatches.length > 0;

    const step1: GuidedStepItem = hasOpenDeliveries || unsentOrReturnedGrns.length > 0
      ? {
        stepNumber: 1,
        title: 'Receive meat & Send GRN',
        description: 'Weigh arriving meat (accepted vs rejected), print numbered GRN, and send it to Procurement.',
        status: 'current',
        statusNote:
          unsentOrReturnedGrns.length > 0
            ? `${unsentOrReturnedGrns.length} GRN ready to print/send to Procurement`
            : `${openDeliveriesFromSuppliers.length} approved supplier order${openDeliveriesFromSuppliers.length > 1 ? 's' : ''} awaiting delivery`,
        actionLabel: hasOpenDeliveries ? 'Receive meat' : 'Send GRN to Procurement',
        onAction: () => {
          document
            .getElementById(hasOpenDeliveries ? 'store-receive-section' : 'store-grn-list')
            ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          if (canReceiveSupplier && openDeliveriesFromSuppliers[0]) {
            openGrnModalForPo(openDeliveriesFromSuppliers[0]);
          }
        },
      }
      : grnsReceivedToday.length > 0
        ? {
          stepNumber: 1,
          title: 'Receive meat',
          description: 'Supplier deliveries checked in and placed in Store cold rooms.',
          status: 'done',
          statusNote: `${grnsReceivedToday.length} delivery received today`,
        }
        : {
          stepNumber: 1,
          title: 'Receive meat',
          description: 'Weigh arriving supplier meat and put it into cold rooms.',
          status: 'locked',
          lockReason:
            'Locked: No approved supplier order is waiting right now. Use "Ask to buy stock" below to request new stock.',
        };

    const step2: GuidedStepItem = !hasFreeMeat
      ? {
        stepNumber: 2,
        title: 'Give meat to Production',
        description: 'Release meat batches from Store cold rooms to the Production floor.',
        status: 'locked',
        lockReason: 'Locked: Receive meat into Store first before giving meat to Production.',
      }
      : issuedTodayToProduction.length > 0
        ? {
          stepNumber: 2,
          title: 'Give meat to Production',
          description: 'Meat released to Production for cutting and packing.',
          status: 'done',
          statusNote: `${issuedTodayToProduction.length} batch sent today`,
          actionLabel: canManageStore ? 'Give more meat' : undefined,
          onAction: canManageStore ? () => openIssueModal() : undefined,
        }
        : {
          stepNumber: 2,
          title: 'Give meat to Production',
          description: 'Pick a cold room batch and give it to Production to cut and pack.',
          status: hasOpenDeliveries ? 'next' : 'current',
          statusNote: `${freeBatches.length} batch${freeBatches.length === 1 ? '' : 'es'} ready in Store`,
          actionLabel: canManageStore ? 'Give meat to Production' : undefined,
          onAction: canManageStore ? () => openIssueModal() : undefined,
        };

    const step3: GuidedStepItem = {
      stepNumber: 3,
      title: 'Production cuts & sends out',
      description:
        'Production confirms your meat, cuts it, and sends to Butcheries, Orders, or back to Store.',
      status:
        pendingSentToProduction.length > 0
          ? 'current'
          : hasReturns || returnsAcceptedToday.length > 0
            ? 'done'
            : 'next',
      statusNote:
        pendingSentToProduction.length > 0
          ? `Waiting for Production to confirm ${pendingSentToProduction.length} transfer (${formatWaitDuration(pendingSentToProduction[0].createdAt)})`
          : 'Handled by Production team',
    };

    const step4: GuidedStepItem = hasReturns
      ? {
        stepNumber: 4,
        title: 'Accept returned meat',
        description: 'Check finished meat returned from Production and place it in a cold room.',
        status: 'current',
        statusNote: `${pendingReturnsFromProduction.length} return waiting now`,
        actionLabel: 'Accept returned meat',
        onAction: () => {
          document
            .getElementById('store-returns-section')
            ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        },
      }
      : returnsAcceptedToday.length > 0
        ? {
          stepNumber: 4,
          title: 'Accept returned meat',
          description: 'Returned meat from Production has been checked into Store.',
          status: 'done',
          statusNote: `${returnsAcceptedToday.length} accepted today`,
        }
        : {
          stepNumber: 4,
          title: 'Accept returned meat',
          description: 'Check finished meat sent back from Production into Store.',
          status: 'locked',
          lockReason: 'Locked: Production has not sent any meat back to Store yet.',
        };

    return [step1, step2, step3, step4];
  })();

  // Strict 8-step restocking tracker for the most recent active Request to buy
  const trackedRequisition = useMemo(() => {
    const sentBack = stockRequisitions.find(
      (r) => resolveRequisitionStatus(r) === 'SENT_BACK_TO_STORE'
    );
    if (sentBack) return sentBack;
    const pending = stockRequisitions.find(
      (r) => resolveRequisitionStatus(r) === 'PENDING_PROCUREMENT'
    );
    if (pending) return pending;
    const approved = stockRequisitions.find((r) => {
      const wf = resolveRequisitionStatus(r);
      return wf === 'APPROVED_FOR_LPO' || wf === 'LPO_CREATED';
    });
    if (approved) return approved;
    return stockRequisitions[0] ?? null;
  }, [stockRequisitions]);

  const restockingSteps: GuidedStepItem[] = (() => {
    const req = trackedRequisition;
    const reqWf = req ? resolveRequisitionStatus(req) : null;
    const linkedPo = req
      ? purchaseOrders.find((po) => po.requisitionId === req.id && resolveLpoStatus(po) !== 'REJECTED')
      : openDeliveriesFromSuppliers[0];
    const poWf = linkedPo ? resolveLpoStatus(linkedPo) : null;
    const linkedInvoice = linkedPo
      ? supplierInvoices.find((inv) => inv.poId === linkedPo.id)
      : undefined;

    const reqNeedsFix = reqWf === 'SENT_BACK_TO_STORE';
    const reqIsDraft = reqWf === 'DRAFT';
    const reqIsPending = reqWf === 'PENDING_PROCUREMENT';
    const reqIsApproved = reqWf === 'APPROVED_FOR_LPO' || reqWf === 'LPO_CREATED' || reqWf === 'FULFILLED' || Boolean(linkedPo);

    const poExists = Boolean(linkedPo);
    const pastFinance = Boolean(
      poWf &&
      [
        'PENDING_MANAGER_APPROVAL',
        'PENDING_DIRECTOR_APPROVAL',
        'PENDING_FINANCE_RELEASE',
        'READY_TO_SEND_SUPPLIER',
        'SENT_TO_SUPPLIER',
        'PARTIALLY_RECEIVED',
        'GOODS_RECEIVED',
        'CLOSED_PAID',
      ].includes(poWf)
    );
    const pastDirector = Boolean(
      poWf &&
      [
        'PENDING_FINANCE_RELEASE',
        'READY_TO_SEND_SUPPLIER',
        'SENT_TO_SUPPLIER',
        'PARTIALLY_RECEIVED',
        'GOODS_RECEIVED',
        'CLOSED_PAID',
      ].includes(poWf)
    );
    const pastRelease = Boolean(
      poWf &&
      [
        'READY_TO_SEND_SUPPLIER',
        'SENT_TO_SUPPLIER',
        'PARTIALLY_RECEIVED',
        'GOODS_RECEIVED',
        'CLOSED_PAID',
      ].includes(poWf)
    );
    const sentToSupplier = Boolean(
      poWf && ['SENT_TO_SUPPLIER', 'PARTIALLY_RECEIVED', 'GOODS_RECEIVED', 'CLOSED_PAID'].includes(poWf)
    );
    const poReceived = Boolean(poWf && (poWf === 'GOODS_RECEIVED' || poWf === 'CLOSED_PAID'));
    const invPaid = Boolean(
      poWf === 'CLOSED_PAID' || (linkedInvoice && (linkedInvoice.paidAt || linkedInvoice.status === 'completed'))
    );

    return [
      {
        stepNumber: 1,
        title: 'Store asks to buy',
        description: 'Store sends a stock request to Procurement and waits for review.',
        status: !req || reqNeedsFix || reqIsDraft ? 'current' : 'done',
        statusNote: reqNeedsFix
          ? `Sent back: "${req?.rejectionReason}"`
          : req
            ? `${req.reqNumber} sent`
            : 'Start here when meat runs low',
        actionLabel: reqNeedsFix && isStoreOfficer
          ? 'Fix & send request again'
          : isStoreOfficer
            ? 'Ask to buy stock'
            : undefined,
        onAction: reqNeedsFix && req && isStoreOfficer
          ? () => openFixRequestModal(req)
          : isStoreOfficer
            ? () => openNewRequestModal(lowStockProducts.length > 0)
            : undefined,
      },
      {
        stepNumber: 2,
        title: 'Procurement reviews & makes LPO',
        description: 'Procurement approves your request, makes the LPO, and sends it to Finance.',
        status: reqIsPending || (reqIsApproved && !poExists)
          ? 'current'
          : poExists
            ? 'done'
            : 'locked',
        statusNote: reqIsPending
          ? `Waiting on Procurement · ${formatWaitDuration(req?.submittedAt ?? req?.createdAt)}`
          : reqIsApproved && !poExists
            ? 'Approved! Procurement is creating the LPO'
            : linkedPo
              ? `LPO ${linkedPo.poNumber} sent to Finance`
              : undefined,
        lockReason: 'Locked: Store must send a Request to buy in Step 1 first.',
      },
      {
        stepNumber: 3,
        title: 'Finance checks funds',
        description: 'Finance verifies enough KSh money in accounts before approving.',
        status: pastFinance
          ? 'done'
          : poWf === 'PENDING_FINANCE_APPROVAL'
            ? 'current'
            : 'locked',
        statusNote:
          poWf === 'PENDING_FINANCE_APPROVAL'
            ? `Waiting on Finance · ${formatWaitDuration(linkedPo?.submittedAt ?? linkedPo?.createdAt)}`
            : pastFinance
              ? `Funds checked by ${linkedPo?.financeApprovedByName ?? 'Finance'}`
              : undefined,
        lockReason: 'Locked: Wait for Procurement to submit the LPO first.',
      },
      {
        stepNumber: 4,
        title: 'Manager & Director approve',
        description: 'Manager approves Step 5, then Director approves Step 6 in exact order.',
        status: pastDirector
          ? 'done'
          : poWf === 'PENDING_MANAGER_APPROVAL' || poWf === 'PENDING_DIRECTOR_APPROVAL'
            ? 'current'
            : 'locked',
        statusNote:
          poWf === 'PENDING_MANAGER_APPROVAL'
            ? 'Waiting for Manager approval (Step 5)'
            : poWf === 'PENDING_DIRECTOR_APPROVAL'
              ? 'Waiting for Director approval (Step 6)'
              : pastDirector
                ? 'Signed by Manager & Director'
                : undefined,
        lockReason: 'Locked: Finance must confirm funds first.',
      },
      {
        stepNumber: 5,
        title: 'Finance releases & Proc sends',
        description: 'Finance returns Director-approved LPO to Procurement to print and send.',
        status: sentToSupplier
          ? 'done'
          : poWf === 'PENDING_FINANCE_RELEASE' || pastRelease
            ? 'current'
            : 'locked',
        statusNote: sentToSupplier
          ? 'Sent to supplier — delivery on the way!'
          : poWf === 'PENDING_FINANCE_RELEASE'
            ? 'Director signed — Waiting Finance release (Step 7)'
            : poWf === 'READY_TO_SEND_SUPPLIER'
              ? 'Finance released — Procurement sending to supplier'
              : undefined,
        lockReason: 'Locked: Director approval & Finance release must finish first.',
      },
      {
        stepNumber: 6,
        title: 'Receive meat & pay supplier',
        description: 'Store receives meat (GRN), Procurement uploads bill, Finance pays.',
        status: invPaid
          ? 'done'
          : sentToSupplier || poReceived
            ? 'current'
            : 'locked',
        statusNote: invPaid
          ? 'Meat received & supplier paid'
          : poReceived
            ? 'Meat received — Procurement/Finance handling bill'
            : sentToSupplier
              ? 'Ready for Store to receive when truck arrives'
              : undefined,
        lockReason: 'Locked: Wait until Procurement sends the approved LPO to the supplier.',
        actionLabel:
          sentToSupplier && !poReceived && linkedPo && canReceiveSupplier ? 'Receive meat' : undefined,
        onAction:
          sentToSupplier && !poReceived && linkedPo && canReceiveSupplier
            ? () => openGrnModalForPo(linkedPo)
            : undefined,
      },
    ];
  })();

  return (
    <div className="vb-stock-screen space-y-6">
      {/* Guided Step-by-Step Flows for Store */}
      {canManageStore && (
        <div className="space-y-4">
          <StepFlowBar
            heading="Today's Meat Flow (Step by Step)"
            subheading="Follow Steps 1 to 4 in order. Tap the big red button on the step marked You are here."
            steps={meatFlowSteps}
          />
          <StepFlowBar
            heading={
              trackedRequisition
                ? `Buying More Meat · Tracking ${trackedRequisition.reqNumber}`
                : 'Buying More Meat (Steps 1 to 6)'
            }
            subheading="How restocking moves from Store → Procurement → Finance → Supplier → Back to Store."
            steps={restockingSteps}
          />
        </div>
      )}
      {/* Store Distribution (3 Destinations), Production Requests & Return Inspection */}
      <StoreDistributionHub />

      {/* Store Storage Areas Filter Bar */}
      <section
        className={`vb-stock-rooms-grid grid grid-cols-1 gap-4 ${activeColdRooms.length <= 1 ? 'max-w-md' : 'sm:grid-cols-2 lg:grid-cols-5'
          }`}
      >
        {activeColdRooms.map((cr) => {
          const roomBatches = stockBatches.filter(
            (b) => b.coldRoomId === cr.id && (!b.locationStage || b.locationStage === 'STORE') && b.remainingKg > 0
          );
          const usedKg = roomBatches.reduce((s, b) => s + b.remainingKg, 0);
          const pct = Math.min(100, Math.round((usedKg / cr.capacityKg) * 100));
          const isSelected = coldRoomFilter === cr.id;

          return (
            <button
              key={cr.id}
              type="button"
              onClick={() => setColdRoomFilter(isSelected ? 'all' : cr.id)}
              className="vb-card vb-card-interactive rounded-[20px] p-4 border text-left w-full cursor-pointer flex flex-col justify-between gap-2"
              style={{
                borderColor: isSelected ? 'var(--vb-accent-strong)' : 'var(--vb-line)',
                boxShadow: isSelected ? '0 0 0 2px var(--vb-accent-soft)' : undefined,
              }}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-xs font-bold leading-snug">{cr.name}</span>
                <Snowflake
                  className="w-4 h-4 shrink-0"
                  strokeWidth={1.65}
                  style={{ color: isSelected ? 'var(--vb-accent-strong)' : 'var(--vb-gold)' }}
                />
              </div>
              <p className="text-2xl font-bold tabular-nums tracking-tight">
                {formatKg(usedKg, 0)}
              </p>
              <div className="flex justify-between text-[11px] font-medium" style={{ color: 'var(--vb-text-muted)' }}>
                <span>{roomBatches.length} batch(es)</span>
                <span>{pct}% occupied</span>
              </div>
            </button>
          );
        })}
      </section>

      {/* Low Stock Alert Strip */}
      {lowStockProducts.length > 0 && (
        <section
          className="rounded-2xl p-4 border flex flex-wrap items-center justify-between gap-3"
          style={{
            backgroundColor: 'var(--vb-warning-soft)',
            borderColor: 'rgba(154, 91, 0, 0.32)',
            color: 'var(--vb-warning)',
          }}
        >
          <div className="flex items-center gap-2.5 text-sm font-semibold">
            <AlertTriangle className="w-5 h-5 shrink-0" />
            <span>
              <strong>{lowStockProducts.length} meat cut{lowStockProducts.length === 1 ? '' : 's'} running low:</strong>{' '}
              {lowStockProducts
                .map((p) => `${p.name} (${formatKg(getAvailableStockKg(p.id), 0)} left)`)
                .join(' · ')}
            </span>
          </div>
          {isStoreOfficer && (
            <button
              type="button"
              onClick={() => openNewRequestModal(true)}
              className="vb-btn-primary px-4 py-2 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ClipboardList className="w-4 h-4" />
              Ask to buy stock
            </button>
          )}
        </section>
      )}

      {/* Visual Product Catalog Strip */}
      <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {(['beef', 'goat', 'lamb', 'mutton', 'fish', 'chicken', 'capon', 'pork', 'other'] as ProductCategory[])
          .filter((cat) => products.some((p) => p.category === cat))
          .map((cat) => {
            const catProducts = products.filter((p) => p.category === cat);
            const catTotalKg = catProducts.reduce((s, p) => s + getTotalStockKg(p.id), 0);
            const heroImg = catProducts[0]?.imageUrl ?? '/images/beef-primal.jpg';
            const active = categoryFilter === cat;

            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(active ? 'all' : cat)}
                className="vb-card rounded-[20px] overflow-hidden text-left relative h-36 cursor-pointer border group"
                style={{
                  borderColor: active ? 'var(--vb-accent-strong)' : 'var(--vb-line)',
                  boxShadow: active ? '0 0 0 2px var(--vb-accent-soft)' : undefined,
                }}
              >
                <img
                  src={heroImg}
                  alt={CATEGORY_LABELS[cat]}
                  className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                />
                <div
                  className="absolute inset-0"
                  style={{
                    background:
                      'linear-gradient(120deg, rgba(28,27,38,0.88) 15%, rgba(46,44,68,0.54) 70%, rgba(28,27,38,0.78) 100%)',
                  }}
                />
                <div className="relative z-10 h-full p-4 flex flex-col justify-between text-white">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#d2cbf7]">
                      <MeatCategoryIcon category={cat} className="w-4 h-4" />
                      {CATEGORY_LABELS[cat]}
                    </span>
                    <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-black/45 border border-white/25 text-white">
                      {catProducts.length} SKUs
                    </span>
                  </div>
                  <div>
                    <p className="text-2xl font-bold tabular-nums tracking-tight">
                      {formatKg(catTotalKg, 0)}
                    </p>
                    <p className="text-[11px] text-white/85">
                      {active ? 'Showing filtered batches (click to clear)' : 'Click to filter store batches'}
                    </p>
                  </div>
                </div>
              </button>
            );
          })}
      </section>

      {/* Toolbar & Big Action Buttons */}
      <div className="vb-card rounded-[20px] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-lg">
          <Search
            className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2"
            style={{ color: 'var(--vb-text-soft)' }}
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Find meat by name or batch code..."
            className="w-full pl-10 pr-4 py-2.5 text-sm vb-input"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {!canManageStore && !roleMeta.canEditPurchases && (
            <StatusPill label="View Only" tone="info" />
          )}
          <button
            type="button"
            onClick={() => openDocument({ kind: 'stock_sheet' })}
            className="px-4 py-2.5 text-sm font-bold vb-btn-secondary inline-flex items-center gap-2 cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            Print Stock Sheet
          </button>
          {canManageStore && (
            <>
              <button
                type="button"
                onClick={() => openIssueModal()}
                disabled={freeBatches.length === 0}
                className="px-4 py-2.5 text-sm font-bold vb-btn-secondary inline-flex items-center gap-2 cursor-pointer disabled:opacity-45"
              >
                <ArrowRightLeft className="w-4 h-4" />
                Give meat to Production
              </button>
              {isStoreOfficer && (
                <button
                  type="button"
                  onClick={() => openNewRequestModal(lowStockProducts.length > 0)}
                  className="px-4 py-2.5 text-sm font-bold vb-btn-primary inline-flex items-center gap-2 cursor-pointer"
                >
                  <ClipboardList className="w-4 h-4" />
                  Ask to buy stock
                </button>
              )}
            </>
          )}
          {roleMeta.canEditFinance && (
            <button
              type="button"
              onClick={() => setCatalogModal({ product: null })}
              className="px-4 py-2.5 text-sm font-bold vb-btn-secondary inline-flex items-center gap-2 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Add Meat Cut
            </button>
          )}
          <button
            type="button"
            disabled={!canManageStore || freeBatches.length === 0}
            onClick={() => {
              setPuError(null);
              setPuBatchId(freeBatches[0]?.id ?? '');
              setPuKg('2');
              setPuPieces('0');
              setPuRecipient('');
              setPuReason('');
              setPersonalUseOpen(true);
            }}
            className="px-4 py-2.5 text-sm font-bold vb-btn-secondary inline-flex items-center gap-2 cursor-pointer disabled:opacity-45"
          >
            <Pencil className="w-4 h-4" />
            Record Personal Use
          </button>
          <button
            type="button"
            disabled={!canManageStore}
            onClick={() => {
              setFormError(null);
              setWastageOpen(true);
            }}
            className="px-4 py-2.5 text-sm font-bold vb-btn-secondary inline-flex items-center gap-2 cursor-pointer disabled:opacity-45"
          >
            <Flame className="w-4 h-4" style={{ color: 'var(--vb-warning)' }} />
            Record spoilt / lost meat
          </button>
        </div>
      </div>

      {/* Store Daily Queues: Supplier Deliveries & Meat Returned From Production */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {/* Incoming Supplier Deliveries */}
        <section id="store-receive-section" className="vb-card rounded-[20px] p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Truck className="w-5 h-5" style={{ color: 'var(--vb-accent-strong)' }} />
              <h3 className="text-base font-extrabold tracking-tight">
                Supplier Deliveries Ready to Receive
              </h3>
            </div>
            <StatusPill
              label={
                openDeliveriesFromSuppliers.length > 0
                  ? `${openDeliveriesFromSuppliers.length} ready`
                  : 'None waiting'
              }
              tone={openDeliveriesFromSuppliers.length > 0 ? 'warning' : 'success'}
            />
          </div>
          {openDeliveriesFromSuppliers.length === 0 ? (
            <p className="text-sm" style={{ color: 'var(--vb-text-muted)' }}>
              No approved supplier deliveries are waiting right now. Need more meat? Tap{' '}
              <strong>Ask to buy stock</strong>.
            </p>
          ) : (
            <div className="space-y-2.5">
              {openDeliveriesFromSuppliers.map((po) => {
                const sup = getSupplier(po.supplierId);
                const destBranch = getBranch(po.destinationBranchId);
                const poMeta = PO_STATUS_META[po.status];
                const orderedKg = po.items.reduce((s, i) => s + i.orderedKg, 0);
                const receivedKg = po.items.reduce((s, i) => s + (i.receivedKg ?? 0), 0);

                return (
                  <div
                    key={po.id}
                    className="vb-card-solid p-4 flex flex-wrap items-center justify-between gap-3 text-sm"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold">{po.poNumber}</span>
                        <StatusPill label={poMeta.label} tone={poMeta.tone} />
                      </div>
                      <p className="font-bold truncate">
                        {Array.from(new Set(po.items.map((i) => getSupplier(i.supplierId ?? po.supplierId)?.name).filter(Boolean))).join(', ') || sup?.name || 'Supplier'} → {destBranch?.name ?? 'Gilgil Cold Room'}
                      </p>
                      <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                        Ordered {formatKg(orderedKg)} · Received so far {formatKg(receivedKg)} ·
                        Expected {po.expectedDate}
                      </p>
                    </div>
                    {canReceiveSupplier && (
                      <div className="flex flex-wrap items-center gap-2">
                        {resolveLpoStatus(po) === 'PARTIALLY_RECEIVED' && receivedKg > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setShortCloseReason('');
                              setShortCloseError(null);
                              setShortClosePo(po);
                            }}
                            className="px-3.5 py-2.5 text-xs font-bold rounded-full border inline-flex items-center gap-1.5 cursor-pointer"
                            style={{
                              borderColor: 'var(--vb-warning)',
                              backgroundColor: 'var(--vb-warning-soft)',
                              color: 'var(--vb-warning)',
                            }}
                          >
                            Close Short Delivery
                          </button>
                        )}
                        {canReturnToSupplier && (
                          <button
                            type="button"
                            onClick={() => openReturnSupModalForPo(po)}
                            className="px-3.5 py-2.5 text-xs font-bold rounded-full border inline-flex items-center gap-1.5 cursor-pointer"
                            style={{
                              borderColor: 'var(--vb-danger)',
                              backgroundColor: 'var(--vb-danger-soft)',
                              color: 'var(--vb-danger)',
                            }}
                          >
                            <XCircle className="w-4 h-4" />
                            Return Spoilt / Bad
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openGrnModalForPo(po)}
                          className="px-4 py-2.5 text-sm font-bold vb-btn-primary inline-flex items-center gap-2 cursor-pointer"
                        >
                          <PackageCheck className="w-4 h-4" />
                          {resolveLpoStatus(po) === 'PARTIALLY_RECEIVED' ? 'New GRN / Supplier Lot' : 'Receive meat'}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Pending Returns from Production for Storage */}
        <section id="store-returns-section" className="vb-card rounded-[20px] p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ArrowRightLeft className="w-5 h-5" style={{ color: 'var(--vb-gold)' }} />
              <h3 className="text-base font-extrabold tracking-tight">
                Meat Returned From Production
              </h3>
            </div>
            <StatusPill
              label={
                pendingReturnsFromProduction.length > 0
                  ? `${pendingReturnsFromProduction.length} waiting`
                  : 'None waiting'
              }
              tone={pendingReturnsFromProduction.length > 0 ? 'warning' : 'success'}
            />
          </div>
          {pendingReturnsFromProduction.length === 0 ? (
            <p className="text-sm" style={{ color: 'var(--vb-text-muted)' }}>
              No meat waiting from Production right now. When Production sends finished meat back,
              it will appear here.
            </p>
          ) : (
            <div className="space-y-2.5">
              {pendingReturnsFromProduction.map((mov) => {
                const prod = getProduct(mov.productId);
                const chosenRoomId = resolveOptionId(
                  returnColdRoomByMovId[mov.id] ?? mov.toColdRoomId ?? '',
                  activeColdRooms
                );
                return (
                  <div
                    key={mov.id}
                    className="vb-card-solid p-4 space-y-3 text-sm"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-bold">
                          {prod?.name} — {formatKg(mov.quantityKg)}
                        </p>
                        <p className="text-xs mt-0.5" style={{ color: 'var(--vb-text-muted)' }}>
                          {mov.movementCode} · Sent by {mov.createdByName} · Waited{' '}
                          {formatWaitDuration(mov.createdAt)}
                        </p>
                        {mov.notes && (
                          <p className="text-xs mt-0.5" style={{ color: 'var(--vb-text-muted)' }}>
                            Note: {mov.notes}
                          </p>
                        )}
                      </div>
                      <StatusPill label="Waiting for Store" tone="warning" />
                    </div>
                    {canManageStore && (
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          aria-label="Pick cold room for returned meat"
                          value={chosenRoomId}
                          onChange={(e) =>
                            setReturnColdRoomByMovId((prev) => ({
                              ...prev,
                              [mov.id]: e.target.value,
                            }))
                          }
                          className="px-3 py-2 rounded-xl border text-sm flex-1 min-w-[170px]"
                          style={{
                            backgroundColor: 'var(--vb-bg-elevated)',
                            borderColor: 'var(--vb-line)',
                            color: 'var(--vb-text)',
                          }}
                        >
                          {activeColdRooms.map((cr) => (
                            <option key={cr.id} value={cr.id}>
                              Put in: {cr.name}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={actionBusyId === mov.id}
                          onClick={async () => {
                            setActionBusyId(mov.id);
                            try {
                              await receiveStoreMovement(mov.id, chosenRoomId);
                            } finally {
                              setActionBusyId(null);
                            }
                          }}
                          className="px-4 py-2 text-sm font-bold vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          Accept meat
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRejectReason('');
                            setRejectError(null);
                            setRejectTarget({ kind: 'movement', movement: mov });
                          }}
                          className="px-3.5 py-2 text-sm rounded-full border font-bold inline-flex items-center gap-1.5 cursor-pointer"
                          style={{
                            borderColor: 'var(--vb-danger)',
                            color: 'var(--vb-danger)',
                            backgroundColor: 'var(--vb-danger-soft)',
                          }}
                        >
                          <XCircle className="w-4 h-4" />
                          Send back
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {incomingFromButchery.length > 0 && (
            <div className="pt-3 border-t space-y-2" style={{ borderColor: 'var(--vb-line)' }}>
              <p className="text-xs font-extrabold uppercase tracking-wider" style={{ color: 'var(--vb-gold)' }}>
                Butchery → Store Transfers ({incomingFromButchery.length})
              </p>
              {incomingFromButchery.map((mov) => {
                const prod = getProduct(mov.productId);
                const chosenRoomId = resolveOptionId(
                  returnColdRoomByMovId[mov.id] ?? mov.toColdRoomId ?? '',
                  activeColdRooms
                );
                const isPending = mov.status === 'pending';
                return (
                  <div key={mov.id} className="vb-card-solid p-3.5 space-y-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-bold">
                          <span className="font-mono">{mov.movementCode}</span> · {prod?.name} ({formatKg(mov.quantityKg)}
                          {(mov.pieces ?? 0) > 0 ? ` · ${mov.pieces} pcs` : ''})
                        </p>
                        <p style={{ color: 'var(--vb-text-muted)' }}>
                          Purpose: {mov.purposeCategory === 'CLIENT_ORDER_FULFILLMENT' ? 'Client Order Fulfilment' : 'Cold Room Storage'} · Sent by {mov.createdByName}
                        </p>
                      </div>
                      <StatusPill
                        label={isPending ? 'Confirm Receipt in Store' : 'Received — Ready to Release to Order'}
                        tone={isPending ? 'warning' : 'info'}
                      />
                    </div>
                    {canManageStore && (
                      <div className="flex flex-wrap items-center gap-2">
                        {isPending ? (
                          <>
                            <select
                              value={chosenRoomId}
                              onChange={(e) =>
                                setReturnColdRoomByMovId((prev) => ({
                                  ...prev,
                                  [mov.id]: e.target.value,
                                }))
                              }
                              className="px-2.5 py-1.5 rounded-lg border text-xs flex-1 min-w-[160px]"
                              style={{ backgroundColor: 'var(--vb-bg-elevated)', borderColor: 'var(--vb-line)' }}
                            >
                              {activeColdRooms.map((cr) => (
                                <option key={cr.id} value={cr.id}>
                                  Store in: {cr.name}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              disabled={actionBusyId === mov.id}
                              onClick={async () => {
                                setActionBusyId(mov.id);
                                try {
                                  await receiveStoreMovement(mov.id, chosenRoomId);
                                } finally {
                                  setActionBusyId(null);
                                }
                              }}
                              className="px-3.5 py-1.5 text-xs vb-btn-primary cursor-pointer"
                            >
                              Confirm Receipt in Store
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setRejectReason('');
                                setRejectError(null);
                                setRejectTarget({ kind: 'movement', movement: mov });
                              }}
                              className="px-3 py-1.5 text-xs rounded-full border font-bold cursor-pointer"
                              style={{ borderColor: 'var(--vb-danger)', color: 'var(--vb-danger)' }}
                            >
                              Reject Back
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setReleaseError(null);
                              setReleaseOrderId(mov.targetOrderId ?? '');
                              setReleaseNotes('');
                              setReleaseOrderMov(mov);
                            }}
                            className="px-3.5 py-1.5 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Truck className="w-3.5 h-3.5" />
                            Release Against Client Order
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Store Numbered GRNs Register (Print, Fix Returned Details, Send to Procurement) */}
      <section id="store-grn-list" className="vb-card rounded-[20px] p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ClipboardList className="w-5 h-5" style={{ color: 'var(--vb-gold)' }} />
            <div>
              <h3 className="text-base font-extrabold tracking-tight">
                Store Goods Received Notes (GRN Register)
              </h3>
              <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                Stock increases once only by Accepted kg when logged. Print the numbered GRN and send it to Procurement for 3-way check.
              </p>
            </div>
          </div>
          <StatusPill label={`${grns.length} GRN${grns.length === 1 ? '' : 's'}`} tone="info" />
        </div>

        {grns.length === 0 ? (
          <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
            No Goods Received Notes recorded yet.
          </p>
        ) : (
          <div className="space-y-2.5">
            {grns.slice(0, 20).map((g) => {
              const gPo = purchaseOrders.find((p) => p.id === g.poId);
              const gSup = getSupplier(g.supplierId);
              const gRoom = getColdRoom(g.coldRoomId);
              const gSt = resolveGrnStatus(g);
              const accepted = g.acceptedKg ?? g.totalWeightKg;
              const rejected = g.rejectedKg ?? 0;
              const ordered = g.orderedKgSnapshot ?? g.totalWeightKg;
              const canEditOrSend = gSt === 'RECORDED' || gSt === 'RETURNED_TO_STORE';
              const gTone =
                gSt === 'PROCUREMENT_APPROVED'
                  ? ('success' as const)
                  : gSt === 'RETURNED_TO_STORE'
                    ? ('danger' as const)
                    : gSt === 'SENT_TO_PROCUREMENT'
                      ? ('info' as const)
                      : ('warning' as const);

              return (
                <div
                  key={g.id}
                  className="vb-card-solid p-4 flex flex-wrap items-start justify-between gap-3 text-xs"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-extrabold text-sm">{g.grnNumber}</span>
                      <StatusPill label={GRN_STATUS_PLAIN_LABELS[gSt]} tone={gTone} />
                      {(g.printCount ?? 0) > 0 && (
                        <StatusPill label={`Printed ${g.printCount}x`} tone="neutral" />
                      )}
                    </div>
                    <p className="font-bold">
                      {gSup?.name ?? 'Supplier'} · LPO {gPo?.poNumber ?? g.poId} · DN{' '}
                      <span className="font-mono">{g.deliveryNoteNumber || '—'}</span>
                    </p>
                    <p style={{ color: 'var(--vb-text-muted)' }}>
                      Ordered {formatKg(ordered)} · Received {formatKg(g.totalWeightKg)} · Accepted{' '}
                      <strong style={{ color: 'var(--vb-success)' }}>{formatKg(accepted)}</strong>
                      {rejected > 0 ? (
                        <>
                          {' '}· Rejected <strong style={{ color: 'var(--vb-danger)' }}>{formatKg(rejected)}</strong>
                        </>
                      ) : null}{' '}
                      · Date {g.receivedDate || g.receivedAt.slice(0, 10)} · {gRoom?.name ?? 'Cold Room'}
                    </p>
                    <p style={{ color: 'var(--vb-text-muted)' }}>
                      Condition: <strong>{g.condition || 'Good'}</strong>
                      {g.conditionNotes ? ` (${g.conditionNotes})` : ''} · Batch{' '}
                      <span className="font-mono">{g.batchCode}</span>
                    </p>
                    {g.lines && g.lines.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-0.5">
                        {g.lines.map((ln) => (
                          <span
                            key={ln.id}
                            className="px-2 py-0.5 rounded-md border text-[11px]"
                            style={{ borderColor: 'var(--vb-line)', backgroundColor: 'var(--vb-bg-elevated)' }}
                          >
                            {ln.productName ?? getProduct(ln.productId)?.name ?? ln.productId}: <strong>{formatKg(ln.acceptedKg)}</strong> acc ({formatKes(ln.lineValueKes)})
                          </span>
                        ))}
                      </div>
                    )}
                    {gSt === 'RETURNED_TO_STORE' && g.procurementReturnReason && (
                      <div
                        className="p-2 rounded-lg border font-semibold"
                        style={{
                          backgroundColor: 'var(--vb-danger-soft)',
                          borderColor: 'var(--vb-danger)',
                          color: 'var(--vb-danger)',
                        }}
                      >
                        Returned by Procurement ({g.procurementCheckedByName}): {g.procurementReturnReason}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => openDocument({ kind: 'grn', grnId: g.id })}
                      className="px-3 py-1.5 rounded-lg text-xs font-bold border inline-flex items-center gap-1.5 cursor-pointer"
                      style={{
                        borderColor: 'var(--vb-line-gold)',
                        color: 'var(--vb-gold)',
                      }}
                    >
                      <Printer className="w-3.5 h-3.5" />
                      Print GRN
                    </button>

                    <button
                      type="button"
                      onClick={() => openDocument({ kind: 'supplier_invoice_doc', grnId: g.id })}
                      className="px-3 py-1.5 rounded-lg text-xs font-bold border inline-flex items-center gap-1.5 cursor-pointer"
                      style={{ borderColor: 'var(--vb-line-strong)' }}
                    >
                      View Invoice
                    </button>

                    {isStoreOfficer && g.isPartialReceive && gSt !== 'PROCUREMENT_APPROVED' && (
                      <button
                        type="button"
                        onClick={() => openReceiveBalanceForGrn(g)}
                        className="px-3 py-1.5 rounded-lg text-xs font-bold border inline-flex items-center gap-1.5 cursor-pointer"
                        style={{
                          borderColor: 'var(--vb-accent)',
                          backgroundColor: 'var(--vb-accent-soft)',
                          color: 'var(--vb-accent-strong)',
                        }}
                      >
                        <PackageCheck className="w-3.5 h-3.5" />
                        Receive Balance ({g.grnNumber})
                      </button>
                    )}

                    {isStoreOfficer && canEditOrSend && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditGrnError(null);
                          setEditGrnDate(g.receivedDate || getNairobiTodayKey());
                          setEditGrnDn(g.deliveryNoteNumber || '');
                          setEditGrnCond(g.condition || 'Fresh / Good');
                          setEditGrnNotes(g.conditionNotes || '');
                          setEditingGrn(g);
                        }}
                        className="px-3 py-1.5 rounded-lg text-xs font-bold border inline-flex items-center gap-1 cursor-pointer"
                        style={{ borderColor: 'var(--vb-line-strong)' }}
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        Edit Details
                      </button>
                    )}

                    {isStoreOfficer && canEditOrSend && (
                      <button
                        type="button"
                        disabled={grnActionBusyId === g.id}
                        onClick={async () => {
                          setGrnActionBusyId(g.id);
                          try {
                            await sendGrnToProcurement(g.id);
                          } finally {
                            setGrnActionBusyId(null);
                          }
                        }}
                        className="px-3.5 py-1.5 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                      >
                        <Send className="w-3.5 h-3.5" />
                        {gSt === 'RETURNED_TO_STORE' ? 'Resend GRN to Procurement' : 'Send GRN to Procurement'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Supplier Arrival Returns Register (Spoilt / Bad Goods Returned Before Chiller Intake) */}
      <section id="store-supplier-returns" className="vb-card rounded-[20px] p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <RotateCcw className="w-5 h-5" style={{ color: 'var(--vb-danger)' }} />
            <div>
              <h3 className="text-base font-extrabold tracking-tight">
                Goods Returned to Suppliers on Arrival (Rejection Notes)
              </h3>
              <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                Arriving deliveries inspected by the Store Manager and rejected due to spoilage, bad odour, missing vet stamp, or warm temp. Never enters cold room stock or supplier payable.
              </p>
            </div>
          </div>
          <StatusPill
            label={`${supplierReturns.length} Return${supplierReturns.length === 1 ? '' : 's'}`}
            tone={supplierReturns.length > 0 ? 'danger' : 'neutral'}
          />
        </div>
        {supplierReturns.length === 0 ? (
          <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
            No supplier arrival rejections recorded yet. Use <strong>Return Spoilt / Bad</strong> on any waiting supplier delivery if arriving meat fails inspection.
          </p>
        ) : (
          <div className="space-y-2.5">
            {supplierReturns.slice(0, 15).map((sr) => {
              const sup = getSupplier(sr.supplierId);
              const po = purchaseOrders.find((p) => p.id === sr.poId);
              return (
                <div
                  key={sr.id}
                  className="vb-card-solid p-4 flex flex-wrap items-start justify-between gap-3 text-xs"
                  style={{ borderColor: 'var(--vb-danger)' }}
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-extrabold text-sm" style={{ color: 'var(--vb-danger)' }}>
                        {sr.returnNumber}
                      </span>
                      <StatusPill label="Returned to Supplier · Zero Payable" tone="danger" />
                      <StatusPill label={sr.inspectionReason.replace(/_/g, ' ')} tone="warning" />
                    </div>
                    <p className="font-bold">
                      {sup?.name ?? sr.supplierName ?? 'Supplier'} · LPO {po?.poNumber ?? sr.poNumber ?? sr.poId}
                      {sr.deliveryNoteNumber ? ` · DN ${sr.deliveryNoteNumber}` : ''}
                    </p>
                    <p style={{ color: 'var(--vb-text-muted)' }}>
                      Returned <strong style={{ color: 'var(--vb-danger)' }}>{formatKg(sr.totalReturnedKg)}</strong>
                      {sr.totalReturnedPieces > 0 ? ` (${sr.totalReturnedPieces} pcs)` : ''} · Inspection Temp{' '}
                      <strong>{sr.tempAtInspectionC.toFixed(1)} °C</strong> · By {sr.returnedByName} ({sr.returnDate})
                    </p>
                    <p style={{ color: 'var(--vb-text-muted)' }}>
                      Inspection Note: <strong>{sr.conditionNotes}</strong>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => openDocument({ kind: 'supplier_return_note', returnId: sr.id })}
                    className="px-3 py-1.5 rounded-lg text-xs font-bold border inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                    style={{ borderColor: 'var(--vb-danger)', color: 'var(--vb-danger)' }}
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Print Return Note
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Meat Batches in Store Cold Rooms */}
      <div id="store-stock-list">
        {filteredBatches.length === 0 ? (
          <EmptyState
            icon={Snowflake}
            title="No meat found with this filter"
            description="Clear the search box or cold room filter to see all meat currently in Store."
          />
        ) : (
          <section className="vb-card rounded-[20px] overflow-hidden">
            <div className="px-5 py-3.5 border-b flex items-center justify-between gap-2" style={{ borderColor: 'var(--vb-line)' }}>
              <h3 className="text-base font-extrabold">Meat in Store Right Now</h3>
              <span className="text-xs font-semibold" style={{ color: 'var(--vb-text-muted)' }}>
                Oldest batches are at the top — give oldest meat first
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr
                    className="border-b uppercase tracking-wider text-[11px]"
                    style={{
                      borderColor: 'var(--vb-line)',
                      color: 'var(--vb-text-soft)',
                    }}
                  >
                    <th className="py-3.5 px-4">Meat Cut &amp; Batch</th>
                    <th className="py-3.5 px-4">Cold Room</th>
                    <th className="py-3.5 px-4">Grade</th>
                    <th className="py-3.5 px-4 text-right">Total</th>
                    <th className="py-3.5 px-4 text-right">Held for Orders</th>
                    <th className="py-3.5 px-4 text-right">Ready to Use</th>
                    {roleMeta.canViewCompanyProfit && (
                      <th className="py-3.5 px-4 text-right">Cost / kg</th>
                    )}
                    <th className="py-3.5 px-4">Best Before</th>
                    {canManageStore && (
                      <th className="py-3.5 px-4 text-right">Actions</th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {filteredBatches.map((batch) => {
                    const prod = getProduct(batch.productId);
                    const room = getColdRoom(batch.coldRoomId);
                    const freeKg = Math.max(0, batch.remainingKg - batch.reservedKg);
                    const expDays = daysUntil(batch.expiryDate);

                    return (
                      <tr
                        key={batch.id}
                        className="border-b transition-colors hover:bg-[var(--vb-panel-hover)]"
                        style={{ borderColor: 'var(--vb-line)' }}
                      >
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-3">
                            {prod && (
                              <img
                                src={prod.imageUrl}
                                alt={prod.name}
                                className="w-10 h-10 rounded-xl object-cover border shrink-0"
                                style={{ borderColor: 'var(--vb-line-strong)' }}
                              />
                            )}
                            <div>
                              <p className="font-bold">{prod?.name}</p>
                              <p className="font-mono text-xs" style={{ color: 'var(--vb-accent-strong)' }}>
                                {batch.batchCode} ·{' '}
                                {batch.sourceType === 'processing' ? 'From Production' : 'From Supplier'}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-4 font-medium">{room?.name}</td>
                        <td className="py-3 px-4">
                          <StatusPill label={batch.qualityGrade} tone="gold" />
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums font-semibold">
                          {formatKg(batch.remainingKg)}
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums font-medium" style={{ color: 'var(--vb-warning)' }}>
                          {formatKg(batch.reservedKg)}
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums font-bold" style={{ color: 'var(--vb-success)' }}>
                          {formatKg(freeKg)}
                        </td>
                        {roleMeta.canViewCompanyProfit && (
                          <td className="py-3 px-4 text-right tabular-nums">
                            {formatKes(batch.unitCostPerKg)}
                          </td>
                        )}
                        <td className="py-3 px-4">
                          <StatusPill
                            label={
                              expDays <= 2
                                ? `Use today! (${expDays}d)`
                                : `${expDays} days (${batch.expiryDate})`
                            }
                            tone={expDays <= 2 ? 'danger' : expDays <= 5 ? 'warning' : 'success'}
                          />
                        </td>
                        {canManageStore && (
                          <td className="py-3 px-4 text-right">
                            <div className="inline-flex items-center justify-end gap-2 flex-wrap">
                              {freeKg > 0 && (
                                <button
                                  type="button"
                                  onClick={() => openIssueModal(batch)}
                                  className="px-3.5 py-2 rounded-full vb-btn-primary text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                                >
                                  <ArrowRightLeft className="w-3.5 h-3.5" />
                                  Give to Production
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => openReconcileModal(batch)}
                                className="px-3.5 py-2 rounded-full vb-btn-secondary text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <SlidersHorizontal className="w-3.5 h-3.5" />
                                Count &amp; fix
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>

      {/* Requests to Buy Stock (Official Print Name: Stock Requisition) */}
      <section id="store-requests-section" className="vb-card rounded-[20px] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <ClipboardList className="w-5 h-5" style={{ color: 'var(--vb-accent-strong)' }} />
              <h3 className="text-base font-extrabold tracking-tight">
                Requests to Buy Stock → Sent to Procurement
              </h3>
            </div>
            <p className="text-xs mt-0.5" style={{ color: 'var(--vb-text-muted)' }}>
              Ask Procurement to buy meat when stock is low. Official printouts keep the title
              &ldquo;Stock Requisition&rdquo;.
            </p>
          </div>
          {isStoreOfficer && (
            <button
              type="button"
              onClick={() => openNewRequestModal(lowStockProducts.length > 0)}
              className="px-4 py-2.5 text-sm font-bold vb-btn-primary inline-flex items-center gap-2 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Ask to buy stock
            </button>
          )}
        </div>

        {sortedStoreRequisitions.length === 0 ? (
          <EmptyState
            icon={ClipboardList}
            title="No Requests to Buy yet"
            description='Tap "Ask to buy stock" whenever meat in Store runs low.'
          />
        ) : (
          <div className="space-y-3">
            {/* Waiting-first tabs so pending & sent-back requests are always shown at the top */}
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { id: 'waiting', label: 'Waiting & Needs Fix', count: storeWaitingReqs.length },
                  { id: 'approved', label: 'Approved', count: storeApprovedReqs.length },
                  { id: 'history', label: 'Completed', count: storeCompletedReqs.length },
                  { id: 'all', label: 'All', count: sortedStoreRequisitions.length },
                ] as const
              ).map((t) => {
                const active = activeStoreReqTab === t.id;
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

            {visibleStoreRequisitions.length === 0 ? (
              <div
                className="vb-card-solid rounded-xl p-4 text-sm text-center"
                style={{ color: 'var(--vb-text-muted)' }}
              >
                No requests in this tab.
              </div>
            ) : (
              visibleStoreRequisitions.map((req) => {
                const reqWf = resolveRequisitionStatus(req);
                const isSentBack = reqWf === 'SENT_BACK_TO_STORE';
                const isRejected = reqWf === 'REJECTED';
                const isPending = reqWf === 'PENDING_PROCUREMENT';
                const isApproved = reqWf === 'APPROVED_FOR_LPO' || reqWf === 'LPO_CREATED';
                const isDraft = reqWf === 'DRAFT';
                const linkedPo = purchaseOrders.find(
                  (po) => po.requisitionId === req.id && resolveLpoStatus(po) !== 'REJECTED'
                );
                const statusMeta = isSentBack
                  ? { label: 'Sent Back — Needs Fix', tone: 'warning' as const }
                  : isPending
                    ? { label: 'Waiting on Procurement', tone: 'warning' as const }
                    : isApproved
                      ? { label: REQ_PLAIN_LABELS[reqWf], tone: 'success' as const }
                      : isRejected
                        ? { label: 'Rejected & Closed', tone: 'danger' as const }
                        : DOC_STATUS_META[req.status];
                const destBranch = getBranch(req.targetBranchId);
                const waitedText = formatWaitDuration(req.submittedAt ?? req.createdAt);

                return (
                  <div key={req.id} className="vb-card-solid p-4 space-y-3 text-sm">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-extrabold">{req.reqNumber}</span>
                          <StatusPill label={statusMeta.label} tone={statusMeta.tone} />
                          {isPending && (
                            <span
                              className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold border"
                              style={{
                                backgroundColor: 'var(--vb-bg-elevated)',
                                borderColor: 'var(--vb-line-strong)',
                                color: 'var(--vb-text-muted)',
                              }}
                            >
                              <Clock className="w-3.5 h-3.5" />
                              Waited {waitedText}
                            </span>
                          )}
                        </div>
                        <p className="font-bold text-base">{req.title}</p>
                        <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                          Asked by {req.requestedByName} · Branch: {destBranch?.name ?? 'Nakuru HQ'} ·{' '}
                          {formatNairobiTime(req.createdAt)}
                          {req.reviewedByName ? ` · Checked by ${req.reviewedByName}` : ''}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openDocument({ kind: 'requisition', requisitionId: req.id })}
                          className="px-3.5 py-2 text-xs font-bold vb-btn-secondary inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Printer className="w-4 h-4" />
                          Print official slip
                        </button>

                        {isStoreOfficer && isSentBack && (
                          <button
                            type="button"
                            onClick={() => openFixRequestModal(req)}
                            className="px-4 py-2 text-xs font-bold vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            Fix &amp; send again
                          </button>
                        )}

                        {isStoreOfficer && isDraft && (
                          <button
                            type="button"
                            disabled={actionBusyId === req.id}
                            onClick={async () => {
                              setActionBusyId(req.id);
                              try {
                                await submitRequisition(req.id);
                              } finally {
                                setActionBusyId(null);
                              }
                            }}
                            className="px-4 py-2 text-xs font-bold vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                          >
                            <Send className="w-3.5 h-3.5" />
                            Send to Procurement
                          </button>
                        )}

                        {canReviewRequisition && isPending && (
                          <>
                            <button
                              type="button"
                              disabled={actionBusyId === req.id}
                              onClick={async () => {
                                setActionBusyId(req.id);
                                try {
                                  await decideRequisition(req.id, 'APPROVED');
                                } finally {
                                  setActionBusyId(null);
                                }
                              }}
                              className="px-3.5 py-2 rounded-full text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                              style={{
                                backgroundColor: 'var(--vb-success-soft)',
                                color: 'var(--vb-success)',
                                border: '1px solid var(--vb-success)',
                              }}
                            >
                              <CheckCircle2 className="w-4 h-4" />
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setRejectReason('');
                                setRejectError(null);
                                setRejectTarget({
                                  kind: 'requisition',
                                  requisition: req,
                                  decision: 'SENT_BACK',
                                });
                              }}
                              className="px-3.5 py-2 rounded-full text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                              style={{
                                backgroundColor: 'var(--vb-warning-soft)',
                                color: 'var(--vb-warning)',
                                border: '1px solid var(--vb-warning)',
                              }}
                            >
                              <RotateCcw className="w-4 h-4" />
                              Send back
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setRejectReason('');
                                setRejectError(null);
                                setRejectTarget({
                                  kind: 'requisition',
                                  requisition: req,
                                  decision: 'REJECTED',
                                });
                              }}
                              className="px-3.5 py-2 rounded-full text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                              style={{
                                backgroundColor: 'var(--vb-danger-soft)',
                                color: 'var(--vb-danger)',
                                border: '1px solid var(--vb-danger)',
                              }}
                            >
                              <XCircle className="w-4 h-4" />
                              Reject
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Plain-language Status Banner */}
                    {isPending && (
                      <div
                        className="p-3 rounded-xl border text-xs font-semibold flex items-center gap-2"
                        style={{
                          backgroundColor: 'var(--vb-warning-soft)',
                          borderColor: 'rgba(154, 91, 0, 0.3)',
                          color: 'var(--vb-warning)',
                        }}
                      >
                        <Clock className="w-4 h-4 shrink-0" />
                        <span>
                          Sent to Procurement. Please wait. You will be told when it is approved.
                        </span>
                      </div>
                    )}

                    {isApproved && (
                      <div
                        className="p-3 rounded-xl border text-xs font-semibold flex items-center gap-2"
                        style={{
                          backgroundColor: 'var(--vb-success-soft)',
                          borderColor: 'rgba(20, 122, 80, 0.3)',
                          color: 'var(--vb-success)',
                        }}
                      >
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>
                          {linkedPo
                            ? `Approved! Linked LPO ${linkedPo.poNumber}: ${LPO_PLAIN_LABELS[resolveLpoStatus(linkedPo)]}.`
                            : 'Approved by Procurement! Next step: Procurement makes the LPO and sends it through Finance → Manager → Director approvals.'}
                        </span>
                      </div>
                    )}

                    {(isSentBack || isRejected) && req.rejectionReason && (
                      <div
                        className="p-3 rounded-xl border text-xs space-y-1"
                        style={{
                          backgroundColor: isRejected
                            ? 'var(--vb-danger-soft)'
                            : 'var(--vb-warning-soft)',
                          borderColor: isRejected ? 'var(--vb-danger)' : 'var(--vb-warning)',
                          color: isRejected ? 'var(--vb-danger)' : 'var(--vb-warning)',
                        }}
                      >
                        <p className="font-bold">
                          {isRejected ? 'Rejected & Permanently Closed — Reason:' : 'Sent back to you — What to fix:'}{' '}
                          {req.rejectionReason}
                        </p>
                        <p>
                          {isRejected
                            ? 'This request is closed and cannot be resubmitted. Create a fresh Request to buy if stock is still needed.'
                            : 'What to do now: Tap Fix & send again above to update the weights or note and resend it to Procurement.'}
                        </p>
                      </div>
                    )}

                    <div className="flex flex-wrap gap-2">
                      {req.items.map((item) => {
                        const prod = getProduct(item.productId);
                        return (
                          <span
                            key={item.id}
                            className="px-3 py-1.5 rounded-xl border text-xs"
                            style={{
                              borderColor: 'var(--vb-line)',
                              backgroundColor: 'var(--vb-bg-elevated)',
                            }}
                          >
                            <strong>{prod?.name ?? item.productId}</strong>:{' '}
                            {formatKg(item.requestedKg)}
                            {(item.requestedPieces ?? 0) > 0 ? ` · ${item.requestedPieces} pcs` : ''}{' '}
                            <span style={{ color: 'var(--vb-text-muted)' }}>
                              (In Store now: {formatKg(item.currentStockKg)})
                            </span>
                          </span>
                        );
                      })}
                    </div>
                  </div>
                );
              }))}
          </div>
        )}
      </section>

      {/* Store & Production Stock Movement Log */}
      <section className="vb-card rounded-[20px] p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ArrowRightLeft className="w-5 h-5" style={{ color: 'var(--vb-gold)' }} />
            <h3 className="text-base font-extrabold tracking-tight">
              Recent Meat Movements
            </h3>
          </div>
          <span className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
            Received from suppliers · Given to Production · Returns
          </span>
        </div>
        {storeMovements.length === 0 ? (
          <p className="text-sm" style={{ color: 'var(--vb-text-muted)' }}>
            No meat movements recorded yet today.
          </p>
        ) : (
          <div className="space-y-2">
            {storeMovements.slice(0, 12).map((mov) => {
              const prod = getProduct(mov.productId);
              const meta = DOC_STATUS_META[mov.status];
              return (
                <div
                  key={mov.id}
                  className="vb-card-solid p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm"
                >
                  <div>
                    <p className="font-bold">
                      <span className="font-mono">{mov.movementCode}</span> ·{' '}
                      {MOVEMENT_TYPE_LABELS[mov.movementType]} · {prod?.name} (
                      {formatKg(mov.quantityKg)})
                    </p>
                    <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                      By {mov.createdByName} ({formatNairobiTime(mov.createdAt)})
                      {mov.receivedByName ? ` · Confirmed by ${mov.receivedByName}` : ''}
                      {mov.rejectionReason ? ` · Sent back: ${mov.rejectionReason}` : ''}
                    </p>
                  </div>
                  <StatusPill label={meta.label} tone={meta.tone} />
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Spoilt / Lost Meat Log */}
      <section id="store-wastage-section" className="vb-card rounded-[20px] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <Flame className="w-5 h-5" style={{ color: 'var(--vb-warning)' }} />
            <h3 className="text-base font-extrabold tracking-tight">
              Spoilt &amp; Lost Meat Log
            </h3>
          </div>
          <span className="text-xs font-medium" style={{ color: 'var(--vb-text-muted)' }}>
            Over 15 kg is sent to Finance for approval first
          </span>
        </div>
        <div className="space-y-2">
          {wastageAdjustments.map((w) => {
            const prod = getProduct(w.productId);
            return (
              <div
                key={w.id}
                className="vb-card-solid p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm"
              >
                <div className="space-y-0.5">
                  <p className="font-bold">
                    {w.code} · {prod?.name} ({formatKg(w.quantityKg)})
                  </p>
                  <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                    Reason: {w.reason} · By {w.reportedBy} ({formatNairobiTime(w.createdAt)})
                  </p>
                  {w.status === 'pending_ops_approval' && (
                    <p className="text-xs font-semibold" style={{ color: 'var(--vb-warning)' }}>
                      Sent to Finance. Please wait. You will be told when it is approved. (Waited{' '}
                      {formatWaitDuration(w.createdAt)})
                    </p>
                  )}
                </div>
                <StatusPill
                  label={
                    w.status === 'applied'
                      ? 'Removed from stock'
                      : w.status === 'pending_ops_approval'
                        ? 'Waiting on Finance (>15 kg)'
                        : 'Not approved'
                  }
                  tone={
                    w.status === 'applied'
                      ? 'success'
                      : w.status === 'pending_ops_approval'
                        ? 'warning'
                        : 'danger'
                  }
                />
              </div>
            );
          })}
        </div>
      </section>

      {/* Record Spoilt / Lost Meat Modal */}
      <ModalShell
        open={wastageOpen}
        onClose={() => setWastageOpen(false)}
        title="Record Spoilt or Lost Meat"
        subtitle="If it is more than 15 kg, it goes to Finance first. You will be told when it is approved."
      >
        <form onSubmit={handleWastageSubmit} className="space-y-4">
          {formError && (
            <div
              className="p-3.5 rounded-xl border text-sm font-semibold"
              style={{
                backgroundColor: 'var(--vb-danger-soft)',
                borderColor: 'var(--vb-danger)',
                color: 'var(--vb-danger)',
              }}
            >
              {formError}
            </div>
          )}

          <div>
            <label className="block text-sm font-bold mb-1">Which meat batch?</label>
            <select
              value={effectiveBatchId}
              onChange={(e) => setBatchId(e.target.value)}
              className="w-full vb-input text-sm"
            >
              {freeBatches.map((b) => (
                <option key={b.id} value={b.id}>
                  {getProduct(b.productId)?.name} ({b.batchCode} —{' '}
                  {formatKg(b.remainingKg - b.reservedKg)} ready)
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-sm font-bold mb-1">How many kg was spoilt or lost?</label>
            <input
              type="number"
              step="0.5"
              min="0.5"
              max={selectedBatch ? selectedBatch.remainingKg - selectedBatch.reservedKg : 1000}
              value={quantityKg}
              onChange={(e) => setQuantityKg(Number(e.target.value))}
              className="w-full vb-input text-base font-bold tabular-nums"
            />
            <p
              className="text-xs mt-1.5 font-semibold"
              style={{
                color: quantityKg > 15 ? 'var(--vb-warning)' : 'var(--vb-success)',
              }}
            >
              {quantityKg > 15
                ? roleMeta.canApproveWastageOver15kg
                  ? 'Over 15 kg: Saved straight away with your approval.'
                  : 'Over 15 kg: Will be sent to Finance. Please wait. You will be told when it is approved.'
                : '15 kg or less: Updated right away.'}
            </p>
          </div>

          <div>
            <label className="block text-sm font-bold mb-1">Why was it spoilt or lost?</label>
            <input
              type="text"
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Water drip loss, torn pack, bad smell"
              className="w-full vb-input text-sm"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setWastageOpen(false)}
              className="px-4 py-2.5 text-sm font-bold vb-btn-secondary cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={wastageBusy}
              className="px-5 py-2.5 text-sm font-bold vb-btn-primary cursor-pointer disabled:opacity-50"
            >
              {wastageBusy ? 'Saving...' : 'Save spoilt / lost meat'}
            </button>
          </div>
        </form>
      </ModalShell>

      {catalogModal && (
        <CatalogProductModal
          key={catalogModal.product?.id ?? 'new-cut-stock'}
          product={catalogModal.product}
          onClose={() => setCatalogModal(null)}
        />
      )}

      {/* Count & Fix Stock Modal */}
      <ModalShell
        open={Boolean(reconcileBatch)}
        onClose={() => setReconcileBatch(null)}
        title={`Count & Fix Stock · ${reconcileBatch?.batchCode ?? ''}`}
        subtitle={
          reconcileBatch
            ? `Move to another cold room or update after weighing. At least ${formatKg(reconcileBatch.reservedKg)} is already held for orders.`
            : ''
        }
      >
        <form onSubmit={handleReconcileSubmit} className="space-y-4">
          {reconcileError && (
            <div
              className="p-3.5 rounded-xl border text-sm font-semibold"
              style={{
                backgroundColor: 'var(--vb-danger-soft)',
                borderColor: 'var(--vb-danger)',
                color: 'var(--vb-danger)',
              }}
            >
              {reconcileError}
            </div>
          )}

          <div>
            <label className="block text-sm font-bold mb-1">Cold Room</label>
            <select
              value={destRoomId}
              onChange={(e) => setDestRoomId(e.target.value)}
              className="w-full vb-input text-sm"
            >
              {activeColdRooms.map((cr) => (
                <option key={cr.id} value={cr.id}>
                  {cr.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-sm font-bold mb-1">
              Scale Weight Found Today (kg)
            </label>
            <input
              type="number"
              min={reconcileBatch?.reservedKg ?? 0}
              step={0.5}
              required
              value={countedKg}
              onChange={(e) => setCountedKg(Number(e.target.value))}
              className="w-full vb-input text-base font-bold tabular-nums"
            />
            {reconcileBatch && !roleMeta.canEditFinance && countedKg > reconcileBatch.remainingKg + 0.001 && (
              <p className="text-xs mt-1.5 font-semibold" style={{ color: 'var(--vb-warning)' }}>
                Adding +{formatKg(countedKg - reconcileBatch.remainingKg)}: Sent to Finance. Please wait. You will be told when it is approved.
              </p>
            )}
          </div>

          <div>
            <label className="block text-sm font-bold mb-1">Reason for update</label>
            <input
              type="text"
              required
              value={reconcileReason}
              onChange={(e) => setReconcileReason(e.target.value)}
              placeholder="e.g. Evening scale count or moved to Chiller 2"
              className="w-full vb-input text-sm"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setReconcileBatch(null)}
              className="px-4 py-2.5 text-sm font-bold vb-btn-secondary cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={reconcileBusy}
              className="px-5 py-2.5 text-sm font-bold vb-btn-primary cursor-pointer disabled:opacity-50"
            >
              {reconcileBusy ? 'Saving...' : 'Save new count'}
            </button>
          </div>
        </form>
      </ModalShell>

      {/* Receive Meat From Supplier Modal */}
      <ModalShell
        open={Boolean(grnPo)}
        onClose={() => {
          setGrnPo(null);
          setAppendToGrnTarget(null);
        }}
        title={
          appendToGrnTarget
            ? `Receive Partial Balance · ${appendToGrnTarget.grnNumber} (LPO ${grnPo?.poNumber ?? ''})`
            : `Receive Meat · Order ${grnPo?.poNumber ?? ''}`
        }
        subtitle="Enter weight (kg), pieces (not priced), and buying price/kg. Line amount = kg × price calculates automatically."
      >
        {grnPo && (
          <form onSubmit={handleGrnSubmit} className="space-y-4">
            {grnError && (
              <div
                className="p-3.5 rounded-xl border text-sm font-semibold"
                style={{
                  backgroundColor: 'var(--vb-danger-soft)',
                  borderColor: 'var(--vb-danger)',
                  color: 'var(--vb-danger)',
                }}
              >
                {grnError}
              </div>
            )}
            {!appendToGrnTarget && (() => {
              const poSupplierIds = Array.from(
                new Set(grnPo.items.map((i) => i.supplierId ?? grnPo.supplierId))
              );
              if (poSupplierIds.length <= 1) return null;
              return (
                <div>
                  <label className="block text-xs font-bold mb-1">
                    Receiving Delivery For Which Supplier? (Multi-Supplier LPO)
                  </label>
                  <select
                    value={grnSupplierId}
                    onChange={(e) => {
                      const nextSup = e.target.value;
                      setGrnSupplierId(nextSup);
                      setGrnLineInputs(buildGrnLinesForPo(grnPo, nextSup));
                    }}
                    className="w-full vb-input text-sm font-bold"
                  >
                    {poSupplierIds.map((sid) => (
                      <option key={sid} value={sid}>
                        {getSupplier(sid)?.name ?? sid} ({grnPo.items.filter((i) => (i.supplierId ?? grnPo.supplierId) === sid).length} item(s))
                      </option>
                    ))}
                  </select>
                </div>
              );
            })()}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="block text-sm font-bold">
                  {appendToGrnTarget
                    ? `Add Remaining Balance Onto ${appendToGrnTarget.grnNumber}`
                    : `All Cuts for ${getSupplier(grnSupplierId)?.name ?? 'Supplier'} (1 GRN Sheet)`}
                </label>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setGrnLineInputs(buildGrnLinesForPo(grnPo, grnSupplierId || undefined))}
                    className="px-2.5 py-1 rounded-lg border text-xs font-bold cursor-pointer"
                    style={{ borderColor: 'var(--vb-line-gold)', color: 'var(--vb-gold)' }}
                  >
                    Fill All Remaining
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setGrnLineInputs((prev) =>
                        prev.map((l) => ({ ...l, receivedKg: 0, acceptedKg: 0, rejectedKg: 0, receivedPieces: 0, acceptedPieces: 0, rejectedPieces: 0 }))
                      )
                    }
                    className="px-2.5 py-1 rounded-lg border text-xs font-bold cursor-pointer"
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
                      <th className="text-left p-2 font-bold">Product / Cut</th>
                      <th className="text-right p-2 font-bold">Due (kg)</th>
                      <th className="text-right p-2 font-bold">Rec (kg)</th>
                      <th className="text-right p-2 font-bold">Acc (kg)</th>
                      <th className="text-right p-2 font-bold">Rej (kg)</th>
                      <th className="text-right p-2 font-bold">Pieces</th>
                      <th className="text-right p-2 font-bold">Price / kg</th>
                      <th className="text-right p-2 font-bold">Line Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {grnLineInputs.map((ln, idx) => {
                      const prod = getProduct(ln.productId);
                      const due = Math.max(0, Number((ln.orderedKg - ln.alreadyReceivedKg).toFixed(2)));
                      const rowVal = Math.round(ln.acceptedKg * ln.unitCostPerKg);
                      return (
                        <tr key={ln.poItemId || `${ln.productId}-${idx}`} className="border-t" style={{ borderColor: 'var(--vb-line)' }}>
                          <td className="p-2">
                            <p className="font-bold">{prod?.name ?? ln.productId}</p>
                            <p className="text-[11px]" style={{ color: 'var(--vb-text-muted)' }}>
                              Ordered {formatKg(ln.orderedKg)} · Prev {formatKg(ln.alreadyReceivedKg)}
                            </p>
                          </td>
                          <td className="p-2 text-right font-bold tabular-nums">{formatKg(due)}</td>
                          <td className="p-2 text-right">
                            <input
                              type="number"
                              min={0}
                              step="0.5"
                              value={ln.receivedKg}
                              onChange={(e) => {
                                const next = Math.max(0, Number(e.target.value));
                                setGrnLineInputs((prev) =>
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
                              className="w-18 px-1.5 py-1 rounded-lg border text-right font-bold tabular-nums"
                              style={{ backgroundColor: 'var(--vb-panel)', borderColor: 'var(--vb-line)', color: 'var(--vb-text)' }}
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
                                setGrnLineInputs((prev) =>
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
                              className="w-18 px-1.5 py-1 rounded-lg border text-right font-bold tabular-nums"
                              style={{ backgroundColor: 'var(--vb-panel)', borderColor: 'var(--vb-line)', color: 'var(--vb-success)' }}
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
                                setGrnLineInputs((prev) =>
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
                              style={{ backgroundColor: 'var(--vb-panel)', borderColor: 'var(--vb-line)', color: 'var(--vb-danger)' }}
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
                                setGrnLineInputs((prev) =>
                                  prev.map((row, rIdx) =>
                                    rIdx === idx
                                      ? { ...row, receivedPieces: pcs, acceptedPieces: pcs, rejectedPieces: 0 }
                                      : row
                                  )
                                );
                              }}
                              className="w-14 px-1.5 py-1 rounded-lg border text-right tabular-nums"
                              style={{ backgroundColor: 'var(--vb-panel)', borderColor: 'var(--vb-line)', color: 'var(--vb-text)' }}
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
                                setGrnLineInputs((prev) =>
                                  prev.map((row, rIdx) =>
                                    rIdx === idx ? { ...row, unitCostPerKg: cost } : row
                                  )
                                );
                              }}
                              className="w-20 px-1.5 py-1 rounded-lg border text-right font-bold tabular-nums"
                              style={{ backgroundColor: 'var(--vb-panel)', borderColor: 'var(--vb-line-gold)', color: 'var(--vb-gold)' }}
                            />
                          </td>
                          <td className="p-2 text-right font-bold tabular-nums">{formatKes(rowVal)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="flex flex-wrap justify-between gap-2 px-3 py-2 rounded-xl border text-xs font-bold" style={{ backgroundColor: 'var(--vb-bg-elevated)', borderColor: 'var(--vb-line)' }}>
                <span>Received: {formatKg(grnLineInputs.reduce((s, l) => s + l.receivedKg, 0))}</span>
                <span style={{ color: 'var(--vb-success)' }}>Accepted: {formatKg(grnLineInputs.reduce((s, l) => s + l.acceptedKg, 0))}</span>
                <span>Pieces: {grnLineInputs.reduce((s, l) => s + l.acceptedPieces, 0)} pcs</span>
                <span style={{ color: 'var(--vb-gold)' }}>Total (kg × Price): {formatKes(grnLineInputs.reduce((s, l) => s + Math.round(l.acceptedKg * l.unitCostPerKg), 0))}</span>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-bold cursor-pointer">
                <input
                  type="checkbox"
                  checked={grnIsPartial}
                  onChange={(e) => setGrnIsPartial(e.target.checked)}
                />
                Short / late delivery — keep this GRN open for remaining balance later
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-sm font-bold mb-1">Put into which Cold Room?</label>
                <select
                  value={effectiveGrnColdRoomId}
                  onChange={(e) => setGrnColdRoomId(e.target.value)}
                  className="w-full vb-input text-sm"
                >
                  {activeColdRooms.map((cr) => (
                    <option key={cr.id} value={cr.id}>
                      {cr.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-bold mb-1">Delivery Date</label>
                <input
                  type="date"
                  value={grnReceivedDate}
                  onChange={(e) => setGrnReceivedDate(e.target.value)}
                  required
                  className="w-full vb-input text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-bold mb-1">Supplier Delivery Note No.</label>
                <input
                  type="text"
                  value={grnDeliveryNoteNumber}
                  onChange={(e) => setGrnDeliveryNoteNumber(e.target.value)}
                  placeholder="e.g. DN-2027-014"
                  required
                  className="w-full vb-input text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-bold mb-1">Condition on Arrival</label>
                <select
                  value={grnCondition}
                  onChange={(e) => setGrnCondition(e.target.value)}
                  className="w-full vb-input text-sm"
                >
                  <option value="Fresh / Good">Fresh / Good</option>
                  <option value="Chilled OK">Chilled OK</option>
                  <option value="Partial Trim / Damage">Partial Trim / Damage</option>
                  <option value="Rejected Load">Rejected Load</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-bold mb-1">Meat Quality Grade</label>
                <select
                  value={grnQualityGrade}
                  onChange={(e) =>
                    setGrnQualityGrade(e.target.value as 'Prime A' | 'Choice B' | 'Standard')
                  }
                  className="w-full vb-input text-sm"
                >
                  <option value="Prime A">Prime A (Best)</option>
                  <option value="Choice B">Choice B (Good)</option>
                  <option value="Standard">Standard</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-bold mb-1">Best Before Date</label>
                <input
                  type="date"
                  value={grnExpiryDate}
                  onChange={(e) => setGrnExpiryDate(e.target.value)}
                  className="w-full vb-input text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-sm font-bold mb-1">Condition / Intake Notes (optional)</label>
                <input
                  type="text"
                  value={grnConditionNotes}
                  onChange={(e) => setGrnConditionNotes(e.target.value)}
                  placeholder="Note short weight, bone/fat trim, or temperature observation"
                  className="w-full vb-input text-sm"
                />
              </div>
              {grnLineInputs.some((l) => l.rejectedKg > 0 || l.rejectedPieces > 0) && (
                <div className="sm:col-span-2 p-3 rounded-xl border space-y-2" style={{ backgroundColor: 'var(--vb-danger-soft)', borderColor: 'var(--vb-danger)' }}>
                  <p className="text-xs font-bold" style={{ color: 'var(--vb-danger)' }}>
                    Partial Rejection Detected ({formatKg(grnLineInputs.reduce((s, l) => s + l.rejectedKg, 0))} returned to supplier on arrival)
                  </p>
                  <div>
                    <label className="block text-xs font-bold mb-1">Why were those items rejected on arrival?</label>
                    <select
                      value={grnRejectionReason}
                      onChange={(e) => setGrnRejectionReason(e.target.value as SupplierReturnReason)}
                      className="w-full vb-input text-xs"
                    >
                      <option value="SPOILT_BAD">Spoilt / Bad Smell / Tainted</option>
                      <option value="FAILED_VET_INSPECTION">Failed / Missing Veterinary Stamp</option>
                      <option value="HIGH_TEMPERATURE">High Temperature / Unchilled Load</option>
                      <option value="CONTAMINATED_DAMAGED">Contaminated / Damaged in Transit</option>
                      <option value="EXPIRED_OFF_SPEC">Expired / Wrong Cut or Spec</option>
                    </select>
                  </div>
                </div>
              )}
            </div>

            <label
              className="flex items-center gap-3 p-3.5 rounded-2xl border text-sm font-bold cursor-pointer"
              style={{
                backgroundColor: grnQualityPassed ? 'var(--vb-success-soft)' : 'var(--vb-danger-soft)',
                borderColor: grnQualityPassed ? 'rgba(20, 122, 80, 0.35)' : 'var(--vb-danger)',
                color: grnQualityPassed ? 'var(--vb-success)' : 'var(--vb-danger)',
              }}
            >
              <input
                type="checkbox"
                checked={grnQualityPassed}
                onChange={(e) => setGrnQualityPassed(e.target.checked)}
                className="w-5 h-5"
              />
              Meat is clean, fresh, and veterinary stamp is OK
            </label>

            {(!grnQualityPassed || grnCondition === 'Rejected Load') && canReturnToSupplier && (
              <div
                className="p-3.5 rounded-2xl border flex flex-wrap items-center justify-between gap-2 text-xs"
                style={{
                  backgroundColor: 'var(--vb-danger-soft)',
                  borderColor: 'var(--vb-danger)',
                  color: 'var(--vb-danger)',
                }}
              >
                <div>
                  <p className="font-extrabold">Failed Inspection on Arrival? Return it directly to the Supplier.</p>
                  <p className="opacity-90">Logs an official Supplier Return Note so zero spoilt stock or payable enters the system.</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const poTarget = grnPo;
                    const supTarget = grnSupplierId;
                    const notesTarget = grnConditionNotes;
                    const dnTarget = grnDeliveryNoteNumber;
                    setGrnPo(null);
                    setAppendToGrnTarget(null);
                    openReturnSupModalForPo(poTarget, supTarget, notesTarget, dnTarget);
                  }}
                  className="px-3.5 py-2 rounded-full font-bold text-white cursor-pointer"
                  style={{ backgroundColor: 'var(--vb-danger)' }}
                >
                  Return Spoilt / Bad Load to Supplier →
                </button>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setGrnPo(null)}
                className="px-4 py-2.5 text-sm font-bold vb-btn-secondary cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={grnBusy || !grnQualityPassed}
                className="px-6 py-2.5 text-sm font-bold vb-btn-primary cursor-pointer disabled:opacity-50"
              >
                {grnBusy ? 'Saving...' : 'Receive meat into Store'}
              </button>
            </div>
          </form>
        )}
      </ModalShell>

      {/* Store Manager Return-to-Supplier on Arrival Inspection Modal */}
      <ModalShell
        open={Boolean(returnSupPo)}
        onClose={() => setReturnSupPo(null)}
        title={`Return Spoilt / Bad Goods to Supplier · ${returnSupPo?.poNumber ?? ''}`}
        subtitle="Inspect arriving meat at the dock. Anything spoilt or bad is returned straight to the supplier with zero cold-room intake and zero payable added."
      >
        {returnSupPo && (
          <form onSubmit={handleReturnToSupplierSubmit} className="space-y-4">
            {returnSupError && (
              <div
                className="p-3.5 rounded-xl border text-sm font-semibold"
                style={{
                  backgroundColor: 'var(--vb-danger-soft)',
                  borderColor: 'var(--vb-danger)',
                  color: 'var(--vb-danger)',
                }}
              >
                {returnSupError}
              </div>
            )}
            {(() => {
              const poSupplierIds = Array.from(
                new Set(returnSupPo.items.map((i) => i.supplierId ?? returnSupPo.supplierId))
              );
              if (poSupplierIds.length <= 1) return null;
              return (
                <div>
                  <label className="block text-xs font-bold mb-1">Which Supplier&apos;s Load Failed Inspection?</label>
                  <select
                    value={returnSupSupplierId}
                    onChange={(e) => {
                      const nextSup = e.target.value;
                      setReturnSupSupplierId(nextSup);
                      setReturnSupLines(buildReturnLinesForPo(returnSupPo, nextSup));
                    }}
                    className="w-full vb-input text-sm font-bold"
                  >
                    {poSupplierIds.map((sid) => (
                      <option key={sid} value={sid}>
                        {getSupplier(sid)?.name ?? sid}
                      </option>
                    ))}
                  </select>
                </div>
              );
            })()}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="block text-sm font-bold">
                  Select Spoilt / Bad Items to Return ({getSupplier(returnSupSupplierId)?.name ?? 'Supplier'})
                </label>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setReturnSupLines(buildReturnLinesForPo(returnSupPo, returnSupSupplierId || undefined))}
                    className="px-2.5 py-1 rounded-lg border text-xs font-bold cursor-pointer"
                    style={{ borderColor: 'var(--vb-danger)', color: 'var(--vb-danger)' }}
                  >
                    Select Full Load
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setReturnSupLines((prev) =>
                        prev.map((row) => ({ ...row, returnedKg: 0, returnedPieces: 0 }))
                      )
                    }
                    className="px-2.5 py-1 rounded-lg border text-xs font-bold cursor-pointer"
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
                      <th className="text-left p-2 font-bold">Product / Cut</th>
                      <th className="text-right p-2 font-bold">Pending (kg)</th>
                      <th className="text-right p-2 font-bold">Return (kg)</th>
                      <th className="text-right p-2 font-bold">Return Pieces</th>
                      <th className="text-left p-2 font-bold">Item Fault Note</th>
                    </tr>
                  </thead>
                  <tbody>
                    {returnSupLines.map((ln, idx) => {
                      const prod = getProduct(ln.productId);
                      return (
                        <tr key={ln.poItemId || `${ln.productId}-${idx}`} className="border-t" style={{ borderColor: 'var(--vb-line)' }}>
                          <td className="p-2 font-bold">{prod?.name ?? ln.productId}</td>
                          <td className="p-2 text-right tabular-nums">{formatKg(ln.remainingKg)}</td>
                          <td className="p-2 text-right">
                            <input
                              type="number"
                              min={0}
                              step="0.5"
                              value={ln.returnedKg}
                              onChange={(e) => {
                                const v = Math.max(0, Number(e.target.value));
                                setReturnSupLines((prev) =>
                                  prev.map((r, rIdx) => (rIdx === idx ? { ...r, returnedKg: v } : r))
                                );
                              }}
                              className="w-20 px-1.5 py-1 rounded-lg border text-right font-bold tabular-nums"
                              style={{ backgroundColor: 'var(--vb-panel)', borderColor: 'var(--vb-danger)', color: 'var(--vb-danger)' }}
                            />
                          </td>
                          <td className="p-2 text-right">
                            <input
                              type="number"
                              min={0}
                              step="1"
                              value={ln.returnedPieces}
                              onChange={(e) => {
                                const v = Math.max(0, Math.round(Number(e.target.value) || 0));
                                setReturnSupLines((prev) =>
                                  prev.map((r, rIdx) => (rIdx === idx ? { ...r, returnedPieces: v } : r))
                                );
                              }}
                              className="w-16 px-1.5 py-1 rounded-lg border text-right tabular-nums"
                              style={{ backgroundColor: 'var(--vb-panel)', borderColor: 'var(--vb-line)', color: 'var(--vb-text)' }}
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="text"
                              value={ln.itemConditionNote}
                              onChange={(e) => {
                                const txt = e.target.value;
                                setReturnSupLines((prev) =>
                                  prev.map((r, rIdx) => (rIdx === idx ? { ...r, itemConditionNote: txt } : r))
                                );
                              }}
                              placeholder="e.g. Discoloured / foul odour"
                              className="w-full min-w-[130px] px-2 py-1 rounded-lg border text-xs"
                              style={{ backgroundColor: 'var(--vb-panel)', borderColor: 'var(--vb-line)', color: 'var(--vb-text)' }}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold mb-1">Arrival Inspection Reason</label>
                <select
                  value={returnSupReason}
                  onChange={(e) => setReturnSupReason(e.target.value as SupplierReturnReason)}
                  className="w-full vb-input text-sm"
                >
                  <option value="SPOILT_BAD">Spoilt / Bad Smell / Tainted</option>
                  <option value="FAILED_VET_INSPECTION">Failed / Missing Veterinary Stamp</option>
                  <option value="HIGH_TEMPERATURE">High Temperature / Unchilled Load</option>
                  <option value="CONTAMINATED_DAMAGED">Contaminated / Damaged in Transit</option>
                  <option value="EXPIRED_OFF_SPEC">Expired / Wrong Cut or Spec</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">Measured Meat Temp on Arrival (°C)</label>
                <input
                  type="number"
                  step="0.1"
                  value={returnSupTemp}
                  onChange={(e) => setReturnSupTemp(Number(e.target.value))}
                  className="w-full vb-input text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">Inspection Date</label>
                <input
                  type="date"
                  value={returnSupDate}
                  onChange={(e) => setReturnSupDate(e.target.value)}
                  className="w-full vb-input text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">Supplier Delivery Note No. (if any)</label>
                <input
                  type="text"
                  value={returnSupDn}
                  onChange={(e) => setReturnSupDn(e.target.value)}
                  placeholder="e.g. DN-098"
                  className="w-full vb-input text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold mb-1">Detailed Inspection Findings (Sent to Procurement, Ops &amp; Finance)</label>
                <textarea
                  rows={2}
                  required
                  minLength={3}
                  value={returnSupNotes}
                  onChange={(e) => setReturnSupNotes(e.target.value)}
                  placeholder="Describe why the load was spoilt or bad and returned with the supplier truck..."
                  className="w-full vb-input text-sm"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setReturnSupPo(null)}
                className="px-4 py-2.5 text-sm font-bold vb-btn-secondary cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={returnSupBusy}
                className="px-6 py-2.5 text-sm font-bold rounded-full text-white cursor-pointer disabled:opacity-50"
                style={{ backgroundColor: 'var(--vb-danger)' }}
              >
                {returnSupBusy ? 'Recording Return...' : 'Confirm Return to Supplier'}
              </button>
            </div>
          </form>
        )}
      </ModalShell>

      {/* Close Short Delivery Modal */}
      <ModalShell
        open={Boolean(shortClosePo)}
        onClose={() => setShortClosePo(null)}
        title={`Close Short Delivery · ${shortClosePo?.poNumber ?? ''}`}
        subtitle="Lock this LPO at the actual weight already delivered. Finance will only owe for delivered goods."
      >
        {shortClosePo && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!shortClosePo || shortCloseBusy) return;
              if (shortCloseReason.trim().length < 5) {
                setShortCloseError('Enter a clear reason (at least 5 characters).');
                return;
              }
              setShortCloseBusy(true);
              setShortCloseError(null);
              try {
                const res = await closePoShort(shortClosePo.id, shortCloseReason.trim());
                if (!res.ok) {
                  setShortCloseError(res.message);
                  return;
                }
                setShortClosePo(null);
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
                <strong>{formatKg(shortClosePo.items.reduce((s, i) => s + i.orderedKg, 0))}</strong>
                {' · '}Received so far:{' '}
                <strong>{formatKg(shortClosePo.items.reduce((s, i) => s + (i.receivedKg ?? 0), 0))}</strong>
              </p>
              <p style={{ color: 'var(--vb-text-muted)' }}>
                Supplier: {getSupplier(shortClosePo.supplierId)?.name ?? 'Supplier'}
              </p>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Reason Remaining Meat Won&apos;t Arrive</label>
              <input
                type="text"
                required
                minLength={5}
                value={shortCloseReason}
                onChange={(e) => setShortCloseReason(e.target.value)}
                placeholder="e.g. Supplier confirmed farm had no more cattle for the remaining 200 kg"
                className="w-full vb-input text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShortClosePo(null)}
                className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={shortCloseBusy}
                className="px-5 py-2 text-xs vb-btn-primary cursor-pointer disabled:opacity-50"
              >
                {shortCloseBusy ? 'Closing...' : 'Confirm Short Delivery Close'}
              </button>
            </div>
          </form>
        )}
      </ModalShell>

      {/* Give Meat to Production Modal */}
      <ModalShell
        open={issueModalOpen}
        onClose={() => setIssueModalOpen(false)}
        title="Give Meat to Production"
        subtitle="Pick the meat batch and how many kg to give. Production will confirm when they receive it."
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleIssueSubmit} className="space-y-4">
          {issueError && (
            <div
              className="p-3.5 rounded-xl border text-sm font-semibold"
              style={{
                backgroundColor: 'var(--vb-danger-soft)',
                borderColor: 'var(--vb-danger)',
                color: 'var(--vb-danger)',
              }}
            >
              {issueError}
            </div>
          )}
          <div>
            <label className="block text-sm font-bold mb-1">Pick Meat Batch from Store</label>
            <select
              value={effectiveIssueBatchId}
              onChange={(e) => setIssueBatchId(e.target.value)}
              className="w-full vb-input text-sm"
            >
              {freeBatches.map((b) => (
                <option key={b.id} value={b.id}>
                  {getProduct(b.productId)?.name} ({b.batchCode} —{' '}
                  {formatKg(b.remainingKg - b.reservedKg)} ready)
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-sm font-bold mb-1">How many kg to give?</label>
            <input
              type="number"
              min={0.5}
              step="0.5"
              value={issueQtyKg}
              onChange={(e) => setIssueQtyKg(Number(e.target.value))}
              className="w-full vb-input text-base font-bold tabular-nums"
            />
          </div>
          <div>
            <label className="block text-sm font-bold mb-1">Short Note (optional)</label>
            <input
              type="text"
              value={issueNotes}
              onChange={(e) => setIssueNotes(e.target.value)}
              placeholder="e.g. Morning cutting shift"
              className="w-full vb-input text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setIssueModalOpen(false)}
              className="px-4 py-2.5 text-sm font-bold vb-btn-secondary cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={issueBusy}
              className="px-6 py-2.5 text-sm font-bold vb-btn-primary cursor-pointer disabled:opacity-50"
            >
              {issueBusy ? 'Sending...' : 'Give meat to Production'}
            </button>
          </div>
        </form>
      </ModalShell>

      {/* Ask to Buy Stock (or Fix & Send Again) Modal */}
      <ModalShell
        open={reqModalOpen}
        onClose={() => {
          setReqModalOpen(false);
          setEditingReq(null);
        }}
        title={
          editingReq
            ? `Fix & Send Again · ${editingReq.reqNumber}`
            : 'Ask to Buy Stock'
        }
        subtitle={
          editingReq
            ? 'Fix the weights or note below, then tap "Send to Procurement" again.'
            : 'Tell Procurement what meat to buy. Printed slips keep the official title "Stock Requisition".'
        }
      >
        <div className="space-y-4">
          {editingReq?.rejectionReason && (
            <div
              className="p-3.5 rounded-xl border text-sm font-semibold"
              style={{
                backgroundColor: 'var(--vb-warning-soft)',
                borderColor: 'var(--vb-warning)',
                color: 'var(--vb-warning)',
              }}
            >
              What to fix: {editingReq.rejectionReason}
            </div>
          )}
          {reqError && (
            <div
              className="p-3.5 rounded-xl border text-sm font-semibold"
              style={{
                backgroundColor: 'var(--vb-danger-soft)',
                borderColor: 'var(--vb-danger)',
                color: 'var(--vb-danger)',
              }}
            >
              {reqError}
            </div>
          )}
          {!editingReq && appendableStoreReqs.length > 0 && (
            <div className="p-3 rounded-xl border space-y-1.5" style={{ backgroundColor: 'var(--vb-bg-elevated)', borderColor: 'var(--vb-line-gold)' }}>
              <label className="block text-xs font-bold" style={{ color: 'var(--vb-gold)' }}>
                Keep multiple requests on 1 sheet?
              </label>
              <select
                value={appendToReqId}
                onChange={(e) => setAppendToReqId(e.target.value)}
                className="w-full vb-input text-xs sm:text-sm"
              >
                <option value="">Start a NEW combined Requisition sheet (add all cuts below onto 1 sheet)</option>
                {appendableStoreReqs.map((openReq) => (
                  <option key={openReq.id} value={openReq.id}>
                    Add onto existing {openReq.reqNumber} — {openReq.title} ({openReq.items.length} cut(s))
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-sm font-bold mb-1">
                What do you need?{appendToReqId ? ' (optional rename)' : ''}
              </label>
              <input
                type="text"
                value={reqTitle}
                onChange={(e) => setReqTitle(e.target.value)}
                placeholder={appendToReqId ? 'Keep existing sheet title' : 'e.g. Beef & goat for weekend sales'}
                className="w-full vb-input text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-bold mb-1">Which Branch?</label>
              <select
                value={effectiveReqBranchId}
                onChange={(e) => setReqBranchId(e.target.value)}
                disabled={Boolean(editingReq || appendToReqId)}
                className="w-full vb-input text-sm disabled:opacity-60"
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
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-sm font-bold">Meat Cuts — Weight (kg) &amp; Pieces</label>
              <button
                type="button"
                onClick={() =>
                  setReqItems((prev) => [
                    ...prev,
                    { productId: products[0]?.id ?? '', requestedKg: 50, requestedPieces: 0, purpose: '' },
                  ])
                }
                className="text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                style={{ color: 'var(--vb-accent-strong)' }}
              >
                <Plus className="w-4 h-4" />
                Add another cut
              </button>
            </div>
            {reqItems.map((line, idx) => (
              <div
                key={idx}
                className="grid grid-cols-12 gap-2 items-center p-2.5 rounded-xl border"
                style={{ backgroundColor: 'var(--vb-bg-elevated)', borderColor: 'var(--vb-line)' }}
              >
                <div className="col-span-4">
                  <select
                    value={line.productId || products[0]?.id || ''}
                    onChange={(e) =>
                      setReqItems((prev) =>
                        prev.map((it, i) => (i === idx ? { ...it, productId: e.target.value } : it))
                      )
                    }
                    className="w-full px-2.5 py-2 rounded-lg border text-xs sm:text-sm"
                    style={{
                      backgroundColor: 'var(--vb-panel)',
                      borderColor: 'var(--vb-line)',
                      color: 'var(--vb-text)',
                    }}
                  >
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="col-span-2">
                  <input
                    type="number"
                    min={0}
                    step="0.5"
                    value={line.requestedKg}
                    onChange={(e) =>
                      setReqItems((prev) =>
                        prev.map((it, i) =>
                          i === idx ? { ...it, requestedKg: Number(e.target.value) } : it
                        )
                      )
                    }
                    placeholder="kg"
                    title="Weight in kg"
                    className="w-full px-2 py-2 rounded-lg border text-xs sm:text-sm font-bold tabular-nums"
                    style={{
                      backgroundColor: 'var(--vb-panel)',
                      borderColor: 'var(--vb-line)',
                      color: 'var(--vb-text)',
                    }}
                  />
                </div>
                <div className="col-span-2">
                  <input
                    type="number"
                    min={0}
                    step="1"
                    value={line.requestedPieces}
                    onChange={(e) =>
                      setReqItems((prev) =>
                        prev.map((it, i) =>
                          i === idx ? { ...it, requestedPieces: Math.max(0, Math.round(Number(e.target.value) || 0)) } : it
                        )
                      )
                    }
                    placeholder="pcs"
                    title="Number of pieces (recorded only)"
                    className="w-full px-2 py-2 rounded-lg border text-xs sm:text-sm font-bold tabular-nums"
                    style={{
                      backgroundColor: 'var(--vb-panel)',
                      borderColor: 'var(--vb-line)',
                      color: 'var(--vb-text)',
                    }}
                  />
                </div>
                <div className="col-span-3">
                  <input
                    type="text"
                    value={line.purpose}
                    onChange={(e) =>
                      setReqItems((prev) =>
                        prev.map((it, i) => (i === idx ? { ...it, purpose: e.target.value } : it))
                      )
                    }
                    placeholder="Why needed"
                    className="w-full px-2.5 py-2 rounded-lg border text-xs sm:text-sm"
                    style={{
                      backgroundColor: 'var(--vb-panel)',
                      borderColor: 'var(--vb-line)',
                      color: 'var(--vb-text)',
                    }}
                  />
                </div>
                <div className="col-span-1 flex justify-end">
                  <button
                    type="button"
                    aria-label="Remove item"
                    disabled={reqItems.length === 1}
                    onClick={() => setReqItems((prev) => prev.filter((_, i) => i !== idx))}
                    className="p-2 rounded-lg border disabled:opacity-30 cursor-pointer"
                    style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-danger)' }}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div>
            <label className="block text-sm font-bold mb-1">Extra Note (optional)</label>
            <input
              type="text"
              value={reqNotes}
              onChange={(e) => setReqNotes(e.target.value)}
              placeholder="e.g. Needed before Friday morning"
              className="w-full vb-input text-sm"
            />
          </div>

          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setReqModalOpen(false);
                setEditingReq(null);
              }}
              className="px-4 py-2.5 text-sm font-bold vb-btn-secondary cursor-pointer"
            >
              Cancel
            </button>
            {!editingReq && !appendToReqId && (
              <button
                type="button"
                disabled={reqBusy}
                onClick={() => void handleCreateRequisition(false)}
                className="px-4 py-2.5 text-sm font-bold vb-btn-secondary cursor-pointer disabled:opacity-50"
              >
                Save for later
              </button>
            )}
            <button
              type="button"
              disabled={reqBusy}
              onClick={() => void handleCreateRequisition(true)}
              className="px-6 py-2.5 text-sm font-bold vb-btn-primary inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <Send className="w-4 h-4" />
              {reqBusy
                ? 'Saving...'
                : editingReq
                  ? 'Send fixed request to Procurement'
                  : appendToReqId
                    ? 'Add cuts onto selected sheet'
                    : 'Send to Procurement'}
            </button>
          </div>
        </div>
      </ModalShell>

      {/* Send Back or Reject Reason Modal */}
      <ModalShell
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        title={
          rejectTarget?.kind === 'movement'
            ? `Send Back Meat Transfer · ${rejectTarget.movement.movementCode}`
            : rejectTarget?.decision === 'SENT_BACK'
              ? `Send Back Request to Fix · ${rejectTarget.requisition.reqNumber}`
              : `Reject Request · ${rejectTarget?.requisition.reqNumber ?? ''}`
        }
        subtitle="Write a clear plain reason so the sender knows exactly what to fix."
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleRejectConfirm} className="space-y-4">
          {rejectError && (
            <div
              className="p-3.5 rounded-xl border text-sm font-semibold"
              style={{
                backgroundColor: 'var(--vb-danger-soft)',
                borderColor: 'var(--vb-danger)',
                color: 'var(--vb-danger)',
              }}
            >
              {rejectError}
            </div>
          )}
          <div>
            <label className="block text-sm font-bold mb-1">
              Reason (required)
            </label>
            <textarea
              rows={3}
              required
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Write in plain words what is wrong and how to fix it..."
              className="w-full vb-input text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setRejectTarget(null)}
              className="px-4 py-2.5 text-sm font-bold vb-btn-secondary cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={rejectBusy}
              className="px-5 py-2.5 text-sm rounded-full font-bold cursor-pointer disabled:opacity-50"
              style={{
                backgroundColor:
                  rejectTarget?.kind === 'requisition' && rejectTarget.decision === 'SENT_BACK'
                    ? 'var(--vb-warning)'
                    : 'var(--vb-danger)',
                color: '#fff',
              }}
            >
              {rejectBusy
                ? 'Sending...'
                : rejectTarget?.kind === 'requisition' && rejectTarget.decision === 'SENT_BACK'
                  ? 'Send back to Store'
                  : 'Confirm & Send Back'}
            </button>
          </div>
        </form>
      </ModalShell>

      {/* Edit Returned GRN Details Modal (Non-stock fields only) */}
      <ModalShell
        open={Boolean(editingGrn)}
        onClose={() => setEditingGrn(null)}
        title={`Update GRN Details · ${editingGrn?.grnNumber ?? ''}`}
        subtitle="Fix Delivery Date, Delivery Note #, or Condition Notes (stocked kg cannot be doubled)."
        maxWidthClass="max-w-md"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!editingGrn) return;
            setEditGrnError(null);
            const res = await updateGrnDetails({
              grnId: editingGrn.id,
              receivedDate: editGrnDate,
              deliveryNoteNumber: editGrnDn.trim(),
              condition: editGrnCond,
              conditionNotes: editGrnNotes.trim(),
            });
            if (!res.ok) {
              setEditGrnError(res.message);
              return;
            }
            setEditingGrn(null);
          }}
          className="space-y-3"
        >
          {editGrnError && (
            <div
              className="p-3 rounded-xl border text-xs font-semibold"
              style={{
                backgroundColor: 'var(--vb-danger-soft)',
                borderColor: 'var(--vb-danger)',
                color: 'var(--vb-danger)',
              }}
            >
              {editGrnError}
            </div>
          )}
          <div>
            <label className="block text-xs font-bold mb-1">Delivery Date</label>
            <input
              type="date"
              value={editGrnDate}
              onChange={(e) => setEditGrnDate(e.target.value)}
              required
              className="w-full vb-input text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">Supplier Delivery Note No.</label>
            <input
              type="text"
              value={editGrnDn}
              onChange={(e) => setEditGrnDn(e.target.value)}
              required
              className="w-full vb-input text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">Condition</label>
            <select
              value={editGrnCond}
              onChange={(e) => setEditGrnCond(e.target.value)}
              className="w-full vb-input text-sm"
            >
              <option value="Fresh / Good">Fresh / Good</option>
              <option value="Chilled OK">Chilled OK</option>
              <option value="Partial Trim / Damage">Partial Trim / Damage</option>
              <option value="Rejected Load">Rejected Load</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">Condition Notes</label>
            <input
              type="text"
              value={editGrnNotes}
              onChange={(e) => setEditGrnNotes(e.target.value)}
              className="w-full vb-input text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEditingGrn(null)}
              className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
            >
              Cancel
            </button>
            <button type="submit" className="px-5 py-2 text-xs vb-btn-primary cursor-pointer">
              Save GRN Details
            </button>
          </div>
        </form>
      </ModalShell>

      {/* Personal Use Issue Modal */}
      <ModalShell
        open={personalUseOpen}
        onClose={() => setPersonalUseOpen(false)}
        title="Record Personal Use Issue (Store)"
        subtitle="Logs who took the meat, cut/batch, kg, pieces & reason. Automatically deducts Store stock."
        maxWidthClass="max-w-md"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (puBusy) return;
            setPuError(null);
            const kg = Number(puKg) || 0;
            const pcs = Math.max(0, Math.round(Number(puPieces) || 0));
            if (!puBatchId || (kg <= 0 && pcs <= 0) || puRecipient.trim().length < 2 || puReason.trim().length < 3) {
              setPuError('Pick batch, enter kg/pieces, recipient name, and clear reason.');
              return;
            }
            setPuBusy(true);
            try {
              const res = await recordPersonalUse({
                batchId: puBatchId,
                quantityKg: kg,
                pieces: pcs,
                recipientName: puRecipient.trim(),
                reason: puReason.trim(),
              });
              if (!res.ok) {
                setPuError(res.message);
                return;
              }
              setPersonalUseOpen(false);
            } finally {
              setPuBusy(false);
            }
          }}
          className="space-y-3 text-xs"
        >
          {puError && (
            <div className="p-2.5 rounded-xl border font-semibold" style={{ backgroundColor: 'var(--vb-danger-soft)', borderColor: 'var(--vb-danger)', color: 'var(--vb-danger)' }}>
              {puError}
            </div>
          )}
          <div>
            <label className="block font-bold mb-1">Store Meat Batch *</label>
            <select value={puBatchId} onChange={(e) => setPuBatchId(e.target.value)} className="w-full vb-input text-xs">
              {freeBatches.map((b) => (
                <option key={b.id} value={b.id}>
                  {getProduct(b.productId)?.name} ({b.batchCode} — {formatKg(b.remainingKg - b.reservedKg)} free)
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block font-bold mb-1">Weight (kg) *</label>
              <input type="number" min={0} step="0.5" value={puKg} onChange={(e) => setPuKg(e.target.value)} className="w-full vb-input text-xs font-bold" />
            </div>
            <div>
              <label className="block font-bold mb-1">Pieces (optional)</label>
              <input type="number" min={0} step="1" value={puPieces} onChange={(e) => setPuPieces(e.target.value)} className="w-full vb-input text-xs font-bold" />
            </div>
          </div>
          <div>
            <label className="block font-bold mb-1">Taken By (Name) *</label>
            <input type="text" required value={puRecipient} onChange={(e) => setPuRecipient(e.target.value)} placeholder="e.g. Boniface Mwangi / Kitchen" className="w-full vb-input text-xs" />
          </div>
          <div>
            <label className="block font-bold mb-1">Reason *</label>
            <input type="text" required value={puReason} onChange={(e) => setPuReason(e.target.value)} placeholder="e.g. Staff meal / Management sample" className="w-full vb-input text-xs" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setPersonalUseOpen(false)} className="px-4 py-2 vb-btn-secondary cursor-pointer">Cancel</button>
            <button type="submit" disabled={puBusy} className="px-5 py-2 vb-btn-primary cursor-pointer">{puBusy ? 'Saving...' : 'Deduct & Log Personal Use'}</button>
          </div>
        </form>
      </ModalShell>

      {/* Release Received Butchery Transfer Against Client Order Modal */}
      <ModalShell
        open={Boolean(releaseOrderMov)}
        onClose={() => setReleaseOrderMov(null)}
        title={`Release Against Order · ${releaseOrderMov?.movementCode ?? ''}`}
        subtitle="Store confirmed receipt from Butchery. Now release this meat against a customer order."
        maxWidthClass="max-w-md"
      >
        {releaseOrderMov && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (releaseBusy) return;
              setReleaseError(null);
              if (!releaseOrderId) {
                setReleaseError('Select a customer order.');
                return;
              }
              setReleaseBusy(true);
              try {
                const res = await releaseButcheryMovementToOrder({
                  movementId: releaseOrderMov.id,
                  targetOrderId: releaseOrderId,
                  notes: releaseNotes.trim() || undefined,
                });
                if (!res.ok) {
                  setReleaseError(res.message);
                  return;
                }
                setReleaseOrderMov(null);
              } finally {
                setReleaseBusy(false);
              }
            }}
            className="space-y-3 text-xs"
          >
            {releaseError && (
              <div className="p-2.5 rounded-xl border font-semibold" style={{ backgroundColor: 'var(--vb-danger-soft)', borderColor: 'var(--vb-danger)', color: 'var(--vb-danger)' }}>
                {releaseError}
              </div>
            )}
            <p>
              Item: <strong>{getProduct(releaseOrderMov.productId)?.name}</strong> · Quantity: <strong>{formatKg(releaseOrderMov.quantityKg)}</strong>
            </p>
            <div>
              <label className="block font-bold mb-1">Client Order *</label>
              <select
                value={releaseOrderId}
                onChange={(e) => setReleaseOrderId(e.target.value)}
                required
                className="w-full vb-input text-xs"
              >
                <option value="">Choose active customer order...</option>
                {orders
                  .filter(
                    (o) =>
                      o.status !== 'cancelled' &&
                      o.status !== 'delivered' &&
                      o.items.some((i) => i.productId === releaseOrderMov.productId)
                  )
                  .map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.orderNumber} (Delivery {o.deliveryDate})
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="block font-bold mb-1">Release Note (optional)</label>
              <input type="text" value={releaseNotes} onChange={(e) => setReleaseNotes(e.target.value)} className="w-full vb-input text-xs" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setReleaseOrderMov(null)} className="px-4 py-2 vb-btn-secondary cursor-pointer">Cancel</button>
              <button type="submit" disabled={releaseBusy} className="px-5 py-2 vb-btn-primary cursor-pointer">{releaseBusy ? 'Releasing...' : 'Release Against Order'}</button>
            </div>
          </form>
        )}
      </ModalShell>
    </div>
  );
}

