-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "catchWeightByName" TEXT,
ADD COLUMN     "catchWeightRecordedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "OrderItem" ADD COLUMN     "actualWeightKg" DECIMAL(12,3),
ADD COLUMN     "orderedWeightKg" DECIMAL(12,3);

-- CreateTable
CREATE TABLE "MpesaC2bTransaction" (
    "id" TEXT NOT NULL,
    "transId" TEXT NOT NULL,
    "transTime" TEXT NOT NULL,
    "transAmount" DECIMAL(14,2) NOT NULL,
    "businessShortCode" TEXT NOT NULL,
    "billRefNumber" TEXT NOT NULL,
    "msisdn" TEXT NOT NULL,
    "payerName" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'UNMATCHED',
    "matchedCustomerId" TEXT,
    "matchedOrderId" TEXT,
    "paymentId" TEXT,
    "matchedByName" TEXT,
    "matchedAt" TIMESTAMP(3),
    "rawPayload" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MpesaC2bTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomerOrderGuideItem" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "defaultQuantityUnits" DECIMAL(12,3) NOT NULL,
    "parLevelKg" DECIMAL(12,3) NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CustomerOrderGuideItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ColdRoomReading" (
    "id" TEXT NOT NULL,
    "coldRoomId" TEXT NOT NULL,
    "tempC" DECIMAL(5,2) NOT NULL,
    "targetTempC" DECIMAL(5,2) NOT NULL,
    "humidityPct" INTEGER NOT NULL,
    "isExcursion" BOOLEAN NOT NULL DEFAULT false,
    "recordedByName" TEXT NOT NULL,
    "acknowledgedByName" TEXT,
    "acknowledgedAt" TIMESTAMP(3),
    "triageNote" TEXT,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ColdRoomReading_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MpesaC2bTransaction_transId_key" ON "MpesaC2bTransaction"("transId");

-- CreateIndex
CREATE INDEX "MpesaC2bTransaction_status_createdAt_idx" ON "MpesaC2bTransaction"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "CustomerOrderGuideItem_customerId_productId_key" ON "CustomerOrderGuideItem"("customerId", "productId");

-- CreateIndex
CREATE INDEX "ColdRoomReading_coldRoomId_recordedAt_idx" ON "ColdRoomReading"("coldRoomId", "recordedAt");

-- AddForeignKey
ALTER TABLE "CustomerOrderGuideItem" ADD CONSTRAINT "CustomerOrderGuideItem_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerOrderGuideItem" ADD CONSTRAINT "CustomerOrderGuideItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ColdRoomReading" ADD CONSTRAINT "ColdRoomReading_coldRoomId_fkey" FOREIGN KEY ("coldRoomId") REFERENCES "ColdRoom"("id") ON DELETE CASCADE ON UPDATE CASCADE;

