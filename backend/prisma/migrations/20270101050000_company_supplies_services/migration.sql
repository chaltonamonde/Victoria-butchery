-- CreateEnum
CREATE TYPE "SupplyRecordType" AS ENUM ('ITEM_PURCHASE', 'FUEL', 'EQUIPMENT_REPAIR', 'SERVICE');

-- CreateEnum
CREATE TYPE "SupplyMovementType" AS ENUM ('OPENING', 'RECEIPT_GRN', 'ISSUE_RELEASED', 'ADJUSTMENT');

-- CreateEnum
CREATE TYPE "SupplyReqStatus" AS ENUM ('DRAFT', 'PENDING_PROCUREMENT', 'SENT_BACK_TO_STORE', 'APPROVED_FOR_LPO', 'LPO_CREATED', 'FULFILLED', 'REJECTED');

-- CreateEnum
CREATE TYPE "SupplyLpoStatus" AS ENUM ('DRAFT', 'PENDING_FINANCE_APPROVAL', 'PENDING_MANAGER_APPROVAL', 'PENDING_DIRECTOR_APPROVAL', 'PENDING_FINANCE_RELEASE', 'READY_TO_SEND_SUPPLIER', 'SENT_TO_SUPPLIER', 'PARTIALLY_RECEIVED', 'GOODS_RECEIVED', 'SERVICE_CONFIRMED', 'CLOSED_PAID', 'SENT_BACK_TO_PROCUREMENT', 'REJECTED');

-- CreateEnum
CREATE TYPE "SupplyGrnStatus" AS ENUM ('RECORDED', 'SENT_TO_PROCUREMENT', 'RETURNED_TO_STORE', 'PROCUREMENT_APPROVED');

-- CreateEnum
CREATE TYPE "SupplyVoucherStatus" AS ENUM ('PENDING_ADMIN_APPROVAL', 'ADMIN_APPROVED', 'REJECTED', 'PAID');

-- AlterTable
ALTER TABLE "ButcheryDailySale" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "CashAccount" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "CashTransaction" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "ClientDebt" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "CustomerProductPrice" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "ExpenseRecord" ADD COLUMN     "sourceSupplyVoucherId" TEXT;

