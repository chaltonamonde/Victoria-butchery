-- Add partial/external supplier payments and short-delivery PO close tracking

CREATE SEQUENCE IF NOT EXISTS "seq_supplier_payment" START WITH 1 INCREMENT BY 1;

ALTER TABLE "PurchaseOrder"
  ADD COLUMN IF NOT EXISTS "paidKes" DECIMAL(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "shortClosedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "shortClosedByName" TEXT,
  ADD COLUMN IF NOT EXISTS "shortCloseReason" TEXT;

ALTER TABLE "SupplierInvoice"
  ADD COLUMN IF NOT EXISTS "paidKes" DECIMAL(14,2) NOT NULL DEFAULT 0;

UPDATE "SupplierInvoice"
SET "paidKes" = "amountKes"
WHERE ("status" = 'COMPLETED' OR "workflowStatus" = 'PAID')
  AND "paidKes" = 0;

ALTER TABLE "MoneyRequest"
  ADD COLUMN IF NOT EXISTS "paymentDate" TIMESTAMP(3);

CREATE TABLE IF NOT EXISTS "SupplierPayment" (
  "id" TEXT NOT NULL,
  "paymentCode" TEXT NOT NULL,
  "amountKes" DECIMAL(14,2) NOT NULL,
  "paymentDate" TIMESTAMP(3) NOT NULL,
  "paymentMethod" TEXT NOT NULL,
  "paymentReference" TEXT NOT NULL,
  "sourceType" TEXT NOT NULL DEFAULT 'EXTERNAL',
  "sourceAccountId" TEXT,
  "sourceAccountName" TEXT,
  "notes" TEXT,
  "recordedById" TEXT NOT NULL,
  "recordedByName" TEXT NOT NULL,
  "moneyRequestId" TEXT,
  "cashTransactionId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "supplierId" TEXT NOT NULL,
  "poId" TEXT NOT NULL,
  "supplierInvoiceId" TEXT,

  CONSTRAINT "SupplierPayment_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "SupplierPayment_paymentCode_key" ON "SupplierPayment"("paymentCode");
CREATE INDEX IF NOT EXISTS "SupplierPayment_poId_paymentDate_idx" ON "SupplierPayment"("poId", "paymentDate");
CREATE INDEX IF NOT EXISTS "SupplierPayment_supplierId_paymentDate_idx" ON "SupplierPayment"("supplierId", "paymentDate");
CREATE INDEX IF NOT EXISTS "SupplierPayment_supplierInvoiceId_idx" ON "SupplierPayment"("supplierInvoiceId");

DO $$ BEGIN
  ALTER TABLE "SupplierPayment"
    ADD CONSTRAINT "SupplierPayment_supplierId_fkey"
    FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "SupplierPayment"
    ADD CONSTRAINT "SupplierPayment_poId_fkey"
    FOREIGN KEY ("poId") REFERENCES "PurchaseOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "SupplierPayment"
    ADD CONSTRAINT "SupplierPayment_supplierInvoiceId_fkey"
    FOREIGN KEY ("supplierInvoiceId") REFERENCES "SupplierInvoice"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

