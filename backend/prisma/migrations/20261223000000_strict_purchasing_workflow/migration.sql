-- Strict 8-Step Purchasing & Multi-Stage Approval Workflow
-- Purely additive schema changes + safe idempotent backfill (zero data deleted or overwritten).

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'RequisitionWorkflowStatus') THEN
    CREATE TYPE "RequisitionWorkflowStatus" AS ENUM (
      'DRAFT',
      'PENDING_PROCUREMENT',
      'SENT_BACK_TO_STORE',
      'APPROVED_FOR_LPO',
      'LPO_CREATED',
      'FULFILLED',
      'REJECTED'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'LpoWorkflowStatus') THEN
    CREATE TYPE "LpoWorkflowStatus" AS ENUM (
      'DRAFT',
      'PENDING_FINANCE_APPROVAL',
      'PENDING_MANAGER_APPROVAL',
      'PENDING_DIRECTOR_APPROVAL',
      'PENDING_FINANCE_RELEASE',
      'READY_TO_SEND_SUPPLIER',
      'SENT_TO_SUPPLIER',
      'PARTIALLY_RECEIVED',
      'GOODS_RECEIVED',
      'CLOSED_PAID',
      'SENT_BACK_TO_PROCUREMENT',
      'REJECTED'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'InvoiceWorkflowStatus') THEN
    CREATE TYPE "InvoiceWorkflowStatus" AS ENUM (
      'DRAFT',
      'PENDING_FINANCE_APPROVAL',
      'SENT_BACK_TO_PROCUREMENT',
      'APPROVED_FOR_PAYMENT',
      'PAID',
      'REJECTED'
    );
  END IF;
END $$;

-- 1. StockRequisition additive columns
ALTER TABLE "StockRequisition"
  ADD COLUMN IF NOT EXISTS "workflowStatus" "RequisitionWorkflowStatus" NOT NULL DEFAULT 'DRAFT',
  ADD COLUMN IF NOT EXISTS "reviewComment" TEXT,
  ADD COLUMN IF NOT EXISTS "reviewedById" TEXT;

-- 2. PurchaseOrder additive columns
ALTER TABLE "PurchaseOrder"
  ADD COLUMN IF NOT EXISTS "workflowStatus" "LpoWorkflowStatus" NOT NULL DEFAULT 'PENDING_FINANCE_APPROVAL',
  ADD COLUMN IF NOT EXISTS "createdById" TEXT,
  ADD COLUMN IF NOT EXISTS "financeApprovedById" TEXT,
  ADD COLUMN IF NOT EXISTS "financeApprovedByName" TEXT,
  ADD COLUMN IF NOT EXISTS "financeApprovedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "financeComment" TEXT,
  ADD COLUMN IF NOT EXISTS "financeAvailableCashKes" DECIMAL(14,2),
  ADD COLUMN IF NOT EXISTS "managerApprovedById" TEXT,
  ADD COLUMN IF NOT EXISTS "managerApprovedByName" TEXT,
  ADD COLUMN IF NOT EXISTS "managerApprovedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "managerComment" TEXT,
  ADD COLUMN IF NOT EXISTS "directorApprovedById" TEXT,
  ADD COLUMN IF NOT EXISTS "directorApprovedByName" TEXT,
  ADD COLUMN IF NOT EXISTS "directorApprovedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "directorComment" TEXT,
  ADD COLUMN IF NOT EXISTS "releasedToProcurementById" TEXT,
  ADD COLUMN IF NOT EXISTS "releasedToProcurementByName" TEXT,
  ADD COLUMN IF NOT EXISTS "releasedToProcurementAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "printedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "printedByName" TEXT,
  ADD COLUMN IF NOT EXISTS "sentBackByName" TEXT,
  ADD COLUMN IF NOT EXISTS "sentBackByRole" "Role",
  ADD COLUMN IF NOT EXISTS "sentBackAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "rejectedByName" TEXT,
  ADD COLUMN IF NOT EXISTS "rejectedByRole" "Role",
  ADD COLUMN IF NOT EXISTS "rejectedAt" TIMESTAMP(3);

-- 3. SupplierInvoice additive columns
ALTER TABLE "SupplierInvoice"
  ADD COLUMN IF NOT EXISTS "workflowStatus" "InvoiceWorkflowStatus" NOT NULL DEFAULT 'PENDING_FINANCE_APPROVAL',
  ADD COLUMN IF NOT EXISTS "reviewComment" TEXT,
  ADD COLUMN IF NOT EXISTS "reviewedById" TEXT,
  ADD COLUMN IF NOT EXISTS "sentBackByName" TEXT,
  ADD COLUMN IF NOT EXISTS "sentBackAt" TIMESTAMP(3);

-- 4. Indexes for single-source-of-truth queries
CREATE INDEX IF NOT EXISTS "StockRequisition_workflowStatus_createdAt_idx"
  ON "StockRequisition"("workflowStatus", "createdAt");
CREATE INDEX IF NOT EXISTS "PurchaseOrder_workflowStatus_createdAt_idx"
  ON "PurchaseOrder"("workflowStatus", "createdAt");
CREATE INDEX IF NOT EXISTS "PurchaseOrder_requisitionId_idx"
  ON "PurchaseOrder"("requisitionId");
CREATE INDEX IF NOT EXISTS "SupplierInvoice_poId_workflowStatus_createdAt_idx"
  ON "SupplierInvoice"("poId", "workflowStatus", "createdAt");

-- 5. Safe backfill for existing PurchaseOrder rows
UPDATE "PurchaseOrder" po
SET "createdById" = u."id"
FROM "StaffUser" u
WHERE po."createdById" IS NULL AND u."name" = po."createdByName";

