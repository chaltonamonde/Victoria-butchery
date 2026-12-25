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
  const n = await nextSeqVal(tx, 'seq_order_number', 421, () => tx.order.count());
  return `${prefix}-${String(n).padStart(4, '0')}`;
}

export async function nextPoNumber(tx: Prisma.TransactionClient): Promise<string> {
  const n = await nextSeqVal(tx, 'seq_po_number', 195, () => tx.purchaseOrder.count());
  return `VB-PO-2026-${String(n).padStart(4, '0')}`;
}

export async function nextGrnNumber(tx: Prisma.TransactionClient): Promise<string> {
  const n = await nextSeqVal(tx, 'seq_grn_number', 813, () => tx.goodsReceivedNote.count());
  return `VB-GRN-2026-${String(n).padStart(4, '0')}`;
}

export async function nextGrnBatchCode(tx: Prisma.TransactionClient): Promise<string> {
  const n = await nextSeqVal(tx, 'seq_grn_batch', 12, () => tx.goodsReceivedNote.count());
  return `NKR-GRN-${String(n).padStart(2, '0')}`;
}

export async function nextDispatchNumber(tx: Prisma.TransactionClient): Promise<string> {
  const n = await nextSeqVal(tx, 'seq_dispatch_number', 303, () => tx.deliveryDispatch.count());
  return `VB-DSP-2026-${String(n).padStart(4, '0')}`;
}

export async function nextReceiptNumber(tx: Prisma.TransactionClient): Promise<string> {
  const n = await nextSeqVal(tx, 'seq_payment_receipt', 1107, () => tx.paymentRecord.count());
  return `VB-RCP-2026-${String(n).padStart(4, '0')}`;
}

export async function nextWastageCode(tx: Prisma.TransactionClient): Promise<string> {
  const n = await nextSeqVal(tx, 'seq_wastage_code', 45, () => tx.wastageAdjustment.count());
  return `WST-2026-${String(n).padStart(3, '0')}`;
}

export async function nextProcessingRunCode(tx: Prisma.TransactionClient): Promise<string> {
  const n = await nextSeqVal(tx, 'seq_processing_run', 1208, () => tx.processingRun.count());
  return `CUT-NKR-${String(n)}`;
}

export async function nextExpenseCode(tx: Prisma.TransactionClient): Promise<string> {
  const n = await nextSeqVal(tx, 'seq_expense_code', 314, () => tx.expenseRecord.count());
  return `EXP-2026-${String(n).padStart(3, '0')}`;
}

export async function nextCustomerCode(tx: Prisma.TransactionClient): Promise<string> {
  const n = await nextSeqVal(tx, 'seq_customer_code', 101, () => tx.customer.count());
  return `CLT-${String(n).padStart(3, '0')}`;
}

export async function nextSupplierCode(tx: Prisma.TransactionClient): Promise<string> {
  const n = await nextSeqVal(tx, 'seq_supplier_code', 101, () => tx.supplier.count());
  return `SUP-${String(n).padStart(3, '0')}`;
}

export async function nextRequisitionNumber(tx: Prisma.TransactionClient): Promise<string> {
  const n = await nextSeqVal(tx, 'seq_requisition_number', 100, () => tx.stockRequisition.count());
  return `VB-REQ-2026-${String(n).padStart(4, '0')}`;
}

export async function nextMovementCode(tx: Prisma.TransactionClient): Promise<string> {
  const n = await nextSeqVal(tx, 'seq_movement_number', 100, () => tx.storeMovement.count());
  return `VB-MOV-2026-${String(n).padStart(4, '0')}`;
}

export async function nextProductionBatchCode(tx: Prisma.TransactionClient): Promise<string> {
  const n = await nextSeqVal(tx, 'seq_production_batch', 100, () => tx.stockBatch.count());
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

/**
 * Locks relevant StockBatch rows FOR UPDATE in PostgreSQL transactions so
 * concurrent orders/wastage/processing cannot over-reserve or negative-deduct stock.
 * Gracefully no-ops inside unit test Prisma mocks without $queryRawUnsafe.
 */
export async function lockBatchesForUpdate(
  tx: Prisma.TransactionClient,
  opts: { productId?: string; batchId?: string }
): Promise<void> {
  if (typeof (tx as { $queryRawUnsafe?: unknown }).$queryRawUnsafe !== 'function') {
    return;
  }
  if (opts.batchId) {
    await tx.$queryRawUnsafe(
      'SELECT "id" FROM "StockBatch" WHERE "id" = $1 FOR UPDATE',
      opts.batchId
    );
  } else if (opts.productId) {
    await tx.$queryRawUnsafe(
      'SELECT "id" FROM "StockBatch" WHERE "productId" = $1 AND "remainingKg" > 0 ORDER BY "expiryDate" ASC FOR UPDATE',
      opts.productId
    );
  }
}

