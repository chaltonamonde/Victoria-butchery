import {
  ApprovalStatus,
  ApprovalType,
  CustomerTier,
  OrderStatus,
  PaymentMode,
  PurchaseOrderStatus,
  Role,
  TaxCategory,
} from '@prisma/client';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  calculateProcessingAllocation,
  computeCatchWeightLineTotals,
  evaluateOrderCreditGuard,
  isColdRoomExcursion,
} from '../src/lib/domainRules.js';
import { env } from '../src/config/env.js';
import {
  CSRF_COOKIE_NAME,
  generateOpaqueSecret,
  sha256Hex,
} from '../src/lib/sessions.js';

const mockSessions = new Map<
  string,
  {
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
    user: {
      id: string;
      name: string;
      email: string;
      phone: string;
      role: Role;
      active: boolean;
      branchId: string;
      branch: { id: string; code: string; name: string; city: string };
    };
  }
>();

// Stateful in-memory Prisma double to verify transactional stock deduction, balance updates & RBAC
const dbState = {
  customer: {
    id: 'cust-1',
    code: 'KEY-001',
    name: 'Naivas Supermarkets Ltd',
    tier: CustomerTier.KEY_SUPERMARKET,
    city: 'Nairobi',
    route: 'Nakuru -> Nairobi',
    branchId: 'br-1',
    creditLimitKes: 500000,
    currentBalanceKes: 300000,
    overdueDays: 5,
  },
  product: {
    id: 'prd-ribeye',
    sku: 'BF-RIBEYE-PRM',
    name: 'Prime Beef Ribeye',
    unit: 'KG',
    unitWeightKg: 1,
    standardCostPerKg: 890,
    taxCategory: TaxCategory.EXEMPT,
    tierPrices: [{ tier: CustomerTier.KEY_SUPERMARKET, priceKes: 1000 }],
  },
  coldRoom: {
    id: 'cr-1',
    branchId: 'br-1',
    name: 'Chiller 1 — Beef Aging',
    targetTempC: 1.5,
    currentTempC: 1.8,
    humidityPct: 84,
    status: 'optimal',
  },
  coldRoom2: {
    id: 'cr-2',
    branchId: 'br-2',
    name: 'Nairobi Dispatch Cold Room',
    targetTempC: 2.0,
    currentTempC: 2.1,
    humidityPct: 82,
    status: 'optimal',
  },
  batch: {
    id: 'bat-1',
    batchCode: 'PRC-RIB-01',
    productId: 'prd-ribeye',
    branchId: 'br-1',
    coldRoomId: 'cr-1',
    remainingKg: 200,
    reservedKg: 0,
    unitCostPerKg: 890,
    expiryDate: new Date('2026-12-16'),
  },
  order: {
    id: 'ord-1',
    orderNumber: 'VB-ORD-2026-0421',
    customerId: 'cust-1',
    branchId: 'br-1',
    status: OrderStatus.APPROVED as OrderStatus,
    paymentMode: PaymentMode.CREDIT,
    subtotalKes: 50000,
    vatKes: 0,
    totalKes: 50000,
    items: [
      {
        id: 'oi-1',
        orderId: 'ord-1',
        productId: 'prd-ribeye',
        quantity: 50,
        weightKg: 50,
        orderedWeightKg: null as number | null,
        actualWeightKg: null as number | null,
        unitPriceKes: 1000,
        lineTotalKes: 50000,
        taxCategory: TaxCategory.EXEMPT,
        vatKes: 0,
        product: {
          id: 'prd-ribeye',
          sku: 'BF-RIBEYE-PRM',
          name: 'Prime Beef Ribeye',
          unit: 'KG',
          unitWeightKg: 1,
        },
      },
    ],
  },
  guideItems: [] as Array<Record<string, unknown>>,
  readings: [] as Array<{
    id: string;
    coldRoomId: string;
    tempC: number;
    targetTempC: number;
    humidityPct: number;
    isExcursion: boolean;
    recordedByName: string;
    acknowledgedByName?: string | null;
    acknowledgedAt?: Date | null;
    triageNote?: string | null;
  }>,
  supplier: {
    id: 'sup-1',
    name: 'Marula Highlands Ranch',
    payableBalanceKes: 100000,
  },
  po: {
    id: 'po-1',
    poNumber: 'VB-PO-2026-0195',
    supplierId: 'sup-1',
    destinationBranchId: 'br-1',
    status: PurchaseOrderStatus.APPROVED as PurchaseOrderStatus,
    items: [
      { id: 'poi-1', productId: 'prd-ribeye', orderedKg: 100, receivedKg: 0, unitCostPerKg: 495 },
    ],
  },
  approval: {
    id: 'apr-po-1',
    type: ApprovalType.PO_OVER_250K as ApprovalType,
    title: 'Approve PO > 250k',
    requiredRole: Role.FINANCE as Role,
    status: ApprovalStatus.PENDING as ApprovalStatus,
    referenceId: 'po-1',
  },
  createdOrders: [] as unknown[],
  createdApprovals: [] as unknown[],
  createdWastages: [] as unknown[],
  createdPos: [] as unknown[],
  createdBatches: [] as unknown[],
  createdPayments: [] as unknown[],
  createdLedger: [] as unknown[],
  auditEntries: [] as unknown[],
};