UPDATE "PurchaseOrder" po
SET "workflowStatus" = CASE
  WHEN po."status" = 'RECEIVED' AND EXISTS (
    SELECT 1 FROM "SupplierInvoice" inv
    WHERE inv."poId" = po."id" AND (inv."status" = 'COMPLETED' OR inv."paidAt" IS NOT NULL)
  ) THEN 'CLOSED_PAID'::"LpoWorkflowStatus"
  WHEN po."status" = 'RECEIVED' THEN 'GOODS_RECEIVED'::"LpoWorkflowStatus"
  WHEN po."status" = 'PARTIALLY_RECEIVED' THEN 'PARTIALLY_RECEIVED'::"LpoWorkflowStatus"
  WHEN po."status" = 'REJECTED' OR po."docStatus" = 'REJECTED' THEN 'REJECTED'::"LpoWorkflowStatus"
  WHEN po."docStatus" = 'DRAFT' AND po."rejectionReason" IS NOT NULL AND length(trim(po."rejectionReason")) > 0
    THEN 'SENT_BACK_TO_PROCUREMENT'::"LpoWorkflowStatus"
  WHEN po."docStatus" = 'DRAFT' THEN 'DRAFT'::"LpoWorkflowStatus"
  WHEN po."status" = 'APPROVED' AND po."sentToSupplierAt" IS NOT NULL THEN 'SENT_TO_SUPPLIER'::"LpoWorkflowStatus"
  WHEN po."status" = 'APPROVED' THEN 'READY_TO_SEND_SUPPLIER'::"LpoWorkflowStatus"
  ELSE 'PENDING_FINANCE_APPROVAL'::"LpoWorkflowStatus"
END;

UPDATE "PurchaseOrder"
SET
  "sentBackByName" = COALESCE("sentBackByName", "reviewedByName"),
  "sentBackAt" = COALESCE("sentBackAt", "reviewedAt")
WHERE "workflowStatus" = 'SENT_BACK_TO_PROCUREMENT';

UPDATE "PurchaseOrder"
SET
  "rejectedByName" = COALESCE("rejectedByName", "reviewedByName"),
  "rejectedAt" = COALESCE("rejectedAt", "reviewedAt")
WHERE "workflowStatus" = 'REJECTED';

UPDATE "PurchaseOrder"
SET
  "financeApprovedByName" = COALESCE("financeApprovedByName", "approvedByName", "reviewedByName"),
  "financeApprovedAt" = COALESCE("financeApprovedAt", "reviewedAt", "createdAt")
WHERE "workflowStatus" IN ('READY_TO_SEND_SUPPLIER', 'SENT_TO_SUPPLIER', 'PARTIALLY_RECEIVED', 'GOODS_RECEIVED', 'CLOSED_PAID');

-- 6. Safe backfill for existing StockRequisition rows
UPDATE "StockRequisition" req
SET "workflowStatus" = CASE
  WHEN req."status" = 'PENDING' THEN 'PENDING_PROCUREMENT'::"RequisitionWorkflowStatus"
  WHEN req."status" = 'DRAFT' AND req."rejectionReason" IS NOT NULL AND length(trim(req."rejectionReason")) > 0
    THEN 'SENT_BACK_TO_STORE'::"RequisitionWorkflowStatus"
  WHEN req."status" = 'DRAFT' THEN 'DRAFT'::"RequisitionWorkflowStatus"
  WHEN req."status" = 'REJECTED' THEN 'REJECTED'::"RequisitionWorkflowStatus"
  WHEN req."status" = 'APPROVED' THEN 'APPROVED_FOR_LPO'::"RequisitionWorkflowStatus"
  WHEN req."status" = 'COMPLETED' THEN
    CASE
      WHEN EXISTS (
        SELECT 1 FROM "PurchaseOrder" po
        WHERE po."requisitionId" = req."id"
          AND po."workflowStatus" IN ('GOODS_RECEIVED', 'CLOSED_PAID')
      ) THEN 'FULFILLED'::"RequisitionWorkflowStatus"
      WHEN EXISTS (
        SELECT 1 FROM "PurchaseOrder" po
        WHERE po."requisitionId" = req."id"
          AND po."workflowStatus" <> 'REJECTED'
      ) THEN 'LPO_CREATED'::"RequisitionWorkflowStatus"
      ELSE 'FULFILLED'::"RequisitionWorkflowStatus"
    END
  ELSE 'PENDING_PROCUREMENT'::"RequisitionWorkflowStatus"
END;

-- 7. Safe backfill for existing SupplierInvoice rows
UPDATE "SupplierInvoice" inv
SET "workflowStatus" = CASE
  WHEN inv."status" = 'COMPLETED' OR inv."paidAt" IS NOT NULL THEN 'PAID'::"InvoiceWorkflowStatus"
  WHEN inv."status" = 'APPROVED' THEN 'APPROVED_FOR_PAYMENT'::"InvoiceWorkflowStatus"
  WHEN inv."status" = 'REJECTED' THEN 'REJECTED'::"InvoiceWorkflowStatus"
  WHEN inv."status" = 'DRAFT' AND inv."rejectionReason" IS NOT NULL AND length(trim(inv."rejectionReason")) > 0
    THEN 'SENT_BACK_TO_PROCUREMENT'::"InvoiceWorkflowStatus"
  WHEN inv."status" = 'DRAFT' THEN 'DRAFT'::"InvoiceWorkflowStatus"
  ELSE 'PENDING_FINANCE_APPROVAL'::"InvoiceWorkflowStatus"
END;

UPDATE "SupplierInvoice"
SET
  "sentBackByName" = COALESCE("sentBackByName", "reviewedByName"),
  "sentBackAt" = COALESCE("sentBackAt", "reviewedAt")
WHERE "workflowStatus" = 'SENT_BACK_TO_PROCUREMENT';

