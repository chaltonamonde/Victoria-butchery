import {
  ButcheryPaymentMethod,
  CustomerTier,
  CutCostingMethod,
  ProductCategory,
  RetailButcheryStatus,
  Role,
  SellingUnit,
} from '@prisma/client';
import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { hashPassword } from '../src/lib/password.js';

const { state } = vi.hoisted(() => ({
  state: {
    branches: [] as Array<Record<string, unknown>>,
    products: [] as Array<Record<string, unknown>>,
    batches: [] as Array<Record<string, unknown>>,
    sales: [] as Array<Record<string, unknown>>,
    dailySales: [] as Array<Record<string, unknown>>,
    users: [] as Array<Record<string, unknown>>,
    sessions: [] as Array<Record<string, unknown>>,
    audits: [] as Array<Record<string, unknown>>,
  },
}));

function makeMockPrisma() {
  const h = {
    branch: {
      findUnique: vi.fn(async ({ where }: { where: { id?: string } }) =>
        state.branches.find((b) => b.id === where.id) ?? null
      ),
    },
    butcheryBranchConfig: {
      findFirst: vi.fn(async () => ({ branchId: 'br-gilgil' })),
      upsert: vi.fn(
        async ({
          where,
          update,
        }: {
          where: { branchId: string };
          update: Record<string, unknown>;
        }) => {
          const b = state.branches.find((x) => x.id === where.branchId)!;
          const cfg = b.butcheryConfig as Record<string, unknown>;
          Object.assign(cfg, update);
          return cfg;
        }
      ),
    },
    product: {
      findMany: vi.fn(async () => state.products),
    },
    stockBatch: {
      findMany: vi.fn(async () => state.batches),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: { remainingKg: number } }) => {
        const b = state.batches.find((x) => x.id === where.id)!;
        b.remainingKg = data.remainingKg;
        return b;
      }),
    },
    butcherySale: {
      findUnique: vi.fn(async () => null),
      count: vi.fn(async () => state.sales.length),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const items = ((data.items as { create?: Array<Record<string, unknown>> })?.create ?? []).map(
          (i, idx) => ({ id: `it-${idx}`, ...i })
        );
        const rec = { id: `sale-${state.sales.length + 1}`, soldAt: new Date(), ...data, items };
        state.sales.push(rec);
        return rec;
      }),
    },
    butcheryDailySale: {
      findUnique: vi.fn(async () => null),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        state.dailySales.push(data);
        return data;
      }),
    },
    staffUser: {
      findUnique: vi.fn(async ({ where }: { where: { id?: string; email?: string } }) =>
        state.users.find((u) => (where.id && u.id === where.id) || (where.email && u.email === where.email)) ?? null
      ),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const u = state.users.find((x) => x.id === where.id)!;
        Object.assign(u, data);
        return u;
      }),
    },
    authSession: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const sess = {
          id: `sess-${state.sessions.length + 1}`,
          lockedAt: null,
          lockedReason: null,
          revokedAt: null,
          revokedReason: null,
          createdAt: new Date(),
          ...data,
        };
        state.sessions.push(sess);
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
          const s = state.sessions.find(
            (x) => (where.id && x.id === where.id) || (where.tokenHash && x.tokenHash === where.tokenHash)
          );
          if (!s) return null;
          if (!include?.user) return s;
          return { ...s, user: state.users.find((u) => u.id === s.userId) ?? null };
        }
      ),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const s = state.sessions.find((x) => x.id === where.id)!;
        Object.assign(s, data);
        return s;
      }),
    },
    deviceUserTrust: {
      findUnique: vi.fn(async () => null),
      findMany: vi.fn(async () => []),
      upsert: vi.fn(async () => ({})),
    },
    auditLog: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        state.audits.push(data);
        return data;
      }),
    },
  };

  return {
    ...h,
    $transaction: vi.fn(async (fn: (tx: typeof h) => Promise<unknown>) => fn(h)),
  };
}

vi.mock('../src/lib/prisma.js', () => ({
  prisma: makeMockPrisma(),
}));

import { createApp } from '../src/app.js';

const app = createApp();
let adminHash = '';
let salesHash = '';

function extractCookiesAndCsrf(res: request.Response) {
  const raw = res.headers['set-cookie'];
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const cookieHeader = list.map((c) => c.split(';')[0]).join('; ');
  const csrfPair = list.find((c) => c.startsWith('vb_csrf='));
  const csrfToken = csrfPair ? csrfPair.split(';')[0].split('=')[1] : '';
  return { cookieHeader, csrfToken };
}

async function loginAs(email: string, password: string) {
  const pre = await request(app).get('/api/auth/csrf');
  const preAuth = extractCookiesAndCsrf(pre);
  const res = await request(app)
    .post('/api/auth/login')
    .set('Cookie', preAuth.cookieHeader)
    .set('x-csrf-token', preAuth.csrfToken)
    .send({ email, password });
  expect(res.status).toBe(200);
  return extractCookiesAndCsrf(res);
}

