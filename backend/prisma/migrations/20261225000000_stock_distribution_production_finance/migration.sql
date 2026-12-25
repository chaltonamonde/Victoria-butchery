-- Phase 2: Store Distribution (A1-A3), Production Requests & Returns (B1-B5), Finance User Capabilities (C1-C6)
-- Purely additive schema changes + safe idempotent backfill (ZERO tables/columns dropped, ZERO real data deleted).

-- 1. Extend existing StoreMovementType enum additively
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_enum e JOIN pg_type t ON e.enumtypid = t.oid
    WHERE t.typname = 'StoreMovementType' AND e.enumlabel = 'STORE_TO_BUTCHERY'
  ) THEN
    ALTER TYPE "StoreMovementType" ADD VALUE 'STORE_TO_BUTCHERY';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_enum e JOIN pg_type t ON e.enumtypid = t.oid
    WHERE t.typname = 'StoreMovementType' AND e.enumlabel = 'STORE_TO_ORDER'
  ) THEN
    ALTER TYPE "StoreMovementType" ADD VALUE 'STORE_TO_ORDER';
  END IF;
END $$;

-- 2. Create new enums idempotently
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ProductionRequestStatus') THEN
    CREATE TYPE "ProductionRequestStatus" AS ENUM (
      'DRAFT',
      'PENDING_STORE_REVIEW',
      'SENT_BACK_TO_PRODUCTION',
      'APPROVED',
      'PARTIALLY_FULFILLED',
      'FULFILLED',
      'REJECTED'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ProductionReturnReason') THEN
    CREATE TYPE "ProductionReturnReason" AS ENUM (
      'EXCESS_UNUSED',
      'FINISHED_GOODS',
      'DAMAGED',
      'SPOILED'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ReturnInspectionOutcome') THEN
    CREATE TYPE "ReturnInspectionOutcome" AS ENUM (
      'RESTOCK_USABLE',
      'WRITE_OFF_LOSS',
      'PARTIAL_SPLIT'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'FinancialPeriodType') THEN
    CREATE TYPE "FinancialPeriodType" AS ENUM ('MONTHLY', 'ANNUAL');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'FinancialPeriodStatus') THEN
    CREATE TYPE "FinancialPeriodStatus" AS ENUM ('OPEN', 'CLOSED');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'PriceChangeType') THEN
    CREATE TYPE "PriceChangeType" AS ENUM (
      'STANDARD_COST',
      'TIER_INTERNAL_BRANCH',
      'TIER_KEY_SUPERMARKET',
      'TIER_CORPORATE_HOTEL',
      'TIER_SMALL_BUTCHERY',
      'RETAIL_PRICE',
      'MANUAL_RECIPE_COST'
    );
  END IF;
END $$;

-- 3. Additive columns on StoreMovement
ALTER TABLE "StoreMovement"
  ADD COLUMN IF NOT EXISTS "productionRequestId" TEXT,
  ADD COLUMN IF NOT EXISTS "deductedOnDispatch" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "returnReason" "ProductionReturnReason",
  ADD COLUMN IF NOT EXISTS "inspectionOutcome" "ReturnInspectionOutcome",
  ADD COLUMN IF NOT EXISTS "usableKg" DECIMAL(12,3),
  ADD COLUMN IF NOT EXISTS "lossKg" DECIMAL(12,3),
  ADD COLUMN IF NOT EXISTS "inspectionNotes" TEXT,
  ADD COLUMN IF NOT EXISTS "inspectedById" TEXT,
  ADD COLUMN IF NOT EXISTS "inspectedByName" TEXT,
  ADD COLUMN IF NOT EXISTS "inspectedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "linkedWastageId" TEXT,
  ADD COLUMN IF NOT EXISTS "receiverPhone" TEXT;

CREATE INDEX IF NOT EXISTS "StoreMovement_productionRequestId_idx" ON "StoreMovement"("productionRequestId");
CREATE INDEX IF NOT EXISTS "StoreMovement_targetOrderId_idx" ON "StoreMovement"("targetOrderId");
CREATE INDEX IF NOT EXISTS "StoreMovement_targetBranchId_status_idx" ON "StoreMovement"("targetBranchId", "status");

-- 4. Additive column on CashTransaction
ALTER TABLE "CashTransaction"
  ADD COLUMN IF NOT EXISTS "transactionDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

UPDATE "CashTransaction"
SET "transactionDate" = "createdAt"
WHERE "transactionDate" IS NULL OR "transactionDate" > "createdAt" + INTERVAL '5 minutes';

CREATE INDEX IF NOT EXISTS "CashTransaction_category_transactionDate_idx"
  ON "CashTransaction"("category", "transactionDate");

