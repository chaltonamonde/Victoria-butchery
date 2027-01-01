import {
  BookmarkCheck,
  Building2,
  CheckCircle2,
  Download,
  Edit3,
  FileText,
  Lock,
  MessageCircle,
  Power,
  Plus,
  Search,
  ShieldAlert,
  Tag,
  Trash2,
  Wallet,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useVictoriaStore } from '../../store/storeContext';
import type { ClientDebt, Customer, Product } from '../../types/domain';
import {
  CUSTOMER_TYPE_OPTIONS,
  customerTypeToTier,
  DOC_STATUS_META,
  formatKes,
  formatKg,
  formatNairobiTime,
  getCustomerTypeDisplay,
  getNairobiDateKey,
  resolveOptionId,
  TIER_LABELS,
} from '../../utils/formatters';
import { EmptyState, ModalShell, StatusPill } from '../ui/MotionPrimitives';
import { CatalogProductModal } from './CatalogProductModal';

function formatWhatsAppPhone(phone: string): string {
  const digits = phone.replace(/\D+/g, '');
  if (digits.startsWith('0') && digits.length >= 10) return `254${digits.slice(1)}`;
  if (digits.startsWith('7') || digits.startsWith('1')) return `254${digits}`;
  return digits;
}

export function CustomersCreditModule() {
  const {
    role,
    roleMeta,
    customers,
    inactiveCustomers,
    customerSpecialPrices,
    clientDebts,
    cashAccounts,
    orderGuideItems,
    products,
    branches,
    getProduct,
    getEffectiveProductPrice,
    getAvailableStockKg,
    addCustomer,
    updateCustomerProfile,
    setCustomerSpecialPrice,
    updateCustomerCreditLimit,
    saveCustomerOrderGuide,
    recordClientDebt,
    settleClientDebt,
    logCustomerReminder,
    openDocument,
  } = useVictoriaStore();

  const [statusFilter, setStatusFilter] = useState<'active' | 'inactive' | 'all'>('active');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [showPriceMatrix, setShowPriceMatrix] = useState(false);

  // Special Client Prices & Terms modal (Finance / Admin only)
  const [termsTarget, setTermsTarget] = useState<Customer | null>(null);
  const [editTermsDays, setEditTermsDays] = useState<number>(30);
  const [editEmail, setEditEmail] = useState<string>('');
  const [specialPriceProdId, setSpecialPriceProdId] = useState<string>('');
  const [specialPriceInput, setSpecialPriceInput] = useState<string>('');
  const [specialPriceReason, setSpecialPriceReason] = useState<string>('');
  const [termsBusy, setTermsBusy] = useState(false);
  const [termsError, setTermsError] = useState<string | null>(null);

  const [debtTarget, setDebtTarget] = useState<Customer | null>(null);
  const [debtRef, setDebtRef] = useState('');
  const [debtDesc, setDebtDesc] = useState('');
  const [debtAmount, setDebtAmount] = useState(0);
  const [debtDueDate, setDebtDueDate] = useState(() => getNairobiDateKey());
  const [debtBranchId, setDebtBranchId] = useState('');
  const [debtError, setDebtError] = useState<string | null>(null);
  const [debtBusy, setDebtBusy] = useState(false);

  const [settleTarget, setSettleTarget] = useState<ClientDebt | null>(null);
  const [settleAmount, setSettleAmount] = useState(0);
  const [settleAccId, setSettleAccId] = useState('');
  const [settleMethod, setSettleMethod] = useState<'BANK' | 'MPESA' | 'CASH'>('BANK');
  const [settleRef, setSettleRef] = useState('');
  const [settleError, setSettleError] = useState<string | null>(null);
  const [settleBusy, setSettleBusy] = useState(false);
  const [showAllDebts, setShowAllDebts] = useState(false);

  const [customerModalTarget, setCustomerModalTarget] = useState<'add' | Customer | null>(null);
  const [limitTarget, setLimitTarget] = useState<Customer | null>(null);
  const [newLimit, setNewLimit] = useState(0);
  const [clearOverdue, setClearOverdue] = useState(false);
  const [limitError, setLimitError] = useState<string | null>(null);
  const [limitBusy, setLimitBusy] = useState(false);
  const [catalogModal, setCatalogModal] = useState<{ product: Product | null } | null>(null);
  const [statusBusyId, setStatusBusyId] = useState<string | null>(null);

  // Order Guide & PAR modal state
  const [guideTarget, setGuideTarget] = useState<Customer | null>(null);
  const [guideDraft, setGuideDraft] = useState<
    { productId: string; defaultQuantityUnits: number; parLevelKg: number; notes: string }[]
  >([]);
  const [guideError, setGuideError] = useState<string | null>(null);
  const [guideBusy, setGuideBusy] = useState(false);

  // Add / Edit Customer form state
  const [name, setName] = useState('');
  const [customerType, setCustomerType] = useState<string>('Hotel');
  const [location, setLocation] = useState('');
  const [contactPerson, setContactPerson] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [branchId, setBranchId] = useState('');
  const preferredDefaultBranchId =
    branches.find((b) => b.code === 'GLG-MAIN' || !b.isCentralPlant)?.id ?? '';
  const effectiveBranchId = resolveOptionId(branchId || preferredDefaultBranchId, branches);
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [kraPin, setKraPin] = useState('');
  const [creditDaysInput, setCreditDaysInput] = useState<string>('');
  const [creditLimitInput, setCreditLimitInput] = useState<string>('0');
  const [formError, setFormError] = useState<string | null>(null);
  const [saveBusy, setSaveBusy] = useState(false);

  const isAdmin = role === 'admin';
  const canEditLimits = roleMeta.canEditFinance;
  const canEditGuides = roleMeta.canEditStockAndOrders || roleMeta.canEditFinance;
  const sellableProducts = useMemo(
    () => products.slice().sort((a, b) => a.name.localeCompare(b.name)),
    [products]
  );

  const openAddCustomerModal = () => {
    setFormError(null);
    setName('');
    setCustomerType('Hotel');
    setLocation('');
    setContactPerson('');
    setPhone('');
    setEmail('');
    setDeliveryAddress('');
    setKraPin('');
    setCreditDaysInput('');
    setCreditLimitInput('0');
    setBranchId(preferredDefaultBranchId);
    setCustomerModalTarget('add');
  };

  const openEditCustomerModal = (cust: Customer) => {
    setFormError(null);
    setName(cust.name);
    setCustomerType(getCustomerTypeDisplay(cust));
    setLocation(cust.city ?? '');
    setContactPerson(cust.contactPerson ?? '');
    setPhone(cust.phone ?? '');
    setEmail(cust.email ?? '');
    setDeliveryAddress(cust.deliveryAddress ?? cust.route ?? '');
    setKraPin(cust.kraPin ?? '');
    setCreditDaysInput(
      cust.paymentTermsDays !== null && cust.paymentTermsDays !== undefined
        ? String(cust.paymentTermsDays)
        : ''
    );
    setCreditLimitInput(String(cust.creditLimit ?? 0));
    setBranchId(cust.branchId || preferredDefaultBranchId);
    setCustomerModalTarget(cust);
  };

  const openGuideModal = (cust: Customer) => {
    setGuideError(null);
    const existing = orderGuideItems.filter((g) => g.customerId === cust.id);
    setGuideDraft(
      existing.length > 0
        ? existing.map((g) => ({
          productId: g.productId,
          defaultQuantityUnits: g.defaultQuantityUnits,
          parLevelKg: g.parLevelKg,
          notes: g.notes ?? '',
        }))
        : [
          {
            productId: sellableProducts[0]?.id ?? '',
            defaultQuantityUnits: 40,
            parLevelKg: 80,
            notes: '',
          },
        ]
    );
    setGuideTarget(cust);
  };

  const handleSaveGuide = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!guideTarget || guideBusy) return;
    setGuideError(null);
    setGuideBusy(true);
    try {
      const res = await saveCustomerOrderGuide({
        customerId: guideTarget.id,
        items: guideDraft,
      });
      if (!res.ok) {
        setGuideError(res.message);
        return;
      }
      setGuideTarget(null);
    } finally {
      setGuideBusy(false);
    }
  };

  const allVisibleCustomers = useMemo(() => {
    if (!isAdmin || statusFilter === 'active') return customers;
    if (statusFilter === 'inactive') return inactiveCustomers;
    return [...customers, ...inactiveCustomers];
  }, [customers, inactiveCustomers, isAdmin, statusFilter]);

  const filteredCustomers = useMemo(() => {
    return allVisibleCustomers.filter((c) => {
      const displayType = getCustomerTypeDisplay(c);
      if (typeFilter !== 'all' && displayType.toLowerCase() !== typeFilter.toLowerCase()) {
        return false;
      }
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        c.name.toLowerCase().includes(q) ||
        displayType.toLowerCase().includes(q) ||
        c.city.toLowerCase().includes(q) ||
        (c.contactPerson ?? '').toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        (c.email ?? '').toLowerCase().includes(q) ||
        (c.deliveryAddress ?? c.route ?? '').toLowerCase().includes(q) ||
        c.code.toLowerCase().includes(q) ||
        c.kraPin.toLowerCase().includes(q)
      );
    });
  }, [allVisibleCustomers, search, typeFilter]);

  const handleSaveCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saveBusy || !customerModalTarget) return;
    setFormError(null);
    if (name.trim().length < 2) {
      setFormError('Name: Enter a customer name of at least 2 characters.');
      return;
    }
    if (!customerType.trim()) {
      setFormError('Type: Select or enter a customer type.');
      return;
    }
    const parsedCreditDays =
      creditDaysInput.trim() === '' ? null : Number(creditDaysInput.trim());
    if (
      parsedCreditDays !== null &&
      (!Number.isInteger(parsedCreditDays) || parsedCreditDays < 0 || parsedCreditDays > 365)
    ) {
      setFormError('Credit Days: Enter a whole number between 0 and 365 (or leave blank).');
      return;
    }
    const parsedLimit = creditLimitInput.trim() === '' ? 0 : Number(creditLimitInput.trim());
    if (!Number.isFinite(parsedLimit) || parsedLimit < 0) {
      setFormError('Credit Limit: Enter 0 or a positive amount.');
      return;
    }

    setSaveBusy(true);
    try {
      const resolvedTier = customerTypeToTier(customerType);
      const res =
        customerModalTarget === 'add'
          ? await addCustomer({
              name: name.trim(),
              customerType: customerType.trim(),
              tier: resolvedTier,
              location: location.trim(),
              contactPerson: contactPerson.trim(),
              phone: phone.trim(),
              email: email.trim() || undefined,
              deliveryAddress: deliveryAddress.trim(),
              route: deliveryAddress.trim() || location.trim(),
              branchId: effectiveBranchId,
              kraPin: kraPin.trim() || undefined,
              paymentTermsDays: parsedCreditDays,
              creditLimit: parsedLimit,
            })
          : await updateCustomerProfile({
              customerId: customerModalTarget.id,
              name: name.trim(),
              customerType: customerType.trim(),
              tier: resolvedTier,
              location: location.trim(),
              contactPerson: contactPerson.trim() || null,
              phone: phone.trim(),
              email: email.trim() ? email.trim().toLowerCase() : null,
              deliveryAddress: deliveryAddress.trim() || null,
              route: (deliveryAddress.trim() || location.trim()),
              branchId: effectiveBranchId,
              kraPin: kraPin.trim() || null,
              paymentTermsDays: parsedCreditDays,
              creditLimitKes: parsedLimit,
            });
      if (!res.ok) {
        setFormError(res.message);
        return;
      }
      setCustomerModalTarget(null);
    } finally {
      setSaveBusy(false);
    }
  };

  const handleUpdateLimit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!limitTarget || limitBusy) return;
    setLimitError(null);
    setLimitBusy(true);
    try {
      const res = await updateCustomerCreditLimit(
        limitTarget.id,
        newLimit,
        limitTarget.overdueDays > 0 ? clearOverdue : undefined
      );
      if (!res.ok) {
        setLimitError(res.message);
        return;
      }
      setLimitTarget(null);
    } finally {
      setLimitBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Toolbar */}
      <section className="vb-card rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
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
              placeholder="Search customer, location, contact, phone, email..."
              className="w-full pl-10 pr-4 py-2 rounded-xl border text-sm focus:outline-none"
              style={{
                backgroundColor: 'var(--vb-bg-elevated)',
                borderColor: 'var(--vb-line)',
                color: 'var(--vb-text)',
              }}
            />
          </div>

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="px-3 py-2 rounded-xl border text-xs font-semibold cursor-pointer"
            style={{
              backgroundColor: 'var(--vb-bg-elevated)',
              borderColor: 'var(--vb-line)',
              color: 'var(--vb-text)',
            }}
          >
            <option value="all">All Types ({allVisibleCustomers.length})</option>
            {CUSTOMER_TYPE_OPTIONS.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>

          {isAdmin && (
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'active' | 'inactive' | 'all')}
              className="px-3 py-2 rounded-xl border text-xs font-semibold cursor-pointer"
              style={{
                backgroundColor: 'var(--vb-bg-elevated)',
                borderColor: 'var(--vb-line)',
                color: 'var(--vb-text)',
              }}
            >
              <option value="active">Active ({customers.length})</option>
              <option value="inactive">Deactivated ({inactiveCustomers.length})</option>
              <option value="all">All ({customers.length + inactiveCustomers.length})</option>
            </select>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setShowPriceMatrix((prev) => !prev)}
            className="px-3.5 py-2 rounded-xl text-xs font-semibold border inline-flex items-center gap-1.5 cursor-pointer"
            style={{
              borderColor: 'var(--vb-line-gold)',
              backgroundColor: 'var(--vb-gold-soft)',
              color: 'var(--vb-gold-bright)',
            }}
          >
            <Tag className="w-3.5 h-3.5" />
            {showPriceMatrix ? 'Hide Price Table' : 'Standard Price List'}
          </button>

          {!isAdmin && (
            <StatusPill label="Customer & Price Edits: Admin Controlled" tone="info" />
          )}

          {canEditLimits && (
            <button
              type="button"
              onClick={() => {
                setShowPriceMatrix(true);
                setCatalogModal({ product: null });
              }}
              className="px-3.5 py-2 rounded-xl text-xs font-semibold border inline-flex items-center gap-1.5 cursor-pointer"
              style={{
                borderColor: 'var(--vb-line-gold)',
                backgroundColor: 'var(--vb-bg-elevated)',
                color: 'var(--vb-gold)',
              }}
            >
              <Plus className="w-3.5 h-3.5" />
              Add Meat Cut
            </button>
          )}

          {isAdmin && (
            <button
              type="button"
              onClick={openAddCustomerModal}
              className="px-4 py-2 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Add Customer
            </button>
          )}
        </div>
      </section>

      {/* 4-Tier Price List Matrix */}
      {showPriceMatrix && (
        <section className="vb-card-gold rounded-2xl overflow-hidden">
          <div className="px-5 py-3.5 border-b flex flex-wrap items-center justify-between gap-2" style={{ borderColor: 'var(--vb-line)' }}>
            <div>
              <h3 className="font-display text-lg font-semibold">
                Victoria Butcheries Limited 4-Tier Price List (KSh)
              </h3>
              <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                {canEditLimits
                  ? 'Contract rates enforced across orders & POS. Admin & Finance can add cuts or update tier rates.'
                  : 'Read-only contract rates enforced automatically during order creation and Cashier POS.'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {canEditLimits && (
                <button
                  type="button"
                  onClick={() => setCatalogModal({ product: null })}
                  className="px-3.5 py-1.5 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Cut
                </button>
              )}
              <StatusPill
                label={canEditLimits ? 'Finance / Admin Editable' : 'Prices Locked from Cashier Edits'}
                tone="gold"
              />
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr
                  className="border-b text-[10px] uppercase tracking-wider"
                  style={{
                    borderColor: 'var(--vb-line)',
                    color: 'var(--vb-text-soft)',
                    backgroundColor: 'var(--vb-bg-elevated)',
                  }}
                >
                  <th className="py-3 px-4">Cut / Product</th>
                  <th className="py-3 px-4 text-right">Internal Branch</th>
                  <th className="py-3 px-4 text-right">Key Supermarket</th>
                  <th className="py-3 px-4 text-right">Corporate / Hotel</th>
                  <th className="py-3 px-4 text-right">Small Butchery</th>
                  <th className="py-3 px-4 text-center">Tax</th>
                  {canEditLimits && <th className="py-3 px-4 text-right">Pricing</th>}
                </tr>
              </thead>
              <tbody>
                {products
                  .filter((p) => !p.isRawInput)
                  .map((p) => (
                    <tr key={p.id} className="border-b" style={{ borderColor: 'var(--vb-line)' }}>
                      <td className="py-2.5 px-4 font-semibold">
                        {p.name}{' '}
                        <span className="font-normal" style={{ color: 'var(--vb-text-soft)' }}>
                          /{p.unit}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right tabular-nums">
                        {p.tierPrices.internal_branch > 0 ? formatKes(p.tierPrices.internal_branch) : '—'}
                      </td>
                      <td className="py-2.5 px-4 text-right tabular-nums" style={{ color: 'var(--vb-gold)' }}>
                        {p.tierPrices.key_supermarket > 0 ? formatKes(p.tierPrices.key_supermarket) : '—'}
                      </td>
                      <td className="py-2.5 px-4 text-right tabular-nums">
                        {p.tierPrices.corporate_hotel > 0 ? formatKes(p.tierPrices.corporate_hotel) : '—'}
                      </td>
                      <td className="py-2.5 px-4 text-right tabular-nums">
                        {p.tierPrices.small_butchery > 0 ? formatKes(p.tierPrices.small_butchery) : '—'}
                      </td>
                      <td className="py-2.5 px-4 text-center">
                        <StatusPill
                          label={p.taxCategory === 'VAT_16' ? '16% VAT' : 'EXEMPT'}
                          tone={p.taxCategory === 'VAT_16' ? 'info' : 'neutral'}
                        />
                      </td>
                      {canEditLimits && (
                        <td className="py-2.5 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => setCatalogModal({ product: p })}
                            className="px-2.5 py-1 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            style={{
                              borderColor: 'var(--vb-line-gold)',
                              color: 'var(--vb-gold)',
                              backgroundColor: 'var(--vb-gold-soft)',
                            }}
                          >
                            <Edit3 className="w-3 h-3" />
                            Edit
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Customers Grid */}
      {filteredCustomers.length === 0 ? (
        <EmptyState
          icon={Building2}
          title="No matching customers"
          description="Clear search or tier filter to view all Victoria Butcheries Limited accounts."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredCustomers.map((c) => {
            const pct = c.creditLimit > 0 ? Math.round((c.currentBalance / c.creditLimit) * 100) : 0;
            const hardLocked = c.overdueDays > 30 && c.currentBalance > 0;
            const nearLimit = pct >= 90 && !hardLocked;

            return (
              <div
                key={c.id}
                className="vb-card vb-card-interactive rounded-2xl p-5 space-y-3.5 border"
                style={{
                  borderColor: hardLocked
                    ? 'rgba(228, 93, 106, 0.5)'
                    : nearLimit
                      ? 'rgba(234, 179, 73, 0.45)'
                      : 'var(--vb-line)',
                }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[10px] font-mono" style={{ color: 'var(--vb-gold)' }}>
                        {c.code}{c.kraPin ? ` · KRA ${c.kraPin}` : ''}
                      </span>
                      <StatusPill label={getCustomerTypeDisplay(c)} tone="gold" />
                      {c.paymentTermsDays !== null && c.paymentTermsDays !== undefined && (
                        <StatusPill label={`${c.paymentTermsDays}d credit`} tone="info" />
                      )}
                      {c.active === false && (
                        <StatusPill label="Deactivated" tone="danger" />
                      )}
                    </div>
                    <h3 className="font-display text-lg font-semibold mt-1">{c.name}</h3>
                    <div className="text-xs space-y-0.5 mt-0.5" style={{ color: 'var(--vb-text-muted)' }}>
                      {(c.city || c.contactPerson || c.phone) && (
                        <p>
                          {[c.city, c.contactPerson, c.phone].filter(Boolean).join(' · ')}
                        </p>
                      )}
                      {(c.email || c.deliveryAddress || c.route) && (
                        <p style={{ color: 'var(--vb-text-soft)' }}>
                          {[c.email, c.deliveryAddress || (c.route && c.route !== c.city ? c.route : '')]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      )}
                    </div>
                  </div>

                  {hardLocked ? (
                    <StatusPill label={`${c.overdueDays}d HARD LOCK`} tone="danger" pulse />
                  ) : nearLimit ? (
                    <StatusPill label={`${pct}% Used`} tone="warning" />
                  ) : (
                    <StatusPill label={`${c.overdueDays}d · Clear`} tone="success" />
                  )}
                </div>

                {/* Credit Utilization Bar */}
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span style={{ color: 'var(--vb-text-muted)' }}>
                      Current Balance:{' '}
                      <strong style={{ color: 'var(--vb-text)' }}>
                        {formatKes(c.currentBalance)}
                      </strong>
                    </span>
                    <span style={{ color: 'var(--vb-text-muted)' }}>
                      Limit:{' '}
                      <strong style={{ color: 'var(--vb-gold)' }}>
                        {formatKes(c.creditLimit)}
                      </strong>
                    </span>
                  </div>
                  <div
                    className="h-2 rounded-full overflow-hidden"
                    style={{ backgroundColor: 'var(--vb-bg-elevated)' }}
                  >
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${Math.min(100, pct)}%`,
                        backgroundColor: hardLocked
                          ? 'var(--vb-danger)'
                          : nearLimit
                            ? 'var(--vb-warning)'
                            : 'var(--vb-gold)',
                      }}
                    />
                  </div>
                </div>

                {/* Release Gate Status + Finance Limit Edit */}
                <div
                  className="pt-3 border-t flex flex-wrap items-center justify-between gap-2 text-xs"
                  style={{ borderColor: 'var(--vb-line)' }}
                >
                  <span
                    className="inline-flex items-center gap-1.5 font-medium"
                    style={{
                      color: hardLocked
                        ? 'var(--vb-danger)'
                        : nearLimit
                          ? 'var(--vb-warning)'
                          : 'var(--vb-success)',
                    }}
                  >
                    {hardLocked ? (
                      <>
                        <Lock className="w-3.5 h-3.5" />
                        Blocked (&gt;30d overdue — M-Pesa/Cash only)
                      </>
                    ) : nearLimit ? (
                      <>
                        <ShieldAlert className="w-3.5 h-3.5" />
                        Low headroom ({formatKes(Math.max(0, c.creditLimit - c.currentBalance))} left)
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Good Standing ({formatKes(Math.max(0, c.creditLimit - c.currentBalance))} headroom)
                      </>
                    )}
                  </span>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openDocument({ kind: 'client_statement', customerId: c.id })}
                      className="px-2.5 py-1 rounded-full vb-btn-secondary text-[11px] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <FileText className="w-3 h-3" />
                      Statement
                    </button>

                    <button
                      type="button"
                      onClick={() => openGuideModal(c)}
                      className="px-2.5 py-1 rounded-full vb-btn-secondary text-[11px] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <BookmarkCheck className="w-3 h-3" />
                      Saved Cuts ({orderGuideItems.filter((g) => g.customerId === c.id).length})
                    </button>

                    {canEditLimits && (
                      <>
                        {c.currentBalance > 0 && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                const waNum = formatWhatsAppPhone(c.phone);
                                const msg = `Hello ${c.name}, kindly settle your Victoria Butcheries Limited unpaid balance of ${formatKes(c.currentBalance)}${c.overdueDays > 0 ? ` (${c.overdueDays} days overdue)` : ''}. M-Pesa Paybill: 522533, Account: ${c.code}. Thank you.`;
                                void logCustomerReminder(c.id, 'WHATSAPP');
                                window.open(
                                  `https://wa.me/${waNum}?text=${encodeURIComponent(msg)}`,
                                  '_blank',
                                  'noopener,noreferrer'
                                );
                              }}
                              className="px-2.5 py-1 rounded-lg border font-semibold inline-flex items-center gap-1 cursor-pointer"
                              style={{
                                borderColor: 'rgba(20, 122, 80, 0.45)',
                                backgroundColor: 'var(--vb-success-soft)',
                                color: 'var(--vb-success)',
                              }}
                            >
                              <MessageCircle className="w-3 h-3" />
                              WhatsApp
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                void logCustomerReminder(c.id, 'PDF_DOWNLOAD');
                                openDocument({ kind: 'payment_reminder', customerId: c.id });
                              }}
                              className="px-2.5 py-1 rounded-lg border font-semibold inline-flex items-center gap-1 cursor-pointer"
                              style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text)' }}
                            >
                              <Download className="w-3 h-3" />
                              Reminder PDF
                            </button>
                          </>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            setDebtError(null);
                            setDebtRef('');
                            setDebtDesc('');
                            setDebtAmount(0);
                            setDebtDueDate(getNairobiDateKey());
                            setDebtBranchId(c.branchId || branches[0]?.id || '');
                            setDebtTarget(c);
                          }}
                          className="px-2.5 py-1 rounded-lg border font-semibold inline-flex items-center gap-1 cursor-pointer"
                          style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text-muted)' }}
                        >
                          <Plus className="w-3 h-3" />
                          Record Debt
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setTermsError(null);
                            setEditTermsDays(c.paymentTermsDays ?? 30);
                            setEditEmail(c.email ?? '');
                            setSpecialPriceProdId(sellableProducts[0]?.id ?? '');
                            setSpecialPriceInput('');
                            setSpecialPriceReason('');
                            setTermsTarget(c);
                          }}
                          className="px-2.5 py-1 rounded-lg border font-semibold inline-flex items-center gap-1 cursor-pointer"
                          style={{ borderColor: 'var(--vb-line-gold)', color: 'var(--vb-gold)' }}
                        >
                          <Tag className="w-3 h-3" />
                          Special Prices &amp; Terms ({customerSpecialPrices.filter((s) => s.customerId === c.id && s.active).length})
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setLimitError(null);
                            setClearOverdue(false);
                            setNewLimit(c.creditLimit);
                            setLimitTarget(c);
                          }}
                          className="px-2.5 py-1 rounded-lg border font-semibold inline-flex items-center gap-1 cursor-pointer"
                          style={{ borderColor: 'var(--vb-line-gold)', color: 'var(--vb-gold)' }}
                        >
                          <Edit3 className="w-3 h-3" />
                          Limit
                        </button>
                      </>
                    )}

                    {isAdmin && (
                      <>
                        <button
                          type="button"
                          onClick={() => openEditCustomerModal(c)}
                          className="px-2.5 py-1 rounded-lg border font-semibold inline-flex items-center gap-1 cursor-pointer"
                          style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text)' }}
                        >
                          <Edit3 className="w-3 h-3" />
                          Edit
                        </button>
                        <button
                          type="button"
                          disabled={statusBusyId === c.id}
                          onClick={async () => {
                            const willActivate = c.active === false;
                            if (
                              !willActivate &&
                              typeof window !== 'undefined' &&
                              !window.confirm(
                                `Deactivate ${c.name}? Existing orders and invoices will stay intact, and ${c.name} will be hidden from new orders until reactivated.`
                              )
                            ) {
                              return;
                            }
                            setStatusBusyId(c.id);
                            try {
                              await updateCustomerProfile({
                                customerId: c.id,
                                active: willActivate,
                              });
                            } finally {
                              setStatusBusyId(null);
                            }
                          }}
                          className="px-2.5 py-1 rounded-lg border font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
                          style={{
                            borderColor:
                              c.active === false ? 'var(--vb-success)' : 'var(--vb-danger)',
                            color: c.active === false ? 'var(--vb-success)' : 'var(--vb-danger)',
                          }}
                        >
                          <Power className="w-3 h-3" />
                          {c.active === false ? 'Reactivate' : 'Deactivate'}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Client Debt & Unpaid Bills Tracker (Finance & Accounts / Admin) */}
      {canEditLimits && (
        <section className="vb-card rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-lg font-semibold">
                Client Debts &amp; Unpaid Bills Tracker
              </h3>
              <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                Record manual debt items, settle unpaid bills per client, and monitor WhatsApp/PDF reminder history.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowAllDebts((p) => !p)}
                className="px-3 py-1.5 rounded-full text-xs vb-btn-secondary cursor-pointer"
              >
                {showAllDebts ? 'Show Unpaid Only' : 'Show Settled + Unpaid'}
              </button>
              <StatusPill
                label={`${clientDebts.filter((d) => d.status !== 'completed').length} unpaid`}
                tone={clientDebts.some((d) => d.status !== 'completed') ? 'warning' : 'success'}
              />
            </div>
          </div>

          {clientDebts.filter((d) => showAllDebts || d.status !== 'completed').length === 0 ? (
            <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
              No manual client debt bills open. Use &quot;Record Debt&quot; on any client card to log an unpaid bill or opening arrears item.
            </p>
          ) : (
            <div className="space-y-2.5">
              {clientDebts
                .filter((d) => showAllDebts || d.status !== 'completed')
                .map((d) => {
                  const cust = customers.find((c) => c.id === d.customerId);
                  const dMeta = DOC_STATUS_META[d.status];
                  const remaining = Math.max(0, d.amountKes - d.paidKes);
                  return (
                    <div
                      key={d.id}
                      className="vb-card-solid rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-bold">{d.debtCode}</span>
                          <StatusPill label={d.status === 'completed' ? 'Settled' : dMeta.label} tone={d.status === 'completed' ? 'success' : 'warning'} />
                          <span className="font-semibold">{cust?.name ?? d.customerId}</span>
                        </div>
                        <p style={{ color: 'var(--vb-text-muted)' }}>
                          Ref: {d.referenceCode} · Due {d.dueDate} · {d.description}
                        </p>
                        {d.lastReminderAt && (
                          <p style={{ color: 'var(--vb-text-soft)' }}>
                            Last Reminder ({d.lastReminderChannel}): {formatNairobiTime(d.lastReminderAt)} by{' '}
                            {d.lastReminderByName}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <div className="text-right mr-1">
                          <span className="block font-display text-base font-bold tabular-nums" style={{ color: remaining > 0 ? 'var(--vb-danger)' : 'var(--vb-success)' }}>
                            {formatKes(remaining)} unpaid
                          </span>
                          <span className="text-[11px]" style={{ color: 'var(--vb-text-soft)' }}>
                            of {formatKes(d.amountKes)}
                          </span>
                        </div>

                        {d.status !== 'completed' && remaining > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setSettleError(null);
                              setSettleAmount(remaining);
                              setSettleAccId(cashAccounts[0]?.id ?? '');
                              setSettleMethod('BANK');
                              setSettleRef('');
                              setSettleTarget(d);
                            }}
                            className="px-3 py-1.5 text-xs vb-btn-primary inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Wallet className="w-3.5 h-3.5" />
                            Settle Debt
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
            </div>
          )}
        </section>
      )}

      {/* Adjust Credit Limit Modal (Finance / Admin) */}
      <ModalShell
        open={Boolean(limitTarget)}
        onClose={() => setLimitTarget(null)}
        title={`Adjust Credit Limit — ${limitTarget?.name ?? ''}`}
        subtitle="Logged immediately to the immutable Audit Trail with old vs. new limit."
      >
        <form onSubmit={handleUpdateLimit} className="space-y-4">
          {limitError && (
            <div
              className="p-3 rounded-xl border text-xs"
              style={{
                backgroundColor: 'var(--vb-danger-soft)',
                borderColor: 'var(--vb-danger)',
                color: 'var(--vb-danger)',
              }}
            >
              {limitError}
            </div>
          )}
          <div
            className="p-3 rounded-xl border text-xs flex justify-between"
            style={{ backgroundColor: 'var(--vb-bg-elevated)', borderColor: 'var(--vb-line)' }}
          >
            <span>Current Limit: <strong>{formatKes(limitTarget?.creditLimit ?? 0)}</strong></span>
            <span>Balance Owed: <strong>{formatKes(limitTarget?.currentBalance ?? 0)}</strong></span>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">New Credit Limit (KSh)</label>
            <input
              type="number"
              min={0}
              step={10000}
              value={newLimit}
              onChange={(e) => setNewLimit(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-xl border text-sm tabular-nums"
              style={{
                backgroundColor: 'var(--vb-bg-elevated)',
                borderColor: 'var(--vb-line)',
                color: 'var(--vb-text)',
              }}
            />
          </div>
          {limitTarget && limitTarget.overdueDays > 0 && (
            <label className="flex items-start gap-2.5 p-3 rounded-xl border text-xs cursor-pointer" style={{ backgroundColor: 'var(--vb-warning-soft)', borderColor: 'rgba(234, 179, 73, 0.4)' }}>
              <input
                type="checkbox"
                checked={clearOverdue}
                onChange={(e) => setClearOverdue(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                Clear <strong>{limitTarget.overdueDays}d overdue lock</strong> (Finance override resets overdue days to 0 and records audit trail).
              </span>
            </label>
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setLimitTarget(null)}
              className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={limitBusy}
              className="px-5 py-2 text-xs vb-btn-primary cursor-pointer disabled:opacity-50"
            >
              {limitBusy ? 'Saving...' : 'Save New Credit Limit'}
            </button>
          </div>
        </form>
      </ModalShell>

      {/* Add / Edit Customer Modal */}
      <ModalShell
        open={Boolean(customerModalTarget)}
        onClose={() => setCustomerModalTarget(null)}
        title={
          customerModalTarget === 'add'
            ? 'Add Customer'
            : `Edit Customer — ${typeof customerModalTarget === 'object' && customerModalTarget ? customerModalTarget.name : ''}`
        }
        subtitle="Name and type are required. Location, contact person, phone, email, delivery address, and credit days are optional."
      >
        <form onSubmit={handleSaveCustomer} noValidate className="space-y-4">
          {formError && (
            <div
              className="p-3 rounded-xl border text-xs"
              style={{
                backgroundColor: 'var(--vb-danger-soft)',
                borderColor: 'var(--vb-danger)',
                color: 'var(--vb-danger)',
              }}
            >
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">
                Name <span style={{ color: 'var(--vb-danger)' }}>*</span>
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Savannah Hotel or NYS Gilgil"
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">
                Type <span style={{ color: 'var(--vb-danger)' }}>*</span>
              </label>
              <select
                value={customerType}
                onChange={(e) => setCustomerType(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              >
                {CUSTOMER_TYPE_OPTIONS.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Location (Optional)</label>
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="e.g. Nairobi, Gilgil, Nakuru"
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Contact Person (Optional)</label>
              <input
                type="text"
                value={contactPerson}
                onChange={(e) => setContactPerson(e.target.value)}
                placeholder="e.g. Procurement Manager"
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Phone (Optional)</label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="e.g. +254 7..."
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Email (Optional)</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="e.g. orders@example.co.ke"
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold mb-1">Delivery Address (Optional)</label>
              <input
                type="text"
                value={deliveryAddress}
                onChange={(e) => setDeliveryAddress(e.target.value)}
                placeholder="e.g. Kenyatta Avenue / Receiving Bay"
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Credit Days (Optional)</label>
              <input
                type="number"
                min={0}
                max={365}
                value={creditDaysInput}
                onChange={(e) => setCreditDaysInput(e.target.value)}
                placeholder="Leave blank or e.g. 30"
                className="w-full px-3 py-2 rounded-xl border text-sm tabular-nums"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Assigned Branch</label>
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
                {branches
                  .filter((b) => b.isCentralPlant || !b.retailStatus || b.retailStatus === 'ACTIVE')
                  .map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
              </select>
            </div>

            {canEditLimits && (
              <>
                <div>
                  <label className="block text-xs font-semibold mb-1">Credit Limit (KSh, Optional)</label>
                  <input
                    type="number"
                    min={0}
                    step="1"
                    value={creditLimitInput}
                    onChange={(e) => setCreditLimitInput(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border text-sm tabular-nums"
                    style={{
                      backgroundColor: 'var(--vb-bg-elevated)',
                      borderColor: 'var(--vb-line)',
                      color: 'var(--vb-text)',
                    }}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">KRA PIN (Optional)</label>
                  <input
                    type="text"
                    value={kraPin}
                    onChange={(e) => setKraPin(e.target.value)}
                    placeholder="P051..."
                    className="w-full px-3 py-2 rounded-xl border text-sm uppercase"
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

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCustomerModalTarget(null)}
              className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saveBusy}
              className="px-5 py-2 text-xs vb-btn-primary cursor-pointer disabled:opacity-50"
            >
              {saveBusy
                ? 'Saving...'
                : customerModalTarget === 'add'
                  ? 'Save Customer'
                  : 'Update Customer'}
            </button>
          </div>
        </form>
      </ModalShell>

      {catalogModal && (
        <CatalogProductModal
          key={catalogModal.product?.id ?? 'new-cut-customers'}
          product={catalogModal.product}
          onClose={() => setCatalogModal(null)}
        />
      )}

      {/* Customer Order Guide & PAR Levels Modal */}
      <ModalShell
        open={Boolean(guideTarget)}
        onClose={() => setGuideTarget(null)}
        title={`Saved Usual Cuts — ${guideTarget?.name ?? ''}`}
        subtitle="Save cuts this customer orders often so staff can load them in 1 click when taking a new order."
      >
        {guideTarget && (
          <form onSubmit={handleSaveGuide} className="space-y-4">
            {guideError && (
              <div
                className="p-3 rounded-xl border text-xs"
                style={{
                  backgroundColor: 'var(--vb-danger-soft)',
                  borderColor: 'var(--vb-danger)',
                  color: 'var(--vb-danger)',
                }}
              >
                {guideError}
              </div>
            )}

            <div className="flex items-center justify-between text-xs">
              <span style={{ color: 'var(--vb-text-muted)' }}>
                {canEditGuides
                  ? 'Add cuts they order regularly, normal quantities, and minimum stock alerts.'
                  : 'View-only saved cuts (Cashier or Ops can load these inside New Order).'}
              </span>
              {canEditGuides && (
                <button
                  type="button"
                  onClick={() =>
                    setGuideDraft((prev) => [
                      ...prev,
                      {
                        productId: sellableProducts[0]?.id ?? '',
                        defaultQuantityUnits: 25,
                        parLevelKg: 50,
                        notes: '',
                      },
                    ])
                  }
                  className="px-3 py-1 vb-btn-secondary text-[11px] inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  Add Cut
                </button>
              )}
            </div>

            <div className="space-y-2.5">
              {guideDraft.map((row, idx) => {
                const prod = getProduct(row.productId);
                const freeKg = prod ? getAvailableStockKg(prod.id) : 0;
                const belowPar = freeKg < row.parLevelKg;
                return (
                  <div
                    key={idx}
                    className="vb-card-solid p-3 grid grid-cols-12 gap-2 items-end text-xs"
                  >
                    <div className="col-span-12 sm:col-span-5">
                      <label className="block text-[10px] font-semibold mb-1">Cut / SKU</label>
                      <select
                        disabled={!canEditGuides}
                        value={row.productId}
                        onChange={(e) =>
                          setGuideDraft((prev) =>
                            prev.map((g, i) => (i === idx ? { ...g, productId: e.target.value } : g))
                          )
                        }
                        className="w-full vb-input text-xs"
                      >
                        {sellableProducts.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                      <p
                        className="text-[10px] mt-1 font-medium"
                        style={{ color: belowPar ? 'var(--vb-warning)' : 'var(--vb-success)' }}
                      >
                        Available in Store: {formatKg(freeKg)} {belowPar ? '(Running Low)' : '(Enough Stock)'}
                      </p>
                    </div>

                    <div className="col-span-5 sm:col-span-3">
                      <label className="block text-[10px] font-semibold mb-1">Default Qty</label>
                      <input
                        type="number"
                        min={1}
                        disabled={!canEditGuides}
                        value={row.defaultQuantityUnits}
                        onChange={(e) =>
                          setGuideDraft((prev) =>
                            prev.map((g, i) =>
                              i === idx ? { ...g, defaultQuantityUnits: Number(e.target.value) } : g
                            )
                          )
                        }
                        className="w-full vb-input text-xs tabular-nums"
                      />
                    </div>

                    <div className="col-span-5 sm:col-span-3">
                      <label className="block text-[10px] font-semibold mb-1">PAR Level (kg)</label>
                      <input
                        type="number"
                        min={1}
                        disabled={!canEditGuides}
                        value={row.parLevelKg}
                        onChange={(e) =>
                          setGuideDraft((prev) =>
                            prev.map((g, i) =>
                              i === idx ? { ...g, parLevelKg: Number(e.target.value) } : g
                            )
                          )
                        }
                        className="w-full vb-input text-xs tabular-nums"
                      />
                    </div>

                    {canEditGuides && (
                      <div className="col-span-2 sm:col-span-1 flex justify-end pb-1">
                        <button
                          type="button"
                          onClick={() =>
                            setGuideDraft((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="p-1.5 rounded-lg border cursor-pointer"
                          style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-danger)' }}
                          aria-label="Remove guide line"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setGuideTarget(null)}
                className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
              >
                Close
              </button>
              {canEditGuides && (
                <button
                  type="submit"
                  disabled={guideBusy}
                  className="px-5 py-2 text-xs vb-btn-primary cursor-pointer disabled:opacity-50"
                >
                  {guideBusy ? 'Saving...' : 'Save Order Guide'}
                </button>
              )}
            </div>
          </form>
        )}
      </ModalShell>

      {/* Record Client Debt Modal */}
      <ModalShell
        open={Boolean(debtTarget)}
        onClose={() => setDebtTarget(null)}
        title={`Record Client Debt — ${debtTarget?.name ?? ''}`}
        subtitle="Adds a tracked unpaid bill / debt balance to this customer and writes a ledger charge."
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!debtTarget || debtBusy) return;
            setDebtError(null);
            if (!debtRef.trim() || !debtDesc.trim() || debtAmount <= 0) {
              setDebtError('Enter reference code, description, and positive debt amount.');
              return;
            }
            setDebtBusy(true);
            try {
              const res = await recordClientDebt({
                customerId: debtTarget.id,
                branchId: debtBranchId || branches[0]?.id || '',
                referenceCode: debtRef.trim(),
                description: debtDesc.trim(),
                amountKes: debtAmount,
                dueDate: debtDueDate,
              });
              if (!res.ok) {
                setDebtError(res.message);
                return;
              }
              setDebtTarget(null);
            } finally {
              setDebtBusy(false);
            }
          }}
          className="space-y-4"
        >
          {debtError && (
            <div className="p-3 rounded-xl border text-xs" style={{ backgroundColor: 'var(--vb-danger-soft)', borderColor: 'var(--vb-danger)', color: 'var(--vb-danger)' }}>
              {debtError}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Invoice / Debt Reference</label>
              <input
                type="text"
                required
                value={debtRef}
                onChange={(e) => setDebtRef(e.target.value)}
                placeholder="e.g. OB-INV-219"
                className="w-full vb-input text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Debt Amount (KSh)</label>
              <input
                type="number"
                min={1}
                required
                value={debtAmount}
                onChange={(e) => setDebtAmount(Number(e.target.value))}
                className="w-full vb-input text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Due Date</label>
              <input
                type="date"
                required
                value={debtDueDate}
                onChange={(e) => setDebtDueDate(e.target.value)}
                className="w-full vb-input text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Branch</label>
              <select
                value={debtBranchId || branches[0]?.id || ''}
                onChange={(e) => setDebtBranchId(e.target.value)}
                className="w-full vb-input text-sm"
              >
                {branches
                  .filter((b) => b.isCentralPlant || !b.retailStatus || b.retailStatus === 'ACTIVE')
                  .map((b) => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Particulars / Description</label>
            <input
              type="text"
              required
              value={debtDesc}
              onChange={(e) => setDebtDesc(e.target.value)}
              placeholder="e.g. Carried forward beef supply balance"
              className="w-full vb-input text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setDebtTarget(null)} className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer">
              Cancel
            </button>
            <button type="submit" disabled={debtBusy} className="px-5 py-2 text-xs vb-btn-primary cursor-pointer disabled:opacity-50">
              {debtBusy ? 'Recording...' : 'Record Debt'}
            </button>
          </div>
        </form>
      </ModalShell>

      {/* Settle Client Debt Modal */}
      <ModalShell
        open={Boolean(settleTarget)}
        onClose={() => setSettleTarget(null)}
        title={`Settle Debt — ${settleTarget?.debtCode ?? ''}`}
        subtitle="Logs payment receipt, reduces unpaid debt & client balance, and optionally credits a Cash Account."
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!settleTarget || settleBusy) return;
            setSettleError(null);
            if (settleAmount <= 0 || settleRef.trim().length < 2) {
              setSettleError('Enter positive payment amount and reference code.');
              return;
            }
            setSettleBusy(true);
            try {
              const res = await settleClientDebt({
                customerId: settleTarget.customerId,
                debtId: settleTarget.id,
                amountKes: settleAmount,
                cashAccountId: settleAccId || undefined,
                method: settleMethod,
                referenceCode: settleRef.trim(),
              });
              if (!res.ok) {
                setSettleError(res.message);
                return;
              }
              setSettleTarget(null);
            } finally {
              setSettleBusy(false);
            }
          }}
          className="space-y-4"
        >
          {settleError && (
            <div className="p-3 rounded-xl border text-xs" style={{ backgroundColor: 'var(--vb-danger-soft)', borderColor: 'var(--vb-danger)', color: 'var(--vb-danger)' }}>
              {settleError}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Amount Paid (KSh)</label>
              <input
                type="number"
                min={1}
                required
                value={settleAmount}
                onChange={(e) => setSettleAmount(Number(e.target.value))}
                className="w-full vb-input text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Payment Method</label>
              <select
                value={settleMethod}
                onChange={(e) => setSettleMethod(e.target.value as 'BANK' | 'MPESA' | 'CASH')}
                className="w-full vb-input text-sm"
              >
                <option value="BANK">Bank EFT / RTGS</option>
                <option value="MPESA">M-Pesa Paybill</option>
                <option value="CASH">Cash</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Receipt / M-Pesa Ref</label>
              <input
                type="text"
                required
                value={settleRef}
                onChange={(e) => setSettleRef(e.target.value)}
                placeholder="e.g. KCB-99214"
                className="w-full vb-input text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Credit Account (Optional)</label>
              <select
                value={settleAccId}
                onChange={(e) => setSettleAccId(e.target.value)}
                className="w-full vb-input text-sm"
              >
                <option value="">— No Direct Cash Account Deposit —</option>
                {cashAccounts.map((a) => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setSettleTarget(null)} className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer">
              Cancel
            </button>
            <button type="submit" disabled={settleBusy} className="px-5 py-2 text-xs vb-btn-primary cursor-pointer disabled:opacity-50">
              {settleBusy ? 'Posting...' : 'Record Settlement'}
            </button>
          </div>
        </form>
      </ModalShell>

      {/* Client Special Prices & Payment Terms Modal (Finance / Admin Only) */}
      <ModalShell
        open={Boolean(termsTarget)}
        onClose={() => setTermsTarget(null)}
        title={`Special Prices & Payment Terms — ${termsTarget?.name ?? ''}`}
        subtitle="Special prices override standard tier prices for new orders only (existing orders & invoices never change)."
      >
        {termsTarget && (
          <div className="space-y-4">
            {termsError && (
              <div className="p-3 rounded-xl border text-xs" style={{ backgroundColor: 'var(--vb-danger-soft)', borderColor: 'var(--vb-danger)', color: 'var(--vb-danger)' }}>
                {termsError}
              </div>
            )}

            {/* Payment Terms Section */}
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setTermsError(null);
                setTermsBusy(true);
                try {
                  const res = await updateCustomerProfile({
                    customerId: termsTarget.id,
                    paymentTermsDays: editTermsDays,
                    email: editEmail.trim() || null,
                  });
                  if (!res.ok) setTermsError(res.message);
                } finally {
                  setTermsBusy(false);
                }
              }}
              className="p-3.5 rounded-xl border grid grid-cols-1 sm:grid-cols-3 gap-3 items-end"
              style={{ backgroundColor: 'var(--vb-bg-elevated)', borderColor: 'var(--vb-line)' }}
            >
              <div>
                <label className="block text-xs font-semibold mb-1">Invoice Terms (Days)</label>
                <input
                  type="number"
                  min={0}
                  max={365}
                  value={editTermsDays}
                  onChange={(e) => setEditTermsDays(Number(e.target.value))}
                  className="w-full vb-input text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Billing Email (Optional)</label>
                <input
                  type="email"
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  placeholder="accounts@hotel.co.ke"
                  className="w-full vb-input text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={termsBusy}
                className="px-4 py-2 text-xs vb-btn-primary cursor-pointer"
              >
                Save Terms
              </button>
            </form>

            {/* Set Special Price Per Item */}
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setTermsError(null);
                const parsed = Number(specialPriceInput);
                if (!specialPriceProdId || !Number.isFinite(parsed) || parsed <= 0) {
                  setTermsError('Select a product and enter a positive special price.');
                  return;
                }
                setTermsBusy(true);
                try {
                  const res = await setCustomerSpecialPrice({
                    customerId: termsTarget.id,
                    productId: specialPriceProdId,
                    unitPriceKes: parsed,
                    reason: specialPriceReason.trim() || undefined,
                  });
                  if (!res.ok) {
                    setTermsError(res.message);
                    return;
                  }
                  setSpecialPriceInput('');
                  setSpecialPriceReason('');
                } finally {
                  setTermsBusy(false);
                }
              }}
              className="p-3.5 rounded-xl border space-y-3"
              style={{ backgroundColor: 'var(--vb-bg-elevated)', borderColor: 'var(--vb-line-gold)' }}
            >
              <p className="text-xs font-bold" style={{ color: 'var(--vb-gold)' }}>
                Assign Special Client Price (KSh)
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <select
                  value={specialPriceProdId || sellableProducts[0]?.id || ''}
                  onChange={(e) => setSpecialPriceProdId(e.target.value)}
                  className="w-full vb-input text-xs"
                >
                  {sellableProducts.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} (/{p.unit}) · Tier {formatKes(p.tierPrices[termsTarget.tier])}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={1}
                  step="1"
                  required
                  value={specialPriceInput}
                  onChange={(e) => setSpecialPriceInput(e.target.value)}
                  placeholder="Special KSh price"
                  className="w-full vb-input text-xs tabular-nums"
                />
                <input
                  type="text"
                  value={specialPriceReason}
                  onChange={(e) => setSpecialPriceReason(e.target.value)}
                  placeholder="Reason (e.g. 2026 hotel contract)"
                  className="w-full vb-input text-xs"
                />
              </div>
              <div className="flex justify-end">
                <button type="submit" disabled={termsBusy} className="px-4 py-1.5 text-xs vb-btn-primary cursor-pointer">
                  Save Special Client Price
                </button>
              </div>
            </form>

            {/* Current Special Prices for Client */}
            <div className="space-y-2">
              <p className="text-xs font-semibold">Active Special Prices for {termsTarget.name}</p>
              {customerSpecialPrices.filter((s) => s.customerId === termsTarget.id && s.active).length === 0 ? (
                <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                  No overrides set yet — client uses {TIER_LABELS[termsTarget.tier]} tier rates (with special price fallback cleanly active).
                </p>
              ) : (
                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {customerSpecialPrices
                    .filter((s) => s.customerId === termsTarget.id && s.active)
                    .map((sp) => {
                      const prod = getProduct(sp.productId);
                      const effNow = getEffectiveProductPrice(termsTarget.id, sp.productId);
                      return (
                        <div
                          key={sp.id}
                          className="p-2.5 rounded-xl border flex items-center justify-between gap-2 text-xs"
                          style={{ backgroundColor: 'var(--vb-bg-elevated)', borderColor: 'var(--vb-line)' }}
                        >
                          <div>
                            <span className="font-semibold">{prod?.name ?? sp.productId}</span>{' '}
                            <span style={{ color: 'var(--vb-text-muted)' }}>
                              (Tier: {prod ? formatKes(prod.tierPrices[termsTarget.tier]) : '—'} -&gt;{' '}
                              <strong style={{ color: 'var(--vb-gold)' }}>
                                {formatKes(effNow ?? sp.unitPriceKes)}/{prod?.unit}
                              </strong>
                              )
                            </span>
                          </div>
                          <button
                            type="button"
                            disabled={termsBusy}
                            onClick={() =>
                              void setCustomerSpecialPrice({
                                customerId: termsTarget.id,
                                productId: sp.productId,
                                unitPriceKes: null,
                                reason: 'Reverted to standard contract tier price',
                              })
                            }
                            className="px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer"
                            style={{ borderColor: 'var(--vb-danger)', color: 'var(--vb-danger)' }}
                          >
                            Reset to Tier
                          </button>
                        </div>
                      );
                    })}
                </div>
              )}
            </div>
          </div>
        )}
      </ModalShell>
    </div>
  );
}

