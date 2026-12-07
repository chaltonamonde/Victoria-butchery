import {
  ApprovalStatus,
  ApprovalType,
  LedgerEntryType,
  OrderStatus,
  PaymentMode,
  Prisma,
  Role,
  TaxCategory,
} from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { writeAuditLog } from '../lib/audit.js';
import { evaluateOrderCreditGuard } from '../lib/domainRules.js';
import { buildKraEtimsPayload, submitToEtimsAdapter } from '../lib/etims.js';
import { prisma } from '../lib/prisma.js';
import { hasCapability } from '../lib/rbac.js';
import { requireAuth, requireCapability } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { validateBody } from '../middleware/validate.js';

export const ordersRouter = Router();

ordersRouter.use(requireAuth);

const createOrderSchema = z.object({
  customerId: z.string().min(1),
  branchId: z.string().min(1),
  deliveryDate: z.string().min(1),
  paymentMode: z.nativeEnum(PaymentMode),
  notes: z.string().max(500).optional(),
  lines: z
    .array(
      z.object({
        productId: z.string().min(1),
        quantityUnits: z.number().positive(),
      })
    )
    .min(1),
});

const updateStatusSchema = z.object({
  status: z.nativeEnum(OrderStatus),
});

export async function deductFefoStockAndPostReceivable(
  tx: Prisma.TransactionClient,
  orderId: string
): Promise<void> {
  const order = await tx.order.findUniqueOrThrow({
    where: { id: orderId },
    include: { items: true },
  });

  for (const item of order.items) {
    let remainingToDeduct = Number(item.weightKg);
    const batches = await tx.stockBatch.findMany({
      where: { productId: item.productId, remainingKg: { gt: 0 } },
      orderBy: { expiryDate: 'asc' },
    });

    for (const batch of batches) {
      if (remainingToDeduct <= 0) break;
      const batchRemaining = Number(batch.remainingKg);
      const batchReserved = Number(batch.reservedKg);
      const take = Math.min(batchRemaining, remainingToDeduct);
      const releaseReserved = Math.min(batchReserved, take);

      await tx.stockBatch.update({
        where: { id: batch.id },
        data: {
          remainingKg: Number((batchRemaining - take).toFixed(3)),
          reservedKg: Number((batchReserved - releaseReserved).toFixed(3)),
        },
      });
      remainingToDeduct = Number((remainingToDeduct - take).toFixed(3));
    }

    if (remainingToDeduct > 0.001) {
      throw new AppError(
        409,
        'STOCK_SHORTAGE',
        `Insufficient physical stock while finalizing order ${order.orderNumber}.`
      );
    }
  }

  if (order.paymentMode === PaymentMode.CREDIT) {
    const cust = await tx.customer.findUniqueOrThrow({ where: { id: order.customerId } });
    const nextBalance = Number((Number(cust.currentBalanceKes) + Number(order.totalKes)).toFixed(2));
    await tx.customer.update({
      where: { id: cust.id },
      data: { currentBalanceKes: nextBalance },
    });

    await tx.financialLedgerEntry.create({
      data: {
        entryType: LedgerEntryType.INVOICE_CHARGE,
        referenceCode: order.orderNumber,
        amountKes: order.totalKes,
        customerId: order.customerId,
        branchId: order.branchId,
        note: 'Invoice finalized upon dispatch/delivery',
      },
    });
  }
}

ordersRouter.get('/', async (_req, res, next) => {
  try {
    const orders = await prisma.order.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        items: { include: { product: { select: { sku: true, name: true, unit: true, etimsItemCode: true } } } },
        customer: { select: { id: true, code: true, name: true, tier: true, city: true, route: true } },
        branch: { select: { id: true, code: true, name: true } },
        createdBy: { select: { id: true, name: true, role: true } },
      },
    });
    res.json({ orders });
  } catch (err) {
    next(err);
  }
});

