import { Role } from '@prisma/client';
import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '../src/config/env.js';
import { hashPassword, verifyPassword } from '../src/lib/password.js';
import { hasCapability } from '../src/lib/rbac.js';

interface TestUser {
  id: string;
  name: string;
  email: string;
  phone: string;
  passwordHash: string;
  pinHash: string | null;
  pinUpdatedAt: Date | null;
  role: Role;
  active: boolean;
  lastLoginAt: Date | null;
  branchId: string;
  branch: { id: string; code: string; name: string; city: string };
}

interface TestSession {
  id: string;
  tokenHash: string;
  csrfSecretHash: string;
  userId: string;
  deviceHash: string | null;
  isLocked: boolean;
  lockedAt: Date | null;
  lockedReason: string | null;
  lastActivityAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
  revokedReason: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: Date;
}

interface TestTrust {
  id: string;
  deviceHash: string;
  userId: string;
  lastPasswordAuthAt: Date;
  pinFailedAttempts: number;
  pinBlockedUntilPassword: boolean;
  lastPinFailedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const { store, queryRawState } = vi.hoisted(() => ({
  store: {
    users: [] as TestUser[],
    sessions: [] as TestSession[],
    trusts: [] as TestTrust[],
    audits: [] as Array<Record<string, unknown>>,
  },
  queryRawState: { error: null as Error | null },
}));

function makePrismaModelHelpers() {
  return {
    staffUser: {
      findUnique: vi.fn(async ({ where }: { where: { id?: string; email?: string } }) => {
        const u = store.users.find(
          (x) => (where.id && x.id === where.id) || (where.email && x.email === where.email)
        );
        return u ?? null;
      }),
      findUniqueOrThrow: vi.fn(async ({ where }: { where: { id?: string; email?: string } }) => {
        const u = store.users.find(
          (x) => (where.id && x.id === where.id) || (where.email && x.email === where.email)
        );
        if (!u) throw new Error('User not found');
        return u;
      }),
      findMany: vi.fn(async () => store.users),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row: TestUser = {
          id: `usr-${store.users.length + 1}`,
          pinHash: null,
          pinUpdatedAt: null,
          active: true,
          lastLoginAt: null,
          branch: { id: 'br-nakuru-hq', code: 'NKR-HQ', name: 'Nakuru HQ', city: 'Nakuru' },
          ...(data as Partial<TestUser>),
        } as TestUser;
        store.users.push(row);
        return row;
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const u = store.users.find((x) => x.id === where.id)!;
        Object.assign(u, data);
        return u;
      }),
    },
    authSession: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const sess: TestSession = {
          id: `sess-${store.sessions.length + 1}`,
          lockedAt: null,
          lockedReason: null,
          revokedAt: null,
          revokedReason: null,
          deviceHash: null,
          ipAddress: null,
          userAgent: null,
          createdAt: new Date(),
          ...(data as Partial<TestSession>),
        } as TestSession;
        store.sessions.push(sess);
        return sess;
      }),
      findUnique: vi.fn(
        async ({
          where,
          include,
        }: {
          where: { id?: string; tokenHash?: string };
          include?: { user?: unknown };
        }) => {
          const s = store.sessions.find(
            (x) => (where.id && x.id === where.id) || (where.tokenHash && x.tokenHash === where.tokenHash)
          );
          if (!s) return null;
          if (!include?.user) return s;
          const user = store.users.find((u) => u.id === s.userId) ?? null;
          return { ...s, user };
        }
      ),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const s = store.sessions.find((x) => x.id === where.id)!;
        Object.assign(s, data);
        return s;
      }),
      updateMany: vi.fn(
        async ({
          where,
          data,
        }: {
          where: { userId?: string; id?: { not?: string }; revokedAt?: null };
          data: Record<string, unknown>;
        }) => {
          let count = 0;
          for (const s of store.sessions) {
            if (where.userId && s.userId !== where.userId) continue;
            if (where.id?.not && s.id === where.id.not) continue;
            if (where.revokedAt === null && s.revokedAt !== null) continue;
            Object.assign(s, data);
            count += 1;
          }
          return { count };
        }
      ),
    },
    deviceUserTrust: {
      findUnique: vi.fn(
        async ({
          where,
        }: {
          where: { deviceHash_userId: { deviceHash: string; userId: string } };
        }) => {
          const { deviceHash, userId } = where.deviceHash_userId;
          return (
            store.trusts.find((t) => t.deviceHash === deviceHash && t.userId === userId) ?? null
          );
        }
      ),
      findMany: vi.fn(async ({ where }: { where: { deviceHash: string } }) =>
        store.trusts
          .filter((t) => t.deviceHash === where.deviceHash)
          .map((t) => ({
            ...t,
            user: store.users.find((u) => u.id === t.userId)!,
          }))
      ),
      upsert: vi.fn(
        async ({
          where,
          create,
          update,
        }: {
          where: { deviceHash_userId: { deviceHash: string; userId: string } };
          create: Record<string, unknown>;
          update: Record<string, unknown>;
        }) => {
          const { deviceHash, userId } = where.deviceHash_userId;
          let existing = store.trusts.find(
            (t) => t.deviceHash === deviceHash && t.userId === userId
          );
          if (existing) {
            Object.assign(existing, update, { updatedAt: new Date() });
            return existing;
          }
          existing = {
            id: `trust-${store.trusts.length + 1}`,
            pinFailedAttempts: 0,
            pinBlockedUntilPassword: false,
            lastPinFailedAt: null,
            createdAt: new Date(),
            updatedAt: new Date(),
            ...(create as Partial<TestTrust>),
          } as TestTrust;
          store.trusts.push(existing);
          return existing;
        }
      ),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const t = store.trusts.find((x) => x.id === where.id)!;
        Object.assign(t, data, { updatedAt: new Date() });
        return t;
      }),
      updateMany: vi.fn(
        async ({ where, data }: { where: { userId?: string }; data: Record<string, unknown> }) => {
          let count = 0;
          for (const t of store.trusts) {
            if (where.userId && t.userId !== where.userId) continue;
            Object.assign(t, data);
            count += 1;
          }
          return { count };
        }
      ),
    },
    auditLog: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        store.audits.push(data);
        return data;
      }),
      findMany: vi.fn(async () => store.audits),
    },
  };
}

