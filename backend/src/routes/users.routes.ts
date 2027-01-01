import { NotificationCategory, NotificationSeverity, Role } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { createRoleNotification, createRoleNotifications } from '../lib/notifications.js';
import { hashPassword, strongPasswordSchema } from '../lib/password.js';
import { prisma } from '../lib/prisma.js';
import { extractRequestMeta } from '../lib/sessions.js';
import { requireAuth, requireRoles } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { validateBody } from '../middleware/validate.js';

export const usersRouter = Router();

usersRouter.use(requireAuth, requireRoles(Role.ADMIN));

const USERNAME_REGEX = /^[a-zA-Z0-9._-]+$/;

function cleanOptionalUsername(v: unknown): unknown {
  if (v === null) return null;
  if (typeof v === 'string') {
    const trimmed = v.trim();
    return trimmed === '' ? null : trimmed.toLowerCase();
  }
  return v;
}

const optionalUsernameSchema = z.preprocess(
  cleanOptionalUsername,
  z
    .string()
    .min(3, 'Login username must be at least 3 characters.')
    .max(50, 'Login username must be 50 characters or fewer.')
    .regex(
      USERNAME_REGEX,
      'Login username can only use letters, numbers, dots (.), underscores (_), or hyphens (-).'
    )
    .nullable()
    .optional()
);

const createUserSchema = z.object({
  name: z.string().trim().min(2).max(120),
  username: optionalUsernameSchema,
  email: z.string().email(),
  phone: z.string().min(9).max(30),
  password: strongPasswordSchema,
  role: z.nativeEnum(Role),
  branchId: z.string().min(1),
  customerId: z.string().min(1).nullable().optional(),
});

const toggleStatusSchema = z.object({
  active: z.boolean(),
});

const updateNameSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Display name must be at least 2 characters.')
      .max(120)
      .optional(),
    username: optionalUsernameSchema,
  })
  .refine((d) => d.name !== undefined || d.username !== undefined, {
    message: 'Enter a display name or login username to update.',
    path: ['name'],
  });

const updateRoleSchema = z.object({
  role: z.nativeEnum(Role),
  customerId: z.string().min(1).nullable().optional(),
});

const resetPasswordSchema = z.object({
  password: strongPasswordSchema,
});

usersRouter.get('/', async (_req, res, next) => {
  try {
    const users = await prisma.staffUser.findMany({
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        name: true,
        username: true,
        email: true,
        phone: true,
        role: true,
        active: true,
        totpEnabled: true,
        lastLoginAt: true,
        branchId: true,
        customerId: true,
        branch: { select: { code: true, name: true, city: true } },
        customer: { select: { id: true, code: true, name: true } },
      },
    });
    res.json({ users });
  } catch (err) {
    next(err);
  }
});

