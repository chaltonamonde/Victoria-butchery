import {
  AlertTriangle,
  ArrowRight,
  Ban,
  Building2,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Edit3,
  FileText,
  Fuel,
  History,
  MapPin,
  Package,
  PackageCheck,
  PackagePlus,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Store,
  Wallet,
  Wrench,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { victoriaApi } from '../../api/victoriaApi';
import { useVictoriaStore } from '../../store/storeContext';
import type {
  SupplyEquipment,
  SupplyGrn,
  SupplyItem,
  SupplyLpo,
  SupplyOverviewResponse,
  SupplyPaymentVoucher,
  SupplyRequisition,
  SupplySpendReport,
  SupplyVendor,
} from '../../types/domain';
import { formatKesAmountInWords } from '../../utils/amountInWords';
import { formatKes, formatNairobiTime, getNairobiDateKey } from '../../utils/formatters';
import { ModalShell, StatusPill } from '../ui/MotionPrimitives';

type SuppliesTab = 'items' | 'vendors' | 'buying' | 'issuing' | 'fuel_repairs' | 'reports';

const COMMON_UNITS = ['pcs', 'ream', 'pack', 'box', 'roll', 'bottle', 'kg', 'litre', 'set', 'service'];
const COMMON_DEPARTMENTS = [
  'Administration & Accounts',
  'Procurement & Stores',
  'Logistics & Fleet',
  'Butchery Counter',
  'Production & Processing',
  'Cold Chain & Hygiene',
  'Sales & Marketing',
];

const REQ_LABELS: Record<string, string> = {
  DRAFT: 'Draft (Store)',
  PENDING_PROCUREMENT: 'Waiting Procurement Review',
  SENT_BACK_TO_STORE: 'Sent Back to Store',
  APPROVED_FOR_LPO: 'Approved — Ready for LPO',
  LPO_CREATED: 'LPO Created',
  FULFILLED: 'Fulfilled',
  REJECTED: 'Rejected',
};

const LPO_LABELS: Record<string, string> = {
  DRAFT: 'Draft',
  PENDING_FINANCE_APPROVAL: 'Waiting Finance',
  PENDING_MANAGER_APPROVAL: 'Waiting Manager',
  PENDING_DIRECTOR_APPROVAL: 'Waiting Director',
  PENDING_FINANCE_RELEASE: 'Waiting Finance Release',
  READY_TO_SEND_SUPPLIER: 'Ready to Send to Supplier',
  SENT_TO_SUPPLIER: 'Awaiting Delivery / Service',
  PARTIALLY_RECEIVED: 'Partially Received',
  GOODS_RECEIVED: 'Goods Received at Store',
  SERVICE_CONFIRMED: 'Service / Fuel Done',
  CLOSED_PAID: 'Paid & Closed',
  SENT_BACK_TO_PROCUREMENT: 'Sent Back to Procurement',
  REJECTED: 'Rejected',
};

const GRN_LABELS: Record<string, string> = {
  RECORDED: 'Recorded (Stock Added) — Send to Procurement',
  SENT_TO_PROCUREMENT: 'Waiting Procurement 3-Way Check',
  RETURNED_TO_STORE: 'Returned to Store — Fix & Resend',
  PROCUREMENT_APPROVED: 'Approved — Ready for Finance Voucher',
};

const VOUCHER_LABELS: Record<string, string> = {
  PENDING_ADMIN_APPROVAL: 'Waiting Admin Approval',
  ADMIN_APPROVED: 'Approved & Locked — Print & Pay',
  REJECTED: 'Rejected by Admin',
  PAID: 'Paid & Posted Once to P&L',
};

function stockStatePill(state: SupplyItem['stockState']) {
  if (state === 'OUT_OF_STOCK') return <StatusPill label="Out of stock" tone="danger" pulse />;
  if (state === 'LOW_STOCK') return <StatusPill label="Low stock" tone="warning" pulse />;
  return <StatusPill label="In stock" tone="success" />;
}

export function SuppliesServicesModule() {
  const { role, openDocument, pushToast, refreshLiveData, guidedFocus, clearGuidedFocus } =
    useVictoriaStore();

  const isStore = role === 'store';
  const isProcurement = role === 'procurement';
  const isFinance = role === 'finance';
  const isManager = role === 'ops';
  const isDirector = role === 'admin';
  const canManageItems = isStore || isProcurement;
  const canManageVendors = isStore || isProcurement || isManager || isDirector;

  const [tab, setTab] = useState<SuppliesTab>('items');
  const [overview, setOverview] = useState<SupplyOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  // Items filter & modals
  const [itemSearch, setItemSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [stockFilter, setStockFilter] = useState<'ALL' | 'LOW_STOCK' | 'OUT_OF_STOCK'>('ALL');
  const [showInactiveItems, setShowInactiveItems] = useState(false);
  const [historyItem, setHistoryItem] = useState<SupplyItem | null>(null);

  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<SupplyItem | null>(null);
  const [itemName, setItemName] = useState('');
  const [itemCategoryId, setItemCategoryId] = useState('');
  const [itemUnit, setItemUnit] = useState('pcs');
  const [itemReorder, setItemReorder] = useState<number>(2);
  const [itemOpeningQty, setItemOpeningQty] = useState<number>(0);
  const [itemDefaultCost, setItemDefaultCost] = useState<number>(0);
  const [itemDepartment, setItemDepartment] = useState(COMMON_DEPARTMENTS[0]);
  const [itemNotes, setItemNotes] = useState('');
  const [similarMatches, setSimilarMatches] = useState<SupplyItem[]>([]);
  const [allowSimilarConfirm, setAllowSimilarConfirm] = useState(false);

  const [catModalOpen, setCatModalOpen] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatPrefix, setNewCatPrefix] = useState('');
  const [newCatDesc, setNewCatDesc] = useState('');

  const [adjustItem, setAdjustItem] = useState<SupplyItem | null>(null);
  const [adjustDelta, setAdjustDelta] = useState<number>(0);
  const [adjustReason, setAdjustReason] = useState('');
  const [adjustDept, setAdjustDept] = useState(COMMON_DEPARTMENTS[0]);

  // Vendors
  const [vendorSearch, setVendorSearch] = useState('');
  const [showInactiveVendors, setShowInactiveVendors] = useState(false);
  const [vendorModalOpen, setVendorModalOpen] = useState(false);
  const [editingVendor, setEditingVendor] = useState<SupplyVendor | null>(null);
  const [vendorName, setVendorName] = useState('');
  const [vendorBranch, setVendorBranch] = useState('Gilgil / Nakuru');
  const [vendorLocation, setVendorLocation] = useState('');
  const [vendorPhone, setVendorPhone] = useState('');
  const [vendorSuppliesWhat, setVendorSuppliesWhat] = useState('');
  const [vendorNotes, setVendorNotes] = useState('');
  const [vendorOnCreatedCallback, setVendorOnCreatedCallback] = useState<((v: SupplyVendor) => void) | null>(null);

  // Buying flow modals & comments
  const [commentById, setCommentById] = useState<Record<string, string>>({});
  const [reqModalOpen, setReqModalOpen] = useState(false);
  const [reqTitle, setReqTitle] = useState('');
  const [reqDepartment, setReqDepartment] = useState(COMMON_DEPARTMENTS[0]);
  const [reqNotes, setReqNotes] = useState('');
  const [reqVendorId, setReqVendorId] = useState('');
  const [reqLines, setReqLines] = useState<
    Array<{ supplyItemId: string; description: string; unit: string; requestedQty: number; estimatedUnitCostKes: number }>
  >([{ supplyItemId: '', description: '', unit: 'pcs', requestedQty: 1, estimatedUnitCostKes: 0 }]);

  const [lpoReq, setLpoReq] = useState<SupplyRequisition | null>(null);
  const [lpoVendorId, setLpoVendorId] = useState('');
  const [lpoExpectedDate, setLpoExpectedDate] = useState(() => getNairobiDateKey());
  const [lpoLocation, setLpoLocation] = useState('');
  const [lpoLines, setLpoLines] = useState<
    Array<{ supplyItemId?: string; description: string; unit: string; orderedQty: number; unitCostKes: number }>
  >([]);

  const [sendLpoTarget, setSendLpoTarget] = useState<SupplyLpo | null>(null);
  const [sendChannel, setSendChannel] = useState<'WhatsApp' | 'Email' | 'Printed Hand-off'>('Printed Hand-off');

  const [grnLpoTarget, setGrnLpoTarget] = useState<SupplyLpo | null>(null);
  const [grnReceivedDate, setGrnReceivedDate] = useState(() => getNairobiDateKey());
  const [grnDeliveryNote, setGrnDeliveryNote] = useState('');
  const [grnCondition, setGrnCondition] = useState('Good Condition');
  const [grnConditionNotes, setGrnConditionNotes] = useState('');
  const [grnLinesInput, setGrnLinesInput] = useState<
    Array<{ poItemId: string; description: string; unit: string; orderedQty: number; remainingQty: number; receivedQty: number; acceptedQty: number; rejectedQty: number }>
  >([]);

  const [procCheckGrn, setProcCheckGrn] = useState<SupplyGrn | null>(null);
  const [procInvoiceRef, setProcInvoiceRef] = useState('');
  const [procInvoiceDate, setProcInvoiceDate] = useState(() => getNairobiDateKey());
  const [procDecisionComment, setProcDecisionComment] = useState('');

  const [editGrnTarget, setEditGrnTarget] = useState<SupplyGrn | null>(null);
  const [editGrnDeliveryNote, setEditGrnDeliveryNote] = useState('');
  const [editGrnCondition, setEditGrnCondition] = useState('Good Condition');
  const [editGrnConditionNotes, setEditGrnConditionNotes] = useState('');

  // Service confirmation & review modals
  const [confirmSvcLpo, setConfirmSvcLpo] = useState<SupplyLpo | null>(null);
  const [confirmReceiptRef, setConfirmReceiptRef] = useState('');
  const [confirmFinalCost, setConfirmFinalCost] = useState<number>(0);
  const [confirmNote, setConfirmNote] = useState('');

  const [procSvcLpo, setProcSvcLpo] = useState<SupplyLpo | null>(null);
  const [procSvcInvoiceRef, setProcSvcInvoiceRef] = useState('');
  const [procSvcFinalAmt, setProcSvcFinalAmt] = useState<number>(0);
  const [procSvcComment, setProcSvcComment] = useState('');

  // Payment Voucher modals
  const [voucherModalCtx, setVoucherModalCtx] = useState<{ lpo: SupplyLpo; grn?: SupplyGrn } | null>(null);
  const [pvInvoiceRef, setPvInvoiceRef] = useState('');
  const [pvInvoiceDate, setPvInvoiceDate] = useState(() => getNairobiDateKey());
  const [pvAmountKes, setPvAmountKes] = useState<number>(0);
  const [pvMethod, setPvMethod] = useState<'MPESA' | 'BANK' | 'CASH'>('BANK');
  const [pvMode, setPvMode] = useState<'ACCOUNT' | 'EXTERNAL'>('ACCOUNT');
  const [pvAccountId, setPvAccountId] = useState('');
  const [pvNotes, setPvNotes] = useState('');

  const [payVoucherTarget, setPayVoucherTarget] = useState<SupplyPaymentVoucher | null>(null);
  const [payAmountKes, setPayAmountKes] = useState<number>(0);
  const [payDate, setPayDate] = useState(() => getNairobiDateKey());
  const [payMethod, setPayMethod] = useState<'MPESA' | 'BANK' | 'CASH'>('BANK');
  const [payMode, setPayMode] = useState<'ACCOUNT' | 'EXTERNAL'>('ACCOUNT');
  const [payAccountId, setPayAccountId] = useState('');
  const [payRef, setPayRef] = useState('');
  const [payNotes, setPayNotes] = useState('');

  // Issuing state
  const [issueItemId, setIssueItemId] = useState('');
  const [issueQty, setIssueQty] = useState<number>(1);
  const [issueRecipient, setIssueRecipient] = useState('');
  const [issueDept, setIssueDept] = useState(COMMON_DEPARTMENTS[0]);
  const [issueDate, setIssueDate] = useState(() => getNairobiDateKey());
  const [issueNotes, setIssueNotes] = useState('');

  // Fuel & Equipment Repair modals
  const [equipModalOpen, setEquipModalOpen] = useState(false);
  const [eqName, setEqName] = useState('');
  const [eqCategory, setEqCategory] = useState('Electronics');
  const [eqSerial, setEqSerial] = useState('');
  const [eqLocation, setEqLocation] = useState('Nakuru HQ');
  const [eqDept, setEqDept] = useState(COMMON_DEPARTMENTS[0]);
  const [eqNotes, setEqNotes] = useState('');
  const [historyEquip, setHistoryEquip] = useState<SupplyEquipment | null>(null);

  const [fuelModalOpen, setFuelModalOpen] = useState(false);
  const [fuelVendorId, setFuelVendorId] = useState('');
  const [fuelEquipId, setFuelEquipId] = useState('');
  const [fuelLocation, setFuelLocation] = useState('');
  const [fuelVehicle, setFuelVehicle] = useState('');
  const [fuelLitres, setFuelLitres] = useState<number>(10);
  const [fuelPrice, setFuelPrice] = useState<number>(180);
  const [fuelReceiptNo, setFuelReceiptNo] = useState('');
  const [fuelledBy, setFuelledBy] = useState('');
  const [fuelDate, setFuelDate] = useState(() => getNairobiDateKey());
  const [fuelDept, setFuelDept] = useState('Logistics & Fleet');
  const [fuelNotes, setFuelNotes] = useState('');

  const [repairModalOpen, setRepairModalOpen] = useState(false);
  const [repEquipId, setRepEquipId] = useState('');
  const [repVendorId, setRepVendorId] = useState('');
  const [repFault, setRepFault] = useState('');
  const [repLocation, setRepLocation] = useState('');
  const [repCostKes, setRepCostKes] = useState<number>(0);
  const [repReceiptNo, setRepReceiptNo] = useState('');
  const [repDate, setRepDate] = useState(() => getNairobiDateKey());
  const [repDept, setRepDept] = useState(COMMON_DEPARTMENTS[0]);

  // Reports state
  const [repPeriod, setRepPeriod] = useState<'month' | 'year'>('month');
  const [repMonth, setRepMonth] = useState(() => getNairobiDateKey().slice(0, 7));
  const [repYear, setRepYear] = useState(() => getNairobiDateKey().slice(0, 4));
  const [repDeptFilter, setRepDeptFilter] = useState('');
  const [repCatFilter, setRepCatFilter] = useState('');
  const [repVendorFilter, setRepVendorFilter] = useState('');
  const [spendReport, setSpendReport] = useState<SupplySpendReport | null>(null);
  const [reportLoading, setReportLoading] = useState(false);

  const reloadOverview = useCallback(async () => {
    try {
      const data = await victoriaApi.fetchSuppliesOverview();
      setOverview(data);
      setLoadError(null);
      if (!itemCategoryId && data.categories.length > 0) {
        setItemCategoryId(data.categories[0].id);
      }
      if (!issueItemId) {
        const firstActive = data.items.find((it) => it.active && it.currentQty > 0);
        if (firstActive) setIssueItemId(firstActive.id);
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load Company Supplies data.');
    } finally {
      setLoading(false);
    }
  }, [issueItemId, itemCategoryId]);

  const loadSpendReport = useCallback(async () => {
    setReportLoading(true);
    try {
      const rep = await victoriaApi.fetchSupplySpendReport({
        period: repPeriod,
        ...(repPeriod === 'month' ? { month: repMonth } : { year: repYear }),
        ...(repDeptFilter ? { department: repDeptFilter } : {}),
        ...(repCatFilter ? { categoryId: repCatFilter } : {}),
        ...(repVendorFilter ? { vendorId: repVendorFilter } : {}),
      });
      setSpendReport(rep);
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Could not load spend report',
        description: err instanceof Error ? err.message : 'Please try again.',
      });
    } finally {
      setReportLoading(false);
    }
  }, [pushToast, repCatFilter, repDeptFilter, repMonth, repPeriod, repVendorFilter, repYear]);

  useEffect(() => {
    let active = true;
    void victoriaApi
      .fetchSuppliesOverview()
      .then((data) => {
        if (!active) return;
        setOverview(data);
        setLoadError(null);
        setItemCategoryId((prev) => prev || data.categories[0]?.id || '');
        setIssueItemId((prev) => prev || data.items.find((it) => it.active && it.currentQty > 0)?.id || '');
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(err instanceof Error ? err.message : 'Unable to load Company Supplies data.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const onExternalUpdate = () => {
      void reloadOverview();
    };
    window.addEventListener('vb:supplies-updated', onExternalUpdate);
    return () => window.removeEventListener('vb:supplies-updated', onExternalUpdate);
  }, [reloadOverview]);

  useEffect(() => {
    if (tab !== 'reports') return;
    let active = true;
    void victoriaApi
      .fetchSupplySpendReport({
        period: repPeriod,
        ...(repPeriod === 'month' ? { month: repMonth } : { year: repYear }),
        ...(repDeptFilter ? { department: repDeptFilter } : {}),
        ...(repCatFilter ? { categoryId: repCatFilter } : {}),
        ...(repVendorFilter ? { vendorId: repVendorFilter } : {}),
      })
      .then((rep) => {
        if (active) setSpendReport(rep);
      })
      .catch(() => {
        // Handled cleanly on manual filter click
      });
    return () => {
      active = false;
    };
  }, [repCatFilter, repDeptFilter, repMonth, repPeriod, repVendorFilter, repYear, tab]);

  useEffect(() => {
    if (!guidedFocus) return;
    const focusRefId = guidedFocus.referenceId;
    const focusSection = guidedFocus.section;
    const timer = window.setTimeout(() => {
      if (
        focusSection === 'items' ||
        focusSection === 'vendors' ||
        focusSection === 'buying' ||
        focusSection === 'issuing' ||
        focusSection === 'fuel_repairs' ||
        focusSection === 'reports'
      ) {
        setTab(focusSection);
      }
      if (focusRefId) {
        window.setTimeout(() => {
          const el =
            document.getElementById(`supply-grn-card-${focusRefId}`) ??
            document.getElementById(`supply-lpo-card-${focusRefId}`) ??
            document.getElementById(`supply-voucher-card-${focusRefId}`);
          el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 60);
      }
      clearGuidedFocus();
    }, 20);
    return () => window.clearTimeout(timer);
  }, [clearGuidedFocus, guidedFocus]);

  // Check similar items live while typing name in Item modal
  useEffect(() => {
    if (!itemModalOpen) return;
    const trimmed = itemName.trim();
    if (trimmed.length < 2) {
      const clearTimer = window.setTimeout(() => setSimilarMatches([]), 0);
      return () => window.clearTimeout(clearTimer);
    }
    const timer = window.setTimeout(() => {
      void victoriaApi
        .checkSimilarSupplyItems(trimmed, editingItem?.id)
        .then((res) => setSimilarMatches(res.matches))
        .catch(() => setSimilarMatches([]));
    }, 240);
    return () => window.clearTimeout(timer);
  }, [editingItem?.id, itemModalOpen, itemName]);

  const categories = useMemo(() => overview?.categories ?? [], [overview]);
  const items = useMemo(() => overview?.items ?? [], [overview]);
  const lowStockAlerts = useMemo(() => overview?.lowStockAlerts ?? [], [overview]);
  const vendors = useMemo(() => overview?.vendors ?? [], [overview]);
  const movements = useMemo(() => overview?.movements ?? [], [overview]);
  const equipment = useMemo(() => overview?.equipment ?? [], [overview]);
  const requisitions = useMemo(() => overview?.requisitions ?? [], [overview]);
  const lpos = useMemo(() => overview?.lpos ?? [], [overview]);
  const grns = useMemo(() => overview?.grns ?? [], [overview]);
  const fuelLogs = useMemo(() => overview?.fuelLogs ?? [], [overview]);
  const repairJobs = useMemo(() => overview?.repairJobs ?? [], [overview]);
  const vouchers = useMemo(() => overview?.vouchers ?? [], [overview]);
  const cashAccounts = useMemo(() => overview?.cashAccounts ?? [], [overview]);

  const activeVendors = useMemo(() => vendors.filter((v) => v.active), [vendors]);
  const activeItems = useMemo(() => items.filter((it) => it.active), [items]);

  const filteredItems = useMemo(() => {
    const q = itemSearch.trim().toLowerCase();
    return items.filter((it) => {
      if (!showInactiveItems && !it.active) return false;
      if (categoryFilter !== 'ALL' && it.categoryId !== categoryFilter) return false;
      if (stockFilter !== 'ALL' && it.stockState !== stockFilter) return false;
      if (q) {
        const hay = `${it.code} ${it.name} ${it.category.name} ${it.unit} ${it.departmentDefault ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [categoryFilter, itemSearch, items, showInactiveItems, stockFilter]);

  const filteredVendors = useMemo(() => {
    const q = vendorSearch.trim().toLowerCase();
    return vendors.filter((v) => {
      if (!showInactiveVendors && !v.active) return false;
      if (q) {
        const hay = `${v.code} ${v.name} ${v.branch} ${v.exactLocation} ${v.phone} ${v.suppliesWhat}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [showInactiveVendors, vendorSearch, vendors]);

  // Role pending queues for banner
  const roleQueueCount = useMemo(() => {
    let count = 0;
    if (isStore) {
      count += lowStockAlerts.length;
      count += requisitions.filter((r) => r.workflowStatus === 'SENT_BACK_TO_STORE').length;
      count += lpos.filter((l) => l.workflowStatus === 'SENT_TO_SUPPLIER' || l.workflowStatus === 'PARTIALLY_RECEIVED').length;
      count += grns.filter((g) => g.grnStatus === 'RECORDED' || g.grnStatus === 'RETURNED_TO_STORE').length;
    }
    if (isProcurement) {
      count += requisitions.filter((r) => r.workflowStatus === 'PENDING_PROCUREMENT' || r.workflowStatus === 'APPROVED_FOR_LPO').length;
      count += lpos.filter((l) => l.workflowStatus === 'READY_TO_SEND_SUPPLIER' || l.workflowStatus === 'SENT_BACK_TO_PROCUREMENT').length;
      count += grns.filter((g) => g.grnStatus === 'SENT_TO_PROCUREMENT').length;
      count += lpos.filter((l) => l.requestType !== 'ITEM_PURCHASE' && l.workflowStatus === 'SERVICE_CONFIRMED' && !vouchers.some((v) => v.poId === l.id && v.status !== 'REJECTED')).length;
    }
    if (isFinance) {
      count += lpos.filter((l) => l.workflowStatus === 'PENDING_FINANCE_APPROVAL' || l.workflowStatus === 'PENDING_FINANCE_RELEASE').length;
      count += grns.filter((g) => g.grnStatus === 'PROCUREMENT_APPROVED' && !vouchers.some((v) => v.grnId === g.id && v.status !== 'REJECTED')).length;
      count += lpos.filter((l) => l.requestType !== 'ITEM_PURCHASE' && l.workflowStatus === 'SERVICE_CONFIRMED' && !vouchers.some((v) => v.poId === l.id && v.status !== 'REJECTED')).length;
      count += vouchers.filter((v) => v.status === 'ADMIN_APPROVED').length;
    }
    if (isManager) {
      count += lpos.filter((l) => l.workflowStatus === 'PENDING_MANAGER_APPROVAL').length;
    }
    if (isDirector) {
      count += lpos.filter((l) => l.workflowStatus === 'PENDING_DIRECTOR_APPROVAL').length;
      count += vouchers.filter((v) => v.status === 'PENDING_ADMIN_APPROVAL').length;
    }
    return count;
  }, [grns, isDirector, isFinance, isManager, isProcurement, isStore, lowStockAlerts.length, lpos, requisitions, vouchers]);

  const runAction = async (key: string, fn: () => Promise<void>, syncMainStore = false) => {
    setBusyKey(key);
    try {
      await fn();
      await reloadOverview();
      if (syncMainStore) {
        await refreshLiveData();
      }
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Action could not finish',
        description: err instanceof Error ? err.message : 'Please check your input and try again.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  // Helper openers
  const openAddItemModal = () => {
    setEditingItem(null);
    setItemName('');
    setItemCategoryId(categories.find((c) => c.active)?.id ?? '');
    setItemUnit('ream');
    setItemReorder(2);
    setItemOpeningQty(0);
    setItemDefaultCost(0);
    setItemDepartment(COMMON_DEPARTMENTS[0]);
    setItemNotes('');
    setSimilarMatches([]);
    setAllowSimilarConfirm(false);
    setItemModalOpen(true);
  };

  const openEditItemModal = (it: SupplyItem) => {
    setEditingItem(it);
    setItemName(it.name);
    setItemCategoryId(it.categoryId);
    setItemUnit(it.unit);
    setItemReorder(it.reorderLevel);
    setItemOpeningQty(it.currentQty);
    setItemDefaultCost(it.defaultUnitCostKes);
    setItemDepartment(it.departmentDefault || COMMON_DEPARTMENTS[0]);
    setItemNotes(it.notes || '');
    setSimilarMatches([]);
    setAllowSimilarConfirm(false);
    setItemModalOpen(true);
  };

  const openAddVendorModal = (onCreated?: (v: SupplyVendor) => void) => {
    setEditingVendor(null);
    setVendorName('');
    setVendorBranch('Gilgil');
    setVendorLocation('');
    setVendorPhone('');
    setVendorSuppliesWhat('');
    setVendorNotes('');
    setVendorOnCreatedCallback(() => onCreated ?? null);
    setVendorModalOpen(true);
  };

  const openEditVendorModal = (v: SupplyVendor) => {
    setEditingVendor(v);
    setVendorName(v.name);
    setVendorBranch(v.branch);
    setVendorLocation(v.exactLocation);
    setVendorPhone(v.phone);
    setVendorSuppliesWhat(v.suppliesWhat);
    setVendorNotes(v.notes || '');
    setVendorOnCreatedCallback(null);
    setVendorModalOpen(true);
  };

  const openRequisitionForItem = (it?: SupplyItem) => {
    setReqTitle(it ? `Restock ${it.name} (${it.code})` : 'Office & Company Supplies Requisition');
    setReqDepartment(it?.departmentDefault || COMMON_DEPARTMENTS[0]);
    setReqVendorId('');
    setReqNotes(it ? `Current stock is ${it.currentQty} ${it.unit} (reorder level ${it.reorderLevel}).` : '');
    setReqLines([
      it
        ? {
          supplyItemId: it.id,
          description: `${it.code} · ${it.name}`,
          unit: it.unit,
          requestedQty: Math.max(1, Math.ceil(Math.max(it.reorderLevel * 2, 5))),
          estimatedUnitCostKes: it.defaultUnitCostKes || 0,
        }
        : { supplyItemId: '', description: '', unit: 'pcs', requestedQty: 1, estimatedUnitCostKes: 0 },
    ]);
    setTab('buying');
    setReqModalOpen(true);
  };

  const openCreateLpoModal = (reqRow: SupplyRequisition) => {
    setLpoReq(reqRow);
    setLpoVendorId(reqRow.vendorId || activeVendors[0]?.id || '');
    const matchedVendor = activeVendors.find((v) => v.id === (reqRow.vendorId || activeVendors[0]?.id));
    setLpoExpectedDate(getNairobiDateKey());
    setLpoLocation(matchedVendor?.exactLocation || 'Nakuru HQ / Gilgil');
    setLpoLines(
      reqRow.items.map((ln) => ({
        ...(ln.supplyItemId ? { supplyItemId: ln.supplyItemId } : {}),
        description: ln.description,
        unit: ln.unit,
        orderedQty: Number(ln.requestedQty),
        unitCostKes: Number(ln.estimatedUnitCostKes) || 0,
      }))
    );
  };

  const openReceiveGrnModal = (lpo: SupplyLpo) => {
    setGrnLpoTarget(lpo);
    setGrnReceivedDate(getNairobiDateKey());
    setGrnDeliveryNote('');
    setGrnCondition('Good Condition');
    setGrnConditionNotes('');
    setGrnLinesInput(
      lpo.items.map((ln) => {
        const remaining = Math.max(0, Number(ln.orderedQty) - Number(ln.receivedQty));
        return {
          poItemId: ln.id,
          description: ln.description,
          unit: ln.unit,
          orderedQty: Number(ln.orderedQty),
          remainingQty: remaining,
          receivedQty: remaining,
          acceptedQty: remaining,
          rejectedQty: 0,
        };
      })
    );
  };

  const openCreateVoucherModal = (lpo: SupplyLpo, grn?: SupplyGrn) => {
    const allocatedOnTarget = vouchers
      .filter((v) => (grn ? v.grnId === grn.id : v.poId === lpo.id) && v.status !== 'REJECTED')
      .reduce((s, v) => s + Number(v.amountKes), 0);
    const totalEligible = grn ? Number(grn.acceptedValueKes) : Number(lpo.finalCostKes ?? lpo.totalKes);
    const remaining = Math.max(0, Number((totalEligible - allocatedOnTarget).toFixed(2)));
    setVoucherModalCtx({ lpo, grn });
    setPvInvoiceRef(grn?.supplierInvoiceRef || lpo.serviceReceiptRef || '');
    setPvInvoiceDate(grn?.supplierInvoiceDate || getNairobiDateKey());
    setPvAmountKes(remaining);
    setPvMethod(lpo.requestType === 'FUEL' ? 'MPESA' : 'BANK');
    setPvMode('ACCOUNT');
    setPvAccountId(cashAccounts[0]?.id ?? '');
    setPvNotes('');
  };

  const openPayVoucherModal = (v: SupplyPaymentVoucher) => {
    setPayVoucherTarget(v);
    setPayAmountKes(Number(v.amountKes));
    setPayDate(getNairobiDateKey());
    setPayMethod((v.paymentMethod as 'MPESA' | 'BANK' | 'CASH') || 'BANK');
    setPayMode((v.paymentMode as 'ACCOUNT' | 'EXTERNAL') || 'ACCOUNT');
    setPayAccountId(v.sourceAccountId || cashAccounts[0]?.id || '');
    setPayRef('');
    setPayNotes('');
  };

  // Invoice preview builder from LPO or Voucher
  const previewInvoiceForLpo = (lpo: SupplyLpo, voucher?: SupplyPaymentVoucher) => {
    const linkedGrn = grns.find((g) => g.poId === lpo.id);
    const linkedFuel = fuelLogs.find((f) => f.lpoId === lpo.id);
    const linkedRepair = repairJobs.find((r) => r.lpoId === lpo.id);
    openDocument({
      kind: 'supply_invoice',
      lpo,
      voucher,
      grn: linkedGrn,
      fuelLog: linkedFuel,
      repairJob: linkedRepair,
    });
  };

  const selectedIssueItem = useMemo(
    () => activeItems.find((it) => it.id === issueItemId) ?? null,
    [activeItems, issueItemId]
  );

  if (loading && !overview) {
    return (
      <div className="vb-card rounded-3xl p-8 text-center text-sm" style={{ color: 'var(--vb-text-muted)' }}>
        Loading Company Supplies &amp; Services...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* HERO & KPI HEADER */}
      <section className="vb-soft-glass-hero rounded-3xl p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider px-3 py-1 rounded-full border" style={{ borderColor: 'var(--vb-line-gold)', color: 'var(--vb-gold)' }}>
              <Building2 className="w-3.5 h-3.5" />
              Separate Non-Meat Company Operations
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">
              Company Supplies &amp; Services
            </h1>
            <p className="text-xs sm:text-sm max-w-2xl" style={{ color: 'var(--vb-text-muted)' }}>
              Track office stationery, cables, equipment, bookshops/electronic shops, strict buying &amp; GRNs, staff issuing, fuel, machine repairs, receipts, and Finance P&amp;L — completely separate from meat stock.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canManageItems && (
              <button
                type="button"
                onClick={openAddItemModal}
                className="px-4 py-2.5 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" /> Add Item
              </button>
            )}
            {canManageVendors && (
              <button
                type="button"
                onClick={() => openAddVendorModal()}
                className="px-3.5 py-2.5 text-xs vb-btn-secondary inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Store className="w-4 h-4" /> Add Place / Supplier
              </button>
            )}
            <button
              type="button"
              onClick={() => void reloadOverview()}
              className="p-2.5 rounded-xl border cursor-pointer hover:opacity-80"
              style={{ borderColor: 'var(--vb-line-strong)', backgroundColor: 'var(--vb-bg-elevated)' }}
              title="Refresh Company Supplies"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>
        </div>

        {loadError && (
          <div className="p-3 rounded-xl border text-xs flex items-center justify-between gap-2" style={{ borderColor: 'var(--vb-task-red-border)', backgroundColor: 'var(--vb-danger-soft)', color: 'var(--vb-danger)' }}>
            <span>{loadError}</span>
            <button type="button" onClick={() => void reloadOverview()} className="underline font-semibold cursor-pointer">
              Retry
            </button>
          </div>
        )}

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <button
            type="button"
            onClick={() => {
              setTab('items');
              setStockFilter('ALL');
            }}
            className="vb-card-solid rounded-2xl p-4 text-left cursor-pointer hover:opacity-95"
          >
            <span className="text-[11px] font-semibold uppercase" style={{ color: 'var(--vb-text-soft)' }}>
              Active Non-Meat Items
            </span>
            <p className="font-display text-2xl font-bold mt-1">{activeItems.length}</p>
            <span className="text-[11px]" style={{ color: 'var(--vb-text-muted)' }}>
              {categories.length} categories tracked
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setTab('items');
              setStockFilter('LOW_STOCK');
            }}
            className="vb-card-solid rounded-2xl p-4 text-left cursor-pointer hover:opacity-95"
          >
            <span className="text-[11px] font-semibold uppercase" style={{ color: 'var(--vb-text-soft)' }}>
              Low / Out of Stock
            </span>
            <p
              className="font-display text-2xl font-bold mt-1"
              style={{ color: lowStockAlerts.length > 0 ? 'var(--vb-danger)' : 'var(--vb-success)' }}
            >
              {lowStockAlerts.length}
            </p>
            <span className="text-[11px]" style={{ color: 'var(--vb-text-muted)' }}>
              {items.filter((it) => it.active && it.stockState === 'OUT_OF_STOCK').length} completely out of stock
            </span>
          </button>

          <button
            type="button"
            onClick={() => setTab('vendors')}
            className="vb-card-solid rounded-2xl p-4 text-left cursor-pointer hover:opacity-95"
          >
            <span className="text-[11px] font-semibold uppercase" style={{ color: 'var(--vb-text-soft)' }}>
              Suppliers &amp; Places
            </span>
            <p className="font-display text-2xl font-bold mt-1">{activeVendors.length}</p>
            <span className="text-[11px]" style={{ color: 'var(--vb-text-muted)' }}>
              Bookshops, electronics, fuel &amp; repairs
            </span>
          </button>

          <button
            type="button"
            onClick={() => setTab('buying')}
            className="vb-card-solid rounded-2xl p-4 text-left cursor-pointer hover:opacity-95"
          >
            <span className="text-[11px] font-semibold uppercase" style={{ color: 'var(--vb-text-soft)' }}>
              Your Pending Actions
            </span>
            <p
              className="font-display text-2xl font-bold mt-1"
              style={{ color: roleQueueCount > 0 ? 'var(--vb-gold-bright)' : 'var(--vb-success)' }}
            >
              {roleQueueCount}
            </p>
            <span className="text-[11px]" style={{ color: 'var(--vb-text-muted)' }}>
              {fuelLogs.length} fuel logs · {repairJobs.length} repair jobs
            </span>
          </button>
        </div>

        {/* SUB-NAVIGATION TABS */}
        <div className="flex flex-wrap gap-2 pt-1">
          {[
            { id: 'items' as const, label: '1. Items & Stock', icon: Package },
            { id: 'vendors' as const, label: '2. Places & Suppliers', icon: Store },
            { id: 'buying' as const, label: '3. Buying & Vouchers', icon: ClipboardCheck },
            { id: 'issuing' as const, label: '4. Issue to Staff', icon: PackageCheck },
            { id: 'fuel_repairs' as const, label: '5. Fuel & Equipment Repairs', icon: Wrench },
            { id: 'reports' as const, label: '6. Spend Reports & P&L', icon: FileText },
          ].map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 border cursor-pointer transition-all ${active ? 'vb-btn-primary border-transparent' : 'vb-btn-secondary'
                  }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* TAB 1: ITEMS & STOCK */}
      {tab === 'items' && (
        <section className="space-y-5">
          {lowStockAlerts.length > 0 && (
            <div className="vb-task-red rounded-2xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-bold text-sm" style={{ color: 'var(--vb-danger)' }}>
                  <AlertTriangle className="w-4 h-4" />
                  Reorder Alerts ({lowStockAlerts.length} items at or below reorder level)
                </div>
                {isStore && (
                  <button
                    type="button"
                    onClick={() => openRequisitionForItem(lowStockAlerts[0])}
                    className="px-3 py-1.5 text-xs vb-btn-primary cursor-pointer"
                  >
                    Raise Store Requisition
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {lowStockAlerts.map((it) => (
                  <div
                    key={it.id}
                    className="rounded-xl p-3 border flex items-center justify-between gap-2 text-xs"
                    style={{ backgroundColor: 'var(--vb-panel-solid)', borderColor: 'var(--vb-line)' }}
                  >
                    <div className="min-w-0">
                      <p className="font-bold truncate">
                        <span className="font-mono" style={{ color: 'var(--vb-accent-strong)' }}>
                          {it.code}
                        </span>{' '}
                        · {it.name}
                      </p>
                      <p style={{ color: 'var(--vb-text-muted)' }}>
                        Left: <strong>{it.currentQty}</strong> {it.unit} (Min: {it.reorderLevel})
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {stockStatePill(it.stockState)}
                      {isStore && (
                        <button
                          type="button"
                          onClick={() => openRequisitionForItem(it)}
                          className="px-2.5 py-1 text-[11px] vb-btn-secondary cursor-pointer"
                        >
                          Order
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Search & Filters */}
          <div className="vb-card rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 flex-1">
              <div className="relative flex-1 min-w-[220px] max-w-md">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--vb-text-soft)' }} />
                <input
                  type="text"
                  value={itemSearch}
                  onChange={(e) => setItemSearch(e.target.value)}
                  placeholder="Search item code (e.g. STA-001) or name..."
                  className="vb-input pl-9"
                />
              </div>
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="vb-input w-auto min-w-[160px]"
              >
                <option value="ALL">All Categories</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.codePrefix})
                  </option>
                ))}
              </select>
              <select
                value={stockFilter}
                onChange={(e) => setStockFilter(e.target.value as 'ALL' | 'LOW_STOCK' | 'OUT_OF_STOCK')}
                className="vb-input w-auto min-w-[150px]"
              >
                <option value="ALL">All Stock States</option>
                <option value="LOW_STOCK">Low Stock Only</option>
                <option value="OUT_OF_STOCK">Out of Stock Only</option>
              </select>
              <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={showInactiveItems}
                  onChange={(e) => setShowInactiveItems(e.target.checked)}
                />
                Show deactivated
              </label>
            </div>
            {canManageItems && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCatModalOpen(true)}
                  className="px-3 py-2 text-xs vb-btn-secondary inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> New Category
                </button>
                <button
                  type="button"
                  onClick={openAddItemModal}
                  className="px-3.5 py-2 text-xs vb-btn-primary inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Item
                </button>
              </div>
            )}
          </div>

          {/* Item Table */}
          <div className="vb-card rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b text-left uppercase text-[10px]" style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text-soft)' }}>
                    <th className="py-3 px-4">Code</th>
                    <th className="py-3 px-4">Item &amp; Category</th>
                    <th className="py-3 px-4 text-right">On Hand</th>
                    <th className="py-3 px-4 text-right">Reorder At</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredItems.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center" style={{ color: 'var(--vb-text-muted)' }}>
                        No supply items match your search. Click <strong>Add Item</strong> to register stationery, electronics, cables, equipment or cleaning supplies.
                      </td>
                    </tr>
                  ) : (
                    filteredItems.map((it) => (
                      <tr key={it.id} className="border-b" style={{ borderColor: 'var(--vb-line)' }}>
                        <td className="py-3 px-4 font-mono font-bold" style={{ color: 'var(--vb-gold-bright)' }}>
                          {it.code}
                        </td>
                        <td className="py-3 px-4">
                          <p className="font-semibold text-sm">{it.name}</p>
                          <p className="text-[11px]" style={{ color: 'var(--vb-text-muted)' }}>
                            {it.category.name} · Unit: {it.unit}
                            {it.departmentDefault ? ` · ${it.departmentDefault}` : ''}
                            {!it.active ? ' · [Deactivated]' : ''}
                          </p>
                        </td>
                        <td className="py-3 px-4 text-right font-bold tabular-nums text-sm">
                          {it.currentQty} <span className="text-[11px] font-normal">{it.unit}</span>
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums" style={{ color: 'var(--vb-text-muted)' }}>
                          {it.reorderLevel} {it.unit}
                        </td>
                        <td className="py-3 px-4">
                          {!it.active ? <StatusPill label="Deactivated" tone="neutral" /> : stockStatePill(it.stockState)}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setHistoryItem(it)}
                              className="px-2.5 py-1.5 text-[11px] vb-btn-secondary inline-flex items-center gap-1 cursor-pointer"
                            >
                              <History className="w-3 h-3" /> History
                            </button>
                            {isStore && it.active && it.currentQty > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setIssueItemId(it.id);
                                  setIssueQty(1);
                                  setTab('issuing');
                                }}
                                className="px-2.5 py-1.5 text-[11px] vb-btn-primary cursor-pointer"
                              >
                                Issue
                              </button>
                            )}
                            {isStore && it.active && (
                              <button
                                type="button"
                                onClick={() => openRequisitionForItem(it)}
                                className="px-2.5 py-1.5 text-[11px] vb-btn-secondary cursor-pointer"
                              >
                                Request
                              </button>
                            )}
                            {canManageItems && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openEditItemModal(it)}
                                  className="px-2.5 py-1.5 text-[11px] vb-btn-secondary inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Edit3 className="w-3 h-3" /> Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setAdjustItem(it);
                                    setAdjustDelta(0);
                                    setAdjustReason('');
                                    setAdjustDept(it.departmentDefault || COMMON_DEPARTMENTS[0]);
                                  }}
                                  className="px-2.5 py-1.5 text-[11px] vb-btn-secondary cursor-pointer"
                                >
                                  Adjust
                                </button>
                                <button
                                  type="button"
                                  disabled={busyKey === `toggle-item-${it.id}`}
                                  onClick={() =>
                                    void runAction(`toggle-item-${it.id}`, async () => {
                                      await victoriaApi.updateSupplyItem(it.id, { active: !it.active });
                                      pushToast({
                                        tone: 'info',
                                        title: it.active ? `${it.code} deactivated` : `${it.code} reactivated`,
                                        description: 'Items cannot be deleted; full history stays preserved.',
                                      });
                                    })
                                  }
                                  className="px-2.5 py-1.5 text-[11px] vb-btn-secondary cursor-pointer"
                                >
                                  {it.active ? 'Deactivate' : 'Reactivate'}
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      {/* TAB 2: SUPPLIERS & PLACES */}
      {tab === 'vendors' && (
        <section className="space-y-4">
          <div className="vb-card rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 flex-1">
              <div className="relative flex-1 min-w-[220px] max-w-md">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--vb-text-soft)' }} />
                <input
                  type="text"
                  value={vendorSearch}
                  onChange={(e) => setVendorSearch(e.target.value)}
                  placeholder="Search bookshops, electronics, fuel stations, exact locations..."
                  className="vb-input pl-9"
                />
              </div>
              <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={showInactiveVendors}
                  onChange={(e) => setShowInactiveVendors(e.target.checked)}
                />
                Show deactivated
              </label>
            </div>
            {canManageVendors && (
              <button
                type="button"
                onClick={() => openAddVendorModal()}
                className="px-4 py-2 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" /> Add Place / Supplier
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredVendors.length === 0 ? (
              <div className="vb-card rounded-2xl p-8 text-center text-xs md:col-span-2 lg:col-span-3" style={{ color: 'var(--vb-text-muted)' }}>
                No non-meat suppliers or shops registered yet. Add bookshops, electronics stores, fuel stations, and repair garages here.
              </div>
            ) : (
              filteredVendors.map((v) => (
                <div key={v.id} className="vb-card rounded-2xl p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="text-[10px] font-mono font-bold" style={{ color: 'var(--vb-gold)' }}>
                        {v.code} · {v.branch}
                      </span>
                      <h3 className="font-bold text-sm mt-0.5">{v.name}</h3>
                    </div>
                    <StatusPill label={v.active ? 'Active' : 'Inactive'} tone={v.active ? 'success' : 'neutral'} />
                  </div>
                  <div className="text-xs space-y-1" style={{ color: 'var(--vb-text-muted)' }}>
                    <p className="flex items-start gap-1.5">
                      <MapPin className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{v.exactLocation}</span>
                    </p>
                    <p><strong>Phone:</strong> {v.phone}</p>
                    <p><strong>Supplies / Does:</strong> {v.suppliesWhat}</p>
                    <p>
                      <strong>Unpaid Balance:</strong>{' '}
                      <span className="font-bold" style={{ color: Number(v.payableBalanceKes) > 0 ? 'var(--vb-warning)' : 'var(--vb-text)' }}>
                        {formatKes(Number(v.payableBalanceKes))}
                      </span>
                    </p>
                  </div>
                  {canManageVendors && (
                    <div className="flex items-center gap-2 pt-2 border-t" style={{ borderColor: 'var(--vb-line)' }}>
                      <button
                        type="button"
                        onClick={() => openEditVendorModal(v)}
                        className="px-3 py-1.5 text-xs vb-btn-secondary inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Edit3 className="w-3 h-3" /> Edit
                      </button>
                      <button
                        type="button"
                        disabled={busyKey === `toggle-vnd-${v.id}`}
                        onClick={() =>
                          void runAction(`toggle-vnd-${v.id}`, async () => {
                            await victoriaApi.updateSupplyVendor(v.id, { active: !v.active });
                          })
                        }
                        className="px-3 py-1.5 text-xs vb-btn-secondary cursor-pointer"
                      >
                        {v.active ? 'Deactivate' : 'Reactivate'}
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </section>
      )}

      {/* TAB 3: STRICT BUYING FLOW & PAYMENT VOUCHERS */}
      {tab === 'buying' && (
        <section className="space-y-6">
          <div className="vb-card-gold rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div>
              <p className="font-bold text-sm">Strict Step-by-Step Company Buying Chain (No Skipping)</p>
              <p style={{ color: 'var(--vb-text-muted)' }}>
                Store Requisition <ArrowRight className="inline w-3 h-3" /> Procurement Approves &amp; LPO{' '}
                <ArrowRight className="inline w-3 h-3" /> Finance <ArrowRight className="inline w-3 h-3" /> Manager{' '}
                <ArrowRight className="inline w-3 h-3" /> Director <ArrowRight className="inline w-3 h-3" /> Finance Release{' '}
                <ArrowRight className="inline w-3 h-3" /> Send to Vendor <ArrowRight className="inline w-3 h-3" /> Store GRN / Service Done{' '}
                <ArrowRight className="inline w-3 h-3" /> Procurement Verify <ArrowRight className="inline w-3 h-3" /> Finance Voucher{' '}
                <ArrowRight className="inline w-3 h-3" /> Admin Approve <ArrowRight className="inline w-3 h-3" /> Print, Stamp &amp; Pay (Receipt &amp; Invoice).
              </p>
            </div>
            {isStore && (
              <button
                type="button"
                onClick={() => openRequisitionForItem()}
                className="px-3.5 py-2 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <Plus className="w-3.5 h-3.5" /> Raise Store Requisition
              </button>
            )}
          </div>

          {/* 3A. Store Requisitions */}
          <div className="vb-card rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-base">1. Supply Requisitions ({requisitions.length})</h2>
              {isStore && (
                <button
                  type="button"
                  onClick={() => openRequisitionForItem()}
                  className="px-3 py-1.5 text-xs vb-btn-secondary inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> New Requisition
                </button>
              )}
            </div>
            {requisitions.length === 0 ? (
              <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                No supply requisitions yet.
              </p>
            ) : (
              <div className="space-y-3">
                {requisitions.map((r) => (
                  <div
                    key={r.id}
                    className="rounded-2xl p-4 border space-y-2 text-xs"
                    style={{ borderColor: 'var(--vb-line)', backgroundColor: 'var(--vb-panel-solid)' }}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="font-bold text-sm">
                          <span className="font-mono" style={{ color: 'var(--vb-gold-bright)' }}>{r.reqNumber}</span> · {r.title}
                        </p>
                        <p style={{ color: 'var(--vb-text-muted)' }}>
                          Type: {r.requestType.replace(/_/g, ' ')} · Dept: {r.department} · By {r.requestedByName} ({formatNairobiTime(r.requestedAt)})
                        </p>
                        {r.vendor && <p style={{ color: 'var(--vb-text-muted)' }}>Vendor: <strong>{r.vendor.name}</strong> ({r.vendor.exactLocation})</p>}
                      </div>
                      <StatusPill
                        label={REQ_LABELS[r.workflowStatus] ?? r.workflowStatus}
                        tone={
                          r.workflowStatus === 'APPROVED_FOR_LPO' || r.workflowStatus === 'FULFILLED'
                            ? 'success'
                            : r.workflowStatus === 'REJECTED'
                              ? 'danger'
                              : 'warning'
                        }
                      />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {r.items.map((it) => (
                        <span
                          key={it.id}
                          className="px-2.5 py-1 rounded-lg border text-[11px]"
                          style={{ borderColor: 'var(--vb-line)' }}
                        >
                          {it.description}: <strong>{Number(it.requestedQty)} {it.unit}</strong> @ {formatKes(Number(it.estimatedUnitCostKes))}
                        </span>
                      ))}
                    </div>
                    {r.rejectionReason && (
                      <p className="text-[11px] font-semibold" style={{ color: 'var(--vb-danger)' }}>
                        Note / Reason: {r.rejectionReason}
                      </p>
                    )}

                    {/* Role Actions */}
                    <div className="flex flex-wrap items-center gap-2 pt-2">
                      {isProcurement && r.workflowStatus === 'PENDING_PROCUREMENT' && (
                        <>
                          <input
                            type="text"
                            value={commentById[`req-${r.id}`] ?? ''}
                            onChange={(e) => setCommentById((p) => ({ ...p, [`req-${r.id}`]: e.target.value }))}
                            placeholder="Optional approval note or mandatory return/reject reason..."
                            className="vb-input max-w-xs"
                          />
                          <button
                            type="button"
                            disabled={busyKey === `req-app-${r.id}`}
                            onClick={() =>
                              void runAction(`req-app-${r.id}`, async () => {
                                await victoriaApi.decideSupplyRequisition(r.id, {
                                  decision: 'APPROVED',
                                  comment: commentById[`req-${r.id}`],
                                });
                              })
                            }
                            className="px-3 py-1.5 text-xs vb-btn-primary inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" /> Approve Requisition
                          </button>
                          <button
                            type="button"
                            disabled={busyKey === `req-sb-${r.id}`}
                            onClick={() =>
                              void runAction(`req-sb-${r.id}`, async () => {
                                await victoriaApi.decideSupplyRequisition(r.id, {
                                  decision: 'SENT_BACK',
                                  reason: commentById[`req-${r.id}`]?.trim() || 'Clarify quantities / details',
                                });
                              })
                            }
                            className="px-3 py-1.5 text-xs vb-btn-secondary cursor-pointer"
                          >
                            Send Back to Store
                          </button>
                        </>
                      )}
                      {isProcurement && r.workflowStatus === 'APPROVED_FOR_LPO' && (
                        <button
                          type="button"
                          onClick={() => openCreateLpoModal(r)}
                          className="px-3.5 py-1.5 text-xs vb-btn-primary inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" /> Create Supply LPO
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 3B. Supply LPOs */}
          <div className="vb-card rounded-2xl p-5 space-y-3">
            <h2 className="font-bold text-base">2. Supply, Fuel &amp; Repair LPOs ({lpos.length})</h2>
            {lpos.length === 0 ? (
              <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                No Supply LPOs created yet. Approve a requisition above to make an LPO.
              </p>
            ) : (
              <div className="space-y-3">
                {lpos.map((l) => {
                  const needsMyApproval =
                    (isFinance && l.workflowStatus === 'PENDING_FINANCE_APPROVAL') ||
                    (isManager && l.workflowStatus === 'PENDING_MANAGER_APPROVAL') ||
                    (isDirector && l.workflowStatus === 'PENDING_DIRECTOR_APPROVAL');
                  const isServiceType = l.requestType !== 'ITEM_PURCHASE';
                  const hasNonRejectedVoucher = vouchers.some((v) => v.poId === l.id && v.status !== 'REJECTED');
                  const canConfirmService =
                    isServiceType &&
                    (l.workflowStatus === 'SENT_TO_SUPPLIER' || l.workflowStatus === 'READY_TO_SEND_SUPPLIER') &&
                    (isStore || isDirector || isProcurement);

                  return (
                    <div
                      key={l.id}
                      id={`supply-lpo-card-${l.id}`}
                      className="rounded-2xl p-4 border space-y-2.5 text-xs"
                      style={{ borderColor: 'var(--vb-line)', backgroundColor: 'var(--vb-panel-solid)' }}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="font-bold text-sm">
                            <span className="font-mono" style={{ color: 'var(--vb-gold-bright)' }}>{l.poNumber}</span> ·{' '}
                            {l.vendor.name} ({l.vendor.exactLocation})
                          </p>
                          <p style={{ color: 'var(--vb-text-muted)' }}>
                            {l.requestType.replace(/_/g, ' ')} · Dept: {l.department} · Expected: {l.expectedDate.slice(0, 10)} · Total:{' '}
                            <strong className="tabular-nums">{formatKes(Number(l.totalKes))}</strong>
                            {l.serviceReceiptRef ? ` · Invoice/Receipt Ref: ${l.serviceReceiptRef}` : ''}
                          </p>
                        </div>
                        <StatusPill
                          label={LPO_LABELS[l.workflowStatus] ?? l.workflowStatus}
                          tone={
                            l.workflowStatus === 'CLOSED_PAID' || l.workflowStatus === 'GOODS_RECEIVED' || l.workflowStatus === 'SERVICE_CONFIRMED'
                              ? 'success'
                              : l.workflowStatus === 'REJECTED' || l.workflowStatus === 'SENT_BACK_TO_PROCUREMENT'
                                ? 'danger'
                                : 'warning'
                          }
                        />
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {l.items.map((ln) => (
                          <span key={ln.id} className="px-2.5 py-1 rounded-lg border text-[11px]" style={{ borderColor: 'var(--vb-line)' }}>
                            {ln.description}: <strong>{Number(ln.orderedQty)} {ln.unit}</strong> (Rec: {Number(ln.receivedQty)}) @{' '}
                            {formatKes(Number(ln.unitCostKes))} = <strong>{formatKes(Number(ln.lineTotalKes))}</strong>
                          </span>
                        ))}
                      </div>

                      {l.rejectionReason && (
                        <p className="text-[11px] font-semibold" style={{ color: 'var(--vb-danger)' }}>
                          Reason: {l.rejectionReason}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t" style={{ borderColor: 'var(--vb-line)' }}>
                        {needsMyApproval && (
                          <>
                            <input
                              type="text"
                              value={commentById[`lpo-${l.id}`] ?? ''}
                              onChange={(e) => setCommentById((p) => ({ ...p, [`lpo-${l.id}`]: e.target.value }))}
                              placeholder="Approval note or mandatory Send-Back / Reject reason..."
                              className="vb-input max-w-xs"
                            />
                            <button
                              type="button"
                              disabled={busyKey === `lpo-app-${l.id}`}
                              onClick={() =>
                                void runAction(`lpo-app-${l.id}`, async () => {
                                  await victoriaApi.decideSupplyLpo(l.id, {
                                    decision: 'APPROVED',
                                    comment: commentById[`lpo-${l.id}`],
                                  });
                                })
                              }
                              className="px-3 py-1.5 text-xs vb-btn-primary inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" /> Approve Stage
                            </button>
                            <button
                              type="button"
                              disabled={busyKey === `lpo-sb-${l.id}`}
                              onClick={() =>
                                void runAction(`lpo-sb-${l.id}`, async () => {
                                  await victoriaApi.decideSupplyLpo(l.id, {
                                    decision: 'SENT_BACK',
                                    rejectionReason: commentById[`lpo-${l.id}`]?.trim() || 'Review amounts and resubmit',
                                  });
                                })
                              }
                              className="px-3 py-1.5 text-xs vb-btn-secondary cursor-pointer"
                            >
                              Send Back
                            </button>
                            <button
                              type="button"
                              disabled={busyKey === `lpo-rej-${l.id}`}
                              onClick={() =>
                                void runAction(`lpo-rej-${l.id}`, async () => {
                                  await victoriaApi.decideSupplyLpo(l.id, {
                                    decision: 'REJECTED',
                                    rejectionReason: commentById[`lpo-${l.id}`]?.trim() || 'Rejected by approver',
                                  });
                                })
                              }
                              className="px-3 py-1.5 text-xs vb-btn-secondary cursor-pointer"
                            >
                              <Ban className="w-3.5 h-3.5 inline mr-1" /> Reject
                            </button>
                          </>
                        )}

                        {isFinance && l.workflowStatus === 'PENDING_FINANCE_RELEASE' && (
                          <button
                            type="button"
                            disabled={busyKey === `lpo-rel-${l.id}`}
                            onClick={() =>
                              void runAction(`lpo-rel-${l.id}`, async () => {
                                await victoriaApi.releaseSupplyLpo(l.id);
                              })
                            }
                            className="px-3.5 py-1.5 text-xs vb-btn-primary cursor-pointer"
                          >
                            Finance Release LPO to Procurement
                          </button>
                        )}

                        {isProcurement && l.workflowStatus === 'READY_TO_SEND_SUPPLIER' && (
                          <button
                            type="button"
                            onClick={() => {
                              setSendLpoTarget(l);
                              setSendChannel('Printed Hand-off');
                            }}
                            className="px-3.5 py-1.5 text-xs vb-btn-primary inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Send className="w-3.5 h-3.5" /> Send LPO to Supplier
                          </button>
                        )}

                        {isStore && !isServiceType && (l.workflowStatus === 'SENT_TO_SUPPLIER' || l.workflowStatus === 'PARTIALLY_RECEIVED') && (
                          <button
                            type="button"
                            onClick={() => openReceiveGrnModal(l)}
                            className="px-3.5 py-1.5 text-xs vb-btn-primary inline-flex items-center gap-1 cursor-pointer"
                          >
                            <PackagePlus className="w-3.5 h-3.5" /> Receive Goods &amp; Print GRN
                          </button>
                        )}

                        {canConfirmService && l.workflowStatus === 'SENT_TO_SUPPLIER' && (
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmSvcLpo(l);
                              setConfirmReceiptRef(l.serviceReceiptRef || '');
                              setConfirmFinalCost(Number(l.totalKes));
                              setConfirmNote('');
                            }}
                            className="px-3.5 py-1.5 text-xs vb-btn-primary inline-flex items-center gap-1 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" /> Confirm Fuel / Service Done
                          </button>
                        )}

                        {isProcurement && isServiceType && l.workflowStatus === 'SERVICE_CONFIRMED' && !hasNonRejectedVoucher && (
                          <button
                            type="button"
                            onClick={() => {
                              setProcSvcLpo(l);
                              setProcSvcInvoiceRef(l.serviceReceiptRef || '');
                              setProcSvcFinalAmt(Number(l.finalCostKes ?? l.totalKes));
                              setProcSvcComment('');
                            }}
                            className="px-3.5 py-1.5 text-xs vb-btn-primary cursor-pointer"
                          >
                            Verify Service Invoice for Finance
                          </button>
                        )}

                        {isFinance && isServiceType && l.workflowStatus === 'SERVICE_CONFIRMED' && !hasNonRejectedVoucher && (
                          <button
                            type="button"
                            onClick={() => openCreateVoucherModal(l)}
                            className="px-3.5 py-1.5 text-xs vb-btn-primary cursor-pointer"
                          >
                            Create Payment Voucher
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => previewInvoiceForLpo(l)}
                          className="px-3 py-1.5 text-xs vb-btn-secondary inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Printer className="w-3.5 h-3.5" /> Print Invoice Preview
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 3C. Supply GRNs */}
          <div className="vb-card rounded-2xl p-5 space-y-3">
            <h2 className="font-bold text-base">3. Supply Goods Received Notes — GRN ({grns.length})</h2>
            {grns.length === 0 ? (
              <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                No supply GRNs recorded yet. When Store receives delivered items, stock increases once only here.
              </p>
            ) : (
              <div className="space-y-3">
                {grns.map((g) => {
                  const hasActiveVoucher = vouchers.some((v) => v.grnId === g.id && v.status !== 'REJECTED');
                  const matchedLpo = lpos.find((p) => p.id === g.poId);
                  return (
                    <div
                      key={g.id}
                      id={`supply-grn-card-${g.id}`}
                      className="rounded-2xl p-4 border space-y-2 text-xs"
                      style={{ borderColor: 'var(--vb-line)', backgroundColor: 'var(--vb-panel-solid)' }}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="font-bold text-sm">
                            <span className="font-mono" style={{ color: 'var(--vb-gold-bright)' }}>{g.grnNumber}</span> ·{' '}
                            {g.vendor.name} (LPO {g.po?.poNumber ?? matchedLpo?.poNumber ?? g.poId})
                          </p>
                          <p style={{ color: 'var(--vb-text-muted)' }}>
                            Delivery Note: <strong className="font-mono">{g.deliveryNoteNumber}</strong> · Date: {g.receivedDate} · Accepted:{' '}
                            <strong>{Number(g.acceptedQty)}</strong> (Rejected: {Number(g.rejectedQty)}) · Value:{' '}
                            <strong className="tabular-nums">{formatKes(Number(g.acceptedValueKes))}</strong>
                          </p>
                          {g.supplierInvoiceRef && (
                            <p style={{ color: 'var(--vb-success)' }}>
                              Verified Invoice Ref: <span className="font-mono">{g.supplierInvoiceRef}</span> ({g.supplierInvoiceDate})
                            </p>
                          )}
                          {g.procurementReturnReason && (
                            <p className="font-semibold" style={{ color: 'var(--vb-danger)' }}>
                              Returned Reason: {g.procurementReturnReason}
                            </p>
                          )}
                        </div>
                        <StatusPill
                          label={GRN_LABELS[g.grnStatus] ?? g.grnStatus}
                          tone={
                            g.grnStatus === 'PROCUREMENT_APPROVED'
                              ? 'success'
                              : g.grnStatus === 'RETURNED_TO_STORE'
                                ? 'danger'
                                : 'warning'
                          }
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t" style={{ borderColor: 'var(--vb-line)' }}>
                        <button
                          type="button"
                          onClick={() =>
                            openDocument({
                              kind: 'supply_grn',
                              grn: g,
                              po: matchedLpo,
                              isCopy: (g.printCount ?? 0) > 0,
                            })
                          }
                          className="px-3 py-1.5 text-xs vb-btn-secondary inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Printer className="w-3.5 h-3.5" /> Print GRN {g.printCount > 0 ? `(Printed ${g.printCount}x)` : ''}
                        </button>

                        {isStore && (g.grnStatus === 'RECORDED' || g.grnStatus === 'RETURNED_TO_STORE') && (
                          <>
                            {g.grnStatus === 'RETURNED_TO_STORE' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditGrnTarget(g);
                                  setEditGrnDeliveryNote(g.deliveryNoteNumber);
                                  setEditGrnCondition(g.condition);
                                  setEditGrnConditionNotes(g.conditionNotes || '');
                                }}
                                className="px-3 py-1.5 text-xs vb-btn-secondary cursor-pointer"
                              >
                                Fix GRN Details
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={busyKey === `grn-send-${g.id}`}
                              onClick={() =>
                                void runAction(`grn-send-${g.id}`, async () => {
                                  await victoriaApi.sendSupplyGrnToProcurement(g.id);
                                })
                              }
                              className="px-3.5 py-1.5 text-xs vb-btn-primary inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Send className="w-3.5 h-3.5" /> Send GRN to Procurement
                            </button>
                          </>
                        )}

                        {isProcurement && g.grnStatus === 'SENT_TO_PROCUREMENT' && (
                          <button
                            type="button"
                            onClick={() => {
                              setProcCheckGrn(g);
                              setProcInvoiceRef(g.supplierInvoiceRef || '');
                              setProcInvoiceDate(g.supplierInvoiceDate || getNairobiDateKey());
                              setProcDecisionComment('');
                            }}
                            className="px-3.5 py-1.5 text-xs vb-btn-primary cursor-pointer"
                          >
                            Review GRN &amp; Invoice (3-Way Check)
                          </button>
                        )}

                        {isFinance && g.grnStatus === 'PROCUREMENT_APPROVED' && !hasActiveVoucher && matchedLpo && (
                          <button
                            type="button"
                            onClick={() => openCreateVoucherModal(matchedLpo, g)}
                            className="px-3.5 py-1.5 text-xs vb-btn-primary cursor-pointer"
                          >
                            Create Payment Voucher
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 3D. Payment Vouchers & Receipts */}
          <div className="vb-card rounded-2xl p-5 space-y-3">
            <h2 className="font-bold text-base">4. Payment Vouchers, Invoices &amp; Receipts ({vouchers.length})</h2>
            {vouchers.length === 0 ? (
              <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                No supply payment vouchers created yet.
              </p>
            ) : (
              <div className="space-y-3">
                {vouchers.map((v) => {
                  const matchedLpo = lpos.find((p) => p.id === v.poId);
                  return (
                    <div
                      key={v.id}
                      id={`supply-voucher-card-${v.id}`}
                      className="rounded-2xl p-4 border space-y-2 text-xs"
                      style={{ borderColor: 'var(--vb-line)', backgroundColor: 'var(--vb-panel-solid)' }}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="font-bold text-sm">
                            <span className="font-mono" style={{ color: 'var(--vb-gold-bright)' }}>{v.voucherNumber}</span> ·{' '}
                            {v.vendor.name} — <strong className="tabular-nums">{formatKes(Number(v.amountKes))}</strong>
                          </p>
                          <p style={{ color: 'var(--vb-text-muted)' }}>
                            Type: {v.voucherType.replace(/_/g, ' ')} · Invoice: <span className="font-mono">{v.supplierInvoiceRef || '—'}</span> ·{' '}
                            Method: {v.paymentMethod} ({v.sourceAccountName || v.paymentMode})
                            {v.receiptNumber ? ` · Receipt: ${v.receiptNumber}` : ''}
                          </p>
                          {v.rejectionReason && (
                            <p className="font-semibold" style={{ color: 'var(--vb-danger)' }}>
                              Rejected Reason: {v.rejectionReason}
                            </p>
                          )}
                        </div>
                        <StatusPill
                          label={VOUCHER_LABELS[v.status] ?? v.status}
                          tone={
                            v.status === 'PAID'
                              ? 'success'
                              : v.status === 'ADMIN_APPROVED'
                                ? 'info'
                                : v.status === 'REJECTED'
                                  ? 'danger'
                                  : 'warning'
                          }
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t" style={{ borderColor: 'var(--vb-line)' }}>
                        {isDirector && v.status === 'PENDING_ADMIN_APPROVAL' && (
                          <>
                            <input
                              type="text"
                              value={commentById[`pv-${v.id}`] ?? ''}
                              onChange={(e) => setCommentById((p) => ({ ...p, [`pv-${v.id}`]: e.target.value }))}
                              placeholder="Mandatory reason if rejecting..."
                              className="vb-input max-w-xs"
                            />
                            <button
                              type="button"
                              disabled={busyKey === `pv-app-${v.id}`}
                              onClick={() =>
                                void runAction(`pv-app-${v.id}`, async () => {
                                  await victoriaApi.decideSupplyPaymentVoucher(v.id, 'APPROVED');
                                })
                              }
                              className="px-3.5 py-1.5 text-xs vb-btn-primary inline-flex items-center gap-1 cursor-pointer"
                            >
                              <ShieldCheck className="w-3.5 h-3.5" /> Approve &amp; Lock Voucher
                            </button>
                            <button
                              type="button"
                              disabled={busyKey === `pv-rej-${v.id}`}
                              onClick={() =>
                                void runAction(`pv-rej-${v.id}`, async () => {
                                  await victoriaApi.decideSupplyPaymentVoucher(
                                    v.id,
                                    'REJECTED',
                                    commentById[`pv-${v.id}`]?.trim() || 'Rejected by Director'
                                  );
                                })
                              }
                              className="px-3 py-1.5 text-xs vb-btn-secondary cursor-pointer"
                            >
                              Reject
                            </button>
                          </>
                        )}

                        {(v.status === 'ADMIN_APPROVED' || v.status === 'PAID') && (
                          <button
                            type="button"
                            onClick={() =>
                              openDocument({
                                kind: 'supply_voucher',
                                voucher: v,
                                isCopy: (v.printCount ?? 0) > 0,
                              })
                            }
                            className="px-3 py-1.5 text-xs vb-btn-secondary inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Printer className="w-3.5 h-3.5" /> Print A4 Voucher {v.printCount > 0 ? `(COPY · ${v.printCount}x)` : ''}
                          </button>
                        )}

                        {matchedLpo && (
                          <button
                            type="button"
                            onClick={() => previewInvoiceForLpo(matchedLpo, v)}
                            className="px-3 py-1.5 text-xs vb-btn-secondary inline-flex items-center gap-1 cursor-pointer"
                          >
                            <FileText className="w-3.5 h-3.5" /> Print Invoice
                          </button>
                        )}

                        {isFinance && v.status === 'ADMIN_APPROVED' && (
                          <button
                            type="button"
                            onClick={() => openPayVoucherModal(v)}
                            className="px-3.5 py-1.5 text-xs vb-btn-primary inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Wallet className="w-3.5 h-3.5" /> Pay, Deduct Account &amp; Issue Receipt
                          </button>
                        )}

                        {v.status === 'PAID' && (
                          <button
                            type="button"
                            onClick={() => openDocument({ kind: 'supply_receipt', voucher: v })}
                            className="px-3.5 py-1.5 text-xs vb-btn-primary inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Printer className="w-3.5 h-3.5" /> Print Payment Receipt
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      )}

      {/* TAB 4: ISSUING TO STAFF & STOCK MOVEMENTS */}
      {tab === 'issuing' && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 space-y-4">
            <div className="vb-card rounded-2xl p-5 space-y-4">
              <div>
                <h2 className="font-bold text-base">Release Supplies to Staff / Department</h2>
                <p className="text-xs mt-0.5" style={{ color: 'var(--vb-text-muted)' }}>
                  Only the Store Manager releases non-meat stock. Stock decreases automatically and can never drop below zero.
                </p>
              </div>
              {!isStore ? (
                <div className="p-3 rounded-xl border text-xs" style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text-muted)' }}>
                  Viewing release history. Only the Store Manager account releases physical supply items.
                </div>
              ) : (
                <div className="space-y-3 text-xs">
                  <div>
                    <label className="block font-semibold mb-1">Supply Item</label>
                    <select
                      value={issueItemId}
                      onChange={(e) => setIssueItemId(e.target.value)}
                      className="vb-input"
                    >
                      <option value="">-- Select supply item --</option>
                      {activeItems.map((it) => (
                        <option key={it.id} value={it.id}>
                          {it.code} · {it.name} ({it.currentQty} {it.unit} left)
                        </option>
                      ))}
                    </select>
                  </div>
                  {selectedIssueItem && (
                    <div className="p-2.5 rounded-xl border flex items-center justify-between" style={{ borderColor: 'var(--vb-line)' }}>
                      <span>Available Stock: <strong>{selectedIssueItem.currentQty} {selectedIssueItem.unit}</strong></span>
                      {stockStatePill(selectedIssueItem.stockState)}
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold mb-1">Quantity to Release</label>
                      <input
                        type="number"
                        min={0.01}
                        step="any"
                        max={selectedIssueItem?.currentQty ?? undefined}
                        value={issueQty}
                        onChange={(e) => setIssueQty(Number(e.target.value))}
                        className="vb-input"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">Issue Date</label>
                      <input
                        type="date"
                        value={issueDate}
                        onChange={(e) => setIssueDate(e.target.value)}
                        className="vb-input"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Recipient Name (Who receives it)</label>
                    <input
                      type="text"
                      value={issueRecipient}
                      onChange={(e) => setIssueRecipient(e.target.value)}
                      placeholder="e.g. Brian Finance / Reception Desk"
                      className="vb-input"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Department</label>
                    <select
                      value={issueDept}
                      onChange={(e) => setIssueDept(e.target.value)}
                      className="vb-input"
                    >
                      {COMMON_DEPARTMENTS.map((d) => (
                        <option key={d} value={d}>{d}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Notes (Optional)</label>
                    <input
                      type="text"
                      value={issueNotes}
                      onChange={(e) => setIssueNotes(e.target.value)}
                      placeholder="Purpose or shelf location"
                      className="vb-input"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={!issueItemId || !issueRecipient.trim() || issueQty <= 0 || busyKey === 'issue-item'}
                    onClick={() =>
                      void runAction('issue-item', async () => {
                        const res = await victoriaApi.issueSupplyItem(issueItemId, {
                          quantity: issueQty,
                          recipientName: issueRecipient.trim(),
                          department: issueDept,
                          issueDate,
                          ...(issueNotes.trim() ? { notes: issueNotes.trim() } : {}),
                        });
                        setIssueRecipient('');
                        setIssueNotes('');
                        pushToast({
                          tone: res.item.currentQty === 0 ? 'warning' : 'success',
                          title: `Released ${issueQty} ${res.item.unit} of ${res.item.name}`,
                          description:
                            res.item.currentQty === 0
                              ? `${res.item.code} is now Out of Stock (0 remaining).`
                              : `Remaining balance: ${res.item.currentQty} ${res.item.unit}.`,
                        });
                      })
                    }
                    className="w-full py-2.5 text-xs vb-btn-primary cursor-pointer"
                  >
                    Release Item (Status: RELEASED)
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-7">
            <div className="vb-card rounded-2xl p-5 space-y-3">
              <h2 className="font-bold text-base">Release Slips &amp; Stock Movements ({movements.length})</h2>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b text-left uppercase text-[10px]" style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text-soft)' }}>
                      <th className="py-2 pr-3">Code / Date</th>
                      <th className="py-2 pr-3">Item</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2 pr-3 text-right">Delta</th>
                      <th className="py-2 pr-3">Who / Dept</th>
                      <th className="py-2 text-right">Slip</th>
                    </tr>
                  </thead>
                  <tbody>
                    {movements.slice(0, 60).map((m) => (
                      <tr key={m.id} className="border-b" style={{ borderColor: 'var(--vb-line)' }}>
                        <td className="py-2.5 pr-3">
                          <span className="font-mono font-bold block">{m.movementCode}</span>
                          <span className="text-[10px]" style={{ color: 'var(--vb-text-muted)' }}>
                            {m.movementDate.slice(0, 10)}
                          </span>
                        </td>
                        <td className="py-2.5 pr-3">
                          <span className="font-semibold">{m.item?.code} · {m.item?.name}</span>
                        </td>
                        <td className="py-2.5 pr-3">
                          <StatusPill
                            label={m.status}
                            tone={m.movementType === 'ISSUE_RELEASED' ? 'info' : m.movementType === 'RECEIPT_GRN' ? 'success' : 'neutral'}
                          />
                        </td>
                        <td className="py-2.5 pr-3 text-right font-bold tabular-nums">
                          {m.qtyDelta > 0 ? `+${m.qtyDelta}` : m.qtyDelta} <span className="text-[10px] font-normal">(Left: {m.qtyAfter})</span>
                        </td>
                        <td className="py-2.5 pr-3" style={{ color: 'var(--vb-text-muted)' }}>
                          {m.recipientName || m.actorName}
                          {m.department ? ` · ${m.department}` : ''}
                        </td>
                        <td className="py-2.5 text-right">
                          {m.movementType === 'ISSUE_RELEASED' && (
                            <button
                              type="button"
                              onClick={() =>
                                openDocument({
                                  kind: 'supply_issue',
                                  movement: m,
                                  item: items.find((x) => x.id === m.itemId),
                                })
                              }
                              className="px-2.5 py-1 text-[11px] vb-btn-secondary inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Printer className="w-3 h-3" /> Print Slip
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* TAB 5: FUEL & EQUIPMENT REPAIRS */}
      {tab === 'fuel_repairs' && (
        <section className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 vb-card rounded-2xl p-4">
            <div className="text-xs">
              <p className="font-bold text-sm">Fuel Entries, Equipment Codes &amp; Repair History</p>
              <p style={{ color: 'var(--vb-text-muted)' }}>
                Same approvals without GRN/stock. Requester confirms completion <ArrowRight className="inline w-3 h-3" /> Procurement verifies <ArrowRight className="inline w-3 h-3" /> Finance Voucher &amp; Account Deduction + Printable Invoice &amp; Receipt.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setEquipModalOpen(true)}
                className="px-3.5 py-2 text-xs vb-btn-secondary inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Register Equipment
              </button>
              <button
                type="button"
                onClick={() => {
                  setFuelVendorId(activeVendors[0]?.id ?? '');
                  setFuelLocation(activeVendors[0]?.exactLocation ?? '');
                  setFuelReceiptNo('');
                  setFuelledBy('');
                  setFuelVehicle('');
                  setFuelNotes('');
                  setFuelModalOpen(true);
                }}
                className="px-3.5 py-2 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Fuel className="w-3.5 h-3.5" /> Record Fuel Entry
              </button>
              <button
                type="button"
                onClick={() => {
                  setRepEquipId(equipment[0]?.id ?? '');
                  setRepVendorId(activeVendors[0]?.id ?? '');
                  setRepLocation(equipment[0]?.location ?? activeVendors[0]?.exactLocation ?? '');
                  setRepFault('');
                  setRepCostKes(0);
                  setRepReceiptNo('');
                  setRepairModalOpen(true);
                }}
                className="px-3.5 py-2 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Wrench className="w-3.5 h-3.5" /> Record Equipment Repair
              </button>
            </div>
          </div>

          {/* Registered Equipment */}
          <div className="vb-card rounded-2xl p-5 space-y-3">
            <h2 className="font-bold text-base">Company Equipment &amp; Machines ({equipment.length})</h2>
            {equipment.length === 0 ? (
              <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                No equipment registered yet. Register printers, chillers, band saws, POS scales, or vans to assign an automatic EQP code and track repairs.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {equipment.map((eq) => {
                  const jobs = repairJobs.filter((rj) => rj.equipmentId === eq.id);
                  return (
                    <div key={eq.id} className="rounded-2xl p-4 border text-xs space-y-2" style={{ borderColor: 'var(--vb-line)', backgroundColor: 'var(--vb-panel-solid)' }}>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span className="font-mono font-bold text-[11px]" style={{ color: 'var(--vb-gold-bright)' }}>
                            {eq.equipmentCode}
                          </span>
                          <p className="font-bold text-sm">{eq.name}</p>
                          <p style={{ color: 'var(--vb-text-muted)' }}>
                            {eq.categoryName} · {eq.location}
                            {eq.serialOrReg ? ` · SN/Reg: ${eq.serialOrReg}` : ''}
                          </p>
                        </div>
                        <StatusPill label={eq.status} tone="info" />
                      </div>
                      <div className="flex items-center justify-between pt-2 border-t" style={{ borderColor: 'var(--vb-line)' }}>
                        <span style={{ color: 'var(--vb-text-muted)' }}>{jobs.length} repair job(s)</span>
                        <button
                          type="button"
                          onClick={() => setHistoryEquip(eq)}
                          className="px-2.5 py-1 text-[11px] vb-btn-secondary cursor-pointer"
                        >
                          Repair History
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Fuel Entries & Repair Jobs */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="vb-card rounded-2xl p-5 space-y-3">
              <h2 className="font-bold text-base">Fuel Entries ({fuelLogs.length})</h2>
              {fuelLogs.length === 0 ? (
                <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>No fuel entries logged yet.</p>
              ) : (
                <div className="space-y-3">
                  {fuelLogs.map((fl) => {
                    const linkedLpo = lpos.find((p) => p.id === fl.lpoId);
                    const linkedVoucher = vouchers.find((v) => v.fuelLogId === fl.id || (linkedLpo && v.poId === linkedLpo.id));
                    return (
                      <div key={fl.id} className="rounded-xl p-3.5 border text-xs space-y-2" style={{ borderColor: 'var(--vb-line)', backgroundColor: 'var(--vb-panel-solid)' }}>
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="font-bold">
                              <span className="font-mono" style={{ color: 'var(--vb-gold-bright)' }}>{fl.fuelCode}</span> · {fl.vehicleOrMachine}
                            </p>
                            <p style={{ color: 'var(--vb-text-muted)' }}>
                              {fl.stationName} ({fl.location}) · {Number(fl.litres)} L @ {formatKes(Number(fl.pricePerLitreKes))} ={' '}
                              <strong>{formatKes(Number(fl.totalKes))}</strong>
                            </p>
                            <p style={{ color: 'var(--vb-text-muted)' }}>
                              Receipt: <span className="font-mono">{fl.receiptNumber}</span> · By {fl.fuelledByName} · {fl.fuelDate.slice(0, 10)} ({fl.department})
                            </p>
                          </div>
                          <StatusPill label={fl.serviceDone ? 'Service Done' : 'Pending Approval/Confirm'} tone={fl.serviceDone ? 'success' : 'warning'} />
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {linkedLpo && !fl.serviceDone && linkedLpo.workflowStatus === 'SENT_TO_SUPPLIER' && (
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmSvcLpo(linkedLpo);
                                setConfirmReceiptRef(fl.receiptNumber);
                                setConfirmFinalCost(Number(fl.totalKes));
                                setConfirmNote('');
                              }}
                              className="px-2.5 py-1 text-[11px] vb-btn-primary cursor-pointer"
                            >
                              Confirm Fuel Done
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              openDocument({
                                kind: 'supply_invoice',
                                fuelLog: fl,
                                lpo: linkedLpo,
                                voucher: linkedVoucher,
                              })
                            }
                            className="px-2.5 py-1 text-[11px] vb-btn-secondary inline-flex items-center gap-1 cursor-pointer"
                          >
                            <FileText className="w-3 h-3" /> Print Invoice
                          </button>
                          {linkedVoucher?.status === 'PAID' && (
                            <button
                              type="button"
                              onClick={() => openDocument({ kind: 'supply_receipt', voucher: linkedVoucher })}
                              className="px-2.5 py-1 text-[11px] vb-btn-primary inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Printer className="w-3 h-3" /> Print Receipt
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="vb-card rounded-2xl p-5 space-y-3">
              <h2 className="font-bold text-base">Equipment Repair Jobs ({repairJobs.length})</h2>
              {repairJobs.length === 0 ? (
                <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>No equipment repair jobs logged yet.</p>
              ) : (
                <div className="space-y-3">
                  {repairJobs.map((rj) => {
                    const linkedLpo = lpos.find((p) => p.id === rj.lpoId);
                    const linkedVoucher = vouchers.find((v) => v.repairJobId === rj.id || (linkedLpo && v.poId === linkedLpo.id));
                    return (
                      <div key={rj.id} className="rounded-xl p-3.5 border text-xs space-y-2" style={{ borderColor: 'var(--vb-line)', backgroundColor: 'var(--vb-panel-solid)' }}>
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="font-bold">
                              <span className="font-mono" style={{ color: 'var(--vb-gold-bright)' }}>{rj.repairCode}</span> ·{' '}
                              {rj.equipment.equipmentCode} ({rj.equipment.name})
                            </p>
                            <p>{rj.faultDescription}</p>
                            <p style={{ color: 'var(--vb-text-muted)' }}>
                              Provider: {rj.vendor.name} ({rj.location}) · Cost: <strong>{formatKes(Number(rj.costKes))}</strong>
                              {rj.receiptNumber ? ` · Receipt: ${rj.receiptNumber}` : ''}
                            </p>
                          </div>
                          <StatusPill label={rj.serviceDone ? 'Completed' : 'In Progress'} tone={rj.serviceDone ? 'success' : 'warning'} />
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {linkedLpo && !rj.serviceDone && linkedLpo.workflowStatus === 'SENT_TO_SUPPLIER' && (
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmSvcLpo(linkedLpo);
                                setConfirmReceiptRef(rj.receiptNumber || '');
                                setConfirmFinalCost(Number(rj.costKes));
                                setConfirmNote('');
                              }}
                              className="px-2.5 py-1 text-[11px] vb-btn-primary cursor-pointer"
                            >
                              Confirm Repair Done
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              openDocument({
                                kind: 'supply_invoice',
                                repairJob: rj,
                                lpo: linkedLpo,
                                voucher: linkedVoucher,
                              })
                            }
                            className="px-2.5 py-1 text-[11px] vb-btn-secondary inline-flex items-center gap-1 cursor-pointer"
                          >
                            <FileText className="w-3 h-3" /> Print Invoice
                          </button>
                          {linkedVoucher?.status === 'PAID' && (
                            <button
                              type="button"
                              onClick={() => openDocument({ kind: 'supply_receipt', voucher: linkedVoucher })}
                              className="px-2.5 py-1 text-[11px] vb-btn-primary inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Printer className="w-3 h-3" /> Print Receipt
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* TAB 6: SPEND REPORTS & P&L SYNC */}
      {tab === 'reports' && (
        <section className="space-y-5">
          <div className="vb-card rounded-2xl p-4 flex flex-wrap items-end justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="block font-semibold mb-1">Period</label>
                <select value={repPeriod} onChange={(e) => setRepPeriod(e.target.value as 'month' | 'year')} className="vb-input w-auto">
                  <option value="month">Monthly</option>
                  <option value="year">Yearly</option>
                </select>
              </div>
              {repPeriod === 'month' ? (
                <div>
                  <label className="block font-semibold mb-1">Month</label>
                  <input type="month" value={repMonth} onChange={(e) => setRepMonth(e.target.value)} className="vb-input w-auto" />
                </div>
              ) : (
                <div>
                  <label className="block font-semibold mb-1">Year</label>
                  <input type="text" value={repYear} onChange={(e) => setRepYear(e.target.value)} placeholder="2027" className="vb-input w-28" />
                </div>
              )}
              <div>
                <label className="block font-semibold mb-1">Department</label>
                <select value={repDeptFilter} onChange={(e) => setRepDeptFilter(e.target.value)} className="vb-input w-auto">
                  <option value="">All Departments</option>
                  {COMMON_DEPARTMENTS.map((d) => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">Category</label>
                <select value={repCatFilter} onChange={(e) => setRepCatFilter(e.target.value)} className="vb-input w-auto">
                  <option value="">All Categories</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">Supplier / Place</label>
                <select value={repVendorFilter} onChange={(e) => setRepVendorFilter(e.target.value)} className="vb-input w-auto">
                  <option value="">All Suppliers</option>
                  {vendors.map((v) => (
                    <option key={v.id} value={v.id}>{v.name}</option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                onClick={() => void loadSpendReport()}
                className="px-3.5 py-2 text-xs vb-btn-secondary cursor-pointer"
              >
                {reportLoading ? 'Loading...' : 'Apply Filter'}
              </button>
            </div>
            {spendReport && (
              <button
                type="button"
                onClick={() =>
                  openDocument({
                    kind: 'supply_spend_report',
                    report: spendReport,
                    filterLabel: [repDeptFilter, categories.find((c) => c.id === repCatFilter)?.name, vendors.find((v) => v.id === repVendorFilter)?.name]
                      .filter(Boolean)
                      .join(' · ') || 'All Departments, Categories & Suppliers',
                  })
                }
                className="px-4 py-2 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-4 h-4" /> Print Report
              </button>
            )}
          </div>

          <div className="vb-task-green rounded-2xl p-3.5 text-xs flex flex-wrap items-center justify-between gap-2">
            <span>
              <strong>Once-Only P&amp;L Sync:</strong> Every paid Supply, Fuel, and Equipment Repair voucher posts once into Finance Operating Expenses (`ExpenseRecord`) and Main P&amp;L.
            </span>
            {spendReport && (
              <span className="font-display text-lg font-bold tabular-nums">
                Period Spend: {formatKes(spendReport.grandTotalKes)} ({spendReport.voucherCount} paid voucher{spendReport.voucherCount === 1 ? '' : 's'})
              </span>
            )}
          </div>

          {spendReport && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              {[
                { title: 'Spend by Category', rows: spendReport.byCategory.map((r) => ({ k: r.label, sub: `${r.count} voucher(s)`, val: r.totalKes })) },
                { title: 'Spend by Supplier / Place', rows: spendReport.byVendor.map((r) => ({ k: r.label, sub: `${r.count} voucher(s)`, val: r.totalKes })) },
                { title: 'Spend by Department', rows: spendReport.byDepartment.map((r) => ({ k: r.label, sub: `${r.count} voucher(s)`, val: r.totalKes })) },
                { title: 'Spend by Item / Service', rows: spendReport.byItem.map((r) => ({ k: `${r.code} · ${r.label}`, sub: `Qty ${r.qty}`, val: r.totalKes })) },
              ].map((panel) => (
                <div key={panel.title} className="vb-card rounded-2xl p-4 space-y-2">
                  <h3 className="font-bold text-sm">{panel.title}</h3>
                  {panel.rows.length === 0 ? (
                    <p style={{ color: 'var(--vb-text-muted)' }}>No paid entries in this period.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {panel.rows.map((r) => (
                        <div key={r.k} className="flex items-center justify-between py-1.5 border-b" style={{ borderColor: 'var(--vb-line)' }}>
                          <div>
                            <p className="font-semibold">{r.k}</p>
                            <p className="text-[10px]" style={{ color: 'var(--vb-text-muted)' }}>{r.sub}</p>
                          </div>
                          <span className="font-bold tabular-nums">{formatKes(r.val)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* MODAL: ADD / EDIT SUPPLY ITEM */}
      <ModalShell
        open={itemModalOpen}
        onClose={() => setItemModalOpen(false)}
        title={editingItem ? `Edit ${editingItem.code} (${editingItem.name})` : 'Add Non-Meat Supply Item'}
        subtitle={
          editingItem
            ? 'Update item name, category, unit or reorder level. Stock quantities change only through GRN receipt, Issuing, or logged Adjustment.'
            : 'Code is generated automatically from category prefix (e.g. STA-001, ELE-001).'
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <label className="block font-semibold mb-1">Item Name</label>
            <input
              type="text"
              value={itemName}
              onChange={(e) => {
                setItemName(e.target.value);
                setAllowSimilarConfirm(false);
              }}
              placeholder="e.g. Rim Paper, Stamping Machine, Ethernet Cable"
              className="vb-input"
            />
          </div>

          {similarMatches.length > 0 && (
            <div className="p-3 rounded-xl border space-y-2" style={{ borderColor: 'var(--vb-task-red-border)', backgroundColor: 'var(--vb-warning-soft)' }}>
              <p className="font-bold" style={{ color: 'var(--vb-warning)' }}>
                Similar item already exists ({similarMatches.length}):
              </p>
              <ul className="list-disc pl-4 space-y-0.5">
                {similarMatches.map((m) => (
                  <li key={m.id}>
                    <strong>{m.code}</strong> · {m.name} ({m.currentQty} {m.unit} on hand)
                  </li>
                ))}
              </ul>
              {!editingItem && (
                <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allowSimilarConfirm}
                    onChange={(e) => setAllowSimilarConfirm(e.target.checked)}
                  />
                  Confirm this is a distinct item and add anyway
                </label>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="font-semibold">Category</label>
                {canManageItems && (
                  <button
                    type="button"
                    onClick={() => setCatModalOpen(true)}
                    className="text-[11px] underline font-semibold cursor-pointer"
                    style={{ color: 'var(--vb-gold)' }}
                  >
                    + New category
                  </button>
                )}
              </div>
              <select
                value={itemCategoryId}
                onChange={(e) => setItemCategoryId(e.target.value)}
                className="vb-input"
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.codePrefix})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">Unit</label>
              <input
                list="vb-supply-units"
                type="text"
                value={itemUnit}
                onChange={(e) => setItemUnit(e.target.value)}
                placeholder="e.g. ream, pcs, box"
                className="vb-input"
              />
              <datalist id="vb-supply-units">
                {COMMON_UNITS.map((u) => (
                  <option key={u} value={u} />
                ))}
              </datalist>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-semibold mb-1">Reorder Alert Level</label>
              <input
                type="number"
                min={0}
                step="any"
                value={itemReorder}
                onChange={(e) => setItemReorder(Number(e.target.value))}
                className="vb-input"
              />
            </div>
            {!editingItem && (
              <div>
                <label className="block font-semibold mb-1">Opening Qty (Optional)</label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={itemOpeningQty}
                  onChange={(e) => setItemOpeningQty(Number(e.target.value))}
                  className="vb-input"
                />
              </div>
            )}
            <div>
              <label className="block font-semibold mb-1">Est. Unit Cost (KSh)</label>
              <input
                type="number"
                min={0}
                step="any"
                value={itemDefaultCost}
                onChange={(e) => setItemDefaultCost(Number(e.target.value))}
                className="vb-input"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold mb-1">Default Department</label>
            <select value={itemDepartment} onChange={(e) => setItemDepartment(e.target.value)} className="vb-input">
              {COMMON_DEPARTMENTS.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-semibold mb-1">Notes</label>
            <input type="text" value={itemNotes} onChange={(e) => setItemNotes(e.target.value)} className="vb-input" />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setItemModalOpen(false)} className="px-4 py-2 vb-btn-secondary cursor-pointer">
              Cancel
            </button>
            <button
              type="button"
              disabled={!itemName.trim() || !itemCategoryId || (similarMatches.length > 0 && !editingItem && !allowSimilarConfirm) || busyKey === 'save-item'}
              onClick={() =>
                void runAction('save-item', async () => {
                  if (editingItem) {
                    const res = await victoriaApi.updateSupplyItem(editingItem.id, {
                      name: itemName.trim(),
                      categoryId: itemCategoryId,
                      unit: itemUnit.trim() || 'pcs',
                      reorderLevel: itemReorder,
                      defaultUnitCostKes: itemDefaultCost,
                      departmentDefault: itemDepartment,
                      notes: itemNotes.trim() || null,
                    });
                    pushToast({ tone: 'success', title: `Updated ${res.item.code} (${res.item.name})` });
                  } else {
                    const res = await victoriaApi.createSupplyItem({
                      name: itemName.trim(),
                      categoryId: itemCategoryId,
                      unit: itemUnit.trim() || 'pcs',
                      reorderLevel: itemReorder,
                      ...(itemOpeningQty > 0 ? { openingQty: itemOpeningQty } : {}),
                      ...(itemDefaultCost > 0 ? { defaultUnitCostKes: itemDefaultCost } : {}),
                      departmentDefault: itemDepartment,
                      ...(itemNotes.trim() ? { notes: itemNotes.trim() } : {}),
                      ...(allowSimilarConfirm ? { allowSimilar: true } : {}),
                    });
                    pushToast({ tone: 'success', title: `Added ${res.item.code} · ${res.item.name}` });
                    setItemSearch(res.item.code);
                  }
                  setItemModalOpen(false);
                })
              }
              className="px-4 py-2 vb-btn-primary cursor-pointer"
            >
              {editingItem ? 'Save Changes' : 'Create Item'}
            </button>
          </div>
        </div>
      </ModalShell>

      {/* MODAL: NEW SUPPLY CATEGORY */}
      <ModalShell
        open={catModalOpen}
        onClose={() => setCatModalOpen(false)}
        title="Add Supply Category"
        maxWidthClass="max-w-md"
      >
        <div className="space-y-3 text-xs">
          <div>
            <label className="block font-semibold mb-1">Category Name</label>
            <input
              type="text"
              value={newCatName}
              onChange={(e) => setNewCatName(e.target.value)}
              placeholder="e.g. Books & Ledgers, Packaging"
              className="vb-input"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1">Code Prefix (Optional, 3 letters e.g. BOO)</label>
            <input
              type="text"
              maxLength={6}
              value={newCatPrefix}
              onChange={(e) => setNewCatPrefix(e.target.value.toUpperCase())}
              placeholder="Auto-generated if left blank"
              className="vb-input font-mono uppercase"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1">Description</label>
            <input type="text" value={newCatDesc} onChange={(e) => setNewCatDesc(e.target.value)} className="vb-input" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCatModalOpen(false)} className="px-4 py-2 vb-btn-secondary cursor-pointer">
              Cancel
            </button>
            <button
              type="button"
              disabled={!newCatName.trim() || busyKey === 'save-cat'}
              onClick={() =>
                void runAction('save-cat', async () => {
                  const res = await victoriaApi.createSupplyCategory({
                    name: newCatName.trim(),
                    ...(newCatPrefix.trim() ? { codePrefix: newCatPrefix.trim() } : {}),
                    ...(newCatDesc.trim() ? { description: newCatDesc.trim() } : {}),
                  });
                  setItemCategoryId(res.category.id);
                  setNewCatName('');
                  setNewCatPrefix('');
                  setNewCatDesc('');
                  setCatModalOpen(false);
                  pushToast({ tone: 'success', title: `Category ${res.category.name} (${res.category.codePrefix}) added` });
                })
              }
              className="px-4 py-2 vb-btn-primary cursor-pointer"
            >
              Add Category
            </button>
          </div>
        </div>
      </ModalShell>

      {/* MODAL: LOGGED STOCK ADJUSTMENT */}
      <ModalShell
        open={Boolean(adjustItem)}
        onClose={() => setAdjustItem(null)}
        title={adjustItem ? `Adjust Stock — ${adjustItem.code} (${adjustItem.name})` : ''}
        subtitle="Every stock count correction requires a written reason and creates an immutable audit movement."
        maxWidthClass="max-w-md"
      >
        {adjustItem && (
          <div className="space-y-3 text-xs">
            <p>
              Current Quantity: <strong>{adjustItem.currentQty} {adjustItem.unit}</strong>
            </p>
            <div>
              <label className="block font-semibold mb-1">Change (+/- Quantity)</label>
              <input
                type="number"
                step="any"
                value={adjustDelta}
                onChange={(e) => setAdjustDelta(Number(e.target.value))}
                placeholder="e.g. -2 or +5"
                className="vb-input"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">Mandatory Reason</label>
              <input
                type="text"
                value={adjustReason}
                onChange={(e) => setAdjustReason(e.target.value)}
                placeholder="e.g. Monthly stock count variance / damaged box"
                className="vb-input"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setAdjustItem(null)} className="px-4 py-2 vb-btn-secondary cursor-pointer">
                Cancel
              </button>
              <button
                type="button"
                disabled={adjustDelta === 0 || adjustReason.trim().length < 3 || busyKey === 'adj-item'}
                onClick={() =>
                  void runAction('adj-item', async () => {
                    await victoriaApi.adjustSupplyItemStock(adjustItem.id, {
                      deltaQty: adjustDelta,
                      reason: adjustReason.trim(),
                      department: adjustDept,
                    });
                    setAdjustItem(null);
                    pushToast({ tone: 'success', title: 'Stock adjustment recorded' });
                  })
                }
                className="px-4 py-2 vb-btn-primary cursor-pointer"
              >
                Save Adjustment
              </button>
            </div>
          </div>
        )}
      </ModalShell>

      {/* MODAL: ITEM MOVEMENT HISTORY */}
      <ModalShell
        open={Boolean(historyItem)}
        onClose={() => setHistoryItem(null)}
        title={historyItem ? `${historyItem.code} · ${historyItem.name} — Movement History` : ''}
      >
        {historyItem && (
          <div className="space-y-3 text-xs">
            <div className="flex items-center justify-between p-3 rounded-xl border" style={{ borderColor: 'var(--vb-line)' }}>
              <span>Current Balance: <strong>{historyItem.currentQty} {historyItem.unit}</strong></span>
              {stockStatePill(historyItem.stockState)}
            </div>
            <div className="space-y-2">
              {movements.filter((m) => m.itemId === historyItem.id).length === 0 ? (
                <p style={{ color: 'var(--vb-text-muted)' }}>No stock movements recorded yet for this item.</p>
              ) : (
                movements
                  .filter((m) => m.itemId === historyItem.id)
                  .map((m) => (
                    <div key={m.id} className="p-3 rounded-xl border flex flex-wrap justify-between gap-2" style={{ borderColor: 'var(--vb-line)' }}>
                      <div>
                        <p className="font-bold">
                          <span className="font-mono">{m.movementCode}</span> · {m.status} ({m.movementType})
                        </p>
                        <p style={{ color: 'var(--vb-text-muted)' }}>
                          {m.movementDate.slice(0, 10)} · {m.recipientName ? `To ${m.recipientName} (${m.department})` : m.reason || m.referenceCode || m.actorName}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-bold tabular-nums">{m.qtyDelta > 0 ? `+${m.qtyDelta}` : m.qtyDelta}</p>
                        <p className="text-[10px]" style={{ color: 'var(--vb-text-muted)' }}>
                          {m.qtyBefore} -&gt; {m.qtyAfter} {historyItem.unit}
                        </p>
                      </div>
                    </div>
                  ))
              )}
            </div>
          </div>
        )}
      </ModalShell>

      {/* MODAL: ADD / EDIT PLACE OR SUPPLIER */}
      <ModalShell
        open={vendorModalOpen}
        onClose={() => setVendorModalOpen(false)}
        title={editingVendor ? `Edit ${editingVendor.code} (${editingVendor.name})` : 'Add Place / Non-Meat Supplier'}
        subtitle="Record bookshops, stationery shops, electronics providers, fuel stations, or repair garages."
      >
        <div className="space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold mb-1">Shop / Supplier Name</label>
              <input type="text" value={vendorName} onChange={(e) => setVendorName(e.target.value)} placeholder="e.g. Gilgil Bookshop & Stationery" className="vb-input" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Town / Branch</label>
              <input type="text" value={vendorBranch} onChange={(e) => setVendorBranch(e.target.value)} placeholder="e.g. Gilgil Town / Nakuru CBD" className="vb-input" />
            </div>
          </div>
          <div>
            <label className="block font-semibold mb-1">Exact Physical Location / Building / Road</label>
            <input type="text" value={vendorLocation} onChange={(e) => setVendorLocation(e.target.value)} placeholder="e.g. Opposite Kenyatta Ave Stage, Ground Floor" className="vb-input" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold mb-1">Phone Number</label>
              <input type="text" value={vendorPhone} onChange={(e) => setVendorPhone(e.target.value)} placeholder="07XX XXX XXX" className="vb-input" />
            </div>
            <div>
              <label className="block font-semibold mb-1">What They Supply / Service</label>
              <input type="text" value={vendorSuppliesWhat} onChange={(e) => setVendorSuppliesWhat(e.target.value)} placeholder="e.g. Rim paper, receipt books, cables, printer repair" className="vb-input" />
            </div>
          </div>
          <div>
            <label className="block font-semibold mb-1">Notes (Optional)</label>
            <input type="text" value={vendorNotes} onChange={(e) => setVendorNotes(e.target.value)} className="vb-input" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setVendorModalOpen(false)} className="px-4 py-2 vb-btn-secondary cursor-pointer">
              Cancel
            </button>
            <button
              type="button"
              disabled={!vendorName.trim() || !vendorLocation.trim() || !vendorPhone.trim() || !vendorSuppliesWhat.trim() || busyKey === 'save-vendor'}
              onClick={() =>
                void runAction('save-vendor', async () => {
                  if (editingVendor) {
                    await victoriaApi.updateSupplyVendor(editingVendor.id, {
                      name: vendorName.trim(),
                      branch: vendorBranch.trim() || 'Gilgil',
                      exactLocation: vendorLocation.trim(),
                      phone: vendorPhone.trim(),
                      suppliesWhat: vendorSuppliesWhat.trim(),
                      notes: vendorNotes.trim() || null,
                    });
                    pushToast({ tone: 'success', title: `Updated ${editingVendor.code}` });
                  } else {
                    const res = await victoriaApi.createSupplyVendor({
                      name: vendorName.trim(),
                      branch: vendorBranch.trim() || 'Gilgil',
                      exactLocation: vendorLocation.trim(),
                      phone: vendorPhone.trim(),
                      suppliesWhat: vendorSuppliesWhat.trim(),
                      ...(vendorNotes.trim() ? { notes: vendorNotes.trim() } : {}),
                    });
                    pushToast({ tone: 'success', title: `Added ${res.vendor.code} · ${res.vendor.name}` });
                    if (vendorOnCreatedCallback) {
                      vendorOnCreatedCallback(res.vendor);
                    }
                  }
                  setVendorModalOpen(false);
                })
              }
              className="px-4 py-2 vb-btn-primary cursor-pointer"
            >
              {editingVendor ? 'Save Supplier' : 'Add Supplier'}
            </button>
          </div>
        </div>
      </ModalShell>

      {/* MODAL: STORE REQUISITION */}
      <ModalShell open={reqModalOpen} onClose={() => setReqModalOpen(false)} title="Raise Company Supply Requisition">
        <div className="space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold mb-1">Requisition Title</label>
              <input type="text" value={reqTitle} onChange={(e) => setReqTitle(e.target.value)} className="vb-input" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Department</label>
              <select value={reqDepartment} onChange={(e) => setReqDepartment(e.target.value)} className="vb-input">
                {COMMON_DEPARTMENTS.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
            </div>
          </div>
          <div>
            <label className="block font-semibold mb-1">Suggested Supplier / Shop (Optional)</label>
            <select value={reqVendorId} onChange={(e) => setReqVendorId(e.target.value)} className="vb-input">
              <option value="">-- Let Procurement select vendor --</option>
              {activeVendors.map((v) => <option key={v.id} value={v.id}>{v.name} ({v.exactLocation})</option>)}
            </select>
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="font-semibold">Items Needed</label>
              <button
                type="button"
                onClick={() => setReqLines((p) => [...p, { supplyItemId: '', description: '', unit: 'pcs', requestedQty: 1, estimatedUnitCostKes: 0 }])}
                className="text-[11px] underline font-semibold cursor-pointer"
              >
                + Add line
              </button>
            </div>
            {reqLines.map((ln, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                <select
                  value={ln.supplyItemId}
                  onChange={(e) => {
                    const chosen = activeItems.find((it) => it.id === e.target.value);
                    setReqLines((prev) =>
                      prev.map((row, i) =>
                        i === idx
                          ? {
                            ...row,
                            supplyItemId: e.target.value,
                            description: chosen ? `${chosen.code} · ${chosen.name}` : row.description,
                            unit: chosen ? chosen.unit : row.unit,
                            estimatedUnitCostKes: chosen ? chosen.defaultUnitCostKes : row.estimatedUnitCostKes,
                          }
                          : row
                      )
                    );
                  }}
                  className="vb-input col-span-5"
                >
                  <option value="">-- Pick item or type custom --</option>
                  {activeItems.map((it) => (
                    <option key={it.id} value={it.id}>{it.code} · {it.name}</option>
                  ))}
                </select>
                <input
                  type="text"
                  value={ln.description}
                  onChange={(e) =>
                    setReqLines((prev) => prev.map((row, i) => (i === idx ? { ...row, description: e.target.value } : row)))
                  }
                  placeholder="Description"
                  className="vb-input col-span-3"
                />
                <input
                  type="number"
                  min={0.01}
                  step="any"
                  value={ln.requestedQty}
                  onChange={(e) =>
                    setReqLines((prev) => prev.map((row, i) => (i === idx ? { ...row, requestedQty: Number(e.target.value) } : row)))
                  }
                  className="vb-input col-span-2"
                  placeholder="Qty"
                />
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={ln.estimatedUnitCostKes}
                  onChange={(e) =>
                    setReqLines((prev) =>
                      prev.map((row, i) => (i === idx ? { ...row, estimatedUnitCostKes: Number(e.target.value) } : row))
                    )
                  }
                  className="vb-input col-span-2"
                  placeholder="Est KSh"
                />
              </div>
            ))}
          </div>
          <div>
            <label className="block font-semibold mb-1">Notes</label>
            <input type="text" value={reqNotes} onChange={(e) => setReqNotes(e.target.value)} className="vb-input" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setReqModalOpen(false)} className="px-4 py-2 vb-btn-secondary cursor-pointer">
              Cancel
            </button>
            <button
              type="button"
              disabled={!reqTitle.trim() || reqLines.some((l) => !l.description.trim() || l.requestedQty <= 0) || busyKey === 'create-req'}
              onClick={() =>
                void runAction('create-req', async () => {
                  await victoriaApi.createSupplyRequisition({
                    title: reqTitle.trim(),
                    requestType: 'ITEM_PURCHASE',
                    department: reqDepartment,
                    ...(reqVendorId ? { vendorId: reqVendorId } : {}),
                    ...(reqNotes.trim() ? { notes: reqNotes.trim() } : {}),
                    submitNow: true,
                    items: reqLines.map((l) => ({
                      ...(l.supplyItemId ? { supplyItemId: l.supplyItemId } : {}),
                      description: l.description.trim(),
                      unit: l.unit.trim() || 'pcs',
                      requestedQty: l.requestedQty,
                      estimatedUnitCostKes: l.estimatedUnitCostKes,
                    })),
                  });
                  setReqModalOpen(false);
                  pushToast({ tone: 'success', title: 'Requisition submitted to Procurement' });
                })
              }
              className="px-4 py-2 vb-btn-primary cursor-pointer"
            >
              Submit Requisition
            </button>
          </div>
        </div>
      </ModalShell>

      {/* MODAL: CREATE LPO */}
      <ModalShell open={Boolean(lpoReq)} onClose={() => setLpoReq(null)} title={lpoReq ? `Create LPO for ${lpoReq.reqNumber}` : ''}>
        {lpoReq && (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-semibold">Supplier / Place</label>
                  <button
                    type="button"
                    onClick={() =>
                      openAddVendorModal((v) => {
                        setLpoVendorId(v.id);
                        setLpoLocation(v.exactLocation);
                      })
                    }
                    className="text-[11px] underline font-semibold cursor-pointer"
                    style={{ color: 'var(--vb-gold)' }}
                  >
                    + Add new shop
                  </button>
                </div>
                <select
                  value={lpoVendorId}
                  onChange={(e) => {
                    setLpoVendorId(e.target.value);
                    const v = activeVendors.find((x) => x.id === e.target.value);
                    if (v) setLpoLocation(v.exactLocation);
                  }}
                  className="vb-input"
                >
                  <option value="">-- Select supplier / place --</option>
                  {activeVendors.map((v) => (
                    <option key={v.id} value={v.id}>{v.name} — {v.exactLocation}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">Expected Delivery Date</label>
                <input type="date" value={lpoExpectedDate} onChange={(e) => setLpoExpectedDate(e.target.value)} className="vb-input" />
              </div>
            </div>
            <div>
              <label className="block font-semibold mb-1">Location</label>
              <input type="text" value={lpoLocation} onChange={(e) => setLpoLocation(e.target.value)} className="vb-input" />
            </div>
            <div className="space-y-2">
              <label className="block font-semibold">Line Quantities &amp; Agreed Unit Costs</label>
              {lpoLines.map((ln, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                  <span className="col-span-5 font-semibold truncate">{ln.description} ({ln.unit})</span>
                  <input
                    type="number"
                    min={0.01}
                    step="any"
                    value={ln.orderedQty}
                    onChange={(e) =>
                      setLpoLines((prev) => prev.map((r, i) => (i === idx ? { ...r, orderedQty: Number(e.target.value) } : r)))
                    }
                    className="vb-input col-span-3"
                  />
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={ln.unitCostKes}
                    onChange={(e) =>
                      setLpoLines((prev) => prev.map((r, i) => (i === idx ? { ...r, unitCostKes: Number(e.target.value) } : r)))
                    }
                    className="vb-input col-span-4"
                  />
                </div>
              ))}
              <p className="text-right font-bold">
                LPO Total: {formatKes(lpoLines.reduce((s, r) => s + r.orderedQty * r.unitCostKes, 0))}
              </p>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setLpoReq(null)} className="px-4 py-2 vb-btn-secondary cursor-pointer">
                Cancel
              </button>
              <button
                type="button"
                disabled={!lpoVendorId || lpoLines.some((l) => l.orderedQty <= 0 || l.unitCostKes <= 0) || busyKey === 'create-lpo'}
                onClick={() =>
                  void runAction('create-lpo', async () => {
                    await victoriaApi.createSupplyLpo({
                      requisitionId: lpoReq.id,
                      vendorId: lpoVendorId,
                      expectedDate: lpoExpectedDate,
                      department: lpoReq.department,
                      location: lpoLocation,
                      items: lpoLines,
                    });
                    setLpoReq(null);
                    pushToast({ tone: 'success', title: 'Supply LPO submitted to Finance' });
                  })
                }
                className="px-4 py-2 vb-btn-primary cursor-pointer"
              >
                Create &amp; Submit LPO
              </button>
            </div>
          </div>
        )}
      </ModalShell>

      {/* MODAL: SEND LPO TO VENDOR */}
      <ModalShell
        open={Boolean(sendLpoTarget)}
        onClose={() => setSendLpoTarget(null)}
        title={sendLpoTarget ? `Send ${sendLpoTarget.poNumber} to ${sendLpoTarget.vendor.name}` : ''}
        maxWidthClass="max-w-md"
      >
        {sendLpoTarget && (
          <div className="space-y-3 text-xs">
            <label className="block font-semibold">Dispatch Channel</label>
            <select
              value={sendChannel}
              onChange={(e) => setSendChannel(e.target.value as 'WhatsApp' | 'Email' | 'Printed Hand-off')}
              className="vb-input"
            >
              <option value="Printed Hand-off">Printed Hand-off</option>
              <option value="WhatsApp">WhatsApp</option>
              <option value="Email">Email</option>
            </select>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setSendLpoTarget(null)} className="px-4 py-2 vb-btn-secondary cursor-pointer">
                Cancel
              </button>
              <button
                type="button"
                disabled={busyKey === 'send-lpo'}
                onClick={() =>
                  void runAction('send-lpo', async () => {
                    await victoriaApi.sendSupplyLpoToVendor(sendLpoTarget.id, sendChannel);
                    setSendLpoTarget(null);
                    pushToast({ tone: 'success', title: `${sendLpoTarget.poNumber} sent — Awaiting Delivery` });
                  })
                }
                className="px-4 py-2 vb-btn-primary cursor-pointer"
              >
                Confirm Sent to Supplier
              </button>
            </div>
          </div>
        )}
      </ModalShell>

      {/* MODAL: STORE RECEIVE GOODS & CREATE GRN */}
      <ModalShell
        open={Boolean(grnLpoTarget)}
        onClose={() => setGrnLpoTarget(null)}
        title={grnLpoTarget ? `Receive Supplies — ${grnLpoTarget.poNumber}` : ''}
        subtitle="Enter exact received & accepted quantities. Stock increases once only upon saving this GRN."
      >
        {grnLpoTarget && (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold mb-1">Delivery Date</label>
                <input type="date" value={grnReceivedDate} onChange={(e) => setGrnReceivedDate(e.target.value)} className="vb-input" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Delivery Note / Receipt Number</label>
                <input type="text" value={grnDeliveryNote} onChange={(e) => setGrnDeliveryNote(e.target.value)} placeholder="e.g. DN-0482" className="vb-input" />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold mb-1">Condition on Arrival</label>
                <input type="text" value={grnCondition} onChange={(e) => setGrnCondition(e.target.value)} className="vb-input" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Condition Notes</label>
                <input type="text" value={grnConditionNotes} onChange={(e) => setGrnConditionNotes(e.target.value)} className="vb-input" />
              </div>
            </div>
            <div className="space-y-2">
              {grnLinesInput.map((ln, idx) => (
                <div key={ln.poItemId} className="p-3 rounded-xl border grid grid-cols-12 gap-2 items-center" style={{ borderColor: 'var(--vb-line)' }}>
                  <div className="col-span-12 sm:col-span-4 font-semibold">
                    {ln.description} <span style={{ color: 'var(--vb-text-muted)' }}>(Rem: {ln.remainingQty} {ln.unit})</span>
                  </div>
                  <div className="col-span-4 sm:col-span-2">
                    <label className="block text-[10px]">Received</label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={ln.receivedQty}
                      onChange={(e) => {
                        const r = Number(e.target.value);
                        setGrnLinesInput((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, receivedQty: r, acceptedQty: Math.max(0, r - row.rejectedQty) } : row))
                        );
                      }}
                      className="vb-input"
                    />
                  </div>
                  <div className="col-span-4 sm:col-span-3">
                    <label className="block text-[10px]">Accepted (+Stock)</label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={ln.acceptedQty}
                      onChange={(e) => {
                        const a = Number(e.target.value);
                        setGrnLinesInput((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, acceptedQty: a, rejectedQty: Math.max(0, row.receivedQty - a) } : row))
                        );
                      }}
                      className="vb-input"
                    />
                  </div>
                  <div className="col-span-4 sm:col-span-3">
                    <label className="block text-[10px]">Rejected</label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={ln.rejectedQty}
                      onChange={(e) => {
                        const rj = Number(e.target.value);
                        setGrnLinesInput((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, rejectedQty: rj, acceptedQty: Math.max(0, row.receivedQty - rj) } : row))
                        );
                      }}
                      className="vb-input"
                    />
                  </div>
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setGrnLpoTarget(null)} className="px-4 py-2 vb-btn-secondary cursor-pointer">
                Cancel
              </button>
              <button
                type="button"
                disabled={!grnDeliveryNote.trim() || busyKey === 'create-grn'}
                onClick={() =>
                  void runAction('create-grn', async () => {
                    const res = await victoriaApi.createSupplyGrn({
                      poId: grnLpoTarget.id,
                      receivedDate: grnReceivedDate,
                      deliveryNoteNumber: grnDeliveryNote.trim(),
                      condition: grnCondition.trim() || 'Good Condition',
                      ...(grnConditionNotes.trim() ? { conditionNotes: grnConditionNotes.trim() } : {}),
                      lines: grnLinesInput.map((l) => ({
                        poItemId: l.poItemId,
                        receivedQty: l.receivedQty,
                        acceptedQty: l.acceptedQty,
                        rejectedQty: l.rejectedQty,
                      })),
                    });
                    setGrnLpoTarget(null);
                    pushToast({ tone: 'success', title: `Saved ${res.grn.grnNumber} — Stock updated` });
                  })
                }
                className="px-4 py-2 vb-btn-primary cursor-pointer"
              >
                Save GRN &amp; Add to Stock
              </button>
            </div>
          </div>
        )}
      </ModalShell>

      {/* MODAL: FIX RETURNED GRN */}
      <ModalShell
        open={Boolean(editGrnTarget)}
        onClose={() => setEditGrnTarget(null)}
        title={editGrnTarget ? `Update ${editGrnTarget.grnNumber}` : ''}
        maxWidthClass="max-w-md"
      >
        {editGrnTarget && (
          <div className="space-y-3 text-xs">
            <div>
              <label className="block font-semibold mb-1">Delivery Note Number</label>
              <input type="text" value={editGrnDeliveryNote} onChange={(e) => setEditGrnDeliveryNote(e.target.value)} className="vb-input" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Condition</label>
              <input type="text" value={editGrnCondition} onChange={(e) => setEditGrnCondition(e.target.value)} className="vb-input" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Notes</label>
              <input type="text" value={editGrnConditionNotes} onChange={(e) => setEditGrnConditionNotes(e.target.value)} className="vb-input" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditGrnTarget(null)} className="px-4 py-2 vb-btn-secondary cursor-pointer">
                Cancel
              </button>
              <button
                type="button"
                disabled={busyKey === 'fix-grn'}
                onClick={() =>
                  void runAction('fix-grn', async () => {
                    await victoriaApi.updateSupplyGrn(editGrnTarget.id, {
                      deliveryNoteNumber: editGrnDeliveryNote.trim(),
                      condition: editGrnCondition.trim(),
                      conditionNotes: editGrnConditionNotes.trim(),
                    });
                    setEditGrnTarget(null);
                  })
                }
                className="px-4 py-2 vb-btn-primary cursor-pointer"
              >
                Save Correction
              </button>
            </div>
          </div>
        )}
      </ModalShell>

      {/* MODAL: PROCUREMENT 3-WAY CHECK GRN */}
      <ModalShell
        open={Boolean(procCheckGrn)}
        onClose={() => setProcCheckGrn(null)}
        title={procCheckGrn ? `3-Way Check — ${procCheckGrn.grnNumber}` : ''}
        maxWidthClass="max-w-md"
      >
        {procCheckGrn && (
          <div className="space-y-3 text-xs">
            <p>
              Accepted Value: <strong>{formatKes(Number(procCheckGrn.acceptedValueKes))}</strong> (Delivery Note{' '}
              <span className="font-mono">{procCheckGrn.deliveryNoteNumber}</span>)
            </p>
            <div>
              <label className="block font-semibold mb-1">Supplier Invoice Ref (Required to Approve)</label>
              <input type="text" value={procInvoiceRef} onChange={(e) => setProcInvoiceRef(e.target.value)} placeholder="e.g. INV-2027-018" className="vb-input" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Supplier Invoice Date</label>
              <input type="date" value={procInvoiceDate} onChange={(e) => setProcInvoiceDate(e.target.value)} className="vb-input" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Comment or Mandatory Return Reason</label>
              <input type="text" value={procDecisionComment} onChange={(e) => setProcDecisionComment(e.target.value)} className="vb-input" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={busyKey === 'proc-grn-ret'}
                onClick={() =>
                  void runAction('proc-grn-ret', async () => {
                    await victoriaApi.decideSupplyGrnProcurement(procCheckGrn.id, {
                      decision: 'RETURNED',
                      reason: procDecisionComment.trim() || 'Verify delivery note / quantity',
                    });
                    setProcCheckGrn(null);
                  })
                }
                className="px-4 py-2 vb-btn-secondary cursor-pointer"
              >
                Return to Store
              </button>
              <button
                type="button"
                disabled={!procInvoiceRef.trim() || busyKey === 'proc-grn-app'}
                onClick={() =>
                  void runAction('proc-grn-app', async () => {
                    await victoriaApi.decideSupplyGrnProcurement(procCheckGrn.id, {
                      decision: 'APPROVED',
                      supplierInvoiceRef: procInvoiceRef.trim(),
                      supplierInvoiceDate: procInvoiceDate,
                      comment: procDecisionComment.trim() || undefined,
                    });
                    setProcCheckGrn(null);
                    pushToast({ tone: 'success', title: 'GRN approved & sent to Finance for voucher' });
                  })
                }
                className="px-4 py-2 vb-btn-primary cursor-pointer"
              >
                Approve 3-Way Check
              </button>
            </div>
          </div>
        )}
      </ModalShell>

      {/* MODAL: REQUESTER CONFIRM FUEL / SERVICE DONE */}
      <ModalShell
        open={Boolean(confirmSvcLpo)}
        onClose={() => setConfirmSvcLpo(null)}
        title={confirmSvcLpo ? `Confirm Completion — ${confirmSvcLpo.poNumber}` : ''}
        subtitle="Fuel & repairs have no stock/GRN. Confirm the work or refuelling was completed before payment."
        maxWidthClass="max-w-md"
      >
        {confirmSvcLpo && (
          <div className="space-y-3 text-xs">
            <div>
              <label className="block font-semibold mb-1">Station Receipt / Job Card Number</label>
              <input type="text" value={confirmReceiptRef} onChange={(e) => setConfirmReceiptRef(e.target.value)} className="vb-input" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Actual Final Cost (KSh)</label>
              <input type="number" min={0.01} step="any" value={confirmFinalCost} onChange={(e) => setConfirmFinalCost(Number(e.target.value))} className="vb-input" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Completion Note</label>
              <input type="text" value={confirmNote} onChange={(e) => setConfirmNote(e.target.value)} placeholder="Verified done properly" className="vb-input" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setConfirmSvcLpo(null)} className="px-4 py-2 vb-btn-secondary cursor-pointer">
                Cancel
              </button>
              <button
                type="button"
                disabled={!confirmReceiptRef.trim() || confirmFinalCost <= 0 || busyKey === 'confirm-svc'}
                onClick={() =>
                  void runAction('confirm-svc', async () => {
                    await victoriaApi.confirmSupplyServiceDone(confirmSvcLpo.id, {
                      receiptNumber: confirmReceiptRef.trim(),
                      finalCostKes: confirmFinalCost,
                      ...(confirmNote.trim() ? { completionNote: confirmNote.trim() } : {}),
                    });
                    setConfirmSvcLpo(null);
                    pushToast({ tone: 'success', title: 'Completion confirmed — sent to Procurement' });
                  })
                }
                className="px-4 py-2 vb-btn-primary cursor-pointer"
              >
                Confirm Done
              </button>
            </div>
          </div>
        )}
      </ModalShell>

      {/* MODAL: PROCUREMENT VERIFY SERVICE INVOICE */}
      <ModalShell
        open={Boolean(procSvcLpo)}
        onClose={() => setProcSvcLpo(null)}
        title={procSvcLpo ? `Verify Service Invoice — ${procSvcLpo.poNumber}` : ''}
        maxWidthClass="max-w-md"
      >
        {procSvcLpo && (
          <div className="space-y-3 text-xs">
            <div>
              <label className="block font-semibold mb-1">Provider Invoice / Receipt Number</label>
              <input type="text" value={procSvcInvoiceRef} onChange={(e) => setProcSvcInvoiceRef(e.target.value)} className="vb-input" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Final Approved Amount (KSh)</label>
              <input type="number" min={0.01} step="any" value={procSvcFinalAmt} onChange={(e) => setProcSvcFinalAmt(Number(e.target.value))} className="vb-input" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Note (Optional)</label>
              <input type="text" value={procSvcComment} onChange={(e) => setProcSvcComment(e.target.value)} className="vb-input" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setProcSvcLpo(null)} className="px-4 py-2 vb-btn-secondary cursor-pointer">
                Cancel
              </button>
              <button
                type="button"
                disabled={!procSvcInvoiceRef.trim() || procSvcFinalAmt <= 0 || busyKey === 'proc-svc'}
                onClick={() =>
                  void runAction('proc-svc', async () => {
                    await victoriaApi.reviewSupplyServiceProcurement(procSvcLpo.id, {
                      supplierInvoiceRef: procSvcInvoiceRef.trim(),
                      finalAmountKes: procSvcFinalAmt,
                      ...(procSvcComment.trim() ? { comment: procSvcComment.trim() } : {}),
                    });
                    setProcSvcLpo(null);
                    pushToast({ tone: 'success', title: 'Verified & sent to Finance for voucher' });
                  })
                }
                className="px-4 py-2 vb-btn-primary cursor-pointer"
              >
                Verify &amp; Clear for Voucher
              </button>
            </div>
          </div>
        )}
      </ModalShell>

      {/* MODAL: CREATE PAYMENT VOUCHER (FINANCE) */}
      <ModalShell
        open={Boolean(voucherModalCtx)}
        onClose={() => setVoucherModalCtx(null)}
        title={voucherModalCtx ? `Prepare Payment Voucher — ${voucherModalCtx.lpo.poNumber}` : ''}
        subtitle="Sent to Director / Admin for approval. Once approved it locks and cannot be edited."
      >
        {voucherModalCtx && (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold mb-1">Supplier Invoice / Receipt Ref</label>
                <input type="text" value={pvInvoiceRef} onChange={(e) => setPvInvoiceRef(e.target.value)} className="vb-input" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Invoice Date</label>
                <input type="date" value={pvInvoiceDate} onChange={(e) => setPvInvoiceDate(e.target.value)} className="vb-input" />
              </div>
            </div>
            <div>
              <label className="block font-semibold mb-1">Amount to Pay (KSh)</label>
              <input type="number" min={0.01} step="any" value={pvAmountKes} onChange={(e) => setPvAmountKes(Number(e.target.value))} className="vb-input" />
              <p className="text-[11px] mt-1" style={{ color: 'var(--vb-text-muted)' }}>
                In words: <strong>{formatKesAmountInWords(pvAmountKes || 0)}</strong>
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold mb-1">Payment Method</label>
                <select value={pvMethod} onChange={(e) => setPvMethod(e.target.value as 'MPESA' | 'BANK' | 'CASH')} className="vb-input">
                  <option value="BANK">Bank Transfer</option>
                  <option value="MPESA">M-Pesa</option>
                  <option value="CASH">Cash</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">Funding Source</label>
                <select value={pvMode} onChange={(e) => setPvMode(e.target.value as 'ACCOUNT' | 'EXTERNAL')} className="vb-input">
                  <option value="ACCOUNT">Deduct Company Account</option>
                  <option value="EXTERNAL">Paid Outside System (Record Only)</option>
                </select>
              </div>
            </div>
            {pvMode === 'ACCOUNT' && (
              <div>
                <label className="block font-semibold mb-1">Company Account to Deduct</label>
                <select value={pvAccountId} onChange={(e) => setPvAccountId(e.target.value)} className="vb-input">
                  {cashAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} ({acc.code}) — Bal: {formatKes(Number(acc.balanceKes))}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label className="block font-semibold mb-1">Notes</label>
              <input type="text" value={pvNotes} onChange={(e) => setPvNotes(e.target.value)} className="vb-input" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setVoucherModalCtx(null)} className="px-4 py-2 vb-btn-secondary cursor-pointer">
                Cancel
              </button>
              <button
                type="button"
                disabled={!pvInvoiceRef.trim() || pvAmountKes <= 0 || busyKey === 'create-pv'}
                onClick={() =>
                  void runAction('create-pv', async () => {
                    const matchedFuel = fuelLogs.find((f) => f.lpoId === voucherModalCtx.lpo.id);
                    const matchedRep = repairJobs.find((r) => r.lpoId === voucherModalCtx.lpo.id);
                    await victoriaApi.createSupplyPaymentVoucher({
                      poId: voucherModalCtx.lpo.id,
                      ...(voucherModalCtx.grn ? { grnId: voucherModalCtx.grn.id } : {}),
                      ...(matchedFuel ? { fuelLogId: matchedFuel.id } : {}),
                      ...(matchedRep ? { repairJobId: matchedRep.id } : {}),
                      supplierInvoiceRef: pvInvoiceRef.trim(),
                      supplierInvoiceDate: pvInvoiceDate,
                      amountKes: pvAmountKes,
                      paymentMethod: pvMethod,
                      paymentMode: pvMode,
                      ...(pvMode === 'ACCOUNT' && pvAccountId ? { sourceAccountId: pvAccountId } : {}),
                      ...(pvNotes.trim() ? { notes: pvNotes.trim() } : {}),
                    });
                    setVoucherModalCtx(null);
                    pushToast({ tone: 'success', title: 'Payment Voucher submitted to Admin for approval' });
                  })
                }
                className="px-4 py-2 vb-btn-primary cursor-pointer"
              >
                Create Voucher &amp; Send to Admin
              </button>
            </div>
          </div>
        )}
      </ModalShell>

      {/* MODAL: PAY APPROVED VOUCHER & DEDUCT ACCOUNT */}
      <ModalShell
        open={Boolean(payVoucherTarget)}
        onClose={() => setPayVoucherTarget(null)}
        title={payVoucherTarget ? `Pay Voucher ${payVoucherTarget.voucherNumber}` : ''}
        subtitle="Deducts chosen Company Account, posts cost once only to P&L, and generates a printable Receipt."
      >
        {payVoucherTarget && (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold mb-1">Amount Paid (KSh)</label>
                <input type="number" min={0.01} step="any" value={payAmountKes} onChange={(e) => setPayAmountKes(Number(e.target.value))} className="vb-input" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Payment Date</label>
                <input type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} className="vb-input" />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold mb-1">Payment Method</label>
                <select value={payMethod} onChange={(e) => setPayMethod(e.target.value as 'MPESA' | 'BANK' | 'CASH')} className="vb-input">
                  <option value="BANK">Bank Transfer</option>
                  <option value="MPESA">M-Pesa</option>
                  <option value="CASH">Cash</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">Mode</label>
                <select value={payMode} onChange={(e) => setPayMode(e.target.value as 'ACCOUNT' | 'EXTERNAL')} className="vb-input">
                  <option value="ACCOUNT">Deduct Company Account</option>
                  <option value="EXTERNAL">Paid Outside System</option>
                </select>
              </div>
            </div>
            {payMode === 'ACCOUNT' && (
              <div>
                <label className="block font-semibold mb-1">Deduct From Account</label>
                <select value={payAccountId} onChange={(e) => setPayAccountId(e.target.value)} className="vb-input">
                  {cashAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} ({acc.code}) — Bal: {formatKes(Number(acc.balanceKes))}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label className="block font-semibold mb-1">M-Pesa / Bank / Cash Receipt Reference</label>
              <input type="text" value={payRef} onChange={(e) => setPayRef(e.target.value)} placeholder="e.g. UC84KL21 / EFT-9921" className="vb-input" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Notes</label>
              <input type="text" value={payNotes} onChange={(e) => setPayNotes(e.target.value)} className="vb-input" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setPayVoucherTarget(null)} className="px-4 py-2 vb-btn-secondary cursor-pointer">
                Cancel
              </button>
              <button
                type="button"
                disabled={!payRef.trim() || payAmountKes <= 0 || busyKey === 'pay-pv'}
                onClick={() =>
                  void runAction(
                    'pay-pv',
                    async () => {
                      const res = await victoriaApi.paySupplyPaymentVoucher(payVoucherTarget.id, {
                        amountKes: payAmountKes,
                        paymentDate: payDate,
                        paymentMethod: payMethod,
                        paymentMode: payMode,
                        ...(payMode === 'ACCOUNT' && payAccountId ? { sourceAccountId: payAccountId } : {}),
                        paymentReference: payRef.trim(),
                        ...(payNotes.trim() ? { notes: payNotes.trim() } : {}),
                      });
                      setPayVoucherTarget(null);
                      pushToast({
                        tone: 'success',
                        title: `Paid ${payVoucherTarget.voucherNumber} · Receipt ${res.receiptNumber}`,
                        description: 'Account balance and Finance Expenses updated.',
                      });
                      openDocument({ kind: 'supply_receipt', voucher: res.voucher });
                    },
                    true
                  )
                }
                className="px-4 py-2 vb-btn-primary cursor-pointer"
              >
                Confirm Payment &amp; Open Receipt
              </button>
            </div>
          </div>
        )}
      </ModalShell>

      {/* MODAL: REGISTER EQUIPMENT */}
      <ModalShell open={equipModalOpen} onClose={() => setEquipModalOpen(false)} title="Register Equipment / Machine">
        <div className="space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold mb-1">Equipment Name</label>
              <input type="text" value={eqName} onChange={(e) => setEqName(e.target.value)} placeholder="e.g. HP Office Printer, Van KDG 412Y" className="vb-input" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Category</label>
              <input type="text" value={eqCategory} onChange={(e) => setEqCategory(e.target.value)} placeholder="Electronics / Cold Room / Fleet" className="vb-input" />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold mb-1">Location</label>
              <input type="text" value={eqLocation} onChange={(e) => setEqLocation(e.target.value)} className="vb-input" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Serial No. / Plate (Optional)</label>
              <input type="text" value={eqSerial} onChange={(e) => setEqSerial(e.target.value)} className="vb-input" />
            </div>
          </div>
          <div>
            <label className="block font-semibold mb-1">Department</label>
            <select value={eqDept} onChange={(e) => setEqDept(e.target.value)} className="vb-input">
              {COMMON_DEPARTMENTS.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </div>
          <div>
            <label className="block font-semibold mb-1">Notes</label>
            <input type="text" value={eqNotes} onChange={(e) => setEqNotes(e.target.value)} className="vb-input" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setEquipModalOpen(false)} className="px-4 py-2 vb-btn-secondary cursor-pointer">
              Cancel
            </button>
            <button
              type="button"
              disabled={!eqName.trim() || !eqLocation.trim() || busyKey === 'save-eq'}
              onClick={() =>
                void runAction('save-eq', async () => {
                  const res = await victoriaApi.createSupplyEquipment({
                    name: eqName.trim(),
                    categoryName: eqCategory.trim() || 'Equipment',
                    location: eqLocation.trim(),
                    ...(eqSerial.trim() ? { serialOrReg: eqSerial.trim() } : {}),
                    department: eqDept,
                    ...(eqNotes.trim() ? { notes: eqNotes.trim() } : {}),
                  });
                  setEquipModalOpen(false);
                  setEqName('');
                  setEqSerial('');
                  pushToast({ tone: 'success', title: `Registered ${res.equipment.equipmentCode} · ${res.equipment.name}` });
                })
              }
              className="px-4 py-2 vb-btn-primary cursor-pointer"
            >
              Register (Auto Code)
            </button>
          </div>
        </div>
      </ModalShell>

      {/* MODAL: EQUIPMENT REPAIR HISTORY */}
      <ModalShell
        open={Boolean(historyEquip)}
        onClose={() => setHistoryEquip(null)}
        title={historyEquip ? `${historyEquip.equipmentCode} · ${historyEquip.name} — Repair History` : ''}
      >
        {historyEquip && (
          <div className="space-y-3 text-xs">
            {repairJobs.filter((j) => j.equipmentId === historyEquip.id).length === 0 ? (
              <p style={{ color: 'var(--vb-text-muted)' }}>No repairs recorded for {historyEquip.equipmentCode} yet.</p>
            ) : (
              repairJobs
                .filter((j) => j.equipmentId === historyEquip.id)
                .map((j) => (
                  <div key={j.id} className="p-3 rounded-xl border space-y-1" style={{ borderColor: 'var(--vb-line)' }}>
                    <div className="flex justify-between font-bold">
                      <span>{j.repairCode} · {j.repairDate.slice(0, 10)}</span>
                      <span>{formatKes(Number(j.costKes))}</span>
                    </div>
                    <p>{j.faultDescription}</p>
                    <p style={{ color: 'var(--vb-text-muted)' }}>
                      Provider: {j.vendor.name} ({j.location}) · {j.serviceDone ? 'Completed' : 'In approval'}
                    </p>
                  </div>
                ))
            )}
          </div>
        )}
      </ModalShell>

      {/* MODAL: RECORD FUEL ENTRY */}
      <ModalShell open={fuelModalOpen} onClose={() => setFuelModalOpen(false)} title="Record Fuel Entry">
        <div className="space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="font-semibold">Fuel Station / Supplier</label>
                <button
                  type="button"
                  onClick={() =>
                    openAddVendorModal((v) => {
                      setFuelVendorId(v.id);
                      setFuelLocation(v.exactLocation);
                    })
                  }
                  className="text-[11px] underline font-semibold cursor-pointer"
                  style={{ color: 'var(--vb-gold)' }}
                >
                  + Add station
                </button>
              </div>
              <select
                value={fuelVendorId}
                onChange={(e) => {
                  setFuelVendorId(e.target.value);
                  const v = activeVendors.find((x) => x.id === e.target.value);
                  if (v) setFuelLocation(v.exactLocation);
                }}
                className="vb-input"
              >
                <option value="">-- Select station --</option>
                {activeVendors.map((v) => <option key={v.id} value={v.id}>{v.name} ({v.exactLocation})</option>)}
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">Location</label>
              <input type="text" value={fuelLocation} onChange={(e) => setFuelLocation(e.target.value)} className="vb-input" />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold mb-1">Vehicle or Machine</label>
              <input type="text" value={fuelVehicle} onChange={(e) => setFuelVehicle(e.target.value)} placeholder="e.g. KDG 412Y Reefer Van" className="vb-input" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Linked Equipment (Optional)</label>
              <select value={fuelEquipId} onChange={(e) => setFuelEquipId(e.target.value)} className="vb-input">
                <option value="">-- None / Vehicle text only --</option>
                {equipment.map((eq) => <option key={eq.id} value={eq.id}>{eq.equipmentCode} · {eq.name}</option>)}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-semibold mb-1">Litres</label>
              <input type="number" min={0.1} step="any" value={fuelLitres} onChange={(e) => setFuelLitres(Number(e.target.value))} className="vb-input" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Price / Litre (KSh)</label>
              <input type="number" min={1} step="any" value={fuelPrice} onChange={(e) => setFuelPrice(Number(e.target.value))} className="vb-input" />
            </div>
            <div className="p-2.5 rounded-xl border flex flex-col justify-center" style={{ borderColor: 'var(--vb-line)' }}>
              <span className="text-[10px]" style={{ color: 'var(--vb-text-muted)' }}>Total Calculated</span>
              <strong className="text-sm tabular-nums" style={{ color: 'var(--vb-gold-bright)' }}>
                {formatKes(Number((fuelLitres * fuelPrice).toFixed(2)))}
              </strong>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-semibold mb-1">Station Receipt No.</label>
              <input type="text" value={fuelReceiptNo} onChange={(e) => setFuelReceiptNo(e.target.value)} className="vb-input" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Who Fuelled</label>
              <input type="text" value={fuelledBy} onChange={(e) => setFuelledBy(e.target.value)} className="vb-input" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Date</label>
              <input type="date" value={fuelDate} onChange={(e) => setFuelDate(e.target.value)} className="vb-input" />
            </div>
          </div>
          <div>
            <label className="block font-semibold mb-1">Department</label>
            <select value={fuelDept} onChange={(e) => setFuelDept(e.target.value)} className="vb-input">
              {COMMON_DEPARTMENTS.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </div>
          <div>
            <label className="block font-semibold mb-1">Notes</label>
            <input type="text" value={fuelNotes} onChange={(e) => setFuelNotes(e.target.value)} className="vb-input" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setFuelModalOpen(false)} className="px-4 py-2 vb-btn-secondary cursor-pointer">
              Cancel
            </button>
            <button
              type="button"
              disabled={!fuelVendorId || !fuelVehicle.trim() || !fuelReceiptNo.trim() || !fuelledBy.trim() || busyKey === 'save-fuel'}
              onClick={() =>
                void runAction('save-fuel', async () => {
                  const res = await victoriaApi.createSupplyFuelLog({
                    vendorId: fuelVendorId,
                    ...(fuelEquipId ? { equipmentId: fuelEquipId } : {}),
                    location: fuelLocation.trim() || 'Gilgil',
                    vehicleOrMachine: fuelVehicle.trim(),
                    litres: fuelLitres,
                    pricePerLitreKes: fuelPrice,
                    receiptNumber: fuelReceiptNo.trim(),
                    fuelledByName: fuelledBy.trim(),
                    fuelDate,
                    department: fuelDept,
                    ...(fuelNotes.trim() ? { notes: fuelNotes.trim() } : {}),
                  });
                  setFuelModalOpen(false);
                  pushToast({
                    tone: 'success',
                    title: `${res.fuelLog.fuelCode} logged & requisition ${res.requisition.reqNumber} created`,
                  });
                  setTab('buying');
                })
              }
              className="px-4 py-2 vb-btn-primary cursor-pointer"
            >
              Log Fuel &amp; Submit for Approval
            </button>
          </div>
        </div>
      </ModalShell>

      {/* MODAL: RECORD EQUIPMENT REPAIR */}
      <ModalShell open={repairModalOpen} onClose={() => setRepairModalOpen(false)} title="Record Equipment Repair Job">
        <div className="space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold mb-1">Equipment (Code)</label>
              <select
                value={repEquipId}
                onChange={(e) => {
                  setRepEquipId(e.target.value);
                  const eq = equipment.find((x) => x.id === e.target.value);
                  if (eq) setRepLocation(eq.location);
                }}
                className="vb-input"
              >
                <option value="">-- Select registered equipment --</option>
                {equipment.map((eq) => <option key={eq.id} value={eq.id}>{eq.equipmentCode} · {eq.name}</option>)}
              </select>
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="font-semibold">Repair Provider / Shop</label>
                <button
                  type="button"
                  onClick={() => openAddVendorModal((v) => setRepVendorId(v.id))}
                  className="text-[11px] underline font-semibold cursor-pointer"
                  style={{ color: 'var(--vb-gold)' }}
                >
                  + Add provider
                </button>
              </div>
              <select value={repVendorId} onChange={(e) => setRepVendorId(e.target.value)} className="vb-input">
                <option value="">-- Select technician / provider --</option>
                {activeVendors.map((v) => <option key={v.id} value={v.id}>{v.name} ({v.exactLocation})</option>)}
              </select>
            </div>
          </div>
          <div>
            <label className="block font-semibold mb-1">Fault Description</label>
            <input type="text" value={repFault} onChange={(e) => setRepFault(e.target.value)} placeholder="e.g. Paper pickup roller worn out" className="vb-input" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-semibold mb-1">Service Location</label>
              <input type="text" value={repLocation} onChange={(e) => setRepLocation(e.target.value)} className="vb-input" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Cost (KSh)</label>
              <input type="number" min={1} step="any" value={repCostKes} onChange={(e) => setRepCostKes(Number(e.target.value))} className="vb-input" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Quote / Receipt No.</label>
              <input type="text" value={repReceiptNo} onChange={(e) => setRepReceiptNo(e.target.value)} className="vb-input" />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold mb-1">Date</label>
              <input type="date" value={repDate} onChange={(e) => setRepDate(e.target.value)} className="vb-input" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Department</label>
              <select value={repDept} onChange={(e) => setRepDept(e.target.value)} className="vb-input">
                {COMMON_DEPARTMENTS.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setRepairModalOpen(false)} className="px-4 py-2 vb-btn-secondary cursor-pointer">
              Cancel
            </button>
            <button
              type="button"
              disabled={!repEquipId || !repVendorId || !repFault.trim() || repCostKes <= 0 || busyKey === 'save-rep'}
              onClick={() =>
                void runAction('save-rep', async () => {
                  const res = await victoriaApi.createSupplyRepairJob({
                    equipmentId: repEquipId,
                    vendorId: repVendorId,
                    faultDescription: repFault.trim(),
                    location: repLocation.trim() || 'Nakuru HQ',
                    costKes: repCostKes,
                    ...(repReceiptNo.trim() ? { receiptNumber: repReceiptNo.trim() } : {}),
                    repairDate: repDate,
                    department: repDept,
                  });
                  setRepairModalOpen(false);
                  pushToast({
                    tone: 'success',
                    title: `${res.repairJob.repairCode} logged & requisition ${res.requisition.reqNumber} submitted`,
                  });
                  setTab('buying');
                })
              }
              className="px-4 py-2 vb-btn-primary cursor-pointer"
            >
              Log Repair &amp; Submit for Approval
            </button>
          </div>
        </div>
      </ModalShell>

    </div>
  );
}