const txMock = {
  customer: {
    findUniqueOrThrow: vi.fn(async () => dbState.customer),
    update: vi.fn(async ({ data }: { data: Partial<typeof dbState.customer> }) => {
      Object.assign(dbState.customer, data);
      return dbState.customer;
    }),
  },
  product: {
    findUnique: vi.fn(async () => null),
    findUniqueOrThrow: vi.fn(async () => dbState.product),
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
      id: 'prd-new',
      ...data,
      tierPrices: [],
    })),
    update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
      ...dbState.product,
      ...data,
    })),
  },
  productTierPrice: {
    upsert: vi.fn(async ({ create }: { create: Record<string, unknown> }) => create),
  },
  coldRoom: {
    findUniqueOrThrow: vi.fn(async ({ where }: { where: { id: string } }) =>
      where.id === 'cr-2' ? dbState.coldRoom2 : dbState.coldRoom
    ),
    update: vi.fn(async ({ data }: { data: Partial<typeof dbState.coldRoom> }) => {
      Object.assign(dbState.coldRoom, data);
      return dbState.coldRoom;
    }),
  },
  coldRoomReading: {
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      const row = {
        id: `crd-${dbState.readings.length + 1}`,
        acknowledgedByName: null,
        acknowledgedAt: null,
        triageNote: null,
        ...(data as {
          coldRoomId: string;
          tempC: number;
          targetTempC: number;
          humidityPct: number;
          isExcursion: boolean;
          recordedByName: string;
        }),
      };
      dbState.readings.push(row);
      return row;
    }),
    findUniqueOrThrow: vi.fn(async ({ where }: { where: { id: string } }) => {
      const row = dbState.readings.find((r) => r.id === where.id);
      if (!row) throw new Error('Reading not found');
      return { ...row, coldRoom: dbState.coldRoom };
    }),
    update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
      const row = dbState.readings.find((r) => r.id === where.id)!;
      Object.assign(row, data);
      return row;
    }),
  },
  customerOrderGuideItem: {
    deleteMany: vi.fn(async () => {
      dbState.guideItems = [];
      return { count: 0 };
    }),
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      const row = { id: `og-${dbState.guideItems.length + 1}`, ...data };
      dbState.guideItems.push(row);
      return row;
    }),
  },
  stockBatch: {
    findMany: vi.fn(async () => [dbState.batch]),
    findUniqueOrThrow: vi.fn(async () => ({
      ...dbState.batch,
      product: dbState.product,
      coldRoom: dbState.coldRoom,
    })),
    update: vi.fn(async ({ data }: { data: Partial<typeof dbState.batch> }) => {
      Object.assign(dbState.batch, data);
      return dbState.batch;
    }),
    create: vi.fn(async ({ data }: { data: unknown }) => {
      dbState.createdBatches.push(data);
      return data;
    }),
  },
  order: {
    count: vi.fn(async () => 0),
    findUniqueOrThrow: vi.fn(async () => ({ ...dbState.order, customer: dbState.customer })),
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      const created = { id: 'ord-new', ...data };
      dbState.createdOrders.push(created);
      return created;
    }),
    update: vi.fn(async ({ data }: { data: Partial<typeof dbState.order> }) => {
      Object.assign(dbState.order, data);
      return dbState.order;
    }),
  },
  orderItem: {
    update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
      const row = dbState.order.items.find((i) => i.id === where.id)!;
      Object.assign(row, data);
      return row;
    }),
    findMany: vi.fn(async () => dbState.order.items),
  },
  wastageAdjustment: {
    count: vi.fn(async () => 0),
    create: vi.fn(async ({ data }: { data: unknown }) => {
      const w = { id: 'wst-new', ...(data as object) };
      dbState.createdWastages.push(w);
      return w;
    }),
    findUniqueOrThrow: vi.fn(async () => ({ id: 'wst-new', batchId: 'bat-1', quantityKg: 20 })),
    update: vi.fn(async ({ data }: { data: unknown }) => data),
  },
  supplier: {
    count: vi.fn(async () => 1),
    findUniqueOrThrow: vi.fn(async () => dbState.supplier),
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
      id: 'sup-new',
      ...data,
    })),
    update: vi.fn(async ({ data }: { data: Partial<typeof dbState.supplier> }) => {
      Object.assign(dbState.supplier, data);
      return dbState.supplier;
    }),
  },
  purchaseOrder: {
    count: vi.fn(async () => 0),
    findUniqueOrThrow: vi.fn(async () => ({ ...dbState.po, supplier: dbState.supplier })),
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      const created = { id: 'po-new', ...data };
      dbState.createdPos.push(created);
      return created;
    }),
    update: vi.fn(async ({ data }: { data: Partial<typeof dbState.po> }) => {
      Object.assign(dbState.po, data);
      return dbState.po;
    }),
  },
  purchaseOrderItem: {
    update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
      const row = dbState.po.items.find((i) => i.id === where.id);
      if (row) Object.assign(row, data);
      return row;
    }),
  },
  goodsReceivedNote: {
    count: vi.fn(async () => 0),
    create: vi.fn(async ({ data }: { data: unknown }) => ({ id: 'grn-new', ...(data as object) })),
  },
  paymentRecord: {
    count: vi.fn(async () => 0),
    findFirst: vi.fn(async () => null),
    create: vi.fn(async ({ data }: { data: unknown }) => {
      const rec = { id: 'pay-new', ...(data as object) };
      dbState.createdPayments.push(rec);
      return rec;
    }),
  },
  approvalRequest: {
    findUniqueOrThrow: vi.fn(async () => dbState.approval),
    create: vi.fn(async ({ data }: { data: unknown }) => {
      dbState.createdApprovals.push(data);
      return data;
    }),
    update: vi.fn(async ({ data }: { data: Partial<typeof dbState.approval> }) => {
      Object.assign(dbState.approval, data);
      return dbState.approval;
    }),
  },
  financialLedgerEntry: {
    create: vi.fn(async ({ data }: { data: unknown }) => {
      dbState.createdLedger.push(data);
      return data;
    }),
  },
  auditLog: {
    create: vi.fn(async ({ data }: { data: unknown }) => {
      dbState.auditEntries.push(data);
      return data;
    }),
  },
};

