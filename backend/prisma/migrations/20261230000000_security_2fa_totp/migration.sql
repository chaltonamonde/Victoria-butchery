-- Strictly additive migration: Two-Step Login (TOTP 2FA + single-use recovery codes)
-- Safe for existing Neon production records; zero drops or destructive changes.

ALTER TABLE "StaffUser"
  ADD COLUMN IF NOT EXISTS "totpSecretEnc" TEXT,
  ADD COLUMN IF NOT EXISTS "totpEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "totpEnrolledAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "recoveryCodeHashes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

CREATE TABLE IF NOT EXISTS "AuthMfaChallenge" (
  "id" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "mode" TEXT NOT NULL,
  "pendingSecretEnc" TEXT,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "consumedAt" TIMESTAMP(3),
  "ipAddress" TEXT,
  "userAgent" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "AuthMfaChallenge_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "AuthMfaChallenge_tokenHash_key"
  ON "AuthMfaChallenge"("tokenHash");

CREATE INDEX IF NOT EXISTS "AuthMfaChallenge_userId_expiresAt_idx"
  ON "AuthMfaChallenge"("userId", "expiresAt");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'AuthMfaChallenge_userId_fkey'
  ) THEN
    ALTER TABLE "AuthMfaChallenge"
      ADD CONSTRAINT "AuthMfaChallenge_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "StaffUser"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

