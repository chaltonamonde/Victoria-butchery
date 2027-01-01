import { ApprovalStatus, ApprovalType, Role } from '@prisma/client';
import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '../src/config/env.js';
import { hashPassword } from '../src/lib/password.js';
import { generateTotpCode } from '../src/lib/totp.js';

interface MockUser {
  id: string;
  name: string;
  username?: string | null;
  email: string;
  phone: string;
  passwordHash: string;
  pinHash: string | null;
  pinUpdatedAt: Date | null;
  totpSecretEnc: string | null;
  totpEnabled: boolean;
  totpEnrolledAt: Date | null;
  recoveryCodeHashes: string[];
  role: Role;
  active: boolean;
  lastLoginAt: Date | null;
  branchId: string;
  branch: { id: string; code: string; name: string; city: string };
}

interface MockSession {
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

interface MockMfaChallenge {
  id: string;
  tokenHash: string;
  userId: string;
  mode: string;
  pendingSecretEnc: string | null;
  attempts: number;
  expiresAt: Date;
  consumedAt: Date | null;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: Date;
}

const { state } = vi.hoisted(() => ({
  state: {
    users: [] as MockUser[],
    sessions: [] as MockSession[],
    challenges: [] as MockMfaChallenge[],
    audits: [] as Array<Record<string, unknown>>,
    approvals: [] as Array<Record<string, unknown>>,
  },
}));

function matchesStringFilter(actual: string | null | undefined, filter: unknown): boolean {
  if (typeof filter === 'string') return actual === filter;
  if (filter && typeof filter === 'object') {
    const f = filter as { equals?: string; mode?: string };
    if (typeof f.equals === 'string') {
      if (f.mode === 'insensitive') {
        return (actual ?? '').toLowerCase() === f.equals.toLowerCase();
      }
      return actual === f.equals;
    }
  }
  return false;
}

function matchesStaffWhere(u: MockUser, where: Record<string, unknown> | undefined): boolean {
  if (!where) return true;
  if (Array.isArray(where.OR)) {
    const orMatched = where.OR.some((sub) =>
      matchesStaffWhere(u, sub as Record<string, unknown>)
    );
    if (!orMatched) return false;
  }
  if (where.id !== undefined) {
    if (typeof where.id === 'string' && u.id !== where.id) return false;
    if (where.id && typeof where.id === 'object' && 'not' in where.id) {
      if (u.id === (where.id as { not: string }).not) return false;
    }
  }
  if (where.email !== undefined && !matchesStringFilter(u.email, where.email)) return false;
  if (where.username !== undefined && !matchesStringFilter(u.username, where.username)) return false;
  return true;
}

function buildMockModels() {
  return {
    staffUser: {
      findUnique: vi.fn(
        async ({ where }: { where: { id?: string; email?: string; username?: string } }) => {
          return (
            state.users.find(
              (u) =>
                (where.id && u.id === where.id) ||
                (where.email && u.email === where.email) ||
                (where.username && u.username === where.username)
            ) ?? null
          );
        }
      ),
      findFirst: vi.fn(async ({ where }: { where?: Record<string, unknown> }) => {
        return state.users.find((u) => matchesStaffWhere(u, where)) ?? null;
      }),
      findUniqueOrThrow: vi.fn(
        async ({ where }: { where: { id?: string; email?: string; username?: string } }) => {
          const found = state.users.find(
            (u) =>
              (where.id && u.id === where.id) ||
              (where.email && u.email === where.email) ||
              (where.username && u.username === where.username)
          );
          if (!found) throw new Error('User not found');
          return found;
        }
      ),
      findMany: vi.fn(async () => state.users),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const created: MockUser = {
          id: `usr-${state.users.length + 1}`,
          username: null,
          pinHash: null,
          pinUpdatedAt: null,
          totpSecretEnc: null,
          totpEnabled: false,
          totpEnrolledAt: null,
          recoveryCodeHashes: [],
          active: true,
          lastLoginAt: null,
          branch: { id: 'br-1', code: 'NKR-HQ', name: 'Nakuru HQ', city: 'Nakuru' },
          ...(data as Partial<MockUser>),
        } as MockUser;
        state.users.push(created);
        return created;
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const u = state.users.find((x) => x.id === where.id)!;
        Object.assign(u, data);
        return u;
      }),
    },
    authSession: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const s: MockSession = {
          id: `sess-${state.sessions.length + 1}`,
          lockedAt: null,
          lockedReason: null,
          revokedAt: null,
          revokedReason: null,
          deviceHash: null,
          ipAddress: null,
          userAgent: null,
          createdAt: new Date(),
          ...(data as Partial<MockSession>),
        } as MockSession;
        state.sessions.push(s);
        return s;
      }),
      findUnique: vi.fn(async ({ where, include }: { where: { id?: string; tokenHash?: string }; include?: { user?: unknown } }) => {
        const s = state.sessions.find(
          (x) => (where.id && x.id === where.id) || (where.tokenHash && x.tokenHash === where.tokenHash)
        );
        if (!s) return null;
        if (!include?.user) return s;
        return { ...s, user: state.users.find((u) => u.id === s.userId) ?? null };
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const s = state.sessions.find((x) => x.id === where.id)!;
        Object.assign(s, data);
        return s;
      }),
      updateMany: vi.fn(async ({ where, data }: { where: { userId?: string; revokedAt?: null }; data: Record<string, unknown> }) => {
        let count = 0;
        for (const s of state.sessions) {
          if (where.userId && s.userId !== where.userId) continue;
          if (where.revokedAt === null && s.revokedAt !== null) continue;
          Object.assign(s, data);
          count += 1;
        }
        return { count };
      }),
    },
    authMfaChallenge: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row: MockMfaChallenge = {
          id: `mfa-${state.challenges.length + 1}`,
          pendingSecretEnc: null,
          attempts: 0,
          consumedAt: null,
          ipAddress: null,
          userAgent: null,
          createdAt: new Date(),
          ...(data as Partial<MockMfaChallenge>),
        } as MockMfaChallenge;
        state.challenges.push(row);
        return row;
      }),
      findUnique: vi.fn(async ({ where, include }: { where: { tokenHash?: string }; include?: { user?: unknown } }) => {
        const row = state.challenges.find((c) => c.tokenHash === where.tokenHash);
        if (!row) return null;
        if (!include?.user) return row;
        return { ...row, user: state.users.find((u) => u.id === row.userId) ?? null };
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = state.challenges.find((c) => c.id === where.id)!;
        Object.assign(row, data);
        return row;
      }),
      updateMany: vi.fn(
        async ({
          where,
          data,
        }: {
          where: { id?: string; consumedAt?: null };
          data: Record<string, unknown>;
        }) => {
          let count = 0;
          for (const row of state.challenges) {
            if (where.id && row.id !== where.id) continue;
            if (where.consumedAt === null && row.consumedAt !== null) continue;
            Object.assign(row, data);
            count += 1;
          }
          return { count };
        }
      ),
    },
    deviceUserTrust: {
      findUnique: vi.fn(async () => null),
      upsert: vi.fn(async ({ create }: { create: Record<string, unknown> }) => create),
      updateMany: vi.fn(async () => ({ count: 0 })),
    },
    auditLog: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        state.audits.push(data);
        return data;
      }),
      findMany: vi.fn(async ({ where }: { where?: { module?: { in?: string[] } | string } }) => {
        if (!where?.module) return state.audits;
        if (typeof where.module === 'string') {
          return state.audits.filter((a) => a.module === where.module);
        }
        const allowed = where.module.in ?? [];
        return state.audits.filter((a) => allowed.includes(String(a.module)));
      }),
    },
    approvalRequest: {
      findUniqueOrThrow: vi.fn(async ({ where }: { where: { id: string } }) => {
        const row = state.approvals.find((a) => a.id === where.id);
        if (!row) throw new Error('Approval not found');
        return row;
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = state.approvals.find((a) => a.id === where.id)!;
        Object.assign(row, data);
        return row;
      }),
    },
    roleNotification: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => data),
      createMany: vi.fn(async () => ({ count: 1 })),
    },
    branch: {
      findMany: vi.fn(async () => [
        { id: 'br-1', code: 'NKR-HQ', name: 'Nakuru HQ', city: 'Nakuru', isCentralPlant: true },
        { id: 'br-gilgil', code: 'GIL-01', name: 'Gilgil Main Butchery', city: 'Gilgil', isCentralPlant: false },
      ]),
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
        where.id === 'br-gilgil'
          ? {
              id: 'br-gilgil',
              code: 'GIL-01',
              name: 'Gilgil Main Butchery',
              city: 'Gilgil',
              isCentralPlant: false,
              butcheryConfig: { branchId: 'br-gilgil', isMainButchery: true, retailStatus: 'ACTIVE' },
            }
          : null
      ),
    },
    butcheryBranchConfig: {
      findFirst: vi.fn(async () => ({ branchId: 'br-gilgil', isMainButchery: true, retailStatus: 'ACTIVE' })),
    },
    butcheryCarcassOrder: { findMany: vi.fn(async () => []) },
    clientDebt: { findMany: vi.fn(async () => []) },
    paymentRecord: { findMany: vi.fn(async () => []) },
    cashTransaction: { findMany: vi.fn(async () => []) },
    butcheryDailySale: { findMany: vi.fn(async () => []) },
    cashAccount: { findMany: vi.fn(async () => []) },
    purchaseOrder: { findMany: vi.fn(async () => []) },
    supplierInvoice: { findMany: vi.fn(async () => []) },
    order: {
      findMany: vi.fn(async () => [
        {
          id: 'ord-1',
          orderNumber: 'ORD-001',
          customerId: 'cust-1',
          branchId: 'br-1',
          status: 'DISPATCHED',
          subtotalKes: 5000,
          vatKes: 0,
          totalKes: 5000,
          actualCogsKes: 3200,
          items: [],
          customer: { id: 'cust-1', name: 'Naivas Ltd', tier: 'KEY_SUPERMARKET' },
          branch: { id: 'br-1', name: 'Nakuru HQ', code: 'NKR-HQ' },
          createdBy: { id: 'usr-ops', name: 'Ops Manager', role: Role.OPS },
        },
      ]),
    },
    coldRoom: { findMany: vi.fn(async () => [{ id: 'cr-1', name: 'Chiller 1', branchId: 'br-1' }]) },
    product: {
      findMany: vi.fn(async () => [
        {
          id: 'prod-1',
          sku: 'BF-01',
          name: 'Beef Sirloin',
          category: 'BEEF',
          isRawInput: false,
          unit: 'KG',
          unitWeightKg: 1,
          standardCostPerKg: 540,
          reorderLevelKg: 50,
          taxCategory: 'EXEMPT',
          active: true,
          updatedAt: new Date(),
          tierPrices: [{ tier: 'KEY_SUPERMARKET', priceKes: 890 }],
          butcherySetting: { retailPriceKes: 920, updatedByName: 'Admin' },
        },
      ]),
    },
    customer: {
      findMany: vi.fn(async () => [
        {
          id: 'cust-1',
          code: 'CLT-001',
          name: 'Naivas Ltd',
          tier: 'KEY_SUPERMARKET',
          kraPin: 'P051111111A',
          creditLimitKes: 500000,
          currentBalanceKes: 120000,
          active: true,
        },
      ]),
    },
    stockBatch: {
      findMany: vi.fn(async () => [
        {
          id: 'b-1',
          batchCode: 'NKR-01',
          locationStage: 'STORE',
          productId: 'prod-1',
          remainingKg: 100,
          reservedKg: 10,
          unitCostPerKg: 540,
          expiryDate: new Date(Date.now() + 86400_000 * 5),
          product: { id: 'prod-1', sku: 'BF-01', name: 'Beef Sirloin', category: 'BEEF', unit: 'KG', reorderLevelKg: 50 },
          branch: { id: 'br-1', code: 'NKR-HQ', name: 'Nakuru HQ' },
          coldRoom: { id: 'cr-1', name: 'Chiller 1' },
        },
      ]),
    },
    storeMovement: { findMany: vi.fn(async () => []) },
    wastageAdjustment: { findMany: vi.fn(async () => []) },
    butcheryLossRecord: { findMany: vi.fn(async () => []) },
    processingRun: {
      findMany: vi.fn(async () => [
        {
          id: 'run-1',
          runCode: 'PRC-001',
          operatorName: 'Production Staff',
          inputCostTotalKes: 25000,
          inputWeightKg: 50,
          totalOutputKg: 42,
          trimWasteKg: 6,
          shrinkageLossKg: 2,
          yieldPercent: 84,
          createdAt: new Date(),
          inputProduct: { id: 'prod-raw', sku: 'RAW-01', name: 'Beef Forequarter' },
          outputs: [{ id: 'out-1', allocatedCostPerKg: 595, allocatedTotalKes: 25000 }],
        },
      ]),
    },
    priceHistory: {
      findMany: vi.fn(async () => [
        {
          id: 'ph-1',
          productId: 'prod-1',
          priceType: 'STANDARD_COST',
          oldPriceKes: 500,
          newPriceKes: 540,
          reason: 'Cost update',
          changedByName: 'Finance',
          changedByRole: Role.FINANCE,
          changedAt: new Date(),
          product: { id: 'prod-1', sku: 'BF-01', name: 'Beef Sirloin', unit: 'KG' },
        },
        {
          id: 'ph-2',
          productId: 'prod-1',
          priceType: 'RETAIL_PRICE',
          oldPriceKes: 880,
          newPriceKes: 920,
          reason: 'Retail update',
          changedByName: 'Admin',
          changedByRole: Role.ADMIN,
          changedAt: new Date(),
          product: { id: 'prod-1', sku: 'BF-01', name: 'Beef Sirloin', unit: 'KG' },
        },
      ]),
    },
    butcheryMpesaPrompt: { findUnique: vi.fn(async () => null) },
  };
}

