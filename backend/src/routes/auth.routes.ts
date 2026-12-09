import type { AuthSession, DeviceUserTrust, Role, StaffUser } from '@prisma/client';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { hashPassword, verifyPassword } from '../lib/password.js';
import { prisma } from '../lib/prisma.js';
import {
  buildDeviceTrustMeta,
  clearAuthCookies,
  createServerSession,
  CSRF_COOKIE_NAME,
  ensureDeviceCookie,
  ensurePreAuthCsrfCookie,
  extractRequestMeta,
  getDeviceHashFromRequest,
  isSameNairobiDay,
  MAX_PIN_FAILURES,
  serializeAuthUser,
  serializeSessionSummary,
  setAuthCookies,
  sha256Hex,
} from '../lib/sessions.js';
import { env } from '../config/env.js';
import { requireAuth, requireAuthAllowLocked } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { validateBody } from '../middleware/validate.js';

export const authRouter = Router();

authRouter.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});

const MAX_LOGIN_ATTEMPTS = 8;
const LOGIN_WINDOW_MS = 10 * 60 * 1000;
const PIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_PIN_RATE_LIMIT = 5;

const failedLoginBuckets = new Map<string, { count: number; resetAt: number }>();
const failedPinBuckets = new Map<string, { count: number; resetAt: number }>();

export function resetLoginRateLimit() {
  failedLoginBuckets.clear();
  failedPinBuckets.clear();
}

function getBucketKey(req: Request, identifier: string): string {
  const { ipAddress } = extractRequestMeta(req);
  return `${ipAddress || 'unknown'}:${identifier.trim().toLowerCase()}`;
}

function recordBucketFailure(
  buckets: Map<string, { count: number; resetAt: number }>,
  key: string,
  windowMs: number
): number {
  const now = Date.now();
  const prev = buckets.get(key);
  const count = prev && prev.resetAt > now ? prev.count + 1 : 1;
  const resetAt = prev && prev.resetAt > now ? prev.resetAt : now + windowMs;
  buckets.set(key, { count, resetAt });
  return count;
}

function isBucketLimited(
  buckets: Map<string, { count: number; resetAt: number }>,
  key: string,
  maxAttempts: number
): boolean {
  const entry = buckets.get(key);
  return Boolean(entry && entry.resetAt > Date.now() && entry.count >= maxAttempts);
}

async function listTrustedDeviceProfiles(deviceHash: string | null) {
  if (!deviceHash || typeof prisma.deviceUserTrust?.findMany !== 'function') return [];
  const trusts = await prisma.deviceUserTrust.findMany({
    where: { deviceHash },
    include: {
      user: {
        select: {
          id: true,
          name: true,
          role: true,
          active: true,
          pinHash: true,
          pinUpdatedAt: true,
        },
      },
    },
    orderBy: { updatedAt: 'desc' },
  });

  return trusts
    .filter((t) => t.user.active)
    .map((t) => ({
      id: t.user.id,
      name: t.user.name,
      role: t.user.role,
      ...buildDeviceTrustMeta(t.user, t),
    }));
}

