import {
  ButcheryPaymentMethod,
  ButcherySaleSyncState,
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
    },
    product: {
      findMany: vi.fn(async () => state.products),
    },
    stockBatch: {
      findMany: vi.fn(async () => state.batches.filter((b) => Number(b.remainingKg) > 0)),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: { remainingKg: number } }) => {
        const b = state.batches.find((x) => x.id === where.id)!;
        b.remainingKg = data.remainingKg;
        return b;
      }),
    },
    butcherySale: {
      findUnique: vi.fn(async ({ where }: { where: { clientReceiptId?: string } }) =>
        state.sales.find((s) => where.clientReceiptId && s.clientReceiptId === where.clientReceiptId) ?? null
      ),
      count: vi.fn(async () => state.sales.length),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const items = ((data.items as { create?: Array<Record<string, unknown>> })?.create ?? []).map(
          (i, idx) => ({ id: `it-${idx}`, ...i })
        );
        const rec = { id: `sale-${state.sales.length + 1}`, ...data, items };
        state.sales.push(rec);
        return rec;
      }),
    },
    butcheryDailySale: {
      findUnique: vi.fn(async ({ where }: { where: { saleCode: string } }) =>
        state.dailySales.find((d) => d.saleCode === where.saleCode) ?? null
      ),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const rec = { id: `ds-${state.dailySales.length + 1}`, ...data };
        state.dailySales.push(rec);
        return rec;
      }),
      update: vi.fn(
        async ({ where, data }: { where: { id: string }; data: Record<string, { increment?: number }> }) => {
          const rec = state.dailySales.find((d) => d.id === where.id)!;
          for (const [k, v] of Object.entries(data)) {
            if (v && typeof v === 'object' && typeof v.increment === 'number') {
              rec[k] = Number(rec[k] ?? 0) + v.increment;
            }
          }
          return rec;
        }
      ),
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
let salesHash = '';

function extractCookiesAndCsrf(res: request.Response) {
  const raw = res.headers['set-cookie'];
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const cookieHeader = list.map((c) => c.split(';')[0]).join('; ');
  const csrfPair = list.find((c) => c.startsWith('vb_csrf='));
  const csrfToken = csrfPair ? csrfPair.split(';')[0].split('=')[1] : '';
  return { cookieHeader, csrfToken };
}

async function loginSalesperson() {
  const pre = await request(app).get('/api/auth/csrf');
  const preAuth = extractCookiesAndCsrf(pre);
  const res = await request(app)
    .post('/api/auth/login')
    .set('Cookie', preAuth.cookieHeader)
    .set('x-csrf-token', preAuth.csrfToken)
    .send({ email: 'sales.gilgil@victoriabutchery.co.ke', password: 'SalesP7Pass#2026' });
  expect(res.status).toBe(200);
  return extractCookiesAndCsrf(res);
}

describe('Phase 7 — Offline POS Queue Sync (SYNCED_OFFLINE, Soft Stock Shortfall & Duplicate Safety)', () => {
  beforeAll(async () => {
    salesHash = await hashPassword('SalesP7Pass#2026');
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
        butcheryConfig: { retailStatus: RetailButcheryStatus.ACTIVE, isMainButchery: true },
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
        id: 'bat-low',
        productId: 'prod-beef',
        branchId: 'br-gilgil',
        remainingKg: 1.5, // Intentionally lower than offline 3 kg sale to test soft shortfall!
        unitCostPerKg: 520,
        expiryDate: new Date(Date.now() + 2 * 86400_000),
      },
    ];
    state.users = [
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

  it('syncs offline receipt with preserved offlineCreatedAt, handles low-stock shortfall gracefully, and deduplicates replays', async () => {
    const auth = await loginSalesperson();
    const offlineTimestamp = '2026-12-13T10:15:00.000Z';

    const payload = {
      clientReceiptId: 'POS-OFFLINE-SAT-0001',
      paymentMethod: ButcheryPaymentMethod.MPESA,
      mpesaReceiptCode: 'SLK77OFF91',
      syncState: ButcherySaleSyncState.SYNCED_OFFLINE,
      offlineCreatedAt: offlineTimestamp,
      items: [{ productId: 'prod-beef', quantity: 3.0 }],
    };

    const first = await request(app)
      .post('/api/butchery/sales')
      .set('Cookie', auth.cookieHeader)
      .set('x-csrf-token', auth.csrfToken)
      .send(payload);

    expect(first.status).toBe(201);
    expect(first.body.duplicate).toBe(false);
    expect(first.body.sale.syncState).toBe(ButcherySaleSyncState.SYNCED_OFFLINE);
    expect(first.body.sale.soldAt).toBe(offlineTimestamp);
    expect(first.body.sale.totalKes).toBe(2040);
    // Deducted remaining 1.5 kg down to 0 cleanly without failing sync
    expect(state.batches[0].remainingKg).toBe(0);
    // Synced into Main Office ButcheryDailySale for the offline receipt's actual Nairobi date (2026-12-13)
    expect(state.dailySales).toHaveLength(1);
    expect(state.dailySales[0].saleCode).toBe('POS-GLG-MAIN-2026-12-13');

    // Replay same offline receipt -> duplicate: true, 0 extra daily sales
    const replay = await request(app)
      .post('/api/butchery/sales')
      .set('Cookie', auth.cookieHeader)
      .set('x-csrf-token', auth.csrfToken)
      .send(payload);

    expect(replay.status).toBe(200);
    expect(replay.body.duplicate).toBe(true);
    expect(state.sales).toHaveLength(1);
    expect(state.dailySales[0].totalSalesKes).toBe(2040);
  });
});

