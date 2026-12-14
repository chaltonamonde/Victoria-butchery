import {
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
import { hasCapability } from '../src/lib/rbac.js';

interface MockBranch {
  id: string;
  code: string;
  name: string;
  city: string;
  isCentralPlant: boolean;
  address: string;
  managerName: string;
  phone: string;
  butcheryConfig: {
    id: string;
    branchId: string;
    retailStatus: RetailButcheryStatus;
    isMainButchery: boolean;
    mpesaMode: string;
    mpesaTransactionType: string;
    mpesaTillNumber: string | null;
    mpesaStoreNumber: string | null;
    scaleProtocol: string;
    allowOfflineSales: boolean;
    notes: string | null;
  } | null;
}

interface MockProduct {
  id: string;
  sku: string;
  name: string;
  category: ProductCategory;
  isRawInput: boolean;
  unit: SellingUnit;
  unitWeightKg: number;
  standardCostPerKg: number;
  reorderLevelKg: number;
  imageUrl: string | null;
  active: boolean;
  tierPrices: Array<{ tier: CustomerTier; priceKes: number }>;
  butcherySetting: {
    id: string;
    productId: string;
    availableInButchery: boolean;
    retailPriceKes: number;
    costingMethod: CutCostingMethod;
    manualRecipeCostKes: number | null;
    carcassSourceProductId: string | null;
    displayOrder: number;
    quickSalePinned: boolean;
    updatedByName: string | null;
  } | null;
}

interface MockUser {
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
  createdAt: Date;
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

const { state } = vi.hoisted(() => ({
  state: {
    branches: [] as MockBranch[],
    products: [] as MockProduct[],
    users: [] as MockUser[],
    sessions: [] as MockSession[],
    audits: [] as Array<Record<string, unknown>>,
  },
}));

function buildMockPrisma() {
  const helpers = {
    branch: {
      findMany: vi.fn(async () => state.branches),
      findUnique: vi.fn(async ({ where }: { where: { id?: string; code?: string } }) =>
        state.branches.find(
          (b) => (where.id && b.id === where.id) || (where.code && b.code === where.code)
        ) ?? null
      ),
    },
    butcheryBranchConfig: {
      upsert: vi.fn(
        async ({
          where,
          update,
          create,
        }: {
          where: { branchId: string };
          update: Record<string, unknown>;
          create: Record<string, unknown>;
        }) => {
          const branch = state.branches.find((b) => b.id === where.branchId)!;
          if (branch.butcheryConfig) {
            Object.assign(branch.butcheryConfig, update);
          } else {
            branch.butcheryConfig = {
              id: `cfg-${where.branchId}`,
              branchId: where.branchId,
              retailStatus: RetailButcheryStatus.COMING_SOON,
              isMainButchery: false,
              mpesaMode: 'SANDBOX',
              mpesaTransactionType: 'CustomerBuyGoodsOnline',
              mpesaTillNumber: null,
              mpesaStoreNumber: null,
              scaleProtocol: 'MANUAL_ONLY',
              allowOfflineSales: true,
              notes: null,
              ...(create as Partial<NonNullable<MockBranch['butcheryConfig']>>),
            };
          }
          return branch.butcheryConfig;
        }
      ),
    },
    product: {
      findMany: vi.fn(async ({ where }: { where?: { isRawInput?: boolean; active?: boolean } } = {}) =>
        state.products.filter((p) => {
          if (where?.active !== undefined && p.active !== where.active) return false;
          if (where?.isRawInput !== undefined && p.isRawInput !== where.isRawInput) return false;
          return true;
        })
      ),
      findUnique: vi.fn(async ({ where }: { where: { id?: string; sku?: string } }) =>
        state.products.find(
          (p) => (where.id && p.id === where.id) || (where.sku && p.sku === where.sku)
        ) ?? null
      ),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const created: MockProduct = {
          id: `prod-${state.products.length + 1}`,
          sku: String(data.sku),
          name: String(data.name),
          category: data.category as ProductCategory,
          isRawInput: Boolean(data.isRawInput),
          unit: data.unit as SellingUnit,
          unitWeightKg: Number(data.unitWeightKg),
          standardCostPerKg: Number(data.standardCostPerKg),
          reorderLevelKg: Number(data.reorderLevelKg),
          imageUrl: (data.imageUrl as string | null) ?? null,
          active: true,
          tierPrices:
            ((data.tierPrices as { create?: Array<{ tier: CustomerTier; priceKes: number }> })
              ?.create ?? []),
          butcherySetting: null,
        };
        state.products.push(created);
        return created;
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const prod = state.products.find((p) => p.id === where.id)!;
        Object.assign(prod, data);
        return prod;
      }),
    },
    productTierPrice: {
      upsert: vi.fn(async () => ({})),
    },
    butcheryProductSetting: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const prod = state.products.find((p) => p.id === data.productId)!;
        const setting = {
          id: `bps-${prod.id}`,
          productId: prod.id,
          availableInButchery: Boolean(data.availableInButchery ?? true),
          retailPriceKes: Number(data.retailPriceKes),
          costingMethod: (data.costingMethod as CutCostingMethod) ?? CutCostingMethod.SALES_VALUE_ALLOCATION,
          manualRecipeCostKes:
            data.manualRecipeCostKes != null ? Number(data.manualRecipeCostKes) : null,
          carcassSourceProductId: (data.carcassSourceProductId as string | null) ?? null,
          displayOrder: Number(data.displayOrder ?? 100),
          quickSalePinned: Boolean(data.quickSalePinned ?? false),
          updatedByName: (data.updatedByName as string | null) ?? null,
        };
        prod.butcherySetting = setting;
        return setting;
      }),
      upsert: vi.fn(
        async ({
          where,
          update,
          create,
        }: {
          where: { productId: string };
          update: Record<string, unknown>;
          create: Record<string, unknown>;
        }) => {
          const prod = state.products.find((p) => p.id === where.productId)!;
          if (prod.butcherySetting) {
            Object.assign(prod.butcherySetting, update);
          } else {
            prod.butcherySetting = {
              id: `bps-${prod.id}`,
              productId: prod.id,
              availableInButchery: true,
              retailPriceKes: Number(create.retailPriceKes),
              costingMethod: CutCostingMethod.SALES_VALUE_ALLOCATION,
              manualRecipeCostKes: null,
              carcassSourceProductId: null,
              displayOrder: 100,
              quickSalePinned: false,
              updatedByName: null,
              ...(create as Partial<NonNullable<MockProduct['butcherySetting']>>),
            };
          }
          return prod.butcherySetting;
        }
      ),
    },
    staffUser: {
      findUnique: vi.fn(async ({ where }: { where: { id?: string; email?: string } }) =>
        state.users.find(
          (u) => (where.id && u.id === where.id) || (where.email && u.email === where.email)
        ) ?? null
      ),
      findMany: vi.fn(async ({ where }: { where?: { role?: Role } } = {}) =>
        state.users.filter((u) => (where?.role ? u.role === where.role : true))
      ),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const branch = state.branches.find((b) => b.id === data.branchId)!;
        const user: MockUser = {
          id: `usr-${state.users.length + 1}`,
          name: String(data.name),
          email: String(data.email),
          phone: String(data.phone),
          passwordHash: String(data.passwordHash),
          pinHash: null,
          pinUpdatedAt: null,
          role: data.role as Role,
          active: true,
          lastLoginAt: null,
          createdAt: new Date(),
          branchId: branch.id,
          branch: { id: branch.id, code: branch.code, name: branch.name, city: branch.city },
        };
        state.users.push(user);
        return {
          id: user.id,
          name: user.name,
          email: user.email,
          phone: user.phone,
          role: user.role,
          active: user.active,
          branchId: user.branchId,
          lastLoginAt: user.lastLoginAt,
          createdAt: user.createdAt,
          branch: user.branch,
        };
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const u = state.users.find((x) => x.id === where.id)!;
        Object.assign(u, data);
        return u;
      }),
    },
    authSession: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const sess: MockSession = {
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
          const user = state.users.find((u) => u.id === s.userId) ?? null;
          return { ...s, user };
        }
      ),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const s = state.sessions.find((x) => x.id === where.id)!;
        Object.assign(s, data);
        return s;
      }),
      updateMany: vi.fn(async () => ({ count: 1 })),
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
      findMany: vi.fn(async () => state.audits),
    },
    coldRoom: { findMany: vi.fn(async () => []) },
    stockBatch: { findMany: vi.fn(async () => []) },
    customer: { findMany: vi.fn(async () => []) },
    order: { findMany: vi.fn(async () => []) },
    processingRun: { findMany: vi.fn(async () => []) },
    supplier: { findMany: vi.fn(async () => []) },
    purchaseOrder: { findMany: vi.fn(async () => []) },
    goodsReceiptNote: { findMany: vi.fn(async () => []) },
    wastageAdjustment: { findMany: vi.fn(async () => []) },
    deliveryDispatch: { findMany: vi.fn(async () => []) },
    payment: { findMany: vi.fn(async () => []) },
    mpesaStkRequest: { findMany: vi.fn(async () => []) },
    approvalRequest: { findMany: vi.fn(async () => []) },
    expenseRecord: { findMany: vi.fn(async () => []) },
    customerOrderGuideItem: { findMany: vi.fn(async () => []) },
    coldRoomReading: { findMany: vi.fn(async () => []) },
    mpesaC2bTransaction: { findMany: vi.fn(async () => []) },
    stockRequisition: { findMany: vi.fn(async () => []) },
    storeMovement: { findMany: vi.fn(async () => []) },
    roleNotification: { findMany: vi.fn(async () => []) },
    cashAccount: { findMany: vi.fn(async () => []) },
    supplierInvoice: { findMany: vi.fn(async () => []) },
    cashTransaction: { findMany: vi.fn(async () => []) },
    clientDebt: { findMany: vi.fn(async () => []) },
    butcheryDailySale: { findMany: vi.fn(async () => []) },
  };
  return {
    ...helpers,
    $transaction: vi.fn(async (fn: (tx: typeof helpers) => Promise<unknown>) => fn(helpers)),
  };
}

