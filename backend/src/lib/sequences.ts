import { Prisma } from '@prisma/client';

/**
 * Generates collision-free monotonic reference codes via PostgreSQL sequences,
 * falling back cleanly to a count-based callback inside unit test mocks.
 */
async function nextSeqVal(
  tx: Prisma.TransactionClient,
  seqName: string,
  fallbackStart: number,
  mockCount?: () => Promise<number>
): Promise<number> {
  if (typeof (tx as { $queryRawUnsafe?: unknown }).$queryRawUnsafe === 'function') {
    const rows = await tx.$queryRawUnsafe<{ val: bigint | number | string }[]>(
      `SELECT nextval('${seqName}') AS val`
    );
    if (rows?.[0]?.val !== undefined) {
      return Number(rows[0].val);
    }
  }
  const c = mockCount ? await mockCount() : 0;
  return fallbackStart + c;
}

export async function nextOrderNumber(
  tx: Prisma.TransactionClient,
  prefix: 'VB-ORD-2026' | 'VB-POS-2026' = 'VB-ORD-2026'
): Promise<string> {
  const n = await nextSeqVal(tx, 'seq_order_number', 421, () =>
    typeof tx.order?.count === 'function' ? tx.order.count() : Promise.resolve(0)
  );
  return `${prefix}-${String(n).padStart(4, '0')}`;
}

export async function nextPoNumber(tx: Prisma.TransactionClient): Promise<string> {
  const n = await nextSeqVal(tx, 'seq_po_number', 195, () =>
    typeof tx.purchaseOrder?.count === 'function' ? tx.purchaseOrder.count() : Promise.resolve(0)
  );
  return `VB-PO-2026-${String(n).padStart(4, '0')}`;
}

export async function nextGrnNumber(tx: Prisma.TransactionClient): Promise<string> {
  const n = await nextSeqVal(tx, 'seq_grn_short_number', 1, () =>
    typeof tx.goodsReceivedNote?.count === 'function'
      ? tx.goodsReceivedNote.count()
      : Promise.resolve(0)
  );
  return `GRN-${String(n).padStart(4, '0')}`;
}

export async function nextGlJournalNumber(tx: Prisma.TransactionClient): Promise<string> {
  const n = await nextSeqVal(tx, 'seq_gl_journal_entry', 1, () =>
    typeof (tx as unknown as { glJournalEntry?: { count?: () => Promise<number> } }).glJournalEntry
      ?.count === 'function'
      ? (tx as unknown as { glJournalEntry: { count: () => Promise<number> } }).glJournalEntry.count()
      : Promise.resolve(0)
  );
  return `JNL-2027-${String(n).padStart(4, '0')}`;
}

export async function nextGrnBatchCode(tx: Prisma.TransactionClient): Promise<string> {
  const n = await nextSeqVal(tx, 'seq_grn_batch', 12, () =>
    typeof tx.goodsReceivedNote?.count === 'function'
      ? tx.goodsReceivedNote.count()
      : Promise.resolve(0)
  );
  return `NKR-GRN-${String(n).padStart(2, '0')}`;
}

export async function nextDispatchNumber(tx: Prisma.TransactionClient): Promise<string> {
  const n = await nextSeqVal(tx, 'seq_dispatch_number', 303, () =>
    typeof tx.deliveryDispatch?.count === 'function'
      ? tx.deliveryDispatch.count()
      : Promise.resolve(0)
  );
  return `VB-DSP-2026-${String(n).padStart(4, '0')}`;
}

export async function nextReceiptNumber(tx: Prisma.TransactionClient): Promise<string> {
  const n = await nextSeqVal(tx, 'seq_payment_receipt', 1107, () =>
    typeof tx.paymentRecord?.count === 'function' ? tx.paymentRecord.count() : Promise.resolve(0)
  );
  return `VB-RCP-2026-${String(n).padStart(4, '0')}`;
}

export async function nextWastageCode(tx: Prisma.TransactionClient): Promise<string> {
  const n = await nextSeqVal(tx, 'seq_wastage_code', 45, () =>
    typeof tx.wastageAdjustment?.count === 'function'
      ? tx.wastageAdjustment.count()
      : Promise.resolve(0)
  );
  return `WST-2026-${String(n).padStart(3, '0')}`;
}

export async function nextProcessingRunCode(tx: Prisma.TransactionClient): Promise<string> {
  const n = await nextSeqVal(tx, 'seq_processing_run', 1208, () =>
    typeof tx.processingRun?.count === 'function' ? tx.processingRun.count() : Promise.resolve(0)
  );
  return `CUT-NKR-${String(n)}`;
}

