-- Butchery Subsystem Phase 6: Per-Branch BuyGoods M-Pesa Prompt Tracking (100% Additive)

DO $$ BEGIN
  CREATE TYPE "ButcheryMpesaPromptStatus" AS ENUM ('PENDING', 'CONFIRMED', 'FAILED', 'CANCELLED');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

CREATE TABLE IF NOT EXISTS "ButcheryMpesaPrompt" (
  "id" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "checkoutRequestId" TEXT NOT NULL,
  "merchantRequestId" TEXT NOT NULL,
  "phone254" TEXT NOT NULL,
  "amountKes" DECIMAL(14,2) NOT NULL,
  "tillNumber" TEXT NOT NULL,
  "storeNumber" TEXT NOT NULL,
  "transactionType" TEXT NOT NULL DEFAULT 'CustomerBuyGoodsOnline',
  "mpesaMode" TEXT NOT NULL DEFAULT 'SANDBOX',
  "simulated" BOOLEAN NOT NULL DEFAULT true,
  "status" "ButcheryMpesaPromptStatus" NOT NULL DEFAULT 'PENDING',
  "mpesaReceiptCode" TEXT,
  "resultDesc" TEXT,
  "customerMessage" TEXT,
  "linkedSaleId" TEXT,
  "requestedById" TEXT NOT NULL,
  "requestedByName" TEXT NOT NULL,
  "confirmedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "ButcheryMpesaPrompt_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ButcheryMpesaPrompt_checkoutRequestId_key" ON "ButcheryMpesaPrompt"("checkoutRequestId");
CREATE INDEX IF NOT EXISTS "ButcheryMpesaPrompt_branchId_status_createdAt_idx" ON "ButcheryMpesaPrompt"("branchId", "status", "createdAt");
CREATE INDEX IF NOT EXISTS "ButcheryMpesaPrompt_mpesaReceiptCode_idx" ON "ButcheryMpesaPrompt"("mpesaReceiptCode");

DO $$ BEGIN
  ALTER TABLE "ButcheryMpesaPrompt" ADD CONSTRAINT "ButcheryMpesaPrompt_branchId_fkey"
    FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

