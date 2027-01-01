import {
  CashDirection,
  DocumentStatus,
  LedgerEntryType,
  NotificationCategory,
  NotificationSeverity,
  Prisma,
  Role,
  SupplyGrnStatus,
  SupplyLpoStatus,
  SupplyMovementType,
  SupplyRecordType,
  SupplyReqStatus,
  SupplyVoucherStatus,
} from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { formatKesAmountInWords } from '../lib/amountInWords.js';
import { writeAuditLog } from '../lib/audit.js';
import { assertPeriodOpen } from '../lib/financialPeriods.js';
import { createRoleNotification } from '../lib/notifications.js';
import { prisma } from '../lib/prisma.js';
import {
  lockRowForUpdate,
  nextCashTxCode,
  nextExpenseCode,
  nextSupplyEquipmentCode,
  nextSupplyFuelCode,
  nextSupplyGrnNumber,
  nextSupplyLpoNumber,
  nextSupplyMovementCode,
  nextSupplyReceiptNumber,
  nextSupplyRepairCode,
  nextSupplyReqNumber,
  nextSupplyVoucherNumber,
} from '../lib/sequences.js';
import {
  assertCanConfirmSupplyService,
  assertCanDecideSupplyLpo,
  SUPPLIES_VENDOR_MANAGER_ROLES,
  SUPPLIES_VIEW_ROLES,
  SUPPLY_LPO_STATUS_LABELS,
} from '../lib/suppliesWorkflow.js';
import { computeSupplyStockState } from './supplies.catalog.routes.js';
import { requireAuth, requireRoles } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { validateBody } from '../middleware/validate.js';

export const suppliesWorkflowRouter = Router();

suppliesWorkflowRouter.use(requireAuth);

const strictIsoDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD date format.');

const createEquipmentSchema = z.object({
  name: z.string().trim().min(2).max(120),
  categoryName: z.string().trim().min(2).max(60).default('Equipment'),
  serialOrReg: z.string().trim().max(80).optional(),
  location: z.string().trim().min(2).max(120),
  department: z.string().trim().max(80).optional(),
  branchId: z.string().min(1).optional(),
  notes: z.string().trim().max(300).optional(),
});

const patchEquipmentSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  location: z.string().trim().min(2).max(120).optional(),
  department: z.string().trim().max(80).nullable().optional(),
  status: z.string().trim().max(40).optional(),
  active: z.boolean().optional(),
  notes: z.string().trim().max(300).nullable().optional(),
});

const createFuelSchema = z.object({
  vendorId: z.string().min(1),
  equipmentId: z.string().min(1).optional(),
  branchId: z.string().min(1).optional(),
  stationName: z.string().trim().min(2).max(120).optional(),
  location: z.string().trim().min(2).max(160),
  vehicleOrMachine: z.string().trim().min(2).max(120),
  litres: z.number().positive(),
  pricePerLitreKes: z.number().positive(),
  receiptNumber: z.string().trim().min(2).max(80),
  fuelledByName: z.string().trim().min(2).max(100),
  fuelDate: strictIsoDateSchema.optional(),
  department: z.string().trim().min(2).max(80).default('Fleet & Transport'),
  notes: z.string().trim().max(300).optional(),
});

const createRepairSchema = z.object({
  equipmentId: z.string().min(1),
  vendorId: z.string().min(1),
  branchId: z.string().min(1).optional(),
  faultDescription: z.string().trim().min(3).max(400),
  location: z.string().trim().min(2).max(160),
  costKes: z.number().positive(),
  receiptNumber: z.string().trim().max(80).optional(),
  repairDate: strictIsoDateSchema.optional(),
  department: z.string().trim().min(2).max(80).default('Administration'),
});

const createRequisitionSchema = z.object({
  title: z.string().trim().min(3).max(160),
  requestType: z
    .nativeEnum(SupplyRecordType)
    .default(SupplyRecordType.ITEM_PURCHASE),
  department: z.string().trim().min(2).max(80).default('Administration'),
  vendorId: z.string().min(1).optional(),
  equipmentId: z.string().min(1).optional(),
  branchId: z.string().min(1).optional(),
  notes: z.string().trim().max(400).optional(),
  submitNow: z.boolean().default(true),
  items: z
    .array(
      z.object({
        supplyItemId: z.string().min(1).optional(),
        description: z.string().trim().min(2).max(160),
        unit: z.string().trim().min(1).max(30).default('piece'),
        requestedQty: z.number().positive(),
        estimatedUnitCostKes: z.number().min(0).default(0),
      })
    )
    .min(1),
});

const reqDecisionSchema = z.object({
  decision: z.enum(['APPROVED', 'SENT_BACK', 'REJECTED']),
  reason: z.string().trim().max(400).optional(),
  comment: z.string().trim().max(400).optional(),
});

const createLpoSchema = z.object({
  requisitionId: z.string().min(1),
  vendorId: z.string().min(1),
  expectedDate: strictIsoDateSchema,
  department: z.string().trim().min(2).max(80).optional(),
  location: z.string().trim().max(160).optional(),
  description: z.string().trim().max(400).optional(),
  branchId: z.string().min(1).optional(),
  saveAsDraft: z.boolean().optional(),
  items: z
    .array(
      z.object({
        supplyItemId: z.string().min(1).optional(),
        description: z.string().trim().min(2).max(160),
        unit: z.string().trim().min(1).max(30).default('piece'),
        orderedQty: z.number().positive(),
        unitCostKes: z.number().positive(),
      })
    )
    .min(1),
});

const lpoDecisionSchema = z.object({
  decision: z.enum(['APPROVED', 'SENT_BACK', 'REJECTED']),
  rejectionReason: z.string().trim().max(400).optional(),
  comment: z.string().trim().max(400).optional(),
});

const sendVendorSchema = z.object({
  channel: z.enum(['WhatsApp', 'Email', 'Printed Hand-off']).default('WhatsApp'),
});

const confirmServiceSchema = z.object({
  receiptNumber: z.string().trim().min(2).max(80),
  completionDate: strictIsoDateSchema.optional(),
  finalCostKes: z.number().positive().optional(),
  completionNote: z.string().trim().max(400).optional(),
});

const procurementServiceReviewSchema = z.object({
  supplierInvoiceRef: z.string().trim().min(2).max(80),
  supplierInvoiceDate: strictIsoDateSchema.optional(),
  finalAmountKes: z.number().positive(),
  comment: z.string().trim().max(300).optional(),
});

const createGrnSchema = z.object({
  poId: z.string().min(1),
  receivedDate: strictIsoDateSchema,
  deliveryNoteNumber: z.string().trim().min(2).max(80),
  condition: z.string().trim().min(2).max(80),
  conditionNotes: z.string().trim().max(300).optional(),
  lines: z
    .array(
      z.object({
        poItemId: z.string().min(1),
        receivedQty: z.number().positive(),
        acceptedQty: z.number().min(0),
        rejectedQty: z.number().min(0).default(0),
      })
    )
    .min(1),
});

const patchGrnSchema = z.object({
  receivedDate: strictIsoDateSchema.optional(),
  deliveryNoteNumber: z.string().trim().min(2).max(80).optional(),
  condition: z.string().trim().min(2).max(80).optional(),
  conditionNotes: z.string().trim().max(300).nullable().optional(),
});

const grnProcurementDecisionSchema = z.object({
  decision: z.enum(['APPROVED', 'RETURNED']),
  reason: z.string().trim().max(400).optional(),
  comment: z.string().trim().max(400).optional(),
  supplierInvoiceRef: z.string().trim().max(80).optional(),
  supplierInvoiceDate: strictIsoDateSchema.optional(),
  supplierInvoiceKes: z.number().positive().optional(),
});

const createVoucherSchema = z.object({
  poId: z.string().min(1),
  grnId: z.string().min(1).optional(),
  fuelLogId: z.string().min(1).optional(),
  repairJobId: z.string().min(1).optional(),
  supplierInvoiceRef: z.string().trim().min(2).max(80),
  supplierInvoiceDate: strictIsoDateSchema.optional(),
  voucherDate: strictIsoDateSchema.optional(),
  amountKes: z.number().positive(),
  paymentMethod: z.enum(['MPESA', 'BANK', 'CASH']).default('BANK'),
  paymentMode: z.enum(['ACCOUNT', 'EXTERNAL']).default('ACCOUNT'),
  sourceAccountId: z.string().min(1).optional(),
  notes: z.string().trim().max(400).optional(),
});

const voucherDecisionSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED']),
  reason: z.string().trim().max(400).optional(),
});

const payVoucherSchema = z.object({
  amountKes: z.number().positive(),
  paymentDate: strictIsoDateSchema,
  paymentMethod: z.enum(['MPESA', 'BANK', 'CASH']),
  paymentMode: z.enum(['ACCOUNT', 'EXTERNAL']).default('ACCOUNT'),
  sourceAccountId: z.string().min(1).optional(),
  paymentReference: z.string().trim().min(2).max(80),
  supplierInvoiceRef: z.string().trim().max(80).optional(),
  notes: z.string().trim().max(300).optional(),
});

async function resolveDefaultBranchId(tx: Prisma.TransactionClient): Promise<string | null> {
  const hq = await tx.branch.findFirst({ where: { isCentralPlant: true }, select: { id: true } });
  if (hq) return hq.id;
  const anyBr = await tx.branch.findFirst({ select: { id: true } });
  return anyBr?.id ?? null;
}

