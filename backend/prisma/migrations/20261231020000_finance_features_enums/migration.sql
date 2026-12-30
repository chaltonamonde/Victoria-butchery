-- Strictly additive enum extensions (committed before table definitions)

ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'CLIENT';

ALTER TYPE "PriceChangeType" ADD VALUE IF NOT EXISTS 'CUSTOMER_SPECIAL_PRICE';
ALTER TYPE "PriceChangeType" ADD VALUE IF NOT EXISTS 'ITEM_METADATA';

ALTER TYPE "SellingUnit" ADD VALUE IF NOT EXISTS 'PACK';

ALTER TYPE "LedgerEntryType" ADD VALUE IF NOT EXISTS 'MONEY_TRANSFER';
ALTER TYPE "LedgerEntryType" ADD VALUE IF NOT EXISTS 'REVERSAL';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'InvoiceStatus') THEN
    CREATE TYPE "InvoiceStatus" AS ENUM ('ISSUED', 'PARTIALLY_PAID', 'PAID', 'CANCELLED');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'MoneyRequestType') THEN
    CREATE TYPE "MoneyRequestType" AS ENUM (
      'SUPPLIER_PAYMENT',
      'DEBT_PAYOUT',
      'WAGES',
      'ACCOUNT_TRANSFER',
      'LPO_TOPUP',
      'PETTY_CASH_TOPUP',
      'EXPENSE_PAYOUT',
      'REVERSAL'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'MoneyRequestStatus') THEN
    CREATE TYPE "MoneyRequestStatus" AS ENUM (
      'PENDING_DIRECTOR_APPROVAL',
      'APPROVED',
      'REJECTED',
      'EXECUTED'
    );
  END IF;
END $$;