usersRouter.post('/', validateBody(createUserSchema), async (req, res, next) => {
  try {
    const data = req.body as z.infer<typeof createUserSchema>;
    const actor = req.user!;
    const meta = extractRequestMeta(req);
    if (data.password === 'Victoria#2026!') {
      throw new AppError(
        400,
        'WEAK_OR_REUSED_PASSWORD',
        'Choose a unique personal password instead of the default onboarding password.'
      );
    }
    const effectiveCustomerId = data.role === Role.CLIENT ? data.customerId ?? null : null;
    if (data.role === Role.CLIENT && !effectiveCustomerId) {
      throw new AppError(
        400,
        'CLIENT_CUSTOMER_REQUIRED',
        'A CLIENT portal login must be linked to a specific wholesale Customer account.'
      );
    }
    const passwordHash = await hashPassword(data.password);

    const created = await prisma.$transaction(async (tx) => {
      if (effectiveCustomerId && typeof tx.customer?.findUnique === 'function') {
        const cust = await tx.customer.findUnique({ where: { id: effectiveCustomerId } });
        if (!cust || !cust.active) {
          throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Linked customer account does not exist or is inactive.');
        }
      }
      if (data.username && typeof tx.staffUser?.findFirst === 'function') {
        const dupUsername = await tx.staffUser.findFirst({
          where: { username: { equals: data.username, mode: 'insensitive' } },
        });
        if (dupUsername) {
          throw new AppError(
            409,
            'DUPLICATE_USERNAME',
            `Login username "${data.username}" is already assigned to ${dupUsername.name}.`
          );
        }
      }
      const user = await tx.staffUser.create({
        data: {
          name: data.name.trim(),
          ...(data.username ? { username: data.username } : {}),
          email: data.email.trim().toLowerCase(),
          phone: data.phone.trim(),
          passwordHash,
          role: data.role,
          branchId: data.branchId,
          customerId: effectiveCustomerId,
        },
        select: {
          id: true,
          name: true,
          username: true,
          email: true,
          phone: true,
          role: true,
          active: true,
          branchId: true,
          customerId: true,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'users',
          action: 'USER_PROVISIONED',
          summary: `Provisioned ${user.name} (${user.role}).`,
          oldValue: 'None',
          newValue: `${user.email} (${user.role})`,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          sessionId: req.authSession?.id,
        },
      });

      await createRoleNotifications(tx, [
        {
          targetRole: Role.FINANCE,
          severity: NotificationSeverity.INFO,
          category: NotificationCategory.SECURITY,
          actorId: actor.sub,
          actorName: actor.name,
          actionLabel: 'View Staff Accounts',
          title: `New Staff Account Created: ${user.name}`,
          message: `${actor.name} added ${user.name} (${user.role}) to the system.`,
          module: 'reports',
          referenceType: 'staff_user',
          referenceId: user.id,
        },
        {
          targetRole: Role.OPS,
          severity: NotificationSeverity.INFO,
          category: NotificationCategory.SECURITY,
          actorId: actor.sub,
          actorName: actor.name,
          actionLabel: 'View Staff',
          title: `New Staff Member: ${user.name}`,
          message: `${user.name} (${user.role}) was added by ${actor.name}.`,
          module: 'dashboard',
          referenceType: 'staff_user',
          referenceId: user.id,
        },
      ]);

      return user;
    });

    res.status(201).json({ user: created });
  } catch (err) {
    next(err);
  }
});

usersRouter.patch('/:id/status', validateBody(toggleStatusSchema), async (req, res, next) => {
  try {
    const { id } = req.params;
    const { active } = req.body as z.infer<typeof toggleStatusSchema>;
    const actor = req.user!;
    const meta = extractRequestMeta(req);

    if (id === actor.sub && !active) {
      throw new AppError(400, 'CANNOT_SUSPEND_SELF', 'Admin cannot suspend their own active session.');
    }

    const updated = await prisma.$transaction(async (tx) => {
      const prev = await tx.staffUser.findUniqueOrThrow({ where: { id } });
      const user = await tx.staffUser.update({
        where: { id },
        data: { active },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          active: true,
        },
      });

      if (!active) {
        await tx.authSession.updateMany({
          where: { userId: id, revokedAt: null },
          data: { revokedAt: new Date(), revokedReason: 'ADMIN_DISABLED' },
        });
      }

      await tx.auditLog.create({
        data: {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'users',
          action: 'USER_STATUS_CHANGED',
          summary: `${active ? 'Reactivated' : 'Suspended'} ${user.name}.`,
          oldValue: prev.active ? 'Active' : 'Suspended',
          newValue: active ? 'Active' : 'Suspended',
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          sessionId: req.authSession?.id,
        },
      });

      await createRoleNotification(tx, {
        targetRole: Role.FINANCE,
        severity: active ? NotificationSeverity.INFO : NotificationSeverity.WARNING,
        category: NotificationCategory.SECURITY,
        actorId: actor.sub,
        actorName: actor.name,
        actionLabel: 'View Staff Accounts',
        title: `Staff Account ${active ? 'Reactivated' : 'Suspended'}: ${user.name}`,
        message: `${actor.name} ${active ? 'reactivated' : 'suspended'} ${user.name} (${user.role}).`,
        module: 'reports',
        referenceType: 'staff_user',
        referenceId: user.id,
      });

      return user;
    });

    res.json({ user: updated });
  } catch (err) {
    next(err);
  }
});