suppliesWorkflowRouter.post(
  '/equipment',
  requireRoles(...SUPPLIES_VENDOR_MANAGER_ROLES),
  validateBody(createEquipmentSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const input = req.body as z.infer<typeof createEquipmentSchema>;

      const equipment = await prisma.$transaction(async (tx) => {
        const equipmentCode = await nextSupplyEquipmentCode(tx);
        const created = await tx.supplyEquipment.create({
          data: {
            equipmentCode,
            name: input.name,
            categoryName: input.categoryName,
            serialOrReg: input.serialOrReg || null,
            location: input.location,
            department: input.department || null,
            branchId: input.branchId || null,
            notes: input.notes || null,
            createdById: actor.sub,
            createdByName: actor.name,
          },
        });
        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'supplies',
          action: 'SUPPLY_EQUIPMENT_REGISTERED',
          summary: `Registered equipment ${created.equipmentCode}: ${created.name} @ ${created.location}.`,
        });
        return created;
      });

      res.status(201).json({ equipment });
    } catch (err) {
      next(err);
    }
  }
);

suppliesWorkflowRouter.patch(
  '/equipment/:id',
  requireRoles(...SUPPLIES_VENDOR_MANAGER_ROLES),
  validateBody(patchEquipmentSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const id = String(req.params.id);
      const input = req.body as z.infer<typeof patchEquipmentSchema>;
      const equipment = await prisma.supplyEquipment.update({
        where: { id },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.location !== undefined ? { location: input.location } : {}),
          ...(input.department !== undefined ? { department: input.department } : {}),
          ...(input.status !== undefined ? { status: input.status } : {}),
          ...(input.active !== undefined ? { active: input.active } : {}),
          ...(input.notes !== undefined ? { notes: input.notes } : {}),
        },
      });
      await writeAuditLog(prisma, {
        actorId: actor.sub,
        actorRole: actor.role,
        actorName: actor.name,
        module: 'supplies',
        action: 'SUPPLY_EQUIPMENT_UPDATED',
        summary: `Updated equipment ${equipment.equipmentCode} (${equipment.name}).`,
      });
      res.json({ equipment });
    } catch (err) {
      next(err);
    }
  }
);

suppliesWorkflowRouter.post(
  '/fuel',
  requireRoles(...SUPPLIES_VIEW_ROLES),
  validateBody(createFuelSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const input = req.body as z.infer<typeof createFuelSchema>;

      const vendor = await prisma.supplyVendor.findUnique({ where: { id: input.vendorId } });
      if (!vendor || !vendor.active) {
        throw new AppError(404, 'VENDOR_NOT_FOUND', 'Select an active fuel station / supplier.');
      }

      const litres = Number(input.litres.toFixed(3));
      const pricePerLitre = Number(input.pricePerLitreKes.toFixed(2));
      const totalKes = Number((litres * pricePerLitre).toFixed(2));
      const fuelDateObj = input.fuelDate ? new Date(`${input.fuelDate}T12:00:00.000Z`) : new Date();
      const stationName = input.stationName?.trim() || vendor.name;

      const out = await prisma.$transaction(async (tx) => {
        const fuelCode = await nextSupplyFuelCode(tx);
        const reqNumber = await nextSupplyReqNumber(tx);

        const reqRow = await tx.supplyRequisition.create({
          data: {
            reqNumber,
            requestType: SupplyRecordType.FUEL,
            title: `Fuel · ${input.vehicleOrMachine} (${litres} L @ ${stationName})`,
            department: input.department,
            workflowStatus: SupplyReqStatus.PENDING_PROCUREMENT,
            notes: `Station: ${stationName} · Location: ${input.location} · Receipt: ${input.receiptNumber} · By: ${input.fuelledByName}`,
            requestedById: actor.sub,
            requestedByName: actor.name,
            vendorId: vendor.id,
            equipmentId: input.equipmentId || null,
            branchId: input.branchId || null,
            items: {
              create: [
                {
                  description: `Fuel (${input.vehicleOrMachine} — Receipt ${input.receiptNumber})`,
                  unit: 'Litre',
                  requestedQty: litres,
                  estimatedUnitCostKes: pricePerLitre,
                },
              ],
            },
          },
          include: { items: true },
        });

        const fuelLog = await tx.supplyFuelLog.create({
          data: {
            fuelCode,
            stationName,
            location: input.location,
            vehicleOrMachine: input.vehicleOrMachine,
            litres,
            pricePerLitreKes: pricePerLitre,
            totalKes,
            receiptNumber: input.receiptNumber,
            fuelledByName: input.fuelledByName,
            fuelDate: fuelDateObj,
            department: input.department,
            notes: input.notes || null,
            vendorId: vendor.id,
            branchId: input.branchId || null,
            equipmentId: input.equipmentId || null,
            requisitionId: reqRow.id,
            createdById: actor.sub,
            createdByName: actor.name,
          },
          include: { vendor: true, equipment: true },
        });

        await createRoleNotification(tx, {
          targetRole: Role.PROCUREMENT,
          severity: NotificationSeverity.ACTION_REQUIRED,
          category: NotificationCategory.PURCHASING,
          actorId: actor.sub,
          actorName: actor.name,
          actionLabel: 'Review Fuel Request',
          title: `Fuel Request ${fuelCode} (${reqNumber})`,
          message: `${input.vehicleOrMachine}: ${litres} L @ ${stationName} = KSh ${totalKes.toLocaleString()}. Review and raise approval LPO.`,
          module: 'supplies',
          referenceType: 'supply_requisition',
          referenceId: reqRow.id,
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'supplies',
          action: 'SUPPLY_FUEL_LOGGED',
          summary: `Logged ${fuelCode}: ${litres} L @ ${stationName} (${input.location}) for ${input.vehicleOrMachine} — KSh ${totalKes.toLocaleString()} (Ref ${input.receiptNumber}). Sent to Procurement.`,
        });

        return { fuelLog, requisition: reqRow };
      });

      res.status(201).json(out);
    } catch (err) {
      next(err);
    }
  }
);

suppliesWorkflowRouter.post(
  '/repairs',
  requireRoles(...SUPPLIES_VIEW_ROLES),
  validateBody(createRepairSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const input = req.body as z.infer<typeof createRepairSchema>;

      const [equipment, vendor] = await Promise.all([
        prisma.supplyEquipment.findUnique({ where: { id: input.equipmentId } }),
        prisma.supplyVendor.findUnique({ where: { id: input.vendorId } }),
      ]);
      if (!equipment) throw new AppError(404, 'EQUIPMENT_NOT_FOUND', 'Select registered equipment.');
      if (!vendor || !vendor.active) {
        throw new AppError(404, 'VENDOR_NOT_FOUND', 'Select an active repair service provider.');
      }

      const costKes = Number(input.costKes.toFixed(2));
      const repairDateObj = input.repairDate ? new Date(`${input.repairDate}T12:00:00.000Z`) : new Date();

      const out = await prisma.$transaction(async (tx) => {
        const repairCode = await nextSupplyRepairCode(tx);
        const reqNumber = await nextSupplyReqNumber(tx);

        const reqRow = await tx.supplyRequisition.create({
          data: {
            reqNumber,
            requestType: SupplyRecordType.EQUIPMENT_REPAIR,
            title: `Repair ${equipment.equipmentCode} · ${equipment.name}`,
            department: input.department,
            workflowStatus: SupplyReqStatus.PENDING_PROCUREMENT,
            notes: `Fault: ${input.faultDescription} · Provider: ${vendor.name} (${input.location})${input.receiptNumber ? ` · Receipt: ${input.receiptNumber}` : ''}`,
            requestedById: actor.sub,
            requestedByName: actor.name,
            vendorId: vendor.id,
            equipmentId: equipment.id,
            branchId: input.branchId || equipment.branchId || null,
            items: {
              create: [
                {
                  description: `Repair ${equipment.equipmentCode} (${equipment.name}): ${input.faultDescription}`,
                  unit: 'service',
                  requestedQty: 1,
                  estimatedUnitCostKes: costKes,
                },
              ],
            },
          },
          include: { items: true },
        });

        const repairJob = await tx.supplyRepairJob.create({
          data: {
            repairCode,
            faultDescription: input.faultDescription,
            location: input.location,
            costKes,
            receiptNumber: input.receiptNumber || null,
            department: input.department,
            repairDate: repairDateObj,
            equipmentId: equipment.id,
            vendorId: vendor.id,
            branchId: input.branchId || equipment.branchId || null,
            requisitionId: reqRow.id,
            createdById: actor.sub,
            createdByName: actor.name,
          },
          include: { equipment: true, vendor: true },
        });

        await createRoleNotification(tx, {
          targetRole: Role.PROCUREMENT,
          severity: NotificationSeverity.ACTION_REQUIRED,
          category: NotificationCategory.PURCHASING,
          actorId: actor.sub,
          actorName: actor.name,
          actionLabel: 'Review Repair Request',
          title: `Repair Request ${repairCode} (${equipment.equipmentCode})`,
          message: `${equipment.name} fault: ${input.faultDescription} (Est KSh ${costKes.toLocaleString()}).`,
          module: 'supplies',
          referenceType: 'supply_requisition',
          referenceId: reqRow.id,
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'supplies',
          action: 'SUPPLY_REPAIR_LOGGED',
          summary: `Logged ${repairCode} for ${equipment.equipmentCode} (${equipment.name}) with ${vendor.name} — KSh ${costKes.toLocaleString()}.`,
        });

        return { repairJob, requisition: reqRow };
      });

      res.status(201).json(out);
    } catch (err) {
      next(err);
    }
  }
);