export async function nextExpenseCode(tx: Prisma.TransactionClient): Promise<string> {
  const n = await nextSeqVal(tx, 'seq_expense_code', 314, () =>
    typeof tx.expenseRecord?.count === 'function' ? tx.expenseRecord.count() : Promise.resolve(0)
  );
  return `EXP-2026-${String(n).padStart(3, '0')}`;
}

export async function nextCustomerCode(tx: Prisma.TransactionClient): Promise<string> {
  const n = await nextSeqVal(tx, 'seq_customer_code', 101, () =>
    typeof tx.customer?.count === 'function' ? tx.customer.count() : Promise.resolve(0)
  );
  return `CLT-${String(n).padStart(3, '0')}`;
}

export async function nextSupplierCode(tx: Prisma.TransactionClient): Promise<string> {
  const n = await nextSeqVal(tx, 'seq_supplier_code', 101, () =>
    typeof tx.supplier?.count === 'function' ? tx.supplier.count() : Promise.resolve(0)
  );
  return `SUP-${String(n).padStart(3, '0')}`;
}

export async function nextRequisitionNumber(tx: Prisma.TransactionClient): Promise<string> {
  const n = await nextSeqVal(tx, 'seq_requisition_number', 100, () =>
    typeof tx.stockRequisition?.count === 'function'
      ? tx.stockRequisition.count()
      : Promise.resolve(0)
  );
  return `VB-REQ-2026-${String(n).padStart(4, '0')}`;
}

export async function nextMovementCode(tx: Prisma.TransactionClient): Promise<string> {
  const n = await nextSeqVal(tx, 'seq_movement_number', 100, () =>
    typeof tx.storeMovement?.count === 'function' ? tx.storeMovement.count() : Promise.resolve(0)
  );
  return `VB-MOV-2026-${String(n).padStart(4, '0')}`;
}

export async function nextProductionBatchCode(tx: Prisma.TransactionClient): Promise<string> {
  const n = await nextSeqVal(tx, 'seq_production_batch', 100, () =>
    typeof tx.stockBatch?.count === 'function' ? tx.stockBatch.count() : Promise.resolve(0)
  );
  return `PRD-2026-${String(n).padStart(4, '0')}`;
}

export async function nextSupplierInvoiceVoucher(tx: Prisma.TransactionClient): Promise<string> {
  const n = await nextSeqVal(
    tx,
    'seq_supplier_invoice',
    100,
    () => (typeof tx.supplierInvoice?.count === 'function' ? tx.supplierInvoice.count() : Promise.resolve(0))
  );
  return `VB-SINV-2026-${String(n).padStart(4, '0')}`;
}

export async function nextSupplierReturnNumber(tx: Prisma.TransactionClient): Promise<string> {
  const n = await nextSeqVal(
    tx,
    'seq_supplier_return',
    1,
    () =>
      typeof (tx as unknown as { supplierReturn?: { count?: () => Promise<number> } }).supplierReturn
        ?.count === 'function'
        ? (tx as unknown as { supplierReturn: { count: () => Promise<number> } }).supplierReturn.count()
        : Promise.resolve(0)
  );
  return `RTS-2027-${String(n).padStart(4, '0')}`;
}

export async function nextSupplierPaymentCode(tx: Prisma.TransactionClient): Promise<string> {
  const n = await nextSeqVal(
    tx,
    'seq_supplier_payment',
    100,
    () => (typeof tx.supplierPayment?.count === 'function' ? tx.supplierPayment.count() : Promise.resolve(0))
  );
  return `SPAY-2026-${String(n).padStart(4, '0')}`;
}

export async function nextCashTxCode(tx: Prisma.TransactionClient): Promise<string> {
  const n = await nextSeqVal(
    tx,
    'seq_cash_tx',
    100,
    () => (typeof tx.cashTransaction?.count === 'function' ? tx.cashTransaction.count() : Promise.resolve(0))
  );
  return `VB-CSH-2026-${String(n).padStart(4, '0')}`;
}

export async function nextClientDebtCode(tx: Prisma.TransactionClient): Promise<string> {
  const n = await nextSeqVal(
    tx,
    'seq_client_debt',
    100,
    () => (typeof tx.clientDebt?.count === 'function' ? tx.clientDebt.count() : Promise.resolve(0))
  );
  return `VB-DBT-2026-${String(n).padStart(4, '0')}`;
}

