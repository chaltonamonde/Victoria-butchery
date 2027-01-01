import type { AuthSession, DeviceUserTrust, Role, StaffUser } from '@prisma/client';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { hashPassword, strongPasswordSchema, verifyPassword } from '../lib/password.js';
import { prisma } from '../lib/prisma.js';
import {
  buildDeviceTrustMeta,
  clearAuthCookies,
  createServerSession,
  CSRF_COOKIE_NAME,
  ensureDeviceCookie,
  ensurePreAuthCsrfCookie,
  extractRequestMeta,
  generateOpaqueSecret,
  getDeviceHashFromRequest,
  isDefaultSeedPassword,
  isSameNairobiDay,
  MAX_PIN_FAILURES,
  serializeAuthUser,
  serializeSessionSummary,
  setAuthCookies,
  sha256Hex,
} from '../lib/sessions.js';
import {
  buildOtpAuthUri,
  consumeRecoveryCode,
  decryptTotpSecret,
  encryptTotpSecret,
  formatManualTotpKey,
  generateQrDataUrl,
  generateRecoveryCodes,
  generateTotpSecret,
  MFA_CHALLENGE_TTL_MS,
  MFA_MAX_CHALLENGE_ATTEMPTS,
  shouldRequireMfaForUser,
  verifyTotpCode,
} from '../lib/totp.js';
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
const MAX_IP_LOGIN_ATTEMPTS = 40;
const LOGIN_WINDOW_MS = 10 * 60 * 1000;
const PIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_PIN_RATE_LIMIT = 5;

const failedLoginBuckets = new Map<string, { count: number; resetAt: number }>();
const failedAccountBuckets = new Map<string, { count: number; resetAt: number }>();
const failedIpBuckets = new Map<string, { count: number; resetAt: number }>();
const failedPinBuckets = new Map<string, { count: number; resetAt: number }>();

export function resetLoginRateLimit() {
  failedLoginBuckets.clear();
  failedAccountBuckets.clear();
  failedIpBuckets.clear();
  failedPinBuckets.clear();
}

function getBucketKey(req: Request, identifier: string): string {
  const { ipAddress } = extractRequestMeta(req);
  return `${ipAddress || 'unknown'}:${identifier.trim().toLowerCase()}`;
}

async function recordBucketFailure(
  buckets: Map<string, { count: number; resetAt: number }>,
  bucketPrefix: string,
  key: string,
  windowMs: number
): Promise<number> {
  const fullKey = `${bucketPrefix}:${key}`;
  const now = Date.now();
  const prev = buckets.get(key);
  const count = prev && prev.resetAt > now ? prev.count + 1 : 1;
  const resetAt = prev && prev.resetAt > now ? prev.resetAt : now + windowMs;
  buckets.set(key, { count, resetAt });

  if (
    typeof prisma.$queryRaw === 'function' &&
    typeof prisma.rateLimitBucket?.findUnique === 'function'
  ) {
    try {
      const nextReset = new Date(now + windowMs);
      const rows = await prisma.$queryRaw<Array<{ count: number }>>`
        INSERT INTO "RateLimitBucket" ("key", "count", "resetAt", "updatedAt")
        VALUES (${fullKey}, 1, ${nextReset}, NOW())
        ON CONFLICT ("key") DO UPDATE SET
          "count" = CASE WHEN "RateLimitBucket"."resetAt" <= NOW() THEN 1 ELSE "RateLimitBucket"."count" + 1 END,
          "resetAt" = CASE WHEN "RateLimitBucket"."resetAt" <= NOW() THEN ${nextReset} ELSE "RateLimitBucket"."resetAt" END,
          "updatedAt" = NOW()
        RETURNING "count"
      `;
      if (rows?.[0]?.count) {
        return Number(rows[0].count);
      }
    } catch {
      // Fall back to process-local counter if DB bucket table is unavailable
    }
  }
  return count;
}

