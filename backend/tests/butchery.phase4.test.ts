import {
  ButcheryCarcassDestinationType,
  ButcheryCarcassOrderStatus,
  ButcheryLossReason,
  ButcheryPaymentMethod,
  CustomerTier,
  CutCostingMethod,
  ProductCategory,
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
    losses: [] as Array<Record<string, unknown>>,
    eodCounts: [] as Array<Record<string, unknown>>,
    carcassOrders: [] as Array<Record<string, unknown>>,
    users: [] as Array<Record<string, unknown>>,
    sessions: [] as Array<Record<string, unknown>>,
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
      findMany: vi.fn(async ({ where }: { where?: { isRawInput?: boolean; active?: boolean } } = {}) =>
        state.products.filter((p) => {
          if (where?.isRawInput !== undefined && p.isRawInput !== where.isRawInput) return false;
          if (where?.active !== undefined && p.active !== where.active) return false;
          return true;
        })
      ),
    },
    stockBatch: {
      findMany: vi.fn(async () => state.batches),
    },
    butcherySale: {
      findMany: vi.fn(async () => state.sales),
    },
    butcheryLossRecord: {
      findMany: vi.fn(async () => state.losses),
    },
    butcheryEndOfDayCount: {
      findMany: vi.fn(async () => state.eodCounts),
    },
    butcheryCarcassOrder: {
      findMany: vi.fn(async () => state.carcassOrders),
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
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => data),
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

