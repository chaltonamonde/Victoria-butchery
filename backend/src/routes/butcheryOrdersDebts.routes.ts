import {
  ButcheryCarcassDestinationType,
  ButcheryCarcassOrderStatus,
  ButcheryPaymentMethod,
  CustomerTier,
  DocumentStatus,
  PaymentMode,
  RetailButcheryStatus,
  Role,
} from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { writeAuditLog } from '../lib/audit.js';
import { assertPeriodOpen } from '../lib/financialPeriods.js';
import { createRoleNotification } from '../lib/notifications.js';
import { prisma } from '../lib/prisma.js';
import { hasCapability } from '../lib/rbac.js';
import { lockRowForUpdate, nextCarcassOrderCode, nextReceiptNumber } from '../lib/sequences.js';
import { getNairobiDateKey } from '../lib/sessions.js';
import { requireCapability } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { validateBody } from '../middleware/validate.js';

export const butcheryOrdersDebtsRouter = Router();

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function getNairobiDayBounds(dateKey: string): { start: Date; end: Date } {
  return {
    start: new Date(`${dateKey}T00:00:00.000+03:00`),
    end: new Date(`${dateKey}T23:59:59.999+03:00`),
  };
}

async function resolveBranchForActor(
  actor: { role: Role; branchId: string },
  requestedBranchId?: string
) {
  const isSalespersonLocked = actor.role === Role.BUTCHERY_SALESPERSON;
  let targetBranchId = isSalespersonLocked ? actor.branchId : requestedBranchId;
  if (!targetBranchId) {
    const mainCfg = await prisma.butcheryBranchConfig.findFirst({
      where: { isMainButchery: true },
      select: { branchId: true },
    });
    targetBranchId = mainCfg?.branchId ?? actor.branchId;
  }
  const branch = await prisma.branch.findUnique({
    where: { id: targetBranchId },
    include: { butcheryConfig: true },
  });
  if (!branch) {
    throw new AppError(404, 'BRANCH_NOT_FOUND', 'Target retail branch was not found.');
  }
  return branch;
}

const createCarcassOrderSchema = z.object({
  branchId: z.string().trim().min(1).optional(),
  destinationType: z.nativeEnum(ButcheryCarcassDestinationType),
  customerId: z.string().trim().min(1).nullable().optional(),
  carcassProductId: z.string().trim().min(1),
  carcassCount: z.number().int().min(1).max(200),
  estimatedWeightKg: z.number().positive().max(25_000),
  customPricePerKgKes: z.number().positive().max(100_000).optional(),
  paymentMethod: z
    .enum([ButcheryPaymentMethod.CREDIT, ButcheryPaymentMethod.CASH, ButcheryPaymentMethod.MPESA])
    .default(ButcheryPaymentMethod.CREDIT),
  requestedDeliveryDate: z.string().min(8),
  notes: z.string().trim().max(400).optional(),
});

const transitionCarcassOrderSchema = z.object({
  status: z.enum([
    ButcheryCarcassOrderStatus.APPROVED,
    ButcheryCarcassOrderStatus.WEIGHED_DISPATCHED,
    ButcheryCarcassOrderStatus.DELIVERED,
    ButcheryCarcassOrderStatus.CANCELLED,
  ]),
  actualWeightKg: z.number().positive().max(25_000).optional(),
  vehicleReg: z.string().trim().max(40).optional(),
  driverName: z.string().trim().max(100).optional(),
  rejectionReason: z.string().trim().max(300).optional(),
});

const collectDebtSchema = z.object({
  amountKes: z.number().positive().max(50_000_000),
  method: z.enum([PaymentMode.CASH, PaymentMode.MPESA, PaymentMode.BANK]),
  referenceCode: z.string().trim().max(80).optional(),
  note: z.string().trim().max(300).optional(),
});