async function isBucketLimited(
  buckets: Map<string, { count: number; resetAt: number }>,
  bucketPrefix: string,
  key: string,
  maxAttempts: number
): Promise<boolean> {
  const entry = buckets.get(key);
  if (entry && entry.resetAt > Date.now() && entry.count >= maxAttempts) {
    return true;
  }
  if (typeof prisma.rateLimitBucket?.findUnique === 'function') {
    try {
      const row = await prisma.rateLimitBucket.findUnique({
        where: { key: `${bucketPrefix}:${key}` },
      });
      if (row && row.resetAt.getTime() > Date.now() && row.count >= maxAttempts) {
        return true;
      }
    } catch {
      // Ignore DB read failure and fall back to memory bucket
    }
  }
  return false;
}

async function clearBucket(
  buckets: Map<string, { count: number; resetAt: number }>,
  bucketPrefix: string,
  key: string
): Promise<void> {
  buckets.delete(key);
  if (typeof prisma.rateLimitBucket?.deleteMany === 'function') {
    try {
      await prisma.rateLimitBucket.deleteMany({
        where: { key: `${bucketPrefix}:${key}` },
      });
    } catch {
      // Ignore cleanup error
    }
  }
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
  if (await isBucketLimited(failedPinBuckets, 'pin', pinBucketKey, MAX_PIN_RATE_LIMIT)) {
    throw new AppError(
      429,
      'TOO_MANY_PIN_ATTEMPTS',
      'Too many PIN attempts. Use your password or wait 15 minutes.'
    );
  }

  const valid = await verifyPassword(pin, user.pinHash);
  if (!valid) {
    await recordBucketFailure(failedPinBuckets, 'pin', pinBucketKey, PIN_WINDOW_MS);
    let nextFailures = trust.pinFailedAttempts + 1;
    let blocked = nextFailures >= MAX_PIN_FAILURES;
    let updatedAtomically = false;
    if (typeof prisma.$queryRaw === 'function') {
      const rows = await prisma.$queryRaw<Array<{ pinFailedAttempts: number; pinBlockedUntilPassword: boolean }>>`
        UPDATE "DeviceUserTrust"
        SET "pinFailedAttempts" = "pinFailedAttempts" + 1,
            "pinBlockedUntilPassword" = ("pinFailedAttempts" + 1) >= ${MAX_PIN_FAILURES},
            "lastPinFailedAt" = NOW(),
            "updatedAt" = NOW()
        WHERE "id" = ${trust.id}
        RETURNING "pinFailedAttempts", "pinBlockedUntilPassword"
      `;
      if (Array.isArray(rows) && rows[0] && typeof rows[0].pinFailedAttempts === 'number') {
        nextFailures = rows[0].pinFailedAttempts;
        blocked = Boolean(rows[0].pinBlockedUntilPassword);
        updatedAtomically = true;
      }
    }
    if (!updatedAtomically) {
      await prisma.deviceUserTrust.update({
        where: { id: trust.id },
        data: {
          pinFailedAttempts: nextFailures,
          pinBlockedUntilPassword: blocked,
          lastPinFailedAt: new Date(),
        },
      });
    }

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

  await clearBucket(failedPinBuckets, 'pin', pinBucketKey);
  if (trust.pinFailedAttempts > 0) {
    return prisma.deviceUserTrust.update({
      where: { id: trust.id },
      data: { pinFailedAttempts: 0, lastPinFailedAt: null },
    });
  }
  return trust;
}

const loginSchema = z
  .object({
    identifier: z.string().trim().min(2, 'Enter your username or work email').max(160).optional(),
    email: z.string().trim().min(2, 'Enter your username or work email').max(160).optional(),
    password: z.string().min(6, 'Password must be at least 6 characters'),
  })
  .refine((d) => Boolean((d.identifier ?? d.email ?? '').trim()), {
    message: 'Enter your username or work email',
    path: ['email'],
  });

const lockSchema = z.object({
  reason: z.enum(['manual', 'idle']).optional(),
});

const unlockSchema = z.object({
  method: z.enum(['password', 'pin']),
  credential: z.string().min(4, 'Enter your PIN or password').max(128),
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
  newPassword: strongPasswordSchema,
});

const mfaCodeSchema = z.object({
  challengeToken: z.string().min(16, 'Sign-in verification expired. Please sign in again.'),
  code: z.string().trim().min(6, 'Enter the 6-digit code or recovery code').max(32),
});

authRouter.get('/csrf', async (req, res, next) => {
  try {
    const csrfToken = ensurePreAuthCsrfCookie(req, res);
    // Keep server-stored session CSRF hash synced if an authenticated session lost its vb_csrf cookie
    const rawSessionToken = req.cookies?.[env.COOKIE_NAME];
    if (
      typeof rawSessionToken === 'string' &&
      rawSessionToken.length > 0 &&
      typeof prisma.authSession?.findUnique === 'function' &&
      typeof prisma.authSession?.update === 'function'
    ) {
      const activeSession = await prisma.authSession.findUnique({
        where: { tokenHash: sha256Hex(rawSessionToken) },
      });
      const expectedHash = sha256Hex(csrfToken);
      if (
        activeSession &&
        activeSession.revokedAt === null &&
        activeSession.expiresAt > new Date() &&
        activeSession.csrfSecretHash !== expectedHash
      ) {
        await prisma.authSession.update({
          where: { id: activeSession.id },
          data: { csrfSecretHash: expectedHash },
        });
      }
    }
    res.json({ csrfToken });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/login', validateBody(loginSchema), async (req, res, next) => {
  try {
    const { identifier, email, password } = req.body as z.infer<typeof loginSchema>;
    const normalizedIdentifier = (identifier ?? email ?? '').trim().toLowerCase();
    const bucketKey = getBucketKey(req, normalizedIdentifier);
    const accountKey = `acct:${normalizedIdentifier}`;
    const meta = extractRequestMeta(req);
    const ipKey = `ip:${meta.ipAddress || 'unknown'}`;

    const [ipEmailLimited, accountLimited, ipLimited] = await Promise.all([
      isBucketLimited(failedLoginBuckets, 'login', bucketKey, MAX_LOGIN_ATTEMPTS),
      isBucketLimited(failedAccountBuckets, 'login-acct', accountKey, MAX_LOGIN_ATTEMPTS),
      isBucketLimited(failedIpBuckets, 'login-ip', ipKey, MAX_IP_LOGIN_ATTEMPTS),
    ]);

    if (ipEmailLimited || accountLimited || ipLimited) {
      await prisma.auditLog.create({
        data: {
          actorId: null,
          actorRole: null,
          actorName: normalizedIdentifier,
          module: 'auth',
          action: 'AUTH_LOGIN_LOCKOUT',
          summary: `Blocked login for ${normalizedIdentifier}: account or network temporarily locked after repeated failures.`,
          newValue: ipLimited ? 'IP_RATE_LIMITED' : 'ACCOUNT_LOCKED_10M',
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });
      throw new AppError(
        429,
        'TOO_MANY_ATTEMPTS',
        'Too many wrong sign-in attempts. Wait 10 minutes or ask your Administrator for help.'
      );
    }

    const user = normalizedIdentifier.includes('@')
      ? await prisma.staffUser.findUnique({
          where: { email: normalizedIdentifier },
          include: { branch: true },
        })
      : typeof prisma.staffUser.findFirst === 'function'
        ? await prisma.staffUser.findFirst({
            where: {
              OR: [
                { username: { equals: normalizedIdentifier, mode: 'insensitive' } },
                { email: normalizedIdentifier },
              ],
            },
            include: { branch: true },
          })
        : await prisma.staffUser.findUnique({
            where: { email: normalizedIdentifier },
            include: { branch: true },
          });

    const userEmailBucketKey = user ? getBucketKey(req, user.email.toLowerCase()) : null;
    const userEmailAccountKey = user ? `acct:${user.email.toLowerCase()}` : null;
    if (
      userEmailAccountKey &&
      userEmailAccountKey !== accountKey &&
      ((await isBucketLimited(failedAccountBuckets, 'login-acct', userEmailAccountKey, MAX_LOGIN_ATTEMPTS)) ||
        (userEmailBucketKey
          ? await isBucketLimited(failedLoginBuckets, 'login', userEmailBucketKey, MAX_LOGIN_ATTEMPTS)
          : false))
    ) {
      throw new AppError(
        429,
        'TOO_MANY_ATTEMPTS',
        'Too many wrong sign-in attempts. Wait 10 minutes or ask your Administrator for help.'
      );
    }

    if (!user || !user.active) {
      const [ipEmailCount, acctCount] = await Promise.all([
        recordBucketFailure(failedLoginBuckets, 'login', bucketKey, LOGIN_WINDOW_MS),
        recordBucketFailure(failedAccountBuckets, 'login-acct', accountKey, LOGIN_WINDOW_MS),
        recordBucketFailure(failedIpBuckets, 'login-ip', ipKey, LOGIN_WINDOW_MS),
      ]);
      const lockedNow = ipEmailCount >= MAX_LOGIN_ATTEMPTS || acctCount >= MAX_LOGIN_ATTEMPTS;
      await prisma.auditLog.create({
        data: {
          actorId: user?.id ?? null,
          actorRole: user?.role ?? null,
          actorName: user?.name ?? normalizedIdentifier,
          module: 'auth',
          action: lockedNow ? 'AUTH_LOGIN_LOCKOUT' : 'AUTH_LOGIN_FAILED',
          summary: `Failed sign-in for ${normalizedIdentifier} (${!user ? 'unknown user' : 'suspended account'})${lockedNow ? ' — locked for 10 minutes' : ''}.`,
          newValue: lockedNow ? 'ACCOUNT_LOCKED_10M' : !user ? 'UNKNOWN_USER' : 'INACTIVE_ACCOUNT',
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid username/email, password, or inactive account.');
    }

    const matches = await verifyPassword(password, user.passwordHash);
    if (!matches) {
      const failureWrites: Promise<number>[] = [
        recordBucketFailure(failedLoginBuckets, 'login', bucketKey, LOGIN_WINDOW_MS),
        recordBucketFailure(failedAccountBuckets, 'login-acct', accountKey, LOGIN_WINDOW_MS),
        recordBucketFailure(failedIpBuckets, 'login-ip', ipKey, LOGIN_WINDOW_MS),
      ];
      if (userEmailBucketKey && userEmailBucketKey !== bucketKey) {
        failureWrites.push(
          recordBucketFailure(failedLoginBuckets, 'login', userEmailBucketKey, LOGIN_WINDOW_MS)
        );
      }
      if (userEmailAccountKey && userEmailAccountKey !== accountKey) {
        failureWrites.push(
          recordBucketFailure(failedAccountBuckets, 'login-acct', userEmailAccountKey, LOGIN_WINDOW_MS)
        );
      }
      const [ipEmailCount, acctCount] = await Promise.all(failureWrites);
      const lockedNow = ipEmailCount >= MAX_LOGIN_ATTEMPTS || acctCount >= MAX_LOGIN_ATTEMPTS;
      await prisma.auditLog.create({
        data: {
          actorId: user.id,
          actorRole: user.role,
          actorName: user.name,
          module: 'auth',
          action: lockedNow ? 'AUTH_LOGIN_LOCKOUT' : 'AUTH_LOGIN_FAILED',
          summary: `Failed password attempt for ${user.name} (${normalizedIdentifier})${lockedNow ? ' — account temporarily locked for 10 minutes' : ''}.`,
          newValue: lockedNow ? 'ACCOUNT_LOCKED_10M' : 'WRONG_PASSWORD',
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid username/email, password, or inactive account.');
    }

    // Only clear failed password lockout buckets immediately when completing non-2FA login;
    // when 2FA is required, clear buckets only after second factor succeeds in completeMfaLoginSession.
    if (
      shouldRequireMfaForUser(user) &&
      typeof prisma.authMfaChallenge?.create === 'function'
    ) {
      if (typeof prisma.authMfaChallenge?.count === 'function') {
        const recentChallenges = await prisma.authMfaChallenge.count({
          where: {
            userId: user.id,
            consumedAt: null,
            expiresAt: { gt: new Date() },
          },
        });
        if (recentChallenges >= 6) {
          throw new AppError(
            429,
            'TOO_MANY_MFA_CHALLENGES',
            'Too many pending 2-step login prompts. Wait a few minutes or complete an active prompt.'
          );
        }
      }
      const challengeToken = generateOpaqueSecret(32);
      const tokenHash = sha256Hex(challengeToken);
      const expiresAt = new Date(Date.now() + MFA_CHALLENGE_TTL_MS);

      if (user.totpEnabled && user.totpSecretEnc) {
        await prisma.authMfaChallenge.create({
          data: {
            tokenHash,
            userId: user.id,
            mode: 'VERIFY',
            expiresAt,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
          },
        });
        await prisma.auditLog.create({
          data: {
            actorId: user.id,
            actorRole: user.role,
            actorName: user.name,
            module: 'auth',
            action: 'AUTH_2FA_CHALLENGE',
            summary: `${user.name} (${user.role}) passed password check; waiting for 2-step authenticator code.`,
            newValue: 'VERIFY',
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
          },
        });
        res.json({
          mfaRequired: true,
          mfaMode: 'VERIFY',
          challengeToken,
          userHint: { name: user.name, email: user.email, role: user.role },
        });
        return;
      }

      // First-time guided 2FA enrollment (zero lockout for existing privileged staff!)
      const freshSecret = generateTotpSecret();
      const pendingSecretEnc = encryptTotpSecret(freshSecret);
      const otpAuthUri = buildOtpAuthUri(user.email, freshSecret);
      const qrCodeDataUrl = await generateQrDataUrl(otpAuthUri);

      await prisma.authMfaChallenge.create({
        data: {
          tokenHash,
          userId: user.id,
          mode: 'ENROLL',
          pendingSecretEnc,
          expiresAt,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });
      await prisma.auditLog.create({
        data: {
          actorId: user.id,
          actorRole: user.role,
          actorName: user.name,
          module: 'auth',
          action: 'AUTH_2FA_CHALLENGE',
          summary: `${user.name} (${user.role}) prompted to set up 2-step authenticator app on first sign-in.`,
          newValue: 'ENROLL',
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });
      res.json({
        mfaRequired: true,
        mfaMode: 'ENROLL',
        challengeToken,
        manualKey: formatManualTotpKey(freshSecret),
        qrCodeDataUrl,
        userHint: { name: user.name, email: user.email, role: user.role },
      });
      return;
    }

    await clearBucket(failedLoginBuckets, 'login', bucketKey);
    await clearBucket(failedAccountBuckets, 'login-acct', accountKey);
    await clearBucket(failedPinBuckets, 'pin', getBucketKey(req, `pin:${user.id}`));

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
    await clearBucket(failedPinBuckets, 'pin', getBucketKey(req, `pin:${user.id}`));

    const { session, rawSessionToken, rawCsrfToken, trust } = await prisma.$transaction(
      async (tx) => {
        if (existingSession && !existingSession.revokedAt) {
          const isUserChange = existingSession.userId !== user.id;
          await tx.authSession.update({
            where: { id: existingSession.id },
            data: {
              revokedAt: now,
              revokedReason: isUserChange ? 'REPLACED_BY_NEW_LOGIN' : 'NEW_LOGIN',
            },
          });

          if (isUserChange) {
            await tx.auditLog.create({
              data: {
                actorId: existingSession.user.id,
                actorRole: existingSession.user.role,
                actorName: existingSession.user.name,
                module: 'auth',
                action: 'AUTH_LOGOUT',
                summary: `Closed ${existingSession.user.name}'s prior session before new password login by ${user.name}.`,
                oldValue: existingSession.user.name,
                newValue: 'REPLACED_ON_LOGIN',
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
    const usingDefaultPassword = password === 'Victoria#2026!';

    res.json({
      user: serializeAuthUser(user, { usingDefaultPassword }),
      session: serializeSessionSummary(session),
      trustMeta: buildDeviceTrustMeta(user, trust),
      csrfToken: rawCsrfToken,
    });
  } catch (err) {
    next(err);
  }
});

async function completeMfaLoginSession(params: {
  req: Request;
  res: import('express').Response;
  user: StaffUser & { branch: import('@prisma/client').Branch };
  challengeId: string;
  auditAction: string;
  auditSummary: string;
  userUpdateData?: Record<string, unknown>;
}) {
  const { req, res, user, challengeId, auditAction, auditSummary, userUpdateData } = params;
  const meta = extractRequestMeta(req);
  const existingRawToken = req.cookies?.[env.COOKIE_NAME];
  const existingSession =
    typeof existingRawToken === 'string' &&
    existingRawToken.length > 0 &&
    typeof prisma.authSession?.findUnique === 'function'
      ? await prisma.authSession.findUnique({
          where: { tokenHash: sha256Hex(existingRawToken) },
          include: { user: { select: { id: true, name: true, role: true } } },
        })
      : null;

  const { deviceHash } = ensureDeviceCookie(req, res);
  const now = new Date();

  const { session, rawSessionToken, rawCsrfToken, trust, updatedUser } = await prisma.$transaction(
    async (tx) => {
      const updateManyFn = (tx.authMfaChallenge as {
        updateMany?: (args: unknown) => Promise<{ count: number }>;
      }).updateMany;
      if (typeof updateManyFn === 'function') {
        const claimed = await updateManyFn({
          where: { id: challengeId, consumedAt: null },
          data: { consumedAt: now },
        });
        if (claimed.count === 0) {
          throw new AppError(
            401,
            'MFA_CHALLENGE_EXPIRED',
            'Your verification step was already used or expired. Please sign in again.'
          );
        }
      } else {
        await tx.authMfaChallenge.update({
          where: { id: challengeId },
          data: { consumedAt: now },
        });
      }

      if (existingSession && !existingSession.revokedAt) {
        await tx.authSession.update({
          where: { id: existingSession.id },
          data: {
            revokedAt: now,
            revokedReason:
              existingSession.userId !== user.id ? 'REPLACED_BY_NEW_LOGIN' : 'NEW_LOGIN',
          },
        });
      }

      const savedUser = await tx.staffUser.update({
        where: { id: user.id },
        data: {
          lastLoginAt: now,
          ...(userUpdateData ?? {}),
        },
        include: { branch: true },
      });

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
          action: auditAction,
          summary: auditSummary,
          newValue: 'ACTIVE_SESSION_2FA',
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          sessionId: created.session.id,
        },
      });

      return { ...created, trust: upsertedTrust, updatedUser: savedUser };
    }
  );

  setAuthCookies(res, rawSessionToken, rawCsrfToken);
  await clearBucket(failedLoginBuckets, 'login', getBucketKey(req, user.email));
  await clearBucket(failedAccountBuckets, 'login-acct', `acct:${user.email.toLowerCase()}`);
  await clearBucket(failedPinBuckets, 'pin', getBucketKey(req, `pin:${user.id}`));
  const usingDefaultPassword = await isDefaultSeedPassword(updatedUser.passwordHash);

  return {
    user: serializeAuthUser(updatedUser, { usingDefaultPassword }),
    session: serializeSessionSummary(session),
    trustMeta: buildDeviceTrustMeta(updatedUser, trust),
    csrfToken: rawCsrfToken,
  };
}

authRouter.post('/2fa/enroll', validateBody(mfaCodeSchema), async (req, res, next) => {
  try {
    const { challengeToken, code } = req.body as z.infer<typeof mfaCodeSchema>;
    const meta = extractRequestMeta(req);
    const challenge = await prisma.authMfaChallenge.findUnique({
      where: { tokenHash: sha256Hex(challengeToken) },
      include: { user: { include: { branch: true } } },
    });

    const now = new Date();
    if (
      !challenge ||
      challenge.mode !== 'ENROLL' ||
      challenge.consumedAt !== null ||
      challenge.expiresAt <= now ||
      !challenge.pendingSecretEnc ||
      !challenge.user ||
      !challenge.user.active
    ) {
      throw new AppError(
        401,
        'MFA_CHALLENGE_EXPIRED',
        'Your setup session expired. Please sign in again with your email and password.'
      );
    }

    if (challenge.attempts >= MFA_MAX_CHALLENGE_ATTEMPTS) {
      throw new AppError(
        429,
        'MFA_TOO_MANY_ATTEMPTS',
        'Too many wrong codes. Please sign in again to get a fresh setup code.'
      );
    }

    const plainSecret = decryptTotpSecret(challenge.pendingSecretEnc);
    if (!verifyTotpCode(plainSecret, code)) {
      let nextAttempts = challenge.attempts + 1;
      let updatedAtomically = false;
      if (typeof prisma.$queryRaw === 'function') {
        const rows = await prisma.$queryRaw<Array<{ attempts: number }>>`
          UPDATE "AuthMfaChallenge"
          SET "attempts" = "attempts" + 1
          WHERE "id" = ${challenge.id}
          RETURNING "attempts"
        `;
        if (Array.isArray(rows) && rows[0] && typeof rows[0].attempts === 'number') {
          nextAttempts = rows[0].attempts;
          updatedAtomically = true;
        }
      }
      if (!updatedAtomically) {
        await prisma.authMfaChallenge.update({
          where: { id: challenge.id },
          data: { attempts: nextAttempts },
        });
      }
      await prisma.auditLog.create({
        data: {
          actorId: challenge.user.id,
          actorRole: challenge.user.role,
          actorName: challenge.user.name,
          module: 'auth',
          action: 'AUTH_2FA_FAILED',
          summary: `Wrong 6-digit setup code (${nextAttempts}/${MFA_MAX_CHALLENGE_ATTEMPTS}) for ${challenge.user.name}.`,
          newValue: 'ENROLL_CODE_INVALID',
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });
      throw new AppError(
        401,
        'INVALID_MFA_CODE',
        `That 6-digit code did not match. Check your phone time and try again (${Math.max(0, MFA_MAX_CHALLENGE_ATTEMPTS - nextAttempts)} tries left).`
      );
    }

    const { plainCodes, hashedCodes } = await generateRecoveryCodes(8);
    const payload = await completeMfaLoginSession({
      req,
      res,
      user: challenge.user,
      challengeId: challenge.id,
      auditAction: 'AUTH_2FA_ENROLLED',
      auditSummary: `${challenge.user.name} (${challenge.user.role}) set up 2-step authenticator app and signed in.`,
      userUpdateData: {
        totpSecretEnc: challenge.pendingSecretEnc,
        totpEnabled: true,
        totpEnrolledAt: now,
        recoveryCodeHashes: hashedCodes,
      },
    });

    res.json({
      ...payload,
      recoveryCodes: plainCodes,
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/2fa/verify', validateBody(mfaCodeSchema), async (req, res, next) => {
  try {
    const { challengeToken, code } = req.body as z.infer<typeof mfaCodeSchema>;
    const meta = extractRequestMeta(req);
    const challenge = await prisma.authMfaChallenge.findUnique({
      where: { tokenHash: sha256Hex(challengeToken) },
      include: { user: { include: { branch: true } } },
    });

    const now = new Date();
    if (
      !challenge ||
      challenge.mode !== 'VERIFY' ||
      challenge.consumedAt !== null ||
      challenge.expiresAt <= now ||
      !challenge.user ||
      !challenge.user.active ||
      !challenge.user.totpSecretEnc
    ) {
      throw new AppError(
        401,
        'MFA_CHALLENGE_EXPIRED',
        'Your verification step expired. Please sign in again with your email and password.'
      );
    }

    if (challenge.attempts >= MFA_MAX_CHALLENGE_ATTEMPTS) {
      throw new AppError(
        429,
        'MFA_TOO_MANY_ATTEMPTS',
        'Too many wrong codes. Please sign in again with your password.'
      );
    }

    const plainSecret = decryptTotpSecret(challenge.user.totpSecretEnc);
    let verifiedByRecovery = false;
    let remainingHashes = challenge.user.recoveryCodeHashes ?? [];
    let verified = verifyTotpCode(plainSecret, code);

    if (!verified) {
      const recovery = await consumeRecoveryCode(code, remainingHashes);
      if (recovery.matched) {
        verified = true;
        verifiedByRecovery = true;
        remainingHashes = recovery.remainingHashes;
      }
    }

    if (!verified) {
      let nextAttempts = challenge.attempts + 1;
      let updatedAtomically = false;
      if (typeof prisma.$queryRaw === 'function') {
        const rows = await prisma.$queryRaw<Array<{ attempts: number }>>`
          UPDATE "AuthMfaChallenge"
          SET "attempts" = "attempts" + 1
          WHERE "id" = ${challenge.id}
          RETURNING "attempts"
        `;
        if (Array.isArray(rows) && rows[0] && typeof rows[0].attempts === 'number') {
          nextAttempts = rows[0].attempts;
          updatedAtomically = true;
        }
      }
      if (!updatedAtomically) {
        await prisma.authMfaChallenge.update({
          where: { id: challenge.id },
          data: { attempts: nextAttempts },
        });
      }
      await prisma.auditLog.create({
        data: {
          actorId: challenge.user.id,
          actorRole: challenge.user.role,
          actorName: challenge.user.name,
          module: 'auth',
          action: 'AUTH_2FA_FAILED',
          summary: `Failed 2-step login code (${nextAttempts}/${MFA_MAX_CHALLENGE_ATTEMPTS}) for ${challenge.user.name}.`,
          newValue: 'VERIFY_CODE_INVALID',
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });
      throw new AppError(
        401,
        'INVALID_MFA_CODE',
        `Wrong code. Try the current 6-digit code in your Authenticator app or one of your recovery codes (${Math.max(0, MFA_MAX_CHALLENGE_ATTEMPTS - nextAttempts)} tries left).`
      );
    }

    const payload = await completeMfaLoginSession({
      req,
      res,
      user: challenge.user,
      challengeId: challenge.id,
      auditAction: verifiedByRecovery ? 'AUTH_2FA_RECOVERY_USED' : 'AUTH_LOGIN',
      auditSummary: verifiedByRecovery
        ? `${challenge.user.name} (${challenge.user.role}) signed in using a single-use recovery code (${remainingHashes.length} left).`
        : `${challenge.user.name} (${challenge.user.role}) signed in with password + 2-step authenticator code.`,
      userUpdateData: verifiedByRecovery ? { recoveryCodeHashes: remainingHashes } : undefined,
    });

    res.json({
      ...payload,
      usedRecoveryCode: verifiedByRecovery,
      remainingRecoveryCodes: remainingHashes.length,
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

    const existingCsrfCookie =
      typeof req.cookies?.[CSRF_COOKIE_NAME] === 'string' && req.cookies[CSRF_COOKIE_NAME].length >= 16
        ? req.cookies[CSRF_COOKIE_NAME]
        : null;
    const csrfToken = existingCsrfCookie ?? ensurePreAuthCsrfCookie(req, res);
    const csrfHash = sha256Hex(csrfToken);
    if (
      sessionCtx.csrfSecretHash !== csrfHash &&
      typeof prisma.authSession?.update === 'function'
    ) {
      await prisma.authSession.update({
        where: { id: sessionCtx.id },
        data: { csrfSecretHash: csrfHash },
      });
    }
    const usingDefaultPassword = await isDefaultSeedPassword(user.passwordHash);

    res.json({
      user: serializeAuthUser(user, { usingDefaultPassword }),
      session: serializeSessionSummary(sessionCtx as unknown as AuthSession),
      trustMeta: buildDeviceTrustMeta(user, trust),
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
        if (await isBucketLimited(failedLoginBuckets, 'unlock-pwd', bucketKey, MAX_LOGIN_ATTEMPTS)) {
          throw new AppError(
            429,
            'TOO_MANY_ATTEMPTS',
            'Too many failed password unlock attempts. Wait 10 minutes.'
          );
        }

        const matches = await verifyPassword(credential, user.passwordHash);
        if (!matches) {
          await recordBucketFailure(failedLoginBuckets, 'unlock-pwd', bucketKey, LOGIN_WINDOW_MS);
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

        await clearBucket(failedLoginBuckets, 'unlock-pwd', bucketKey);
        await clearBucket(failedPinBuckets, 'pin', getBucketKey(req, `pin:${user.id}`));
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

      const usingDefaultPassword = await isDefaultSeedPassword(user.passwordHash);

      res.json({
        ok: true,
        user: serializeAuthUser(user, { usingDefaultPassword }),
        session: serializeSessionSummary(unlocked),
        trustMeta: buildDeviceTrustMeta(user, updatedTrust),
      });
    } catch (err) {
      next(err);
    }
  }
);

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
    await clearBucket(failedPinBuckets, 'pin', getBucketKey(req, `pin:${user.id}`));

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
        include: { branch: true },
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
      await clearBucket(failedPinBuckets, 'pin', getBucketKey(req, `pin:${user.id}`));
      await clearBucket(failedLoginBuckets, 'unlock-pwd', getBucketKey(req, `unlock-pwd:${user.id}`));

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

      res.json({
        ok: true,
        user: serializeAuthUser({ ...user, passwordHash }, { usingDefaultPassword: false }),
        message: 'Password updated cleanly.',
      });
    } catch (err) {
      next(err);
    }
  }
);
