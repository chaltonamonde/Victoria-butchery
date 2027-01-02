import {
  ApprovalStatus,
  ApprovalType,
  DocumentStatus,
  LedgerEntryType,
  NotificationCategory,
  NotificationSeverity,
  OrderStatus,
  PaymentMode,
  Prisma,
  Product,
  Customer,
  RetailButcheryStatus,
  Role,
  StoreMovementType,
  TaxCategory,
} from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { GL_CODES, postDoubleEntry } from '../lib/accounting.js';
import { writeAuditLog } from '../lib/audit.js';
import { createRoleNotification, createRoleNotifications } from '../lib/notifications.js';
import {
  computeCatchWeightLineTotals,
  evaluateOrderCreditGuard,
  requiresCatchWeightCreditOverride,
  strictIsoDateSchema,
} from '../lib/domainRules.js';
import { buildKraEtimsPayload, submitToEtimsAdapter } from '../lib/etims.js';
import { assertPeriodOpen } from '../lib/financialPeriods.js';
import { prisma } from '../lib/prisma.js';
import { hasCapability } from '../lib/rbac.js';
import { lockBatchesForUpdate, lockRowForUpdate, nextOrderNumber } from '../lib/sequences.js';
import { requireAuth, requireRoles } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { validateBody } from '../middleware/validate.js';

export const ordersRouter = Router();

ordersRouter.use(requireAuth);

const createOrderSchema = z.object({
  customerId: z.string().min(1),
  branchId: z.string().min(1),
  deliveryDate: strictIsoDateSchema,
  paymentMode: z.nativeEnum(PaymentMode),
  notes: z.string().max(500).optional(),
  lines: z
    .array(
      z.object({
        productId: z.string().min(1),
        quantityUnits: z.number().positive(),
        unitPriceKes: z.number().positive().optional(),
      })
    )
    .min(1),
});

const addOrderItemsSchema = z.object({
  notes: z.string().max(400).optional(),
  lines: z
    .array(
      z.object({
        productId: z.string().min(1),
        quantityUnits: z.number().positive(),
        unitPriceKes: z.number().positive().optional(),
      })
    )
    .min(1),
});

async function resolveClientProductPrice(
  tx: Prisma.TransactionClient,
  customerId: string,
  customerTier: Customer['tier'],
  product: {
    id: string;
    name: string;
    tierPrices: Array<{ tier: Customer['tier']; priceKes: Prisma.Decimal | number }>;
  }
): Promise<{
  unitPriceKes: number;
  priceSource: 'CUSTOMER_SPECIAL_PRICE' | 'LAST_ORDER_PRICE' | 'TIER_PRICE';
}> {
  if (typeof tx.customerProductPrice?.findUnique === 'function') {
    const special = await tx.customerProductPrice.findUnique({
      where: {
        customerId_productId: {
          customerId,
          productId: product.id,
        },
      },
    });
    if (special && special.active && Number(special.unitPriceKes) > 0) {
      return {
        unitPriceKes: Number(special.unitPriceKes),
        priceSource: 'CUSTOMER_SPECIAL_PRICE',
      };
    }
  }

  if (typeof tx.orderItem?.findFirst === 'function') {
    const lastCharged = await tx.orderItem.findFirst({
      where: {
        productId: product.id,
        unitPriceKes: { gt: 0 },
        order: {
          customerId,
          status: { not: OrderStatus.CANCELLED },
        },
      },
      orderBy: { addedAt: 'desc' },
      select: { unitPriceKes: true },
    });
    if (lastCharged && Number(lastCharged.unitPriceKes) > 0) {
      return {
        unitPriceKes: Number(lastCharged.unitPriceKes),
        priceSource: 'LAST_ORDER_PRICE',
      };
    }
  }

  const tierPrice = product.tierPrices.find((tp) => tp.tier === customerTier);
  if (!tierPrice || !(Number(tierPrice.priceKes) > 0)) {
    throw new AppError(
      400,
      'PRICE_MISSING',
      `${product.name} has no selling price set yet. Enter a price per kg or have Finance set a price before selling.`
    );
  }
  return {
    unitPriceKes: Number(tierPrice.priceKes),
    priceSource: 'TIER_PRICE',
  };
}

async function resolveOrderLineUnitPrice(
  tx: Prisma.TransactionClient,
  params: {
    actorRole: Role;
    customerId: string;
    customerTier: Customer['tier'];
    product: {
      id: string;
      name: string;
      tierPrices: Array<{ tier: Customer['tier']; priceKes: Prisma.Decimal | number }>;
    };
    requestedUnitPriceKes?: number;
  }
): Promise<number> {
  const { actorRole, customerId, customerTier, product, requestedUnitPriceKes } = params;
  const canOverrideOrderPrice =
    actorRole === Role.ADMIN || actorRole === Role.OPS || actorRole === Role.FINANCE;
  if (requestedUnitPriceKes !== undefined) {
    if (!canOverrideOrderPrice) {
      const fallback = await resolveClientProductPrice(tx, customerId, customerTier, product).catch(
        () => null
      );
      if (!fallback || Math.abs(requestedUnitPriceKes - fallback.unitPriceKes) > 0.009) {
        throw new AppError(
          403,
          'FORBIDDEN',
          'Only Admin, Manager, or Finance Manager can set or change selling prices on customer orders.'
        );
      }
      return fallback.unitPriceKes;
    }
    return Number(requestedUnitPriceKes.toFixed(2));
  }
  const resolved = await resolveClientProductPrice(tx, customerId, customerTier, product);
  return resolved.unitPriceKes;
}

