import type { Role } from '@prisma/client';
import type { NextFunction, Request, Response } from 'express';
import { env } from '../config/env.js';
import { prisma } from '../lib/prisma.js';
import { hasCapability, type RoleCapabilities } from '../lib/rbac.js';
import {
  ACTIVITY_TOUCH_THROTTLE_MS,
  clearAuthCookies,
  CSRF_COOKIE_NAME,
  CSRF_HEADER_NAME,
  extractRequestMeta,
  IDLE_LOCK_MS,
  sha256Hex,
  timingSafeEqualStrings,
  type AuthenticatedUserContext,
} from '../lib/sessions.js';
import { AppError } from './errorHandler.js';

export interface ActiveSessionContext {
  id: string;
  csrfSecretHash: string;
  deviceHash: string | null;
  isLocked: boolean;
  lockedAt: Date | null;
  lockedReason: string | null;
  lastActivityAt: Date;
  expiresAt: Date;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUserContext;
      authSession?: ActiveSessionContext;
    }
  }
}

const CSRF_EXEMPT_PATHS = new Set([
  '/api/payments/mpesa/callback',
  '/api/payments/mpesa/c2b-validation',
  '/api/payments/mpesa/c2b-confirmation',
  '/api/butchery/mpesa/callback',
]);

const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function isOriginAllowed(req: Request, allowedOrigins: Set<string>): boolean {
  const origin = req.headers.origin;
  if (typeof origin === 'string' && origin.length > 0) {
    if (allowedOrigins.has(origin)) return true;
    // Allow matching same host (e.g. proxy setups or vercel host header)
    const host = req.headers.host;
    if (host) {
      try {
        const parsed = new URL(origin);
        if (parsed.host === host) return true;
      } catch {
        return false;
      }
    }
    return false;
  }

  const fetchSite = req.headers['sec-fetch-site'];
  if (typeof fetchSite === 'string' && fetchSite !== 'same-origin' && fetchSite !== 'same-site' && fetchSite !== 'none') {
    return false;
  }
  return true;
}

export function createCsrfMiddleware(allowedOrigins: Set<string>) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!UNSAFE_METHODS.has(req.method.toUpperCase())) {
      next();
      return;
    }

    const requestPath = req.originalUrl.split('?')[0];
    if (CSRF_EXEMPT_PATHS.has(requestPath)) {
      next();
      return;
    }

    if (!isOriginAllowed(req, allowedOrigins)) {
      next(new AppError(403, 'CSRF_INVALID', 'Cross-origin request blocked.'));
      return;
    }

    const hasSessionCookie =
      typeof req.cookies?.[env.COOKIE_NAME] === 'string' &&
      req.cookies[env.COOKIE_NAME].length > 0;
    const cookieCsrf = req.cookies?.[CSRF_COOKIE_NAME];
    const headerCsrf = req.get(CSRF_HEADER_NAME);

    // For unauthenticated routes (e.g. POST /api/orders without cookie), let requireAuth return 401.
    // On login with a pre-auth CSRF cookie, enforce double-submit match.
    const isPreAuthEndpoint = requestPath === '/api/auth/login';

    if (isPreAuthEndpoint) {
      if (typeof cookieCsrf === 'string' && cookieCsrf.length > 0) {
        if (
          typeof headerCsrf !== 'string' ||
          !timingSafeEqualStrings(cookieCsrf, headerCsrf)
        ) {
          next(new AppError(403, 'CSRF_INVALID', 'Missing or invalid CSRF token. Refresh and retry.'));
          return;
        }
      }
      next();
      return;
    }

    if (hasSessionCookie) {
      if (
        typeof cookieCsrf !== 'string' ||
        typeof headerCsrf !== 'string' ||
        cookieCsrf.length === 0 ||
        !timingSafeEqualStrings(cookieCsrf, headerCsrf)
      ) {
        next(new AppError(403, 'CSRF_INVALID', 'Missing or invalid CSRF token. Refresh and retry.'));
        return;
      }
    }

    next();
  };
}

