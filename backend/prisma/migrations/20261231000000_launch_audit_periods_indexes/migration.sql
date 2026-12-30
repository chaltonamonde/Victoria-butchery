-- 1. Align initial 2026 Financial Periods with exact Africa/Nairobi (+03:00 EAT) boundaries
-- Previously seeded in UTC (00:00Z .. 23:59:59.999Z), causing 3-hour midnight boundary drift.
UPDATE "FinancialPeriod"
SET
  "startDate" = '2026-11-30T21:00:00.000Z'::timestamptz,
  "endDate"   = '2026-12-31T20:59:59.999Z'::timestamptz,
  "updatedAt" = NOW()
WHERE "periodKey" = '2026-12'
  AND "startDate" = '2026-12-01T00:00:00.000Z'::timestamptz;

UPDATE "FinancialPeriod"
SET
  "startDate" = '2025-12-31T21:00:00.000Z'::timestamptz,
  "endDate"   = '2026-12-31T20:59:59.999Z'::timestamptz,
  "updatedAt" = NOW()
WHERE "periodKey" = '2026'
  AND "startDate" = '2026-01-01T00:00:00.000Z'::timestamptz;

-- 2. Collision-free sequences for retail POS receipts, losses, EOD counts, and carcass orders
CREATE SEQUENCE IF NOT EXISTS "seq_butchery_pos_receipt" START WITH 500;
CREATE SEQUENCE IF NOT EXISTS "seq_butchery_loss" START WITH 500;
CREATE SEQUENCE IF NOT EXISTS "seq_butchery_eod" START WITH 500;
CREATE SEQUENCE IF NOT EXISTS "seq_carcass_order" START WITH 500;

-- 3. Additive performance indexes for hot P&L, FIFO/FEFO stock, statements, debt aging, and audit logs
CREATE INDEX IF NOT EXISTS "StockBatch_branchId_locationStage_remainingKg_idx"
  ON "StockBatch"("branchId", "locationStage", "remainingKg");

CREATE INDEX IF NOT EXISTS "Order_status_deliveryDate_idx"
  ON "Order"("status", "deliveryDate");

CREATE INDEX IF NOT EXISTS "Order_customerId_createdAt_idx"
  ON "Order"("customerId", "createdAt");

CREATE INDEX IF NOT EXISTS "PaymentRecord_customerId_recordedAt_idx"
  ON "PaymentRecord"("customerId", "recordedAt");

CREATE INDEX IF NOT EXISTS "FinancialLedgerEntry_customerId_createdAt_idx"
  ON "FinancialLedgerEntry"("customerId", "createdAt");

CREATE INDEX IF NOT EXISTS "AuditLog_createdAt_idx"
  ON "AuditLog"("createdAt");

CREATE INDEX IF NOT EXISTS "ClientDebt_status_dueDate_idx"
  ON "ClientDebt"("status", "dueDate");