vi.mock('../src/lib/prisma.js', () => ({
  prisma: {
    $transaction: async (fn: (tx: typeof txMock) => Promise<unknown>) => fn(txMock),
    authSession: {
      findUnique: vi.fn(async ({ where }: { where: { tokenHash: string } }) =>
        mockSessions.get(where.tokenHash) ?? null
      ),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        for (const sess of mockSessions.values()) {
          if (sess.id === where.id) {
            Object.assign(sess, data);
            return sess;
          }
        }
        return null;
      }),
    },
    auditLog: {
      create: vi.fn(async ({ data }: { data: unknown }) => {
        dbState.auditEntries.push(data);
        return data;
      }),
    },
    order: { findMany: vi.fn(async () => []) },
    expenseRecord: { findMany: vi.fn(async () => []) },
    customer: { findMany: vi.fn(async () => []) },
    supplier: { findMany: vi.fn(async () => []) },
  },
}));

const { createApp } = await import('../src/app.js');

function authHeadersFor(role: Role) {
  const rawToken = generateOpaqueSecret(24);
  const csrf = generateOpaqueSecret(16);
  const tokenHash = sha256Hex(rawToken);
  const userId = `usr-${role.toLowerCase()}`;
  mockSessions.set(tokenHash, {
    id: `sess-${mockSessions.size + 1}`,
    tokenHash,
    csrfSecretHash: sha256Hex(csrf),
    userId,
    deviceHash: null,
    isLocked: false,
    lockedAt: null,
    lockedReason: null,
    lastActivityAt: new Date(),
    expiresAt: new Date(Date.now() + 3_600_000),
    revokedAt: null,
    revokedReason: null,
    user: {
      id: userId,
      name: `${role} User`,
      email: `${role.toLowerCase()}@victoriabutchery.co.ke`,
      phone: '+254 712 000 000',
      role,
      active: true,
      branchId: 'br-1',
      branch: { id: 'br-1', code: 'NKR-HQ', name: 'Nakuru HQ', city: 'Nakuru' },
    },
  });
  return {
    Cookie: `${env.COOKIE_NAME}=${rawToken}; ${CSRF_COOKIE_NAME}=${csrf}`,
    'X-CSRF-Token': csrf,
  };
}

