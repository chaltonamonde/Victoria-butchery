-- Strictly additive tables, columns, indexes, sequences, and LPO budget float account

-- 1. Extend existing tables additively
ALTER TABLE "StaffUser"
  ADD COLUMN IF NOT EXISTS "customerId" TEXT;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'StaffUser_customerId_fkey') THEN
    ALTER TABLE "StaffUser"
      ADD CONSTRAINT "StaffUser_customerId_fkey"
      FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "StaffUser_customerId_idx" ON "StaffUser"("customerId");

ALTER TABLE "Customer"
  ADD COLUMN IF NOT EXISTS "email" TEXT,
  ADD COLUMN IF NOT EXISTS "paymentTermsDays" INTEGER NOT NULL DEFAULT 30;

ALTER TABLE "OrderItem"
  ADD COLUMN IF NOT EXISTS "unit" "SellingUnit" NOT NULL DEFAULT 'KG',
  ADD COLUMN IF NOT EXISTS "isAddition" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "addedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN IF NOT EXISTS "addedById" TEXT,
  ADD COLUMN IF NOT EXISTS "addedByName" TEXT,
  ADD COLUMN IF NOT EXISTS "addedByRole" "Role";

ALTER TABLE "FinancialLedgerEntry"
  ADD COLUMN IF NOT EXISTS "cashAccountId" TEXT,
  ADD COLUMN IF NOT EXISTS "moneyRequestId" TEXT,
  ADD COLUMN IF NOT EXISTS "reversedLedgerId" TEXT,
  ADD COLUMN IF NOT EXISTS "createdById" TEXT,
  ADD COLUMN IF NOT EXISTS "createdByName" TEXT;

CREATE INDEX IF NOT EXISTS "FinancialLedgerEntry_moneyRequestId_idx"
  ON "FinancialLedgerEntry"("moneyRequestId");

ALTER TABLE "PriceHistory"
  ADD COLUMN IF NOT EXISTS "customerId" TEXT,
  ADD COLUMN IF NOT EXISTS "customerName" TEXT;

CREATE INDEX IF NOT EXISTS "PriceHistory_customerId_changedAt_idx"
  ON "PriceHistory"("customerId", "changedAt");

