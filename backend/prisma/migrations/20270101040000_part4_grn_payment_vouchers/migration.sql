-- Additive migration for Part 4: Store GRN workflow, 3-way Procurement check,
-- Payment Voucher lifecycle, Admin approval, A4 print/COPY counter, and external settlement.

DO $$ BEGIN
  CREATE TYPE "GrnWorkflowStatus" AS ENUM (
    'RECORDED',
    'SENT_TO_PROCUREMENT',
    'PROCUREMENT_APPROVED',
    'RETURNED_TO_STORE'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "PaymentVoucherStatus" AS ENUM (
    'PENDING_ADMIN_APPROVAL',
    'ADMIN_APPROVED',
    'REJECTED',
    'PAID'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "GoodsReceivedNote"
  ADD COLUMN IF NOT EXISTS "recordedById" TEXT,
  ADD COLUMN IF NOT EXISTS "orderedKgSnapshot" DECIMAL(12, 3) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "acceptedKg" DECIMAL(12, 3) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "rejectedKg" DECIMAL(12, 3) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "receivedDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN IF NOT EXISTS "deliveryNoteNumber" TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "condition" TEXT NOT NULL DEFAULT 'Good',
  ADD COLUMN IF NOT EXISTS "conditionNotes" TEXT,
  ADD COLUMN IF NOT EXISTS "grnStatus" "GrnWorkflowStatus" NOT NULL DEFAULT 'RECORDED',
  ADD COLUMN IF NOT EXISTS "sentToProcurementAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "sentToProcurementById" TEXT,
  ADD COLUMN IF NOT EXISTS "sentToProcurementByName" TEXT,
  ADD COLUMN IF NOT EXISTS "procurementCheckedById" TEXT,
  ADD COLUMN IF NOT EXISTS "procurementCheckedByName" TEXT,
  ADD COLUMN IF NOT EXISTS "procurementCheckedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "procurementReturnReason" TEXT,
  ADD COLUMN IF NOT EXISTS "procurementApprovalNote" TEXT,
  ADD COLUMN IF NOT EXISTS "linkedSupplierInvoiceRef" TEXT,
  ADD COLUMN IF NOT EXISTS "linkedSupplierInvoiceDate" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "linkedSupplierInvoiceKes" DECIMAL(14, 2),
  ADD COLUMN IF NOT EXISTS "stockPostedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "stockBatchId" TEXT,
  ADD COLUMN IF NOT EXISTS "printCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "lastPrintedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "lastPrintedByName" TEXT;

-- Safely backfill pre-existing historical GRN rows so historical stock & payouts stay valid
UPDATE "GoodsReceivedNote"
SET
  "orderedKgSnapshot" = CASE WHEN "orderedKgSnapshot" = 0 THEN "totalWeightKg" ELSE "orderedKgSnapshot" END,
  "acceptedKg" = CASE WHEN "acceptedKg" = 0 THEN "totalWeightKg" ELSE "acceptedKg" END,
  "receivedDate" = "receivedAt",
  "deliveryNoteNumber" = CASE WHEN COALESCE(NULLIF("deliveryNoteNumber", ''), '') = '' THEN "grnNumber" ELSE "deliveryNoteNumber" END,
  "grnStatus" = 'PROCUREMENT_APPROVED',
  "stockPostedAt" = COALESCE("stockPostedAt", "receivedAt")
WHERE "stockPostedAt" IS NULL;

CREATE INDEX IF NOT EXISTS "GoodsReceivedNote_grnStatus_receivedAt_idx"
  ON "GoodsReceivedNote"("grnStatus", "receivedAt");
CREATE INDEX IF NOT EXISTS "GoodsReceivedNote_poId_deliveryNoteNumber_idx"
  ON "GoodsReceivedNote"("poId", "deliveryNoteNumber");

CREATE TABLE IF NOT EXISTS "PaymentVoucher" (
  "id" TEXT NOT NULL,
  "voucherNumber" TEXT NOT NULL,
  "status" "PaymentVoucherStatus" NOT NULL DEFAULT 'PENDING_ADMIN_APPROVAL',
  "voucherDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "amountKes" DECIMAL(14, 2) NOT NULL,
  "acceptedGoodsKes" DECIMAL(14, 2) NOT NULL,
  "amountInWords" TEXT NOT NULL,
  "paymentMethod" TEXT NOT NULL DEFAULT 'BANK',
  "notes" TEXT,
  "preparedById" TEXT NOT NULL,
  "preparedByName" TEXT NOT NULL,
  "preparedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "approvedById" TEXT,
  "approvedByName" TEXT,
  "approvedAt" TIMESTAMP(3),
  "rejectedById" TEXT,
  "rejectedByName" TEXT,
  "rejectedAt" TIMESTAMP(3),
  "rejectionReason" TEXT,
  "printCount" INTEGER NOT NULL DEFAULT 0,
  "firstPrintedAt" TIMESTAMP(3),
  "firstPrintedByName" TEXT,
  "lastPrintedAt" TIMESTAMP(3),
  "lastPrintedByName" TEXT,
  "paidAmountKes" DECIMAL(14, 2),
  "paymentDate" TIMESTAMP(3),
  "paymentReference" TEXT,
  "paidById" TEXT,
  "paidByName" TEXT,
  "paidAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "poId" TEXT NOT NULL,
  "grnId" TEXT NOT NULL,
  "supplierId" TEXT NOT NULL,
  "supplierInvoiceId" TEXT,
  CONSTRAINT "PaymentVoucher_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PaymentVoucher_poId_fkey" FOREIGN KEY ("poId") REFERENCES "PurchaseOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "PaymentVoucher_grnId_fkey" FOREIGN KEY ("grnId") REFERENCES "GoodsReceivedNote"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "PaymentVoucher_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PaymentVoucher_supplierInvoiceId_fkey" FOREIGN KEY ("supplierInvoiceId") REFERENCES "SupplierInvoice"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "PaymentVoucher_voucherNumber_key" ON "PaymentVoucher"("voucherNumber");
CREATE INDEX IF NOT EXISTS "PaymentVoucher_status_createdAt_idx" ON "PaymentVoucher"("status", "createdAt");
CREATE INDEX IF NOT EXISTS "PaymentVoucher_poId_status_idx" ON "PaymentVoucher"("poId", "status");
CREATE INDEX IF NOT EXISTS "PaymentVoucher_grnId_status_idx" ON "PaymentVoucher"("grnId", "status");
CREATE INDEX IF NOT EXISTS "PaymentVoucher_supplierId_createdAt_idx" ON "PaymentVoucher"("supplierId", "createdAt");

ALTER TABLE "SupplierPayment"
  ADD COLUMN IF NOT EXISTS "paymentVoucherId" TEXT;

DO $$ BEGIN
  ALTER TABLE "SupplierPayment"
    ADD CONSTRAINT "SupplierPayment_paymentVoucherId_fkey"
    FOREIGN KEY ("paymentVoucherId") REFERENCES "PaymentVoucher"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS "SupplierPayment_paymentVoucherId_idx" ON "SupplierPayment"("paymentVoucherId");

CREATE SEQUENCE IF NOT EXISTS seq_payment_voucher START WITH 1;

