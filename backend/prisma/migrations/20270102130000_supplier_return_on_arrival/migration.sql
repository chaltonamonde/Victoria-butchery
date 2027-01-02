-- Additive migration: Store Manager Return-to-Supplier on Arrival Inspection (Spoilt / Bad Goods)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'SupplierReturnReason') THEN
    CREATE TYPE "SupplierReturnReason" AS ENUM (
      'SPOILT_BAD',
      'FAILED_VET_INSPECTION',
      'HIGH_TEMPERATURE',
      'CONTAMINATED_DAMAGED',
      'EXPIRED_OFF_SPEC'
    );
  END IF;
END $$;

CREATE SEQUENCE IF NOT EXISTS seq_supplier_return START WITH 1 INCREMENT BY 1;

CREATE TABLE IF NOT EXISTS "SupplierReturn" (
  "id" TEXT NOT NULL,
  "returnNumber" TEXT NOT NULL,
  "deliveryNoteNumber" TEXT NOT NULL DEFAULT '',
  "returnDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "tempAtInspectionC" DECIMAL(5,2) NOT NULL DEFAULT 1.7,
  "inspectionReason" "SupplierReturnReason" NOT NULL DEFAULT 'SPOILT_BAD',
  "conditionNotes" TEXT NOT NULL,
  "totalReturnedKg" DECIMAL(12,3) NOT NULL,
  "totalReturnedPieces" INTEGER NOT NULL DEFAULT 0,
  "estimatedValueKes" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "returnedById" TEXT NOT NULL,
  "returnedByName" TEXT NOT NULL,
  "returnedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "poId" TEXT NOT NULL,
  "supplierId" TEXT NOT NULL,
  "grnId" TEXT,
  "branchId" TEXT,
  CONSTRAINT "SupplierReturn_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "SupplierReturn_returnNumber_key" ON "SupplierReturn"("returnNumber");
CREATE INDEX IF NOT EXISTS "SupplierReturn_poId_returnedAt_idx" ON "SupplierReturn"("poId", "returnedAt");
CREATE INDEX IF NOT EXISTS "SupplierReturn_supplierId_returnedAt_idx" ON "SupplierReturn"("supplierId", "returnedAt");
CREATE INDEX IF NOT EXISTS "SupplierReturn_grnId_idx" ON "SupplierReturn"("grnId");

CREATE TABLE IF NOT EXISTS "SupplierReturnLine" (
  "id" TEXT NOT NULL,
  "supplierReturnId" TEXT NOT NULL,
  "poItemId" TEXT,
  "productId" TEXT NOT NULL,
  "returnedKg" DECIMAL(12,3) NOT NULL,
  "returnedPieces" INTEGER NOT NULL DEFAULT 0,
  "unitCostPerKg" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "lineValueKes" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "itemConditionNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SupplierReturnLine_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "SupplierReturnLine_supplierReturnId_idx" ON "SupplierReturnLine"("supplierReturnId");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'SupplierReturn_poId_fkey') THEN
    ALTER TABLE "SupplierReturn"
      ADD CONSTRAINT "SupplierReturn_poId_fkey"
      FOREIGN KEY ("poId") REFERENCES "PurchaseOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'SupplierReturn_supplierId_fkey') THEN
    ALTER TABLE "SupplierReturn"
      ADD CONSTRAINT "SupplierReturn_supplierId_fkey"
      FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'SupplierReturn_grnId_fkey') THEN
    ALTER TABLE "SupplierReturn"
      ADD CONSTRAINT "SupplierReturn_grnId_fkey"
      FOREIGN KEY ("grnId") REFERENCES "GoodsReceivedNote"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'SupplierReturnLine_supplierReturnId_fkey') THEN
    ALTER TABLE "SupplierReturnLine"
      ADD CONSTRAINT "SupplierReturnLine_supplierReturnId_fkey"
      FOREIGN KEY ("supplierReturnId") REFERENCES "SupplierReturn"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'SupplierReturnLine_productId_fkey') THEN
    ALTER TABLE "SupplierReturnLine"
      ADD CONSTRAINT "SupplierReturnLine_productId_fkey"
      FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

