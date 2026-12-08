import { Router } from 'express';
import { z } from 'zod';
import { clearSessionCookie, setSessionCookie, signAuthToken } from '../lib/jwt.js';
import { hashPassword, verifyPassword } from '../lib/password.js';
import { prisma } from '../lib/prisma.js';
import { ROLE_CAPABILITIES } from '../lib/rbac.js';
import { requireAuth } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { validateBody } from '../middleware/validate.js';

export const authRouter = Router();

authRouter.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});

const MAX_LOGIN_ATTEMPTS = 8;
const LOGIN_WINDOW_MS = 10 * 60 * 1000;
const failedLoginBuckets = new Map<string, { count: number; resetAt: number }>();

export function resetLoginRateLimit() {
  failedLoginBuckets.clear();
}

function getLoginBucketKey(req: { ip?: string }, email: string): string {
  return `${req.ip || 'unknown'}:${email.trim().toLowerCase()}`;
}

const loginSchema = z.object({
  email: z.string().email('Enter a valid work email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

authRouter.post('/login', validateBody(loginSchema), async (req, res, next) => {
  try {
    const { email, password } = req.body as z.infer<typeof loginSchema>;
    const normalizedEmail = email.trim().toLowerCase();
    const bucketKey = getLoginBucketKey(req, normalizedEmail);
    const now = Date.now();
    const bucket = failedLoginBuckets.get(bucketKey);

    if (bucket && bucket.resetAt > now && bucket.count >= MAX_LOGIN_ATTEMPTS) {
      throw new AppError(
        429,
        'TOO_MANY_ATTEMPTS',
        'Too many failed login attempts. Wait 10 minutes or contact an Administrator.'
      );
    }

    const user = await prisma.staffUser.findUnique({
      where: { email: normalizedEmail },
      include: { branch: true },
    });

    if (!user || !user.active) {
      failedLoginBuckets.set(bucketKey, {
        count: (bucket && bucket.resetAt > now ? bucket.count : 0) + 1,
        resetAt: bucket && bucket.resetAt > now ? bucket.resetAt : now + LOGIN_WINDOW_MS,
      });
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email, password, or inactive account.');
    }

    const matches = await verifyPassword(password, user.passwordHash);
    if (!matches) {
      failedLoginBuckets.set(bucketKey, {
        count: (bucket && bucket.resetAt > now ? bucket.count : 0) + 1,
        resetAt: bucket && bucket.resetAt > now ? bucket.resetAt : now + LOGIN_WINDOW_MS,
      });
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email, password, or inactive account.');
    }

    failedLoginBuckets.delete(bucketKey);

    const token = signAuthToken({
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      branchId: user.branchId,
    });

    await prisma.$transaction([
      prisma.staffUser.update({
        where: { id: user.id },
        data: { lastLoginAt: new Date() },
      }),
      prisma.auditLog.create({
        data: {
          actorId: user.id,
          actorRole: user.role,
          actorName: user.name,
          module: 'auth',
          action: 'USER_LOGIN',
          summary: `${user.name} (${user.role}) signed in.`,
        },
      }),
    ]);

    setSessionCookie(res, token);

    res.json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        role: user.role,
        branch: {
          id: user.branch.id,
          code: user.branch.code,
          name: user.branch.name,
          city: user.branch.city,
        },
        capabilities: ROLE_CAPABILITIES[user.role],
        usingDefaultPassword: password === 'Victoria#2026!',
      },
      token,
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/logout', (_req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true, message: 'Signed out cleanly.' });
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(6, 'Enter your current password'),
  newPassword: z.string().min(8, 'New password must be at least 8 characters'),
});

authRouter.get('/me', requireAuth, async (req, res, next) => {
  try {
    const authUser = req.user!;
    const user = await prisma.staffUser.findUnique({
      where: { id: authUser.sub },
      include: { branch: true },
    });

    if (!user || !user.active) {
      throw new AppError(401, 'SESSION_INVALID', 'User account is missing or suspended.');
    }

    res.json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        role: user.role,
        branch: {
          id: user.branch.id,
          code: user.branch.code,
          name: user.branch.name,
          city: user.branch.city,
        },
        capabilities: ROLE_CAPABILITIES[user.role],
      },
    });
  } catch (err) {
    next(err);
  }
});

authRouter.patch(
  '/password',
  requireAuth,
  validateBody(changePasswordSchema),
  async (req, res, next) => {
    try {
      const authUser = req.user!;
      const { currentPassword, newPassword } = req.body as z.infer<typeof changePasswordSchema>;

      const user = await prisma.staffUser.findUnique({
        where: { id: authUser.sub },
      });
      if (!user || !user.active) {
        throw new AppError(401, 'SESSION_INVALID', 'User account is missing or suspended.');
      }

      const validCurrent = await verifyPassword(currentPassword, user.passwordHash);
      if (!validCurrent) {
        throw new AppError(401, 'INVALID_CREDENTIALS', 'Current password is incorrect.');
      }

      if (newPassword === currentPassword || newPassword === 'Victoria#2026!') {
        throw new AppError(
          400,
          'WEAK_OR_REUSED_PASSWORD',
          'Choose a new unique password instead of the default onboarding password.'
        );
      }

      const passwordHash = await hashPassword(newPassword);

      await prisma.$transaction([
        prisma.staffUser.update({
          where: { id: user.id },
          data: { passwordHash },
        }),
        prisma.auditLog.create({
          data: {
            actorId: user.id,
            actorRole: user.role,
            actorName: user.name,
            module: 'auth',
            action: 'PASSWORD_CHANGED',
            summary: `${user.name} updated their account password.`,
          },
        }),
      ]);

      res.json({ ok: true, message: 'Password updated cleanly.' });
    } catch (err) {
      next(err);
    }
  }
);

