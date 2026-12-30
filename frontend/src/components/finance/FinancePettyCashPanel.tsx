import {
  ArrowDownLeft,
  ArrowUpRight,
  Calendar,
  Plus,
  Printer,
  RefreshCw,
  Wallet,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  victoriaApi,
  type PettyCashRegisterResponse,
} from '../../api/victoriaApi';
import { useVictoriaStore } from '../../store/storeContext';
import { formatKes } from '../../utils/formatters';

function getTodayNairobiDate(): string {
  return new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export function FinancePettyCashPanel() {
  const {
    branches,
    cashAccounts,
    recordCashTransaction,
    refreshLiveData,
    openDocument,
    pushToast,
    role,
  } = useVictoriaStore();

  const [mode, setMode] = useState<'daily' | 'monthly'>('monthly');
  const [periodKey, setPeriodKey] = useState<string>(() => getTodayNairobiDate().slice(0, 7));
  const [data, setData] = useState<PettyCashRegisterResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [showVoucherModal, setShowVoucherModal] = useState(false);
  const [direction, setDirection] = useState<'IN' | 'OUT'>('OUT');
  const [txDate, setTxDate] = useState<string>(() => getTodayNairobiDate());
  const [counterparty, setCounterparty] = useState('');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [referenceCode, setReferenceCode] = useState('');
  const [branchId, setBranchId] = useState(branches[0]?.id ?? '');
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [showTopUpModal, setShowTopUpModal] = useState(false);
  const [topUpFromId, setTopUpFromId] = useState('');
  const [topUpAmount, setTopUpAmount] = useState('');
  const [topUpNotes, setTopUpNotes] = useState('');

  const canManagePettyCash = role === 'finance' || role === 'admin';

  const loadRegister = useCallback(async (m: 'daily' | 'monthly', pKey: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await victoriaApi.fetchPettyCashRegister(m, pKey);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load petty cash register.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    victoriaApi
      .fetchPettyCashRegister(mode, periodKey)
      .then((res) => {
        if (active) {
          setData(res);
          setError(null);
        }
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Could not load petty cash register.');
        }
      });
    return () => {
      active = false;
    };
  }, [mode, periodKey]);

  const handleModeChange = (next: 'daily' | 'monthly') => {
    setMode(next);
    const today = getTodayNairobiDate();
    setPeriodKey(next === 'daily' ? today : today.slice(0, 7));
  };

  const handleRecordVoucher = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const numAmt = Number(amount);
    if (!Number.isFinite(numAmt) || numAmt <= 0) {
      setFormError('Enter a valid amount in KSh greater than 0.');
      return;
    }
    if (counterparty.trim().length < 2) {
      setFormError('Enter who received or paid this petty cash.');
      return;
    }
    if (description.trim().length < 3) {
      setFormError('Write a clear reason for this petty cash voucher.');
      return;
    }
    const pettyId =
      data?.pettyCashAccount?.id ??
      cashAccounts.find((a) => a.code === 'PETTY-CASH')?.id ??
      cashAccounts.find((a) => a.accountType === 'CASH')?.id ??
      cashAccounts[0]?.id;
    if (!pettyId) {
      setFormError('No Petty Cash account available.');
      return;
    }

    setBusy(true);
    try {
      const res = await recordCashTransaction({
        direction,
        category: 'PETTY_CASH',
        cashAccountId: pettyId,
        branchId: branchId || branches[0]?.id,
        amountKes: numAmt,
        counterparty: counterparty.trim(),
        referenceCode: referenceCode.trim() || undefined,
        description: description.trim(),
        transactionDate: txDate,
        submitNow: true,
        postImmediately: canManagePettyCash,
      });
      if (!res.ok) {
        setFormError(res.message);
      } else {
        setShowVoucherModal(false);
        setCounterparty('');
        setAmount('');
        setDescription('');
        setReferenceCode('');
        await loadRegister(mode, periodKey);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleTopUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const numAmt = Number(topUpAmount);
    const srcId =
      topUpFromId || cashAccounts.find((a) => a.code !== 'PETTY-CASH')?.id || '';
    if (!srcId) {
      setFormError('Pick the funding account (Cash Safe, Bank, or M-Pesa).');
      return;
    }
    if (!Number.isFinite(numAmt) || numAmt <= 0) {
      setFormError('Enter a valid top-up amount greater than 0.');
      return;
    }
    setBusy(true);
    try {
      await victoriaApi.topUpPettyCash({
        fromAccountId: srcId,
        amountKes: numAmt,
        transactionDate: txDate,
        notes: topUpNotes.trim() || undefined,
      });
      pushToast({
        tone: 'success',
        title: 'Petty Cash Float Topped Up',
        description: `Added ${formatKes(numAmt)} to Nakuru HQ Petty Cash Float.`,
      });
      setShowTopUpModal(false);
      setTopUpAmount('');
      setTopUpNotes('');
      await Promise.all([refreshLiveData(), loadRegister(mode, periodKey)]);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not top up petty cash.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header & Controls */}
      <div className="vb-soft-glass rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--vb-accent)]">
            <Wallet className="w-4 h-4" />
            Petty Cash Float &amp; Vouchers
          </div>
          <h3 className="text-lg font-extrabold text-[var(--vb-text)] mt-0.5">
            Record Petty Cash In / Out &amp; Print Clean Vouchers or Sheets
          </h3>
          <p className="text-xs text-[var(--vb-text-muted)] mt-0.5">
            Every voucher records who received or paid the cash, why, and the date — ready to print for signatures.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canManagePettyCash && (
            <>
              <button
                type="button"
                onClick={() => {
                  setFormError(null);
                  setTopUpFromId(cashAccounts.find((a) => a.code !== 'PETTY-CASH')?.id ?? '');
                  setShowTopUpModal(true);
                }}
                className="px-3.5 py-2 rounded-xl border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] hover:bg-[var(--vb-panel-hover)] text-xs font-bold text-[var(--vb-text)] inline-flex items-center gap-1.5"
              >
                <ArrowDownLeft className="w-3.5 h-3.5 text-[var(--vb-success)]" />
                Top Up Float
              </button>
              <button
                type="button"
                onClick={() => {
                  setFormError(null);
                  setDirection('OUT');
                  setTxDate(getTodayNairobiDate());
                  setShowVoucherModal(true);
                }}
                className="px-4 py-2 rounded-xl bg-[var(--vb-accent)] hover:opacity-95 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm"
              >
                <Plus className="w-4 h-4" />
                Record Petty Cash
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => openDocument({ kind: 'petty_cash_sheet', mode, periodKey })}
            className="px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm"
          >
            <Printer className="w-3.5 h-3.5" />
            Print {mode === 'daily' ? 'Daily' : 'Monthly'} Sheet
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="vb-soft-glass rounded-2xl p-4">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--vb-text-muted)]">
            Live Petty Cash Float
          </div>
          <div className="text-xl font-extrabold text-[var(--vb-text)] mt-1">
            {formatKes(data?.pettyCashAccount?.balanceKes ?? 0)}
          </div>
          <div className="text-[11px] text-[var(--vb-text-muted)] mt-0.5">
            {data?.pettyCashAccount?.name ?? 'Nakuru HQ Petty Cash Float'}
          </div>
        </div>
        <div className="vb-soft-glass rounded-2xl p-4">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--vb-text-muted)]">
            Opening Balance ({periodKey})
          </div>
          <div className="text-xl font-extrabold text-[var(--vb-text)] mt-1">
            {formatKes(data?.openingBalanceKes ?? 0)}
          </div>
          <div className="text-[11px] text-[var(--vb-text-muted)] mt-0.5">Carried from prior period</div>
        </div>
        <div className="vb-soft-glass rounded-2xl p-4">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--vb-success)]">
            Petty Cash In
          </div>
          <div className="text-xl font-extrabold text-[var(--vb-success)] mt-1">
            +{formatKes(data?.totalInKes ?? 0)}
          </div>
          <div className="text-[11px] text-[var(--vb-danger)] font-semibold mt-0.5">
            Cash Out: -{formatKes(data?.totalOutKes ?? 0)}
          </div>
        </div>
        <div className="vb-soft-glass rounded-2xl p-4">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--vb-accent)]">
            Closing Balance ({periodKey})
          </div>
          <div className="text-xl font-extrabold text-[var(--vb-accent)] mt-1">
            {formatKes(data?.closingBalanceKes ?? 0)}
          </div>
          <div className="text-[11px] text-[var(--vb-text-muted)] mt-0.5">
            {data?.vouchers.length ?? 0} voucher(s) in period
          </div>
        </div>
      </div>

      {/* Period Filter Bar */}
      <div className="vb-soft-glass rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => handleModeChange('daily')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
              mode === 'daily'
                ? 'bg-[var(--vb-accent)] text-white'
                : 'bg-[var(--vb-panel-solid)] text-[var(--vb-text)] border border-[var(--vb-line-strong)]'
            }`}
          >
            Daily Sheet
          </button>
          <button
            type="button"
            onClick={() => handleModeChange('monthly')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
              mode === 'monthly'
                ? 'bg-[var(--vb-accent)] text-white'
                : 'bg-[var(--vb-panel-solid)] text-[var(--vb-text)] border border-[var(--vb-line-strong)]'
            }`}
          >
            Monthly Sheet
          </button>
          <div className="inline-flex items-center gap-1.5 bg-[var(--vb-panel-solid)] text-[var(--vb-text)] border border-[var(--vb-line-strong)] rounded-xl px-2.5 py-1">
            <Calendar className="w-3.5 h-3.5 text-[var(--vb-text-muted)]" />
            <input
              type={mode === 'daily' ? 'date' : 'month'}
              value={periodKey}
              onChange={(e) => setPeriodKey(e.target.value)}
              className="text-xs font-bold text-[var(--vb-text)] bg-transparent outline-none"
            />
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadRegister(mode, periodKey)}
          className="px-3 py-1.5 rounded-xl border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] text-xs font-bold text-[var(--vb-text)] inline-flex items-center gap-1.5"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-[var(--vb-task-red-border)] bg-[var(--vb-danger-soft)] px-4 py-3 text-xs font-semibold text-[var(--vb-danger)]">
          {error}
        </div>
      )}

      {/* Vouchers Table */}
      <div className="vb-soft-glass rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[var(--vb-bg-elevated)] text-[var(--vb-text-muted)] uppercase text-[10px] tracking-wider">
              <tr>
                <th className="px-4 py-3">Date &amp; Voucher</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Who (Payee / Payer)</th>
                <th className="px-4 py-3">Reason</th>
                <th className="px-4 py-3 text-right">Amount</th>
                <th className="px-4 py-3 text-right">Running Bal</th>
                <th className="px-4 py-3 text-right">Print</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--vb-line-strong)]">
              {(data?.vouchers ?? []).length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-sm text-[var(--vb-text-muted)]">
                    No petty cash vouchers recorded for <strong>{periodKey}</strong> yet.
                  </td>
                </tr>
              ) : (
                (data?.vouchers ?? []).map((v) => (
                  <tr key={v.id} className="hover:bg-[var(--vb-panel-hover)]">
                    <td className="px-4 py-3">
                      <div className="font-bold text-[var(--vb-text)]">{v.txCode}</div>
                      <div className="text-[11px] text-[var(--vb-text-muted)]">{v.transactionDate}</div>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          v.direction === 'IN'
                            ? 'bg-[var(--vb-success-soft)] text-[var(--vb-success)]'
                            : 'bg-[var(--vb-danger-soft)] text-[var(--vb-danger)]'
                        }`}
                      >
                        {v.direction === 'IN' ? (
                          <ArrowDownLeft className="w-3 h-3" />
                        ) : (
                          <ArrowUpRight className="w-3 h-3" />
                        )}
                        {v.category === 'PETTY_CASH_TOPUP'
                          ? 'Float Top-Up'
                          : v.direction === 'IN'
                            ? 'Cash In'
                            : 'Cash Out'}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-semibold text-[var(--vb-text)]">
                      {v.counterparty}
                      <div className="text-[10px] font-normal text-[var(--vb-text-muted)]">
                        Logged by {v.submittedByName}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-[var(--vb-text)] max-w-xs">{v.description}</td>
                    <td
                      className={`px-4 py-3 text-right font-extrabold ${
                        v.direction === 'IN' ? 'text-[var(--vb-success)]' : 'text-[var(--vb-danger)]'
                      }`}
                    >
                      {v.direction === 'IN' ? '+' : '-'}
                      {formatKes(v.amountKes)}
                    </td>
                    <td className="px-4 py-3 text-right font-bold text-[var(--vb-text)]">
                      {formatKes(v.runningBalanceKes)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => openDocument({ kind: 'petty_cash_voucher', voucherId: v.id })}
                        className="px-2.5 py-1.5 rounded-lg border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] hover:bg-[var(--vb-bg-elevated)] text-[11px] font-bold text-[var(--vb-text)] inline-flex items-center gap-1"
                      >
                        <Printer className="w-3 h-3" />
                        Voucher
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Record Petty Cash Voucher Modal */}
      {showVoucherModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleRecordVoucher}
            className="w-full max-w-lg rounded-2xl bg-[var(--vb-panel-solid)] border border-[var(--vb-line-strong)] shadow-2xl p-5 space-y-3.5"
          >
            <div className="flex items-center justify-between border-b border-[var(--vb-line-strong)] pb-3">
              <h4 className="text-base font-extrabold text-[var(--vb-text)]">
                Record Petty Cash Voucher
              </h4>
              <button
                type="button"
                onClick={() => setShowVoucherModal(false)}
                className="p-1.5 rounded-lg hover:bg-[var(--vb-panel-hover)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {formError && (
              <div className="rounded-xl bg-[var(--vb-danger-soft)] border border-[var(--vb-task-red-border)] px-3 py-2 text-xs font-semibold text-[var(--vb-danger)]">
                {formError}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              {(['OUT', 'IN'] as const).map((dir) => (
                <button
                  key={dir}
                  type="button"
                  onClick={() => setDirection(dir)}
                  className={`py-2.5 rounded-xl text-xs font-bold border ${
                    direction === dir
                      ? dir === 'OUT'
                        ? 'bg-rose-700 text-white border-rose-700'
                        : 'bg-emerald-700 text-white border-emerald-700'
                      : 'bg-[var(--vb-panel-solid)] text-[var(--vb-text)] border-[var(--vb-line-strong)]'
                  }`}
                >
                  {dir === 'OUT' ? 'Petty Cash OUT (Paid)' : 'Petty Cash IN (Received)'}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-[var(--vb-text-muted)] mb-1">
                  Voucher Date *
                </label>
                <input
                  type="date"
                  required
                  value={txDate}
                  onChange={(e) => setTxDate(e.target.value)}
                  className="w-full rounded-xl border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] px-3 py-2 text-xs font-semibold text-[var(--vb-text)]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-[var(--vb-text-muted)] mb-1">
                  Amount (KSh) *
                </label>
                <input
                  type="number"
                  min={1}
                  step="any"
                  required
                  placeholder="e.g. 1500"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="w-full rounded-xl border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] px-3 py-2 text-xs font-semibold text-[var(--vb-text)]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-[var(--vb-text-muted)] mb-1">
                  Who ({direction === 'OUT' ? 'Paid To' : 'Received From'}) *
                </label>
                <input
                  type="text"
                  required
                  placeholder="Full name of person or shop"
                  value={counterparty}
                  onChange={(e) => setCounterparty(e.target.value)}
                  className="w-full rounded-xl border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] px-3 py-2 text-xs font-semibold text-[var(--vb-text)]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-[var(--vb-text-muted)] mb-1">
                  Branch / Outlet
                </label>
                <select
                  value={branchId}
                  onChange={(e) => setBranchId(e.target.value)}
                  className="w-full rounded-xl border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] px-3 py-2 text-xs font-semibold text-[var(--vb-text)]"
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

            <div>
              <label className="block text-[11px] font-bold text-[var(--vb-text-muted)] mb-1">
                Reason / Purpose *
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Cleaning detergents, boda transport, aprons"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full rounded-xl border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] px-3 py-2 text-xs font-semibold text-[var(--vb-text)]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-[var(--vb-text-muted)] mb-1">
                Receipt / Reference No. (Optional)
              </label>
              <input
                type="text"
                placeholder="e.g. ETR-4402"
                value={referenceCode}
                onChange={(e) => setReferenceCode(e.target.value)}
                className="w-full rounded-xl border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] px-3 py-2 text-xs font-semibold text-[var(--vb-text)]"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowVoucherModal(false)}
                className="px-4 py-2 rounded-xl border border-[var(--vb-line-strong)] text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 rounded-xl bg-[var(--vb-accent)] text-white text-xs font-bold disabled:opacity-50"
              >
                {busy ? 'Saving...' : 'Save Petty Cash Voucher'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Top Up Petty Cash Float Modal */}
      {showTopUpModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleTopUp}
            className="w-full max-w-md rounded-2xl bg-[var(--vb-panel-solid)] border border-[var(--vb-line-strong)] shadow-2xl p-5 space-y-3.5"
          >
            <div className="flex items-center justify-between border-b border-[var(--vb-line-strong)] pb-3">
              <h4 className="text-base font-extrabold text-[var(--vb-text)]">
                Top Up Petty Cash Float
              </h4>
              <button
                type="button"
                onClick={() => setShowTopUpModal(false)}
                className="p-1.5 rounded-lg hover:bg-[var(--vb-panel-hover)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {formError && (
              <div className="rounded-xl bg-[var(--vb-danger-soft)] border border-[var(--vb-task-red-border)] px-3 py-2 text-xs font-semibold text-[var(--vb-danger)]">
                {formError}
              </div>
            )}

            <div>
              <label className="block text-[11px] font-bold text-[var(--vb-text-muted)] mb-1">
                Fund From Account *
              </label>
              <select
                required
                value={topUpFromId}
                onChange={(e) => setTopUpFromId(e.target.value)}
                className="w-full rounded-xl border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] px-3 py-2 text-xs font-semibold text-[var(--vb-text)]"
              >
                {cashAccounts
                  .filter((a) => a.code !== 'PETTY-CASH')
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({formatKes(a.balanceKes)})
                    </option>
                  ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-[var(--vb-text-muted)] mb-1">
                  Date *
                </label>
                <input
                  type="date"
                  required
                  value={txDate}
                  onChange={(e) => setTxDate(e.target.value)}
                  className="w-full rounded-xl border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] px-3 py-2 text-xs font-semibold text-[var(--vb-text)]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-[var(--vb-text-muted)] mb-1">
                  Top-Up Amount (KSh) *
                </label>
                <input
                  type="number"
                  min={1}
                  required
                  placeholder="e.g. 20000"
                  value={topUpAmount}
                  onChange={(e) => setTopUpAmount(e.target.value)}
                  className="w-full rounded-xl border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] px-3 py-2 text-xs font-semibold text-[var(--vb-text)]"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-[var(--vb-text-muted)] mb-1">
                Note (Optional)
              </label>
              <input
                type="text"
                placeholder="e.g. Weekly petty cash float"
                value={topUpNotes}
                onChange={(e) => setTopUpNotes(e.target.value)}
                className="w-full rounded-xl border border-[var(--vb-line-strong)] bg-[var(--vb-panel-solid)] px-3 py-2 text-xs font-semibold text-[var(--vb-text)]"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowTopUpModal(false)}
                className="px-4 py-2 rounded-xl border border-[var(--vb-line-strong)] text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 rounded-xl bg-emerald-700 text-white text-xs font-bold disabled:opacity-50"
              >
                {busy ? 'Transferring...' : 'Confirm Top-Up'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
