import {
  CashDirection,
  DocumentStatus,
  Role,
  SupplyGrnStatus,
  SupplyLpoStatus,
  SupplyMovementType,
  SupplyRecordType,
  SupplyReqStatus,
  SupplyVoucherStatus,
} from '@prisma/client';
import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { hashPassword } from '../src/lib/password.js';

const { state } = vi.hoisted(() => ({
  state: {
    seqMap: new Map<string, number>(),
    categories: [] as Array<Record<string, any>>,
    items: [] as Array<Record<string, any>>,
    vendors: [] as Array<Record<string, any>>,
    movements: [] as Array<Record<string, any>>,
    equipment: [] as Array<Record<string, any>>,
    requisitions: [] as Array<Record<string, any>>,
    lpos: [] as Array<Record<string, any>>,
    grns: [] as Array<Record<string, any>>,
    fuelLogs: [] as Array<Record<string, any>>,
    repairJobs: [] as Array<Record<string, any>>,
    vouchers: [] as Array<Record<string, any>>,
    cashAccounts: [] as Array<Record<string, any>>,
    cashTransactions: [] as Array<Record<string, any>>,
    expenseRecords: [] as Array<Record<string, any>>,
    ledgerEntries: [] as Array<Record<string, any>>,
    notifs: [] as Array<Record<string, any>>,
    audits: [] as Array<Record<string, any>>,
    users: [] as Array<Record<string, any>>,
    sessions: [] as Array<Record<string, any>>,
  },
}));

function idGen(prefix: string, list: unknown[]) {
  return `${prefix}-${list.length + 1}`;
}

function applyIncDec(obj: Record<string, any>, data: Record<string, any>) {
  for (const [k, v] of Object.entries(data)) {
    if (v && typeof v === 'object' && 'increment' in v) {
      obj[k] = Number(obj[k] ?? 0) + Number(v.increment);
    } else if (v && typeof v === 'object' && 'decrement' in v) {
      obj[k] = Number(obj[k] ?? 0) - Number(v.decrement);
    } else if (v !== undefined) {
      obj[k] = v;
    }
  }
}