async function handleUpdateUserProfile(
  req: Parameters<typeof usersRouter.patch>[1] extends (...args: infer A) => unknown ? A[0] : never,
  res: Parameters<typeof usersRouter.patch>[1] extends (...args: infer A) => unknown ? A[1] : never,
  next: Parameters<typeof usersRouter.patch>[1] extends (...args: infer A) => unknown ? A[2] : never
) {
  try {
    const id = String(req.params.id);
    const { name, username } = req.body as z.infer<typeof updateNameSchema>;
    const actor = req.user!;
    const meta = extractRequestMeta(req);
    const nextName = name !== undefined ? name.trim() : undefined;
    const nextUsername = username !== undefined ? username : undefined;

    const updated = await prisma.$transaction(async (tx) => {
      const prev = await tx.staffUser.findUniqueOrThrow({ where: { id } });
      const previousName = prev.name;
      const previousUsername = (prev as { username?: string | null }).username ?? null;

      if (nextUsername && typeof tx.staffUser?.findFirst === 'function') {
        const dup = await tx.staffUser.findFirst({
          where: {
            id: { not: id },
            username: { equals: nextUsername, mode: 'insensitive' },
          },
        });
        if (dup) {
          throw new AppError(
            409,
            'DUPLICATE_USERNAME',
            `Login username "${nextUsername}" is already assigned to ${dup.name}.`
          );
        }
      }

      const user = await tx.staffUser.update({
        where: { id },
        data: {
          ...(nextName !== undefined ? { name: nextName } : {}),
          ...(nextUsername !== undefined ? { username: nextUsername } : {}),
        },
        select: {
          id: true,
          name: true,
          username: true,
          email: true,
          phone: true,
          role: true,
          active: true,
          branchId: true,
          customerId: true,
        },
      });

      const updatedUsername = (user as { username?: string | null }).username ?? null;
      await tx.auditLog.create({
        data: {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'users',
          action: 'USER_NAME_CHANGED',
          summary: `Admin ${actor.name} updated ${user.email}: name "${previousName}" -> "${user.name}"${updatedUsername !== previousUsername ? `, login username "${previousUsername ?? 'none'}" -> "${updatedUsername ?? 'none'}"` : ''}.`,
          oldValue: previousUsername ? `${previousName} (@${previousUsername})` : previousName,
          newValue: updatedUsername ? `${user.name} (@${updatedUsername})` : user.name,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          sessionId: req.authSession?.id,
        },
      });

      return user;
    });

    const savedUsername = (updated as { username?: string | null }).username ?? null;
    res.json({
      ok: true,
      user: updated,
      message: savedUsername
        ? `Saved ${updated.name} (login username: ${savedUsername}).`
        : `Updated user name to ${updated.name}.`,
    });
  } catch (err) {
    next(err);
  }
}

usersRouter.patch('/:id/name', validateBody(updateNameSchema), handleUpdateUserProfile);
usersRouter.patch('/:id', validateBody(updateNameSchema), handleUpdateUserProfile);

usersRouter.patch('/:id/role', validateBody(updateRoleSchema), async (req, res, next) => {
  try {
    const id = String(req.params.id);
    const { role, customerId } = req.body as z.infer<typeof updateRoleSchema>;
    const actor = req.user!;
    const meta = extractRequestMeta(req);

    if (id === actor.sub && role !== Role.ADMIN) {
      throw new AppError(400, 'CANNOT_DEMOTE_SELF', 'You cannot remove your own Director/Admin role.');
    }

    const updated = await prisma.$transaction(async (tx) => {
      const prev = await tx.staffUser.findUniqueOrThrow({ where: { id } });
      const nextCustomerId = role === Role.CLIENT ? customerId ?? prev.customerId ?? null : null;
      if (role === Role.CLIENT && !nextCustomerId) {
        throw new AppError(
          400,
          'CLIENT_CUSTOMER_REQUIRED',
          'Select the linked Customer account for a CLIENT portal user.'
        );
      }
      if (nextCustomerId && typeof tx.customer?.findUnique === 'function') {
        const cust = await tx.customer.findUnique({ where: { id: nextCustomerId } });
        if (!cust || !cust.active) {
          throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Linked customer account does not exist or is inactive.');
        }
      }
      const user = await tx.staffUser.update({
        where: { id },
        data: { role, customerId: nextCustomerId },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          active: true,
          customerId: true,
        },
      });

      if (prev.role !== role) {
        await tx.authSession.updateMany({
          where: { userId: id, revokedAt: null },
          data: { revokedAt: new Date(), revokedReason: 'ADMIN_ROLE_CHANGED' },
        });
      }

      await tx.auditLog.create({
        data: {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'users',
          action: 'USER_ROLE_CHANGED',
          summary: `Admin ${actor.name} changed role for ${user.name} from ${prev.role} to ${role}.`,
          oldValue: prev.role,
          newValue: role,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          sessionId: req.authSession?.id,
        },
      });

      return user;
    });

    res.json({ user: updated });
  } catch (err) {
    next(err);
  }
});

