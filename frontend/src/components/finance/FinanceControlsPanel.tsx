import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Download,
  Eye,
  History,
  Lock,
  Package,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  Search,
  ShieldCheck,
  Tag,
  Unlock,
  Users,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  victoriaApi,
  type FinanceEmployeeAccount,
  type FinanceItemsPricesResponse,
  type FinanceStockControlResponse,
  type FinancialPeriodItem,
} from '../../api/victoriaApi';
import { useVictoriaStore } from '../../store/storeContext';
import { formatKes, formatKg, formatNairobiTime } from '../../utils/formatters';

function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const esc = (v: string | number) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

// ==================== C3: READ-ONLY EMPLOYEES' ACCOUNTS ====================

export function FinanceEmployeeAccountsPanel() {
  const [accounts, setAccounts] = useState<FinanceEmployeeAccount[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await victoriaApi.fetchEmployeeAccountsReadOnly();
      setAccounts(res.accounts);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load employee accounts.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    victoriaApi
      .fetchEmployeeAccountsReadOnly()
      .then((res) => {
        if (active) {
          setAccounts(res.accounts);
          setError(null);
        }
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Could not load employee accounts.');
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return accounts;
    return accounts.filter(
      (a) =>
        a.name.toLowerCase().includes(q) ||
        a.email.toLowerCase().includes(q) ||
        a.role.toLowerCase().includes(q) ||
        a.branchName.toLowerCase().includes(q)
    );
  }, [accounts, search]);

  return (
    <div className="space-y-4">
      <div className="vb-soft-glass rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--vb-accent)]">
            <Users className="w-4 h-4" />
            Employees&apos; Accounts Directory (Read-Only)
          </div>
          <h3 className="text-lg font-extrabold text-[var(--vb-text)] mt-0.5">
            Who Is Using Which Account &amp; Outlet
          </h3>
          <p className="text-xs text-[var(--vb-text-muted)] mt-0.5">
            Shows staff name, role, assigned outlet, last login, and active/disabled status. No passwords, PINs, or edit controls are shown.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--vb-success-soft)] border border-[var(--vb-task-green-border)] text-[11px] font-bold text-[var(--vb-success)]">
            <Eye className="w-3.5 h-3.5" /> View Only
          </span>
          <button
            type="button"
            onClick={() => void load()}
            className="px-3 py-1.5 rounded-xl border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] text-[var(--vb-text)] text-xs font-bold inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>
      </div>

      <div className="vb-soft-glass rounded-2xl p-3 flex items-center gap-2">
        <Search className="w-4 h-4 text-[var(--vb-text-muted)] ml-1" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search employee name, role, email, or outlet..."
          className="w-full bg-transparent text-xs font-semibold text-[var(--vb-text)] outline-none"
        />
      </div>

      {error && (
        <div className="rounded-xl bg-[var(--vb-danger-soft)] border border-[var(--vb-task-red-border)] px-4 py-3 text-xs font-semibold text-[var(--vb-danger)]">
          {error}
        </div>
      )}

      <div className="vb-soft-glass rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[var(--vb-bg-elevated)] text-[var(--vb-text-muted)] uppercase text-[10px] tracking-wider">
              <tr>
                <th className="px-4 py-3">Employee &amp; Login Account</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">Linked Outlet / Branch</th>
                <th className="px-4 py-3">Last Login</th>
                <th className="px-4 py-3 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--vb-line-strong)]">
              {filtered.map((a) => (
                <tr key={a.id} className="hover:bg-[var(--vb-panel-hover)]">
                  <td className="px-4 py-3">
                    <div className="font-bold text-[var(--vb-text)]">{a.name}</div>
                    <div className="text-[11px] text-[var(--vb-text-muted)]">{a.email}</div>
                  </td>
                  <td className="px-4 py-3">
                    <span className="px-2.5 py-0.5 rounded-full bg-[var(--vb-bg-elevated)] border border-[var(--vb-line-strong)] text-[10px] font-bold text-[var(--vb-text)]">
                      {a.role.replace(/_/g, ' ')}
                    </span>
                  </td>
                  <td className="px-4 py-3 font-semibold text-[var(--vb-text)]">
                    {a.branchName}
                    <div className="text-[10px] text-[var(--vb-text-muted)]">{a.branchCode}</div>
                  </td>
                  <td className="px-4 py-3 text-[var(--vb-text)]">
                    {a.lastLoginAt ? formatNairobiTime(a.lastLoginAt) : 'Never logged in'}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                        a.active
                          ? 'bg-[var(--vb-success-soft)] text-[var(--vb-success)]'
                          : 'bg-[var(--vb-danger-soft)] text-[var(--vb-danger)]'
                      }`}
                    >
                      {a.active ? 'Active' : 'Disabled'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ==================== C4: FINANCIAL PERIODS MANAGEMENT ====================

export function FinancePeriodsPanel() {
  const { role, pushToast } = useVictoriaStore();
  const [periods, setPeriods] = useState<FinancialPeriodItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [showOpenModal, setShowOpenModal] = useState(false);
  const [newType, setNewType] = useState<'MONTHLY' | 'ANNUAL'>('MONTHLY');
  const [newKey, setNewKey] = useState('2027-01');
  const [newNotes, setNewNotes] = useState('');

  const [reopenTarget, setReopenTarget] = useState<FinancialPeriodItem | null>(null);
  const [reopenReason, setReopenReason] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const isDirector = role === 'admin';

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await victoriaApi.fetchFinancialPeriods();
      setPeriods(res.periods);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load financial periods.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    victoriaApi
      .fetchFinancialPeriods()
      .then((res) => {
        if (active) {
          setPeriods(res.periods);
          setError(null);
        }
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Could not load financial periods.');
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const handleOpenPeriod = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusyId('open-new');
    try {
      await victoriaApi.openFinancialPeriod({
        periodType: newType,
        periodKey: newKey.trim(),
        notes: newNotes.trim() || undefined,
      });
      pushToast({ tone: 'success', title: `Opened Period ${newKey.trim()}` });
      setShowOpenModal(false);
      setNewNotes('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open period.');
    } finally {
      setBusyId(null);
    }
  };

  const handleClose = async (p: FinancialPeriodItem) => {
    setError(null);
    setBusyId(p.id);
    try {
      await victoriaApi.closeFinancialPeriod(p.id);
      pushToast({
        tone: 'success',
        title: `Closed ${p.label}`,
        description: `Transactions dated in ${p.periodKey} are now locked on the server.`,
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : `Could not close ${p.label}.`);
    } finally {
      setBusyId(null);
    }
  };

  const handleReopen = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reopenTarget) return;
    setError(null);
    setBusyId(reopenTarget.id);
    try {
      await victoriaApi.reopenFinancialPeriod(reopenTarget.id, reopenReason.trim());
      pushToast({
        tone: 'warning',
        title: `Reopened ${reopenTarget.label}`,
        description: 'Logged to Audit Trail and notified Finance.',
      });
      setReopenTarget(null);
      setReopenReason('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reopen period.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="vb-soft-glass rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--vb-accent)]">
            <CalendarClock className="w-4 h-4" />
            Monthly &amp; Annual Financial Periods
          </div>
          <h3 className="text-lg font-extrabold text-[var(--vb-text)] mt-0.5">
            Lock Closed Books &amp; Track Authorised Reopens
          </h3>
          <p className="text-xs text-[var(--vb-text-muted)] mt-0.5">
            Closed periods cannot be edited or posted into on the server. Only the Director can reopen a closed period with a logged written reason.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowOpenModal(true)}
            className="px-4 py-2 rounded-xl bg-[var(--vb-accent)] text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm"
          >
            <Plus className="w-4 h-4" /> Open Period
          </button>
          <button
            type="button"
            onClick={() => void load()}
            className="px-3 py-2 rounded-xl border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] text-[var(--vb-text)] text-xs font-bold inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl bg-[var(--vb-danger-soft)] border border-[var(--vb-task-red-border)] px-4 py-3 text-xs font-semibold text-[var(--vb-danger)]">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {periods.map((p) => {
          const isClosed = p.status === 'CLOSED';
          const blockerCount =
            p.pendingBlockers.pendingCashTransactions +
            p.pendingBlockers.pendingDailySales +
            p.pendingBlockers.pendingSupplierInvoices +
            p.pendingBlockers.openChildMonths;

          return (
            <div key={p.id} className="vb-soft-glass rounded-2xl p-4 sm:p-5 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--vb-text-muted)]">
                    {p.periodType} PERIOD · {p.periodKey}
                  </span>
                  <h4 className="text-base font-extrabold text-[var(--vb-text)]">{p.label}</h4>
                </div>
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-extrabold ${
                    isClosed
                      ? 'bg-[var(--vb-danger-soft)] text-[var(--vb-danger)] border border-[var(--vb-task-red-border)]'
                      : 'bg-[var(--vb-success-soft)] text-[var(--vb-success)] border border-[var(--vb-task-green-border)]'
                  }`}
                >
                  {isClosed ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                  {isClosed ? 'CLOSED (LOCKED)' : 'OPEN'}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <div className="rounded-xl bg-[var(--vb-panel-solid)] text-[var(--vb-text)] border border-[var(--vb-line-strong)] p-2.5">
                  <div className="text-[10px] text-[var(--vb-text-muted)]">Revenue</div>
                  <div className="font-extrabold text-[var(--vb-text)]">{formatKes(p.revenueKes)}</div>
                </div>
                <div className="rounded-xl bg-[var(--vb-panel-solid)] text-[var(--vb-text)] border border-[var(--vb-line-strong)] p-2.5">
                  <div className="text-[10px] text-[var(--vb-text-muted)]">COGS + Losses</div>
                  <div className="font-extrabold text-[var(--vb-text)]">
                    {formatKes(p.cogsKes + p.lossesKes)}
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--vb-panel-solid)] text-[var(--vb-text)] border border-[var(--vb-line-strong)] p-2.5">
                  <div className="text-[10px] text-[var(--vb-text-muted)]">Expenses</div>
                  <div className="font-extrabold text-[var(--vb-text)]">{formatKes(p.expensesKes)}</div>
                </div>
                <div className="rounded-xl bg-[var(--vb-panel-solid)] text-[var(--vb-text)] border border-[var(--vb-line-strong)] p-2.5">
                  <div className="text-[10px] text-[var(--vb-text-muted)]">Net Profit</div>
                  <div
                    className={`font-extrabold ${
                      p.netProfitKes >= 0 ? 'text-[var(--vb-success)]' : 'text-[var(--vb-danger)]'
                    }`}
                  >
                    {formatKes(p.netProfitKes)}
                  </div>
                </div>
              </div>

              {!isClosed && blockerCount > 0 && (
                <div className="rounded-xl bg-[var(--vb-warning-soft)] border border-[var(--vb-warning)]/40 px-3 py-2 text-[11px] font-semibold text-[var(--vb-warning)]">
                  Closing rule: resolve {p.pendingBlockers.pendingCashTransactions} pending cash,{' '}
                  {p.pendingBlockers.pendingDailySales} pending daily sales,{' '}
                  {p.pendingBlockers.pendingSupplierInvoices} unpaid bills,{' '}
                  {p.pendingBlockers.openChildMonths} open months before closing.
                </div>
              )}

              {isClosed && p.closedByName && (
                <div className="text-[11px] text-[var(--vb-text-muted)]">
                  Closed by <strong>{p.closedByName}</strong> on{' '}
                  {p.closedAt ? formatNairobiTime(p.closedAt) : '—'}
                </div>
              )}

              {p.reopenCount > 0 && (
                <div className="text-[11px] text-[var(--vb-warning)] bg-[var(--vb-warning-soft)] rounded-lg px-2.5 py-1.5 border border-[var(--vb-warning)]/40">
                  Reopened {p.reopenCount}x — last by <strong>{p.lastReopenedByName}</strong>: &ldquo;
                  {p.lastReopenReason}&rdquo;
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                {!isClosed ? (
                  <button
                    type="button"
                    disabled={busyId === p.id || blockerCount > 0}
                    onClick={() => void handleClose(p)}
                    className="px-3.5 py-2 rounded-xl bg-[var(--vb-accent)] text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-45"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    {busyId === p.id ? 'Closing...' : `Close ${p.label}`}
                  </button>
                ) : isDirector ? (
                  <button
                    type="button"
                    onClick={() => {
                      setReopenTarget(p);
                      setReopenReason('');
                    }}
                    className="px-3.5 py-2 rounded-xl bg-amber-700 hover:bg-amber-800 text-white text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <Unlock className="w-3.5 h-3.5" />
                    Director Reopen (Logged)
                  </button>
                ) : (
                  <span className="text-[11px] font-semibold text-[var(--vb-text-muted)] inline-flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5" /> Only Director can reopen a closed period
                  </span>
                )}
              </div>

              {p.events.length > 0 && (
                <div className="border-t border-[var(--vb-line-strong)] pt-2.5 space-y-1">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--vb-text-muted)]">
                    Period Audit Log
                  </div>
                  {p.events.slice(0, 4).map((ev) => (
                    <div key={ev.id} className="text-[11px] text-[var(--vb-text-muted)] flex justify-between gap-2">
                      <span>
                        <strong className="text-[var(--vb-text)]">{ev.action}</strong> by {ev.actorName}
                        {ev.reason ? ` — "${ev.reason}"` : ''}
                      </span>
                      <span className="shrink-0">{formatNairobiTime(ev.createdAt)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Open New Period Modal */}
      {showOpenModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleOpenPeriod}
            className="w-full max-w-md rounded-2xl bg-[var(--vb-panel-solid)] border border-[var(--vb-line-strong)] shadow-2xl p-5 space-y-3.5"
          >
            <div className="flex items-center justify-between border-b border-[var(--vb-line-strong)] pb-3">
              <h4 className="text-base font-extrabold text-[var(--vb-text)]">Open Financial Period</h4>
              <button type="button" onClick={() => setShowOpenModal(false)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {(['MONTHLY', 'ANNUAL'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => {
                    setNewType(t);
                    setNewKey(t === 'MONTHLY' ? '2027-01' : '2027');
                  }}
                  className={`py-2 rounded-xl text-xs font-bold border ${
                    newType === t
                      ? 'bg-[var(--vb-accent)] text-white border-[var(--vb-accent)]'
                      : 'bg-[var(--vb-panel-solid)] text-[var(--vb-text)] border-[var(--vb-line-strong)]'
                  }`}
                >
                  {t === 'MONTHLY' ? 'Monthly (YYYY-MM)' : 'Annual (YYYY)'}
                </button>
              ))}
            </div>
            <div>
              <label className="block text-[11px] font-bold text-[var(--vb-text-muted)] mb-1">
                Period Key *
              </label>
              <input
                type="text"
                required
                value={newKey}
                onChange={(e) => setNewKey(e.target.value)}
                placeholder={newType === 'MONTHLY' ? '2027-01' : '2027'}
                className="w-full rounded-xl border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] text-[var(--vb-text)] px-3 py-2 text-xs font-semibold"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-[var(--vb-text-muted)] mb-1">
                Notes (Optional)
              </label>
              <input
                type="text"
                value={newNotes}
                onChange={(e) => setNewNotes(e.target.value)}
                className="w-full rounded-xl border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] text-[var(--vb-text)] px-3 py-2 text-xs font-semibold"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowOpenModal(false)}
                className="px-4 py-2 rounded-xl border border-[var(--vb-line-strong)] text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId === 'open-new'}
                className="px-4 py-2 rounded-xl bg-[var(--vb-accent)] text-white text-xs font-bold"
              >
                Open Period
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Director Reopen Modal */}
      {reopenTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleReopen}
            className="w-full max-w-md rounded-2xl bg-[var(--vb-panel-solid)] border border-[var(--vb-line-strong)] shadow-2xl p-5 space-y-3.5"
          >
            <div className="flex items-center justify-between border-b border-[var(--vb-line-strong)] pb-3">
              <h4 className="text-base font-extrabold text-[var(--vb-text)]">
                Reopen Closed Period — {reopenTarget.label}
              </h4>
              <button type="button" onClick={() => setReopenTarget(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[var(--vb-text-muted)]">
              Reopening unlocks posting for <strong>{reopenTarget.periodKey}</strong>. A written reason is permanently saved to the Audit Trail.
            </p>
            <div>
              <label className="block text-[11px] font-bold text-[var(--vb-text-muted)] mb-1">
                Authorisation Reason *
              </label>
              <textarea
                rows={3}
                required
                minLength={5}
                value={reopenReason}
                onChange={(e) => setReopenReason(e.target.value)}
                placeholder="Explain why this closed period is being reopened..."
                className="w-full rounded-xl border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] text-[var(--vb-text)] px-3 py-2 text-xs font-semibold"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReopenTarget(null)}
                className="px-4 py-2 rounded-xl border border-[var(--vb-line-strong)] text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId === reopenTarget.id}
                className="px-4 py-2 rounded-xl bg-amber-700 text-white text-xs font-bold"
              >
                Confirm Logged Reopen
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

// ==================== C5 + OPT-4: UNIFIED READ-ONLY STOCK CONTROL & LOSSES REPORT ====================

export function FinanceStockControlPanel() {
  const [data, setData] = useState<FinanceStockControlResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [subTab, setSubTab] = useState<'levels' | 'movements' | 'low_stock' | 'losses'>('levels');
  const [stageFilter, setStageFilter] = useState<'ALL' | 'STORE' | 'PRODUCTION' | 'BUTCHERY'>('ALL');
  const [dirFilter, setDirFilter] = useState<'ALL' | 'IN' | 'OUT'>('ALL');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await victoriaApi.fetchFinanceStockControl();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load stock control.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    victoriaApi
      .fetchFinanceStockControl()
      .then((res) => {
        if (active) {
          setData(res);
          setError(null);
        }
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Could not load stock control.');
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const filteredBatches = useMemo(() => {
    const list = data?.batches ?? [];
    if (stageFilter === 'ALL') return list;
    return list.filter((b) => b.locationStage === stageFilter);
  }, [data, stageFilter]);

  const filteredMovements = useMemo(() => {
    const list = data?.movements ?? [];
    if (dirFilter === 'ALL') return list;
    return list.filter((m) => m.direction === dirFilter);
  }, [data, dirFilter]);

  return (
    <div className="space-y-4">
      <div className="vb-soft-glass rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--vb-accent)]">
            <Package className="w-4 h-4" />
            Stock Control &amp; Losses Report (Read-Only)
          </div>
          <h3 className="text-lg font-extrabold text-[var(--vb-text)] mt-0.5">
            Live Stock Levels, Valuation, Movements In/Out, Low Stock &amp; Losses by Reason
          </h3>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--vb-success-soft)] border border-[var(--vb-task-green-border)] text-[11px] font-bold text-[var(--vb-success)]">
            <Eye className="w-3.5 h-3.5" /> Read-Only Control
          </span>
          <button
            type="button"
            onClick={() => void load()}
            className="px-3 py-1.5 rounded-xl border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] text-[var(--vb-text)] text-xs font-bold inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl bg-[var(--vb-danger-soft)] border border-[var(--vb-task-red-border)] px-4 py-3 text-xs font-semibold text-[var(--vb-danger)]">
          {error}
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="vb-soft-glass rounded-2xl p-4">
          <div className="text-[11px] font-bold uppercase text-[var(--vb-text-muted)]">Total Stock Weight</div>
          <div className="text-xl font-extrabold text-[var(--vb-text)] mt-1">
            {formatKg(data?.summary.totalStockKg ?? 0)}
          </div>
          <div className="text-[11px] text-[var(--vb-text-muted)] mt-0.5">Store + Production + Butcheries</div>
        </div>
        <div className="vb-soft-glass rounded-2xl p-4">
          <div className="text-[11px] font-bold uppercase text-[var(--vb-accent)]">Total Stock Value</div>
          <div className="text-xl font-extrabold text-[var(--vb-accent)] mt-1">
            {data?.summary.totalStockValueKes != null ? formatKes(data.summary.totalStockValueKes) : '—'}
          </div>
          <div className="text-[11px] text-[var(--vb-text-muted)] mt-0.5">At unit cost per batch</div>
        </div>
        <div className="vb-soft-glass rounded-2xl p-4">
          <div className="text-[11px] font-bold uppercase text-[var(--vb-warning)]">Low-Stock Alerts</div>
          <div className="text-xl font-extrabold text-[var(--vb-warning)] mt-1">
            {data?.summary.lowStockCount ?? 0} item(s)
          </div>
          <div className="text-[11px] text-[var(--vb-text-muted)] mt-0.5">Below Store reorder level</div>
        </div>
        <div className="vb-soft-glass rounded-2xl p-4">
          <div className="text-[11px] font-bold uppercase text-[var(--vb-danger)]">Total Recorded Losses</div>
          <div className="text-xl font-extrabold text-[var(--vb-danger)] mt-1">
            {data?.summary.totalLossValueKes != null ? formatKes(data.summary.totalLossValueKes) : '—'}
          </div>
          <div className="text-[11px] text-[var(--vb-text-muted)] mt-0.5">
            {formatKg(data?.summary.totalLossKg ?? 0)} across Store, Prod &amp; Outlets
          </div>
        </div>
      </div>

      {/* Stage breakdown cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {(data?.summary.byStage ?? []).map((st) => (
          <div key={st.stage} className="vb-soft-glass rounded-xl p-3.5 flex items-center justify-between">
            <div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--vb-text-muted)]">
                {st.stage}
              </div>
              <div className="text-base font-extrabold text-[var(--vb-text)]">{formatKg(st.totalKg)}</div>
              <div className="text-[11px] text-[var(--vb-text-muted)]">{st.batchCount} active batch(es)</div>
            </div>
            <div className="text-right">
              <div className="text-xs font-extrabold text-[var(--vb-accent)]">
                {st.valueKes != null ? formatKes(st.valueKes) : '—'}
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Sub-Tabs */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            ['levels', 'Stock Levels & Value'],
            ['movements', 'Movements In & Out'],
            ['low_stock', `Low Stock (${data?.lowStockItems.length ?? 0})`],
            ['losses', `Losses & Returns Report (${data?.losses.length ?? 0})`],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setSubTab(k)}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold ${
              subTab === k
                ? 'bg-[var(--vb-accent)] text-white'
                : 'bg-[var(--vb-panel-solid)] border border-[var(--vb-line-strong)] text-[var(--vb-text)]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {subTab === 'levels' && (
        <div className="vb-soft-glass rounded-2xl overflow-hidden">
          <div className="p-3 border-b border-[var(--vb-line-strong)] flex flex-wrap gap-1.5">
            {(['ALL', 'STORE', 'PRODUCTION', 'BUTCHERY'] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setStageFilter(s)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                  stageFilter === s
                    ? 'bg-[var(--vb-accent)] text-white'
                    : 'bg-[var(--vb-panel-solid)] text-[var(--vb-text)] border border-[var(--vb-line-strong)]'
                }`}
              >
                {s}
              </button>
            ))}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[var(--vb-bg-elevated)] text-[10px] uppercase text-[var(--vb-text-muted)]">
                <tr>
                  <th className="px-4 py-2.5">Batch</th>
                  <th className="px-4 py-2.5">Stage &amp; Location</th>
                  <th className="px-4 py-2.5">Item</th>
                  <th className="px-4 py-2.5 text-right">Remaining</th>
                  <th className="px-4 py-2.5 text-right">Cost / kg</th>
                  <th className="px-4 py-2.5 text-right">Stock Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--vb-line-strong)]">
                {filteredBatches.map((b) => (
                  <tr key={b.id}>
                    <td className="px-4 py-2.5 font-bold">{b.batchCode}</td>
                    <td className="px-4 py-2.5">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[var(--vb-bg-elevated)]">
                        {b.locationStage}
                      </span>
                      <div className="text-[10px] text-[var(--vb-text-muted)] mt-0.5">
                        {b.branchName} · {b.coldRoomName}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 font-semibold">{b.productName}</td>
                    <td className="px-4 py-2.5 text-right font-bold">{formatKg(b.remainingKg)}</td>
                    <td className="px-4 py-2.5 text-right text-[var(--vb-text-muted)]">
                      {b.unitCostPerKg != null ? formatKes(b.unitCostPerKg) : '—'}
                    </td>
                    <td className="px-4 py-2.5 text-right font-extrabold text-[var(--vb-accent)]">
                      {b.stockValueKes != null ? formatKes(b.stockValueKes) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'movements' && (
        <div className="vb-soft-glass rounded-2xl overflow-hidden">
          <div className="p-3 border-b border-[var(--vb-line-strong)] flex gap-1.5">
            {(['ALL', 'IN', 'OUT'] as const).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDirFilter(d)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                  dirFilter === d
                    ? 'bg-[var(--vb-accent)] text-white'
                    : 'bg-[var(--vb-panel-solid)] text-[var(--vb-text)] border border-[var(--vb-line-strong)]'
                }`}
              >
                {d === 'ALL' ? 'All Movements' : d === 'IN' ? 'Stock IN' : 'Stock OUT'}
              </button>
            ))}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[var(--vb-bg-elevated)] text-[10px] uppercase text-[var(--vb-text-muted)]">
                <tr>
                  <th className="px-4 py-2.5">Ref &amp; Date</th>
                  <th className="px-4 py-2.5">Direction &amp; Type</th>
                  <th className="px-4 py-2.5">Item</th>
                  <th className="px-4 py-2.5 text-right">Weight</th>
                  <th className="px-4 py-2.5">Sent By &rarr; Received By</th>
                  <th className="px-4 py-2.5 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--vb-line-strong)]">
                {filteredMovements.map((m) => (
                  <tr key={m.id}>
                    <td className="px-4 py-2.5">
                      <div className="font-bold">{m.movementCode}</div>
                      <div className="text-[10px] text-[var(--vb-text-muted)]">{formatNairobiTime(m.createdAt)}</div>
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          m.direction === 'IN'
                            ? 'bg-[var(--vb-success-soft)] text-[var(--vb-success)]'
                            : 'bg-[var(--vb-warning-soft)] text-[var(--vb-warning)]'
                        }`}
                      >
                        {m.direction}
                      </span>{' '}
                      <span className="text-[11px] font-semibold">
                        {m.movementType.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 font-semibold">{m.productName}</td>
                    <td className="px-4 py-2.5 text-right font-bold">{formatKg(m.quantityKg)}</td>
                    <td className="px-4 py-2.5 text-[11px]">
                      {m.createdByName} &rarr;{' '}
                      <strong>{m.receivedByName ?? 'Waiting confirmation'}</strong>
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[var(--vb-bg-elevated)]">
                        {m.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'low_stock' && (
        <div className="vb-soft-glass rounded-2xl p-4 space-y-2">
          {(data?.lowStockItems ?? []).length === 0 ? (
            <div className="py-6 text-center text-xs text-[var(--vb-success)] font-semibold flex items-center justify-center gap-2">
              <CheckCircle2 className="w-4 h-4" /> All items in Store are above their reorder levels.
            </div>
          ) : (
            (data?.lowStockItems ?? []).map((item) => (
              <div
                key={item.productId}
                className="rounded-xl border border-[var(--vb-warning)]/40 bg-[var(--vb-warning-soft)] p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-[var(--vb-warning)] shrink-0" />
                  <div>
                    <div className="font-bold text-[var(--vb-warning)]">{item.name}</div>
                    <div className="text-[11px] text-[var(--vb-warning)]">
                      {item.sku} · Reorder level {formatKg(item.reorderLevelKg)}
                    </div>
                  </div>
                </div>
                <div className="text-right">
                  <div className="font-extrabold text-[var(--vb-danger)]">
                    Only {formatKg(item.freeStoreKg)} left in Store
                  </div>
                  <div className="text-[11px] text-[var(--vb-warning)]">
                    Short by {formatKg(item.shortfallKg)}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {subTab === 'losses' && (
        <div className="space-y-3">
          {/* OPT-4: Losses by Reason breakdown */}
          <div className="vb-soft-glass rounded-2xl p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-extrabold text-[var(--vb-text)]">
                Losses &amp; Damaged Returns by Reason
              </h4>
              <button
                type="button"
                onClick={() =>
                  downloadCsv(
                    'victoria_losses_reason_report.csv',
                    ['Code', 'Reason Group', 'Item', 'Location', 'Weight (kg)', 'Value (KSh)', 'Recorded By', 'Date', 'Detail'],
                    (data?.losses ?? []).map((l) => [
                      l.code,
                      l.reasonGroup,
                      l.productName,
                      l.location,
                      l.weightKg,
                      l.valueKes,
                      l.recordedBy,
                      l.recordedAt.slice(0, 10),
                      l.detail,
                    ])
                  )
                }
                className="px-3 py-1.5 rounded-xl border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] text-[var(--vb-text)] text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" /> Export Losses CSV
              </button>
            </div>
            {(data?.lossesByReason ?? []).map((r) => (
              <div
                key={r.reasonGroup}
                className="rounded-xl border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] text-[var(--vb-text)] p-3 flex items-center justify-between text-xs"
              >
                <div>
                  <div className="font-bold text-[var(--vb-text)]">{r.reasonGroup}</div>
                  <div className="text-[11px] text-[var(--vb-text-muted)]">{r.count} incident(s)</div>
                </div>
                <div className="text-right">
                  <div className="font-extrabold text-[var(--vb-danger)]">
                    {r.totalValueKes != null ? formatKes(r.totalValueKes) : '—'}
                  </div>
                  <div className="text-[11px] text-[var(--vb-text-muted)]">{formatKg(r.totalKg)}</div>
                </div>
              </div>
            ))}
          </div>

          <div className="vb-soft-glass rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[var(--vb-bg-elevated)] text-[10px] uppercase text-[var(--vb-text-muted)]">
                  <tr>
                    <th className="px-4 py-2.5">Code &amp; Date</th>
                    <th className="px-4 py-2.5">Reason</th>
                    <th className="px-4 py-2.5">Item &amp; Location</th>
                    <th className="px-4 py-2.5 text-right">Weight</th>
                    <th className="px-4 py-2.5 text-right">Loss Value</th>
                    <th className="px-4 py-2.5">Recorded By</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--vb-line-strong)]">
                  {(data?.losses ?? []).map((l) => (
                    <tr key={l.id}>
                      <td className="px-4 py-2.5">
                        <div className="font-bold">{l.code}</div>
                        <div className="text-[10px] text-[var(--vb-text-muted)]">{formatNairobiTime(l.recordedAt)}</div>
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="font-bold text-[var(--vb-danger)]">{l.reasonGroup}</div>
                        <div className="text-[10px] text-[var(--vb-text-muted)]">{l.detail}</div>
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="font-semibold">{l.productName}</div>
                        <div className="text-[10px] text-[var(--vb-text-muted)]">{l.location}</div>
                      </td>
                      <td className="px-4 py-2.5 text-right font-bold">{formatKg(l.weightKg)}</td>
                      <td className="px-4 py-2.5 text-right font-extrabold text-[var(--vb-danger)]">
                        {l.valueKes != null ? formatKes(l.valueKes) : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-[11px]">{l.recordedBy}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ==================== C6: ITEMS, CURRENT PRICES & PRICE HISTORY ====================

export function FinanceItemsPricesPanel() {
  const { openDocument } = useVictoriaStore();
  const [data, setData] = useState<FinanceItemsPricesResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [unpricedOnly, setUnpricedOnly] = useState(false);
  const [belowCostOnly, setBelowCostOnly] = useState(false);
  const [tab, setTab] = useState<'catalog' | 'charged' | 'history'>('catalog');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await victoriaApi.fetchFinanceItemsPrices();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load items and prices.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    victoriaApi
      .fetchFinanceItemsPrices()
      .then((res) => {
        if (active) {
          setData(res);
          setError(null);
        }
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Could not load items and prices.');
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const unpricedCount = useMemo(
    () =>
      (data?.items ?? []).filter(
        (i) =>
          i.retailPriceKes == null &&
          i.tierPrices.KEY_SUPERMARKET == null &&
          i.tierPrices.CORPORATE_HOTEL == null &&
          i.tierPrices.SMALL_BUTCHERY == null &&
          i.tierPrices.INTERNAL_BRANCH == null
      ).length,
    [data]
  );

  const belowCostCount = useMemo(
    () => data?.belowCostCount ?? (data?.items ?? []).filter((i) => i.belowCost).length,
    [data]
  );

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = (data?.items ?? []).filter((i) => {
      if (belowCostOnly && !i.belowCost) return false;
      if (!unpricedOnly) return true;
      return (
        i.retailPriceKes == null &&
        i.tierPrices.KEY_SUPERMARKET == null &&
        i.tierPrices.CORPORATE_HOTEL == null &&
        i.tierPrices.SMALL_BUTCHERY == null &&
        i.tierPrices.INTERNAL_BRANCH == null
      );
    });
    if (!q) return list;
    return list.filter(
      (i) =>
        i.name.toLowerCase().includes(q) ||
        i.sku.toLowerCase().includes(q) ||
        i.category.toLowerCase().includes(q)
    );
  }, [belowCostOnly, data, search, unpricedOnly]);

  const filteredCharged = useMemo(() => {
    const q = search.trim().toLowerCase();
    const rows = (data?.chargedPrices ?? []).filter((c) => (belowCostOnly ? c.belowCost : true));
    if (!q) return rows;
    return rows.filter(
      (c) =>
        c.productName.toLowerCase().includes(q) ||
        c.productSku.toLowerCase().includes(q) ||
        c.customerName.toLowerCase().includes(q) ||
        c.docNumber.toLowerCase().includes(q)
    );
  }, [belowCostOnly, data, search]);

  const handleExportMarginCsv = () => {
    if (!data) return;
    if (tab === 'charged') {
      downloadCsv(
        'victoria-butchery-actual-charged-prices.csv',
        [
          'Date',
          'Source',
          'Doc #',
          'Customer / Counter',
          'Item',
          'SKU',
          'Qty',
          'Charged Price (KSh)',
          'Buying Cost (KSh)',
          'Margin (KSh)',
          'Margin %',
          'Below Cost',
        ],
        filteredCharged.map((c) => [
          c.date.slice(0, 10),
          c.source,
          c.docNumber,
          c.customerName,
          c.productName,
          c.productSku,
          c.quantity,
          c.chargedUnitPriceKes,
          c.buyingCostPerKg ?? '',
          c.marginKes ?? '',
          c.marginPct ?? '',
          c.belowCost ? 'YES - BELOW COST' : 'NO',
        ])
      );
      return;
    }
    downloadCsv(
      'victoria-butchery-buying-selling-margins.csv',
      [
        'SKU',
        'Item',
        'Category',
        'Latest Buy Price (KSh)',
        'Catalog Std Cost (KSh)',
        'Effective Cost (KSh)',
        'Supermarket (KSh)',
        'Hotel/Corp (KSh)',
        'Butchery (KSh)',
        'Retail Counter (KSh)',
        'Actual Avg Charged (KSh)',
        'Margin (KSh)',
        'Margin %',
        'Below Cost Flag',
        'Flag Details',
      ],
      filteredItems.map((it) => [
        it.sku,
        it.name,
        it.category,
        it.latestBuyingPricePerKg ?? '',
        it.standardCostPerKg ?? '',
        it.effectiveCostPerKg ?? '',
        it.tierPrices.KEY_SUPERMARKET ?? '',
        it.tierPrices.CORPORATE_HOTEL ?? '',
        it.tierPrices.SMALL_BUTCHERY ?? '',
        it.retailPriceKes ?? '',
        it.avgChargedPriceKes ?? '',
        it.marginKes ?? '',
        it.marginPct ?? '',
        it.belowCost ? 'BELOW COST' : 'OK',
        (it.belowCostReasons ?? []).join('; '),
      ])
    );
  };

  return (
    <div className="space-y-4">
      <div className="vb-soft-glass rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--vb-accent)]">
            <Tag className="w-4 h-4" />
            Items, Buying vs Selling Margins &amp; Charged Prices
          </div>
          <h3 className="text-lg font-extrabold text-[var(--vb-text)] mt-0.5">
            Selling Prices, Actual Customer Prices, Margins &amp; Below-Cost Alerts
          </h3>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setTab('catalog')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
              tab === 'catalog'
                ? 'bg-[var(--vb-accent)] text-white'
                : 'bg-[var(--vb-panel-solid)] text-[var(--vb-text)] border border-[var(--vb-line-strong)]'
            }`}
          >
            Buying vs Selling ({data?.items.length ?? 0})
          </button>
          <button
            type="button"
            onClick={() => setTab('charged')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
              tab === 'charged'
                ? 'bg-[var(--vb-accent)] text-white'
                : 'bg-[var(--vb-panel-solid)] text-[var(--vb-text)] border border-[var(--vb-line-strong)]'
            }`}
          >
            <Receipt className="w-3.5 h-3.5" />
            Charged Prices ({data?.chargedPrices?.length ?? 0})
          </button>
          <button
            type="button"
            onClick={() => setTab('history')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
              tab === 'history'
                ? 'bg-[var(--vb-accent)] text-white'
                : 'bg-[var(--vb-panel-solid)] text-[var(--vb-text)] border border-[var(--vb-line-strong)]'
            }`}
          >
            <History className="w-3.5 h-3.5" /> Price History ({data?.history.length ?? 0})
          </button>
          {belowCostCount > 0 && (
            <button
              type="button"
              onClick={() => {
                setBelowCostOnly((v) => !v);
                if (tab === 'history') setTab('catalog');
              }}
              className="px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold bg-[var(--vb-danger-soft)] text-[var(--vb-danger)] border border-[var(--vb-danger)] inline-flex items-center gap-1 cursor-pointer"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              {belowCostCount} Selling Below Cost
            </button>
          )}
          <button
            type="button"
            disabled={!data}
            onClick={() =>
              data && openDocument({ kind: 'items_margin_report', report: data, belowCostOnly })
            }
            className="px-3 py-1.5 rounded-xl border border-[var(--vb-line-gold)] bg-[var(--vb-panel-solid)] text-[var(--vb-gold)] text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
          >
            <Printer className="w-3.5 h-3.5" />
            Print
          </button>
          <button
            type="button"
            disabled={!data}
            onClick={handleExportMarginCsv}
            className="px-3 py-1.5 rounded-xl border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] text-[var(--vb-text)] text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
          >
            <Download className="w-3.5 h-3.5" />
            CSV
          </button>
          <button
            type="button"
            onClick={() => void load()}
            className="px-3 py-1.5 rounded-xl border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] text-[var(--vb-text)] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl bg-[var(--vb-danger-soft)] border border-[var(--vb-task-red-border)] px-4 py-3 text-xs font-semibold text-[var(--vb-danger)]">
          {error}
        </div>
      )}

      {tab === 'catalog' ? (
        <>
          <div className="vb-soft-glass rounded-2xl p-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-[var(--vb-text-muted)] ml-1" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search meat item, category or SKU..."
                className="w-full bg-transparent text-xs font-semibold outline-none"
              />
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--vb-danger)] cursor-pointer px-2">
                <input
                  type="checkbox"
                  checked={belowCostOnly}
                  onChange={(e) => setBelowCostOnly(e.target.checked)}
                />
                Below Cost Flagged ({belowCostCount})
              </label>
              {unpricedCount > 0 && (
                <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-400 cursor-pointer px-2">
                  <input
                    type="checkbox"
                    checked={unpricedOnly}
                    onChange={(e) => setUnpricedOnly(e.target.checked)}
                  />
                  Needs Price ({unpricedCount})
                </label>
              )}
            </div>
          </div>
          <div className="vb-soft-glass rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[var(--vb-bg-elevated)] text-[10px] uppercase text-[var(--vb-text-muted)]">
                  <tr>
                    <th className="px-3.5 py-3">Item &amp; Margin Alert</th>
                    <th className="px-3.5 py-3 text-right">Buying Cost</th>
                    <th className="px-3.5 py-3 text-right">Supermarket / Hotel / Butchery</th>
                    <th className="px-3.5 py-3 text-right">Retail Counter</th>
                    <th className="px-3.5 py-3 text-right">Actual Avg Charged</th>
                    <th className="px-3.5 py-3 text-right">Margin (KSh / %)</th>
                    <th className="px-3.5 py-3">Last Changed</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--vb-line-strong)]">
                  {filteredItems.map((it) => {
                    const needsPrice =
                      it.retailPriceKes == null &&
                      it.tierPrices.KEY_SUPERMARKET == null &&
                      it.tierPrices.CORPORATE_HOTEL == null &&
                      it.tierPrices.SMALL_BUTCHERY == null &&
                      it.tierPrices.INTERNAL_BRANCH == null;
                    const buyCost = it.effectiveCostPerKg ?? it.latestBuyingPricePerKg ?? it.standardCostPerKg;
                    return (
                      <tr
                        key={it.id}
                        className="hover:bg-[var(--vb-panel-hover)]"
                        style={{
                          backgroundColor: it.belowCost ? 'rgba(179, 13, 21, 0.08)' : undefined,
                        }}
                      >
                        <td className="px-3.5 py-2.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-bold text-[var(--vb-text)]">{it.name}</span>
                            {it.belowCost && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-[var(--vb-danger-soft)] text-[var(--vb-danger)] border border-[var(--vb-danger)]">
                                BELOW COST
                              </span>
                            )}
                            {needsPrice && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40">
                                Needs Price
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-[var(--vb-text-muted)]">
                            {it.sku} · {it.category} · {it.isRawInput ? 'Raw Carcass Input' : `Per ${it.unit}`}
                          </div>
                          {it.belowCostReasons && it.belowCostReasons.length > 0 && (
                            <div className="text-[10px] font-semibold text-[var(--vb-danger)] mt-0.5">
                              {it.belowCostReasons.join(' · ')}
                            </div>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 text-right tabular-nums">
                          <div className="font-bold">
                            {buyCost != null ? formatKes(buyCost) : '—'}
                          </div>
                          <div className="text-[10px] text-[var(--vb-text-muted)]">
                            {it.latestBuyingPricePerKg != null
                              ? `${it.latestBuyingPoNumber ?? 'GRN'} (${it.latestBuyingDate ?? ''})`
                              : it.standardCostPerKg != null
                                ? 'Std Cost'
                                : ''}
                          </div>
                        </td>
                        <td className="px-3.5 py-2.5 text-right tabular-nums text-[11px]">
                          <div>
                            SM: <strong>{it.tierPrices.KEY_SUPERMARKET != null ? formatKes(it.tierPrices.KEY_SUPERMARKET) : '—'}</strong>
                          </div>
                          <div>
                            HT: <strong>{it.tierPrices.CORPORATE_HOTEL != null ? formatKes(it.tierPrices.CORPORATE_HOTEL) : '—'}</strong>
                          </div>
                          <div>
                            BT: <strong>{it.tierPrices.SMALL_BUTCHERY != null ? formatKes(it.tierPrices.SMALL_BUTCHERY) : '—'}</strong>
                          </div>
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-extrabold text-[var(--vb-accent)] tabular-nums">
                          {it.retailPriceKes != null ? formatKes(it.retailPriceKes) : '—'}
                        </td>
                        <td className="px-3.5 py-2.5 text-right tabular-nums">
                          <div className="font-bold">
                            {it.avgChargedPriceKes != null ? formatKes(it.avgChargedPriceKes) : '—'}
                          </div>
                          {(it.chargedCount ?? 0) > 0 && (
                            <div className="text-[10px] text-[var(--vb-text-muted)]">
                              {it.chargedCount} sale(s)
                            </div>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 text-right tabular-nums font-bold">
                          {it.marginKes != null ? (
                            <div
                              style={{
                                color:
                                  it.marginKes < 0
                                    ? 'var(--vb-danger)'
                                    : it.belowCost
                                      ? 'var(--vb-warning)'
                                      : 'var(--vb-success)',
                              }}
                            >
                              {it.marginKes >= 0 ? '+' : ''}
                              {formatKes(it.marginKes)}
                              <div className="text-[10px]">
                                ({it.marginPct != null ? `${it.marginPct.toFixed(1)}%` : '—'})
                              </div>
                            </div>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 text-[11px] text-[var(--vb-text-muted)]">
                          <div>{it.lastChangedBy ?? 'Seed / Setup'}</div>
                          <div className="text-[10px]">{formatNairobiTime(it.lastChangedAt)}</div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : tab === 'charged' ? (
        <>
          <div className="vb-soft-glass rounded-2xl p-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-[var(--vb-text-muted)] ml-1" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search customer, order/receipt #, or item..."
                className="w-full bg-transparent text-xs font-semibold outline-none"
              />
            </div>
            <label className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--vb-danger)] cursor-pointer px-2">
              <input
                type="checkbox"
                checked={belowCostOnly}
                onChange={(e) => setBelowCostOnly(e.target.checked)}
              />
              Below Cost Sales Only
            </label>
          </div>
          <div className="vb-soft-glass rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[var(--vb-bg-elevated)] text-[10px] uppercase text-[var(--vb-text-muted)]">
                  <tr>
                    <th className="px-3.5 py-3">When &amp; Doc #</th>
                    <th className="px-3.5 py-3">Customer / Counter</th>
                    <th className="px-3.5 py-3">Item</th>
                    <th className="px-3.5 py-3 text-right">Qty</th>
                    <th className="px-3.5 py-3 text-right">Charged Price</th>
                    <th className="px-3.5 py-3 text-right">Buying Cost</th>
                    <th className="px-3.5 py-3 text-right">Margin (KSh / %)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--vb-line-strong)]">
                  {filteredCharged.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-xs text-[var(--vb-text-muted)]">
                        No recorded customer orders or counter sales match these filters yet.
                      </td>
                    </tr>
                  ) : (
                    filteredCharged.map((c) => (
                      <tr
                        key={c.id}
                        style={{
                          backgroundColor: c.belowCost ? 'rgba(179, 13, 21, 0.08)' : undefined,
                        }}
                      >
                        <td className="px-3.5 py-2.5 text-[11px]">
                          <div className="font-mono font-bold">{c.docNumber}</div>
                          <div className="text-[var(--vb-text-muted)]">
                            {c.source === 'ORDER' ? 'Order' : 'Butchery POS'} · {c.date.slice(0, 10)}
                          </div>
                        </td>
                        <td className="px-3.5 py-2.5 font-semibold">{c.customerName}</td>
                        <td className="px-3.5 py-2.5">
                          <div className="flex items-center gap-1.5 font-bold">
                            <span>{c.productName}</span>
                            {c.belowCost && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-[var(--vb-danger-soft)] text-[var(--vb-danger)] border border-[var(--vb-danger)]">
                                BELOW COST
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-[var(--vb-text-muted)]">{c.productSku}</div>
                        </td>
                        <td className="px-3.5 py-2.5 text-right tabular-nums">
                          {formatKg(c.weightKg)}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-extrabold tabular-nums text-[var(--vb-accent)]">
                          {formatKes(c.chargedUnitPriceKes)}
                        </td>
                        <td className="px-3.5 py-2.5 text-right tabular-nums text-[var(--vb-text-muted)]">
                          {c.buyingCostPerKg != null ? formatKes(c.buyingCostPerKg) : '—'}
                        </td>
                        <td className="px-3.5 py-2.5 text-right tabular-nums font-bold">
                          {c.marginKes != null ? (
                            <span style={{ color: c.belowCost ? 'var(--vb-danger)' : 'var(--vb-success)' }}>
                              {c.marginKes >= 0 ? '+' : ''}
                              {formatKes(c.marginKes)} ({c.marginPct?.toFixed(1)}%)
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : (
        <div className="space-y-3">
          {(data?.customerSpecialPrices?.length ?? 0) > 0 && (
            <div className="vb-soft-glass rounded-2xl p-4 space-y-2">
              <p className="text-xs font-extrabold text-[var(--vb-gold)]">
                Active Special Customer Prices ({data?.customerSpecialPrices?.length})
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
                {(data?.customerSpecialPrices ?? []).map((sp) => (
                  <div
                    key={sp.id}
                    className="rounded-xl p-2.5 border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)]"
                  >
                    <div className="font-bold">{sp.customerName}</div>
                    <div className="text-[11px] text-[var(--vb-text-muted)]">
                      {sp.productName}: <strong className="text-[var(--vb-accent)]">{formatKes(sp.unitPriceKes)}/{sp.unit.toLowerCase()}</strong>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
          <div className="vb-soft-glass rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[var(--vb-bg-elevated)] text-[10px] uppercase text-[var(--vb-text-muted)]">
                  <tr>
                    <th className="px-4 py-3">When</th>
                    <th className="px-4 py-3">Item</th>
                    <th className="px-4 py-3">Price Type</th>
                    <th className="px-4 py-3 text-right">Old Price</th>
                    <th className="px-4 py-3 text-right">New Price</th>
                    <th className="px-4 py-3">Changed By</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--vb-line-strong)]">
                  {(data?.history ?? []).length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-xs text-[var(--vb-text-muted)]">
                        No price changes logged yet. Every future cost, tier, or retail counter price update is automatically recorded here.
                      </td>
                    </tr>
                  ) : (
                    (data?.history ?? []).map((h) => (
                      <tr key={h.id}>
                        <td className="px-4 py-2.5 text-[11px] text-[var(--vb-text-muted)]">
                          {formatNairobiTime(h.changedAt)}
                        </td>
                        <td className="px-4 py-2.5 font-bold text-[var(--vb-text)]">
                          {h.productName}{' '}
                          <span className="text-[10px] text-[var(--vb-text-muted)]">({h.productSku})</span>
                          {h.customerName && (
                            <span className="block text-[10px] text-[var(--vb-accent)]">
                              Client: {h.customerName}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2.5">
                          <span className="px-2 py-0.5 rounded-full bg-[var(--vb-bg-elevated)] text-[10px] font-bold">
                            {h.priceType.replace(/_/g, ' ')}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-right text-[var(--vb-text-muted)]">
                          {h.oldPriceKes != null ? formatKes(h.oldPriceKes) : 'Initial'}
                        </td>
                        <td className="px-4 py-2.5 text-right font-extrabold text-[var(--vb-accent)]">
                          {formatKes(h.newPriceKes)}
                        </td>
                        <td className="px-4 py-2.5 text-[11px]">
                          <strong>{h.changedByName}</strong> ({h.changedByRole})
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
