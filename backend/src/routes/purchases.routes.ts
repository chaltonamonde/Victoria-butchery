import {
  ApprovalStatus,
  ApprovalType,
  LedgerEntryType,
  PurchaseOrderStatus,
  Role,
} from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { writeAuditLog } from '../lib/audit.js';
import { prisma } from '../lib/prisma.js';
import { hasCapability } from '../lib/rbac.js';
import { requireAuth, requireCapability, requireRoles } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { validateBody } from '../middleware/validate.js';

export const purchasesRouter = Router();

purchasesRouter.use(requireAuth);

const createPoSchema = z.object({
  supplierId: z.string().min(1),
  destinationBranchId: z.string().min(1),
  expectedDate: z.string().min(1),
  notes: z.string().max(400).optional(),
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        orderedKg: z.number().positive(),
        unitCostPerKg: z.number().positive(),
      })
    )
    .min(1),
});

const grnSchema = z.object({
  poId: z.string().min(1),
  coldRoomId: z.string().min(1),
  receivedWeightKg: z.number().positive(),
  tempAtIntakeC: z.number().min(-25).max(15),
  qualityGrade: z.enum(['Prime A', 'Choice B', 'Standard']),
  qualityPassed: z.boolean(),
  expiryDate: z.string().min(1),
});

const createSupplierSchema = z.object({
  name: z.string().min(2).max(150),
  region: z.string().min(2).max(100),
  specialty: z.string().min(2).max(150),
  phone: z.string().min(8).max(30),
  kraPin: z.string().max(30).optional(),
});

const paySupplierSchema = z.object({
  amountKes: z.number().positive(),
  method: z.enum(['MPESA', 'CASH', 'BANK']),
  referenceCode: z.string().min(2).max(80),
  note: z.string().max(400).optional(),
});

purchasesRouter.get(
  '/overview',
  requireRoles(Role.ADMIN, Role.OPS, Role.FINANCE, Role.PROCUREMENT),
  async (req, res, next) => {
  try {
    const canSeeFinance = hasCapability(req.user!.role, 'canViewCompanyProfit');
    const [suppliers, purchaseOrders, grns] = await Promise.all([
      prisma.supplier.findMany({ orderBy: { name: 'asc' } }),
      prisma.purchaseOrder.findMany({
        orderBy: { createdAt: 'desc' },
        include: { items: true, supplier: true, destinationBranch: true },
      }),
      prisma.goodsReceivedNote.findMany({ orderBy: { receivedAt: 'desc' } }),
    ]);

    const sanitizedSuppliers = suppliers.map((s) => ({
      ...s,
      payableBalanceKes: canSeeFinance ? s.payableBalanceKes : 0,
      kraPin: canSeeFinance ? s.kraPin : undefined,
    }));
    const sanitizedGrns = grns.map((g) => ({
      ...g,
      totalValueKes: canSeeFinance ? g.totalValueKes : 0,
    }));

    res.json({ suppliers: sanitizedSuppliers, purchaseOrders, grns: sanitizedGrns });
  } catch (err) {
    next(err);
  }
});

