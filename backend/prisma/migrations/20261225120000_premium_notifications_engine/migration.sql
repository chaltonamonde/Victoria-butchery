-- Option 3: Premium Multi-Action Notification Engine (Purely Additive)
-- Zero tables/columns dropped, zero existing data deleted.

-- 1. Create additive enums idempotently
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'NotificationSeverity') THEN
    CREATE TYPE "NotificationSeverity" AS ENUM (
      'INFO',
      'SUCCESS',
      'ACTION_REQUIRED',
      'WARNING',
      'CRITICAL'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'NotificationCategory') THEN
    CREATE TYPE "NotificationCategory" AS ENUM (
      'PURCHASING',
      'STOCK',
      'PRODUCTION',
      'ORDERS',
      'DELIVERIES',
      'FINANCE',
      'MPESA',
      'BUTCHERY',
      'PRICING',
      'SECURITY',
      'GENERAL'
    );
  END IF;
END $$;

-- 2. Extend RoleNotification additively
ALTER TABLE "RoleNotification"
  ADD COLUMN IF NOT EXISTS "targetUserId" TEXT,
  ADD COLUMN IF NOT EXISTS "branchId" TEXT,
  ADD COLUMN IF NOT EXISTS "severity" "NotificationSeverity" NOT NULL DEFAULT 'INFO',
  ADD COLUMN IF NOT EXISTS "category" "NotificationCategory" NOT NULL DEFAULT 'GENERAL',
  ADD COLUMN IF NOT EXISTS "actionLabel" TEXT,
  ADD COLUMN IF NOT EXISTS "actorId" TEXT,
  ADD COLUMN IF NOT EXISTS "actorName" TEXT,
  ADD COLUMN IF NOT EXISTS "dedupeKey" TEXT;

CREATE INDEX IF NOT EXISTS "RoleNotification_targetRole_severity_createdAt_idx"
  ON "RoleNotification"("targetRole", "severity", "createdAt");
CREATE INDEX IF NOT EXISTS "RoleNotification_targetUserId_createdAt_idx"
  ON "RoleNotification"("targetUserId", "createdAt");
CREATE INDEX IF NOT EXISTS "RoleNotification_branchId_createdAt_idx"
  ON "RoleNotification"("branchId", "createdAt");
CREATE INDEX IF NOT EXISTS "RoleNotification_dedupeKey_createdAt_idx"
  ON "RoleNotification"("dedupeKey", "createdAt");

-- 3. Create NotificationRead for per-user independent read tracking
CREATE TABLE IF NOT EXISTS "NotificationRead" (
  "id" TEXT NOT NULL,
  "notificationId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "readAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "NotificationRead_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "NotificationRead_notificationId_fkey"
    FOREIGN KEY ("notificationId") REFERENCES "RoleNotification"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "NotificationRead_notificationId_userId_key"
  ON "NotificationRead"("notificationId", "userId");
CREATE INDEX IF NOT EXISTS "NotificationRead_userId_readAt_idx"
  ON "NotificationRead"("userId", "readAt");

-- 4. Safe backfill: infer category & severity for existing historical notifications
UPDATE "RoleNotification"
SET "category" = CASE
  WHEN "referenceType" IN ('requisition', 'purchase_order', 'supplier_invoice', 'grn') THEN 'PURCHASING'::"NotificationCategory"
  WHEN "referenceType" IN ('movement', 'low_stock', 'wastage', 'cold_room', 'stock_audit') THEN 'STOCK'::"NotificationCategory"
  WHEN "referenceType" IN ('production_request', 'processing_run') THEN 'PRODUCTION'::"NotificationCategory"
  WHEN "referenceType" IN ('order', 'carcass_order') THEN 'ORDERS'::"NotificationCategory"
  WHEN "referenceType" IN ('delivery', 'dispatch_confirmed') THEN 'DELIVERIES'::"NotificationCategory"
  WHEN "referenceType" IN ('cash_transaction', 'butchery_sale', 'client_debt', 'financial_period', 'expense', 'approval') THEN 'FINANCE'::"NotificationCategory"
  WHEN "referenceType" IN ('mpesa', 'payment') THEN 'MPESA'::"NotificationCategory"
  WHEN "referenceType" IN ('butchery_loss', 'butchery_eod') THEN 'BUTCHERY'::"NotificationCategory"
  WHEN "referenceType" IN ('price_change') THEN 'PRICING'::"NotificationCategory"
  WHEN "referenceType" IN ('security', 'staff_user') THEN 'SECURITY'::"NotificationCategory"
  ELSE 'GENERAL'::"NotificationCategory"
END
WHERE "category" = 'GENERAL';

UPDATE "RoleNotification"
SET "severity" = CASE
  WHEN lower("title") LIKE '%alarm%' OR lower("title") LIKE '%critical%' OR lower("title") LIKE '%breach%' OR lower("title") LIKE '%written off%' THEN 'CRITICAL'::"NotificationSeverity"
  WHEN lower("title") LIKE '%fix & send%' OR lower("title") LIKE '%sent back%' OR lower("title") LIKE '%rejected%' OR lower("title") LIKE '%low stock%' OR lower("title") LIKE '%loss%' THEN 'WARNING'::"NotificationSeverity"
  WHEN lower("title") LIKE '%action%' OR lower("title") LIKE '%approve%' OR lower("title") LIKE '%review%' OR lower("title") LIKE '%waiting%' OR lower("title") LIKE '%confirm%' OR lower("title") LIKE '%new %' THEN 'ACTION_REQUIRED'::"NotificationSeverity"
  WHEN lower("title") LIKE '%approved%' OR lower("title") LIKE '%paid%' OR lower("title") LIKE '%received%' OR lower("title") LIKE '%confirmed%' OR lower("title") LIKE '%delivered%' THEN 'SUCCESS'::"NotificationSeverity"
  ELSE 'INFO'::"NotificationSeverity"
END
WHERE "severity" = 'INFO';

-- 5. Preserve pre-migration read status per user in NotificationRead
INSERT INTO "NotificationRead" ("id", "notificationId", "userId", "readAt")
SELECT
  'nr_' || md5(rn."id" || ':' || u."id"),
  rn."id",
  u."id",
  COALESCE(rn."readAt", rn."createdAt", CURRENT_TIMESTAMP)
FROM "RoleNotification" rn
JOIN "StaffUser" u ON u."role" = rn."targetRole"
WHERE rn."isRead" = true
ON CONFLICT ("notificationId", "userId") DO NOTHING;