export async function nextButcherySaleCode(tx: Prisma.TransactionClient): Promise<string> {
  const n = await nextSeqVal(
    tx,
    'seq_butchery_sale',
    100,
    () => (typeof tx.butcheryDailySale?.count === 'function' ? tx.butcheryDailySale.count() : Promise.resolve(0))
  );
  return `VB-DSL-2026-${String(n).padStart(4, '0')}`;
}

export async function nextProductionRequestCode(tx: Prisma.TransactionClient): Promise<string> {
  const n = await nextSeqVal(
    tx,
    'seq_production_request',
    100,
    () =>
      typeof tx.productionStockRequest?.count === 'function'
        ? tx.productionStockRequest.count()
        : Promise.resolve(0)
  );
  return `VB-PRQ-2026-${String(n).padStart(4, '0')}`;
}

export async function nextButcheryPosReceipt(
  tx: Prisma.TransactionClient,
  branchPrefix: string,
  compactDate: string
): Promise<string> {
  const n = await nextSeqVal(
    tx,
    'seq_butchery_pos_receipt',
    1,
    () =>
      typeof tx.butcherySale?.count === 'function'
        ? tx.butcherySale.count({ where: { receiptNumber: { startsWith: `${branchPrefix}-${compactDate}-` } } })
        : Promise.resolve(0)
  );
  return `${branchPrefix}-${compactDate}-${String(n).padStart(4, '0')}`;
}

export async function nextButcheryLossCode(
  tx: Prisma.TransactionClient,
  branchPrefix: string,
  compactDate: string
): Promise<string> {
  const n = await nextSeqVal(
    tx,
    'seq_butchery_loss',
    1,
    () =>
      typeof tx.butcheryLossRecord?.count === 'function'
        ? tx.butcheryLossRecord.count()
        : Promise.resolve(0)
  );
  return `LOSS-${branchPrefix}-${compactDate}-${String(n).padStart(4, '0')}`;
}

export async function nextButcheryEodCode(
  tx: Prisma.TransactionClient,
  branchPrefix: string,
  compactDate: string
): Promise<string> {
  const n = await nextSeqVal(
    tx,
    'seq_butchery_eod',
    1,
    () =>
      typeof tx.butcheryEndOfDayCount?.count === 'function'
        ? tx.butcheryEndOfDayCount.count()
        : Promise.resolve(0)
  );
  return `EOD-${branchPrefix}-${compactDate}-${String(n).padStart(4, '0')}`;
}

export async function nextCarcassOrderCode(
  tx: Prisma.TransactionClient,
  compactDate: string
): Promise<string> {
  const prefix = `CARC-${compactDate}-`;
  const n = await nextSeqVal(
    tx,
    'seq_carcass_order',
    1,
    () =>
      typeof tx.butcheryCarcassOrder?.count === 'function'
        ? tx.butcheryCarcassOrder.count({ where: { orderCode: { startsWith: prefix } } })
        : Promise.resolve(0)
  );
  return `${prefix}${String(n).padStart(3, '0')}`;
}

export async function nextSalesInvoiceNumber(tx: Prisma.TransactionClient): Promise<string> {
  const n = await nextSeqVal(
    tx,
    'seq_sales_invoice',
    1001,
    () => (typeof tx.invoice?.count === 'function' ? tx.invoice.count() : Promise.resolve(1000))
  );
  return `INV-2026-${String(n).padStart(4, '0')}`;
}

export async function nextCreditNoteNumber(tx: Prisma.TransactionClient): Promise<string> {
  const n = await nextSeqVal(
    tx,
    'seq_credit_note',
    101,
    () => (typeof tx.creditNote?.count === 'function' ? tx.creditNote.count() : Promise.resolve(100))
  );
  return `CN-2026-${String(n).padStart(4, '0')}`;
}

export async function nextMoneyRequestNumber(tx: Prisma.TransactionClient): Promise<string> {
  const n = await nextSeqVal(
    tx,
    'seq_money_request',
    101,
    () => (typeof tx.moneyRequest?.count === 'function' ? tx.moneyRequest.count() : Promise.resolve(100))
  );
  return `MREQ-2026-${String(n).padStart(4, '0')}`;
}

export async function nextPaymentVoucherNumber(tx: Prisma.TransactionClient): Promise<string> {
  const n = await nextSeqVal(
    tx,
    'seq_payment_voucher',
    1,
    () =>
      typeof (tx as { paymentVoucher?: { count?: () => Promise<number> } }).paymentVoucher?.count === 'function'
        ? (tx as { paymentVoucher: { count: () => Promise<number> } }).paymentVoucher.count().then((c) => c + 1)
        : Promise.resolve(1)
  );
  return `PV-2027-${String(n).padStart(4, '0')}`;
}