butcheryOrdersDebtsRouter.get(
  '/orders-debts',
  requireCapability('canViewButcheryAnalytics'),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const canApproveOrders =
        actor.role === Role.ADMIN ||
        actor.role === Role.OPS ||
        actor.role === Role.FINANCE ||
        actor.role === Role.PRODUCTION;
      const requestedBranchId =
        typeof req.query.branchId === 'string' && req.query.branchId.trim()
          ? req.query.branchId.trim()
          : undefined;

      const branch = await resolveBranchForActor(actor, requestedBranchId);
      const dateKey = getNairobiDateKey();
      const { start: dayStart, end: dayEnd } = getNairobiDayBounds(dateKey);

      const [carcassProducts, customers, carcassOrders, debts] = await Promise.all([
        prisma.product.findMany({
          where: { active: true, isRawInput: true },
          include: { tierPrices: true },
          orderBy: { name: 'asc' },
        }),
        prisma.customer.findMany({
          where: { active: true },
          orderBy: { name: 'asc' },
          select: {
            id: true,
            code: true,
            name: true,
            tier: true,
            city: true,
            phone: true,
            branchId: true,
            creditLimitKes: true,
            currentBalanceKes: true,
            overdueDays: true,
          },
        }),
        prisma.butcheryCarcassOrder.findMany({
          where: { branchId: branch.id },
          orderBy: [{ createdAt: 'desc' }],
          take: 50,
        }),
        prisma.clientDebt.findMany({
          where: { branchId: branch.id },
          include: {
            customer: {
              select: {
                id: true,
                code: true,
                name: true,
                phone: true,
                creditLimitKes: true,
                currentBalanceKes: true,
                overdueDays: true,
              },
            },
          },
          orderBy: [{ status: 'asc' }, { dueDate: 'asc' }],
          take: 80,
        }),
      ]);

      const debtCustomerIds = Array.from(new Set(debts.map((d) => d.customerId)));
      const recentPayments = await prisma.paymentRecord.findMany({
        where: {
          paymentType: 'debt_collection',
          OR: [
            { customer: { branchId: branch.id } },
            ...(debtCustomerIds.length > 0 ? [{ customerId: { in: debtCustomerIds } }] : []),
          ],
        },
        include: {
          customer: { select: { id: true, code: true, name: true, phone: true } },
          recordedBy: { select: { name: true } },
        },
        orderBy: { recordedAt: 'desc' },
        take: 30,
      });

      const nowMs = Date.now();
      const formattedDebts = debts.map((d) => {
        const amountKes = Number(d.amountKes);
        const paidKes = Number(d.paidKes);
        const remainingKes = round2(Math.max(0, amountKes - paidKes));
        const isSettled = d.status === DocumentStatus.COMPLETED || remainingKes <= 0.01;
        const daysPastDue = isSettled
          ? 0
          : Math.max(0, Math.floor((nowMs - d.dueDate.getTime()) / (24 * 60 * 60 * 1000)));
        return {
          id: d.id,
          debtCode: d.debtCode,
          referenceCode: d.referenceCode,
          description: d.description,
          amountKes,
          paidKes,
          remainingKes,
          dueDate: d.dueDate.toISOString(),
          status: d.status,
          isSettled,
          isOverdue: !isSettled && daysPastDue > 0,
          daysPastDue,
          recordedByName: d.recordedByName,
          createdAt: d.createdAt.toISOString(),
          customer: {
            id: d.customer.id,
            code: d.customer.code,
            name: d.customer.name,
            phone: d.customer.phone,
            creditLimitKes: Number(d.customer.creditLimitKes),
            currentBalanceKes: Number(d.customer.currentBalanceKes),
            overdueDays: d.customer.overdueDays,
          },
        };
      });

      const openDebts = formattedDebts.filter((d) => !d.isSettled);
      const collectedTodayKes = round2(
        recentPayments
          .filter((p) => p.recordedAt >= dayStart && p.recordedAt <= dayEnd)
          .reduce((s, p) => s + Number(p.amountKes), 0)
      );

      res.json({
        branch: { id: branch.id, code: branch.code, name: branch.name },
        canApproveOrders,
        summary: {
          openCarcassOrdersCount: carcassOrders.filter(
            (o) =>
              o.status === ButcheryCarcassOrderStatus.REQUESTED ||
              o.status === ButcheryCarcassOrderStatus.APPROVED
          ).length,
          dispatchedCarcassOrdersCount: carcassOrders.filter(
            (o) => o.status === ButcheryCarcassOrderStatus.WEIGHED_DISPATCHED
          ).length,
          openDebtsCount: openDebts.length,
          overdueDebtsCount: openDebts.filter((d) => d.isOverdue).length,
          totalReceivableKes: round2(openDebts.reduce((s, d) => s + d.remainingKes, 0)),
          collectedTodayKes,
        },
        carcassProducts: carcassProducts.map((p) => {
          const hotelTier = p.tierPrices.find((t) => t.tier === CustomerTier.CORPORATE_HOTEL);
          const internalTier = p.tierPrices.find((t) => t.tier === CustomerTier.INTERNAL_BRANCH);
          const stdCost = Number(p.standardCostPerKg);
          return {
            id: p.id,
            sku: p.sku,
            name: p.name,
            category: p.category,
            unitWeightKg: Number(p.unitWeightKg),
            hotelPricePerKgKes: hotelTier ? Number(hotelTier.priceKes) : round2(stdCost * 1.15),
            internalTransferPerKgKes: internalTier ? Number(internalTier.priceKes) : stdCost,
          };
        }),
        hotelCustomers: customers.map((c) => {
          const limit = Number(c.creditLimitKes);
          const bal = Number(c.currentBalanceKes);
          return {
            id: c.id,
            code: c.code,
            name: c.name,
            tier: c.tier,
            city: c.city,
            phone: c.phone,
            creditLimitKes: limit,
            currentBalanceKes: bal,
            availableCreditKes: round2(Math.max(0, limit - bal)),
            overdueDays: c.overdueDays,
          };
        }),
        carcassOrders: carcassOrders.map((o) => ({
          id: o.id,
          orderCode: o.orderCode,
          destinationType: o.destinationType,
          status: o.status,
          customerId: o.customerId,
          customerName: o.customerName,
          carcassProductId: o.carcassProductId,
          carcassProductName: o.carcassProductName,
          carcassSku: o.carcassSku,
          carcassCount: o.carcassCount,
          estimatedWeightKg: Number(o.estimatedWeightKg),
          actualWeightKg: o.actualWeightKg != null ? Number(o.actualWeightKg) : null,
          pricePerKgKes: Number(o.pricePerKgKes),
          estimatedTotalKes: Number(o.estimatedTotalKes),
          actualTotalKes: o.actualTotalKes != null ? Number(o.actualTotalKes) : null,
          paymentMethod: o.paymentMethod,
          requestedDeliveryDate: o.requestedDeliveryDate.toISOString(),
          vehicleReg: o.vehicleReg,
          driverName: o.driverName,
          notes: o.notes,
          rejectionReason: o.rejectionReason,
          requestedByName: o.requestedByName,
          approvedByName: o.approvedByName,
          dispatchedByName: o.dispatchedByName,
          deliveredByName: o.deliveredByName,
          linkedDebtId: o.linkedDebtId,
          linkedStockBatchId: o.linkedStockBatchId,
          createdAt: o.createdAt.toISOString(),
        })),
        debts: formattedDebts,
        recentDebtPayments: recentPayments.map((p) => ({
          id: p.id,
          receiptNumber: p.receiptNumber,
          amountKes: Number(p.amountKes),
          method: p.method,
          referenceCode: p.referenceCode,
          note: p.note,
          recordedAt: p.recordedAt.toISOString(),
          recordedByName: p.recordedBy.name,
          customerName: p.customer.name,
          customerPhone: p.customer.phone,
        })),
      });
    } catch (err) {
      next(err);
    }
  }
);

