-- Additive migration: combined multi-item sheets across Store Requisitions, LPOs, GRNs, Invoices & Vouchers

ALTER TABLE "PurchaseOrder"
  ADD COLUMN IF NOT EXISTS "requisitionIds" JSONB;

CREATE TABLE IF NOT EXISTS "GoodsReceivedNoteLine" (
  "id" TEXT NOT NULL,
  "grnId" TEXT NOT NULL,
  "poItemId" TEXT,
  "productId" TEXT NOT NULL,
  "orderedKg" DECIMAL(12,3) NOT NULL DEFAULT 0,
  "receivedKg" DECIMAL(12,3) NOT NULL,
  "acceptedKg" DECIMAL(12,3) NOT NULL,
  "rejectedKg" DECIMAL(12,3) NOT NULL DEFAULT 0,
  "unitCostPerKg" DECIMAL(14,2) NOT NULL,
  "lineValueKes" DECIMAL(14,2) NOT NULL,
  "batchCode" TEXT,
  "stockBatchId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "GoodsReceivedNoteLine_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "GoodsReceivedNoteLine_grnId_idx" ON "GoodsReceivedNoteLine"("grnId");
CREATE INDEX IF NOT EXISTS "GoodsReceivedNoteLine_poItemId_idx" ON "GoodsReceivedNoteLine"("poItemId");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'GoodsReceivedNoteLine_grnId_fkey') THEN
    ALTER TABLE "GoodsReceivedNoteLine"
      ADD CONSTRAINT "GoodsReceivedNoteLine_grnId_fkey"
      FOREIGN KEY ("grnId") REFERENCES "GoodsReceivedNote"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'GoodsReceivedNoteLine_poItemId_fkey') THEN
    ALTER TABLE "GoodsReceivedNoteLine"
      ADD CONSTRAINT "GoodsReceivedNoteLine_poItemId_fkey"
      FOREIGN KEY ("poItemId") REFERENCES "PurchaseOrderItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'GoodsReceivedNoteLine_productId_fkey') THEN
    ALTER TABLE "GoodsReceivedNoteLine"
      ADD CONSTRAINT "GoodsReceivedNoteLine_productId_fkey"
      FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

