import {
  ButcheryCarcassDestinationType,
  ButcheryCarcassOrderStatus,
  ButcheryPaymentMethod,
  CustomerTier,
  DocumentStatus,
  PaymentMode,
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
    coldRooms: [] as Array<Record<string, unknown>>,
    products: [] as Array<Record<string, unknown>>,
    batches: [] as Array<Record<string, unknown>>,
    customers: [] as Array<Record<string, unknown>>,
    users: [] as Array<Record<string, unknown>>,
    sessions: [] as Array<Record<string, unknown>>,
    carcassOrders: [] as Array<Record<string, unknown>>,
    clientDebts: [] as Array<Record<string, unknown>>,
    paymentRecords: [] as Array<Record<string, unknown>>,
    dailySales: [] as Array<Record<string, unknown>>,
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
      findMany: vi.fn(async ({ where }: { where?: { isRawInput?: boolean; active?: boolean } } = {}) =>
        state.products.filter((p) => {
          if (where?.isRawInput !== undefined && p.isRawInput !== where.isRawInput) return false;
          if (where?.active !== undefined && p.active !== where.active) return false;
          return true;
        })
      ),
      findUnique: vi.fn(async ({ where }: { where: { id?: string } }) =>
        state.products.find((p) => where.id && p.id === where.id) ?? null
      ),
    },
    stockBatch: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const rec = { id: `bat-${state.batches.length + 1}`, ...data };
        state.batches.push(rec);
        return rec;
      }),
    },
    customer: {
      findMany: vi.fn(async () => state.customers),
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
        state.customers.find((c) => c.id === where.id) ?? null
      ),
      update: vi.fn(
        async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
          const c = state.customers.find((x) => x.id === where.id)!;
          const bal = data.currentBalanceKes as number | { increment?: number } | undefined;
          if (typeof bal === 'number') {
            c.currentBalanceKes = bal;
          } else if (bal && typeof bal === 'object' && typeof bal.increment === 'number') {
            c.currentBalanceKes = Number(c.currentBalanceKes) + bal.increment;
          }
          if (typeof data.overdueDays === 'number') {
            c.overdueDays = data.overdueDays;
          }
          return c;
        }
      ),
    },
    butcheryCarcassOrder: {
      findMany: vi.fn(async () => state.carcassOrders),
      count: vi.fn(async () => state.carcassOrders.length),
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
        const o = state.carcassOrders.find((x) => x.id === where.id);
        if (!o) return null;
        return {
          ...o,
          branch: state.branches.find((b) => b.id === o.branchId),
          customer: o.customerId ? state.customers.find((c) => c.id === o.customerId) ?? null : null,
          carcassProduct: state.products.find((p) => p.id === o.carcassProductId),
        };
      }),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const rec = {
          id: `co-${state.carcassOrders.length + 1}`,
          actualWeightKg: null,
          actualTotalKes: null,
          vehicleReg: null,
          driverName: null,
          rejectionReason: null,
          approvedByName: null,
          dispatchedByName: null,
          deliveredByName: null,
          linkedDebtId: null,
          linkedStockBatchId: null,
          createdAt: new Date(),
          ...data,
        };
        state.carcassOrders.push(rec);
        return rec;
      }),
      update: vi.fn(
        async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
          const o = state.carcassOrders.find((x) => x.id === where.id)!;
          Object.assign(o, data);
          return o;
        }
      ),
    },
    clientDebt: {
      findMany: vi.fn(async () =>
        state.clientDebts.map((d) => ({
          ...d,
          customer: state.customers.find((c) => c.id === d.customerId),
        }))
      ),
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
        const d = state.clientDebts.find((x) => x.id === where.id);
        if (!d) return null;
        return {
          ...d,
          customer: state.customers.find((c) => c.id === d.customerId),
          branch: state.branches.find((b) => b.id === d.branchId),
        };
      }),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const rec = { id: `debt-${state.clientDebts.length + 1}`, createdAt: new Date(), ...data };
        state.clientDebts.push(rec);
        return rec;
      }),
      update: vi.fn(
        async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
          const d = state.clientDebts.find((x) => x.id === where.id)!;
          Object.assign(d, data);
          return d;
        }
      ),
    },
    paymentRecord: {
      findMany: vi.fn(async () => state.paymentRecords),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const rec = { id: `pay-${state.paymentRecords.length + 1}`, recordedAt: new Date(), ...data };
        state.paymentRecords.push(rec);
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

describe('Phase 3 — Hotel & Gilgil Carcass Orders + Credit Debt Collection', () => {
  beforeAll(async () => {
    adminHash = await hashPassword('AdminP3Pass#2026');
    salesHash = await hashPassword('SalesP3Pass#2026');
  });

  beforeEach(() => {
    state.sessions = [];
    state.carcassOrders = [];
    state.clientDebts = [];
    state.paymentRecords = [];
    state.batches = [];
    state.dailySales = [];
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
        id: 'prod-raw-beef',
        sku: 'RAW-BEEF-SIDE',
        name: 'Grade A Beef Carcass Side',
        category: ProductCategory.BEEF,
        isRawInput: true,
        unit: SellingUnit.KG,
        unitWeightKg: 120,
        standardCostPerKg: 510,
        active: true,
        tierPrices: [
          { tier: CustomerTier.CORPORATE_HOTEL, priceKes: 590 },
          { tier: CustomerTier.INTERNAL_BRANCH, priceKes: 510 },
        ],
      },
      {
        id: 'prod-raw-goat',
        sku: 'RAW-GOAT-CARC',
        name: 'Prime Baringo Goat Carcass',
        category: ProductCategory.GOAT_LAMB,
        isRawInput: true,
        unit: SellingUnit.KG,
        unitWeightKg: 18,
        standardCostPerKg: 620,
        active: true,
        tierPrices: [
          { tier: CustomerTier.CORPORATE_HOTEL, priceKes: 710 },
          { tier: CustomerTier.INTERNAL_BRANCH, priceKes: 620 },
        ],
      },
    ];
    state.customers = [
      {
        id: 'cust-hotel',
        code: 'CUST-GLG-HOTEL',
        name: 'Gilgil Riftview Hotel',
        tier: CustomerTier.CORPORATE_HOTEL,
        city: 'Gilgil',
        phone: '+254722410880',
        branchId: 'br-gilgil',
        creditLimitKes: 200000,
        currentBalanceKes: 50000,
        overdueDays: 12,
        active: true,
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

  it('completes Hotel Carcass Order with catch-weight billing, RBAC approval guard, ClientDebt & daily sales sync', async () => {
    const salesAuth = await loginAs('sales.gilgil@victoriabutchery.co.ke', 'SalesP3Pass#2026');
    const adminAuth = await loginAs('admin@victoriabutchery.co.ke', 'AdminP3Pass#2026');

    const createRes = await request(app)
      .post('/api/butchery/carcass-orders')
      .set('Cookie', salesAuth.cookieHeader)
      .set('x-csrf-token', salesAuth.csrfToken)
      .send({
        destinationType: ButcheryCarcassDestinationType.HOTEL_CLIENT,
        customerId: 'cust-hotel',
        carcassProductId: 'prod-raw-beef',
        carcassCount: 1,
        estimatedWeightKg: 120,
        paymentMethod: ButcheryPaymentMethod.CREDIT,
        requestedDeliveryDate: '2026-12-18',
      });
    expect(createRes.status).toBe(201);
    const orderId = createRes.body.carcassOrder.id;

    // Salesperson cannot self-approve
    const forbiddenApprove = await request(app)
      .patch(`/api/butchery/carcass-orders/${orderId}/status`)
      .set('Cookie', salesAuth.cookieHeader)
      .set('x-csrf-token', salesAuth.csrfToken)
      .send({ status: ButcheryCarcassOrderStatus.APPROVED });
    expect(forbiddenApprove.status).toBe(403);

    // Admin approves & weighs actual 118.5 kg at dispatch
    const approveRes = await request(app)
      .patch(`/api/butchery/carcass-orders/${orderId}/status`)
      .set('Cookie', adminAuth.cookieHeader)
      .set('x-csrf-token', adminAuth.csrfToken)
      .send({ status: ButcheryCarcassOrderStatus.APPROVED });
    expect(approveRes.status).toBe(200);

    const dispatchRes = await request(app)
      .patch(`/api/butchery/carcass-orders/${orderId}/status`)
      .set('Cookie', adminAuth.cookieHeader)
      .set('x-csrf-token', adminAuth.csrfToken)
      .send({
        status: ButcheryCarcassOrderStatus.WEIGHED_DISPATCHED,
        actualWeightKg: 118.5,
        vehicleReg: 'KDN 412B',
        driverName: 'Joseph Njoroge',
      });
    expect(dispatchRes.status).toBe(200);
    expect(dispatchRes.body.carcassOrder.actualTotalKes).toBe(69915); // 118.5 * 590

    // Salesperson confirms delivered -> posts ClientDebt & syncs ButcheryDailySale
    const deliverRes = await request(app)
      .patch(`/api/butchery/carcass-orders/${orderId}/status`)
      .set('Cookie', salesAuth.cookieHeader)
      .set('x-csrf-token', salesAuth.csrfToken)
      .send({ status: ButcheryCarcassOrderStatus.DELIVERED });
    expect(deliverRes.status).toBe(200);
    expect(deliverRes.body.linkedDebtId).toBeTruthy();
    expect(state.customers[0].currentBalanceKes).toBe(119915); // 50,000 + 69,915
    expect(state.clientDebts).toHaveLength(1);
    expect(state.dailySales).toHaveLength(1);
    expect(state.dailySales[0].creditKes).toBe(69915);
  });

  it('auto-adds a Gilgil Counter Chiller StockBatch when a GILGIL_MAIN_BUTCHERY carcass order delivers', async () => {
    const salesAuth = await loginAs('sales.gilgil@victoriabutchery.co.ke', 'SalesP3Pass#2026');
    const adminAuth = await loginAs('admin@victoriabutchery.co.ke', 'AdminP3Pass#2026');

    const createRes = await request(app)
      .post('/api/butchery/carcass-orders')
      .set('Cookie', salesAuth.cookieHeader)
      .set('x-csrf-token', salesAuth.csrfToken)
      .send({
        destinationType: ButcheryCarcassDestinationType.GILGIL_MAIN_BUTCHERY,
        carcassProductId: 'prod-raw-goat',
        carcassCount: 2,
        estimatedWeightKg: 36,
        requestedDeliveryDate: '2026-12-16',
      });
    expect(createRes.status).toBe(201);
    const orderId = createRes.body.carcassOrder.id;

    await request(app)
      .patch(`/api/butchery/carcass-orders/${orderId}/status`)
      .set('Cookie', adminAuth.cookieHeader)
      .set('x-csrf-token', adminAuth.csrfToken)
      .send({ status: ButcheryCarcassOrderStatus.APPROVED });

    await request(app)
      .patch(`/api/butchery/carcass-orders/${orderId}/status`)
      .set('Cookie', adminAuth.cookieHeader)
      .set('x-csrf-token', adminAuth.csrfToken)
      .send({ status: ButcheryCarcassOrderStatus.WEIGHED_DISPATCHED, actualWeightKg: 37.4 });

    const deliverRes = await request(app)
      .patch(`/api/butchery/carcass-orders/${orderId}/status`)
      .set('Cookie', salesAuth.cookieHeader)
      .set('x-csrf-token', salesAuth.csrfToken)
      .send({ status: ButcheryCarcassOrderStatus.DELIVERED });

    expect(deliverRes.status).toBe(200);
    expect(deliverRes.body.linkedStockBatchId).toBeTruthy();
    expect(state.batches).toHaveLength(1);
    expect(state.batches[0].remainingKg).toBe(37.4);
    expect(state.batches[0].sourceType).toBe('carcass_order_delivery');
  });

  it('collects partial & full debt payments with overpayment protection and Finance PaymentRecord sync', async () => {
    const salesAuth = await loginAs('sales.gilgil@victoriabutchery.co.ke', 'SalesP3Pass#2026');
    state.clientDebts.push({
      id: 'debt-1',
      debtCode: 'DEBT-GLG-001',
      referenceCode: 'GLG-20261214-0001',
      description: 'Hotel beef order',
      amountKes: 50000,
      paidKes: 0,
      dueDate: new Date(Date.now() + 7 * 86400_000),
      status: DocumentStatus.PENDING,
      recordedById: 'u-sales',
      recordedByName: 'Grace Njeri',
      customerId: 'cust-hotel',
      branchId: 'br-gilgil',
      createdAt: new Date(),
    });

    // Partial M-Pesa payment KES 20,000
    const part = await request(app)
      .post('/api/butchery/debts/debt-1/collect')
      .set('Cookie', salesAuth.cookieHeader)
      .set('x-csrf-token', salesAuth.csrfToken)
      .send({ amountKes: 20000, method: PaymentMode.MPESA, referenceCode: 'SLK88M2P1Q' });
    expect(part.status).toBe(201);
    expect(part.body.remainingDebtKes).toBe(30000);
    expect(part.body.debtStatus).toBe(DocumentStatus.PENDING);
    expect(state.customers[0].currentBalanceKes).toBe(30000);
    expect(state.paymentRecords).toHaveLength(1);

    // Overpayment guard
    const over = await request(app)
      .post('/api/butchery/debts/debt-1/collect')
      .set('Cookie', salesAuth.cookieHeader)
      .set('x-csrf-token', salesAuth.csrfToken)
      .send({ amountKes: 35000, method: PaymentMode.CASH });
    expect(over.status).toBe(400);

    // Final settlement KES 30,000 Cash -> COMPLETED & clears overdueDays
    const full = await request(app)
      .post('/api/butchery/debts/debt-1/collect')
      .set('Cookie', salesAuth.cookieHeader)
      .set('x-csrf-token', salesAuth.csrfToken)
      .send({ amountKes: 30000, method: PaymentMode.CASH });
    expect(full.status).toBe(201);
    expect(full.body.remainingDebtKes).toBe(0);
    expect(full.body.debtStatus).toBe(DocumentStatus.COMPLETED);
    expect(state.customers[0].currentBalanceKes).toBe(0);
    expect(state.customers[0].overdueDays).toBe(0);
    expect(state.paymentRecords).toHaveLength(2);
    expect(state.notifications.some((n) => n.targetRole === Role.FINANCE)).toBe(true);
  });
});