suppliesWorkflowRouter.post(
  '/requisitions',
  requireRoles(...SUPPLIES_VIEW_ROLES),
  validateBody(createRequisitionSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const input = req.body as z.infer<typeof createRequisitionSchema>;

      const requisition = await prisma.$transaction(async (tx) => {
        const reqNumber = await nextSupplyReqNumber(tx);
        const created = await tx.supplyRequisition.create({
          data: {
            reqNumber,
            requestType: input.requestType,
            title: input.title,
            department: input.department,
            workflowStatus: input.submitNow
              ? SupplyReqStatus.PENDING_PROCUREMENT
              : SupplyReqStatus.DRAFT,
            notes: input.notes || null,
            requestedById: actor.sub,
            requestedByName: actor.name,
            vendorId: input.vendorId || null,
            equipmentId: input.equipmentId || null,
            branchId: input.branchId || null,
            items: {
              create: input.items.map((line) => ({
                supplyItemId: line.supplyItemId || null,
                description: line.description,
                unit: line.unit,
                requestedQty: line.requestedQty,
                estimatedUnitCostKes: line.estimatedUnitCostKes,
              })),
            },
          },
          include: { items: true, vendor: true, equipment: true },
        });

        if (input.submitNow) {
          await createRoleNotification(tx, {
            targetRole: Role.PROCUREMENT,
            severity: NotificationSeverity.ACTION_REQUIRED,
            category: NotificationCategory.PURCHASING,
            actorId: actor.sub,
            actorName: actor.name,
            actionLabel: 'Review Supply Request',
            title: `New Supply Request ${created.reqNumber}`,
            message: `${actor.name} requested "${created.title}" (${created.department}).`,
            module: 'supplies',
            referenceType: 'supply_requisition',
            referenceId: created.id,
          });
        }

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'supplies',
          action: 'SUPPLY_REQUISITION_CREATED',
          summary: `Created ${created.reqNumber}: ${created.title} (${created.requestType}).`,
        });

        return created;
      });

      res.status(201).json({ requisition });
    } catch (err) {
      next(err);
    }
  }
);

suppliesWorkflowRouter.post(
  '/requisitions/:id/decision',
  requireRoles(Role.PROCUREMENT),
  validateBody(reqDecisionSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const reqId = String(req.params.id);
      const input = req.body as z.infer<typeof reqDecisionSchema>;

      if ((input.decision === 'SENT_BACK' || input.decision === 'REJECTED') && (!input.reason || input.reason.length < 3)) {
        throw new AppError(400, 'REASON_REQUIRED', 'Write a clear reason when returning or rejecting a requisition.');
      }

      const requisition = await prisma.$transaction(async (tx) => {
        await lockRowForUpdate(tx, 'SupplyRequisition', reqId);
        const existing = await tx.supplyRequisition.findUnique({ where: { id: reqId } });
        if (!existing) throw new AppError(404, 'REQUISITION_NOT_FOUND', 'Supply requisition not found.');
        if (existing.workflowStatus !== SupplyReqStatus.PENDING_PROCUREMENT) {
          throw new AppError(409, 'REQUISITION_NOT_PENDING', 'This requisition has already been reviewed.');
        }

        const nextStatus =
          input.decision === 'APPROVED'
            ? SupplyReqStatus.APPROVED_FOR_LPO
            : input.decision === 'SENT_BACK'
              ? SupplyReqStatus.SENT_BACK_TO_STORE
              : SupplyReqStatus.REJECTED;

        const updated = await tx.supplyRequisition.update({
          where: { id: reqId },
          data: {
            workflowStatus: nextStatus,
            reviewedById: actor.sub,
            reviewedByName: actor.name,
            reviewedAt: new Date(),
            ...(input.decision === 'SENT_BACK' ? { sentBackAt: new Date() } : {}),
            rejectionReason: input.decision === 'APPROVED' ? null : input.reason!,
            comment: input.comment || null,
          },
          include: { items: true, vendor: true, equipment: true },
        });

        await createRoleNotification(tx, {
          targetRole: Role.STORE,
          severity: input.decision === 'APPROVED' ? NotificationSeverity.SUCCESS : NotificationSeverity.WARNING,
          category: NotificationCategory.PURCHASING,
          actorId: actor.sub,
          actorName: actor.name,
          actionLabel: 'View Supplies',
          title: `Supply Request ${updated.reqNumber} ${input.decision === 'APPROVED' ? 'Approved' : input.decision}`,
          message: input.decision === 'APPROVED'
            ? 'Procurement approved and is preparing the Supply LPO.'
            : input.reason!,
          module: 'supplies',
          referenceType: 'supply_requisition',
          referenceId: updated.id,
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'supplies',
          action: `SUPPLY_REQ_${input.decision}`,
          summary: `${input.decision} ${updated.reqNumber}.`,
        });

        return updated;
      });

      res.json({ requisition });
    } catch (err) {
      next(err);
    }
  }
);

suppliesWorkflowRouter.post(
  '/lpos',
  requireRoles(Role.PROCUREMENT),
  validateBody(createLpoSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const input = req.body as z.infer<typeof createLpoSchema>;

      const lpo = await prisma.$transaction(async (tx) => {
        await lockRowForUpdate(tx, 'SupplyRequisition', input.requisitionId);
        const reqRow = await tx.supplyRequisition.findUnique({ where: { id: input.requisitionId } });
        if (!reqRow) throw new AppError(404, 'REQUISITION_NOT_FOUND', 'Approved supply requisition not found.');
        if (reqRow.workflowStatus !== SupplyReqStatus.APPROVED_FOR_LPO) {
          throw new AppError(
            409,
            'REQUISITION_NOT_APPROVED',
            `No skipping steps: Requisition ${reqRow.reqNumber} must be Procurement-approved before making an LPO.`
          );
        }

        const vendor = await tx.supplyVendor.findUnique({ where: { id: input.vendorId } });
        if (!vendor || !vendor.active) {
          throw new AppError(404, 'VENDOR_NOT_FOUND', 'Select an active supplier / vendor before raising an LPO.');
        }

        const poNumber = await nextSupplyLpoNumber(tx);
        const totalKes = Number(
          input.items.reduce((sum, l) => sum + Number(l.orderedQty) * Number(l.unitCostKes), 0).toFixed(2)
        );
        const initialStatus = input.saveAsDraft
          ? SupplyLpoStatus.DRAFT
          : SupplyLpoStatus.PENDING_FINANCE_APPROVAL;

        const created = await tx.supplyLpo.create({
          data: {
            poNumber,
            requestType: reqRow.requestType,
            workflowStatus: initialStatus,
            expectedDate: new Date(`${input.expectedDate}T12:00:00.000Z`),
            department: input.department || reqRow.department,
            location: input.location || vendor.exactLocation,
            description: input.description || reqRow.title,
            totalKes,
            createdById: actor.sub,
            createdByName: actor.name,
            submittedAt: input.saveAsDraft ? null : new Date(),
            vendorId: vendor.id,
            requisitionId: reqRow.id,
            branchId: input.branchId || reqRow.branchId || null,
            equipmentId: reqRow.equipmentId || null,
            items: {
              create: input.items.map((line) => ({
                supplyItemId: line.supplyItemId || null,
                description: line.description,
                unit: line.unit,
                orderedQty: line.orderedQty,
                unitCostKes: line.unitCostKes,
                lineTotalKes: Number((line.orderedQty * line.unitCostKes).toFixed(2)),
              })),
            },
          },
          include: { vendor: true, equipment: true, items: true },
        });

        await tx.supplyRequisition.update({
          where: { id: reqRow.id },
          data: { workflowStatus: SupplyReqStatus.LPO_CREATED },
        });

        await tx.supplyFuelLog.updateMany({
          where: { requisitionId: reqRow.id },
          data: { lpoId: created.id },
        });
        await tx.supplyRepairJob.updateMany({
          where: { requisitionId: reqRow.id },
          data: { lpoId: created.id },
        });

        if (!input.saveAsDraft) {
          await createRoleNotification(tx, {
            targetRole: Role.FINANCE,
            severity: NotificationSeverity.ACTION_REQUIRED,
            category: NotificationCategory.PURCHASING,
            actorId: actor.sub,
            actorName: actor.name,
            actionLabel: 'Check Funds',
            title: `Supply LPO ${created.poNumber} Waiting Finance Check`,
            message: `${vendor.name} — KSh ${totalKes.toLocaleString()} (${created.department}).`,
            module: 'supplies',
            referenceType: 'supply_lpo',
            referenceId: created.id,
          });
        }

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'supplies',
          action: 'SUPPLY_LPO_CREATED',
          summary: `Raised ${created.poNumber} for ${vendor.name} (KSh ${totalKes.toLocaleString()}, ${created.requestType}).`,
        });

        return created;
      });

      res.status(201).json({ lpo });
    } catch (err) {
      next(err);
    }
  }
);

suppliesWorkflowRouter.patch(
  '/lpos/:id/submit',
  requireRoles(Role.PROCUREMENT),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const lpoId = String(req.params.id);

      const lpo = await prisma.$transaction(async (tx) => {
        await lockRowForUpdate(tx, 'SupplyLpo', lpoId);
        const existing = await tx.supplyLpo.findUnique({ where: { id: lpoId } });
        if (!existing) throw new AppError(404, 'LPO_NOT_FOUND', 'Supply LPO not found.');
        if (
          existing.workflowStatus !== SupplyLpoStatus.DRAFT &&
          existing.workflowStatus !== SupplyLpoStatus.SENT_BACK_TO_PROCUREMENT
        ) {
          throw new AppError(409, 'LPO_CANNOT_SUBMIT', `Cannot submit ${existing.poNumber} from current status.`);
        }
        const updated = await tx.supplyLpo.update({
          where: { id: lpoId },
          data: {
            workflowStatus: SupplyLpoStatus.PENDING_FINANCE_APPROVAL,
            submittedAt: new Date(),
            rejectionReason: null,
          },
          include: { vendor: true, equipment: true, items: true },
        });
        await createRoleNotification(tx, {
          targetRole: Role.FINANCE,
          severity: NotificationSeverity.ACTION_REQUIRED,
          category: NotificationCategory.PURCHASING,
          actorId: actor.sub,
          actorName: actor.name,
          actionLabel: 'Check Funds',
          title: `Supply LPO ${updated.poNumber} Submitted to Finance`,
          message: `KSh ${Number(updated.totalKes).toLocaleString()} ready for funds check.`,
          module: 'supplies',
          referenceType: 'supply_lpo',
          referenceId: updated.id,
        });
        return updated;
      });

      res.json({ lpo });
    } catch (err) {
      next(err);
    }
  }
);

