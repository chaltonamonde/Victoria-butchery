import { BookOpen, CheckCircle2, Download, Printer, RefreshCw, Scale } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { victoriaApi } from '../../api/victoriaApi';
import { useVictoriaStore } from '../../store/storeContext';
import type { AccountingBooksResponse } from '../../types/domain';
import { exportRowsToCsv, formatKes, formatKg, getNairobiDateKey } from '../../utils/formatters';
import { StatusPill } from '../ui/MotionPrimitives';

type BookSection =
  | 'trial_balance'
  | 'general_ledger'
  | 'sales_daybook'
  | 'purchase_daybook'
  | 'cash_book_receipts'
  | 'cash_book_payments'
  | 'accounts_receivable'
  | 'accounts_payable';

const BOOK_TABS: Array<{ id: BookSection; label: string }> = [
  { id: 'trial_balance', label: 'Trial Balance' },
  { id: 'general_ledger', label: 'General Ledger' },
  { id: 'sales_daybook', label: 'Sales Daybook' },
  { id: 'purchase_daybook', label: 'Purchase Daybook' },
  { id: 'cash_book_receipts', label: 'Cash Book (Receipts)' },
  { id: 'cash_book_payments', label: 'Cash Book (Payments)' },
  { id: 'accounts_receivable', label: 'Accounts Receivable' },
  { id: 'accounts_payable', label: 'Accounts Payable' },
];

