import {
  DocumentStatus,
  LpoWorkflowStatus,
  MoneyRequestStatus,
  MoneyRequestType,
  PurchaseOrderStatus,
  RequisitionWorkflowStatus,
  Role,
} from '@prisma/client';
import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { hashPassword } from '../src/lib/password.js';
import { assertDispatchableStoreBatch } from '../src/lib/stockDistributionWorkflow.js';

interface MockSupplier {
  id: string;
  code: string;
  name: string;
  region: string;
  specialty: string;
  phone: string;
  kraPin: string | null;
  payableBalanceKes: number;
  rating: number;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}

interface MockPoItem {
  id: string;
  productId: string;
  orderedKg: number;
  receivedKg: number;
  unitCostPerKg: number;
  lineTotalKes: number;
}

interface MockPo {
  id: string;
  poNumber: string;
  supplierId: string;
  destinationBranchId: string;
  requisitionId: string | null;
  expectedDate: Date;
  createdById: string | null;
  createdByName: string;
  workflowStatus: LpoWorkflowStatus;
  status: PurchaseOrderStatus;
  docStatus: DocumentStatus;
  rejectionReason: string | null;
  sentToSupplierAt: Date | null;
  sentToSupplierBy: string | null;
  supplierDispatchChannel: string | null;
  financeApprovedAt: Date | null;
  totalKes: number;
  paidKes: number;
  shortClosedAt: Date | null;
  shortClosedByName: string | null;
  shortCloseReason: string | null;
  notes: string | null;
  createdAt: Date;
  updatedAt: Date;
  items: MockPoItem[];
}

interface MockGrn {
  id: string;
  grnNumber: string;
  poId: string;
  poItemId: string | null;
  supplierId: string;
  coldRoomId: string;
  receivedByName: string;
  qualityPassed: boolean;
  qualityGrade: string;
  tempAtIntakeC: number;
  totalWeightKg: number;
  totalValueKes: number;
  batchCode: string;
  expiryDate: Date;
  receivedAt: Date;
}

