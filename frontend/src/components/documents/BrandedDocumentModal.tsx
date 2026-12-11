import { AnimatePresence, motion } from 'framer-motion';
import { Printer, QrCode, ShieldCheck, X } from 'lucide-react';
import { useState } from 'react';
import { useVictoriaStore } from '../../store/storeContext';
import {
  formatKes,
  formatKg,
  formatNairobiTime,
  TIER_LABELS,
} from '../../utils/formatters';
import { VICTORIA_BRAND } from '../brand/brandConstants';
import { VictoriaCrest } from '../brand/VictoriaCrest';

export function BrandedDocumentModal() {
  const {
    activeDocument,
    closeDocument,
    orders,
    deliveries,
    purchaseOrders,
    payments,
    stockBatches,
    coldRooms,
    coldRoomReadings,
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
  } = useVictoriaStore();

  const [printedAtLabel] = useState(() => formatNairobiTime(new Date().toISOString()));
  const [showEtimsPayload, setShowEtimsPayload] = useState(false);

  if (!activeDocument) return null;

  const handlePrint = () => {
    window.print();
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
              <button
                type="button"
                onClick={handlePrint}
                className="px-4 py-1.5 text-xs vb-btn-primary inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                Print / Save PDF
              </button>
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
          <div className="p-6 sm:p-8 space-y-6 text-xs">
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
                </span>
                <p className="text-[11px] text-[#5c4d4f] mt-1.5">
                  Printed: {printedAtLabel} EAT
                </p>
              </div>
            </header>

            {/* 1. TAX INVOICE */}
            {activeDocument.kind === 'invoice' && (() => {
              const ord = getOrder(activeDocument.orderId);
              if (!ord) return <p>Order record not found.</p>;
              const cust = getCustomer(ord.customerId);
              const branch = getBranch(ord.branchId);
              return (
                <>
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
                        Invoice Reference
                      </p>
                      <p className="text-sm font-bold font-mono mt-0.5">{ord.orderNumber}</p>
                      <p className="text-[#5c4d4f]">Dispatch Hub: {branch?.name}</p>
                      <p className="text-[#5c4d4f]">
                        Terms: {ord.paymentMode.toUpperCase()} · Delivery: {ord.deliveryDate}
                      </p>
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
                      {ord.items.map((item) => {
                        const prod = getProduct(item.productId);
                        return (
                          <tr key={item.productId} className="border-b border-[#f1e4e5]">
                            <td className="py-2.5 px-3">
                              <p className="font-semibold">{prod?.name}</p>
                              <p className="text-[10px] font-mono text-[#6d5c5e]">
                                {prod?.sku} · eTIMS {prod?.etimsItemCode}
                              </p>
                            </td>
                            <td className="py-2.5 px-3 text-right tabular-nums">
                              {item.quantityUnits} {prod?.unit} ({formatKg(item.weightKg)})
                              {item.orderedWeightKg !== undefined &&
                                Math.abs(item.weightKg - item.orderedWeightKg) > 0.05 && (
                                  <span className="block text-[9px] text-[#6d5c5e]">
                                    Ord {formatKg(item.orderedWeightKg)} → Scale{' '}
                                    {item.weightKg - item.orderedWeightKg > 0 ? '+' : ''}
                                    {(item.weightKg - item.orderedWeightKg).toFixed(1)} kg
                                  </span>
                                )}
                            </td>
                            <td className="py-2.5 px-3 text-right tabular-nums">
                              {formatKes(item.unitPriceKes)}
                            </td>
                            <td className="py-2.5 px-3 text-center">
                              {item.taxCategory === 'VAT_16' ? '16% VAT' : 'EXEMPT'}
                            </td>
                            <td className="py-2.5 px-3 text-right font-semibold tabular-nums">
                              {formatKes(item.lineTotalKes)}
                            </td>
                          </tr>
                        );
                      })}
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
                              KRA eTIMS OSCU/VSCU Ready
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
                            Control Ref: {ord.etimsControlCode ?? 'ETIMS-PENDING'}
                          </p>
                          <p className="text-[10px] text-[#5c4d4f]">
                            Tax Type D (Exempt Raw Meat):{' '}
                            <strong>
                              {formatKes(
                                ord.items
                                  .filter((i) => i.taxCategory === 'EXEMPT')
                                  .reduce((s, i) => s + i.lineTotalKes, 0)
                              )}
                            </strong>{' '}
                            · Tax Type B (16% VAT):{' '}
                            <strong>
                              {formatKes(
                                ord.items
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
                              invcNo: ord.orderNumber,
                              custTin: cust?.kraPin ?? 'PENDING',
                              taxblAmtD: ord.items
                                .filter((i) => i.taxCategory === 'EXEMPT')
                                .reduce((s, i) => s + i.lineTotalKes, 0),
                              taxblAmtB: ord.items
                                .filter((i) => i.taxCategory === 'VAT_16')
                                .reduce((s, i) => s + i.lineTotalKes, 0),
                              totTaxAmt: ord.vatKes,
                              totAmt: ord.totalKes,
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
                        <span className="tabular-nums font-medium">{formatKes(ord.subtotalKes)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[#5c4d4f]">VAT (16% Processed)</span>
                        <span className="tabular-nums font-medium">{formatKes(ord.vatKes)}</span>
                      </div>
                      <div className="pt-2 border-t border-[#e6d6d7] flex justify-between items-baseline">
                        <span className="font-bold text-sm">Grand Total</span>
                        <span className="font-display text-xl font-bold text-[#b30d15] tabular-nums">
                          {formatKes(ord.totalKes)}
                        </span>
                      </div>
                    </div>
                  </div>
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
              return (
                <div className="space-y-4">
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
                    </div>
                    <div className="sm:text-right">
                      <p className="text-[10px] uppercase tracking-wider text-[#b30d15] font-bold">
                        Purchase Order #
                      </p>
                      <p className="font-mono text-sm font-bold mt-0.5">{po.poNumber}</p>
                      <p className="text-[#5c4d4f]">Deliver To: {branch?.name}</p>
                      <p className="text-[#5c4d4f]">Expected: {po.expectedDate}</p>
                    </div>
                  </div>

                  <table className="w-full border-collapse border border-[#e6d6d7] bg-white">
                    <thead>
                      <tr className="bg-[#f9efef] text-[10px] uppercase tracking-wider">
                        <th className="py-2.5 px-3 text-left border-b border-[#e6d6d7]">Carcass / Primal Line</th>
                        <th className="py-2.5 px-3 text-right border-b border-[#e6d6d7]">Ordered Weight</th>
                        <th className="py-2.5 px-3 text-right border-b border-[#e6d6d7]">Rate / kg</th>
                        <th className="py-2.5 px-3 text-right border-b border-[#e6d6d7]">Total (KSh)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {po.items.map((item) => (
                        <tr key={item.productId} className="border-b border-[#f1e4e5]">
                          <td className="py-2.5 px-3 font-semibold">{getProduct(item.productId)?.name}</td>
                          <td className="py-2.5 px-3 text-right tabular-nums">{formatKg(item.orderedKg)}</td>
                          <td className="py-2.5 px-3 text-right tabular-nums">
                            {formatKes(item.unitCostPerKg)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-bold tabular-nums">
                            {formatKes(item.lineTotalKes)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>

                  <div className="flex justify-between items-center p-4 rounded-xl border border-[#e6d6d7] bg-white">
                    <div>
                      <p className="text-[#5c4d4f]">
                        Raised By: <strong>{po.createdBy}</strong>
                      </p>
                      <p className="text-[#5c4d4f]">
                        Authorization: <strong>{po.approvedBy ?? 'Pending Finance Sign-off'}</strong>
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-[10px] uppercase tracking-wider text-[#5c4d4f]">PO Value</p>
                      <p className="font-display text-2xl font-bold text-[#b30d15] tabular-nums">
                        {formatKes(po.totalKes)}
                      </p>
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
                        Vehicle: <strong>{dsp.vehicleReg}</strong> · Box Temp:{' '}
                        <strong>+{dsp.coldBoxTempC}°C</strong>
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
                          <th className="py-2.5 px-3 text-left border-b border-[#e6d6d7]">Cut / Pack Description</th>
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
                        Cold-Chain Verified &amp; Seal Inspected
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
                      { label: 'Cold Stock On Hand', val: formatKg(totalStockKg, 0) },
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
                        <span>Processing Runs</span>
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

            {/* 6. HACCP COLD-CHAIN COMPLIANCE REPORT */}
            {activeDocument.kind === 'haccp_cold_chain' && (() => {
              const excursionCount = coldRoomReadings.filter((r) => r.isExcursion).length;
              const unackedCount = coldRoomReadings.filter((r) => r.isExcursion && !r.acknowledgedAt).length;
              return (
                <div className="space-y-4">
                  <div className="grid grid-cols-3 gap-3">
                    <div className="p-3 rounded-xl border border-[#e6d6d7] bg-white">
                      <p className="text-[10px] uppercase tracking-wider text-[#5c4d4f]">Active Chambers</p>
                      <p className="font-display text-lg font-bold text-[#b30d15] mt-1">{coldRooms.length}</p>
                    </div>
                    <div className="p-3 rounded-xl border border-[#e6d6d7] bg-white">
                      <p className="text-[10px] uppercase tracking-wider text-[#5c4d4f]">Excursions Logged</p>
                      <p className="font-display text-lg font-bold text-[#b30d15] mt-1">{excursionCount}</p>
                    </div>
                    <div className="p-3 rounded-xl border border-[#e6d6d7] bg-white">
                      <p className="text-[10px] uppercase tracking-wider text-[#5c4d4f]">Pending Triage</p>
                      <p className="font-display text-lg font-bold text-[#b30d15] mt-1">{unackedCount}</p>
                    </div>
                  </div>

                  <table className="w-full border-collapse border border-[#e6d6d7] bg-white">
                    <thead>
                      <tr className="bg-[#f9efef] text-[#141214] text-[10px] uppercase tracking-wider">
                        <th className="py-2 px-3 text-left border-b border-[#e6d6d7]">Time (EAT)</th>
                        <th className="py-2 px-3 text-left border-b border-[#e6d6d7]">Chamber</th>
                        <th className="py-2 px-3 text-right border-b border-[#e6d6d7]">Reading / Target</th>
                        <th className="py-2 px-3 text-center border-b border-[#e6d6d7]">Band (±2.5°C)</th>
                        <th className="py-2 px-3 text-left border-b border-[#e6d6d7]">Corrective Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {coldRoomReadings.slice(0, 20).map((r) => {
                        const room = getColdRoom(r.coldRoomId);
                        return (
                          <tr key={r.id} className="border-b border-[#f1e4e5]">
                            <td className="py-2 px-3 font-mono text-[10px]">{formatNairobiTime(r.recordedAt)}</td>
                            <td className="py-2 px-3 font-semibold">{room?.name ?? r.coldRoomId}</td>
                            <td className="py-2 px-3 text-right tabular-nums">
                              {r.tempC}°C / {r.targetTempC}°C
                            </td>
                            <td className="py-2 px-3 text-center font-semibold">
                              {r.isExcursion ? 'EXCURSION' : 'SAFE'}
                            </td>
                            <td className="py-2 px-3 text-[11px]">
                              {r.triageNote ? `${r.triageNote} (${r.acknowledgedBy})` : r.isExcursion ? 'Awaiting Ops review' : '—'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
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