async function verifyDevicePinOrThrow(params: {
  req: Request;
  user: StaffUser;
  trust: DeviceUserTrust | null;
  pin: string;
  contextLabel: string;
}): Promise<DeviceUserTrust> {
  const { req, user, trust, pin, contextLabel } = params;
  const meta = extractRequestMeta(req);
  const pinBucketKey = getBucketKey(req, `pin:${user.id}`);

  if (!user.pinHash) {
    throw new AppError(400, 'PIN_NOT_SET', 'No PIN is configured for this account. Unlock with password.');
  }
  if (!trust) {
    await prisma.auditLog.create({
      data: {
        actorId: user.id,
        actorRole: user.role,
        actorName: user.name,
        module: 'auth',
        action: 'AUTH_PIN_FAILED',
        summary: `${contextLabel} rejected for ${user.name}: device has no prior password sign-in.`,
        oldValue: 'UNTRUSTED_DEVICE',
        newValue: 'PASSWORD_REQUIRED',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      },
    });
    throw new AppError(
      403,
      'DEVICE_NOT_TRUSTED',
      'Sign in with your password on this device first before using a PIN.'
    );
  }
  if (trust.pinBlockedUntilPassword) {
    throw new AppError(
      403,
      'PIN_LOCKED_REQUIRE_PASSWORD',
      'PIN locked after 5 failed attempts. Sign in with your password.'
    );
  }
  if (!isSameNairobiDay(trust.lastPasswordAuthAt)) {
    throw new AppError(
      403,
      'DAILY_PASSWORD_REQUIRED',
      'Start-of-day password verification required before using your PIN today.'
    );
  }
  if (isBucketLimited(failedPinBuckets, pinBucketKey, MAX_PIN_RATE_LIMIT)) {
    throw new AppError(
      429,
      'TOO_MANY_PIN_ATTEMPTS',
      'Too many PIN attempts. Use your password or wait 15 minutes.'
    );
  }

  const valid = await verifyPassword(pin, user.pinHash);
  if (!valid) {
    recordBucketFailure(failedPinBuckets, pinBucketKey, PIN_WINDOW_MS);
    const nextFailures = trust.pinFailedAttempts + 1;
    const blocked = nextFailures >= MAX_PIN_FAILURES;

    await prisma.deviceUserTrust.update({
      where: { id: trust.id },
      data: {
        pinFailedAttempts: nextFailures,
        pinBlockedUntilPassword: blocked,
        lastPinFailedAt: new Date(),
      },
    });

    await prisma.auditLog.create({
      data: {
        actorId: user.id,
        actorRole: user.role,
        actorName: user.name,
        module: 'auth',
        action: 'AUTH_PIN_FAILED',
        summary: blocked
          ? `${user.name} reached ${MAX_PIN_FAILURES} failed PIN attempts during ${contextLabel}; password now required.`
          : `Failed PIN attempt (${nextFailures}/${MAX_PIN_FAILURES}) for ${user.name} during ${contextLabel}.`,
        oldValue: `Failures: ${trust.pinFailedAttempts}`,
        newValue: blocked ? 'BLOCKED_UNTIL_PASSWORD' : `Failures: ${nextFailures}`,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        sessionId: req.authSession?.id,
      },
    });

    if (blocked) {
      throw new AppError(
        403,
        'PIN_LOCKED_REQUIRE_PASSWORD',
        '5 failed PIN attempts reached. Enter your account password to unlock.'
      );
    }

    throw new AppError(
      401,
      'INVALID_PIN',
      `Incorrect PIN. ${MAX_PIN_FAILURES - nextFailures} attempt(s) remaining before password is required.`,
      { attemptsRemaining: MAX_PIN_FAILURES - nextFailures }
    );
  }

  failedPinBuckets.delete(pinBucketKey);
  if (trust.pinFailedAttempts > 0) {
    return prisma.deviceUserTrust.update({
      where: { id: trust.id },
      data: { pinFailedAttempts: 0, lastPinFailedAt: null },
    });
  }
  return trust;
}