interface MockPayment {
  id: string;
  paymentCode: string;
  amountKes: number;
  paymentDate: Date;
  paymentMethod: string;
  paymentReference: string;
  sourceType: string;
  sourceAccountId: string | null;
  sourceAccountName: string | null;
  notes: string | null;
  recordedById: string;
  recordedByName: string;
  moneyRequestId: string | null;
  cashTransactionId: string | null;
  supplierId: string;
  poId: string;
  supplierInvoiceId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface MockMoneyRequest {
  id: string;
  requestNumber: string;
  requestType: MoneyRequestType;
  status: MoneyRequestStatus;
  amountKes: number;
  reason: string;
  payeeName: string | null;
  paymentMethod: string | null;
  paymentReference: string | null;
  paymentDate: Date | null;
  supplierInvoiceId: string | null;
  purchaseOrderId: string | null;
  clientDebtId: string | null;
  expenseCategory: string | null;
  branchId: string | null;
  sourceAccountId: string | null;
  targetAccountId: string | null;
  requestedById: string;
  requestedByName: string;
  requestedAt: Date;
  directorDecisionById: string | null;
  directorDecisionByName: string | null;
  directorDecisionAt: Date | null;
  rejectionReason: string | null;
  executedById: string | null;
  executedByName: string | null;
  executedAt: Date | null;
  resultingCashTxId: string | null;
  resultingLedgerId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const { state } = vi.hoisted(() => ({
  state: {
    suppliers: [] as MockSupplier[],
    purchaseOrders: [] as MockPo[],
    grns: [] as MockGrn[],
    payments: [] as MockPayment[],
    supplierInvoices: [] as Array<Record<string, unknown>>,
    stockBatches: [] as Array<Record<string, unknown>>,
    cashAccounts: [] as Array<Record<string, unknown>>,
    cashTransactions: [] as Array<Record<string, unknown>>,
    moneyRequests: [] as MockMoneyRequest[],
    ledgerEntries: [] as Array<Record<string, unknown>>,
    requisitions: [] as Array<Record<string, unknown>>,
    users: [] as Array<Record<string, unknown>>,
    sessions: [] as Array<Record<string, unknown>>,
    audits: [] as Array<Record<string, unknown>>,
    notifs: [] as Array<Record<string, unknown>>,
    coldRooms: [] as Array<Record<string, unknown>>,
  },
}));

function buildMockPrisma() {
  const helpers: Record<string, any> = {
    branch: {
      findMany: vi.fn(async () => [{ id: 'br-hq', code: 'NKR-HQ', name: 'Nakuru HQ', city: 'Nakuru', isCentralPlant: true }]),
      findUnique: vi.fn(async () => ({ id: 'br-hq', code: 'NKR-HQ', name: 'Nakuru HQ', city: 'Nakuru', isCentralPlant: true })),
    },
    coldRoom: {
      findMany: vi.fn(async ({ where }: { where?: { active?: boolean } } = {}) =>
        state.coldRooms.filter((r) => (where?.active ? r.active !== false : true))
      ),
      count: vi.fn(async ({ where }: { where?: { active?: boolean } } = {}) =>
        state.coldRooms.filter((r) => (where?.active ? r.active !== false : true)).length
      ),
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
        state.coldRooms.find((r) => r.id === where.id) ?? null
      ),
    },
    wastageAdjustment: {
      findMany: vi.fn(async () => []),
    },
    coldRoomReading: {
      findMany: vi.fn(async () => []),
    },
    staffUser: {
      findUnique: vi.fn(async ({ where }: { where: { id?: string; email?: string } }) =>
        state.users.find((u) => (where.id && u.id === where.id) || (where.email && u.email === where.email)) ?? null
      ),
      findMany: vi.fn(async () => state.users),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const u = state.users.find((x) => x.id === where.id)!;
        Object.assign(u, data);
        return u;
      }),
    },
    authSession: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const s = { id: `sess-${state.sessions.length + 1}`, lockedAt: null, revokedAt: null, createdAt: new Date(), ...data };
        state.sessions.push(s);
        return s;
      }),
      findUnique: vi.fn(async ({ where, include }: { where: { id?: string; tokenHash?: string }; include?: { user?: unknown } }) => {
        const s = state.sessions.find((x) => (where.id && x.id === where.id) || (where.tokenHash && x.tokenHash === where.tokenHash));
        if (!s) return null;
        return include?.user ? { ...s, user: state.users.find((u) => u.id === s.userId) } : s;
      }),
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
    financialPeriod: {
      findFirst: vi.fn(async () => null),
    },
    auditLog: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        state.audits.push(data);
        return data;
      }),
    },
    roleNotification: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        state.notifs.push(data);
        return data;
      }),
      createMany: vi.fn(async ({ data }: { data: Array<Record<string, unknown>> }) => {
        state.notifs.push(...data);
        return { count: data.length };
      }),
    },
    supplier: {
      findMany: vi.fn(async () => state.suppliers),
      findUniqueOrThrow: vi.fn(async ({ where }: { where: { id: string } }) => {
        const s = state.suppliers.find((x) => x.id === where.id);
        if (!s) throw new Error('Supplier not found');
        return s;
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const s = state.suppliers.find((x) => x.id === where.id)!;
        Object.assign(s, data);
        return s;
      }),
    },
    stockRequisition: {
      updateMany: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        for (const r of state.requisitions) {
          if (r.id === where.id) Object.assign(r, data);
        }
        return { count: 1 };
      }),
    },
    purchaseOrder: {
      findMany: vi.fn(async ({ where }: { where?: { supplierId?: string } } = {}) => {
        const rows = where?.supplierId
          ? state.purchaseOrders.filter((p) => p.supplierId === where.supplierId)
          : state.purchaseOrders;
        return rows.map((p) => ({
          ...p,
          supplier: state.suppliers.find((s) => s.id === p.supplierId)!,
          destinationBranch: { id: 'br-hq', code: 'NKR-HQ', name: 'Nakuru HQ', city: 'Nakuru' },
        }));
      }),
      findUniqueOrThrow: vi.fn(async ({ where }: { where: { id: string } }) => {
        const po = state.purchaseOrders.find((p) => p.id === where.id);
        if (!po) throw new Error('PO not found');
        return {
          ...po,
          supplier: state.suppliers.find((s) => s.id === po.supplierId)!,
          grns: state.grns.filter((g) => g.poId === po.id),
          invoices: state.supplierInvoices.filter((i) => i.poId === po.id),
          destinationBranch: { id: 'br-hq', code: 'NKR-HQ', name: 'Nakuru HQ', city: 'Nakuru' },
        };
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const po = state.purchaseOrders.find((p) => p.id === where.id)!;
        Object.assign(po, data);
        return {
          ...po,
          supplier: state.suppliers.find((s) => s.id === po.supplierId)!,
          destinationBranch: { id: 'br-hq', code: 'NKR-HQ', name: 'Nakuru HQ', city: 'Nakuru' },
        };
      }),
    },
    purchaseOrderItem: {
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        for (const po of state.purchaseOrders) {
          const item = po.items.find((i) => i.id === where.id);
          if (item) {
            Object.assign(item, data);
            return item;
          }
        }
        return null;
      }),
    },
    goodsReceivedNote: {
      findMany: vi.fn(async ({ where }: { where?: { supplierId?: string; poId?: string | { in: string[] } } } = {}) =>
        state.grns.filter((g) => {
          if (where?.supplierId && g.supplierId !== where.supplierId) return false;
          if (where?.poId) {
            if (typeof where.poId === 'string') return g.poId === where.poId;
            return where.poId.in.includes(g.poId);
          }
          return true;
        })
      ),
      count: vi.fn(async () => state.grns.length),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const grn: MockGrn = {
          id: `grn-${state.grns.length + 1}`,
          receivedAt: new Date(),
          ...(data as Partial<MockGrn>),
        } as MockGrn;
        state.grns.push(grn);
        return grn;
      }),
    },
    supplierInvoice: {
      findMany: vi.fn(async ({ where }: { where?: { supplierId?: string; poId?: string } } = {}) =>
        state.supplierInvoices.filter((i) => {
          if (where?.supplierId && i.supplierId !== where.supplierId) return false;
          if (where?.poId && i.poId !== where.poId) return false;
          return true;
        })
      ),
    },
    supplierPayment: {
      findMany: vi.fn(async ({ where }: { where?: { supplierId?: string; poId?: string | { in: string[] } } } = {}) =>
        state.payments.filter((p) => {
          if (where?.supplierId && p.supplierId !== where.supplierId) return false;
          if (where?.poId) {
            if (typeof where.poId === 'string') return p.poId === where.poId;
            return where.poId.in.includes(p.poId);
          }
          return true;
        })
      ),
      count: vi.fn(async () => state.payments.length),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const pay: MockPayment = {
          id: `spay-${state.payments.length + 1}`,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...(data as Partial<MockPayment>),
        } as MockPayment;
        state.payments.push(pay);
        return pay;
      }),
    },
    stockBatch: {
      findMany: vi.fn(async () => state.stockBatches),
      count: vi.fn(async () => state.stockBatches.length),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const batch = { id: `sb-${state.stockBatches.length + 1}`, ...data };
        state.stockBatches.push(batch);
        return batch;
      }),
    },
    cashAccount: {
      findMany: vi.fn(async () => state.cashAccounts),
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
        state.cashAccounts.find((a) => a.id === where.id) ?? null
      ),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const acc = state.cashAccounts.find((a) => a.id === where.id)!;
        Object.assign(acc, data);
        return acc;
      }),
    },
    cashTransaction: {
      count: vi.fn(async () => state.cashTransactions.length),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const tx = { id: `ctx-${state.cashTransactions.length + 1}`, ...data };
        state.cashTransactions.push(tx);
        return tx;
      }),
    },
    financialLedgerEntry: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const entry = { id: `fle-${state.ledgerEntries.length + 1}`, ...data };
        state.ledgerEntries.push(entry);
        return entry;
      }),
    },
    moneyRequest: {
      findMany: vi.fn(async ({ where }: { where?: { purchaseOrderId?: string } } = {}) =>
        where?.purchaseOrderId
          ? state.moneyRequests.filter((m) => m.purchaseOrderId === where.purchaseOrderId)
          : state.moneyRequests
      ),
      findUniqueOrThrow: vi.fn(async ({ where }: { where: { id: string } }) => {
        const mr = state.moneyRequests.find((m) => m.id === where.id);
        if (!mr) throw new Error('MoneyRequest not found');
        return {
          ...mr,
          sourceAccount: state.cashAccounts.find((a) => a.id === mr.sourceAccountId) ?? null,
          targetAccount: mr.targetAccountId ? state.cashAccounts.find((a) => a.id === mr.targetAccountId) : null,
        };
      }),
      count: vi.fn(async () => state.moneyRequests.length),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const mr: MockMoneyRequest = {
          id: `mr-${state.moneyRequests.length + 1}`,
          createdAt: new Date(),
          updatedAt: new Date(),
          executedAt: null,
          directorDecisionAt: null,
          ...(data as Partial<MockMoneyRequest>),
        } as MockMoneyRequest;
        state.moneyRequests.push(mr);
        return mr;
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const mr = state.moneyRequests.find((m) => m.id === where.id)!;
        Object.assign(mr, data);
        return mr;
      }),
      updateMany: vi.fn(async ({ where, data }: { where: { id?: string; status?: MoneyRequestStatus; executedAt?: null }; data: Record<string, unknown> }) => {
        let count = 0;
        for (const mr of state.moneyRequests) {
          if (where.id && mr.id !== where.id) continue;
          if (where.status && mr.status !== where.status) continue;
          if (where.executedAt === null && mr.executedAt !== null) continue;
          Object.assign(mr, data);
          count += 1;
        }
        return { count };
      }),
    },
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
let passHash = '';

