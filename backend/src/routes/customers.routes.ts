import { CustomerTier, NotificationCategory, NotificationSeverity, Role } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { writeAuditLog } from '../lib/audit.js';
import { createRoleNotifications } from '../lib/notifications.js';
import { prisma } from '../lib/prisma.js';
import { hasCapability } from '../lib/rbac.js';
import { nextCustomerCode } from '../lib/sequences.js';
import { requireAuth, requireCapability, requireRoles } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { validateBody } from '../middleware/validate.js';

export const customersRouter = Router();

customersRouter.use(requireAuth);

const createCustomerSchema = z.object({
  name: z.string().min(2).max(150),
  tier: z.nativeEnum(CustomerTier),
  city: z.string().min(2).max(80),
  route: z.string().min(2).max(160),
  branchId: z.string().min(1),
  phone: z.string().min(8).max(30),
  email: z.string().email().max(160).optional(),
  kraPin: z.string().max(30).optional(),
  paymentTermsDays: z.number().int().min(0).max(365).default(30),
  creditLimitKes: z.number().min(0).default(0),
});

const updateCustomerSchema = z.object({
  phone: z.string().min(8).max(30).optional(),
  email: z.string().email().max(160).nullable().optional(),
  kraPin: z.string().max(30).nullable().optional(),
  city: z.string().min(2).max(80).optional(),
  route: z.string().min(2).max(160).optional(),
  paymentTermsDays: z.number().int().min(0).max(365).optional(),
  creditLimitKes: z.number().min(0).optional(),
});

const updateLimitSchema = z.object({
  creditLimitKes: z.number().min(0),
  clearOverdue: z.boolean().optional(),
});

const orderGuideSchema = z.object({
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        defaultQuantityUnits: z.number().positive(),
        parLevelKg: z.number().positive(),
        notes: z.string().max(240).optional(),
      })
    )
    .max(40),
});

customersRouter.get(
  '/',
  requireRoles(Role.ADMIN, Role.OPS, Role.FINANCE, Role.CASHIER, Role.CLIENT),
  async (req, res, next) => {
  try {
    const actor = req.user!;
    if (actor.role === Role.CLIENT && !actor.customerId) {
      throw new AppError(403, 'CLIENT_NOT_LINKED', 'Your portal account is not linked to a customer.');
    }
    const customers = await prisma.customer.findMany({
      where:
        actor.role === Role.CLIENT
          ? { id: actor.customerId!, active: true }
          : { active: true },
      orderBy: { name: 'asc' },
    });
    res.json({ customers });
  } catch (err) {
    next(err);
  }
});

customersRouter.post(
  '/',
  requireRoles(Role.ADMIN, Role.OPS, Role.FINANCE),
  validateBody(createCustomerSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;

    const input = req.body as z.infer<typeof createCustomerSchema>;
    const allowedLimit = hasCapability(actor.role, 'canEditFinance') ? input.creditLimitKes : 0;

    const customer = await prisma.$transaction(async (tx) => {
      const code = await nextCustomerCode(tx);
      const created = await tx.customer.create({
        data: {
          code,
          name: input.name.trim(),
          tier: input.tier,
          city: input.city.trim(),
          route: input.route.trim(),
          branchId: input.branchId,
          phone: input.phone.trim(),
          email: input.email?.trim().toLowerCase(),
          kraPin: input.kraPin?.trim().toUpperCase(),
          paymentTermsDays: input.paymentTermsDays,
          creditLimitKes: allowedLimit,
          currentBalanceKes: 0,
          overdueDays: 0,
        },
      });

      await writeAuditLog(tx, {
        actorId: actor.sub,
        actorRole: actor.role,
        actorName: actor.name,
        module: 'customers',
        action: 'CUSTOMER_ONBOARDED',
        summary: `Onboarded ${created.name} (${created.tier}).`,
        oldValue: 'New',
        newValue: `Limit KSh ${allowedLimit.toLocaleString()}`,
      });

      return created;
    });

    res.status(201).json({ customer });
  } catch (err) {
    next(err);
  }
});

