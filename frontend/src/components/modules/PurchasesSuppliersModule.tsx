import {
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
  RotateCcw,
  Send,
  Star,
  Truck,
  Upload,
  Wallet,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { victoriaApi } from '../../api/victoriaApi';
import { useVictoriaStore } from '../../store/storeContext';
import type {
  DocumentStatus,
  PurchaseOrder,
  StockRequisition,
  Supplier,
  SupplierInvoice,
} from '../../types/domain';
import {
  DOC_STATUS_META,
  formatKes,
  formatKg,
  formatNairobiTime,
  PO_STATUS_META,
  resolveOptionId,
} from '../../utils/formatters';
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
    grns,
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
    printApprovedPurchaseOrder,
    sendPoToSupplier,
    uploadSupplierInvoice,
    submitSupplierInvoice,
    decideSupplierInvoice,
    paySupplierInvoice,
    recordGoodsReceived,
    decideRequisition,
    addSupplier,
    paySupplierBalance,
    openDocument,
    pushToast,
  } = useVictoriaStore();

  const [poModalOpen, setPoModalOpen] = useState(false);
  const [editingPoId, setEditingPoId] = useState<string | null>(null);
  const [sourceReq, setSourceReq] = useState<StockRequisition | null>(null);
  const [supplierModalOpen, setSupplierModalOpen] = useState(false);
  const [grnPo, setGrnPo] = useState<PurchaseOrder | null>(null);
  const [payTarget, setPayTarget] = useState<Supplier | null>(null);
  const [reqTabOverride, setReqTabOverride] = useState<'waiting' | 'ready_draft' | 'history' | 'all' | null>(null);
  const [poTabOverride, setPoTabOverride] = useState<'waiting' | 'active' | 'history' | 'all' | null>(null);
  const [invTabOverride, setInvTabOverride] = useState<'waiting' | 'draft' | 'history' | 'all' | null>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);

  const rawProducts = useMemo(() => products.filter((p) => p.isRawInput), [products]);

  const canProcure = Boolean(roleMeta.canEditPurchases ?? roleMeta.canEditStockAndOrders);
  const canApproveLpoFinanceBackup =
    Boolean(roleMeta.canApproveLpoAndPayment) ||
    role === 'finance' ||
    role === 'admin' ||
    role === 'ops';

  // Create / Edit PO form state
  const [supplierId, setSupplierId] = useState('');
  const [destinationBranchId, setDestinationBranchId] = useState('');
  const [expectedDate, setExpectedDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [poLines, setPoLines] = useState<{ productId: string; orderedKg: number; unitCostPerKg: number }[]>([]);
  const [poNotes, setPoNotes] = useState('');
  const [poError, setPoError] = useState<string | null>(null);
  const [poBusy, setPoBusy] = useState(false);
  const [poActionBusyId, setPoActionBusyId] = useState<string | null>(null);

  // Reject or Send back LPO modal
  const [rejectPo, setRejectPo] = useState<{ po: PurchaseOrder; decision: 'REJECTED' | 'SENT_BACK' } | null>(null);
  const [rejectPoReason, setRejectPoReason] = useState('');
  const [rejectPoError, setRejectPoError] = useState<string | null>(null);

  // Send PO to supplier modal
  const [sendPoTarget, setSendPoTarget] = useState<PurchaseOrder | null>(null);
  const [sendChannel, setSendChannel] = useState<'WhatsApp' | 'Email' | 'Printed Hand-off'>('WhatsApp');
  const [sendError, setSendError] = useState<string | null>(null);

  // Upload supplier invoice modal
  const [invoicePoTarget, setInvoicePoTarget] = useState<PurchaseOrder | null>(null);
  const [invRef, setInvRef] = useState('');
  const [invAmountKes, setInvAmountKes] = useState(0);
  const [invDate, setInvDate] = useState(() => new Date().toISOString().slice(0, 10));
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

  // Pay approved supplier invoice from CashAccount modal
  const [payInvTarget, setPayInvTarget] = useState<SupplierInvoice | null>(null);
  const [payInvAccId, setPayInvAccId] = useState('');
  const [payInvMethod, setPayInvMethod] = useState<'BANK' | 'MPESA' | 'CASH'>('BANK');
  const [payInvRef, setPayInvRef] = useState('');
  const [payInvNote, setPayInvNote] = useState('');
  const [payInvError, setPayInvError] = useState<string | null>(null);
  const [payInvBusy, setPayInvBusy] = useState(false);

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

  // Pay Supplier form state
  const [payAmountKes, setPayAmountKes] = useState(0);
  const [payMethod, setPayMethod] = useState<'bank' | 'mpesa' | 'cash'>('bank');
  const [payReference, setPayReference] = useState('');
  const [payNote, setPayNote] = useState('');
  const [payError, setPayError] = useState<string | null>(null);
  const [payBusy, setPayBusy] = useState(false);

  // GRN form state
  const [grnPoItemId, setGrnPoItemId] = useState('');
  const [coldRoomId, setColdRoomId] = useState('');
  const [receivedWeightKg, setReceivedWeightKg] = useState(380);
  const [qualityGrade, setQualityGrade] = useState<'Prime A' | 'Choice B' | 'Standard'>('Prime A');
  const [qualityPassed, setQualityPassed] = useState(true);
  const [expiryDate, setExpiryDate] = useState(() => {
    const dt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    return dt.toISOString().slice(0, 10);
  });
  const [grnError, setGrnError] = useState<string | null>(null);
  const [grnBusy, setGrnBusy] = useState(false);

  const effectiveSupplierId = resolveOptionId(supplierId, suppliers);
  const effectiveDestBranchId = resolveOptionId(destinationBranchId, branches);
  const defaultRawProd = rawProducts[0] ?? products[0];
  const effectiveColdRoomId = resolveOptionId(coldRoomId, coldRooms);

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

  const openNewPoModal = (fromReq?: StockRequisition) => {
    setPoError(null);
    setEditingPoId(null);
    setSourceReq(fromReq ?? null);
    setSupplierId(suppliers[0]?.id ?? '');
    setDestinationBranchId(fromReq?.targetBranchId ?? branches[0]?.id ?? '');
    setExpectedDate(new Date().toISOString().slice(0, 10));
    if (fromReq && fromReq.items.length > 0) {
      setPoLines(
        fromReq.items.map((item) => {
          const prod = getProduct(item.productId);
          return {
            productId: item.productId,
            orderedKg: item.requestedKg,
            unitCostPerKg: prod?.standardCostPerKg ?? 495,
          };
        })
      );
      setPoNotes(`Fulfilling Store Requisition ${fromReq.reqNumber}: ${fromReq.title}`);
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
    setPoError(null);
    setEditingPoId(po.id);
    setSourceReq(null);
    setSupplierId(po.supplierId);
    setDestinationBranchId(po.destinationBranchId);
    setExpectedDate(po.expectedDate);
    setPoLines(
      po.items.map((item) => ({
        productId: item.productId,
        orderedKg: item.orderedKg,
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
    if (cleanedLines.length === 0) {
      setPoError('Add at least one meat cut line with positive weight (kg) and cost per kg.');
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
          items: cleanedLines,
        })
        : await createPurchaseOrder({
          supplierId: effectiveSupplierId,
          destinationBranchId: effectiveDestBranchId,
          expectedDate,
          requisitionId: sourceReq?.id,
          saveAsDraft,
          notes: poNotes,
          items: cleanedLines,
        });
      if (!res.ok) {
        setPoError(res.message);
        return;
      }
      setPoModalOpen(false);
      setEditingPoId(null);
      setSourceReq(null);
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

  const openPaySupplierModal = (sup: Supplier) => {
    setPayError(null);
    setPayAmountKes(sup.payableBalanceKes);
    setPayMethod('bank');
    setPayReference('');
    setPayNote('');
    setPayTarget(sup);
  };

  const handlePaySupplierSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payTarget || payBusy) return;
    setPayError(null);
    if (payAmountKes <= 0 || payAmountKes > payTarget.payableBalanceKes) {
      setPayError(
        `Amount must be between KSh 1 and ${formatKes(payTarget.payableBalanceKes)}.`
      );
      return;
    }
    if (payReference.trim().length < 2) {
      setPayError('Enter bank EFT / M-Pesa / voucher reference code.');
      return;
    }
    setPayBusy(true);
    try {
      const res = await paySupplierBalance({
        supplierId: payTarget.id,
        amountKes: payAmountKes,
        method: payMethod,
        referenceCode: payReference,
        note: payNote || undefined,
      });
      if (!res.ok) {
        setPayError(res.message);
        return;
      }
      setPayTarget(null);
    } finally {
      setPayBusy(false);
    }
  };

  const handleGrnSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!grnPo || grnBusy) return;
    setGrnError(null);
    setGrnBusy(true);
    try {
      const res = await recordGoodsReceived({
        poId: grnPo.id,
        poItemId: grnPoItemId || undefined,
        coldRoomId: effectiveColdRoomId,
        receivedWeightKg,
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

  // Single source of truth for counts & lists (sorted newest action first, NEVER truncated)
  const sortedRequisitions = useMemo(() => {
    const rank = (r: StockRequisition) => {
      if (r.status === 'pending') return 0;
      if (r.status === 'draft' && r.rejectionReason?.trim()) return 1;
      if (r.status === 'approved') return 2;
      if (r.status === 'draft') return 3;
      if (r.status === 'rejected') return 4;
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

  const pendingReqList = useMemo(
    () => sortedRequisitions.filter((r) => r.status === 'pending'),
    [sortedRequisitions]
  );
  const approvedReqList = useMemo(
    () => sortedRequisitions.filter((r) => r.status === 'approved'),
    [sortedRequisitions]
  );
  const readyDraftReqList = useMemo(
    () => sortedRequisitions.filter((r) => r.status === 'approved' || r.status === 'draft'),
    [sortedRequisitions]
  );
  const historyReqList = useMemo(
    () => sortedRequisitions.filter((r) => r.status === 'completed' || r.status === 'rejected'),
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
      const isPending =
        po.docStatus === 'pending' ||
        (po.status === 'pending_finance_approval' && po.docStatus !== 'draft');
      if (isPending) return 0;
      if (po.docStatus === 'draft' && po.rejectionReason?.trim()) return 1;
      if ((po.status === 'approved' || po.docStatus === 'approved') && !po.sentToSupplierAt && po.status !== 'received') return 2;
      if (po.status === 'approved' || po.status === 'partially_received') return 3;
      if (po.docStatus === 'draft') return 4;
      if (po.status === 'rejected' || po.docStatus === 'rejected') return 5;
      return 6;
    };
    return [...purchaseOrders].sort((a, b) => {
      const diff = rank(a) - rank(b);
      if (diff !== 0) return diff;
      const ta = new Date(a.submittedAt ?? a.createdAt).getTime();
      const tb = new Date(b.submittedAt ?? b.createdAt).getTime();
      return tb - ta;
    });
  }, [purchaseOrders]);

  const pendingPoList = useMemo(
    () =>
      sortedPurchaseOrders.filter(
        (po) => po.docStatus === 'pending' || (po.status === 'pending_finance_approval' && po.docStatus !== 'draft')
      ),
    [sortedPurchaseOrders]
  );
  const waitingActionPoList = useMemo(
    () =>
      sortedPurchaseOrders.filter(
        (po) =>
          po.docStatus === 'pending' ||
          (po.status === 'pending_finance_approval' && po.docStatus !== 'draft') ||
          (po.docStatus === 'draft' && Boolean(po.rejectionReason?.trim()))
      ),
    [sortedPurchaseOrders]
  );
  const activeOpenPoList = useMemo(
    () =>
      sortedPurchaseOrders.filter(
        (po) =>
          po.status === 'approved' ||
          po.status === 'partially_received' ||
          (po.docStatus === 'draft' && !po.rejectionReason?.trim())
      ),
    [sortedPurchaseOrders]
  );
  const historyPoList = useMemo(
    () =>
      sortedPurchaseOrders.filter(
        (po) => po.status === 'received' || po.status === 'rejected' || po.docStatus === 'rejected'
      ),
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

  const approvedNotSentPoList = useMemo(
    () =>
      sortedPurchaseOrders.filter(
        (po) =>
          (po.status === 'approved' || po.docStatus === 'approved') &&
          !po.sentToSupplierAt &&
          po.status !== 'received'
      ),
    [sortedPurchaseOrders]
  );
  const posWaitingInvoiceList = useMemo(
    () =>
      sortedPurchaseOrders.filter(
        (po) =>
          (po.status === 'approved' || po.status === 'partially_received' || po.status === 'received') &&
          Boolean(po.sentToSupplierAt) &&
          !supplierInvoices.some((inv) => inv.poId === po.id && inv.status !== 'rejected')
      ),
    [sortedPurchaseOrders, supplierInvoices]
  );

  const sortedInvoices = useMemo(() => {
    const rank = (inv: SupplierInvoice) => {
      if (inv.status === 'pending') return 0;
      if (inv.status === 'approved' && !inv.paidAt) return 1;
      if (inv.status === 'draft' && inv.rejectionReason?.trim()) return 2;
      if (inv.status === 'draft') return 3;
      if (inv.status === 'rejected') return 4;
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

  const pendingInvList = useMemo(
    () => sortedInvoices.filter((i) => i.status === 'pending'),
    [sortedInvoices]
  );
  const approvedUnpaidInvList = useMemo(
    () => sortedInvoices.filter((i) => i.status === 'approved' && !i.paidAt),
    [sortedInvoices]
  );
  const waitingInvList = useMemo(
    () => sortedInvoices.filter((i) => i.status === 'pending' || (i.status === 'approved' && !i.paidAt)),
    [sortedInvoices]
  );
  const draftInvList = useMemo(
    () => sortedInvoices.filter((i) => i.status === 'draft'),
    [sortedInvoices]
  );
  const historyInvList = useMemo(
    () => sortedInvoices.filter((i) => i.status === 'completed' || Boolean(i.paidAt) || i.status === 'rejected'),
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
      } else if (section === 'invoices_list') {
        const refInv = referenceId ? supplierInvoices.find((i) => i.id === referenceId) : undefined;
        if (refInv) {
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
            (refInv ? document.getElementById(`inv-card-${refInv.id}`) : null) ??
            document.getElementById('proc-invoices-section');
          el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 40);
      } else if (section === 'make_po' && canProcure) {
        const matchedReq = referenceId
          ? stockRequisitions.find((r) => r.id === referenceId)
          : stockRequisitions.find((r) => r.status === 'approved');
        setPoError(null);
        setEditingPoId(null);
        setSourceReq(matchedReq ?? null);
        setSupplierId(suppliers[0]?.id ?? '');
        setDestinationBranchId(matchedReq?.targetBranchId ?? branches[0]?.id ?? '');
        setExpectedDate(new Date().toISOString().slice(0, 10));
        if (matchedReq && matchedReq.items.length > 0) {
          setPoLines(
            matchedReq.items.map((item) => {
              const prod = getProduct(item.productId);
              return {
                productId: item.productId,
                orderedKg: item.requestedKg,
                unitCostPerKg: prod?.standardCostPerKg ?? 495,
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
    guidedFocus,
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
      title: 'Store request to buy',
      description: 'Review Store requests and approve, send back, or reject.',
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
      title: 'Make supplier order',
      description: 'Create a supplier order within available cash and send it to Finance.',
      status:
        approvedReqList.length > 0
          ? 'current'
          : purchaseOrders.length > 0
            ? 'done'
            : 'next',
      statusNote:
        approvedReqList.length > 0
          ? `${approvedReqList.length} approved request ready`
          : `${purchaseOrders.length} supplier order(s)`,
      actionLabel: canProcure ? 'Make supplier order' : undefined,
      onAction: canProcure ? () => openNewPoModal(approvedReqList[0]) : undefined,
    },
    {
      stepNumber: 3,
      title: 'Finance approves order',
      description: 'Finance (or CEO/Manager backup) checks cash and approves before sending.',
      status:
        pendingPoList.length > 0
          ? 'current'
          : purchaseOrders.some((p) => p.status === 'approved' || p.status === 'received')
            ? 'done'
            : 'locked',
      statusNote:
        pendingPoList.length > 0
          ? `${pendingPoList.length} waiting on Finance (${formatWaitDuration(pendingPoList[0].submittedAt ?? pendingPoList[0].createdAt)})`
          : 'Approved',
      lockReason: 'Locked: Submit a supplier order in Step 2 first.',
      actionLabel:
        pendingPoList.length > 0 && canApproveLpoFinanceBackup ? 'Approve waiting order' : undefined,
      onAction:
        pendingPoList.length > 0 && canApproveLpoFinanceBackup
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
      title: 'Send order to supplier',
      description: 'Print and send the approved order to the supplier (WhatsApp, Email, or Paper).',
      status:
        approvedNotSentPoList.length > 0
          ? 'current'
          : purchaseOrders.some((p) => Boolean(p.sentToSupplierAt))
            ? 'done'
            : 'locked',
      statusNote:
        approvedNotSentPoList.length > 0
          ? `${approvedNotSentPoList.length} approved order ready to send`
          : undefined,
      lockReason: 'Locked: Finance must approve the order in Step 3 before printing or sending.',
      actionLabel:
        approvedNotSentPoList.length > 0 && canProcure ? 'Send to supplier' : undefined,
      onAction:
        approvedNotSentPoList.length > 0 && canProcure
          ? () => {
              setSendError(null);
              setSendChannel('WhatsApp');
              setSendPoTarget(approvedNotSentPoList[0]);
            }
          : undefined,
    },
    {
      stepNumber: 5,
      title: 'Upload supplier bill',
      description: 'Store receives the meat and Procurement uploads the supplier bill for payment.',
      status:
        posWaitingInvoiceList.length > 0
          ? 'current'
          : supplierInvoices.length > 0
            ? 'done'
            : 'locked',
      statusNote:
        posWaitingInvoiceList.length > 0
          ? `${posWaitingInvoiceList.length} order ready for supplier bill`
          : undefined,
      lockReason: 'Locked: Order must be approved and sent to supplier first.',
      actionLabel:
        posWaitingInvoiceList.length > 0 && canProcure ? 'Upload supplier bill' : undefined,
      onAction:
        posWaitingInvoiceList.length > 0 && canProcure
          ? () => {
              const target = posWaitingInvoiceList[0];
              setInvError(null);
              setInvRef('');
              setInvAmountKes(target.totalKes);
              setInvDate(new Date().toISOString().slice(0, 10));
              setInvDueDate('');
              setInvNotes('');
              setInvFileMeta(null);
              setInvoicePoTarget(target);
            }
          : undefined,
    },
    {
      stepNumber: 6,
      title: 'Finance approves payment',
      description: 'Finance approves the supplier bill and pays from the chosen bank/M-Pesa/cash account.',
      status:
        pendingInvList.length > 0 || approvedUnpaidInvList.length > 0
          ? 'current'
          : supplierInvoices.some((i) => Boolean(i.paidAt))
            ? 'done'
            : 'locked',
      statusNote:
        pendingInvList.length > 0
          ? `${pendingInvList.length} bill waiting approval (${formatWaitDuration(pendingInvList[0].submittedAt ?? pendingInvList[0].createdAt)})`
          : approvedUnpaidInvList.length > 0
            ? `${approvedUnpaidInvList.length} approved bill ready to pay`
            : undefined,
      lockReason: 'Locked: Upload and submit the supplier bill in Step 5 first.',
      actionLabel:
        (pendingInvList.length > 0 || approvedUnpaidInvList.length > 0) &&
        canApproveLpoFinanceBackup
          ? 'Review & pay bills'
          : undefined,
      onAction:
        (pendingInvList.length > 0 || approvedUnpaidInvList.length > 0) &&
        canApproveLpoFinanceBackup
          ? () => {
              setInvTabOverride('waiting');
              window.setTimeout(() => {
                document
                  .getElementById('proc-invoices-section')
                  ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }, 30);
            }
          : undefined,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Guided 6-Step Buying & Restocking Flow */}
      <StepFlowBar
        heading="Buying Meat Step by Step (Steps 1 to 6)"
        subheading="Nothing moves to a supplier or gets paid without Finance approval (Backup: CEO / Manager)."
        steps={buyingFlowSteps}
      />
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
            <div className="text-right">
              <span className="block text-[10px] uppercase tracking-wider font-semibold" style={{ color: 'var(--vb-text-soft)' }}>
                Available for New LPOs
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
        </section>
      )}

      {/* Suppliers Cards */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {suppliers.map((sup) => (
          <div key={sup.id} className="vb-card vb-card-interactive rounded-2xl p-5 space-y-3">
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
            <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
              {sup.region} · {sup.specialty}
            </p>
            <div
              className="pt-3 border-t flex items-center justify-between gap-2 text-xs"
              style={{ borderColor: 'var(--vb-line)' }}
            >
              <div>
                <span className="block text-[11px]" style={{ color: 'var(--vb-text-soft)' }}>
                  {roleMeta.canViewCompanyProfit ? 'Payable Balance' : 'Settlement Desk'}
                </span>
                <span className="font-display text-base font-bold tabular-nums" style={{ color: 'var(--vb-gold)' }}>
                  {roleMeta.canViewCompanyProfit ? formatKes(sup.payableBalanceKes) : 'Finance Dept Only'}
                </span>
              </div>
              {roleMeta.canEditFinance && (
                <button
                  type="button"
                  disabled={sup.payableBalanceKes <= 0}
                  onClick={() => openPaySupplierModal(sup)}
                  className="px-3 py-1.5 rounded-xl border text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  style={{
                    borderColor: 'var(--vb-line-gold)',
                    backgroundColor: 'var(--vb-gold-soft)',
                    color: 'var(--vb-gold-bright)',
                  }}
                >
                  <Wallet className="w-3.5 h-3.5" />
                  Settle
                </button>
              )}
            </div>
          </div>
        ))}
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
                const isSentBack = req.status === 'draft' && Boolean(req.rejectionReason?.trim());
                const meta = isSentBack
                  ? { label: 'Sent Back to Store', tone: 'warning' as const }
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
                        : req.status === 'pending'
                          ? 'var(--vb-line-gold)'
                          : 'var(--vb-line)',
                      boxShadow: isHighlighted ? '0 0 0 3px var(--vb-accent-soft)' : undefined,
                    }}
                  >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold">{req.reqNumber}</span>
                      <StatusPill label={meta.label} tone={meta.tone} />
                      {req.status === 'pending' && (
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
                    {(req.status === 'rejected' || isSentBack) && req.rejectionReason && (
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
                    {req.status === 'approved' && canProcure && (
                      <button
                        type="button"
                        onClick={() => openNewPoModal(req)}
                        className="px-3.5 py-2 text-xs font-bold vb-btn-primary inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Make supplier order
                      </button>
                    )}
                    {req.status === 'pending' &&
                      (roleMeta.canEditPurchases || role === 'admin' || role === 'ops') && (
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
            Steps 2–4: Supplier Orders (Official print: LPO)
          </h3>
          <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
            Finance (or CEO / Manager backup) must approve every order before printing or sending to a supplier.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={!canProcure}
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
            disabled={!canProcure}
            onClick={() => openNewPoModal()}
            className="px-5 py-2.5 text-sm font-bold vb-btn-primary inline-flex items-center gap-2 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <Plus className="w-4 h-4" />
            Make supplier order
          </button>
        </div>
      </div>

      {/* Purchase Orders Filter Tabs & List */}
      <section className="space-y-3">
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
          const deliveryMeta = PO_STATUS_META[po.status];
          const docKey: DocumentStatus =
            po.docStatus ??
            (po.status === 'rejected'
              ? 'rejected'
              : po.status === 'pending_finance_approval'
                ? 'pending'
                : po.status === 'received'
                  ? 'completed'
                  : 'approved');
          const docMeta = DOC_STATUS_META[docKey];
          const isPoApproved =
            (docKey === 'approved' || docKey === 'completed') &&
            po.status !== 'pending_finance_approval' &&
            po.status !== 'rejected';
          const linkedReq = po.requisitionId
            ? stockRequisitions.find((r) => r.id === po.requisitionId)
            : undefined;
          const poInvoices = supplierInvoices.filter((inv) => inv.poId === po.id);
          const paymentStatusLabel = poInvoices.some((i) => i.status === 'completed' || Boolean(i.paidAt))
            ? { label: 'Paid', tone: 'success' as const }
            : poInvoices.some((i) => i.status === 'approved')
              ? { label: 'Payment Approved', tone: 'success' as const }
              : poInvoices.some((i) => i.status === 'pending')
                ? { label: 'Invoice Pending Approval', tone: 'warning' as const }
                : poInvoices.some((i) => i.status === 'rejected')
                  ? { label: 'Invoice Rejected', tone: 'danger' as const }
                  : { label: 'Uninvoiced', tone: 'neutral' as const };

          return (
            <div
              key={po.id}
              id={`po-card-${po.id}`}
              className="vb-card rounded-2xl p-5 space-y-3 transition-all"
              style={{
                borderColor: highlightedId === po.id ? 'var(--vb-accent)' : undefined,
                boxShadow: highlightedId === po.id ? '0 0 0 3px var(--vb-accent-soft)' : undefined,
              }}
            >
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-display text-lg font-bold">{po.poNumber}</span>
                    <StatusPill label={`Doc: ${docMeta.label}`} tone={docMeta.tone} />
                    {isPoApproved && (
                      <StatusPill label={`Delivery: ${deliveryMeta.label}`} tone={deliveryMeta.tone} />
                    )}
                    {role !== 'store' && (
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
                    {sup?.name} → {branch?.name}
                    {linkedReq ? ` · From ${linkedReq.reqNumber}` : ''}
                  </p>
                  <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                    Raised by {po.createdBy} ({formatNairobiTime(po.createdAt)}) · Expected {po.expectedDate}
                    {po.reviewedByName
                      ? ` · Reviewed by ${po.reviewedByName}`
                      : po.approvedBy
                        ? ` · ${po.approvedBy}`
                        : ''}
                  </p>
                  {docKey === 'pending' && (
                    <div
                      className="mt-1.5 p-2.5 rounded-xl border text-xs font-semibold flex items-center gap-2"
                      style={{
                        backgroundColor: 'var(--vb-warning-soft)',
                        borderColor: 'rgba(154, 91, 0, 0.3)',
                        color: 'var(--vb-warning)',
                      }}
                    >
                      <Clock className="w-4 h-4 shrink-0" />
                      <span>
                        Sent to Finance. Please wait. You will be told when it is approved. (Waited{' '}
                        {formatWaitDuration(po.submittedAt ?? po.createdAt)})
                      </span>
                    </div>
                  )}
                  {isPoApproved && !po.sentToSupplierAt && (
                    <div
                      className="mt-1.5 p-2.5 rounded-xl border text-xs font-semibold flex items-center gap-2"
                      style={{
                        backgroundColor: 'var(--vb-success-soft)',
                        borderColor: 'rgba(20, 122, 80, 0.3)',
                        color: 'var(--vb-success)',
                      }}
                    >
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>
                        Approved! Next step: Print the order and tap &ldquo;Send to Supplier&rdquo;.
                      </span>
                    </div>
                  )}
                  {(docKey === 'rejected' || (docKey === 'draft' && Boolean(po.rejectionReason))) &&
                    po.rejectionReason && (
                      <div
                        className="mt-1.5 p-2.5 rounded-xl border text-xs font-semibold"
                        style={{
                          backgroundColor:
                            docKey === 'rejected'
                              ? 'var(--vb-danger-soft)'
                              : 'var(--vb-warning-soft)',
                          borderColor:
                            docKey === 'rejected' ? 'var(--vb-danger)' : 'var(--vb-warning)',
                          color: docKey === 'rejected' ? 'var(--vb-danger)' : 'var(--vb-warning)',
                        }}
                      >
                        {docKey === 'rejected' ? 'Not approved' : 'Sent back to fix'} by{' '}
                        {po.reviewedByName ?? 'Finance'}: {po.rejectionReason}. Tap{' '}
                        <strong>Edit &amp; Resubmit</strong> below to fix and send again.
                      </div>
                    )}
                </div>

                <div className="text-left md:text-right">
                  <p className="font-display text-2xl font-bold tabular-nums" style={{ color: 'var(--vb-gold)' }}>
                    {role === 'store' ? `${po.items.length} line(s)` : formatKes(po.totalKes)}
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

              <div
                className="pt-3 border-t flex flex-wrap items-center justify-between gap-2"
                style={{ borderColor: 'var(--vb-line)' }}
              >
                <span className="text-xs" style={{ color: 'var(--vb-text-soft)' }}>
                  {po.notes}
                </span>

                <div className="flex flex-wrap gap-2">
                  {/* Edit / Resubmit when Draft or Rejected */}
                  {(docKey === 'draft' || docKey === 'rejected') && canProcure && (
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
                      {docKey === 'draft' && (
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
                      )}
                    </>
                  )}

                  {/* Print PO — Locked until Finance / Backup Approved */}
                  <button
                    type="button"
                    disabled={!isPoApproved || poActionBusyId === po.id}
                    title={
                      isPoApproved
                        ? 'Print approved LPO'
                        : 'Locked until approved by Finance & Accounts (or CEO / Manager backup)'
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
                      borderColor: isPoApproved ? 'var(--vb-line-gold)' : 'var(--vb-line)',
                      backgroundColor: isPoApproved ? 'var(--vb-gold-soft)' : 'transparent',
                      color: isPoApproved ? 'var(--vb-gold-bright)' : 'var(--vb-text-soft)',
                    }}
                  >
                    {isPoApproved ? <FileText className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                    {isPoApproved ? 'Print LPO' : 'Print Locked'}
                  </button>

                  {/* Send to Supplier — Only after Approval */}
                  {canProcure && (
                    <button
                      type="button"
                      disabled={!isPoApproved}
                      title={isPoApproved ? 'Dispatch LPO to supplier' : 'Approve LPO before sending'}
                      onClick={() => {
                        setSendError(null);
                        setSendChannel('WhatsApp');
                        setSendPoTarget(po);
                      }}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold border inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                      style={{
                        borderColor: 'var(--vb-line)',
                        color: 'var(--vb-text)',
                      }}
                    >
                      <Send className="w-3.5 h-3.5" />
                      {po.sentToSupplierAt ? 'Resend to Supplier' : 'Send to Supplier'}
                    </button>
                  )}

                  {/* Upload Supplier Invoice — Only after Approval, independent of delivery */}
                  {canProcure && isPoApproved && (
                    <button
                      type="button"
                      onClick={() => {
                        setInvError(null);
                        setInvRef('');
                        setInvAmountKes(po.totalKes);
                        setInvDate(new Date().toISOString().slice(0, 10));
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
                      Upload Invoice
                    </button>
                  )}

                  {/* Finance & Backup (CEO/Manager) Approval Controls */}
                  {docKey === 'pending' && canApproveLpoFinanceBackup && (
                    <>
                      <button
                        type="button"
                        disabled={poActionBusyId === po.id}
                        onClick={async () => {
                          setPoActionBusyId(po.id);
                          try {
                            await decidePurchaseOrder(po.id, 'APPROVED');
                          } finally {
                            setPoActionBusyId(null);
                          }
                        }}
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        style={{
                          backgroundColor: 'var(--vb-success-soft)',
                          color: 'var(--vb-success)',
                          border: '1px solid rgba(70,196,134,0.35)',
                        }}
                      >
                        <Check className="w-3.5 h-3.5" />
                        {role === 'finance' ? 'Finance Approve' : 'Backup Approve'}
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
                        Reject
                      </button>
                    </>
                  )}

                  {(po.status === 'approved' || po.status === 'partially_received') &&
                    isPoApproved &&
                    (roleMeta.canReceiveSupplierStock ?? roleMeta.canEditStockAndOrders) && (
                      <button
                        type="button"
                        onClick={() => {
                          setGrnError(null);
                          const nextItem =
                            po.items.find((i) => (i.receivedKg ?? 0) < i.orderedKg) ?? po.items[0];
                          const remKg = nextItem
                            ? Math.max(1, Number((nextItem.orderedKg - (nextItem.receivedKg ?? 0)).toFixed(2)))
                            : 300;
                          setGrnPoItemId(nextItem?.id ?? '');
                          setReceivedWeightKg(remKg);
                          setGrnPo(po);
                        }}
                        className="px-3.5 py-1.5 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <PackagePlus className="w-3.5 h-3.5" />
                        {po.status === 'partially_received' ? 'Receive Balance (GRN)' : 'Receive Stock (GRN)'}
                      </button>
                    )}
                </div>
              </div>
            </div>
          );
        }))}
      </section>

      {/* Supplier Bills & Payment Approvals Queue */}
      {role !== 'store' && (
        <section id="proc-invoices-section" className="vb-card rounded-2xl p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-lg font-extrabold">
                Steps 5–6: Supplier Bills &amp; Payments
              </h3>
              <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                Upload supplier bills and send them to Finance (Backup: CEO / Manager) to approve and pay.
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
                const invMeta = DOC_STATUS_META[inv.status];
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
                        <StatusPill label={invMeta.label} tone={invMeta.tone} />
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
                      {inv.status === 'pending' && (
                        <p className="font-semibold flex items-center gap-1.5 mt-1" style={{ color: 'var(--vb-warning)' }}>
                          <Clock className="w-3.5 h-3.5 shrink-0" />
                          Sent to Finance. Please wait. You will be told when it is approved. (Waited{' '}
                          {formatWaitDuration(inv.submittedAt ?? inv.createdAt)})
                        </p>
                      )}
                      {(inv.status === 'rejected' || (inv.status === 'draft' && Boolean(inv.rejectionReason))) &&
                        inv.rejectionReason && (
                          <p className="font-semibold mt-1" style={{ color: 'var(--vb-danger)' }}>
                            {inv.status === 'rejected' ? 'Not approved' : 'Sent back to fix'}:{' '}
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

                      {(inv.status === 'draft' || inv.status === 'rejected') && canProcure && (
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

                      {inv.status === 'pending' && canApproveLpoFinanceBackup && (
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
                            {role === 'finance' ? 'Approve Payment' : 'Backup Approve'}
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
                            Reject
                          </button>
                        </>
                      )}

                      {inv.status === 'approved' && !inv.paidAt && canApproveLpoFinanceBackup && (
                        <button
                          type="button"
                          onClick={() => {
                            setPayInvError(null);
                            const defaultAcc = cashSummary?.accounts?.[0]?.id ?? '';
                            setPayInvAccId(defaultAcc);
                            setPayInvMethod(
                              cashSummary?.accounts?.[0]?.accountType === 'MPESA'
                                ? 'MPESA'
                                : cashSummary?.accounts?.[0]?.accountType === 'CASH'
                                  ? 'CASH'
                                  : 'BANK'
                            );
                            setPayInvRef('');
                            setPayInvNote('');
                            setPayInvTarget(inv);
                          }}
                          className="px-3 py-1.5 text-xs vb-btn-primary inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Wallet className="w-3.5 h-3.5" />
                          {role === 'finance' ? 'Pay from Account' : 'Backup Pay'}
                        </button>
                      )}
                      {inv.paidAt && (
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
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.region})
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
                {branches.map((b) => (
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
                <div className="sm:col-span-5">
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
                    {(rawProducts.length > 0 ? rawProducts : products).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-3">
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
                    className="w-full px-2.5 py-1.5 rounded-lg border text-xs tabular-nums"
                    style={{
                      backgroundColor: 'var(--vb-bg-elevated)',
                      borderColor: 'var(--vb-line)',
                      color: 'var(--vb-text)',
                    }}
                  />
                </div>
                <div className="sm:col-span-3">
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
          </div>

          <div
            className="p-3.5 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2"
            style={{
              backgroundColor: exceedsAvailableCash
                ? 'var(--vb-danger-soft)'
                : 'var(--vb-warning-soft)',
              borderColor: exceedsAvailableCash ? 'var(--vb-danger)' : 'var(--vb-line-gold)',
            }}
          >
            <div>
              {exceedsAvailableCash && cashSummary ? (
                <p className="font-semibold" style={{ color: 'var(--vb-danger)' }}>
                  Exceeds uncommitted account cash ({formatKes(cashSummary.availableForLpoKes)} available).
                </p>
              ) : (
                <p>
                  {cashSummary
                    ? `Within available account cash (${formatKes(cashSummary.availableForLpoKes)} headroom). `
                    : ''}
                  Routes to Finance &amp; Accounts for approval before printing.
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
              disabled={poBusy || exceedsAvailableCash}
              className="px-5 py-2 text-xs vb-btn-primary cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {poBusy ? 'Submitting...' : 'Submit to Finance & Accounts'}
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

          {grnPo && grnPo.items.length > 0 && (
            <div>
              <label className="block text-xs font-semibold mb-1">PO Line Item</label>
              <select
                value={grnPoItemId || grnPo.items[0]?.id || ''}
                onChange={(e) => {
                  const chosenId = e.target.value;
                  setGrnPoItemId(chosenId);
                  const chosen = grnPo.items.find((i) => i.id === chosenId);
                  if (chosen) {
                    setReceivedWeightKg(
                      Math.max(1, Number((chosen.orderedKg - (chosen.receivedKg ?? 0)).toFixed(2)))
                    );
                  }
                }}
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              >
                {grnPo.items.map((item, idx) => {
                  const prod = getProduct(item.productId);
                  const rec = item.receivedKg ?? 0;
                  const rem = Math.max(0, Number((item.orderedKg - rec).toFixed(2)));
                  return (
                    <option key={item.id ?? `${item.productId}-${idx}`} value={item.id ?? ''}>
                      {prod?.name ?? item.productId} — Ordered {formatKg(item.orderedKg)} · Received {formatKg(rec)} · Remaining {formatKg(rem)}
                    </option>
                  );
                })}
              </select>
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
                {coldRooms.map((cr) => (
                  <option key={cr.id} value={cr.id}>
                    {cr.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Actual Weighed Intake (kg)</label>
              <input
                type="number"
                min={1}
                step="0.5"
                value={receivedWeightKg}
                onChange={(e) => setReceivedWeightKg(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border text-sm tabular-nums"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              />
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

          {grnPo && grnPo.items.length > 0 && (
            <div>
              <label className="block text-xs font-semibold mb-1">PO Line Item</label>
              <select
                value={grnPoItemId || grnPo.items[0]?.id || ''}
                onChange={(e) => {
                  const chosenId = e.target.value;
                  setGrnPoItemId(chosenId);
                  const chosen = grnPo.items.find((i) => i.id === chosenId);
                  if (chosen) {
                    setReceivedWeightKg(
                      Math.max(1, Number((chosen.orderedKg - (chosen.receivedKg ?? 0)).toFixed(2)))
                    );
                  }
                }}
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              >
                {grnPo.items.map((item, idx) => {
                  const prod = getProduct(item.productId);
                  const rec = item.receivedKg ?? 0;
                  const rem = Math.max(0, Number((item.orderedKg - rec).toFixed(2)));
                  return (
                    <option key={item.id ?? `${item.productId}-${idx}`} value={item.id ?? ''}>
                      {prod?.name ?? item.productId} — Ordered {formatKg(item.orderedKg)} · Received {formatKg(rec)} · Remaining {formatKg(rem)}
                    </option>
                  );
                })}
              </select>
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

      {/* Settle Supplier Payable Modal */}
      <ModalShell
        open={Boolean(payTarget)}
        onClose={() => setPayTarget(null)}
        title={`Settle Supplier Payable · ${payTarget?.name ?? ''}`}
        subtitle={`Outstanding balance: ${formatKes(payTarget?.payableBalanceKes ?? 0)} · Posts directly to Financial Ledger.`}
      >
        <form onSubmit={handlePaySupplierSubmit} className="space-y-4">
          {payError && (
            <div
              className="p-3 rounded-xl border text-xs"
              style={{
                backgroundColor: 'var(--vb-danger-soft)',
                borderColor: 'var(--vb-danger)',
                color: 'var(--vb-danger)',
              }}
            >
              {payError}
            </div>
          )}

          {grnPo && grnPo.items.length > 0 && (
            <div>
              <label className="block text-xs font-semibold mb-1">PO Line Item</label>
              <select
                value={grnPoItemId || grnPo.items[0]?.id || ''}
                onChange={(e) => {
                  const chosenId = e.target.value;
                  setGrnPoItemId(chosenId);
                  const chosen = grnPo.items.find((i) => i.id === chosenId);
                  if (chosen) {
                    setReceivedWeightKg(
                      Math.max(1, Number((chosen.orderedKg - (chosen.receivedKg ?? 0)).toFixed(2)))
                    );
                  }
                }}
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              >
                {grnPo.items.map((item, idx) => {
                  const prod = getProduct(item.productId);
                  const rec = item.receivedKg ?? 0;
                  const rem = Math.max(0, Number((item.orderedKg - rec).toFixed(2)));
                  return (
                    <option key={item.id ?? `${item.productId}-${idx}`} value={item.id ?? ''}>
                      {prod?.name ?? item.productId} — Ordered {formatKg(item.orderedKg)} · Received {formatKg(rec)} · Remaining {formatKg(rem)}
                    </option>
                  );
                })}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Amount Paid (KSh)</label>
              <input
                type="number"
                min={1}
                max={payTarget?.payableBalanceKes ?? undefined}
                step={100}
                required
                value={payAmountKes}
                onChange={(e) => setPayAmountKes(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border text-sm tabular-nums"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Remittance Method</label>
              <select
                value={payMethod}
                onChange={(e) => setPayMethod(e.target.value as 'bank' | 'mpesa' | 'cash')}
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              >
                <option value="bank">Bank EFT / RTGS</option>
                <option value="mpesa">M-Pesa Paybill / B2B</option>
                <option value="cash">Cash Voucher</option>
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold mb-1">Bank / M-Pesa Reference</label>
              <input
                type="text"
                required
                value={payReference}
                onChange={(e) => setPayReference(e.target.value.toUpperCase())}
                placeholder="e.g. EFT-KCB-90421 or TKL88X12"
                className="w-full px-3 py-2 rounded-xl border text-sm font-mono"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold mb-1">Payment Note (optional)</label>
              <input
                type="text"
                value={payNote}
                onChange={(e) => setPayNote(e.target.value)}
                placeholder="e.g. Weekly abattoir settlement against GRN-2026-0195"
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
              onClick={() => setPayTarget(null)}
              className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={payBusy}
              className="px-5 py-2 text-xs vb-btn-primary cursor-pointer disabled:opacity-50"
            >
              {payBusy ? 'Posting...' : 'Post Supplier Payment'}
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
              const res = await sendPoToSupplier(sendPoTarget.id, sendChannel);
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

      {/* Pay Approved Supplier Invoice from CashAccount Modal */}
      <ModalShell
        open={Boolean(payInvTarget)}
        onClose={() => setPayInvTarget(null)}
        title={`Pay Approved Invoice — ${payInvTarget?.voucherNumber ?? ''}`}
        subtitle="Deducts from the selected Cash / Bank / M-Pesa account, reduces supplier payable, and posts to Company Cash Flow."
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!payInvTarget || payInvBusy) return;
            setPayInvError(null);
            const accId = payInvAccId || cashSummary?.accounts?.[0]?.id || '';
            if (!accId || payInvRef.trim().length < 2) {
              setPayInvError('Select an active cash account and enter payment reference code.');
              return;
            }
            setPayInvBusy(true);
            try {
              const res = await paySupplierInvoice({
                invoiceId: payInvTarget.id,
                cashAccountId: accId,
                paymentMethod: payInvMethod,
                paymentReference: payInvRef.trim(),
                note: payInvNote.trim() || undefined,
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
            <span>Payable Amount: <strong style={{ color: 'var(--vb-gold)' }}>{formatKes(payInvTarget?.amountKes ?? 0)}</strong></span>
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">Disburse From Cash Account</label>
            <select
              value={payInvAccId || cashSummary?.accounts?.[0]?.id || ''}
              onChange={(e) => {
                const chosenId = e.target.value;
                setPayInvAccId(chosenId);
                const acc = cashSummary?.accounts?.find((a) => a.id === chosenId);
                if (acc?.accountType === 'MPESA') setPayInvMethod('MPESA');
                else if (acc?.accountType === 'CASH') setPayInvMethod('CASH');
                else setPayInvMethod('BANK');
              }}
              className="w-full vb-input text-sm"
            >
              {(cashSummary?.accounts ?? []).map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.name} ({formatKes(acc.balanceKes)} available)
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Method</label>
              <select
                value={payInvMethod}
                onChange={(e) => setPayInvMethod(e.target.value as 'BANK' | 'MPESA' | 'CASH')}
                className="w-full vb-input text-sm"
              >
                <option value="BANK">Bank EFT / RTGS</option>
                <option value="MPESA">M-Pesa Paybill / Till</option>
                <option value="CASH">Cash Safe</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Transaction Reference</label>
              <input
                type="text"
                required
                value={payInvRef}
                onChange={(e) => setPayInvRef(e.target.value)}
                placeholder="e.g. KCB-EFT-9104"
                className="w-full vb-input text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">Disbursement Note (Optional)</label>
            <input
              type="text"
              value={payInvNote}
              onChange={(e) => setPayInvNote(e.target.value)}
              placeholder="e.g. Full settlement per verified supplier statement"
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
              {payInvBusy ? 'Paying...' : 'Confirm Payment & Deduct Account'}
            </button>
          </div>
        </form>
      </ModalShell>
    </div>
  );
}