const updateStatusSchema = z.object({
  status: z.nativeEnum(OrderStatus),
});

const catchWeightSchema = z.object({
  lines: z
    .array(
      z.object({
        orderItemId: z.string().min(1),
        actualWeightKg: z.number().positive(),
      })
    )
    .min(1),
  notes: z.string().max(400).optional(),
});

export async function deductFefoStockAndPostReceivable(
  tx: Prisma.TransactionClient,
  orderId: string
): Promise<void> {
  const order = await tx.order.findUniqueOrThrow({
    where: { id: orderId },
    include: { items: true },
  });

  await assertPeriodOpen(tx, order.deliveryDate ?? new Date(), `finalize order ${order.orderNumber}`);

  // Prevent double-deduction when STORE_TO_ORDER or PRODUCTION_TO_ORDER already physically deducted stock
  const priorMovements =
    typeof tx.storeMovement?.findMany === 'function'
      ? await tx.storeMovement.findMany({
          where: {
            targetOrderId: order.id,
            movementType: {
              in: [StoreMovementType.STORE_TO_ORDER, StoreMovementType.PRODUCTION_TO_ORDER],
            },
            status: { not: DocumentStatus.REJECTED },
          },
          select: { productId: true, quantityKg: true },
        })
      : [];
  const alreadyDispatchedByProduct = new Map<string, number>();
  for (const m of priorMovements) {
    alreadyDispatchedByProduct.set(
      m.productId,
      (alreadyDispatchedByProduct.get(m.productId) ?? 0) + Number(m.quantityKg)
    );
  }

  let addedCogsKes = 0;

  for (const item of order.items) {
    const alreadyDispatched = alreadyDispatchedByProduct.get(item.productId) ?? 0;
    let remainingToDeduct = Math.max(0, Number((Number(item.weightKg) - alreadyDispatched).toFixed(3)));
    if (remainingToDeduct <= 0.001) continue;

    await lockBatchesForUpdate(tx, { productId: item.productId });
    const batches = await tx.stockBatch.findMany({
      where: { productId: item.productId, locationStage: 'STORE', remainingKg: { gt: 0 } },
      orderBy: { expiryDate: 'asc' },
    });

    for (const batch of batches) {
      if (remainingToDeduct <= 0) break;
      const batchRemaining = Number(batch.remainingKg);
      const batchReserved = Number(batch.reservedKg);
      const take = Math.min(batchRemaining, remainingToDeduct);
      const releaseReserved = Math.min(batchReserved, take);
      addedCogsKes += take * Number(batch.unitCostPerKg ?? 0);

      await tx.stockBatch.update({
        where: { id: batch.id },
        data: {
          remainingKg: Math.max(0, Number((batchRemaining - take).toFixed(3))),
          reservedKg: Math.max(0, Number((batchReserved - releaseReserved).toFixed(3))),
        },
      });
      remainingToDeduct = Number((remainingToDeduct - take).toFixed(3));
    }

    if (remainingToDeduct > 0.001) {
      throw new AppError(
        409,
        'STOCK_SHORTAGE',
        `Insufficient Store stock while finalizing order ${order.orderNumber}.`
      );
    }
  }

  const finalCogsKes = Number((Number(order.actualCogsKes ?? 0) + addedCogsKes).toFixed(2));
  await tx.order.update({
    where: { id: order.id },
    data: { actualCogsKes: finalCogsKes },
  });

  if (addedCogsKes > 0.01) {
    await postDoubleEntry(tx, {
      sourceType: 'ORDER_COGS',
      sourceId: `${order.id}:COGS`,
      referenceCode: order.orderNumber,
      description: `COGS on dispatched goods for ${order.orderNumber}`,
      customerId: order.customerId,
      orderId: order.id,
      branchId: order.branchId,
      lines: [
        { accountCode: GL_CODES.COGS, debitKes: Number(addedCogsKes.toFixed(2)) },
        { accountCode: GL_CODES.INVENTORY, creditKes: Number(addedCogsKes.toFixed(2)) },
      ],
    });
  }

  if (order.paymentMode === PaymentMode.CREDIT) {
    const existingInvoices =
      typeof tx.invoice?.findMany === 'function'
        ? await tx.invoice.findMany({
            where: { orderId: order.id, status: { not: 'CANCELLED' } },
            select: { totalKes: true },
          })
        : [];
    const alreadyBilledKes = existingInvoices.reduce(
      (sum, inv) => sum + Number(inv.totalKes),
      0
    );
    const unbilledAmountKes = Math.max(
      0,
      Number((Number(order.totalKes) - alreadyBilledKes).toFixed(2))
    );
    if (unbilledAmountKes > 0.009) {
      const cust = await tx.customer.findUniqueOrThrow({ where: { id: order.customerId } });
      const nextBalance = Number((Number(cust.currentBalanceKes) + unbilledAmountKes).toFixed(2));
      await tx.customer.update({
        where: { id: cust.id },
        data: { currentBalanceKes: nextBalance },
      });

      await tx.financialLedgerEntry.create({
        data: {
          entryType: LedgerEntryType.INVOICE_CHARGE,
          referenceCode: order.orderNumber,
          amountKes: unbilledAmountKes,
          customerId: order.customerId,
          branchId: order.branchId,
          note: 'Invoice finalized upon dispatch/delivery',
        },
      });

      const vatRatio = Number(order.totalKes) > 0 ? Number(order.vatKes) / Number(order.totalKes) : 0;
      const vatPart = Number((unbilledAmountKes * vatRatio).toFixed(2));
      const salesPart = Number((unbilledAmountKes - vatPart).toFixed(2));
      await postDoubleEntry(tx, {
        sourceType: 'ORDER_DISPATCH_SALE',
        sourceId: order.id,
        referenceCode: order.orderNumber,
        description: `Wholesale credit sale ${order.orderNumber} (${cust.name})`,
        customerId: order.customerId,
        orderId: order.id,
        branchId: order.branchId,
        lines: [
          { accountCode: GL_CODES.ACCOUNTS_RECEIVABLE, debitKes: unbilledAmountKes },
          { accountCode: GL_CODES.WHOLESALE_SALES, creditKes: salesPart },
          ...(vatPart > 0.009
            ? [{ accountCode: GL_CODES.VAT_PAYABLE, creditKes: vatPart }]
            : []),
        ],
      });
    }
  }
}