customersRouter.patch(
  '/:id/credit-limit',
  requireCapability('canEditFinance'),
  validateBody(updateLimitSchema),
  async (req, res, next) => {
    try {
      const { id } = req.params;
      const { creditLimitKes, clearOverdue } = req.body as z.infer<typeof updateLimitSchema>;
      const actor = req.user!;

      const updated = await prisma.$transaction(async (tx) => {
        const prev = await tx.customer.findUniqueOrThrow({ where: { id } });
        const saved = await tx.customer.update({
          where: { id },
          data: {
            creditLimitKes,
            ...(clearOverdue ? { overdueDays: 0 } : {}),
          },
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'customers',
          action: clearOverdue ? 'OVERDUE_ARREARS_OVERRIDDEN' : 'CREDIT_LIMIT_UPDATED',
          summary: clearOverdue
            ? `Updated credit limit and cleared overdue lock for ${prev.name}.`
            : `Updated credit limit for ${prev.name}.`,
          oldValue: `Limit KSh ${Number(prev.creditLimitKes).toLocaleString()} (${prev.overdueDays}d overdue)`,
          newValue: `Limit KSh ${creditLimitKes.toLocaleString()} (${saved.overdueDays}d overdue)`,
        });

        await createRoleNotifications(tx, [
          {
            targetRole: Role.OPS,
            severity: clearOverdue ? NotificationSeverity.WARNING : NotificationSeverity.INFO,
            category: NotificationCategory.FINANCE,
            actorId: actor.sub,
            actorName: actor.name,
            actionLabel: 'View Customer',
            title: clearOverdue
              ? `Credit Lock Cleared: ${prev.name}`
              : `Credit Limit Changed: ${prev.name}`,
            message: `${actor.name} set ${prev.name} credit limit to KSh ${creditLimitKes.toLocaleString()}${clearOverdue ? ' and cleared overdue lock' : ''}.`,
            module: 'customers',
            referenceType: 'client_debt',
            referenceId: saved.id,
          },
          {
            targetRole: Role.CASHIER,
            severity: NotificationSeverity.INFO,
            category: NotificationCategory.FINANCE,
            actorId: actor.sub,
            actorName: actor.name,
            actionLabel: 'View Customer',
            title: `Customer Credit Updated: ${prev.name}`,
            message: `New credit limit: KSh ${creditLimitKes.toLocaleString()}.`,
            module: 'customers',
            referenceType: 'client_debt',
            referenceId: saved.id,
          },
        ]);

        return saved;
      });

      res.json({ customer: updated });
    } catch (err) {
      next(err);
    }
  }
);

customersRouter.patch(
  '/:id',
  requireRoles(Role.ADMIN, Role.FINANCE),
  validateBody(updateCustomerSchema),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const actor = req.user!;
      const input = req.body as z.infer<typeof updateCustomerSchema>;

      const customer = await prisma.$transaction(async (tx) => {
        const prev = await tx.customer.findUniqueOrThrow({ where: { id } });
        const updated = await tx.customer.update({
          where: { id },
          data: {
            ...(input.phone !== undefined ? { phone: input.phone.trim() } : {}),
            ...(input.email !== undefined
              ? { email: input.email ? input.email.trim().toLowerCase() : null }
              : {}),
            ...(input.kraPin !== undefined
              ? { kraPin: input.kraPin ? input.kraPin.trim().toUpperCase() : null }
              : {}),
            ...(input.city !== undefined ? { city: input.city.trim() } : {}),
            ...(input.route !== undefined ? { route: input.route.trim() } : {}),
            ...(input.paymentTermsDays !== undefined
              ? { paymentTermsDays: input.paymentTermsDays }
              : {}),
            ...(input.creditLimitKes !== undefined ? { creditLimitKes: input.creditLimitKes } : {}),
          },
        });

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'customers',
          action: 'CUSTOMER_PROFILE_UPDATED',
          summary: `Updated terms/profile for ${prev.name} (terms ${updated.paymentTermsDays} days).`,
          oldValue: `Terms ${prev.paymentTermsDays ?? 30}d`,
          newValue: `Terms ${updated.paymentTermsDays}d`,
        });

        return updated;
      });

      res.json({ customer });
    } catch (err) {
      next(err);
    }
  }
);

customersRouter.get(
  '/:id/order-guide',
  requireRoles(Role.ADMIN, Role.OPS, Role.FINANCE, Role.CASHIER, Role.CLIENT),
  async (req, res, next) => {
  try {
    const actor = req.user!;
    const id = String(req.params.id);
    if (actor.role === Role.CLIENT && actor.customerId !== id) {
      throw new AppError(403, 'FORBIDDEN', 'Clients can only view their own order guide.');
    }
    const guideItems = await prisma.customerOrderGuideItem.findMany({
      where: { customerId: id },
      include: { product: { select: { id: true, sku: true, name: true, unit: true, unitWeightKg: true } } },
      orderBy: { createdAt: 'asc' },
    });
    res.json({ guideItems });
  } catch (err) {
    next(err);
  }
});

customersRouter.put(
  '/:id/order-guide',
  requireRoles(Role.ADMIN, Role.OPS, Role.FINANCE),
  validateBody(orderGuideSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;

      const id = String(req.params.id);
      const { items } = req.body as z.infer<typeof orderGuideSchema>;

      const guideItems = await prisma.$transaction(async (tx) => {
        const customer = await tx.customer.findUniqueOrThrow({ where: { id } });

        await tx.customerOrderGuideItem.deleteMany({ where: { customerId: customer.id } });
        const deduped = new Map<string, (typeof items)[number]>();
        for (const item of items) {
          deduped.set(item.productId, item);
        }

        const saved = [];
        for (const item of deduped.values()) {
          const row = await tx.customerOrderGuideItem.create({
            data: {
              customerId: customer.id,
              productId: item.productId,
              defaultQuantityUnits: item.defaultQuantityUnits,
              parLevelKg: item.parLevelKg,
              notes: item.notes?.trim() || undefined,
            },
          });
          saved.push(row);
        }

        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'customers',
          action: 'ORDER_GUIDE_UPDATED',
          summary: `Updated standing order guide (${saved.length} cuts) for ${customer.name}.`,
          oldValue: 'Standing Guide',
          newValue: `${saved.length} PAR items`,
        });

        return saved;
      });

      res.json({ guideItems });
    } catch (err) {
      next(err);
    }
  }
);