function buildMockPrisma() {
  const helpers: Record<string, any> = {
    branch: {
      findFirst: vi.fn(async () => ({ id: 'br-hq', code: 'NKR-HQ', name: 'Nakuru HQ', city: 'Nakuru', isCentralPlant: true })),
    },
    financialPeriod: {
      findFirst: vi.fn(async () => null),
    },
    staffUser: {
      findUnique: vi.fn(async ({ where }: any) =>
        state.users.find((u) => (where.id && u.id === where.id) || (where.email && u.email === where.email)) ?? null
      ),
      findFirst: vi.fn(async ({ where }: any) => {
        for (const c of where?.OR ?? []) {
          if (c.username?.equals) {
            const m = state.users.find((u) => String(u.username ?? '').toLowerCase() === c.username.equals.toLowerCase());
            if (m) return m;
          }
          if (c.email) {
            const m = state.users.find((u) => u.email === c.email);
            if (m) return m;
          }
        }
        return null;
      }),
      findMany: vi.fn(async () => state.users),
      update: vi.fn(async ({ where, data }: any) => {
        const u = state.users.find((x) => x.id === where.id)!;
        Object.assign(u, data);
        return u;
      }),
    },
    authSession: {
      create: vi.fn(async ({ data }: any) => {
        const row = { id: idGen('sess', state.sessions), lockedAt: null, revokedAt: null, createdAt: new Date(), ...data };
        state.sessions.push(row);
        return row;
      }),
      findUnique: vi.fn(async ({ where, include }: any) => {
        const s = state.sessions.find((x) => (where.id && x.id === where.id) || (where.tokenHash && x.tokenHash === where.tokenHash));
        if (!s) return null;
        return include?.user ? { ...s, user: state.users.find((u) => u.id === s.userId) } : s;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const s = state.sessions.find((x) => x.id === where.id)!;
        Object.assign(s, data);
        return s;
      }),
      updateMany: vi.fn(async () => ({ count: 1 })),
    },
    deviceUserTrust: { findUnique: vi.fn(async () => null), findMany: vi.fn(async () => []), upsert: vi.fn(async () => ({})) },
    roleNotification: {
      create: vi.fn(async ({ data }: any) => {
        const n = { id: idGen('ntf', state.notifs), createdAt: new Date(), ...data };
        state.notifs.push(n);
        return n;
      }),
    },
    auditLog: {
      create: vi.fn(async ({ data }: any) => {
        const a = { id: idGen('aud', state.audits), createdAt: new Date(), ...data };
        state.audits.push(a);
        return a;
      }),
    },
    cashAccount: {
      findMany: vi.fn(async ({ where }: any = {}) =>
        state.cashAccounts.filter((a) => (where?.active ? a.active : true))
      ),
      findUnique: vi.fn(async ({ where }: any) => state.cashAccounts.find((a) => a.id === where.id) ?? null),
      update: vi.fn(async ({ where, data }: any) => {
        const a = state.cashAccounts.find((x) => x.id === where.id)!;
        applyIncDec(a, data);
        return a;
      }),
    },
    cashTransaction: {
      count: vi.fn(async () => state.cashTransactions.length),
      create: vi.fn(async ({ data }: any) => {
        const row = { id: idGen('ctx', state.cashTransactions), createdAt: new Date(), ...data };
        state.cashTransactions.push(row);
        return row;
      }),
    },
    expenseRecord: {
      count: vi.fn(async () => state.expenseRecords.length),
      create: vi.fn(async ({ data }: any) => {
        if (data.sourceSupplyVoucherId && state.expenseRecords.some((e) => e.sourceSupplyVoucherId === data.sourceSupplyVoucherId)) {
          throw new Error('Unique constraint failed on sourceSupplyVoucherId');
        }
        const row = { id: idGen('exp', state.expenseRecords), createdAt: new Date(), ...data };
        state.expenseRecords.push(row);
        return row;
      }),
    },
    financialLedgerEntry: {
      create: vi.fn(async ({ data }: any) => {
        const row = { id: idGen('fle', state.ledgerEntries), createdAt: new Date(), ...data };
        state.ledgerEntries.push(row);
        return row;
      }),
    },
    supplyCategory: {
      findMany: vi.fn(async () => state.categories),
      findUnique: vi.fn(async ({ where }: any) => state.categories.find((c) => c.id === where.id) ?? null),
      create: vi.fn(async ({ data }: any) => {
        const row = { id: idGen('sc', state.categories), nextSeq: 1, isDefault: false, active: true, createdAt: new Date(), updatedAt: new Date(), ...data };
        state.categories.push(row);
        return row;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const c = state.categories.find((x) => x.id === where.id)!;
        Object.assign(c, data);
        return c;
      }),
    },
    supplyItem: {
      findMany: vi.fn(async ({ include }: any = {}) =>
        state.items.map((it) => ({
          ...it,
          ...(include?.category ? { category: state.categories.find((c) => c.id === it.categoryId) } : {}),
        }))
      ),
      findUnique: vi.fn(async ({ where, include }: any) => {
        const it = state.items.find((x) => x.id === where.id);
        if (!it) return null;
        return { ...it, ...(include?.category ? { category: state.categories.find((c) => c.id === it.categoryId) } : {}) };
      }),
      findUniqueOrThrow: vi.fn(async ({ where }: any) => {
        const it = state.items.find((x) => x.id === where.id);
        if (!it) throw new Error('Item not found');
        return it;
      }),
      create: vi.fn(async ({ data, include }: any) => {
        const row = { id: idGen('sitem', state.items), currentQty: 0, active: true, createdAt: new Date(), updatedAt: new Date(), ...data };
        state.items.push(row);
        return { ...row, ...(include?.category ? { category: state.categories.find((c) => c.id === row.categoryId) } : {}) };
      }),
      update: vi.fn(async ({ where, data, include }: any) => {
        const it = state.items.find((x) => x.id === where.id)!;
        applyIncDec(it, data);
        return { ...it, ...(include?.category ? { category: state.categories.find((c) => c.id === it.categoryId) } : {}) };
      }),
    },
    supplyVendor: {
      findMany: vi.fn(async () => state.vendors),
      findUnique: vi.fn(async ({ where }: any) => state.vendors.find((v) => v.id === where.id) ?? null),
      findUniqueOrThrow: vi.fn(async ({ where }: any) => state.vendors.find((v) => v.id === where.id)!),
      count: vi.fn(async () => state.vendors.length),
      create: vi.fn(async ({ data }: any) => {
        const row = { id: idGen('svnd', state.vendors), active: true, payableBalanceKes: 0, createdAt: new Date(), updatedAt: new Date(), ...data };
        state.vendors.push(row);
        return row;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const v = state.vendors.find((x) => x.id === where.id)!;
        applyIncDec(v, data);
        return v;
      }),
    },
    supplyStockMovement: {
      count: vi.fn(async () => state.movements.length),
      findMany: vi.fn(async ({ where, include }: any = {}) =>
        state.movements
          .filter((m) => {
            if (where?.movementDate?.gte && new Date(m.movementDate) < where.movementDate.gte) return false;
            if (where?.movementDate?.lt && new Date(m.movementDate) >= where.movementDate.lt) return false;
            return true;
          })
          .map((m) => ({
            ...m,
            ...(include?.item
              ? {
                  item: (() => {
                    const it = state.items.find((i) => i.id === m.itemId)!;
                    return { ...it, category: state.categories.find((c) => c.id === it.categoryId) };
                  })(),
                }
              : {}),
          }))
      ),
      create: vi.fn(async ({ data }: any) => {
        const row = { id: idGen('smov', state.movements), movementDate: new Date(), createdAt: new Date(), ...data };
        state.movements.push(row);
        return row;
      }),
    },
    supplyEquipment: {
      count: vi.fn(async () => state.equipment.length),
      findMany: vi.fn(async () => state.equipment),
      findUnique: vi.fn(async ({ where }: any) => state.equipment.find((e) => e.id === where.id) ?? null),
      create: vi.fn(async ({ data }: any) => {
        const row = { id: idGen('seqp', state.equipment), status: 'ACTIVE', active: true, createdAt: new Date(), updatedAt: new Date(), ...data };
        state.equipment.push(row);
        return row;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const eq = state.equipment.find((x) => x.id === where.id)!;
        Object.assign(eq, data);
        return eq;
      }),
    },
    supplyRequisition: {
      count: vi.fn(async () => state.requisitions.length),
      findMany: vi.fn(async () => state.requisitions),
      findUnique: vi.fn(async ({ where }: any) => state.requisitions.find((r) => r.id === where.id) ?? null),
      create: vi.fn(async ({ data }: any) => {
        const id = idGen('sreq', state.requisitions);
        const items = (data.items?.create ?? []).map((it: any, i: number) => ({ id: `${id}-i${i + 1}`, requisitionId: id, ...it }));
        const row = {
          id,
          createdAt: new Date(),
          updatedAt: new Date(),
          requestedAt: new Date(),
          ...data,
          items,
        };
        state.requisitions.push(row);
        return row;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const r = state.requisitions.find((x) => x.id === where.id)!;
        Object.assign(r, data);
        return r;
      }),
      updateMany: vi.fn(async ({ where, data }: any) => {
        let count = 0;
        for (const r of state.requisitions) {
          if (r.id === where.id) {
            Object.assign(r, data);
            count += 1;
          }
        }
        return { count };
      }),
    },
    supplyLpo: {
      count: vi.fn(async () => state.lpos.length),
      findMany: vi.fn(async () => state.lpos),
      findUnique: vi.fn(async ({ where, include }: any) => {
        const po = state.lpos.find((p) => p.id === where.id);
        if (!po) return null;
        return {
          ...po,
          vendor: state.vendors.find((v) => v.id === po.vendorId),
          equipment: po.equipmentId ? state.equipment.find((e) => e.id === po.equipmentId) ?? null : null,
          requisition: po.requisitionId ? state.requisitions.find((r) => r.id === po.requisitionId) ?? null : null,
          ...(include?.fuelLogs ? { fuelLogs: state.fuelLogs.filter((f) => f.lpoId === po.id) } : {}),
          ...(include?.repairJobs ? { repairJobs: state.repairJobs.filter((r) => r.lpoId === po.id) } : {}),
        };
      }),
      create: vi.fn(async ({ data }: any) => {
        const id = idGen('slpo', state.lpos);
        const items = (data.items?.create ?? []).map((it: any, i: number) => ({
          id: `${id}-i${i + 1}`,
          poId: id,
          receivedQty: 0,
          ...it,
        }));
        const row = {
          id,
          paidKes: 0,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
          items,
          vendor: state.vendors.find((v) => v.id === data.vendorId),
        };
        state.lpos.push(row);
        return row;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const po = state.lpos.find((p) => p.id === where.id)!;
        Object.assign(po, data);
        return { ...po, vendor: state.vendors.find((v) => v.id === po.vendorId) };
      }),
    },
    supplyLpoItem: {
      findMany: vi.fn(async ({ where }: any) => {
        const po = state.lpos.find((p) => p.id === where.poId);
        return po?.items ?? [];
      }),
      update: vi.fn(async ({ where, data }: any) => {
        for (const po of state.lpos) {
          const item = po.items.find((i: any) => i.id === where.id);
          if (item) {
            applyIncDec(item, data);
            return item;
          }
        }
        throw new Error('PO Item not found');
      }),
    },
    supplyGrn: {
      count: vi.fn(async () => state.grns.length),
      findMany: vi.fn(async () => state.grns),
      findFirst: vi.fn(async ({ where }: any) =>
        state.grns.find((g) => g.poId === where.poId && g.deliveryNoteNumber === where.deliveryNoteNumber) ?? null
      ),
      findUnique: vi.fn(async ({ where }: any) => state.grns.find((g) => g.id === where.id) ?? null),
      create: vi.fn(async ({ data }: any) => {
        const id = idGen('sgrn', state.grns);
        const lines = (data.lines?.create ?? []).map((l: any, i: number) => ({ id: `${id}-l${i + 1}`, grnId: id, ...l }));
        const row = {
          id,
          printCount: 0,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
          lines,
          vendor: state.vendors.find((v) => v.id === data.vendorId),
        };
        state.grns.push(row);
        return row;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const g = state.grns.find((x) => x.id === where.id)!;
        applyIncDec(g, data);
        return { ...g, vendor: state.vendors.find((v) => v.id === g.vendorId) };
      }),
    },
    supplyFuelLog: {
      count: vi.fn(async () => state.fuelLogs.length),
      findMany: vi.fn(async () => state.fuelLogs),
      create: vi.fn(async ({ data }: any) => {
        const row = {
          id: idGen('sfuel', state.fuelLogs),
          serviceDone: false,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
          vendor: state.vendors.find((v) => v.id === data.vendorId),
        };
        state.fuelLogs.push(row);
        return row;
      }),
      updateMany: vi.fn(async ({ where, data }: any) => {
        let count = 0;
        for (const f of state.fuelLogs) {
          if ((where.requisitionId && f.requisitionId === where.requisitionId) || (where.lpoId && f.lpoId === where.lpoId)) {
            Object.assign(f, data);
            count += 1;
          }
        }
        return { count };
      }),
    },
    supplyRepairJob: {
      count: vi.fn(async () => state.repairJobs.length),
      findMany: vi.fn(async () => state.repairJobs),
      create: vi.fn(async ({ data }: any) => {
        const row = {
          id: idGen('srep', state.repairJobs),
          serviceDone: false,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
          equipment: state.equipment.find((e) => e.id === data.equipmentId),
          vendor: state.vendors.find((v) => v.id === data.vendorId),
        };
        state.repairJobs.push(row);
        return row;
      }),
      updateMany: vi.fn(async ({ where, data }: any) => {
        let count = 0;
        for (const r of state.repairJobs) {
          if ((where.requisitionId && r.requisitionId === where.requisitionId) || (where.lpoId && r.lpoId === where.lpoId)) {
            Object.assign(r, data);
            count += 1;
          }
        }
        return { count };
      }),
    },
    supplyPaymentVoucher: {
      count: vi.fn(async ({ where }: any = {}) =>
        state.vouchers.filter((v) => {
          if (where?.poId && v.poId !== where.poId) return false;
          if (where?.status?.not && v.status === where.status.not) return false;
          return true;
        }).length
      ),
      aggregate: vi.fn(async ({ where }: any) => {
        const sum = state.vouchers
          .filter((v) => {
            if (where?.grnId && v.grnId !== where.grnId) return false;
            if (where?.poId && v.poId !== where.poId) return false;
            if (where?.status?.not && v.status === where.status.not) return false;
            return true;
          })
          .reduce((s, v) => s + Number(v.amountKes), 0);
        return { _sum: { amountKes: sum } };
      }),
      findMany: vi.fn(async ({ where }: any = {}) =>
        state.vouchers
          .filter((v) => {
            if (where?.status && v.status !== where.status) return false;
            if (where?.paymentDate?.gte && new Date(v.paymentDate) < where.paymentDate.gte) return false;
            if (where?.paymentDate?.lt && new Date(v.paymentDate) >= where.paymentDate.lt) return false;
            return true;
          })
          .map((v) => ({
            ...v,
            vendor: state.vendors.find((vn) => vn.id === v.vendorId),
            po: (() => {
              const p = state.lpos.find((x) => x.id === v.poId);
              return p
                ? {
                    ...p,
                    items: p.items.map((pi: any) => ({
                      ...pi,
                      supplyItem: pi.supplyItemId
                        ? (() => {
                            const si = state.items.find((i) => i.id === pi.supplyItemId)!;
                            return { ...si, category: state.categories.find((c) => c.id === si.categoryId) };
                          })()
                        : null,
                    })),
                  }
                : null;
            })(),
            grn: v.grnId
              ? (() => {
                  const g = state.grns.find((x) => x.id === v.grnId);
                  return g
                    ? {
                        ...g,
                        lines: g.lines.map((gl: any) => ({
                          ...gl,
                          supplyItem: gl.supplyItemId
                            ? (() => {
                                const si = state.items.find((i) => i.id === gl.supplyItemId)!;
                                return { ...si, category: state.categories.find((c) => c.id === si.categoryId) };
                              })()
                            : null,
                        })),
                      }
                    : null;
                })()
              : null,
            fuelLog: v.fuelLogId ? state.fuelLogs.find((f) => f.id === v.fuelLogId) ?? null : null,
            repairJob: v.repairJobId ? state.repairJobs.find((r) => r.id === v.repairJobId) ?? null : null,
          }))
      ),
      findUnique: vi.fn(async ({ where }: any) => {
        const v = state.vouchers.find((x) => x.id === where.id);
        if (!v) return null;
        return {
          ...v,
          vendor: state.vendors.find((vn) => vn.id === v.vendorId),
          po: state.lpos.find((x) => x.id === v.poId),
          expenseRecord: state.expenseRecords.find((e) => e.sourceSupplyVoucherId === v.id) ?? null,
        };
      }),
      create: vi.fn(async ({ data }: any) => {
        const row = { id: idGen('spv', state.vouchers), printCount: 0, createdAt: new Date(), updatedAt: new Date(), ...data };
        state.vouchers.push(row);
        return row;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const v = state.vouchers.find((x) => x.id === where.id)!;
        applyIncDec(v, data);
        return v;
      }),
    },
    $transaction: async (cb: (tx: any) => Promise<any>) => cb(helpers),
  };
  return helpers;
}