usersRouter.patch('/:id/password', validateBody(resetPasswordSchema), async (req, res, next) => {
  try {
    const id = String(req.params.id);
    const { password } = req.body as z.infer<typeof resetPasswordSchema>;
    const actor = req.user!;
    const meta = extractRequestMeta(req);
    if (password === 'Victoria#2026!') {
      throw new AppError(
        400,
        'WEAK_OR_REUSED_PASSWORD',
        'Choose a unique personal password instead of the default onboarding password.'
      );
    }
    const passwordHash = await hashPassword(password);

    const target = await prisma.$transaction(async (tx) => {
      const existing = await tx.staffUser.findUniqueOrThrow({ where: { id } });
      const updated = await tx.staffUser.update({
        where: { id },
        data: { passwordHash },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
        },
      });

      await tx.authSession.updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt: new Date(), revokedReason: 'ADMIN_PASSWORD_RESET' },
      });

      await tx.auditLog.create({
        data: {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'users',
          action: 'USER_PASSWORD_RESET',
          summary: `Admin ${actor.name} reset password for ${existing.name} (${existing.email}).`,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          sessionId: req.authSession?.id,
        },
      });

      return updated;
    });

    res.json({ ok: true, user: target, message: `Password reset for ${target.name}.` });
  } catch (err) {
    next(err);
  }
});

usersRouter.delete('/:id/pin', async (req, res, next) => {
  try {
    const id = String(req.params.id);
    const actor = req.user!;
    const meta = extractRequestMeta(req);

    const target = await prisma.$transaction(async (tx) => {
      const existing = await tx.staffUser.findUniqueOrThrow({ where: { id } });
      await tx.staffUser.update({
        where: { id },
        data: { pinHash: null, pinUpdatedAt: new Date() },
      });
      await tx.deviceUserTrust.updateMany({
        where: { userId: id },
        data: { pinFailedAttempts: 0, pinBlockedUntilPassword: false },
      });
      await tx.auditLog.create({
        data: {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'auth',
          action: 'AUTH_PIN_RESET',
          summary: `Admin ${actor.name} cleared quick PIN for ${existing.name}.`,
          oldValue: existing.pinHash ? 'PIN_CONFIGURED' : 'NO_PIN',
          newValue: 'PIN_CLEARED_BY_ADMIN',
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          sessionId: req.authSession?.id,
        },
      });
      return existing;
    });

    res.json({ ok: true, message: `Cleared quick PIN for ${target.name}.` });
  } catch (err) {
    next(err);
  }
});

usersRouter.delete('/:id/2fa', async (req, res, next) => {
  try {
    const id = String(req.params.id);
    const actor = req.user!;
    const meta = extractRequestMeta(req);

    const target = await prisma.$transaction(async (tx) => {
      const existing = await tx.staffUser.findUniqueOrThrow({ where: { id } });
      await tx.staffUser.update({
        where: { id },
        data: {
          totpSecretEnc: null,
          totpEnabled: false,
          totpEnrolledAt: null,
          recoveryCodeHashes: [],
        },
      });
      await tx.authSession.updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt: new Date(), revokedReason: 'ADMIN_2FA_RESET' },
      });
      await tx.auditLog.create({
        data: {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'auth',
          action: 'AUTH_2FA_RESET',
          summary: `Admin ${actor.name} reset 2-step authenticator for ${existing.name}. They will set up a new phone on next sign-in.`,
          oldValue: existing.totpEnabled ? '2FA_ENABLED' : '2FA_NOT_SET',
          newValue: '2FA_RESET_BY_ADMIN',
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          sessionId: req.authSession?.id,
        },
      });
      return existing;
    });

    res.json({
      ok: true,
      message: `Reset 2-step login for ${target.name}. They will scan a fresh QR code next time they sign in.`,
    });
  } catch (err) {
    next(err);
  }
});