vi.mock('../src/lib/prisma.js', () => {
  const models = makePrismaModelHelpers();
  return {
    prisma: {
      $queryRaw: vi.fn(async () => {
        if (queryRawState.error) throw queryRawState.error;
        return 1;
      }),
      $transaction: async (ops: unknown) => {
        if (typeof ops === 'function') {
          return (ops as (tx: typeof models) => Promise<unknown>)(models);
        }
        return Promise.all(ops as Promise<unknown>[]);
      },
      ...models,
      branch: { findMany: vi.fn(async () => []) },
      coldRoom: { findMany: vi.fn(async () => []) },
      product: {
        findMany: vi.fn(async () => [
          {
            id: 'prod-1',
            sku: 'BF-RIB-01',
            name: 'Prime Ribeye',
            category: 'BEEF',
            isRawInput: false,
            unit: 'KG',
            unitWeightKg: 1,
            standardCostPerKg: 580,
            reorderLevelKg: 50,
            taxCategory: 'EXEMPT',
            etimsItemCode: 'KE1',
            imageUrl: '/images/beef-primal.jpg',
            active: true,
            tierPrices: [{ tier: 'KEY_SUPERMARKET', priceKes: 890 }],
          },
        ]),
      },
      stockBatch: { findMany: vi.fn(async () => []) },
      customer: {
        findMany: vi.fn(async () => [
          {
            id: 'cust-1',
            code: 'CLT-001',
            name: 'Secret Hotel Client',
            tier: 'CORPORATE_HOTEL',
            city: 'Nairobi',
            route: 'R1',
            branchId: 'br-nakuru-hq',
            phone: '+254700000001',
            creditLimitKes: 200000,
            currentBalanceKes: 45000,
            overdueDays: 0,
            active: true,
          },
        ]),
      },
      order: { findMany: vi.fn(async () => []) },
      processingRun: { findMany: vi.fn(async () => []) },
      supplier: { findMany: vi.fn(async () => []) },
      purchaseOrder: { findMany: vi.fn(async () => []) },
      goodsReceivedNote: { findMany: vi.fn(async () => []) },
      wastageAdjustment: { findMany: vi.fn(async () => []) },
      deliveryDispatch: { findMany: vi.fn(async () => []) },
      paymentRecord: { findMany: vi.fn(async () => []) },
      mpesaStkRequest: { findMany: vi.fn(async () => []) },
      mpesaC2bTransaction: { findMany: vi.fn(async () => []) },
      approvalRequest: { findMany: vi.fn(async () => []) },
      expenseRecord: { findMany: vi.fn(async () => []) },
      customerOrderGuideItem: { findMany: vi.fn(async () => []) },
      coldRoomReading: { findMany: vi.fn(async () => []) },
      stockRequisition: { findMany: vi.fn(async () => []) },
      storeMovement: { findMany: vi.fn(async () => []) },
      roleNotification: { findMany: vi.fn(async () => []) },
    },
  };
});