suppliesWorkflowRouter.post(
  '/lpos/:id/decision',
  requireRoles(Role.FINANCE, Role.OPS, Role.ADMIN),
  validateBody(lpoDecisionSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const lpoId = String(req.params.id);
      const input = req.body as z.infer<typeof lpoDecisionSchema>;

      const lpo = await prisma.$transaction(async (tx) => {
        await lockRowForUpdate(tx, 'SupplyLpo', lpoId);
        const existing = await tx.supplyLpo.findUnique({ where: { id: lpoId } });
        if (!existing) throw new AppError(404, 'LPO_NOT_FOUND', 'Supply LPO not found.');

        const stage = assertCanDecideSupplyLpo(existing, actor.role);

        if ((input.decision === 'SENT_BACK' || input.decision === 'REJECTED') && (!input.rejectionReason || input.rejectionReason.length < 3)) {
          throw new AppError(400, 'REASON_REQUIRED', 'Write a clear reason when returning or rejecting.');
        }

        if (input.decision === 'APPROVED') {
          if (actor.role === Role.FINANCE) {
            const cashAccs = await tx.cashAccount.findMany({ where: { active: true } });
            const totalCash = cashAccs.reduce((s, a) => s + Number(a.balanceKes), 0);
            if (totalCash + 0.01 < Number(existing.totalKes)) {
              throw new AppError(
                409,
                'INSUFFICIENT_COMPANY_CASH',
                `Available company cash (${totalCash.toLocaleString()}) is below Supply LPO total (${Number(existing.totalKes).toLocaleString()}).`
              );
            }
          }

          const updated = await tx.supplyLpo.update({
            where: { id: lpoId },
            data: {
              workflowStatus: stage.nextStatus,
              ...(actor.role === Role.FINANCE
                ? {
                    financeApprovedById: actor.sub,
                    financeApprovedByName: actor.name,
                    financeApprovedAt: new Date(),
                    financeComment: input.comment || null,
                  }
                : actor.role === Role.OPS
                  ? {
                      managerApprovedById: actor.sub,
                      managerApprovedByName: actor.name,
                      managerApprovedAt: new Date(),
                      managerComment: input.comment || null,
                    }
                  : {
                      directorApprovedById: actor.sub,
                      directorApprovedByName: actor.name,
                      directorApprovedAt: new Date(),
                      directorComment: input.comment || null,
                    }),
            },
            include: { vendor: true, equipment: true, items: true },
          });

          const nextTarget =
            actor.role === Role.FINANCE
              ? Role.OPS
              : actor.role === Role.OPS
                ? Role.ADMIN
                : Role.FINANCE;

          await createRoleNotification(tx, {
            targetRole: nextTarget,
            severity: NotificationSeverity.ACTION_REQUIRED,
            category: NotificationCategory.PURCHASING,
            actorId: actor.sub,
            actorName: actor.name,
            actionLabel: nextTarget === Role.FINANCE ? 'Release Supply LPO' : 'Approve Supply LPO',
            title: `Supply LPO ${updated.poNumber}: ${SUPPLY_LPO_STATUS_LABELS[updated.workflowStatus]}`,
            message: `${actor.name} approved (${stage.stageName}). Ready for your turn.`,
            module: 'supplies',
            referenceType: 'supply_lpo',
            referenceId: updated.id,
          });

          await writeAuditLog(tx, {
            actorId: actor.sub,
            actorRole: actor.role,
            actorName: actor.name,
            module: 'supplies',
            action: `SUPPLY_LPO_${actor.role}_APPROVED`,
            summary: `${stage.stageName} approved ${updated.poNumber}.`,
          });
          return updated;
        }

        const isSendBack = input.decision === 'SENT_BACK';
        const updated = await tx.supplyLpo.update({
          where: { id: lpoId },
          data: {
            workflowStatus: isSendBack
              ? SupplyLpoStatus.SENT_BACK_TO_PROCUREMENT
              : SupplyLpoStatus.REJECTED,
            rejectionReason: input.rejectionReason!,
            ...(isSendBack
              ? {
                  sentBackByName: actor.name,
                  sentBackByRole: actor.role,
                  sentBackAt: new Date(),
                  financeApprovedAt: null,
                  managerApprovedAt: null,
                  directorApprovedAt: null,
                }
              : {
                  rejectedByName: actor.name,
                  rejectedByRole: actor.role,
                  rejectedAt: new Date(),
                }),
          },
          include: { vendor: true, equipment: true, items: true },
        });

        await createRoleNotification(tx, {
          targetRole: Role.PROCUREMENT,
          severity: NotificationSeverity.WARNING,
          category: NotificationCategory.PURCHASING,
          actorId: actor.sub,
          actorName: actor.name,
          actionLabel: 'Review Supply LPO',
          title: `Supply LPO ${updated.poNumber} ${isSendBack ? 'Sent Back' : 'Rejected'}`,
          message: input.rejectionReason!,
          module: 'supplies',
          referenceType: 'supply_lpo',
          referenceId: updated.id,
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'supplies',
          action: isSendBack ? 'SUPPLY_LPO_SENT_BACK' : 'SUPPLY_LPO_REJECTED',
          summary: `${updated.poNumber} ${isSendBack ? 'sent back' : 'rejected'}: ${input.rejectionReason!}`,
        });

        return updated;
      });

      res.json({ lpo });
    } catch (err) {
      next(err);
    }
  }
);

suppliesWorkflowRouter.post(
  '/lpos/:id/release',
  requireRoles(Role.FINANCE),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const lpoId = String(req.params.id);

      const lpo = await prisma.$transaction(async (tx) => {
        await lockRowForUpdate(tx, 'SupplyLpo', lpoId);
        const existing = await tx.supplyLpo.findUnique({ where: { id: lpoId } });
        if (!existing) throw new AppError(404, 'LPO_NOT_FOUND', 'Supply LPO not found.');
        if (existing.workflowStatus !== SupplyLpoStatus.PENDING_FINANCE_RELEASE) {
          throw new AppError(409, 'DIRECTOR_APPROVAL_REQUIRED', 'Director must approve before Finance releases the LPO back to Procurement.');
        }

        const updated = await tx.supplyLpo.update({
          where: { id: lpoId },
          data: {
            workflowStatus: SupplyLpoStatus.READY_TO_SEND_SUPPLIER,
            releasedToProcurementById: actor.sub,
            releasedToProcurementByName: actor.name,
            releasedToProcurementAt: new Date(),
          },
          include: { vendor: true, equipment: true, items: true },
        });

        await createRoleNotification(tx, {
          targetRole: Role.PROCUREMENT,
          severity: NotificationSeverity.SUCCESS,
          category: NotificationCategory.PURCHASING,
          actorId: actor.sub,
          actorName: actor.name,
          actionLabel: 'Send to Vendor',
          title: `Supply LPO ${updated.poNumber} Released to Procurement`,
          message: 'Finance released this approved LPO. Send it to the supplier.',
          module: 'supplies',
          referenceType: 'supply_lpo',
          referenceId: updated.id,
        });

        return updated;
      });

      res.json({ lpo });
    } catch (err) {
      next(err);
    }
  }
);

suppliesWorkflowRouter.post(
  '/lpos/:id/send-to-vendor',
  requireRoles(Role.PROCUREMENT),
  validateBody(sendVendorSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const lpoId = String(req.params.id);
      const { channel } = req.body as z.infer<typeof sendVendorSchema>;

      const lpo = await prisma.$transaction(async (tx) => {
        await lockRowForUpdate(tx, 'SupplyLpo', lpoId);
        const existing = await tx.supplyLpo.findUnique({ where: { id: lpoId }, include: { vendor: true } });
        if (!existing) throw new AppError(404, 'LPO_NOT_FOUND', 'Supply LPO not found.');
        if (existing.workflowStatus !== SupplyLpoStatus.READY_TO_SEND_SUPPLIER) {
          throw new AppError(409, 'LPO_NOT_RELEASED', 'Finance must release this LPO to Procurement first.');
        }

        const updated = await tx.supplyLpo.update({
          where: { id: lpoId },
          data: {
            workflowStatus: SupplyLpoStatus.SENT_TO_SUPPLIER,
            sentToVendorAt: new Date(),
            sentToVendorByName: actor.name,
            dispatchChannel: channel,
          },
          include: { vendor: true, equipment: true, items: true },
        });

        await createRoleNotification(tx, {
          targetRole: Role.STORE,
          severity: NotificationSeverity.INFO,
          category: NotificationCategory.PURCHASING,
          actorId: actor.sub,
          actorName: actor.name,
          actionLabel: existing.requestType === SupplyRecordType.ITEM_PURCHASE ? 'Receive Goods' : 'Confirm Done',
          title: `Supply LPO ${updated.poNumber} Sent to ${existing.vendor.name}`,
          message:
            existing.requestType === SupplyRecordType.ITEM_PURCHASE
              ? 'Awaiting delivery at Store to record GRN.'
              : 'Awaiting requester service/fuel completion confirmation.',
          module: 'supplies',
          referenceType: 'supply_lpo',
          referenceId: updated.id,
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'supplies',
          action: 'SUPPLY_LPO_SENT_TO_VENDOR',
          summary: `Sent ${updated.poNumber} to ${existing.vendor.name} via ${channel}.`,
        });

        return updated;
      });

      res.json({ lpo });
    } catch (err) {
      next(err);
    }
  }
);

