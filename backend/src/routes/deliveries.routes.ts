import { DeliveryStatus, OrderStatus, Role } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { writeAuditLog } from '../lib/audit.js';
import { prisma } from '../lib/prisma.js';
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

        if (order.status === OrderStatus.APPROVED || order.status === OrderStatus.PACKING) {
          await deductFefoStockAndPostReceivable(tx, order.id);
          await tx.order.update({
            where: { id: order.id },
            data: { status: OrderStatus.DISPATCHED },
          });
        }

        const count = await tx.deliveryDispatch.count();
        const dispatchNumber = `VB-DSP-2026-${String(303 + count).padStart(4, '0')}`;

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

        const saved = await tx.deliveryDispatch.update({
          where: { id },
          data: {
            status,
            deliveredAt: status === DeliveryStatus.DELIVERED ? new Date() : existing.deliveredAt,
            receiverName: receiverName?.trim() || existing.receiverName,
            etaText: status === DeliveryStatus.DELIVERED ? 'Delivered & Signed' : existing.etaText,
          },
        });

        if (status === DeliveryStatus.DELIVERED) {
          const order = await tx.order.findUniqueOrThrow({ where: { id: existing.orderId } });
          if (order.status === OrderStatus.APPROVED || order.status === OrderStatus.PACKING) {
            await deductFefoStockAndPostReceivable(tx, order.id);
          }
          await tx.order.update({
            where: { id: order.id },
            data: { status: OrderStatus.DELIVERED },
          });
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

