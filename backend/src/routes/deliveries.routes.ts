import {
  DeliveryStatus,
  DocumentStatus,
  NotificationCategory,
  NotificationSeverity,
  OrderStatus,
  Role,
  StoreMovementType,
} from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { writeAuditLog } from '../lib/audit.js';
import { createRoleNotification, createRoleNotifications } from '../lib/notifications.js';
import { prisma } from '../lib/prisma.js';
import { nextDispatchNumber } from '../lib/sequences.js';
import { requireAuth, requireRoles } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { validateBody } from '../middleware/validate.js';
import { deductFefoStockAndPostReceivable } from './orders.routes.js';

export const deliveriesRouter = Router();

deliveriesRouter.use(requireAuth);

const assignSchema = z.object({
  orderId: z.string().min(1),
  vehicleReg: z.string().min(3).max(40),
  driverName: z.string().min(2).max(100),
  driverPhone: z.string().min(8).max(30),
  coldBoxTempC: z.number().min(-25).max(15),
  etaText: z.string().min(2).max(100),
  notes: z.string().max(400).optional(),
});

const statusSchema = z.object({
  status: z.nativeEnum(DeliveryStatus),
  receiverName: z.string().max(120).optional(),
});

deliveriesRouter.get(
  '/',
  requireRoles(Role.ADMIN, Role.OPS),
  async (_req, res, next) => {
  try {
    const dispatches = await prisma.deliveryDispatch.findMany({
      orderBy: { departureTime: 'desc' },
      include: {
        customer: { select: { id: true, name: true, city: true, route: true } },
        order: { select: { id: true, orderNumber: true, totalKes: true, status: true } },
      },
    });
    res.json({ dispatches });
  } catch (err) {
    next(err);
  }
});

deliveriesRouter.post(
  '/',
  requireRoles(Role.ADMIN, Role.OPS),
  validateBody(assignSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const input = req.body as z.infer<typeof assignSchema>;

      const dispatch = await prisma.$transaction(async (tx) => {
        const order = await tx.order.findUniqueOrThrow({
          where: { id: input.orderId },
          include: { customer: true },
        });
        if (order.status === OrderStatus.PENDING_CREDIT_OVERRIDE) {
          throw new AppError(
            409,
            'CREDIT_OVERRIDE_REQUIRED',
            'Cannot dispatch order while Finance credit override is pending.'
          );
        }
        if (order.status === OrderStatus.CANCELLED || order.status === OrderStatus.DELIVERED) {
          throw new AppError(
            409,
            'ORDER_NOT_DISPATCHABLE',
            `Cannot assign dispatch for ${order.orderNumber} in ${order.status} status.`
          );
        }

        if (typeof tx.deliveryDispatch?.findUnique === 'function') {
          const existingDispatch = await tx.deliveryDispatch.findUnique({
            where: { orderId: order.id },
          });
          if (existingDispatch) {
            throw new AppError(
              409,
              'DISPATCH_ALREADY_EXISTS',
              `Order ${order.orderNumber} already has dispatch ${existingDispatch.dispatchNumber}.`
            );
          }
        }

        if (order.status === OrderStatus.APPROVED || order.status === OrderStatus.PACKING) {
          await deductFefoStockAndPostReceivable(tx, order.id);
          await tx.order.update({
            where: { id: order.id },
            data: { status: OrderStatus.DISPATCHED },
          });
        }

        const dispatchNumber = await nextDispatchNumber(tx);

        const created = await tx.deliveryDispatch.create({
          data: {
            dispatchNumber,
            orderId: order.id,
            customerId: order.customerId,
            originBranchId: order.branchId,
            destinationCity: order.customer.city,
            route: order.customer.route,
            vehicleReg: input.vehicleReg.trim(),
            driverName: input.driverName.trim(),
            driverPhone: input.driverPhone.trim(),
            coldBoxTempC: input.coldBoxTempC,
            etaText: input.etaText.trim(),
            status: DeliveryStatus.IN_TRANSIT,
            notes: input.notes?.trim(),
            gpsPluginSlot: { connected: false, providerName: null },
          },
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'deliveries',
          action: 'DISPATCH_ASSIGNED',
          summary: `Assigned ${dispatchNumber} (${input.vehicleReg}) for ${order.orderNumber}.`,
          oldValue: 'Unassigned',
          newValue: `${input.driverName} (${input.vehicleReg})`,
        });

        await createRoleNotifications(tx, [
          {
            targetRole: Role.STORE,
            severity: NotificationSeverity.INFO,
            category: NotificationCategory.DELIVERIES,
            actorId: actor.sub,
            actorName: actor.name,
            actionLabel: 'Track Delivery',
            title: `Truck Dispatched: ${dispatchNumber}`,
            message: `${input.driverName.trim()} (${input.vehicleReg.trim()}) left with ${order.orderNumber} for ${order.customer.name}.`,
            module: 'deliveries',
            referenceType: 'delivery',
            referenceId: created.id,
          },
          {
            targetRole: Role.CASHIER,
            severity: NotificationSeverity.INFO,
            category: NotificationCategory.DELIVERIES,
            actorId: actor.sub,
            actorName: actor.name,
            actionLabel: 'Track Delivery',
            title: `Order Out for Delivery: ${order.orderNumber}`,
            message: `${order.customer.name} order dispatched via ${input.vehicleReg.trim()} (${input.driverName.trim()}).`,
            module: 'orders',
            referenceType: 'delivery',
            referenceId: created.id,
          },
        ]);

        return created;
      });

      res.status(201).json({ dispatch });
    } catch (err) {
      next(err);
    }
  }
);