export async function nextSupplyVendorCode(tx: Prisma.TransactionClient): Promise<string> {
  const n = await nextSeqVal(
    tx,
    'seq_supply_vendor',
    1,
    () =>
      typeof (tx as { supplyVendor?: { count?: () => Promise<number> } }).supplyVendor?.count === 'function'
        ? (tx as { supplyVendor: { count: () => Promise<number> } }).supplyVendor.count()
        : Promise.resolve(0)
  );
  return `SVND-${String(n).padStart(3, '0')}`;
}

export async function nextSupplyMovementCode(tx: Prisma.TransactionClient): Promise<string> {
  const n = await nextSeqVal(
    tx,
    'seq_supply_movement',
    1,
    () =>
      typeof (tx as { supplyStockMovement?: { count?: () => Promise<number> } }).supplyStockMovement?.count === 'function'
        ? (tx as { supplyStockMovement: { count: () => Promise<number> } }).supplyStockMovement.count()
        : Promise.resolve(0)
  );
  return `SMOV-2027-${String(n).padStart(4, '0')}`;
}

export async function nextSupplyEquipmentCode(tx: Prisma.TransactionClient): Promise<string> {
  const n = await nextSeqVal(
    tx,
    'seq_supply_equipment',
    1,
    () =>
      typeof (tx as { supplyEquipment?: { count?: () => Promise<number> } }).supplyEquipment?.count === 'function'
        ? (tx as { supplyEquipment: { count: () => Promise<number> } }).supplyEquipment.count()
        : Promise.resolve(0)
  );
  return `EQP-${String(n).padStart(3, '0')}`;
}

export async function nextSupplyReqNumber(tx: Prisma.TransactionClient): Promise<string> {
  const n = await nextSeqVal(
    tx,
    'seq_supply_req',
    1,
    () =>
      typeof (tx as { supplyRequisition?: { count?: () => Promise<number> } }).supplyRequisition?.count === 'function'
        ? (tx as { supplyRequisition: { count: () => Promise<number> } }).supplyRequisition.count()
        : Promise.resolve(0)
  );
  return `SREQ-2027-${String(n).padStart(4, '0')}`;
}

export async function nextSupplyLpoNumber(tx: Prisma.TransactionClient): Promise<string> {
  const n = await nextSeqVal(
    tx,
    'seq_supply_lpo',
    1,
    () =>
      typeof (tx as { supplyLpo?: { count?: () => Promise<number> } }).supplyLpo?.count === 'function'
        ? (tx as { supplyLpo: { count: () => Promise<number> } }).supplyLpo.count()
        : Promise.resolve(0)
  );
  return `SLPO-2027-${String(n).padStart(4, '0')}`;
}

export async function nextSupplyGrnNumber(tx: Prisma.TransactionClient): Promise<string> {
  const n = await nextSeqVal(
    tx,
    'seq_supply_grn',
    1,
    () =>
      typeof (tx as { supplyGrn?: { count?: () => Promise<number> } }).supplyGrn?.count === 'function'
        ? (tx as { supplyGrn: { count: () => Promise<number> } }).supplyGrn.count()
        : Promise.resolve(0)
  );
  return `SGRN-2027-${String(n).padStart(4, '0')}`;
}

export async function nextSupplyFuelCode(tx: Prisma.TransactionClient): Promise<string> {
  const n = await nextSeqVal(
    tx,
    'seq_supply_fuel',
    1,
    () =>
      typeof (tx as { supplyFuelLog?: { count?: () => Promise<number> } }).supplyFuelLog?.count === 'function'
        ? (tx as { supplyFuelLog: { count: () => Promise<number> } }).supplyFuelLog.count()
        : Promise.resolve(0)
  );
  return `FUEL-2027-${String(n).padStart(4, '0')}`;
}

export async function nextSupplyRepairCode(tx: Prisma.TransactionClient): Promise<string> {
  const n = await nextSeqVal(
    tx,
    'seq_supply_repair',
    1,
    () =>
      typeof (tx as { supplyRepairJob?: { count?: () => Promise<number> } }).supplyRepairJob?.count === 'function'
        ? (tx as { supplyRepairJob: { count: () => Promise<number> } }).supplyRepairJob.count()
        : Promise.resolve(0)
  );
  return `REP-2027-${String(n).padStart(4, '0')}`;
}

