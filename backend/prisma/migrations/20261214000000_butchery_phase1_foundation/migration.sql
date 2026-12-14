-- Butchery Subsystem Phase 1 Foundation (100% Additive: NO drops, NO renames, NO alterations to existing columns)

-- 1. Extend Role, ProductCategory, SellingUnit enums
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'BUTCHERY_SALESPERSON';

ALTER TYPE "ProductCategory" ADD VALUE IF NOT EXISTS 'CHICKEN';
ALTER TYPE "ProductCategory" ADD VALUE IF NOT EXISTS 'SOUP';
ALTER TYPE "ProductCategory" ADD VALUE IF NOT EXISTS 'OTHER';

ALTER TYPE "SellingUnit" ADD VALUE IF NOT EXISTS 'PIECE';
ALTER TYPE "SellingUnit" ADD VALUE IF NOT EXISTS 'CUP';

-- 2. Add Butchery Subsystem enums
DO $$ BEGIN
  CREATE TYPE "RetailButcheryStatus" AS ENUM ('ACTIVE', 'COMING_SOON', 'PAUSED', 'PLANT_ONLY');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "CutCostingMethod" AS ENUM ('SALES_VALUE_ALLOCATION', 'MANUAL_RECIPE', 'STANDARD_COST');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

-- 3. Add ButcheryBranchConfig (1-to-1 additive extension for Branch retail status & per-branch till/scale settings)
CREATE TABLE IF NOT EXISTS "ButcheryBranchConfig" (
  "id" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "retailStatus" "RetailButcheryStatus" NOT NULL DEFAULT 'COMING_SOON',
  "isMainButchery" BOOLEAN NOT NULL DEFAULT false,
  "mpesaMode" TEXT NOT NULL DEFAULT 'SANDBOX',
  "mpesaTransactionType" TEXT NOT NULL DEFAULT 'CustomerBuyGoodsOnline',
  "mpesaTillNumber" TEXT,
  "mpesaStoreNumber" TEXT,
  "scaleProtocol" TEXT NOT NULL DEFAULT 'MANUAL_ONLY',
  "allowOfflineSales" BOOLEAN NOT NULL DEFAULT true,
  "notes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "ButcheryBranchConfig_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ButcheryBranchConfig_branchId_key" ON "ButcheryBranchConfig"("branchId");
CREATE INDEX IF NOT EXISTS "ButcheryBranchConfig_retailStatus_isMainButchery_idx" ON "ButcheryBranchConfig"("retailStatus", "isMainButchery");

DO $$ BEGIN
  ALTER TABLE "ButcheryBranchConfig"
    ADD CONSTRAINT "ButcheryBranchConfig_branchId_fkey"
    FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

-- 4. Add ButcheryProductSetting (1-to-1 additive extension for retail counter pricing & carcass/recipe costing)
CREATE TABLE IF NOT EXISTS "ButcheryProductSetting" (
  "id" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "availableInButchery" BOOLEAN NOT NULL DEFAULT true,
  "retailPriceKes" DECIMAL(14,2) NOT NULL,
  "costingMethod" "CutCostingMethod" NOT NULL DEFAULT 'SALES_VALUE_ALLOCATION',
  "manualRecipeCostKes" DECIMAL(14,2),
  "carcassSourceProductId" TEXT,
  "displayOrder" INTEGER NOT NULL DEFAULT 100,
  "quickSalePinned" BOOLEAN NOT NULL DEFAULT false,
  "updatedByName" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "ButcheryProductSetting_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ButcheryProductSetting_productId_key" ON "ButcheryProductSetting"("productId");
CREATE INDEX IF NOT EXISTS "ButcheryProductSetting_availableInButchery_displayOrder_idx" ON "ButcheryProductSetting"("availableInButchery", "displayOrder");

DO $$ BEGIN
  ALTER TABLE "ButcheryProductSetting"
    ADD CONSTRAINT "ButcheryProductSetting_productId_fkey"
    FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