const { createApp } = await import('../src/app.js');
const { resetLoginRateLimit } = await import('../src/routes/auth.routes.js');

function extractCookieValue(setCookieHeader: string[] | undefined, name: string): string | null {
  if (!setCookieHeader) return null;
  for (const raw of setCookieHeader) {
    const first = raw.split(';')[0];
    const eqIdx = first.indexOf('=');
    if (eqIdx === -1) continue;
    if (first.slice(0, eqIdx).trim() === name) {
      return decodeURIComponent(first.slice(eqIdx + 1));
    }
  }
  return null;
}

describe('Victoria Butchery Backend — Auth, Revocable Sessions, CSRF, Lock, PIN & Audit', () => {
  const app = createApp();
  let defaultPwdHash = '';

  beforeAll(async () => {
    defaultPwdHash = await hashPassword('Victoria#2026!');
  });

  beforeEach(() => {
    vi.clearAllMocks();
    resetLoginRateLimit();
    queryRawState.error = null;
    store.sessions = [];
    store.trusts = [];
    store.audits = [];

    const hq = {
      id: 'br-nakuru-hq',
      code: 'NKR-HQ',
      name: 'Nakuru Central Plant & Cold Hub',
      city: 'Nakuru',
    };
    store.users = [
      {
        id: 'usr-admin',
        name: 'David Kamau',
        email: 'david.kamau@victoriabutchery.co.ke',
        phone: '+254 711 000 001',
        passwordHash: defaultPwdHash,
        pinHash: null,
        pinUpdatedAt: null,
        role: Role.ADMIN,
        active: true,
        lastLoginAt: null,
        branchId: hq.id,
        branch: hq,
      },
      {
        id: 'usr-ops',
        name: 'Samuel Kiprop',
        email: 'samuel.kiprop@victoriabutchery.co.ke',
        phone: '+254 712 340 110',
        passwordHash: defaultPwdHash,
        pinHash: null,
        pinUpdatedAt: null,
        role: Role.OPS,
        active: true,
        lastLoginAt: null,
        branchId: hq.id,
        branch: hq,
      },
      {
        id: 'usr-fin',
        name: 'Grace Wanjiku',
        email: 'grace.wanjiku@victoriabutchery.co.ke',
        phone: '+254 713 000 003',
        passwordHash: defaultPwdHash,
        pinHash: null,
        pinUpdatedAt: null,
        role: Role.FINANCE,
        active: true,
        lastLoginAt: null,
        branchId: hq.id,
        branch: hq,
      },
      {
        id: 'usr-proc',
        name: 'Brian Ochieng',
        email: 'brian.ochieng@victoriabutchery.co.ke',
        phone: '+254 714 000 004',
        passwordHash: defaultPwdHash,
        pinHash: null,
        pinUpdatedAt: null,
        role: Role.PROCUREMENT,
        active: true,
        lastLoginAt: null,
        branchId: hq.id,
        branch: hq,
      },
      {
        id: 'usr-cashier',
        name: 'Mercy Chebet',
        email: 'mercy.chebet@victoriabutchery.co.ke',
        phone: '+254 715 000 005',
        passwordHash: defaultPwdHash,
        pinHash: null,
        pinUpdatedAt: null,
        role: Role.CASHIER,
        active: true,
        lastLoginAt: null,
        branchId: hq.id,
        branch: hq,
      },
    ];
  });

  async function signInAgent(email: string, password = 'Victoria#2026!') {
    const agent = request.agent(app);
    const loginRes = await agent.post('/api/auth/login').send({ email, password });
    expect(loginRes.status).toBe(200);
    const rawCookies = loginRes.headers['set-cookie'];
    const cookies = Array.isArray(rawCookies) ? rawCookies : [];
    const csrfToken = extractCookieValue(cookies, 'vb_csrf') ?? (loginRes.body.csrfToken as string);
    return { agent, loginRes, csrfToken, cookies };
  }

  it('hashes passwords securely via bcrypt and keeps RBAC matrix accurate', async () => {
    const hash = await hashPassword('NakuruMeats#2026');
    expect(hash).not.toBe('NakuruMeats#2026');
    expect(hash.startsWith('$2')).toBe(true);
    expect(await verifyPassword('NakuruMeats#2026', hash)).toBe(true);
    expect(await verifyPassword('WrongPassword', hash)).toBe(false);

    expect(hasCapability(Role.ADMIN, 'canManageUsers')).toBe(true);
    expect(hasCapability(Role.OPS, 'canViewCompanyProfit')).toBe(false);
    expect(hasCapability(Role.FINANCE, 'canApprovePOOver250k')).toBe(true);
    expect(hasCapability(Role.CASHIER, 'canRecordPayments')).toBe(true);
  });

  it('sets httpOnly SameSite=Lax cookies, creates revocable server session, and enforces CSRF', async () => {
    const loginRes = await request(app).post('/api/auth/login').send({
      email: 'samuel.kiprop@victoriabutchery.co.ke',
      password: 'Victoria#2026!',
    });

    expect(loginRes.status).toBe(200);
    expect(loginRes.body.user.role).toBe('OPS');
    expect(loginRes.body.user.passwordHash).toBeUndefined();
    expect(loginRes.body.user.pinHash).toBeUndefined();
    expect(loginRes.body.token).toBeUndefined();
    expect(store.sessions).toHaveLength(1);

    const rawSetCookies = loginRes.headers['set-cookie'];
    const setCookies = Array.isArray(rawSetCookies) ? rawSetCookies : [];
    const sessionCookieHeader = setCookies.find((c) => c.startsWith(`${env.COOKIE_NAME}=`));
    const deviceCookieHeader = setCookies.find((c) => c.startsWith('vb_device='));
    expect(sessionCookieHeader).toContain('HttpOnly');
    expect(sessionCookieHeader).toContain('SameSite=Lax');
    expect(deviceCookieHeader).toContain('HttpOnly');

    const csrfToken = extractCookieValue(setCookies, 'vb_csrf')!;
    const rawSessionCookie = `${env.COOKIE_NAME}=${extractCookieValue(setCookies, env.COOKIE_NAME)}; vb_csrf=${csrfToken}`;

    // Mutation without CSRF header must fail with 403 CSRF_INVALID
    const noCsrf = await request(app).post('/api/auth/lock').set('Cookie', rawSessionCookie).send({});
    expect(noCsrf.status).toBe(403);
    expect(noCsrf.body.error.code).toBe('CSRF_INVALID');

    // Mutation with valid CSRF token succeeds
    const withCsrf = await request(app)
      .post('/api/auth/lock')
      .set('Cookie', rawSessionCookie)
      .set('X-CSRF-Token', csrfToken)
      .send({ reason: 'manual' });
    expect(withCsrf.status).toBe(200);
    expect(withCsrf.body.session.isLocked).toBe(true);
  }, 15000);

  it('enforces 401 unauthenticated and strict 403 role boundaries on protected routes', async () => {
    const protectedEndpoints: Array<['get' | 'post', string]> = [
      ['get', '/api/bootstrap'],
      ['get', '/api/users'],
      ['get', '/api/orders'],
      ['post', '/api/orders'],
      ['get', '/api/stock/batches'],
      ['get', '/api/processing/runs'],
      ['get', '/api/purchases/overview'],
      ['get', '/api/deliveries'],
      ['get', '/api/customers'],
      ['get', '/api/payments'],
      ['get', '/api/approvals'],
      ['get', '/api/reports/pnl'],
    ];

    for (const [method, url] of protectedEndpoints) {
      const res = await request(app)[method](url);
      expect(res.status, `${method.toUpperCase()} ${url} should return 401`).toBe(401);
    }

    const cashier = await signInAgent('mercy.chebet@victoriabutchery.co.ke');
    expect((await cashier.agent.get('/api/users')).status).toBe(403);
    expect((await cashier.agent.get('/api/stock/batches')).status).toBe(403);
    expect((await cashier.agent.get('/api/deliveries')).status).toBe(403);
    expect((await cashier.agent.get('/api/purchases/overview')).status).toBe(403);
    expect((await cashier.agent.get('/api/approvals')).status).toBe(403);
    expect((await cashier.agent.get('/api/reports/pnl')).status).toBe(403);
    expect((await cashier.agent.get('/api/reports/audit')).status).toBe(403);
    expect(
      (
        await cashier.agent
          .post('/api/customers')
          .set('X-CSRF-Token', cashier.csrfToken)
          .send({
            name: 'Blocked Customer',
            tier: 'SMALL_BUTCHERY',
            city: 'Nakuru',
            route: 'R1',
            branchId: 'br-nakuru-hq',
            phone: '+254700000000',
          })
      ).status
    ).toBe(403);

    const ops = await signInAgent('samuel.kiprop@victoriabutchery.co.ke');
    expect((await ops.agent.get('/api/reports/audit')).status).toBe(403);

    const fin = await signInAgent('grace.wanjiku@victoriabutchery.co.ke');
    expect((await fin.agent.get('/api/reports/audit')).status).toBe(403);

    const proc = await signInAgent('brian.ochieng@victoriabutchery.co.ke');
    expect((await proc.agent.get('/api/orders')).status).toBe(403);
    expect(
      (
        await proc.agent
          .post('/api/orders')
          .set('X-CSRF-Token', proc.csrfToken)
          .send({ customerId: 'cust-1', branchId: 'br-1', deliveryDate: '2026-12-09', lines: [] })
      ).status
    ).toBe(403);
    expect((await proc.agent.get('/api/customers')).status).toBe(403);
    expect((await proc.agent.get('/api/payments')).status).toBe(403);
    expect((await proc.agent.get('/api/approvals')).status).toBe(403);
    expect((await proc.agent.get('/api/processing/runs')).status).toBe(403);
    expect((await proc.agent.get('/api/reports/audit')).status).toBe(403);

    // Catalog overview & bootstrap must strip customers, selling tier prices & costs from Procurement
    const procCatalog = await proc.agent.get('/api/catalog/overview');
    expect(procCatalog.status).toBe(200);
    expect(procCatalog.body.customers).toEqual([]);
    expect(procCatalog.body.products[0].standardCostPerKg).toBeUndefined();
    expect(procCatalog.body.products[0].tierPrices).toEqual([]);

    const procBoot = await proc.agent.get('/api/bootstrap');
    expect(procBoot.status).toBe(200);
    expect(procBoot.body.customers).toEqual([]);
    expect(procBoot.body.orders).toEqual([]);
    expect(procBoot.body.approvals).toEqual([]);
    expect(procBoot.body.auditLog).toEqual([]);
    expect(procBoot.body.staffUsers).toEqual([]);
    expect(procBoot.body.products[0].tierPrices).toEqual([]);
    expect(procBoot.body.products[0].standardCostPerKg).toBeUndefined();

    const admin = await signInAgent('david.kamau@victoriabutchery.co.ke');
    const adminUsers = await admin.agent.get('/api/users');
    expect(adminUsers.status).toBe(200);
    expect(adminUsers.body.users).toHaveLength(5);
    expect((await admin.agent.get('/api/reports/audit')).status).toBe(200);
  }, 15000);

  it('destroys server session on Logout and removes cross-user switching endpoints', async () => {
    const ops = await signInAgent('samuel.kiprop@victoriabutchery.co.ke');
    expect(ops.loginRes.body.trustedProfiles).toBeUndefined();
    expect(ops.loginRes.body.user.usingDefaultPassword).toBe(true);
    const oldSessionCookie = `${env.COOKIE_NAME}=${extractCookieValue(ops.cookies, env.COOKIE_NAME)}`;

    const beforeLogout = await request(app).get('/api/auth/me').set('Cookie', oldSessionCookie);
    expect(beforeLogout.status).toBe(200);
    expect(beforeLogout.body.trustedProfiles).toBeUndefined();
    expect(beforeLogout.body.user.usingDefaultPassword).toBe(true);

    // Cross-user discovery/switch endpoints are completely disabled
    expect((await request(app).get('/api/auth/device-profiles')).status).toBe(404);
    const switchRemoved = await ops.agent
      .post('/api/auth/switch-user')
      .set('X-CSRF-Token', ops.csrfToken);
    expect(switchRemoved.status).toBe(404);
    const pinSwitchRemoved = await ops.agent
      .post('/api/auth/pin-switch')
      .set('X-CSRF-Token', ops.csrfToken)
      .send({ userId: 'usr-admin', pin: '1234' });
    expect(pinSwitchRemoved.status).toBe(404);

    const logoutRes = await ops.agent
      .post('/api/auth/logout')
      .set('X-CSRF-Token', ops.csrfToken);
    expect(logoutRes.status).toBe(200);
    expect(store.sessions[0].revokedReason).toBe('LOGOUT');

    // Replaying revoked cookie must return 401
    const replayAfterLogout = await request(app).get('/api/auth/me').set('Cookie', oldSessionCookie);
    expect(replayAfterLogout.status).toBe(401);
  });

  it('rejects protected API calls with 423 while manually locked or after 5 idle minutes', async () => {
    const ops = await signInAgent('samuel.kiprop@victoriabutchery.co.ke');

    // Manual Lock
    const lockRes = await ops.agent
      .post('/api/auth/lock')
      .set('X-CSRF-Token', ops.csrfToken)
      .send({ reason: 'manual' });
    expect(lockRes.status).toBe(200);

    const blockedBootstrap = await ops.agent.get('/api/bootstrap');
    expect(blockedBootstrap.status).toBe(423);
    expect(blockedBootstrap.body.error.code).toBe('SESSION_LOCKED');

    const blockedOrders = await ops.agent.get('/api/orders');
    expect(blockedOrders.status).toBe(423);

    // Unlock with wrong password fails 401 and logs
    const wrongUnlock = await ops.agent
      .post('/api/auth/unlock')
      .set('X-CSRF-Token', ops.csrfToken)
      .send({ method: 'password', credential: 'WrongPassword!' });
    expect(wrongUnlock.status).toBe(401);

    // Unlock with valid password restores access
    const okUnlock = await ops.agent
      .post('/api/auth/unlock')
      .set('X-CSRF-Token', ops.csrfToken)
      .send({ method: 'password', credential: 'Victoria#2026!' });
    expect(okUnlock.status).toBe(200);
    expect((await ops.agent.get('/api/bootstrap')).status).toBe(200);

    // Simulate > 5 minutes idle directly in server session store
    store.sessions[0].lastActivityAt = new Date(Date.now() - 6 * 60 * 1000);
    const idleBlocked = await ops.agent.get('/api/orders');
    expect(idleBlocked.status).toBe(423);
    expect(store.sessions[0].isLocked).toBe(true);
    expect(store.sessions[0].lockedReason).toBe('IDLE_TIMEOUT');
  });

  it('enforces self-only PIN unlock, 5-failure lockout, start-of-day password rule, and full audit logging', async () => {
    // 1. Samuel signs in with password -> sets vb_device trust strictly for Samuel's own session
    const samAgent = request.agent(app);
    const loginSam = await samAgent.post('/api/auth/login').send({
      email: 'samuel.kiprop@victoriabutchery.co.ke',
      password: 'Victoria#2026!',
    });
    expect(loginSam.status).toBe(200);
    const samCsrf = loginSam.body.csrfToken as string;

    // Wrong password when setting PIN fails 401
    const badPinSetup = await samAgent
      .post('/api/auth/pin')
      .set('X-CSRF-Token', samCsrf)
      .send({ currentPassword: 'WrongPassword', newPin: '4829' });
    expect(badPinSetup.status).toBe(401);

    // Correct password hashes & saves Samuel's own PIN
    const okPinSetup = await samAgent
      .post('/api/auth/pin')
      .set('X-CSRF-Token', samCsrf)
      .send({ currentPassword: 'Victoria#2026!', newPin: '4829' });
    expect(okPinSetup.status).toBe(200);
    expect(store.users.find((u) => u.id === 'usr-ops')?.pinHash).not.toBe('4829');

    // 2. Lock Samuel's session -> valid PIN unlocks ONLY Samuel's session
    await samAgent.post('/api/auth/lock').set('X-CSRF-Token', samCsrf).send({ reason: 'manual' });
    const pinUnlockOk = await samAgent
      .post('/api/auth/unlock')
      .set('X-CSRF-Token', samCsrf)
      .send({ method: 'pin', credential: '4829' });
    expect(pinUnlockOk.status).toBe(200);
    expect(pinUnlockOk.body.user.id).toBe('usr-ops');

    // 3. Re-lock and enter wrong PIN 5 times -> locks PIN until password verification
    await samAgent.post('/api/auth/lock').set('X-CSRF-Token', samCsrf).send({ reason: 'manual' });
    for (let i = 1; i <= 4; i += 1) {
      const failPin = await samAgent
        .post('/api/auth/unlock')
        .set('X-CSRF-Token', samCsrf)
        .send({ method: 'pin', credential: '0000' });
      expect(failPin.status).toBe(401);
    }
    const fifthFail = await samAgent
      .post('/api/auth/unlock')
      .set('X-CSRF-Token', samCsrf)
      .send({ method: 'pin', credential: '0000' });
    expect(fifthFail.status).toBe(403);
    expect(fifthFail.body.error.code).toBe('PIN_LOCKED_REQUIRE_PASSWORD');

    // Even the real PIN is blocked after 5 failures until password unlock
    const blockedValidPin = await samAgent
      .post('/api/auth/unlock')
      .set('X-CSRF-Token', samCsrf)
      .send({ method: 'pin', credential: '4829' });
    expect(blockedValidPin.status).toBe(403);
    expect(blockedValidPin.body.error.code).toBe('PIN_LOCKED_REQUIRE_PASSWORD');

    // Unlocking with password restores both session and trust for today
    const pwdRestore = await samAgent
      .post('/api/auth/unlock')
      .set('X-CSRF-Token', samCsrf)
      .send({ method: 'password', credential: 'Victoria#2026!' });
    expect(pwdRestore.status).toBe(200);

    // 4. Start-of-day requirement: yesterday's Nairobi auth requires password for Samuel
    const samTrust = store.trusts.find((t) => t.userId === 'usr-ops')!;
    samTrust.lastPasswordAuthAt = new Date(Date.now() - 25 * 60 * 60 * 1000);
    await samAgent.post('/api/auth/lock').set('X-CSRF-Token', samCsrf).send({ reason: 'manual' });
    const newDayUnlock = await samAgent
      .post('/api/auth/unlock')
      .set('X-CSRF-Token', samCsrf)
      .send({ method: 'pin', credential: '4829' });
    expect(newDayUnlock.status).toBe(403);
    expect(newDayUnlock.body.error.code).toBe('DAILY_PASSWORD_REQUIRED');

    const pwdUnlock = await samAgent
      .post('/api/auth/unlock')
      .set('X-CSRF-Token', samCsrf)
      .send({ method: 'password', credential: 'Victoria#2026!' });
    expect(pwdUnlock.status).toBe(200);

    // Unknown email login failure also gets logged safely with actorRole: null
    const unknownLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'nobody@victoriabutchery.co.ke', password: 'WrongPassword1!' });
    expect(unknownLogin.status).toBe(401);

    await samAgent.post('/api/auth/logout').set('X-CSRF-Token', samCsrf);

    const recordedActions = new Set(store.audits.map((a) => String(a.action)));
    expect(recordedActions.has('AUTH_LOGIN')).toBe(true);
    expect(recordedActions.has('AUTH_LOGIN_FAILED')).toBe(true);
    expect(recordedActions.has('AUTH_PIN_SET')).toBe(true);
    expect(recordedActions.has('AUTH_PIN_FAILED')).toBe(true);
    expect(recordedActions.has('AUTH_LOCK')).toBe(true);
    expect(recordedActions.has('AUTH_UNLOCK')).toBe(true);
    expect(recordedActions.has('AUTH_LOGOUT')).toBe(true);
  }, 15000);

  it('rate-limits repeated failed logins, sets no-store headers, blocks default password reuse & returns health', async () => {
    for (let i = 0; i < 8; i += 1) {
      const attempt = await request(app)
        .post('/api/auth/login')
        .send({ email: 'attacker@victoriabutchery.co.ke', password: 'WrongPassword1' });
      expect(attempt.status).toBe(401);
      expect(attempt.headers['cache-control']).toBe('no-store');
    }

    const blocked = await request(app)
      .post('/api/auth/login')
      .send({ email: 'attacker@victoriabutchery.co.ke', password: 'WrongPassword1' });
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('TOO_MANY_ATTEMPTS');

    const sam = await signInAgent('samuel.kiprop@victoriabutchery.co.ke');
    const reuseRes = await sam.agent
      .patch('/api/auth/password')
      .set('X-CSRF-Token', sam.csrfToken)
      .send({ currentPassword: 'Victoria#2026!', newPassword: 'Victoria#2026!' });
    expect(reuseRes.status).toBe(400);
    expect(reuseRes.body.error.code).toBe('WEAK_OR_REUSED_PASSWORD');

    // In production mode, default password accounts are blocked from /bootstrap until rotated
    const mutableEnv = env as { NODE_ENV: 'development' | 'test' | 'production' };
    const prevEnv = mutableEnv.NODE_ENV;
    mutableEnv.NODE_ENV = 'production';
    try {
      const blockedBoot = await sam.agent.get('/api/bootstrap');
      expect(blockedBoot.status).toBe(403);
      expect(blockedBoot.body.error.code).toBe('PASSWORD_ROTATION_REQUIRED');

      const rotated = await sam.agent
        .patch('/api/auth/password')
        .set('X-CSRF-Token', sam.csrfToken)
        .send({ currentPassword: 'Victoria#2026!', newPassword: 'UniquePersonal#2026!' });
      expect(rotated.status).toBe(200);
      expect(rotated.body.user.usingDefaultPassword).toBe(false);

      const allowedBoot = await sam.agent.get('/api/bootstrap');
      expect(allowedBoot.status).toBe(200);
    } finally {
      mutableEnv.NODE_ENV = prevEnv;
    }

    queryRawState.error = new Error('DB offline');
    const health = await request(app).get('/api/health');
    expect(health.status).toBe(503);
    expect(health.body).toEqual({ status: 'degraded' });
    expect(health.body.service).toBeUndefined();
    expect(health.body.db).toBeUndefined();
  }, 15000);
});
