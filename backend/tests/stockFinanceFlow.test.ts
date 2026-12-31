import {
  CashDirection,
  CustomerTier,
  DocumentStatus,
  FinancialPeriodStatus,
  FinancialPeriodType,
  MoneyRequestStatus,
  MoneyRequestType,
  OrderStatus,
  PaymentMode,
  ProductCategory,
  ProductionRequestStatus,
  ProductionReturnReason,
  ReturnInspectionOutcome,
  Role,
  SellingUnit,
  StoreMovementType,
  TaxCategory,
  WastageStatus,
} from '@prisma/client';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '../src/config/env.js';
import { CSRF_COOKIE_NAME, generateOpaqueSecret, sha256Hex } from '../src/lib/sessions.js';

const { prismaMock, state, mockSessions, resetState } = vi.hoisted(() => {
  const sessions = new Map<string, any>();
  const s = {
    branches: [] as any[],
    coldRooms: [] as any[],
    products: [] as any[],
    batches: [] as any[],
    customers: [] as any[],
    orders: [] as any[],
    deliveries: [] as any[],
    movements: [] as any[],
    productionRequests: [] as any[],
    wastages: [] as any[],
    butcheryLosses: [] as any[],
    processingRuns: [] as any[],
    cashAccounts: [] as any[],
    cashTransactions: [] as any[],
    moneyRequests: [] as any[],
    dailySales: [] as any[],
    retailSales: [] as any[],
    expenses: [] as any[],
    ledger: [] as any[],
    periods: [] as any[],
    periodEvents: [] as any[],
    priceHistory: [] as any[],
    staffUsers: [] as any[],
    notifications: [] as any[],
    auditLogs: [] as any[],
  };

  function reset() {
    s.branches = [
      { id: 'br-hq', code: 'NKR-HQ', name: 'Nakuru Central Plant', city: 'Nakuru', isCentralPlant: true },
      { id: 'br-glg', code: 'GLG-MAIN', name: 'Gilgil Main Butchery', city: 'Gilgil', isCentralPlant: false },
    ];
    s.coldRooms = [
      { id: 'cr-hq', branchId: 'br-hq', name: 'Nakuru Carcass Chiller A1', zoneType: 'CARCASS_CHILLER', branch: s.branches[0] },
      { id: 'cr-glg', branchId: 'br-glg', name: 'Gilgil Main Counter Chiller', zoneType: 'DISPATCH_CHILLER', branch: s.branches[1] },
    ];
    s.products = [
      {
        id: 'prd-beef',
        sku: 'RAW-BEEF-SIDE',
        name: 'Grade A Beef Carcass Side',
        category: ProductCategory.BEEF,
        isRawInput: false,
        unit: SellingUnit.KG,
        unitWeightKg: 1,
        standardCostPerKg: 500,
        reorderLevelKg: 50,
        taxCategory: TaxCategory.EXEMPT,
        active: true,
        updatedAt: new Date('2026-12-20T08:00:00Z'),
        tierPrices: [
          { productId: 'prd-beef', tier: CustomerTier.INTERNAL_BRANCH, priceKes: 560 },
          { productId: 'prd-beef', tier: CustomerTier.KEY_SUPERMARKET, priceKes: 650 },
          { productId: 'prd-beef', tier: CustomerTier.CORPORATE_HOTEL, priceKes: 690 },
          { productId: 'prd-beef', tier: CustomerTier.SMALL_BUTCHERY, priceKes: 620 },
        ],
        butcherySetting: {
          productId: 'prd-beef',
          retailPriceKes: 700,
          availableInButchery: true,
          updatedByName: 'Samuel Kiprop',
        },
      },
    ];
    s.batches = [
      {
        id: 'bat-store-1',
        batchCode: 'NKR-GRN-99',
        productId: 'prd-beef',
        branchId: 'br-hq',
        coldRoomId: 'cr-hq',
        initialKg: 120,
        remainingKg: 120,
        reservedKg: 0,
        unitCostPerKg: 500,
        receivedDate: new Date('2026-12-20T08:00:00Z'),
        expiryDate: new Date('2026-12-30T08:00:00Z'),
        sourceType: 'grn',
        locationStage: 'STORE',
        qualityGrade: 'Prime A',
      },
    ];
    s.customers = [
      {
        id: 'cust-naivas',
        code: 'KEY-001',
        name: 'Naivas Supermarkets Ltd',
        tier: CustomerTier.KEY_SUPERMARKET,
        city: 'Nakuru',
        route: 'Nakuru CBD',
        branchId: 'br-hq',
        creditLimitKes: 500000,
        currentBalanceKes: 0,
        overdueDays: 0,
        active: true,
      },
    ];
    s.orders = [
      {
        id: 'ord-1',
        orderNumber: 'VB-ORD-2026-0500',
        customerId: 'cust-naivas',
        branchId: 'br-hq',
        status: OrderStatus.APPROVED,
        paymentMode: PaymentMode.CREDIT,
        deliveryDate: new Date('2026-12-25T10:00:00Z'),
        subtotalKes: 19500,
        vatKes: 0,
        totalKes: 19500,
        actualCogsKes: null,
        notes: null,
        items: [
          { id: 'oi-1', orderId: 'ord-1', productId: 'prd-beef', quantity: 30, weightKg: 30, unitPriceKes: 650, lineTotalKes: 19500 },
        ],
      },
    ];
    s.deliveries = [];
    s.movements = [];
    s.productionRequests = [];
    s.wastages = [];
    s.butcheryLosses = [];
    s.processingRuns = [];
    s.cashAccounts = [
      { id: 'acc-cash', code: 'CASH-MAIN', name: 'Nakuru Cash Safe', accountType: 'CASH', balanceKes: 100000, active: true },
      { id: 'acc-petty', code: 'PETTY-CASH', name: 'Nakuru HQ Petty Cash Float', accountType: 'CASH', balanceKes: 0, active: true },
    ];
    s.cashTransactions = [];
    s.moneyRequests = [];
    s.dailySales = [
      {
        id: 'ds-1',
        saleCode: 'VB-DSL-2026-0100',
        branchId: 'br-glg',
        saleDate: new Date('2026-12-24T12:00:00Z'),
        status: DocumentStatus.COMPLETED,
        totalSalesKes: 28000,
        estimatedCogsKes: 20000,
        receiptsCount: 14,
      },
    ];
    s.retailSales = [
      {
        id: 'rs-1',
        branchId: 'br-glg',
        soldAt: new Date('2026-12-24T12:00:00Z'),
        items: [
          {
            id: 'rsi-1',
            productId: 'prd-beef',
            sku: 'RAW-BEEF-SIDE',
            productName: 'Grade A Beef Carcass Side',
            category: ProductCategory.BEEF,
            weightKg: 40,
            lineTotalKes: 28000,
            lineCostKes: 20000,
          },
        ],
      },
    ];
    s.expenses = [];
    s.ledger = [];
    s.periods = [
      {
        id: 'fp-2026-12',
        periodKey: '2026-12',
        periodType: FinancialPeriodType.MONTHLY,
        label: 'December 2026',
        startDate: new Date('2026-11-30T21:00:00.000Z'),
        endDate: new Date('2026-12-31T20:59:59.999Z'),
        status: FinancialPeriodStatus.OPEN,
        revenueKes: 0,
        cogsKes: 0,
        grossProfitKes: 0,
        expensesKes: 0,
        lossesKes: 0,
        netProfitKes: 0,
        cashInKes: 0,
        cashOutKes: 0,
        reopenCount: 0,
      },
      {
        id: 'fp-2026',
        periodKey: '2026',
        periodType: FinancialPeriodType.ANNUAL,
        label: 'FY 2026',
        startDate: new Date('2025-12-31T21:00:00.000Z'),
        endDate: new Date('2026-12-31T20:59:59.999Z'),
        status: FinancialPeriodStatus.OPEN,
        revenueKes: 0,
        cogsKes: 0,
        grossProfitKes: 0,
        expensesKes: 0,
        lossesKes: 0,
        netProfitKes: 0,
        cashInKes: 0,
        cashOutKes: 0,
        reopenCount: 0,
      },
    ];
    s.periodEvents = [];
    s.priceHistory = [];
    s.staffUsers = [
      {
        id: 'u-fin',
        name: 'Grace Wanjiku',
        email: 'grace.wanjiku@victoriabutchery.co.ke',
        phone: '+254700000001',
        role: Role.FINANCE,
        active: true,
        passwordHash: '$2a$10$SECRET_HASH_MUST_NOT_LEAK',
        pinHash: '$2a$10$SECRET_PIN_MUST_NOT_LEAK',
        lastLoginAt: new Date('2026-12-25T07:00:00Z'),
        createdAt: new Date('2026-01-01T00:00:00Z'),
        branchId: 'br-hq',
        branch: s.branches[0],
      },
      {
        id: 'u-glg',
        name: 'Grace Njeri',
        email: 'sales.gilgil@victoriabutchery.co.ke',
        phone: '+254700000002',
        role: Role.BUTCHERY_SALESPERSON,
        active: true,
        passwordHash: '$2a$10$SECRET_HASH_2',
        pinHash: null,
        lastLoginAt: null,
        createdAt: new Date('2026-01-02T00:00:00Z'),
        branchId: 'br-glg',
        branch: s.branches[1],
      },
    ];
    s.notifications = [];
    s.auditLogs = [];
    sessions.clear();
  }

  const attachBatchRelations = (b: any) => ({
    ...b,
    product: s.products.find((p) => p.id === b.productId),
    branch: s.branches.find((br) => br.id === b.branchId),
    coldRoom: s.coldRooms.find((cr) => cr.id === b.coldRoomId),
  });

  const txMock: any = {
    authSession: {
      findUnique: vi.fn(async ({ where }: any) => sessions.get(where.tokenHash) ?? null),
      update: vi.fn(async ({ where, data }: any) => {
        for (const sess of sessions.values()) {
          if (sess.id === where.id) {
            Object.assign(sess, data);
            return sess;
          }
        }
        return null;
      }),
    },
    branch: {
      findMany: vi.fn(async () => s.branches),
      findUnique: vi.fn(async ({ where }: any) => s.branches.find((b) => b.id === where.id) ?? null),
      findUniqueOrThrow: vi.fn(async ({ where }: any) => {
        const found = s.branches.find((b) => b.id === where.id);
        if (!found) throw new Error('Branch not found');
        return found;
      }),
    },
    coldRoom: {
      findMany: vi.fn(async () => s.coldRooms),
      findUnique: vi.fn(async ({ where }: any) => s.coldRooms.find((c) => c.id === where.id) ?? null),
      findUniqueOrThrow: vi.fn(async ({ where }: any) => {
        const found = s.coldRooms.find((c) => c.id === where.id);
        if (!found) throw new Error('ColdRoom not found');
        return found;
      }),
      findFirst: vi.fn(async ({ where }: any) => {
        if (where?.branchId) return s.coldRooms.find((c) => c.branchId === where.branchId) ?? null;
        if (where?.branch?.isCentralPlant) return s.coldRooms.find((c) => c.branch?.isCentralPlant) ?? null;
        return s.coldRooms[0] ?? null;
      }),
      create: vi.fn(async ({ data }: any) => {
        const created = { id: `cr-${s.coldRooms.length + 1}`, ...data, branch: s.branches.find((b) => b.id === data.branchId) };
        s.coldRooms.push(created);
        return created;
      }),
    },
    product: {
      findMany: vi.fn(async () => s.products),
      findUnique: vi.fn(async ({ where }: any) => s.products.find((p) => p.id === where.id) ?? null),
      findUniqueOrThrow: vi.fn(async ({ where }: any) => {
        const found = s.products.find((p) => p.id === where.id);
        if (!found) throw new Error('Product not found');
        return found;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const p = s.products.find((x) => x.id === where.id)!;
        Object.assign(p, data, { updatedAt: new Date() });
        return p;
      }),
    },
    productTierPrice: {
      upsert: vi.fn(async ({ where, update, create }: any) => {
        const p = s.products.find((x) => x.id === where.productId_tier.productId)!;
        const existing = p.tierPrices.find((t: any) => t.tier === where.productId_tier.tier);
        if (existing) existing.priceKes = update.priceKes;
        else p.tierPrices.push({ ...create });
        return existing ?? create;
      }),
    },
    stockBatch: {
      count: vi.fn(async () => s.batches.length),
      findMany: vi.fn(async ({ where }: any = {}) =>
        s.batches
          .filter((b) => {
            if (where?.productId && b.productId !== where.productId) return false;
            if (where?.locationStage && b.locationStage !== where.locationStage) return false;
            if (where?.remainingKg?.gt !== undefined && !(Number(b.remainingKg) > where.remainingKg.gt)) return false;
            if (where?.coldRoom?.branch?.isCentralPlant) {
              const cr = s.coldRooms.find((c) => c.id === b.coldRoomId);
              if (!cr?.branch?.isCentralPlant) return false;
            }
            return true;
          })
          .map(attachBatchRelations)
      ),
      findUnique: vi.fn(async ({ where }: any) => {
        const b = s.batches.find((x) => x.id === where.id);
        return b ? attachBatchRelations(b) : null;
      }),
      findUniqueOrThrow: vi.fn(async ({ where }: any) => {
        const b = s.batches.find((x) => x.id === where.id);
        if (!b) throw new Error('Batch not found');
        return attachBatchRelations(b);
      }),
      create: vi.fn(async ({ data }: any) => {
        const created = { id: `bat-${s.batches.length + 1}`, ...data };
        s.batches.push(created);
        return attachBatchRelations(created);
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const b = s.batches.find((x) => x.id === where.id)!;
        Object.assign(b, data);
        return attachBatchRelations(b);
      }),
    },
    productionStockRequest: {
      count: vi.fn(async () => s.productionRequests.length),
      findMany: vi.fn(async () =>
        s.productionRequests.map((r) => ({ ...r, product: s.products.find((p) => p.id === r.productId) }))
      ),
      findUnique: vi.fn(async ({ where }: any) => s.productionRequests.find((r) => r.id === where.id) ?? null),
      findUniqueOrThrow: vi.fn(async ({ where }: any) => {
        const r = s.productionRequests.find((x) => x.id === where.id);
        if (!r) throw new Error('Request not found');
        return { ...r, product: s.products.find((p) => p.id === r.productId) };
      }),
      create: vi.fn(async ({ data }: any) => {
        const created = { id: `prq-${s.productionRequests.length + 1}`, createdAt: new Date(), updatedAt: new Date(), ...data };
        s.productionRequests.push(created);
        return { ...created, product: s.products.find((p) => p.id === created.productId) };
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const r = s.productionRequests.find((x) => x.id === where.id)!;
        Object.assign(r, data, { updatedAt: new Date() });
        return { ...r, product: s.products.find((p) => p.id === r.productId) };
      }),
    },
    storeMovement: {
      count: vi.fn(async () => s.movements.length),
      findMany: vi.fn(async ({ where }: any = {}) =>
        s.movements.filter((m) => {
          if (where?.targetOrderId && m.targetOrderId !== where.targetOrderId) return false;
          if (where?.movementType?.in && !where.movementType.in.includes(m.movementType)) return false;
          if (typeof where?.movementType === 'string' && m.movementType !== where.movementType) return false;
          if (where?.status?.not && m.status === where.status.not) return false;
          if (typeof where?.status === 'string' && m.status !== where.status) return false;
          return true;
        })
      ),
      findUniqueOrThrow: vi.fn(async ({ where }: any) => {
        const m = s.movements.find((x) => x.id === where.id);
        if (!m) throw new Error('Movement not found');
        return m;
      }),
      create: vi.fn(async ({ data }: any) => {
        const created = { id: `mov-${s.movements.length + 1}`, createdAt: new Date(), updatedAt: new Date(), ...data };
        s.movements.push(created);
        return created;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const m = s.movements.find((x) => x.id === where.id)!;
        Object.assign(m, data, { updatedAt: new Date() });
        return m;
      }),
    },
    order: {
      findMany: vi.fn(async () =>
        s.orders.map((o) => ({
          ...o,
          customer: s.customers.find((c) => c.id === o.customerId),
          items: o.items.map((it: any) => ({ ...it, product: s.products.find((p) => p.id === it.productId) })),
        }))
      ),
      findUniqueOrThrow: vi.fn(async ({ where }: any) => {
        const o = s.orders.find((x) => x.id === where.id);
        if (!o) throw new Error('Order not found');
        return {
          ...o,
          customer: s.customers.find((c) => c.id === o.customerId),
          items: o.items.map((it: any) => ({ ...it, product: s.products.find((p) => p.id === it.productId) })),
        };
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const o = s.orders.find((x) => x.id === where.id)!;
        Object.assign(o, data);
        return o;
      }),
    },
    customer: {
      findUniqueOrThrow: vi.fn(async ({ where }: any) => s.customers.find((c) => c.id === where.id)!),
      update: vi.fn(async ({ where, data }: any) => {
        const c = s.customers.find((x) => x.id === where.id)!;
        Object.assign(c, data);
        return c;
      }),
    },
    deliveryDispatch: {
      count: vi.fn(async () => s.deliveries.length),
      findUnique: vi.fn(async ({ where }: any) =>
        s.deliveries.find((d) => (where.id ? d.id === where.id : d.orderId === where.orderId)) ?? null
      ),
      findUniqueOrThrow: vi.fn(async ({ where }: any) => s.deliveries.find((d) => d.id === where.id)!),
      create: vi.fn(async ({ data }: any) => {
        const created = { id: `dsp-${s.deliveries.length + 1}`, departureTime: new Date(), ...data };
        s.deliveries.push(created);
        return created;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const d = s.deliveries.find((x) => x.id === where.id)!;
        Object.assign(d, data);
        return d;
      }),
    },
    wastageAdjustment: {
      count: vi.fn(async () => s.wastages.length),
      findMany: vi.fn(async () =>
        s.wastages.map((w) => ({
          ...w,
          product: s.products.find((p) => p.id === w.productId),
          batch: s.batches.find((b) => b.id === w.batchId),
          coldRoom: s.coldRooms.find((c) => c.id === w.coldRoomId),
        }))
      ),
      create: vi.fn(async ({ data }: any) => {
        const created = { id: `wst-${s.wastages.length + 1}`, createdAt: new Date(), ...data };
        s.wastages.push(created);
        return created;
      }),
    },
    butcheryLossRecord: {
      findMany: vi.fn(async () => s.butcheryLosses),
    },
    processingRun: {
      findMany: vi.fn(async () => s.processingRuns),
    },
    cashAccount: {
      findMany: vi.fn(async () => s.cashAccounts),
      findFirst: vi.fn(async ({ where }: any = {}) => {
        if (where?.code) return s.cashAccounts.find((a) => a.code === where.code) ?? null;
        return s.cashAccounts[0] ?? null;
      }),
      findUnique: vi.fn(async ({ where }: any) =>
        s.cashAccounts.find((a) => (where.id ? a.id === where.id : a.code === where.code)) ?? null
      ),
      findUniqueOrThrow: vi.fn(async ({ where }: any) => {
        const a = s.cashAccounts.find((x) => x.id === where.id);
        if (!a) throw new Error('Account not found');
        return a;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const a = s.cashAccounts.find((x) => x.id === where.id)!;
        Object.assign(a, data);
        return a;
      }),
    },
    moneyRequest: {
      count: vi.fn(async () => s.moneyRequests.length),
      findMany: vi.fn(async () =>
        s.moneyRequests.map((r) => ({
          ...r,
          sourceAccount: s.cashAccounts.find((a) => a.id === r.sourceAccountId) ?? null,
          targetAccount: s.cashAccounts.find((a) => a.id === r.targetAccountId) ?? null,
        }))
      ),
      findFirst: vi.fn(async () => null),
      findUnique: vi.fn(async ({ where }: any) => {
        const r = s.moneyRequests.find((x) => x.id === where.id);
        if (!r) return null;
        return {
          ...r,
          sourceAccount: s.cashAccounts.find((a) => a.id === r.sourceAccountId) ?? null,
          targetAccount: s.cashAccounts.find((a) => a.id === r.targetAccountId) ?? null,
        };
      }),
      findUniqueOrThrow: vi.fn(async ({ where }: any) => {
        const r = s.moneyRequests.find((x) => x.id === where.id);
        if (!r) throw new Error('MoneyRequest not found');
        return {
          ...r,
          sourceAccount: s.cashAccounts.find((a) => a.id === r.sourceAccountId) ?? null,
          targetAccount: s.cashAccounts.find((a) => a.id === r.targetAccountId) ?? null,
        };
      }),
      create: vi.fn(async ({ data }: any) => {
        const created = {
          id: `mreq-${s.moneyRequests.length + 1}`,
          createdAt: new Date(),
          updatedAt: new Date(),
          executedAt: null,
          ...data,
        };
        s.moneyRequests.push(created);
        return {
          ...created,
          sourceAccount: s.cashAccounts.find((a) => a.id === created.sourceAccountId) ?? null,
          targetAccount: s.cashAccounts.find((a) => a.id === created.targetAccountId) ?? null,
        };
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const r = s.moneyRequests.find((x) => x.id === where.id)!;
        Object.assign(r, data, { updatedAt: new Date() });
        return {
          ...r,
          sourceAccount: s.cashAccounts.find((a) => a.id === r.sourceAccountId) ?? null,
          targetAccount: s.cashAccounts.find((a) => a.id === r.targetAccountId) ?? null,
        };
      }),
      updateMany: vi.fn(async ({ where, data }: any) => {
        const r = s.moneyRequests.find(
          (x) =>
            (!where.id || x.id === where.id) &&
            (!where.status || x.status === where.status) &&
            (where.executedAt === undefined || x.executedAt === where.executedAt)
        );
        if (r) Object.assign(r, data, { updatedAt: new Date() });
        return { count: r ? 1 : 0 };
      }),
    },
    cashTransaction: {
      count: vi.fn(async ({ where }: any = {}) =>
        s.cashTransactions.filter((t) => (!where?.status || t.status === where.status)).length
      ),
      findMany: vi.fn(async () =>
        s.cashTransactions.map((t) => ({
          ...t,
          cashAccount: s.cashAccounts.find((a) => a.id === t.cashAccountId),
          branch: s.branches.find((b) => b.id === t.branchId) ?? null,
        }))
      ),
      create: vi.fn(async ({ data }: any) => {
        const created = { id: `ctx-${s.cashTransactions.length + 1}`, createdAt: new Date(), transactionDate: data.transactionDate ?? new Date(), ...data };
        s.cashTransactions.push(created);
        return created;
      }),
    },
    butcheryDailySale: {
      count: vi.fn(async ({ where }: any = {}) =>
        s.dailySales.filter((d) => (!where?.status || d.status === where.status)).length
      ),
      findMany: vi.fn(async () => s.dailySales),
    },
    butcherySale: {
      findMany: vi.fn(async () => s.retailSales),
    },
    expenseRecord: {
      count: vi.fn(async () => s.expenses.length),
      findMany: vi.fn(async () => s.expenses),
      create: vi.fn(async ({ data }: any) => {
        const created = { id: `exp-${s.expenses.length + 1}`, expenseDate: new Date(), ...data };
        s.expenses.push(created);
        return created;
      }),
    },
    financialLedgerEntry: {
      findMany: vi.fn(async () => s.ledger),
      create: vi.fn(async ({ data }: any) => {
        const created = { id: `led-${s.ledger.length + 1}`, createdAt: new Date(), ...data };
        s.ledger.push(created);
        return created;
      }),
    },
    financialPeriod: {
      count: vi.fn(async ({ where }: any = {}) =>
        s.periods.filter((p) => {
          if (where?.periodType && p.periodType !== where.periodType) return false;
          if (where?.status && p.status !== where.status) return false;
          if (where?.periodKey?.startsWith && !p.periodKey.startsWith(where.periodKey.startsWith)) return false;
          return true;
        }).length
      ),
      findMany: vi.fn(async ({ where }: any = {}) =>
        s.periods
          .filter((p) => {
            if (where?.periodKey?.in && !where.periodKey.in.includes(p.periodKey)) return false;
            if (where?.status && p.status !== where.status) return false;
            return true;
          })
          .map((p) => ({ ...p, events: s.periodEvents.filter((e) => e.periodId === p.id) }))
      ),
      findUnique: vi.fn(async ({ where }: any) =>
        s.periods.find((p) => (where.id ? p.id === where.id : p.periodKey === where.periodKey)) ?? null
      ),
      findUniqueOrThrow: vi.fn(async ({ where }: any) => {
        const p = s.periods.find((x) => (where.id ? x.id === where.id : x.periodKey === where.periodKey));
        if (!p) throw new Error('Period not found');
        return p;
      }),
      create: vi.fn(async ({ data }: any) => {
        const created = { id: `fp-${s.periods.length + 1}`, reopenCount: 0, ...data };
        s.periods.push(created);
        return created;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const p = s.periods.find((x) => x.id === where.id)!;
        Object.assign(p, data);
        return p;
      }),
    },
    financialPeriodEvent: {
      create: vi.fn(async ({ data }: any) => {
        const created = { id: `fpe-${s.periodEvents.length + 1}`, createdAt: new Date(), ...data };
        s.periodEvents.push(created);
        return created;
      }),
    },
    priceHistory: {
      findMany: vi.fn(async () =>
        s.priceHistory.map((h) => ({ ...h, product: s.products.find((p) => p.id === h.productId) }))
      ),
      createMany: vi.fn(async ({ data }: any) => {
        for (const row of data) {
          s.priceHistory.unshift({ id: `ph-${s.priceHistory.length + 1}`, changedAt: new Date(), ...row });
        }
        return { count: data.length };
      }),
    },
    staffUser: {
      findMany: vi.fn(async ({ select }: any) =>
        s.staffUsers.map((u) => {
          if (!select) return u;
          const out: any = {};
          for (const k of Object.keys(select)) {
            if (select[k]) out[k] = u[k];
          }
          return out;
        })
      ),
    },
    roleNotification: {
      findFirst: vi.fn(async () => null),
      create: vi.fn(async ({ data }: any) => {
        const created = { id: `ntf-${s.notifications.length + 1}`, isRead: false, createdAt: new Date(), ...data };
        s.notifications.push(created);
        return created;
      }),
    },
    auditLog: {
      create: vi.fn(async ({ data }: any) => {
        const created = { id: `aud-${s.auditLogs.length + 1}`, createdAt: new Date(), ...data };
        s.auditLogs.push(created);
        return created;
      }),
    },
    $transaction: vi.fn(async (fn: any) => fn(txMock)),
  };

  return { prismaMock: txMock, state: s, mockSessions: sessions, resetState: reset };
});