suppliesWorkflowRouter.post(
  '/grns',
  requireRoles(Role.STORE),
  validateBody(createGrnSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const input = req.body as z.infer<typeof createGrnSchema>;

      const out = await prisma.$transaction(async (tx) => {
        await lockRowForUpdate(tx, 'SupplyLpo', input.poId);
        const lpo = await tx.supplyLpo.findUnique({
          where: { id: input.poId },
          include: { items: true, vendor: true },
        });
        if (!lpo) throw new AppError(404, 'LPO_NOT_FOUND', 'Supply LPO not found.');
        if (lpo.requestType !== SupplyRecordType.ITEM_PURCHASE) {
          throw new AppError(409, 'NOT_ITEM_PURCHASE', 'Fuel, Repair, and Service orders do not use Store stock GRNs — confirm completion instead.');
        }
        if (
          lpo.workflowStatus !== SupplyLpoStatus.SENT_TO_SUPPLIER &&
          lpo.workflowStatus !== SupplyLpoStatus.PARTIALLY_RECEIVED
        ) {
          throw new AppError(
            409,
            'LPO_NOT_AWAITING_DELIVERY',
            `Cannot receive goods for ${lpo.poNumber}: "${SUPPLY_LPO_STATUS_LABELS[lpo.workflowStatus]}".`
          );
        }

        const dupDn = await tx.supplyGrn.findFirst({
          where: { poId: lpo.id, deliveryNoteNumber: input.deliveryNoteNumber },
          select: { id: true, grnNumber: true },
        });
        if (dupDn) {
          throw new AppError(
            409,
            'DUPLICATE_DELIVERY_NOTE',
            `Delivery Note "${input.deliveryNoteNumber}" already logged on ${dupDn.grnNumber}.`
          );
        }

        const poItemMap = new Map(lpo.items.map((i) => [i.id, i]));
        let totalOrderedSnap = 0;
        let totalReceived = 0;
        let totalAccepted = 0;
        let totalRejected = 0;
        let totalAcceptedVal = 0;

        const preparedLines: Array<{
          poItemId: string;
          supplyItemId: string | null;
          description: string;
          unit: string;
          orderedQty: number;
          receivedQty: number;
          acceptedQty: number;
          rejectedQty: number;
          unitCostKes: number;
          acceptedValueKes: number;
        }> = [];

        for (const line of input.lines) {
          const poItem = poItemMap.get(line.poItemId);
          if (!poItem) throw new AppError(400, 'INVALID_PO_ITEM', 'LPO line item not found.');

          const rec = Number(line.receivedQty.toFixed(3));
          const acc = Number(line.acceptedQty.toFixed(3));
          const rej = Number(line.rejectedQty.toFixed(3));
          if (Math.abs(acc + rej - rec) > 0.01) {
            throw new AppError(400, 'WEIGHT_MISMATCH', 'Accepted + Rejected quantity must equal Received quantity.');
          }
          if (acc <= 0) {
            throw new AppError(400, 'ZERO_ACCEPTED_QTY', 'Accepted quantity must be above zero to create a GRN.');
          }

          const rem = Math.max(0, Number(poItem.orderedQty) - Number(poItem.receivedQty));
          if (acc > rem + 0.001) {
            throw new AppError(
              409,
              'OVER_RECEIPT_BLOCKED',
              `Cannot accept ${acc} ${poItem.unit} — only ${rem} ${poItem.unit} remaining on LPO.`
            );
          }

          const unitCost = Number(poItem.unitCostKes);
          const accVal = Number((acc * unitCost).toFixed(2));
          totalOrderedSnap += Number(poItem.orderedQty);
          totalReceived += rec;
          totalAccepted += acc;
          totalRejected += rej;
          totalAcceptedVal += accVal;

          preparedLines.push({
            poItemId: poItem.id,
            supplyItemId: poItem.supplyItemId,
            description: poItem.description,
            unit: poItem.unit,
            orderedQty: Number(poItem.orderedQty),
            receivedQty: rec,
            acceptedQty: acc,
            rejectedQty: rej,
            unitCostKes: unitCost,
            acceptedValueKes: accVal,
          });
        }

        const grnNumber = await nextSupplyGrnNumber(tx);
        const receivedDateObj = new Date(`${input.receivedDate}T12:00:00.000Z`);

        const grn = await tx.supplyGrn.create({
          data: {
            grnNumber,
            poId: lpo.id,
            vendorId: lpo.vendorId,
            receivedById: actor.sub,
            receivedByName: actor.name,
            receivedDate: receivedDateObj,
            deliveryNoteNumber: input.deliveryNoteNumber,
            condition: input.condition,
            conditionNotes: input.conditionNotes || null,
            orderedQtySnapshot: totalOrderedSnap,
            receivedQty: totalReceived,
            acceptedQty: totalAccepted,
            rejectedQty: totalRejected,
            acceptedValueKes: Number(totalAcceptedVal.toFixed(2)),
            grnStatus: SupplyGrnStatus.RECORDED,
            stockPostedAt: new Date(),
            lines: { create: preparedLines },
          },
          include: { vendor: true, lines: true },
        });

        for (const pl of preparedLines) {
          await tx.supplyLpoItem.update({
            where: { id: pl.poItemId },
            data: { receivedQty: { increment: pl.acceptedQty } },
          });

          if (pl.supplyItemId) {
            await lockRowForUpdate(tx, 'SupplyItem', pl.supplyItemId);
            const item = await tx.supplyItem.findUniqueOrThrow({ where: { id: pl.supplyItemId } });
            const qtyBefore = Number(item.currentQty);
            const qtyAfter = Number((qtyBefore + pl.acceptedQty).toFixed(3));
            await tx.supplyItem.update({
              where: { id: item.id },
              data: {
                currentQty: qtyAfter,
                defaultUnitCostKes: pl.unitCostKes > 0 ? pl.unitCostKes : item.defaultUnitCostKes,
              },
            });
            const movementCode = await nextSupplyMovementCode(tx);
            await tx.supplyStockMovement.create({
              data: {
                movementCode,
                movementType: SupplyMovementType.RECEIPT_GRN,
                status: 'RECEIVED',
                qtyDelta: pl.acceptedQty,
                qtyBefore,
                qtyAfter,
                unitCostKes: pl.unitCostKes,
                department: lpo.department,
                reason: `Received via ${grnNumber} (${lpo.poNumber})`,
                referenceCode: grnNumber,
                actorId: actor.sub,
                actorName: actor.name,
                itemId: item.id,
                branchId: lpo.branchId,
                grnId: grn.id,
              },
            });
          }
        }

        await lockRowForUpdate(tx, 'SupplyVendor', lpo.vendorId);
        await tx.supplyVendor.update({
          where: { id: lpo.vendorId },
          data: { payableBalanceKes: { increment: Number(totalAcceptedVal.toFixed(2)) } },
        });

        const updatedPoItems = await tx.supplyLpoItem.findMany({ where: { poId: lpo.id } });
        const allComplete = updatedPoItems.every(
          (i) => Number(i.receivedQty) + 0.001 >= Number(i.orderedQty)
        );
        const nextPoWf = allComplete
          ? SupplyLpoStatus.GOODS_RECEIVED
          : SupplyLpoStatus.PARTIALLY_RECEIVED;

        await tx.supplyLpo.update({
          where: { id: lpo.id },
          data: { workflowStatus: nextPoWf },
        });

        if (allComplete && lpo.requisitionId) {
          await tx.supplyRequisition.updateMany({
            where: { id: lpo.requisitionId },
            data: { workflowStatus: SupplyReqStatus.FULFILLED },
          });
        }

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'supplies',
          action: 'SUPPLY_GRN_RECORDED',
          summary: `${grnNumber} received ${totalAccepted} accepted / ${totalRejected} rejected against ${lpo.poNumber}. Stock increased once only.`,
        });

        return { grn, workflowStatus: nextPoWf };
      });

      res.status(201).json(out);
    } catch (err) {
      next(err);
    }
  }
);

suppliesWorkflowRouter.patch(
  '/grns/:id',
  requireRoles(Role.STORE),
  validateBody(patchGrnSchema),
  async (req, res, next) => {
    try {
      const grnId = String(req.params.id);
      const input = req.body as z.infer<typeof patchGrnSchema>;

      const grn = await prisma.$transaction(async (tx) => {
        await lockRowForUpdate(tx, 'SupplyGrn', grnId);
        const existing = await tx.supplyGrn.findUnique({ where: { id: grnId } });
        if (!existing) throw new AppError(404, 'GRN_NOT_FOUND', 'Supply GRN not found.');
        if (
          existing.grnStatus !== SupplyGrnStatus.RECORDED &&
          existing.grnStatus !== SupplyGrnStatus.RETURNED_TO_STORE
        ) {
          throw new AppError(409, 'GRN_LOCKED', 'Cannot edit this GRN after it has been approved.');
        }

        return tx.supplyGrn.update({
          where: { id: grnId },
          data: {
            ...(input.receivedDate ? { receivedDate: new Date(`${input.receivedDate}T12:00:00.000Z`) } : {}),
            ...(input.deliveryNoteNumber ? { deliveryNoteNumber: input.deliveryNoteNumber } : {}),
            ...(input.condition ? { condition: input.condition } : {}),
            ...(input.conditionNotes !== undefined ? { conditionNotes: input.conditionNotes } : {}),
          },
          include: { vendor: true, lines: true },
        });
      });

      res.json({ grn });
    } catch (err) {
      next(err);
    }
  }
);

suppliesWorkflowRouter.post(
  '/grns/:id/print',
  requireRoles(...SUPPLIES_VIEW_ROLES),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const grnId = String(req.params.id);
      const grn = await prisma.supplyGrn.update({
        where: { id: grnId },
        data: {
          printCount: { increment: 1 },
          lastPrintedAt: new Date(),
          lastPrintedByName: actor.name,
        },
        include: { vendor: true, lines: true },
      });
      res.json({ grn, isCopy: grn.printCount > 1, printCount: grn.printCount });
    } catch (err) {
      next(err);
    }
  }
);

