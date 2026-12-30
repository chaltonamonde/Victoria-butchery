-- Strictly additive migration:
-- 1. Add FISH category to ProductCategory enum (Fish Fillet, Whole Tilapia)
-- 2. Allow ButcheryProductSetting.retailPriceKes to be NULL so newly added items stay unpriced until Finance sets prices

ALTER TYPE "ProductCategory" ADD VALUE IF NOT EXISTS 'FISH';

ALTER TABLE "ButcheryProductSetting"
  ALTER COLUMN "retailPriceKes" DROP NOT NULL;