function extractCookiesAndCsrf(res: request.Response) {
  const raw = res.headers['set-cookie'];
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const cookieHeader = list.map((c) => c.split(';')[0]).join('; ');
  const csrfPair = list.find((c) => c.startsWith('vb_csrf='));
  return { cookieHeader, csrfToken: csrfPair ? csrfPair.split('=')[1].split(';')[0] : '' };
}

async function loginAs(email: string) {
  const boot = await request(app).get('/api/auth/session');
  const preAuth = extractCookiesAndCsrf(boot);
  const res = await request(app)
    .post('/api/auth/login')
    .set('Cookie', preAuth.cookieHeader)
    .set('x-csrf-token', preAuth.csrfToken)
    .send({ email, password: 'FlowTestPass#2026' });
  expect(res.status).toBe(200);
  return extractCookiesAndCsrf(res);
}

describe('Supplier Payments (External & In-App), Advance Prepay, Short-Close & Statement', () => {
  beforeAll(async () => {
    passHash = await hashPassword('FlowTestPass#2026');
  });

  beforeEach(() => {
    state.sessions = [];
    state.audits = [];
    state.notifs = [];
    state.grns = [];
    state.payments = [];
    state.stockBatches = [];
    state.supplierInvoices = [];
    state.cashTransactions = [];
    state.moneyRequests = [];
    state.ledgerEntries = [];
    state.requisitions = [{ id: 'req-1', workflowStatus: RequisitionWorkflowStatus.LPO_CREATED }];
    state.coldRooms = [{ id: 'cr-1', name: 'Nakuru Cold Room 1', branchId: 'br-hq' }];
    state.users = [
      {
        id: 'u-fin',
        name: 'Finance Officer',
        email: 'fin@vb.co.ke',
        phone: '+254700000010',
        passwordHash: passHash,
        pinHash: null,
        pinUpdatedAt: null,
        role: Role.FINANCE,
        active: true,
        lastLoginAt: null,
        createdAt: new Date(),
        branchId: 'br-hq',
        branch: { id: 'br-hq', code: 'NKR-HQ', name: 'Nakuru HQ', city: 'Nakuru' },
      },
      {
        id: 'u-dir',
        name: 'Director User',
        email: 'dir@vb.co.ke',
        phone: '+254700000011',
        passwordHash: passHash,
        pinHash: null,
        pinUpdatedAt: null,
        role: Role.ADMIN,
        active: true,
        lastLoginAt: null,
        createdAt: new Date(),
        branchId: 'br-hq',
        branch: { id: 'br-hq', code: 'NKR-HQ', name: 'Nakuru HQ', city: 'Nakuru' },
      },
      {
        id: 'u-store',
        name: 'Store Keeper',
        email: 'store@vb.co.ke',
        phone: '+254700000012',
        passwordHash: passHash,
        pinHash: null,
        pinUpdatedAt: null,
        role: Role.STORE,
        active: true,
        lastLoginAt: null,
        createdAt: new Date(),
        branchId: 'br-hq',
        branch: { id: 'br-hq', code: 'NKR-HQ', name: 'Nakuru HQ', city: 'Nakuru' },
      },
      {
        id: 'u-proc',
        name: 'Proc Officer',
        email: 'proc@vb.co.ke',
        phone: '+254700000013',
        passwordHash: passHash,
        pinHash: null,
        pinUpdatedAt: null,
        role: Role.PROCUREMENT,
        active: true,
        lastLoginAt: null,
        createdAt: new Date(),
        branchId: 'br-hq',
        branch: { id: 'br-hq', code: 'NKR-HQ', name: 'Nakuru HQ', city: 'Nakuru' },
      },
    ];
    state.suppliers = [
      {
        id: 'sup-1',
        code: 'SUP-001',
        name: 'Dalamere Estates Ltd',
        region: 'Nakuru',
        specialty: 'Beef',
        phone: '',
        kraPin: null,
        payableBalanceKes: 0,
        rating: 4.5,
        active: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ];
    state.cashAccounts = [
      {
        id: 'acc-bank',
        code: 'BANK-KCB',
        name: 'KCB Main Bank',
        accountType: 'BANK',
        balanceKes: 500000,
        active: true,
      },
      {
        id: 'acc-lpo',
        code: 'LPO-BUDGET',
        name: 'LPO Budget Pool',
        accountType: 'LPO_BUDGET',
        balanceKes: 150000,
        active: true,
        createdAt: new Date('2026-01-01T00:00:00Z'),
      },
    ];
    state.purchaseOrders = [
      {
        id: 'po-1',
        poNumber: 'VB-PO-2026-0001',
        supplierId: 'sup-1',
        destinationBranchId: 'br-hq',
        requisitionId: 'req-1',
        expectedDate: new Date('2026-12-31'),
        createdById: 'u-proc',
        createdByName: 'Proc Officer',
        workflowStatus: LpoWorkflowStatus.SENT_TO_SUPPLIER,
        status: PurchaseOrderStatus.APPROVED,
        docStatus: DocumentStatus.COMPLETED,
        rejectionReason: null,
        sentToSupplierAt: new Date(),
        sentToSupplierBy: 'Proc Officer',
        supplierDispatchChannel: 'WhatsApp',
        financeApprovedAt: new Date(),
        totalKes: 100000,
        paidKes: 0,
        shortClosedAt: null,
        shortClosedByName: null,
        shortCloseReason: null,
        notes: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        items: [
          {
            id: 'poi-1',
            productId: 'prod-beef',
            orderedKg: 200,
            receivedKg: 0,
            unitCostPerKg: 500,
            lineTotalKes: 100000,
          },
        ],
      },
    ];
  });

  it('supports outside-system advance payment -> GRN completion auto-closing LPO & maintaining exact CashAccount', async () => {
    const finAuth = await loginAs('fin@vb.co.ke');
    const storeAuth = await loginAs('store@vb.co.ke');
    const procAuth = await loginAs('proc@vb.co.ke');

    // Non-Finance (Store/Procurement) is forbidden (403)
    const blockedRole = await request(app)
      .post('/api/purchases/orders/po-1/payments')
      .set('Cookie', procAuth.cookieHeader)
      .set('x-csrf-token', procAuth.csrfToken)
      .send({
        sourceType: 'EXTERNAL',
        amountKes: 50000,
        paymentDate: '2026-12-28',
        paymentMethod: 'MPESA',
        paymentReference: 'UB91KXYZ',
      });
    expect(blockedRole.status).toBe(403);

    // Direct CashAccount payment without MoneyRequest approval is blocked (409)
    const blockedBypass = await request(app)
      .post('/api/purchases/orders/po-1/payments')
      .set('Cookie', finAuth.cookieHeader)
      .set('x-csrf-token', finAuth.csrfToken)
      .send({
        sourceType: 'ACCOUNT',
        cashAccountId: 'acc-bank',
        amountKes: 50000,
        paymentDate: '2026-12-28',
        paymentMethod: 'BANK',
        paymentReference: 'KCB-123',
      });
    expect(blockedBypass.status).toBe(409);

    // Finance records advance external payment of 95,000 while PO is SENT_TO_SUPPLIER
    const advRes = await request(app)
      .post('/api/purchases/orders/po-1/payments')
      .set('Cookie', finAuth.cookieHeader)
      .set('x-csrf-token', finAuth.csrfToken)
      .send({
        sourceType: 'EXTERNAL',
        amountKes: 95000,
        paymentDate: '2026-12-28',
        paymentMethod: 'MPESA',
        paymentReference: 'UB91KADV1',
        notes: 'Advance settlement paid outside app',
      });
    expect(advRes.status).toBe(201);
    expect(advRes.body.workflowStatus).toBe(LpoWorkflowStatus.SENT_TO_SUPPLIER);
    expect(state.purchaseOrders[0].paidKes).toBe(95000);
    // Cash accounts are completely unchanged!
    expect(state.cashAccounts[0].balanceKes).toBe(500000);
    expect(state.cashTransactions).toHaveLength(0);
    // Signed advance credit (-95,000) recorded cleanly!
    expect(state.suppliers[0].payableBalanceKes).toBe(-95000);

    // Store receives 190 kg (95% of 200 kg -> 95,000) -> auto-transitions LPO to CLOSED_PAID!
    const grnRes = await request(app)
      .post('/api/purchases/grn')
      .set('Cookie', storeAuth.cookieHeader)
      .set('x-csrf-token', storeAuth.csrfToken)
      .send({
        poId: 'po-1',
        poItemId: 'poi-1',
        coldRoomId: 'cr-1',
        receivedWeightKg: 190,
        tempAtIntakeC: 2.1,
        qualityGrade: 'Prime A',
        qualityPassed: true,
        expiryDate: '2027-01-10',
      });
    expect(grnRes.status).toBe(201);
    expect(state.stockBatches).toHaveLength(1);
    expect(grnRes.body.workflowStatus).toBe(LpoWorkflowStatus.CLOSED_PAID);
    // -95,000 + 95,000 = 0 net payable!
    expect(state.suppliers[0].payableBalanceKes).toBe(0);
  });

  it('handles partial GRN -> short-close -> LPO headroom release -> split External + In-App MoneyRequest payments -> Statement', async () => {
    const finAuth = await loginAs('fin@vb.co.ke');
    const dirAuth = await loginAs('dir@vb.co.ke');
    const storeAuth = await loginAs('store@vb.co.ke');

    // 1. Store receives only 100 kg out of 200 kg (KSh 50,000 delivered) -> PARTIALLY_RECEIVED
    const partGrn = await request(app)
      .post('/api/purchases/grn')
      .set('Cookie', storeAuth.cookieHeader)
      .set('x-csrf-token', storeAuth.csrfToken)
      .send({
        poId: 'po-1',
        poItemId: 'poi-1',
        coldRoomId: 'cr-1',
        receivedWeightKg: 100,
        tempAtIntakeC: 2.3,
        qualityGrade: 'Prime A',
        qualityPassed: true,
        expiryDate: '2027-01-10',
      });
    expect(partGrn.status).toBe(201);
    expect(partGrn.body.workflowStatus).toBe(LpoWorkflowStatus.PARTIALLY_RECEIVED);
    expect(state.suppliers[0].payableBalanceKes).toBe(50000);

    // 2. Store closes short delivery (100 kg balance not coming) -> GOODS_RECEIVED, KSh 50,000 commitment released!
    const shortRes = await request(app)
      .post('/api/purchases/orders/po-1/close-short')
      .set('Cookie', storeAuth.cookieHeader)
      .set('x-csrf-token', storeAuth.csrfToken)
      .send({ reason: 'Supplier truck ran out of cattle on farm' });
    expect(shortRes.status).toBe(200);
    expect(shortRes.body.workflowStatus).toBe(LpoWorkflowStatus.GOODS_RECEIVED);
    expect(shortRes.body.deliveredValueKes).toBe(50000);
    expect(shortRes.body.releasedCommitmentKes).toBe(50000);
    expect(state.purchaseOrders[0].shortClosedAt).toBeTruthy();

    // Verify LPO funds headroom check now sees only KSh 50,000 committed (not 100,000)!
    const fundsRes = await request(app)
      .get('/api/purchases/lpo-funds-check?poId=other-po&totalKes=80000')
      .set('Cookie', finAuth.cookieHeader);
    expect(fundsRes.status).toBe(200);
    expect(fundsRes.body.funds.committedOtherPosKes).toBe(50000);
    expect(fundsRes.body.funds.availableForThisLpoKes).toBe(100000);

    // 3. Part payment #1 (External): 30,000 -> remains GOODS_RECEIVED (not closed yet)
    const pay1 = await request(app)
      .post('/api/purchases/orders/po-1/payments')
      .set('Cookie', finAuth.cookieHeader)
      .set('x-csrf-token', finAuth.csrfToken)
      .send({
        sourceType: 'EXTERNAL',
        amountKes: 30000,
        paymentDate: '2026-12-29',
        paymentMethod: 'BANK',
        paymentReference: 'EQ-PART-1',
      });
    expect(pay1.status).toBe(201);
    expect(pay1.body.workflowStatus).toBe(LpoWorkflowStatus.GOODS_RECEIVED);
    expect(state.purchaseOrders[0].paidKes).toBe(30000);

    // Trying to overpay 30,000 more (> remaining 20,000) is blocked!
    const overPay = await request(app)
      .post('/api/purchases/orders/po-1/payments')
      .set('Cookie', finAuth.cookieHeader)
      .set('x-csrf-token', finAuth.csrfToken)
      .send({
        sourceType: 'EXTERNAL',
        amountKes: 30000,
        paymentDate: '2026-12-29',
        paymentMethod: 'MPESA',
        paymentReference: 'TOO-MUCH',
      });
    expect(overPay.status).toBe(422);

    // 4. Part payment #2 (In-App KCB Bank via MoneyRequest): Finance requests 20,000 -> Director approves -> Finance executes -> CLOSED_PAID!
    const mrCreate = await request(app)
      .post('/api/finance/money-requests')
      .set('Cookie', finAuth.cookieHeader)
      .set('x-csrf-token', finAuth.csrfToken)
      .send({
        requestType: MoneyRequestType.SUPPLIER_PAYMENT,
        sourceAccountId: 'acc-bank',
        purchaseOrderId: 'po-1',
        amountKes: 20000,
        paymentDate: '2026-12-30',
        paymentMethod: 'BANK',
        paymentReference: 'KCB-FINAL-20K',
        reason: 'Final balance for short-closed PO-1',
      });
    expect(mrCreate.status).toBe(201);
    const mrId = mrCreate.body.moneyRequest.id as string;
    expect(state.cashAccounts[0].balanceKes).toBe(500000);

    const dirApp = await request(app)
      .post(`/api/finance/money-requests/${mrId}/decision`)
      .set('Cookie', dirAuth.cookieHeader)
      .set('x-csrf-token', dirAuth.csrfToken)
      .send({ decision: 'APPROVED' });
    expect(dirApp.status).toBe(200);

    const finExec = await request(app)
      .post(`/api/finance/money-requests/${mrId}/execute`)
      .set('Cookie', finAuth.cookieHeader)
      .set('x-csrf-token', finAuth.csrfToken)
      .send({ paymentReference: 'KCB-FINAL-20K' });
    expect(finExec.status).toBe(200);

    expect(state.cashAccounts[0].balanceKes).toBe(480000);
    expect(state.purchaseOrders[0].paidKes).toBe(50000);
    expect(state.purchaseOrders[0].workflowStatus).toBe(LpoWorkflowStatus.CLOSED_PAID);
    expect(state.suppliers[0].payableBalanceKes).toBe(0);
    expect(state.payments).toHaveLength(2);

    // 5. Supplier Statement shows exact delivered value, both payments, and 0 closing balance
    const stmtRes = await request(app)
      .get('/api/purchases/suppliers/sup-1/statement')
      .set('Cookie', finAuth.cookieHeader);
    expect(stmtRes.status).toBe(200);
    expect(stmtRes.body.summary.totalDeliveredValueKes).toBe(50000);
    expect(stmtRes.body.summary.totalPaidKes).toBe(50000);
    expect(stmtRes.body.summary.netPayableKes).toBe(0);
    expect(stmtRes.body.transactions).toHaveLength(3);
  });

  it('routes GRNs and Store stock through the single active Gilgil Main Cold Room while hiding deactivated rooms', async () => {
    const storeAuth = await loginAs('store@vb.co.ke');

    state.coldRooms = [
      { id: 'cr-nakuru-old', name: 'Nakuru Carcass Chiller A1', branchId: 'br-hq', active: false, isStoreHub: false },
      { id: 'cr-gilgil', name: 'Gilgil Main Cold Room', branchId: 'br-gilgil', active: true, isStoreHub: true },
    ];

    // Stock cold-rooms API returns ONLY active cold room(s)
    const stockListRes = await request(app).get('/api/stock/batches').set('Cookie', storeAuth.cookieHeader);
    expect(stockListRes.status).toBe(200);
    expect(stockListRes.body.coldRooms).toHaveLength(1);
    expect(stockListRes.body.coldRooms[0].name).toBe('Gilgil Main Cold Room');

    // Trying to receive into deactivated Nakuru room fails with 409 COLD_ROOM_INACTIVE
    const blockedOldRoom = await request(app)
      .post('/api/purchases/grn')
      .set('Cookie', storeAuth.cookieHeader)
      .set('x-csrf-token', storeAuth.csrfToken)
      .send({
        poId: 'po-1',
        poItemId: 'poi-1',
        coldRoomId: 'cr-nakuru-old',
        receivedWeightKg: 100,
        tempAtIntakeC: 2.0,
        qualityGrade: 'Prime A',
        qualityPassed: true,
        expiryDate: '2027-01-10',
      });
    expect(blockedOldRoom.status).toBe(409);
    expect(blockedOldRoom.body.error.code).toBe('COLD_ROOM_INACTIVE');

    // Receiving an LPO into Gilgil Main Cold Room (isStoreHub: true) succeeds cleanly even if LPO branch was br-hq
    const okGrn = await request(app)
      .post('/api/purchases/grn')
      .set('Cookie', storeAuth.cookieHeader)
      .set('x-csrf-token', storeAuth.csrfToken)
      .send({
        poId: 'po-1',
        poItemId: 'poi-1',
        coldRoomId: 'cr-gilgil',
        receivedWeightKg: 200,
        tempAtIntakeC: 1.8,
        qualityGrade: 'Prime A',
        qualityPassed: true,
        expiryDate: '2027-01-10',
      });
    expect(okGrn.status).toBe(201);
    expect(state.stockBatches[0].coldRoomId).toBe('cr-gilgil');
    expect(state.stockBatches[0].branchId).toBe('br-gilgil');
    expect(state.stockBatches[0].locationStage).toBe('STORE');

    // Store dispatch guard allows STORE stock inside Gilgil Main Cold Room (isStoreHub: true)
    expect(() =>
      assertDispatchableStoreBatch({
        batchCode: 'GRN-BATCH-1',
        locationStage: 'STORE',
        coldRoom: {
          name: 'Gilgil Main Cold Room',
          isStoreHub: true,
          branch: { isCentralPlant: false, name: 'Gilgil Main Butchery' },
        },
      })
    ).not.toThrow();
  });
});

