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

const CUSTOMER_TYPES = [
  'Hotel',
  'Institution',
  'Supermarket',
  'Butchery',
  'Internal Branch',
  'Other',
] as const;

const CUSTOMER_TYPE_TO_TIER: Record<string, CustomerTier> = {
  hotel: CustomerTier.CORPORATE_HOTEL,
  institution: CustomerTier.CORPORATE_HOTEL,
  supermarket: CustomerTier.KEY_SUPERMARKET,
  butchery: CustomerTier.SMALL_BUTCHERY,
  'internal branch': CustomerTier.INTERNAL_BRANCH,
  other: CustomerTier.SMALL_BUTCHERY,
};

const TIER_TO_CUSTOMER_TYPE: Record<CustomerTier, string> = {
  [CustomerTier.CORPORATE_HOTEL]: 'Hotel',
  [CustomerTier.KEY_SUPERMARKET]: 'Supermarket',
  [CustomerTier.SMALL_BUTCHERY]: 'Butchery',
  [CustomerTier.INTERNAL_BRANCH]: 'Internal Branch',
};

function normalizeCustomerType(rawType?: string, fallbackTier?: CustomerTier): string {
  const cleaned = rawType?.trim();
  if (cleaned) {
    const matched = CUSTOMER_TYPES.find((t) => t.toLowerCase() === cleaned.toLowerCase());
    return matched ?? cleaned;
  }
  return fallbackTier ? TIER_TO_CUSTOMER_TYPE[fallbackTier] : 'Other';
}

function emptyToUndefined(v: unknown): unknown {
  if (typeof v === 'string') {
    const t = v.trim();
    return t === '' ? undefined : t;
  }
  return v;
}

function emptyToNull(v: unknown): unknown {
  if (v === null) return null;
  if (typeof v === 'string') {
    const t = v.trim();
    return t === '' ? null : t;
  }
  return v;
}

const createCustomerSchema = z
  .object({
    name: z.string().trim().min(2, 'Customer name must be at least 2 characters').max(150),
    customerType: z.preprocess(emptyToUndefined, z.string().min(2).max(60).optional()),
    tier: z.nativeEnum(CustomerTier).optional(),
    city: z.preprocess(emptyToUndefined, z.string().max(80).optional()),
    location: z.preprocess(emptyToUndefined, z.string().max(80).optional()),
    route: z.preprocess(emptyToUndefined, z.string().max(160).optional()),
    deliveryAddress: z.preprocess(emptyToNull, z.string().max(240).nullable().optional()),
    contactPerson: z.preprocess(emptyToNull, z.string().max(120).nullable().optional()),
    branchId: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
    phone: z.preprocess(emptyToUndefined, z.string().max(30).optional()),
    email: z.preprocess(emptyToNull, z.string().email().max(160).nullable().optional()),
    kraPin: z.preprocess(emptyToNull, z.string().max(30).nullable().optional()),
    paymentTermsDays: z.number().int().min(0).max(365).nullable().optional(),
    creditLimitKes: z.number().min(0).default(0),
  })
  .refine((data) => Boolean(data.customerType || data.tier), {
    message: 'Customer type is required.',
    path: ['customerType'],
  });

