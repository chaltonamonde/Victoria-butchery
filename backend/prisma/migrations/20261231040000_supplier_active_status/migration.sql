-- Additive, reversible migration: allow Director (ADMIN) and Manager (OPS) to remove unused suppliers or deactivate/reactivate suppliers cleanly while protecting LPO/bill history.
ALTER TABLE "Supplier" ADD COLUMN IF NOT EXISTS "active" BOOLEAN NOT NULL DEFAULT true;

