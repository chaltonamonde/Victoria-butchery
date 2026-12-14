import {
  ButcheryLossReason,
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

interface MockBatch {
  id: string;
  batchCode: string;
  productId: string;
  branchId: string;
  coldRoomId: string;
  initialKg: number;
  remainingKg: number;
  reservedKg: number;
  unitCostPerKg: number;
  receivedDate: Date;
  expiryDate: Date;
  sourceType: string;
  locationStage: string;
  qualityGrade: string;
}

interface MockCustomer {
  id: string;
  code: string;
  name: string;
  phone: string;
  tier: CustomerTier;
  city: string;
  branchId: string;
  creditLimitKes: number;
  currentBalanceKes: number;
  overdueDays: number;
  active: boolean;
}

const { state } = vi.hoisted(() => ({
  state: {
    branches: [] as Array<Record<string, unknown>>,
    coldRooms: [] as Array<Record<string, unknown>>,
    products: [] as Array<Record<string, unknown>>,
    batches: [] as MockBatch[],
    customers: [] as MockCustomer[],
    users: [] as Array<Record<string, unknown>>,
    sessions: [] as Array<Record<string, unknown>>,
    sales: [] as Array<Record<string, unknown>>,
    dailySales: [] as Array<Record<string, unknown>>,
    clientDebts: [] as Array<Record<string, unknown>>,
    losses: [] as Array<Record<string, unknown>>,
    eodCounts: [] as Array<Record<string, unknown>>,
    notifications: [] as Array<Record<string, unknown>>,
    audits: [] as Array<Record<string, unknown>>,
  },
}));

function makeMockPrisma() {
  const h = {
    branch: {
      findUnique: vi.fn(async ({ where }: { where: { id?: string; code?: string } }) =>
        state.branches.find((b) => (where.id && b.id === where.id) || (where.code && b.code === where.code)) ?? null
      ),
      findMany: vi.fn(async () => state.branches),
    },
    butcheryBranchConfig: {
      findFirst: vi.fn(async () => ({ branchId: 'br-gilgil' })),
    },
    coldRoom: {
      findFirst: vi.fn(async ({ where }: { where: { branchId: string } }) =>
        state.coldRooms.find((c) => c.branchId === where.branchId) ?? null
      ),
    },
    product: {
      findMany: vi.fn(async ({ where }: { where?: { id?: { in?: string[] }; isRawInput?: boolean; active?: boolean } } = {}) =>
        state.products.filter((p) => {
          if (where?.id?.in && !where.id.in.includes(String(p.id))) return false;
          if (where?.isRawInput !== undefined && p.isRawInput !== where.isRawInput) return false;
          if (where?.active !== undefined && p.active !== where.active) return false;
          return true;
        })
      ),
      findUnique: vi.fn(async ({ where }: { where: { id?: string; sku?: string } }) =>
        state.products.find((p) => (where.id && p.id === where.id) || (where.sku && p.sku === where.sku)) ?? null
      ),
    },
    stockBatch: {
      findMany: vi.fn(
        async ({
          where,
        }: {
          where?: { branchId?: string; productId?: string; remainingKg?: { gt?: number } };
        } = {}) =>
          state.batches
            .filter((b) => {
              if (where?.branchId && b.branchId !== where.branchId) return false;
              if (where?.productId && b.productId !== where.productId) return false;
              if (where?.remainingKg?.gt !== undefined && !(b.remainingKg > where.remainingKg.gt)) {
                return false;
              }
              return true;
            })
            .sort((a, b) => a.expiryDate.getTime() - b.expiryDate.getTime())
            .map((b) => ({
              ...b,
              product: state.products.find((p) => p.id === b.productId),
            }))
      ),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: { remainingKg: number } }) => {
        const b = state.batches.find((x) => x.id === where.id)!;
        b.remainingKg = data.remainingKg;
        return b;
      }),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const b: MockBatch = {
          id: `bat-${state.batches.length + 1}`,
          batchCode: String(data.batchCode),
          productId: String(data.productId),
          branchId: String(data.branchId),
          coldRoomId: String(data.coldRoomId),
          initialKg: Number(data.initialKg),
          remainingKg: Number(data.remainingKg),
          reservedKg: 0,
          unitCostPerKg: Number(data.unitCostPerKg),
          receivedDate: (data.receivedDate as Date) ?? new Date(),
          expiryDate: (data.expiryDate as Date) ?? new Date(),
          sourceType: String(data.sourceType),
          locationStage: String(data.locationStage),
          qualityGrade: String(data.qualityGrade),
        };
        state.batches.push(b);
        return b;
      }),
    },
    customer: {
      findMany: vi.fn(async () => state.customers.filter((c) => c.active && c.creditLimitKes > 0)),
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
        state.customers.find((c) => c.id === where.id) ?? null
      ),
      update: vi.fn(
        async ({
          where,
          data,
        }: {
          where: { id: string };
          data: { currentBalanceKes?: { increment?: number } };
        }) => {
          const c = state.customers.find((x) => x.id === where.id)!;
          if (data.currentBalanceKes?.increment) {
            c.currentBalanceKes += data.currentBalanceKes.increment;
          }
          return c;
        }
      ),
    },
    butcherySale: {
      findUnique: vi.fn(async ({ where }: { where: { clientReceiptId?: string } }) =>
        state.sales.find((s) => where.clientReceiptId && s.clientReceiptId === where.clientReceiptId) ?? null
      ),
      findMany: vi.fn(async () => state.sales),
      count: vi.fn(async () => state.sales.length),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const items =
          ((data.items as { create?: Array<Record<string, unknown>> })?.create ?? []).map(
            (it, idx) => ({ id: `sitem-${state.sales.length + 1}-${idx}`, ...it })
          );
        const rec = {
          id: `sale-${state.sales.length + 1}`,
          ...data,
          items,
          soldAt: (data.soldAt as Date) ?? new Date(),
        };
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
    clientDebt: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const rec = { id: `debt-${state.clientDebts.length + 1}`, ...data };
        state.clientDebts.push(rec);
        return rec;
      }),
    },
    butcheryLossRecord: {
      findMany: vi.fn(async () => state.losses),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const rec = { id: `loss-${state.losses.length + 1}`, recordedAt: new Date(), ...data };
        state.losses.push(rec);
        return rec;
      }),
    },
    butcheryEndOfDayCount: {
      findMany: vi.fn(async () => state.eodCounts),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const lines = ((data.lines as { create?: Array<Record<string, unknown>> })?.create ?? []).map(
          (ln, idx) => ({ id: `eodl-${idx}`, ...ln })
        );
        const rec = {
          id: `eod-${state.eodCounts.length + 1}`,
          countedAt: new Date(),
          ...data,
          lines,
        };
        state.eodCounts.push(rec);
        return rec;
      }),
    },
    storeMovement: { findMany: vi.fn(async () => []) },
    roleNotification: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        state.notifications.push(data);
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
    .send({ email: 'sales.gilgil@victoriabutchery.co.ke', password: 'SalesPosPass#2026' });
  expect(res.status).toBe(200);
  return extractCookiesAndCsrf(res);
}