-- 5. New table: ProductionStockRequest + sequence
CREATE SEQUENCE IF NOT EXISTS seq_production_request START WITH 100;
CREATE TABLE IF NOT EXISTS "ProductionStockRequest" (
  "id" TEXT NOT NULL,
  "requestCode" TEXT NOT NULL,
  "status" "ProductionRequestStatus" NOT NULL DEFAULT 'PENDING_STORE_REVIEW',
  "productId" TEXT NOT NULL,
  "requestedKg" DECIMAL(12,3) NOT NULL,
  "approvedKg" DECIMAL(12,3),
  "issuedKg" DECIMAL(12,3) NOT NULL DEFAULT 0,
  "purpose" TEXT NOT NULL,
  "neededBy" TIMESTAMP(3) NOT NULL,
  "notes" TEXT,
  "reviewComment" TEXT,
  "rejectionReason" TEXT,
  "requestedById" TEXT NOT NULL,
  "requestedByName" TEXT NOT NULL,
  "reviewedById" TEXT,
  "reviewedByName" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "submittedAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "ProductionStockRequest_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ProductionStockRequest_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "ProductionStockRequest_requestCode_key" ON "ProductionStockRequest"("requestCode");
CREATE INDEX IF NOT EXISTS "ProductionStockRequest_status_neededBy_idx" ON "ProductionStockRequest"("status", "neededBy");
CREATE INDEX IF NOT EXISTS "ProductionStockRequest_productId_status_idx" ON "ProductionStockRequest"("productId", "status");

-- 6. New tables: FinancialPeriod & FinancialPeriodEvent
CREATE TABLE IF NOT EXISTS "FinancialPeriod" (
  "id" TEXT NOT NULL,
  "periodKey" TEXT NOT NULL,
  "periodType" "FinancialPeriodType" NOT NULL,
  "label" TEXT NOT NULL,
  "startDate" TIMESTAMP(3) NOT NULL,
  "endDate" TIMESTAMP(3) NOT NULL,
  "status" "FinancialPeriodStatus" NOT NULL DEFAULT 'OPEN',
  "revenueKes" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "cogsKes" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "grossProfitKes" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "expensesKes" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "lossesKes" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "netProfitKes" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "cashInKes" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "cashOutKes" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "closedById" TEXT,
  "closedByName" TEXT,
  "closedAt" TIMESTAMP(3),
  "reopenCount" INTEGER NOT NULL DEFAULT 0,
  "lastReopenedById" TEXT,
  "lastReopenedByName" TEXT,
  "lastReopenedAt" TIMESTAMP(3),
  "lastReopenReason" TEXT,
  "notes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "FinancialPeriod_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "FinancialPeriod_periodKey_key" ON "FinancialPeriod"("periodKey");
CREATE INDEX IF NOT EXISTS "FinancialPeriod_periodType_status_startDate_idx"
  ON "FinancialPeriod"("periodType", "status", "startDate");

CREATE TABLE IF NOT EXISTS "FinancialPeriodEvent" (
  "id" TEXT NOT NULL,
  "periodId" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "actorName" TEXT NOT NULL,
  "actorRole" "Role" NOT NULL,
  "reason" TEXT,
  "totalsSnapshot" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "FinancialPeriodEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FinancialPeriodEvent_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "FinancialPeriod"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "FinancialPeriodEvent_periodId_createdAt_idx"
  ON "FinancialPeriodEvent"("periodId", "createdAt");

-- 7. New table: PriceHistory
CREATE TABLE IF NOT EXISTS "PriceHistory" (
  "id" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "priceType" "PriceChangeType" NOT NULL,
  "oldPriceKes" DECIMAL(14,2),
  "newPriceKes" DECIMAL(14,2) NOT NULL,
  "reason" TEXT,
  "changedById" TEXT NOT NULL,
  "changedByName" TEXT NOT NULL,
  "changedByRole" "Role" NOT NULL,
  "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "PriceHistory_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PriceHistory_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "PriceHistory_productId_changedAt_idx" ON "PriceHistory"("productId", "changedAt");
CREATE INDEX IF NOT EXISTS "PriceHistory_changedAt_idx" ON "PriceHistory"("changedAt");

-- 8. Additive seed: Dedicated Petty Cash Float Account (Q2 #1) — never touches existing accounts
INSERT INTO "CashAccount" ("id", "code", "name", "accountType", "balanceKes", "active", "createdAt", "updatedAt")
VALUES ('acc-petty-cash', 'PETTY-CASH', 'Nakuru HQ Petty Cash Float', 'CASH', 0.00, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;

-- 9. Additive seed: Current Month & Annual Financial Periods as OPEN so live operations stay uninterrupted
INSERT INTO "FinancialPeriod" ("id", "periodKey", "periodType", "label", "startDate", "endDate", "status", "createdAt", "updatedAt")
VALUES
  ('fp-2026-12', '2026-12', 'MONTHLY', 'December 2026', '2026-12-01T00:00:00.000Z', '2026-12-31T23:59:59.999Z', 'OPEN', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('fp-2026', '2026', 'ANNUAL', 'FY 2026', '2026-01-01T00:00:00.000Z', '2026-12-31T23:59:59.999Z', 'OPEN', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("periodKey") DO NOTHING;

-- 10. Safe stage correction: batches sitting in non-HQ retail cold rooms (not tied to a currently PENDING movement)
UPDATE "StockBatch" sb
SET "locationStage" = 'BUTCHERY'
FROM "ColdRoom" cr
JOIN "Branch" br ON br."id" = cr."branchId"
WHERE sb."coldRoomId" = cr."id"
  AND br."isCentralPlant" = false
  AND sb."locationStage" = 'STORE'
  AND NOT EXISTS (
    SELECT 1 FROM "StoreMovement" sm
    WHERE sm."batchId" = sb."id" AND sm."status" = 'PENDING'
  );
