import {
  DocumentStatus,
  LpoWorkflowStatus,
  PurchaseOrderStatus,
  RequisitionWorkflowStatus,
  Role,
} from '@prisma/client';
import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { hashPassword } from '../src/lib/password.js';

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
  totalKes: number;
  notes: string | null;
  createdAt: Date;
  updatedAt: Date;
  items: Array<{
    id: string;
    productId: string;
    orderedKg: number;
    receivedKg: number;
    unitCostPerKg: number;
    lineTotalKes: number;
  }>;
}

interface MockReq {
  id: string;
  reqNumber: string;
  title: string;
  status: DocumentStatus;
  workflowStatus: RequisitionWorkflowStatus;
  rejectionReason: string | null;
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
    suppliers: [] as MockSupplier[],
    purchaseOrders: [] as MockPo[],
    grns: [] as Array<{ id: string; supplierId: string }>,
    supplierInvoices: [] as Array<{ id: string; supplierId: string }>,
    requisitions: [] as MockReq[],
    users: [] as MockUser[],
    sessions: [] as MockSession[],
    audits: [] as Array<Record<string, unknown>>,
    notifs: [] as Array<Record<string, unknown>>,
  },
}));

function buildMockPrisma() {
  const helpers = {
    branch: {
      findMany: vi.fn(async () => [{ id: 'br-hq', code: 'NKR-HQ', name: 'Nakuru HQ', city: 'Nakuru', isCentralPlant: true }]),
      findUnique: vi.fn(async () => ({ id: 'br-hq', code: 'NKR-HQ', name: 'Nakuru HQ', city: 'Nakuru', isCentralPlant: true })),
    },
    staffUser: {
      findUnique: vi.fn(async ({ where }: { where: { id?: string; email?: string } }) =>
        state.users.find((u) => (where.id && u.id === where.id) || (where.email && u.email === where.email)) ?? null
      ),
      findMany: vi.fn(async ({ where }: { where?: { role?: Role } } = {}) =>
        state.users.filter((u) => (where?.role ? u.role === where.role : true))
      ),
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
      findUnique: vi.fn(async ({ where, include }: { where: { id?: string; tokenHash?: string }; include?: { user?: unknown } }) => {
        const s = state.sessions.find((x) => (where.id && x.id === where.id) || (where.tokenHash && x.tokenHash === where.tokenHash));
        if (!s) return null;
        if (!include?.user) return s;
        return { ...s, user: state.users.find((u) => u.id === s.userId) ?? null };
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
      findMany: vi.fn(async () => state.notifs),
    },
    supplier: {
      findMany: vi.fn(async () => state.suppliers),
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
        state.suppliers.find((s) => s.id === where.id) ?? null
      ),
      findUniqueOrThrow: vi.fn(async ({ where }: { where: { id: string } }) => {
        const s = state.suppliers.find((x) => x.id === where.id);
        if (!s) throw new Error('Supplier not found');
        return s;
      }),
      count: vi.fn(async () => state.suppliers.length),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const s = state.suppliers.find((x) => x.id === where.id)!;
        Object.assign(s, data, { updatedAt: new Date() });
        return s;
      }),
      delete: vi.fn(async ({ where }: { where: { id: string } }) => {
        const idx = state.suppliers.findIndex((x) => x.id === where.id);
        const [removed] = state.suppliers.splice(idx, 1);
        return removed;
      }),
    },
    stockRequisition: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
        state.requisitions.find((r) => r.id === where.id) ?? null
      ),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const r = state.requisitions.find((x) => x.id === where.id)!;
        Object.assign(r, data);
        return r;
      }),
    },
    purchaseOrder: {
      findMany: vi.fn(async ({ where }: { where?: { requisitionId?: string } } = {}) =>
        where?.requisitionId
          ? state.purchaseOrders.filter((p) => p.requisitionId === where.requisitionId)
          : state.purchaseOrders
      ),
      findUniqueOrThrow: vi.fn(async ({ where, include }: { where: { id: string }; include?: { supplier?: boolean } }) => {
        const po = state.purchaseOrders.find((p) => p.id === where.id);
        if (!po) throw new Error('PO not found');
        return include?.supplier
          ? { ...po, supplier: state.suppliers.find((s) => s.id === po.supplierId)! }
          : po;
      }),
      count: vi.fn(async ({ where }: { where?: { supplierId?: string } } = {}) =>
        where?.supplierId
          ? state.purchaseOrders.filter((p) => p.supplierId === where.supplierId).length
          : state.purchaseOrders.length
      ),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const po: MockPo = {
          id: `po-${state.purchaseOrders.length + 1}`,
          poNumber: String(data.poNumber),
          supplierId: String(data.supplierId),
          destinationBranchId: String(data.destinationBranchId),
          requisitionId: (data.requisitionId as string | null) ?? null,
          expectedDate: data.expectedDate as Date,
          createdById: (data.createdById as string | null) ?? null,
          createdByName: String(data.createdByName),
          workflowStatus: data.workflowStatus as LpoWorkflowStatus,
          status: data.status as PurchaseOrderStatus,
          docStatus: data.docStatus as DocumentStatus,
          rejectionReason: null,
          sentToSupplierAt: null,
          totalKes: Number(data.totalKes),
          notes: (data.notes as string | null) ?? null,
          createdAt: new Date(),
          updatedAt: new Date(),
          items: (((data.items as { create?: Array<Record<string, unknown>> })?.create ?? []) as Array<Record<string, unknown>>).map(
            (i, idx) => ({
              id: `poi-${idx + 1}`,
              productId: String(i.productId),
              orderedKg: Number(i.orderedKg),
              receivedKg: 0,
              unitCostPerKg: Number(i.unitCostPerKg),
              lineTotalKes: Number(i.lineTotalKes),
            })
          ),
        };
        state.purchaseOrders.push(po);
        return po;
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const po = state.purchaseOrders.find((p) => p.id === where.id)!;
        Object.assign(po, data, { updatedAt: new Date() });
        return po;
      }),
    },
    goodsReceivedNote: {
      count: vi.fn(async ({ where }: { where?: { supplierId?: string } } = {}) =>
        where?.supplierId ? state.grns.filter((g) => g.supplierId === where.supplierId).length : state.grns.length
      ),
    },
    supplierInvoice: {
      count: vi.fn(async ({ where }: { where?: { supplierId?: string } } = {}) =>
        where?.supplierId
          ? state.supplierInvoices.filter((i) => i.supplierId === where.supplierId).length
          : state.supplierInvoices.length
      ),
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
  const csrfToken = csrfPair ? csrfPair.split(';')[0].split('=')[1] : '';
  return { cookieHeader, csrfToken };
}