export async function nextSupplyVoucherNumber(tx: Prisma.TransactionClient): Promise<string> {
  const n = await nextSeqVal(
    tx,
    'seq_supply_voucher',
    1,
    () =>
      typeof (tx as { supplyPaymentVoucher?: { count?: () => Promise<number> } }).supplyPaymentVoucher?.count === 'function'
        ? (tx as { supplyPaymentVoucher: { count: () => Promise<number> } }).supplyPaymentVoucher.count()
        : Promise.resolve(0)
  );
  return `SPV-2027-${String(n).padStart(4, '0')}`;
}

export async function nextSupplyReceiptNumber(tx: Prisma.TransactionClient): Promise<string> {
  const n = await nextSeqVal(
    tx,
    'seq_supply_receipt',
    1,
    () =>
      typeof (tx as { supplyPaymentVoucher?: { count?: (args?: unknown) => Promise<number> } }).supplyPaymentVoucher?.count === 'function'
        ? (tx as { supplyPaymentVoucher: { count: (args?: unknown) => Promise<number> } }).supplyPaymentVoucher.count({ where: { receiptNumber: { not: null } } })
        : Promise.resolve(0)
  );
  return `SRCT-2027-${String(n).padStart(4, '0')}`;
}

/**
 * Locks relevant StockBatch rows FOR UPDATE in PostgreSQL transactions so
 * concurrent orders/wastage/processing cannot over-reserve or negative-deduct stock.
 * Gracefully no-ops inside unit test Prisma mocks without $queryRawUnsafe.
 */
export async function lockBatchesForUpdate(
  tx: Prisma.TransactionClient,
  opts: { productId?: string; batchId?: string; branchId?: string; locationStage?: string }
): Promise<void> {
  if (typeof (tx as { $queryRawUnsafe?: unknown }).$queryRawUnsafe !== 'function') {
    return;
  }
  if (opts.batchId) {
    await tx.$queryRawUnsafe(
      'SELECT "id" FROM "StockBatch" WHERE "id" = $1 FOR UPDATE',
      opts.batchId
    );
  } else if (opts.productId && opts.branchId) {
    await tx.$queryRawUnsafe(
      'SELECT "id" FROM "StockBatch" WHERE "branchId" = $1 AND "productId" = $2 AND "remainingKg" > 0 ORDER BY "expiryDate" ASC FOR UPDATE',
      opts.branchId,
      opts.productId
    );
  } else if (opts.productId && opts.locationStage) {
    await tx.$queryRawUnsafe(
      'SELECT "id" FROM "StockBatch" WHERE "productId" = $1 AND "locationStage" = $2 AND "remainingKg" > 0 ORDER BY "expiryDate" ASC FOR UPDATE',
      opts.productId,
      opts.locationStage
    );
  } else if (opts.productId) {
    await tx.$queryRawUnsafe(
      'SELECT "id" FROM "StockBatch" WHERE "productId" = $1 AND "remainingKg" > 0 ORDER BY "expiryDate" ASC FOR UPDATE',
      opts.productId
    );
  }
}

export type LockableTable =
  | 'CashAccount'
  | 'ClientDebt'
  | 'Customer'
  | 'PurchaseOrder'
  | 'GoodsReceivedNote'
  | 'PaymentVoucher'
  | 'SupplierInvoice'
  | 'StoreMovement'
  | 'ApprovalRequest'
  | 'ButcheryCarcassOrder'
  | 'Invoice'
  | 'MoneyRequest'
  | 'GlAccount'
  | 'StockBatch'
  | 'SupplyCategory'
  | 'SupplyItem'
  | 'SupplyVendor'
  | 'SupplyRequisition'
  | 'SupplyLpo'
  | 'SupplyGrn'
  | 'SupplyPaymentVoucher';

/**
 * Locks a single business row FOR UPDATE inside a PostgreSQL transaction using an allowlisted table name.
 * Gracefully no-ops inside unit test Prisma mocks without $queryRawUnsafe.
 */
export async function lockRowForUpdate(
  tx: Prisma.TransactionClient,
  table: LockableTable,
  id: string
): Promise<void> {
  if (typeof (tx as { $queryRawUnsafe?: unknown }).$queryRawUnsafe !== 'function') {
    return;
  }
  await tx.$queryRawUnsafe(`SELECT "id" FROM "${table}" WHERE "id" = $1 FOR UPDATE`, id);
}