const loginSchema = z.object({
  email: z.string().email('Enter a valid work email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

const lockSchema = z.object({
  reason: z.enum(['manual', 'idle']).optional(),
});

const unlockSchema = z.object({
  method: z.enum(['password', 'pin']),
  credential: z.string().min(4, 'Enter your PIN or password').max(128),
});

const pinSwitchSchema = z.object({
  userId: z.string().min(1),
  pin: z.string().regex(/^\d{4,6}$/, 'PIN must be 4 to 6 digits'),
});

const updatePinSchema = z.object({
  currentPassword: z.string().min(6, 'Confirm your current password'),
  newPin: z
    .string()
    .regex(/^\d{4,6}$/, 'PIN must be 4 to 6 numeric digits')
    .nullable(),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(6, 'Enter your current password'),
  newPassword: z.string().min(8, 'New password must be at least 8 characters'),
});

authRouter.get('/csrf', (req, res) => {
  const csrfToken = ensurePreAuthCsrfCookie(req, res);
  res.json({ csrfToken });
});

authRouter.get('/device-profiles', async (req, res, next) => {
  try {
    const csrfToken = ensurePreAuthCsrfCookie(req, res);
    const deviceHash = getDeviceHashFromRequest(req);
    const profiles = await listTrustedDeviceProfiles(deviceHash);
    res.json({ profiles, csrfToken });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/login', validateBody(loginSchema), async (req, res, next) => {
  try {
    const { email, password } = req.body as z.infer<typeof loginSchema>;
    const normalizedEmail = email.trim().toLowerCase();
    const bucketKey = getBucketKey(req, normalizedEmail);
    const meta = extractRequestMeta(req);

    if (isBucketLimited(failedLoginBuckets, bucketKey, MAX_LOGIN_ATTEMPTS)) {
      await prisma.auditLog.create({
        data: {
          actorId: null,
          actorRole: null,
          actorName: normalizedEmail,
          module: 'auth',
          action: 'AUTH_LOGIN_FAILED',
          summary: `Blocked login for ${normalizedEmail}: too many failed password attempts.`,
          newValue: 'RATE_LIMITED',
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });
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
      recordBucketFailure(failedLoginBuckets, bucketKey, LOGIN_WINDOW_MS);
      await prisma.auditLog.create({
        data: {
          actorId: user?.id ?? null,
          actorRole: user?.role ?? null,
          actorName: user?.name ?? normalizedEmail,
          module: 'auth',
          action: 'AUTH_LOGIN_FAILED',
          summary: `Failed sign-in for ${normalizedEmail} (${!user ? 'unknown email' : 'suspended account'}).`,
          newValue: !user ? 'UNKNOWN_EMAIL' : 'INACTIVE_ACCOUNT',
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email, password, or inactive account.');
    }

    const matches = await verifyPassword(password, user.passwordHash);
    if (!matches) {
      recordBucketFailure(failedLoginBuckets, bucketKey, LOGIN_WINDOW_MS);
      await prisma.auditLog.create({
        data: {
          actorId: user.id,
          actorRole: user.role,
          actorName: user.name,
          module: 'auth',
          action: 'AUTH_LOGIN_FAILED',
          summary: `Failed password attempt for ${user.name} (${normalizedEmail}).`,
          newValue: 'WRONG_PASSWORD',
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email, password, or inactive account.');
    }

    failedLoginBuckets.delete(bucketKey);

    const existingRawToken = req.cookies?.[env.COOKIE_NAME];
    const existingSession =
      typeof existingRawToken === 'string' && existingRawToken.length > 0 && typeof prisma.authSession?.findUnique === 'function'
        ? await prisma.authSession.findUnique({
            where: { tokenHash: sha256Hex(existingRawToken) },
            include: { user: { select: { id: true, name: true, role: true } } },
          })
        : null;

    const { deviceHash } = ensureDeviceCookie(req, res);
    const now = new Date();

    const { session, rawSessionToken, rawCsrfToken, trust } = await prisma.$transaction(
      async (tx) => {
        if (existingSession && !existingSession.revokedAt) {
          const isUserChange = existingSession.userId !== user.id;
          await tx.authSession.update({
            where: { id: existingSession.id },
            data: {
              revokedAt: now,
              revokedReason: isUserChange ? 'SWITCH_USER' : 'NEW_LOGIN',
            },
          });

          if (isUserChange) {
            await tx.auditLog.create({
              data: {
                actorId: existingSession.user.id,
                actorRole: existingSession.user.role,
                actorName: existingSession.user.name,
                module: 'auth',
                action: 'AUTH_SWITCH_USER',
                summary: `Switched active browser session from ${existingSession.user.name} to ${user.name}.`,
                oldValue: existingSession.user.name,
                newValue: user.name,
                ipAddress: meta.ipAddress,
                userAgent: meta.userAgent,
                sessionId: existingSession.id,
              },
            });
          }
        }

        const upsertedTrust =
          typeof tx.deviceUserTrust?.upsert === 'function'
            ? await tx.deviceUserTrust.upsert({
                where: { deviceHash_userId: { deviceHash, userId: user.id } },
                create: {
                  deviceHash,
                  userId: user.id,
                  lastPasswordAuthAt: now,
                  pinFailedAttempts: 0,
                  pinBlockedUntilPassword: false,
                },
                update: {
                  lastPasswordAuthAt: now,
                  pinFailedAttempts: 0,
                  pinBlockedUntilPassword: false,
                  lastPinFailedAt: null,
                },
              })
            : null;

        await tx.staffUser.update({
          where: { id: user.id },
          data: { lastLoginAt: now },
        });

        const created = await createServerSession(tx, {
          userId: user.id,
          deviceHash,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });

        await tx.auditLog.create({
          data: {
            actorId: user.id,
            actorRole: user.role,
            actorName: user.name,
            module: 'auth',
            action: 'AUTH_LOGIN',
            summary: `${user.name} (${user.role}) signed in with password.`,
            newValue: 'ACTIVE_SESSION',
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            sessionId: created.session.id,
          },
        });

        return { ...created, trust: upsertedTrust };
      }
    );

    setAuthCookies(res, rawSessionToken, rawCsrfToken);
    const trustedProfiles = await listTrustedDeviceProfiles(deviceHash);

    res.json({
      user: serializeAuthUser(user, { usingDefaultPassword: password === 'Victoria#2026!' }),
      session: serializeSessionSummary(session),
      trustMeta: buildDeviceTrustMeta(user, trust),
      trustedProfiles,
      csrfToken: rawCsrfToken,
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/logout', async (req, res, next) => {
  try {
    const rawToken = req.cookies?.[env.COOKIE_NAME];
    const meta = extractRequestMeta(req);

    if (typeof rawToken === 'string' && rawToken.length > 0 && typeof prisma.authSession?.findUnique === 'function') {
      const session = await prisma.authSession.findUnique({
        where: { tokenHash: sha256Hex(rawToken) },
        include: { user: { select: { id: true, name: true, role: true } } },
      });

      if (session && !session.revokedAt) {
        await prisma.$transaction([
          prisma.authSession.update({
            where: { id: session.id },
            data: { revokedAt: new Date(), revokedReason: 'LOGOUT' },
          }),
          prisma.auditLog.create({
            data: {
              actorId: session.user.id,
              actorRole: session.user.role,
              actorName: session.user.name,
              module: 'auth',
              action: 'AUTH_LOGOUT',
              summary: `${session.user.name} logged out cleanly.`,
              oldValue: 'ACTIVE',
              newValue: 'REVOKED_LOGOUT',
              ipAddress: meta.ipAddress,
              userAgent: meta.userAgent,
              sessionId: session.id,
            },
          }),
        ]);
      }
    }

    clearAuthCookies(res);
    const csrfToken = ensurePreAuthCsrfCookie(req, res);
    res.json({ ok: true, message: 'Signed out cleanly.', csrfToken });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/switch-user', requireAuthAllowLocked, async (req, res, next) => {
  try {
    const actor = req.user!;
    const activeSession = req.authSession!;
    const meta = extractRequestMeta(req);
    const deviceHash = getDeviceHashFromRequest(req) ?? activeSession.deviceHash;

    await prisma.$transaction([
      prisma.authSession.update({
        where: { id: activeSession.id },
        data: { revokedAt: new Date(), revokedReason: 'SWITCH_USER' },
      }),
      prisma.auditLog.create({
        data: {
          actorId: actor.sub,
          actorRole: actor.role,
          actorName: actor.name,
          module: 'auth',
          action: 'AUTH_SWITCH_USER',
          summary: `${actor.name} closed session to switch user.`,
          oldValue: actor.name,
          newValue: 'PENDING_SWITCH',
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          sessionId: activeSession.id,
        },
      }),
    ]);

    clearAuthCookies(res);
    const csrfToken = ensurePreAuthCsrfCookie(req, res);
    const profiles = await listTrustedDeviceProfiles(deviceHash);

    res.json({ ok: true, profiles, csrfToken });
  } catch (err) {
    next(err);
  }
});

authRouter.get('/me', requireAuthAllowLocked, async (req, res, next) => {
  try {
    const authUser = req.user!;
    const sessionCtx = req.authSession!;
    const user = await prisma.staffUser.findUnique({
      where: { id: authUser.sub },
      include: { branch: true },
    });

    if (!user || !user.active) {
      clearAuthCookies(res);
      throw new AppError(401, 'SESSION_INVALID', 'User account is missing or suspended.');
    }

    const deviceHash = getDeviceHashFromRequest(req) ?? sessionCtx.deviceHash;
    const trust =
      deviceHash && typeof prisma.deviceUserTrust?.findUnique === 'function'
        ? await prisma.deviceUserTrust.findUnique({
            where: { deviceHash_userId: { deviceHash, userId: user.id } },
          })
        : null;

    const trustedProfiles = await listTrustedDeviceProfiles(deviceHash);
    const csrfToken =
      typeof req.cookies?.[CSRF_COOKIE_NAME] === 'string'
        ? req.cookies[CSRF_COOKIE_NAME]
        : ensurePreAuthCsrfCookie(req, res);

    res.json({
      user: serializeAuthUser(user),
      session: serializeSessionSummary(sessionCtx as unknown as AuthSession),
      trustMeta: buildDeviceTrustMeta(user, trust),
      trustedProfiles,
      csrfToken,
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/activity', requireAuth, async (req, res, next) => {
  try {
    const sessionCtx = req.authSession!;
    const now = new Date();
    const updated = await prisma.authSession.update({
      where: { id: sessionCtx.id },
      data: { lastActivityAt: now },
    });
    res.json({ ok: true, lastActivityAt: updated.lastActivityAt.toISOString() });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/lock', requireAuthAllowLocked, validateBody(lockSchema), async (req, res, next) => {
  try {
    const actor = req.user!;
    const sessionCtx = req.authSession!;
    const { reason } = req.body as z.infer<typeof lockSchema>;
    const lockedReason = reason === 'idle' ? 'IDLE_TIMEOUT' : 'MANUAL';
    const meta = extractRequestMeta(req);
    const now = new Date();

    let updated: AuthSession;
    if (sessionCtx.isLocked) {
      updated = sessionCtx as unknown as AuthSession;
    } else {
      updated = await prisma.$transaction(async (tx) => {
        const saved = await tx.authSession.update({
          where: { id: sessionCtx.id },
          data: {
            isLocked: true,
            lockedAt: now,
            lockedReason,
          },
        });

        await tx.auditLog.create({
          data: {
            actorId: actor.sub,
            actorRole: actor.role,
            actorName: actor.name,
            module: 'auth',
            action: 'AUTH_LOCK',
            summary:
              lockedReason === 'IDLE_TIMEOUT'
                ? `${actor.name} session locked automatically after 5 idle minutes.`
                : `${actor.name} locked the screen manually.`,
            oldValue: 'UNLOCKED',
            newValue: lockedReason,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            sessionId: sessionCtx.id,
          },
        });

        return saved;
      });
    }

    res.json({ ok: true, session: serializeSessionSummary(updated) });
  } catch (err) {
    next(err);
  }
});

authRouter.post(
  '/unlock',
  requireAuthAllowLocked,
  validateBody(unlockSchema),
  async (req, res, next) => {
    try {
      const actor = req.user!;
      const sessionCtx = req.authSession!;
      const { method, credential } = req.body as z.infer<typeof unlockSchema>;
      const meta = extractRequestMeta(req);
      const user = await prisma.staffUser.findUniqueOrThrow({
        where: { id: actor.sub },
        include: { branch: true },
      });

      const deviceHash = getDeviceHashFromRequest(req) ?? sessionCtx.deviceHash;
      const existingTrust =
        deviceHash && typeof prisma.deviceUserTrust?.findUnique === 'function'
          ? await prisma.deviceUserTrust.findUnique({
              where: { deviceHash_userId: { deviceHash, userId: user.id } },
            })
          : null;

      let updatedTrust = existingTrust;
      const now = new Date();

      if (method === 'password') {
        const bucketKey = getBucketKey(req, `unlock-pwd:${user.id}`);
        if (isBucketLimited(failedLoginBuckets, bucketKey, MAX_LOGIN_ATTEMPTS)) {
          throw new AppError(
            429,
            'TOO_MANY_ATTEMPTS',
            'Too many failed password unlock attempts. Wait 10 minutes.'
          );
        }

        const matches = await verifyPassword(credential, user.passwordHash);
        if (!matches) {
          recordBucketFailure(failedLoginBuckets, bucketKey, LOGIN_WINDOW_MS);
          await prisma.auditLog.create({
            data: {
              actorId: user.id,
              actorRole: user.role,
              actorName: user.name,
              module: 'auth',
              action: 'AUTH_LOGIN_FAILED',
              summary: `Failed password unlock attempt for ${user.name}.`,
              oldValue: 'LOCKED',
              newValue: 'UNLOCK_PASSWORD_FAILED',
              ipAddress: meta.ipAddress,
              userAgent: meta.userAgent,
              sessionId: sessionCtx.id,
            },
          });
          throw new AppError(401, 'INVALID_CREDENTIALS', 'Incorrect password.');
        }

        failedLoginBuckets.delete(bucketKey);
        const ensured = ensureDeviceCookie(req, res);
        updatedTrust = await prisma.deviceUserTrust.upsert({
          where: { deviceHash_userId: { deviceHash: ensured.deviceHash, userId: user.id } },
          create: {
            deviceHash: ensured.deviceHash,
            userId: user.id,
            lastPasswordAuthAt: now,
            pinFailedAttempts: 0,
            pinBlockedUntilPassword: false,
          },
          update: {
            lastPasswordAuthAt: now,
            pinFailedAttempts: 0,
            pinBlockedUntilPassword: false,
            lastPinFailedAt: null,
          },
        });
      } else {
        if (!/^\d{4,6}$/.test(credential)) {
          throw new AppError(400, 'INVALID_PIN_FORMAT', 'PIN must be 4 to 6 digits.');
        }
        updatedTrust = await verifyDevicePinOrThrow({
          req,
          user,
          trust: existingTrust,
          pin: credential,
          contextLabel: 'session unlock',
        });
      }

      const unlocked = await prisma.$transaction(async (tx) => {
        const saved = await tx.authSession.update({
          where: { id: sessionCtx.id },
          data: {
            isLocked: false,
            lockedAt: null,
            lockedReason: null,
            lastActivityAt: now,
          },
        });

        await tx.auditLog.create({
          data: {
            actorId: user.id,
            actorRole: user.role,
            actorName: user.name,
            module: 'auth',
            action: 'AUTH_UNLOCK',
            summary: `${user.name} unlocked session using ${method.toUpperCase()}.`,
            oldValue: sessionCtx.lockedReason ?? 'LOCKED',
            newValue: `UNLOCKED_${method.toUpperCase()}`,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            sessionId: sessionCtx.id,
          },
        });

        return saved;
      });

      res.json({
        ok: true,
        user: serializeAuthUser(user),
        session: serializeSessionSummary(unlocked),
        trustMeta: buildDeviceTrustMeta(user, updatedTrust),
      });
    } catch (err) {
      next(err);
    }
  }
);

authRouter.post('/pin-switch', validateBody(pinSwitchSchema), async (req, res, next) => {
  try {
    const { userId, pin } = req.body as z.infer<typeof pinSwitchSchema>;
    const meta = extractRequestMeta(req);
    const deviceHash = getDeviceHashFromRequest(req);

    if (!deviceHash) {
      await prisma.auditLog.create({
        data: {
          actorId: null,
          actorRole: null,
          actorName: userId,
          module: 'auth',
          action: 'AUTH_PIN_FAILED',
          summary: 'PIN quick switch rejected: no trusted device cookie on this browser.',
          newValue: 'UNTRUSTED_DEVICE',
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });
      throw new AppError(
        403,
        'DEVICE_NOT_TRUSTED',
        'Sign in with your email and password on this device first before using quick PIN switch.'
      );
    }

    const user = await prisma.staffUser.findUnique({
      where: { id: userId },
      include: { branch: true },
    });

    if (!user || !user.active) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Account not found or suspended.');
    }

    const trust = await prisma.deviceUserTrust.findUnique({
      where: { deviceHash_userId: { deviceHash, userId: user.id } },
    });

    const verifiedTrust = await verifyDevicePinOrThrow({
      req,
      user,
      trust,
      pin,
      contextLabel: 'PIN quick-switch',
    });

    const existingRawToken = req.cookies?.[env.COOKIE_NAME];
    const existingSession =
      typeof existingRawToken === 'string' && existingRawToken.length > 0
        ? await prisma.authSession.findUnique({
            where: { tokenHash: sha256Hex(existingRawToken) },
            include: { user: { select: { id: true, name: true, role: true } } },
          })
        : null;

    const now = new Date();
    const { session, rawSessionToken, rawCsrfToken } = await prisma.$transaction(async (tx) => {
      if (existingSession && !existingSession.revokedAt) {
        await tx.authSession.update({
          where: { id: existingSession.id },
          data: { revokedAt: now, revokedReason: 'SWITCH_USER' },
        });
      }

      await tx.staffUser.update({
        where: { id: user.id },
        data: { lastLoginAt: now },
      });

      const created = await createServerSession(tx, {
        userId: user.id,
        deviceHash,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      await tx.auditLog.create({
        data: {
          actorId: user.id,
          actorRole: user.role,
          actorName: user.name,
          module: 'auth',
          action: 'AUTH_SWITCH_USER',
          summary: existingSession
            ? `PIN quick-switch from ${existingSession.user.name} to ${user.name}.`
            : `${user.name} signed in via device quick PIN.`,
          oldValue: existingSession?.user.name ?? 'NONE',
          newValue: user.name,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          sessionId: created.session.id,
        },
      });

      return created;
    });

    setAuthCookies(res, rawSessionToken, rawCsrfToken);
    const trustedProfiles = await listTrustedDeviceProfiles(deviceHash);

    res.json({
      user: serializeAuthUser(user),
      session: serializeSessionSummary(session),
      trustMeta: buildDeviceTrustMeta(user, verifiedTrust),
      trustedProfiles,
      csrfToken: rawCsrfToken,
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/pin', requireAuth, validateBody(updatePinSchema), async (req, res, next) => {
  try {
    const authUser = req.user!;
    const sessionCtx = req.authSession!;
    const { currentPassword, newPin } = req.body as z.infer<typeof updatePinSchema>;
    const meta = extractRequestMeta(req);

    const user = await prisma.staffUser.findUniqueOrThrow({
      where: { id: authUser.sub },
    });

    const validPwd = await verifyPassword(currentPassword, user.passwordHash);
    if (!validPwd) {
      await prisma.auditLog.create({
        data: {
          actorId: user.id,
          actorRole: user.role,
          actorName: user.name,
          module: 'auth',
          action: 'AUTH_PIN_FAILED',
          summary: `${user.name} entered an incorrect password when updating quick PIN.`,
          newValue: 'PASSWORD_CONFIRM_FAILED',
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          sessionId: sessionCtx.id,
        },
      });
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Current password is incorrect.');
    }

    const hadPin = Boolean(user.pinHash);
    const nextPinHash = newPin ? await hashPassword(newPin) : null;
    const { deviceHash } = ensureDeviceCookie(req, res);
    const now = new Date();

    const { updatedUser, updatedTrust } = await prisma.$transaction(async (tx) => {
      const savedUser = await tx.staffUser.update({
        where: { id: user.id },
        data: {
          pinHash: nextPinHash,
          pinUpdatedAt: now,
        },
      });

      const savedTrust = await tx.deviceUserTrust.upsert({
        where: { deviceHash_userId: { deviceHash, userId: user.id } },
        create: {
          deviceHash,
          userId: user.id,
          lastPasswordAuthAt: now,
          pinFailedAttempts: 0,
          pinBlockedUntilPassword: false,
        },
        update: {
          lastPasswordAuthAt: now,
          pinFailedAttempts: 0,
          pinBlockedUntilPassword: false,
          lastPinFailedAt: null,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: user.id,
          actorRole: user.role,
          actorName: user.name,
          module: 'auth',
          action: nextPinHash ? (hadPin ? 'AUTH_PIN_RESET' : 'AUTH_PIN_SET') : 'AUTH_PIN_RESET',
          summary: nextPinHash
            ? `${user.name} ${hadPin ? 'reset' : 'set'} their quick-switch PIN.`
            : `${user.name} removed their quick-switch PIN.`,
          oldValue: hadPin ? 'PIN_CONFIGURED' : 'NO_PIN',
          newValue: nextPinHash ? 'PIN_CONFIGURED' : 'PIN_CLEARED',
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          sessionId: sessionCtx.id,
        },
      });

      return { updatedUser: savedUser, updatedTrust: savedTrust };
    });

    res.json({
      ok: true,
      trustMeta: buildDeviceTrustMeta(updatedUser, updatedTrust),
      message: nextPinHash ? 'Quick PIN saved.' : 'Quick PIN cleared.',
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
      const sessionCtx = req.authSession!;
      const { currentPassword, newPassword } = req.body as z.infer<typeof changePasswordSchema>;
      const meta = extractRequestMeta(req);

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
      const now = new Date();
      const deviceHash = getDeviceHashFromRequest(req);

      await prisma.$transaction(async (tx) => {
        await tx.staffUser.update({
          where: { id: user.id },
          data: { passwordHash },
        });

        // Revoke any other active sessions belonging to this user
        await tx.authSession.updateMany({
          where: {
            userId: user.id,
            id: { not: sessionCtx.id },
            revokedAt: null,
          },
          data: { revokedAt: now, revokedReason: 'PASSWORD_CHANGED' },
        });

        if (deviceHash) {
          await tx.deviceUserTrust.upsert({
            where: { deviceHash_userId: { deviceHash, userId: user.id } },
            create: {
              deviceHash,
              userId: user.id,
              lastPasswordAuthAt: now,
              pinFailedAttempts: 0,
              pinBlockedUntilPassword: false,
            },
            update: {
              lastPasswordAuthAt: now,
              pinFailedAttempts: 0,
              pinBlockedUntilPassword: false,
              lastPinFailedAt: null,
            },
          });
        }

        await tx.auditLog.create({
          data: {
            actorId: user.id,
            actorRole: user.role,
            actorName: user.name,
            module: 'auth',
            action: 'PASSWORD_CHANGED',
            summary: `${user.name} updated their account password.`,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            sessionId: sessionCtx.id,
          },
        });
      });

      res.json({ ok: true, message: 'Password updated cleanly.' });
    } catch (err) {
      next(err);
    }
  }
);