describe('Phase 5 — Branch Digital Scale Protocol & Scale-Measured Sales', () => {
  beforeAll(async () => {
    adminHash = await hashPassword('AdminP5Pass#2026');
    salesHash = await hashPassword('SalesP5Pass#2026');
  });

  beforeEach(() => {
    state.sessions = [];
    state.sales = [];
    state.dailySales = [];
    state.audits = [];
    state.branches = [
      {
        id: 'br-gilgil',
        code: 'GLG-MAIN',
        name: 'Gilgil Main Butchery',
        city: 'Gilgil',
        isCentralPlant: false,
        butcheryConfig: {
          id: 'cfg-glg',
          branchId: 'br-gilgil',
          retailStatus: RetailButcheryStatus.ACTIVE,
          isMainButchery: true,
          mpesaMode: 'SANDBOX',
          scaleProtocol: 'MANUAL_ONLY',
        },
      },
    ];
    state.products = [
      {
        id: 'prod-beef',
        sku: 'BF-STEW-MIX',
        name: 'Beef Steak & Stew Mix',
        category: ProductCategory.BEEF,
        isRawInput: false,
        unit: SellingUnit.KG,
        unitWeightKg: 1,
        standardCostPerKg: 520,
        active: true,
        tierPrices: [{ tier: CustomerTier.SMALL_BUTCHERY, priceKes: 680 }],
        butcherySetting: {
          availableInButchery: true,
          retailPriceKes: 680,
          costingMethod: CutCostingMethod.SALES_VALUE_ALLOCATION,
          manualRecipeCostKes: null,
        },
      },
    ];
    state.batches = [
      {
        id: 'bat-1',
        productId: 'prod-beef',
        branchId: 'br-gilgil',
        remainingKg: 25,
        unitCostPerKg: 520,
        expiryDate: new Date(Date.now() + 3 * 86400_000),
      },
    ];
    state.users = [
      {
        id: 'u-admin',
        name: 'David Kamau',
        email: 'admin@victoriabutchery.co.ke',
        phone: '+254700000001',
        passwordHash: adminHash,
        pinHash: null,
        pinUpdatedAt: null,
        role: Role.ADMIN,
        active: true,
        lastLoginAt: null,
        createdAt: new Date(),
        branchId: 'br-gilgil',
        branch: { id: 'br-gilgil', code: 'GLG-MAIN', name: 'Gilgil Main Butchery', city: 'Gilgil' },
      },
      {
        id: 'u-sales',
        name: 'Grace Njeri',
        email: 'sales.gilgil@victoriabutchery.co.ke',
        phone: '+254719888246',
        passwordHash: salesHash,
        pinHash: null,
        pinUpdatedAt: null,
        role: Role.BUTCHERY_SALESPERSON,
        active: true,
        lastLoginAt: null,
        createdAt: new Date(),
        branchId: 'br-gilgil',
        branch: { id: 'br-gilgil', code: 'GLG-MAIN', name: 'Gilgil Main Butchery', city: 'Gilgil' },
      },
    ];
  });

  it('persists branch scaleProtocol for Main Office, rejects Salesperson edits & invalid protocols', async () => {
    const adminAuth = await loginAs('admin@victoriabutchery.co.ke', 'AdminP5Pass#2026');
    const salesAuth = await loginAs('sales.gilgil@victoriabutchery.co.ke', 'SalesP5Pass#2026');

    const forbidden = await request(app)
      .patch('/api/butchery/branches/br-gilgil')
      .set('Cookie', salesAuth.cookieHeader)
      .set('x-csrf-token', salesAuth.csrfToken)
      .send({ scaleProtocol: 'SERIAL_CAS' });
    expect(forbidden.status).toBe(403);

    const invalid = await request(app)
      .patch('/api/butchery/branches/br-gilgil')
      .set('Cookie', adminAuth.cookieHeader)
      .set('x-csrf-token', adminAuth.csrfToken)
      .send({ scaleProtocol: 'UNKNOWN_SCALE' });
    expect(invalid.status).toBe(400);

    const ok = await request(app)
      .patch('/api/butchery/branches/br-gilgil')
      .set('Cookie', adminAuth.cookieHeader)
      .set('x-csrf-token', adminAuth.csrfToken)
      .send({ scaleProtocol: 'SERIAL_CAS' });
    expect(ok.status).toBe(200);
    expect(ok.body.branchConfig.scaleProtocol).toBe('SERIAL_CAS');
  });

  it('records scaleMeasured=true on weighed POS sale items accurately', async () => {
    const salesAuth = await loginAs('sales.gilgil@victoriabutchery.co.ke', 'SalesP5Pass#2026');
    const res = await request(app)
      .post('/api/butchery/sales')
      .set('Cookie', salesAuth.cookieHeader)
      .set('x-csrf-token', salesAuth.csrfToken)
      .send({
        clientReceiptId: 'POS-SCALE-001',
        paymentMethod: ButcheryPaymentMethod.CASH,
        items: [{ productId: 'prod-beef', quantity: 1.45, scaleMeasured: true }],
      });

    expect(res.status).toBe(201);
    expect(res.body.sale.totalKes).toBe(986); // 1.45 * 680
    const createdItems = state.sales[0].items as Array<{ scaleMeasured: boolean; weightKg: number }>;
    expect(createdItems[0].scaleMeasured).toBe(true);
    expect(createdItems[0].weightKg).toBe(1.45);
  });
});

