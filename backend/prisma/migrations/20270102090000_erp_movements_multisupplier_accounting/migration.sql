-- Additive migration:
-- 1. Requisitions & GRNs support kg AND pieces, Store-entered price per kg on GRN, partial receive on same GRN, invoice mismatch flag
-- 2. Sequential GRN-0001 sequence (preserves historical VB-GRN-* rows)
-- 3. Stock Movements: PERSONAL_USE, BUTCHERY_TO_STORE, BUTCHERY_TO_PRODUCTION + pieces + recipient/purpose/release fields
-- 4. Multi-supplier LPO items (supplierId on PurchaseOrderItem + supplierDispatches JSON)
-- 5. Double-Entry General Ledger & Trial Balance tables (GlAccount, GlJournalEntry, GlJournalLine)

ALTER TYPE "StoreMovementType" ADD VALUE IF NOT EXISTS 'PERSONAL_USE';
ALTER TYPE "StoreMovementType" ADD VALUE IF NOT EXISTS 'BUTCHERY_TO_STORE';
ALTER TYPE "StoreMovementType" ADD VALUE IF NOT EXISTS 'BUTCHERY_TO_PRODUCTION';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'GlAccountType') THEN
    CREATE TYPE "GlAccountType" AS ENUM ('ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'COGS', 'EXPENSE');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'GlNormalBalance') THEN
    CREATE TYPE "GlNormalBalance" AS ENUM ('DEBIT', 'CREDIT');
  END IF;
END $$;

CREATE SEQUENCE IF NOT EXISTS seq_grn_short_number START WITH 1 INCREMENT BY 1;
CREATE SEQUENCE IF NOT EXISTS seq_gl_journal_entry START WITH 1 INCREMENT BY 1;

ALTER TABLE "StockBatch"
  ADD COLUMN IF NOT EXISTS "initialPieces" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "remainingPieces" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "reservedPieces" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "PurchaseOrder"
  ADD COLUMN IF NOT EXISTS "supplierDispatches" JSONB;

ALTER TABLE "PurchaseOrderItem"
  ADD COLUMN IF NOT EXISTS "orderedPieces" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "receivedPieces" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "supplierId" TEXT;

CREATE INDEX IF NOT EXISTS "PurchaseOrderItem_supplierId_idx" ON "PurchaseOrderItem"("supplierId");

ALTER TABLE "GoodsReceivedNote"
  ADD COLUMN IF NOT EXISTS "totalPieces" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "acceptedPieces" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "rejectedPieces" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "isPartialReceive" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "invoiceMismatchFlag" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "invoiceMismatchReason" TEXT,
  ADD COLUMN IF NOT EXISTS "deliveryHistory" JSONB;

ALTER TABLE "GoodsReceivedNoteLine"
  ADD COLUMN IF NOT EXISTS "orderedPieces" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "receivedPieces" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "acceptedPieces" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "rejectedPieces" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "StockRequisitionItem"
  ADD COLUMN IF NOT EXISTS "requestedPieces" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "StoreMovement"
  ADD COLUMN IF NOT EXISTS "pieces" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "recipientName" TEXT,
  ADD COLUMN IF NOT EXISTS "purposeCategory" TEXT,
  ADD COLUMN IF NOT EXISTS "releasedToOrderAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "releasedById" TEXT,
  ADD COLUMN IF NOT EXISTS "releasedByName" TEXT;

CREATE TABLE IF NOT EXISTS "GlAccount" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "accountType" "GlAccountType" NOT NULL,
  "normalBalance" "GlNormalBalance" NOT NULL,
  "cashAccountId" TEXT,
  "isControl" BOOLEAN NOT NULL DEFAULT false,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GlAccount_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "GlAccount_code_key" ON "GlAccount"("code");
CREATE UNIQUE INDEX IF NOT EXISTS "GlAccount_cashAccountId_key" ON "GlAccount"("cashAccountId");
CREATE INDEX IF NOT EXISTS "GlAccount_accountType_code_idx" ON "GlAccount"("accountType", "code");

CREATE TABLE IF NOT EXISTS "GlJournalEntry" (
  "id" TEXT NOT NULL,
  "entryNumber" TEXT NOT NULL,
  "entryDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "sourceType" TEXT NOT NULL,
  "sourceId" TEXT,
  "referenceCode" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "customerId" TEXT,
  "supplierId" TEXT,
  "poId" TEXT,
  "grnId" TEXT,
  "orderId" TEXT,
  "invoiceId" TEXT,
  "branchId" TEXT,
  "totalDebitKes" DECIMAL(14,2) NOT NULL,
  "totalCreditKes" DECIMAL(14,2) NOT NULL,
  "createdById" TEXT,
  "createdByName" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GlJournalEntry_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "GlJournalEntry_entryNumber_key" ON "GlJournalEntry"("entryNumber");
CREATE UNIQUE INDEX IF NOT EXISTS "GlJournalEntry_sourceType_sourceId_key" ON "GlJournalEntry"("sourceType", "sourceId");
CREATE INDEX IF NOT EXISTS "GlJournalEntry_entryDate_idx" ON "GlJournalEntry"("entryDate");
CREATE INDEX IF NOT EXISTS "GlJournalEntry_sourceType_entryDate_idx" ON "GlJournalEntry"("sourceType", "entryDate");
CREATE INDEX IF NOT EXISTS "GlJournalEntry_customerId_entryDate_idx" ON "GlJournalEntry"("customerId", "entryDate");
CREATE INDEX IF NOT EXISTS "GlJournalEntry_supplierId_entryDate_idx" ON "GlJournalEntry"("supplierId", "entryDate");

CREATE TABLE IF NOT EXISTS "GlJournalLine" (
  "id" TEXT NOT NULL,
  "journalEntryId" TEXT NOT NULL,
  "accountId" TEXT NOT NULL,
  "debitKes" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "creditKes" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "memo" TEXT,
  "customerId" TEXT,
  "supplierId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GlJournalLine_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "GlJournalLine_journalEntryId_idx" ON "GlJournalLine"("journalEntryId");
CREATE INDEX IF NOT EXISTS "GlJournalLine_accountId_createdAt_idx" ON "GlJournalLine"("accountId", "createdAt");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PurchaseOrderItem_supplierId_fkey') THEN
    ALTER TABLE "PurchaseOrderItem"
      ADD CONSTRAINT "PurchaseOrderItem_supplierId_fkey"
      FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'GlJournalLine_journalEntryId_fkey') THEN
    ALTER TABLE "GlJournalLine"
      ADD CONSTRAINT "GlJournalLine_journalEntryId_fkey"
      FOREIGN KEY ("journalEntryId") REFERENCES "GlJournalEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'GlJournalLine_accountId_fkey') THEN
    ALTER TABLE "GlJournalLine"
      ADD CONSTRAINT "GlJournalLine_accountId_fkey"
      FOREIGN KEY ("accountId") REFERENCES "GlAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