describe('Critical Business Flows — Stock, Payments, Approvals & Permissions', () => {
  const app = createApp();

  beforeEach(() => {
    vi.clearAllMocks();
    dbState.customer.creditLimitKes = 500000;
    dbState.customer.currentBalanceKes = 300000;
    dbState.customer.overdueDays = 5;
    dbState.batch.remainingKg = 200;
    dbState.batch.reservedKg = 0;
    dbState.batch.coldRoomId = 'cr-1';
    dbState.batch.branchId = 'br-1';
    dbState.coldRoom.currentTempC = 1.8;
    dbState.coldRoom.targetTempC = 1.5;
    dbState.coldRoom.status = 'optimal';
    dbState.order.status = OrderStatus.APPROVED;
    dbState.order.subtotalKes = 50000;
    dbState.order.vatKes = 0;
    dbState.order.totalKes = 50000;
    dbState.order.items[0].quantity = 50;
    dbState.order.items[0].weightKg = 50;
    dbState.order.items[0].orderedWeightKg = null;
    dbState.order.items[0].actualWeightKg = null;
    dbState.order.items[0].lineTotalKes = 50000;
    dbState.guideItems = [];
    dbState.readings = [];
    dbState.supplier.payableBalanceKes = 100000;
    dbState.po.status = PurchaseOrderStatus.APPROVED;
    dbState.approval.status = ApprovalStatus.PENDING;
    dbState.createdOrders = [];
    dbState.createdApprovals = [];
    dbState.createdWastages = [];
    dbState.createdPos = [];
    dbState.createdBatches = [];
    dbState.createdPayments = [];
    dbState.createdLedger = [];
    dbState.auditEntries = [];
    mockSessions.clear();
  });

  it('reserves stock on order creation and deducts stock + posts receivable on dispatch', async () => {
    const opsAuth = authHeadersFor(Role.OPS);

    const createRes = await request(app)
      .post('/api/orders')
      .set(opsAuth)
      .send({
        customerId: 'cust-1',
        branchId: 'br-1',
        deliveryDate: '2026-12-08',
        paymentMode: 'CREDIT',
        lines: [{ productId: 'prd-ribeye', quantityUnits: 50 }],
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body.order.status).toBe('APPROVED');
    expect(dbState.batch.reservedKg).toBe(50);
    expect(dbState.batch.remainingKg).toBe(200);

    // Advance order to DISPATCHED -> physical remainingKg reduces & balance increases
    const dispatchRes = await request(app)
      .patch('/api/orders/ord-1/status')
      .set(opsAuth)
      .send({ status: 'DISPATCHED' });

    expect(dispatchRes.status).toBe(200);
    expect(dbState.batch.remainingKg).toBe(150);
    expect(dbState.batch.reservedKg).toBe(0);
    expect(dbState.customer.currentBalanceKes).toBe(350000);
    expect(dbState.createdLedger.length).toBeGreaterThanOrEqual(1);
  });

  it('hard-blocks credit orders >30 days overdue and soft-blocks orders exceeding credit limit', async () => {
    const opsAuth = authHeadersFor(Role.OPS);

    // 1. Overdue > 30 days hard lock
    dbState.customer.overdueDays = 37;
    const hardRes = await request(app)
      .post('/api/orders')
      .set(opsAuth)
      .send({
        customerId: 'cust-1',
        branchId: 'br-1',
        deliveryDate: '2026-12-08',
        paymentMode: 'CREDIT',
        lines: [{ productId: 'prd-ribeye', quantityUnits: 10 }],
      });

    expect(hardRes.status).toBe(422);
    expect(hardRes.body.error.code).toBe('CREDIT_HARD_LOCK');

    // 2. Over limit soft block -> Finance override request
    dbState.customer.overdueDays = 10;
    dbState.customer.currentBalanceKes = 470000;
    const softRes = await request(app)
      .post('/api/orders')
      .set(opsAuth)
      .send({
        customerId: 'cust-1',
        branchId: 'br-1',
        deliveryDate: '2026-12-08',
        paymentMode: 'CREDIT',
        lines: [{ productId: 'prd-ribeye', quantityUnits: 60 }], // 60k -> 530k > 500k
      });

    expect(softRes.status).toBe(201);
    expect(softRes.body.order.status).toBe('PENDING_CREDIT_OVERRIDE');
    expect(dbState.createdApprovals).toHaveLength(1);
  });

  it('reduces customer balance on Cashier payment and deducts stock on Quick Sale', async () => {
    const cashierAuth = authHeadersFor(Role.CASHIER);
    dbState.customer.currentBalanceKes = 200000;
    dbState.customer.overdueDays = 35;

    const payRes = await request(app)
      .post('/api/payments')
      .set(cashierAuth)
      .send({
        customerId: 'cust-1',
        amountKes: 150000,
        method: 'MPESA',
        referenceCode: 'UBK7H92KLM',
      });

    expect(payRes.status).toBe(201);
    // Partial settlement reduces balance but keeps overdueDays until balance reaches <= 0 (Q1)
    expect(dbState.customer.currentBalanceKes).toBe(50000);
    expect(dbState.customer.overdueDays).toBe(35);
    expect(dbState.createdPayments).toHaveLength(1);

    // Finalizing remaining arrears + overpayment leaves prepaid credit & clears overdueDays
    const fullSettle = await request(app)
      .post('/api/payments')
      .set(cashierAuth)
      .send({
        customerId: 'cust-1',
        amountKes: 60000,
        method: 'MPESA',
        referenceCode: 'UBK7H92KLN',
      });
    expect(fullSettle.status).toBe(201);
    expect(dbState.customer.currentBalanceKes).toBe(-10000);
    expect(dbState.customer.overdueDays).toBe(0);

    const posRes = await request(app)
      .post('/api/payments/quick-sale')
      .set(cashierAuth)
      .send({
        customerId: 'cust-1',
        branchId: 'br-1',
        method: 'CASH',
        referenceCode: 'CASH-NKR-01',
        lines: [{ productId: 'prd-ribeye', quantityUnits: 25 }],
      });

    expect(posRes.status).toBe(201);
    expect(dbState.batch.remainingKg).toBe(175);
  });

  it('routes POs > KSh 250,000 to Finance and records stock + payable upon GRN', async () => {
    const procAuth = authHeadersFor(Role.PROCUREMENT);
    const financeAuth = authHeadersFor(Role.FINANCE);

    const poRes = await request(app)
      .post('/api/purchases/orders')
      .set(procAuth)
      .send({
        supplierId: 'sup-1',
        destinationBranchId: 'br-1',
        expectedDate: '2026-12-09',
        items: [{ productId: 'prd-ribeye', orderedKg: 700, unitCostPerKg: 500 }], // 350,000 > 250k
      });

    expect(poRes.status).toBe(201);
    expect(poRes.body.purchaseOrder.status).toBe('PENDING_FINANCE_APPROVAL');
    expect(dbState.createdApprovals).toHaveLength(1);

    // Ops Manager cannot approve >250k PO (403)
    const opsTry = await request(app)
      .post('/api/approvals/apr-po-1/decision')
      .set(authHeadersFor(Role.OPS))
      .send({ decision: 'APPROVED' });
    expect(opsTry.status).toBe(403);

    // Finance approves
    const finApprove = await request(app)
      .post('/api/approvals/apr-po-1/decision')
      .set(financeAuth)
      .send({ decision: 'APPROVED' });
    expect(finApprove.status).toBe(200);

    // Procurement records GRN -> increases stock & supplier payable
    dbState.po.status = PurchaseOrderStatus.APPROVED;
    const grnRes = await request(app)
      .post('/api/purchases/grn')
      .set(procAuth)
      .send({
        poId: 'po-1',
        coldRoomId: 'cr-1',
        receivedWeightKg: 100,
        tempAtIntakeC: 1.5,
        qualityGrade: 'Prime A',
        qualityPassed: true,
        expiryDate: '2026-12-20',
      });

    expect(grnRes.status).toBe(201);
    expect(dbState.createdBatches).toHaveLength(1);
    expect(dbState.supplier.payableBalanceKes).toBe(149500);
  });

  it('blocks Procurement from wastage/processing mutations, routes Ops wastage checks, and blocks Cashier from credit edits', async () => {
    const opsAuth = authHeadersFor(Role.OPS);
    const procAuth = authHeadersFor(Role.PROCUREMENT);
    const cashierAuth = authHeadersFor(Role.CASHIER);

    const procWstBlocked = await request(app)
      .post('/api/stock/wastage')
      .set(procAuth)
      .send({
        batchId: 'bat-1',
        quantityKg: 20,
        reason: 'Procurement should not write off cold room stock',
      });
    expect(procWstBlocked.status).toBe(403);

    const procProcessingBlocked = await request(app).get('/api/processing/runs').set(procAuth);
    expect(procProcessingBlocked.status).toBe(403);

    const wstRes = await request(app)
      .post('/api/stock/wastage')
      .set(opsAuth)
      .send({
        batchId: 'bat-1',
        quantityKg: 12,
        reason: 'Trimming spoilage logged by Ops',
      });

    expect(wstRes.status).toBe(201);
    expect(wstRes.body.wastage.status).toBe('APPLIED');
    expect(dbState.batch.remainingKg).toBe(188);

    const cashierLimitTry = await request(app)
      .patch('/api/customers/cust-1/credit-limit')
      .set(cashierAuth)
      .send({ creditLimitKes: 999999 });
    expect(cashierLimitTry.status).toBe(403);

    // >15 kg wastage by Ops is queued to Finance/Admin dual-control; Ops cannot self-approve
    const bigWstRes = await request(app)
      .post('/api/stock/wastage')
      .set(opsAuth)
      .send({
        batchId: 'bat-1',
        quantityKg: 20,
        reason: 'Chiller compressor malfunction spoilage',
      });
    expect(bigWstRes.status).toBe(201);
    expect(bigWstRes.body.wastage.status).toBe('PENDING_OPS_APPROVAL');
    const createdWstReq = dbState.createdApprovals[0] as { requiredRole: string; type: string };
    expect(createdWstReq.requiredRole).toBe(Role.FINANCE);
    expect(createdWstReq.type).toBe(ApprovalType.WASTAGE_OVER_15KG);

    dbState.approval = {
      id: 'apr-wst-1',
      type: ApprovalType.WASTAGE_OVER_15KG,
      title: 'Approve Wastage > 15 kg',
      requiredRole: Role.FINANCE,
      status: ApprovalStatus.PENDING,
      referenceId: 'wst-new',
    };
    const opsSelfApprove = await request(app)
      .post('/api/approvals/apr-wst-1/decision')
      .set(opsAuth)
      .send({ decision: 'APPROVED' });
    expect(opsSelfApprove.status).toBe(403);

    const finApproveWst = await request(app)
      .post('/api/approvals/apr-wst-1/decision')
      .set(authHeadersFor(Role.FINANCE))
      .send({ decision: 'APPROVED' });
    expect(finApproveWst.status).toBe(200);
    expect(dbState.batch.remainingKg).toBe(168);
  });

  it('calculates processing yields and preserves 100% of raw input cost across output cuts', () => {
    const res = calculateProcessingAllocation({
      inputWeightKg: 500,
      inputCostTotalKes: 250000,
      trimWasteKg: 90,
      outputs: [
        { productId: 'ribeye', outputWeightKg: 80, trayCount: 80, referencePricePerKg: 1180 },
        { productId: 'chuck', outputWeightKg: 310, trayCount: 310, referencePricePerKg: 710 },
      ],
    });

    expect(res.totalOutputKg).toBe(390);
    expect(res.shrinkageLossKg).toBe(20);
    expect(res.yieldPercent).toBe(78);
    const allocatedSum = res.allocatedOutputs.reduce((s, o) => s + o.allocatedTotalKes, 0);
    expect(allocatedSum).toBe(250000);

    const creditCheck = evaluateOrderCreditGuard({
      paymentMode: PaymentMode.CREDIT,
      overdueDays: 31,
      currentBalanceKes: 25000,
      creditLimitKes: 500000,
      orderTotalKes: 1000,
      hardLockOverdueDays: 30,
    });
    expect(creditCheck.status).toBe('HARD_BLOCK_OVERDUE');

    const clearedAccountCheck = evaluateOrderCreditGuard({
      paymentMode: PaymentMode.CREDIT,
      overdueDays: 31,
      currentBalanceKes: 0,
      creditLimitKes: 500000,
      orderTotalKes: 1000,
      hardLockOverdueDays: 30,
    });
    expect(clearedAccountCheck.status).toBe('OK');
  });

  it('allows Finance/Admin to create products & update 4-tier prices while blocking Ops/Cashier', async () => {
    const finAuth = authHeadersFor(Role.FINANCE);
    const opsAuth = authHeadersFor(Role.OPS);

    const opsBlocked = await request(app)
      .post('/api/catalog/products')
      .set(opsAuth)
      .send({
        sku: 'LB-CHOPS-FRC',
        name: 'French-Trimmed Dorper Lamb Chops',
        category: 'GOAT_LAMB',
        isRawInput: false,
        unit: 'KG',
        unitWeightKg: 1,
        standardCostPerKg: 860,
        reorderLevelKg: 240,
        taxCategory: 'EXEMPT',
        etimsItemCode: 'KE-MEAT-0222',
        tierPrices: {
          INTERNAL_BRANCH: 960,
          KEY_SUPERMARKET: 1090,
          CORPORATE_HOTEL: 1180,
          SMALL_BUTCHERY: 1030,
        },
      });
    expect(opsBlocked.status).toBe(403);

    const created = await request(app)
      .post('/api/catalog/products')
      .set(finAuth)
      .send({
        sku: 'LB-CHOPS-FRC',
        name: 'French-Trimmed Dorper Lamb Chops',
        category: 'GOAT_LAMB',
        isRawInput: false,
        unit: 'KG',
        unitWeightKg: 1,
        standardCostPerKg: 860,
        reorderLevelKg: 240,
        taxCategory: 'EXEMPT',
        etimsItemCode: 'KE-MEAT-0222',
        tierPrices: {
          INTERNAL_BRANCH: 960,
          KEY_SUPERMARKET: 1090,
          CORPORATE_HOTEL: 1180,
          SMALL_BUTCHERY: 1030,
        },
      });
    expect(created.status).toBe(201);
    expect(created.body.product.sku).toBe('LB-CHOPS-FRC');

    const updated = await request(app)
      .patch('/api/catalog/products/prd-ribeye/prices')
      .set(finAuth)
      .send({
        standardCostPerKg: 910,
        tierPrices: { KEY_SUPERMARKET: 1220 },
      });
    expect(updated.status).toBe(200);
  });

  it('allows Procurement to onboard suppliers while blocking Cashier', async () => {
    const procAuth = authHeadersFor(Role.PROCUREMENT);
    const cashierAuth = authHeadersFor(Role.CASHIER);

    const blocked = await request(app)
      .post('/api/purchases/suppliers')
      .set(cashierAuth)
      .send({
        name: 'Kajiado Dorper Ranchers',
        region: 'Kajiado County',
        specialty: 'Dorper Lamb & Caprine Carcasses',
        phone: '+254 733 118 220',
      });
    expect(blocked.status).toBe(403);

    const created = await request(app)
      .post('/api/purchases/suppliers')
      .set(procAuth)
      .send({
        name: 'Kajiado Dorper Ranchers',
        region: 'Kajiado County',
        specialty: 'Dorper Lamb & Caprine Carcasses',
        phone: '+254 733 118 220',
        kraPin: 'P051731904C',
      });
    expect(created.status).toBe(201);
    expect(created.body.supplier.code).toBe('SUP-102');
  });

  it('updates cold room telemetry, enforces reconciliation safety guards, and records supplier settlements', async () => {
    const opsAuth = authHeadersFor(Role.OPS);
    const procAuth = authHeadersFor(Role.PROCUREMENT);
    const finAuth = authHeadersFor(Role.FINANCE);
    const cashierAuth = authHeadersFor(Role.CASHIER);

    // 1. Cold room telemetry update auto-flags attention on >2.5°C drift
    const cashierTelemetry = await request(app)
      .patch('/api/stock/cold-rooms/cr-1')
      .set(cashierAuth)
      .send({ currentTempC: 6.2 });
    expect(cashierTelemetry.status).toBe(403);

    const hotReading = await request(app)
      .patch('/api/stock/cold-rooms/cr-1')
      .set(opsAuth)
      .send({ currentTempC: 6.2, humidityPct: 88 });
    expect(hotReading.status).toBe(200);
    expect(hotReading.body.coldRoom.status).toBe('attention');

    // 2. Batch reconciliation respects reserved stock and >15 kg write-down role threshold
    dbState.batch.reservedKg = 40;
    const belowReserved = await request(app)
      .post('/api/stock/batches/bat-1/reconcile')
      .set(opsAuth)
      .send({ countedRemainingKg: 35, reason: 'Scale check' });
    expect(belowReserved.status).toBe(409);

    const procLargeWriteDown = await request(app)
      .post('/api/stock/batches/bat-1/reconcile')
      .set(procAuth)
      .send({ countedRemainingKg: 170, reason: 'Large write-down attempt' });
    expect(procLargeWriteDown.status).toBe(403);

    const opsReconciled = await request(app)
      .post('/api/stock/batches/bat-1/reconcile')
      .set(opsAuth)
      .send({ coldRoomId: 'cr-2', countedRemainingKg: 192, reason: 'Transferred & weighed' });
    expect(opsReconciled.status).toBe(200);
    expect(dbState.batch.coldRoomId).toBe('cr-2');
    expect(dbState.batch.branchId).toBe('br-2');
    expect(dbState.batch.remainingKg).toBe(192);

    // Upward stock gain by Ops requires Finance/Admin dual-control approval (202 Pending)
    const opsGainQueued = await request(app)
      .post('/api/stock/batches/bat-1/reconcile')
      .set(opsAuth)
      .send({ countedRemainingKg: 205, reason: 'Extra carton found during shift check' });
    expect(opsGainQueued.status).toBe(202);
    expect(opsGainQueued.body.approvalRequired).toBe(true);
    expect(dbState.batch.remainingKg).toBe(192);

    // 3. Supplier payable settlement strictly requires Finance/Admin & rejects overpayment
    const procPayBlocked = await request(app)
      .post('/api/purchases/suppliers/sup-1/pay')
      .set(procAuth)
      .send({ amountKes: 50000, method: 'BANK', referenceCode: 'EFT-901' });
    expect(procPayBlocked.status).toBe(403);

    const overPayBlocked = await request(app)
      .post('/api/purchases/suppliers/sup-1/pay')
      .set(finAuth)
      .send({ amountKes: 150000, method: 'BANK', referenceCode: 'EFT-901' });
    expect(overPayBlocked.status).toBe(409);

    const paid = await request(app)
      .post('/api/purchases/suppliers/sup-1/pay')
      .set(finAuth)
      .send({ amountKes: 40000, method: 'BANK', referenceCode: 'EFT-901' });
    expect(paid.status).toBe(201);
    expect(paid.body.supplier.payableBalanceKes).toBe(60000);
    // 1 ledger entry for STOCK_RECONCILIATION_LOSS (-8 kg) + 1 for SUPPLIER_PAYMENT
    expect(dbState.createdLedger.length).toBe(2);
  });

  it('reconciles packhouse catch-weight on orders, updates FEFO reservedKg & recalculates totals', async () => {
    const opsAuth = authHeadersFor(Role.OPS);
    const finAuth = authHeadersFor(Role.FINANCE);

    expect(
      computeCatchWeightLineTotals({
        orderedWeightKg: 50,
        actualWeightKg: 53.5,
        unitWeightKg: 1,
        unitPriceKes: 1000,
        taxCategory: TaxCategory.VAT_16,
      })
    ).toEqual({
      effectiveQuantity: 53.5,
      weightKg: 53.5,
      lineTotalKes: 53500,
      vatKes: 8560,
      weightDeltaKg: 3.5,
    });

    // Finance cannot weigh orders in packhouse
    const finBlocked = await request(app)
      .post('/api/orders/ord-1/catch-weight')
      .set(finAuth)
      .send({ lines: [{ orderItemId: 'oi-1', actualWeightKg: 54 }] });
    expect(finBlocked.status).toBe(403);

    dbState.batch.reservedKg = 50;
    const weighed = await request(app)
      .post('/api/orders/ord-1/catch-weight')
      .set(opsAuth)
      .send({ lines: [{ orderItemId: 'oi-1', actualWeightKg: 54.2 }] });

    expect(weighed.status).toBe(200);
    expect(weighed.body.order.status).toBe('PACKING');
    expect(weighed.body.order.totalKes).toBe(54200);
    expect(dbState.batch.reservedKg).toBe(54.2);
    expect(dbState.order.items[0].orderedWeightKg).toBe(50);
    expect(dbState.order.items[0].actualWeightKg).toBe(54.2);

    // >5% weight gain that pushes credit customer past limit re-queues order for Finance override
    dbState.customer.currentBalanceKes = 460000;
    dbState.customer.creditLimitKes = 500000;
    dbState.order.status = OrderStatus.PACKING;
    const overWeighed = await request(app)
      .post('/api/orders/ord-1/catch-weight')
      .set(opsAuth)
      .send({ lines: [{ orderItemId: 'oi-1', actualWeightKg: 60 }] });

    expect(overWeighed.status).toBe(200);
    expect(overWeighed.body.creditOverrideRequired).toBe(true);
    expect(overWeighed.body.order.status).toBe('PENDING_CREDIT_OVERRIDE');
    expect(dbState.createdApprovals).toHaveLength(1);
  });

  it('saves customer PAR order guides for Ops/Finance while blocking Cashier edits', async () => {
    const opsAuth = authHeadersFor(Role.OPS);
    const cashierAuth = authHeadersFor(Role.CASHIER);

    const cashierBlocked = await request(app)
      .put('/api/customers/cust-1/order-guide')
      .set(cashierAuth)
      .send({
        items: [{ productId: 'prd-ribeye', defaultQuantityUnits: 30, parLevelKg: 60 }],
      });
    expect(cashierBlocked.status).toBe(403);

    const saved = await request(app)
      .put('/api/customers/cust-1/order-guide')
      .set(opsAuth)
      .send({
        items: [
          {
            productId: 'prd-ribeye',
            defaultQuantityUnits: 45,
            parLevelKg: 90,
            notes: 'Standard banquet cut guide',
          },
        ],
      });
    expect(saved.status).toBe(200);
    expect(saved.body.guideItems).toHaveLength(1);
    expect(dbState.guideItems).toHaveLength(1);
  });

  it('logs Cold-Room sensor excursions automatically and persists HACCP triage acknowledgements', async () => {
    const opsAuth = authHeadersFor(Role.OPS);
    expect(isColdRoomExcursion(4.9, 2.0)).toBe(true);
    expect(isColdRoomExcursion(2.6, 2.0)).toBe(false);

    const spikeRes = await request(app)
      .patch('/api/stock/cold-rooms/cr-1')
      .set(opsAuth)
      .send({ currentTempC: 5.4, humidityPct: 87 });

    expect(spikeRes.status).toBe(200);
    expect(spikeRes.body.reading.isExcursion).toBe(true);

    const ackRes = await request(app)
      .patch(`/api/stock/cold-rooms/readings/${spikeRes.body.reading.id}/acknowledge`)
      .set(opsAuth)
      .send({ triageNote: 'Inspected door seal & compressor cycle reset' });

    expect(ackRes.status).toBe(200);
    expect(ackRes.body.reading.acknowledgedByName).toBe('OPS User');
    expect(ackRes.body.reading.triageNote).toContain('door seal');
  });
});

