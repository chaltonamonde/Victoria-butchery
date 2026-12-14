-- Butchery Subsystem Phase 2: Fast POS Sales, Branch Stock Losses & End-of-Day Counts (100% Additive)

DO $$ BEGIN
  CREATE TYPE "ButcheryPaymentMethod" AS ENUM ('CASH', 'MPESA', 'CREDIT', 'SPLIT');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "ButcheryLossReason" AS ENUM ('TRIM_BONE', 'SHRINKAGE', 'SPOILAGE', 'SPILLAGE', 'OTHER');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "ButcherySaleSyncState" AS ENUM ('SYNCED_LIVE', 'SYNCED_OFFLINE');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

CREATE TABLE IF NOT EXISTS "ButcherySale" (
  "id" TEXT NOT NULL,
  "receiptNumber" TEXT NOT NULL,
  "clientReceiptId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "soldById" TEXT NOT NULL,
  "soldByName" TEXT NOT NULL,
  "soldByRole" "Role" NOT NULL,
  "customerId" TEXT,
  "customerName" TEXT,
  "paymentMethod" "ButcheryPaymentMethod" NOT NULL,
  "cashKes" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "mpesaKes" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "creditKes" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "totalKes" DECIMAL(14,2) NOT NULL,
  "estimatedCogsKes" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "totalWeightKg" DECIMAL(12,3) NOT NULL DEFAULT 0,
  "mpesaReceiptCode" TEXT,
  "mpesaPhone" TEXT,
  "syncState" "ButcherySaleSyncState" NOT NULL DEFAULT 'SYNCED_LIVE',
  "offlineCreatedAt" TIMESTAMP(3),
  "notes" TEXT,
  "soldAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "ButcherySale_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ButcherySale_receiptNumber_key" ON "ButcherySale"("receiptNumber");
CREATE UNIQUE INDEX IF NOT EXISTS "ButcherySale_clientReceiptId_key" ON "ButcherySale"("clientReceiptId");
CREATE INDEX IF NOT EXISTS "ButcherySale_branchId_soldAt_idx" ON "ButcherySale"("branchId", "soldAt");
CREATE INDEX IF NOT EXISTS "ButcherySale_customerId_soldAt_idx" ON "ButcherySale"("customerId", "soldAt");
CREATE INDEX IF NOT EXISTS "ButcherySale_paymentMethod_soldAt_idx" ON "ButcherySale"("paymentMethod", "soldAt");

DO $$ BEGIN
  ALTER TABLE "ButcherySale" ADD CONSTRAINT "ButcherySale_branchId_fkey"
    FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "ButcherySale" ADD CONSTRAINT "ButcherySale_soldById_fkey"
    FOREIGN KEY ("soldById") REFERENCES "StaffUser"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "ButcherySale" ADD CONSTRAINT "ButcherySale_customerId_fkey"
    FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE TABLE IF NOT EXISTS "ButcherySaleItem" (
  "id" TEXT NOT NULL,
  "saleId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "productName" TEXT NOT NULL,
  "sku" TEXT NOT NULL,
  "category" "ProductCategory" NOT NULL,
  "unit" "SellingUnit" NOT NULL,
  "quantity" DECIMAL(12,3) NOT NULL,
  "weightKg" DECIMAL(12,3) NOT NULL,
  "unitPriceKes" DECIMAL(14,2) NOT NULL,
  "lineTotalKes" DECIMAL(14,2) NOT NULL,
  "unitCostKes" DECIMAL(14,2) NOT NULL,
  "lineCostKes" DECIMAL(14,2) NOT NULL,
  "scaleMeasured" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "ButcherySaleItem_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "ButcherySaleItem_saleId_idx" ON "ButcherySaleItem"("saleId");
CREATE INDEX IF NOT EXISTS "ButcherySaleItem_productId_createdAt_idx" ON "ButcherySaleItem"("productId", "createdAt");

DO $$ BEGIN
  ALTER TABLE "ButcherySaleItem" ADD CONSTRAINT "ButcherySaleItem_saleId_fkey"
    FOREIGN KEY ("saleId") REFERENCES "ButcherySale"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "ButcherySaleItem" ADD CONSTRAINT "ButcherySaleItem_productId_fkey"
    FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE TABLE IF NOT EXISTS "ButcheryLossRecord" (
  "id" TEXT NOT NULL,
  "lossCode" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "batchId" TEXT,
  "reason" "ButcheryLossReason" NOT NULL,
  "quantity" DECIMAL(12,3) NOT NULL,
  "unit" "SellingUnit" NOT NULL,
  "weightKg" DECIMAL(12,3) NOT NULL,
  "estimatedLossKes" DECIMAL(14,2) NOT NULL,
  "notes" TEXT,
  "recordedById" TEXT NOT NULL,
  "recordedByName" TEXT NOT NULL,
  "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "ButcheryLossRecord_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ButcheryLossRecord_lossCode_key" ON "ButcheryLossRecord"("lossCode");
CREATE INDEX IF NOT EXISTS "ButcheryLossRecord_branchId_recordedAt_idx" ON "ButcheryLossRecord"("branchId", "recordedAt");
CREATE INDEX IF NOT EXISTS "ButcheryLossRecord_productId_recordedAt_idx" ON "ButcheryLossRecord"("productId", "recordedAt");

DO $$ BEGIN
  ALTER TABLE "ButcheryLossRecord" ADD CONSTRAINT "ButcheryLossRecord_branchId_fkey"
    FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "ButcheryLossRecord" ADD CONSTRAINT "ButcheryLossRecord_productId_fkey"
    FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "ButcheryLossRecord" ADD CONSTRAINT "ButcheryLossRecord_batchId_fkey"
    FOREIGN KEY ("batchId") REFERENCES "StockBatch"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE TABLE IF NOT EXISTS "ButcheryEndOfDayCount" (
  "id" TEXT NOT NULL,
  "countCode" TEXT NOT NULL,
  "countDateKey" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "expectedTotalKg" DECIMAL(12,3) NOT NULL,
  "physicalTotalKg" DECIMAL(12,3) NOT NULL,
  "varianceTotalKg" DECIMAL(12,3) NOT NULL,
  "varianceValueKes" DECIMAL(14,2) NOT NULL,
  "reconciledStock" BOOLEAN NOT NULL DEFAULT false,
  "notes" TEXT,
  "countedById" TEXT NOT NULL,
  "countedByName" TEXT NOT NULL,
  "countedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "ButcheryEndOfDayCount_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ButcheryEndOfDayCount_countCode_key" ON "ButcheryEndOfDayCount"("countCode");
CREATE INDEX IF NOT EXISTS "ButcheryEndOfDayCount_branchId_countDateKey_idx" ON "ButcheryEndOfDayCount"("branchId", "countDateKey");

DO $$ BEGIN
  ALTER TABLE "ButcheryEndOfDayCount" ADD CONSTRAINT "ButcheryEndOfDayCount_branchId_fkey"
    FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE TABLE IF NOT EXISTS "ButcheryEndOfDayCountLine" (
  "id" TEXT NOT NULL,
  "countId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "productName" TEXT NOT NULL,
  "unit" "SellingUnit" NOT NULL,
  "expectedQty" DECIMAL(12,3) NOT NULL,
  "physicalQty" DECIMAL(12,3) NOT NULL,
  "expectedWeightKg" DECIMAL(12,3) NOT NULL,
  "physicalWeightKg" DECIMAL(12,3) NOT NULL,
  "varianceWeightKg" DECIMAL(12,3) NOT NULL,
  "varianceValueKes" DECIMAL(14,2) NOT NULL,
  "notes" TEXT,

  CONSTRAINT "ButcheryEndOfDayCountLine_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "ButcheryEndOfDayCountLine_countId_idx" ON "ButcheryEndOfDayCountLine"("countId");

DO $$ BEGIN
  ALTER TABLE "ButcheryEndOfDayCountLine" ADD CONSTRAINT "ButcheryEndOfDayCountLine_countId_fkey"
    FOREIGN KEY ("countId") REFERENCES "ButcheryEndOfDayCount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "ButcheryEndOfDayCountLine" ADD CONSTRAINT "ButcheryEndOfDayCountLine_productId_fkey"
    FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