suppliesWorkflowRouter.post(
  '/grns/:id/send-to-procurement',
  requireRoles(Role.STORE),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const grnId = String(req.params.id);

      const grn = await prisma.$transaction(async (tx) => {
        await lockRowForUpdate(tx, 'SupplyGrn', grnId);
        const existing = await tx.supplyGrn.findUnique({ where: { id: grnId } });
        if (!existing) throw new AppError(404, 'GRN_NOT_FOUND', 'Supply GRN not found.');
        if (
          existing.grnStatus !== SupplyGrnStatus.RECORDED &&
          existing.grnStatus !== SupplyGrnStatus.RETURNED_TO_STORE
        ) {
          throw new AppError(409, 'GRN_ALREADY_SENT', 'Supply GRN has already been sent to Procurement.');
        }

        const updated = await tx.supplyGrn.update({
          where: { id: grnId },
          data: {
            grnStatus: SupplyGrnStatus.SENT_TO_PROCUREMENT,
            sentToProcurementAt: new Date(),
            sentToProcurementByName: actor.name,
            procurementReturnReason: null,
          },
          include: { vendor: true, lines: true },
        });

        await createRoleNotification(tx, {
          targetRole: Role.PROCUREMENT,
          severity: NotificationSeverity.ACTION_REQUIRED,
          category: NotificationCategory.PURCHASING,
          actorId: actor.sub,
          actorName: actor.name,
          actionLabel: 'Review GRN',
          title: `Supply GRN ${updated.grnNumber} Ready for Review`,
          message: `Store sent ${updated.grnNumber} (KSh ${Number(updated.acceptedValueKes).toLocaleString()}).`,
          module: 'supplies',
          referenceType: 'supply_grn',
          referenceId: updated.id,
        });

        return updated;
      });

      res.json({ grn });
    } catch (err) {
      next(err);
    }
  }
);

suppliesWorkflowRouter.post(
  '/grns/:id/procurement-decision',
  requireRoles(Role.PROCUREMENT),
  validateBody(grnProcurementDecisionSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const grnId = String(req.params.id);
      const input = req.body as z.infer<typeof grnProcurementDecisionSchema>;

      if (input.decision === 'RETURNED' && (!input.reason || input.reason.length < 3)) {
        throw new AppError(400, 'REASON_REQUIRED', 'Write a reason for returning this GRN to Store.');
      }

      const grn = await prisma.$transaction(async (tx) => {
        await lockRowForUpdate(tx, 'SupplyGrn', grnId);
        const existing = await tx.supplyGrn.findUnique({ where: { id: grnId } });
        if (!existing) throw new AppError(404, 'GRN_NOT_FOUND', 'Supply GRN not found.');
        if (existing.grnStatus !== SupplyGrnStatus.SENT_TO_PROCUREMENT) {
          throw new AppError(409, 'GRN_NOT_SENT_TO_PROCUREMENT', 'Store must send the GRN to Procurement first.');
        }

        const updated = await tx.supplyGrn.update({
          where: { id: grnId },
          data: {
            grnStatus:
              input.decision === 'APPROVED'
                ? SupplyGrnStatus.PROCUREMENT_APPROVED
                : SupplyGrnStatus.RETURNED_TO_STORE,
            procurementCheckedById: actor.sub,
            procurementCheckedByName: actor.name,
            procurementCheckedAt: new Date(),
            procurementReturnReason: input.decision === 'RETURNED' ? input.reason! : null,
            procurementApprovalNote: input.decision === 'APPROVED' ? input.comment || null : null,
            ...(input.supplierInvoiceRef ? { supplierInvoiceRef: input.supplierInvoiceRef } : {}),
            ...(input.supplierInvoiceDate
              ? { supplierInvoiceDate: new Date(`${input.supplierInvoiceDate}T12:00:00.000Z`) }
              : {}),
            ...(input.supplierInvoiceKes !== undefined
              ? { supplierInvoiceKes: input.supplierInvoiceKes }
              : {}),
          },
          include: { vendor: true, lines: true },
        });

        await createRoleNotification(tx, {
          targetRole: input.decision === 'APPROVED' ? Role.FINANCE : Role.STORE,
          severity: input.decision === 'APPROVED' ? NotificationSeverity.ACTION_REQUIRED : NotificationSeverity.WARNING,
          category: NotificationCategory.PURCHASING,
          actorId: actor.sub,
          actorName: actor.name,
          actionLabel: input.decision === 'APPROVED' ? 'Create Voucher' : 'Fix GRN',
          title:
            input.decision === 'APPROVED'
              ? `Supply GRN ${updated.grnNumber} Approved — Create Payment Voucher`
              : `Supply GRN ${updated.grnNumber} Returned to Store`,
          message:
            input.decision === 'APPROVED'
              ? `Procurement verified ${updated.grnNumber}. Finance may prepare Payment Voucher.`
              : input.reason!,
          module: 'supplies',
          referenceType: 'supply_grn',
          referenceId: updated.id,
        });

        return updated;
      });

      res.json({ grn });
    } catch (err) {
      next(err);
    }
  }
);

suppliesWorkflowRouter.post(
  '/lpos/:id/confirm-service',
  requireRoles(...SUPPLIES_VIEW_ROLES),
  validateBody(confirmServiceSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const lpoId = String(req.params.id);
      const input = req.body as z.infer<typeof confirmServiceSchema>;

      const lpo = await prisma.$transaction(async (tx) => {
        await lockRowForUpdate(tx, 'SupplyLpo', lpoId);
        const existing = await tx.supplyLpo.findUnique({
          where: { id: lpoId },
          include: { requisition: { select: { requestedById: true } } },
        });
        if (!existing) throw new AppError(404, 'LPO_NOT_FOUND', 'Supply LPO not found.');

        assertCanConfirmSupplyService(existing, actor.sub, actor.role, existing.requisition?.requestedById);

        const doneDate = input.completionDate ? new Date(`${input.completionDate}T12:00:00.000Z`) : new Date();
        const finalCost = input.finalCostKes ?? Number(existing.totalKes);

        const updated = await tx.supplyLpo.update({
          where: { id: lpoId },
          data: {
            workflowStatus: SupplyLpoStatus.SERVICE_CONFIRMED,
            serviceDoneConfirmedAt: doneDate,
            serviceDoneById: actor.sub,
            serviceDoneByName: actor.name,
            serviceReceiptRef: input.receiptNumber,
            serviceCompletionNote: input.completionNote || null,
            finalCostKes: finalCost,
          },
          include: { vendor: true, equipment: true, items: true },
        });

        await tx.supplyFuelLog.updateMany({
          where: { lpoId: lpoId },
          data: {
            serviceDone: true,
            confirmedAt: doneDate,
            confirmedByName: actor.name,
            receiptNumber: input.receiptNumber,
            totalKes: finalCost,
          },
        });

        await tx.supplyRepairJob.updateMany({
          where: { lpoId: lpoId },
          data: {
            serviceDone: true,
            completedAt: doneDate,
            completedByName: actor.name,
            receiptNumber: input.receiptNumber,
            completionNotes: input.completionNote || null,
            costKes: finalCost,
          },
        });

        if (existing.requisitionId) {
          await tx.supplyRequisition.updateMany({
            where: { id: existing.requisitionId },
            data: { workflowStatus: SupplyReqStatus.FULFILLED },
          });
        }

        await createRoleNotification(tx, {
          targetRole: Role.PROCUREMENT,
          severity: NotificationSeverity.ACTION_REQUIRED,
          category: NotificationCategory.PURCHASING,
          actorId: actor.sub,
          actorName: actor.name,
          actionLabel: 'Review Service Invoice',
          title: `Service / Fuel Confirmed Done: ${updated.poNumber}`,
          message: `${actor.name} confirmed service/fuel complete (Receipt ${input.receiptNumber}, KSh ${finalCost.toLocaleString()}).`,
          module: 'supplies',
          referenceType: 'supply_lpo',
          referenceId: updated.id,
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'supplies',
          action: 'SUPPLY_SERVICE_CONFIRMED',
          summary: `Requester confirmed ${updated.poNumber} completed (Receipt ${input.receiptNumber}, KSh ${finalCost.toLocaleString()}).`,
        });

        return updated;
      });

      res.json({ lpo });
    } catch (err) {
      next(err);
    }
  }
);

suppliesWorkflowRouter.post(
  '/lpos/:id/procurement-review-service',
  requireRoles(Role.PROCUREMENT),
  validateBody(procurementServiceReviewSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const lpoId = String(req.params.id);
      const input = req.body as z.infer<typeof procurementServiceReviewSchema>;

      const lpo = await prisma.$transaction(async (tx) => {
        await lockRowForUpdate(tx, 'SupplyLpo', lpoId);
        const existing = await tx.supplyLpo.findUnique({ where: { id: lpoId } });
        if (!existing) throw new AppError(404, 'LPO_NOT_FOUND', 'Supply LPO not found.');
        if (existing.workflowStatus !== SupplyLpoStatus.SERVICE_CONFIRMED) {
          throw new AppError(
            409,
            'SERVICE_NOT_CONFIRMED',
            'No skipping steps: Requester must confirm service/fuel completion first.'
          );
        }

        const updated = await tx.supplyLpo.update({
          where: { id: lpoId },
          data: {
            serviceReceiptRef: input.supplierInvoiceRef,
            finalCostKes: input.finalAmountKes,
            ...(input.comment ? { serviceCompletionNote: input.comment } : {}),
          },
          include: { vendor: true, equipment: true, items: true },
        });

        await lockRowForUpdate(tx, 'SupplyVendor', updated.vendorId);
        const existingAccrued = await tx.supplyPaymentVoucher.count({
          where: { poId: updated.id, status: { not: SupplyVoucherStatus.REJECTED } },
        });
        if (existingAccrued === 0) {
          await tx.supplyVendor.update({
            where: { id: updated.vendorId },
            data: { payableBalanceKes: { increment: input.finalAmountKes } },
          });
        }

        await createRoleNotification(tx, {
          targetRole: Role.FINANCE,
          severity: NotificationSeverity.ACTION_REQUIRED,
          category: NotificationCategory.FINANCE,
          actorId: actor.sub,
          actorName: actor.name,
          actionLabel: 'Create Payment Voucher',
          title: `Service Review Ready for Voucher: ${updated.poNumber}`,
          message: `Procurement verified invoice ${input.supplierInvoiceRef} (KSh ${input.finalAmountKes.toLocaleString()}).`,
          module: 'supplies',
          referenceType: 'supply_lpo',
          referenceId: updated.id,
        });

        return updated;
      });

      res.json({ lpo });
    } catch (err) {
      next(err);
    }
  }
);

