-- Additive enum values for Meat Products catalog standardization (non-destructive)
ALTER TYPE "ProductCategory" ADD VALUE IF NOT EXISTS 'GOAT';
ALTER TYPE "ProductCategory" ADD VALUE IF NOT EXISTS 'LAMB';
ALTER TYPE "ProductCategory" ADD VALUE IF NOT EXISTS 'MUTTON';
ALTER TYPE "ProductCategory" ADD VALUE IF NOT EXISTS 'CAPON';
ALTER TYPE "ProductCategory" ADD VALUE IF NOT EXISTS 'PORK';