-- AlterTable
ALTER TABLE "FinancialPeriod" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "Invoice" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "MoneyRequest" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "ProductionStockRequest" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "StockRequisition" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "StoreMovement" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "SupplierInvoice" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- CreateTable
CREATE TABLE "SupplyCategory" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "codePrefix" TEXT NOT NULL,
    "description" TEXT,
    "nextSeq" INTEGER NOT NULL DEFAULT 1,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT,
    "createdByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SupplyCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplyItem" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "unit" TEXT NOT NULL DEFAULT 'piece',
    "reorderLevel" DECIMAL(12,3) NOT NULL DEFAULT 0,
    "currentQty" DECIMAL(12,3) NOT NULL DEFAULT 0,
    "defaultUnitCostKes" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "departmentDefault" TEXT,
    "notes" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT,
    "createdByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "categoryId" TEXT NOT NULL,

    CONSTRAINT "SupplyItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplyVendor" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "branch" TEXT NOT NULL DEFAULT '',
    "exactLocation" TEXT NOT NULL,
    "phone" TEXT NOT NULL DEFAULT '',
    "suppliesWhat" TEXT NOT NULL,
    "notes" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "payableBalanceKes" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "createdById" TEXT,
    "createdByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SupplyVendor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplyStockMovement" (
    "id" TEXT NOT NULL,
    "movementCode" TEXT NOT NULL,
    "movementType" "SupplyMovementType" NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'RELEASED',
    "qtyDelta" DECIMAL(12,3) NOT NULL,
    "qtyBefore" DECIMAL(12,3) NOT NULL,
    "qtyAfter" DECIMAL(12,3) NOT NULL,
    "unitCostKes" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "recipientName" TEXT,
    "department" TEXT,
    "movementDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reason" TEXT,
    "notes" TEXT,
    "referenceCode" TEXT,
    "actorId" TEXT,
    "actorName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "itemId" TEXT NOT NULL,
    "branchId" TEXT,
    "grnId" TEXT,

    CONSTRAINT "SupplyStockMovement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplyEquipment" (
    "id" TEXT NOT NULL,
    "equipmentCode" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "categoryName" TEXT NOT NULL DEFAULT 'Equipment',
    "serialOrReg" TEXT,
    "location" TEXT NOT NULL,
    "department" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "notes" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT,
    "createdByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "branchId" TEXT,

    CONSTRAINT "SupplyEquipment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplyRequisition" (
    "id" TEXT NOT NULL,
    "reqNumber" TEXT NOT NULL,
    "requestType" "SupplyRecordType" NOT NULL DEFAULT 'ITEM_PURCHASE',
    "title" TEXT NOT NULL,
    "department" TEXT NOT NULL DEFAULT 'Administration',
    "workflowStatus" "SupplyReqStatus" NOT NULL DEFAULT 'PENDING_PROCUREMENT',
    "notes" TEXT,
    "rejectionReason" TEXT,
    "comment" TEXT,
    "requestedById" TEXT NOT NULL,
    "requestedByName" TEXT NOT NULL,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedById" TEXT,
    "reviewedByName" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "sentBackAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "vendorId" TEXT,
    "branchId" TEXT,
    "equipmentId" TEXT,

    CONSTRAINT "SupplyRequisition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplyRequisitionItem" (
    "id" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "unit" TEXT NOT NULL DEFAULT 'piece',
    "requestedQty" DECIMAL(12,3) NOT NULL,
    "estimatedUnitCostKes" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "requisitionId" TEXT NOT NULL,
    "supplyItemId" TEXT,

    CONSTRAINT "SupplyRequisitionItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplyLpo" (
    "id" TEXT NOT NULL,
    "poNumber" TEXT NOT NULL,
    "requestType" "SupplyRecordType" NOT NULL DEFAULT 'ITEM_PURCHASE',
    "workflowStatus" "SupplyLpoStatus" NOT NULL DEFAULT 'PENDING_FINANCE_APPROVAL',
    "expectedDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "department" TEXT NOT NULL DEFAULT 'Administration',
    "location" TEXT,
    "description" TEXT,
    "totalKes" DECIMAL(14,2) NOT NULL,
    "paidKes" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "financeApprovedById" TEXT,
    "financeApprovedByName" TEXT,
    "financeApprovedAt" TIMESTAMP(3),
    "financeComment" TEXT,
    "managerApprovedById" TEXT,
    "managerApprovedByName" TEXT,
    "managerApprovedAt" TIMESTAMP(3),
    "managerComment" TEXT,
    "directorApprovedById" TEXT,
    "directorApprovedByName" TEXT,
    "directorApprovedAt" TIMESTAMP(3),
    "directorComment" TEXT,
    "releasedToProcurementById" TEXT,
    "releasedToProcurementByName" TEXT,
    "releasedToProcurementAt" TIMESTAMP(3),
    "sentToVendorAt" TIMESTAMP(3),
    "sentToVendorByName" TEXT,
    "dispatchChannel" TEXT,
    "sentBackByName" TEXT,
    "sentBackByRole" "Role",
    "sentBackAt" TIMESTAMP(3),
    "rejectionReason" TEXT,
    "rejectedByName" TEXT,
    "rejectedByRole" "Role",
    "rejectedAt" TIMESTAMP(3),
    "serviceDoneConfirmedAt" TIMESTAMP(3),
    "serviceDoneById" TEXT,
    "serviceDoneByName" TEXT,
    "serviceReceiptRef" TEXT,
    "serviceCompletionNote" TEXT,
    "finalCostKes" DECIMAL(14,2),
    "createdById" TEXT NOT NULL,
    "createdByName" TEXT NOT NULL,
    "submittedAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "vendorId" TEXT NOT NULL,
    "requisitionId" TEXT,
    "branchId" TEXT,
    "equipmentId" TEXT,

    CONSTRAINT "SupplyLpo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplyLpoItem" (
    "id" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "unit" TEXT NOT NULL DEFAULT 'piece',
    "orderedQty" DECIMAL(12,3) NOT NULL,
    "receivedQty" DECIMAL(12,3) NOT NULL DEFAULT 0,
    "unitCostKes" DECIMAL(14,2) NOT NULL,
    "lineTotalKes" DECIMAL(14,2) NOT NULL,
    "poId" TEXT NOT NULL,
    "supplyItemId" TEXT,

    CONSTRAINT "SupplyLpoItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplyGrn" (
    "id" TEXT NOT NULL,
    "grnNumber" TEXT NOT NULL,
    "receivedById" TEXT,
    "receivedByName" TEXT NOT NULL,
    "receivedDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deliveryNoteNumber" TEXT NOT NULL,
    "condition" TEXT NOT NULL DEFAULT 'Good',
    "conditionNotes" TEXT,
    "orderedQtySnapshot" DECIMAL(12,3) NOT NULL,
    "receivedQty" DECIMAL(12,3) NOT NULL,
    "acceptedQty" DECIMAL(12,3) NOT NULL,
    "rejectedQty" DECIMAL(12,3) NOT NULL DEFAULT 0,
    "acceptedValueKes" DECIMAL(14,2) NOT NULL,
    "grnStatus" "SupplyGrnStatus" NOT NULL DEFAULT 'RECORDED',
    "sentToProcurementAt" TIMESTAMP(3),
    "sentToProcurementByName" TEXT,
    "procurementCheckedById" TEXT,
    "procurementCheckedByName" TEXT,
    "procurementCheckedAt" TIMESTAMP(3),
    "procurementReturnReason" TEXT,
    "procurementApprovalNote" TEXT,
    "supplierInvoiceRef" TEXT,
    "supplierInvoiceDate" TIMESTAMP(3),
    "supplierInvoiceKes" DECIMAL(14,2),
    "stockPostedAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP,
    "printCount" INTEGER NOT NULL DEFAULT 0,
    "lastPrintedAt" TIMESTAMP(3),
    "lastPrintedByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "poId" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,

    CONSTRAINT "SupplyGrn_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplyGrnLine" (
    "id" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "unit" TEXT NOT NULL DEFAULT 'piece',
    "orderedQty" DECIMAL(12,3) NOT NULL,
    "receivedQty" DECIMAL(12,3) NOT NULL,
    "acceptedQty" DECIMAL(12,3) NOT NULL,
    "rejectedQty" DECIMAL(12,3) NOT NULL DEFAULT 0,
    "unitCostKes" DECIMAL(14,2) NOT NULL,
    "acceptedValueKes" DECIMAL(14,2) NOT NULL,
    "grnId" TEXT NOT NULL,
    "poItemId" TEXT NOT NULL,
    "supplyItemId" TEXT,

    CONSTRAINT "SupplyGrnLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplyFuelLog" (
    "id" TEXT NOT NULL,
    "fuelCode" TEXT NOT NULL,
    "stationName" TEXT NOT NULL,
    "location" TEXT NOT NULL,
    "vehicleOrMachine" TEXT NOT NULL,
    "litres" DECIMAL(12,3) NOT NULL,
    "pricePerLitreKes" DECIMAL(12,2) NOT NULL,
    "totalKes" DECIMAL(14,2) NOT NULL,
    "receiptNumber" TEXT NOT NULL,
    "fuelledByName" TEXT NOT NULL,
    "fuelDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "department" TEXT NOT NULL DEFAULT 'Fleet & Transport',
    "notes" TEXT,
    "serviceDone" BOOLEAN NOT NULL DEFAULT false,
    "confirmedAt" TIMESTAMP(3),
    "confirmedByName" TEXT,
    "createdById" TEXT NOT NULL,
    "createdByName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "vendorId" TEXT NOT NULL,
    "branchId" TEXT,
    "equipmentId" TEXT,
    "requisitionId" TEXT,
    "lpoId" TEXT,

    CONSTRAINT "SupplyFuelLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplyRepairJob" (
    "id" TEXT NOT NULL,
    "repairCode" TEXT NOT NULL,
    "faultDescription" TEXT NOT NULL,
    "location" TEXT NOT NULL,
    "costKes" DECIMAL(14,2) NOT NULL,
    "receiptNumber" TEXT,
    "department" TEXT NOT NULL DEFAULT 'Administration',
    "serviceDone" BOOLEAN NOT NULL DEFAULT false,
    "completedAt" TIMESTAMP(3),
    "completedByName" TEXT,
    "completionNotes" TEXT,
    "repairDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT NOT NULL,
    "createdByName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "equipmentId" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "branchId" TEXT,
    "requisitionId" TEXT,
    "lpoId" TEXT,

    CONSTRAINT "SupplyRepairJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplyPaymentVoucher" (
    "id" TEXT NOT NULL,
    "voucherNumber" TEXT NOT NULL,
    "receiptNumber" TEXT,
    "voucherType" "SupplyRecordType" NOT NULL DEFAULT 'ITEM_PURCHASE',
    "status" "SupplyVoucherStatus" NOT NULL DEFAULT 'PENDING_ADMIN_APPROVAL',
    "voucherDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "department" TEXT NOT NULL DEFAULT 'Administration',
    "supplierInvoiceRef" TEXT,
    "supplierInvoiceDate" TIMESTAMP(3),
    "amountKes" DECIMAL(14,2) NOT NULL,
    "amountInWords" TEXT NOT NULL,
    "paymentMethod" TEXT NOT NULL DEFAULT 'BANK',
    "paymentMode" TEXT NOT NULL DEFAULT 'ACCOUNT',
    "sourceAccountName" TEXT,
    "paymentReference" TEXT,
    "notes" TEXT,
    "preparedById" TEXT NOT NULL,
    "preparedByName" TEXT NOT NULL,
    "preparedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approvedById" TEXT,
    "approvedByName" TEXT,
    "approvedAt" TIMESTAMP(3),
    "rejectedById" TEXT,
    "rejectedByName" TEXT,
    "rejectedAt" TIMESTAMP(3),
    "rejectionReason" TEXT,
    "printCount" INTEGER NOT NULL DEFAULT 0,
    "firstPrintedAt" TIMESTAMP(3),
    "lastPrintedAt" TIMESTAMP(3),
    "paidAmountKes" DECIMAL(14,2),
    "paymentDate" TIMESTAMP(3),
    "paidById" TEXT,
    "paidByName" TEXT,
    "paidAt" TIMESTAMP(3),
    "cashTransactionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "poId" TEXT NOT NULL,
    "grnId" TEXT,
    "fuelLogId" TEXT,
    "repairJobId" TEXT,
    "vendorId" TEXT NOT NULL,
    "branchId" TEXT,
    "sourceAccountId" TEXT,

    CONSTRAINT "SupplyPaymentVoucher_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SupplyCategory_name_key" ON "SupplyCategory"("name");

-- CreateIndex
CREATE UNIQUE INDEX "SupplyCategory_codePrefix_key" ON "SupplyCategory"("codePrefix");

-- CreateIndex
CREATE INDEX "SupplyCategory_active_name_idx" ON "SupplyCategory"("active", "name");

-- CreateIndex
CREATE UNIQUE INDEX "SupplyItem_code_key" ON "SupplyItem"("code");

-- CreateIndex
CREATE INDEX "SupplyItem_categoryId_active_idx" ON "SupplyItem"("categoryId", "active");

-- CreateIndex
CREATE INDEX "SupplyItem_name_idx" ON "SupplyItem"("name");

-- CreateIndex
CREATE UNIQUE INDEX "SupplyVendor_code_key" ON "SupplyVendor"("code");

-- CreateIndex
CREATE INDEX "SupplyVendor_active_name_idx" ON "SupplyVendor"("active", "name");

-- CreateIndex
CREATE UNIQUE INDEX "SupplyStockMovement_movementCode_key" ON "SupplyStockMovement"("movementCode");

-- CreateIndex
CREATE INDEX "SupplyStockMovement_itemId_movementDate_idx" ON "SupplyStockMovement"("itemId", "movementDate");

-- CreateIndex
CREATE INDEX "SupplyStockMovement_movementType_movementDate_idx" ON "SupplyStockMovement"("movementType", "movementDate");

-- CreateIndex
CREATE INDEX "SupplyStockMovement_department_movementDate_idx" ON "SupplyStockMovement"("department", "movementDate");

-- CreateIndex
CREATE UNIQUE INDEX "SupplyEquipment_equipmentCode_key" ON "SupplyEquipment"("equipmentCode");

-- CreateIndex
CREATE INDEX "SupplyEquipment_active_name_idx" ON "SupplyEquipment"("active", "name");

-- CreateIndex
CREATE UNIQUE INDEX "SupplyRequisition_reqNumber_key" ON "SupplyRequisition"("reqNumber");

-- CreateIndex
CREATE INDEX "SupplyRequisition_workflowStatus_createdAt_idx" ON "SupplyRequisition"("workflowStatus", "createdAt");

-- CreateIndex
CREATE INDEX "SupplyRequisition_requestType_createdAt_idx" ON "SupplyRequisition"("requestType", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "SupplyLpo_poNumber_key" ON "SupplyLpo"("poNumber");

-- CreateIndex
CREATE INDEX "SupplyLpo_workflowStatus_createdAt_idx" ON "SupplyLpo"("workflowStatus", "createdAt");

-- CreateIndex
CREATE INDEX "SupplyLpo_vendorId_createdAt_idx" ON "SupplyLpo"("vendorId", "createdAt");

-- CreateIndex
CREATE INDEX "SupplyLpo_requestType_createdAt_idx" ON "SupplyLpo"("requestType", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "SupplyGrn_grnNumber_key" ON "SupplyGrn"("grnNumber");

-- CreateIndex
CREATE INDEX "SupplyGrn_grnStatus_receivedDate_idx" ON "SupplyGrn"("grnStatus", "receivedDate");

-- CreateIndex
CREATE INDEX "SupplyGrn_poId_deliveryNoteNumber_idx" ON "SupplyGrn"("poId", "deliveryNoteNumber");

-- CreateIndex
CREATE UNIQUE INDEX "SupplyFuelLog_fuelCode_key" ON "SupplyFuelLog"("fuelCode");

-- CreateIndex
CREATE INDEX "SupplyFuelLog_fuelDate_vendorId_idx" ON "SupplyFuelLog"("fuelDate", "vendorId");

-- CreateIndex
CREATE INDEX "SupplyFuelLog_department_fuelDate_idx" ON "SupplyFuelLog"("department", "fuelDate");

-- CreateIndex
CREATE UNIQUE INDEX "SupplyRepairJob_repairCode_key" ON "SupplyRepairJob"("repairCode");

-- CreateIndex
CREATE INDEX "SupplyRepairJob_equipmentId_repairDate_idx" ON "SupplyRepairJob"("equipmentId", "repairDate");

-- CreateIndex
CREATE INDEX "SupplyRepairJob_vendorId_repairDate_idx" ON "SupplyRepairJob"("vendorId", "repairDate");

-- CreateIndex
CREATE UNIQUE INDEX "SupplyPaymentVoucher_voucherNumber_key" ON "SupplyPaymentVoucher"("voucherNumber");

-- CreateIndex
CREATE UNIQUE INDEX "SupplyPaymentVoucher_receiptNumber_key" ON "SupplyPaymentVoucher"("receiptNumber");

-- CreateIndex
CREATE INDEX "SupplyPaymentVoucher_status_createdAt_idx" ON "SupplyPaymentVoucher"("status", "createdAt");

-- CreateIndex
CREATE INDEX "SupplyPaymentVoucher_voucherType_voucherDate_idx" ON "SupplyPaymentVoucher"("voucherType", "voucherDate");

-- CreateIndex
CREATE INDEX "SupplyPaymentVoucher_vendorId_voucherDate_idx" ON "SupplyPaymentVoucher"("vendorId", "voucherDate");

-- CreateIndex
CREATE INDEX "SupplyPaymentVoucher_department_voucherDate_idx" ON "SupplyPaymentVoucher"("department", "voucherDate");

-- CreateIndex
CREATE UNIQUE INDEX "ExpenseRecord_sourceSupplyVoucherId_key" ON "ExpenseRecord"("sourceSupplyVoucherId");

-- AddForeignKey
ALTER TABLE "ExpenseRecord" ADD CONSTRAINT "ExpenseRecord_sourceSupplyVoucherId_fkey" FOREIGN KEY ("sourceSupplyVoucherId") REFERENCES "SupplyPaymentVoucher"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplyItem" ADD CONSTRAINT "SupplyItem_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "SupplyCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplyStockMovement" ADD CONSTRAINT "SupplyStockMovement_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "SupplyItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplyStockMovement" ADD CONSTRAINT "SupplyStockMovement_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplyStockMovement" ADD CONSTRAINT "SupplyStockMovement_grnId_fkey" FOREIGN KEY ("grnId") REFERENCES "SupplyGrn"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplyEquipment" ADD CONSTRAINT "SupplyEquipment_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplyRequisition" ADD CONSTRAINT "SupplyRequisition_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "SupplyVendor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplyRequisition" ADD CONSTRAINT "SupplyRequisition_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplyRequisition" ADD CONSTRAINT "SupplyRequisition_equipmentId_fkey" FOREIGN KEY ("equipmentId") REFERENCES "SupplyEquipment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplyRequisitionItem" ADD CONSTRAINT "SupplyRequisitionItem_requisitionId_fkey" FOREIGN KEY ("requisitionId") REFERENCES "SupplyRequisition"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplyRequisitionItem" ADD CONSTRAINT "SupplyRequisitionItem_supplyItemId_fkey" FOREIGN KEY ("supplyItemId") REFERENCES "SupplyItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplyLpo" ADD CONSTRAINT "SupplyLpo_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "SupplyVendor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplyLpo" ADD CONSTRAINT "SupplyLpo_requisitionId_fkey" FOREIGN KEY ("requisitionId") REFERENCES "SupplyRequisition"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplyLpo" ADD CONSTRAINT "SupplyLpo_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplyLpo" ADD CONSTRAINT "SupplyLpo_equipmentId_fkey" FOREIGN KEY ("equipmentId") REFERENCES "SupplyEquipment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplyLpoItem" ADD CONSTRAINT "SupplyLpoItem_poId_fkey" FOREIGN KEY ("poId") REFERENCES "SupplyLpo"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplyLpoItem" ADD CONSTRAINT "SupplyLpoItem_supplyItemId_fkey" FOREIGN KEY ("supplyItemId") REFERENCES "SupplyItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplyGrn" ADD CONSTRAINT "SupplyGrn_poId_fkey" FOREIGN KEY ("poId") REFERENCES "SupplyLpo"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplyGrn" ADD CONSTRAINT "SupplyGrn_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "SupplyVendor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplyGrnLine" ADD CONSTRAINT "SupplyGrnLine_grnId_fkey" FOREIGN KEY ("grnId") REFERENCES "SupplyGrn"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplyGrnLine" ADD CONSTRAINT "SupplyGrnLine_poItemId_fkey" FOREIGN KEY ("poItemId") REFERENCES "SupplyLpoItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplyGrnLine" ADD CONSTRAINT "SupplyGrnLine_supplyItemId_fkey" FOREIGN KEY ("supplyItemId") REFERENCES "SupplyItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplyFuelLog" ADD CONSTRAINT "SupplyFuelLog_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "SupplyVendor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplyFuelLog" ADD CONSTRAINT "SupplyFuelLog_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplyFuelLog" ADD CONSTRAINT "SupplyFuelLog_equipmentId_fkey" FOREIGN KEY ("equipmentId") REFERENCES "SupplyEquipment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplyFuelLog" ADD CONSTRAINT "SupplyFuelLog_requisitionId_fkey" FOREIGN KEY ("requisitionId") REFERENCES "SupplyRequisition"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplyFuelLog" ADD CONSTRAINT "SupplyFuelLog_lpoId_fkey" FOREIGN KEY ("lpoId") REFERENCES "SupplyLpo"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplyRepairJob" ADD CONSTRAINT "SupplyRepairJob_equipmentId_fkey" FOREIGN KEY ("equipmentId") REFERENCES "SupplyEquipment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplyRepairJob" ADD CONSTRAINT "SupplyRepairJob_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "SupplyVendor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplyRepairJob" ADD CONSTRAINT "SupplyRepairJob_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplyRepairJob" ADD CONSTRAINT "SupplyRepairJob_requisitionId_fkey" FOREIGN KEY ("requisitionId") REFERENCES "SupplyRequisition"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplyRepairJob" ADD CONSTRAINT "SupplyRepairJob_lpoId_fkey" FOREIGN KEY ("lpoId") REFERENCES "SupplyLpo"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplyPaymentVoucher" ADD CONSTRAINT "SupplyPaymentVoucher_poId_fkey" FOREIGN KEY ("poId") REFERENCES "SupplyLpo"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplyPaymentVoucher" ADD CONSTRAINT "SupplyPaymentVoucher_grnId_fkey" FOREIGN KEY ("grnId") REFERENCES "SupplyGrn"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplyPaymentVoucher" ADD CONSTRAINT "SupplyPaymentVoucher_fuelLogId_fkey" FOREIGN KEY ("fuelLogId") REFERENCES "SupplyFuelLog"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplyPaymentVoucher" ADD CONSTRAINT "SupplyPaymentVoucher_repairJobId_fkey" FOREIGN KEY ("repairJobId") REFERENCES "SupplyRepairJob"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplyPaymentVoucher" ADD CONSTRAINT "SupplyPaymentVoucher_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "SupplyVendor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplyPaymentVoucher" ADD CONSTRAINT "SupplyPaymentVoucher_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplyPaymentVoucher" ADD CONSTRAINT "SupplyPaymentVoucher_sourceAccountId_fkey" FOREIGN KEY ("sourceAccountId") REFERENCES "CashAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Sequences for Company Supplies & Services
CREATE SEQUENCE IF NOT EXISTS seq_supply_vendor START WITH 1;
CREATE SEQUENCE IF NOT EXISTS seq_supply_movement START WITH 1;
CREATE SEQUENCE IF NOT EXISTS seq_supply_equipment START WITH 1;
CREATE SEQUENCE IF NOT EXISTS seq_supply_req START WITH 1;
CREATE SEQUENCE IF NOT EXISTS seq_supply_lpo START WITH 1;
CREATE SEQUENCE IF NOT EXISTS seq_supply_grn START WITH 1;
CREATE SEQUENCE IF NOT EXISTS seq_supply_fuel START WITH 1;
CREATE SEQUENCE IF NOT EXISTS seq_supply_repair START WITH 1;
CREATE SEQUENCE IF NOT EXISTS seq_supply_voucher START WITH 1;
CREATE SEQUENCE IF NOT EXISTS seq_supply_receipt START WITH 1;

-- Seed 8 default Supply Categories idempotently
INSERT INTO "SupplyCategory" ("id", "name", "codePrefix", "description", "nextSeq", "isDefault", "active", "createdAt", "updatedAt")
VALUES
  ('sc_sta', 'Stationery', 'STA', 'Rim paper, books, pens, stamps, envelopes & office printing supplies', 1, true, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('sc_ele', 'Electronics', 'ELE', 'Cables, printers, routers, scales electronics & accessories', 1, true, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('sc_equ', 'Equipment', 'EQU', 'Machines, cutters, stamping machines, fridges & cold-room hardware', 1, true, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('sc_fue', 'Fuel', 'FUE', 'Diesel, petrol, generator & fleet fuel entries', 1, true, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('sc_mai', 'Maintenance', 'MAI', 'Repairs, servicing, spare parts & technician call-outs', 1, true, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('sc_cle', 'Cleaning', 'CLE', 'Detergents, sanitisers, protective gear & hygiene supplies', 1, true, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('sc_ser', 'Services', 'SER', 'External business, ICT, pest control & professional services', 1, true, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('sc_oth', 'Other', 'OTH', 'General non-meat company supplies & miscellaneous items', 1, true, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("codePrefix") DO NOTHING;