suppliesWorkflowRouter.post(
  '/vouchers',
  requireRoles(Role.FINANCE),
  validateBody(createVoucherSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const input = req.body as z.infer<typeof createVoucherSchema>;

      const voucher = await prisma.$transaction(async (tx) => {
        await lockRowForUpdate(tx, 'SupplyLpo', input.poId);
        const lpo = await tx.supplyLpo.findUnique({
          where: { id: input.poId },
          include: {
            vendor: true,
            fuelLogs: { take: 1 },
            repairJobs: { take: 1 },
          },
        });
        if (!lpo) throw new AppError(404, 'LPO_NOT_FOUND', 'Supply LPO not found.');

        let capKes = 0;
        let grnIdToLink: string | null = null;

        if (lpo.requestType === SupplyRecordType.ITEM_PURCHASE) {
          if (!input.grnId) {
            throw new AppError(400, 'GRN_REQUIRED', 'Select the Procurement-approved Supply GRN.');
          }
          await lockRowForUpdate(tx, 'SupplyGrn', input.grnId);
          const grn = await tx.supplyGrn.findUnique({ where: { id: input.grnId } });
          if (!grn || grn.poId !== lpo.id) throw new AppError(404, 'GRN_NOT_FOUND', 'Supply GRN not found.');
          if (grn.grnStatus !== SupplyGrnStatus.PROCUREMENT_APPROVED) {
            throw new AppError(
              409,
              'GRN_NOT_APPROVED',
              `No skipping steps: Supply GRN ${grn.grnNumber} must be approved by Procurement first.`
            );
          }
          grnIdToLink = grn.id;
          const existingAllocated = await tx.supplyPaymentVoucher.aggregate({
            where: { grnId: grn.id, status: { not: SupplyVoucherStatus.REJECTED } },
            _sum: { amountKes: true },
          });
          capKes = Number(grn.acceptedValueKes) - Number(existingAllocated._sum.amountKes ?? 0);
        } else {
          if (lpo.workflowStatus !== SupplyLpoStatus.SERVICE_CONFIRMED) {
            throw new AppError(
              409,
              'SERVICE_NOT_CONFIRMED',
              `No skipping steps: ${lpo.poNumber} must be confirmed done and reviewed by Procurement first.`
            );
          }
          const existingAllocated = await tx.supplyPaymentVoucher.aggregate({
            where: { poId: lpo.id, status: { not: SupplyVoucherStatus.REJECTED } },
            _sum: { amountKes: true },
          });
          capKes = Number(lpo.finalCostKes ?? lpo.totalKes) - Number(existingAllocated._sum.amountKes ?? 0);
        }

        const reqAmt = Number(input.amountKes.toFixed(2));
        if (reqAmt > capKes + 0.01) {
          throw new AppError(
            409,
            'VOUCHER_EXCEEDS_ALLOWED',
            `Voucher amount KSh ${reqAmt.toLocaleString()} exceeds remaining approved balance (KSh ${Math.max(0, capKes).toLocaleString()}).`
          );
        }

        let sourceAccountName: string | null = null;
        if (input.paymentMode === 'ACCOUNT' && input.sourceAccountId) {
          const acc = await tx.cashAccount.findUnique({ where: { id: input.sourceAccountId } });
          if (!acc || !acc.active) throw new AppError(404, 'CASH_ACCOUNT_NOT_FOUND', 'Selected company account not found.');
          sourceAccountName = acc.name;
        }

        const voucherNumber = await nextSupplyVoucherNumber(tx);
        const created = await tx.supplyPaymentVoucher.create({
          data: {
            voucherNumber,
            voucherType: lpo.requestType,
            status: SupplyVoucherStatus.PENDING_ADMIN_APPROVAL,
            voucherDate: input.voucherDate ? new Date(`${input.voucherDate}T12:00:00.000Z`) : new Date(),
            department: lpo.department,
            supplierInvoiceRef: input.supplierInvoiceRef,
            supplierInvoiceDate: input.supplierInvoiceDate
              ? new Date(`${input.supplierInvoiceDate}T12:00:00.000Z`)
              : new Date(),
            amountKes: reqAmt,
            amountInWords: formatKesAmountInWords(reqAmt),
            paymentMethod: input.paymentMethod,
            paymentMode: input.paymentMode,
            sourceAccountId: input.sourceAccountId || null,
            sourceAccountName,
            notes: input.notes || null,
            preparedById: actor.sub,
            preparedByName: actor.name,
            poId: lpo.id,
            grnId: grnIdToLink,
            fuelLogId: input.fuelLogId || lpo.fuelLogs[0]?.id || null,
            repairJobId: input.repairJobId || lpo.repairJobs[0]?.id || null,
            vendorId: lpo.vendorId,
            branchId: lpo.branchId,
          },
          include: {
            vendor: true,
            po: { select: { id: true, poNumber: true, requestType: true } },
            grn: { select: { id: true, grnNumber: true, deliveryNoteNumber: true } },
            fuelLog: true,
            repairJob: { include: { equipment: true } },
          },
        });

        await createRoleNotification(tx, {
          targetRole: Role.ADMIN,
          severity: NotificationSeverity.ACTION_REQUIRED,
          category: NotificationCategory.FINANCE,
          actorId: actor.sub,
          actorName: actor.name,
          actionLabel: 'Approve Voucher',
          title: `Supply Payment Voucher ${created.voucherNumber} Awaiting Approval`,
          message: `${lpo.vendor.name} — KSh ${reqAmt.toLocaleString()} (${lpo.requestType}).`,
          module: 'supplies',
          referenceType: 'supply_voucher',
          referenceId: created.id,
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'supplies',
          action: 'SUPPLY_VOUCHER_CREATED',
          summary: `Prepared ${created.voucherNumber} for ${lpo.vendor.name} (KSh ${reqAmt.toLocaleString()}).`,
        });

        return created;
      });

      res.status(201).json({ voucher });
    } catch (err) {
      next(err);
    }
  }
);

suppliesWorkflowRouter.patch('/vouchers/:id', (_req, _res, next) => {
  next(
    new AppError(
      409,
      'VOUCHER_IMMUTABLE',
      'Payment vouchers cannot be edited once submitted. Reject and create a corrected voucher if changes are needed.'
    )
  );
});

suppliesWorkflowRouter.post(
  '/vouchers/:id/decision',
  requireRoles(Role.ADMIN),
  validateBody(voucherDecisionSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const voucherId = String(req.params.id);
      const input = req.body as z.infer<typeof voucherDecisionSchema>;

      if (input.decision === 'REJECTED' && (!input.reason || input.reason.length < 3)) {
        throw new AppError(400, 'REASON_REQUIRED', 'Write a clear reason when rejecting a payment voucher.');
      }

      const voucher = await prisma.$transaction(async (tx) => {
        await lockRowForUpdate(tx, 'SupplyPaymentVoucher', voucherId);
        const existing = await tx.supplyPaymentVoucher.findUnique({ where: { id: voucherId } });
        if (!existing) throw new AppError(404, 'VOUCHER_NOT_FOUND', 'Supply payment voucher not found.');
        if (existing.preparedById === actor.sub) {
          throw new AppError(403, 'SELF_APPROVAL_FORBIDDEN', 'You cannot approve a payment voucher you prepared.');
        }
        if (existing.status !== SupplyVoucherStatus.PENDING_ADMIN_APPROVAL) {
          throw new AppError(409, 'VOUCHER_ALREADY_DECIDED', 'This payment voucher has already been decided and is locked.');
        }

        const updated = await tx.supplyPaymentVoucher.update({
          where: { id: voucherId },
          data: {
            status:
              input.decision === 'APPROVED'
                ? SupplyVoucherStatus.ADMIN_APPROVED
                : SupplyVoucherStatus.REJECTED,
            ...(input.decision === 'APPROVED'
              ? {
                  approvedById: actor.sub,
                  approvedByName: actor.name,
                  approvedAt: new Date(),
                }
              : {
                  rejectedById: actor.sub,
                  rejectedByName: actor.name,
                  rejectedAt: new Date(),
                  rejectionReason: input.reason!,
                }),
          },
          include: {
            vendor: true,
            po: { select: { id: true, poNumber: true, requestType: true } },
            grn: { select: { id: true, grnNumber: true, deliveryNoteNumber: true } },
            fuelLog: true,
            repairJob: { include: { equipment: true } },
          },
        });

        await createRoleNotification(tx, {
          targetRole: Role.FINANCE,
          severity: input.decision === 'APPROVED' ? NotificationSeverity.SUCCESS : NotificationSeverity.WARNING,
          category: NotificationCategory.FINANCE,
          actorId: actor.sub,
          actorName: actor.name,
          actionLabel: input.decision === 'APPROVED' ? 'Print & Pay' : 'Prepare New Voucher',
          title: `Supply Voucher ${updated.voucherNumber} ${input.decision === 'APPROVED' ? 'Approved' : 'Rejected'}`,
          message:
            input.decision === 'APPROVED'
              ? 'Print and stamp the voucher, then pay and deduct account.'
              : input.reason!,
          module: 'supplies',
          referenceType: 'supply_voucher',
          referenceId: updated.id,
        });

        return updated;
      });

      res.json({ voucher });
    } catch (err) {
      next(err);
    }
  }
);

