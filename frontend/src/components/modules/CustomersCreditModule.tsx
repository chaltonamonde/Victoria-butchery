import {
  BookmarkCheck,
  Building2,
  CheckCircle2,
  Edit3,
  Lock,
  Plus,
  Search,
  ShieldAlert,
  Tag,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useVictoriaStore } from '../../store/storeContext';
import type { Customer, CustomerTier, Product } from '../../types/domain';
import { formatKes, formatKg, resolveOptionId, TIER_LABELS } from '../../utils/formatters';
import { EmptyState, ModalShell, StatusPill } from '../ui/MotionPrimitives';
import { CatalogProductModal } from './CatalogProductModal';

export function CustomersCreditModule() {
  const {
    role,
    roleMeta,
    customers,
    orderGuideItems,
    products,
    branches,
    getProduct,
    getAvailableStockKg,
    addCustomer,
    updateCustomerCreditLimit,
    saveCustomerOrderGuide,
  } = useVictoriaStore();

  const [tierFilter, setTierFilter] = useState<'all' | CustomerTier>('all');
  const [search, setSearch] = useState('');
  const [showPriceMatrix, setShowPriceMatrix] = useState(false);

  const [addOpen, setAddOpen] = useState(false);
  const [limitTarget, setLimitTarget] = useState<Customer | null>(null);
  const [newLimit, setNewLimit] = useState(0);
  const [clearOverdue, setClearOverdue] = useState(false);
  const [limitError, setLimitError] = useState<string | null>(null);
  const [limitBusy, setLimitBusy] = useState(false);
  const [catalogModal, setCatalogModal] = useState<{ product: Product | null } | null>(null);

  // Order Guide & PAR modal state
  const [guideTarget, setGuideTarget] = useState<Customer | null>(null);
  const [guideDraft, setGuideDraft] = useState<
    { productId: string; defaultQuantityUnits: number; parLevelKg: number; notes: string }[]
  >([]);
  const [guideError, setGuideError] = useState<string | null>(null);
  const [guideBusy, setGuideBusy] = useState(false);

  // Add Customer form state
  const [name, setName] = useState('');
  const [tier, setTier] = useState<CustomerTier>('small_butchery');
  const [city, setCity] = useState('Nakuru');
  const [route, setRoute] = useState('Nakuru Town Circuit');
  const [branchId, setBranchId] = useState('');
  const effectiveBranchId = resolveOptionId(branchId, branches);
  const [phone, setPhone] = useState('+254 7');
  const [kraPin, setKraPin] = useState('');
  const [creditLimit, setCreditLimit] = useState(150000);
  const [formError, setFormError] = useState<string | null>(null);
  const [addBusy, setAddBusy] = useState(false);

  const canEditLimits = roleMeta.canEditFinance;
  const canEditGuides = roleMeta.canEditStockAndOrders || roleMeta.canEditFinance;
  const canOnboard = role !== 'cashier';
  const sellableProducts = useMemo(() => products.filter((p) => !p.isRawInput), [products]);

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

  const filteredCustomers = useMemo(() => {
    return customers.filter((c) => {
      if (tierFilter !== 'all' && c.tier !== tierFilter) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        c.name.toLowerCase().includes(q) ||
        c.city.toLowerCase().includes(q) ||
        c.code.toLowerCase().includes(q) ||
        c.kraPin.toLowerCase().includes(q)
      );
    });
  }, [customers, search, tierFilter]);

  const handleAddCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (addBusy) return;
    setFormError(null);
    setAddBusy(true);
    try {
      const res = await addCustomer({
        name,
        tier,
        city,
        route,
        branchId: effectiveBranchId,
        phone,
        kraPin,
        creditLimit,
      });
      if (!res.ok) {
        setFormError(res.message);
        return;
      }
      setAddOpen(false);
      setName('');
      setKraPin('');
    } finally {
      setAddBusy(false);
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
              placeholder="Search Naivas, Quickmart, Nakuru, KRA PIN..."
              className="w-full pl-10 pr-4 py-2 rounded-xl border text-sm focus:outline-none"
              style={{
                backgroundColor: 'var(--vb-bg-elevated)',
                borderColor: 'var(--vb-line)',
                color: 'var(--vb-text)',
              }}
            />
          </div>

          <select
            value={tierFilter}
            onChange={(e) => setTierFilter(e.target.value as 'all' | CustomerTier)}
            className="px-3 py-2 rounded-xl border text-xs font-semibold cursor-pointer"
            style={{
              backgroundColor: 'var(--vb-bg-elevated)',
              borderColor: 'var(--vb-line)',
              color: 'var(--vb-text)',
            }}
          >
            <option value="all">All 4 Pricing Tiers ({customers.length})</option>
            <option value="internal_branch">Internal Branches</option>
            <option value="key_supermarket">Key Supermarkets</option>
            <option value="corporate_hotel">Corporate / Hotels</option>
            <option value="small_butchery">Small Butcheries</option>
          </select>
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
            {showPriceMatrix ? 'Hide Price Table' : 'Edit Meat Prices'}
          </button>

          {!canEditLimits && (
            <StatusPill label="Credit Edits: Finance/Admin Only" tone="info" />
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

          <button
            type="button"
            disabled={!canOnboard}
            onClick={() => {
              setFormError(null);
              setAddOpen(true);
            }}
            className="px-4 py-2 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <Plus className="w-4 h-4" />
            Add Customer
          </button>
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
                        {formatKes(p.tierPrices.internal_branch)}
                      </td>
                      <td className="py-2.5 px-4 text-right tabular-nums" style={{ color: 'var(--vb-gold)' }}>
                        {formatKes(p.tierPrices.key_supermarket)}
                      </td>
                      <td className="py-2.5 px-4 text-right tabular-nums">
                        {formatKes(p.tierPrices.corporate_hotel)}
                      </td>
                      <td className="py-2.5 px-4 text-right tabular-nums">
                        {formatKes(p.tierPrices.small_butchery)}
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
                        {c.code} · KRA {c.kraPin}
                      </span>
                      <StatusPill label={TIER_LABELS[c.tier]} tone="gold" />
                    </div>
                    <h3 className="font-display text-lg font-semibold mt-1">{c.name}</h3>
                    <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
                      {c.route} · {c.phone}
                    </p>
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
                      onClick={() => openGuideModal(c)}
                      className="px-3 py-1 rounded-full vb-btn-secondary text-[11px] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <BookmarkCheck className="w-3 h-3" />
                      Saved Cuts ({orderGuideItems.filter((g) => g.customerId === c.id).length})
                    </button>

                    {canEditLimits && (
                      <button
                        type="button"
                        onClick={() => {
                          setLimitError(null);
                          setClearOverdue(false);
                          setNewLimit(c.creditLimit);
                          setLimitTarget(c);
                        }}
                        className="px-3 py-1 rounded-lg border font-semibold inline-flex items-center gap-1 cursor-pointer"
                        style={{ borderColor: 'var(--vb-line-gold)', color: 'var(--vb-gold)' }}
                      >
                        <Edit3 className="w-3 h-3" />
                        Adjust Limit
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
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

      {/* Onboard Customer Modal */}
      <ModalShell
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Onboard New Customer Account"
        subtitle="Links customer to one of 4 pricing tiers and stores KRA PIN for future eTIMS invoices."
      >
        <form onSubmit={handleAddCustomer} className="space-y-4">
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
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold mb-1">Business / Client Name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Cleanshelf Supermarkets (Nakuru West)"
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Pricing Tier</label>
              <select
                value={tier}
                onChange={(e) => setTier(e.target.value as CustomerTier)}
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              >
                <option value="key_supermarket">Key Supermarket</option>
                <option value="corporate_hotel">Corporate / Hotel</option>
                <option value="small_butchery">Small Butchery</option>
                <option value="internal_branch">Internal Branch</option>
              </select>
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
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">City / Town</label>
              <input
                type="text"
                required
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Delivery Route</label>
              <input
                type="text"
                required
                value={route}
                onChange={(e) => setRoute(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Phone</label>
              <input
                type="text"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border text-sm"
                style={{
                  backgroundColor: 'var(--vb-bg-elevated)',
                  borderColor: 'var(--vb-line)',
                  color: 'var(--vb-text)',
                }}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">KRA PIN (eTIMS Ready)</label>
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

            {canEditLimits && (
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold mb-1">Initial Credit Limit (KSh)</label>
                <input
                  type="number"
                  min={0}
                  step={10000}
                  value={creditLimit}
                  onChange={(e) => setCreditLimit(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border text-sm tabular-nums"
                  style={{
                    backgroundColor: 'var(--vb-bg-elevated)',
                    borderColor: 'var(--vb-line)',
                    color: 'var(--vb-text)',
                  }}
                />
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setAddOpen(false)}
              className="px-4 py-2 text-xs vb-btn-secondary cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={addBusy}
              className="px-5 py-2 text-xs vb-btn-primary cursor-pointer disabled:opacity-50"
            >
              {addBusy ? 'Saving...' : 'Save Customer'}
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
                        Free in Fridge: {formatKg(freeKg)} {belowPar ? '(Running Low)' : '(Enough Stock)'}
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
    </div>
  );
}