describe('Phase 4 — Carcass-to-Cut Costing P&L + Daily/Monthly Best & Slow Sellers Analytics', () => {
  beforeAll(async () => {
    adminHash = await hashPassword('AdminP4Pass#2026');
    salesHash = await hashPassword('SalesP4Pass#2026');
  });

  beforeEach(() => {
    state.sessions = [];
    state.branches = [{ id: 'br-gilgil', code: 'GLG-MAIN', name: 'Gilgil Main Butchery', city: 'Gilgil' }];
    state.products = [
      {
        id: 'raw-beef',
        sku: 'RAW-BEEF-SIDE',
        name: 'Grade A Beef Carcass Side',
        category: ProductCategory.BEEF,
        isRawInput: true,
        unit: SellingUnit.KG,
        unitWeightKg: 120,
        standardCostPerKg: 510,
        active: true,
        tierPrices: [],
        butcherySetting: null,
      },
      {
        id: 'prod-ribeye',
        sku: 'BF-RIBEYE-PRM',
        name: 'Prime Aged Beef Ribeye & Fillet',
        category: ProductCategory.BEEF,
        isRawInput: false,
        unit: SellingUnit.KG,
        unitWeightKg: 1,
        standardCostPerKg: 760,
        active: true,
        tierPrices: [{ tier: CustomerTier.SMALL_BUTCHERY, priceKes: 1140 }],
        butcherySetting: {
          availableInButchery: true,
          retailPriceKes: 1140,
          costingMethod: CutCostingMethod.SALES_VALUE_ALLOCATION,
          manualRecipeCostKes: null,
          carcassSourceProductId: 'raw-beef',
        },
      },
      {
        id: 'prod-stew',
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
          carcassSourceProductId: 'raw-beef',
        },
      },
      {
        id: 'prod-soup',
        sku: 'SUP-BONE-CUP',
        name: 'Hot Beef Bone Soup (Cup)',
        category: ProductCategory.SOUP,
        isRawInput: false,
        unit: SellingUnit.CUP,
        unitWeightKg: 0.35,
        standardCostPerKg: 32,
        active: true,
        tierPrices: [{ tier: CustomerTier.SMALL_BUTCHERY, priceKes: 80 }],
        butcherySetting: {
          availableInButchery: true,
          retailPriceKes: 80,
          costingMethod: CutCostingMethod.MANUAL_RECIPE,
          manualRecipeCostKes: 32,
          carcassSourceProductId: null,
        },
      },
      {
        id: 'prod-slow',
        sku: 'OTH-MATUMBO-KG',
        name: 'Cleaned Beef Matumbo',
        category: ProductCategory.OTHER,
        isRawInput: false,
        unit: SellingUnit.KG,
        unitWeightKg: 1,
        standardCostPerKg: 290,
        active: true,
        tierPrices: [{ tier: CustomerTier.SMALL_BUTCHERY, priceKes: 420 }],
        butcherySetting: {
          availableInButchery: true,
          retailPriceKes: 420,
          costingMethod: CutCostingMethod.SALES_VALUE_ALLOCATION,
          manualRecipeCostKes: null,
          carcassSourceProductId: 'raw-beef',
        },
      },
    ];
    state.batches = [
      { productId: 'prod-ribeye', remainingKg: 25 },
      { productId: 'prod-stew', remainingKg: 40 },
      { productId: 'prod-slow', remainingKg: 18 },
    ];
    const now = new Date();
    state.sales = [
      {
        id: 's1',
        branchId: 'br-gilgil',
        paymentMethod: ButcheryPaymentMethod.MPESA,
        cashKes: 0,
        mpesaKes: 11400,
        creditKes: 0,
        totalKes: 11400,
        estimatedCogsKes: 7600,
        totalWeightKg: 10,
        soldAt: now,
        items: [
          {
            productId: 'prod-ribeye',
            category: ProductCategory.BEEF,
            quantity: 10,
            weightKg: 10,
            lineTotalKes: 11400,
            lineCostKes: 7600,
          },
        ],
      },
      {
        id: 's2',
        branchId: 'br-gilgil',
        paymentMethod: ButcheryPaymentMethod.CASH,
        cashKes: 1600,
        mpesaKes: 0,
        creditKes: 0,
        totalKes: 1600,
        estimatedCogsKes: 640,
        totalWeightKg: 7,
        soldAt: now,
        items: [
          {
            productId: 'prod-soup',
            category: ProductCategory.SOUP,
            quantity: 20,
            weightKg: 7,
            lineTotalKes: 1600,
            lineCostKes: 640,
          },
        ],
      },
    ];
    state.losses = [
      {
        id: 'l1',
        productId: 'prod-ribeye',
        reason: ButcheryLossReason.TRIM_BONE,
        weightKg: 0.5,
        estimatedLossKes: 380,
        recordedAt: now,
      },
    ];
    state.eodCounts = [{ id: 'e1', varianceTotalKg: 0, varianceValueKes: 0, countedAt: now }];
    state.carcassOrders = [
      {
        id: 'co1',
        destinationType: ButcheryCarcassDestinationType.HOTEL_CLIENT,
        status: ButcheryCarcassOrderStatus.DELIVERED,
        estimatedWeightKg: 100,
        actualWeightKg: 100,
        estimatedTotalKes: 59000,
        actualTotalKes: 59000,
        deliveredAt: now,
        createdAt: now,
        carcassProduct: { standardCostPerKg: 510 },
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

  it('returns live P&L, Best/Slow Sellers, and Carcass Sales-Value Allocation templates for Admin', async () => {
    const auth = await loginAs('admin@victoriabutchery.co.ke', 'AdminP4Pass#2026');
    const res = await request(app)
      .get('/api/butchery/analytics?period=daily')
      .set('Cookie', auth.cookieHeader);

    expect(res.status).toBe(200);
    expect(res.body.canViewProfit).toBe(true);
    // Counter (11,400 + 1,600 = 13,000) + Hotel Carcass (59,000) = 72,000
    expect(res.body.pnlSummary.totalRevenueKes).toBe(72000);
    // COGS = 7,600 + 640 + 51,000 = 59,240; Losses = 380; Net Profit = 72,000 - 59,240 - 380 = 12,380
    expect(res.body.pnlSummary.totalCogsKes).toBe(59240);
    expect(res.body.pnlSummary.netButcheryProfitKes).toBe(12380);
    expect(res.body.trendSeries).toHaveLength(14);
    expect(res.body.bestSellers[0].sku).toBe('BF-RIBEYE-PRM');
    // Zero-sale product surfaces in slowSellers
    expect(res.body.slowSellers.some((s: { sku: string }) => s.sku === 'OTH-MATUMBO-KG')).toBe(true);
    expect(res.body.carcassCostingTemplates).toHaveLength(1);
    expect(res.body.recipeCostItems[0].sku).toBe('SUP-BONE-CUP');
    expect(res.body.recipeCostItems[0].marginPct).toBe(60);
  });

  it('strictly hides profit, COGS, and carcass costing preview from BUTCHERY_SALESPERSON', async () => {
    const auth = await loginAs('sales.gilgil@victoriabutchery.co.ke', 'SalesP4Pass#2026');
    const res = await request(app)
      .get('/api/butchery/analytics?period=monthly')
      .set('Cookie', auth.cookieHeader);

    expect(res.status).toBe(200);
    expect(res.body.canViewProfit).toBe(false);
    expect(res.body.trendSeries).toHaveLength(6);
    expect(res.body.pnlSummary.totalRevenueKes).toBe(72000);
    expect(res.body.pnlSummary.totalCogsKes).toBeNull();
    expect(res.body.pnlSummary.netButcheryProfitKes).toBeNull();
    expect(res.body.pnlSummary.lossesValueKes).toBeNull();
    expect(res.body.carcassCostingTemplates).toEqual([]);
    expect(res.body.recipeCostItems).toEqual([]);

    const forbiddenCalc = await request(app)
      .post('/api/butchery/analytics/carcass-cost-preview')
      .set('Cookie', auth.cookieHeader)
      .set('x-csrf-token', auth.csrfToken)
      .send({
        inputWeightKg: 120,
        purchaseCostPerKgKes: 510,
        trimWasteKg: 16.8,
        cuts: [{ name: 'Ribeye', yieldWeightKg: 20, retailPricePerKgKes: 1140 }],
      });
    expect(forbiddenCalc.status).toBe(403);
  });

  it('allocates carcass cost accurately across multiple cuts using Sales-Value Allocation calculator', async () => {
    const auth = await loginAs('admin@victoriabutchery.co.ke', 'AdminP4Pass#2026');
    const res = await request(app)
      .post('/api/butchery/analytics/carcass-cost-preview')
      .set('Cookie', auth.cookieHeader)
      .set('x-csrf-token', auth.csrfToken)
      .send({
        inputWeightKg: 120,
        purchaseCostPerKgKes: 510,
        trimWasteKg: 16.8,
        cuts: [
          { name: 'Ribeye & Fillet', yieldWeightKg: 20, retailPricePerKgKes: 1140 },
          { name: 'T-Bone & Sirloin', yieldWeightKg: 30, retailPricePerKgKes: 860 },
          { name: 'Beef Stew Mix', yieldWeightKg: 53.2, retailPricePerKgKes: 680 },
        ],
      });

    expect(res.status).toBe(200);
    expect(res.body.totalCarcassCostKes).toBe(61200);
    const ribeye = res.body.cuts[0];
    const stew = res.body.cuts[2];
    expect(ribeye.allocatedCostPerKgKes).toBeGreaterThan(stew.allocatedCostPerKgKes);
    const totalAllocated = res.body.cuts.reduce(
      (s: number, c: { allocatedTotalCostKes: number }) => s + c.allocatedTotalCostKes,
      0
    );
    expect(Math.abs(totalAllocated - 61200)).toBeLessThan(1);
    expect(res.body.projectedProfitKes).toBeGreaterThan(20000);
  });
});