vi.mock('../src/lib/prisma.js', () => ({
  prisma: buildMockPrisma(),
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

describe('Phase 1 — Butchery Subsystem Foundation & Server-Side RBAC', () => {
  beforeAll(async () => {
    adminHash = await hashPassword('AdminTestPass#2026');
    salesHash = await hashPassword('SalesTestPass#2026');
  });

  beforeEach(() => {
    state.sessions = [];
    state.audits = [];
    state.branches = [
      {
        id: 'br-gilgil',
        code: 'GLG-MAIN',
        name: 'Gilgil Main Butchery',
        city: 'Gilgil',
        isCentralPlant: false,
        address: 'Gilgil Town Center',
        managerName: 'Gilgil Lead',
        phone: '+254 719 888 245',
        butcheryConfig: {
          id: 'cfg-glg',
          branchId: 'br-gilgil',
          retailStatus: RetailButcheryStatus.ACTIVE,
          isMainButchery: true,
          mpesaMode: 'SANDBOX',
          mpesaTransactionType: 'CustomerBuyGoodsOnline',
          mpesaTillNumber: null,
          mpesaStoreNumber: null,
          scaleProtocol: 'MANUAL_ONLY',
          allowOfflineSales: true,
          notes: 'Main retail shop',
        },
      },
      {
        id: 'br-nakuru-rtl',
        code: 'NKR-RTL',
        name: 'Nakuru Flagship Butchery',
        city: 'Nakuru',
        isCentralPlant: false,
        address: 'Kenyatta Avenue',
        managerName: 'Mercy Chebet',
        phone: '+254 722 819 400',
        butcheryConfig: {
          id: 'cfg-nkr',
          branchId: 'br-nakuru-rtl',
          retailStatus: RetailButcheryStatus.COMING_SOON,
          isMainButchery: false,
          mpesaMode: 'SANDBOX',
          mpesaTransactionType: 'CustomerBuyGoodsOnline',
          mpesaTillNumber: null,
          mpesaStoreNumber: null,
          scaleProtocol: 'MANUAL_ONLY',
          allowOfflineSales: true,
          notes: 'Coming Soon',
        },
      },
    ];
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
        reorderLevelKg: 200,
        imageUrl: '/images/beef-primal.jpg',
        active: true,
        tierPrices: [],
        butcherySetting: null,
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
        reorderLevelKg: 15,
        imageUrl: '/images/value-added.jpg',
        active: true,
        tierPrices: [{ tier: CustomerTier.SMALL_BUTCHERY, priceKes: 80 }],
        butcherySetting: {
          id: 'bps-soup',
          productId: 'prod-soup',
          availableInButchery: true,
          retailPriceKes: 80,
          costingMethod: CutCostingMethod.MANUAL_RECIPE,
          manualRecipeCostKes: 32,
          carcassSourceProductId: null,
          displayOrder: 40,
          quickSalePinned: true,
          updatedByName: 'Main Office Setup',
        },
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

  it('enforces strict capability matrix for BUTCHERY_SALESPERSON', () => {
    expect(hasCapability(Role.BUTCHERY_SALESPERSON, 'canOperateButcheryPos')).toBe(true);
    expect(hasCapability(Role.BUTCHERY_SALESPERSON, 'canManageButcherySetup')).toBe(false);
    expect(hasCapability(Role.BUTCHERY_SALESPERSON, 'canViewCompanyProfit')).toBe(false);
    expect(hasCapability(Role.BUTCHERY_SALESPERSON, 'canEditFinance')).toBe(false);
    expect(hasCapability(Role.BUTCHERY_SALESPERSON, 'canManageUsers')).toBe(false);
    expect(hasCapability(Role.BUTCHERY_SALESPERSON, 'canManageStore')).toBe(false);
    expect(hasCapability(Role.BUTCHERY_SALESPERSON, 'canManageProduction')).toBe(false);
    expect(hasCapability(Role.ADMIN, 'canManageButcherySetup')).toBe(true);
  });

  it('locks BUTCHERY_SALESPERSON to Gilgil counter and hides costs & Main Office endpoints', async () => {
    const auth = await loginAs('sales.gilgil@victoriabutchery.co.ke', 'SalesTestPass#2026');

    const overview = await request(app)
      .get('/api/butchery/overview')
      .set('Cookie', auth.cookieHeader);
    expect(overview.status).toBe(200);
    expect(overview.body.actorScope.isSalespersonLocked).toBe(true);
    expect(overview.body.actorScope.canManageSetup).toBe(false);
    expect(overview.body.actorScope.canViewCosts).toBe(false);
    expect(overview.body.actorScope.activeBranchId).toBe('br-gilgil');
    expect(overview.body.salespersons).toEqual([]);
    expect(overview.body.products[0].retailPriceKes).toBe(80);
    expect(overview.body.products[0].standardCostPerKg).toBeNull();
    expect(overview.body.products[0].manualRecipeCostKes).toBeNull();

    // Server-side 403 guards on Main Office routes
    const addProd = await request(app)
      .post('/api/butchery/products')
      .set('Cookie', auth.cookieHeader)
      .set('x-csrf-token', auth.csrfToken)
      .send({
        sku: 'CHK-TEST-1',
        name: 'Chicken Piece',
        category: 'CHICKEN',
        unit: 'PIECE',
        unitWeightKg: 1.2,
        retailPriceKes: 700,
        standardCostPerKg: 500,
      });
    expect(addProd.status).toBe(403);

    const listUsers = await request(app)
      .get('/api/users')
      .set('Cookie', auth.cookieHeader);
    expect(listUsers.status).toBe(403);

    const pnl = await request(app)
      .get('/api/reports/pnl')
      .set('Cookie', auth.cookieHeader);
    expect(pnl.status).toBe(403);
  });

  it('allows Main Office Admin to add Chicken (Piece), protect Live Till, and enforce ACTIVE branch for salespersons', async () => {
    const auth = await loginAs('admin@victoriabutchery.co.ke', 'AdminTestPass#2026');

    // 1. Add Whole Chicken by Piece
    const createProd = await request(app)
      .post('/api/butchery/products')
      .set('Cookie', auth.cookieHeader)
      .set('x-csrf-token', auth.csrfToken)
      .send({
        sku: 'CHK-BROILER-PC',
        name: 'Whole Broiler Chicken',
        category: 'CHICKEN',
        unit: 'PIECE',
        unitWeightKg: 1.4,
        retailPriceKes: 760,
        standardCostPerKg: 540,
        costingMethod: 'MANUAL_RECIPE',
        manualRecipeCostKes: 540,
      });
    expect(createProd.status).toBe(201);
    expect(createProd.body.product.category).toBe('CHICKEN');
    expect(createProd.body.product.unit).toBe('PIECE');
    expect(createProd.body.product.retailPriceKes).toBe(760);

    // 2. Reject live M-Pesa till activation in Phase 1
    const tryLiveTill = await request(app)
      .patch('/api/butchery/branches/br-gilgil')
      .set('Cookie', auth.cookieHeader)
      .set('x-csrf-token', auth.csrfToken)
      .send({ mpesaMode: 'LIVE' });
    expect(tryLiveTill.status).toBe(400);
    expect(tryLiveTill.body.error?.code ?? tryLiveTill.body.code).toBe('LIVE_TILL_LOCKED');

    // 3. Reject assigning salesperson to a COMING_SOON branch
    const badBranchSales = await request(app)
      .post('/api/butchery/salespersons')
      .set('Cookie', auth.cookieHeader)
      .set('x-csrf-token', auth.csrfToken)
      .send({
        name: 'Pending Branch User',
        email: 'nakuru.sales@victoriabutchery.co.ke',
        phone: '+254711000222',
        password: 'StrongPassword#2026',
        branchId: 'br-nakuru-rtl',
      });
    expect(badBranchSales.status).toBe(400);

    // 4. Succeed assigning salesperson to ACTIVE Gilgil Main Butchery
    const okSales = await request(app)
      .post('/api/butchery/salespersons')
      .set('Cookie', auth.cookieHeader)
      .set('x-csrf-token', auth.csrfToken)
      .send({
        name: 'John Mwangi',
        email: 'john.gilgil@victoriabutchery.co.ke',
        phone: '+254711000333',
        password: 'StrongPassword#2026',
        branchId: 'br-gilgil',
      });
    expect(okSales.status).toBe(201);
    expect(okSales.body.salesperson.role).toBe('BUTCHERY_SALESPERSON');
    expect(okSales.body.salesperson.passwordHash).toBeUndefined();
    expect(state.audits.length).toBeGreaterThanOrEqual(2);
  });
});