describe('Phase 2 — Fast POS Counter, FEFO Stock Deduction, Credit Guard, Losses & EOD Counts', () => {
  beforeAll(async () => {
    salesHash = await hashPassword('SalesPosPass#2026');
  });

  beforeEach(() => {
    state.sessions = [];
    state.sales = [];
    state.dailySales = [];
    state.clientDebts = [];
    state.losses = [];
    state.eodCounts = [];
    state.notifications = [];
    state.audits = [];

    state.branches = [
      {
        id: 'br-gilgil',
        code: 'GLG-MAIN',
        name: 'Gilgil Main Butchery',
        city: 'Gilgil',
        isCentralPlant: false,
        butcheryConfig: { retailStatus: RetailButcheryStatus.ACTIVE, isMainButchery: true },
      },
    ];
    state.coldRooms = [{ id: 'cr-glg-1', branchId: 'br-gilgil', name: 'Gilgil Counter Chiller' }];
    state.products = [
      {
        id: 'prod-beef',
        sku: 'BF-STEW-MIX',
        name: 'Beef Steak & Stew Mix',
        category: ProductCategory.BEEF,
        isRawInput: false,
        unit: SellingUnit.KG,
        unitWeightKg: 1.0,
        standardCostPerKg: 520,
        reorderLevelKg: 5,
        active: true,
        tierPrices: [{ tier: CustomerTier.SMALL_BUTCHERY, priceKes: 680 }],
        butcherySetting: {
          availableInButchery: true,
          retailPriceKes: 680,
          costingMethod: CutCostingMethod.SALES_VALUE_ALLOCATION,
          manualRecipeCostKes: null,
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
        reorderLevelKg: 3,
        active: true,
        tierPrices: [{ tier: CustomerTier.SMALL_BUTCHERY, priceKes: 80 }],
        butcherySetting: {
          availableInButchery: true,
          retailPriceKes: 80,
          costingMethod: CutCostingMethod.MANUAL_RECIPE,
          manualRecipeCostKes: 32,
        },
      },
      {
        id: 'prod-chicken',
        sku: 'CHK-WHOLE-PC',
        name: 'Whole Fresh Chicken',
        category: ProductCategory.CHICKEN,
        isRawInput: false,
        unit: SellingUnit.PIECE,
        unitWeightKg: 1.4,
        standardCostPerKg: 540,
        reorderLevelKg: 10,
        active: true,
        tierPrices: [{ tier: CustomerTier.SMALL_BUTCHERY, priceKes: 750 }],
        butcherySetting: {
          availableInButchery: true,
          retailPriceKes: 750,
          costingMethod: CutCostingMethod.MANUAL_RECIPE,
          manualRecipeCostKes: 540,
        },
      },
    ];
    state.batches = [
      {
        id: 'bat-beef-1',
        batchCode: 'GLG-OPEN-BEEF',
        productId: 'prod-beef',
        branchId: 'br-gilgil',
        coldRoomId: 'cr-glg-1',
        initialKg: 10,
        remainingKg: 10,
        reservedKg: 0,
        unitCostPerKg: 520,
        receivedDate: new Date(),
        expiryDate: new Date(Date.now() + 3 * 86400_000),
        sourceType: 'central_plant_transfer',
        locationStage: 'BUTCHERY',
        qualityGrade: 'Grade A',
      },
      {
        id: 'bat-soup-1',
        batchCode: 'GLG-OPEN-SOUP',
        productId: 'prod-soup',
        branchId: 'br-gilgil',
        coldRoomId: 'cr-glg-1',
        initialKg: 7,
        remainingKg: 7,
        reservedKg: 0,
        unitCostPerKg: 32,
        receivedDate: new Date(),
        expiryDate: new Date(Date.now() + 2 * 86400_000),
        sourceType: 'butchery_kitchen_pot',
        locationStage: 'BUTCHERY',
        qualityGrade: 'Hot Batch',
      },
    ];
    state.customers = [
      {
        id: 'cust-ok',
        code: 'CUST-GLG-HOTEL',
        name: 'Gilgil Riftview Hotel',
        phone: '+254722410880',
        tier: CustomerTier.CORPORATE_HOTEL,
        city: 'Gilgil',
        branchId: 'br-gilgil',
        creditLimitKes: 5000,
        currentBalanceKes: 1000,
        overdueDays: 5,
        active: true,
      },
      {
        id: 'cust-overdue',
        code: 'CUST-GLG-LATE',
        name: 'Late Payer Grill',
        phone: '+254711000111',
        tier: CustomerTier.SMALL_BUTCHERY,
        city: 'Gilgil',
        branchId: 'br-gilgil',
        creditLimitKes: 50000,
        currentBalanceKes: 5000,
        overdueDays: 42,
        active: true,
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

  it('posts Cash sale, deducts FEFO stock, auto-syncs Main Office ButcheryDailySale, and prevents duplicate clientReceiptId', async () => {
    const auth = await loginSalesperson();
    const payload = {
      clientReceiptId: 'POS-UNIQUE-KEY-001',
      paymentMethod: ButcheryPaymentMethod.CASH,
      items: [
        { productId: 'prod-beef', quantity: 2 },
        { productId: 'prod-soup', quantity: 2 },
      ],
    };

    const first = await request(app)
      .post('/api/butchery/sales')
      .set('Cookie', auth.cookieHeader)
      .set('x-csrf-token', auth.csrfToken)
      .send(payload);

    expect(first.status).toBe(201);
    expect(first.body.duplicate).toBe(false);
    expect(first.body.sale.totalKes).toBe(1520); // 2*680 + 2*80
    expect(first.body.sale.estimatedCogsKes).toBeNull(); // cost hidden from salesperson
    expect(state.batches[0].remainingKg).toBe(8); // 10 - 2 kg beef
    expect(state.batches[1].remainingKg).toBe(6.3); // 7 - (2 * 0.35) kg soup
    expect(state.dailySales).toHaveLength(1);
    expect(state.dailySales[0].totalSalesKes).toBe(1520);
    expect(state.dailySales[0].estimatedCogsKes).toBe(1104); // 2*520 + 2*32

    // Retry same clientReceiptId -> idempotent 200 duplicate without re-deducting stock!
    const retry = await request(app)
      .post('/api/butchery/sales')
      .set('Cookie', auth.cookieHeader)
      .set('x-csrf-token', auth.csrfToken)
      .send(payload);

    expect(retry.status).toBe(200);
    expect(retry.body.duplicate).toBe(true);
    expect(state.batches[0].remainingKg).toBe(8);
    expect(state.dailySales[0].totalSalesKes).toBe(1520);
  });

  it('enforces overdue >30d and credit limit guards, and posts valid Credit sales to Customer & ClientDebt', async () => {
    const auth = await loginSalesperson();

    // 1. Overdue >30d account blocked
    const overdueRes = await request(app)
      .post('/api/butchery/sales')
      .set('Cookie', auth.cookieHeader)
      .set('x-csrf-token', auth.csrfToken)
      .send({
        clientReceiptId: 'POS-CREDIT-OVERDUE-1',
        paymentMethod: ButcheryPaymentMethod.CREDIT,
        customerId: 'cust-overdue',
        items: [{ productId: 'prod-beef', quantity: 1 }],
      });
    expect(overdueRes.status).toBe(400);

    // 2. Exceeding available KES 4,000 credit limit blocked (8 kg * 680 = 5,440 > 4,000)
    const overLimitRes = await request(app)
      .post('/api/butchery/sales')
      .set('Cookie', auth.cookieHeader)
      .set('x-csrf-token', auth.csrfToken)
      .send({
        clientReceiptId: 'POS-CREDIT-LIMIT-1',
        paymentMethod: ButcheryPaymentMethod.CREDIT,
        customerId: 'cust-ok',
        items: [{ productId: 'prod-beef', quantity: 8 }],
      });
    expect(overLimitRes.status).toBe(400);

    // 3. Valid Credit sale (3 kg * 680 = 2,040 <= 4,000) succeeds & posts ClientDebt
    const okCredit = await request(app)
      .post('/api/butchery/sales')
      .set('Cookie', auth.cookieHeader)
      .set('x-csrf-token', auth.csrfToken)
      .send({
        clientReceiptId: 'POS-CREDIT-OK-1',
        paymentMethod: ButcheryPaymentMethod.CREDIT,
        customerId: 'cust-ok',
        items: [{ productId: 'prod-beef', quantity: 3 }],
      });
    expect(okCredit.status).toBe(201);
    expect(state.customers[0].currentBalanceKes).toBe(3040);
    expect(state.clientDebts).toHaveLength(1);
    expect(state.clientDebts[0].amountKes).toBe(2040);
  });

  it('handles receiving stock, logging trim loss, and reconciling End-of-Day physical count with Finance alert', async () => {
    const auth = await loginSalesperson();

    // Receive 10 Whole Chickens (10 * 1.4 = 14 kg)
    const rcv = await request(app)
      .post('/api/butchery/stock/receive')
      .set('Cookie', auth.cookieHeader)
      .set('x-csrf-token', auth.csrfToken)
      .send({
        productId: 'prod-chicken',
        quantity: 10,
        sourceType: 'local_poultry_delivery',
        expiryDays: 4,
      });
    expect(rcv.status).toBe(201);
    expect(rcv.body.batch.weightKg).toBe(14);

    // Log 0.5 kg trim loss on Beef (10 -> 9.5 kg)
    const loss = await request(app)
      .post('/api/butchery/stock/losses')
      .set('Cookie', auth.cookieHeader)
      .set('x-csrf-token', auth.csrfToken)
      .send({
        productId: 'prod-beef',
        reason: ButcheryLossReason.TRIM_BONE,
        quantity: 0.5,
        notes: 'Morning trim waste',
      });
    expect(loss.status).toBe(201);
    expect(loss.body.loss.estimatedLossKes).toBeNull(); // cost hidden from salesperson
    expect(state.batches[0].remainingKg).toBe(9.5);

    // Submit End-of-Day Physical Count showing 8.0 kg physical beef (-1.5 kg variance) -> reconciles & alerts Finance
    const eod = await request(app)
      .post('/api/butchery/stock/eod-count')
      .set('Cookie', auth.cookieHeader)
      .set('x-csrf-token', auth.csrfToken)
      .send({
        reconcileStock: true,
        notes: 'Evening chiller close',
        lines: [{ productId: 'prod-beef', physicalQty: 8.0 }],
      });
    expect(eod.status).toBe(201);
    expect(eod.body.eodCount.expectedTotalKg).toBe(9.5);
    expect(eod.body.eodCount.physicalTotalKg).toBe(8.0);
    expect(eod.body.eodCount.varianceTotalKg).toBe(-1.5);
    expect(state.batches[0].remainingKg).toBe(8.0);
    expect(state.notifications.some((n) => n.targetRole === Role.FINANCE)).toBe(true);
  });
});