ordersRouter.post('/', validateBody(createOrderSchema), async (req, res, next) => {
  try {
    const actor = req.user!;
    if (!hasCapability(actor.role, 'canEditStockAndOrders') && actor.role !== Role.CASHIER) {
      throw new AppError(403, 'FORBIDDEN', 'Finance role has read-only access to order creation.');
    }

    const input = req.body as z.infer<typeof createOrderSchema>;

    const created = await prisma.$transaction(async (tx) => {
      const customer = await tx.customer.findUniqueOrThrow({
        where: { id: input.customerId },
      });

      const resolvedItems: {
        productId: string;
        quantity: number;
        weightKg: number;
        unitPriceKes: number;
        lineTotalKes: number;
        taxCategory: TaxCategory;
        vatKes: number;
      }[] = [];

      for (const line of input.lines) {
        const product = await tx.product.findUniqueOrThrow({
          where: { id: line.productId },
          include: { tierPrices: true },
        });
        const tierPrice = product.tierPrices.find((tp) => tp.tier === customer.tier);
        if (!tierPrice) {
          throw new AppError(400, 'PRICE_MISSING', `Missing tier price for ${product.name}`);
        }

        const neededKg = Number((line.quantityUnits * Number(product.unitWeightKg)).toFixed(3));
        const batches = await tx.stockBatch.findMany({
          where: { productId: product.id, remainingKg: { gt: 0 } },
          orderBy: { expiryDate: 'asc' },
        });
        const availableKg = batches.reduce(
          (sum, b) => sum + Math.max(0, Number(b.remainingKg) - Number(b.reservedKg)),
          0
        );

        if (neededKg > availableKg) {
          throw new AppError(
            409,
            'INSUFFICIENT_STOCK',
            `Insufficient stock for ${product.name}: needed ${neededKg} kg, available ${availableKg.toFixed(1)} kg.`
          );
        }

        const unitPrice = Number(tierPrice.priceKes);
        const lineTotal = Number((line.quantityUnits * unitPrice).toFixed(2));
        const vatKes =
          product.taxCategory === TaxCategory.VAT_16 ? Math.round(lineTotal * 0.16) : 0;

        resolvedItems.push({
          productId: product.id,
          quantity: line.quantityUnits,
          weightKg: neededKg,
          unitPriceKes: unitPrice,
          lineTotalKes: lineTotal,
          taxCategory: product.taxCategory,
          vatKes,
        });

        // Reserve FEFO batches
        let toReserve = neededKg;
        for (const batch of batches) {
          if (toReserve <= 0) break;
          const free = Number(batch.remainingKg) - Number(batch.reservedKg);
          if (free <= 0) continue;
          const take = Math.min(free, toReserve);
          await tx.stockBatch.update({
            where: { id: batch.id },
            data: { reservedKg: Number((Number(batch.reservedKg) + take).toFixed(3)) },
          });
          toReserve = Number((toReserve - take).toFixed(3));
        }
      }

      const subtotalKes = Number(
        resolvedItems.reduce((s, i) => s + i.lineTotalKes, 0).toFixed(2)
      );
      const vatKes = Number(resolvedItems.reduce((s, i) => s + i.vatKes, 0).toFixed(2));
      const totalKes = Number((subtotalKes + vatKes).toFixed(2));

      const creditEval = evaluateOrderCreditGuard({
        paymentMode: input.paymentMode,
        overdueDays: customer.overdueDays,
        currentBalanceKes: Number(customer.currentBalanceKes),
        creditLimitKes: Number(customer.creditLimitKes),
        orderTotalKes: totalKes,
        hardLockOverdueDays: env.CREDIT_HARD_LOCK_OVERDUE_DAYS,
      });

      if (creditEval.status === 'HARD_BLOCK_OVERDUE') {
        throw new AppError(422, 'CREDIT_HARD_LOCK', creditEval.reason);
      }

      const existingCount = await tx.order.count();
      const orderNumber = `VB-ORD-2026-${String(421 + existingCount).padStart(4, '0')}`;
      const status =
        creditEval.status === 'SOFT_BLOCK_OVERRIDE'
          ? OrderStatus.PENDING_CREDIT_OVERRIDE
          : OrderStatus.APPROVED;

      const order = await tx.order.create({
        data: {
          orderNumber,
          customerId: customer.id,
          branchId: input.branchId,
          createdById: actor.sub,
          status,
          paymentMode: input.paymentMode,
          deliveryDate: new Date(input.deliveryDate),
          subtotalKes,
          vatKes,
          totalKes,
          creditFlagReason:
            creditEval.status === 'SOFT_BLOCK_OVERRIDE' ? creditEval.reason : undefined,
          etimsControlCode: `ETIMS-PENDING-${orderNumber.slice(-4)}`,
          notes: input.notes,
          items: { create: resolvedItems },
        },
        include: { items: true },
      });

      if (creditEval.status === 'SOFT_BLOCK_OVERRIDE') {
        await tx.approvalRequest.create({
          data: {
            type: ApprovalType.CREDIT_OVERRIDE,
            title: `Credit Override — ${customer.name} (${orderNumber})`,
            subtitle: creditEval.reason,
            metricBadge: `KSh ${totalKes.toLocaleString()}`,
            requestedByName: actor.name,
            requiredRole: Role.FINANCE,
            status: ApprovalStatus.PENDING,
            referenceId: order.id,
            proposedAmount: totalKes,
          },
        });
      }

      await writeAuditLog(tx, {
        actorId: actor.sub,
        actorRole: actor.role,
        actorName: actor.name,
        module: 'orders',
        action:
          creditEval.status === 'SOFT_BLOCK_OVERRIDE'
            ? 'ORDER_CREDIT_FLAGGED'
            : 'ORDER_CREATED',
        summary: `Created ${orderNumber} for ${customer.name} (KSh ${totalKes.toLocaleString()}).`,
        oldValue: `Balance KSh ${Number(customer.currentBalanceKes).toLocaleString()}`,
        newValue: status,
      });

      return order;
    });

    res.status(201).json({ order: created });
  } catch (err) {
    next(err);
  }
});

