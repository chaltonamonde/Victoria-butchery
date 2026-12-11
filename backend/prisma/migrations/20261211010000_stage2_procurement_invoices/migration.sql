-- Stage 2: Procurement LPO Document Lifecycle, Cash Accounts & Supplier Invoices
-- Purely additive schema changes + safe backfill for existing PO rows.

CREATE SEQUENCE IF NOT EXISTS "seq_supplier_invoice" START WITH 100;

ALTER TABLE "PurchaseOrder"
  ADD COLUMN IF NOT EXISTS "docStatus" "DocumentStatus" NOT NULL DEFAULT 'PENDING',
  ADD COLUMN IF NOT EXISTS "requisitionId" TEXT,
  ADD COLUMN IF NOT EXISTS "submittedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "reviewedByName" TEXT,
  ADD COLUMN IF NOT EXISTS "reviewedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "rejectionReason" TEXT,
  ADD COLUMN IF NOT EXISTS "sentToSupplierAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "sentToSupplierBy" TEXT,
  ADD COLUMN IF NOT EXISTS "supplierDispatchChannel" TEXT;

UPDATE "PurchaseOrder"
SET "docStatus" = CASE
  WHEN "status" = 'RECEIVED' THEN 'COMPLETED'::"DocumentStatus"
  WHEN "status" IN ('APPROVED', 'PARTIALLY_RECEIVED') THEN 'APPROVED'::"DocumentStatus"
  WHEN "status" = 'REJECTED' THEN 'REJECTED'::"DocumentStatus"
  ELSE 'PENDING'::"DocumentStatus"
END;

CREATE TABLE IF NOT EXISTS "CashAccount" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "accountType" TEXT NOT NULL,
  "balanceKes" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "CashAccount_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "CashAccount_code_key" ON "CashAccount"("code");

INSERT INTO "CashAccount" ("id", "code", "name", "accountType", "balanceKes", "active")
VALUES
  ('acc-kcb-main', 'BANK-KCB', 'KCB Corporate Operating Account', 'BANK', 6500000.00, true),
  ('acc-mpesa-biz', 'MPESA-TILL', 'M-Pesa Paybill & Business Till (522533)', 'MPESA', 950000.00, true),
  ('acc-cash-hq', 'CASH-MAIN', 'Nakuru HQ & Flagship Cash Safe', 'CASH', 250000.00, true)
ON CONFLICT ("code") DO NOTHING;

CREATE TABLE IF NOT EXISTS "SupplierInvoice" (
  "id" TEXT NOT NULL,
  "voucherNumber" TEXT NOT NULL,
  "supplierInvoiceRef" TEXT NOT NULL,
  "amountKes" DECIMAL(14,2) NOT NULL,
  "invoiceDate" TIMESTAMP(3) NOT NULL,
  "dueDate" TIMESTAMP(3),
  "status" "DocumentStatus" NOT NULL DEFAULT 'PENDING',
  "notes" TEXT,
  "rejectionReason" TEXT,
  "fileName" TEXT,
  "mimeType" TEXT,
  "fileSizeBytes" INTEGER,
  "fileDataBase64" TEXT,
  "uploadedById" TEXT NOT NULL,
  "uploadedByName" TEXT NOT NULL,
  "submittedAt" TIMESTAMP(3),
  "reviewedByName" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "paidFromAccountId" TEXT,
  "paidByName" TEXT,
  "paidAt" TIMESTAMP(3),
  "paymentMethod" TEXT,
  "paymentReference" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "poId" TEXT NOT NULL,
  "supplierId" TEXT NOT NULL,

  CONSTRAINT "SupplierInvoice_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "SupplierInvoice_voucherNumber_key" ON "SupplierInvoice"("voucherNumber");
CREATE INDEX IF NOT EXISTS "SupplierInvoice_poId_status_createdAt_idx" ON "SupplierInvoice"("poId", "status", "createdAt");
CREATE INDEX IF NOT EXISTS "SupplierInvoice_supplierId_status_createdAt_idx" ON "SupplierInvoice"("supplierId", "status", "createdAt");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'SupplierInvoice_poId_fkey') THEN
    ALTER TABLE "SupplierInvoice"
      ADD CONSTRAINT "SupplierInvoice_poId_fkey"
      FOREIGN KEY ("poId") REFERENCES "PurchaseOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'SupplierInvoice_supplierId_fkey') THEN
    ALTER TABLE "SupplierInvoice"
      ADD CONSTRAINT "SupplierInvoice_supplierId_fkey"
      FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