purchasesRouter.post(
  '/orders',
  requireRoles(Role.ADMIN, Role.OPS, Role.PROCUREMENT),
  validateBody(createPoSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const input = req.body as z.infer<typeof createPoSchema>;

      const po = await prisma.$transaction(async (tx) => {
        const supplier = await tx.supplier.findUniqueOrThrow({
          where: { id: input.supplierId },
        });
        const itemsData = input.items.map((i) => ({
          productId: i.productId,
          orderedKg: i.orderedKg,
          unitCostPerKg: i.unitCostPerKg,
          lineTotalKes: Math.round(i.orderedKg * i.unitCostPerKg),
        }));

        const totalKes = itemsData.reduce((s, i) => s + i.lineTotalKes, 0);
        const needsFinance = totalKes > env.APPROVAL_PO_THRESHOLD_KES;
        const count = await tx.purchaseOrder.count();
        const poNumber = `VB-PO-2026-${String(195 + count).padStart(4, '0')}`;

        const created = await tx.purchaseOrder.create({
          data: {
            poNumber,
            supplierId: supplier.id,
            destinationBranchId: input.destinationBranchId,
            expectedDate: new Date(input.expectedDate),
            createdByName: actor.name,
            status: needsFinance
              ? PurchaseOrderStatus.PENDING_FINANCE_APPROVAL
              : PurchaseOrderStatus.APPROVED,
            approvedByName: needsFinance
              ? undefined
              : `Auto-approved (<= KSh ${env.APPROVAL_PO_THRESHOLD_KES.toLocaleString()})`,
            totalKes,
            notes: input.notes,
            items: { create: itemsData },
          },
          include: { items: true },
        });

        if (needsFinance) {
          await tx.approvalRequest.create({
            data: {
              type: ApprovalType.PO_OVER_250K,
              title: `Approve PO ${poNumber} — ${supplier.name}`,
              subtitle: `Total exceeds KSh ${env.APPROVAL_PO_THRESHOLD_KES.toLocaleString()} Finance approval threshold`,
              metricBadge: `KSh ${totalKes.toLocaleString()}`,
              requestedByName: actor.name,
              requiredRole: Role.FINANCE,
              status: ApprovalStatus.PENDING,
              referenceId: created.id,
              proposedAmount: totalKes,
            },
          });
        }

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'purchases',
          action: needsFinance ? 'PO_APPROVAL_REQUESTED' : 'PO_CREATED_APPROVED',
          summary: `${poNumber} with ${supplier.name} (KSh ${totalKes.toLocaleString()}).`,
          oldValue: 'Draft',
          newValue: created.status,
        });

        return created;
      });

      res.status(201).json({ purchaseOrder: po });
    } catch (err) {
      next(err);
    }
  }
);

purchasesRouter.post(
  '/grn',
  requireRoles(Role.ADMIN, Role.OPS, Role.PROCUREMENT),
  validateBody(grnSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const input = req.body as z.infer<typeof grnSchema>;

      if (!input.qualityPassed) {
        throw new AppError(
          422,
          'QC_FAILED',
          'Quality check failed — reject batch at dock or quarantine before stocking.'
        );
      }

      const grn = await prisma.$transaction(async (tx) => {
        const po = await tx.purchaseOrder.findUniqueOrThrow({
          where: { id: input.poId },
          include: { items: true, supplier: true },
        });
        if (po.status !== PurchaseOrderStatus.APPROVED) {
          throw new AppError(
            409,
            'PO_NOT_APPROVED',
            'Only Finance-approved Purchase Orders can be received.'
          );
        }

        const primaryItem = po.items[0];
        const unitCost = Number(primaryItem.unitCostPerKg);
        const totalValueKes = Math.round(input.receivedWeightKg * unitCost);
        const grnCount = await tx.goodsReceivedNote.count();
        const batchCode = `NKR-GRN-${String(12 + grnCount).padStart(2, '0')}`;
        const grnNumber = `VB-GRN-2026-${String(813 + grnCount).padStart(4, '0')}`;

        await tx.stockBatch.create({
          data: {
            batchCode,
            productId: primaryItem.productId,
            branchId: po.destinationBranchId,
            coldRoomId: input.coldRoomId,
            initialKg: input.receivedWeightKg,
            remainingKg: input.receivedWeightKg,
            reservedKg: 0,
            unitCostPerKg: unitCost,
            receivedDate: new Date(),
            expiryDate: new Date(input.expiryDate),
            sourceType: 'grn',
            qualityGrade: input.qualityGrade,
          },
        });

        await tx.supplier.update({
          where: { id: po.supplierId },
          data: {
            payableBalanceKes: Number(
              (Number(po.supplier.payableBalanceKes) + totalValueKes).toFixed(2)
            ),
          },
        });

        await tx.purchaseOrder.update({
          where: { id: po.id },
          data: { status: PurchaseOrderStatus.RECEIVED },
        });

        const createdGrn = await tx.goodsReceivedNote.create({
          data: {
            grnNumber,
            poId: po.id,
            supplierId: po.supplierId,
            coldRoomId: input.coldRoomId,
            receivedByName: actor.name,
            qualityPassed: true,
            qualityGrade: input.qualityGrade,
            tempAtIntakeC: input.tempAtIntakeC,
            totalWeightKg: input.receivedWeightKg,
            totalValueKes,
            batchCode,
            expiryDate: new Date(input.expiryDate),
          },
        });

        await tx.financialLedgerEntry.create({
          data: {
            entryType: LedgerEntryType.SUPPLIER_GRN,
            referenceCode: grnNumber,
            amountKes: totalValueKes,
            supplierId: po.supplierId,
            branchId: po.destinationBranchId,
            note: `GRN ${grnNumber} against ${po.poNumber}`,
          },
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'purchases',
          action: 'GRN_RECEIVED_STOCKED',
          summary: `${grnNumber} stocked ${input.receivedWeightKg} kg (${batchCode}) & posted payable KSh ${totalValueKes.toLocaleString()}.`,
          oldValue: `PO ${po.poNumber} APPROVED`,
          newValue: `Batch ${batchCode} stocked`,
        });

        return createdGrn;
      });

      res.status(201).json({ grn });
    } catch (err) {
      next(err);
    }
  }
);

