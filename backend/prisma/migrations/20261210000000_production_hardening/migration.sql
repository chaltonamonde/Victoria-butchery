-- AlterEnum
ALTER TYPE "PurchaseOrderStatus" ADD VALUE IF NOT EXISTS 'PARTIALLY_RECEIVED';

-- AlterEnum
ALTER TYPE "ApprovalType" ADD VALUE IF NOT EXISTS 'STOCK_RECONCILE_GAIN';

-- AlterEnum
ALTER TYPE "LedgerEntryType" ADD VALUE IF NOT EXISTS 'WASTAGE_WRITE_OFF';
ALTER TYPE "LedgerEntryType" ADD VALUE IF NOT EXISTS 'STOCK_RECONCILIATION_GAIN';
ALTER TYPE "LedgerEntryType" ADD VALUE IF NOT EXISTS 'STOCK_RECONCILIATION_LOSS';

-- AlterTable: Order actual COGS tracking
ALTER TABLE "Order" ADD COLUMN "actualCogsKes" DECIMAL(14,2);

-- AlterTable: PurchaseOrderItem partial-receipt tracking
ALTER TABLE "PurchaseOrderItem" ADD COLUMN "receivedKg" DECIMAL(12,3) NOT NULL DEFAULT 0;

-- Backfill already-received PO items cleanly
UPDATE "PurchaseOrderItem"
SET "receivedKg" = "orderedKg"
WHERE EXISTS (
  SELECT 1 FROM "PurchaseOrder" po
  WHERE po."id" = "PurchaseOrderItem"."poId" AND po."status" = 'RECEIVED'
);

-- AlterTable: GoodsReceivedNote optional poItemId link
ALTER TABLE "GoodsReceivedNote" ADD COLUMN "poItemId" TEXT;

-- AlterTable: ApprovalRequest metadata JSON for structured approvals (e.g. upward stock reconciliation)
ALTER TABLE "ApprovalRequest" ADD COLUMN "metadata" JSONB;

-- CreateTable: DB-backed RateLimitBucket for serverless-safe login & PIN throttling
CREATE TABLE "RateLimitBucket" (
    "key" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "resetAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RateLimitBucket_pkey" PRIMARY KEY ("key")
);

-- CreateIndex: Prevent duplicate dispatch per order & duplicate external payment references
CREATE UNIQUE INDEX "DeliveryDispatch_orderId_key" ON "DeliveryDispatch"("orderId");
CREATE UNIQUE INDEX "PaymentRecord_method_referenceCode_key" ON "PaymentRecord"("method", "referenceCode");

-- AddForeignKey
ALTER TABLE "GoodsReceivedNote"
  ADD CONSTRAINT "GoodsReceivedNote_poItemId_fkey"
  FOREIGN KEY ("poItemId") REFERENCES "PurchaseOrderItem"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

-- Add CHECK constraints on physical stock quantities
ALTER TABLE "StockBatch"
  ADD CONSTRAINT "StockBatch_remaining_nonneg" CHECK ("remainingKg" >= 0),
  ADD CONSTRAINT "StockBatch_reserved_nonneg" CHECK ("reservedKg" >= 0),
  ADD CONSTRAINT "StockBatch_reserved_lte_remaining" CHECK ("reservedKg" <= "remainingKg");

-- Create atomic sequences replacing count()-based ID generation
CREATE SEQUENCE IF NOT EXISTS "seq_order_number";
CREATE SEQUENCE IF NOT EXISTS "seq_po_number";
CREATE SEQUENCE IF NOT EXISTS "seq_grn_number";
CREATE SEQUENCE IF NOT EXISTS "seq_grn_batch";
CREATE SEQUENCE IF NOT EXISTS "seq_dispatch_number";
CREATE SEQUENCE IF NOT EXISTS "seq_payment_receipt";
CREATE SEQUENCE IF NOT EXISTS "seq_wastage_code";
CREATE SEQUENCE IF NOT EXISTS "seq_processing_run";
CREATE SEQUENCE IF NOT EXISTS "seq_expense_code";
CREATE SEQUENCE IF NOT EXISTS "seq_customer_code";
CREATE SEQUENCE IF NOT EXISTS "seq_supplier_code";

-- Initialize each sequence safely past existing max suffixes and seed baseline floors
DO $$
DECLARE
  v_max bigint;
BEGIN
  SELECT COALESCE(MAX(NULLIF(regexp_replace("orderNumber", '^.*-(\d+)$', '\1'), '')::bigint), 420) INTO v_max FROM "Order";
  PERFORM setval('seq_order_number', GREATEST(421, v_max + 1), false);

  SELECT COALESCE(MAX(NULLIF(regexp_replace("poNumber", '^.*-(\d+)$', '\1'), '')::bigint), 194) INTO v_max FROM "PurchaseOrder";
  PERFORM setval('seq_po_number', GREATEST(195, v_max + 1), false);

  SELECT COALESCE(MAX(NULLIF(regexp_replace("grnNumber", '^.*-(\d+)$', '\1'), '')::bigint), 812) INTO v_max FROM "GoodsReceivedNote";
  PERFORM setval('seq_grn_number', GREATEST(813, v_max + 1), false);

  SELECT COALESCE(MAX(NULLIF(regexp_replace("batchCode", '^NKR-GRN-(\d+)$', '\1'), '')::bigint), 11) INTO v_max FROM "StockBatch" WHERE "batchCode" ~ '^NKR-GRN-\d+$';
  PERFORM setval('seq_grn_batch', GREATEST(12, v_max + 1), false);

  SELECT COALESCE(MAX(NULLIF(regexp_replace("dispatchNumber", '^.*-(\d+)$', '\1'), '')::bigint), 302) INTO v_max FROM "DeliveryDispatch";
  PERFORM setval('seq_dispatch_number', GREATEST(303, v_max + 1), false);

  SELECT COALESCE(MAX(NULLIF(regexp_replace("receiptNumber", '^.*-(\d+)$', '\1'), '')::bigint), 1106) INTO v_max FROM "PaymentRecord";
  PERFORM setval('seq_payment_receipt', GREATEST(1107, v_max + 1), false);

  SELECT COALESCE(MAX(NULLIF(regexp_replace("code", '^.*-(\d+)$', '\1'), '')::bigint), 44) INTO v_max FROM "WastageAdjustment";
  PERFORM setval('seq_wastage_code', GREATEST(45, v_max + 1), false);

  SELECT COALESCE(MAX(NULLIF(regexp_replace("runCode", '^.*-(\d+)$', '\1'), '')::bigint), 1207) INTO v_max FROM "ProcessingRun";
  PERFORM setval('seq_processing_run', GREATEST(1208, v_max + 1), false);

  SELECT COALESCE(MAX(NULLIF(regexp_replace("code", '^.*-(\d+)$', '\1'), '')::bigint), 313) INTO v_max FROM "ExpenseRecord";
  PERFORM setval('seq_expense_code', GREATEST(314, v_max + 1), false);

  SELECT COALESCE(MAX(NULLIF(regexp_replace("code", '^CLT-(\d+)$', '\1'), '')::bigint), 100) INTO v_max FROM "Customer" WHERE "code" ~ '^CLT-\d+$';
  PERFORM setval('seq_customer_code', GREATEST(101, v_max + 1), false);

  SELECT COALESCE(MAX(NULLIF(regexp_replace("code", '^SUP-(\d+)$', '\1'), '')::bigint), 100) INTO v_max FROM "Supplier" WHERE "code" ~ '^SUP-\d+$';
  PERFORM setval('seq_supplier_code', GREATEST(101, v_max + 1), false);
END $$;