vi.mock('../src/lib/prisma.js', () => ({ prisma: prismaMock }));

import { createApp } from '../src/app.js';

function authFor(role: Role, sub = `user-${role.toLowerCase()}`, branchId = 'br-hq') {
  const rawToken = generateOpaqueSecret(24);
  const csrf = generateOpaqueSecret(16);
  const tokenHash = sha256Hex(rawToken);
  const branch = state.branches.find((b: any) => b.id === branchId) ?? state.branches[0];
  mockSessions.set(tokenHash, {
    id: `sess-${mockSessions.size + 1}`,
    tokenHash,
    csrfSecretHash: sha256Hex(csrf),
    userId: sub,
    deviceHash: null,
    isLocked: false,
    lockedAt: null,
    lockedReason: null,
    lastActivityAt: new Date(),
    expiresAt: new Date(Date.now() + 3_600_000),
    revokedAt: null,
    revokedReason: null,
    user: {
      id: sub,
      name: `${role} User`,
      email: `${role.toLowerCase()}@victoriabutchery.co.ke`,
      phone: '+254700000000',
      role,
      active: true,
      branchId,
      branch,
    },
  });
  return {
    Cookie: `${env.COOKIE_NAME}=${rawToken}; ${CSRF_COOKIE_NAME}=${csrf}`,
    'x-csrf-token': csrf,
  };
}