suppliesWorkflowRouter.post(
  '/vouchers/:id/print',
  requireRoles(...SUPPLIES_VIEW_ROLES),
  async (req, res, next) => {
    try {
      const voucherId = String(req.params.id);
      const voucher = await prisma.$transaction(async (tx) => {
        await lockRowForUpdate(tx, 'SupplyPaymentVoucher', voucherId);
        const existing = await tx.supplyPaymentVoucher.findUnique({ where: { id: voucherId } });
        if (!existing) throw new AppError(404, 'VOUCHER_NOT_FOUND', 'Payment voucher not found.');
        if (
          existing.status !== SupplyVoucherStatus.ADMIN_APPROVED &&
          existing.status !== SupplyVoucherStatus.PAID
        ) {
          throw new AppError(403, 'VOUCHER_NOT_APPROVED', 'Admin must approve the voucher before printing.');
        }

        const now = new Date();
        return tx.supplyPaymentVoucher.update({
          where: { id: voucherId },
          data: {
            printCount: { increment: 1 },
            ...(existing.firstPrintedAt ? {} : { firstPrintedAt: now }),
            lastPrintedAt: now,
          },
          include: {
            vendor: true,
            po: { select: { id: true, poNumber: true, requestType: true } },
            grn: { select: { id: true, grnNumber: true, deliveryNoteNumber: true } },
            fuelLog: true,
            repairJob: { include: { equipment: true } },
          },
        });
      });

      res.json({ voucher, isCopy: voucher.printCount > 1, printCount: voucher.printCount });
    } catch (err) {
      next(err);
    }
  }
);

suppliesWorkflowRouter.post(
  '/vouchers/:id/pay',
  requireRoles(Role.FINANCE),
  validateBody(payVoucherSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const voucherId = String(req.params.id);
      const input = req.body as z.infer<typeof payVoucherSchema>;

      const out = await prisma.$transaction(async (tx) => {
        await lockRowForUpdate(tx, 'SupplyPaymentVoucher', voucherId);
        const existing = await tx.supplyPaymentVoucher.findUnique({
          where: { id: voucherId },
          include: { vendor: true, po: true, expenseRecord: true },
        });
        if (!existing) throw new AppError(404, 'VOUCHER_NOT_FOUND', 'Supply payment voucher not found.');
        if (existing.status === SupplyVoucherStatus.PAID) {
          throw new AppError(409, 'VOUCHER_ALREADY_PAID', `${existing.voucherNumber} is already paid.`);
        }
        if (existing.status !== SupplyVoucherStatus.ADMIN_APPROVED) {
          throw new AppError(409, 'ADMIN_APPROVAL_REQUIRED', 'Admin approval is required before payment.');
        }
        if (existing.printCount < 1) {
          throw new AppError(409, 'PRINT_REQUIRED', 'Print and stamp this voucher before recording payment.');
        }

        const payDateObj = new Date(`${input.paymentDate}T12:00:00.000Z`);
        await assertPeriodOpen(tx, payDateObj, 'pay supply voucher');

        const paidAmt = Number(input.amountKes.toFixed(2));
        if (Math.abs(paidAmt - Number(existing.amountKes)) > 0.01) {
          throw new AppError(
            409,
            'AMOUNT_MUST_MATCH_VOUCHER',
            `Payment amount must match approved voucher total (KSh ${Number(existing.amountKes).toLocaleString()}).`
          );
        }

        let cashTxId: string | null = null;
        let resolvedAccName: string | null = 'Paid Outside System';
        let resolvedAccId: string | null = null;

        if (input.paymentMode === 'ACCOUNT') {
          if (!input.sourceAccountId) {
            throw new AppError(400, 'ACCOUNT_REQUIRED', 'Select which company account to deduct money from.');
          }
          await lockRowForUpdate(tx, 'CashAccount', input.sourceAccountId);
          const acc = await tx.cashAccount.findUnique({ where: { id: input.sourceAccountId } });
          if (!acc || !acc.active) throw new AppError(404, 'CASH_ACCOUNT_NOT_FOUND', 'Company account not found.');
          if (Number(acc.balanceKes) + 0.01 < paidAmt) {
            throw new AppError(
              409,
              'INSUFFICIENT_ACCOUNT_BALANCE',
              `Account ${acc.name} balance (KSh ${Number(acc.balanceKes).toLocaleString()}) is below KSh ${paidAmt.toLocaleString()}.`
            );
          }

          await tx.cashAccount.update({
            where: { id: acc.id },
            data: { balanceKes: { decrement: paidAmt } },
          });

          const txCode = await nextCashTxCode(tx);
          const cashTx = await tx.cashTransaction.create({
            data: {
              txCode,
              direction: CashDirection.OUT,
              category:
                existing.voucherType === SupplyRecordType.FUEL
                  ? 'reefer_fuel'
                  : existing.voucherType === SupplyRecordType.EQUIPMENT_REPAIR
                    ? 'maintenance'
                    : 'supplies_services',
              status: DocumentStatus.COMPLETED,
              amountKes: paidAmt,
              counterparty: existing.vendor.name,
              referenceCode: input.paymentReference,
              description: `${existing.voucherNumber} (${existing.po.poNumber}) — ${existing.vendor.name}`,
              submittedById: actor.sub,
              submittedByName: actor.name,
              submittedByRole: actor.role,
              submittedAt: new Date(),
              reviewedByName: existing.approvedByName || actor.name,
              reviewedAt: existing.approvedAt || new Date(),
              transactionDate: payDateObj,
              cashAccountId: acc.id,
              branchId: existing.branchId,
            },
          });
          cashTxId = cashTx.id;
          resolvedAccId = acc.id;
          resolvedAccName = acc.name;
        }

        // Post once only into Finance FinancialLedgerEntry & P&L ExpenseRecord!
        const expenseBranchId = existing.branchId || (await resolveDefaultBranchId(tx));
        if (!existing.expenseRecord && expenseBranchId) {
          const expCode = await nextExpenseCode(tx);
          const expenseCategory =
            existing.voucherType === SupplyRecordType.FUEL
              ? 'reefer_fuel'
              : existing.voucherType === SupplyRecordType.EQUIPMENT_REPAIR
                ? 'maintenance_repairs'
                : 'company_supplies';

          await tx.expenseRecord.create({
            data: {
              code: expCode,
              category: expenseCategory,
              description: `${existing.voucherNumber} · ${existing.vendor.name} (${existing.po.poNumber})`,
              amountKes: paidAmt,
              recordedByName: actor.name,
              expenseDate: payDateObj,
              branchId: expenseBranchId,
              sourceSupplyVoucherId: existing.id,
            },
          });

          await tx.financialLedgerEntry.create({
            data: {
              entryType: LedgerEntryType.EXPENSE,
              referenceCode: existing.voucherNumber,
              amountKes: paidAmt,
              branchId: expenseBranchId,
              cashAccountId: resolvedAccId,
              createdById: actor.sub,
              createdByName: actor.name,
              note: `Supply Payment Voucher ${existing.voucherNumber} (${existing.vendor.name})`,
            },
          });
        }

        await lockRowForUpdate(tx, 'SupplyVendor', existing.vendorId);
        const vendorNow = await tx.supplyVendor.findUniqueOrThrow({ where: { id: existing.vendorId } });
        const nextPayable = Math.max(0, Number((Number(vendorNow.payableBalanceKes) - paidAmt).toFixed(2)));
        await tx.supplyVendor.update({
          where: { id: existing.vendorId },
          data: { payableBalanceKes: nextPayable },
        });

        const receiptNumber = await nextSupplyReceiptNumber(tx);
        const updatedVoucher = await tx.supplyPaymentVoucher.update({
          where: { id: existing.id },
          data: {
            status: SupplyVoucherStatus.PAID,
            receiptNumber,
            paidAmountKes: paidAmt,
            paymentDate: payDateObj,
            paymentMethod: input.paymentMethod,
            paymentMode: input.paymentMode,
            sourceAccountId: resolvedAccId,
            sourceAccountName: resolvedAccName,
            paymentReference: input.paymentReference,
            ...(input.supplierInvoiceRef ? { supplierInvoiceRef: input.supplierInvoiceRef } : {}),
            paidById: actor.sub,
            paidByName: actor.name,
            paidAt: new Date(),
            cashTransactionId: cashTxId,
            ...(input.notes ? { notes: input.notes } : {}),
          },
          include: {
            vendor: true,
            po: { select: { id: true, poNumber: true, requestType: true } },
            grn: { select: { id: true, grnNumber: true, deliveryNoteNumber: true } },
            fuelLog: true,
            repairJob: { include: { equipment: true } },
          },
        });

        const nextPoPaid = Number((Number(existing.po.paidKes) + paidAmt).toFixed(2));
        await tx.supplyLpo.update({
          where: { id: existing.poId },
          data: {
            paidKes: nextPoPaid,
            workflowStatus: SupplyLpoStatus.CLOSED_PAID,
          },
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'supplies',
          action: 'SUPPLY_VOUCHER_PAID',
          summary: `Paid ${updatedVoucher.voucherNumber} (${receiptNumber}, KSh ${paidAmt.toLocaleString()}) via ${resolvedAccName} (${input.paymentMethod} ${input.paymentReference}).`,
          newValue: `PAID · ${receiptNumber}`,
        });

        return { voucher: updatedVoucher, receiptNumber };
      });

      res.status(201).json(out);
    } catch (err) {
      next(err);
    }
  }
);

// Helper used in tests to ensure computeSupplyStockState stays aligned
void computeSupplyStockState;