ordersRouter.get(
  '/',
  requireRoles(Role.ADMIN, Role.OPS, Role.FINANCE, Role.CASHIER, Role.CLIENT),
  async (req, res, next) => {
  try {
    const actor = req.user!;
    if (actor.role === Role.CLIENT && !actor.customerId) {
      throw new AppError(403, 'CLIENT_NOT_LINKED', 'Your portal login is not linked to a customer.');
    }
    const canSeeProfit = hasCapability(actor.role, 'canViewCompanyProfit');
    const orders = await prisma.order.findMany({
      ...(actor.role === Role.CLIENT ? { where: { customerId: actor.customerId! } } : {}),
      orderBy: { createdAt: 'desc' },
      include: {
        items: {
          include: {
            product: { select: { sku: true, name: true, unit: true, etimsItemCode: true } },
            ...(typeof prisma.invoiceLine?.findMany === 'function'
              ? { invoiceLine: { select: { id: true, invoiceId: true } } }
              : {}),
          },
        },
        customer: { select: { id: true, code: true, name: true, tier: true, city: true, route: true, paymentTermsDays: true } },
        branch: { select: { id: true, code: true, name: true } },
        createdBy: { select: { id: true, name: true, role: true } },
        ...(typeof prisma.invoice?.findMany === 'function'
          ? {
              invoices: {
                select: {
                  id: true,
                  invoiceNumber: true,
                  isSupplementary: true,
                  status: true,
                  issueDate: true,
                  dueDate: true,
                  totalKes: true,
                  paidKes: true,
                  creditedKes: true,
                },
                orderBy: { createdAt: 'asc' },
              },
            }
          : {}),
      },
    });
    res.json({
      orders: orders.map((o) => ({
        ...o,
        actualCogsKes: canSeeProfit ? o.actualCogsKes : undefined,
      })),
    });
  } catch (err) {
    next(err);
  }
});

