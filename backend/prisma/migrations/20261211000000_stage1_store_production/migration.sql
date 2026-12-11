-- AlterEnum: Add Store and Production roles
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'STORE';
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'PRODUCTION';

-- CreateEnum: Shared document lifecycle statuses & Store-Production movement types
CREATE TYPE "DocumentStatus" AS ENUM ('DRAFT', 'PENDING', 'APPROVED', 'REJECTED', 'COMPLETED');
CREATE TYPE "StoreMovementType" AS ENUM (
  'SUPPLIER_TO_STORE',
  'STORE_TO_PRODUCTION',
  'PRODUCTION_TO_STORE',
  'PRODUCTION_TO_BUTCHERY',
  'PRODUCTION_TO_ORDER'
);

-- AlterTable: Separate cold-room STORE stock batches from PRODUCTION floor batches safely
ALTER TABLE "StockBatch" ADD COLUMN "locationStage" TEXT NOT NULL DEFAULT 'STORE';
CREATE INDEX "StockBatch_locationStage_remainingKg_idx" ON "StockBatch"("locationStage", "remainingKg");

-- CreateTable: Store Stock Requisitions sent straight to Procurement
CREATE TABLE "StockRequisition" (
  "id" TEXT NOT NULL,
  "reqNumber" TEXT NOT NULL,
  "status" "DocumentStatus" NOT NULL DEFAULT 'DRAFT',
  "title" TEXT NOT NULL,
  "notes" TEXT,
  "rejectionReason" TEXT,
  "targetBranchId" TEXT NOT NULL,
  "requestedById" TEXT NOT NULL,
  "requestedByName" TEXT NOT NULL,
  "reviewedByName" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "submittedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StockRequisition_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "StockRequisition_reqNumber_key" ON "StockRequisition"("reqNumber");
CREATE INDEX "StockRequisition_status_createdAt_idx" ON "StockRequisition"("status", "createdAt");

ALTER TABLE "StockRequisition"
  ADD CONSTRAINT "StockRequisition_requestedById_fkey"
  FOREIGN KEY ("requestedById") REFERENCES "StaffUser"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "StockRequisitionItem" (
  "id" TEXT NOT NULL,
  "requisitionId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "requestedKg" DECIMAL(12,3) NOT NULL,
  "currentStockKg" DECIMAL(12,3) NOT NULL,
  "purpose" TEXT,
  CONSTRAINT "StockRequisitionItem_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "StockRequisitionItem"
  ADD CONSTRAINT "StockRequisitionItem_requisitionId_fkey"
  FOREIGN KEY ("requisitionId") REFERENCES "StockRequisition"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateTable: Full Stock Movement & Issue/Return Ledger
CREATE TABLE "StoreMovement" (
  "id" TEXT NOT NULL,
  "movementCode" TEXT NOT NULL,
  "movementType" "StoreMovementType" NOT NULL,
  "status" "DocumentStatus" NOT NULL DEFAULT 'PENDING',
  "batchId" TEXT,
  "productId" TEXT NOT NULL,
  "fromColdRoomId" TEXT,
  "toColdRoomId" TEXT,
  "targetBranchId" TEXT,
  "targetOrderId" TEXT,
  "poId" TEXT,
  "grnId" TEXT,
  "processingRunId" TEXT,
  "quantityKg" DECIMAL(12,3) NOT NULL,
  "unitCostPerKg" DECIMAL(14,2),
  "notes" TEXT,
  "rejectionReason" TEXT,
  "createdById" TEXT NOT NULL,
  "createdByName" TEXT NOT NULL,
  "receivedById" TEXT,
  "receivedByName" TEXT,
  "receivedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StoreMovement_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "StoreMovement_movementCode_key" ON "StoreMovement"("movementCode");
CREATE INDEX "StoreMovement_movementType_status_createdAt_idx" ON "StoreMovement"("movementType", "status", "createdAt");

-- CreateTable: Cross-role workflow notifications
CREATE TABLE "RoleNotification" (
  "id" TEXT NOT NULL,
  "targetRole" "Role" NOT NULL,
  "title" TEXT NOT NULL,
  "message" TEXT NOT NULL,
  "module" TEXT NOT NULL,
  "referenceType" TEXT NOT NULL,
  "referenceId" TEXT NOT NULL,
  "isRead" BOOLEAN NOT NULL DEFAULT false,
  "readAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RoleNotification_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "RoleNotification_targetRole_isRead_createdAt_idx" ON "RoleNotification"("targetRole", "isRead", "createdAt");

-- Collision-free sequences for Requisitions, Store Movements, and Production Batches
CREATE SEQUENCE IF NOT EXISTS "seq_requisition_number";
CREATE SEQUENCE IF NOT EXISTS "seq_movement_number";
CREATE SEQUENCE IF NOT EXISTS "seq_production_batch";

SELECT setval('seq_requisition_number', 100, false);
SELECT setval('seq_movement_number', 100, false);
SELECT setval('seq_production_batch', 100, false);