describe('Phase 2 Strict End-to-End: Store Distribution (A1-A3), Production Requests & Returns (B1-B5), Finance C1-C6', () => {
  const app = createApp();

  beforeEach(() => {
    resetState();
  });

  it('Enforces Production Request (B1-B3) -> Return Damaged Meat (B4) -> Store Split Inspection & Auto Loss Write-Off (B5) + Self-Receipt Block', async () => {
    const prodAuth = authFor(Role.PRODUCTION, 'u-prod');
    const storeAuth = authFor(Role.STORE, 'u-store');
    const opsAuth = authFor(Role.OPS, 'u-ops');

    // B1: Production requests 60 kg from Store
    const reqRes = await request(app)
      .post('/api/store/production-requests')
      .set(prodAuth)
      .send({
        productId: 'prd-beef',
        requestedKg: 60,
        purpose: 'Hotel steak cutting shift',
        neededBy: '2026-12-25T14:00:00.000Z',
      });
    expect(reqRes.status).toBe(201);
    const reqId = reqRes.body.request.id;
    expect(reqRes.body.request.status).toBe(ProductionRequestStatus.PENDING_STORE_REVIEW);

    // Wrong role (Production) cannot review its own request
    const wrongReview = await request(app)
      .post(`/api/store/production-requests/${reqId}/decision`)
      .set(prodAuth)
      .send({ decision: 'APPROVE' });
    expect(wrongReview.status).toBe(403);

    // Out-of-order: Store cannot issue against an unapproved request
    const earlyIssue = await request(app)
      .post('/api/store/movements/issue-to-production')
      .set(storeAuth)
      .send({ batchId: 'bat-store-1', quantityKg: 40, productionRequestId: reqId });
    expect(earlyIssue.status).toBe(409);
    expect(earlyIssue.body.error.code).toBe('REQUEST_NOT_APPROVED');

    // B2: Store sends back with reason -> Production resubmits -> Store partially approves 40 kg
    const sendBack = await request(app)
      .post(`/api/store/production-requests/${reqId}/decision`)
      .set(storeAuth)
      .send({ decision: 'SEND_BACK', reason: 'Confirm exact steak cut weight' });
    expect(sendBack.status).toBe(200);
    expect(sendBack.body.request.status).toBe(ProductionRequestStatus.SENT_BACK_TO_PRODUCTION);

    const resubmit = await request(app)
      .patch(`/api/store/production-requests/${reqId}/resubmit`)
      .set(prodAuth)
      .send({ requestedKg: 50, purpose: 'Confirmed hotel steak order' });
    expect(resubmit.status).toBe(200);
    expect(resubmit.body.request.status).toBe(ProductionRequestStatus.PENDING_STORE_REVIEW);

    const partialApprove = await request(app)
      .post(`/api/store/production-requests/${reqId}/decision`)
      .set(storeAuth)
      .send({ decision: 'PARTIAL_APPROVE', approvedKg: 40, comment: 'Keeping 80 kg for orders' });
    expect(partialApprove.status).toBe(200);
    expect(partialApprove.body.request.status).toBe(ProductionRequestStatus.PARTIALLY_FULFILLED);

    // Cannot issue more than approved 40 kg
    const overIssue = await request(app)
      .post('/api/store/movements/issue-to-production')
      .set(storeAuth)
      .send({ batchId: 'bat-store-1', quantityKg: 45, productionRequestId: reqId });
    expect(overIssue.status).toBe(409);
    expect(overIssue.body.error.code).toBe('EXCEEDS_APPROVED_REQUEST');

    // B3: OPS issues 40 kg -> Store stock reduces immediately (120 -> 80) -> OPS CANNOT self-receive (403)!
    const issueOk = await request(app)
      .post('/api/store/movements/issue-to-production')
      .set(opsAuth)
      .send({ batchId: 'bat-store-1', quantityKg: 40, productionRequestId: reqId });
    expect(issueOk.status).toBe(201);
    expect(state.batches[0].remainingKg).toBe(80);
    expect(state.productionRequests[0].status).toBe(ProductionRequestStatus.FULFILLED);

    const selfReceiveBlocked = await request(app)
      .post(`/api/store/movements/${issueOk.body.movement.id}/receive`)
      .set(opsAuth)
      .send({});
    expect(selfReceiveBlocked.status).toBe(403);
    expect(selfReceiveBlocked.body.error.code).toBe('SELF_RECEIPT_FORBIDDEN');

    // Production confirms receipt -> PRODUCTION batch created (40 kg)
    const prodConfirm = await request(app)
      .post(`/api/store/movements/${issueOk.body.movement.id}/receive`)
      .set(prodAuth)
      .send({});
    expect(prodConfirm.status).toBe(200);
    const prodBatchId = prodConfirm.body.batch.id;
    expect(prodConfirm.body.batch.locationStage).toBe('PRODUCTION');

    // B4: Production returns 10 kg DAMAGED meat without needing a Store coldRoomId
    const retDamaged = await request(app)
      .post('/api/store/movements/from-production')
      .set(prodAuth)
      .send({
        batchId: prodBatchId,
        quantityKg: 10,
        destination: 'STORE',
        returnReason: ProductionReturnReason.DAMAGED,
        notes: 'Bruised section + 4 kg still usable',
      });
    expect(retDamaged.status).toBe(201);
    expect(retDamaged.body.movement.returnReason).toBe(ProductionReturnReason.DAMAGED);

    // B5: Store inspects & splits: 4 kg usable restocked + 6 kg written off as Loss -> auto WastageAdjustment + Ledger + Finance notification!
    const inspectSplit = await request(app)
      .post(`/api/store/movements/${retDamaged.body.movement.id}/receive`)
      .set(storeAuth)
      .send({
        inspectionOutcome: ReturnInspectionOutcome.PARTIAL_SPLIT,
        usableKg: 4,
        lossKg: 6,
        toColdRoomId: 'cr-hq',
        inspectionNotes: 'Trimmed 6 kg bruised meat, 4 kg clean',
      });
    expect(inspectSplit.status).toBe(200);
    expect(inspectSplit.body.movement.usableKg).toBe(4);
    expect(inspectSplit.body.movement.lossKg).toBe(6);
    expect(state.wastages).toHaveLength(1);
    expect(state.wastages[0].status).toBe(WastageStatus.APPLIED);
    expect(state.ledger.some((l) => l.entryType === 'WASTAGE_WRITE_OFF' && Number(l.amountKes) === 3000)).toBe(true);
    expect(state.notifications.some((n) => n.targetRole === Role.FINANCE && n.title.includes('Written Off'))).toBe(true);
  });

  it('Enforces Store -> Butchery (A1) & Store -> Order (A3) with receipt confirmation, blocks plant minting & prevents double deduction', async () => {
    const storeAuth = authFor(Role.STORE, 'u-store');
    const glgAuth = authFor(Role.BUTCHERY_SALESPERSON, 'u-glg', 'br-glg');
    const opsAuth = authFor(Role.OPS, 'u-ops');

    // A1: Manual central_plant_transfer minting is blocked (409)
    const mintBlocked = await request(app)
      .post('/api/butchery/stock/receive')
      .set(glgAuth)
      .send({ productId: 'prd-beef', quantity: 25, sourceType: 'central_plant_transfer', expiryDays: 5 });
    expect(mintBlocked.status).toBe(409);
    expect(mintBlocked.body.error.code).toBe('USE_STORE_DISPATCH_RECEIPT');

    // A1: Store dispatches 50 kg to Gilgil Butchery -> Store drops 120 -> 70 immediately; Gilgil stock is NOT created yet!
    const dispBch = await request(app)
      .post('/api/store/movements/dispatch-to-butchery')
      .set(storeAuth)
      .send({ batchId: 'bat-store-1', targetBranchId: 'br-glg', quantityKg: 50, notes: 'Morning Gilgil van' });
    expect(dispBch.status).toBe(201);
    expect(dispBch.body.movement.movementType).toBe(StoreMovementType.STORE_TO_BUTCHERY);
    expect(state.batches[0].remainingKg).toBe(70);
    expect(state.batches.filter((b) => b.locationStage === 'BUTCHERY')).toHaveLength(0);

    // Gilgil salesperson confirms receipt -> BUTCHERY batch created (50 kg)
    const glgConfirm = await request(app)
      .post(`/api/store/movements/${dispBch.body.movement.id}/receive`)
      .set(glgAuth)
      .send({});
    expect(glgConfirm.status).toBe(200);
    expect(glgConfirm.body.batch.locationStage).toBe('BUTCHERY');
    expect(Number(glgConfirm.body.batch.remainingKg)).toBe(50);

    // A3: Store dispatches 30 kg to Naivas Order -> Store drops 70 -> 40 (below reorder 50 -> triggers OPT-2 Low Stock Alert to Store!)
    const dispOrd = await request(app)
      .post('/api/store/movements/dispatch-to-order')
      .set(storeAuth)
      .send({ batchId: 'bat-store-1', targetOrderId: 'ord-1', quantityKg: 30 });
    expect(dispOrd.status).toBe(201);
    expect(state.batches[0].remainingKg).toBe(40);
    expect(state.notifications.some((n) => n.targetRole === Role.STORE && n.referenceType === 'low_stock')).toBe(true);

    // OPS assigns truck -> MUST NOT double-deduct Store stock (stays 40 kg!)
    const assignTruck = await request(app)
      .post('/api/deliveries')
      .set(opsAuth)
      .send({
        orderId: 'ord-1',
        vehicleReg: 'KDK 100A',
        driverName: 'John Driver',
        driverPhone: '+254711222333',
        coldBoxTempC: 2.0,
        etaText: '13:00',
      });
    expect(assignTruck.status).toBe(201);
    expect(state.batches[0].remainingKg).toBe(40);

    // Delivery without receiverName is refused (400)
    const noReceiver = await request(app)
      .patch(`/api/deliveries/${assignTruck.body.dispatch.id}/status`)
      .set(opsAuth)
      .send({ status: 'DELIVERED' });
    expect(noReceiver.status).toBe(400);

    // Delivery WITH receiverName completes both Delivery and STORE_TO_ORDER movement
    const deliveredOk = await request(app)
      .patch(`/api/deliveries/${assignTruck.body.dispatch.id}/status`)
      .set(opsAuth)
      .send({ status: 'DELIVERED', receiverName: 'Naivas Intake Officer' });
    expect(deliveredOk.status).toBe(200);
    const ordMov = state.movements.find((m) => m.movementType === StoreMovementType.STORE_TO_ORDER);
    expect(ordMov.status).toBe(DocumentStatus.COMPLETED);
    expect(ordMov.receivedByName).toBe('Naivas Intake Officer');
  });

  it('Enforces Finance C1-C6: Petty Cash, Revenue Analysis, Read-Only Employee Accounts, Closed Period Locks (Director-Only Reopen), Retail Stock Write Block & Price History', async () => {
    const finAuth = authFor(Role.FINANCE, 'u-fin');
    const adminAuth = authFor(Role.ADMIN, 'u-admin');

    // C5 RBAC fix: Finance CANNOT mutate retail butchery stock (403)
    const finStockWriteBlocked = await request(app)
      .post('/api/butchery/stock/receive')
      .set(finAuth)
      .send({ productId: 'prd-beef', quantity: 5, sourceType: 'local_poultry_delivery', expiryDays: 3 });
    expect(finStockWriteBlocked.status).toBe(403);

    // C1: Petty cash top-up requires Director approval -> submit PETTY_CASH_TOPUP + EXPENSE_PAYOUT via MoneyRequests
    const directTopUpBlocked = await request(app)
      .post('/api/finance/petty-cash/topup')
      .set(finAuth)
      .send({ fromAccountId: 'acc-cash', amountKes: 20000, transactionDate: '2026-12-25' });
    expect(directTopUpBlocked.status).toBe(409);
    expect(state.cashAccounts[1].balanceKes).toBe(0);

    const topUpReq = await request(app)
      .post('/api/finance/money-requests')
      .set(finAuth)
      .send({
        requestType: MoneyRequestType.PETTY_CASH_TOPUP,
        sourceAccountId: 'acc-cash',
        targetAccountId: 'acc-petty',
        amountKes: 20000,
        reason: 'December HQ petty cash float replenishment',
      });
    expect(topUpReq.status).toBe(201);
    const topUpReqId = topUpReq.body.moneyRequest.id as string;
    await request(app)
      .post(`/api/finance/money-requests/${topUpReqId}/decision`)
      .set(adminAuth)
      .send({ decision: 'APPROVED' });
    const execTopUp = await request(app)
      .post(`/api/finance/money-requests/${topUpReqId}/execute`)
      .set(finAuth)
      .send({});
    expect(execTopUp.status).toBe(200);
    expect(state.cashAccounts[1].balanceKes).toBe(20000);

    const missingWho = await request(app)
      .post('/api/finance/cash-transactions')
      .set(finAuth)
      .send({
        direction: 'OUT',
        category: 'PETTY_CASH',
        cashAccountId: 'acc-petty',
        amountKes: 2500,
        description: 'Cleaner supplies',
        transactionDate: '2026-12-25',
      });
    expect(missingWho.status).toBe(400);

    const directPettyOutBlocked = await request(app)
      .post('/api/finance/cash-transactions')
      .set(finAuth)
      .send({
        direction: 'OUT',
        category: 'PETTY_CASH',
        cashAccountId: 'acc-petty',
        amountKes: 2500,
        counterparty: 'Mary Cleaner',
        description: 'Detergents and aprons',
        transactionDate: '2026-12-25',
        postImmediately: true,
      });
    expect(directPettyOutBlocked.status).toBe(409);

    const pettyReq = await request(app)
      .post('/api/finance/money-requests')
      .set(finAuth)
      .send({
        requestType: MoneyRequestType.EXPENSE_PAYOUT,
        sourceAccountId: 'acc-petty',
        amountKes: 2500,
        payeeName: 'Mary Cleaner',
        expenseCategory: 'branch_ops',
        reason: 'Detergents and aprons',
      });
    expect(pettyReq.status).toBe(201);
    const pettyReqId = pettyReq.body.moneyRequest.id as string;
    await request(app)
      .post(`/api/finance/money-requests/${pettyReqId}/decision`)
      .set(adminAuth)
      .send({ decision: 'APPROVED' });
    const execPetty = await request(app)
      .post(`/api/finance/money-requests/${pettyReqId}/execute`)
      .set(finAuth)
      .send({});
    expect(execPetty.status).toBe(200);
    expect(state.cashAccounts[1].balanceKes).toBe(17500);

    const currentNairobiMonth = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi' })
      .format(new Date())
      .slice(0, 7);
    const pettySheet = await request(app)
      .get(`/api/finance/petty-cash?mode=monthly&period=${currentNairobiMonth}`)
      .set(finAuth);
    expect(pettySheet.status).toBe(200);
    expect(pettySheet.body.totalInKes).toBe(20000);
    expect(pettySheet.body.totalOutKes).toBe(2500);
    expect(pettySheet.body.closingBalanceKes).toBe(17500);

    // C2: Revenue Analysis (day/month/year, product incl. retail, outlet, customer type)
    const revRes = await request(app).get('/api/reports/revenue-analysis').set(finAuth);
    expect(revRes.status).toBe(200);
    expect(revRes.body.yearlySeries.length).toBeGreaterThanOrEqual(1);
    expect(revRes.body.byCustomerType.some((c: any) => c.customerType === 'RETAIL_WALK_IN')).toBe(true);
    expect(revRes.body.byProduct[0].revenueKes).toBe(47500); // 19500 wholesale + 28000 retail!

    // C3: Read-only Employee Accounts (zero passwordHash/pinHash, preserves null lastLoginAt)
    const empRes = await request(app).get('/api/finance/employee-accounts').set(finAuth);
    expect(empRes.status).toBe(200);
    expect(empRes.body.readOnly).toBe(true);
    expect(empRes.body.accounts).toHaveLength(2);
    expect(empRes.body.accounts[0].passwordHash).toBeUndefined();
    expect(empRes.body.accounts[0].pinHash).toBeUndefined();
    expect(empRes.body.accounts.find((a: any) => a.id === 'u-glg').lastLoginAt).toBeNull();
    // Finance still blocked from Admin user write route
    const finUserWrite = await request(app).get('/api/users').set(finAuth);
    expect(finUserWrite.status).toBe(403);

    // C6: Catalog price update records PriceHistory for ALL changed tiers + cost
    const priceUpd = await request(app)
      .patch('/api/catalog/products/prd-beef/prices')
      .set(finAuth)
      .send({ standardCostPerKg: 520, tierPrices: { CORPORATE_HOTEL: 720, KEY_SUPERMARKET: 675 } });
    expect(priceUpd.status).toBe(200);

    const itemsPrices = await request(app).get('/api/finance/items-prices').set(finAuth);
    expect(itemsPrices.status).toBe(200);
    expect(itemsPrices.body.history.length).toBe(3);

    // C5: Unified Stock Control
    const stockCtrl = await request(app).get('/api/finance/stock-control').set(finAuth);
    expect(stockCtrl.status).toBe(200);
    expect(stockCtrl.body.readOnly).toBe(true);
    expect(stockCtrl.body.summary.totalStockKg).toBe(120);

    // C4: Close December 2026 -> server blocks posting inside closed period (409) -> Finance CANNOT reopen (403) -> Director reopens with reason -> posting works!
    const closeDec = await request(app)
      .post('/api/finance/periods/fp-2026-12/close')
      .set(finAuth)
      .send({ notes: 'December books reconciled' });
    expect(closeDec.status).toBe(200);
    expect(closeDec.body.period.status).toBe(FinancialPeriodStatus.CLOSED);

    const lockedTx = await request(app)
      .post('/api/finance/cash-transactions')
      .set(finAuth)
      .send({
        direction: 'OUT',
        category: 'PETTY_CASH',
        cashAccountId: 'acc-petty',
        amountKes: 500,
        counterparty: 'Gate Watchman',
        description: 'Batteries',
        transactionDate: '2026-12-25',
        submitNow: true,
      });
    expect(lockedTx.status).toBe(409);
    expect(lockedTx.body.error.code).toBe('FINANCIAL_PERIOD_CLOSED');

    const finReopenBlocked = await request(app)
      .post('/api/finance/periods/fp-2026-12/reopen')
      .set(finAuth)
      .send({ reason: 'Trying to reopen without Director' });
    expect(finReopenBlocked.status).toBe(403);

    const adminReopenOk = await request(app)
      .post('/api/finance/periods/fp-2026-12/reopen')
      .set(adminAuth)
      .send({ reason: 'Late supplier credit adjustment approved by board' });
    expect(adminReopenOk.status).toBe(200);
    expect(adminReopenOk.body.period.status).toBe(FinancialPeriodStatus.OPEN);
    expect(adminReopenOk.body.period.reopenCount).toBe(1);

    const unlockedTx = await request(app)
      .post('/api/finance/cash-transactions')
      .set(finAuth)
      .send({
        direction: 'OUT',
        category: 'PETTY_CASH',
        cashAccountId: 'acc-petty',
        amountKes: 500,
        counterparty: 'Gate Watchman',
        description: 'Batteries',
        transactionDate: '2026-12-25',
        submitNow: true,
      });
    expect(unlockedTx.status).toBe(201);
  });
});