butcheryOrdersDebtsRouter.post(
  '/carcass-orders',
  requireCapability('canOperateButcheryPos'),
  validateBody(createCarcassOrderSchema),
  async (req, res, next) => {
    try {
      const data = req.body as z.infer<typeof createCarcassOrderSchema>;
      const actor = req.user!;
      const canSetCustomPrice = hasCapability(actor.role, 'canManageButcherySetup');
      const branch = await resolveBranchForActor(actor, data.branchId);
      if (branch.butcheryConfig?.retailStatus !== RetailButcheryStatus.ACTIVE) {
        throw new AppError(
          400,
          'BRANCH_NOT_ACTIVE',
          `${branch.name} is inactive. Carcass orders can only be placed through an active butchery.`
        );
      }

      const carcass = await prisma.product.findUnique({
        where: { id: data.carcassProductId },
        include: { tierPrices: true },
      });
      if (!carcass || !carcass.active || !carcass.isRawInput) {
        throw new AppError(
          400,
          'INVALID_CARCASS_PRODUCT',
          'Select an active raw beef or goat carcass product.'
        );
      }

      let customer: {
        id: string;
        name: string;
        creditLimitKes: unknown;
        currentBalanceKes: unknown;
        overdueDays: number;
        active: boolean;
      } | null = null;

      if (data.destinationType === ButcheryCarcassDestinationType.HOTEL_CLIENT) {
        if (!data.customerId) {
          throw new AppError(
            400,
            'HOTEL_CUSTOMER_REQUIRED',
            'Select the Hotel / institutional customer for a Hotel Carcass Order.'
          );
        }
        customer = await prisma.customer.findUnique({
          where: { id: data.customerId },
          select: {
            id: true,
            name: true,
            creditLimitKes: true,
            currentBalanceKes: true,
            overdueDays: true,
            active: true,
          },
        });
        if (!customer || !customer.active) {
          throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Selected hotel customer is not active.');
        }
      }

      const hotelTier = carcass.tierPrices.find((t) => t.tier === CustomerTier.CORPORATE_HOTEL);
      const internalTier = carcass.tierPrices.find((t) => t.tier === CustomerTier.INTERNAL_BRANCH);
      const stdCost = Number(carcass.standardCostPerKg);
      const defaultRate =
        data.destinationType === ButcheryCarcassDestinationType.HOTEL_CLIENT
          ? hotelTier
            ? Number(hotelTier.priceKes)
            : round2(stdCost * 1.15)
          : internalTier
            ? Number(internalTier.priceKes)
            : stdCost;

      const pricePerKgKes =
        canSetCustomPrice && data.customPricePerKgKes ? round2(data.customPricePerKgKes) : defaultRate;
      if (!(pricePerKgKes > 0)) {
        throw new AppError(
          400,
          'PRICE_MISSING',
          `${carcass.name} has no price set yet. Finance must set a price before placing this order.`
        );
      }
      const estimatedWeightKg = round3(data.estimatedWeightKg);
      const estimatedTotalKes = round2(estimatedWeightKg * pricePerKgKes);

      if (
        data.destinationType === ButcheryCarcassDestinationType.HOTEL_CLIENT &&
        data.paymentMethod === ButcheryPaymentMethod.CREDIT &&
        customer
      ) {
        if (customer.overdueDays > 30) {
          throw new AppError(
            400,
            'OVERDUE_CREDIT_HOLD',
            `${customer.name} is ${customer.overdueDays} days overdue (>30d). Clear overdue balance before placing a Credit carcass order.`
          );
        }
        const projected = round2(Number(customer.currentBalanceKes) + estimatedTotalKes);
        const limit = Number(customer.creditLimitKes);
        if (limit <= 0 || projected > limit + 0.01) {
          throw new AppError(
            400,
            'CREDIT_LIMIT_EXCEEDED',
            `${customer.name} credit limit (${limit.toLocaleString()} KES) is below projected carcass order balance (${projected.toLocaleString()} KES).`
          );
        }
      }

      const compactDate = getNairobiDateKey().replace(/-/g, '');

      const created = await prisma.$transaction(async (tx) => {
        await assertPeriodOpen(tx, new Date(), 'create a carcass order');
        const orderCode = await nextCarcassOrderCode(tx, compactDate);

        const order = await tx.butcheryCarcassOrder.create({
          data: {
            orderCode,
            destinationType: data.destinationType,
            status: ButcheryCarcassOrderStatus.REQUESTED,
            branchId: branch.id,
            customerId: customer?.id ?? null,
            customerName:
              customer?.name ??
              (data.destinationType === ButcheryCarcassDestinationType.GILGIL_MAIN_BUTCHERY
                ? branch.name
                : null),
            carcassProductId: carcass.id,
            carcassProductName: carcass.name,
            carcassSku: carcass.sku,
            carcassCount: data.carcassCount,
            estimatedWeightKg,
            pricePerKgKes,
            estimatedTotalKes,
            paymentMethod:
              data.destinationType === ButcheryCarcassDestinationType.GILGIL_MAIN_BUTCHERY
                ? ButcheryPaymentMethod.CREDIT
                : data.paymentMethod,
            requestedDeliveryDate: (() => {
              const parsed = new Date(data.requestedDeliveryDate);
              if (Number.isNaN(parsed.getTime())) {
                throw new AppError(400, 'INVALID_DELIVERY_DATE', 'Enter a valid requested delivery date (YYYY-MM-DD).');
              }
              return parsed;
            })(),
            notes: data.notes?.trim() || null,
            requestedById: actor.sub,
            requestedByName: actor.name,
          },
        });

        await createRoleNotification(tx, {
          targetRole: Role.OPS,
          title: `New Carcass Order ${orderCode}`,
          message: `${data.carcassCount} × ${carcass.name} (~${estimatedWeightKg} kg) for ${order.customerName ?? branch.name} awaiting approval.`,
          module: 'butchery_hub',
          referenceType: 'carcass_order',
          referenceId: order.id,
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'butchery',
          action: 'BUTCHERY_CARCASS_ORDER_CREATED',
          summary: `${orderCode}: ${data.carcassCount} × ${carcass.name} (~${estimatedWeightKg} kg) for ${order.customerName ?? branch.name}.`,
          oldValue: 'None',
          newValue: `${orderCode} · ${data.destinationType} · EST KES ${estimatedTotalKes}`,
        });

        return order;
      });

      res.status(201).json({
        carcassOrder: {
          ...created,
          estimatedWeightKg: Number(created.estimatedWeightKg),
          pricePerKgKes: Number(created.pricePerKgKes),
          estimatedTotalKes: Number(created.estimatedTotalKes),
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

butcheryOrdersDebtsRouter.patch(
  '/carcass-orders/:orderId/status',
  requireCapability('canOperateButcheryPos'),
  validateBody(transitionCarcassOrderSchema),
  async (req, res, next) => {
    try {
      const data = req.body as z.infer<typeof transitionCarcassOrderSchema>;
      const actor = req.user!;
      const { orderId } = req.params;

      const now = new Date();
      const dateKey = getNairobiDateKey(now);

      const isMainOfficeOps =
        actor.role === Role.ADMIN ||
        actor.role === Role.OPS ||
        actor.role === Role.FINANCE ||
        actor.role === Role.PRODUCTION;

      if (
        (data.status === ButcheryCarcassOrderStatus.APPROVED ||
          data.status === ButcheryCarcassOrderStatus.WEIGHED_DISPATCHED) &&
        !isMainOfficeOps
      ) {
        throw new AppError(
          403,
          'MAIN_OFFICE_REQUIRED',
          'Only Main Office / Plant Operations can approve or weigh-dispatch carcass orders.'
        );
      }

      if (data.status === ButcheryCarcassOrderStatus.CANCELLED) {
        if (!data.rejectionReason || data.rejectionReason.trim().length < 3) {
          throw new AppError(
            400,
            'CANCELLATION_REASON_REQUIRED',
            'Provide a brief reason when cancelling a carcass order.'
          );
        }
      }

      if (
        data.status === ButcheryCarcassOrderStatus.WEIGHED_DISPATCHED &&
        !(data.actualWeightKg && data.actualWeightKg > 0)
      ) {
        throw new AppError(
          400,
          'ACTUAL_WEIGHT_REQUIRED',
          'Enter the actual weighed carcass kg before dispatching.'
        );
      }

      const updated = await prisma.$transaction(async (tx) => {
        await assertPeriodOpen(tx, now, 'update carcass order status');
        await lockRowForUpdate(tx, 'ButcheryCarcassOrder', orderId);

        const order = await tx.butcheryCarcassOrder.findUnique({
          where: { id: orderId },
          include: { branch: true, customer: true, carcassProduct: true },
        });
        if (!order) {
          throw new AppError(404, 'CARCASS_ORDER_NOT_FOUND', 'Carcass order not found.');
        }
        if (actor.role === Role.BUTCHERY_SALESPERSON && order.branchId !== actor.branchId) {
          throw new AppError(403, 'BRANCH_MISMATCH', 'Cannot manage another branch carcass order.');
        }
        if (
          data.status === ButcheryCarcassOrderStatus.APPROVED &&
          order.requestedById === actor.sub &&
          actor.role !== Role.ADMIN
        ) {
          throw new AppError(
            403,
            'SELF_APPROVAL_FORBIDDEN',
            'You cannot approve your own carcass order; ask another approver.'
          );
        }
        if (data.status === ButcheryCarcassOrderStatus.CANCELLED) {
          if (order.status === ButcheryCarcassOrderStatus.DELIVERED) {
            throw new AppError(400, 'ALREADY_DELIVERED', 'Delivered carcass orders cannot be cancelled.');
          }
          if (
            (order.status === ButcheryCarcassOrderStatus.APPROVED ||
              order.status === ButcheryCarcassOrderStatus.WEIGHED_DISPATCHED) &&
            !isMainOfficeOps
          ) {
            throw new AppError(
              403,
              'MAIN_OFFICE_REQUIRED',
              'Only Main Office / Management can cancel an approved or dispatched carcass order.'
            );
          }
        }
        if (
          data.status === ButcheryCarcassOrderStatus.APPROVED &&
          order.status !== ButcheryCarcassOrderStatus.REQUESTED
        ) {
          throw new AppError(400, 'INVALID_TRANSITION', 'Only REQUESTED carcass orders can be approved.');
        }
        if (
          data.status === ButcheryCarcassOrderStatus.WEIGHED_DISPATCHED &&
          order.status !== ButcheryCarcassOrderStatus.APPROVED
        ) {
          throw new AppError(
            400,
            'INVALID_TRANSITION',
            'Approve the carcass order before recording catch-weight and dispatching.'
          );
        }
        if (
          data.status === ButcheryCarcassOrderStatus.DELIVERED &&
          order.status !== ButcheryCarcassOrderStatus.WEIGHED_DISPATCHED
        ) {
          throw new AppError(
            400,
            'INVALID_TRANSITION',
            'Carcass order must be weighed and dispatched before confirming delivery.'
          );
        }

        const updateData: Record<string, unknown> = { status: data.status };
        let linkedDebtId: string | null = order.linkedDebtId;
        let linkedStockBatchId: string | null = order.linkedStockBatchId;

        if (data.status === ButcheryCarcassOrderStatus.APPROVED) {
          updateData.approvedByName = actor.name;
          updateData.approvedAt = now;
        } else if (data.status === ButcheryCarcassOrderStatus.WEIGHED_DISPATCHED) {
          const actualWeightKg = round3(data.actualWeightKg!);
          const actualTotalKes = round2(actualWeightKg * Number(order.pricePerKgKes));
          updateData.actualWeightKg = actualWeightKg;
          updateData.actualTotalKes = actualTotalKes;
          updateData.vehicleReg = data.vehicleReg?.trim() || null;
          updateData.driverName = data.driverName?.trim() || null;
          updateData.dispatchedByName = actor.name;
          updateData.dispatchedAt = now;
        } else if (data.status === ButcheryCarcassOrderStatus.CANCELLED) {
          updateData.rejectionReason = data.rejectionReason!.trim();
        } else if (data.status === ButcheryCarcassOrderStatus.DELIVERED) {
          updateData.deliveredByName = actor.name;
          updateData.deliveredAt = now;

          const finalWeightKg = round3(Number(order.actualWeightKg ?? order.estimatedWeightKg));
          const finalTotalKes = round2(Number(order.actualTotalKes ?? order.estimatedTotalKes));

          if (order.destinationType === ButcheryCarcassDestinationType.GILGIL_MAIN_BUTCHERY) {
            const chiller = await tx.coldRoom.findFirst({ where: { branchId: order.branchId } });
            if (chiller) {
              const batch = await tx.stockBatch.create({
                data: {
                  batchCode: `CARC-${order.orderCode.slice(-8)}-${String(Date.now()).slice(-3)}`,
                  productId: order.carcassProductId,
                  branchId: order.branchId,
                  coldRoomId: chiller.id,
                  initialKg: finalWeightKg,
                  remainingKg: finalWeightKg,
                  reservedKg: 0,
                  unitCostPerKg: Number(order.pricePerKgKes),
                  receivedDate: now,
                  expiryDate: new Date(now.getTime() + 6 * 24 * 60 * 60 * 1000),
                  sourceType: 'carcass_order_delivery',
                  locationStage: 'BUTCHERY',
                  qualityGrade: 'Central Plant Carcass',
                },
              });
              linkedStockBatchId = batch.id;
              updateData.linkedStockBatchId = batch.id;
            }
          } else if (order.destinationType === ButcheryCarcassDestinationType.HOTEL_CLIENT) {
            // Post ClientDebt & Customer balance when Credit hotel carcass order delivers
            if (order.paymentMethod === ButcheryPaymentMethod.CREDIT && order.customerId) {
              await lockRowForUpdate(tx, 'Customer', order.customerId);
              const freshCust = await tx.customer.findUnique({ where: { id: order.customerId } });
              if (freshCust) {
                const projectedBal = round2(Number(freshCust.currentBalanceKes) + finalTotalKes);
                const limitBal = Number(freshCust.creditLimitKes);
                if (limitBal <= 0 || projectedBal > limitBal + 0.01) {
                  throw new AppError(
                    409,
                    'CREDIT_LIMIT_EXCEEDED',
                    `${freshCust.name} weighed carcass total (${finalTotalKes.toLocaleString()} KES) exceeds available credit limit (${limitBal.toLocaleString()} KES). Collect payment or raise limit first.`
                  );
                }
              }
              await tx.customer.update({
                where: { id: order.customerId },
                data: { currentBalanceKes: { increment: finalTotalKes } },
              });
              const debt = await tx.clientDebt.create({
                data: {
                  debtCode: `DEBT-${order.orderCode}`,
                  referenceCode: order.orderCode,
                  description: `Hotel Carcass Order (${order.carcassCount} × ${order.carcassProductName}, ${finalWeightKg} kg)`,
                  amountKes: finalTotalKes,
                  paidKes: 0,
                  dueDate: new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000),
                  status: DocumentStatus.PENDING,
                  recordedById: actor.sub,
                  recordedByName: actor.name,
                  customerId: order.customerId,
                  branchId: order.branchId,
                },
              });
              linkedDebtId = debt.id;
              updateData.linkedDebtId = debt.id;
            }

            // Sync hotel carcass revenue into Main Office ButcheryDailySale
            const estimatedCogsKes = round2(
              finalWeightKg * Number(order.carcassProduct.standardCostPerKg)
            );
            const cashAdd = order.paymentMethod === ButcheryPaymentMethod.CASH ? finalTotalKes : 0;
            const mpesaAdd = order.paymentMethod === ButcheryPaymentMethod.MPESA ? finalTotalKes : 0;
            const creditAdd = order.paymentMethod === ButcheryPaymentMethod.CREDIT ? finalTotalKes : 0;
            const dailySaleCode = `POS-${order.branch.code}-${dateKey}`;
            const existingDaily = await tx.butcheryDailySale.findUnique({
              where: { saleCode: dailySaleCode },
            });
            if (existingDaily) {
              await tx.butcheryDailySale.update({
                where: { id: existingDaily.id },
                data: {
                  cashKes: { increment: cashAdd },
                  mpesaKes: { increment: mpesaAdd },
                  creditKes: { increment: creditAdd },
                  totalSalesKes: { increment: finalTotalKes },
                  estimatedCogsKes: { increment: estimatedCogsKes },
                  totalKgSold: { increment: finalWeightKg },
                  receiptsCount: { increment: 1 },
                },
              });
            } else {
              await tx.butcheryDailySale.create({
                data: {
                  saleCode: dailySaleCode,
                  saleDate: getNairobiDayBounds(dateKey).start,
                  status: DocumentStatus.COMPLETED,
                  cashKes: cashAdd,
                  mpesaKes: mpesaAdd,
                  bankKes: 0,
                  creditKes: creditAdd,
                  totalSalesKes: finalTotalKes,
                  estimatedCogsKes,
                  totalKgSold: finalWeightKg,
                  receiptsCount: 1,
                  notes: `Auto-synced from ${order.branch.name} POS & Carcass deliveries.`,
                  recordedById: actor.sub,
                  recordedByName: actor.name,
                  recordedByRole: actor.role,
                  branchId: order.branchId,
                },
              });
            }
          }
        }

        const saved = await tx.butcheryCarcassOrder.update({
          where: { id: order.id },
          data: updateData,
        });

        await createRoleNotification(tx, {
          targetRole:
            data.status === ButcheryCarcassOrderStatus.DELIVERED
              ? Role.FINANCE
              : Role.BUTCHERY_SALESPERSON,
          title: `Carcass Order ${order.orderCode} → ${data.status}`,
          message: `${order.carcassCount} × ${order.carcassProductName} (${order.customerName ?? order.branch.name}) updated to ${data.status} by ${actor.name}.`,
          module: 'butchery_hub',
          referenceType: 'carcass_order',
          referenceId: order.id,
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'butchery',
          action: `BUTCHERY_CARCASS_ORDER_${data.status}`,
          summary: `${order.orderCode} transitioned ${order.status} → ${data.status}.`,
          oldValue: order.status,
          newValue: `${data.status}${saved.actualWeightKg ? ` · ${Number(saved.actualWeightKg)} kg` : ''}`,
        });

        return { saved, linkedDebtId, linkedStockBatchId };
      });

      res.json({
        carcassOrder: {
          ...updated.saved,
          estimatedWeightKg: Number(updated.saved.estimatedWeightKg),
          actualWeightKg:
            updated.saved.actualWeightKg != null ? Number(updated.saved.actualWeightKg) : null,
          pricePerKgKes: Number(updated.saved.pricePerKgKes),
          estimatedTotalKes: Number(updated.saved.estimatedTotalKes),
          actualTotalKes:
            updated.saved.actualTotalKes != null ? Number(updated.saved.actualTotalKes) : null,
        },
        linkedDebtId: updated.linkedDebtId,
        linkedStockBatchId: updated.linkedStockBatchId,
      });
    } catch (err) {
      next(err);
    }
  }
);

butcheryOrdersDebtsRouter.post(
  '/debts/:debtId/collect',
  requireCapability('canOperateButcheryPos'),
  validateBody(collectDebtSchema),
  async (req, res, next) => {
    try {
      const data = req.body as z.infer<typeof collectDebtSchema>;
      const actor = req.user!;
      const { debtId } = req.params;

      if (
        (data.method === PaymentMode.MPESA || data.method === PaymentMode.BANK) &&
        (!data.referenceCode || data.referenceCode.trim().length < 4)
      ) {
        throw new AppError(
          400,
          'PAYMENT_REFERENCE_REQUIRED',
          `Enter the ${data.method} confirmation reference code.`
        );
      }

      const amountKes = round2(data.amountKes);
      const compactDate = getNairobiDateKey().replace(/-/g, '');
      const stamp = `${compactDate}-${String(Date.now()).slice(-5)}`;

      const result = await prisma.$transaction(async (tx) => {
        await assertPeriodOpen(tx, new Date(), 'collect a customer debt repayment');
        await lockRowForUpdate(tx, 'ClientDebt', debtId);

        const debt = await tx.clientDebt.findUnique({
          where: { id: debtId },
          include: { customer: true, branch: true },
        });
        if (!debt) {
          throw new AppError(404, 'DEBT_NOT_FOUND', 'Credit debt record was not found.');
        }
        if (actor.role === Role.BUTCHERY_SALESPERSON && debt.branchId !== actor.branchId) {
          throw new AppError(403, 'BRANCH_MISMATCH', 'Cannot collect debt belonging to another branch.');
        }

        await lockRowForUpdate(tx, 'Customer', debt.customerId);
        const alreadyPaid = Number(debt.paidKes);
        const totalDue = Number(debt.amountKes);
        const remainingDue = round2(Math.max(0, totalDue - alreadyPaid));

        if (remainingDue <= 0.01 || debt.status === DocumentStatus.COMPLETED) {
          throw new AppError(400, 'DEBT_ALREADY_SETTLED', `${debt.debtCode} is already fully paid.`);
        }
        if (amountKes > remainingDue + 0.01) {
          throw new AppError(
            400,
            'OVERPAYMENT_NOT_ALLOWED',
            `Payment KES ${amountKes.toLocaleString()} exceeds remaining debt balance of KES ${remainingDue.toLocaleString()}.`
          );
        }

        const receiptNumber = await nextReceiptNumber(tx);
        const referenceCode =
          data.method === PaymentMode.CASH
            ? data.referenceCode?.trim() || `CASH-${stamp}`
            : data.referenceCode!.trim().toUpperCase();

        const nextPaid = round2(alreadyPaid + amountKes);
        const nextRemaining = round2(Math.max(0, totalDue - nextPaid));
        const nextStatus = nextRemaining <= 0.01 ? DocumentStatus.COMPLETED : DocumentStatus.PENDING;

        const updatedDebt = await tx.clientDebt.update({
          where: { id: debt.id },
          data: {
            paidKes: nextPaid,
            status: nextStatus,
          },
        });

        const nextCustomerBal = round2(
          Math.max(0, Number(debt.customer.currentBalanceKes) - amountKes)
        );
        const updatedCustomer = await tx.customer.update({
          where: { id: debt.customerId },
          data: {
            currentBalanceKes: nextCustomerBal,
            ...(nextCustomerBal <= 0.01 ? { overdueDays: 0 } : {}),
          },
        });

        const payment = await tx.paymentRecord.create({
          data: {
            receiptNumber,
            amountKes,
            method: data.method,
            referenceCode,
            paymentType: 'debt_collection',
            note: data.note?.trim() || `Debt repayment for ${debt.debtCode} (${debt.referenceCode})`,
            itemsSummary: `${debt.debtCode} (${debt.branch.name})`,
            customerId: debt.customerId,
            recordedById: actor.sub,
          },
        });

        await createRoleNotification(tx, {
          targetRole: Role.FINANCE,
          title: `Debt Repayment Collected (${debt.branch.name})`,
          message: `${debt.customer.name} paid KES ${amountKes.toLocaleString()} (${data.method} · ${referenceCode}) toward ${debt.debtCode}. Collected by ${actor.name}.`,
          module: 'reports',
          referenceType: 'client_debt',
          referenceId: debt.id,
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'butchery',
          action: 'BUTCHERY_DEBT_PAYMENT_COLLECTED',
          summary: `${receiptNumber}: collected KES ${amountKes.toLocaleString()} (${data.method}) from ${debt.customer.name} for ${debt.debtCode}.`,
          oldValue: `Remaining KES ${remainingDue}`,
          newValue: `Remaining KES ${nextRemaining} (${nextStatus})`,
        });

        return { updatedDebt, updatedCustomer, payment, nextRemaining };
      });

      res.status(201).json({
        receiptNumber: result.payment.receiptNumber,
        amountKes: Number(result.payment.amountKes),
        method: result.payment.method,
        referenceCode: result.payment.referenceCode,
        debtStatus: result.updatedDebt.status,
        remainingDebtKes: result.nextRemaining,
        customerBalanceKes: Number(result.updatedCustomer.currentBalanceKes),
      });
    } catch (err) {
      next(err);
    }
  }
);