-- 2. CustomerProductPrice (per-client special prices)
CREATE TABLE IF NOT EXISTS "CustomerProductPrice" (
  "id" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "unitPriceKes" DECIMAL(14, 2) NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "updatedById" TEXT,
  "updatedByName" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CustomerProductPrice_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CustomerProductPrice_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "CustomerProductPrice_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "CustomerProductPrice_customerId_productId_key"
  ON "CustomerProductPrice"("customerId", "productId");
CREATE INDEX IF NOT EXISTS "CustomerProductPrice_customerId_active_idx"
  ON "CustomerProductPrice"("customerId", "active");

-- 3. Invoice, InvoiceLine, CreditNote, PaymentAllocation
CREATE TABLE IF NOT EXISTS "Invoice" (
  "id" TEXT NOT NULL,
  "invoiceNumber" TEXT NOT NULL,
  "isSupplementary" BOOLEAN NOT NULL DEFAULT false,
  "parentInvoiceId" TEXT,
  "status" "InvoiceStatus" NOT NULL DEFAULT 'ISSUED',
  "issueDate" TIMESTAMP(3) NOT NULL,
  "dueDate" TIMESTAMP(3) NOT NULL,
  "paymentTermsDays" INTEGER NOT NULL,
  "subtotalKes" DECIMAL(14, 2) NOT NULL,
  "vatKes" DECIMAL(14, 2) NOT NULL,
  "totalKes" DECIMAL(14, 2) NOT NULL,
  "paidKes" DECIMAL(14, 2) NOT NULL DEFAULT 0,
  "creditedKes" DECIMAL(14, 2) NOT NULL DEFAULT 0,
  "issuedById" TEXT NOT NULL,
  "issuedByName" TEXT NOT NULL,
  "cancelledAt" TIMESTAMP(3),
  "cancelledById" TEXT,
  "cancelledByName" TEXT,
  "cancellationReason" TEXT,
  "etimsStatus" TEXT NOT NULL DEFAULT 'PENDING',
  "etimsReceiptNo" TEXT,
  "etimsQrUrl" TEXT,
  "etimsSubmittedAt" TIMESTAMP(3),
  "etimsPayload" JSONB,
  "notes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "orderId" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  CONSTRAINT "Invoice_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Invoice_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "Invoice_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "Invoice_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "Invoice_invoiceNumber_key" ON "Invoice"("invoiceNumber");
CREATE INDEX IF NOT EXISTS "Invoice_customerId_status_dueDate_idx" ON "Invoice"("customerId", "status", "dueDate");
CREATE INDEX IF NOT EXISTS "Invoice_orderId_createdAt_idx" ON "Invoice"("orderId", "createdAt");
CREATE INDEX IF NOT EXISTS "Invoice_dueDate_status_idx" ON "Invoice"("dueDate", "status");

CREATE TABLE IF NOT EXISTS "InvoiceLine" (
  "id" TEXT NOT NULL,
  "productName" TEXT NOT NULL,
  "sku" TEXT NOT NULL,
  "unit" "SellingUnit" NOT NULL,
  "quantity" DECIMAL(12, 3) NOT NULL,
  "weightKg" DECIMAL(12, 3) NOT NULL,
  "unitPriceKes" DECIMAL(14, 2) NOT NULL,
  "taxCategory" "TaxCategory" NOT NULL,
  "vatKes" DECIMAL(14, 2) NOT NULL,
  "lineTotalKes" DECIMAL(14, 2) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "invoiceId" TEXT NOT NULL,
  "orderItemId" TEXT,
  "productId" TEXT NOT NULL,
  CONSTRAINT "InvoiceLine_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "InvoiceLine_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "InvoiceLine_orderItemId_fkey" FOREIGN KEY ("orderItemId") REFERENCES "OrderItem"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "InvoiceLine_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "InvoiceLine_orderItemId_key" ON "InvoiceLine"("orderItemId");
CREATE INDEX IF NOT EXISTS "InvoiceLine_invoiceId_idx" ON "InvoiceLine"("invoiceId");

CREATE TABLE IF NOT EXISTS "CreditNote" (
  "id" TEXT NOT NULL,
  "creditNoteNumber" TEXT NOT NULL,
  "amountKes" DECIMAL(14, 2) NOT NULL,
  "vatKes" DECIMAL(14, 2) NOT NULL DEFAULT 0,
  "totalKes" DECIMAL(14, 2) NOT NULL,
  "reason" TEXT NOT NULL,
  "issuedById" TEXT NOT NULL,
  "issuedByName" TEXT NOT NULL,
  "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "invoiceId" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  CONSTRAINT "CreditNote_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CreditNote_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CreditNote_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CreditNote_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "CreditNote_creditNoteNumber_key" ON "CreditNote"("creditNoteNumber");
CREATE INDEX IF NOT EXISTS "CreditNote_customerId_issuedAt_idx" ON "CreditNote"("customerId", "issuedAt");
CREATE INDEX IF NOT EXISTS "CreditNote_invoiceId_idx" ON "CreditNote"("invoiceId");

CREATE TABLE IF NOT EXISTS "PaymentAllocation" (
  "id" TEXT NOT NULL,
  "amountKes" DECIMAL(14, 2) NOT NULL,
  "allocatedById" TEXT NOT NULL,
  "allocatedByName" TEXT NOT NULL,
  "allocatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "paymentId" TEXT NOT NULL,
  "invoiceId" TEXT NOT NULL,
  CONSTRAINT "PaymentAllocation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PaymentAllocation_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "PaymentRecord"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "PaymentAllocation_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "PaymentAllocation_paymentId_invoiceId_key" ON "PaymentAllocation"("paymentId", "invoiceId");
CREATE INDEX IF NOT EXISTS "PaymentAllocation_invoiceId_allocatedAt_idx" ON "PaymentAllocation"("invoiceId", "allocatedAt");

-- 4. MoneyRequest (Finance -> Director -> Finance 3-stage outflow approval & reversals)
CREATE TABLE IF NOT EXISTS "MoneyRequest" (
  "id" TEXT NOT NULL,
  "requestNumber" TEXT NOT NULL,
  "requestType" "MoneyRequestType" NOT NULL,
  "status" "MoneyRequestStatus" NOT NULL DEFAULT 'PENDING_DIRECTOR_APPROVAL',
  "amountKes" DECIMAL(14, 2) NOT NULL,
  "reason" TEXT NOT NULL,
  "payeeName" TEXT,
  "paymentMethod" "PaymentMode",
  "paymentReference" TEXT,
  "supplierInvoiceId" TEXT,
  "purchaseOrderId" TEXT,
  "clientDebtId" TEXT,
  "expenseCategory" TEXT,
  "reversalOfRequestId" TEXT,
  "reversalOfLedgerId" TEXT,
  "reversalOfCashTxId" TEXT,
  "resultingCashTxId" TEXT,
  "resultingLedgerId" TEXT,
  "branchId" TEXT,
  "sourceAccountId" TEXT,
  "targetAccountId" TEXT,
  "requestedById" TEXT NOT NULL,
  "requestedByName" TEXT NOT NULL,
  "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "directorDecisionById" TEXT,
  "directorDecisionByName" TEXT,
  "directorDecisionAt" TIMESTAMP(3),
  "rejectionReason" TEXT,
  "executedById" TEXT,
  "executedByName" TEXT,
  "executedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MoneyRequest_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MoneyRequest_sourceAccountId_fkey" FOREIGN KEY ("sourceAccountId") REFERENCES "CashAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "MoneyRequest_targetAccountId_fkey" FOREIGN KEY ("targetAccountId") REFERENCES "CashAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "MoneyRequest_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "StaffUser"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MoneyRequest_directorDecisionById_fkey" FOREIGN KEY ("directorDecisionById") REFERENCES "StaffUser"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "MoneyRequest_executedById_fkey" FOREIGN KEY ("executedById") REFERENCES "StaffUser"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "MoneyRequest_requestNumber_key" ON "MoneyRequest"("requestNumber");
CREATE INDEX IF NOT EXISTS "MoneyRequest_status_createdAt_idx" ON "MoneyRequest"("status", "createdAt");
CREATE INDEX IF NOT EXISTS "MoneyRequest_requestType_status_idx" ON "MoneyRequest"("requestType", "status");
CREATE INDEX IF NOT EXISTS "MoneyRequest_purchaseOrderId_idx" ON "MoneyRequest"("purchaseOrderId");
CREATE INDEX IF NOT EXISTS "MoneyRequest_supplierInvoiceId_idx" ON "MoneyRequest"("supplierInvoiceId");

-- 5. Collision-free sequences & LPO Budget Account
CREATE SEQUENCE IF NOT EXISTS "seq_sales_invoice" START WITH 1001;
CREATE SEQUENCE IF NOT EXISTS "seq_credit_note" START WITH 101;
CREATE SEQUENCE IF NOT EXISTS "seq_money_request" START WITH 101;

INSERT INTO "CashAccount" ("id", "code", "name", "accountType", "balanceKes", "active", "createdAt", "updatedAt")
VALUES ('acc-lpo-budget', 'LPO-BUDGET', 'LPO Procurement Budget Account', 'LPO_BUDGET', 0, true, NOW(), NOW())
ON CONFLICT ("code") DO NOTHING;
