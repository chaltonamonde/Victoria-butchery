-- Additive migration: allow Admin to set custom login usernames on staff accounts
ALTER TABLE "StaffUser"
  ADD COLUMN IF NOT EXISTS "username" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "StaffUser_username_key"
  ON "StaffUser"("username");

-- Pre-populate login usernames for existing single-token username-like staff names
-- (e.g. Finance.brian -> finance.brian, procuament.hillary -> procuament.hillary) when unique
UPDATE "StaffUser" s
SET "username" = LOWER(TRIM(s.name))
WHERE s."username" IS NULL
  AND TRIM(s.name) ~ '^[A-Za-z0-9._-]{3,50}$'
  AND NOT EXISTS (
    SELECT 1
    FROM "StaffUser" other
    WHERE other.id <> s.id
      AND LOWER(TRIM(COALESCE(other."username", other.name))) = LOWER(TRIM(s.name))
  );