function authenticateSession(options: { allowWhenLocked: boolean; touchActivity: boolean }) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const rawToken = req.cookies?.[env.COOKIE_NAME];
    if (typeof rawToken !== 'string' || rawToken.length === 0) {
      next(new AppError(401, 'UNAUTHORIZED', 'Authentication required. Please sign in.'));
      return;
    }

    try {
      const tokenHash = sha256Hex(rawToken);
      const session = await prisma.authSession.findUnique({
        where: { tokenHash },
        include: {
          user: {
            include: { branch: true },
          },
        },
      });

      const now = new Date();
      if (
        !session ||
        session.revokedAt !== null ||
        session.expiresAt <= now ||
        !session.user ||
        !session.user.active
      ) {
        clearAuthCookies(res);
        next(
          new AppError(401, 'SESSION_INVALID', 'Session expired or signed out. Please sign in again.')
        );
        return;
      }

      // Bind CSRF check strictly to the active server-stored session hash on unsafe requests
      if (UNSAFE_METHODS.has(req.method.toUpperCase())) {
        const headerCsrf = req.get(CSRF_HEADER_NAME);
        if (
          typeof headerCsrf !== 'string' ||
          headerCsrf.length === 0 ||
          !timingSafeEqualStrings(sha256Hex(headerCsrf), session.csrfSecretHash)
        ) {
          next(new AppError(403, 'CSRF_INVALID', 'Invalid CSRF token for active session.'));
          return;
        }
      }

      let effectiveIsLocked = session.isLocked;
      let effectiveLockedAt = session.lockedAt;
      let effectiveLockedReason = session.lockedReason;

      // Server-side 5-minute idle lock check
      if (
        !effectiveIsLocked &&
        now.getTime() - session.lastActivityAt.getTime() > IDLE_LOCK_MS
      ) {
        const meta = extractRequestMeta(req);
        effectiveIsLocked = true;
        effectiveLockedAt = now;
        effectiveLockedReason = 'IDLE_TIMEOUT';

        await prisma.authSession.update({
          where: { id: session.id },
          data: {
            isLocked: true,
            lockedAt: now,
            lockedReason: 'IDLE_TIMEOUT',
          },
        });

        await prisma.auditLog.create({
          data: {
            actorId: session.user.id,
            actorRole: session.user.role,
            actorName: session.user.name,
            module: 'auth',
            action: 'AUTH_LOCK',
            summary: `${session.user.name} session auto-locked after 5 minutes of inactivity.`,
            oldValue: 'UNLOCKED',
            newValue: 'IDLE_TIMEOUT',
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            sessionId: session.id,
          },
        });
      }

      if (effectiveIsLocked && !options.allowWhenLocked) {
        next(
          new AppError(
            423,
            'SESSION_LOCKED',
            'Session is locked. Unlock with your PIN or password to continue.'
          )
        );
        return;
      }

      let effectiveLastActivityAt = session.lastActivityAt;
      if (
        !effectiveIsLocked &&
        options.touchActivity &&
        now.getTime() - session.lastActivityAt.getTime() > ACTIVITY_TOUCH_THROTTLE_MS
      ) {
        effectiveLastActivityAt = now;
        await prisma.authSession.update({
          where: { id: session.id },
          data: { lastActivityAt: now },
        });
      }

      req.authSession = {
        id: session.id,
        csrfSecretHash: session.csrfSecretHash,
        deviceHash: session.deviceHash,
        isLocked: effectiveIsLocked,
        lockedAt: effectiveLockedAt,
        lockedReason: effectiveLockedReason,
        lastActivityAt: effectiveLastActivityAt,
        expiresAt: session.expiresAt,
      };
      req.user = {
        sub: session.user.id,
        email: session.user.email,
        name: session.user.name,
        role: session.user.role,
        branchId: session.user.branchId,
        sessionId: session.id,
      };

      next();
    } catch (err) {
      next(err);
    }
  };
}

export const requireAuth = authenticateSession({ allowWhenLocked: false, touchActivity: true });
export const requireAuthPassive = authenticateSession({
  allowWhenLocked: false,
  touchActivity: false,
});
export const requireAuthAllowLocked = authenticateSession({
  allowWhenLocked: true,
  touchActivity: false,
});

export function requireRoles(...allowedRoles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new AppError(401, 'UNAUTHORIZED', 'Authentication required.'));
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      next(
        new AppError(
          403,
          'FORBIDDEN',
          `Role ${req.user.role} does not have permission for this action.`
        )
      );
      return;
    }
    next();
  };
}

export function requireCapability(capability: keyof RoleCapabilities) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new AppError(401, 'UNAUTHORIZED', 'Authentication required.'));
      return;
    }
    if (!hasCapability(req.user.role, capability)) {
      next(
        new AppError(
          403,
          'FORBIDDEN',
          `Role ${req.user.role} lacks required capability: ${capability}`
        )
      );
      return;
    }
    next();
  };
}
