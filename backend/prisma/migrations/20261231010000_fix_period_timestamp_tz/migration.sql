-- Ensure FinancialPeriod startDate/endDate (TIMESTAMP(3) without time zone) use exact UTC equivalents
-- of Africa/Nairobi (+03:00) boundaries regardless of PostgreSQL session TimeZone setting.
UPDATE "FinancialPeriod"
SET
  "startDate" = '2026-11-30 21:00:00.000'::timestamp,
  "endDate"   = '2026-12-31 20:59:59.999'::timestamp,
  "updatedAt" = CURRENT_TIMESTAMP
WHERE "periodKey" = '2026-12'
  AND (
    "startDate" = '2026-12-01 00:00:00.000'::timestamp
    OR "endDate" = '2026-12-31 23:59:59.999'::timestamp
  );

UPDATE "FinancialPeriod"
SET
  "startDate" = '2025-12-31 21:00:00.000'::timestamp,
  "endDate"   = '2026-12-31 20:59:59.999'::timestamp,
  "updatedAt" = CURRENT_TIMESTAMP
WHERE "periodKey" = '2026'
  AND (
    "startDate" = '2026-01-01 00:00:00.000'::timestamp
    OR "endDate" = '2026-12-31 23:59:59.999'::timestamp
  );