ordersRouter.post(
  '/',
  requireRoles(Role.ADMIN, Role.OPS, Role.CASHIER, Role.FINANCE, Role.CLIENT),
  validateBody(createOrderSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;

    const input = req.body as z.infer<typeof createOrderSchema>;
    if (actor.role === Role.CLIENT) {
      if (!actor.customerId) {
        throw new AppError(403, 'CLIENT_NOT_LINKED', 'Your portal login is not linked to a customer.');
      }
      if (input.customerId !== actor.customerId) {
        throw new AppError(403, 'FORBIDDEN', 'Clients may only place orders for their own account.');
      }
    }

    const effectiveCustomerId = actor.role === Role.CLIENT ? actor.customerId! : input.customerId;

    const created = await prisma.$transaction(async (tx) => {
      await lockRowForUpdate(tx, 'Customer', effectiveCustomerId);
      const customer = await tx.customer.findUniqueOrThrow({
        where: { id: effectiveCustomerId },
      });
      if ('active' in customer && customer.active === false) {
        throw new AppError(400, 'CUSTOMER_INACTIVE', `${customer.name} account is inactive.`);
      }

      if (typeof tx.branch?.findUnique === 'function') {
        const targetBranch = await tx.branch.findUnique({
          where: { id: input.branchId },
          include: { butcheryConfig: { select: { retailStatus: true } } },
        });
        if (
          targetBranch &&
          !targetBranch.isCentralPlant &&
          targetBranch.butcheryConfig &&
          targetBranch.butcheryConfig.retailStatus !== RetailButcheryStatus.ACTIVE
        ) {
          throw new AppError(
            400,
            'BRANCH_NOT_ACTIVE',
            `${targetBranch.name} is inactive. Place orders through Gilgil Main Butchery or Head Office.`
          );
        }
      }

      const resolvedItems: {
        productId: string;
        unit?: Product['unit'];
        quantity: number;
        weightKg: number;
        orderedWeightKg: number;
        unitPriceKes: number;
        lineTotalKes: number;
        taxCategory: TaxCategory;
        vatKes: number;
        isAddition?: boolean;
        addedAt?: Date;
        addedById?: string;
        addedByName?: string;
        addedByRole?: Role;
      }[] = [];
      const orderNow = new Date();

      for (const line of input.lines) {
        const product = await tx.product.findUniqueOrThrow({
          where: { id: line.productId },
          include: { tierPrices: true },
        });
        const unitPrice = await resolveOrderLineUnitPrice(tx, {
          actorRole: actor.role,
          customerId: customer.id,
          customerTier: customer.tier,
          product,
          requestedUnitPriceKes: line.unitPriceKes,
        });

        const neededKg = Number((line.quantityUnits * Number(product.unitWeightKg)).toFixed(3));
        await lockBatchesForUpdate(tx, { productId: product.id });
        const batches = await tx.stockBatch.findMany({
          where: { productId: product.id, locationStage: 'STORE', remainingKg: { gt: 0 } },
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

        const lineTotal = Number((line.quantityUnits * unitPrice).toFixed(2));
        const vatKes =
          product.taxCategory === TaxCategory.VAT_16 ? Math.round(lineTotal * 0.16) : 0;

        resolvedItems.push({
          productId: product.id,
          unit: product.unit,
          quantity: line.quantityUnits,
          weightKg: neededKg,
          orderedWeightKg: neededKg,
          unitPriceKes: unitPrice,
          lineTotalKes: lineTotal,
          taxCategory: product.taxCategory,
          vatKes,
          isAddition: false,
          addedAt: orderNow,
          addedById: actor.sub,
          addedByName: actor.name,
          addedByRole: actor.role,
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

      const orderNumber = await nextOrderNumber(tx, 'VB-ORD-2026');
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

      if (creditEval.status === 'SOFT_BLOCK_OVERRIDE') {
        await createRoleNotification(tx, {
          targetRole: Role.FINANCE,
          severity: NotificationSeverity.ACTION_REQUIRED,
          category: NotificationCategory.FINANCE,
          actorId: actor.sub,
          actorName: actor.name,
          actionLabel: 'Review Credit Override',
          title: `Credit Override Needed: ${orderNumber}`,
          message: `${customer.name} order (KSh ${totalKes.toLocaleString()}) needs Finance credit approval before packing.`,
          module: 'dashboard',
          referenceType: 'approval',
          referenceId: order.id,
        });
      } else {
        await createRoleNotifications(tx, [
          {
            targetRole: Role.STORE,
            severity: NotificationSeverity.ACTION_REQUIRED,
            category: NotificationCategory.ORDERS,
            actorId: actor.sub,
            actorName: actor.name,
            actionLabel: 'Prepare Order Stock',
            title: `New Client Order: ${orderNumber}`,
            message: `${customer.name} ordered ${resolvedItems.reduce((s, i) => s + i.weightKg, 0).toFixed(1)} kg for delivery. Ready to dispatch from Store.`,
            module: 'stock',
            referenceType: 'order',
            referenceId: order.id,
          },
          {
            targetRole: Role.OPS,
            severity: NotificationSeverity.INFO,
            category: NotificationCategory.ORDERS,
            actorId: actor.sub,
            actorName: actor.name,
            actionLabel: 'Open Order',
            title: `New Order Ready to Weigh: ${orderNumber}`,
            message: `${customer.name} order created by ${actor.name} (${resolvedItems.length} item${resolvedItems.length === 1 ? '' : 's'}).`,
            module: 'orders',
            referenceType: 'order',
            referenceId: order.id,
          },
          {
            targetRole: Role.FINANCE,
            severity: NotificationSeverity.INFO,
            category: NotificationCategory.ORDERS,
            actorId: actor.sub,
            actorName: actor.name,
            actionLabel: 'Invoice Order',
            title: `New Order Placed: ${orderNumber}`,
            message: `${customer.name} placed order ${orderNumber} (KSh ${totalKes.toLocaleString()}) via ${actor.name}. Ready for immediate invoicing.`,
            module: 'orders',
            referenceType: 'order',
            referenceId: order.id,
          },
        ]);
      }

      return order;
    });

    res.status(201).json({ order: created });
  } catch (err) {
    next(err);
  }
});

ordersRouter.post(
  '/:id/items',
  requireRoles(Role.ADMIN, Role.OPS, Role.CASHIER, Role.FINANCE, Role.CLIENT),
  validateBody(addOrderItemsSchema),
  async (req, res, next) => {
    try {
      const orderId = String(req.params.id);
      const actor = req.user!;
      const input = req.body as z.infer<typeof addOrderItemsSchema>;

      const result = await prisma.$transaction(async (tx) => {
        const order = await tx.order.findUniqueOrThrow({
          where: { id: orderId },
          include: {
            customer: true,
            items: true,
            ...(typeof tx.invoice?.findMany === 'function'
              ? {
                  invoices: {
                    where: { status: { not: 'CANCELLED' } },
                    select: { id: true, invoiceNumber: true },
                  },
                }
              : {}),
          },
        });

        if (actor.role === Role.CLIENT) {
          if (!actor.customerId || order.customerId !== actor.customerId) {
            throw new AppError(
              403,
              'FORBIDDEN',
              'Clients may only add items to their own open orders.'
            );
          }
        }

        const openStatuses: OrderStatus[] = [
          OrderStatus.PENDING_CREDIT_OVERRIDE,
          OrderStatus.APPROVED,
          OrderStatus.PACKING,
        ];
        if (!openStatuses.includes(order.status)) {
          throw new AppError(
            409,
            'ORDER_CLOSED_FOR_ADDITIONS',
            `Cannot add items to order ${order.orderNumber} in status ${order.status}. Create a new order instead.`
          );
        }

        await lockRowForUpdate(tx, 'Customer', order.customerId);
        const customer = await tx.customer.findUniqueOrThrow({ where: { id: order.customerId } });

        const addedNow = new Date();
        const addedItems: Array<{
          id: string;
          productId: string;
          unit: Product['unit'];
          quantity: number;
          weightKg: number;
          unitPriceKes: number;
          lineTotalKes: number;
          vatKes: number;
        }> = [];
        let addedSubtotal = 0;
        let addedVat = 0;

        for (const line of input.lines) {
          const product = await tx.product.findUniqueOrThrow({
            where: { id: line.productId },
            include: { tierPrices: true },
          });
          const unitPrice = await resolveOrderLineUnitPrice(tx, {
            actorRole: actor.role,
            customerId: customer.id,
            customerTier: customer.tier,
            product,
            requestedUnitPriceKes: line.unitPriceKes,
          });
          const neededKg = Number((line.quantityUnits * Number(product.unitWeightKg)).toFixed(3));
          await lockBatchesForUpdate(tx, { productId: product.id });
          const batches = await tx.stockBatch.findMany({
            where: { productId: product.id, locationStage: 'STORE', remainingKg: { gt: 0 } },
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

          const lineTotal = Number((line.quantityUnits * unitPrice).toFixed(2));
          const vatKes =
            product.taxCategory === TaxCategory.VAT_16 ? Math.round(lineTotal * 0.16) : 0;
          addedSubtotal = Number((addedSubtotal + lineTotal).toFixed(2));
          addedVat = Number((addedVat + vatKes).toFixed(2));

          const createdItem = await tx.orderItem.create({
            data: {
              orderId: order.id,
              productId: product.id,
              unit: product.unit,
              quantity: line.quantityUnits,
              weightKg: neededKg,
              orderedWeightKg: neededKg,
              unitPriceKes: unitPrice,
              lineTotalKes: lineTotal,
              taxCategory: product.taxCategory,
              vatKes,
              isAddition: true,
              addedAt: addedNow,
              addedById: actor.sub,
              addedByName: actor.name,
              addedByRole: actor.role,
            },
          });

          addedItems.push({
            id: createdItem.id,
            productId: product.id,
            unit: product.unit,
            quantity: line.quantityUnits,
            weightKg: neededKg,
            unitPriceKes: unitPrice,
            lineTotalKes: lineTotal,
            vatKes,
          });
        }

        const nextSubtotalKes = Number((Number(order.subtotalKes) + addedSubtotal).toFixed(2));
        const nextVatKes = Number((Number(order.vatKes) + addedVat).toFixed(2));
        const nextTotalKes = Number((nextSubtotalKes + nextVatKes).toFixed(2));

        const addedGrandTotal = Number((addedSubtotal + addedVat).toFixed(2));
        const creditEval = evaluateOrderCreditGuard({
          paymentMode: order.paymentMode,
          overdueDays: customer.overdueDays,
          currentBalanceKes: Number(customer.currentBalanceKes),
          creditLimitKes: Number(customer.creditLimitKes),
          orderTotalKes: addedGrandTotal,
          hardLockOverdueDays: env.CREDIT_HARD_LOCK_OVERDUE_DAYS,
        });
        if (creditEval.status === 'HARD_BLOCK_OVERDUE') {
          throw new AppError(422, 'CREDIT_HARD_LOCK', creditEval.reason);
        }

        const nextStatus =
          creditEval.status === 'SOFT_BLOCK_OVERRIDE' &&
          order.status !== OrderStatus.PENDING_CREDIT_OVERRIDE
            ? OrderStatus.PENDING_CREDIT_OVERRIDE
            : order.status;

        const savedOrder = await tx.order.update({
          where: { id: order.id },
          data: {
            subtotalKes: nextSubtotalKes,
            vatKes: nextVatKes,
            totalKes: nextTotalKes,
            status: nextStatus,
            creditFlagReason:
              creditEval.status === 'SOFT_BLOCK_OVERRIDE'
                ? creditEval.reason
                : order.creditFlagReason,
            notes: input.notes
              ? `${order.notes ? `${order.notes} | ` : ''}[Added by ${actor.name}]: ${input.notes}`
              : order.notes,
          },
          include: {
            items: {
              include: {
                product: { select: { sku: true, name: true, unit: true, etimsItemCode: true } },
              },
            },
            customer: { select: { id: true, code: true, name: true, tier: true, city: true, route: true } },
            branch: { select: { id: true, code: true, name: true } },
          },
        });

        const activeInvoices =
          (order as { invoices?: Array<{ id: string; invoiceNumber: string }> }).invoices ?? [];
        const alreadyInvoiced = activeInvoices.length > 0;

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'orders',
          action: 'ORDER_ITEMS_ADDED',
          summary: `Added ${addedItems.length} item(s) (+KSh ${addedGrandTotal.toLocaleString()}) to ${order.orderNumber}${alreadyInvoiced ? ' (after initial invoice — supplementary invoice needed)' : ''}.`,
          oldValue: `KSh ${Number(order.totalKes).toLocaleString()}`,
          newValue: `KSh ${nextTotalKes.toLocaleString()}`,
        });

        await createRoleNotifications(tx, [
          {
            targetRole: Role.FINANCE,
            severity: alreadyInvoiced
              ? NotificationSeverity.ACTION_REQUIRED
              : NotificationSeverity.INFO,
            category: NotificationCategory.ORDERS,
            actorId: actor.sub,
            actorName: actor.name,
            actionLabel: alreadyInvoiced ? 'Issue Supplementary Invoice' : 'View Order',
            title: alreadyInvoiced
              ? `Supplementary Invoice Needed: ${order.orderNumber}`
              : `Order Updated: ${order.orderNumber}`,
            message: `${actor.name} added ${addedItems.length} line(s) (+KSh ${addedGrandTotal.toLocaleString()}) to ${customer.name} order ${order.orderNumber}.${alreadyInvoiced ? ' Prior invoice stays unchanged.' : ''}`,
            module: 'orders',
            referenceType: 'order',
            referenceId: order.id,
          },
          {
            targetRole: Role.STORE,
            severity: NotificationSeverity.ACTION_REQUIRED,
            category: NotificationCategory.ORDERS,
            actorId: actor.sub,
            actorName: actor.name,
            actionLabel: 'Prepare Added Stock',
            title: `Added Items on Order: ${order.orderNumber}`,
            message: `${addedItems.length} additional item(s) reserved for ${customer.name} (${order.orderNumber}).`,
            module: 'stock',
            referenceType: 'order',
            referenceId: order.id,
          },
        ]);

        return {
          order: savedOrder,
          addedItems,
          alreadyInvoiced,
          needsSupplementaryInvoice: alreadyInvoiced,
        };
      });

      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  }
);

ordersRouter.patch(
  '/:id/status',
  requireRoles(Role.ADMIN, Role.OPS),
  validateBody(updateStatusSchema),
  async (req, res, next) => {
    try {
      const { id } = req.params;
      const { status: nextStatus } = req.body as z.infer<typeof updateStatusSchema>;
      const actor = req.user!;

      const updated = await prisma.$transaction(async (tx) => {
        const order = await tx.order.findUniqueOrThrow({
          where: { id },
          include: { items: true },
        });
        if (order.status === OrderStatus.PENDING_CREDIT_OVERRIDE && nextStatus !== OrderStatus.CANCELLED) {
          throw new AppError(
            409,
            'CREDIT_OVERRIDE_REQUIRED',
            'Finance Manager must approve credit override before packing or dispatching.'
          );
        }

        const ALLOWED_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
          [OrderStatus.PENDING_CREDIT_OVERRIDE]: [OrderStatus.CANCELLED],
          [OrderStatus.APPROVED]: [OrderStatus.PACKING, OrderStatus.DISPATCHED, OrderStatus.CANCELLED],
          [OrderStatus.PACKING]: [OrderStatus.DISPATCHED, OrderStatus.CANCELLED],
          [OrderStatus.DISPATCHED]: [OrderStatus.DELIVERED],
          [OrderStatus.DELIVERED]: [],
          [OrderStatus.CANCELLED]: [],
        };

        if (order.status !== nextStatus && !ALLOWED_TRANSITIONS[order.status].includes(nextStatus)) {
          throw new AppError(
            409,
            'INVALID_ORDER_TRANSITION',
            `Cannot transition order ${order.orderNumber} from ${order.status} to ${nextStatus}.`
          );
        }

        if (nextStatus === OrderStatus.CANCELLED && order.status !== OrderStatus.CANCELLED) {
          if (typeof tx.deliveryDispatch?.findUnique === 'function') {
            const existingDispatch = await tx.deliveryDispatch.findUnique({
              where: { orderId: order.id },
            });
            if (existingDispatch) {
              throw new AppError(
                409,
                'DISPATCH_EXISTS',
                `Order ${order.orderNumber} already has dispatch ${existingDispatch.dispatchNumber}.`
              );
            }
          }

          for (const item of order.items ?? []) {
            let toRelease = Number(item.weightKg);
            if (toRelease <= 0) continue;
            await lockBatchesForUpdate(tx, { productId: item.productId, locationStage: 'STORE' });
            const batches = await tx.stockBatch.findMany({
              where: { productId: item.productId, locationStage: 'STORE', reservedKg: { gt: 0 } },
              orderBy: { expiryDate: 'desc' },
            });
            for (const batch of batches) {
              if (toRelease <= 0) break;
              const rel = Math.min(Number(batch.reservedKg), toRelease);
              await tx.stockBatch.update({
                where: { id: batch.id },
                data: { reservedKg: Number((Number(batch.reservedKg) - rel).toFixed(3)) },
              });
              toRelease = Number((toRelease - rel).toFixed(3));
            }
          }

          if (typeof tx.approvalRequest?.updateMany === 'function') {
            await tx.approvalRequest.updateMany({
              where: {
                referenceId: order.id,
                type: ApprovalType.CREDIT_OVERRIDE,
                status: ApprovalStatus.PENDING,
              },
              data: {
                status: ApprovalStatus.REJECTED,
                decidedByName: `${actor.name} (Order cancelled)`,
                decidedAt: new Date(),
              },
            });
          }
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

        const statusNotifyRoles =
          nextStatus === OrderStatus.CANCELLED
            ? [Role.STORE, Role.CASHIER]
            : nextStatus === OrderStatus.DISPATCHED || nextStatus === OrderStatus.DELIVERED
              ? [Role.CASHIER, Role.FINANCE]
              : [Role.STORE];
        await createRoleNotifications(
          tx,
          statusNotifyRoles.map((targetRole) => ({
            targetRole,
            severity:
              nextStatus === OrderStatus.CANCELLED
                ? NotificationSeverity.WARNING
                : nextStatus === OrderStatus.DELIVERED
                  ? NotificationSeverity.SUCCESS
                  : NotificationSeverity.INFO,
            category: NotificationCategory.ORDERS,
            actorId: actor.sub,
            actorName: actor.name,
            actionLabel: 'Open Order',
            title: `Order ${order.orderNumber} → ${nextStatus.replace(/_/g, ' ')}`,
            message: `${actor.name} updated order ${order.orderNumber} from ${order.status.replace(/_/g, ' ')} to ${nextStatus.replace(/_/g, ' ')}.`,
            module: 'orders',
            referenceType: 'order',
            referenceId: order.id,
          }))
        );

        return saved;
      });

      res.json({ order: updated });
    } catch (err) {
      next(err);
    }
  }
);

ordersRouter.post(
  '/:id/catch-weight',
  requireRoles(Role.ADMIN, Role.OPS),
  validateBody(catchWeightSchema),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const { lines, notes } = req.body as z.infer<typeof catchWeightSchema>;
      const actor = req.user!;

      const updatedOrder = await prisma.$transaction(async (tx) => {
        const order = await tx.order.findUniqueOrThrow({
          where: { id },
          include: {
            customer: true,
            items: { include: { product: true } },
          },
        });

        if (order.status !== OrderStatus.APPROVED && order.status !== OrderStatus.PACKING) {
          throw new AppError(
            409,
            'INVALID_ORDER_STAGE',
            `Catch-weight reconciliation is only allowed before dispatch (current status: ${order.status}).`
          );
        }

        const oldTotalKes = Number(order.totalKes);
        const oldWeightKg = order.items.reduce((s, i) => s + Number(i.weightKg), 0);

        for (const line of lines) {
          const item = order.items.find((i) => i.id === line.orderItemId);
          if (!item) {
            throw new AppError(404, 'ORDER_ITEM_NOT_FOUND', `Order line ${line.orderItemId} not found.`);
          }

          const currentReservedWeight = Number(item.weightKg);
          const orderedBaseline = Number(item.orderedWeightKg ?? currentReservedWeight);
          const deltaKg = Number((line.actualWeightKg - currentReservedWeight).toFixed(3));

          if (deltaKg > 0.001) {
            await lockBatchesForUpdate(tx, { productId: item.productId, locationStage: 'STORE' });
            const batches = await tx.stockBatch.findMany({
              where: { productId: item.productId, locationStage: 'STORE', remainingKg: { gt: 0 } },
              orderBy: { expiryDate: 'asc' },
            });
            const freeKg = batches.reduce(
              (sum, b) => sum + Math.max(0, Number(b.remainingKg) - Number(b.reservedKg)),
              0
            );
            if (deltaKg > freeKg + 0.001) {
              throw new AppError(
                409,
                'INSUFFICIENT_STOCK',
                `Cannot add +${deltaKg.toFixed(1)} kg for ${item.product.name}: only ${freeKg.toFixed(1)} kg free.`
              );
            }
            let remainingToReserve = deltaKg;
            for (const batch of batches) {
              if (remainingToReserve <= 0) break;
              const avail = Math.max(0, Number(batch.remainingKg) - Number(batch.reservedKg));
              if (avail <= 0) continue;
              const take = Math.min(avail, remainingToReserve);
              await tx.stockBatch.update({
                where: { id: batch.id },
                data: { reservedKg: Number((Number(batch.reservedKg) + take).toFixed(3)) },
              });
              remainingToReserve = Number((remainingToReserve - take).toFixed(3));
            }
          } else if (deltaKg < -0.001) {
            let toRelease = Math.abs(deltaKg);
            await lockBatchesForUpdate(tx, { productId: item.productId, locationStage: 'STORE' });
            const batches = await tx.stockBatch.findMany({
              where: { productId: item.productId, locationStage: 'STORE', reservedKg: { gt: 0 } },
              orderBy: { expiryDate: 'desc' },
            });
            for (const batch of batches) {
              if (toRelease <= 0) break;
              const rel = Math.min(Number(batch.reservedKg), toRelease);
              await tx.stockBatch.update({
                where: { id: batch.id },
                data: { reservedKg: Number((Number(batch.reservedKg) - rel).toFixed(3)) },
              });
              toRelease = Number((toRelease - rel).toFixed(3));
            }
          }

          const recomputed = computeCatchWeightLineTotals({
            orderedWeightKg: orderedBaseline,
            actualWeightKg: line.actualWeightKg,
            unitWeightKg: Number(item.product.unitWeightKg),
            unitPriceKes: Number(item.unitPriceKes),
            taxCategory: item.taxCategory,
          });

          await tx.orderItem.update({
            where: { id: item.id },
            data: {
              orderedWeightKg: orderedBaseline,
              actualWeightKg: recomputed.weightKg,
              weightKg: recomputed.weightKg,
              quantity: recomputed.effectiveQuantity,
              lineTotalKes: recomputed.lineTotalKes,
              vatKes: recomputed.vatKes,
            },
          });
        }

        const refreshedItems = await tx.orderItem.findMany({ where: { orderId: order.id } });
        const nextSubtotal = Number(
          refreshedItems.reduce((s, i) => s + Number(i.lineTotalKes), 0).toFixed(2)
        );
        const nextVat = Number(
          refreshedItems.reduce((s, i) => s + Number(i.vatKes), 0).toFixed(2)
        );
        const nextTotal = Number((nextSubtotal + nextVat).toFixed(2));
        const nextWeightKg = refreshedItems.reduce((s, i) => s + Number(i.weightKg), 0);
        const orderedBaselineWeightKg = refreshedItems.reduce(
          (s, i) => s + Number(i.orderedWeightKg ?? i.weightKg),
          0
        );

        const creditOverrideCheck = requiresCatchWeightCreditOverride({
          paymentMode: order.paymentMode,
          currentBalanceKes: Number(order.customer.currentBalanceKes),
          creditLimitKes: Number(order.customer.creditLimitKes),
          newTotalKes: nextTotal,
          orderedBaselineWeightKg,
          newTotalWeightKg: nextWeightKg,
        });

        const nextStatus = creditOverrideCheck.required
          ? OrderStatus.PENDING_CREDIT_OVERRIDE
          : OrderStatus.PACKING;

        const savedOrder = await tx.order.update({
          where: { id: order.id },
          data: {
            status: nextStatus,
            subtotalKes: nextSubtotal,
            vatKes: nextVat,
            totalKes: nextTotal,
            creditFlagReason: creditOverrideCheck.required
              ? creditOverrideCheck.reason
              : order.creditFlagReason,
            catchWeightRecordedAt: new Date(),
            catchWeightByName: actor.name,
            ...(notes?.trim() ? { notes: notes.trim() } : {}),
          },
          include: {
            items: {
              include: {
                product: { select: { sku: true, name: true, unit: true, etimsItemCode: true } },
              },
            },
          },
        });

        if (creditOverrideCheck.required && typeof tx.approvalRequest?.create === 'function') {
          await tx.approvalRequest.create({
            data: {
              type: ApprovalType.CREDIT_OVERRIDE,
              title: `Catch-Weight Credit Override — ${order.customer.name} (${order.orderNumber})`,
              subtitle:
                creditOverrideCheck.reason ??
                `Catch-weight variance exceeded credit limit for ${order.customer.name}.`,
              metricBadge: `KSh ${nextTotal.toLocaleString()}`,
              requestedByName: actor.name,
              requiredRole: Role.FINANCE,
              status: ApprovalStatus.PENDING,
              referenceId: order.id,
              proposedAmount: nextTotal,
            },
          });
        }

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'orders',
          action: creditOverrideCheck.required
            ? 'ORDER_CATCH_WEIGHT_CREDIT_FLAGGED'
            : 'ORDER_CATCH_WEIGHT_RECONCILED',
          summary: creditOverrideCheck.required
            ? `Weighed ${order.orderNumber} (${oldWeightKg.toFixed(1)} -> ${nextWeightKg.toFixed(1)} kg, KSh ${nextTotal.toLocaleString()}); queued for Finance credit override.`
            : `Weighed ${order.orderNumber} in packhouse: ${oldWeightKg.toFixed(1)} kg -> ${nextWeightKg.toFixed(1)} kg (KSh ${nextTotal.toLocaleString()}).`,
          oldValue: `${oldWeightKg.toFixed(1)} kg · KSh ${oldTotalKes.toLocaleString()}`,
          newValue: `${nextWeightKg.toFixed(1)} kg · KSh ${nextTotal.toLocaleString()}`,
        });

        if (creditOverrideCheck.required) {
          await createRoleNotification(tx, {
            targetRole: Role.FINANCE,
            severity: NotificationSeverity.ACTION_REQUIRED,
            category: NotificationCategory.FINANCE,
            actorId: actor.sub,
            actorName: actor.name,
            actionLabel: 'Review Credit Override',
            title: `Scale Weight Needs Credit Approval: ${order.orderNumber}`,
            message: `${order.customer.name} weighed ${nextWeightKg.toFixed(1)} kg (KSh ${nextTotal.toLocaleString()}), above credit limit.`,
            module: 'dashboard',
            referenceType: 'approval',
            referenceId: order.id,
          });
        } else {
          await createRoleNotification(tx, {
            targetRole: Role.CASHIER,
            severity: NotificationSeverity.INFO,
            category: NotificationCategory.ORDERS,
            actorId: actor.sub,
            actorName: actor.name,
            actionLabel: 'View Order',
            title: `Order Weighed & Packed: ${order.orderNumber}`,
            message: `${order.customer.name} weighed at ${nextWeightKg.toFixed(1)} kg (final KSh ${nextTotal.toLocaleString()}). Ready for dispatch.`,
            module: 'orders',
            referenceType: 'order',
            referenceId: order.id,
          });
        }

        return savedOrder;
      });

      res.json({
        order: updatedOrder,
        creditOverrideRequired: updatedOrder.status === OrderStatus.PENDING_CREDIT_OVERRIDE,
      });
    } catch (err) {
      next(err);
    }
  }
);

ordersRouter.get(
  '/:id/etims-preview',
  requireRoles(Role.ADMIN, Role.OPS, Role.FINANCE, Role.CASHIER),
  async (req, res, next) => {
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