const updateCustomerSchema = z.object({
  name: z.string().trim().min(2, 'Customer name must be at least 2 characters').max(150).optional(),
  customerType: z.preprocess(emptyToUndefined, z.string().min(2).max(60).optional()),
  tier: z.nativeEnum(CustomerTier).optional(),
  phone: z.preprocess((v) => (typeof v === 'string' ? v.trim() : v), z.string().max(30).optional()),
  email: z.preprocess(emptyToNull, z.string().email().max(160).nullable().optional()),
  kraPin: z.preprocess(emptyToNull, z.string().max(30).nullable().optional()),
  city: z.preprocess((v) => (typeof v === 'string' ? v.trim() : v), z.string().max(80).optional()),
  location: z.preprocess((v) => (typeof v === 'string' ? v.trim() : v), z.string().max(80).optional()),
  contactPerson: z.preprocess(emptyToNull, z.string().max(120).nullable().optional()),
  deliveryAddress: z.preprocess(emptyToNull, z.string().max(240).nullable().optional()),
  route: z.preprocess((v) => (typeof v === 'string' ? v.trim() : v), z.string().max(160).optional()),
  branchId: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  paymentTermsDays: z.number().int().min(0).max(365).nullable().optional(),
  creditLimitKes: z.number().min(0).optional(),
  active: z.boolean().optional(),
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
    const includeInactive =
      actor.role === Role.ADMIN && req.query.includeInactive === 'true';
    const customers = await prisma.customer.findMany({
      where:
        actor.role === Role.CLIENT
          ? { id: actor.customerId!, active: true }
          : includeInactive
            ? undefined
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
    const customerType = normalizeCustomerType(input.customerType, input.tier);
    const resolvedTier =
      input.tier ?? CUSTOMER_TYPE_TO_TIER[customerType.toLowerCase()] ?? CustomerTier.CORPORATE_HOTEL;
    const location = (input.location ?? input.city ?? '').trim();
    const deliveryAddress =
      input.deliveryAddress !== undefined
        ? input.deliveryAddress
        : input.route?.trim() || null;
    const route = (input.route ?? deliveryAddress ?? location).trim();

    const customer = await prisma.$transaction(async (tx) => {
      if (typeof tx.customer?.findFirst === 'function') {
        const duplicate = await tx.customer.findFirst({
          where: {
            name: { equals: input.name.trim(), mode: 'insensitive' },
          },
        });
        if (duplicate) {
          throw new AppError(
            409,
            'DUPLICATE_CUSTOMER',
            `A customer named "${duplicate.name}" already exists.`
          );
        }
      }

      let resolvedBranchId = input.branchId;
      if (!resolvedBranchId && typeof tx.branch?.findMany === 'function') {
        const allBranches = await tx.branch.findMany({
          include: { butcheryConfig: { select: { retailStatus: true, isMainButchery: true } } },
        });
        const preferred =
          allBranches.find((b) => b.code === 'GLG-MAIN' || b.butcheryConfig?.isMainButchery) ??
          allBranches.find((b) => b.butcheryConfig?.retailStatus === 'ACTIVE') ??
          allBranches[0];
        resolvedBranchId = preferred?.id;
      }
      if (!resolvedBranchId) {
        throw new AppError(400, 'BRANCH_REQUIRED', 'Dispatch Branch is required for customer.');
      }

      const code = await nextCustomerCode(tx);
      const created = await tx.customer.create({
        data: {
          code,
          name: input.name.trim(),
          customerType,
          tier: resolvedTier,
          city: location,
          route,
          contactPerson: input.contactPerson ?? null,
          phone: (input.phone ?? '').trim(),
          email: input.email ? input.email.trim().toLowerCase() : null,
          deliveryAddress,
          kraPin: input.kraPin ? input.kraPin.trim().toUpperCase() : null,
          paymentTermsDays: input.paymentTermsDays !== undefined ? input.paymentTermsDays : null,
          creditLimitKes: allowedLimit,
          currentBalanceKes: 0,
          overdueDays: 0,
          active: true,
          branchId: resolvedBranchId,
        },
      });

      await writeAuditLog(tx, {
        actorId: actor.sub,
        actorRole: actor.role,
        actorName: actor.name,
        module: 'customers',
        action: 'CUSTOMER_ONBOARDED',
        summary: `Added customer ${created.name} (${customerType}${location ? `, ${location}` : ''}).`,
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

      const touchesAdminOnlyFields =
        input.name !== undefined ||
        input.customerType !== undefined ||
        input.tier !== undefined ||
        input.contactPerson !== undefined ||
        input.deliveryAddress !== undefined ||
        input.branchId !== undefined ||
        input.active !== undefined;

      if (touchesAdminOnlyFields && actor.role !== Role.ADMIN) {
        throw new AppError(
          403,
          'FORBIDDEN',
          'Only Admin can edit customer profile details or deactivate/reactivate customers.'
        );
      }

      const customer = await prisma.$transaction(async (tx) => {
        const prev = await tx.customer.findUniqueOrThrow({ where: { id } });

        if (input.name !== undefined && typeof tx.customer?.findFirst === 'function') {
          const duplicate = await tx.customer.findFirst({
            where: {
              id: { not: id },
              name: { equals: input.name.trim(), mode: 'insensitive' },
            },
          });
          if (duplicate) {
            throw new AppError(
              409,
              'DUPLICATE_CUSTOMER',
              `Another customer named "${duplicate.name}" already exists.`
            );
          }
        }

        const nextCustomerType =
          input.customerType !== undefined || input.tier !== undefined
            ? normalizeCustomerType(
                input.customerType,
                input.tier ?? (prev as { tier: CustomerTier }).tier
              )
            : undefined;
        const nextTier =
          input.tier !== undefined
            ? input.tier
            : nextCustomerType
              ? CUSTOMER_TYPE_TO_TIER[nextCustomerType.toLowerCase()]
              : undefined;
        const nextLocation =
          input.location !== undefined
            ? input.location.trim()
            : input.city !== undefined
              ? input.city.trim()
              : undefined;
        const nextDeliveryAddress =
          input.deliveryAddress !== undefined ? input.deliveryAddress : undefined;

        const updated = await tx.customer.update({
          where: { id },
          data: {
            ...(input.name !== undefined ? { name: input.name.trim() } : {}),
            ...(nextCustomerType !== undefined ? { customerType: nextCustomerType } : {}),
            ...(nextTier !== undefined ? { tier: nextTier } : {}),
            ...(input.phone !== undefined ? { phone: input.phone.trim() } : {}),
            ...(input.email !== undefined
              ? { email: input.email ? input.email.trim().toLowerCase() : null }
              : {}),
            ...(input.kraPin !== undefined
              ? { kraPin: input.kraPin ? input.kraPin.trim().toUpperCase() : null }
              : {}),
            ...(nextLocation !== undefined ? { city: nextLocation } : {}),
            ...(input.contactPerson !== undefined
              ? { contactPerson: input.contactPerson }
              : {}),
            ...(nextDeliveryAddress !== undefined
              ? {
                  deliveryAddress: nextDeliveryAddress,
                  ...(input.route === undefined
                    ? { route: (nextDeliveryAddress ?? nextLocation ?? prev.city ?? '').trim() }
                    : {}),
                }
              : {}),
            ...(input.route !== undefined ? { route: input.route.trim() } : {}),
            ...(input.branchId !== undefined ? { branchId: input.branchId } : {}),
            ...(input.paymentTermsDays !== undefined
              ? { paymentTermsDays: input.paymentTermsDays }
              : {}),
            ...(input.creditLimitKes !== undefined ? { creditLimitKes: input.creditLimitKes } : {}),
            ...(input.active !== undefined ? { active: input.active } : {}),
          },
        });

        const statusChanged = input.active !== undefined && input.active !== prev.active;
        await writeAuditLog(tx, {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'customers',
          action: statusChanged
            ? input.active
              ? 'CUSTOMER_REACTIVATED'
              : 'CUSTOMER_DEACTIVATED'
            : 'CUSTOMER_PROFILE_UPDATED',
          summary: statusChanged
            ? `${input.active ? 'Reactivated' : 'Deactivated'} customer ${updated.name}.`
            : `Updated profile for ${updated.name}${updated.paymentTermsDays != null ? ` (terms ${updated.paymentTermsDays} days)` : ''}.`,
          oldValue: statusChanged
            ? prev.active
              ? 'Active'
              : 'Inactive'
            : `${prev.name} · Terms ${prev.paymentTermsDays ?? 'unset'}`,
          newValue: statusChanged
            ? updated.active
              ? 'Active'
              : 'Inactive'
            : `${updated.name} · Terms ${updated.paymentTermsDays ?? 'unset'}`,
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


