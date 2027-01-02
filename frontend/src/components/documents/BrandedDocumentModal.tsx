import { AnimatePresence, motion } from 'framer-motion';
import { Printer, QrCode, ShieldCheck, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { victoriaApi, type PettyCashRegisterResponse } from '../../api/victoriaApi';
import { useVictoriaStore } from '../../store/storeContext';
import {
  GRN_STATUS_PLAIN_LABELS,
  isLpoPrintable,
  LPO_PLAIN_LABELS,
  resolveLpoStatus,
  VOUCHER_STATUS_PLAIN_LABELS,
} from '../../lib/purchasingWorkflow';
import type {
  CashFlowStatementReport,
  CustomerStatementReport,
  PurchaseStatementReport,
  SupplierStatementReport,
} from '../../types/domain';
import { formatKesAmountInWords } from '../../utils/amountInWords';
import {
  DOC_STATUS_META,
  TIER_LABELS,
  formatKes,
  formatKg,
  formatNairobiTime,
} from '../../utils/formatters';
import { VICTORIA_BRAND } from '../brand/brandConstants';
import { VictoriaCrest } from '../brand/VictoriaCrest';

export function BrandedDocumentModal() {
  const { activeDocument } = useVictoriaStore();
  if (!activeDocument) return null;
  return <BrandedDocumentSheet key={JSON.stringify(activeDocument)} />;
}

function BrandedDocumentSheet() {
  const {
    activeDocument,
    closeDocument,
    branches,
    products,
    orders,
    invoices,
    creditNotes,
    deliveries,
    purchaseOrders,
    grns,
    supplierReturns,
    paymentVouchers,
    payments,
    stockBatches,
    stockRequisitions,
    storeMovements,
    cashTransactions,
    cashAccounts,
    clientDebts,
    processingRuns,
    expenses,
    customers,
    suppliers,
    getOrder,
    getCustomer,
    getBranch,
    getProduct,
    getColdRoom,
    getSupplier,
    getCustomerStatement,
    getPurchaseStatement,
    getSupplierStatement,
    getCashFlowStatement,
    printGrn,
    printPaymentVoucher,
  } = useVictoriaStore();

  const [printedAtLabel, setPrintedAtLabel] = useState(() => formatNairobiTime(new Date().toISOString()));
  const [liveIsCopy, setLiveIsCopy] = useState<boolean>(false);
  const [showEtimsPayload, setShowEtimsPayload] = useState(false);
  const [statementData, setStatementData] = useState<CustomerStatementReport | null>(null);
  const [supplierStatementData, setSupplierStatementData] = useState<SupplierStatementReport | null>(null);
  const [purchaseStatementData, setPurchaseStatementData] = useState<PurchaseStatementReport | null>(null);
  const [cashFlowData, setCashFlowData] = useState<CashFlowStatementReport | null>(null);
  const [pettySheetData, setPettySheetData] = useState<PettyCashRegisterResponse | null>(null);

  useEffect(() => {
    let active = true;
    if (!activeDocument) {
      return undefined;
    }
    if (activeDocument.kind === 'client_statement') {
      void getCustomerStatement(
        activeDocument.customerId,
        activeDocument.fromDate,
        activeDocument.toDate
      )
        .then((res) => {
          if (active) setStatementData(res);
        })
        .catch(() => {
          if (active) setStatementData(null);
        });
    } else if (activeDocument.kind === 'supplier_statement') {
      void getSupplierStatement(activeDocument.supplierId)
        .then((res) => {
          if (active) setSupplierStatementData(res);
        })
        .catch(() => {
          if (active) setSupplierStatementData(null);
        });
    } else if (activeDocument.kind === 'purchase_statement') {
      void getPurchaseStatement(activeDocument.poId)
        .then((res) => {
          if (active) setPurchaseStatementData(res);
        })
        .catch(() => {
          if (active) setPurchaseStatementData(null);
        });
    } else if (activeDocument.kind === 'cash_flow_statement') {
      void getCashFlowStatement(activeDocument.fromDate, activeDocument.toDate)
        .then((res) => {
          if (active) setCashFlowData(res);
        })
        .catch(() => {
          if (active) setCashFlowData(null);
        });
    } else if (activeDocument.kind === 'petty_cash_sheet') {
      void victoriaApi
        .fetchPettyCashRegister(activeDocument.mode, activeDocument.periodKey)
        .then((res) => {
          if (active) setPettySheetData(res);
        })
        .catch(() => {
          if (active) setPettySheetData(null);
        });
    }
    return () => {
      active = false;
    };
  }, [activeDocument, getCashFlowStatement, getCustomerStatement, getPurchaseStatement, getSupplierStatement]);

  if (!activeDocument) return null;

  const activePo =
    activeDocument.kind === 'purchase_order'
      ? purchaseOrders.find((p) => p.id === activeDocument.poId)
      : undefined;
  const activeVoucher =
    activeDocument.kind === 'payment_voucher'
      ? paymentVouchers.find((v) => v.id === activeDocument.voucherId)
      : undefined;
  const activeGrnDoc =
    activeDocument.kind === 'grn'
      ? grns.find((g) => g.id === activeDocument.grnId)
      : undefined;
  const isPoPrintBlocked =
    activeDocument.kind === 'purchase_order' &&
    (!activePo ||
      (activePo.docStatus
        ? activePo.docStatus !== 'approved' && activePo.docStatus !== 'completed'
        : activePo.status === 'pending_finance_approval' || activePo.status === 'rejected'));
  const isVoucherPrintBlocked =
    activeDocument.kind === 'payment_voucher' &&
    (!activeVoucher || (activeVoucher.status !== 'ADMIN_APPROVED' && activeVoucher.status !== 'PAID'));
  const isSupplyVoucherPrintBlocked =
    activeDocument.kind === 'supply_voucher' &&
    activeDocument.voucher.status !== 'ADMIN_APPROVED' &&
    activeDocument.voucher.status !== 'PAID';

  const isDocPrintBlocked = isPoPrintBlocked || isVoucherPrintBlocked || isSupplyVoucherPrintBlocked;

  const isCopyDocument =
    liveIsCopy ||
    Boolean((activeDocument as { isCopy?: boolean }).isCopy) ||
    (activeDocument.kind === 'payment_voucher' && (activeVoucher?.printCount ?? 0) > 1) ||
    (activeDocument.kind === 'grn' && (activeGrnDoc?.printCount ?? 0) > 1) ||
    (activeDocument.kind === 'supply_voucher' && (activeDocument.voucher.printCount ?? 0) > 1) ||
    (activeDocument.kind === 'supply_grn' && (activeDocument.grn.printCount ?? 0) > 1);

  const handlePrint = async () => {
    if (isDocPrintBlocked) return;
    if (activeDocument.kind === 'payment_voucher' && activeVoucher) {
      if (!(activeDocument as { isCopy?: boolean }).isCopy || (activeVoucher.printCount ?? 0) > 0) {
        const res = await printPaymentVoucher(activeVoucher.id);
        if (!res.ok) return;
        setLiveIsCopy(Boolean(res.isCopy || (res.printCount ?? 0) > 1));
      }
    } else if (activeDocument.kind === 'grn' && activeGrnDoc) {
      const res = await printGrn(activeGrnDoc.id);
      if (!res.ok) return;
      setLiveIsCopy(Boolean(res.isCopy || (res.printCount ?? 0) > 1));
    } else if (activeDocument.kind === 'supply_voucher') {
      try {
        const res = await victoriaApi.printSupplyPaymentVoucher(activeDocument.voucher.id);
        setLiveIsCopy(Boolean(res.isCopy || (res.printCount ?? 0) > 1));
        window.dispatchEvent(new CustomEvent('vb:supplies-updated'));
      } catch {
        return;
      }
    } else if (activeDocument.kind === 'supply_grn') {
      try {
        const res = await victoriaApi.printSupplyGrn(activeDocument.grn.id);
        setLiveIsCopy(Boolean(res.isCopy || (res.printCount ?? 0) > 1));
        window.dispatchEvent(new CustomEvent('vb:supplies-updated'));
      } catch {
        return;
      }
    }
    setPrintedAtLabel(formatNairobiTime(new Date().toISOString()));
    window.setTimeout(() => window.print(), 40);
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-start justify-center p-3 sm:p-6 overflow-y-auto vb-print-backdrop">
        <div
          onClick={closeDocument}
          className="fixed inset-0 bg-black/75 backdrop-blur-sm vb-no-print"
        />

        <motion.div
          initial={{ opacity: 0, y: 16, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 12, scale: 0.98 }}
          className="relative z-10 w-full max-w-3xl my-auto rounded-2xl overflow-hidden shadow-2xl vb-print-sheet"
          style={{
            backgroundColor: '#ffffff',
            color: '#141214',
            border: '1px solid #d9b8bb',
          }}
        >
          {/* Floating Action Bar (hidden when printing) */}
          <div
            className="flex items-center justify-between gap-3 px-6 py-3.5 border-b vb-no-print"
            style={{ backgroundColor: '#111114', color: '#faf7f7', borderColor: '#2e2629' }}
          >
            <div className="flex items-center gap-2 text-xs">
              <ShieldCheck className="w-4 h-4" style={{ color: '#e62830' }} />
              <span className="font-semibold">{VICTORIA_BRAND.legalName} Official Document Preview</span>
            </div>
            <div className="flex items-center gap-2">
              {!isDocPrintBlocked ? (
                <button
                  type="button"
                  onClick={() => void handlePrint()}
                  className="px-4 py-1.5 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print / Save PDF
                </button>
              ) : (
                <span
                  className="px-3.5 py-1.5 text-xs rounded-full font-semibold"
                  style={{ backgroundColor: '#5c1f24', color: '#ffd4d8' }}
                >
                  Print Locked Until Admin Approved
                </span>
              )}
              <button
                type="button"
                onClick={closeDocument}
                className="p-1.5 rounded-full border cursor-pointer hover:opacity-80"
                style={{ borderColor: '#46363b', color: '#c2b5b8' }}
                aria-label="Close document preview"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Official Crimson & Black Top Accent Strip */}
          <div
            className="h-1.5 w-full"
            style={{
              background: 'linear-gradient(90deg, #0f0f12 0%, #c81018 55%, #0f0f12 100%)',
            }}
          />

          {/* Printable Paper Canvas */}
          <div
            className={`p-4 sm:p-8 space-y-6 text-xs overflow-x-auto relative ${activeDocument.kind === 'payment_voucher' || activeDocument.kind === 'supply_voucher'
                ? 'vb-a4-single-page space-y-3 sm:p-6'
                : ''
              }`}
          >
            {isCopyDocument && (
              <div
                aria-hidden="true"
                className="pointer-events-none select-none fixed sm:absolute inset-0 flex items-center justify-center z-0 opacity-15"
              >
                <span className="text-7xl font-black tracking-[0.25em] uppercase -rotate-12 border-8 border-[#b30d15] text-[#b30d15] px-8 py-3 rounded-2xl">
                  COPY
                </span>
              </div>
            )}
            {/* Shared Brand Letterhead */}
            <header
              className="pb-5 border-b-2 flex flex-col sm:flex-row sm:items-start justify-between gap-4"
              style={{ borderColor: '#b30d15' }}
            >
              <div className="flex items-start gap-3.5">
                <VictoriaCrest size={60} />
                <div>
                  <h1 className="text-2xl font-extrabold tracking-tight text-[#141214]">
                    {VICTORIA_BRAND.legalName}
                  </h1>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#b30d15]">
                    {VICTORIA_BRAND.slogan}
                  </p>
                  <p className="text-[11px] text-[#5c4d4f] mt-1">
                    {VICTORIA_BRAND.address}
                  </p>
                  <p className="text-[11px] text-[#5c4d4f]">
                    Email: <strong>{VICTORIA_BRAND.email}</strong> · Tel:{' '}
                    <strong>{VICTORIA_BRAND.phones}</strong>
                  </p>
                  <p className="text-[11px] text-[#5c4d4f]">
                    KRA PIN: <strong>{VICTORIA_BRAND.kraPin}</strong> · M-Pesa Paybill:{' '}
                    <strong>{VICTORIA_BRAND.mpesaPaybill}</strong>
                  </p>
                </div>
              </div>

              <div className="sm:text-right shrink-0">
                <span
                  className="inline-block px-3.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider"
                  style={{ backgroundColor: '#b30d15', color: '#ffffff' }}
                >
                  {activeDocument.kind === 'invoice' && 'Tax Invoice'}
                  {activeDocument.kind === 'receipt' && 'Official Payment Receipt'}
                  {activeDocument.kind === 'purchase_order' && 'Purchase Order'}
                  {activeDocument.kind === 'delivery_note' && 'Delivery Note'}
                  {activeDocument.kind === 'daily_summary' && 'Daily Executive Summary'}
                  {activeDocument.kind === 'haccp_cold_chain' && 'HACCP Cold-Chain Log'}
                  {activeDocument.kind === 'stock_sheet' && 'Store Stock Sheet'}
                  {activeDocument.kind === 'requisition' && 'Store Stock Requisition'}
                  {activeDocument.kind === 'client_statement' && 'Customer Account Statement'}
                  {activeDocument.kind === 'supplier_statement' && 'Supplier Account Statement'}
                  {activeDocument.kind === 'cash_flow_statement' && 'Cash Flow Statement'}
                  {activeDocument.kind === 'payment_reminder' && 'Payment Reminder Notice'}
                  {activeDocument.kind === 'petty_cash_voucher' && 'Petty Cash Voucher'}
                  {activeDocument.kind === 'petty_cash_sheet' &&
                    `${activeDocument.mode === 'daily' ? 'Daily' : 'Monthly'} Petty Cash Sheet`}
                  {activeDocument.kind === 'store_dispatch_note' && 'Store Stock Dispatch Note'}
                  {activeDocument.kind === 'production_return_note' && 'Production Return & Inspection Note'}
                  {activeDocument.kind === 'grn' &&
                    `Goods Received Note${isCopyDocument ? ' (COPY)' : ''}`}
                  {activeDocument.kind === 'supplier_return_note' &&
                    'Supplier Arrival Return & Rejection Note'}
                  {activeDocument.kind === 'payment_voucher' &&
                    `Supplier Payment Voucher${isCopyDocument ? ' (COPY)' : ''}`}
                  {activeDocument.kind === 'supply_grn' &&
                    `Supplies GRN${isCopyDocument ? ' (COPY)' : ''}`}
                  {activeDocument.kind === 'supply_issue' && 'Supply Issue Release Slip'}
                  {activeDocument.kind === 'supply_voucher' &&
                    `Supplies Payment Voucher${isCopyDocument ? ' (COPY)' : ''}`}
                  {activeDocument.kind === 'supply_invoice' && 'Supplies & Services Invoice'}
                  {activeDocument.kind === 'supply_receipt' && 'Official Supplies Payment Receipt'}
                  {activeDocument.kind === 'supply_spend_report' && 'Supplies & Services Spend Report'}
                  {activeDocument.kind === 'purchase_statement' && 'Purchase Transaction Statement'}
                  {activeDocument.kind === 'monthly_purchases_report' && 'Monthly Purchases Report'}
                  {activeDocument.kind === 'items_margin_report' && 'Items Margin & Price Report'}
                </span>
                {isCopyDocument && (
                  <p className="text-xs font-black uppercase tracking-widest text-[#b30d15] mt-1">
                    *** REPRINT COPY ***
                  </p>
                )}
                <p className="text-[11px] text-[#5c4d4f] mt-1.5">
                  Printed: {printedAtLabel} EAT
                </p>
              </div>
            </header>

            {/* 1. TAX INVOICE (Formal Immutable SalesInvoice or Pre-Invoice Order Preview) */}
            {activeDocument.kind === 'invoice' && (() => {
              const formalInvoice = activeDocument.invoiceId
                ? invoices.find((i) => i.id === activeDocument.invoiceId)
                : invoices.find((i) => i.orderId === activeDocument.orderId && i.status !== 'CANCELLED');
              const ord = activeDocument.orderId
                ? getOrder(activeDocument.orderId)
                : formalInvoice
                  ? getOrder(formalInvoice.orderId)
                  : undefined;
              if (!formalInvoice && !ord) return <p>Invoice / Order record not found.</p>;
              const cust = getCustomer(formalInvoice?.customerId ?? ord!.customerId);
              const branch = getBranch(formalInvoice?.branchId ?? ord!.branchId);
              const docNumber = formalInvoice ? formalInvoice.invoiceNumber : ord!.orderNumber;
              const docSubtotal = formalInvoice ? formalInvoice.subtotalKes : ord!.subtotalKes;
              const docVat = formalInvoice ? formalInvoice.vatKes : ord!.vatKes;
              const docTotal = formalInvoice ? formalInvoice.totalKes : ord!.totalKes;
              const displayLines = formalInvoice
                ? formalInvoice.lines.map((l) => ({
                  key: l.id,
                  name: l.productName,
                  sku: l.sku,
                  etimsCode: getProduct(l.productId)?.etimsItemCode ?? 'KE1NTXU0099',
                  qty: l.quantity,
                  unit: l.unit,
                  weightKg: l.weightKg,
                  unitPriceKes: l.unitPriceKes,
                  taxCategory: l.taxCategory,
                  vatKes: l.vatKes,
                  lineTotalKes: l.lineTotalKes,
                }))
                : ord!.items.map((item, idx) => {
                  const prod = getProduct(item.productId);
                  return {
                    key: item.id ?? `${item.productId}-${idx}`,
                    name: prod?.name ?? item.productId,
                    sku: prod?.sku ?? '',
                    etimsCode: prod?.etimsItemCode ?? 'KE1NTXU0099',
                    qty: item.quantityUnits,
                    unit: item.unit ?? prod?.unit ?? 'kg',
                    weightKg: item.weightKg,
                    unitPriceKes: item.unitPriceKes,
                    taxCategory: item.taxCategory,
                    vatKes: item.vatKes,
                    lineTotalKes: item.lineTotalKes,
                  };
                });

              return (
                <>
                  {formalInvoice?.isSupplementary && (
                    <div className="p-2.5 rounded-xl border border-[#b30d15] bg-[#fdf7f7] text-xs font-bold text-[#b30d15]">
                      SUPPLEMENTARY INVOICE — Covers additional items ordered against {ord?.orderNumber}. Prior issued invoice due dates remain unchanged.
                    </div>
                  )}
                  {formalInvoice?.status === 'CANCELLED' && (
                    <div className="p-2.5 rounded-xl border border-[#b30d15] bg-[#ffe8e9] text-xs font-bold text-[#b30d15]">
                      CANCELLED INVOICE — Reason: {formalInvoice.cancellationReason}
                    </div>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-xl border border-[#e6d6d7] bg-white">
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-[#b30d15] font-bold">
                        Bill To
                      </p>
                      <p className="text-sm font-bold mt-0.5">{cust?.name}</p>
                      <p className="text-[#5c4d4f]">
                        {cust ? TIER_LABELS[cust.tier] : ''} · {cust?.city} ({cust?.route})
                      </p>
                      <p className="text-[#5c4d4f]">
                        Customer KRA PIN: <strong>{cust?.kraPin}</strong> · {cust?.phone}
                      </p>
                    </div>
                    <div className="sm:text-right">
                      <p className="text-[10px] uppercase tracking-wider text-[#b30d15] font-bold">
                        {formalInvoice ? 'Official Tax Invoice' : 'Proforma Order Invoice Preview'}
                      </p>
                      <p className="text-sm font-bold font-mono mt-0.5">{docNumber}</p>
                      <p className="text-[#5c4d4f]">Hub: {branch?.name} {ord ? `· Order ${ord.orderNumber}` : ''}</p>
                      {formalInvoice ? (
                        <>
                          <p className="text-[#5c4d4f]">
                            Issue Date: <strong>{String(formalInvoice.issueDate).slice(0, 10)}</strong> · Due Date:{' '}
                            <strong className="text-[#b30d15]">{String(formalInvoice.dueDate).slice(0, 10)}</strong>
                          </p>
                          <p className="text-[#5c4d4f]">
                            Payment Terms: <strong>Net {formalInvoice.paymentTermsDays} Days</strong> · Status: <strong>{formalInvoice.status}</strong>
                          </p>
                        </>
                      ) : (
                        <p className="text-[#5c4d4f]">
                          Terms: {ord?.paymentMode.toUpperCase()} · Delivery: {ord?.deliveryDate}
                        </p>
                      )}
                    </div>
                  </div>

                  <table className="w-full border-collapse border border-[#e6d6d7] bg-white">
                    <thead>
                      <tr className="bg-[#f9efef] text-[#141214] text-[10px] uppercase tracking-wider">
                        <th className="py-2.5 px-3 text-left border-b border-[#e6d6d7]">eTIMS Code / Cut</th>
                        <th className="py-2.5 px-3 text-right border-b border-[#e6d6d7]">Qty / Weight</th>
                        <th className="py-2.5 px-3 text-right border-b border-[#e6d6d7]">Rate (KSh)</th>
                        <th className="py-2.5 px-3 text-center border-b border-[#e6d6d7]">Tax Class</th>
                        <th className="py-2.5 px-3 text-right border-b border-[#e6d6d7]">Line Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {displayLines.map((line) => (
                        <tr key={line.key} className="border-b border-[#f1e4e5]">
                          <td className="py-2.5 px-3">
                            <p className="font-semibold">{line.name}</p>
                            <p className="text-[10px] font-mono text-[#6d5c5e]">
                              {line.sku} · eTIMS {line.etimsCode}
                            </p>
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums">
                            {line.qty} {line.unit} ({formatKg(line.weightKg)})
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums">
                            {formatKes(line.unitPriceKes)}
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            {line.taxCategory === 'VAT_16' ? '16% VAT' : 'EXEMPT'}
                          </td>
                          <td className="py-2.5 px-3 text-right font-semibold tabular-nums">
                            {formatKes(line.lineTotalKes)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>

                  <div className="flex flex-col sm:flex-row justify-between gap-4">
                    {/* KRA eTIMS Compliance Block */}
                    <div className="flex-1 space-y-2">
                      <div className="p-3.5 rounded-xl border border-dashed border-[#b30d15] bg-[#fdf7f7] flex items-center gap-3">
                        <div className="w-14 h-14 rounded-lg border border-[#b30d15] flex items-center justify-center bg-white shrink-0">
                          <QrCode className="w-9 h-9 text-[#b30d15]" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="font-bold text-[#b30d15] uppercase text-[10px] tracking-wider">
                              KRA eTIMS OSCU/VSCU Ready ({formalInvoice?.etimsStatus ?? 'PENDING'})
                            </p>
                            <button
                              type="button"
                              onClick={() => setShowEtimsPayload((prev) => !prev)}
                              className="text-[10px] font-semibold underline text-[#b30d15] cursor-pointer vb-no-print"
                            >
                              {showEtimsPayload ? 'Hide Tax Payload' : 'Inspect eTIMS Payload'}
                            </button>
                          </div>
                          <p className="font-mono text-[11px] font-semibold mt-0.5">
                            Control Ref: {formalInvoice?.etimsReceiptNo ?? ord?.etimsControlCode ?? 'ETIMS-PENDING'}
                          </p>
                          <p className="text-[10px] text-[#5c4d4f]">
                            Tax Type D (Exempt Raw Meat):{' '}
                            <strong>
                              {formatKes(
                                displayLines
                                  .filter((i) => i.taxCategory === 'EXEMPT')
                                  .reduce((s, i) => s + i.lineTotalKes, 0)
                              )}
                            </strong>{' '}
                            · Tax Type B (16% VAT):{' '}
                            <strong>
                              {formatKes(
                                displayLines
                                  .filter((i) => i.taxCategory === 'VAT_16')
                                  .reduce((s, i) => s + i.lineTotalKes, 0)
                              )}
                            </strong>
                          </p>
                        </div>
                      </div>

                      {showEtimsPayload && (
                        <pre className="p-3 rounded-xl bg-[#111114] text-[#f4e8dc] text-[10px] font-mono overflow-x-auto vb-no-print">
                          {JSON.stringify(
                            {
                              tin: 'P051880214Q',
                              bhfId: '00',
                              invcNo: docNumber,
                              custTin: cust?.kraPin ?? 'PENDING',
                              taxblAmtD: displayLines
                                .filter((i) => i.taxCategory === 'EXEMPT')
                                .reduce((s, i) => s + i.lineTotalKes, 0),
                              taxblAmtB: displayLines
                                .filter((i) => i.taxCategory === 'VAT_16')
                                .reduce((s, i) => s + i.lineTotalKes, 0),
                              totTaxAmt: docVat,
                              totAmt: docTotal,
                            },
                            null,
                            2
                          )}
                        </pre>
                      )}
                    </div>

                    {/* Totals */}
                    <div className="w-full sm:w-64 p-4 rounded-xl border border-[#e6d6d7] bg-white space-y-1.5">
                      <div className="flex justify-between">
                        <span className="text-[#5c4d4f]">Subtotal (Excl. VAT)</span>
                        <span className="tabular-nums font-medium">{formatKes(docSubtotal)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[#5c4d4f]">VAT (16% Processed)</span>
                        <span className="tabular-nums font-medium">{formatKes(docVat)}</span>
                      </div>
                      <div className="pt-2 border-t border-[#e6d6d7] flex justify-between items-baseline">
                        <span className="font-bold text-sm">Grand Total</span>
                        <span className="font-display text-xl font-bold text-[#b30d15] tabular-nums">
                          {formatKes(docTotal)}
                        </span>
                      </div>
                      {formalInvoice && (
                        <>
                          <div className="flex justify-between text-[#147a50] text-xs">
                            <span>Paid + Credited</span>
                            <span className="tabular-nums font-medium">
                              -{formatKes(formalInvoice.paidKes + formalInvoice.creditedKes)}
                            </span>
                          </div>
                          <div className="pt-1 border-t border-[#e6d6d7] flex justify-between text-xs font-bold">
                            <span>Balance Due</span>
                            <span className="tabular-nums">
                              {formatKes(formalInvoice.remainingBalanceKes)}
                            </span>
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                  {(() => {
                    const linkedCns = formalInvoice
                      ? creditNotes.filter((cn) => cn.invoiceId === formalInvoice.id)
                      : [];
                    if (linkedCns.length === 0) return null;
                    return (
                      <div className="p-3 rounded-xl border border-[#e6d6d7] bg-[#fdf7f7] text-xs space-y-1">
                        <p className="text-[10px] uppercase tracking-wider font-bold text-[#b30d15]">
                          Issued Credit Notes Against This Invoice
                        </p>
                        {linkedCns.map((cn) => (
                          <div key={cn.id} className="flex justify-between gap-2">
                            <span>
                              <strong className="font-mono">{cn.creditNoteNumber}</strong> — {cn.reason}
                            </span>
                            <span className="font-bold text-[#147a50] tabular-nums">
                              -{formatKes(cn.totalKes)}
                            </span>
                          </div>
                        ))}
                      </div>
                    );
                  })()}
                </>
              );
            })()}

            {/* 2. OFFICIAL RECEIPT */}
            {activeDocument.kind === 'receipt' && (() => {
              const pay = payments.find((p) => p.id === activeDocument.paymentId);
              if (!pay) return <p>Receipt not found.</p>;
              const cust = getCustomer(pay.customerId);
              return (
                <div className="space-y-4">
                  <div className="p-5 rounded-xl border border-[#b30d15] bg-white grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-[#b30d15] font-bold">
                        Received With Thanks From
                      </p>
                      <p className="text-base font-bold mt-1">{cust?.name}</p>
                      <p className="text-[#5c4d4f]">
                        {cust?.city} · KRA PIN: {cust?.kraPin}
                      </p>
                      <p className="text-[#5c4d4f]">Receipt Type: {pay.type.replace('_', ' ').toUpperCase()}</p>
                    </div>
                    <div className="sm:text-right">
                      <p className="text-[10px] uppercase tracking-wider text-[#b30d15] font-bold">
                        Receipt Number
                      </p>
                      <p className="font-mono text-base font-bold mt-1">{pay.receiptNumber}</p>
                      <p className="text-[#5c4d4f]">
                        Method: <strong>{pay.method.toUpperCase()}</strong> · Ref:{' '}
                        <strong>{pay.referenceCode}</strong>
                      </p>
                      <p className="text-[#5c4d4f]">Date: {formatNairobiTime(pay.recordedAt)} EAT</p>
                    </div>
                  </div>

                  <div className="p-5 rounded-xl border border-[#e6d6d7] bg-[#fdf7f7] flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-[#5c4d4f] font-bold">
                        Amount Paid
                      </p>
                      <p className="font-display text-3xl font-bold text-[#b30d15] tabular-nums">
                        {formatKes(pay.amountKes)}
                      </p>
                      {pay.itemsSummary && (
                        <p className="text-xs text-[#5c4d4f] mt-1">Items: {pay.itemsSummary}</p>
                      )}
                      {pay.note && <p className="text-xs text-[#5c4d4f] mt-0.5">Note: {pay.note}</p>}
                    </div>
                    <div className="sm:text-right">
                      <p className="text-[10px] uppercase tracking-wider text-[#5c4d4f] font-bold">
                        Remaining Account Balance
                      </p>
                      <p className="font-display text-xl font-bold tabular-nums">
                        {formatKes(cust?.currentBalance ?? 0)}
                      </p>
                      <p className="text-[11px] text-[#5c4d4f]">Issued by: {pay.recordedBy}</p>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* 3. PURCHASE ORDER */}
            {activeDocument.kind === 'purchase_order' && (() => {
              const po = purchaseOrders.find((p) => p.id === activeDocument.poId);
              if (!po) return <p>Purchase Order not found.</p>;
              const sup = getSupplier(po.supplierId);
              const branch = getBranch(po.destinationBranchId);
              const linkedReqIds =
                po.requisitionIds && po.requisitionIds.length > 0
                  ? po.requisitionIds
                  : po.requisitionId
                    ? [po.requisitionId]
                    : [];
              const linkedReqs = linkedReqIds
                .map((rid) => stockRequisitions.find((r) => r.id === rid))
                .filter((r): r is NonNullable<typeof r> => Boolean(r));
              const wf = resolveLpoStatus(po);
              const printableNow = isLpoPrintable(po);
              return (
                <div className="space-y-4">
                  {!printableNow && (
                    <div
                      className="p-3.5 rounded-xl border text-xs font-semibold"
                      style={{
                        backgroundColor: '#fdf2f3',
                        borderColor: '#b30d15',
                        color: '#8f0a11',
                      }}
                    >
                      PRINT &amp; SUPPLIER DISPATCH LOCKED — This LPO is currently{' '}
                      <strong>{LPO_PLAIN_LABELS[wf]}</strong>. Finance funds check, Manager
                      approval, Director approval, and Finance release (Step 7) must all complete
                      before this LPO can be printed or sent to the supplier.
                      {po.rejectionReason ? ` Reason: ${po.rejectionReason}` : ''}
                    </div>
                  )}

                  <div className="p-4 rounded-xl border border-[#e6d6d7] bg-white grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-[#b30d15] font-bold">
                        Supplier / Abattoir
                      </p>
                      <p className="text-sm font-bold mt-0.5">{sup?.name}</p>
                      <p className="text-[#5c4d4f]">
                        {sup?.region} · KRA PIN: {sup?.kraPin}
                      </p>
                      <p className="text-[#5c4d4f]">{sup?.phone}</p>
                      {linkedReqs.length > 0 && (
                        <p className="text-[11px] font-semibold mt-1 text-[#7a1d24]">
                          From Store Requisition{linkedReqs.length > 1 ? 's' : ''}:{' '}
                          {linkedReqs.map((r) => `${r.reqNumber} (${r.title})`).join(' · ')}
                        </p>
                      )}
                    </div>
                    <div className="sm:text-right">
                      <p className="text-[10px] uppercase tracking-wider text-[#b30d15] font-bold">
                        Local Purchase Order (LPO)
                      </p>
                      <p className="font-mono text-sm font-bold mt-0.5">{po.poNumber}</p>
                      <p className="text-[#5c4d4f]">Deliver To: {branch?.name}</p>
                      <p className="text-[#5c4d4f]">Expected: {po.expectedDate}</p>
                      <p className="font-bold text-[#b30d15] mt-1">
                        Workflow Stage: {LPO_PLAIN_LABELS[wf]}
                      </p>
                    </div>
                  </div>

                  <table className="w-full border-collapse border border-[#e6d6d7] bg-white">
                    <thead>
                      <tr className="bg-[#f9efef] text-[10px] uppercase tracking-wider">
                        <th className="py-2.5 px-3 text-left border-b border-[#e6d6d7]">Carcass / Primal Line</th>
                        <th className="py-2.5 px-3 text-left border-b border-[#e6d6d7]">Supplier</th>
                        <th className="py-2.5 px-3 text-right border-b border-[#e6d6d7]">Weight (kg)</th>
                        <th className="py-2.5 px-3 text-right border-b border-[#e6d6d7]">Pieces</th>
                        <th className="py-2.5 px-3 text-right border-b border-[#e6d6d7]">Rate / kg</th>
                        <th className="py-2.5 px-3 text-right border-b border-[#e6d6d7]">Total (KSh)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(() => {
                        const scopedItems = activeDocument.supplierScopeId
                          ? po.items.filter((it) => (it.supplierId ?? po.supplierId) === activeDocument.supplierScopeId)
                          : po.items;
                        const supGroups = new Map<string, typeof scopedItems>();
                        for (const it of scopedItems) {
                          const sid = it.supplierId ?? po.supplierId;
                          const list = supGroups.get(sid) ?? [];
                          list.push(it);
                          supGroups.set(sid, list);
                        }
                        const multiSup = !activeDocument.supplierScopeId && supGroups.size > 1;
                        return Array.from(supGroups.entries()).flatMap(([sid, groupItems]) => {
                          const gSupName = getSupplier(sid)?.name ?? sup?.name ?? sid;
                          const subTotalKes = groupItems.reduce((s, it) => s + Number(it.lineTotalKes), 0);
                          const rows = groupItems.map((item, idx) => (
                            <tr key={`${sid}-${item.productId}-${idx}`} className="border-b border-[#f1e4e5]">
                              <td className="py-2.5 px-3 font-semibold">{getProduct(item.productId)?.name}</td>
                              <td className="py-2.5 px-3 text-xs text-[#5c4d4f]">{gSupName}</td>
                              <td className="py-2.5 px-3 text-right tabular-nums">{formatKg(item.orderedKg)}</td>
                              <td className="py-2.5 px-3 text-right tabular-nums">
                                {(item.orderedPieces ?? 0) > 0 ? `${item.orderedPieces} pcs` : '—'}
                              </td>
                              <td className="py-2.5 px-3 text-right tabular-nums">
                                {formatKes(item.unitCostPerKg)}
                              </td>
                              <td className="py-2.5 px-3 text-right font-bold tabular-nums">
                                {formatKes(item.lineTotalKes)}
                              </td>
                            </tr>
                          ));
                          if (multiSup) {
                            rows.push(
                              <tr key={`${sid}-sub`} className="bg-[#f9efef]/80 border-b-2 border-[#b30d15]/30 font-bold text-xs">
                                <td colSpan={4} className="py-2 px-3 text-right uppercase text-[10px]">
                                  Subtotal — {gSupName} ({groupItems.length} item{groupItems.length === 1 ? '' : 's'}):
                                </td>
                                <td colSpan={2} className="py-2 px-3 text-right tabular-nums text-[#b30d15]">
                                  {formatKes(subTotalKes)}
                                </td>
                              </tr>
                            );
                          }
                          return rows;
                        });
                      })()}
                    </tbody>
                  </table>

                  <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-3 p-4 rounded-xl border border-[#e6d6d7] bg-white">
                    <div className="space-y-0.5">
                      <p className="text-[#5c4d4f]">
                        Raised By (Procurement): <strong>{po.createdBy}</strong>
                      </p>
                      {activeDocument.supplierScopeId && (
                        <p className="text-[#b30d15] font-bold text-xs">
                          Private Supplier Copy — {getSupplier(activeDocument.supplierScopeId)?.name} section only
                        </p>
                      )}
                      {po.sentToSupplierAt && (
                        <p className="text-[#147a50] font-semibold">
                          Dispatched to Supplier via {po.supplierDispatchChannel ?? 'Verified Channel'} ·{' '}
                          {formatNairobiTime(po.sentToSupplierAt)} ({po.sentToSupplierBy})
                        </p>
                      )}
                    </div>
                    <div className="sm:text-right">
                      <p className="text-[10px] uppercase tracking-wider text-[#5c4d4f]">
                        {activeDocument.supplierScopeId ? 'Supplier Section Value' : 'LPO Grand Total'}
                      </p>
                      <p className="font-display text-2xl font-bold text-[#b30d15] tabular-nums">
                        {formatKes(
                          activeDocument.supplierScopeId
                            ? po.items
                                .filter((it) => (it.supplierId ?? po.supplierId) === activeDocument.supplierScopeId)
                                .reduce((s, it) => s + Number(it.lineTotalKes), 0)
                            : po.totalKes
                        )}
                      </p>
                    </div>
                  </div>

                  {/* OPT-2: Official 3-Approval Stamp & Finance Release Block */}
                  <div className="p-4 rounded-xl border border-[#e6d6d7] bg-white space-y-2.5">
                    <p className="text-[10px] uppercase tracking-wider text-[#b30d15] font-bold">
                      Official Sequential Approval Stamps (Steps 4 → 7)
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-[11px]">
                      <div className="p-2.5 rounded-lg border border-[#e6d6d7] bg-[#fcf8f8]">
                        <p className="text-[9.5px] uppercase font-bold text-[#7a1d24]">
                          1. Finance Funds Check
                        </p>
                        <p className="font-bold mt-1 text-[#141214]">
                          {po.financeApprovedByName ?? 'Pending Finance'}
                        </p>
                        <p className="text-[10px] text-[#5c4d4f]">
                          {po.financeApprovedAt ? formatNairobiTime(po.financeApprovedAt) : 'Not signed yet'}
                        </p>
                        {po.financeAvailableCashKes !== undefined && po.financeAvailableCashKes !== null && (
                          <p className="text-[10px] text-[#147a50] font-semibold mt-0.5">
                            Cash Verified: {formatKes(po.financeAvailableCashKes)}
                          </p>
                        )}
                        {po.financeComment && (
                          <p className="text-[10px] text-[#5c4d4f] italic mt-0.5">&ldquo;{po.financeComment}&rdquo;</p>
                        )}
                      </div>

                      <div className="p-2.5 rounded-lg border border-[#e6d6d7] bg-[#fcf8f8]">
                        <p className="text-[9.5px] uppercase font-bold text-[#7a1d24]">
                          2. Manager Approval
                        </p>
                        <p className="font-bold mt-1 text-[#141214]">
                          {po.managerApprovedByName ?? 'Pending Manager'}
                        </p>
                        <p className="text-[10px] text-[#5c4d4f]">
                          {po.managerApprovedAt ? formatNairobiTime(po.managerApprovedAt) : 'Not signed yet'}
                        </p>
                        {po.managerComment && (
                          <p className="text-[10px] text-[#5c4d4f] italic mt-0.5">&ldquo;{po.managerComment}&rdquo;</p>
                        )}
                      </div>

                      <div className="p-2.5 rounded-lg border border-[#e6d6d7] bg-[#fcf8f8]">
                        <p className="text-[9.5px] uppercase font-bold text-[#7a1d24]">
                          3. Director Final Approval
                        </p>
                        <p className="font-bold mt-1 text-[#141214]">
                          {po.directorApprovedByName ?? po.approvedBy ?? 'Pending Director'}
                        </p>
                        <p className="text-[10px] text-[#5c4d4f]">
                          {po.directorApprovedAt ? formatNairobiTime(po.directorApprovedAt) : 'Not signed yet'}
                        </p>
                        {po.directorComment && (
                          <p className="text-[10px] text-[#5c4d4f] italic mt-0.5">&ldquo;{po.directorComment}&rdquo;</p>
                        )}
                      </div>

                      <div className="p-2.5 rounded-lg border border-[#e6d6d7] bg-[#fcf8f8]">
                        <p className="text-[9.5px] uppercase font-bold text-[#7a1d24]">
                          4. Finance Release (Step 7)
                        </p>
                        <p className="font-bold mt-1 text-[#141214]">
                          {po.releasedToProcurementByName ?? (printableNow ? 'Released' : 'Pending Release')}
                        </p>
                        <p className="text-[10px] text-[#5c4d4f]">
                          {po.releasedToProcurementAt
                            ? formatNairobiTime(po.releasedToProcurementAt)
                            : printableNow
                              ? 'Authorized for supplier dispatch'
                              : 'Waiting Director + Finance'}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* 4. DELIVERY NOTE */}
            {activeDocument.kind === 'delivery_note' && (() => {
              const dsp = deliveries.find((d) => d.id === activeDocument.dispatchId);
              if (!dsp) return <p>Dispatch not found.</p>;
              const ord = getOrder(dsp.orderId);
              const cust = getCustomer(dsp.customerId);
              return (
                <div className="space-y-4">
                  <div className="p-4 rounded-xl border border-[#e6d6d7] bg-white grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-[#b30d15] font-bold">
                        Deliver To
                      </p>
                      <p className="text-sm font-bold mt-0.5">{cust?.name}</p>
                      <p className="text-[#5c4d4f]">Route: {dsp.route}</p>
                      <p className="text-[#5c4d4f]">Order Ref: {ord?.orderNumber}</p>
                    </div>
                    <div className="sm:text-right">
                      <p className="text-[10px] uppercase tracking-wider text-[#b30d15] font-bold">
                        Dispatch Note #
                      </p>
                      <p className="font-mono text-sm font-bold mt-0.5">{dsp.dispatchNumber}</p>
                      <p className="text-[#5c4d4f]">
                        Vehicle: <strong>{dsp.vehicleReg}</strong>
                      </p>
                      <p className="text-[#5c4d4f]">
                        Driver: {dsp.driverName} ({dsp.driverPhone})
                      </p>
                    </div>
                  </div>

                  {ord && (
                    <table className="w-full border-collapse border border-[#e6d6d7] bg-white">
                      <thead>
                        <tr className="bg-[#f9efef] text-[10px] uppercase tracking-wider">
                          <th className="py-2.5 px-3 text-left border-b border-[#e6d6d7]">Product Description</th>
                          <th className="py-2.5 px-3 text-right border-b border-[#e6d6d7]">Units</th>
                          <th className="py-2.5 px-3 text-right border-b border-[#e6d6d7]">Net Weight</th>
                        </tr>
                      </thead>
                      <tbody>
                        {ord.items.map((item) => {
                          const prod = getProduct(item.productId);
                          return (
                            <tr key={item.productId} className="border-b border-[#f1e4e5]">
                              <td className="py-2.5 px-3 font-semibold">{prod?.name}</td>
                              <td className="py-2.5 px-3 text-right tabular-nums">
                                {item.quantityUnits} {prod?.unit}
                              </td>
                              <td className="py-2.5 px-3 text-right tabular-nums">
                                {formatKg(item.weightKg)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                    <div className="p-4 rounded-xl border border-[#e6d6d7] bg-white">
                      <p className="text-[10px] uppercase tracking-wider text-[#5c4d4f] font-bold">
                        Nakuru Dispatch Officer Sign-Off
                      </p>
                      <div className="h-8 border-b border-dashed border-[#8e7c7e] mt-3" />
                      <p className="text-[10px] text-[#5c4d4f] mt-1">
                        Dispatch Verified &amp; Seal Inspected
                      </p>
                    </div>
                    <div className="p-4 rounded-xl border border-[#e6d6d7] bg-white">
                      <p className="text-[10px] uppercase tracking-wider text-[#5c4d4f] font-bold">
                        Customer Receiver Sign &amp; Stamp
                      </p>
                      <p className="text-xs font-semibold mt-2">
                        {dsp.receiverName ?? '______________________________'}
                      </p>
                      <p className="text-[10px] text-[#5c4d4f] mt-1">
                        {dsp.deliveredAt
                          ? `Delivered ${formatNairobiTime(dsp.deliveredAt)} EAT`
                          : 'Pending Delivery Sign-Off'}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* 5. DAILY SUMMARY REPORT */}
            {activeDocument.kind === 'daily_summary' && (() => {
              const totalSales = orders
                .filter((o) => o.status !== 'cancelled')
                .reduce((s, o) => s + o.totalKes, 0);
              const totalCollections = payments.reduce((s, p) => s + p.amountKes, 0);
              const totalExpenses = expenses.reduce((s, e) => s + e.amountKes, 0);
              const totalStockKg = stockBatches.reduce((s, b) => s + b.remainingKg, 0);
              const totalStockVal = stockBatches.reduce(
                (s, b) => s + b.remainingKg * b.unitCostPerKg,
                0
              );
              const totalReceivables = customers.reduce((s, c) => s + c.currentBalance, 0);
              const totalPayables = suppliers.reduce((s, sp) => s + sp.payableBalanceKes, 0);

              return (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {[
                      { label: 'Order Book Value', val: formatKes(totalSales) },
                      { label: 'Cash/M-Pesa Collected', val: formatKes(totalCollections) },
                      { label: 'Store Stock On Hand', val: formatKg(totalStockKg, 0) },
                      { label: 'Stock Valuation', val: formatKes(totalStockVal) },
                    ].map((k) => (
                      <div key={k.label} className="p-3 rounded-xl border border-[#e6d6d7] bg-white">
                        <p className="text-[10px] uppercase tracking-wider text-[#5c4d4f]">{k.label}</p>
                        <p className="font-display text-lg font-bold text-[#b30d15] mt-1 tabular-nums">
                          {k.val}
                        </p>
                      </div>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="p-4 rounded-xl border border-[#e6d6d7] bg-white space-y-1.5">
                      <h4 className="font-bold text-[#b30d15] uppercase text-[11px]">
                        Financial Position Snapshot
                      </h4>
                      <div className="flex justify-between">
                        <span>Total Receivables</span>
                        <strong className="tabular-nums">{formatKes(totalReceivables)}</strong>
                      </div>
                      <div className="flex justify-between">
                        <span>Total Supplier Payables</span>
                        <strong className="tabular-nums">{formatKes(totalPayables)}</strong>
                      </div>
                      <div className="flex justify-between">
                        <span>Operating Expenses Logged</span>
                        <strong className="tabular-nums">{formatKes(totalExpenses)}</strong>
                      </div>
                    </div>

                    <div className="p-4 rounded-xl border border-[#e6d6d7] bg-white space-y-1.5">
                      <h4 className="font-bold text-[#b30d15] uppercase text-[11px]">
                        Plant &amp; Dispatch Summary
                      </h4>
                      <div className="flex justify-between">
                        <span>Production Runs</span>
                        <strong>{processingRuns.length} completed</strong>
                      </div>
                      <div className="flex justify-between">
                        <span>Active Dispatches</span>
                        <strong>{deliveries.length} routes</strong>
                      </div>
                      <div className="flex justify-between">
                        <span>Overdue Locked Clients (&gt;30d)</span>
                        <strong>{customers.filter((c) => c.overdueDays > 30).length}</strong>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* 7. STORE PHYSICAL STOCK SHEET */}
            {activeDocument.kind === 'stock_sheet' && (() => {
              const storeBatches = stockBatches.filter(
                (b) =>
                  b.locationStage !== 'PRODUCTION' &&
                  b.remainingKg > 0 &&
                  (!activeDocument.branchId || b.branchId === activeDocument.branchId)
              );
              const totalKg = storeBatches.reduce((s, b) => s + b.remainingKg, 0);
              const freeTotalKg = storeBatches.reduce(
                (s, b) => s + Math.max(0, b.remainingKg - b.reservedKg),
                0
              );
              return (
                <div className="space-y-4">
                  <div className="grid grid-cols-3 gap-3">
                    <div className="p-3 rounded-xl border border-[#e6d6d7] bg-white">
                      <p className="text-[10px] uppercase tracking-wider text-[#5c4d4f]">Active Batches</p>
                      <p className="font-display text-lg font-bold text-[#b30d15] mt-1">{storeBatches.length}</p>
                    </div>
                    <div className="p-3 rounded-xl border border-[#e6d6d7] bg-white">
                      <p className="text-[10px] uppercase tracking-wider text-[#5c4d4f]">Total Store Stock</p>
                      <p className="font-display text-lg font-bold text-[#141214] mt-1">{formatKg(totalKg)}</p>
                    </div>
                    <div className="p-3 rounded-xl border border-[#e6d6d7] bg-white">
                      <p className="text-[10px] uppercase tracking-wider text-[#5c4d4f]">Unreserved Free Stock</p>
                      <p className="font-display text-lg font-bold text-[#166534] mt-1">{formatKg(freeTotalKg)}</p>
                    </div>
                  </div>

                  <table className="w-full border-collapse border border-[#e6d6d7] bg-white">
                    <thead>
                      <tr className="bg-[#f9efef] text-[#141214] text-[10px] uppercase tracking-wider">
                        <th className="py-2 px-3 text-left border-b border-[#e6d6d7]">Batch Code</th>
                        <th className="py-2 px-3 text-left border-b border-[#e6d6d7]">Product</th>
                        <th className="py-2 px-3 text-left border-b border-[#e6d6d7]">Storage Bay</th>
                        <th className="py-2 px-3 text-right border-b border-[#e6d6d7]">Remaining</th>
                        <th className="py-2 px-3 text-right border-b border-[#e6d6d7]">Reserved</th>
                        <th className="py-2 px-3 text-right border-b border-[#e6d6d7]">Free</th>
                        <th className="py-2 px-3 text-left border-b border-[#e6d6d7]">Expiry / Physical Count</th>
                      </tr>
                    </thead>
                    <tbody>
                      {storeBatches.map((b) => {
                        const prod = getProduct(b.productId);
                        const room = getColdRoom(b.coldRoomId);
                        const br = getBranch(b.branchId);
                        return (
                          <tr key={b.id} className="border-b border-[#f0e4e5]">
                            <td className="py-2 px-3 font-mono font-bold">{b.batchCode}</td>
                            <td className="py-2 px-3">
                              {prod?.name ?? b.productId} ({prod?.sku ?? ''})
                            </td>
                            <td className="py-2 px-3">
                              {room?.name ?? ''} · {br?.code ?? ''}
                            </td>
                            <td className="py-2 px-3 text-right tabular-nums">{formatKg(b.remainingKg)}</td>
                            <td className="py-2 px-3 text-right tabular-nums">{formatKg(b.reservedKg)}</td>
                            <td className="py-2 px-3 text-right tabular-nums font-bold">
                              {formatKg(Math.max(0, b.remainingKg - b.reservedKg))}
                            </td>
                            <td className="py-2 px-3">{b.expiryDate} · [ _____ kg ]</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>

                  <div className="grid grid-cols-2 gap-4 pt-3 text-[11px] text-[#5c4d4f]">
                    <div className="border-t border-[#e6d6d7] pt-2">
                      Store Officer Name &amp; Signature: ______________________________
                    </div>
                    <div className="border-t border-[#e6d6d7] pt-2">
                      Auditor / Manager Verification: ______________________________
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* 8. STORE STOCK REQUISITION */}
            {activeDocument.kind === 'requisition' && (() => {
              const req = stockRequisitions.find((r) => r.id === activeDocument.requisitionId);
              if (!req) return <p>Stock Requisition not found.</p>;
              const br = branches.find((b) => b.id === req.targetBranchId);
              const meta = DOC_STATUS_META[req.status];
              return (
                <div className="space-y-4">
                  <div className="p-4 rounded-xl border border-[#e6d6d7] bg-white grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-[#b30d15] font-bold">
                        Store Requisition
                      </p>
                      <p className="font-display text-lg font-bold mt-0.5">{req.reqNumber}</p>
                      <p className="font-semibold">{req.title}</p>
                      <p className="text-[#5c4d4f]">Branch: {br?.name ?? req.targetBranchId}</p>
                    </div>
                    <div className="sm:text-right space-y-1">
                      <span className="inline-block px-3 py-1 rounded-full border border-[#b30d15] text-[#b30d15] font-bold uppercase text-[10px]">
                        Status: {meta.label}
                      </span>
                      <p className="text-[#5c4d4f]">Requested By: {req.requestedByName}</p>
                      <p className="text-[#5c4d4f]">
                        Created: {formatNairobiTime(req.createdAt)}
                      </p>
                      {req.reviewedByName && (
                        <p className="text-[#5c4d4f]">Reviewed By: {req.reviewedByName}</p>
                      )}
                    </div>
                  </div>

                  {req.status === 'rejected' && req.rejectionReason && (
                    <div className="p-3 rounded-xl border border-[#b30d15] bg-[#fdf2f3] text-[#8a0d14] text-xs">
                      <strong>Returned Rejection Reason:</strong> {req.rejectionReason}
                    </div>
                  )}

                  <table className="w-full border-collapse border border-[#e6d6d7] bg-white">
                    <thead>
                      <tr className="bg-[#f9efef] text-[#141214] text-[10px] uppercase tracking-wider">
                        <th className="py-2 px-3 text-left border-b border-[#e6d6d7]">#</th>
                        <th className="py-2 px-3 text-left border-b border-[#e6d6d7]">Product / Meat Cut</th>
                        <th className="py-2 px-3 text-right border-b border-[#e6d6d7]">Current Stock</th>
                        <th className="py-2 px-3 text-right border-b border-[#e6d6d7]">Requested (kg)</th>
                        <th className="py-2 px-3 text-right border-b border-[#e6d6d7]">Pieces</th>
                        <th className="py-2 px-3 text-left border-b border-[#e6d6d7]">Purpose / Note</th>
                      </tr>
                    </thead>
                    <tbody>
                      {req.items.map((item, idx) => {
                        const prod = products.find((p) => p.id === item.productId);
                        return (
                          <tr key={item.id} className="border-b border-[#f0e4e5]">
                            <td className="py-2 px-3">{idx + 1}</td>
                            <td className="py-2 px-3 font-semibold">{prod?.name ?? item.productId}</td>
                            <td className="py-2 px-3 text-right tabular-nums">{formatKg(item.currentStockKg)}</td>
                            <td className="py-2 px-3 text-right tabular-nums font-bold">{formatKg(item.requestedKg)}</td>
                            <td className="py-2 px-3 text-right tabular-nums font-bold">
                              {(item.requestedPieces ?? 0) > 0 ? `${item.requestedPieces} pcs` : '—'}
                            </td>
                            <td className="py-2 px-3">{item.purpose || req.notes || '—'}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>

                  <div className="grid grid-cols-2 gap-4 pt-3 text-[11px] text-[#5c4d4f]">
                    <div className="border-t border-[#e6d6d7] pt-2">
                      Store Sign-off ({req.requestedByName}): _______________________
                    </div>
                    <div className="border-t border-[#e6d6d7] pt-2">
                      Procurement Review ({req.reviewedByName ?? 'Pending'}): _______________________
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* 9. CLIENT ACCOUNT STATEMENT */}
            {activeDocument.kind === 'client_statement' && (() => {
              const cust = getCustomer(activeDocument.customerId);
              if (!cust) return <p>Customer not found.</p>;
              const st = statementData?.customerId === cust.id ? statementData : null;
              const lines = st?.statementLines ?? [];
              return (
                <div className="space-y-4">
                  <div className="p-4 rounded-xl border border-[#e6d6d7] bg-white grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-[#b30d15] font-bold">
                        Customer Account Statement
                      </p>
                      <p className="text-base font-bold mt-0.5">{cust.name}</p>
                      <p className="text-[#5c4d4f]">
                        Account Code: <strong>{cust.code}</strong> · {TIER_LABELS[cust.tier]}
                      </p>
                      <p className="text-[#5c4d4f]">
                        Tel: {cust.phone} · KRA PIN: {cust.kraPin}
                      </p>
                    </div>
                    <div className="sm:text-right space-y-0.5">
                      <p className="text-[10px] uppercase tracking-wider text-[#b30d15] font-bold">
                        Statement Summary
                      </p>
                      <p className="text-[#5c4d4f]">
                        Period:{' '}
                        <strong>
                          {activeDocument.fromDate || 'Opening'} → {activeDocument.toDate || 'Current'}
                        </strong>
                      </p>
                      <p className="text-[#5c4d4f]">Credit Limit: {formatKes(cust.creditLimit)}</p>
                      <p className="font-display text-lg font-bold text-[#b30d15]">
                        Closing Unpaid Balance: {formatKes(st?.closingBalanceKes ?? cust.currentBalance)}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                    <div className="p-3 rounded-xl border border-[#e6d6d7] bg-white">
                      <p className="text-[10px] uppercase tracking-wider text-[#5c4d4f]">Total Billed</p>
                      <p className="font-display text-base font-bold tabular-nums mt-0.5">
                        {formatKes(st?.totalDebitsKes ?? 0)}
                      </p>
                    </div>
                    <div className="p-3 rounded-xl border border-[#e6d6d7] bg-white">
                      <p className="text-[10px] uppercase tracking-wider text-[#5c4d4f]">Paid &amp; Credited</p>
                      <p className="font-display text-base font-bold text-[#147a50] tabular-nums mt-0.5">
                        {formatKes(st?.totalCreditsKes ?? 0)}
                      </p>
                    </div>
                    <div className="p-3 rounded-xl border border-[#e6d6d7] bg-white">
                      <p className="text-[10px] uppercase tracking-wider text-[#5c4d4f]">Due Soon (&lt;=7d)</p>
                      <p className="font-display text-base font-bold text-[#b56a00] tabular-nums mt-0.5">
                        {formatKes(st?.dueSoonKes ?? st?.aging.dueSoonKes ?? 0)}
                      </p>
                    </div>
                    <div className="p-3 rounded-xl border border-[#e6d6d7] bg-white">
                      <p className="text-[10px] uppercase tracking-wider text-[#5c4d4f]">Overdue</p>
                      <p className="font-display text-base font-bold text-[#b30d15] tabular-nums mt-0.5">
                        {formatKes(
                          st?.overdueKes ??
                          st?.aging.overdueKes ??
                          ((st?.aging.days1to30Kes ?? 0) +
                            (st?.aging.days31to60Kes ?? 0) +
                            (st?.aging.over60Kes ?? 0))
                        )}
                      </p>
                    </div>
                    <div className="p-3 rounded-xl border border-[#e6d6d7] bg-white">
                      <p className="text-[10px] uppercase tracking-wider text-[#5c4d4f]">Closing Balance</p>
                      <p className="font-display text-base font-bold text-[#b30d15] tabular-nums mt-0.5">
                        {formatKes(st?.closingBalanceKes ?? cust.currentBalance)}
                      </p>
                    </div>
                  </div>

                  {(st?.invoices?.length ?? 0) > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-[#b30d15]">
                        Invoices &amp; Due Dates Schedule
                      </p>
                      <table className="w-full border-collapse border border-[#e6d6d7] bg-white text-xs">
                        <thead>
                          <tr className="bg-[#f9efef] text-[#141214] text-[10px] uppercase tracking-wider">
                            <th className="py-1.5 px-2.5 text-left border-b border-[#e6d6d7]">Invoice #</th>
                            <th className="py-1.5 px-2.5 text-left border-b border-[#e6d6d7]">Issue Date</th>
                            <th className="py-1.5 px-2.5 text-left border-b border-[#e6d6d7]">Due Date</th>
                            <th className="py-1.5 px-2.5 text-right border-b border-[#e6d6d7]">Total</th>
                            <th className="py-1.5 px-2.5 text-right border-b border-[#e6d6d7]">Open Bal</th>
                            <th className="py-1.5 px-2.5 text-center border-b border-[#e6d6d7]">Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {st!.invoices!.map((inv) => (
                            <tr key={inv.id} className="border-b border-[#f0e4e5]">
                              <td className="py-1.5 px-2.5 font-mono font-bold">
                                {inv.invoiceNumber}{inv.isSupplementary ? ' (Supp.)' : ''}
                              </td>
                              <td className="py-1.5 px-2.5 font-mono">{String(inv.issueDate).slice(0, 10)}</td>
                              <td className="py-1.5 px-2.5 font-mono font-semibold">{String(inv.dueDate).slice(0, 10)}</td>
                              <td className="py-1.5 px-2.5 text-right tabular-nums">{formatKes(inv.totalKes)}</td>
                              <td className="py-1.5 px-2.5 text-right tabular-nums font-bold">{formatKes(inv.remainingBalanceKes)}</td>
                              <td className="py-1.5 px-2.5 text-center font-semibold">
                                {inv.isOverdue ? `OVERDUE (${inv.daysOverdue}d)` : inv.isDueSoon ? 'DUE SOON' : inv.status}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  <table className="w-full border-collapse border border-[#e6d6d7] bg-white">
                    <thead>
                      <tr className="bg-[#f9efef] text-[#141214] text-[10px] uppercase tracking-wider">
                        <th className="py-2 px-3 text-left border-b border-[#e6d6d7]">Date</th>
                        <th className="py-2 px-3 text-left border-b border-[#e6d6d7]">Ref</th>
                        <th className="py-2 px-3 text-left border-b border-[#e6d6d7]">Particulars</th>
                        <th className="py-2 px-3 text-right border-b border-[#e6d6d7]">Debit (Billed)</th>
                        <th className="py-2 px-3 text-right border-b border-[#e6d6d7]">Credit (Paid)</th>
                        <th className="py-2 px-3 text-right border-b border-[#e6d6d7]">Running Bal</th>
                      </tr>
                    </thead>
                    <tbody>
                      {lines.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-4 text-center text-[#5c4d4f]">
                            No ledger movements recorded in this date range.
                          </td>
                        </tr>
                      ) : (
                        lines.map((line) => (
                          <tr key={line.id} className="border-b border-[#f0e4e5]">
                            <td className="py-2 px-3 font-mono text-[10px]">{line.date.slice(0, 10)}</td>
                            <td className="py-2 px-3 font-mono font-semibold">{line.reference}</td>
                            <td className="py-2 px-3">{line.description}</td>
                            <td className="py-2 px-3 text-right tabular-nums">
                              {line.debitKes > 0 ? formatKes(line.debitKes) : '—'}
                            </td>
                            <td className="py-2 px-3 text-right tabular-nums text-[#147a50]">
                              {line.creditKes > 0 ? formatKes(line.creditKes) : '—'}
                            </td>
                            <td className="py-2 px-3 text-right font-bold tabular-nums">
                              {formatKes(line.runningBalanceKes)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>

                  <div className="p-3.5 rounded-xl border border-dashed border-[#b30d15] bg-[#fdf7f7] text-[11px]">
                    <strong>Remittance Details:</strong> M-Pesa Paybill <strong>522533</strong> · Account Ref{' '}
                    <strong>{cust.code}</strong> · Enquiries: {VICTORIA_BRAND.phones}
                  </div>
                </div>
              );
            })()}

            {/* 10. COMPANY CASH FLOW STATEMENT */}
            {activeDocument.kind === 'cash_flow_statement' && (() => {
              const cf = cashFlowData;
              if (!cf) return <p>Loading cash flow statement...</p>;
              return (
                <div className="space-y-4">
                  <div className="p-4 rounded-xl border border-[#e6d6d7] bg-white grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-[#b30d15] font-bold">
                        Company Cash Flow Statement
                      </p>
                      <p className="text-sm font-bold mt-0.5">
                        {VICTORIA_BRAND.legalName} — All Branches &amp; Plant
                      </p>
                      <p className="text-[#5c4d4f]">
                        Period: {cf.fromDate || 'Opening'} → {cf.toDate || 'Current'}
                      </p>
                    </div>
                    <div className="sm:text-right">
                      <p className="text-[10px] uppercase tracking-wider text-[#b30d15] font-bold">
                        Total Cash Position
                      </p>
                      <p className="font-display text-2xl font-bold text-[#b30d15] tabular-nums">
                        {formatKes(cf.totalCashKes)}
                      </p>
                      <p className="text-[11px] text-[#5c4d4f]">
                        Net Period Flow: {formatKes(cf.netCashFlowKes)}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="p-3.5 rounded-xl border border-[#e6d6d7] bg-white">
                      <p className="text-[10px] uppercase tracking-wider text-[#5c4d4f]">Total Cash Inflows</p>
                      <p className="font-display text-lg font-bold text-[#147a50] tabular-nums mt-1">
                        +{formatKes(cf.totalInflowsKes)}
                      </p>
                    </div>
                    <div className="p-3.5 rounded-xl border border-[#e6d6d7] bg-white">
                      <p className="text-[10px] uppercase tracking-wider text-[#5c4d4f]">Total Cash Outflows</p>
                      <p className="font-display text-lg font-bold text-[#b30d15] tabular-nums mt-1">
                        −{formatKes(cf.totalOutflowsKes)}
                      </p>
                    </div>
                    <div className="p-3.5 rounded-xl border border-[#e6d6d7] bg-white">
                      <p className="text-[10px] uppercase tracking-wider text-[#5c4d4f]">Net Cash Flow</p>
                      <p className="font-display text-lg font-bold tabular-nums mt-1">
                        {formatKes(cf.netCashFlowKes)}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="p-4 rounded-xl border border-[#e6d6d7] bg-white space-y-1.5">
                      <h4 className="font-bold text-[#147a50] uppercase text-[11px]">Cash Inflows Breakdown</h4>
                      <div className="flex justify-between">
                        <span>Client Account Settlements</span>
                        <strong>{formatKes(cf.breakdown.customerReceiptsKes)}</strong>
                      </div>
                      <div className="flex justify-between">
                        <span>POS Quick Counter Sales</span>
                        <strong>{formatKes(cf.breakdown.posQuickSalesKes)}</strong>
                      </div>
                      <div className="flex justify-between">
                        <span>Butchery Daily Counter Collections</span>
                        <strong>{formatKes(cf.breakdown.dailySalesCollectionsKes)}</strong>
                      </div>
                      <div className="flex justify-between">
                        <span>Other Approved Inflows</span>
                        <strong>{formatKes(cf.breakdown.otherCashInflowsKes)}</strong>
                      </div>
                    </div>

                    <div className="p-4 rounded-xl border border-[#e6d6d7] bg-white space-y-1.5">
                      <h4 className="font-bold text-[#b30d15] uppercase text-[11px]">Cash Outflows Breakdown</h4>
                      <div className="flex justify-between">
                        <span>Paid Supplier Invoices</span>
                        <strong>{formatKes(cf.breakdown.supplierInvoicesPaidKes)}</strong>
                      </div>
                      <div className="flex justify-between">
                        <span>Operating Plant &amp; Shop Expenses</span>
                        <strong>{formatKes(cf.breakdown.operatingExpensesKes)}</strong>
                      </div>
                      <div className="flex justify-between">
                        <span>Approved Cash Register Outflows</span>
                        <strong>{formatKes(cf.breakdown.otherCashOutflowsKes)}</strong>
                      </div>
                      <div className="border-t border-[#e6d6d7] pt-1.5 flex justify-between font-bold">
                        <span>Cash Accounts ({cf.accounts.length})</span>
                        <span>{formatKes(cf.totalCashKes)}</span>
                      </div>
                    </div>
                  </div>

                  <table className="w-full border-collapse border border-[#e6d6d7] bg-white">
                    <thead>
                      <tr className="bg-[#f9efef] text-[#141214] text-[10px] uppercase tracking-wider">
                        <th className="py-2 px-3 text-left border-b border-[#e6d6d7]">Date</th>
                        <th className="py-2 px-3 text-left border-b border-[#e6d6d7]">Ref</th>
                        <th className="py-2 px-3 text-left border-b border-[#e6d6d7]">Category &amp; Details</th>
                        <th className="py-2 px-3 text-right border-b border-[#e6d6d7]">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {cf.entries.slice(0, 25).map((entry) => (
                        <tr key={entry.id} className="border-b border-[#f0e4e5]">
                          <td className="py-2 px-3 font-mono text-[10px]">{entry.date.slice(0, 10)}</td>
                          <td className="py-2 px-3 font-mono font-semibold">{entry.reference}</td>
                          <td className="py-2 px-3">
                            <strong>{entry.category}</strong> · {entry.description}
                          </td>
                          <td
                            className={`py-2 px-3 text-right font-bold tabular-nums ${entry.direction === 'IN' ? 'text-[#147a50]' : 'text-[#b30d15]'
                              }`}
                          >
                            {entry.direction === 'IN' ? '+' : '−'}
                            {formatKes(entry.amountKes)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              );
            })()}

            {/* 11. OFFICIAL CLIENT PAYMENT REMINDER */}
            {activeDocument.kind === 'payment_reminder' && (() => {
              const cust = getCustomer(activeDocument.customerId);
              if (!cust) return <p>Customer not found.</p>;
              const openDebts = clientDebts.filter(
                (d) => d.customerId === cust.id && d.status !== 'completed'
              );
              return (
                <div className="space-y-4">
                  <div className="p-4 rounded-xl border border-[#b30d15] bg-[#fdf7f7] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-[#b30d15] font-bold">
                        Official Payment Reminder Notice
                      </p>
                      <p className="text-base font-bold mt-0.5">{cust.name}</p>
                      <p className="text-[#5c4d4f]">
                        Account {cust.code} · {cust.city} · Tel: {cust.phone}
                      </p>
                    </div>
                    <div className="sm:text-right">
                      <p className="text-[10px] uppercase tracking-wider text-[#5c4d4f]">Amount Due</p>
                      <p className="font-display text-2xl font-bold text-[#b30d15] tabular-nums">
                        {formatKes(cust.currentBalance)}
                      </p>
                      <p className="text-xs font-semibold text-[#8f0a11]">
                        {cust.overdueDays > 0 ? `${cust.overdueDays} Days Overdue` : 'Settlement Requested'}
                      </p>
                    </div>
                  </div>

                  <p className="text-xs leading-relaxed">
                    Dear <strong>{cust.name}</strong>, our Finance &amp; Accounts desk kindly reminds you of your
                    outstanding balance of <strong>{formatKes(cust.currentBalance)}</strong> with{' '}
                    <strong>{VICTORIA_BRAND.legalName}</strong>.
                    {cust.overdueDays > 30
                      ? ' Please note that credit releases pause automatically beyond 30 days overdue until cleared.'
                      : ' Prompt settlement keeps your wholesale credit limit active.'}
                  </p>

                  {openDebts.length > 0 && (
                    <table className="w-full border-collapse border border-[#e6d6d7] bg-white">
                      <thead>
                        <tr className="bg-[#f9efef] text-[10px] uppercase tracking-wider">
                          <th className="py-2 px-3 text-left border-b border-[#e6d6d7]">Debt Ref</th>
                          <th className="py-2 px-3 text-left border-b border-[#e6d6d7]">Description</th>
                          <th className="py-2 px-3 text-left border-b border-[#e6d6d7]">Due Date</th>
                          <th className="py-2 px-3 text-right border-b border-[#e6d6d7]">Unpaid Balance</th>
                        </tr>
                      </thead>
                      <tbody>
                        {openDebts.map((d) => (
                          <tr key={d.id} className="border-b border-[#f0e4e5]">
                            <td className="py-2 px-3 font-mono font-bold">{d.debtCode} ({d.referenceCode})</td>
                            <td className="py-2 px-3">{d.description}</td>
                            <td className="py-2 px-3">{d.dueDate}</td>
                            <td className="py-2 px-3 text-right font-bold text-[#b30d15] tabular-nums">
                              {formatKes(Math.max(0, d.amountKes - d.paidKes))}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}

                  <div className="p-4 rounded-xl border border-[#e6d6d7] bg-white space-y-1 text-xs">
                    <h4 className="font-bold text-[#b30d15] uppercase text-[10px]">
                      How to Pay Immediately
                    </h4>
                    <p>1. M-Pesa Paybill: <strong>522533</strong> · Account: <strong>{cust.code}</strong></p>
                    <p>2. Bank EFT / RTGS: KCB Corporate — {VICTORIA_BRAND.legalName}</p>
                    <p>3. Share payment confirmation to: {VICTORIA_BRAND.phones} / {VICTORIA_BRAND.email}</p>
                  </div>
                </div>
              );
            })()}

            {/* 12. PETTY CASH VOUCHER (C1) */}
            {activeDocument.kind === 'petty_cash_voucher' && (() => {
              const v = cashTransactions.find((c) => c.id === activeDocument.voucherId);
              if (!v) return <p className="text-xs">Petty cash voucher record not found. Refresh and try again.</p>;
              const acc = cashAccounts.find((a) => a.id === v.cashAccountId);
              const br = v.branchId ? getBranch(v.branchId) : undefined;
              return (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-xl border border-[#e6d6d7] bg-white">
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-[#b30d15] font-bold">
                        {v.direction === 'OUT' ? 'Paid To (Payee)' : 'Received From (Payer)'}
                      </p>
                      <p className="text-base font-bold mt-0.5">{v.counterparty || v.submittedByName}</p>
                      <p className="text-[#5c4d4f] text-xs">Branch: {br?.name ?? 'Nakuru HQ'}</p>
                      <p className="text-[#5c4d4f] text-xs">Account: {acc?.name ?? 'Petty Cash Float'}</p>
                    </div>
                    <div className="sm:text-right">
                      <p className="text-[10px] uppercase tracking-wider text-[#b30d15] font-bold">
                        Voucher Reference
                      </p>
                      <p className="text-base font-bold font-mono mt-0.5">{v.txCode}</p>
                      <p className="text-xs text-[#5c4d4f]">Date: {formatNairobiTime(v.createdAt)}</p>
                      <p className="text-xs font-bold mt-1">
                        {v.direction === 'IN' ? 'PETTY CASH IN' : 'PETTY CASH OUT'} · {v.status.toUpperCase()}
                      </p>
                    </div>
                  </div>

                  <table className="w-full border-collapse border border-[#e6d6d7] bg-white">
                    <thead>
                      <tr className="bg-[#f9efef] text-[10px] uppercase tracking-wider">
                        <th className="py-2.5 px-3 text-left border-b border-[#e6d6d7]">Particulars / Reason</th>
                        <th className="py-2.5 px-3 text-left border-b border-[#e6d6d7]">Reference</th>
                        <th className="py-2.5 px-3 text-right border-b border-[#e6d6d7]">Amount (KSh)</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td className="py-3 px-3 font-semibold">{v.description}</td>
                        <td className="py-3 px-3 font-mono text-xs">{v.referenceCode || '—'}</td>
                        <td className="py-3 px-3 text-right text-base font-extrabold text-[#b30d15] tabular-nums">
                          {formatKes(v.amountKes)}
                        </td>
                      </tr>
                    </tbody>
                  </table>

                  <div className="grid grid-cols-3 gap-4 pt-6 text-[11px]">
                    <div className="border-t border-[#8b7b7d] pt-2">
                      <p className="font-bold">Prepared By</p>
                      <p className="text-[#5c4d4f]">{v.submittedByName}</p>
                    </div>
                    <div className="border-t border-[#8b7b7d] pt-2">
                      <p className="font-bold">Approved By (Finance)</p>
                      <p className="text-[#5c4d4f]">{v.reviewedByName ?? '________________________'}</p>
                    </div>
                    <div className="border-t border-[#8b7b7d] pt-2">
                      <p className="font-bold">Recipient Signature</p>
                      <p className="text-[#5c4d4f]">{v.counterparty || '________________________'}</p>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* 13. DAILY / MONTHLY PETTY CASH SHEET (C1) */}
            {activeDocument.kind === 'petty_cash_sheet' && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3 rounded-xl border border-[#e6d6d7] bg-white">
                    <p className="text-[10px] uppercase text-[#5c4d4f] font-bold">Period</p>
                    <p className="text-sm font-extrabold mt-0.5">{activeDocument.periodKey}</p>
                  </div>
                  <div className="p-3 rounded-xl border border-[#e6d6d7] bg-white">
                    <p className="text-[10px] uppercase text-[#5c4d4f] font-bold">Opening Float</p>
                    <p className="text-sm font-extrabold mt-0.5">{formatKes(pettySheetData?.openingBalanceKes ?? 0)}</p>
                  </div>
                  <div className="p-3 rounded-xl border border-[#e6d6d7] bg-white">
                    <p className="text-[10px] uppercase text-emerald-700 font-bold">Total In / Out</p>
                    <p className="text-xs font-extrabold text-emerald-700">+{formatKes(pettySheetData?.totalInKes ?? 0)}</p>
                    <p className="text-xs font-extrabold text-[#b30d15]">-{formatKes(pettySheetData?.totalOutKes ?? 0)}</p>
                  </div>
                  <div className="p-3 rounded-xl border border-[#e6d6d7] bg-[#fff5f5]">
                    <p className="text-[10px] uppercase text-[#b30d15] font-bold">Closing Float</p>
                    <p className="text-sm font-extrabold text-[#b30d15] mt-0.5">
                      {formatKes(pettySheetData?.closingBalanceKes ?? 0)}
                    </p>
                  </div>
                </div>

                <table className="w-full border-collapse border border-[#e6d6d7] bg-white text-xs">
                  <thead>
                    <tr className="bg-[#f9efef] text-[10px] uppercase tracking-wider">
                      <th className="py-2 px-2.5 text-left border-b border-[#e6d6d7]">Date</th>
                      <th className="py-2 px-2.5 text-left border-b border-[#e6d6d7]">Voucher #</th>
                      <th className="py-2 px-2.5 text-left border-b border-[#e6d6d7]">Who</th>
                      <th className="py-2 px-2.5 text-left border-b border-[#e6d6d7]">Reason</th>
                      <th className="py-2 px-2.5 text-right border-b border-[#e6d6d7]">In</th>
                      <th className="py-2 px-2.5 text-right border-b border-[#e6d6d7]">Out</th>
                      <th className="py-2 px-2.5 text-right border-b border-[#e6d6d7]">Balance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...(pettySheetData?.vouchers ?? [])].reverse().map((row) => (
                      <tr key={row.id} className="border-b border-[#f0e4e5]">
                        <td className="py-2 px-2.5">{row.transactionDate}</td>
                        <td className="py-2 px-2.5 font-mono font-bold">{row.txCode}</td>
                        <td className="py-2 px-2.5">{row.counterparty}</td>
                        <td className="py-2 px-2.5">{row.description}</td>
                        <td className="py-2 px-2.5 text-right text-emerald-700 font-bold">
                          {row.direction === 'IN' ? formatKes(row.amountKes) : '—'}
                        </td>
                        <td className="py-2 px-2.5 text-right text-[#b30d15] font-bold">
                          {row.direction === 'OUT' ? formatKes(row.amountKes) : '—'}
                        </td>
                        <td className="py-2 px-2.5 text-right font-bold">{formatKes(row.runningBalanceKes)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                <div className="grid grid-cols-2 gap-6 pt-6 text-[11px]">
                  <div className="border-t border-[#8b7b7d] pt-2">
                    <p className="font-bold">Finance &amp; Accounts Sign-Off</p>
                    <p className="text-[#5c4d4f]">Signature &amp; Date</p>
                  </div>
                  <div className="border-t border-[#8b7b7d] pt-2">
                    <p className="font-bold">Director / Manager Review</p>
                    <p className="text-[#5c4d4f]">Signature &amp; Date</p>
                  </div>
                </div>
              </div>
            )}

            {/* 14. STORE DISPATCH NOTE & PRODUCTION RETURN NOTE (OPT-3) */}
            {(activeDocument.kind === 'store_dispatch_note' ||
              activeDocument.kind === 'production_return_note') && (() => {
                const mov = storeMovements.find((m) => m.id === activeDocument.movementId);
                if (!mov) return <p className="text-xs">Stock movement record not found.</p>;
                const prod = getProduct(mov.productId);
                const fromRoom = mov.fromColdRoomId ? getColdRoom(mov.fromColdRoomId) : undefined;
                const toRoom = mov.toColdRoomId ? getColdRoom(mov.toColdRoomId) : undefined;
                const targetBr = mov.targetBranchId ? getBranch(mov.targetBranchId) : undefined;
                const targetOrd = mov.targetOrderId ? getOrder(mov.targetOrderId) : undefined;
                const isReturn = activeDocument.kind === 'production_return_note';
                return (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-xl border border-[#e6d6d7] bg-white">
                      <div>
                        <p className="text-[10px] uppercase tracking-wider text-[#b30d15] font-bold">
                          {isReturn ? 'Returned From' : 'Dispatched From'}
                        </p>
                        <p className="text-sm font-bold mt-0.5">
                          {isReturn ? 'Production Floor' : fromRoom?.name ?? 'Nakuru Central Store'}
                        </p>
                        <p className="text-xs text-[#5c4d4f]">Sent By: {mov.createdByName}</p>
                        <p className="text-xs text-[#5c4d4f]">Sent On: {formatNairobiTime(mov.createdAt)}</p>
                      </div>
                      <div className="sm:text-right">
                        <p className="text-[10px] uppercase tracking-wider text-[#b30d15] font-bold">
                          {isReturn ? 'Return Ref & Destination' : 'Dispatch Ref & Destination'}
                        </p>
                        <p className="text-sm font-bold font-mono mt-0.5">{mov.movementCode}</p>
                        <p className="text-xs font-semibold">
                          {targetOrd
                            ? `Customer Order ${targetOrd.orderNumber}`
                            : targetBr
                              ? targetBr.name
                              : toRoom?.name ?? 'Store Inspection Desk'}
                        </p>
                        <p className="text-xs text-[#5c4d4f]">
                          Status: <strong>{mov.status.toUpperCase()}</strong>
                        </p>
                      </div>
                    </div>

                    <table className="w-full border-collapse border border-[#e6d6d7] bg-white text-xs">
                      <thead>
                        <tr className="bg-[#f9efef] text-[10px] uppercase tracking-wider">
                          <th className="py-2 px-3 text-left border-b border-[#e6d6d7]">Item</th>
                          <th className="py-2 px-3 text-right border-b border-[#e6d6d7]">Weight</th>
                          <th className="py-2 px-3 text-left border-b border-[#e6d6d7]">
                            {isReturn ? 'Return Reason & Inspection' : 'Notes'}
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <td className="py-3 px-3 font-bold">{prod?.name ?? mov.productId}</td>
                          <td className="py-3 px-3 text-right font-extrabold">{formatKg(mov.quantityKg)}</td>
                          <td className="py-3 px-3">
                            {mov.returnReason && (
                              <p className="font-bold text-[#b30d15]">
                                Reason: {mov.returnReason.replace(/_/g, ' ')}
                              </p>
                            )}
                            {mov.inspectionOutcome && (
                              <p className="text-xs font-semibold">
                                Store Inspection: Usable {formatKg(mov.usableKg ?? 0)} · Loss/Write-Off{' '}
                                {formatKg(mov.lossKg ?? 0)}
                              </p>
                            )}
                            <p className="text-[#5c4d4f]">{mov.inspectionNotes || mov.notes || '—'}</p>
                          </td>
                        </tr>
                      </tbody>
                    </table>

                    <div className="grid grid-cols-2 gap-6 pt-6 text-[11px]">
                      <div className="border-t border-[#8b7b7d] pt-2">
                        <p className="font-bold">Dispatched / Sent By</p>
                        <p className="text-[#5c4d4f]">{mov.createdByName}</p>
                      </div>
                      <div className="border-t border-[#8b7b7d] pt-2">
                        <p className="font-bold">Confirmed Received By</p>
                        <p className="text-[#5c4d4f]">
                          {mov.receivedByName
                            ? `${mov.receivedByName} (${mov.receivedAt ? formatNairobiTime(mov.receivedAt) : ''})`
                            : 'Waiting for receiver confirmation'}
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })()}

            {/* 15. SUPPLIER ACCOUNT STATEMENT */}
            {activeDocument.kind === 'supplier_statement' && (() => {
              const st = supplierStatementData;
              if (!st) return <p>Loading supplier account statement...</p>;
              const sup = st.supplier;
              const isAdvanceCredit = st.summary.netPayableKes < 0;
              return (
                <div className="space-y-4">
                  <div className="p-4 rounded-xl border border-[#e6d6d7] bg-white grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-[#b30d15] font-bold">
                        Supplier Account
                      </p>
                      <p className="text-sm font-bold mt-0.5">{sup.name}</p>
                      <p className="text-[#5c4d4f]">
                        Code: {sup.code}
                        {sup.region ? ` · ${sup.region}` : ''}
                      </p>
                      {sup.phone && <p className="text-[#5c4d4f]">Tel: {sup.phone}</p>}
                      {sup.kraPin && <p className="text-[#5c4d4f]">KRA PIN: {sup.kraPin}</p>}
                    </div>
                    <div className="sm:text-right">
                      <p className="text-[10px] uppercase tracking-wider text-[#5c4d4f] font-bold">
                        {isAdvanceCredit ? 'Advance Credit With Supplier' : 'Net Payable Balance'}
                      </p>
                      <p className="font-display text-2xl font-bold text-[#b30d15]">
                        {formatKes(Math.abs(st.summary.netPayableKes))}
                      </p>
                      <p className="text-[11px] text-[#5c4d4f] mt-1">
                        Delivered: {formatKes(st.summary.totalDeliveredValueKes)} · Paid:{' '}
                        {formatKes(st.summary.totalPaidKes)}
                      </p>
                      {st.summary.pendingApprovalKes > 0 && (
                        <p className="text-[11px] text-[#9a5b00] font-semibold">
                          Pending Approval: {formatKes(st.summary.pendingApprovalKes)}
                        </p>
                      )}
                    </div>
                  </div>

                  <div>
                    <p className="text-[10px] uppercase tracking-wider font-bold text-[#b30d15] mb-1.5">
                      Purchase Orders Summary ({st.orders.length})
                    </p>
                    <table className="w-full border-collapse text-[11px]">
                      <thead>
                        <tr className="bg-[#f7f2f2] border-y border-[#e6d6d7] text-left">
                          <th className="p-2">LPO #</th>
                          <th className="p-2">Stage</th>
                          <th className="p-2 text-right">Ordered / Rec (kg)</th>
                          <th className="p-2 text-right">Delivered Value</th>
                          <th className="p-2 text-right">Paid</th>
                          <th className="p-2 text-right">Balance</th>
                        </tr>
                      </thead>
                      <tbody>
                        {st.orders.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="p-3 text-center text-[#5c4d4f]">
                              No purchase orders recorded for this supplier.
                            </td>
                          </tr>
                        ) : (
                          st.orders.map((ord) => (
                            <tr key={ord.id} className="border-b border-[#efe5e6]">
                              <td className="p-2 font-mono font-semibold">{ord.poNumber}</td>
                              <td className="p-2">
                                {ord.stageLabel}
                                {ord.shortClosedAt ? ' (Short-Closed)' : ''}
                              </td>
                              <td className="p-2 text-right tabular-nums">
                                {formatKg(ord.orderedKg)} / {formatKg(ord.receivedKg)}
                              </td>
                              <td className="p-2 text-right tabular-nums">
                                {formatKes(ord.deliveredValueKes)}
                              </td>
                              <td className="p-2 text-right tabular-nums text-[#147a50]">
                                {formatKes(ord.paidKes)}
                              </td>
                              <td className="p-2 text-right tabular-nums font-bold">
                                {formatKes(ord.balanceOwedKes)}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>

                  <div>
                    <p className="text-[10px] uppercase tracking-wider font-bold text-[#b30d15] mb-1.5">
                      Statement Ledger (GRN Deliveries &amp; Supplier Payments)
                    </p>
                    <table className="w-full border-collapse text-[11px]">
                      <thead>
                        <tr className="bg-[#f7f2f2] border-y border-[#e6d6d7] text-left">
                          <th className="p-2">Date</th>
                          <th className="p-2">Ref / Code</th>
                          <th className="p-2">LPO</th>
                          <th className="p-2">Details &amp; Method</th>
                          <th className="p-2 text-right">Delivered (+)</th>
                          <th className="p-2 text-right">Paid (-)</th>
                          <th className="p-2 text-right">Balance</th>
                        </tr>
                      </thead>
                      <tbody>
                        {st.transactions.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="p-3 text-center text-[#5c4d4f]">
                              No deliveries or payments recorded yet.
                            </td>
                          </tr>
                        ) : (
                          st.transactions.map((line) => (
                            <tr key={line.id} className="border-b border-[#efe5e6]">
                              <td className="p-2 whitespace-nowrap">{line.date.slice(0, 10)}</td>
                              <td className="p-2 font-mono font-semibold">
                                {line.code}
                                {line.reference && line.reference !== line.code ? ` · ${line.reference}` : ''}
                              </td>
                              <td className="p-2 font-mono">{line.poNumber}</td>
                              <td className="p-2">
                                {line.description} ({line.methodOrChannel})
                              </td>
                              <td className="p-2 text-right tabular-nums">
                                {line.debitKes > 0 ? formatKes(line.debitKes) : '—'}
                              </td>
                              <td className="p-2 text-right tabular-nums text-[#147a50] font-semibold">
                                {line.creditKes > 0 ? formatKes(line.creditKes) : '—'}
                              </td>
                              <td className="p-2 text-right tabular-nums font-bold">
                                {formatKes(line.runningBalanceKes)}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })()}

            {/* 17. NUMBERED GOODS RECEIVED NOTE (GRN) */}
            {activeDocument.kind === 'grn' && (() => {
              const g = grns.find((x) => x.id === activeDocument.grnId);
              if (!g) return <p className="text-xs">GRN record not found.</p>;
              const po = purchaseOrders.find((p) => p.id === g.poId);
              const poItem = po?.items.find((i) => i.id === g.poItemId) ?? po?.items[0];
              const prod = poItem ? getProduct(poItem.productId) : undefined;
              const sup = getSupplier(g.supplierId);
              const room = getColdRoom(g.coldRoomId);
              const orderedKg = g.orderedKgSnapshot ?? poItem?.orderedKg ?? g.totalWeightKg;
              const acceptedKg = g.acceptedKg ?? g.totalWeightKg;
              const rejectedKg = g.rejectedKg ?? 0;
              const grnRows =
                g.lines && g.lines.length > 0
                  ? g.lines.map((ln) => ({
                    key: ln.id,
                    name: ln.productName ?? getProduct(ln.productId)?.name ?? ln.productId,
                    orderedKg: ln.orderedKg,
                    receivedKg: ln.receivedKg,
                    acceptedKg: ln.acceptedKg,
                    rejectedKg: ln.rejectedKg,
                    acceptedPieces: ln.acceptedPieces ?? 0,
                    unitCostPerKg: ln.unitCostPerKg ?? 0,
                    valueKes: ln.lineValueKes,
                  }))
                  : [
                    {
                      key: g.id,
                      name: prod?.name ?? poItem?.productId ?? 'Meat Cut',
                      orderedKg,
                      receivedKg: g.totalWeightKg,
                      acceptedKg,
                      rejectedKg,
                      acceptedPieces: g.acceptedPieces ?? 0,
                      unitCostPerKg: poItem?.unitCostPerKg ?? 0,
                      valueKes: g.totalValueKes,
                    },
                  ];

              return (
                <div className="space-y-4 relative z-10">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-xl border border-[#e6d6d7] bg-white">
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-[#b30d15] font-bold">
                        Supplier &amp; Delivery Details
                      </p>
                      <p className="text-base font-bold mt-0.5">{sup?.name ?? g.supplierId}</p>
                      <p className="text-[#5c4d4f]">LPO Number: <strong className="font-mono">{po?.poNumber ?? g.poId}</strong></p>
                      <p className="text-[#5c4d4f]">Delivery Note No.: <strong className="font-mono">{g.deliveryNoteNumber || '—'}</strong></p>
                      <p className="text-[#5c4d4f]">Cold Room: <strong>{room?.name ?? g.coldRoomId}</strong> · Batch: <strong className="font-mono">{g.batchCode}</strong></p>
                    </div>
                    <div className="sm:text-right">
                      <p className="text-[10px] uppercase tracking-wider text-[#b30d15] font-bold">
                        GRN Reference
                      </p>
                      <p className="text-lg font-extrabold font-mono text-[#b30d15] mt-0.5">{g.grnNumber}</p>
                      <p className="text-[#5c4d4f]">Delivery Date: <strong>{g.receivedDate || g.receivedAt.slice(0, 10)}</strong></p>
                      <p className="text-[#5c4d4f]">Intake Logged: {formatNairobiTime(g.receivedAt)}</p>
                      <p className="text-[#5c4d4f]">Stage: <strong>{GRN_STATUS_PLAIN_LABELS[g.grnStatus ?? 'RECORDED']}</strong></p>
                    </div>
                  </div>

                  <table className="w-full border-collapse border border-[#e6d6d7] bg-white">
                    <thead>
                      <tr className="bg-[#f9efef] text-[10px] uppercase tracking-wider">
                        <th className="py-2 px-3 text-left border-b border-[#e6d6d7]">Item / Cut</th>
                        <th className="py-2 px-3 text-right border-b border-[#e6d6d7]">Ordered</th>
                        <th className="py-2 px-3 text-right border-b border-[#e6d6d7]">Received</th>
                        <th className="py-2 px-3 text-right border-b border-[#e6d6d7]">Accepted</th>
                        <th className="py-2 px-3 text-right border-b border-[#e6d6d7]">Pieces</th>
                        <th className="py-2 px-3 text-right border-b border-[#e6d6d7]">Price/kg</th>
                        <th className="py-2 px-3 text-right border-b border-[#e6d6d7]">Accepted Value</th>
                      </tr>
                    </thead>
                    <tbody>
                      {grnRows.map((row) => (
                        <tr key={row.key} className="border-b border-[#f1e4e5]">
                          <td className="py-2 px-3 font-semibold">
                            {row.name} · {g.qualityGrade}
                            {row.rejectedKg > 0 ? ` (Rej: ${formatKg(row.rejectedKg)})` : ''}
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums">{formatKg(row.orderedKg)}</td>
                          <td className="py-2 px-3 text-right tabular-nums">{formatKg(row.receivedKg)}</td>
                          <td className="py-2 px-3 text-right tabular-nums font-bold text-[#147a50]">{formatKg(row.acceptedKg)}</td>
                          <td className="py-2 px-3 text-right tabular-nums">{row.acceptedPieces > 0 ? `${row.acceptedPieces} pcs` : '—'}</td>
                          <td className="py-2 px-3 text-right tabular-nums">{formatKes(row.unitCostPerKg)}</td>
                          <td className="py-2 px-3 text-right tabular-nums font-extrabold">{formatKes(row.valueKes)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="bg-[#f9efef] font-extrabold border-t-2 border-[#b30d15]/40">
                        <td className="py-2 px-3 uppercase text-[10px]">Total Accepted ({grnRows.length} item{grnRows.length === 1 ? '' : 's'})</td>
                        <td className="py-2 px-3 text-right tabular-nums">{formatKg(orderedKg)}</td>
                        <td className="py-2 px-3 text-right tabular-nums">{formatKg(g.totalWeightKg)}</td>
                        <td className="py-2 px-3 text-right tabular-nums text-[#147a50]">{formatKg(acceptedKg)}</td>
                        <td className="py-2 px-3 text-right tabular-nums">{(g.acceptedPieces ?? 0) > 0 ? `${g.acceptedPieces} pcs` : '—'}</td>
                        <td className="py-2 px-3 text-right tabular-nums">—</td>
                        <td className="py-2 px-3 text-right tabular-nums text-[#b30d15]">{formatKes(g.totalValueKes)}</td>
                      </tr>
                    </tfoot>
                  </table>
                  {g.deliveryHistory && g.deliveryHistory.length > 1 && (
                    <div className="p-3 rounded-xl border border-[#e6d6d7] bg-white space-y-1 text-[11px]">
                      <p className="text-[10px] font-bold uppercase text-[#b30d15]">Partial Delivery Tranches Under {g.grnNumber}</p>
                      {g.deliveryHistory.map((tr, i) => (
                        <div key={i} className="flex justify-between gap-2 border-b border-[#f1e4e5] pb-1 last:border-b-0">
                          <span>#{String(tr.trancheNumber ?? i + 1)} · {String(tr.receivedDate ?? '')} · DN: {String(tr.deliveryNoteNumber ?? '')}</span>
                          <span className="font-bold tabular-nums">{formatKg(Number(tr.acceptedKg ?? 0))} · {formatKes(Number(tr.valueKes ?? 0))}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="p-3 rounded-xl border border-[#e6d6d7] bg-[#fcf8f8] space-y-1">
                    <p><strong>Condition on Arrival:</strong> {g.condition || 'Good'} {g.conditionNotes ? `— ${g.conditionNotes}` : ''}</p>
                    <p><strong>Expiry Date:</strong> {g.expiryDate} · <strong>Stock Posted Once Only:</strong> {formatKg(acceptedKg)} into {room?.name ?? 'Cold Room'}</p>
                    {g.linkedSupplierInvoiceRef && (
                      <p><strong>3-Way Matched Invoice Ref:</strong> <span className="font-mono">{g.linkedSupplierInvoiceRef}</span> ({g.linkedSupplierInvoiceDate || ''})</p>
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-4 pt-6 text-[11px]">
                    <div className="border-t border-[#8b7b7d] pt-2">
                      <p className="font-bold">Store Manager (Received)</p>
                      <p className="text-[#5c4d4f]">{g.receivedBy}</p>
                    </div>
                    <div className="border-t border-[#8b7b7d] pt-2">
                      <p className="font-bold">Sent to Procurement</p>
                      <p className="text-[#5c4d4f]">{g.sentToProcurementByName ?? 'Pending'}</p>
                    </div>
                    <div className="border-t border-[#8b7b7d] pt-2">
                      <p className="font-bold">Procurement 3-Way Check</p>
                      <p className="text-[#5c4d4f]">{g.procurementCheckedByName ?? 'Pending'}</p>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* 17B. SUPPLIER RETURN & ARRIVAL REJECTION NOTE (SPOILT / BAD GOODS) */}
            {activeDocument.kind === 'supplier_return_note' && (() => {
              const sr = supplierReturns.find((x) => x.id === activeDocument.returnId);
              if (!sr) return <p className="text-xs">Supplier return note not found.</p>;
              const po = purchaseOrders.find((p) => p.id === sr.poId);
              const sup = getSupplier(sr.supplierId);
              const reasonMap: Record<string, string> = {
                SPOILT_BAD: 'Spoilt / Bad Smell / Tainted',
                FAILED_VET_INSPECTION: 'Failed / Missing Veterinary Stamp',
                HIGH_TEMPERATURE: 'High Temperature / Unchilled Load',
                CONTAMINATED_DAMAGED: 'Contaminated / Damaged in Transit',
                EXPIRED_OFF_SPEC: 'Expired / Wrong Cut or Spec',
              };
              return (
                <div className="space-y-4 relative z-10">
                  <div className="p-3 rounded-xl border border-[#b30d15] bg-[#fcf2f2] text-[#b30d15] text-xs font-bold">
                    REJECTED ON ARRIVAL — RETURNED TO SUPPLIER · Zero stock added to cold room and zero supplier payable created.
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-xl border border-[#e6d6d7] bg-white">
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-[#b30d15] font-bold">
                        Returned To (Supplier)
                      </p>
                      <p className="text-base font-bold mt-0.5">{sup?.name ?? sr.supplierName ?? sr.supplierId}</p>
                      <p className="text-[#5c4d4f]">LPO Number: <strong className="font-mono">{po?.poNumber ?? sr.poNumber ?? sr.poId}</strong></p>
                      <p className="text-[#5c4d4f]">Delivery Note No.: <strong className="font-mono">{sr.deliveryNoteNumber || '—'}</strong></p>
                      <p className="text-[#5c4d4f]">Intake Temp Checked: <strong>{sr.tempAtInspectionC.toFixed(1)} °C</strong></p>
                    </div>
                    <div className="sm:text-right">
                      <p className="text-[10px] uppercase tracking-wider text-[#b30d15] font-bold">
                        Return Note Reference
                      </p>
                      <p className="text-lg font-extrabold font-mono text-[#b30d15] mt-0.5">{sr.returnNumber}</p>
                      <p className="text-[#5c4d4f]">Return Date: <strong>{sr.returnDate}</strong></p>
                      <p className="text-[#5c4d4f]">Logged: {formatNairobiTime(sr.returnedAt)}</p>
                      <p className="text-[#5c4d4f]">Inspection Issue: <strong>{reasonMap[sr.inspectionReason] ?? sr.inspectionReason}</strong></p>
                    </div>
                  </div>

                  <table className="w-full border-collapse border border-[#e6d6d7] bg-white">
                    <thead>
                      <tr className="bg-[#f9efef] text-[10px] uppercase tracking-wider">
                        <th className="py-2 px-3 text-left border-b border-[#e6d6d7]">Rejected Meat / Cut</th>
                        <th className="py-2 px-3 text-left border-b border-[#e6d6d7]">Inspection Condition Note</th>
                        <th className="py-2 px-3 text-right border-b border-[#e6d6d7]">Returned Weight</th>
                        <th className="py-2 px-3 text-right border-b border-[#e6d6d7]">Returned Pieces</th>
                        <th className="py-2 px-3 text-right border-b border-[#e6d6d7]">LPO Ref Value (Not Billed)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sr.lines.map((ln) => (
                        <tr key={ln.id} className="border-b border-[#f1e4e5]">
                          <td className="py-2 px-3 font-semibold">{ln.productName ?? getProduct(ln.productId)?.name ?? ln.productId}</td>
                          <td className="py-2 px-3 text-[#5c4d4f]">{ln.itemConditionNote || sr.conditionNotes}</td>
                          <td className="py-2 px-3 text-right tabular-nums font-bold text-[#b30d15]">{formatKg(ln.returnedKg)}</td>
                          <td className="py-2 px-3 text-right tabular-nums">{ln.returnedPieces > 0 ? `${ln.returnedPieces} pcs` : '—'}</td>
                          <td className="py-2 px-3 text-right tabular-nums text-[#5c4d4f]">{formatKes(ln.lineValueKes)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="bg-[#f9efef] font-extrabold border-t-2 border-[#b30d15]/40">
                        <td className="py-2 px-3 uppercase text-[10px]" colSpan={2}>Total Returned to Supplier</td>
                        <td className="py-2 px-3 text-right tabular-nums text-[#b30d15]">{formatKg(sr.totalReturnedKg)}</td>
                        <td className="py-2 px-3 text-right tabular-nums">{sr.totalReturnedPieces > 0 ? `${sr.totalReturnedPieces} pcs` : '—'}</td>
                        <td className="py-2 px-3 text-right tabular-nums">Payable Created: KSh 0</td>
                      </tr>
                    </tfoot>
                  </table>

                  <div className="p-3 rounded-xl border border-[#e6d6d7] bg-[#fcf8f8] text-xs space-y-1">
                    <p><strong>Detailed Inspection Finding:</strong> {sr.conditionNotes}</p>
                    <p><strong>Disposition:</strong> Turned away / loaded back onto supplier transport at receiving bay. Supplier to replace clean load or Procurement to cancel/re-source.</p>
                  </div>

                  <div className="grid grid-cols-3 gap-4 pt-6 text-[11px]">
                    <div className="border-t border-[#8b7b7d] pt-2">
                      <p className="font-bold">Store Manager (Rejected &amp; Returned)</p>
                      <p className="text-[#5c4d4f]">{sr.returnedByName}</p>
                    </div>
                    <div className="border-t border-[#8b7b7d] pt-2">
                      <p className="font-bold">Supplier Driver / Rep Signature</p>
                      <p className="text-[#5c4d4f]">____________________________</p>
                    </div>
                    <div className="border-t border-[#8b7b7d] pt-2">
                      <p className="font-bold">Procurement / Ops Noted</p>
                      <p className="text-[#5c4d4f]">____________________________</p>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* 18. ONE-PAGE A4 PAYMENT VOUCHER (Strict Printable Form with COPY Watermark) */}
            {activeDocument.kind === 'payment_voucher' && (() => {
              const v = paymentVouchers.find((x) => x.id === activeDocument.voucherId);
              if (!v) return <p className="text-xs">Payment Voucher not found.</p>;
              const sup = getSupplier(v.supplierId);
              const po = purchaseOrders.find((p) => p.id === v.poId);
              const grn = grns.find((g) => g.id === v.grnId);
              const words = formatKesAmountInWords(v.amountKes);

              return (
                <div className="space-y-3 relative z-10 text-[11px]">
                  {/* Header Metadata Grid */}
                  <div className="grid grid-cols-2 gap-3 p-3 rounded-xl border border-[#e6d6d7] bg-white">
                    <div className="space-y-0.5">
                      <p className="text-[10px] uppercase tracking-wider text-[#b30d15] font-bold">
                        Pay To (Supplier)
                      </p>
                      <p className="text-sm font-extrabold text-[#141214]">{sup?.name ?? v.supplierId}</p>
                      {sup?.code && <p className="text-[#5c4d4f]">Supplier Code: <strong className="font-mono">{sup.code}</strong></p>}
                      {sup?.phone && <p className="text-[#5c4d4f]">Phone: {sup.phone}</p>}
                      {sup?.kraPin && <p className="text-[#5c4d4f]">KRA PIN: {sup.kraPin}</p>}
                    </div>
                    <div className="text-right space-y-0.5">
                      <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border border-[#b30d15] text-[#b30d15] font-black text-[10px] uppercase">
                        {isCopyDocument ? 'COPY VOUCHER' : v.status === 'PAID' ? 'PAID VOUCHER' : 'ORIGINAL VOUCHER'}
                      </div>
                      <p className="text-base font-extrabold font-mono text-[#b30d15]">{v.voucherNumber}</p>
                      <p className="text-[#5c4d4f]">Voucher Date: <strong>{v.voucherDate}</strong></p>
                      <p className="text-[#5c4d4f]">Payment Method: <strong>{v.paymentMethod}</strong></p>
                      <p className="text-[#5c4d4f]">Status: <strong>{VOUCHER_STATUS_PLAIN_LABELS[v.status]}</strong></p>
                    </div>
                  </div>

                  {/* Cross-References: LPO / GRN / Invoice */}
                  <div className="grid grid-cols-3 gap-2 p-2.5 rounded-xl border border-[#e6d6d7] bg-[#fcf8f8]">
                    <div>
                      <p className="text-[9px] uppercase font-bold text-[#5c4d4f]">LPO Number</p>
                      <p className="font-mono font-bold">{po?.poNumber ?? v.poId}</p>
                    </div>
                    <div>
                      <p className="text-[9px] uppercase font-bold text-[#5c4d4f]">GRN Number &amp; Delivery Note</p>
                      <p className="font-mono font-bold">
                        {grn?.grnNumber ?? v.grnId}
                        {grn?.deliveryNoteNumber ? ` · DN ${grn.deliveryNoteNumber}` : ''}
                      </p>
                    </div>
                    <div>
                      <p className="text-[9px] uppercase font-bold text-[#5c4d4f]">Supplier Invoice No.</p>
                      <p className="font-mono font-bold">
                        {v.supplierInvoiceRef || grn?.linkedSupplierInvoiceRef || 'Matched on GRN'}
                      </p>
                    </div>
                  </div>

                  {/* Particulars + Amount in Figures & Words */}
                  <table className="w-full border-collapse border border-[#e6d6d7] bg-white">
                    <thead>
                      <tr className="bg-[#f9efef] text-[10px] uppercase tracking-wider">
                        <th className="py-2 px-3 text-left border-b border-[#e6d6d7]">Particulars (Accepted Goods Only)</th>
                        <th className="py-2 px-3 text-right border-b border-[#e6d6d7]">Accepted Qty</th>
                        <th className="py-2 px-3 text-right border-b border-[#e6d6d7]">Amount (KSh)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {grn?.lines && grn.lines.length > 0 ? (
                        <>
                          {grn.lines.map((ln) => (
                            <tr key={ln.id} className="border-b border-[#f0e4e5]">
                              <td className="py-1.5 px-3">
                                <span className="font-semibold">
                                  {ln.productName ?? getProduct(ln.productId)?.name ?? ln.productId}
                                </span>
                                <span className="text-[10px] text-[#5c4d4f] ml-1.5">
                                  @ {formatKes(ln.unitCostPerKg)}/kg
                                </span>
                              </td>
                              <td className="py-1.5 px-3 text-right tabular-nums">{formatKg(ln.acceptedKg)}</td>
                              <td className="py-1.5 px-3 text-right font-bold tabular-nums">{formatKes(ln.lineValueKes)}</td>
                            </tr>
                          ))}
                          <tr className="bg-[#f9efef] border-t border-[#e6d6d7]">
                            <td className="py-1.5 px-3 font-extrabold">
                              TOTAL VOUCHER ({grn.lines.length} items · {po?.poNumber ?? 'LPO'} / {grn.grnNumber})
                              {v.notes && <span className="block font-normal text-[#5c4d4f] text-[10px]">{v.notes}</span>}
                            </td>
                            <td className="py-1.5 px-3 text-right font-bold tabular-nums">
                              {formatKg(grn.acceptedKg ?? grn.totalWeightKg)}
                            </td>
                            <td className="py-1.5 px-3 text-right text-sm font-extrabold text-[#b30d15] tabular-nums">
                              {formatKes(v.amountKes)}
                            </td>
                          </tr>
                        </>
                      ) : (
                        <tr>
                          <td className="py-2 px-3">
                            <p className="font-bold">
                              Payment for accepted meat supplied under {po?.poNumber ?? 'LPO'} / {grn?.grnNumber ?? 'GRN'}
                            </p>
                            {v.notes && <p className="text-[#5c4d4f] text-[10px] mt-0.5">{v.notes}</p>}
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums">
                            {grn ? formatKg(grn.acceptedKg ?? grn.totalWeightKg) : '—'}
                          </td>
                          <td className="py-2 px-3 text-right text-sm font-extrabold text-[#b30d15] tabular-nums">
                            {formatKes(v.amountKes)}
                          </td>
                        </tr>
                      )}
                      <tr className="bg-[#fcf8f8] border-t border-[#e6d6d7]">
                        <td colSpan={3} className="py-2 px-3">
                          <span className="text-[10px] uppercase font-bold text-[#5c4d4f]">Amount in Words: </span>
                          <strong className="text-[#141214]">{words}</strong>
                        </td>
                      </tr>
                    </tbody>
                  </table>

                  {v.status === 'PAID' && (
                    <div className="p-2.5 rounded-xl border border-[#147a50] bg-[#eefaf3] text-[#147a50] flex flex-wrap justify-between gap-2">
                      <span>
                        <strong>PAID OUTSIDE SYSTEM:</strong> {formatKes(v.paidAmountKes ?? v.amountKes)} via{' '}
                        <strong>{v.paidMethod ?? v.paymentMethod}</strong> · Ref:{' '}
                        <strong className="font-mono">{v.paymentReference}</strong>
                      </span>
                      <span>By {v.paidByName} on {v.paidAt ? formatNairobiTime(v.paidAt) : ''}</span>
                    </div>
                  )}

                  {/* Authorization & Company Stamp Block */}
                  <div className="grid grid-cols-12 gap-3 pt-2">
                    <div className="col-span-8 grid grid-cols-2 gap-3">
                      <div className="p-2.5 rounded-lg border border-[#e6d6d7] space-y-3">
                        <div>
                          <p className="text-[10px] font-bold uppercase text-[#5c4d4f]">Prepared By (Finance)</p>
                          <p className="font-bold">{v.preparedByName}</p>
                          <p className="text-[10px] text-[#5c4d4f]">{formatNairobiTime(v.preparedAt)}</p>
                        </div>
                        <div className="border-t border-dashed border-[#8b7b7d] pt-1 text-[10px] text-[#5c4d4f]">
                          Signature: ______________________
                        </div>
                      </div>
                      <div className="p-2.5 rounded-lg border border-[#e6d6d7] space-y-3">
                        <div>
                          <p className="text-[10px] font-bold uppercase text-[#5c4d4f]">Approved By (Director / Admin)</p>
                          <p className="font-bold">{v.approvedByName ?? 'Pending Approval'}</p>
                          <p className="text-[10px] text-[#5c4d4f]">
                            {v.approvedAt ? formatNairobiTime(v.approvedAt) : '—'}
                          </p>
                        </div>
                        <div className="border-t border-dashed border-[#8b7b7d] pt-1 text-[10px] text-[#5c4d4f]">
                          Signature: ______________________
                        </div>
                      </div>
                    </div>

                    <div className="col-span-4 rounded-lg border-2 border-dashed border-[#b30d15]/60 p-2.5 flex flex-col items-center justify-center text-center min-h-[92px]">
                      <p className="text-[10px] font-bold uppercase text-[#b30d15]">Official Company Stamp</p>
                      <p className="text-[9px] text-[#5c4d4f] mt-1">{VICTORIA_BRAND.legalName}</p>
                    </div>
                  </div>

                  {/* Received By Block */}
                  <div className="p-2.5 rounded-lg border border-[#e6d6d7] bg-white">
                    <p className="text-[10px] font-bold uppercase text-[#b30d15] mb-2">
                      Received By (Supplier / Collector Acknowledgement)
                    </p>
                    <div className="grid grid-cols-4 gap-3 text-[10px]">
                      <div className="border-t border-[#8b7b7d] pt-1 mt-4">Full Name</div>
                      <div className="border-t border-[#8b7b7d] pt-1 mt-4">ID / Phone No.</div>
                      <div className="border-t border-[#8b7b7d] pt-1 mt-4">Signature</div>
                      <div className="border-t border-[#8b7b7d] pt-1 mt-4">Date</div>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* 19. COMPANY SUPPLIES GRN (NUMBERED, SEPARATE FROM MEAT) */}
            {activeDocument.kind === 'supply_grn' && (() => {
              const g = activeDocument.grn;
              const po = activeDocument.po;
              return (
                <div className="space-y-4 relative z-10">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-xl border border-[#e6d6d7] bg-white">
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-[#b30d15] font-bold">
                        Supplier / Store Place
                      </p>
                      <p className="text-base font-bold mt-0.5">{g.vendor.name}</p>
                      <p className="text-[#5c4d4f]">
                        {g.vendor.branch} · {g.vendor.exactLocation}
                      </p>
                      {g.vendor.phone && <p className="text-[#5c4d4f]">Tel: {g.vendor.phone}</p>}
                      <p className="text-[#5c4d4f]">
                        LPO No.: <strong className="font-mono">{po?.poNumber ?? g.po?.poNumber ?? g.poId}</strong>
                      </p>
                      <p className="text-[#5c4d4f]">
                        Delivery Note: <strong className="font-mono">{g.deliveryNoteNumber || '—'}</strong>
                      </p>
                    </div>
                    <div className="sm:text-right">
                      <p className="text-[10px] uppercase tracking-wider text-[#b30d15] font-bold">
                        Supply GRN Number
                      </p>
                      <p className="text-lg font-extrabold font-mono text-[#b30d15] mt-0.5">{g.grnNumber}</p>
                      <p className="text-[#5c4d4f]">Delivery Date: <strong>{g.receivedDate}</strong></p>
                      <p className="text-[#5c4d4f]">Department: <strong>{g.po?.department ?? po?.department ?? '—'}</strong></p>
                      <p className="text-[#5c4d4f]">Stage: <strong>{g.grnStatus.replace(/_/g, ' ')}</strong></p>
                    </div>
                  </div>

                  <table className="w-full border-collapse border border-[#e6d6d7] bg-white">
                    <thead>
                      <tr className="bg-[#f9efef] text-[10px] uppercase tracking-wider">
                        <th className="py-2 px-3 text-left border-b border-[#e6d6d7]">Item</th>
                        <th className="py-2 px-3 text-right border-b border-[#e6d6d7]">Ordered</th>
                        <th className="py-2 px-3 text-right border-b border-[#e6d6d7]">Received</th>
                        <th className="py-2 px-3 text-right border-b border-[#e6d6d7]">Accepted</th>
                        <th className="py-2 px-3 text-right border-b border-[#e6d6d7]">Rejected</th>
                        <th className="py-2 px-3 text-right border-b border-[#e6d6d7]">Accepted Value</th>
                      </tr>
                    </thead>
                    <tbody>
                      {g.lines.map((ln) => (
                        <tr key={ln.id} className="border-b border-[#f0e4e5]">
                          <td className="py-2 px-3 font-semibold">
                            {ln.description} <span className="text-[#5c4d4f] font-normal">({ln.unit})</span>
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums">{Number(ln.orderedQty)}</td>
                          <td className="py-2 px-3 text-right tabular-nums">{Number(ln.receivedQty)}</td>
                          <td className="py-2 px-3 text-right tabular-nums font-bold text-[#147a50]">
                            {Number(ln.acceptedQty)}
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums text-[#b30d15]">
                            {Number(ln.rejectedQty)}
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums font-bold">
                            {formatKes(Number(ln.acceptedValueKes))}
                          </td>
                        </tr>
                      ))}
                      <tr className="bg-[#fcf8f8] font-extrabold">
                        <td colSpan={5} className="py-2.5 px-3 text-right">Total Accepted Goods Value</td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-[#b30d15]">
                          {formatKes(Number(g.acceptedValueKes))}
                        </td>
                      </tr>
                    </tbody>
                  </table>

                  <div className="p-3 rounded-xl border border-[#e6d6d7] bg-[#fcf8f8] space-y-1">
                    <p><strong>Condition on Arrival:</strong> {g.condition} {g.conditionNotes ? `— ${g.conditionNotes}` : ''}</p>
                    {g.supplierInvoiceRef && (
                      <p>
                        <strong>Verified Supplier Invoice:</strong>{' '}
                        <span className="font-mono">{g.supplierInvoiceRef}</span>{' '}
                        {g.supplierInvoiceDate ? `(${g.supplierInvoiceDate})` : ''}
                      </p>
                    )}
                    <p className="text-[#147a50] font-semibold">
                      Company Supplies Stock Updated Once Only Upon Receipt
                    </p>
                  </div>

                  <div className="grid grid-cols-3 gap-4 pt-5 text-[11px]">
                    <div className="border-t border-[#8b7b7d] pt-2">
                      <p className="font-bold">Store Manager (Received)</p>
                      <p className="text-[#5c4d4f]">{g.receivedByName}</p>
                    </div>
                    <div className="border-t border-[#8b7b7d] pt-2">
                      <p className="font-bold">Procurement 3-Way Check</p>
                      <p className="text-[#5c4d4f]">{g.procurementCheckedByName ?? 'Pending'}</p>
                    </div>
                    <div className="border-t border-[#8b7b7d] pt-2">
                      <p className="font-bold">Verified By (Stamp)</p>
                      <p className="text-[#5c4d4f]">Signature &amp; Date</p>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* 20. SUPPLY ISSUE RELEASE SLIP */}
            {activeDocument.kind === 'supply_issue' && (() => {
              const mv = activeDocument.movement;
              const it = activeDocument.item;
              const qtyReleased = Math.abs(mv.qtyDelta);
              return (
                <div className="space-y-4 relative z-10">
                  <div className="grid grid-cols-2 gap-4 p-4 rounded-xl border border-[#e6d6d7] bg-white">
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-[#b30d15] font-bold">Issued To</p>
                      <p className="text-base font-bold mt-0.5">{mv.recipientName || 'Staff Member'}</p>
                      <p className="text-[#5c4d4f]">Department: <strong>{mv.department || 'General'}</strong></p>
                      <p className="text-[#5c4d4f]">Released By: <strong>{mv.actorName}</strong></p>
                    </div>
                    <div className="text-right">
                      <span className="inline-block px-2.5 py-0.5 rounded-full bg-[#eefaf3] text-[#147a50] border border-[#147a50] font-black text-[10px] uppercase">
                        {mv.status || 'RELEASED'}
                      </span>
                      <p className="text-lg font-extrabold font-mono text-[#b30d15] mt-1">{mv.movementCode}</p>
                      <p className="text-[#5c4d4f]">Date: <strong>{mv.movementDate.slice(0, 10)}</strong></p>
                    </div>
                  </div>

                  <table className="w-full border-collapse border border-[#e6d6d7] bg-white">
                    <thead>
                      <tr className="bg-[#f9efef] text-[10px] uppercase tracking-wider">
                        <th className="py-2 px-3 text-left border-b border-[#e6d6d7]">Item Code &amp; Name</th>
                        <th className="py-2 px-3 text-right border-b border-[#e6d6d7]">Qty Before</th>
                        <th className="py-2 px-3 text-right border-b border-[#e6d6d7]">Released Qty</th>
                        <th className="py-2 px-3 text-right border-b border-[#e6d6d7]">Remaining Balance</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td className="py-2.5 px-3 font-semibold">
                          <span className="font-mono text-[#b30d15]">{it?.code ?? mv.item?.code}</span> ·{' '}
                          {it?.name ?? mv.item?.name} ({it?.unit ?? mv.item?.unit ?? 'pcs'})
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums">{mv.qtyBefore}</td>
                        <td className="py-2.5 px-3 text-right tabular-nums font-extrabold text-[#b30d15]">
                          {qtyReleased}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums font-bold">{mv.qtyAfter}</td>
                      </tr>
                    </tbody>
                  </table>

                  {mv.notes && (
                    <div className="p-3 rounded-xl border border-[#e6d6d7] bg-[#fcf8f8]">
                      <strong>Notes:</strong> {mv.notes}
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-6 pt-6 text-[11px]">
                    <div className="border-t border-[#8b7b7d] pt-2">
                      <p className="font-bold">Store Issuer Signature</p>
                      <p className="text-[#5c4d4f]">{mv.actorName}</p>
                    </div>
                    <div className="border-t border-[#8b7b7d] pt-2">
                      <p className="font-bold">Received By Signature</p>
                      <p className="text-[#5c4d4f]">{mv.recipientName || '____________________'}</p>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* 21. ONE-PAGE A4 SUPPLIES PAYMENT VOUCHER */}
            {activeDocument.kind === 'supply_voucher' && (() => {
              const v = activeDocument.voucher;
              const words = v.amountInWords || formatKesAmountInWords(Number(v.amountKes));
              const sourceSummary = v.grn
                ? `${v.grn.grnNumber}${v.grn.deliveryNoteNumber ? ` (DN ${v.grn.deliveryNoteNumber})` : ''}`
                : v.fuelLog
                  ? `${v.fuelLog.fuelCode} · ${v.fuelLog.vehicleOrMachine} (${Number(v.fuelLog.litres)} L)`
                  : v.repairJob
                    ? `${v.repairJob.repairCode} · ${v.repairJob.faultDescription}`
                    : 'Confirmed Service / Purchase';
              return (
                <div className="space-y-3 relative z-10 text-[11px]">
                  <div className="grid grid-cols-2 gap-3 p-3 rounded-xl border border-[#e6d6d7] bg-white">
                    <div className="space-y-0.5">
                      <p className="text-[10px] uppercase tracking-wider text-[#b30d15] font-bold">
                        Pay To (Supplier / Service Provider)
                      </p>
                      <p className="text-sm font-extrabold text-[#141214]">{v.vendor.name}</p>
                      <p className="text-[#5c4d4f]">
                        Code: <strong className="font-mono">{v.vendor.code}</strong> · {v.vendor.branch}
                      </p>
                      <p className="text-[#5c4d4f]">{v.vendor.exactLocation}</p>
                      {v.vendor.phone && <p className="text-[#5c4d4f]">Tel: {v.vendor.phone}</p>}
                    </div>
                    <div className="text-right space-y-0.5">
                      <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border border-[#b30d15] text-[#b30d15] font-black text-[10px] uppercase">
                        {isCopyDocument ? 'COPY VOUCHER' : v.status === 'PAID' ? 'PAID VOUCHER' : 'ORIGINAL VOUCHER'}
                      </div>
                      <p className="text-base font-extrabold font-mono text-[#b30d15]">{v.voucherNumber}</p>
                      <p className="text-[#5c4d4f]">Date: <strong>{v.voucherDate}</strong> · Dept: <strong>{v.department}</strong></p>
                      <p className="text-[#5c4d4f]">
                        Method: <strong>{v.paymentMethod}</strong>{' '}
                        {v.sourceAccountName ? `(${v.sourceAccountName})` : `(${v.paymentMode})`}
                      </p>
                      <p className="text-[#5c4d4f]">Status: <strong>{v.status.replace(/_/g, ' ')}</strong></p>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 p-2.5 rounded-xl border border-[#e6d6d7] bg-[#fcf8f8]">
                    <div>
                      <p className="text-[9px] uppercase font-bold text-[#5c4d4f]">Supply LPO Number</p>
                      <p className="font-mono font-bold">{v.po?.poNumber ?? v.poId}</p>
                    </div>
                    <div>
                      <p className="text-[9px] uppercase font-bold text-[#5c4d4f]">GRN / Fuel / Repair Ref</p>
                      <p className="font-mono font-bold truncate">{sourceSummary}</p>
                    </div>
                    <div>
                      <p className="text-[9px] uppercase font-bold text-[#5c4d4f]">Invoice / Receipt Ref</p>
                      <p className="font-mono font-bold">{v.supplierInvoiceRef || '—'}</p>
                    </div>
                  </div>

                  <table className="w-full border-collapse border border-[#e6d6d7] bg-white">
                    <thead>
                      <tr className="bg-[#f9efef] text-[10px] uppercase tracking-wider">
                        <th className="py-2 px-3 text-left border-b border-[#e6d6d7]">Particulars</th>
                        <th className="py-2 px-3 text-left border-b border-[#e6d6d7]">Type</th>
                        <th className="py-2 px-3 text-right border-b border-[#e6d6d7]">Amount (KSh)</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td className="py-2 px-3">
                          <p className="font-bold">
                            Payment for {sourceSummary} ({v.po?.poNumber ?? 'LPO'})
                          </p>
                          {v.notes && <p className="text-[#5c4d4f] text-[10px] mt-0.5">{v.notes}</p>}
                        </td>
                        <td className="py-2 px-3">{v.voucherType.replace(/_/g, ' ')}</td>
                        <td className="py-2 px-3 text-right text-sm font-extrabold text-[#b30d15] tabular-nums">
                          {formatKes(Number(v.amountKes))}
                        </td>
                      </tr>
                      <tr className="bg-[#fcf8f8] border-t border-[#e6d6d7]">
                        <td colSpan={3} className="py-2 px-3">
                          <span className="text-[10px] uppercase font-bold text-[#5c4d4f]">Amount in Words: </span>
                          <strong className="text-[#141214]">{words}</strong>
                        </td>
                      </tr>
                    </tbody>
                  </table>

                  {v.status === 'PAID' && (
                    <div className="p-2.5 rounded-xl border border-[#147a50] bg-[#eefaf3] text-[#147a50] flex flex-wrap justify-between gap-2">
                      <span>
                        <strong>PAID:</strong> {formatKes(Number(v.paidAmountKes ?? v.amountKes))} via{' '}
                        <strong>{v.paymentMethod}</strong> ·{' '}
                        <strong>{v.sourceAccountName ? `Account Deducted: ${v.sourceAccountName}` : 'Outside System'}</strong> ·{' '}
                        Receipt: <strong className="font-mono">{v.receiptNumber || '—'}</strong> · Ref:{' '}
                        <strong className="font-mono">{v.paymentReference || '—'}</strong>
                      </span>
                      <span>By {v.paidByName} on {v.paidAt ? formatNairobiTime(v.paidAt) : v.paymentDate}</span>
                    </div>
                  )}

                  <div className="grid grid-cols-12 gap-3 pt-2">
                    <div className="col-span-8 grid grid-cols-2 gap-3">
                      <div className="p-2.5 rounded-lg border border-[#e6d6d7] space-y-3">
                        <div>
                          <p className="text-[10px] font-bold uppercase text-[#5c4d4f]">Prepared By (Finance)</p>
                          <p className="font-bold">{v.preparedByName}</p>
                          <p className="text-[10px] text-[#5c4d4f]">{formatNairobiTime(v.preparedAt)}</p>
                        </div>
                        <div className="border-t border-dashed border-[#8b7b7d] pt-1 text-[10px] text-[#5c4d4f]">
                          Signature: ______________________
                        </div>
                      </div>
                      <div className="p-2.5 rounded-lg border border-[#e6d6d7] space-y-3">
                        <div>
                          <p className="text-[10px] font-bold uppercase text-[#5c4d4f]">Approved By (Director / Admin)</p>
                          <p className="font-bold">{v.approvedByName ?? 'Pending Approval'}</p>
                          <p className="text-[10px] text-[#5c4d4f]">
                            {v.approvedAt ? formatNairobiTime(v.approvedAt) : '—'}
                          </p>
                        </div>
                        <div className="border-t border-dashed border-[#8b7b7d] pt-1 text-[10px] text-[#5c4d4f]">
                          Signature: ______________________
                        </div>
                      </div>
                    </div>

                    <div className="col-span-4 rounded-lg border-2 border-dashed border-[#b30d15]/60 p-2.5 flex flex-col items-center justify-center text-center min-h-[92px]">
                      <p className="text-[10px] font-bold uppercase text-[#b30d15]">Official Company Stamp</p>
                      <p className="text-[9px] text-[#5c4d4f] mt-1">{VICTORIA_BRAND.legalName}</p>
                    </div>
                  </div>

                  <div className="p-2.5 rounded-lg border border-[#e6d6d7] bg-white">
                    <p className="text-[10px] font-bold uppercase text-[#b30d15] mb-2">
                      Received By (Vendor / Provider Acknowledgement)
                    </p>
                    <div className="grid grid-cols-4 gap-3 text-[10px]">
                      <div className="border-t border-[#8b7b7d] pt-1 mt-4">Full Name</div>
                      <div className="border-t border-[#8b7b7d] pt-1 mt-4">ID / Phone No.</div>
                      <div className="border-t border-[#8b7b7d] pt-1 mt-4">Signature</div>
                      <div className="border-t border-[#8b7b7d] pt-1 mt-4">Date</div>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* 22. SUPPLIES / FUEL / REPAIR INVOICE */}
            {activeDocument.kind === 'supply_invoice' && (() => {
              const { voucher: v, lpo, grn, fuelLog, repairJob } = activeDocument;
              const vendor = v?.vendor ?? lpo?.vendor ?? grn?.vendor ?? fuelLog?.vendor ?? repairJob?.vendor;
              const invRef =
                v?.supplierInvoiceRef ||
                grn?.supplierInvoiceRef ||
                fuelLog?.receiptNumber ||
                repairJob?.receiptNumber ||
                lpo?.poNumber ||
                'INV-SUPPLY';
              const invDate =
                v?.supplierInvoiceDate ||
                v?.voucherDate ||
                fuelLog?.fuelDate ||
                repairJob?.repairDate ||
                lpo?.expectedDate ||
                new Date().toISOString().slice(0, 10);
              const totalKes = Number(
                v?.amountKes ?? grn?.acceptedValueKes ?? fuelLog?.totalKes ?? repairJob?.costKes ?? lpo?.totalKes ?? 0
              );

              return (
                <div className="space-y-4 relative z-10">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-xl border border-[#e6d6d7] bg-white">
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-[#b30d15] font-bold">
                        Supplier / Station / Provider
                      </p>
                      <p className="text-base font-bold mt-0.5">{vendor?.name ?? 'Vendor'}</p>
                      {vendor && (
                        <p className="text-[#5c4d4f]">
                          {vendor.branch} · {vendor.exactLocation}
                        </p>
                      )}
                      {vendor?.phone && <p className="text-[#5c4d4f]">Tel: {vendor.phone}</p>}
                      {vendor?.suppliesWhat && <p className="text-[#5c4d4f]">Supplies: {vendor.suppliesWhat}</p>}
                    </div>
                    <div className="sm:text-right">
                      <p className="text-[10px] uppercase tracking-wider text-[#b30d15] font-bold">Invoice Ref</p>
                      <p className="text-lg font-extrabold font-mono text-[#b30d15] mt-0.5">{invRef}</p>
                      <p className="text-[#5c4d4f]">Invoice Date: <strong>{invDate}</strong></p>
                      {(lpo?.poNumber || v?.po?.poNumber) && (
                        <p className="text-[#5c4d4f]">
                          LPO: <strong className="font-mono">{lpo?.poNumber ?? v?.po?.poNumber}</strong>
                        </p>
                      )}
                      {v && (
                        <p className="text-[#5c4d4f]">
                          Voucher: <strong className="font-mono">{v.voucherNumber}</strong> ({v.status})
                        </p>
                      )}
                    </div>
                  </div>

                  <table className="w-full border-collapse border border-[#e6d6d7] bg-white">
                    <thead>
                      <tr className="bg-[#f9efef] text-[10px] uppercase tracking-wider">
                        <th className="py-2 px-3 text-left border-b border-[#e6d6d7]">Item / Service Description</th>
                        <th className="py-2 px-3 text-right border-b border-[#e6d6d7]">Qty</th>
                        <th className="py-2 px-3 text-right border-b border-[#e6d6d7]">Unit Price</th>
                        <th className="py-2 px-3 text-right border-b border-[#e6d6d7]">Line Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {grn?.lines?.length ? (
                        grn.lines.map((ln) => (
                          <tr key={ln.id} className="border-b border-[#f0e4e5]">
                            <td className="py-2 px-3 font-semibold">{ln.description} ({ln.unit})</td>
                            <td className="py-2 px-3 text-right tabular-nums">{Number(ln.acceptedQty)}</td>
                            <td className="py-2 px-3 text-right tabular-nums">{formatKes(Number(ln.unitCostKes))}</td>
                            <td className="py-2 px-3 text-right tabular-nums font-bold">{formatKes(Number(ln.acceptedValueKes))}</td>
                          </tr>
                        ))
                      ) : fuelLog ? (
                        <tr>
                          <td className="py-2.5 px-3">
                            <p className="font-bold">
                              Fuel Entry ({fuelLog.fuelCode}) — {fuelLog.vehicleOrMachine}
                            </p>
                            <p className="text-[#5c4d4f] text-[10px]">
                              Station: {fuelLog.stationName} ({fuelLog.location}) · Fuelled by {fuelLog.fuelledByName} · Receipt {fuelLog.receiptNumber}
                            </p>
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums">{Number(fuelLog.litres)} L</td>
                          <td className="py-2.5 px-3 text-right tabular-nums">{formatKes(Number(fuelLog.pricePerLitreKes))}</td>
                          <td className="py-2.5 px-3 text-right tabular-nums font-bold">{formatKes(Number(fuelLog.totalKes))}</td>
                        </tr>
                      ) : repairJob ? (
                        <tr>
                          <td className="py-2.5 px-3">
                            <p className="font-bold">
                              Equipment Repair ({repairJob.repairCode}) — {repairJob.equipment.equipmentCode} ({repairJob.equipment.name})
                            </p>
                            <p className="text-[#5c4d4f] text-[10px]">
                              Fault: {repairJob.faultDescription} · Service Location: {repairJob.location}
                            </p>
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums">1 job</td>
                          <td className="py-2.5 px-3 text-right tabular-nums">{formatKes(Number(repairJob.costKes))}</td>
                          <td className="py-2.5 px-3 text-right tabular-nums font-bold">{formatKes(Number(repairJob.costKes))}</td>
                        </tr>
                      ) : lpo?.items?.length ? (
                        lpo.items.map((ln) => (
                          <tr key={ln.id} className="border-b border-[#f0e4e5]">
                            <td className="py-2 px-3 font-semibold">{ln.description} ({ln.unit})</td>
                            <td className="py-2 px-3 text-right tabular-nums">{Number(ln.orderedQty)}</td>
                            <td className="py-2 px-3 text-right tabular-nums">{formatKes(Number(ln.unitCostKes))}</td>
                            <td className="py-2 px-3 text-right tabular-nums font-bold">{formatKes(Number(ln.lineTotalKes))}</td>
                          </tr>
                        ))
                      ) : (
                        <tr>
                          <td className="py-2.5 px-3 font-semibold">{v?.po?.poNumber ?? 'Company Supply / Service Invoice'}</td>
                          <td className="py-2.5 px-3 text-right">1</td>
                          <td className="py-2.5 px-3 text-right">{formatKes(totalKes)}</td>
                          <td className="py-2.5 px-3 text-right font-bold">{formatKes(totalKes)}</td>
                        </tr>
                      )}
                      <tr className="bg-[#f9efef] font-extrabold">
                        <td colSpan={3} className="py-2.5 px-3 text-right uppercase text-[10px]">Total Invoice Amount</td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-sm text-[#b30d15]">{formatKes(totalKes)}</td>
                      </tr>
                    </tbody>
                  </table>

                  <div className="p-3 rounded-xl border border-[#e6d6d7] bg-[#fcf8f8]">
                    <p><strong>Amount in Words:</strong> {formatKesAmountInWords(totalKes)}</p>
                    {v?.receiptNumber && (
                      <p className="text-[#147a50] font-semibold mt-1">
                        Settled · Official Receipt No.: <span className="font-mono">{v.receiptNumber}</span>
                        {v.sourceAccountName ? ` · Deducted from ${v.sourceAccountName}` : ''}
                      </p>
                    )}
                  </div>
                </div>
              );
            })()}

            {/* 23. OFFICIAL SUPPLIES / FUEL / REPAIR PAYMENT RECEIPT */}
            {activeDocument.kind === 'supply_receipt' && (() => {
              const v = activeDocument.voucher;
              const paidAmt = Number(v.paidAmountKes ?? v.amountKes);
              const detailText = v.fuelLog
                ? `Fuel (${v.fuelLog.fuelCode}): ${v.fuelLog.vehicleOrMachine} (${Number(v.fuelLog.litres)} L)`
                : v.repairJob
                  ? `Repair (${v.repairJob.repairCode}): ${v.repairJob.faultDescription}`
                  : v.grn
                    ? `Received Supplies (${v.grn.grnNumber} / DN ${v.grn.deliveryNoteNumber})`
                    : `Company Supply / Service (${v.po?.poNumber ?? v.poId})`;

              return (
                <div className="space-y-4 relative z-10">
                  <div className="grid grid-cols-2 gap-4 p-4 rounded-xl border-2 border-[#147a50] bg-[#eefaf3]/60">
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-[#147a50] font-bold">Paid To</p>
                      <p className="text-base font-extrabold mt-0.5 text-[#141214]">{v.vendor.name}</p>
                      <p className="text-[#5c4d4f]">{v.vendor.branch} · {v.vendor.exactLocation}</p>
                      {v.vendor.phone && <p className="text-[#5c4d4f]">Tel: {v.vendor.phone}</p>}
                    </div>
                    <div className="text-right">
                      <span className="inline-block px-3 py-0.5 rounded-full bg-[#147a50] text-white font-black text-[10px] uppercase">
                        {v.status === 'PAID' ? 'PAID & POSTED' : v.status}
                      </span>
                      <p className="text-lg font-extrabold font-mono text-[#b30d15] mt-1">
                        {v.receiptNumber || v.voucherNumber}
                      </p>
                      <p className="text-[#5c4d4f]">Payment Date: <strong>{v.paymentDate || v.voucherDate}</strong></p>
                      <p className="text-[#5c4d4f]">Voucher: <strong className="font-mono">{v.voucherNumber}</strong></p>
                    </div>
                  </div>

                  <div className="p-4 rounded-xl border border-[#e6d6d7] bg-white space-y-2">
                    <div className="flex justify-between items-center border-b border-[#f0e4e5] pb-2">
                      <span className="text-[#5c4d4f] font-bold uppercase text-[10px]">Description / Service</span>
                      <span className="font-bold text-right">{detailText}</span>
                    </div>
                    <div className="flex justify-between items-center border-b border-[#f0e4e5] pb-2">
                      <span className="text-[#5c4d4f] font-bold uppercase text-[10px]">Department</span>
                      <span className="font-semibold">{v.department}</span>
                    </div>
                    <div className="flex justify-between items-center border-b border-[#f0e4e5] pb-2">
                      <span className="text-[#5c4d4f] font-bold uppercase text-[10px]">Account / Payment Mode</span>
                      <span className="font-semibold">
                        {v.paymentMethod} · {v.sourceAccountName ? `${v.sourceAccountName} (Deducted)` : 'Paid Outside System'}
                      </span>
                    </div>
                    <div className="flex justify-between items-center border-b border-[#f0e4e5] pb-2">
                      <span className="text-[#5c4d4f] font-bold uppercase text-[10px]">External / Bank / M-Pesa Ref</span>
                      <span className="font-mono font-bold">{v.paymentReference || v.supplierInvoiceRef || '—'}</span>
                    </div>
                    <div className="flex justify-between items-center pt-1">
                      <span className="text-[#b30d15] font-extrabold uppercase text-xs">Total Amount Paid</span>
                      <span className="text-lg font-extrabold text-[#b30d15] tabular-nums">{formatKes(paidAmt)}</span>
                    </div>
                    <p className="text-[11px] bg-[#fcf8f8] p-2 rounded-lg border border-[#e6d6d7]">
                      <strong>In Words:</strong> {formatKesAmountInWords(paidAmt)}
                    </p>
                  </div>

                  <div className="grid grid-cols-3 gap-4 pt-4 text-[11px]">
                    <div className="border-t border-[#8b7b7d] pt-2">
                      <p className="font-bold">Released By (Finance)</p>
                      <p className="text-[#5c4d4f]">{v.paidByName || v.preparedByName}</p>
                    </div>
                    <div className="border-t border-[#8b7b7d] pt-2">
                      <p className="font-bold">Approved By (Admin / Director)</p>
                      <p className="text-[#5c4d4f]">{v.approvedByName || '—'}</p>
                    </div>
                    <div className="rounded-lg border-2 border-dashed border-[#b30d15]/60 p-2 text-center">
                      <p className="text-[10px] font-bold uppercase text-[#b30d15]">Paid Stamp</p>
                      <p className="text-[9px] text-[#5c4d4f]">{VICTORIA_BRAND.legalName}</p>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* 24. SUPPLIES & SERVICES SPEND REPORT (PRINTABLE) */}
            {activeDocument.kind === 'supply_spend_report' && (() => {
              const rep = activeDocument.report;
              return (
                <div className="space-y-4 relative z-10">
                  <div className="grid grid-cols-3 gap-3 p-4 rounded-xl border border-[#e6d6d7] bg-[#fcf8f8]">
                    <div>
                      <p className="text-[10px] uppercase font-bold text-[#5c4d4f]">Report Period</p>
                      <p className="text-base font-extrabold text-[#141214]">
                        {rep.period === 'month' ? 'Monthly' : 'Yearly'} ({rep.periodKey})
                      </p>
                      {activeDocument.filterLabel && (
                        <p className="text-[10px] text-[#5c4d4f]">{activeDocument.filterLabel}</p>
                      )}
                    </div>
                    <div>
                      <p className="text-[10px] uppercase font-bold text-[#5c4d4f]">Paid Vouchers</p>
                      <p className="text-base font-extrabold">{rep.voucherCount}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-[10px] uppercase font-bold text-[#b30d15]">Grand Total Spend</p>
                      <p className="text-lg font-extrabold text-[#b30d15] tabular-nums">{formatKes(rep.grandTotalKes)}</p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <table className="w-full border-collapse border border-[#e6d6d7] bg-white">
                      <thead>
                        <tr className="bg-[#f9efef] text-[10px] uppercase">
                          <th className="py-1.5 px-2.5 text-left border-b border-[#e6d6d7]">By Category</th>
                          <th className="py-1.5 px-2.5 text-right border-b border-[#e6d6d7]">Count</th>
                          <th className="py-1.5 px-2.5 text-right border-b border-[#e6d6d7]">Spend</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rep.byCategory.map((row) => (
                          <tr key={row.label} className="border-b border-[#f0e4e5]">
                            <td className="py-1.5 px-2.5 font-semibold">{row.label}</td>
                            <td className="py-1.5 px-2.5 text-right tabular-nums">{row.count}</td>
                            <td className="py-1.5 px-2.5 text-right tabular-nums font-bold">{formatKes(row.totalKes)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>

                    <table className="w-full border-collapse border border-[#e6d6d7] bg-white">
                      <thead>
                        <tr className="bg-[#f9efef] text-[10px] uppercase">
                          <th className="py-1.5 px-2.5 text-left border-b border-[#e6d6d7]">By Department</th>
                          <th className="py-1.5 px-2.5 text-right border-b border-[#e6d6d7]">Count</th>
                          <th className="py-1.5 px-2.5 text-right border-b border-[#e6d6d7]">Spend</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rep.byDepartment.map((row) => (
                          <tr key={row.label} className="border-b border-[#f0e4e5]">
                            <td className="py-1.5 px-2.5 font-semibold">{row.label}</td>
                            <td className="py-1.5 px-2.5 text-right tabular-nums">{row.count}</td>
                            <td className="py-1.5 px-2.5 text-right tabular-nums font-bold">{formatKes(row.totalKes)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <table className="w-full border-collapse border border-[#e6d6d7] bg-white">
                      <thead>
                        <tr className="bg-[#f9efef] text-[10px] uppercase">
                          <th className="py-1.5 px-2.5 text-left border-b border-[#e6d6d7]">By Supplier / Place</th>
                          <th className="py-1.5 px-2.5 text-right border-b border-[#e6d6d7]">Spend</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rep.byVendor.map((row) => (
                          <tr key={row.vendorId} className="border-b border-[#f0e4e5]">
                            <td className="py-1.5 px-2.5 font-semibold">{row.label} ({row.count})</td>
                            <td className="py-1.5 px-2.5 text-right tabular-nums font-bold">{formatKes(row.totalKes)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>

                    <table className="w-full border-collapse border border-[#e6d6d7] bg-white">
                      <thead>
                        <tr className="bg-[#f9efef] text-[10px] uppercase">
                          <th className="py-1.5 px-2.5 text-left border-b border-[#e6d6d7]">By Item / Service</th>
                          <th className="py-1.5 px-2.5 text-right border-b border-[#e6d6d7]">Qty</th>
                          <th className="py-1.5 px-2.5 text-right border-b border-[#e6d6d7]">Spend</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rep.byItem.map((row) => (
                          <tr key={`${row.code}-${row.label}`} className="border-b border-[#f0e4e5]">
                            <td className="py-1.5 px-2.5 font-semibold">
                              <span className="font-mono text-[#b30d15]">{row.code}</span> {row.label}
                            </td>
                            <td className="py-1.5 px-2.5 text-right tabular-nums">{row.qty}</td>
                            <td className="py-1.5 px-2.5 text-right tabular-nums font-bold">{formatKes(row.totalKes)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div>
                    <p className="text-[10px] uppercase font-bold text-[#b30d15] mb-1.5">
                      Stock Movements ({rep.movements.length})
                    </p>
                    <table className="w-full border-collapse border border-[#e6d6d7] bg-white text-[10px]">
                      <thead>
                        <tr className="bg-[#f9efef] uppercase">
                          <th className="py-1.5 px-2 text-left border-b border-[#e6d6d7]">Code</th>
                          <th className="py-1.5 px-2 text-left border-b border-[#e6d6d7]">Date</th>
                          <th className="py-1.5 px-2 text-left border-b border-[#e6d6d7]">Item</th>
                          <th className="py-1.5 px-2 text-left border-b border-[#e6d6d7]">Status / Type</th>
                          <th className="py-1.5 px-2 text-right border-b border-[#e6d6d7]">Delta</th>
                          <th className="py-1.5 px-2 text-right border-b border-[#e6d6d7]">After</th>
                          <th className="py-1.5 px-2 text-left border-b border-[#e6d6d7]">Recipient / Dept</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rep.movements.map((mv) => (
                          <tr key={mv.id} className="border-b border-[#f0e4e5]">
                            <td className="py-1.5 px-2 font-mono">{mv.movementCode}</td>
                            <td className="py-1.5 px-2">{mv.movementDate.slice(0, 10)}</td>
                            <td className="py-1.5 px-2 font-semibold">{mv.item?.code} · {mv.item?.name}</td>
                            <td className="py-1.5 px-2">{mv.status} ({mv.movementType})</td>
                            <td className="py-1.5 px-2 text-right tabular-nums font-bold">
                              {mv.qtyDelta > 0 ? `+${mv.qtyDelta}` : mv.qtyDelta}
                            </td>
                            <td className="py-1.5 px-2 text-right tabular-nums">{mv.qtyAfter}</td>
                            <td className="py-1.5 px-2">{mv.recipientName || mv.department || mv.actorName}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })()}

            {/* 23. PER-PURCHASE STATEMENT */}
            {activeDocument.kind === 'purchase_statement' && (() => {
              const st = purchaseStatementData;
              if (!st) {
                return <p className="text-xs text-[#5c4d4f]">Loading purchase statement...</p>;
              }
              return (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-xl border border-[#e6d6d7] bg-[#fcf8f8]">
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-[#b30d15] font-bold">
                        Supplier &amp; Purchase Order
                      </p>
                      <p className="font-mono text-base font-extrabold text-[#141214]">
                        {st.purchaseOrder.poNumber}
                      </p>
                      <p className="font-semibold text-[#141214]">
                        Supplier: {st.supplier.name} ({st.supplier.code})
                      </p>
                      <p className="text-[#5c4d4f]">
                        Region: {st.supplier.region || '—'} · Tel: {st.supplier.phone || '—'}
                        {st.supplier.kraPin ? ` · PIN: ${st.supplier.kraPin}` : ''}
                      </p>
                    </div>
                    <div className="sm:text-right space-y-0.5">
                      <p className="text-[10px] uppercase tracking-wider text-[#b30d15] font-bold">
                        Purchase Stage &amp; Cold Room
                      </p>
                      <p className="font-bold text-[#141214]">{st.purchaseOrder.stageLabel}</p>
                      <p className="text-[#5c4d4f]">
                        LPO Date: {st.purchaseOrder.createdAt.slice(0, 10)} · Store Hub: {st.purchaseOrder.branchName}
                      </p>
                      {(st.purchaseOrder.requisitionNumbers && st.purchaseOrder.requisitionNumbers.length > 0
                        ? st.purchaseOrder.requisitionNumbers.join(', ')
                        : st.purchaseOrder.requisitionNumber) && (
                          <p className="text-[#5c4d4f]">
                            Requisition(s):{' '}
                            {st.purchaseOrder.requisitionNumbers && st.purchaseOrder.requisitionNumbers.length > 0
                              ? st.purchaseOrder.requisitionNumbers.join(', ')
                              : st.purchaseOrder.requisitionNumber}
                          </p>
                        )}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="p-3 rounded-xl border border-[#e6d6d7] bg-white">
                      <span className="text-[10px] text-[#5c4d4f]">Ordered Value</span>
                      <p className="font-bold text-sm tabular-nums">{formatKes(st.summary.orderedTotalKes)}</p>
                      <span className="text-[10px] text-[#5c4d4f]">{formatKg(st.summary.orderedKg)}</span>
                    </div>
                    <div className="p-3 rounded-xl border border-[#e6d6d7] bg-white">
                      <span className="text-[10px] text-[#5c4d4f]">Accepted Delivered</span>
                      <p className="font-bold text-sm tabular-nums">{formatKes(st.summary.deliveredValueKes)}</p>
                      <span className="text-[10px] text-[#5c4d4f]">{formatKg(st.summary.acceptedKg)}</span>
                    </div>
                    <div className="p-3 rounded-xl border border-[#e6d6d7] bg-white">
                      <span className="text-[10px] text-[#5c4d4f]">Amount Paid</span>
                      <p className="font-bold text-sm tabular-nums text-[#147a50]">{formatKes(st.summary.paidKes)}</p>
                      <span className="text-[10px] text-[#5c4d4f]">{st.summary.paymentCount} payment(s)</span>
                    </div>
                    <div className="p-3 rounded-xl border border-[#b30d15]/30 bg-[#fcf5f5]">
                      <span className="text-[10px] text-[#5c4d4f]">Remaining Balance</span>
                      <p className="font-extrabold text-sm tabular-nums text-[#b30d15]">{formatKes(st.summary.balanceKes)}</p>
                      <span className="text-[10px] text-[#5c4d4f]">GRNs: {st.summary.grnCount} · PVs: {st.summary.voucherCount}</span>
                    </div>
                  </div>

                  <div>
                    <p className="text-[10px] uppercase tracking-wider text-[#b30d15] font-bold mb-1.5">
                      Items Bought &amp; Frozen Buying Prices
                    </p>
                    <table className="w-full border-collapse border border-[#e6d6d7] bg-white text-[11px]">
                      <thead>
                        <tr className="bg-[#f9efef] uppercase text-[10px]">
                          <th className="py-1.5 px-2.5 text-left border-b border-[#e6d6d7]">Item</th>
                          <th className="py-1.5 px-2.5 text-right border-b border-[#e6d6d7]">Ordered</th>
                          <th className="py-1.5 px-2.5 text-right border-b border-[#e6d6d7]">Accepted</th>
                          <th className="py-1.5 px-2.5 text-right border-b border-[#e6d6d7]">Buying Price / Unit</th>
                          <th className="py-1.5 px-2.5 text-right border-b border-[#e6d6d7]">Ordered Total</th>
                          <th className="py-1.5 px-2.5 text-right border-b border-[#e6d6d7]">Bought Value</th>
                        </tr>
                      </thead>
                      <tbody>
                        {st.items.map((it) => (
                          <tr key={it.id} className="border-b border-[#f0e4e5]">
                            <td className="py-1.5 px-2.5 font-semibold">
                              {it.productName} <span className="font-mono text-[10px] text-[#5c4d4f]">({it.productSku})</span>
                            </td>
                            <td className="py-1.5 px-2.5 text-right tabular-nums">{formatKg(it.orderedKg)}</td>
                            <td className="py-1.5 px-2.5 text-right tabular-nums font-bold">{formatKg(it.receivedKg)}</td>
                            <td className="py-1.5 px-2.5 text-right tabular-nums font-bold">{formatKes(it.buyingPricePerKg)}</td>
                            <td className="py-1.5 px-2.5 text-right tabular-nums">{formatKes(it.orderedTotalKes)}</td>
                            <td className="py-1.5 px-2.5 text-right tabular-nums font-bold">{formatKes(it.deliveredValueKes)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {st.grns.length > 0 && (
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-[#b30d15] font-bold mb-1.5">
                        Goods Received Notes (GRNs)
                      </p>
                      <table className="w-full border-collapse border border-[#e6d6d7] bg-white text-[11px]">
                        <thead>
                          <tr className="bg-[#f9efef] uppercase text-[10px]">
                            <th className="py-1.5 px-2 text-left border-b border-[#e6d6d7]">GRN #</th>
                            <th className="py-1.5 px-2 text-left border-b border-[#e6d6d7]">Date / DN #</th>
                            <th className="py-1.5 px-2 text-left border-b border-[#e6d6d7]">Inv Ref</th>
                            <th className="py-1.5 px-2 text-right border-b border-[#e6d6d7]">Accepted</th>
                            <th className="py-1.5 px-2 text-right border-b border-[#e6d6d7]">Value</th>
                            <th className="py-1.5 px-2 text-left border-b border-[#e6d6d7]">Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {st.grns.map((g) => (
                            <tr key={g.id} className="border-b border-[#f0e4e5]">
                              <td className="py-1.5 px-2 font-mono font-bold">
                                {g.grnNumber}
                                {g.lines && g.lines.length > 0 && (
                                  <span className="block font-sans font-normal text-[10px] text-[#5c4d4f]">
                                    {g.lines.map((ln) => `${ln.productName ?? ln.productId} (${formatKg(ln.acceptedKg)})`).join(', ')}
                                  </span>
                                )}
                              </td>
                              <td className="py-1.5 px-2">{g.receivedDate} · DN {g.deliveryNoteNumber || '—'}</td>
                              <td className="py-1.5 px-2 font-mono">{g.linkedSupplierInvoiceRef || '—'}</td>
                              <td className="py-1.5 px-2 text-right tabular-nums">{formatKg(g.acceptedKg)}</td>
                              <td className="py-1.5 px-2 text-right tabular-nums font-bold">{formatKes(g.totalValueKes)}</td>
                              <td className="py-1.5 px-2">{g.grnStageLabel}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {st.supplierReturns && st.supplierReturns.length > 0 && (
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-[#b30d15] font-bold mb-1.5">
                        Returned to Supplier on Arrival (Spoilt / Bad Goods — Zero Payable)
                      </p>
                      <table className="w-full border-collapse border border-[#e6d6d7] bg-white text-[11px]">
                        <thead>
                          <tr className="bg-[#f9efef] uppercase text-[10px]">
                            <th className="py-1.5 px-2 text-left border-b border-[#e6d6d7]">Return #</th>
                            <th className="py-1.5 px-2 text-left border-b border-[#e6d6d7]">Date / DN #</th>
                            <th className="py-1.5 px-2 text-left border-b border-[#e6d6d7]">Reason &amp; Notes</th>
                            <th className="py-1.5 px-2 text-right border-b border-[#e6d6d7]">Returned</th>
                            <th className="py-1.5 px-2 text-left border-b border-[#e6d6d7]">Returned By</th>
                          </tr>
                        </thead>
                        <tbody>
                          {st.supplierReturns.map((sr) => (
                            <tr key={sr.id} className="border-b border-[#f0e4e5]">
                              <td className="py-1.5 px-2 font-mono font-bold text-[#b30d15]">{sr.returnNumber}</td>
                              <td className="py-1.5 px-2">{sr.returnDate} · DN {sr.deliveryNoteNumber || '—'}</td>
                              <td className="py-1.5 px-2">{sr.inspectionReason} — {sr.conditionNotes}</td>
                              <td className="py-1.5 px-2 text-right tabular-nums font-bold text-[#b30d15]">{formatKg(sr.totalReturnedKg)}</td>
                              <td className="py-1.5 px-2">{sr.returnedByName}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {st.vouchers.length > 0 && (
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-[#b30d15] font-bold mb-1.5">
                        Payment Vouchers &amp; Settlement
                      </p>
                      <table className="w-full border-collapse border border-[#e6d6d7] bg-white text-[11px]">
                        <thead>
                          <tr className="bg-[#f9efef] uppercase text-[10px]">
                            <th className="py-1.5 px-2 text-left border-b border-[#e6d6d7]">Voucher #</th>
                            <th className="py-1.5 px-2 text-left border-b border-[#e6d6d7]">GRN #</th>
                            <th className="py-1.5 px-2 text-left border-b border-[#e6d6d7]">Status</th>
                            <th className="py-1.5 px-2 text-left border-b border-[#e6d6d7]">Method / Ref</th>
                            <th className="py-1.5 px-2 text-right border-b border-[#e6d6d7]">Amount</th>
                            <th className="py-1.5 px-2 text-right border-b border-[#e6d6d7]">Paid</th>
                          </tr>
                        </thead>
                        <tbody>
                          {st.vouchers.map((v) => (
                            <tr key={v.id} className="border-b border-[#f0e4e5]">
                              <td className="py-1.5 px-2 font-mono font-bold">{v.voucherNumber}</td>
                              <td className="py-1.5 px-2 font-mono">{v.grnNumber}</td>
                              <td className="py-1.5 px-2">{v.statusLabel}</td>
                              <td className="py-1.5 px-2">{v.paymentMethod} {v.paymentReference ? `· ${v.paymentReference}` : ''}</td>
                              <td className="py-1.5 px-2 text-right tabular-nums">{formatKes(v.amountKes)}</td>
                              <td className="py-1.5 px-2 text-right tabular-nums font-bold text-[#147a50]">
                                {v.paidAmountKes != null ? formatKes(v.paidAmountKes) : '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {st.payments.length > 0 && (
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-[#b30d15] font-bold mb-1.5">
                        Recorded Supplier Payments
                      </p>
                      <table className="w-full border-collapse border border-[#e6d6d7] bg-white text-[11px]">
                        <thead>
                          <tr className="bg-[#f9efef] uppercase text-[10px]">
                            <th className="py-1.5 px-2 text-left border-b border-[#e6d6d7]">Date</th>
                            <th className="py-1.5 px-2 text-left border-b border-[#e6d6d7]">Code</th>
                            <th className="py-1.5 px-2 text-left border-b border-[#e6d6d7]">Voucher</th>
                            <th className="py-1.5 px-2 text-left border-b border-[#e6d6d7]">Method &amp; Ref</th>
                            <th className="py-1.5 px-2 text-right border-b border-[#e6d6d7]">Amount Paid</th>
                          </tr>
                        </thead>
                        <tbody>
                          {st.payments.map((p) => (
                            <tr key={p.id} className="border-b border-[#f0e4e5]">
                              <td className="py-1.5 px-2">{p.paymentDate}</td>
                              <td className="py-1.5 px-2 font-mono font-bold">{p.paymentCode}</td>
                              <td className="py-1.5 px-2 font-mono">{p.voucherNumber || '—'}</td>
                              <td className="py-1.5 px-2">{p.paymentMethod} · {p.paymentReference} ({p.sourceAccountName})</td>
                              <td className="py-1.5 px-2 text-right tabular-nums font-bold text-[#147a50]">{formatKes(p.amountKes)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  <p className="text-[10px] text-[#5c4d4f] italic">
                    Note: Unit buying prices above reflect the exact historical LPO/GRN price at the time of this purchase and are immutable against subsequent catalog cost updates.
                  </p>
                </div>
              );
            })()}

            {/* 24. MONTHLY PURCHASES TRACKING REPORT */}
            {activeDocument.kind === 'monthly_purchases_report' && (() => {
              const rep = activeDocument.report;
              return (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="p-3 rounded-xl border border-[#e6d6d7] bg-white">
                      <span className="text-[10px] text-[#5c4d4f]">Cost of Goods Bought</span>
                      <p className="font-bold text-sm tabular-nums">{formatKes(rep.summary.totalBoughtKes)}</p>
                    </div>
                    <div className="p-3 rounded-xl border border-[#e6d6d7] bg-white">
                      <span className="text-[10px] text-[#5c4d4f]">Accepted Qty Bought</span>
                      <p className="font-bold text-sm tabular-nums">{formatKg(rep.summary.totalKgBought)}</p>
                    </div>
                    <div className="p-3 rounded-xl border border-[#e6d6d7] bg-white">
                      <span className="text-[10px] text-[#5c4d4f]">Total Paid</span>
                      <p className="font-bold text-sm tabular-nums text-[#147a50]">{formatKes(rep.summary.totalPaidKes)}</p>
                    </div>
                    <div className="p-3 rounded-xl border border-[#e6d6d7] bg-white">
                      <span className="text-[10px] text-[#5c4d4f]">Balance Due</span>
                      <p className="font-bold text-sm tabular-nums text-[#b30d15]">{formatKes(rep.summary.totalBalanceKes)}</p>
                    </div>
                  </div>

                  <div>
                    <p className="text-[10px] uppercase font-bold text-[#b30d15] mb-1.5">
                      Monthly Summary
                    </p>
                    <table className="w-full border-collapse border border-[#e6d6d7] bg-white text-[11px]">
                      <thead>
                        <tr className="bg-[#f9efef] uppercase text-[10px]">
                          <th className="py-1.5 px-2 text-left border-b border-[#e6d6d7]">Month</th>
                          <th className="py-1.5 px-2 text-right border-b border-[#e6d6d7]">LPOs</th>
                          <th className="py-1.5 px-2 text-right border-b border-[#e6d6d7]">Accepted Qty</th>
                          <th className="py-1.5 px-2 text-right border-b border-[#e6d6d7]">Total Bought</th>
                          <th className="py-1.5 px-2 text-right border-b border-[#e6d6d7]">Paid</th>
                          <th className="py-1.5 px-2 text-right border-b border-[#e6d6d7]">Balance</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rep.monthlyTotals.map((m) => (
                          <tr key={m.month} className="border-b border-[#f0e4e5]">
                            <td className="py-1.5 px-2 font-bold">{m.month} ({m.label})</td>
                            <td className="py-1.5 px-2 text-right tabular-nums">{m.purchaseCount}</td>
                            <td className="py-1.5 px-2 text-right tabular-nums">{formatKg(m.totalKg)}</td>
                            <td className="py-1.5 px-2 text-right tabular-nums font-bold">{formatKes(m.totalBoughtKes)}</td>
                            <td className="py-1.5 px-2 text-right tabular-nums text-[#147a50]">{formatKes(m.totalPaidKes)}</td>
                            <td className="py-1.5 px-2 text-right tabular-nums font-bold">{formatKes(m.totalBalanceKes)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div>
                    <p className="text-[10px] uppercase font-bold text-[#b30d15] mb-1.5">
                      Purchase Ledger ({rep.purchases.length})
                    </p>
                    <table className="w-full border-collapse border border-[#e6d6d7] bg-white text-[10px]">
                      <thead>
                        <tr className="bg-[#f9efef] uppercase">
                          <th className="py-1.5 px-2 text-left border-b border-[#e6d6d7]">Date / LPO</th>
                          <th className="py-1.5 px-2 text-left border-b border-[#e6d6d7]">Supplier</th>
                          <th className="py-1.5 px-2 text-left border-b border-[#e6d6d7]">GRN / Vouchers</th>
                          <th className="py-1.5 px-2 text-left border-b border-[#e6d6d7]">Items &amp; Buying Price</th>
                          <th className="py-1.5 px-2 text-right border-b border-[#e6d6d7]">Bought</th>
                          <th className="py-1.5 px-2 text-right border-b border-[#e6d6d7]">Paid</th>
                          <th className="py-1.5 px-2 text-right border-b border-[#e6d6d7]">Balance</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rep.purchases.map((p) => (
                          <tr key={p.poId} className="border-b border-[#f0e4e5]">
                            <td className="py-1.5 px-2 font-mono">{p.date} · {p.poNumber}</td>
                            <td className="py-1.5 px-2 font-semibold">{p.supplierName}</td>
                            <td className="py-1.5 px-2 font-mono">{p.grnNumbers.join(', ') || '—'} / {p.voucherNumbers.join(', ') || '—'}</td>
                            <td className="py-1.5 px-2">
                              {p.items.map((it) => `${it.productName} (${it.acceptedKg}kg @ ${it.buyingPricePerKg})`).join('; ')}
                            </td>
                            <td className="py-1.5 px-2 text-right tabular-nums font-bold">{formatKes(p.boughtTotalKes)}</td>
                            <td className="py-1.5 px-2 text-right tabular-nums text-[#147a50]">{formatKes(p.paidKes)}</td>
                            <td className="py-1.5 px-2 text-right tabular-nums font-bold">{formatKes(p.balanceKes)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })()}

            {/* 25. ITEMS BUYING VS SELLING MARGIN REPORT */}
            {activeDocument.kind === 'items_margin_report' && (() => {
              const rep = activeDocument.report;
              const rows = activeDocument.belowCostOnly ? rep.items.filter((i) => i.belowCost) : rep.items;
              return (
                <div className="space-y-4">
                  <div className="grid grid-cols-3 gap-3">
                    <div className="p-3 rounded-xl border border-[#e6d6d7] bg-white">
                      <span className="text-[10px] text-[#5c4d4f]">Items Listed</span>
                      <p className="font-bold text-sm tabular-nums">{rows.length}</p>
                    </div>
                    <div className="p-3 rounded-xl border border-[#b30d15]/30 bg-[#fcf5f5]">
                      <span className="text-[10px] text-[#5c4d4f]">Flagged Below Cost</span>
                      <p className="font-extrabold text-sm tabular-nums text-[#b30d15]">{rep.belowCostCount ?? rows.filter((i) => i.belowCost).length}</p>
                    </div>
                    <div className="p-3 rounded-xl border border-[#e6d6d7] bg-white">
                      <span className="text-[10px] text-[#5c4d4f]">Recent Charged Sales</span>
                      <p className="font-bold text-sm tabular-nums">{rep.chargedPrices?.length ?? 0}</p>
                    </div>
                  </div>
                  <table className="w-full border-collapse border border-[#e6d6d7] bg-white text-[10px]">
                    <thead>
                      <tr className="bg-[#f9efef] uppercase">
                        <th className="py-1.5 px-2 text-left border-b border-[#e6d6d7]">Item &amp; SKU</th>
                        <th className="py-1.5 px-2 text-right border-b border-[#e6d6d7]">Buy Cost</th>
                        <th className="py-1.5 px-2 text-right border-b border-[#e6d6d7]">Retail</th>
                        <th className="py-1.5 px-2 text-right border-b border-[#e6d6d7]">Supermarket</th>
                        <th className="py-1.5 px-2 text-right border-b border-[#e6d6d7]">Avg Charged</th>
                        <th className="py-1.5 px-2 text-right border-b border-[#e6d6d7]">Margin</th>
                        <th className="py-1.5 px-2 text-left border-b border-[#e6d6d7]">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((it) => (
                        <tr key={it.id} className="border-b border-[#f0e4e5]">
                          <td className="py-1.5 px-2 font-semibold">{it.name} ({it.sku})</td>
                          <td className="py-1.5 px-2 text-right tabular-nums">{it.effectiveCostPerKg != null ? formatKes(it.effectiveCostPerKg) : '—'}</td>
                          <td className="py-1.5 px-2 text-right tabular-nums">{it.retailPriceKes != null ? formatKes(it.retailPriceKes) : '—'}</td>
                          <td className="py-1.5 px-2 text-right tabular-nums">{it.tierPrices.KEY_SUPERMARKET != null ? formatKes(it.tierPrices.KEY_SUPERMARKET) : '—'}</td>
                          <td className="py-1.5 px-2 text-right tabular-nums">{it.avgChargedPriceKes != null ? formatKes(it.avgChargedPriceKes) : '—'}</td>
                          <td className="py-1.5 px-2 text-right tabular-nums font-bold">
                            {it.marginKes != null ? `${formatKes(it.marginKes)} (${it.marginPct?.toFixed(1)}%)` : '—'}
                          </td>
                          <td className="py-1.5 px-2 font-bold text-[#b30d15]">
                            {it.belowCost ? `BELOW COST: ${(it.belowCostReasons ?? []).join('; ')}` : 'OK'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              );
            })()}

            {/* 26. SUPPLIER ITEMIZED INVOICE VIEW (FROM GRN) */}
            {activeDocument.kind === 'supplier_invoice_doc' && (() => {
              const g = grns.find((x) => x.id === activeDocument.grnId);
              if (!g) return <p className="text-xs">Linked GRN not found for Supplier Invoice.</p>;
              const po = purchaseOrders.find((p) => p.id === g.poId);
              const sup = getSupplier(g.supplierId);
              const rows =
                g.lines && g.lines.length > 0
                  ? g.lines.map((ln) => ({
                      key: ln.id,
                      name: ln.productName ?? getProduct(ln.productId)?.name ?? ln.productId,
                      acceptedKg: ln.acceptedKg,
                      pieces: ln.acceptedPieces ?? 0,
                      rate: ln.unitCostPerKg,
                      total: ln.lineValueKes,
                    }))
                  : [
                      {
                        key: g.id,
                        name: getProduct(po?.items[0]?.productId ?? '')?.name ?? 'Supplied Goods',
                        acceptedKg: g.acceptedKg ?? g.totalWeightKg,
                        pieces: g.acceptedPieces ?? 0,
                        rate: po?.items[0]?.unitCostPerKg ?? 0,
                        total: g.totalValueKes,
                      },
                    ];
              return (
                <div className="space-y-4 text-xs">
                  <div className="grid grid-cols-2 gap-4 p-4 rounded-xl border border-[#e6d6d7] bg-white">
                    <div>
                      <p className="text-[10px] uppercase font-bold text-[#b30d15]">Supplier Invoice</p>
                      <p className="text-base font-extrabold font-mono mt-0.5">{g.linkedSupplierInvoiceRef || `PENDING-INV (${g.grnNumber})`}</p>
                      <p className="font-bold mt-1">{sup?.name ?? g.supplierId}</p>
                      <p className="text-[#5c4d4f]">LPO Ref: <strong className="font-mono">{po?.poNumber}</strong> · GRN: <strong className="font-mono">{g.grnNumber}</strong></p>
                    </div>
                    <div className="text-right space-y-0.5">
                      <p className="text-[#5c4d4f]">Invoice Date: <strong>{g.linkedSupplierInvoiceDate || g.receivedDate || g.receivedAt.slice(0, 10)}</strong></p>
                      <p className="text-[#5c4d4f]">GRN Accepted Total: <strong>{formatKes(g.totalValueKes)}</strong></p>
                      <p className="text-[#5c4d4f]">Billed Amount: <strong>{formatKes(g.linkedInvoiceAmountKes ?? g.totalValueKes)}</strong></p>
                      {g.invoiceMismatchFlag && (
                        <p className="font-extrabold text-[#b30d15]">MISMATCH BLOCKED: {g.invoiceMismatchReason}</p>
                      )}
                    </div>
                  </div>
                  <table className="w-full border-collapse border border-[#e6d6d7] bg-white">
                    <thead>
                      <tr className="bg-[#f9efef] text-[10px] uppercase">
                        <th className="py-2 px-3 text-left border-b border-[#e6d6d7]">Item</th>
                        <th className="py-2 px-3 text-right border-b border-[#e6d6d7]">Accepted (kg)</th>
                        <th className="py-2 px-3 text-right border-b border-[#e6d6d7]">Pieces</th>
                        <th className="py-2 px-3 text-right border-b border-[#e6d6d7]">Price / kg</th>
                        <th className="py-2 px-3 text-right border-b border-[#e6d6d7]">Line Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r) => (
                        <tr key={r.key} className="border-b border-[#f0e4e5]">
                          <td className="py-2 px-3 font-semibold">{r.name}</td>
                          <td className="py-2 px-3 text-right tabular-nums">{formatKg(r.acceptedKg)}</td>
                          <td className="py-2 px-3 text-right tabular-nums">{r.pieces > 0 ? `${r.pieces} pcs` : '—'}</td>
                          <td className="py-2 px-3 text-right tabular-nums">{formatKes(r.rate)}</td>
                          <td className="py-2 px-3 text-right tabular-nums font-bold">{formatKes(r.total)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="bg-[#f9efef] font-extrabold border-t-2 border-[#b30d15]/40">
                        <td colSpan={4} className="py-2 px-3 text-right uppercase text-[10px]">Total Invoice Payable (Matching Accepted GRN):</td>
                        <td className="py-2 px-3 text-right tabular-nums text-[#b30d15]">{formatKes(g.linkedInvoiceAmountKes ?? g.totalValueKes)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              );
            })()}

            {/* 27. MONTHLY ITEM PROFIT REPORT (COGS OF GOODS SOLD) */}
            {activeDocument.kind === 'monthly_item_profit' && (() => {
              const rep = activeDocument.report;
              return (
                <div className="space-y-4 text-[10.5px]">
                  <div className="grid grid-cols-4 gap-2 p-3 rounded-xl border border-[#e6d6d7] bg-white">
                    <div><span className="text-[#5c4d4f]">Period:</span> <p className="font-bold">{rep.from} → {rep.to}</p></div>
                    <div><span className="text-[#5c4d4f]">Bought Cost:</span> <p className="font-bold">{formatKes(rep.summary.totalBoughtCostKes)}</p></div>
                    <div><span className="text-[#5c4d4f]">COGS (Goods Sold):</span> <p className="font-bold">{formatKes(rep.summary.totalCogsKes)}</p></div>
                    <div><span className="text-[#5c4d4f]">Overall Net Profit:</span> <p className="font-extrabold text-[#147a50]">{formatKes(rep.summary.overallNetProfitKes)}</p></div>
                  </div>
                  <table className="w-full border-collapse border border-[#e6d6d7] bg-white text-[10px]">
                    <thead>
                      <tr className="bg-[#f9efef] uppercase">
                        <th className="py-1.5 px-2 text-left border-b border-[#e6d6d7]">Item</th>
                        <th className="py-1.5 px-2 text-right border-b border-[#e6d6d7]">Kg Bought</th>
                        <th className="py-1.5 px-2 text-right border-b border-[#e6d6d7]">Orig Cost</th>
                        <th className="py-1.5 px-2 text-right border-b border-[#e6d6d7]">Sell/kg</th>
                        <th className="py-1.5 px-2 text-right border-b border-[#e6d6d7]">Kg Sold</th>
                        <th className="py-1.5 px-2 text-right border-b border-[#e6d6d7]">Revenue</th>
                        <th className="py-1.5 px-2 text-right border-b border-[#e6d6d7]">COGS (Sold)</th>
                        <th className="py-1.5 px-2 text-right border-b border-[#e6d6d7]">Profit</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rep.items.filter((i) => i.kgBought > 0 || i.kgSold > 0).map((i) => (
                        <tr key={i.productId} className="border-b border-[#f0e4e5]">
                          <td className="py-1.5 px-2 font-semibold">{i.name}</td>
                          <td className="py-1.5 px-2 text-right tabular-nums">{formatKg(i.kgBought)}</td>
                          <td className="py-1.5 px-2 text-right tabular-nums">{formatKes(i.originalCostKes)}</td>
                          <td className="py-1.5 px-2 text-right tabular-nums">{formatKes(i.listedSellingPricePerKg)}</td>
                          <td className="py-1.5 px-2 text-right tabular-nums">{formatKg(i.kgSold)}</td>
                          <td className="py-1.5 px-2 text-right tabular-nums">{formatKes(i.salesRevenueKes)}</td>
                          <td className="py-1.5 px-2 text-right tabular-nums">{formatKes(i.cogsOfSoldGoodsKes)}</td>
                          <td className="py-1.5 px-2 text-right tabular-nums font-bold">{formatKes(i.profitKes)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              );
            })()}

            {/* 28. ACCOUNTING BOOKS (TRIAL BALANCE, GL, DAYBOOKS, CASH BOOKS, AR/AP) */}
            {activeDocument.kind === 'accounting_books' && (() => {
              const b = activeDocument.report;
              const sec = activeDocument.section ?? 'trial_balance';
              return (
                <div className="space-y-4 text-[10px]">
                  <div className="p-3 rounded-xl border border-[#e6d6d7] bg-white flex justify-between items-center">
                    <div>
                      <p className="font-bold text-xs uppercase text-[#b30d15]">Accounting Book: {sec.replace(/_/g, ' ')}</p>
                      <p className="text-[#5c4d4f]">Period: {b.from} → {b.to}</p>
                    </div>
                    <div className="text-right font-bold">
                      Trial Balance: {b.trialBalance.totals.balanced ? 'BALANCED (Dr = Cr)' : 'VARIANCE'}
                    </div>
                  </div>
                  {sec === 'trial_balance' && (
                    <table className="w-full border-collapse border border-[#e6d6d7] bg-white">
                      <thead>
                        <tr className="bg-[#f9efef] uppercase">
                          <th className="py-1.5 px-2 text-left border-b border-[#e6d6d7]">Code</th>
                          <th className="py-1.5 px-2 text-left border-b border-[#e6d6d7]">Account</th>
                          <th className="py-1.5 px-2 text-right border-b border-[#e6d6d7]">Period Dr</th>
                          <th className="py-1.5 px-2 text-right border-b border-[#e6d6d7]">Period Cr</th>
                          <th className="py-1.5 px-2 text-right border-b border-[#e6d6d7]">Closing Dr</th>
                          <th className="py-1.5 px-2 text-right border-b border-[#e6d6d7]">Closing Cr</th>
                        </tr>
                      </thead>
                      <tbody>
                        {b.trialBalance.rows.map((r) => (
                          <tr key={r.accountId} className="border-b border-[#f0e4e5]">
                            <td className="py-1 px-2 font-mono font-bold">{r.code}</td>
                            <td className="py-1 px-2">{r.name}</td>
                            <td className="py-1 px-2 text-right tabular-nums">{formatKes(r.periodDrKes)}</td>
                            <td className="py-1 px-2 text-right tabular-nums">{formatKes(r.periodCrKes)}</td>
                            <td className="py-1 px-2 text-right tabular-nums font-bold">{formatKes(r.closingDrKes)}</td>
                            <td className="py-1 px-2 text-right tabular-nums font-bold">{formatKes(r.closingCrKes)}</td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr className="bg-[#f9efef] font-extrabold border-t-2 border-[#b30d15]/40">
                          <td colSpan={2} className="py-1.5 px-2">TOTALS</td>
                          <td className="py-1.5 px-2 text-right tabular-nums">{formatKes(b.trialBalance.totals.periodDebitsKes)}</td>
                          <td className="py-1.5 px-2 text-right tabular-nums">{formatKes(b.trialBalance.totals.periodCreditsKes)}</td>
                          <td className="py-1.5 px-2 text-right tabular-nums">{formatKes(b.trialBalance.totals.closingDebitsKes)}</td>
                          <td className="py-1.5 px-2 text-right tabular-nums">{formatKes(b.trialBalance.totals.closingCreditsKes)}</td>
                        </tr>
                      </tfoot>
                    </table>
                  )}
                  {sec === 'general_ledger' && (
                    <table className="w-full border-collapse border border-[#e6d6d7] bg-white">
                      <thead>
                        <tr className="bg-[#f9efef] uppercase">
                          <th className="py-1.5 px-2 text-left border-b">Entry</th>
                          <th className="py-1.5 px-2 text-left border-b">Date</th>
                          <th className="py-1.5 px-2 text-left border-b">Account &amp; Narration</th>
                          <th className="py-1.5 px-2 text-right border-b">Debit</th>
                          <th className="py-1.5 px-2 text-right border-b">Credit</th>
                        </tr>
                      </thead>
                      <tbody>
                        {b.generalLedger.flatMap((je) =>
                          je.lines.map((ln) => (
                            <tr key={ln.id} className="border-b border-[#f0e4e5]">
                              <td className="py-1 px-2 font-mono">{je.entryNumber}</td>
                              <td className="py-1 px-2">{je.entryDate}</td>
                              <td className="py-1 px-2">{ln.accountCode} {ln.accountName} — {je.description}</td>
                              <td className="py-1 px-2 text-right tabular-nums">{ln.debitKes > 0 ? formatKes(ln.debitKes) : '—'}</td>
                              <td className="py-1 px-2 text-right tabular-nums">{ln.creditKes > 0 ? formatKes(ln.creditKes) : '—'}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  )}
                  {(sec === 'sales_daybook' || sec === 'purchase_daybook' || sec === 'cash_book_receipts' || sec === 'cash_book_payments' || sec === 'accounts_receivable' || sec === 'accounts_payable') && (
                    <table className="w-full border-collapse border border-[#e6d6d7] bg-white">
                      <thead>
                        <tr className="bg-[#f9efef] uppercase">
                          <th className="py-1.5 px-2 text-left border-b">Ref / Code</th>
                          <th className="py-1.5 px-2 text-left border-b">Date / Terms</th>
                          <th className="py-1.5 px-2 text-left border-b">Counterparty &amp; Details</th>
                          <th className="py-1.5 px-2 text-right border-b">Amount / Balance (KES)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sec === 'sales_daybook' && b.salesDaybook.rows.map((r) => (
                          <tr key={r.id} className="border-b border-[#f0e4e5]">
                            <td className="py-1 px-2 font-mono">{r.documentNumber}</td>
                            <td className="py-1 px-2">{r.date}</td>
                            <td className="py-1 px-2">{r.customerName} ({r.channel} · {r.paymentType})</td>
                            <td className="py-1 px-2 text-right tabular-nums font-bold">{formatKes(r.totalKes)}</td>
                          </tr>
                        ))}
                        {sec === 'purchase_daybook' && b.purchaseDaybook.rows.map((r) => (
                          <tr key={r.id} className="border-b border-[#f0e4e5]">
                            <td className="py-1 px-2 font-mono">{r.grnNumber} / {r.poNumber}</td>
                            <td className="py-1 px-2">{r.date}</td>
                            <td className="py-1 px-2">{r.supplierName} · {formatKg(r.acceptedKg)} (DN: {r.deliveryNoteNumber})</td>
                            <td className="py-1 px-2 text-right tabular-nums font-bold">{formatKes(r.totalKes)}</td>
                          </tr>
                        ))}
                        {sec === 'cash_book_receipts' && b.cashBookReceipts.rows.map((r) => (
                          <tr key={r.id} className="border-b border-[#f0e4e5]">
                            <td className="py-1 px-2 font-mono">{r.reference}</td>
                            <td className="py-1 px-2">{r.date}</td>
                            <td className="py-1 px-2">{r.counterparty} ({r.source} · {r.accountOrMethod})</td>
                            <td className="py-1 px-2 text-right tabular-nums font-bold">{formatKes(r.amountKes)}</td>
                          </tr>
                        ))}
                        {sec === 'cash_book_payments' && b.cashBookPayments.rows.map((r) => (
                          <tr key={r.id} className="border-b border-[#f0e4e5]">
                            <td className="py-1 px-2 font-mono">{r.reference}</td>
                            <td className="py-1 px-2">{r.date}</td>
                            <td className="py-1 px-2">{r.counterparty} ({r.source} · {r.accountOrMethod})</td>
                            <td className="py-1 px-2 text-right tabular-nums font-bold">{formatKes(r.amountKes)}</td>
                          </tr>
                        ))}
                        {sec === 'accounts_receivable' && b.accountsReceivable.listing.map((r) => (
                          <tr key={r.customerId} className="border-b border-[#f0e4e5]">
                            <td className="py-1 px-2 font-mono">{r.code}</td>
                            <td className="py-1 px-2">{r.creditDays}d terms</td>
                            <td className="py-1 px-2">{r.name} (Overdue: {formatKes(r.overdueKes)})</td>
                            <td className="py-1 px-2 text-right tabular-nums font-bold">{formatKes(r.balanceKes)}</td>
                          </tr>
                        ))}
                        {sec === 'accounts_payable' && b.accountsPayable.listing.map((r) => (
                          <tr key={r.supplierId} className="border-b border-[#f0e4e5]">
                            <td className="py-1 px-2 font-mono">{r.code}</td>
                            <td className="py-1 px-2">{r.region}</td>
                            <td className="py-1 px-2">{r.name} (Supplied: {formatKes(r.totalSuppliedKes)}, Paid: {formatKes(r.totalPaidKes)})</td>
                            <td className="py-1 px-2 text-right tabular-nums font-bold">{formatKes(r.balanceKes)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              );
            })()}

            <footer
              className="pt-4 border-t text-center text-[10px] text-[#5c4d4f]"
              style={{ borderColor: '#e6d6d7' }}
            >
              {VICTORIA_BRAND.legalName} · {VICTORIA_BRAND.slogan} · {VICTORIA_BRAND.email} · Tel: {VICTORIA_BRAND.phones}
            </footer>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}