ordersRouter.patch(
  '/:id/status',
  requireCapability('canEditStockAndOrders'),
  validateBody(updateStatusSchema),
  async (req, res, next) => {
    try {
      const { id } = req.params;
      const { status: nextStatus } = req.body as z.infer<typeof updateStatusSchema>;
      const actor = req.user!;

      const updated = await prisma.$transaction(async (tx) => {
        const order = await tx.order.findUniqueOrThrow({ where: { id } });
        if (order.status === OrderStatus.PENDING_CREDIT_OVERRIDE && nextStatus !== OrderStatus.CANCELLED) {
          throw new AppError(
            409,
            'CREDIT_OVERRIDE_REQUIRED',
            'Finance Manager must approve credit override before packing or dispatching.'
          );
        }

        const wasUndeducted =
          order.status === OrderStatus.APPROVED || order.status === OrderStatus.PACKING;
        const becomesDeducted =
          nextStatus === OrderStatus.DISPATCHED || nextStatus === OrderStatus.DELIVERED;

        if (wasUndeducted && becomesDeducted) {
          await deductFefoStockAndPostReceivable(tx, order.id);
        }

        const saved = await tx.order.update({
          where: { id },
          data: { status: nextStatus },
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'orders',
          action: `ORDER_${nextStatus}`,
          summary: `Updated ${order.orderNumber} from ${order.status} to ${nextStatus}.`,
          oldValue: order.status,
          newValue: nextStatus,
        });

        return saved;
      });

      res.json({ order: updated });
    } catch (err) {
      next(err);
    }
  }
);

ordersRouter.get('/:id/etims-preview', async (req, res, next) => {
  try {
    const order = await prisma.order.findUniqueOrThrow({
      where: { id: req.params.id },
      include: {
        customer: { select: { name: true, kraPin: true } },
        items: { include: { product: true } },
      },
    });

    const payload = buildKraEtimsPayload({
      orderNumber: order.orderNumber,
      createdAt: order.createdAt,
      paymentMode: order.paymentMode,
      customer: order.customer,
      items: order.items.map((item) => ({
        sku: item.product.sku,
        name: item.product.name,
        etimsItemCode: item.product.etimsItemCode,
        unit: item.product.unit,
        quantity: Number(item.quantity),
        unitPriceKes: Number(item.unitPriceKes),
        lineTotalKes: Number(item.lineTotalKes),
        taxCategory: item.taxCategory,
        vatKes: Number(item.vatKes),
      })),
    });

    const adapterResult = await submitToEtimsAdapter(payload);
    res.json(adapterResult);
  } catch (err) {
    next(err);
  }
});

