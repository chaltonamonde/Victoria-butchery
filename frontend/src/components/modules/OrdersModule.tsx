import {
  AlertTriangle,
  ArrowRight,
  BookmarkCheck,
  Check,
  FileText,
  Lock,
  Plus,
  RotateCcw,
  Scale,
  Search,
  ShoppingCart,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useVictoriaStore } from '../../store/storeContext';
import type { Order, OrderStatus, PaymentMode } from '../../types/domain';
import {
  CUSTOMER_TYPE_OPTIONS,
  customerTypeToTier,
  formatKes,
  formatKg,
  formatNairobiTime,
  getCustomerTypeDisplay,
  getNairobiDateKey,
  isOperationalBranch,
  ORDER_STATUS_META,
  resolveOptionId,
} from '../../utils/formatters';
import { StepFlowBar, type GuidedStepItem } from '../guided/StepFlowBar';
import { EmptyState, ModalShell, StatusPill } from '../ui/MotionPrimitives';

export function OrdersModule() {
  const {
    role,
    roleMeta,
    liveUser,
    orders,
    invoices,
    deliveries,
    orderGuideItems,
    customers,
    branches,
    products,
    customerSpecialPrices,
    addCustomer,
    getCustomer,
    getBranch,
    getProduct,
    getAvailableStockKg,
    getEffectiveProductPrice,
    createOrder,
    addOrderItems,
    generateInvoiceFromOrder,
    issueCreditNote,
    cancelInvoice,
    submitInvoiceToEtims,
    advanceOrderStatus,
    recordOrderCatchWeight,
    resolveApproval,
    approvals,
    openDocument,
    guidedFocus,
    clearGuidedFocus,
    openGuidedTask,
  } = useVictoriaStore();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | OrderStatus>('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [orderMode, setOrderMode] = useState<'new' | 'add_existing'>('new');
  const [targetExistingOrderId, setTargetExistingOrderId] = useState('');

  // Invoice correction modals (Finance / Admin)
  const [creditNoteInvId, setCreditNoteInvId] = useState<string | null>(null);
  const [creditNoteAmt, setCreditNoteAmt] = useState<number>(0);
  const [creditNoteReason, setCreditNoteReason] = useState('');
  const [cancelInvId, setCancelInvId] = useState<string | null>(null);
  const [cancelInvReason, setCancelInvReason] = useState('');
  const [invModalError, setInvModalError] = useState<string | null>(null);

  // Form state
  const [customerId, setCustomerId] = useState('');
  const [branchId, setBranchId] = useState('');
  const [deliveryDate, setDeliveryDate] = useState(() => getNairobiDateKey());
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('credit');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<
    { productId: string; quantityInput: string; priceInput: string }[]
  >([{ productId: '', quantityInput: '1', priceInput: '' }]);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [quickName, setQuickName] = useState('');
  const [quickType, setQuickType] = useState('Hotel');
  const [quickLocation, setQuickLocation] = useState('');
  const [quickContact, setQuickContact] = useState('');
  const [quickPhone, setQuickPhone] = useState('');
  const [quickEmail, setQuickEmail] = useState('');
  const [quickAddress, setQuickAddress] = useState('');
  const [quickCreditDays, setQuickCreditDays] = useState('');
  const [quickCustomerError, setQuickCustomerError] = useState<string | null>(null);
  const [quickCustomerBusy, setQuickCustomerBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [orderBusy, setOrderBusy] = useState(false);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);

  // Catch-Weight modal state
  const [weighTarget, setWeighTarget] = useState<Order | null>(null);
  const [weighedMap, setWeighedMap] = useState<Record<string, number>>({});
  const [weighNotes, setWeighNotes] = useState('');
  const [weighError, setWeighError] = useState<string | null>(null);
  const [weighBusy, setWeighBusy] = useState(false);

  const isClientPortal = role === 'client';
  const isAdmin = role === 'admin';
  const isFinanceOrAdmin = role === 'finance' || role === 'admin';
  const canEditLinePrice = role === 'admin' || role === 'ops' || role === 'finance';
  const canCreate =
    roleMeta.canEditStockAndOrders || role === 'cashier' || role === 'finance' || isClientPortal;
  const sellableProducts = useMemo(
    () => products.slice().sort((a, b) => a.name.localeCompare(b.name)),
    [products]
  );
  const operationalBranches = useMemo(
    () => branches.filter(isOperationalBranch),
    [branches]
  );
  const effectiveCustomerId = isClientPortal
    ? liveUser?.customerId || customers[0]?.id || ''
    : resolveOptionId(customerId, customers);
  const preferredBranchId =
    operationalBranches.find((b) => b.code === 'GLG-MAIN' || !b.isCentralPlant)?.id ?? '';
  const effectiveBranchId = resolveOptionId(branchId || preferredBranchId, operationalBranches);
  const selectedCustomer = getCustomer(effectiveCustomerId);
  const defaultLineProductId = useMemo(() => {
    const hasConfiguredPrice = (p: (typeof sellableProducts)[number]) =>
      selectedCustomer
        ? (getEffectiveProductPrice(selectedCustomer.id, p.id) ?? 0) > 0
        : Object.values(p.tierPrices ?? {}).some((priceVal) => Number(priceVal) > 0);
    return (
      sellableProducts.find((p) => getAvailableStockKg(p.id) > 0 && hasConfiguredPrice(p))?.id ??
      sellableProducts.find(hasConfiguredPrice)?.id ??
      sellableProducts[0]?.id ??
      ''
    );
  }, [getAvailableStockKg, getEffectiveProductPrice, selectedCustomer, sellableProducts]);

  const getSuggestedPriceInfo = useCallback(
    (
      custId: string,
      prodId: string
    ): { price: number; source: 'last_charged' | 'special' | 'price_list' } | null => {
      if (!custId || !prodId) return null;
      const customerOrdersDesc = orders
        .filter((o) => o.customerId === custId && o.status !== 'cancelled')
        .slice()
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      for (const ord of customerOrdersDesc) {
        const matchingItems = ord.items.filter(
          (it) => it.productId === prodId && Number(it.unitPriceKes) > 0
        );
        if (matchingItems.length > 0) {
          const latestItem = matchingItems[matchingItems.length - 1];
          return { price: Number(latestItem.unitPriceKes), source: 'last_charged' };
        }
      }
      const special = customerSpecialPrices.find(
        (sp) =>
          sp.customerId === custId &&
          sp.productId === prodId &&
          sp.active &&
          Number(sp.unitPriceKes) > 0
      );
      if (special) {
        return { price: Number(special.unitPriceKes), source: 'special' };
      }
      const eff = getEffectiveProductPrice(custId, prodId);
      if (eff && eff > 0) {
        return { price: Number(eff), source: 'price_list' };
      }
      return null;
    },
    [customerSpecialPrices, getEffectiveProductPrice, orders]
  );

  const resolvedLines = useMemo(
    () =>
      lines.map((l) => {
        const productId = resolveOptionId(l.productId || defaultLineProductId, sellableProducts);
        const suggested = getSuggestedPriceInfo(effectiveCustomerId, productId);
        const parsedQty = Number(l.quantityInput);
        const parsedPrice = Number(l.priceInput);
        return {
          ...l,
          productId,
          suggested,
          quantityUnits: Number.isFinite(parsedQty) ? parsedQty : 0,
          unitPriceKes: Number.isFinite(parsedPrice) ? parsedPrice : 0,
        };
      }),
    [defaultLineProductId, effectiveCustomerId, getSuggestedPriceInfo, lines, sellableProducts]
  );

  const clientOpenOrders = useMemo(
    () =>
      orders.filter(
        (o) =>
          o.customerId === effectiveCustomerId &&
          (o.status === 'approved' ||
            o.status === 'packing' ||
            o.status === 'pending_credit_override')
      ),
    [effectiveCustomerId, orders]
  );

  const openCreateOrderModal = useCallback(
    (opts?: { custId?: string; mode?: 'new' | 'add_existing'; orderId?: string }) => {
      const nextCustId = opts?.custId ?? effectiveCustomerId;
      const prodId = defaultLineProductId;
      const sug = getSuggestedPriceInfo(nextCustId, prodId);
      setFormError(null);
      setQuickAddOpen(false);
      setQuickCustomerError(null);
      if (opts?.custId !== undefined) setCustomerId(opts.custId);
      setOrderMode(opts?.mode ?? 'new');
      setTargetExistingOrderId(opts?.orderId ?? '');
      setLines([
        {
          productId: prodId,
          quantityInput: '1',
          priceInput: sug ? String(sug.price) : '',
        },
      ]);
      setCreateOpen(true);
    },
    [defaultLineProductId, effectiveCustomerId, getSuggestedPriceInfo]
  );

  const customerGuide = useMemo(
    () => orderGuideItems.filter((g) => g.customerId === effectiveCustomerId),
    [effectiveCustomerId, orderGuideItems]
  );
  const lastOrderForCustomer = useMemo(
    () =>
      orders.find(
        (o) => o.customerId === effectiveCustomerId && o.status !== 'cancelled' && o.items.length > 0
      ),
    [effectiveCustomerId, orders]
  );

  const openWeighModal = (ord: Order) => {
    setWeighError(null);
    const map: Record<string, number> = {};
    ord.items.forEach((it, idx) => {
      map[it.id ?? `${it.productId}-${idx}`] = it.actualWeightKg ?? it.weightKg;
    });
    setWeighedMap(map);
    setWeighNotes(ord.notes ?? '');
    setWeighTarget(ord);
  };

  const ordersToWeigh = useMemo(
    () => orders.filter((o) => o.status === 'approved' && !o.catchWeightRecordedAt),
    [orders]
  );
  const ordersReadyForTruck = useMemo(
    () =>
      orders.filter(
        (o) => o.status === 'packing' && !deliveries.some((d) => d.orderId === o.id)
      ),
    [deliveries, orders]
  );
  const trucksInTransitCount = useMemo(
    () => deliveries.filter((d) => d.status === 'in_transit').length,
    [deliveries]
  );

  useEffect(() => {
    if (!guidedFocus) return;
    const section = guidedFocus.section;
    if (section !== 'new_order' && section !== 'weigh_order') return;
    const refId = guidedFocus.referenceId;
    const timer = window.setTimeout(() => {
      if (section === 'new_order' && canCreate) {
        openCreateOrderModal();
      } else if (section === 'weigh_order') {
        const target =
          (refId ? orders.find((o) => o.id === refId) : undefined) ?? ordersToWeigh[0];
        if (target) {
          setWeighError(null);
          const map: Record<string, number> = {};
          target.items.forEach((it, idx) => {
            map[it.id ?? `${it.productId}-${idx}`] = it.actualWeightKg ?? it.weightKg;
          });
          setWeighedMap(map);
          setWeighNotes(target.notes ?? '');
          setWeighTarget(target);
        }
      }
      clearGuidedFocus();
    }, 60);
    return () => window.clearTimeout(timer);
  }, [canCreate, clearGuidedFocus, guidedFocus, openCreateOrderModal, orders, ordersToWeigh]);

  const orderSteps: GuidedStepItem[] = useMemo(() => {
    const hasOrders = orders.length > 0;
    const hasDeliveries = deliveries.length > 0;
    return [
      {
        stepNumber: 1,
        title: 'Take customer order',
        description: `${orders.length} order${orders.length === 1 ? '' : 's'} on file`,
        status: !hasOrders ? 'current' : 'done',
        actionLabel: canCreate ? 'New Customer Order' : undefined,
        onAction: canCreate
          ? () => openCreateOrderModal()
          : undefined,
      },
      {
        stepNumber: 2,
        title: 'Enter scale weight',
        description:
          ordersToWeigh.length > 0
            ? `${ordersToWeigh.length} order waiting for scale weight`
            : 'All approved orders weighed',
        status: !hasOrders
          ? 'locked'
          : ordersToWeigh.length > 0
            ? 'current'
            : 'done',
        lockReason: !hasOrders ? 'Create a customer order in Step 1 first.' : undefined,
        actionLabel: ordersToWeigh.length > 0 && canCreate ? 'Weigh & pack order' : undefined,
        onAction:
          ordersToWeigh.length > 0 && canCreate
            ? () => openWeighModal(ordersToWeigh[0])
            : undefined,
      },
      {
        stepNumber: 3,
        title: 'Send truck',
        description:
          ordersReadyForTruck.length > 0
            ? `${ordersReadyForTruck.length} packed order ready for a truck`
            : 'No packed orders waiting for a truck',
        status:
          !hasOrders || (ordersToWeigh.length > 0 && ordersReadyForTruck.length === 0 && !hasDeliveries)
            ? 'locked'
            : ordersReadyForTruck.length > 0
              ? 'current'
              : hasDeliveries
                ? 'done'
                : 'next',
        lockReason:
          !hasOrders
            ? 'Take a customer order first.'
            : 'Enter scale weight in Step 2 before assigning a truck.',
        actionLabel:
          ordersReadyForTruck.length > 0 ? 'Assign delivery truck' : undefined,
        onAction:
          ordersReadyForTruck.length > 0
            ? () => openGuidedTask('deliveries', 'assign_truck', ordersReadyForTruck[0].id)
            : undefined,
      },
      {
        stepNumber: 4,
        title: 'Confirm delivery',
        description:
          trucksInTransitCount > 0
            ? `${trucksInTransitCount} truck on the road waiting customer sign-off`
            : 'Track trucks until customer signs',
        status: !hasDeliveries
          ? 'locked'
          : trucksInTransitCount > 0
            ? 'current'
            : 'done',
        lockReason: !hasDeliveries ? 'Send a truck in Step 3 first.' : undefined,
        actionLabel: trucksInTransitCount > 0 ? 'Track trucks' : undefined,
        onAction:
          trucksInTransitCount > 0
            ? () => openGuidedTask('deliveries', 'confirm_delivery')
            : undefined,
      },
    ];
  }, [
    canCreate,
    deliveries.length,
    openGuidedTask,
    orders.length,
    ordersReadyForTruck,
    ordersToWeigh,
    trucksInTransitCount,
    openCreateOrderModal,
  ]);

  const handleSaveCatchWeight = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!weighTarget || weighBusy) return;
    setWeighError(null);
    setWeighBusy(true);
    try {
      const res = await recordOrderCatchWeight({
        orderId: weighTarget.id,
        lines: weighTarget.items.map((it, idx) => ({
          orderItemId: it.id,
          productId: it.productId,
          actualWeightKg: Number(weighedMap[it.id ?? `${it.productId}-${idx}`] ?? it.weightKg),
        })),
        notes: weighNotes,
      });
      if (!res.ok) {
        setWeighError(res.message);
        return;
      }
      setWeighTarget(null);
    } finally {
      setWeighBusy(false);
    }
  };

  const previewTotals = useMemo(() => {
    let subtotal = 0;
    let vat = 0;
    let totalKg = 0;
    for (const line of resolvedLines) {
      const prod = getProduct(line.productId);
      if (!prod || !(line.quantityUnits > 0)) continue;
      const unitPrice = line.unitPriceKes > 0 ? line.unitPriceKes : 0;
      const lineTotal = Number((unitPrice * line.quantityUnits).toFixed(2));
      subtotal = Number((subtotal + lineTotal).toFixed(2));
      totalKg = Number((totalKg + line.quantityUnits * prod.unitWeightKg).toFixed(3));
      if (prod.taxCategory === 'VAT_16' && lineTotal > 0) {
        vat = Number((vat + Math.round(lineTotal * 0.16)).toFixed(2));
      }
    }
    return { subtotal, vat, total: Number((subtotal + vat).toFixed(2)), totalKg };
  }, [getProduct, resolvedLines]);

  const filteredOrders = useMemo(() => {
    return orders.filter((ord) => {
      if (statusFilter !== 'all' && ord.status !== statusFilter) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      const cust = getCustomer(ord.customerId);
      return (
        ord.orderNumber.toLowerCase().includes(q) ||
        (cust?.name.toLowerCase().includes(q) ?? false) ||
        (cust?.city.toLowerCase().includes(q) ?? false)
      );
    });
  }, [getCustomer, orders, search, statusFilter]);

  const handleInlineCreateCustomer = async () => {
    if (quickCustomerBusy) return;
    setQuickCustomerError(null);
    if (quickName.trim().length < 2) {
      setQuickCustomerError('Name: Enter customer name (at least 2 characters).');
      return;
    }
    const parsedCreditDays =
      quickCreditDays.trim() === '' ? null : Number(quickCreditDays.trim());
    if (
      parsedCreditDays !== null &&
      (!Number.isInteger(parsedCreditDays) || parsedCreditDays < 0 || parsedCreditDays > 365)
    ) {
      setQuickCustomerError('Credit Days: Enter a whole number between 0 and 365 (or leave blank).');
      return;
    }

    setQuickCustomerBusy(true);
    try {
      const res = await addCustomer({
        name: quickName.trim(),
        customerType: quickType,
        tier: customerTypeToTier(quickType),
        location: quickLocation.trim(),
        contactPerson: quickContact.trim(),
        phone: quickPhone.trim(),
        email: quickEmail.trim() || undefined,
        deliveryAddress: quickAddress.trim(),
        route: quickAddress.trim() || quickLocation.trim(),
        branchId: effectiveBranchId,
        paymentTermsDays: parsedCreditDays,
        creditLimit: 0,
      });
      if (!res.ok) {
        setQuickCustomerError(res.message);
        return;
      }
      const nextCustId = res.customer?.id ?? '';
      if (nextCustId) {
        setCustomerId(nextCustId);
        setOrderMode('new');
        setTargetExistingOrderId('');
        setLines((prev) =>
          prev.map((l) => {
            const pId = resolveOptionId(l.productId || defaultLineProductId, sellableProducts);
            const sug = getSuggestedPriceInfo(nextCustId, pId);
            return {
              ...l,
              priceInput: sug ? String(sug.price) : l.priceInput,
            };
          })
        );
      }
      setQuickAddOpen(false);
      setQuickName('');
      setQuickLocation('');
      setQuickContact('');
      setQuickPhone('');
      setQuickEmail('');
      setQuickAddress('');
      setQuickCreditDays('');
    } finally {
      setQuickCustomerBusy(false);
    }
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (orderBusy) return;
    setFormError(null);

    if (!effectiveCustomerId || !selectedCustomer) {
      setFormError(
        customers.length === 0
          ? 'Customer: No customers exist yet. Click "+ Add new customer" above to add one.'
          : 'Customer: Please select a customer before submitting.'
      );
      return;
    }
    if (!effectiveBranchId) {
      setFormError('Dispatch Branch: Please select an active dispatch branch.');
      return;
    }
    if (!deliveryDate) {
      setFormError('Delivery Date: Please choose a valid delivery date.');
      return;
    }
    if (resolvedLines.length === 0 || resolvedLines.some((line) => !line.productId)) {
      setFormError('Order Items: Please choose a valid product for every line.');
      return;
    }
    const invalidQtyIndex = resolvedLines.findIndex(
      (line) => !Number.isFinite(line.quantityUnits) || line.quantityUnits <= 0
    );
    if (invalidQtyIndex >= 0) {
      setFormError(
        `Line ${invalidQtyIndex + 1} Quantity: Enter a positive quantity above 0 (decimals allowed).`
      );
      return;
    }

    const invalidPriceIndex = resolvedLines.findIndex(
      (line) => !Number.isFinite(line.unitPriceKes) || line.unitPriceKes <= 0
    );
    if (invalidPriceIndex >= 0) {
      const badProd = getProduct(resolvedLines[invalidPriceIndex].productId);
      setFormError(
        canEditLinePrice
          ? `Line ${invalidPriceIndex + 1} Price per ${badProd?.unit ?? 'kg'} (${badProd?.name ?? 'Product'}): Enter a price above 0 (cannot sell as KES 0).`
          : `Line ${invalidPriceIndex + 1} (${badProd?.name ?? 'Product'}): No selling price is set yet. Admin, Manager, or Finance must set a price first.`
      );
      return;
    }

    const apiLines = resolvedLines.map((line) => ({
      productId: line.productId,
      quantityUnits: Number(line.quantityUnits),
      ...(canEditLinePrice ? { unitPriceKes: Number(line.unitPriceKes) } : {}),
    }));

    setOrderBusy(true);
    try {
      const res =
        orderMode === 'add_existing' && targetExistingOrderId
          ? await addOrderItems({
            orderId: targetExistingOrderId,
            lines: apiLines,
            notes: notes.trim() || undefined,
          })
          : await createOrder({
            customerId: effectiveCustomerId,
            branchId: effectiveBranchId,
            deliveryDate,
            paymentMode,
            notes,
            lines: apiLines,
          });
      if (!res.ok) {
        setFormError(res.message);
        return;
      }
      setCreateOpen(false);
      setOrderMode('new');
      setTargetExistingOrderId('');
      setNotes('');
      const resetSug = getSuggestedPriceInfo(effectiveCustomerId, defaultLineProductId);
      setLines([
        {
          productId: defaultLineProductId,
          quantityInput: '1',
          priceInput: resetSug ? String(resetSug.price) : '',
        },
      ]);
    } finally {
      setOrderBusy(false);
    }
  };

  const creditGuardState = (() => {
    if (!selectedCustomer || paymentMode !== 'credit') return null;
    if (selectedCustomer.overdueDays > 30 && selectedCustomer.currentBalance > 0) {
      return {
        tone: 'danger' as const,
        label: `HARD BLOCK: ${selectedCustomer.overdueDays} days overdue (>30-day limit). Switch to M-Pesa/Cash or settle overdue invoices.`,
      };
    }
    const projected = selectedCustomer.currentBalance + previewTotals.total;
    if (projected > selectedCustomer.creditLimit) {
      return {
        tone: 'warning' as const,
        label: `Soft Block: Projected ${formatKes(projected)} exceeds ${formatKes(
          selectedCustomer.creditLimit
        )} limit. Order will reserve stock & wait for Finance Override.`,
      };
    }
    return {
      tone: 'success' as const,
      label: `Credit Clear: Headroom remaining ${formatKes(
        selectedCustomer.creditLimit - projected
      )} after this order.`,
    };
  })();

  return (
    <div className="space-y-6">
      <StepFlowBar
        heading="Customer Order to Delivery Steps"
        subheading="Follow steps 1 to 4 from taking an order to confirming the customer signed."
        steps={orderSteps}
      />

      {/* Header Bar */}
      <div className="vb-card rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <div className="relative flex-1 min-w-[220px] max-w-lg">
            <Search
              className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2"
              style={{ color: 'var(--vb-text-soft)' }}
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search order #, Naivas, Quickmart, Nakuru..."
              className="w-full pl-10 pr-4 py-2 rounded-xl border text-sm focus:outline-none"
              style={{
                backgroundColor: 'var(--vb-bg-elevated)',
                borderColor: 'var(--vb-line)',
                color: 'var(--vb-text)',
              }}
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | OrderStatus)}
            className="px-3 py-2 rounded-xl border text-xs font-semibold cursor-pointer"
            style={{
              backgroundColor: 'var(--vb-bg-elevated)',
              borderColor: 'var(--vb-line)',
              color: 'var(--vb-text)',
            }}
          >
            <option value="all">All Orders ({orders.length})</option>
            <option value="pending_credit_override">Waiting Credit Approval</option>
            <option value="approved">Approved</option>
            <option value="packing">Ready for Dispatch</option>
            <option value="dispatched">On the Way</option>
            <option value="delivered">Delivered</option>
          </select>
        </div>

        <div className="flex items-center gap-3">
          {!canCreate && (
            <StatusPill label="Read-Only for Finance Role" tone="info" />
          )}
          <button
            type="button"
            disabled={!canCreate}
            onClick={() => openCreateOrderModal()}
            className="px-4 py-2.5 text-xs vb-btn-primary inline-flex items-center gap-2 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <Plus className="w-4 h-4" />
            New Order
          </button>
        </div>
      </div>

      {/* Orders List */}
      {filteredOrders.length === 0 ? (
        <EmptyState
          icon={ShoppingCart}
          title="No matching orders found"
          description="Try clearing your search filter or create a new customer order using tier-specific pricing."
          action={
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setStatusFilter('all');
              }}
              className="px-4 py-2 rounded-xl text-xs font-semibold border cursor-pointer"
              style={{ borderColor: 'var(--vb-line-gold)', color: 'var(--vb-gold)' }}
            >
              Reset Filters
            </button>
          }
        />
      ) : (
        <div className="space-y-4">
          {filteredOrders.map((ord) => {
            const cust = getCustomer(ord.customerId);
            const branch = getBranch(ord.branchId);
            const statusMeta = ORDER_STATUS_META[ord.status];
            const matchingApproval = approvals.find(
              (a) => a.referenceId === ord.id && a.status === 'pending'
            );

            return (
              <div
                key={ord.id}
                className="vb-card vb-card-interactive rounded-2xl p-5 space-y-4"
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display text-lg font-bold">{ord.orderNumber}</span>
                      <StatusPill label={statusMeta.label} tone={statusMeta.tone} />
                      {cust && (
                        <StatusPill label={getCustomerTypeDisplay(cust)} tone="gold" />
                      )}
                      {ord.etimsControlCode && (
                        <span
                          className="text-[10px] font-mono px-2 py-0.5 rounded border"
                          style={{
                            borderColor: 'var(--vb-line)',
                            color: 'var(--vb-text-soft)',
                          }}
                        >
                          {ord.etimsControlCode}
                        </span>
                      )}
                    </div>
                    <p className="text-sm font-semibold">
                      {cust?.name} ·{' '}
                      <span style={{ color: 'var(--vb-text-muted)' }}>
                        {branch?.name} · Delivery {ord.deliveryDate}
                      </span>
                    </p>
                    <p className="text-xs" style={{ color: 'var(--vb-text-soft)' }}>
                      Created {formatNairobiTime(ord.createdAt)} by {ord.createdByName} · Payment:{' '}
                      {ord.paymentMode.toUpperCase()}
                      {ord.notes ? ` · ${ord.notes}` : ''}
                    </p>
                  </div>

                  <div className="text-left lg:text-right shrink-0">
                    <p className="font-display text-2xl font-bold tabular-nums" style={{ color: 'var(--vb-gold)' }}>
                      {formatKes(ord.totalKes)}
                    </p>
                    <p className="text-xs tabular-nums" style={{ color: 'var(--vb-text-muted)' }}>
                      Subtotal {formatKes(ord.subtotalKes)} · VAT {formatKes(ord.vatKes)} ·{' '}
                      {formatKg(ord.items.reduce((s, i) => s + i.weightKg, 0))}
                    </p>
                  </div>
                </div>

                {ord.creditFlagReason && (
                  <div
                    className="p-3 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2"
                    style={{
                      backgroundColor: 'var(--vb-warning-soft)',
                      borderColor: 'rgba(234, 179, 73, 0.38)',
                      color: 'var(--vb-warning)',
                    }}
                  >
                    <span className="flex items-center gap-2 font-medium">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      {ord.creditFlagReason}
                    </span>
                    {matchingApproval && (role === 'finance' || role === 'admin') && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={actionBusyId === matchingApproval.id}
                          onClick={async () => {
                            setActionBusyId(matchingApproval.id);
                            try {
                              await resolveApproval(matchingApproval.id, 'approved');
                            } finally {
                              setActionBusyId(null);
                            }
                          }}
                          className="px-3.5 py-1 rounded-full text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
                          style={{
                            backgroundColor: 'var(--vb-success-soft)',
                            color: 'var(--vb-success)',
                            border: '1px solid var(--vb-success)',
                          }}
                        >
                          <Check className="w-3.5 h-3.5" />
                          Approve Credit Override
                        </button>
                        <button
                          type="button"
                          disabled={actionBusyId === matchingApproval.id}
                          onClick={async () => {
                            setActionBusyId(matchingApproval.id);
                            try {
                              await resolveApproval(matchingApproval.id, 'rejected');
                            } finally {
                              setActionBusyId(null);
                            }
                          }}
                          className="px-3.5 py-1 rounded-full text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
                          style={{
                            backgroundColor: 'var(--vb-danger-soft)',
                            color: 'var(--vb-danger)',
                            border: '1px solid var(--vb-danger)',
                          }}
                        >
                          <X className="w-3.5 h-3.5" />
                          Reject
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Order Line Items */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {ord.items.map((item, idx) => {
                    const prod = getProduct(item.productId);
                    return (
                      <div
                        key={item.id ?? `${item.productId}-${idx}`}
                        className="p-2.5 rounded-xl border flex items-center gap-3 text-xs"
                        style={{
                          backgroundColor: 'var(--vb-bg-elevated)',
                          borderColor: item.isAddition ? 'var(--vb-line-gold)' : 'var(--vb-line)',
                        }}
                      >
                        {prod && (
                          <img
                            src={prod.imageUrl}
                            alt={prod.name}
                            className="w-11 h-11 rounded-lg object-cover shrink-0 border"
                            style={{ borderColor: 'var(--vb-line-gold)' }}
                          />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="font-semibold truncate">{prod?.name}</p>
                            {item.isAddition && (
                              <span
                                className="text-[9px] font-bold px-1.5 py-0.5 rounded-full uppercase"
                                style={{
                                  backgroundColor: 'var(--vb-accent-soft)',
                                  color: 'var(--vb-accent-strong)',
                                }}
                              >
                                Added {item.addedAt ? formatNairobiTime(item.addedAt) : ''}
                                {item.addedByName ? ` · ${item.addedByName}` : ''}
                              </span>
                            )}
                          </div>
                          <p style={{ color: 'var(--vb-text-muted)' }}>
                            {item.quantityUnits} {item.unit ?? prod?.unit} ({formatKg(item.weightKg)}) @{' '}
                            {formatKes(item.unitPriceKes)}
                          </p>
                          {item.orderedWeightKg !== undefined &&
                            item.actualWeightKg !== undefined &&
                            Math.abs(item.actualWeightKg - item.orderedWeightKg) > 0.05 && (
                              <p className="text-[10px] font-mono" style={{ color: 'var(--vb-accent-strong)' }}>
                                Ordered {formatKg(item.orderedWeightKg)} → Scale{' '}
                                {item.actualWeightKg - item.orderedWeightKg > 0 ? '+' : ''}
                                {(item.actualWeightKg - item.orderedWeightKg).toFixed(1)} kg
                              </p>
                            )}
                          <p className="font-semibold tabular-nums" style={{ color: 'var(--vb-gold)' }}>
                            {formatKes(item.lineTotalKes)}
                            {item.vatKes > 0 ? ` (+${formatKes(item.vatKes)} VAT)` : ''}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Linked Formal Invoices for This Order */}
                {(() => {
                  const ordInvoices = invoices.filter((inv) => inv.orderId === ord.id);
                  const hasActiveInv = ordInvoices.some((inv) => inv.status !== 'CANCELLED');
                  const hasUnbilledItems = ord.items.some((it) => !it.invoiceLine);
                  const canAddToThisOrder =
                    canCreate &&
                    (ord.status === 'approved' ||
                      ord.status === 'packing' ||
                      ord.status === 'pending_credit_override');

                  return (
                    <>
                      {ordInvoices.length > 0 && (
                        <div className="space-y-2 pt-2">
                          {ordInvoices.map((inv) => (
                            <div
                              key={inv.id}
                              className="p-2.5 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-xs"
                              style={{
                                backgroundColor: 'var(--vb-bg-elevated)',
                                borderColor:
                                  inv.status === 'CANCELLED'
                                    ? 'var(--vb-danger)'
                                    : inv.status === 'PAID'
                                      ? 'rgba(20,122,80,0.4)'
                                      : 'var(--vb-line-gold)',
                              }}
                            >
                              <div className="space-y-0.5">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-mono font-bold">{inv.invoiceNumber}</span>
                                  {inv.isSupplementary && (
                                    <StatusPill label="Supplementary" tone="gold" />
                                  )}
                                  <StatusPill
                                    label={inv.status}
                                    tone={
                                      inv.status === 'PAID'
                                        ? 'success'
                                        : inv.status === 'CANCELLED'
                                          ? 'danger'
                                          : inv.status === 'PARTIALLY_PAID'
                                            ? 'info'
                                            : 'warning'
                                    }
                                  />
                                  {inv.etimsStatus && (
                                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded border" style={{ borderColor: 'var(--vb-line)' }}>
                                      eTIMS: {inv.etimsStatus}
                                    </span>
                                  )}
                                </div>
                                <p style={{ color: 'var(--vb-text-muted)' }}>
                                  Issued {String(inv.issueDate).slice(0, 10)} · Due{' '}
                                  <strong>{String(inv.dueDate).slice(0, 10)}</strong> ({inv.paymentTermsDays}d terms) · Total{' '}
                                  <strong>{formatKes(inv.totalKes)}</strong> · Open{' '}
                                  <strong>{formatKes(inv.remainingBalanceKes)}</strong>
                                  {inv.cancellationReason ? ` · Cancelled: ${inv.cancellationReason}` : ''}
                                </p>
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    openDocument({
                                      kind: 'invoice',
                                      orderId: ord.id,
                                      invoiceId: inv.id,
                                    })
                                  }
                                  className="px-2.5 py-1 text-[11px] vb-btn-secondary inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <FileText className="w-3 h-3" /> Print / PDF
                                </button>
                                {isFinanceOrAdmin && inv.status !== 'CANCELLED' && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => void submitInvoiceToEtims(inv.id)}
                                      className="px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer"
                                      style={{ borderColor: 'var(--vb-line-gold)', color: 'var(--vb-gold)' }}
                                    >
                                      Sync eTIMS
                                    </button>
                                    {inv.remainingBalanceKes > 0 && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setInvModalError(null);
                                          setCreditNoteInvId(inv.id);
                                          setCreditNoteAmt(inv.remainingBalanceKes);
                                          setCreditNoteReason('');
                                        }}
                                        className="px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer"
                                        style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text)' }}
                                      >
                                        Credit Note
                                      </button>
                                    )}
                                    {inv.paidKes <= 0 && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setInvModalError(null);
                                          setCancelInvId(inv.id);
                                          setCancelInvReason('');
                                        }}
                                        className="px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer"
                                        style={{ borderColor: 'var(--vb-danger)', color: 'var(--vb-danger)' }}
                                      >
                                        Cancel
                                      </button>
                                    )}
                                  </>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Operational & Document Actions */}
                      <div
                        className="pt-3 border-t flex flex-wrap items-center justify-between gap-2"
                        style={{ borderColor: 'var(--vb-line)' }}
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          {isFinanceOrAdmin && hasUnbilledItems && ord.status !== 'cancelled' && (
                            <button
                              type="button"
                              disabled={actionBusyId === ord.id}
                              onClick={async () => {
                                setActionBusyId(ord.id);
                                try {
                                  const res = await generateInvoiceFromOrder(ord.id);
                                  if (res.ok && res.invoice) {
                                    openDocument({
                                      kind: 'invoice',
                                      orderId: ord.id,
                                      invoiceId: res.invoice.id,
                                    });
                                  }
                                } finally {
                                  setActionBusyId(null);
                                }
                              }}
                              className="px-3.5 py-1.5 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                            >
                              <FileText className="w-3.5 h-3.5" />
                              {hasActiveInv ? 'Issue Supplementary Invoice' : 'Generate & Print Invoice'}
                            </button>
                          )}

                          {canAddToThisOrder && (
                            <button
                              type="button"
                              onClick={() =>
                                openCreateOrderModal({
                                  custId: ord.customerId,
                                  mode: 'add_existing',
                                  orderId: ord.id,
                                })
                              }
                              className="px-3.5 py-1.5 text-xs vb-btn-secondary inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              Add Items to Order
                            </button>
                          )}

                          {!hasActiveInv && (
                            <button
                              type="button"
                              onClick={() => openDocument({ kind: 'invoice', orderId: ord.id })}
                              className="px-3.5 py-1.5 text-xs vb-btn-secondary inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <FileText className="w-3.5 h-3.5" />
                              Preview Order Sheet
                            </button>
                          )}
                        </div>

                        {roleMeta.canEditStockAndOrders && ord.status !== 'delivered' && ord.status !== 'cancelled' && (
                          <div className="flex flex-wrap gap-2">
                            {(ord.status === 'approved' || ord.status === 'packing') && (
                              <button
                                type="button"
                                onClick={() => openWeighModal(ord)}
                                className="px-3.5 py-1.5 text-xs vb-btn-secondary inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <Scale className="w-3.5 h-3.5" />
                                {ord.catchWeightRecordedAt ? 'Update Scale Weight' : 'Enter Scale Weight'}
                              </button>
                            )}
                            {ord.status === 'approved' && (
                              <button
                                type="button"
                                disabled={actionBusyId === ord.id}
                                onClick={async () => {
                                  setActionBusyId(ord.id);
                                  try {
                                    await advanceOrderStatus(ord.id, 'packing');
                                  } finally {
                                    setActionBusyId(null);
                                  }
                                }}
                                className="px-3.5 py-1.5 text-xs vb-btn-secondary inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                              >
                                Mark Ready
                                <ArrowRight className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {(ord.status === 'approved' || ord.status === 'packing') && (
                              <button
                                type="button"
                                disabled={actionBusyId === ord.id}
                                onClick={async () => {
                                  setActionBusyId(ord.id);
                                  try {
                                    await advanceOrderStatus(ord.id, 'dispatched');
                                  } finally {
                                    setActionBusyId(null);
                                  }
                                }}
                                className="px-4 py-1.5 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                              >
                                Send Order &amp; Make Invoice
                                <ArrowRight className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {ord.status === 'dispatched' && (
                              <button
                                type="button"
                                disabled={actionBusyId === ord.id}
                                onClick={async () => {
                                  setActionBusyId(ord.id);
                                  try {
                                    await advanceOrderStatus(ord.id, 'delivered');
                                  } finally {
                                    setActionBusyId(null);
                                  }
                                }}
                                className="px-3.5 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                                style={{
                                  backgroundColor: 'var(--vb-success-soft)',
                                  color: 'var(--vb-success)',
                                  border: '1px solid var(--vb-success)',
                                }}
                              >
                                <Check className="w-3.5 h-3.5" />
                                Confirm Delivered
                              </button>
                            )}
                            {(ord.status === 'pending_credit_override' ||
                              ord.status === 'approved' ||
                              ord.status === 'packing') && (
                                <button
                                  type="button"
                                  disabled={actionBusyId === ord.id}
                                  onClick={async () => {
                                    if (
                                      typeof window !== 'undefined' &&
                                      !window.confirm(
                                        `Cancel order ${ord.orderNumber} and release its reserved stock back to store?`
                                      )
                                    ) {
                                      return;
                                    }
                                    setActionBusyId(ord.id);
                                    try {
                                      await advanceOrderStatus(ord.id, 'cancelled');
                                    } finally {
                                      setActionBusyId(null);
                                    }
                                  }}
                                  className="px-3.5 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                                  style={{
                                    backgroundColor: 'var(--vb-danger-soft)',
                                    color: 'var(--vb-danger)',
                                    border: '1px solid var(--vb-danger)',
                                  }}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  Cancel Order
                                </button>
                              )}
                          </div>
                        )}
                      </div>
                    </>
                  );
                })()}
              </div>
            );
          })}
        </div>
      )}

      {/* Create Order Modal */}
      <ModalShell
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Customer Order"
        subtitle="Pre-fills last customer price or standard price list, checks stock, and recalculates totals."
      >
        <form onSubmit={handleSubmitOrder} noValidate className="space-y-4">
          {formError && (
            <div
              className="p-3 rounded-xl border text-xs font-medium flex items-start gap-2"
              style={{
                backgroundColor: 'var(--vb-danger-soft)',
                borderColor: 'var(--vb-danger)',
                color: 'var(--vb-danger)',
              }}
            >
              <Lock className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{formError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {!isClientPortal ? (
              <div className={quickAddOpen ? 'sm:col-span-2' : ''}>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="block text-xs font-semibold">Customer</label>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => {
                        setQuickCustomerError(null);
                        setQuickAddOpen((prev) => !prev);
                      }}
                      className="text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                      style={{ color: 'var(--vb-gold)' }}
                    >
                      <UserPlus className="w-3 h-3" />
                      {quickAddOpen ? 'Close New Customer' : '+ Add new customer'}
                    </button>
                  )}
                </div>

                {customers.length === 0 ? (
                  <div
                    className="px-3 py-2.5 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2"
                    style={{
                      backgroundColor: 'var(--vb-warning-soft)',
                      borderColor: 'var(--vb-gold)',
                      color: 'var(--vb-text)',
                    }}
                  >
                    <span>No customers added yet. Add a customer without losing this order.</span>
                    {isAdmin && !quickAddOpen && (
                      <button
                        type="button"
                        onClick={() => {
                          setQuickCustomerError(null);
                          setQuickAddOpen(true);
                        }}
                        className="px-2.5 py-1 rounded-lg font-semibold cursor-pointer"
                        style={{
                          backgroundColor: 'var(--vb-gold)',
                          color: '#1b140d',
                        }}
                      >
                        + Add new customer
                      </button>
                    )}
                  </div>
                ) : (
                  <select
                    value={effectiveCustomerId}
                    onChange={(e) => {
                      const nextCustId = e.target.value;
                      setCustomerId(nextCustId);
                      setOrderMode('new');
                      setTargetExistingOrderId('');
                      setLines((prev) =>
                        prev.map((l) => {
                          const pId = resolveOptionId(
                            l.productId || defaultLineProductId,
                            sellableProducts
                          );
                          const sug = getSuggestedPriceInfo(nextCustId, pId);
                          return {
                            ...l,
                            priceInput: sug ? String(sug.price) : '',
                          };
                        })
                      );
                    }}
                    className="w-full px-3 py-2 rounded-xl border text-sm"
                    style={{
                      backgroundColor: 'var(--vb-bg-elevated)',
                      borderColor: 'var(--vb-line)',
                      color: 'var(--vb-text)',
                    }}
                  >
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({getCustomerTypeDisplay(c)}{c.city ? ` · ${c.city}` : ''})
                      </option>
                    ))}
                  </select>
                )}

                {quickAddOpen && isAdmin && (
                  <div
                    className="mt-2.5 p-3.5 rounded-xl border space-y-3"
                    style={{
                      backgroundColor: 'var(--vb-bg-elevated)',
                      borderColor: 'var(--vb-line-gold)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold" style={{ color: 'var(--vb-gold)' }}>
                        Quick Add Customer (Keeps Current Order Lines)
                      </p>
                      <button
                        type="button"
                        onClick={() => setQuickAddOpen(false)}
                        className="text-[11px] cursor-pointer"
                        style={{ color: 'var(--vb-text-muted)' }}
                      >
                        Cancel
                      </button>
                    </div>
                    {quickCustomerError && (
                      <div
                        className="p-2.5 rounded-lg border text-xs"
                        style={{
                          backgroundColor: 'var(--vb-danger-soft)',
                          borderColor: 'var(--vb-danger)',
                          color: 'var(--vb-danger)',
                        }}
                      >
                        {quickCustomerError}
                      </div>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                      <div>
                        <label className="block font-semibold mb-1">
                          Name <span style={{ color: 'var(--vb-danger)' }}>*</span>
                        </label>
                        <input
                          type="text"
                          value={quickName}
                          onChange={(e) => setQuickName(e.target.value)}
                          placeholder="e.g. Savannah Hotel"
                          className="w-full vb-input text-xs"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold mb-1">
                          Type <span style={{ color: 'var(--vb-danger)' }}>*</span>
                        </label>
                        <select
                          value={quickType}
                          onChange={(e) => setQuickType(e.target.value)}
                          className="w-full vb-input text-xs"
                        >
                          {CUSTOMER_TYPE_OPTIONS.map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block font-semibold mb-1">Location (Optional)</label>
                        <input
                          type="text"
                          value={quickLocation}
                          onChange={(e) => setQuickLocation(e.target.value)}
                          placeholder="e.g. Nairobi / Gilgil"
                          className="w-full vb-input text-xs"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold mb-1">Contact Person (Optional)</label>
                        <input
                          type="text"
                          value={quickContact}
                          onChange={(e) => setQuickContact(e.target.value)}
                          placeholder="Buyer / Chef name"
                          className="w-full vb-input text-xs"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold mb-1">Phone (Optional)</label>
                        <input
                          type="text"
                          value={quickPhone}
                          onChange={(e) => setQuickPhone(e.target.value)}
                          placeholder="+254..."
                          className="w-full vb-input text-xs"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold mb-1">Email (Optional)</label>
                        <input
                          type="email"
                          value={quickEmail}
                          onChange={(e) => setQuickEmail(e.target.value)}
                          placeholder="orders@..."
                          className="w-full vb-input text-xs"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold mb-1">Delivery Address (Optional)</label>
                        <input
                          type="text"
                          value={quickAddress}
                          onChange={(e) => setQuickAddress(e.target.value)}
                          placeholder="Street / Gate / Receiving bay"
                          className="w-full vb-input text-xs"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold mb-1">Credit Days (Optional)</label>
                        <input
                          type="number"
                          min={0}
                          max={365}
                          value={quickCreditDays}
                          onChange={(e) => setQuickCreditDays(e.target.value)}
                          placeholder="Leave blank or e.g. 30"
                          className="w-full vb-input text-xs tabular-nums"
                        />
                      </div>
                    </div>
                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={quickCustomerBusy}
                        onClick={() => void handleInlineCreateCustomer()}
                        className="px-3.5 py-1.5 text-xs vb-btn-primary cursor-pointer disabled:opacity-50"
                      >
                        {quickCustomerBusy ? 'Saving...' : 'Save & Select Customer'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div>
                <label className="block text-xs font-semibold mb-1">Customer Account</label>
                <div
                  className="px-3 py-2 rounded-xl border text-sm font-semibold"
                  style={{
                    backgroundColor: 'var(--vb-bg-elevated)',
                    borderColor: 'var(--vb-line)',
                  }}
                >
                  {selectedCustomer?.name ?? 'Your Account'}
                </div>
              </div>
            )}

            {clientOpenOrders.length > 0 && (
              <div>
                <label className="block text-xs font-semibold mb-1">Order Action</label>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setOrderMode('new');
                      setTargetExistingOrderId('');
                    }}
                    className={`flex-1 px-3 py-2 rounded-xl text-xs font-bold border cursor-pointer ${orderMode === 'new'
                      ? 'bg-[var(--vb-accent)] text-white border-transparent'
                      : 'border-[var(--vb-line)]'
                      }`}
                  >
                    New Order
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOrderMode('add_existing');
                      setTargetExistingOrderId(clientOpenOrders[0].id);
                    }}
                    className={`flex-1 px-3 py-2 rounded-xl text-xs font-bold border cursor-pointer ${orderMode === 'add_existing'
                      ? 'bg-[var(--vb-accent)] text-white border-transparent'
                      : 'border-[var(--vb-line)]'
                      }`}
                  >
                    Add to Existing ({clientOpenOrders.length})
                  </button>
                </div>
              </div>
            )}

            {orderMode === 'add_existing' && clientOpenOrders.length > 0 ? (
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold mb-1">Select Open Order to Append Items</label>
                <select
                  value={targetExistingOrderId || clientOpenOrders[0].id}
                  onChange={(e) => setTargetExistingOrderId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border text-sm"
                  style={{
                    backgroundColor: 'var(--vb-bg-elevated)',
                    borderColor: 'var(--vb-line)',
                    color: 'var(--vb-text)',
                  }}
                >
                  {clientOpenOrders.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.orderNumber} · {formatKes(o.totalKes)} · Delivery {o.deliveryDate} ({o.status.toUpperCase()})
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <>
                <div>
                  <label className="block text-xs font-semibold mb-1">Dispatch Branch / Hub</label>
                  <select
                    value={effectiveBranchId}
                    onChange={(e) => setBranchId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border text-sm"
                    style={{
                      backgroundColor: 'var(--vb-bg-elevated)',
                      borderColor: 'var(--vb-line)',
                      color: 'var(--vb-text)',
                    }}
                  >
                    {operationalBranches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1">Payment Mode</label>
                  <select
                    value={paymentMode}
                    onChange={(e) => setPaymentMode(e.target.value as PaymentMode)}
                    className="w-full px-3 py-2 rounded-xl border text-sm"
                    style={{
                      backgroundColor: 'var(--vb-bg-elevated)',
                      borderColor: 'var(--vb-line)',
                      color: 'var(--vb-text)',
                    }}
                  >
                    <option value="credit">Account Credit (Net Terms)</option>
                    <option value="mpesa">M-Pesa Paybill / Till</option>
                    <option value="bank">Bank EFT / RTGS</option>
                    <option value="cash">Cash on Dispatch</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1">Delivery Date</label>
                  <input
                    type="date"
                    value={deliveryDate}
                    onChange={(e) => setDeliveryDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border text-sm"
                    style={{
                      backgroundColor: 'var(--vb-bg-elevated)',
                      borderColor: 'var(--vb-line)',
                      color: 'var(--vb-text)',
                    }}
                  />
                </div>
              </>
            )}
          </div>

          {/* Live Credit Guardrail Banner */}
          {selectedCustomer && (
            <div
              className="p-3 rounded-xl border text-xs space-y-1"
              style={{
                backgroundColor: 'var(--vb-bg-elevated)',
                borderColor: 'var(--vb-line-gold)',
              }}
            >
              <div className="flex flex-wrap justify-between gap-2">
                <span>
                  Current Balance: <strong>{formatKes(selectedCustomer.currentBalance)}</strong> /{' '}
                  Limit: <strong>{formatKes(selectedCustomer.creditLimit)}</strong>
                </span>
                <span>
                  Overdue Age: <strong>{selectedCustomer.overdueDays} days</strong>
                </span>
              </div>
              {creditGuardState && (
                <p
                  className="font-semibold"
                  style={{
                    color:
                      creditGuardState.tone === 'danger'
                        ? 'var(--vb-danger)'
                        : creditGuardState.tone === 'warning'
                          ? 'var(--vb-warning)'
                          : 'var(--vb-success)',
                  }}
                >
                  {creditGuardState.label}
                </p>
              )}
            </div>
          )}

          {/* Product Lines */}
          <div className="space-y-2">
            {(customerGuide.length > 0 || lastOrderForCustomer) && (
              <div
                className="p-2.5 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-xs"
                style={{
                  backgroundColor: 'var(--vb-accent-soft)',
                  borderColor: 'var(--vb-line-gold)',
                }}
              >
                <span className="font-semibold" style={{ color: 'var(--vb-accent-strong)' }}>
                  Quick Fill for {selectedCustomer?.name.split(' ')[0]}
                </span>
                <div className="flex flex-wrap gap-2">
                  {customerGuide.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setLines(
                          customerGuide.map((g) => {
                            const sug = getSuggestedPriceInfo(effectiveCustomerId, g.productId);
                            return {
                              productId: g.productId,
                              quantityInput: String(g.defaultQuantityUnits),
                              priceInput: sug ? String(sug.price) : '',
                            };
                          })
                        )
                      }
                      className="px-3 py-1 rounded-full bg-white text-[11px] font-bold border inline-flex items-center gap-1 cursor-pointer"
                      style={{ borderColor: 'var(--vb-accent-strong)', color: 'var(--vb-accent-strong)' }}
                    >
                      <BookmarkCheck className="w-3 h-3" />
                      Load Saved Cuts ({customerGuide.length})
                    </button>
                  )}
                  {lastOrderForCustomer && (
                    <button
                      type="button"
                      onClick={() =>
                        setLines(
                          lastOrderForCustomer.items.map((it) => ({
                            productId: it.productId,
                            quantityInput: String(it.quantityUnits),
                            priceInput: it.unitPriceKes > 0 ? String(it.unitPriceKes) : '',
                          }))
                        )
                      }
                      className="px-3 py-1 rounded-full text-[11px] vb-btn-secondary inline-flex items-center gap-1 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Repeat #{lastOrderForCustomer.orderNumber.slice(-4)}
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold">Order Items</label>
              <button
                type="button"
                onClick={() => {
                  const sug = getSuggestedPriceInfo(effectiveCustomerId, defaultLineProductId);
                  setLines((prev) => [
                    ...prev,
                    {
                      productId: defaultLineProductId,
                      quantityInput: '1',
                      priceInput: sug ? String(sug.price) : '',
                    },
                  ]);
                }}
                className="text-xs font-semibold cursor-pointer"
                style={{ color: 'var(--vb-gold)' }}
              >
                + Add Product Line
              </button>
            </div>

            {resolvedLines.map((line, idx) => {
              const prod = getProduct(line.productId);
              const avail = prod ? getAvailableStockKg(prod.id) : 0;
              const unitLabel = prod?.unit === 'kg' ? 'kg' : prod?.unit ?? 'kg';
              const validQty = line.quantityUnits > 0 ? line.quantityUnits : 0;
              const validPrice = line.unitPriceKes > 0 ? line.unitPriceKes : 0;
              const lineTotal = Number((validQty * validPrice).toFixed(2));
              const sugLabel = !selectedCustomer
                ? 'Select or add customer'
                : line.suggested?.source === 'last_charged'
                  ? `Last charged: ${formatKes(line.suggested.price)}/${unitLabel}`
                  : line.suggested?.source === 'special'
                    ? `Customer rate: ${formatKes(line.suggested.price)}/${unitLabel}`
                    : line.suggested?.source === 'price_list'
                      ? `Price list: ${formatKes(line.suggested.price)}/${unitLabel}`
                      : canEditLinePrice
                        ? 'No standard price — enter price'
                        : 'Price not set by Admin/Manager/Finance';

              return (
                <div
                  key={idx}
                  className="grid grid-cols-12 gap-2 items-start p-2.5 rounded-xl border"
                  style={{
                    backgroundColor: 'var(--vb-bg-elevated)',
                    borderColor: 'var(--vb-line)',
                  }}
                >
                  <div className="col-span-12 sm:col-span-5">
                    <label className="block text-[10px] font-semibold mb-1" style={{ color: 'var(--vb-text-muted)' }}>
                      Product
                    </label>
                    <select
                      value={line.productId}
                      onChange={(e) => {
                        const nextProdId = e.target.value;
                        const sug = getSuggestedPriceInfo(effectiveCustomerId, nextProdId);
                        setLines((prev) =>
                          prev.map((l, i) =>
                            i === idx
                              ? {
                                ...l,
                                productId: nextProdId,
                                priceInput: sug ? String(sug.price) : '',
                              }
                              : l
                          )
                        );
                      }}
                      className="w-full px-2.5 py-1.5 rounded-lg border text-xs"
                      style={{
                        backgroundColor: 'var(--vb-panel)',
                        borderColor: 'var(--vb-line)',
                        color: 'var(--vb-text)',
                      }}
                    >
                      {sellableProducts.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({formatKg(getAvailableStockKg(p.id), 0)} free)
                        </option>
                      ))}
                    </select>
                    <p className="text-[10px] mt-1" style={{ color: 'var(--vb-text-muted)' }}>
                      Avail: {formatKg(avail)}
                    </p>
                  </div>

                  <div className="col-span-4 sm:col-span-2">
                    <label className="block text-[10px] font-semibold mb-1" style={{ color: 'var(--vb-text-muted)' }}>
                      Qty ({unitLabel})
                    </label>
                    <input
                      type="number"
                      step="0.001"
                      min="0.001"
                      value={line.quantityInput}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((l, i) =>
                            i === idx ? { ...l, quantityInput: e.target.value } : l
                          )
                        )
                      }
                      placeholder="0"
                      className="w-full px-2.5 py-1.5 rounded-lg border text-xs tabular-nums"
                      style={{
                        backgroundColor: 'var(--vb-panel)',
                        borderColor: 'var(--vb-line)',
                        color: 'var(--vb-text)',
                      }}
                    />
                  </div>

                  <div className="col-span-5 sm:col-span-3">
                    <label className="block text-[10px] font-semibold mb-1" style={{ color: 'var(--vb-text-muted)' }}>
                      Price / {unitLabel} (KSh)
                    </label>
                    {canEditLinePrice ? (
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        value={line.priceInput}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((l, i) =>
                              i === idx ? { ...l, priceInput: e.target.value } : l
                            )
                          )
                        }
                        placeholder="Enter price"
                        className="w-full px-2.5 py-1.5 rounded-lg border text-xs tabular-nums"
                        style={{
                          backgroundColor: 'var(--vb-panel)',
                          borderColor:
                            validPrice > 0 ? 'var(--vb-line)' : 'var(--vb-danger)',
                          color: 'var(--vb-text)',
                        }}
                      />
                    ) : (
                      <div
                        className="w-full px-2.5 py-1.5 rounded-lg border text-xs tabular-nums font-semibold"
                        style={{
                          backgroundColor: 'var(--vb-panel)',
                          borderColor: 'var(--vb-line)',
                          color: validPrice > 0 ? 'var(--vb-text)' : 'var(--vb-danger)',
                        }}
                      >
                        {validPrice > 0 ? formatKes(validPrice) : 'Not set'}
                      </div>
                    )}
                    <p
                      className="text-[10px] mt-1"
                      style={{ color: validPrice > 0 ? 'var(--vb-text-muted)' : 'var(--vb-danger)' }}
                    >
                      {sugLabel}
                    </p>
                  </div>

                  <div className="col-span-3 sm:col-span-2 flex flex-col items-end justify-between gap-1">
                    <span className="text-[10px] font-semibold" style={{ color: 'var(--vb-text-muted)' }}>
                      Line Total
                    </span>
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-bold tabular-nums" style={{ color: 'var(--vb-gold)' }}>
                        {lineTotal > 0 ? formatKes(lineTotal) : '—'}
                      </span>
                      <button
                        type="button"
                        disabled={lines.length === 1}
                        onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                        className="p-1.5 rounded-lg border disabled:opacity-30 cursor-pointer"
                        style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-danger)' }}
                        aria-label="Remove line"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">Dispatch Notes</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Morning Nairobi truck delivery"
              className="w-full px-3 py-2 rounded-xl border text-sm"
              style={{
                backgroundColor: 'var(--vb-bg-elevated)',
                borderColor: 'var(--vb-line)',
                color: 'var(--vb-text)',
              }}
            />
          </div>

          <div
            className="pt-3 border-t flex flex-wrap items-center justify-between gap-3"
            style={{ borderColor: 'var(--vb-line)' }}
          >
            <div className="text-xs">
              <p style={{ color: 'var(--vb-text-muted)' }}>
                Total Weight: <strong>{formatKg(previewTotals.totalKg)}</strong> · VAT:{' '}
                <strong>{formatKes(previewTotals.vat)}</strong>
              </p>
              <p className="font-display text-xl font-bold" style={{ color: 'var(--vb-gold)' }}>
                {formatKes(previewTotals.total)}
              </p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={orderBusy}
                className="px-5 py-2 text-xs vb-btn-primary cursor-pointer disabled:opacity-50"
              >
                {orderBusy
                  ? 'Submitting...'
                  : orderMode === 'add_existing'
                    ? 'Add Items to Open Order'
                    : 'Submit & Reserve Stock'}
              </button>
            </div>
          </div>
        </form>
      </ModalShell>

      {/* Credit Note Modal */}
      <ModalShell
        open={Boolean(creditNoteInvId)}
        onClose={() => setCreditNoteInvId(null)}
        title="Issue Credit Note"
        subtitle="Creates a permanent credit note against an issued invoice without mutating historical lines."
        maxWidthClass="max-w-md"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!creditNoteInvId) return;
            setInvModalError(null);
            const res = await issueCreditNote(creditNoteInvId, creditNoteAmt, creditNoteReason);
            if (!res.ok) {
              setInvModalError(res.message);
              return;
            }
            setCreditNoteInvId(null);
          }}
          className="space-y-3"
        >
          {invModalError && (
            <div className="p-2.5 rounded-xl border text-xs" style={{ backgroundColor: 'var(--vb-danger-soft)', borderColor: 'var(--vb-danger)', color: 'var(--vb-danger)' }}>
              {invModalError}
            </div>
          )}
          <div>
            <label className="block text-xs font-semibold mb-1">Credit Amount (KSh)</label>
            <input
              type="number"
              min={1}
              step="0.01"
              required
              value={creditNoteAmt || ''}
              onChange={(e) => setCreditNoteAmt(Number(e.target.value))}
              className="w-full vb-input text-sm tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Mandatory Reason</label>
            <textarea
              required
              minLength={5}
              rows={3}
              value={creditNoteReason}
              onChange={(e) => setCreditNoteReason(e.target.value)}
              placeholder="e.g. Price/weight allowance or damaged carton credit"
              className="w-full vb-input text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setCreditNoteInvId(null)} className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer">
              Cancel
            </button>
            <button type="submit" className="px-5 py-2 text-xs vb-btn-primary cursor-pointer">
              Issue Credit Note
            </button>
          </div>
        </form>
      </ModalShell>

      {/* Cancel Invoice Modal */}
      <ModalShell
        open={Boolean(cancelInvId)}
        onClose={() => setCancelInvId(null)}
        title="Cancel Unpaid Invoice"
        subtitle="Marks issued invoice as Cancelled with a mandatory audit reason (never deletes record)."
        maxWidthClass="max-w-md"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!cancelInvId) return;
            setInvModalError(null);
            const res = await cancelInvoice(cancelInvId, cancelInvReason);
            if (!res.ok) {
              setInvModalError(res.message);
              return;
            }
            setCancelInvId(null);
          }}
          className="space-y-3"
        >
          {invModalError && (
            <div className="p-2.5 rounded-xl border text-xs" style={{ backgroundColor: 'var(--vb-danger-soft)', borderColor: 'var(--vb-danger)', color: 'var(--vb-danger)' }}>
              {invModalError}
            </div>
          )}
          <textarea
            required
            minLength={5}
            rows={3}
            value={cancelInvReason}
            onChange={(e) => setCancelInvReason(e.target.value)}
            placeholder="Mandatory reason for cancelling this unpaid invoice..."
            className="w-full vb-input text-sm"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setCancelInvId(null)} className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer">
              Back
            </button>
            <button type="submit" className="px-4 py-2 rounded-full text-xs font-semibold text-white cursor-pointer" style={{ backgroundColor: 'var(--vb-danger)' }}>
              Confirm Cancellation
            </button>
          </div>
        </form>
      </ModalShell>

      {/* Packhouse Catch-Weight Reconciliation Modal */}
      <ModalShell
        open={Boolean(weighTarget)}
        onClose={() => setWeighTarget(null)}
        title={`Enter Actual Scale Weight · ${weighTarget?.orderNumber ?? ''}`}
        subtitle="Type the exact weight from the scale for each cut. Totals and reserved stock update before dispatch."
      >
        {weighTarget && (
          <form onSubmit={handleSaveCatchWeight} className="space-y-4">
            {weighError && (
              <div
                className="p-3 rounded-xl border text-xs font-medium"
                style={{
                  backgroundColor: 'var(--vb-danger-soft)',
                  borderColor: 'var(--vb-danger)',
                  color: 'var(--vb-danger)',
                }}
              >
                {weighError}
              </div>
            )}

            <div className="space-y-2.5">
              {weighTarget.items.map((it, idx) => {
                const key = it.id ?? `${it.productId}-${idx}`;
                const prod = getProduct(it.productId);
                const orderedBase = it.orderedWeightKg ?? it.weightKg;
                const scaleVal = Number(weighedMap[key] ?? it.weightKg);
                const delta = Number((scaleVal - orderedBase).toFixed(2));
                const unitW = Math.max(0.001, prod?.unitWeightKg ?? 1);
                const estLine = Math.round((scaleVal / unitW) * it.unitPriceKes);
                return (
                  <div
                    key={key}
                    className="vb-card-solid p-3 grid grid-cols-12 gap-2.5 items-center text-xs"
                  >
                    <div className="col-span-12 sm:col-span-6">
                      <p className="font-bold">{prod?.name}</p>
                      <p style={{ color: 'var(--vb-text-muted)' }}>
                        Ordered: {formatKg(orderedBase)} · Rate {formatKes(it.unitPriceKes)}/{prod?.unit}
                      </p>
                    </div>
                    <div className="col-span-6 sm:col-span-3">
                      <label className="block text-[10px] font-semibold mb-0.5">Scale Kg</label>
                      <input
                        type="number"
                        step="0.1"
                        min="0.5"
                        required
                        value={scaleVal}
                        onChange={(e) =>
                          setWeighedMap((prev) => ({
                            ...prev,
                            [key]: Number(e.target.value),
                          }))
                        }
                        className="w-full vb-input text-xs tabular-nums"
                      />
                    </div>
                    <div className="col-span-6 sm:col-span-3 text-right tabular-nums">
                      <span
                        className="block text-[10px] font-bold"
                        style={{
                          color:
                            delta > 0
                              ? 'var(--vb-success)'
                              : delta < 0
                                ? 'var(--vb-warning)'
                                : 'var(--vb-text-soft)',
                        }}
                      >
                        {delta > 0 ? `+${delta} kg` : `${delta} kg`}
                      </span>
                      <span className="font-bold" style={{ color: 'var(--vb-gold)' }}>
                        {formatKes(estLine)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Packhouse Scale / QC Note</label>
              <input
                type="text"
                value={weighNotes}
                onChange={(e) => setWeighNotes(e.target.value)}
                placeholder="e.g. Digital bench scale #2 verified before crate strapping"
                className="w-full vb-input text-sm"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setWeighTarget(null)}
                className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={weighBusy}
                className="px-5 py-2 text-xs vb-btn-primary cursor-pointer disabled:opacity-50"
              >
                {weighBusy ? 'Saving...' : 'Save Scale Weights'}
              </button>
            </div>
          </form>
        )}
      </ModalShell>
    </div>
  );
}