vi.mock('../src/lib/prisma.js', () => {
  const models = buildMockModels();
  return {
    prisma: {
      $queryRaw: vi.fn(async () => [{ ok: 1 }]),
      $transaction: async (ops: unknown) => {
        if (typeof ops === 'function') {
          return (ops as (tx: typeof models) => Promise<unknown>)(models);
        }
        return Promise.all(ops as Promise<unknown>[]);
      },
      ...models,
    },
  };
});

const { createApp } = await import('../src/app.js');
const { resetLoginRateLimit } = await import('../src/routes/auth.routes.js');

describe('Phase 2 Security Hardening — Headers, RBAC, Lockouts, Passwords, Audit, M-Pesa & TOTP 2FA', () => {
  const app = createApp();
  let legacyPwdHash = '';

  beforeAll(async () => {
    // Deliberately use a simple 8-char legacy password to prove existing users are NEVER locked out on login!
    legacyPwdHash = await hashPassword('oldpwd88');
  });

  beforeEach(() => {
    vi.clearAllMocks();
    resetLoginRateLimit();
    state.sessions = [];
    state.challenges = [];
    state.audits = [];
    state.approvals = [
      {
        id: 'apr-ops-1',
        type: ApprovalType.CREDIT_OVERRIDE,
        title: 'Ops approval item',
        subtitle: 'Test',
        metricBadge: '10 kg',
        requestedByName: 'Store',
        requiredRole: Role.OPS,
        status: ApprovalStatus.PENDING,
        referenceId: 'ref-1',
      },
    ];
    const hq = { id: 'br-1', code: 'NKR-HQ', name: 'Nakuru HQ', city: 'Nakuru' };
    state.users = Object.values(Role).map((role, idx) => ({
      id: `usr-${role.toLowerCase()}`,
      name: `${role} Staff`,
      email: `${role.toLowerCase()}@victoriabutchery.co.ke`,
      phone: `+25471000000${idx}`,
      passwordHash: legacyPwdHash,
      pinHash: null,
      pinUpdatedAt: null,
      totpSecretEnc: null,
      totpEnabled: false,
      totpEnrolledAt: null,
      recoveryCodeHashes: [],
      role,
      active: true,
      lastLoginAt: null,
      branchId: 'br-1',
      branch: hq,
    }));
  });

  async function signInNoMfa(role: Role) {
    const agent = request.agent(app);
    const res = await agent.post('/api/auth/login').send({
      email: `${role.toLowerCase()}@victoriabutchery.co.ke`,
      password: 'oldpwd88',
    });
    expect(res.status).toBe(200);
    return { agent, csrfToken: res.body.csrfToken as string };
  }

  it('sets noindex, DENY framing, Permissions-Policy, plain 404 on unknown API paths, and minimal /api/health', async () => {
    const health = await request(app).get('/api/health');
    expect(health.status).toBe(200);
    expect(health.body).toEqual({ status: 'ok' });
    expect(health.headers['x-robots-tag']).toBe('noindex, nofollow, noarchive');
    expect(health.headers['x-frame-options']).toBe('DENY');
    expect(health.headers['permissions-policy']).toContain('camera=()');
    expect(health.headers['content-security-policy']).toContain("frame-ancestors 'none'");

    const unknown = await request(app).get('/api/does-not-exist-anywhere');
    expect(unknown.status).toBe(404);
    expect(unknown.body.error.message).toBe('Not found.');
    expect(unknown.headers['x-robots-tag']).toBe('noindex, nofollow, noarchive');
  });

  it('blocks confirmed out-of-role leaks on /catalog/overview, /approvals/:id/decision, and /finance cost views', async () => {
    // STORE, PRODUCTION, BUTCHERY_SALESPERSON must NOT see B2B customers or tierPrices on /catalog/overview
    for (const restricted of [Role.STORE, Role.PRODUCTION, Role.BUTCHERY_SALESPERSON, Role.PROCUREMENT]) {
      const s = await signInNoMfa(restricted);
      const cat = await s.agent.get('/api/catalog/overview');
      expect(cat.status).toBe(200);
      expect(cat.body.customers).toEqual([]);
      expect(cat.body.products[0].tierPrices).toEqual([]);
      expect(cat.body.products[0].standardCostPerKg).toBeUndefined();
    }

    // STORE must be refused (403) when trying to decide an OPS approval
    const store = await signInNoMfa(Role.STORE);
    const storeApr = await store.agent
      .post('/api/approvals/apr-ops-1/decision')
      .set('X-CSRF-Token', store.csrfToken)
      .send({ decision: 'APPROVED' });
    expect(storeApr.status).toBe(403);

    // OPS must NOT see unit costs / margins on /finance/stock-control & /finance/items-prices
    const ops = await signInNoMfa(Role.OPS);
    const opsStock = await ops.agent.get('/api/finance/stock-control');
    expect(opsStock.status).toBe(200);
    expect(opsStock.body.summary.totalStockValueKes).toBeNull();
    expect(opsStock.body.batches[0].unitCostPerKg).toBeNull();

    const opsPrices = await ops.agent.get('/api/finance/items-prices');
    expect(opsPrices.status).toBe(200);
    expect(opsPrices.body.items[0].standardCostPerKg).toBeNull();
    expect(opsPrices.body.items[0].marginPct).toBeNull();
    expect(opsPrices.body.history.some((h: { priceType: string }) => h.priceType === 'STANDARD_COST')).toBe(false);

    // FINANCE still sees full costs & margins
    const fin = await signInNoMfa(Role.FINANCE);
    const finPrices = await fin.agent.get('/api/finance/items-prices');
    expect(finPrices.status).toBe(200);
    expect(finPrices.body.items[0].standardCostPerKg).toBe(540);
    expect(finPrices.body.history).toHaveLength(2);
  });

  it('enforces per-account lockout across rotating IPs, strong password complexity, and audited role change', async () => {
    // 8 failed attempts from 8 DIFFERENT IPs still lock the target account!
    for (let i = 1; i <= 8; i += 1) {
      const fail = await request(app)
        .post('/api/auth/login')
        .set('X-Forwarded-For', `102.0.1.${i}`)
        .send({ email: 'cashier@victoriabutchery.co.ke', password: 'WrongPassword!' });
      expect(fail.status).toBe(401);
    }

    const locked = await request(app)
      .post('/api/auth/login')
      .set('X-Forwarded-For', '102.0.1.99')
      .send({ email: 'cashier@victoriabutchery.co.ke', password: 'oldpwd88' });
    expect(locked.status).toBe(429);
    expect(locked.body.error.code).toBe('TOO_MANY_ATTEMPTS');
    expect(state.audits.some((a) => a.action === 'AUTH_LOGIN_LOCKOUT')).toBe(true);

    // Admin signs in with existing legacy 8-char password (no lockout!) and tests strong password rule
    const admin = await signInNoMfa(Role.ADMIN);
    const weakCreate = await admin.agent
      .post('/api/users')
      .set('X-CSRF-Token', admin.csrfToken)
      .send({
        name: 'New Clerk',
        email: 'clerk@victoriabutchery.co.ke',
        phone: '+254712345678',
        password: 'weakpassword',
        role: Role.STORE,
        branchId: 'br-1',
      });
    expect(weakCreate.status).toBe(400);

    const strongCreate = await admin.agent
      .post('/api/users')
      .set('X-CSRF-Token', admin.csrfToken)
      .set('X-Forwarded-For', '102.5.5.5')
      .send({
        name: 'New Clerk',
        email: 'clerk@victoriabutchery.co.ke',
        phone: '+254712345678',
        password: 'Strong#Meat2026!',
        role: Role.STORE,
        branchId: 'br-1',
      });
    expect(strongCreate.status).toBe(201);
    const createdAudit = state.audits.find((a) => a.action === 'USER_PROVISIONED');
    expect(createdAudit?.ipAddress).toBe('102.5.5.5');

    // Role change revokes active sessions and logs USER_ROLE_CHANGED with IP
    const clerkId = strongCreate.body.user.id as string;
    const roleChange = await admin.agent
      .patch(`/api/users/${clerkId}/role`)
      .set('X-CSRF-Token', admin.csrfToken)
      .set('X-Forwarded-For', '102.5.5.5')
      .send({ role: Role.PRODUCTION });
    expect(roleChange.status).toBe(200);
    expect(roleChange.body.user.role).toBe(Role.PRODUCTION);
    expect(state.audits.some((a) => a.action === 'USER_ROLE_CHANGED' && a.ipAddress === '102.5.5.5')).toBe(true);

    // Admin can rename any user freely and audit log records old -> new name; blank/short names reject 400
    const badRename = await admin.agent
      .patch(`/api/users/${clerkId}/name`)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ name: 'A' });
    expect(badRename.status).toBe(400);

    const renameRes = await admin.agent
      .patch(`/api/users/${clerkId}/name`)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ name: 'Grace Wanjiku Lead' });
    expect(renameRes.status).toBe(200);
    expect(renameRes.body.user.name).toBe('Grace Wanjiku Lead');
    expect(
      state.audits.some(
        (a) =>
          a.action === 'USER_NAME_CHANGED' &&
          a.oldValue === 'New Clerk' &&
          a.newValue === 'Grace Wanjiku Lead'
      )
    ).toBe(true);

    // Non-Admin (Ops) cannot rename users (403)
    const opsUser = await signInNoMfa(Role.OPS);
    const opsRenameBlocked = await opsUser.agent
      .patch(`/api/users/${clerkId}/name`)
      .set('X-CSRF-Token', opsUser.csrfToken)
      .send({ name: 'Unauthorized Rename' });
    expect(opsRenameBlocked.status).toBe(403);

    // Admin sets login username on existing user & user can sign in with it case-insensitively
    const badUsername = await admin.agent
      .patch(`/api/users/${clerkId}`)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ username: 'bad name with spaces' });
    expect(badUsername.status).toBe(400);

    const setUsernameRes = await admin.agent
      .patch(`/api/users/${clerkId}`)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ name: 'Grace Wanjiku Lead', username: 'Grace.Fin' });
    expect(setUsernameRes.status).toBe(200);
    expect(setUsernameRes.body.user.username).toBe('grace.fin');

    const clerkLoginByUsername = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'GRACE.FIN', password: 'Strong#Meat2026!' });
    expect(clerkLoginByUsername.status).toBe(200);
    expect(clerkLoginByUsername.body.user.username).toBe('grace.fin');

    // Duplicate username is blocked 409, and Admin can provision a new user directly with username
    const secondWithDupUsername = await admin.agent
      .post('/api/users')
      .set('X-CSRF-Token', admin.csrfToken)
      .send({
        name: 'Store Peter',
        username: 'grace.fin',
        email: 'store.peter@victoriabutchery.co.ke',
        phone: '+254712345679',
        password: 'Strong#Meat2026!',
        role: Role.STORE,
        branchId: 'br-1',
      });
    expect(secondWithDupUsername.status).toBe(409);

    const secondUserCreate = await admin.agent
      .post('/api/users')
      .set('X-CSRF-Token', admin.csrfToken)
      .send({
        name: 'Store Peter',
        username: 'store.peter',
        email: 'store.peter@victoriabutchery.co.ke',
        phone: '+254712345679',
        password: 'Strong#Meat2026!',
        role: Role.STORE,
        branchId: 'br-1',
      });
    expect(secondUserCreate.status).toBe(201);
    expect(secondUserCreate.body.user.username).toBe('store.peter');

    const storeLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'store.peter', password: 'Strong#Meat2026!' });
    expect(storeLogin.status).toBe(200);
    expect(storeLogin.body.user.id).toBe(secondUserCreate.body.user.id);

    // Clearing username via empty string resets username to null cleanly
    const clearUsernameRes = await admin.agent
      .patch(`/api/users/${clerkId}`)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ username: '' });
    expect(clearUsernameRes.status).toBe(200);
    expect(clearUsernameRes.body.user.username).toBeNull();

    // Security-only audit filter works for Admin
    const secAudit = await admin.agent.get('/api/reports/audit?securityOnly=true');
    expect(secAudit.status).toBe(200);
    expect(secAudit.body.auditLog.length).toBeGreaterThan(0);
  });

  it('hardens butchery M-Pesa callback with fail-closed token + header support', async () => {
    const mutableEnv = env as { MPESA_CALLBACK_TOKEN: string };
    const prevToken = mutableEnv.MPESA_CALLBACK_TOKEN;
    mutableEnv.MPESA_CALLBACK_TOKEN = 'super-secret-callback-token-32ch';
    try {
      const noToken = await request(app)
        .post('/api/butchery/mpesa/callback')
        .send({ Body: { stkCallback: { CheckoutRequestID: 'ws_1', ResultCode: 0 } } });
      expect(noToken.status).toBe(403);

      const headerTokenOk = await request(app)
        .post('/api/butchery/mpesa/callback')
        .set('x-mpesa-callback-token', 'super-secret-callback-token-32ch')
        .send({ Body: { stkCallback: { CheckoutRequestID: 'ws_1', ResultCode: 0 } } });
      expect(headerTokenOk.status).toBe(200);
      expect(headerTokenOk.body).toEqual({ ResultCode: 0, ResultDesc: 'Accepted' });
    } finally {
      mutableEnv.MPESA_CALLBACK_TOKEN = prevToken;
    }
  });

  it('enforces guided TOTP 2FA enrollment, verification, single-use recovery codes, and Admin reset for Finance/Manager/Director', async () => {
    const mutableEnv = env as { MFA_ENFORCE_PRIVILEGED_ROLES: boolean };
    const prevMfa = mutableEnv.MFA_ENFORCE_PRIVILEGED_ROLES;
    mutableEnv.MFA_ENFORCE_PRIVILEGED_ROLES = true;
    try {
      // 1. Operational role (STORE) logs in directly without 2FA
      const storeRes = await request(app).post('/api/auth/login').send({
        email: 'store@victoriabutchery.co.ke',
        password: 'oldpwd88',
      });
      expect(storeRes.status).toBe(200);
      expect(storeRes.body.mfaRequired).toBeUndefined();
      expect(storeRes.body.user.role).toBe(Role.STORE);

      // 2. Finance first-time login prompts ENROLL with local QR code & NO session cookie yet
      const finAgent = request.agent(app);
      const finLogin1 = await finAgent.post('/api/auth/login').send({
        email: 'finance@victoriabutchery.co.ke',
        password: 'oldpwd88',
      });
      expect(finLogin1.status).toBe(200);
      expect(finLogin1.body.mfaRequired).toBe(true);
      expect(finLogin1.body.mfaMode).toBe('ENROLL');
      expect(finLogin1.body.qrCodeDataUrl).toMatch(/^data:image\/png;base64,/);
      expect(finLogin1.body.manualKey).toBeTruthy();
      expect((await finAgent.get('/api/bootstrap')).status).toBe(401);

      // Wrong 6-digit code fails 401
      const badEnroll = await finAgent.post('/api/auth/2fa/enroll').send({
        challengeToken: finLogin1.body.challengeToken,
        code: '000000',
      });
      expect(badEnroll.status).toBe(401);

      // Valid TOTP code completes enrollment & returns 8 recovery codes
      const secret = String(finLogin1.body.manualKey).replace(/\s+/g, '');
      const validCode = generateTotpCode(secret);
      const okEnroll = await finAgent.post('/api/auth/2fa/enroll').send({
        challengeToken: finLogin1.body.challengeToken,
        code: validCode,
      });
      expect(okEnroll.status).toBe(200);
      expect(okEnroll.body.user.totpEnabled).toBe(true);
      expect(okEnroll.body.recoveryCodes).toHaveLength(8);
      const firstRecoveryCode = okEnroll.body.recoveryCodes[0] as string;

      // Now Finance is authenticated!
      expect((await finAgent.get('/api/auth/me')).status).toBe(200);

      // 3. Returning Finance login prompts VERIFY -> succeeds with single-use recovery code -> replay fails!
      const finAgent2 = request.agent(app);
      const finLogin2 = await finAgent2.post('/api/auth/login').send({
        email: 'finance@victoriabutchery.co.ke',
        password: 'oldpwd88',
      });
      expect(finLogin2.status).toBe(200);
      expect(finLogin2.body.mfaMode).toBe('VERIFY');

      const recVerify = await finAgent2.post('/api/auth/2fa/verify').send({
        challengeToken: finLogin2.body.challengeToken,
        code: firstRecoveryCode,
      });
      expect(recVerify.status).toBe(200);
      expect(recVerify.body.usedRecoveryCode).toBe(true);
      expect(recVerify.body.remainingRecoveryCodes).toBe(7);

      // Trying to reuse the same recovery code on a new login fails 401!
      const finLogin3 = await request(app).post('/api/auth/login').send({
        email: 'finance@victoriabutchery.co.ke',
        password: 'oldpwd88',
      });
      const recReplay = await request(app).post('/api/auth/2fa/verify').send({
        challengeToken: finLogin3.body.challengeToken,
        code: firstRecoveryCode,
      });
      expect(recReplay.status).toBe(401);

      // 4. Admin enrolls & resets Finance 2FA cleanly
      const adminAgent = request.agent(app);
      const adminLogin = await adminAgent.post('/api/auth/login').send({
        email: 'admin@victoriabutchery.co.ke',
        password: 'oldpwd88',
      });
      const adminSecret = String(adminLogin.body.manualKey).replace(/\s+/g, '');
      const adminEnroll = await adminAgent.post('/api/auth/2fa/enroll').send({
        challengeToken: adminLogin.body.challengeToken,
        code: generateTotpCode(adminSecret),
      });
      expect(adminEnroll.status).toBe(200);

      const reset2fa = await adminAgent
        .delete('/api/users/usr-finance/2fa')
        .set('X-CSRF-Token', adminEnroll.body.csrfToken);
      expect(reset2fa.status).toBe(200);
      expect(state.users.find((u) => u.id === 'usr-finance')?.totpEnabled).toBe(false);
      expect(state.audits.some((a) => a.action === 'AUTH_2FA_RESET')).toBe(true);
    } finally {
      mutableEnv.MFA_ENFORCE_PRIVILEGED_ROLES = prevMfa;
    }
  }, 15000);

  it('rejects default Victoria#2026! password via isBlockedDefaultSeedPassword case-insensitively', async () => {
    const { isBlockedDefaultSeedPassword, strongPasswordSchema } = await import('../src/lib/password.js');
    expect(isBlockedDefaultSeedPassword('Victoria#2026!')).toBe(true);
    expect(isBlockedDefaultSeedPassword('victoria#2026!')).toBe(true);
    expect(isBlockedDefaultSeedPassword('VICTORIA#2026!')).toBe(true);
    expect(strongPasswordSchema.safeParse('LaunchStrong#99!').success).toBe(true);
  });

  it('blocks cost/cash leaks to OPS and allows FINANCE read on /butchery/orders-debts', async () => {
    const opsAgent = request.agent(app);
    const opsLogin = await opsAgent.post('/api/auth/login').send({
      email: 'ops@victoriabutchery.co.ke',
      password: 'oldpwd88',
    });
    expect(opsLogin.status).toBe(200);
    // Disable TOTP enforcement check if OPS requires 2FA, otherwise opsLogin already authenticates or needs enroll
    let opsAuthed = opsAgent;
    if (opsLogin.body.mfaRequired && opsLogin.body.manualKey) {
      const secret = String(opsLogin.body.manualKey).replace(/\s+/g, '');
      const enrollRes = await opsAgent.post('/api/auth/2fa/enroll').send({
        challengeToken: opsLogin.body.challengeToken,
        code: generateTotpCode(secret),
      });
      expect(enrollRes.status).toBe(200);
      opsAuthed = opsAgent;
    }

    const opsFinOverview = await opsAuthed.get('/api/finance/overview');
    expect(opsFinOverview.status).toBe(200);
    expect(opsFinOverview.body.cashSummary).toBeNull();
    expect(opsFinOverview.body.clientDebts).toEqual([]);

    const opsOrders = await opsAuthed.get('/api/orders');
    expect(opsOrders.status).toBe(200);
    for (const o of opsOrders.body.orders ?? []) {
      expect(o.actualCogsKes).toBeUndefined();
    }

    const opsRuns = await opsAuthed.get('/api/processing/runs');
    expect(opsRuns.status).toBe(200);
    for (const r of opsRuns.body.runs ?? []) {
      expect(r.inputCostTotalKes).toBe(0);
    }

    // Also test direct login as FINANCE when MFA flag is false
    const MutableEnv = env as { MFA_ENFORCE_PRIVILEGED_ROLES: boolean };
    const prev = MutableEnv.MFA_ENFORCE_PRIVILEGED_ROLES;
    MutableEnv.MFA_ENFORCE_PRIVILEGED_ROLES = false;
    try {
      const finAgent = request.agent(app);
      const finLogin = await finAgent.post('/api/auth/login').send({
        email: 'finance@victoriabutchery.co.ke',
        password: 'oldpwd88',
      });
      expect(finLogin.status).toBe(200);
      const finDebts = await finAgent.get('/api/butchery/orders-debts');
      expect(finDebts.status).toBe(200);
    } finally {
      MutableEnv.MFA_ENFORCE_PRIVILEGED_ROLES = prev;
    }
  });
});