async function loginAs(email: string) {
  const pre = await request(app).get('/api/auth/csrf');
  const preAuth = extractCookiesAndCsrf(pre);
  const res = await request(app)
    .post('/api/auth/login')
    .set('Cookie', preAuth.cookieHeader)
    .set('x-csrf-token', preAuth.csrfToken)
    .send({ email, password: 'SupplierTestPass#2026' });
  expect(res.status).toBe(200);
  return extractCookiesAndCsrf(res);
}

describe('Supplier Removal & Status Controls — Director (ADMIN) and Manager (OPS) Only', () => {
  beforeAll(async () => {
    passHash = await hashPassword('SupplierTestPass#2026');
  });

  beforeEach(() => {
    state.sessions = [];
    state.audits = [];
    state.notifs = [];
    state.purchaseOrders = [];
    state.grns = [];
    state.supplierInvoices = [];
    state.users = [
      {
        id: 'u-admin',
        name: 'Director User',
        email: 'director@vb.co.ke',
        phone: '+254700000001',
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
        id: 'u-ops',
        name: 'Manager User',
        email: 'manager@vb.co.ke',
        phone: '+254700000002',
        passwordHash: passHash,
        pinHash: null,
        pinUpdatedAt: null,
        role: Role.OPS,
        active: true,
        lastLoginAt: null,
        createdAt: new Date(),
        branchId: 'br-hq',
        branch: { id: 'br-hq', code: 'NKR-HQ', name: 'Nakuru HQ', city: 'Nakuru' },
      },
      {
        id: 'u-proc',
        name: 'Procurement User',
        email: 'proc@vb.co.ke',
        phone: '+254700000003',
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
      {
        id: 'u-fin',
        name: 'Finance User',
        email: 'finance@vb.co.ke',
        phone: '+254700000004',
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
    ];
    state.suppliers = [
      {
        id: 'sup-unused',
        code: 'SUP-001',
        name: 'Dalamere Estates Ltd',
        region: '',
        specialty: '',
        phone: '',
        kraPin: null,
        payableBalanceKes: 0,
        rating: 4.5,
        active: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: 'sup-used',
        code: 'SUP-002',
        name: 'Marura Estate',
        region: '',
        specialty: '',
        phone: '',
        kraPin: null,
        payableBalanceKes: 0,
        rating: 4.5,
        active: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ];
    state.requisitions = [
      {
        id: 'req-1',
        reqNumber: 'VB-REQ-2026-0001',
        title: 'Restock',
        status: DocumentStatus.APPROVED,
        workflowStatus: RequisitionWorkflowStatus.APPROVED_FOR_LPO,
        rejectionReason: null,
      },
    ];
  });

  it('blocks Procurement and Finance (403) from removing or toggling suppliers, while allowing Director and Manager', async () => {
    const procAuth = await loginAs('proc@vb.co.ke');
    const finAuth = await loginAs('finance@vb.co.ke');
    const dirAuth = await loginAs('director@vb.co.ke');
    const mgrAuth = await loginAs('manager@vb.co.ke');

    const procDel = await request(app)
      .delete('/api/purchases/suppliers/sup-unused')
      .set('Cookie', procAuth.cookieHeader)
      .set('x-csrf-token', procAuth.csrfToken);
    expect(procDel.status).toBe(403);

    const finPatch = await request(app)
      .patch('/api/purchases/suppliers/sup-unused/status')
      .set('Cookie', finAuth.cookieHeader)
      .set('x-csrf-token', finAuth.csrfToken)
      .send({ active: false });
    expect(finPatch.status).toBe(403);

    // Manager deactivates SUP-002 and Director reactivates it
    const mgrDeact = await request(app)
      .patch('/api/purchases/suppliers/sup-used/status')
      .set('Cookie', mgrAuth.cookieHeader)
      .set('x-csrf-token', mgrAuth.csrfToken)
      .send({ active: false, reason: 'Temporary pause' });
    expect(mgrDeact.status).toBe(200);
    expect(state.suppliers.find((s) => s.id === 'sup-used')?.active).toBe(false);

    const dirReact = await request(app)
      .patch('/api/purchases/suppliers/sup-used/status')
      .set('Cookie', dirAuth.cookieHeader)
      .set('x-csrf-token', dirAuth.csrfToken)
      .send({ active: true });
    expect(dirReact.status).toBe(200);
    expect(state.suppliers.find((s) => s.id === 'sup-used')?.active).toBe(true);
  });

  it('permanently deletes an unused supplier, or deactivates when linked to LPO history, and blocks new LPOs while inactive', async () => {
    const dirAuth = await loginAs('director@vb.co.ke');
    const procAuth = await loginAs('proc@vb.co.ke');

    // 1. Delete unused supplier -> permanently removed
    const delUnused = await request(app)
      .delete('/api/purchases/suppliers/sup-unused')
      .set('Cookie', dirAuth.cookieHeader)
      .set('x-csrf-token', dirAuth.csrfToken)
      .send({ reason: 'Entered twice' });
    expect(delUnused.status).toBe(200);
    expect(delUnused.body.deleted).toBe(true);
    expect(state.suppliers.some((s) => s.id === 'sup-unused')).toBe(false);

    // 2. Link an existing LPO to sup-used -> deleting safeguards history by deactivating
    state.purchaseOrders.push({
      id: 'po-existing',
      poNumber: 'VB-PO-2026-0001',
      supplierId: 'sup-used',
      destinationBranchId: 'br-hq',
      requisitionId: null,
      expectedDate: new Date(),
      createdById: 'u-proc',
      createdByName: 'Procurement User',
      workflowStatus: LpoWorkflowStatus.GOODS_RECEIVED,
      status: PurchaseOrderStatus.RECEIVED,
      docStatus: DocumentStatus.COMPLETED,
      rejectionReason: null,
      sentToSupplierAt: new Date(),
      totalKes: 50000,
      notes: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [],
    });

    const delUsed = await request(app)
      .delete('/api/purchases/suppliers/sup-used')
      .set('Cookie', dirAuth.cookieHeader)
      .set('x-csrf-token', dirAuth.csrfToken);
    expect(delUsed.status).toBe(200);
    expect(delUsed.body.deleted).toBe(false);
    expect(delUsed.body.deactivated).toBe(true);
    expect(state.suppliers.find((s) => s.id === 'sup-used')?.active).toBe(false);

    // 3. Procurement cannot create an LPO for an inactive supplier
    const blockedPo = await request(app)
      .post('/api/purchases/orders')
      .set('Cookie', procAuth.cookieHeader)
      .set('x-csrf-token', procAuth.csrfToken)
      .send({
        supplierId: 'sup-used',
        destinationBranchId: 'br-hq',
        expectedDate: '2026-12-31',
        requisitionId: 'req-1',
        items: [{ productId: 'prd-1', orderedKg: 100, unitCostPerKg: 500 }],
      });
    expect(blockedPo.status).toBe(409);
    expect(blockedPo.body.error.code).toBe('SUPPLIER_INACTIVE');
  });
});

