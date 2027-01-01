-- Additive, reversible migration for Customer Management fields and initial Customers
ALTER TABLE "Customer"
  ADD COLUMN IF NOT EXISTS "customerType" TEXT NOT NULL DEFAULT 'Other',
  ADD COLUMN IF NOT EXISTS "contactPerson" TEXT,
  ADD COLUMN IF NOT EXISTS "deliveryAddress" TEXT,
  ALTER COLUMN "tier" SET DEFAULT 'CORPORATE_HOTEL',
  ALTER COLUMN "city" SET DEFAULT '',
  ALTER COLUMN "route" SET DEFAULT '',
  ALTER COLUMN "phone" SET DEFAULT '',
  ALTER COLUMN "paymentTermsDays" DROP NOT NULL,
  ALTER COLUMN "paymentTermsDays" DROP DEFAULT;

UPDATE "Customer"
SET "customerType" = CASE
  WHEN "tier" = 'CORPORATE_HOTEL' THEN 'Hotel'
  WHEN "tier" = 'KEY_SUPERMARKET' THEN 'Supermarket'
  WHEN "tier" = 'SMALL_BUTCHERY' THEN 'Butchery'
  WHEN "tier" = 'INTERNAL_BRANCH' THEN 'Internal Branch'
  ELSE 'Other'
END
WHERE "customerType" = 'Other';

-- Seed the 4 requested customers if they do not already exist (idempotent)
DO $$
DECLARE
  default_branch_id TEXT;
  next_seq INT;
  rec RECORD;
  new_code TEXT;
  new_id TEXT;
BEGIN
  SELECT id INTO default_branch_id
  FROM "Branch"
  WHERE code = 'GLG-MAIN'
  LIMIT 1;

  IF default_branch_id IS NULL THEN
    SELECT id INTO default_branch_id
    FROM "Branch"
    ORDER BY "isCentralPlant" ASC, "createdAt" ASC
    LIMIT 1;
  END IF;

  IF default_branch_id IS NULL THEN
    RETURN;
  END IF;

  SELECT COALESCE(MAX(NULLIF(regexp_replace(code, '\D', '', 'g'), '')::INT), 0)
  INTO next_seq
  FROM "Customer"
  WHERE code ~ '^CLT-\d+$';

  FOR rec IN
    SELECT * FROM (VALUES
      ('Savannah Hotel', 'Hotel', 'CORPORATE_HOTEL'::"CustomerTier", ''),
      ('Sahara Hotel', 'Hotel', 'CORPORATE_HOTEL'::"CustomerTier", ''),
      ('NYS Nairobi', 'Institution', 'CORPORATE_HOTEL'::"CustomerTier", 'Nairobi'),
      ('NYS Gilgil', 'Institution', 'CORPORATE_HOTEL'::"CustomerTier", 'Gilgil')
    ) AS v(c_name, c_type, c_tier, c_city)
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM "Customer" WHERE LOWER(TRIM(name)) = LOWER(TRIM(rec.c_name))
    ) THEN
      next_seq := next_seq + 1;
      new_code := 'CLT-' || LPAD(next_seq::TEXT, 3, '0');
      WHILE EXISTS (SELECT 1 FROM "Customer" WHERE code = new_code) LOOP
        next_seq := next_seq + 1;
        new_code := 'CLT-' || LPAD(next_seq::TEXT, 3, '0');
      END LOOP;
      new_id := 'cust-' || LOWER(regexp_replace(rec.c_name, '[^a-zA-Z0-9]+', '-', 'g')) || '-' || LPAD(next_seq::TEXT, 3, '0');
      INSERT INTO "Customer" (
        id, code, name, "customerType", tier, city, route, phone,
        "creditLimitKes", "currentBalanceKes", "paymentTermsDays", "overdueDays",
        active, "createdAt", "updatedAt", "branchId"
      ) VALUES (
        new_id, new_code, rec.c_name, rec.c_type, rec.c_tier, rec.c_city, rec.c_city, '',
        0, 0, NULL, 0,
        true, NOW(), NOW(), default_branch_id
      );
    END IF;
  END LOOP;
END $$;

