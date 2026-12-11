-- Stage 3: Finance & Accounts — Money In/Out Ledger, Client Debt Tracking & Butchery Daily Sales
-- Purely additive schema changes. Zero modifications to existing production records.

CREATE SEQUENCE IF NOT EXISTS "seq_cash_tx" START WITH 100;
CREATE SEQUENCE IF NOT EXISTS "seq_client_debt" START WITH 100;
CREATE SEQUENCE IF NOT EXISTS "seq_butchery_sale" START WITH 100;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'CashDirection') THEN
    CREATE TYPE "CashDirection" AS ENUM ('IN', 'OUT');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "CashTransaction" (
  "id" TEXT NOT NULL,
  "txCode" TEXT NOT NULL,
  "direction" "CashDirection" NOT NULL,
  "category" TEXT NOT NULL,
  "status" "DocumentStatus" NOT NULL DEFAULT 'PENDING',
  "amountKes" DECIMAL(14,2) NOT NULL,
  "counterparty" TEXT,
  "referenceCode" TEXT,
  "description" TEXT NOT NULL,
  "rejectionReason" TEXT,
  "submittedById" TEXT NOT NULL,
  "submittedByName" TEXT NOT NULL,
  "submittedByRole" "Role" NOT NULL,
  "submittedAt" TIMESTAMP(3),
  "reviewedByName" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "cashAccountId" TEXT NOT NULL,
  "branchId" TEXT,

  CONSTRAINT "CashTransaction_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "CashTransaction_txCode_key" ON "CashTransaction"("txCode");
CREATE INDEX IF NOT EXISTS "CashTransaction_status_createdAt_idx" ON "CashTransaction"("status", "createdAt");
CREATE INDEX IF NOT EXISTS "CashTransaction_cashAccountId_createdAt_idx" ON "CashTransaction"("cashAccountId", "createdAt");
CREATE INDEX IF NOT EXISTS "CashTransaction_branchId_createdAt_idx" ON "CashTransaction"("branchId", "createdAt");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CashTransaction_cashAccountId_fkey') THEN
    ALTER TABLE "CashTransaction"
      ADD CONSTRAINT "CashTransaction_cashAccountId_fkey"
      FOREIGN KEY ("cashAccountId") REFERENCES "CashAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CashTransaction_branchId_fkey') THEN
    ALTER TABLE "CashTransaction"
      ADD CONSTRAINT "CashTransaction_branchId_fkey"
      FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "ClientDebt" (
  "id" TEXT NOT NULL,
  "debtCode" TEXT NOT NULL,
  "orderId" TEXT,
  "referenceCode" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "amountKes" DECIMAL(14,2) NOT NULL,
  "paidKes" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "dueDate" TIMESTAMP(3) NOT NULL,
  "status" "DocumentStatus" NOT NULL DEFAULT 'PENDING',
  "lastReminderAt" TIMESTAMP(3),
  "lastReminderChannel" TEXT,
  "lastReminderByName" TEXT,
  "recordedById" TEXT NOT NULL,
  "recordedByName" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "customerId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,

  CONSTRAINT "ClientDebt_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ClientDebt_debtCode_key" ON "ClientDebt"("debtCode");
CREATE INDEX IF NOT EXISTS "ClientDebt_customerId_status_dueDate_idx" ON "ClientDebt"("customerId", "status", "dueDate");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ClientDebt_customerId_fkey') THEN
    ALTER TABLE "ClientDebt"
      ADD CONSTRAINT "ClientDebt_customerId_fkey"
      FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ClientDebt_branchId_fkey') THEN
    ALTER TABLE "ClientDebt"
      ADD CONSTRAINT "ClientDebt_branchId_fkey"
      FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "ButcheryDailySale" (
  "id" TEXT NOT NULL,
  "saleCode" TEXT NOT NULL,
  "saleDate" TIMESTAMP(3) NOT NULL,
  "status" "DocumentStatus" NOT NULL DEFAULT 'COMPLETED',
  "cashKes" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "mpesaKes" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "bankKes" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "creditKes" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "totalSalesKes" DECIMAL(14,2) NOT NULL,
  "estimatedCogsKes" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "totalKgSold" DECIMAL(12,3) NOT NULL DEFAULT 0,
  "receiptsCount" INTEGER NOT NULL DEFAULT 0,
  "cashAccountId" TEXT,
  "notes" TEXT,
  "rejectionReason" TEXT,
  "recordedById" TEXT NOT NULL,
  "recordedByName" TEXT NOT NULL,
  "recordedByRole" "Role" NOT NULL,
  "submittedAt" TIMESTAMP(3),
  "reviewedByName" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "branchId" TEXT NOT NULL,

  CONSTRAINT "ButcheryDailySale_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ButcheryDailySale_saleCode_key" ON "ButcheryDailySale"("saleCode");
CREATE INDEX IF NOT EXISTS "ButcheryDailySale_branchId_saleDate_idx" ON "ButcheryDailySale"("branchId", "saleDate");
CREATE INDEX IF NOT EXISTS "ButcheryDailySale_status_saleDate_idx" ON "ButcheryDailySale"("status", "saleDate");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ButcheryDailySale_branchId_fkey') THEN
    ALTER TABLE "ButcheryDailySale"
      ADD CONSTRAINT "ButcheryDailySale_branchId_fkey"
      FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