export function FinanceAccountingBooksPanel() {
  const { openDocument, pushToast, role } = useVictoriaStore();
  const today = getNairobiDateKey();
  const [fromDate, setFromDate] = useState(() => `${today.slice(0, 7)}-01`);
  const [toDate, setToDate] = useState(today);
  const [accountCode, setAccountCode] = useState('');
  const [activeSection, setActiveSection] = useState<BookSection>('trial_balance');
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [books, setBooks] = useState<AccountingBooksResponse | null>(null);

  const loadBooks = useCallback(
    async (withSync = false) => {
      if (withSync) setSyncing(true);
      else setLoading(true);
      try {
        const res = await victoriaApi.fetchAccountingBooks({
          from: fromDate || undefined,
          to: toDate || undefined,
          accountCode: accountCode || undefined,
          sync: withSync || undefined,
        });
        setBooks(res);
        if (withSync) {
          pushToast({
            tone: 'success',
            title: 'Double-Entry Ledger Synced',
            description: `Trial Balance ${res.trialBalance.totals.balanced ? 'Balanced (Dr = Cr)' : 'Review Required'}`,
          });
        }
      } catch (err) {
        pushToast({
          tone: 'danger',
          title: 'Accounting Books Error',
          description: err instanceof Error ? err.message : 'Unable to load accounting books.',
        });
      } finally {
        setLoading(false);
        setSyncing(false);
      }
    },
    [accountCode, fromDate, pushToast, toDate]
  );

  useEffect(() => {
    let active = true;
    void victoriaApi
      .fetchAccountingBooks({
        from: fromDate || undefined,
        to: toDate || undefined,
        accountCode: accountCode || undefined,
      })
      .then((res) => {
        if (active) setBooks(res);
      })
      .catch((err) => {
        if (active) {
          pushToast({
            tone: 'danger',
            title: 'Accounting Books Error',
            description: err instanceof Error ? err.message : 'Unable to load accounting books.',
          });
        }
      });
    return () => {
      active = false;
    };
  }, [accountCode, fromDate, pushToast, toDate]);

  const handleExportSection = () => {
    if (!books) return;
    if (activeSection === 'trial_balance') {
      exportRowsToCsv(
        `victoria-trial-balance-${books.to}.csv`,
        ['Code', 'Account', 'Type', 'Opening Dr', 'Opening Cr', 'Period Dr', 'Period Cr', 'Closing Dr', 'Closing Cr'],
        books.trialBalance.rows.map((r) => [
          r.code,
          r.name,
          r.accountType,
          r.openingDrKes,
          r.openingCrKes,
          r.periodDrKes,
          r.periodCrKes,
          r.closingDrKes,
          r.closingCrKes,
        ])
      );
    } else if (activeSection === 'general_ledger') {
      exportRowsToCsv(
        `victoria-general-ledger-${books.from}-to-${books.to}.csv`,
        ['Entry No', 'Date', 'Source', 'Ref', 'Account Code', 'Account Name', 'Debit KES', 'Credit KES', 'Description'],
        books.generalLedger.flatMap((je) =>
          je.lines.map((ln) => [
            je.entryNumber,
            je.entryDate,
            je.sourceType,
            je.referenceCode,
            ln.accountCode,
            ln.accountName,
            ln.debitKes,
            ln.creditKes,
            ln.memo || je.description,
          ])
        )
      );
    } else if (activeSection === 'sales_daybook') {
      exportRowsToCsv(
        `victoria-sales-daybook-${books.from}-to-${books.to}.csv`,
        ['Date', 'Channel', 'Doc No', 'Customer', 'Payment', 'Subtotal', 'VAT', 'Total', 'Paid', 'Balance'],
        books.salesDaybook.rows.map((r) => [
          r.date,
          r.channel,
          r.documentNumber,
          r.customerName,
          r.paymentType,
          r.subtotalKes,
          r.vatKes,
          r.totalKes,
          r.paidKes,
          r.balanceDueKes,
        ])
      );
    } else if (activeSection === 'purchase_daybook') {
      exportRowsToCsv(
        `victoria-purchase-daybook-${books.from}-to-${books.to}.csv`,
        ['Date', 'GRN No', 'LPO No', 'Supplier', 'DN No', 'Accepted Kg', 'Pieces', 'GRN Value KES', 'Invoice Ref', 'Status'],
        books.purchaseDaybook.rows.map((r) => [
          r.date,
          r.grnNumber,
          r.poNumber,
          r.supplierName,
          r.deliveryNoteNumber,
          r.acceptedKg,
          r.totalPieces,
          r.totalKes,
          r.invoiceRef ?? '',
          r.grnStatus,
        ])
      );
    } else if (activeSection === 'cash_book_receipts') {
      exportRowsToCsv(
        `victoria-cashbook-receipts-${books.from}-to-${books.to}.csv`,
        ['Date', 'Ref', 'Source', 'Counterparty', 'Account / Method', 'Notes', 'Amount KES'],
        books.cashBookReceipts.rows.map((r) => [
          r.date,
          r.reference,
          r.source,
          r.counterparty,
          r.accountOrMethod,
          r.notes,
          r.amountKes,
        ])
      );
    } else if (activeSection === 'cash_book_payments') {
      exportRowsToCsv(
        `victoria-cashbook-payments-${books.from}-to-${books.to}.csv`,
        ['Date', 'Ref', 'Pay Ref', 'Source', 'Counterparty', 'Account / Method', 'Notes', 'Amount KES'],
        books.cashBookPayments.rows.map((r) => [
          r.date,
          r.reference,
          r.paymentReference,
          r.source,
          r.counterparty,
          r.accountOrMethod,
          r.notes,
          r.amountKes,
        ])
      );
    } else if (activeSection === 'accounts_receivable') {
      exportRowsToCsv(
        `victoria-receivables-listing-${books.to}.csv`,
        ['Code', 'Customer', 'Type', 'Terms (d)', 'Total Billed', 'Collected', 'Overdue', 'GL AR', 'Balance Due'],
        books.accountsReceivable.listing.map((r) => [
          r.code,
          r.name,
          r.clientType,
          r.creditDays,
          r.totalBilledKes,
          r.totalCollectedKes,
          r.overdueKes,
          r.glBalanceKes,
          r.balanceKes,
        ])
      );
    } else {
      exportRowsToCsv(
        `victoria-payables-listing-${books.to}.csv`,
        ['Code', 'Supplier', 'Region', 'Total Supplied', 'Total Paid', 'Vouchered Pending', 'GL AP', 'Balance Due'],
        books.accountsPayable.listing.map((r) => [
          r.code,
          r.name,
          r.region,
          r.totalSuppliedKes,
          r.totalPaidKes,
          r.voucheredPendingKes,
          r.glBalanceKes,
          r.balanceKes,
        ])
      );
    }
    pushToast({ tone: 'success', title: 'Exported Accounting Book CSV' });
  };

  if (role !== 'finance' && role !== 'admin' && role !== 'ops') {
    return (
      <div className="vb-card rounded-2xl p-6 text-sm" style={{ color: 'var(--vb-text-muted)' }}>
        Finance, Manager, or Director permissions required to open General Ledger &amp; Accounting Books.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Top Filters & Actions */}
      <div className="vb-card rounded-2xl p-4 flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-[11px] font-bold mb-1" style={{ color: 'var(--vb-text-muted)' }}>
              From Date
            </label>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="vb-input text-xs"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold mb-1" style={{ color: 'var(--vb-text-muted)' }}>
              To Date
            </label>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="vb-input text-xs"
            />
          </div>
          {books && (
            <div>
              <label className="block text-[11px] font-bold mb-1" style={{ color: 'var(--vb-text-muted)' }}>
                GL Account Filter
              </label>
              <select
                value={accountCode}
                onChange={(e) => setAccountCode(e.target.value)}
                className="vb-input text-xs min-w-[200px]"
              >
                <option value="">All GL Accounts</option>
                {books.chartOfAccounts.map((a) => (
                  <option key={a.id} value={a.code}>
                    {a.code} — {a.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void loadBooks(true)}
            disabled={syncing || loading}
            className="px-3.5 py-2 text-xs vb-btn-secondary inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing || loading ? 'animate-spin' : ''}`} />
            {syncing ? 'Syncing Double-Entry...' : 'Refresh & Sync GL'}
          </button>
          <button
            type="button"
            onClick={handleExportSection}
            disabled={!books}
            className="px-3.5 py-2 text-xs vb-btn-secondary inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          {books && (
            <button
              type="button"
              onClick={() =>
                openDocument({ kind: 'accounting_books', report: books, section: activeSection })
              }
              className="px-4 py-2 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Print Current Book
            </button>
          )}
        </div>
      </div>

      {/* Book Switcher */}
      <div className="vb-card rounded-2xl p-2.5 flex flex-wrap gap-1.5 items-center justify-between">
        <div className="flex flex-wrap gap-1.5">
          {BOOK_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveSection(t.id)}
              className="px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition-colors"
              style={{
                backgroundColor: activeSection === t.id ? 'var(--vb-gold)' : 'var(--vb-bg-elevated)',
                color: activeSection === t.id ? '#111114' : 'var(--vb-text-muted)',
              }}
            >
              {t.label}
            </button>
          ))}
        </div>
        {books && (
          <StatusPill
            label={
              books.trialBalance.totals.balanced
                ? `Trial Balance Balanced (${formatKes(books.trialBalance.totals.closingDebitsKes)})`
                : `Out of Balance (Dr ${formatKes(books.trialBalance.totals.closingDebitsKes)} / Cr ${formatKes(books.trialBalance.totals.closingCreditsKes)})`
            }
            tone={books.trialBalance.totals.balanced ? 'success' : 'danger'}
          />
        )}
      </div>

      {books && activeSection === 'trial_balance' && (
        <section className="vb-card rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Scale className="w-4 h-4" style={{ color: 'var(--vb-gold)' }} />
              <h3 className="text-sm font-extrabold">
                Trial Balance ({books.from} → {books.to})
              </h3>
            </div>
            <div className="inline-flex items-center gap-1.5 text-xs font-bold" style={{ color: books.trialBalance.totals.balanced ? 'var(--vb-success)' : 'var(--vb-danger)' }}>
              <CheckCircle2 className="w-4 h-4" />
              {books.trialBalance.totals.balanced ? 'Debits Equal Credits' : 'Variance Detected'}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b" style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text-muted)' }}>
                  <th className="py-2 px-2 text-left">Code</th>
                  <th className="py-2 px-2 text-left">Account Name</th>
                  <th className="py-2 px-2 text-left">Type</th>
                  <th className="py-2 px-2 text-right">Opening Dr</th>
                  <th className="py-2 px-2 text-right">Opening Cr</th>
                  <th className="py-2 px-2 text-right">Period Dr</th>
                  <th className="py-2 px-2 text-right">Period Cr</th>
                  <th className="py-2 px-2 text-right">Closing Dr</th>
                  <th className="py-2 px-2 text-right">Closing Cr</th>
                </tr>
              </thead>
              <tbody>
                {books.trialBalance.rows.map((r) => (
                  <tr key={r.accountId} className="border-b" style={{ borderColor: 'var(--vb-line)' }}>
                    <td className="py-2 px-2 font-mono font-bold">{r.code}</td>
                    <td className="py-2 px-2 font-semibold">{r.name}</td>
                    <td className="py-2 px-2 text-[11px]">{r.accountType}</td>
                    <td className="py-2 px-2 text-right tabular-nums">{r.openingDrKes > 0 ? formatKes(r.openingDrKes) : '—'}</td>
                    <td className="py-2 px-2 text-right tabular-nums">{r.openingCrKes > 0 ? formatKes(r.openingCrKes) : '—'}</td>
                    <td className="py-2 px-2 text-right tabular-nums">{r.periodDrKes > 0 ? formatKes(r.periodDrKes) : '—'}</td>
                    <td className="py-2 px-2 text-right tabular-nums">{r.periodCrKes > 0 ? formatKes(r.periodCrKes) : '—'}</td>
                    <td className="py-2 px-2 text-right tabular-nums font-bold">{r.closingDrKes > 0 ? formatKes(r.closingDrKes) : '—'}</td>
                    <td className="py-2 px-2 text-right tabular-nums font-bold">{r.closingCrKes > 0 ? formatKes(r.closingCrKes) : '—'}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 font-extrabold" style={{ borderColor: 'var(--vb-line-strong)', backgroundColor: 'var(--vb-bg-elevated)' }}>
                  <td colSpan={3} className="py-2.5 px-2">TOTALS</td>
                  <td className="py-2.5 px-2 text-right tabular-nums">{formatKes(books.trialBalance.totals.openingDebitsKes)}</td>
                  <td className="py-2.5 px-2 text-right tabular-nums">{formatKes(books.trialBalance.totals.openingCreditsKes)}</td>
                  <td className="py-2.5 px-2 text-right tabular-nums">{formatKes(books.trialBalance.totals.periodDebitsKes)}</td>
                  <td className="py-2.5 px-2 text-right tabular-nums">{formatKes(books.trialBalance.totals.periodCreditsKes)}</td>
                  <td className="py-2.5 px-2 text-right tabular-nums">{formatKes(books.trialBalance.totals.closingDebitsKes)}</td>
                  <td className="py-2.5 px-2 text-right tabular-nums">{formatKes(books.trialBalance.totals.closingCreditsKes)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>
      )}

      {books && activeSection === 'general_ledger' && (
        <section className="vb-card rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BookOpen className="w-4 h-4" style={{ color: 'var(--vb-gold)' }} />
              <h3 className="text-sm font-extrabold">
                General Ledger ({books.generalLedger.length} Journal Entries)
              </h3>
            </div>
          </div>
          <div className="space-y-2.5 max-h-[600px] overflow-y-auto pr-1">
            {books.generalLedger.map((je) => (
              <div key={je.id} className="vb-card-solid rounded-xl p-3 space-y-2 text-xs">
                <div className="flex flex-wrap justify-between gap-2">
                  <div>
                    <span className="font-mono font-extrabold">{je.entryNumber}</span> ·{' '}
                    <span>{je.entryDate}</span> ·{' '}
                    <span className="font-semibold">{je.sourceType}</span> ({je.referenceCode})
                    <p className="text-[11px] mt-0.5" style={{ color: 'var(--vb-text-muted)' }}>
                      {je.description} · Posted by {je.createdByName}
                    </p>
                  </div>
                  <div className="text-right font-bold tabular-nums">
                    Dr {formatKes(je.totalDebitKes)} / Cr {formatKes(je.totalCreditKes)}
                  </div>
                </div>
                <table className="w-full text-[11px]">
                  <thead>
                    <tr className="border-b" style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text-muted)' }}>
                      <th className="py-1 text-left">Account</th>
                      <th className="py-1 text-left">Memo</th>
                      <th className="py-1 text-right">Debit (KES)</th>
                      <th className="py-1 text-right">Credit (KES)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {je.lines.map((l) => (
                      <tr key={l.id} className="border-b last:border-b-0" style={{ borderColor: 'var(--vb-line)' }}>
                        <td className="py-1 font-semibold">
                          <span className="font-mono">{l.accountCode}</span> {l.accountName}
                        </td>
                        <td className="py-1" style={{ color: 'var(--vb-text-muted)' }}>{l.memo || '—'}</td>
                        <td className="py-1 text-right tabular-nums">{l.debitKes > 0 ? formatKes(l.debitKes) : '—'}</td>
                        <td className="py-1 text-right tabular-nums">{l.creditKes > 0 ? formatKes(l.creditKes) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
            {books.generalLedger.length === 0 && (
              <p className="text-xs py-6 text-center" style={{ color: 'var(--vb-text-muted)' }}>
                No General Ledger entries in this date window. Click &ldquo;Refresh &amp; Sync GL&rdquo; to backfill opening entries.
              </p>
            )}
          </div>
        </section>
      )}

      {books && activeSection === 'sales_daybook' && (
        <section className="vb-card rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap justify-between gap-2">
            <h3 className="text-sm font-extrabold">Sales Daybook ({books.from} → {books.to})</h3>
            <StatusPill label={`Total Sales: ${formatKes(books.salesDaybook.totalKes)}`} tone="success" />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b" style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text-muted)' }}>
                  <th className="py-2 px-2 text-left">Date</th>
                  <th className="py-2 px-2 text-left">Channel</th>
                  <th className="py-2 px-2 text-left">Doc / Order</th>
                  <th className="py-2 px-2 text-left">Customer</th>
                  <th className="py-2 px-2 text-left">Mode</th>
                  <th className="py-2 px-2 text-right">Subtotal</th>
                  <th className="py-2 px-2 text-right">VAT</th>
                  <th className="py-2 px-2 text-right">Total</th>
                  <th className="py-2 px-2 text-right">Paid</th>
                  <th className="py-2 px-2 text-right">Balance</th>
                </tr>
              </thead>
              <tbody>
                {books.salesDaybook.rows.map((r) => (
                  <tr key={r.id} className="border-b" style={{ borderColor: 'var(--vb-line)' }}>
                    <td className="py-2 px-2">{r.date}</td>
                    <td className="py-2 px-2">{r.channel}</td>
                    <td className="py-2 px-2 font-mono font-bold">{r.documentNumber}</td>
                    <td className="py-2 px-2">{r.customerName}</td>
                    <td className="py-2 px-2">{r.paymentType}</td>
                    <td className="py-2 px-2 text-right tabular-nums">{formatKes(r.subtotalKes)}</td>
                    <td className="py-2 px-2 text-right tabular-nums">{formatKes(r.vatKes)}</td>
                    <td className="py-2 px-2 text-right tabular-nums font-bold">{formatKes(r.totalKes)}</td>
                    <td className="py-2 px-2 text-right tabular-nums">{formatKes(r.paidKes)}</td>
                    <td className="py-2 px-2 text-right tabular-nums font-bold">{formatKes(r.balanceDueKes)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {books && activeSection === 'purchase_daybook' && (
        <section className="vb-card rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap justify-between gap-2">
            <h3 className="text-sm font-extrabold">Purchase Daybook ({books.from} → {books.to})</h3>
            <StatusPill
              label={`${formatKg(books.purchaseDaybook.totalKg)} · ${formatKes(books.purchaseDaybook.totalKes)}`}
              tone="gold"
            />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b" style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text-muted)' }}>
                  <th className="py-2 px-2 text-left">Date</th>
                  <th className="py-2 px-2 text-left">GRN</th>
                  <th className="py-2 px-2 text-left">LPO</th>
                  <th className="py-2 px-2 text-left">Supplier</th>
                  <th className="py-2 px-2 text-left">DN #</th>
                  <th className="py-2 px-2 text-right">Accepted</th>
                  <th className="py-2 px-2 text-right">Pieces</th>
                  <th className="py-2 px-2 text-right">GRN Value</th>
                  <th className="py-2 px-2 text-left">Supplier Invoice</th>
                </tr>
              </thead>
              <tbody>
                {books.purchaseDaybook.rows.map((r) => (
                  <tr key={r.id} className="border-b" style={{ borderColor: 'var(--vb-line)' }}>
                    <td className="py-2 px-2">{r.date}</td>
                    <td className="py-2 px-2 font-mono font-bold">{r.grnNumber}</td>
                    <td className="py-2 px-2 font-mono">{r.poNumber}</td>
                    <td className="py-2 px-2 font-semibold">{r.supplierName}</td>
                    <td className="py-2 px-2">{r.deliveryNoteNumber}</td>
                    <td className="py-2 px-2 text-right tabular-nums">{formatKg(r.acceptedKg)}</td>
                    <td className="py-2 px-2 text-right tabular-nums">{r.totalPieces || 0}</td>
                    <td className="py-2 px-2 text-right tabular-nums font-bold">{formatKes(r.totalKes)}</td>
                    <td className="py-2 px-2">
                      {r.invoiceRef || '—'}
                      {r.mismatchBlocked && (
                        <span className="ml-1 text-[10px] font-bold" style={{ color: 'var(--vb-danger)' }}>
                          [MISMATCH BLOCKED]
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {books && activeSection === 'cash_book_receipts' && (
        <section className="vb-card rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap justify-between gap-2">
            <h3 className="text-sm font-extrabold">Cash Book — Receipts ({books.from} → {books.to})</h3>
            <StatusPill label={`Total Receipts: ${formatKes(books.cashBookReceipts.totalKes)}`} tone="success" />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b" style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text-muted)' }}>
                  <th className="py-2 px-2 text-left">Date</th>
                  <th className="py-2 px-2 text-left">Reference</th>
                  <th className="py-2 px-2 text-left">Source</th>
                  <th className="py-2 px-2 text-left">Received From</th>
                  <th className="py-2 px-2 text-left">Account / Method</th>
                  <th className="py-2 px-2 text-left">Notes</th>
                  <th className="py-2 px-2 text-right">Amount Received</th>
                </tr>
              </thead>
              <tbody>
                {books.cashBookReceipts.rows.map((r) => (
                  <tr key={r.id} className="border-b" style={{ borderColor: 'var(--vb-line)' }}>
                    <td className="py-2 px-2">{r.date}</td>
                    <td className="py-2 px-2 font-mono font-bold">{r.reference}</td>
                    <td className="py-2 px-2">{r.source}</td>
                    <td className="py-2 px-2">{r.counterparty}</td>
                    <td className="py-2 px-2">{r.accountOrMethod}</td>
                    <td className="py-2 px-2">{r.notes}</td>
                    <td className="py-2 px-2 text-right tabular-nums font-bold" style={{ color: 'var(--vb-success)' }}>
                      +{formatKes(r.amountKes)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {books && activeSection === 'cash_book_payments' && (
        <section className="vb-card rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap justify-between gap-2">
            <h3 className="text-sm font-extrabold">Cash Book — Payments ({books.from} → {books.to})</h3>
            <StatusPill label={`Total Payments: ${formatKes(books.cashBookPayments.totalKes)}`} tone="warning" />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b" style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text-muted)' }}>
                  <th className="py-2 px-2 text-left">Date</th>
                  <th className="py-2 px-2 text-left">Voucher / Ref</th>
                  <th className="py-2 px-2 text-left">Pay Ref</th>
                  <th className="py-2 px-2 text-left">Category</th>
                  <th className="py-2 px-2 text-left">Paid To</th>
                  <th className="py-2 px-2 text-left">Method / Source</th>
                  <th className="py-2 px-2 text-right">Amount Paid</th>
                </tr>
              </thead>
              <tbody>
                {books.cashBookPayments.rows.map((r) => (
                  <tr key={r.id} className="border-b" style={{ borderColor: 'var(--vb-line)' }}>
                    <td className="py-2 px-2">{r.date}</td>
                    <td className="py-2 px-2 font-mono font-bold">{r.reference}</td>
                    <td className="py-2 px-2 font-mono">{r.paymentReference}</td>
                    <td className="py-2 px-2">{r.source}</td>
                    <td className="py-2 px-2">{r.counterparty}</td>
                    <td className="py-2 px-2">{r.accountOrMethod}</td>
                    <td className="py-2 px-2 text-right tabular-nums font-bold" style={{ color: 'var(--vb-danger)' }}>
                      -{formatKes(r.amountKes)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {books && activeSection === 'accounts_receivable' && (
        <section className="vb-card rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap justify-between gap-2">
            <h3 className="text-sm font-extrabold">Accounts Receivable &amp; Customer Listing</h3>
            <div className="flex gap-2">
              <StatusPill label={`Total AR: ${formatKes(books.accountsReceivable.totalBalanceKes)}`} tone="warning" />
              <StatusPill label={`Overdue: ${formatKes(books.accountsReceivable.totalOverdueKes)}`} tone="danger" />
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b" style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text-muted)' }}>
                  <th className="py-2 px-2 text-left">Code</th>
                  <th className="py-2 px-2 text-left">Customer</th>
                  <th className="py-2 px-2 text-left">Type</th>
                  <th className="py-2 px-2 text-right">Terms</th>
                  <th className="py-2 px-2 text-right">Total Invoiced</th>
                  <th className="py-2 px-2 text-right">Collected</th>
                  <th className="py-2 px-2 text-right">Overdue</th>
                  <th className="py-2 px-2 text-right">Current Balance</th>
                </tr>
              </thead>
              <tbody>
                {books.accountsReceivable.listing.map((r) => (
                  <tr key={r.customerId} className="border-b" style={{ borderColor: 'var(--vb-line)' }}>
                    <td className="py-2 px-2 font-mono">{r.code}</td>
                    <td className="py-2 px-2 font-bold">{r.name}</td>
                    <td className="py-2 px-2">{r.clientType}</td>
                    <td className="py-2 px-2 text-right">{r.creditDays}d</td>
                    <td className="py-2 px-2 text-right tabular-nums">{formatKes(r.totalBilledKes)}</td>
                    <td className="py-2 px-2 text-right tabular-nums">{formatKes(r.totalCollectedKes)}</td>
                    <td className="py-2 px-2 text-right tabular-nums font-bold" style={{ color: r.overdueKes > 0 ? 'var(--vb-danger)' : undefined }}>
                      {formatKes(r.overdueKes)}
                    </td>
                    <td className="py-2 px-2 text-right tabular-nums font-extrabold">{formatKes(r.balanceKes)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {books && activeSection === 'accounts_payable' && (
        <section className="vb-card rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap justify-between gap-2">
            <h3 className="text-sm font-extrabold">Accounts Payable &amp; Supplier Listing</h3>
            <StatusPill label={`Total AP Owed: ${formatKes(books.accountsPayable.totalBalanceKes)}`} tone="gold" />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b" style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text-muted)' }}>
                  <th className="py-2 px-2 text-left">Code</th>
                  <th className="py-2 px-2 text-left">Supplier</th>
                  <th className="py-2 px-2 text-left">Region</th>
                  <th className="py-2 px-2 text-right">Total Supplied (GRNs)</th>
                  <th className="py-2 px-2 text-right">Total Paid</th>
                  <th className="py-2 px-2 text-right">Vouchered Pending</th>
                  <th className="py-2 px-2 text-right">Payable Balance</th>
                </tr>
              </thead>
              <tbody>
                {books.accountsPayable.listing.map((r) => (
                  <tr key={r.supplierId} className="border-b" style={{ borderColor: 'var(--vb-line)' }}>
                    <td className="py-2 px-2 font-mono">{r.code}</td>
                    <td className="py-2 px-2 font-bold">{r.name}</td>
                    <td className="py-2 px-2">{r.region}</td>
                    <td className="py-2 px-2 text-right tabular-nums">{formatKes(r.totalSuppliedKes)}</td>
                    <td className="py-2 px-2 text-right tabular-nums">{formatKes(r.totalPaidKes)}</td>
                    <td className="py-2 px-2 text-right tabular-nums">{formatKes(r.voucheredPendingKes)}</td>
                    <td className="py-2 px-2 text-right tabular-nums font-extrabold">{formatKes(r.balanceKes)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}