vi.mock('../src/lib/prisma.js', () => ({ prisma: buildMockPrisma() }));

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

async function loginAs(username: string) {
  const boot = await request(app).get('/api/auth/csrf');
  const pre = extractCookiesAndCsrf(boot);
  const res = await request(app)
    .post('/api/auth/login')
    .set('Cookie', pre.cookieHeader)
    .set('x-csrf-token', pre.csrfToken)
    .send({ email: username, password: 'SuppliesTest#2027' });
  expect(res.status).toBe(200);
  return extractCookiesAndCsrf(res);
}

describe('Company Supplies & Services — Items, Places/Vendors, Strict Buying, Issuing, Fuel, Repairs & Spend Reports', () => {
  beforeAll(async () => {
    passHash = await hashPassword('SuppliesTest#2027');
  });

  beforeEach(() => {
    state.seqMap.clear();
    state.items = [];
    state.vendors = [];
    state.movements = [];
    state.equipment = [];
    state.requisitions = [];
    state.lpos = [];
    state.grns = [];
    state.fuelLogs = [];
    state.repairJobs = [];
    state.vouchers = [];
    state.cashTransactions = [];
    state.expenseRecords = [];
    state.ledgerEntries = [];
    state.notifs = [];
    state.audits = [];
    state.sessions = [];
    state.cashAccounts = [
      { id: 'acc-bank', code: 'BANK-KCB', name: 'KCB Corporate', accountType: 'BANK', balanceKes: 500000, active: true },
      { id: 'acc-mpesa', code: 'MPESA-TILL', name: 'M-Pesa Business', accountType: 'MPESA', balanceKes: 120000, active: true },
    ];
    state.categories = [
      { id: 'sc_sta', name: 'Stationery', codePrefix: 'STA', nextSeq: 1, isDefault: true, active: true },
      { id: 'sc_ele', name: 'Electronics', codePrefix: 'ELE', nextSeq: 1, isDefault: true, active: true },
      { id: 'sc_equ', name: 'Equipment', codePrefix: 'EQU', nextSeq: 1, isDefault: true, active: true },
      { id: 'sc_fue', name: 'Fuel', codePrefix: 'FUE', nextSeq: 1, isDefault: true, active: true },
      { id: 'sc_mai', name: 'Maintenance', codePrefix: 'MAI', nextSeq: 1, isDefault: true, active: true },
      { id: 'sc_cle', name: 'Cleaning', codePrefix: 'CLE', nextSeq: 1, isDefault: true, active: true },
      { id: 'sc_ser', name: 'Services', codePrefix: 'SER', nextSeq: 1, isDefault: true, active: true },
      { id: 'sc_oth', name: 'Other', codePrefix: 'OTH', nextSeq: 1, isDefault: true, active: true },
    ];
    state.users = [
      { id: 'u-store', name: 'Stores Rchamanga', username: 'stores.rchamanga', email: 'stores@vb.co.ke', phone: '1', passwordHash: passHash, role: Role.STORE, active: true, branchId: 'br-hq', branch: { id: 'br-hq', code: 'NKR-HQ', name: 'Nakuru HQ', city: 'Nakuru' } },
      { id: 'u-proc', name: 'Procurement Okoth', username: 'procurement.okoth', email: 'proc@vb.co.ke', phone: '2', passwordHash: passHash, role: Role.PROCUREMENT, active: true, branchId: 'br-hq', branch: { id: 'br-hq', code: 'NKR-HQ', name: 'Nakuru HQ', city: 'Nakuru' } },
      { id: 'u-fin', name: 'Finance Brian', username: 'finance.brian', email: 'fin@vb.co.ke', phone: '3', passwordHash: passHash, role: Role.FINANCE, active: true, branchId: 'br-hq', branch: { id: 'br-hq', code: 'NKR-HQ', name: 'Nakuru HQ', city: 'Nakuru' } },
      { id: 'u-ops', name: 'Manager Felix', username: 'manager.felix', email: 'ops@vb.co.ke', phone: '4', passwordHash: passHash, role: Role.OPS, active: true, branchId: 'br-hq', branch: { id: 'br-hq', code: 'NKR-HQ', name: 'Nakuru HQ', city: 'Nakuru' } },
      { id: 'u-admin', name: 'Admin Boniface', username: 'admin.boniface', email: 'admin@vb.co.ke', phone: '5', passwordHash: passHash, role: Role.ADMIN, active: true, branchId: 'br-hq', branch: { id: 'br-hq', code: 'NKR-HQ', name: 'Nakuru HQ', city: 'Nakuru' } },
      { id: 'u-cash', name: 'Mercy Chebet', username: 'mercy.chebet', email: 'cashier@vb.co.ke', phone: '6', passwordHash: passHash, role: Role.CASHIER, active: true, branchId: 'br-hq', branch: { id: 'br-hq', code: 'NKR-HQ', name: 'Nakuru HQ', city: 'Nakuru' } },
    ];
  });

  it('enforces RBAC, auto-codes, similar warnings, non-delete, non-meat vendors, strict buying & issuing, fuel/repair confirmation, account deduction & once-only P&L', async () => {
    const storeAuth = await loginAs('stores.rchamanga');
    const procAuth = await loginAs('procurement.okoth');
    const finAuth = await loginAs('finance.brian');
    const opsAuth = await loginAs('manager.felix');
    const adminAuth = await loginAs('admin.boniface');
    const cashAuth = await loginAs('mercy.chebet');

    // Out-of-role user (Cashier) blocked from Supplies module
    const cashView = await request(app).get('/api/supplies/overview').set('Cookie', cashAuth.cookieHeader);
    expect(cashView.status).toBe(403);

    // Custom category allowed for Store & Procurement, blocked for Finance
    const finCat = await request(app)
      .post('/api/supplies/categories')
      .set('Cookie', finAuth.cookieHeader)
      .set('x-csrf-token', finAuth.csrfToken)
      .send({ name: 'Packaging Extras' });
    expect(finCat.status).toBe(403);

    const newCat = await request(app)
      .post('/api/supplies/categories')
      .set('Cookie', procAuth.cookieHeader)
      .set('x-csrf-token', procAuth.csrfToken)
      .send({ name: 'Books & Ledgers' });
    expect(newCat.status).toBe(201);
    expect(newCat.body.category.codePrefix).toBe('BOO');

    // Add "rim paper" -> STA-001; similar warning works; direct qty edit & delete blocked
    const rimRes = await request(app)
      .post('/api/supplies/items')
      .set('Cookie', storeAuth.cookieHeader)
      .set('x-csrf-token', storeAuth.csrfToken)
      .send({ name: 'Rim Paper', categoryId: 'sc_sta', unit: 'ream', reorderLevel: 2 });
    expect(rimRes.status).toBe(201);
    expect(rimRes.body.item.code).toBe('STA-001');
    const rimId = rimRes.body.item.id;

    const similarWarn = await request(app)
      .post('/api/supplies/items')
      .set('Cookie', procAuth.cookieHeader)
      .set('x-csrf-token', procAuth.csrfToken)
      .send({ name: 'A4 Rim Papers', categoryId: 'sc_sta', unit: 'ream', reorderLevel: 2 });
    expect(similarWarn.status).toBe(409);
    expect(similarWarn.body.error.code).toBe('SIMILAR_SUPPLY_ITEM');

    const badQtyPatch = await request(app)
      .patch(`/api/supplies/items/${rimId}`)
      .set('Cookie', storeAuth.cookieHeader)
      .set('x-csrf-token', storeAuth.csrfToken)
      .send({ currentQty: 99 });
    expect(badQtyPatch.status).toBe(400);

    const delItem = await request(app)
      .delete(`/api/supplies/items/${rimId}`)
      .set('Cookie', procAuth.cookieHeader)
      .set('x-csrf-token', procAuth.csrfToken);
    expect(delItem.status).toBe(405);

    // Add places / suppliers (Bookshop & Fuel Station & Electronics/Repair Shop)
    const bookVendor = await request(app)
      .post('/api/supplies/vendors')
      .set('Cookie', storeAuth.cookieHeader)
      .set('x-csrf-token', storeAuth.csrfToken)
      .send({
        name: 'Text Book Centre Nakuru',
        branch: 'Nakuru Town',
        exactLocation: 'Kenyatta Avenue, Prestige Mall',
        phone: '+254711000111',
        suppliesWhat: 'Books, Rim Paper & Stationery',
      });
    expect(bookVendor.status).toBe(201);
    const vendorBookId = bookVendor.body.vendor.id;

    const fuelVendor = await request(app)
      .post('/api/supplies/vendors')
      .set('Cookie', procAuth.cookieHeader)
      .set('x-csrf-token', procAuth.csrfToken)
      .send({
        name: 'TotalEnergies Gilgil',
        branch: 'Gilgil',
        exactLocation: 'Nairobi-Nakuru Highway, Gilgil',
        phone: '+254722000222',
        suppliesWhat: 'Fuel (Diesel & Petrol)',
      });
    expect(fuelVendor.status).toBe(201);
    const vendorFuelId = fuelVendor.body.vendor.id;

    const repairVendor = await request(app)
      .post('/api/supplies/vendors')
      .set('Cookie', procAuth.cookieHeader)
      .set('x-csrf-token', procAuth.csrfToken)
      .send({
        name: 'Rift Electronics & Printer Care',
        branch: 'Nakuru CBD',
        exactLocation: 'Gusii Road, 2nd Floor',
        phone: '+254733000333',
        suppliesWhat: 'Electronics, Cables & Printer Repairs',
      });
    expect(repairVendor.status).toBe(201);
    const vendorRepairId = repairVendor.body.vendor.id;

    // 2. Full Buying Process for 10 reams of Rim Paper @ KES 750 = KES 7,500
    const sreq = await request(app)
      .post('/api/supplies/requisitions')
      .set('Cookie', storeAuth.cookieHeader)
      .set('x-csrf-token', storeAuth.csrfToken)
      .send({
        title: 'Buy 10 reams Rim Paper',
        department: 'Administration',
        items: [{ supplyItemId: rimId, description: 'Rim Paper', unit: 'ream', requestedQty: 10, estimatedUnitCostKes: 750 }],
      });
    expect(sreq.status).toBe(201);
    const sreqId = sreq.body.requisition.id;

    const sreqApp = await request(app)
      .post(`/api/supplies/requisitions/${sreqId}/decision`)
      .set('Cookie', procAuth.cookieHeader)
      .set('x-csrf-token', procAuth.csrfToken)
      .send({ decision: 'APPROVED' });
    expect(sreqApp.status).toBe(200);

    const slpo = await request(app)
      .post('/api/supplies/lpos')
      .set('Cookie', procAuth.cookieHeader)
      .set('x-csrf-token', procAuth.csrfToken)
      .send({
        requisitionId: sreqId,
        vendorId: vendorBookId,
        expectedDate: '2027-01-05',
        items: [{ supplyItemId: rimId, description: 'Rim Paper', unit: 'ream', orderedQty: 10, unitCostKes: 750 }],
      });
    expect(slpo.status).toBe(201);
    const slpoId = slpo.body.lpo.id;
    const slpoItemId = slpo.body.lpo.items[0].id;

    // Manager cannot skip Finance step
    const skipTest = await request(app)
      .post(`/api/supplies/lpos/${slpoId}/decision`)
      .set('Cookie', opsAuth.cookieHeader)
      .set('x-csrf-token', opsAuth.csrfToken)
      .send({ decision: 'APPROVED' });
    expect(skipTest.status).toBe(403);

    expect((await request(app).post(`/api/supplies/lpos/${slpoId}/decision`).set('Cookie', finAuth.cookieHeader).set('x-csrf-token', finAuth.csrfToken).send({ decision: 'APPROVED' })).status).toBe(200);
    expect((await request(app).post(`/api/supplies/lpos/${slpoId}/decision`).set('Cookie', opsAuth.cookieHeader).set('x-csrf-token', opsAuth.csrfToken).send({ decision: 'APPROVED' })).status).toBe(200);
    expect((await request(app).post(`/api/supplies/lpos/${slpoId}/decision`).set('Cookie', adminAuth.cookieHeader).set('x-csrf-token', adminAuth.csrfToken).send({ decision: 'APPROVED' })).status).toBe(200);
    expect((await request(app).post(`/api/supplies/lpos/${slpoId}/release`).set('Cookie', finAuth.cookieHeader).set('x-csrf-token', finAuth.csrfToken).send({})).status).toBe(200);
    expect((await request(app).post(`/api/supplies/lpos/${slpoId}/send-to-vendor`).set('Cookie', procAuth.cookieHeader).set('x-csrf-token', procAuth.csrfToken).send({ channel: 'WhatsApp' })).status).toBe(200);

    // Store receives 10 reams -> GRN -> stock becomes 10 (once only)
    const sgrn = await request(app)
      .post('/api/supplies/grns')
      .set('Cookie', storeAuth.cookieHeader)
      .set('x-csrf-token', storeAuth.csrfToken)
      .send({
        poId: slpoId,
        receivedDate: '2027-01-01',
        deliveryNoteNumber: 'DN-BOOK-001',
        condition: 'Sealed cartons',
        lines: [{ poItemId: slpoItemId, receivedQty: 10, acceptedQty: 10, rejectedQty: 0 }],
      });
    expect(sgrn.status).toBe(201);
    const sgrnId = sgrn.body.grn.id;
    expect(Number(state.items[0].currentQty)).toBe(10);

    expect((await request(app).post(`/api/supplies/grns/${sgrnId}/print`).set('Cookie', storeAuth.cookieHeader).set('x-csrf-token', storeAuth.csrfToken).send({})).status).toBe(200);
    expect((await request(app).post(`/api/supplies/grns/${sgrnId}/send-to-procurement`).set('Cookie', storeAuth.cookieHeader).set('x-csrf-token', storeAuth.csrfToken).send({})).status).toBe(200);
    expect((await request(app).post(`/api/supplies/grns/${sgrnId}/procurement-decision`).set('Cookie', procAuth.cookieHeader).set('x-csrf-token', procAuth.csrfToken).send({ decision: 'APPROVED', supplierInvoiceRef: 'INV-TBC-101' })).status).toBe(200);

    const pv1 = await request(app)
      .post('/api/supplies/vouchers')
      .set('Cookie', finAuth.cookieHeader)
      .set('x-csrf-token', finAuth.csrfToken)
      .send({
        poId: slpoId,
        grnId: sgrnId,
        supplierInvoiceRef: 'INV-TBC-101',
        amountKes: 7500,
        paymentMethod: 'BANK',
        paymentMode: 'ACCOUNT',
        sourceAccountId: 'acc-bank',
      });
    expect(pv1.status).toBe(201);
    const pv1Id = pv1.body.voucher.id;

    expect((await request(app).post(`/api/supplies/vouchers/${pv1Id}/decision`).set('Cookie', adminAuth.cookieHeader).set('x-csrf-token', adminAuth.csrfToken).send({ decision: 'APPROVED' })).status).toBe(200);
    const pPrint1 = await request(app).post(`/api/supplies/vouchers/${pv1Id}/print`).set('Cookie', finAuth.cookieHeader).set('x-csrf-token', finAuth.csrfToken).send({});
    expect(pPrint1.body.isCopy).toBe(false);
    const pPrint2 = await request(app).post(`/api/supplies/vouchers/${pv1Id}/print`).set('Cookie', finAuth.cookieHeader).set('x-csrf-token', finAuth.csrfToken).send({});
    expect(pPrint2.body.isCopy).toBe(true);

    const pv1Pay = await request(app)
      .post(`/api/supplies/vouchers/${pv1Id}/pay`)
      .set('Cookie', finAuth.cookieHeader)
      .set('x-csrf-token', finAuth.csrfToken)
      .send({
        amountKes: 7500,
        paymentDate: '2027-01-01',
        paymentMethod: 'BANK',
        paymentMode: 'ACCOUNT',
        sourceAccountId: 'acc-bank',
        paymentReference: 'KCB-TBC-001',
      });
    expect(pv1Pay.status).toBe(201);
    expect(pv1Pay.body.receiptNumber).toMatch(/^SRCT-/);
    expect(Number(state.cashAccounts[0].balanceKes)).toBe(492500);
    expect(state.expenseRecords.length).toBe(1);

    // 3. Store releases all 10 reams -> status RELEASED, Out of stock, never below zero
    const iss1 = await request(app)
      .post(`/api/supplies/items/${rimId}/issue`)
      .set('Cookie', storeAuth.cookieHeader)
      .set('x-csrf-token', storeAuth.csrfToken)
      .send({ quantity: 10, recipientName: 'Alice Wanjiku', department: 'Administration' });
    expect(iss1.status).toBe(201);
    expect(iss1.body.item.currentQty).toBe(0);
    expect(iss1.body.item.stockState).toBe('OUT_OF_STOCK');
    expect(iss1.body.movement.status).toBe('RELEASED');

    const overIss = await request(app)
      .post(`/api/supplies/items/${rimId}/issue`)
      .set('Cookie', storeAuth.cookieHeader)
      .set('x-csrf-token', storeAuth.csrfToken)
      .send({ quantity: 1, recipientName: 'Bob', department: 'Finance' });
    expect(overIss.status).toBe(409);

    // 4. Fuel entry + Equipment Printer Repair (no stock/GRN, requester confirms done, deducts M-Pesa account)
    const eqRes = await request(app)
      .post('/api/supplies/equipment')
      .set('Cookie', storeAuth.cookieHeader)
      .set('x-csrf-token', storeAuth.csrfToken)
      .send({ name: 'HP LaserJet Pro M404dn', categoryName: 'Electronics', location: 'Nakuru HQ Office', department: 'Accounts' });
    expect(eqRes.status).toBe(201);
    expect(eqRes.body.equipment.equipmentCode).toBe('EQP-001');
    const eqId = eqRes.body.equipment.id;

    const fuelEntry = await request(app)
      .post('/api/supplies/fuel')
      .set('Cookie', storeAuth.cookieHeader)
      .set('x-csrf-token', storeAuth.csrfToken)
      .send({
        vendorId: vendorFuelId,
        location: 'Gilgil Highway',
        vehicleOrMachine: 'KDG 412Y Reefer Van',
        litres: 25,
        pricePerLitreKes: 180,
        receiptNumber: 'TOT-GIL-8821',
        fuelledByName: 'Driver John',
        department: 'Logistics & Fleet',
      });
    expect(fuelEntry.status).toBe(201);
    const fReqId = fuelEntry.body.requisition.id;
    expect(Number(fuelEntry.body.fuelLog.totalKes)).toBe(4500);

    await request(app).post(`/api/supplies/requisitions/${fReqId}/decision`).set('Cookie', procAuth.cookieHeader).set('x-csrf-token', procAuth.csrfToken).send({ decision: 'APPROVED' });
    const fLpoRes = await request(app)
      .post('/api/supplies/lpos')
      .set('Cookie', procAuth.cookieHeader)
      .set('x-csrf-token', procAuth.csrfToken)
      .send({ requisitionId: fReqId, vendorId: vendorFuelId, expectedDate: '2027-01-01', items: [{ description: 'Diesel KDG 412Y', unit: 'Litre', orderedQty: 25, unitCostKes: 180 }] });
    const fLpoId = fLpoRes.body.lpo.id;
    await request(app).post(`/api/supplies/lpos/${fLpoId}/decision`).set('Cookie', finAuth.cookieHeader).set('x-csrf-token', finAuth.csrfToken).send({ decision: 'APPROVED' });
    await request(app).post(`/api/supplies/lpos/${fLpoId}/decision`).set('Cookie', opsAuth.cookieHeader).set('x-csrf-token', opsAuth.csrfToken).send({ decision: 'APPROVED' });
    await request(app).post(`/api/supplies/lpos/${fLpoId}/decision`).set('Cookie', adminAuth.cookieHeader).set('x-csrf-token', adminAuth.csrfToken).send({ decision: 'APPROVED' });
    await request(app).post(`/api/supplies/lpos/${fLpoId}/release`).set('Cookie', finAuth.cookieHeader).set('x-csrf-token', finAuth.csrfToken).send({});
    await request(app).post(`/api/supplies/lpos/${fLpoId}/send-to-vendor`).set('Cookie', procAuth.cookieHeader).set('x-csrf-token', procAuth.csrfToken).send({ channel: 'Printed Hand-off' });

    // Finance blocked from voucher before requester confirms service/fuel done
    const earlyVoucher = await request(app)
      .post('/api/supplies/vouchers')
      .set('Cookie', finAuth.cookieHeader)
      .set('x-csrf-token', finAuth.csrfToken)
      .send({ poId: fLpoId, supplierInvoiceRef: 'TOT-INV-1', amountKes: 4500 });
    expect(earlyVoucher.status).toBe(409);

    // Requester confirms Fuel done -> Procurement verifies invoice -> Finance voucher -> Admin approves -> Print & Pay via M-Pesa
    expect((await request(app).post(`/api/supplies/lpos/${fLpoId}/confirm-service`).set('Cookie', storeAuth.cookieHeader).set('x-csrf-token', storeAuth.csrfToken).send({ receiptNumber: 'TOT-GIL-8821', finalCostKes: 4500 })).status).toBe(200);
    expect((await request(app).post(`/api/supplies/lpos/${fLpoId}/procurement-review-service`).set('Cookie', procAuth.cookieHeader).set('x-csrf-token', procAuth.csrfToken).send({ supplierInvoiceRef: 'TOT-INV-1', finalAmountKes: 4500 })).status).toBe(200);
    const pvFuel = await request(app)
      .post('/api/supplies/vouchers')
      .set('Cookie', finAuth.cookieHeader)
      .set('x-csrf-token', finAuth.csrfToken)
      .send({ poId: fLpoId, supplierInvoiceRef: 'TOT-INV-1', amountKes: 4500, paymentMethod: 'MPESA', paymentMode: 'ACCOUNT', sourceAccountId: 'acc-mpesa' });
    const pvFuelId = pvFuel.body.voucher.id;
    await request(app).post(`/api/supplies/vouchers/${pvFuelId}/decision`).set('Cookie', adminAuth.cookieHeader).set('x-csrf-token', adminAuth.csrfToken).send({ decision: 'APPROVED' });
    await request(app).post(`/api/supplies/vouchers/${pvFuelId}/print`).set('Cookie', finAuth.cookieHeader).set('x-csrf-token', finAuth.csrfToken).send({});
    const payFuel = await request(app)
      .post(`/api/supplies/vouchers/${pvFuelId}/pay`)
      .set('Cookie', finAuth.cookieHeader)
      .set('x-csrf-token', finAuth.csrfToken)
      .send({ amountKes: 4500, paymentDate: '2027-01-01', paymentMethod: 'MPESA', paymentMode: 'ACCOUNT', sourceAccountId: 'acc-mpesa', paymentReference: 'MP-FUEL-99' });
    expect(payFuel.status).toBe(201);
    expect(Number(state.cashAccounts[1].balanceKes)).toBe(115500);

    // Printer repair job + repair history + report spend check
    const repRes = await request(app)
      .post('/api/supplies/repairs')
      .set('Cookie', storeAuth.cookieHeader)
      .set('x-csrf-token', storeAuth.csrfToken)
      .send({ equipmentId: eqId, vendorId: vendorRepairId, faultDescription: 'Paper pickup roller worn', location: 'Nakuru HQ Office', costKes: 3200, receiptNumber: 'RFT-001', department: 'Accounts' });
    expect(repRes.status).toBe(201);
    const rReqId = repRes.body.requisition.id;
    await request(app).post(`/api/supplies/requisitions/${rReqId}/decision`).set('Cookie', procAuth.cookieHeader).set('x-csrf-token', procAuth.csrfToken).send({ decision: 'APPROVED' });
    const rLpoRes = await request(app)
      .post('/api/supplies/lpos')
      .set('Cookie', procAuth.cookieHeader)
      .set('x-csrf-token', procAuth.csrfToken)
      .send({ requisitionId: rReqId, vendorId: vendorRepairId, expectedDate: '2027-01-01', items: [{ description: 'Roller replacement EQP-001', unit: 'service', orderedQty: 1, unitCostKes: 3200 }] });
    const rLpoId = rLpoRes.body.lpo.id;
    await request(app).post(`/api/supplies/lpos/${rLpoId}/decision`).set('Cookie', finAuth.cookieHeader).set('x-csrf-token', finAuth.csrfToken).send({ decision: 'APPROVED' });
    await request(app).post(`/api/supplies/lpos/${rLpoId}/decision`).set('Cookie', opsAuth.cookieHeader).set('x-csrf-token', opsAuth.csrfToken).send({ decision: 'APPROVED' });
    await request(app).post(`/api/supplies/lpos/${rLpoId}/decision`).set('Cookie', adminAuth.cookieHeader).set('x-csrf-token', adminAuth.csrfToken).send({ decision: 'APPROVED' });
    await request(app).post(`/api/supplies/lpos/${rLpoId}/release`).set('Cookie', finAuth.cookieHeader).set('x-csrf-token', finAuth.csrfToken).send({});
    await request(app).post(`/api/supplies/lpos/${rLpoId}/send-to-vendor`).set('Cookie', procAuth.cookieHeader).set('x-csrf-token', procAuth.csrfToken).send({ channel: 'Email' });
    await request(app).post(`/api/supplies/lpos/${rLpoId}/confirm-service`).set('Cookie', storeAuth.cookieHeader).set('x-csrf-token', storeAuth.csrfToken).send({ receiptNumber: 'RFT-001', finalCostKes: 3200 });
    await request(app).post(`/api/supplies/lpos/${rLpoId}/procurement-review-service`).set('Cookie', procAuth.cookieHeader).set('x-csrf-token', procAuth.csrfToken).send({ supplierInvoiceRef: 'RFT-INV-1', finalAmountKes: 3200 });
    const pvRep = await request(app).post('/api/supplies/vouchers').set('Cookie', finAuth.cookieHeader).set('x-csrf-token', finAuth.csrfToken).send({ poId: rLpoId, supplierInvoiceRef: 'RFT-INV-1', amountKes: 3200, paymentMethod: 'MPESA', paymentMode: 'ACCOUNT', sourceAccountId: 'acc-mpesa' });
    const pvRepId = pvRep.body.voucher.id;
    await request(app).post(`/api/supplies/vouchers/${pvRepId}/decision`).set('Cookie', adminAuth.cookieHeader).set('x-csrf-token', adminAuth.csrfToken).send({ decision: 'APPROVED' });
    await request(app).post(`/api/supplies/vouchers/${pvRepId}/print`).set('Cookie', finAuth.cookieHeader).set('x-csrf-token', finAuth.csrfToken).send({});
    await request(app).post(`/api/supplies/vouchers/${pvRepId}/pay`).set('Cookie', finAuth.cookieHeader).set('x-csrf-token', finAuth.csrfToken).send({ amountKes: 3200, paymentDate: '2027-01-01', paymentMethod: 'MPESA', paymentMode: 'ACCOUNT', sourceAccountId: 'acc-mpesa', paymentReference: 'MP-REP-77' });

    expect(state.expenseRecords.length).toBe(3); // 7500 + 4500 + 3200 posted ONCE ONLY!

    const report = await request(app)
      .get('/api/supplies/reports/spend?period=month&month=2027-01')
      .set('Cookie', finAuth.cookieHeader);
    expect(report.status).toBe(200);
    expect(report.body.grandTotalKes).toBe(15200);
    expect(report.body.byVendor.length).toBe(3);
    expect(report.body.movements.length).toBe(2); // 1 RECEIPT_GRN (+10), 1 ISSUE_RELEASED (-10)
  });
});

