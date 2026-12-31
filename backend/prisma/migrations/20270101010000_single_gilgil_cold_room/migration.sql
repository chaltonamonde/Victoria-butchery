-- Consolidate active cold storage into the single Gilgil Main Cold Room
-- Preserves deactivated Nakuru/Nairobi cold rooms for audit history (non-destructive)

ALTER TABLE "ColdRoom"
  ADD COLUMN IF NOT EXISTS "active" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "isStoreHub" BOOLEAN NOT NULL DEFAULT false;

-- In production, promote Gilgil's cold room to "Gilgil Main Cold Room" and deactivate all others
UPDATE "ColdRoom"
SET "name" = 'Gilgil Main Cold Room',
    "active" = true,
    "isStoreHub" = true
WHERE "id" = 'cmxmzgqdj0002hzi4vfeyo8rl';

UPDATE "ColdRoom"
SET "active" = false,
    "isStoreHub" = false
WHERE "id" <> 'cmxmzgqdj0002hzi4vfeyo8rl'
  AND EXISTS (SELECT 1 FROM "ColdRoom" WHERE "id" = 'cmxmzgqdj0002hzi4vfeyo8rl');

-- Re-route open orders and requisitions from the retired Nakuru hub to Gilgil Main
UPDATE "PurchaseOrder"
SET "destinationBranchId" = 'cmxmzgon10000hzi4qldymw5c'
WHERE "destinationBranchId" = 'cmxdr06wr0000hz0w8l9jewqx'
  AND EXISTS (SELECT 1 FROM "Branch" WHERE "id" = 'cmxmzgon10000hzi4qldymw5c');

UPDATE "StockRequisition"
SET "targetBranchId" = 'cmxmzgon10000hzi4qldymw5c'
WHERE "targetBranchId" = 'cmxdr06wr0000hz0w8l9jewqx'
  AND EXISTS (SELECT 1 FROM "Branch" WHERE "id" = 'cmxmzgon10000hzi4qldymw5c');