purchasesRouter.post(
  '/suppliers',
  requireRoles(Role.ADMIN, Role.OPS, Role.PROCUREMENT),
  validateBody(createSupplierSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const input = req.body as z.infer<typeof createSupplierSchema>;

      const supplier = await prisma.$transaction(async (tx) => {
        const count = await tx.supplier.count();
        const code = `SUP-${String(101 + count).padStart(3, '0')}`;

        const created = await tx.supplier.create({
          data: {
            code,
            name: input.name.trim(),
            region: input.region.trim(),
            specialty: input.specialty.trim(),
            phone: input.phone.trim(),
            kraPin: input.kraPin?.trim().toUpperCase() || undefined,
            payableBalanceKes: 0,
            rating: 4.6,
          },
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'purchases',
          action: 'SUPPLIER_ONBOARDED',
          summary: `Onboarded supplier ${created.name} (${code}) in ${created.region}.`,
          oldValue: 'None',
          newValue: `${code} · ${created.specialty}`,
        });

        return created;
      });

      res.status(201).json({ supplier });
    } catch (err) {
      next(err);
    }
  }
);

purchasesRouter.post(
  '/suppliers/:id/pay',
  requireCapability('canEditFinance'),
  validateBody(paySupplierSchema),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;
      const input = req.body as z.infer<typeof paySupplierSchema>;

      const supplier = await prisma.$transaction(async (tx) => {
        const existing = await tx.supplier.findUniqueOrThrow({ where: { id } });
        const oldBal = Number(existing.payableBalanceKes);

        if (oldBal <= 0) {
          throw new AppError(
            409,
            'NO_PAYABLE_BALANCE',
            `${existing.name} has zero outstanding payable balance.`
          );
        }
        if (input.amountKes > oldBal) {
          throw new AppError(
            409,
            'OVERPAYMENT_NOT_ALLOWED',
            `Payment KSh ${input.amountKes.toLocaleString()} exceeds payable balance KSh ${oldBal.toLocaleString()}.`
          );
        }

        const newBal = Math.max(0, Number((oldBal - input.amountKes).toFixed(2)));
        const refCode = input.referenceCode.trim().toUpperCase();

        const updated = await tx.supplier.update({
          where: { id },
          data: { payableBalanceKes: newBal },
        });

        await tx.financialLedgerEntry.create({
          data: {
            entryType: LedgerEntryType.SUPPLIER_PAYMENT,
            referenceCode: refCode,
            amountKes: input.amountKes,
            supplierId: existing.id,
            branchId: actor.branchId,
            note: input.note?.trim() || `${input.method} supplier settlement (${refCode})`,
          },
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'purchases',
          action: 'SUPPLIER_PAYMENT_RECORDED',
          summary: `Paid ${existing.name} KSh ${input.amountKes.toLocaleString()} via ${input.method} (${refCode}).`,
          oldValue: `Payable KSh ${oldBal.toLocaleString()}`,
          newValue: `Payable KSh ${newBal.toLocaleString()}`,
        });

        return updated;
      });

      res.status(201).json({ supplier });
    } catch (err) {
      next(err);
    }
  }
);

