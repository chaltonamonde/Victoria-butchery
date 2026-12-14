-- Butchery Subsystem Phase 3: Hotel & Gilgil Carcass Orders (100% Additive)

DO $$ BEGIN
  CREATE TYPE "ButcheryCarcassDestinationType" AS ENUM ('HOTEL_CLIENT', 'GILGIL_MAIN_BUTCHERY');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "ButcheryCarcassOrderStatus" AS ENUM ('REQUESTED', 'APPROVED', 'WEIGHED_DISPATCHED', 'DELIVERED', 'CANCELLED');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

CREATE TABLE IF NOT EXISTS "ButcheryCarcassOrder" (
  "id" TEXT NOT NULL,
  "orderCode" TEXT NOT NULL,
  "destinationType" "ButcheryCarcassDestinationType" NOT NULL,
  "status" "ButcheryCarcassOrderStatus" NOT NULL DEFAULT 'REQUESTED',
  "branchId" TEXT NOT NULL,
  "customerId" TEXT,
  "customerName" TEXT,
  "carcassProductId" TEXT NOT NULL,
  "carcassProductName" TEXT NOT NULL,
  "carcassSku" TEXT NOT NULL,
  "carcassCount" INTEGER NOT NULL,
  "estimatedWeightKg" DECIMAL(12,3) NOT NULL,
  "actualWeightKg" DECIMAL(12,3),
  "pricePerKgKes" DECIMAL(14,2) NOT NULL,
  "estimatedTotalKes" DECIMAL(14,2) NOT NULL,
  "actualTotalKes" DECIMAL(14,2),
  "paymentMethod" "ButcheryPaymentMethod" NOT NULL DEFAULT 'CREDIT',
  "requestedDeliveryDate" TIMESTAMP(3) NOT NULL,
  "vehicleReg" TEXT,
  "driverName" TEXT,
  "notes" TEXT,
  "rejectionReason" TEXT,
  "requestedById" TEXT NOT NULL,
  "requestedByName" TEXT NOT NULL,
  "approvedByName" TEXT,
  "approvedAt" TIMESTAMP(3),
  "dispatchedByName" TEXT,
  "dispatchedAt" TIMESTAMP(3),
  "deliveredByName" TEXT,
  "deliveredAt" TIMESTAMP(3),
  "linkedDebtId" TEXT,
  "linkedStockBatchId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "ButcheryCarcassOrder_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ButcheryCarcassOrder_orderCode_key" ON "ButcheryCarcassOrder"("orderCode");
CREATE INDEX IF NOT EXISTS "ButcheryCarcassOrder_branchId_status_requestedDeliveryDate_idx" ON "ButcheryCarcassOrder"("branchId", "status", "requestedDeliveryDate");
CREATE INDEX IF NOT EXISTS "ButcheryCarcassOrder_customerId_status_idx" ON "ButcheryCarcassOrder"("customerId", "status");

DO $$ BEGIN
  ALTER TABLE "ButcheryCarcassOrder" ADD CONSTRAINT "ButcheryCarcassOrder_branchId_fkey"
    FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "ButcheryCarcassOrder" ADD CONSTRAINT "ButcheryCarcassOrder_customerId_fkey"
    FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "ButcheryCarcassOrder" ADD CONSTRAINT "ButcheryCarcassOrder_carcassProductId_fkey"
    FOREIGN KEY ("carcassProductId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

