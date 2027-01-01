import type {
  AuthSession,
  Branch,
  DeviceUserTrust,
  Prisma,
  Role,
  StaffUser,
} from '@prisma/client';
import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import { env } from '../config/env.js';
import { verifyPassword } from './password.js';
import { ROLE_CAPABILITIES } from './rbac.js';
import { roleRequiresMfa } from './totp.js';

export const IDLE_LOCK_MS = 5 * 60 * 1000;
export const ACTIVITY_TOUCH_THROTTLE_MS = 15 * 1000;
export const DEVICE_COOKIE_NAME = 'vb_device';
export const CSRF_COOKIE_NAME = 'vb_csrf';
export const CSRF_HEADER_NAME = 'x-csrf-token';
export const MAX_PIN_FAILURES = 5;
const DEVICE_COOKIE_MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;

export interface AuthenticatedUserContext {
  sub: string;
  email: string;
  name: string;
  role: Role;
  branchId: string;
  customerId?: string | null;
  sessionId: string;
}

export function sha256Hex(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

export function generateOpaqueSecret(byteLength = 32): string {
  return crypto.randomBytes(byteLength).toString('base64url');
}

export function timingSafeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function parseSessionTtlMs(raw: string): number {
  const match = /^(\d+)\s*(ms|s|m|h|d)$/i.exec(raw.trim());
  if (!match) return 12 * 60 * 60 * 1000;
  const val = Number(match[1]);
  const unit = match[2].toLowerCase();
  const mult =
    unit === 'ms'
      ? 1
      : unit === 's'
        ? 1000
        : unit === 'm'
          ? 60_000
          : unit === 'h'
            ? 3_600_000
            : 86_400_000;
  return Math.max(60_000, val * mult);
}

export function getNairobiDateKey(date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Nairobi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function isSameNairobiDay(a: Date, b = new Date()): boolean {
  return getNairobiDateKey(a) === getNairobiDateKey(b);
}

export function extractRequestMeta(req: Request): {
  ipAddress: string | undefined;
  userAgent: string | undefined;
} {
  // Rely on Express trust-proxy-normalized req.ip instead of trusting raw X-Forwarded-For headers
  const rawIp = req.ip || req.socket?.remoteAddress;
  const rawUa = req.headers['user-agent'];
  return {
    ipAddress: rawIp ? rawIp.slice(0, 120) : undefined,
    userAgent: typeof rawUa === 'string' ? rawUa.slice(0, 220) : undefined,
  };
}

export function setAuthCookies(
  res: Response,
  rawSessionToken: string,
  rawCsrfToken: string
): void {
  const isProd = env.NODE_ENV === 'production';
  const maxAge = parseSessionTtlMs(env.JWT_EXPIRES_IN);
  res.cookie(env.COOKIE_NAME, rawSessionToken, {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    maxAge,
    path: '/',
  });
  res.cookie(CSRF_COOKIE_NAME, rawCsrfToken, {
    httpOnly: false,
    secure: isProd,
    sameSite: 'lax',
    maxAge,
    path: '/',
  });
}

export function clearAuthCookies(res: Response): void {
  const isProd = env.NODE_ENV === 'production';
  res.clearCookie(env.COOKIE_NAME, {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    path: '/',
  });
  res.clearCookie(CSRF_COOKIE_NAME, {
    httpOnly: false,
    secure: isProd,
    sameSite: 'lax',
    path: '/',
  });
}

export function ensurePreAuthCsrfCookie(req: Request, res: Response): string {
  const existing = req.cookies?.[CSRF_COOKIE_NAME];
  if (typeof existing === 'string' && existing.length >= 16) {
    return existing;
  }
  const token = generateOpaqueSecret(24);
  const isProd = env.NODE_ENV === 'production';
  res.cookie(CSRF_COOKIE_NAME, token, {
    httpOnly: false,
    secure: isProd,
    sameSite: 'lax',
    maxAge: 12 * 60 * 60 * 1000,
    path: '/',
  });
  return token;
}

export function getDeviceHashFromRequest(req: Request): string | null {
  const rawDevice = req.cookies?.[DEVICE_COOKIE_NAME];
  if (typeof rawDevice !== 'string' || rawDevice.length < 16) {
    return null;
  }
  return sha256Hex(rawDevice);
}

export function ensureDeviceCookie(req: Request, res: Response): {
  rawDeviceSecret: string;
  deviceHash: string;
} {
  const existing = req.cookies?.[DEVICE_COOKIE_NAME];
  if (typeof existing === 'string' && existing.length >= 16) {
    return { rawDeviceSecret: existing, deviceHash: sha256Hex(existing) };
  }
  const rawDeviceSecret = generateOpaqueSecret(32);
  const isProd = env.NODE_ENV === 'production';
  res.cookie(DEVICE_COOKIE_NAME, rawDeviceSecret, {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    maxAge: DEVICE_COOKIE_MAX_AGE_MS,
    path: '/',
  });
  return { rawDeviceSecret, deviceHash: sha256Hex(rawDeviceSecret) };
}

export interface AuthSessionDbClient {
  authSession: {
    create: Prisma.TransactionClient['authSession']['create'];
    findUnique?: Prisma.TransactionClient['authSession']['findUnique'];
    updateMany?: Prisma.TransactionClient['authSession']['updateMany'];
  };
  auditLog?: {
    create: Prisma.TransactionClient['auditLog']['create'];
  };
}

export async function createServerSession(
  tx: AuthSessionDbClient,
  params: {
    userId: string;
    deviceHash?: string | null;
    ipAddress?: string;
    userAgent?: string;
  }
): Promise<{
  session: AuthSession;
  rawSessionToken: string;
  rawCsrfToken: string;
}> {
  const rawSessionToken = generateOpaqueSecret(32);
  const rawCsrfToken = generateOpaqueSecret(24);
  const expiresAt = new Date(Date.now() + parseSessionTtlMs(env.JWT_EXPIRES_IN));

  const session = await tx.authSession.create({
    data: {
      tokenHash: sha256Hex(rawSessionToken),
      csrfSecretHash: sha256Hex(rawCsrfToken),
      userId: params.userId,
      deviceHash: params.deviceHash ?? null,
      isLocked: false,
      lastActivityAt: new Date(),
      expiresAt,
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
    },
  });

  return { session, rawSessionToken, rawCsrfToken };
}

export function buildDeviceTrustMeta(
  user: Pick<StaffUser, 'pinHash' | 'pinUpdatedAt'>,
  trust: DeviceUserTrust | null | undefined
) {
  const hasPin = Boolean(user.pinHash);
  const requiresPasswordToday = !trust || !isSameNairobiDay(trust.lastPasswordAuthAt);
  const pinBlockedUntilPassword = Boolean(trust?.pinBlockedUntilPassword);
  const pinFailedAttempts = trust?.pinFailedAttempts ?? 0;
  return {
    hasPin,
    pinUpdatedAt: user.pinUpdatedAt?.toISOString() ?? null,
    deviceTrusted: Boolean(trust),
    requiresPasswordToday,
    pinBlockedUntilPassword,
    pinFailedAttempts,
    pinAttemptsRemaining: Math.max(0, MAX_PIN_FAILURES - pinFailedAttempts),
    canUsePinNow: hasPin && Boolean(trust) && !requiresPasswordToday && !pinBlockedUntilPassword,
  };
}

export function serializeAuthUser(
  user: StaffUser & { branch: Branch },
  opts?: { usingDefaultPassword?: boolean }
) {
  return {
    id: user.id,
    name: user.name,
    username: (user as { username?: string | null }).username ?? null,
    email: user.email,
    phone: user.phone,
    role: user.role,
    customerId: user.customerId ?? null,
    branch: {
      id: user.branch.id,
      code: user.branch.code,
      name: user.branch.name,
      city: user.branch.city,
    },
    capabilities: ROLE_CAPABILITIES[user.role],
    hasPin: Boolean(user.pinHash),
    totpEnabled: Boolean(user.totpEnabled),
    requiresMfa: roleRequiresMfa(user.role),
    ...(opts?.usingDefaultPassword !== undefined
      ? { usingDefaultPassword: opts.usingDefaultPassword }
      : {}),
  };
}

export function serializeSessionSummary(session: AuthSession) {
  return {
    id: session.id,
    isLocked: session.isLocked,
    lockedAt: session.lockedAt?.toISOString() ?? null,
    lockedReason: session.lockedReason ?? null,
    lastActivityAt: session.lastActivityAt.toISOString(),
    expiresAt: session.expiresAt.toISOString(),
  };
}

export async function isDefaultSeedPassword(passwordHash: string): Promise<boolean> {
  try {
    return await verifyPassword('Victoria#2026!', passwordHash);
  } catch {
    return false;
  }
}