deliveriesRouter.patch(
  '/:id/status',
  requireRoles(Role.ADMIN, Role.OPS),
  validateBody(statusSchema),
  async (req, res, next) => {
    try {
      const { id } = req.params;
      const { status, receiverName } = req.body as z.infer<typeof statusSchema>;
      const actor = req.user!;

      const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.deliveryDispatch.findUniqueOrThrow({ where: { id } });

        const DELIVERY_TRANSITIONS: Record<DeliveryStatus, DeliveryStatus[]> = {
          [DeliveryStatus.STAGED]: [DeliveryStatus.IN_TRANSIT, DeliveryStatus.ISSUE],
          [DeliveryStatus.IN_TRANSIT]: [DeliveryStatus.DELIVERED, DeliveryStatus.ISSUE],
          [DeliveryStatus.ISSUE]: [DeliveryStatus.IN_TRANSIT, DeliveryStatus.DELIVERED],
          [DeliveryStatus.DELIVERED]: [],
        };

        if (existing.status !== status && !DELIVERY_TRANSITIONS[existing.status].includes(status)) {
          throw new AppError(
            409,
            'INVALID_DELIVERY_TRANSITION',
            `Cannot change dispatch ${existing.dispatchNumber} from ${existing.status} to ${status}.`
          );
        }

        const effectiveReceiver = receiverName?.trim() || existing.receiverName?.trim() || '';
        if (status === DeliveryStatus.DELIVERED && effectiveReceiver.length < 2) {
          throw new AppError(
            400,
            'RECEIVER_NAME_REQUIRED',
            'Enter the name of the customer/person who received this delivery before marking it Delivered.'
          );
        }

        const saved = await tx.deliveryDispatch.update({
          where: { id },
          data: {
            status,
            deliveredAt: status === DeliveryStatus.DELIVERED ? new Date() : existing.deliveredAt,
            receiverName: effectiveReceiver || existing.receiverName,
            etaText: status === DeliveryStatus.DELIVERED ? 'Delivered & Signed' : existing.etaText,
          },
        });

        if (status === DeliveryStatus.DELIVERED) {
          const order = await tx.order.findUniqueOrThrow({ where: { id: existing.orderId } });
          if (order.status === OrderStatus.CANCELLED) {
            throw new AppError(
              409,
              'ORDER_CANCELLED',
              `Cannot deliver dispatch ${existing.dispatchNumber}: order ${order.orderNumber} is cancelled.`
            );
          }
          if (order.status === OrderStatus.APPROVED || order.status === OrderStatus.PACKING) {
            await deductFefoStockAndPostReceivable(tx, order.id);
          }
          await tx.order.update({
            where: { id: order.id },
            data: { status: OrderStatus.DELIVERED },
          });

          // Complete any pending STORE_TO_ORDER dispatches linked to this order & notify Store
          if (typeof tx.storeMovement?.findMany === 'function') {
            const pendingOrderDispatches = await tx.storeMovement.findMany({
              where: {
                targetOrderId: order.id,
                movementType: StoreMovementType.STORE_TO_ORDER,
                status: DocumentStatus.PENDING,
              },
            });
            for (const mov of pendingOrderDispatches) {
              await tx.storeMovement.update({
                where: { id: mov.id },
                data: {
                  status: DocumentStatus.COMPLETED,
                  receivedById: actor.sub,
                  receivedByName: effectiveReceiver,
                  receivedAt: new Date(),
                },
              });
              await createRoleNotification(tx, {
                targetRole: Role.STORE,
                severity: NotificationSeverity.SUCCESS,
                category: NotificationCategory.DELIVERIES,
                actorId: actor.sub,
                actorName: actor.name,
                actionLabel: 'View Dispatch',
                title: `Order ${order.orderNumber} Delivered (${mov.movementCode})`,
                message: `Customer receipt signed by ${effectiveReceiver} via dispatch ${existing.dispatchNumber}.`,
                module: 'stock',
                referenceType: 'dispatch_confirmed',
                referenceId: mov.id,
              });
            }
          }

          await createRoleNotifications(tx, [
            {
              targetRole: Role.CASHIER,
              severity: NotificationSeverity.SUCCESS,
              category: NotificationCategory.DELIVERIES,
              actorId: actor.sub,
              actorName: actor.name,
              actionLabel: 'Open Order',
              title: `Delivered & Signed: ${order.orderNumber}`,
              message: `${existing.dispatchNumber} delivered and signed by ${effectiveReceiver}.`,
              module: 'orders',
              referenceType: 'delivery',
              referenceId: existing.id,
            },
            {
              targetRole: Role.FINANCE,
              severity: NotificationSeverity.SUCCESS,
              category: NotificationCategory.DELIVERIES,
              actorId: actor.sub,
              actorName: actor.name,
              actionLabel: 'View Orders',
              title: `Delivery Completed: ${order.orderNumber}`,
              message: `Signed by ${effectiveReceiver} via ${existing.dispatchNumber}.`,
              module: 'orders',
              referenceType: 'delivery',
              referenceId: existing.id,
            },
          ]);
        } else if (status === DeliveryStatus.ISSUE) {
          await createRoleNotifications(tx, [
            {
              targetRole: Role.OPS,
              severity: NotificationSeverity.CRITICAL,
              category: NotificationCategory.DELIVERIES,
              actorId: actor.sub,
              actorName: actor.name,
              actionLabel: 'Check Delivery',
              title: `Delivery Issue Reported: ${existing.dispatchNumber}`,
              message: `Dispatch ${existing.dispatchNumber} (${existing.vehicleReg}) flagged with an issue. Check with driver ${existing.driverName}.`,
              module: 'deliveries',
              referenceType: 'delivery',
              referenceId: existing.id,
            },
            {
              targetRole: Role.ADMIN,
              severity: NotificationSeverity.CRITICAL,
              category: NotificationCategory.DELIVERIES,
              actorId: actor.sub,
              actorName: actor.name,
              actionLabel: 'Check Delivery',
              title: `Delivery Issue Reported: ${existing.dispatchNumber}`,
              message: `Truck ${existing.vehicleReg} (${existing.driverName}) flagged an issue on route ${existing.route}.`,
              module: 'deliveries',
              referenceType: 'delivery',
              referenceId: existing.id,
            },
          ]);
        }

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'deliveries',
          action: `DELIVERY_${status}`,
          summary: `Updated ${existing.dispatchNumber} to ${status}.`,
          oldValue: existing.status,
          newValue: status,
        });

        return saved;
      });

      res.json({ dispatch: updated });
    } catch (err) {
      next(err);
    }
  }
);

