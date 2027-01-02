import {
  ButcheryPaymentMethod,
    ButcherySaleSyncState,
    CashDirection,
    CustomerTier,
    DocumentStatus,
    GlAccountType,
    GlNormalBalance,
    GrnWorkflowStatus,
    InvoiceStatus,
    LpoWorkflowStatus,
    OrderStatus,
    PaymentMode,
    PaymentVoucherStatus,
    ProductCategory,
    PurchaseOrderStatus,
    RequisitionWorkflowStatus,
    Role,
    SellingUnit,
    StoreMovementType,
    SupplierReturnReason,
    TaxCategory,
} from '@prisma/client';
import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { hashPassword } from '../src/lib/password.js';

const { state } = vi.hoisted(() => ({
  state: {
    branches: [] as any[],
    coldRooms: [] as any[],
    products: [] as any[],
    suppliers: [] as any[],
    customers: [] as any[],
    requisitions: [] as any[],
    purchaseOrders: [] as any[],
    grns: [] as any[],
    grnLines: [] as any[],
    paymentVouchers: [] as any[],
    supplierInvoices: [] as any[],
    supplierPayments: [] as any[],
    supplierReturns: [] as any[],
    stockBatches: [] as any[],
    movements: [] as any[],
    orders: [] as any[],
    orderItems: [] as any[],
    invoices: [] as any[],
    payments: [] as any[],
    butcherySales: [] as any[],
    butcherySaleItems: [] as any[],
    butcheryDailySales: [] as any[],
    cashAccounts: [] as any[],
    cashTransactions: [] as any[],
    financialLedger: [] as any[],
    glAccounts: [] as any[],
    glEntries: [] as any[],
    glLines: [] as any[],
    users: [] as any[],
    sessions: [] as any[],
    notifs: [] as any[],
    audits: [] as any[],
    deliveries: [] as any[],
  },
}));

function matchWhereRow(row: any, where: Record<string, any> | undefined): boolean {
  if (!where) return true;
  for (const [k, v] of Object.entries(where)) {
    if (v === undefined) continue;
    if (k === 'AND' && Array.isArray(v)) {
      if (!v.every((sub) => matchWhereRow(row, sub))) return false;
      continue;
    }
    if (v && typeof v === 'object' && !(v instanceof Date)) {
      if ('in' in v && Array.isArray(v.in)) {
        if (!v.in.includes(row[k])) return false;
        continue;
      }
      if ('notIn' in v && Array.isArray(v.notIn)) {
        if (v.notIn.includes(row[k])) return false;
        continue;
      }
      if ('not' in v) {
        if (v.not === null && row[k] === null) return false;
        if (v.not !== null && row[k] === v.not) return false;
        continue;
      }
      if ('gte' in v || 'lte' in v || 'gt' in v || 'lt' in v) {
        const rawVal = row[k];
        const numVal = rawVal instanceof Date ? rawVal.getTime() : Number(rawVal);
        const toCmp = (bound: any) => (bound instanceof Date ? bound.getTime() : typeof bound === 'string' && !Number.isFinite(Number(bound)) ? new Date(bound).getTime() : Number(bound));
        if ('gte' in v && v.gte !== undefined && numVal < toCmp(v.gte)) return false;
        if ('lte' in v && v.lte !== undefined && numVal > toCmp(v.lte)) return false;
        if ('gt' in v && v.gt !== undefined && !(numVal > toCmp(v.gt))) return false;
        if ('lt' in v && v.lt !== undefined && !(numVal < toCmp(v.lt))) return false;
        continue;
      }
      // Nested object relation match (e.g. { grn: { receivedDate: ... } } or { journalEntry: { entryDate: ... } })
      if (!matchWhereRow(row[k] ?? {}, v)) return false;
      continue;
    }
    if (row[k] !== v) return false;
  }
  return true;
}

function hydrateGrn(g: any) {
  const po = state.purchaseOrders.find((p) => p.id === g.poId);
  const sup = state.suppliers.find((s) => s.id === g.supplierId);
  const cr = state.coldRooms.find((c) => c.id === g.coldRoomId);
  const lines = state.grnLines
    .filter((l) => l.grnId === g.id)
    .map((l) => ({
      ...l,
      product: state.products.find((p) => p.id === l.productId),
      poItem: po?.items?.find((i: any) => i.id === l.poItemId),
    }));
  const supplierInvoices = state.supplierInvoices.filter((si) => si.poId === g.poId && si.supplierId === g.supplierId);
  const paymentVouchers = state.paymentVouchers.filter((v) => v.grnId === g.id);
  return {
    ...g,
    po: po ? hydratePo(po) : undefined,
    supplier: sup,
    coldRoom: cr,
    lines,
    supplierInvoices,
    paymentVouchers,
  };
}

function hydratePo(p: any) {
  const sup = state.suppliers.find((s) => s.id === p.supplierId);
  const dest = state.branches.find((b) => b.id === p.destinationBranchId);
  const items = (p.items ?? []).map((it: any) => ({
    ...it,
    product: state.products.find((pr) => pr.id === it.productId),
    supplier: state.suppliers.find((s) => s.id === (it.supplierId ?? p.supplierId)),
  }));
  const grns = state.grns.filter((g) => g.poId === p.id);
  const invoices = state.supplierInvoices.filter((i) => i.poId === p.id);
  const payments = state.supplierPayments.filter((sp) => sp.poId === p.id);
  return { ...p, supplier: sup, destinationBranch: dest, items, grns, invoices, payments };
}

function hydrateOrder(o: any) {
  const cust = state.customers.find((c) => c.id === o.customerId);
  const br = state.branches.find((b) => b.id === o.branchId);
  const items = (o.items ?? []).map((it: any) => ({
    ...it,
    product: state.products.find((pr) => pr.id === it.productId),
  }));
  const invoices = state.invoices.filter((iv) => iv.orderId === o.id);
  const payments = state.payments.filter((p) => p.orderId === o.id);
  return { ...o, customer: cust, branch: br, items, invoices, payments };
}

function buildMockPrisma() {
  const db: Record<string, any> = {
    branch: {
      findMany: vi.fn(async () => state.branches),
      findUnique: vi.fn(async ({ where }: any) => state.branches.find((b) => b.id === where.id) ?? null),
      findUniqueOrThrow: vi.fn(async ({ where }: any) => {
        const b = state.branches.find((x) => x.id === where.id);
        if (!b) throw new Error('Branch not found');
        return b;
      }),
    },
    coldRoom: {
      findMany: vi.fn(async ({ where }: any = {}) =>
        state.coldRooms
          .filter((r) => (where?.active ? r.active !== false : true))
          .map((r) => ({ ...r, branch: state.branches.find((b) => b.id === r.branchId) }))
      ),
      findFirst: vi.fn(async ({ where }: any = {}) => {
        const cr = state.coldRooms.find((r) => matchWhereRow(r, where));
        return cr ? { ...cr, branch: state.branches.find((b) => b.id === cr.branchId) } : null;
      }),
      count: vi.fn(async ({ where }: any = {}) =>
        state.coldRooms.filter((r) => (where?.active ? r.active !== false : true)).length
      ),
      findUnique: vi.fn(async ({ where }: any) => {
        const cr = state.coldRooms.find((c) => c.id === where.id);
        if (!cr) return null;
        return { ...cr, branch: state.branches.find((b) => b.id === cr.branchId) };
      }),
      findUniqueOrThrow: vi.fn(async ({ where }: any) => {
        const cr = state.coldRooms.find((c) => c.id === where.id);
        if (!cr) throw new Error('ColdRoom not found');
        return { ...cr, branch: state.branches.find((b) => b.id === cr.branchId) };
      }),
    },
    product: {
      findMany: vi.fn(async ({ where }: any = {}) =>
        state.products
          .filter((p) => matchWhereRow(p, where))
          .map((p) => ({
            ...p,
            tierPrices: p.tierPrices ?? [],
            butcherySetting: p.butcherySetting ?? null,
            priceHistory: [],
          }))
      ),
      findUnique: vi.fn(async ({ where }: any) => state.products.find((p) => p.id === where.id) ?? null),
      findUniqueOrThrow: vi.fn(async ({ where }: any) => {
        const p = state.products.find((x) => x.id === where.id);
        if (!p) throw new Error('Product not found');
        return p;
      }),
    },
    supplier: {
      findMany: vi.fn(async () =>
        state.suppliers.map((s) => ({
          ...s,
          grns: state.grns.filter((g) => g.supplierId === s.id),
          payments: state.supplierPayments.filter((p) => p.supplierId === s.id),
        }))
      ),
      findUnique: vi.fn(async ({ where }: any) => state.suppliers.find((s) => s.id === where.id) ?? null),
      findUniqueOrThrow: vi.fn(async ({ where }: any) => {
        const s = state.suppliers.find((x) => x.id === where.id);
        if (!s) throw new Error('Supplier not found');
        return s;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const s = state.suppliers.find((x) => x.id === where.id)!;
        if (data.payableBalanceKes?.increment !== undefined) {
          s.payableBalanceKes = Number(s.payableBalanceKes ?? 0) + Number(data.payableBalanceKes.increment);
        } else if (data.payableBalanceKes?.decrement !== undefined) {
          s.payableBalanceKes = Number(s.payableBalanceKes ?? 0) - Number(data.payableBalanceKes.decrement);
        } else if (typeof data.payableBalanceKes === 'number') {
          s.payableBalanceKes = data.payableBalanceKes;
        }
        const rest = { ...data };
        delete rest.payableBalanceKes;
        Object.assign(s, rest);
        return s;
      }),
    },
    customer: {
      findMany: vi.fn(async () =>
        state.customers.map((c) => ({
          ...c,
          invoices: state.invoices.filter((iv) => iv.customerId === c.id && iv.status !== 'CANCELLED'),
        }))
      ),
      findUnique: vi.fn(async ({ where }: any) => state.customers.find((c) => c.id === where.id) ?? null),
      findUniqueOrThrow: vi.fn(async ({ where }: any) => {
        const c = state.customers.find((x) => x.id === where.id);
        if (!c) throw new Error('Customer not found');
        return c;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const c = state.customers.find((x) => x.id === where.id)!;
        if (data.outstandingBalanceKes?.increment !== undefined) {
          c.outstandingBalanceKes =
            Number(c.outstandingBalanceKes ?? 0) + Number(data.outstandingBalanceKes.increment);
        } else if (data.outstandingBalanceKes?.decrement !== undefined) {
          c.outstandingBalanceKes =
            Number(c.outstandingBalanceKes ?? 0) - Number(data.outstandingBalanceKes.decrement);
        }
        const rest = { ...data };
        delete rest.outstandingBalanceKes;
        Object.assign(c, rest);
        return c;
      }),
    },
    staffUser: {
      findUnique: vi.fn(async ({ where }: any) =>
        state.users.find((u) => (where.id && u.id === where.id) || (where.email && u.email === where.email)) ?? null
      ),
      findMany: vi.fn(async () => state.users),
      update: vi.fn(async ({ where, data }: any) => {
        const u = state.users.find((x) => x.id === where.id)!;
        Object.assign(u, data);
        return u;
      }),
    },
    authSession: {
      create: vi.fn(async ({ data }: any) => {
        const sess = { id: `sess-${state.sessions.length + 1}`, lockedAt: null, revokedAt: null, createdAt: new Date(), ...data };
        state.sessions.push(sess);
        return sess;
      }),
      findUnique: vi.fn(async ({ where }: any) => {
        const sess = state.sessions.find((s) => (where.tokenHash && s.tokenHash === where.tokenHash) || (where.id && s.id === where.id));
        if (!sess) return null;
        return { ...sess, user: state.users.find((u) => u.id === sess.userId) };
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const s = state.sessions.find((x) => x.id === where.id)!;
        Object.assign(s, data);
        return s;
      }),
    },
    stockRequisition: {
      count: vi.fn(async () => state.requisitions.length),
      findMany: vi.fn(async ({ where }: any = {}) =>
        state.requisitions
          .filter((r) => matchWhereRow(r, where))
          .map((r) => ({
            ...r,
            targetBranch: state.branches.find((b) => b.id === r.targetBranchId),
            items: r.items.map((it: any) => ({ ...it, product: state.products.find((p) => p.id === it.productId) })),
          }))
      ),
      findUnique: vi.fn(async ({ where }: any) => {
        const r = state.requisitions.find((x) => x.id === where.id);
        if (!r) return null;
        return {
          ...r,
          targetBranch: state.branches.find((b) => b.id === r.targetBranchId),
          items: r.items.map((it: any) => ({ ...it, product: state.products.find((p) => p.id === it.productId) })),
        };
      }),
      findUniqueOrThrow: vi.fn(async ({ where }: any) => {
        const r = state.requisitions.find((x) => x.id === where.id);
        if (!r) throw new Error('Requisition not found');
        return {
          ...r,
          targetBranch: state.branches.find((b) => b.id === r.targetBranchId),
          items: r.items.map((it: any) => ({ ...it, product: state.products.find((p) => p.id === it.productId) })),
        };
      }),
      create: vi.fn(async ({ data }: any) => {
        const id = `req-${state.requisitions.length + 1}`;
        const items = (data.items?.create ?? []).map((it: any, idx: number) => ({
          id: `reqi-${state.requisitions.length + 1}-${idx + 1}`,
          requisitionId: id,
          ...it,
          product: state.products.find((p) => p.id === it.productId),
        }));
        const created = {
          id,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
          items,
          targetBranch: state.branches.find((b) => b.id === data.targetBranchId),
        };
        state.requisitions.push(created);
        return created;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const r = state.requisitions.find((x) => x.id === where.id)!;
        Object.assign(r, data, { updatedAt: new Date() });
        return {
          ...r,
          targetBranch: state.branches.find((b) => b.id === r.targetBranchId),
          items: r.items.map((it: any) => ({ ...it, product: state.products.find((p) => p.id === it.productId) })),
        };
      }),
      updateMany: vi.fn(async ({ where, data }: any) => {
        let count = 0;
        for (const r of state.requisitions) {
          if (where.id && r.id !== where.id) continue;
          Object.assign(r, data);
          count += 1;
        }
        return { count };
      }),
    },
    stockRequisitionItem: {
      findMany: vi.fn(async () => []),
    },
    purchaseOrder: {
      count: vi.fn(async () => state.purchaseOrders.length),
      findMany: vi.fn(async ({ where }: any = {}) =>
        state.purchaseOrders.filter((p) => matchWhereRow(p, where)).map(hydratePo)
      ),
      findUnique: vi.fn(async ({ where }: any) => {
        const p = state.purchaseOrders.find((x) => x.id === where.id);
        return p ? hydratePo(p) : null;
      }),
      findUniqueOrThrow: vi.fn(async ({ where }: any) => {
        const p = state.purchaseOrders.find((x) => x.id === where.id);
        if (!p) throw new Error('PO not found');
        return hydratePo(p);
      }),
      create: vi.fn(async ({ data }: any) => {
        const id = `po-${state.purchaseOrders.length + 1}`;
        const rawItems = data.items?.create ?? [];
        const items = rawItems.map((it: any, idx: number) => ({
          id: `poi-${state.purchaseOrders.length + 1}-${idx + 1}`,
          poId: id,
          receivedKg: 0,
          receivedPieces: 0,
          orderedPieces: 0,
          ...it,
        }));
        const created = {
          id,
          createdAt: new Date(),
          updatedAt: new Date(),
          paidKes: 0,
          supplierDispatches: [],
          ...data,
          items,
        };
        state.purchaseOrders.push(created);
        return hydratePo(created);
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const p = state.purchaseOrders.find((x) => x.id === where.id)!;
        if (data.paidKes?.increment !== undefined) {
          p.paidKes = Number(p.paidKes ?? 0) + Number(data.paidKes.increment);
        }
        const rest = { ...data };
        if (rest.paidKes?.increment !== undefined) delete rest.paidKes;
        Object.assign(p, rest, { updatedAt: new Date() });
        return hydratePo(p);
      }),
    },
    purchaseOrderItem: {
      findUniqueOrThrow: vi.fn(async ({ where }: any) => {
        for (const po of state.purchaseOrders) {
          const item = po.items.find((i: any) => i.id === where.id);
          if (item) {
            return {
              ...item,
              po: hydratePo(po),
              product: state.products.find((pr) => pr.id === item.productId),
              supplier: state.suppliers.find((s) => s.id === (item.supplierId ?? po.supplierId)),
            };
          }
        }
        throw new Error('PO item not found');
      }),
      update: vi.fn(async ({ where, data }: any) => {
        for (const po of state.purchaseOrders) {
          const item = po.items.find((i: any) => i.id === where.id);
          if (item) {
            Object.assign(item, data);
            return item;
          }
        }
        return null;
      }),
    },
    goodsReceivedNote: {
      count: vi.fn(async () => state.grns.length),
      findMany: vi.fn(async ({ where }: any = {}) =>
        state.grns.filter((g) => matchWhereRow(g, where)).map(hydrateGrn)
      ),
      findFirst: vi.fn(async ({ where }: any) => {
        const found = state.grns.find((g) => matchWhereRow(g, where));
        return found ? hydrateGrn(found) : null;
      }),
      findUnique: vi.fn(async ({ where }: any) => {
        const found = state.grns.find((g) => g.id === where.id);
        return found ? hydrateGrn(found) : null;
      }),
      findUniqueOrThrow: vi.fn(async ({ where }: any) => {
        const found = state.grns.find((g) => g.id === where.id);
        if (!found) throw new Error('GRN not found');
        return hydrateGrn(found);
      }),
      create: vi.fn(async ({ data }: any) => {
        const id = `grn-${state.grns.length + 1}`;
        const createdLines = data.lines?.create ?? [];
        const rest = { ...data };
        delete rest.lines;
        const created = {
          id,
          receivedAt: new Date(),
          createdAt: new Date(),
          updatedAt: new Date(),
          paidKes: 0,
          receipts: [],
          invoiceMismatchFlag: false,
          ...rest,
        };
        state.grns.push(created);
        for (const ln of createdLines) {
          state.grnLines.push({
            id: `grnl-${state.grnLines.length + 1}`,
            grnId: id,
            ...ln,
          });
        }
        return hydrateGrn(created);
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const g = state.grns.find((x) => x.id === where.id)!;
        if (data.paidKes?.increment !== undefined) {
          g.paidKes = Number(g.paidKes ?? 0) + Number(data.paidKes.increment);
        }
        const rest = { ...data };
        if (rest.paidKes?.increment !== undefined) delete rest.paidKes;
        Object.assign(g, rest, { updatedAt: new Date() });
        return hydrateGrn(g);
      }),
    },
    goodsReceivedNoteLine: {
      findMany: vi.fn(async ({ where }: any = {}) =>
        state.grnLines
          .map((l) => {
            const g = state.grns.find((x) => x.id === l.grnId);
            return {
              ...l,
              grn: g,
              product: state.products.find((p) => p.id === l.productId),
              poItem: state.purchaseOrders.find((p) => p.id === g?.poId)?.items?.find((i: any) => i.id === l.poItemId),
            };
          })
          .filter((l) => matchWhereRow(l, where))
      ),
      create: vi.fn(async ({ data }: any) => {
        const row = { id: `grnl-${state.grnLines.length + 1}`, ...data };
        state.grnLines.push(row);
        return row;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const row = state.grnLines.find((x) => x.id === where.id)!;
        Object.assign(row, data);
        return row;
      }),
    },
    paymentVoucher: {
      count: vi.fn(async () => state.paymentVouchers.length),
      findMany: vi.fn(async ({ where }: any = {}) =>
        state.paymentVouchers
          .filter((v) => matchWhereRow(v, where))
          .map((v) => ({
            ...v,
            supplier: state.suppliers.find((s) => s.id === v.supplierId),
            po: state.purchaseOrders.find((p) => p.id === v.poId),
            grn: state.grns.find((g) => g.id === v.grnId),
          }))
      ),
      findUniqueOrThrow: vi.fn(async ({ where }: any) => {
        const v = state.paymentVouchers.find((x) => x.id === where.id);
        if (!v) throw new Error('PaymentVoucher not found');
        return {
          ...v,
          supplier: state.suppliers.find((s) => s.id === v.supplierId),
          po: state.purchaseOrders.find((p) => p.id === v.poId),
          grn: state.grns.find((g) => g.id === v.grnId),
        };
      }),
      create: vi.fn(async ({ data }: any) => {
        const row = {
          id: `pv-${state.paymentVouchers.length + 1}`,
          createdAt: new Date(),
          updatedAt: new Date(),
          printCount: 0,
          ...data,
        };
        state.paymentVouchers.push(row);
        return {
          ...row,
          supplier: state.suppliers.find((s) => s.id === row.supplierId),
          po: state.purchaseOrders.find((p) => p.id === row.poId),
          grn: state.grns.find((g) => g.id === row.grnId),
        };
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const v = state.paymentVouchers.find((x) => x.id === where.id)!;
        if (data.printCount?.increment !== undefined) {
          v.printCount = Number(v.printCount ?? 0) + Number(data.printCount.increment);
        }
        const rest = { ...data };
        if (rest.printCount?.increment !== undefined) delete rest.printCount;
        Object.assign(v, rest, { updatedAt: new Date() });
        return {
          ...v,
          supplier: state.suppliers.find((s) => s.id === v.supplierId),
          po: state.purchaseOrders.find((p) => p.id === v.poId),
          grn: state.grns.find((g) => g.id === v.grnId),
        };
      }),
    },
    supplierInvoice: {
      count: vi.fn(async () => state.supplierInvoices.length),
      findMany: vi.fn(async ({ where }: any = {}) => state.supplierInvoices.filter((i) => matchWhereRow(i, where))),
      findFirst: vi.fn(async ({ where }: any = {}) => state.supplierInvoices.find((i) => matchWhereRow(i, where)) ?? null),
      findUnique: vi.fn(async ({ where }: any) => state.supplierInvoices.find((i) => i.id === where.id) ?? null),
      create: vi.fn(async ({ data }: any) => {
        const row = { id: `sinv-${state.supplierInvoices.length + 1}`, createdAt: new Date(), ...data };
        state.supplierInvoices.push(row);
        return row;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const i = state.supplierInvoices.find((x) => x.id === where.id)!;
        Object.assign(i, data);
        return i;
      }),
    },
    supplierPayment: {
      count: vi.fn(async () => state.supplierPayments.length),
      findMany: vi.fn(async ({ where }: any = {}) =>
        state.supplierPayments
          .filter((p) => matchWhereRow(p, where))
          .map((p) => ({
            ...p,
            supplier: state.suppliers.find((s) => s.id === p.supplierId),
            po: state.purchaseOrders.find((po) => po.id === p.poId),
          }))
      ),
      create: vi.fn(async ({ data }: any) => {
        const row = { id: `spay-${state.supplierPayments.length + 1}`, createdAt: new Date(), updatedAt: new Date(), ...data };
        state.supplierPayments.push(row);
        return row;
      }),
    },
    supplierReturn: {
      count: vi.fn(async () => state.supplierReturns.length),
      findMany: vi.fn(async ({ where }: any = {}) =>
        state.supplierReturns
          .filter((sr) => matchWhereRow(sr, where))
          .map((sr) => ({
            ...sr,
            supplier: state.suppliers.find((s) => s.id === sr.supplierId),
            po: state.purchaseOrders.find((p) => p.id === sr.poId),
            grn: sr.grnId ? state.grns.find((g) => g.id === sr.grnId) ?? null : null,
            lines: (sr.lines ?? []).map((ln: any) => ({
              ...ln,
              product: state.products.find((pr) => pr.id === ln.productId),
            })),
          }))
      ),
      create: vi.fn(async ({ data }: any) => {
        const id = `sret-${state.supplierReturns.length + 1}`;
        const rawLines = data.lines?.create ?? [];
        const rest = { ...data };
        delete rest.lines;
        const lines = rawLines.map((ln: any, idx: number) => ({
          id: `sretl-${state.supplierReturns.length + 1}-${idx + 1}`,
          supplierReturnId: id,
          createdAt: new Date(),
          ...ln,
          product: state.products.find((pr) => pr.id === ln.productId),
        }));
        const created = {
          id,
          returnedAt: new Date(),
          createdAt: new Date(),
          ...rest,
          lines,
          supplier: state.suppliers.find((s) => s.id === data.supplierId),
          po: state.purchaseOrders.find((p) => p.id === data.poId),
        };
        state.supplierReturns.push(created);
        return created;
      }),
    },
    stockBatch: {
      count: vi.fn(async () => state.stockBatches.length),
      findMany: vi.fn(async ({ where }: any = {}) =>
        state.stockBatches
          .filter((b) => matchWhereRow(b, where))
          .map((b) => ({
            ...b,
            product: state.products.find((p) => p.id === b.productId),
            branch: state.branches.find((br) => br.id === b.branchId),
            coldRoom: state.coldRooms.find((cr) => cr.id === b.coldRoomId),
          }))
      ),
      findFirst: vi.fn(async ({ where }: any = {}) => {
        const b = state.stockBatches.find((x) => matchWhereRow(x, where));
        if (!b) return null;
        return {
          ...b,
          product: state.products.find((p) => p.id === b.productId),
          branch: state.branches.find((br) => br.id === b.branchId),
          coldRoom: state.coldRooms.find((cr) => cr.id === b.coldRoomId),
        };
      }),
      findUnique: vi.fn(async ({ where }: any) => {
        const b = state.stockBatches.find((x) => x.id === where.id);
        if (!b) return null;
        const cr = state.coldRooms.find((c) => c.id === b.coldRoomId);
        return {
          ...b,
          product: state.products.find((p) => p.id === b.productId),
          branch: state.branches.find((br) => br.id === b.branchId),
          coldRoom: cr ? { ...cr, branch: state.branches.find((br) => br.id === cr.branchId) } : null,
        };
      }),
      findUniqueOrThrow: vi.fn(async ({ where }: any) => {
        const b = state.stockBatches.find((x) => x.id === where.id);
        if (!b) throw new Error('StockBatch not found');
        const cr = state.coldRooms.find((c) => c.id === b.coldRoomId);
        return {
          ...b,
          product: state.products.find((p) => p.id === b.productId),
          branch: state.branches.find((br) => br.id === b.branchId),
          coldRoom: cr ? { ...cr, branch: state.branches.find((br) => br.id === cr.branchId) } : null,
        };
      }),
      create: vi.fn(async ({ data }: any) => {
        const row = {
          id: `bat-${state.stockBatches.length + 1}`,
          reservedKg: 0,
          reservedPieces: 0,
          initialPieces: 0,
          remainingPieces: 0,
          createdAt: new Date(),
          ...data,
        };
        state.stockBatches.push(row);
        return {
          ...row,
          product: state.products.find((p) => p.id === row.productId),
          coldRoom: state.coldRooms.find((c) => c.id === row.coldRoomId),
        };
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const b = state.stockBatches.find((x) => x.id === where.id)!;
        for (const numField of ['remainingKg', 'remainingPieces', 'initialKg', 'initialPieces', 'reservedKg', 'reservedPieces']) {
          if (data[numField]?.increment !== undefined) {
            b[numField] = Number(b[numField] ?? 0) + Number(data[numField].increment);
          } else if (data[numField]?.decrement !== undefined) {
            b[numField] = Number(b[numField] ?? 0) - Number(data[numField].decrement);
          }
        }
        const rest = { ...data };
        for (const f of ['remainingKg', 'remainingPieces', 'initialKg', 'initialPieces', 'reservedKg', 'reservedPieces']) {
          if (rest[f]?.increment !== undefined || rest[f]?.decrement !== undefined) delete rest[f];
        }
        Object.assign(b, rest);
        return b;
      }),
    },
    storeMovement: {
      count: vi.fn(async () => state.movements.length),
      findMany: vi.fn(async ({ where }: any = {}) =>
        state.movements
          .filter((m) => matchWhereRow(m, where))
          .map((m) => ({
            ...m,
            product: state.products.find((p) => p.id === m.productId),
            batch: state.stockBatches.find((b) => b.id === m.batchId),
            toBranch: state.branches.find((b) => b.id === m.toBranchId),
            toColdRoom: state.coldRooms.find((c) => c.id === m.toColdRoomId),
          }))
      ),
      findUniqueOrThrow: vi.fn(async ({ where }: any) => {
        const m = state.movements.find((x) => x.id === where.id);
        if (!m) throw new Error('StoreMovement not found');
        return {
          ...m,
          product: state.products.find((p) => p.id === m.productId),
          batch: state.stockBatches.find((b) => b.id === m.batchId),
          toBranch: state.branches.find((b) => b.id === m.toBranchId),
          toColdRoom: state.coldRooms.find((c) => c.id === m.toColdRoomId),
        };
      }),
      create: vi.fn(async ({ data }: any) => {
        const row = {
          id: `mov-${state.movements.length + 1}`,
          pieces: 0,
          dispatchedAt: new Date(),
          createdAt: new Date(),
          ...data,
        };
        state.movements.push(row);
        return {
          ...row,
          product: state.products.find((p) => p.id === row.productId),
          batch: state.stockBatches.find((b) => b.id === row.batchId),
          toBranch: state.branches.find((b) => b.id === row.toBranchId),
          toColdRoom: state.coldRooms.find((c) => c.id === row.toColdRoomId),
        };
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const m = state.movements.find((x) => x.id === where.id)!;
        Object.assign(m, data);
        return m;
      }),
    },
    order: {
      count: vi.fn(async () => state.orders.length),
      findMany: vi.fn(async ({ where }: any = {}) =>
        state.orders.filter((o) => matchWhereRow(o, where)).map(hydrateOrder)
      ),
      findUnique: vi.fn(async ({ where }: any) => {
        const o = state.orders.find((x) => x.id === where.id);
        return o ? hydrateOrder(o) : null;
      }),
      findUniqueOrThrow: vi.fn(async ({ where }: any) => {
        const o = state.orders.find((x) => x.id === where.id);
        if (!o) throw new Error('Order not found');
        return hydrateOrder(o);
      }),
      create: vi.fn(async ({ data }: any) => {
        const id = `ord-${state.orders.length + 1}`;
        const createdLines = (data.items?.create ?? []).map((it: any, idx: number) => {
          const item = { id: `oi-${state.orders.length + 1}-${idx + 1}`, orderId: id, ...it };
          state.orderItems.push(item);
          return item;
        });
        const rest = { ...data };
        delete rest.items;
        const created = {
          id,
          createdAt: new Date(),
          updatedAt: new Date(),
          paidKes: 0,
          actualCogsKes: 0,
          ...rest,
          items: createdLines,
        };
        state.orders.push(created);
        return hydrateOrder(created);
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const o = state.orders.find((x) => x.id === where.id)!;
        if (data.paidKes?.increment !== undefined) {
          o.paidKes = Number(o.paidKes ?? 0) + Number(data.paidKes.increment);
        }
        const rest = { ...data };
        if (rest.paidKes?.increment !== undefined) delete rest.paidKes;
        Object.assign(o, rest, { updatedAt: new Date() });
        return hydrateOrder(o);
      }),
    },
    orderItem: {
      findMany: vi.fn(async ({ where }: any = {}) =>
        state.orderItems
          .map((oi) => ({
            ...oi,
            order: state.orders.find((o) => o.id === oi.orderId),
            product: state.products.find((p) => p.id === oi.productId),
          }))
          .filter((oi) => matchWhereRow(oi, where))
      ),
    },
    invoice: {
      count: vi.fn(async () => state.invoices.length),
      findMany: vi.fn(async ({ where }: any = {}) => state.invoices.filter((iv) => matchWhereRow(iv, where))),
      findFirst: vi.fn(async ({ where }: any = {}) => state.invoices.find((iv) => matchWhereRow(iv, where)) ?? null),
      findUnique: vi.fn(async ({ where }: any) => state.invoices.find((iv) => iv.id === where.id) ?? null),
      create: vi.fn(async ({ data }: any) => {
        const row = { id: `inv-${state.invoices.length + 1}`, createdAt: new Date(), ...data };
        state.invoices.push(row);
        return row;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const iv = state.invoices.find((x) => x.id === where.id)!;
        Object.assign(iv, data);
        return iv;
      }),
    },
    paymentRecord: {
      count: vi.fn(async () => state.payments.length),
      findMany: vi.fn(async ({ where }: any = {}) =>
        state.payments
          .filter((p) => matchWhereRow(p, where))
          .map((p) => ({
            ...p,
            customer: state.customers.find((c) => c.id === p.customerId),
            order: state.orders.find((o) => o.id === p.orderId),
          }))
      ),
      findFirst: vi.fn(async ({ where }: any = {}) => state.payments.find((p) => matchWhereRow(p, where)) ?? null),
      create: vi.fn(async ({ data }: any) => {
        const row = { id: `pay-${state.payments.length + 1}`, recordedAt: new Date(), ...data };
        state.payments.push(row);
        return { ...row, customer: state.customers.find((c) => c.id === row.customerId) };
      }),
    },
    butcherySale: {
      count: vi.fn(async () => state.butcherySales.length),
      findMany: vi.fn(async ({ where }: any = {}) =>
        state.butcherySales
          .filter((s) => matchWhereRow(s, where))
          .map((s) => ({
            ...s,
            branch: state.branches.find((b) => b.id === s.branchId),
            items: state.butcherySaleItems.filter((it) => it.saleId === s.id),
          }))
      ),
      findUnique: vi.fn(async ({ where }: any) =>
        state.butcherySales.find((s) => (where.id && s.id === where.id) || (where.clientReceiptId && s.clientReceiptId === where.clientReceiptId)) ?? null
      ),
      create: vi.fn(async ({ data }: any) => {
        const id = `bs-${state.butcherySales.length + 1}`;
        const items = (data.items?.create ?? []).map((it: any, idx: number) => {
          const item = { id: `bsi-${state.butcherySaleItems.length + idx + 1}`, saleId: id, ...it };
          state.butcherySaleItems.push(item);
          return item;
        });
        const rest = { ...data };
        delete rest.items;
        const row = { id, soldAt: new Date(), createdAt: new Date(), ...rest };
        state.butcherySales.push(row);
        return { ...row, items };
      }),
    },
    butcherySaleItem: {
      findMany: vi.fn(async ({ where }: any = {}) =>
        state.butcherySaleItems
          .map((it) => ({
            ...it,
            sale: state.butcherySales.find((s) => s.id === it.saleId),
            product: state.products.find((p) => p.id === it.productId),
          }))
          .filter((it) => matchWhereRow(it, where))
      ),
    },
    butcheryDailySale: {
      findMany: vi.fn(async ({ where }: any = {}) =>
        state.butcheryDailySales.filter((d) => matchWhereRow(d, where))
      ),
      findUnique: vi.fn(async ({ where }: any) =>
        state.butcheryDailySales.find((d) => (where.id ? d.id === where.id : d.saleCode === where.saleCode)) ?? null
      ),
      create: vi.fn(async ({ data }: any) => {
        const row = { id: `bds-${state.butcheryDailySales.length + 1}`, createdAt: new Date(), ...data };
        state.butcheryDailySales.push(row);
        return row;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const row = state.butcheryDailySales.find((x) => x.id === where.id)!;
        for (const f of ['cashKes', 'mpesaKes', 'bankKes', 'creditKes', 'totalSalesKes', 'estimatedCogsKes', 'totalKgSold', 'receiptsCount']) {
          if (data[f]?.increment !== undefined) {
            row[f] = Number(row[f] ?? 0) + Number(data[f].increment);
          }
        }
        return row;
      }),
    },
    butcheryBranchConfig: {
      findFirst: vi.fn(async () => ({ id: 'bcfg-glg', branchId: 'br-glg', retailStatus: 'ACTIVE', isMainButchery: true })),
    },
    creditNote: {
      findMany: vi.fn(async () => []),
    },
    expenseRecord: {
      findMany: vi.fn(async () => []),
    },
    wastageAdjustment: {
      findMany: vi.fn(async () => []),
    },
    cashAccount: {
      findMany: vi.fn(async ({ where }: any = {}) =>
        state.cashAccounts.filter((a) => (where?.active ? a.active !== false : true))
      ),
      findUnique: vi.fn(async ({ where }: any) =>
        state.cashAccounts.find((a) => (where.id && a.id === where.id) || (where.code && a.code === where.code)) ?? null
      ),
      update: vi.fn(async ({ where, data }: any) => {
        const a = state.cashAccounts.find((x) => x.id === where.id)!;
        if (data.balanceKes?.increment !== undefined) {
          a.balanceKes = Number(a.balanceKes ?? 0) + Number(data.balanceKes.increment);
        } else if (data.balanceKes?.decrement !== undefined) {
          a.balanceKes = Number(a.balanceKes ?? 0) - Number(data.balanceKes.decrement);
        }
        const rest = { ...data };
        if (rest.balanceKes?.increment !== undefined || rest.balanceKes?.decrement !== undefined) delete rest.balanceKes;
        Object.assign(a, rest);
        return a;
      }),
    },
    cashTransaction: {
      count: vi.fn(async () => state.cashTransactions.length),
      findMany: vi.fn(async ({ where }: any = {}) =>
        state.cashTransactions
          .filter((t) => matchWhereRow(t, where))
          .map((t) => ({ ...t, cashAccount: state.cashAccounts.find((a) => a.id === t.cashAccountId) }))
      ),
      create: vi.fn(async ({ data }: any) => {
        const row = { id: `ctx-${state.cashTransactions.length + 1}`, transactionDate: new Date(), createdAt: new Date(), ...data };
        state.cashTransactions.push(row);
        return { ...row, cashAccount: state.cashAccounts.find((a) => a.id === row.cashAccountId) };
      }),
    },
    financialLedgerEntry: {
      findMany: vi.fn(async ({ where }: any = {}) => state.financialLedger.filter((f) => matchWhereRow(f, where))),
      create: vi.fn(async ({ data }: any) => {
        const row = { id: `fle-${state.financialLedger.length + 1}`, createdAt: new Date(), ...data };
        state.financialLedger.push(row);
        return row;
      }),
    },
    moneyRequest: {
      findMany: vi.fn(async () => []),
      count: vi.fn(async () => 0),
    },
    deliveryDispatch: {
      count: vi.fn(async () => state.deliveries.length),
      findUnique: vi.fn(async ({ where }: any) =>
        state.deliveries.find((d) => (where.id ? d.id === where.id : d.orderId === where.orderId)) ?? null
      ),
      create: vi.fn(async ({ data }: any) => {
        const row = { id: `dsp-${state.deliveries.length + 1}`, createdAt: new Date(), ...data };
        state.deliveries.push(row);
        return row;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const d = state.deliveries.find((x) => x.id === where.id)!;
        Object.assign(d, data);
        return d;
      }),
    },
    glAccount: {
      findMany: vi.fn(async () => [...state.glAccounts].sort((a, b) => a.code.localeCompare(b.code))),
      findUnique: vi.fn(async ({ where }: any) => state.glAccounts.find((a) => (where.code ? a.code === where.code : a.id === where.id)) ?? null),
      create: vi.fn(async ({ data }: any) => {
        const row = { id: `gla-${state.glAccounts.length + 1}`, createdAt: new Date(), ...data };
        state.glAccounts.push(row);
        return row;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const a = state.glAccounts.find((x) => x.id === where.id)!;
        Object.assign(a, data);
        return a;
      }),
    },
    glJournalEntry: {
      count: vi.fn(async () => state.glEntries.length),
      findFirst: vi.fn(async ({ where }: any) => state.glEntries.find((e) => matchWhereRow(e, where)) ?? null),
      findMany: vi.fn(async ({ where }: any = {}) =>
        state.glEntries
          .filter((e) => matchWhereRow(e, where))
          .map((e) => ({
            ...e,
            lines: state.glLines
              .filter((l) => l.journalEntryId === e.id)
              .map((l) => ({ ...l, account: state.glAccounts.find((a) => a.id === l.accountId) })),
          }))
      ),
      create: vi.fn(async ({ data }: any) => {
        const id = `glj-${state.glEntries.length + 1}`;
        const rawLines = data.lines?.create ?? [];
        const rest = { ...data };
        delete rest.lines;
        const entry = { id, entryDate: new Date(), createdAt: new Date(), ...rest };
        state.glEntries.push(entry);
        const createdLines = rawLines.map((ln: any, idx: number) => {
          const row = { id: `gll-${state.glLines.length + idx + 1}`, journalEntryId: id, ...ln };
          state.glLines.push(row);
          return row;
        });
        return { ...entry, lines: createdLines };
      }),
    },
    glJournalLine: {
      findMany: vi.fn(async ({ where }: any = {}) =>
        state.glLines
          .map((l) => ({
            ...l,
            journalEntry: state.glEntries.find((e) => e.id === l.journalEntryId),
            account: state.glAccounts.find((a) => a.id === l.accountId),
          }))
          .filter((l) => matchWhereRow(l, where))
      ),
    },
    financialPeriod: {
      findFirst: vi.fn(async () => null),
    },
    auditLog: {
      create: vi.fn(async ({ data }: any) => {
        const row = { id: `aud-${state.audits.length + 1}`, createdAt: new Date(), ...data };
        state.audits.push(row);
        return row;
      }),
      findMany: vi.fn(async () => state.audits),
    },
    roleNotification: {
      create: vi.fn(async ({ data }: any) => {
        const row = { id: `ntf-${state.notifs.length + 1}`, createdAt: new Date(), ...data };
        state.notifs.push(row);
        return row;
      }),
      findMany: vi.fn(async () => state.notifs),
    },
    $transaction: vi.fn(async (fn: any) => fn(db)),
  };
  return db;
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
    .send({ email, password: 'ErpTestPass#2027' });
  expect(res.status).toBe(200);
  return extractCookiesAndCsrf(res);
}

describe('Victoria Butchery Comprehensive ERP Requirements E2E', () => {
  beforeAll(async () => {
    passHash = await hashPassword('ErpTestPass#2027');
  });

  beforeEach(() => {
    state.branches = [
      {
        id: 'br-glg',
        code: 'GLG-MAIN',
        name: 'Gilgil Main Butchery',
        city: 'Gilgil',
        isCentralPlant: false,
        active: true,
        butcheryConfig: { id: 'bcfg-glg', branchId: 'br-glg', retailStatus: 'ACTIVE', isMainButchery: true },
      },
    ];
    state.coldRooms = [
      { id: 'cr-glg', branchId: 'br-glg', name: 'Gilgil Main Cold Room', zoneType: 'DISPATCH_CHILLER', active: true, isStoreHub: true },
    ];
    state.products = [
      { id: 'prd-1', sku: 'BEEF-CARC', name: 'Beef Carcass', category: ProductCategory.BEEF, isRawInput: false, unitWeightKg: 1, unit: SellingUnit.KG, standardCostPerKg: 420, taxCategory: TaxCategory.EXEMPT, active: true, tierPrices: [], butcherySetting: { retailPriceKes: 650, availableInButchery: true } },
      { id: 'prd-2', sku: 'BEEF-TOP', name: 'Beef Topside', category: ProductCategory.BEEF, isRawInput: false, unitWeightKg: 1, unit: SellingUnit.KG, standardCostPerKg: 610, taxCategory: TaxCategory.EXEMPT, active: true, tierPrices: [], butcherySetting: { retailPriceKes: 900, availableInButchery: true } },
      { id: 'prd-3', sku: 'GOAT-WHL', name: 'Goat Carcass Whole', category: ProductCategory.GOAT, isRawInput: false, unitWeightKg: 1, unit: SellingUnit.KG, standardCostPerKg: 580, taxCategory: TaxCategory.EXEMPT, active: true, tierPrices: [], butcherySetting: { retailPriceKes: 850, availableInButchery: true } },
      { id: 'prd-4', sku: 'GOAT-RIB', name: 'Goat Ribs', category: ProductCategory.GOAT, isRawInput: false, unitWeightKg: 1, unit: SellingUnit.KG, standardCostPerKg: 620, taxCategory: TaxCategory.EXEMPT, active: true, tierPrices: [], butcherySetting: { retailPriceKes: 920, availableInButchery: true } },
      { id: 'prd-5', sku: 'CHKN-KIE', name: 'Chicken Kienyeji', category: ProductCategory.CHICKEN, isRawInput: false, unitWeightKg: 1, unit: SellingUnit.KG, standardCostPerKg: 540, taxCategory: TaxCategory.EXEMPT, active: true, tierPrices: [], butcherySetting: { retailPriceKes: 780, availableInButchery: true } },
      { id: 'prd-6', sku: 'CHKN-WNG', name: 'Chicken Wings', category: ProductCategory.CHICKEN, isRawInput: false, unitWeightKg: 1, unit: SellingUnit.KG, standardCostPerKg: 500, taxCategory: TaxCategory.EXEMPT, active: true, tierPrices: [], butcherySetting: { retailPriceKes: 740, availableInButchery: true } },
      { id: 'prd-7', sku: 'FISH-WHL', name: 'Fish Whole', category: ProductCategory.FISH, isRawInput: false, unitWeightKg: 1, unit: SellingUnit.KG, standardCostPerKg: 480, taxCategory: TaxCategory.EXEMPT, active: true, tierPrices: [], butcherySetting: { retailPriceKes: 700, availableInButchery: true } },
    ];
    state.suppliers = [
      { id: 'sup-1', code: 'SUP-001', name: 'Dalamere Estates Ltd', region: 'Nakuru', specialty: 'Beef', phone: '+254711000001', kraPin: null, payableBalanceKes: 0, rating: 4.8, active: true },
      { id: 'sup-2', code: 'SUP-002', name: 'Abdi Goats', region: 'Gilgil', specialty: 'Goat', phone: '+254711000002', kraPin: null, payableBalanceKes: 0, rating: 4.6, active: true },
      { id: 'sup-3', code: 'SUP-003', name: 'Wacynthia Curcus', region: 'Naivasha', specialty: 'Poultry', phone: '+254711000003', kraPin: null, payableBalanceKes: 0, rating: 4.7, active: true },
      { id: 'sup-4', code: 'SUP-004', name: 'Felix Linti', region: 'Kisumu', specialty: 'Fish', phone: '+254711000004', kraPin: null, payableBalanceKes: 0, rating: 4.5, active: true },
    ];
    state.customers = [
      {
        id: 'cust-1',
        code: 'CLT-001',
        name: 'Savannah Hotel',
        tier: CustomerTier.CORPORATE_HOTEL,
        creditTermsDays: 30,
        creditLimitKes: 500000,
        outstandingBalanceKes: 0,
        active: true,
        location: 'Gilgil',
      },
    ];
    state.cashAccounts = [
      { id: 'acc-cash', code: 'CASH-MAIN', name: 'Main Cash Register', accountType: 'CASH', balanceKes: 100000, active: true, createdAt: new Date('2026-12-01T00:00:00Z') },
      { id: 'acc-bank', code: 'BANK-KCB', name: 'KCB Main Bank', accountType: 'BANK', balanceKes: 3500000, active: true, createdAt: new Date('2026-12-01T00:00:00Z') },
      { id: 'acc-lpo', code: 'LPO-BUDGET', name: 'LPO Budget Pool', accountType: 'LPO_BUDGET', balanceKes: 600000, active: true, createdAt: new Date('2026-12-01T00:00:00Z') },
    ];
    state.requisitions = [];
    state.purchaseOrders = [];
    state.grns = [];
    state.grnLines = [];
    state.paymentVouchers = [];
    state.supplierInvoices = [];
    state.supplierPayments = [];
    state.supplierReturns = [];
    state.stockBatches = [];
    state.movements = [];
    state.orders = [];
    state.orderItems = [];
    state.invoices = [];
    state.payments = [];
    state.butcherySales = [];
    state.butcherySaleItems = [];
    state.butcheryDailySales = [];
    state.cashTransactions = [];
    state.financialLedger = [];
    state.glAccounts = [];
    state.glEntries = [];
    state.glLines = [];
    state.sessions = [];
    state.notifs = [];
    state.audits = [];
    state.deliveries = [];

    const br = state.branches[0];
    state.users = [
      { id: 'u-store', name: 'Store Manager', email: 'store@vb.co.ke', phone: '+254700000001', passwordHash: passHash, role: Role.STORE, active: true, branchId: br.id, branch: br },
      { id: 'u-mgr', name: 'Operations Manager', email: 'manager@vb.co.ke', phone: '+254700000002', passwordHash: passHash, role: Role.OPS, active: true, branchId: br.id, branch: br },
      { id: 'u-proc', name: 'Procurement Officer', email: 'proc@vb.co.ke', phone: '+254700000003', passwordHash: passHash, role: Role.PROCUREMENT, active: true, branchId: br.id, branch: br },
      { id: 'u-fin', name: 'Finance Manager', email: 'fin@vb.co.ke', phone: '+254700000004', passwordHash: passHash, role: Role.FINANCE, active: true, branchId: br.id, branch: br },
      { id: 'u-adm', name: 'Director Admin', email: 'admin@vb.co.ke', phone: '+254700000005', passwordHash: passHash, role: Role.ADMIN, active: true, branchId: br.id, branch: br },
      { id: 'u-prod', name: 'Production Lead', email: 'prod@vb.co.ke', phone: '+254700000006', passwordHash: passHash, role: Role.PRODUCTION, active: true, branchId: br.id, branch: br },
      { id: 'u-btch', name: 'Butchery Sales', email: 'butchery@vb.co.ke', phone: '+254700000007', passwordHash: passHash, role: Role.BUTCHERY_SALESPERSON, active: true, branchId: br.id, branch: br },
    ];
  });

  it('executes 7-item 4-supplier combined LPO -> partial/balance same GRN -> invoice mismatch block -> payment voucher + double-entry accounting', async () => {
    const storeAuth = await loginAs('store@vb.co.ke');
    const mgrAuth = await loginAs('manager@vb.co.ke');
    const procAuth = await loginAs('proc@vb.co.ke');
    const finAuth = await loginAs('fin@vb.co.ke');
    const adminAuth = await loginAs('admin@vb.co.ke');

    // A1 & A2: 1 combined Store Requisition with 7 items accepting BOTH kg AND pieces
    const reqRes = await request(app)
      .post('/api/store/requisitions')
      .set('Cookie', storeAuth.cookieHeader)
      .set('x-csrf-token', storeAuth.csrfToken)
      .send({
        title: '7-Item Multi-Supplier Weekly Restock',
        targetBranchId: 'br-glg',
        submitNow: true,
        items: [
          { productId: 'prd-1', requestedKg: 100, requestedPieces: 4, purpose: 'Beef carcass quarters' },
          { productId: 'prd-2', requestedKg: 50, requestedPieces: 5, purpose: 'Topside cuts' },
          { productId: 'prd-3', requestedKg: 60, requestedPieces: 4, purpose: 'Goat whole' },
          { productId: 'prd-4', requestedKg: 30, requestedPieces: 6, purpose: 'Goat ribs' },
          { productId: 'prd-5', requestedKg: 40, requestedPieces: 20, purpose: 'Kienyeji birds' },
          { productId: 'prd-6', requestedKg: 25, requestedPieces: 25, purpose: 'Chicken wings' },
          { productId: 'prd-7', requestedKg: 35, requestedPieces: 35, purpose: 'Whole tilapia' },
        ],
      });
    expect(reqRes.status).toBe(201);
    const reqId = reqRes.body.requisition.id as string;
    expect(reqRes.body.requisition.items).toHaveLength(7);
    expect(reqRes.body.requisition.items[0].requestedPieces).toBe(4);

    // Procurement approves Requisition
    const reqApp = await request(app)
      .post(`/api/store/requisitions/${reqId}/decision`)
      .set('Cookie', procAuth.cookieHeader)
      .set('x-csrf-token', procAuth.csrfToken)
      .send({ decision: 'APPROVED' });
    expect(reqApp.status).toBe(200);

    // C1: 1 Combined LPO with 7 items split across 4 different suppliers
    const poRes = await request(app)
      .post('/api/purchases/orders')
      .set('Cookie', procAuth.cookieHeader)
      .set('x-csrf-token', procAuth.csrfToken)
      .send({
        destinationBranchId: 'br-glg',
        expectedDate: '2027-01-05',
        requisitionId: reqId,
        items: [
          { productId: 'prd-1', supplierId: 'sup-1', orderedKg: 100, orderedPieces: 4, unitCostPerKg: 420 },
          { productId: 'prd-2', supplierId: 'sup-1', orderedKg: 50, orderedPieces: 5, unitCostPerKg: 610 },
          { productId: 'prd-3', supplierId: 'sup-2', orderedKg: 60, orderedPieces: 4, unitCostPerKg: 580 },
          { productId: 'prd-4', supplierId: 'sup-2', orderedKg: 30, orderedPieces: 6, unitCostPerKg: 620 },
          { productId: 'prd-5', supplierId: 'sup-3', orderedKg: 40, orderedPieces: 20, unitCostPerKg: 540 },
          { productId: 'prd-6', supplierId: 'sup-3', orderedKg: 25, orderedPieces: 25, unitCostPerKg: 500 },
          { productId: 'prd-7', supplierId: 'sup-4', orderedKg: 35, orderedPieces: 35, unitCostPerKg: 480 },
        ],
      });
    expect(poRes.status).toBe(201);
    const poId = poRes.body.purchaseOrder.id as string;
    const poItems = poRes.body.purchaseOrder.items as Array<any>;
    expect(poItems).toHaveLength(7);

    // Approvals: Finance -> Ops/Manager -> Director/Admin -> Finance releases
    for (const auth of [finAuth, mgrAuth, adminAuth]) {
      const dec = await request(app)
        .post(`/api/purchases/orders/${poId}/decision`)
        .set('Cookie', auth.cookieHeader)
        .set('x-csrf-token', auth.csrfToken)
        .send({ decision: 'APPROVED' });
      expect(dec.status).toBe(200);
    }
    const relRes = await request(app)
      .post(`/api/purchases/orders/${poId}/release`)
      .set('Cookie', finAuth.cookieHeader)
      .set('x-csrf-token', finAuth.csrfToken)
      .send({});
    expect(relRes.status).toBe(200);

    // C2 & C3: Full LPO shows all 7 items across 4 suppliers; Private print filters strictly to 1 supplier!
    const fullPrint = await request(app)
      .get(`/api/purchases/orders/${poId}/printable`)
      .set('Cookie', procAuth.cookieHeader);
    expect(fullPrint.status).toBe(200);
    expect(fullPrint.body.purchaseOrder.items).toHaveLength(7);
    expect(new Set(fullPrint.body.purchaseOrder.items.map((i: any) => i.supplierId)).size).toBe(4);

    const sup1Private = await request(app)
      .get(`/api/purchases/orders/${poId}/printable?supplierId=sup-1`)
      .set('Cookie', procAuth.cookieHeader);
    expect(sup1Private.status).toBe(200);
    expect(sup1Private.body.purchaseOrder.items).toHaveLength(2);
    expect(sup1Private.body.purchaseOrder.items.every((i: any) => i.supplierId === 'sup-1')).toBe(true);
    expect(sup1Private.body.purchaseOrder.totalKes).toBe(100 * 420 + 50 * 610); // 72,500

    // C4: Send LPO separately per supplier
    for (const sid of ['sup-1', 'sup-2', 'sup-3', 'sup-4']) {
      const sendRes = await request(app)
        .post(`/api/purchases/orders/${poId}/send-to-supplier`)
        .set('Cookie', procAuth.cookieHeader)
        .set('x-csrf-token', procAuth.csrfToken)
        .send({ channel: 'WhatsApp', supplierId: sid });
      expect(sendRes.status).toBe(200);
    }
    expect(state.purchaseOrders[0].supplierDispatches).toHaveLength(4);

    // A3, A4, A6: Store receives Supplier 1 as PARTIAL delivery with custom price/kg & pieces -> gets GRN-0001
    const sup1Items = poItems.filter((i) => i.supplierId === 'sup-1');
    const grn1Res = await request(app)
      .post('/api/purchases/grn')
      .set('Cookie', storeAuth.cookieHeader)
      .set('x-csrf-token', storeAuth.csrfToken)
      .send({
        poId,
        supplierId: 'sup-1',
        coldRoomId: 'cr-glg',
        receivedDate: '2027-01-02',
        deliveryNoteNumber: 'DN-DAL-001',
        condition: 'Chilled Good',
        qualityGrade: 'Prime A',
        qualityPassed: true,
        expiryDate: '2027-01-12',
        isPartialDelivery: true,
        items: [
          {
            poItemId: sup1Items[0].id,
            receivedWeightKg: 60,
            acceptedKg: 60,
            rejectedKg: 0,
            orderedPieces: 4,
            receivedPieces: 2,
            acceptedPieces: 2,
            unitCostPerKg: 420,
          },
          {
            poItemId: sup1Items[1].id,
            receivedWeightKg: 30,
            acceptedKg: 30,
            rejectedKg: 0,
            orderedPieces: 5,
            receivedPieces: 3,
            acceptedPieces: 3,
            unitCostPerKg: 610,
          },
        ],
      });
    expect(grn1Res.status).toBe(201);
    const grn1 = grn1Res.body.grn;
    expect(grn1.grnNumber).toBe('GRN-0001');
    expect(grn1.totalWeightKg).toBe(90);
    expect(grn1.acceptedPieces).toBe(5);
    expect(grn1.totalValueKes).toBe(60 * 420 + 30 * 610); // 43,500
    expect(grn1.isPartialReceive).toBe(true);

    // A6: Supplier 1 delivers remaining balance under SAME GRN-0001
    const balRes = await request(app)
      .post(`/api/purchases/grns/${grn1.id}/receive-balance`)
      .set('Cookie', storeAuth.cookieHeader)
      .set('x-csrf-token', storeAuth.csrfToken)
      .send({
        coldRoomId: 'cr-glg',
        receivedDate: '2027-01-02',
        deliveryNoteNumber: 'DN-DAL-002',
        condition: 'Chilled Good',
        qualityGrade: 'Prime A',
        qualityPassed: true,
        expiryDate: '2027-01-12',
        isPartialDelivery: false,
        items: [
          {
            poItemId: sup1Items[0].id,
            receivedWeightKg: 40,
            acceptedKg: 40,
            rejectedKg: 0,
            orderedPieces: 4,
            receivedPieces: 2,
            acceptedPieces: 2,
            unitCostPerKg: 420,
          },
          {
            poItemId: sup1Items[1].id,
            receivedWeightKg: 20,
            acceptedKg: 20,
            rejectedKg: 0,
            orderedPieces: 5,
            receivedPieces: 2,
            acceptedPieces: 2,
            unitCostPerKg: 610,
          },
        ],
      });
    expect(balRes.status).toBe(200);
    expect(balRes.body.grn.grnNumber).toBe('GRN-0001');
    expect(balRes.body.grn.totalWeightKg).toBe(150);
    expect(balRes.body.grn.acceptedPieces).toBe(9);
    expect(balRes.body.grn.totalValueKes).toBe(72500);
    expect(balRes.body.grn.deliveryHistory).toHaveLength(2);

    // Sequential GRNs for suppliers 2, 3, 4 (GRN-0002, GRN-0003, GRN-0004)
    const grnNumbers: string[] = [grn1.grnNumber];
    for (const sid of ['sup-2', 'sup-3', 'sup-4']) {
      const sItems = poItems.filter((i) => i.supplierId === sid);
      const r = await request(app)
        .post('/api/purchases/grn')
        .set('Cookie', storeAuth.cookieHeader)
        .set('x-csrf-token', storeAuth.csrfToken)
        .send({
          poId,
          supplierId: sid,
          coldRoomId: 'cr-glg',
          receivedDate: '2027-01-02',
          deliveryNoteNumber: `DN-${sid}`,
          condition: 'Fresh',
          qualityGrade: 'Prime A',
          qualityPassed: true,
          expiryDate: '2027-01-12',
          items: sItems.map((it: any) => ({
            poItemId: it.id,
            receivedWeightKg: it.orderedKg,
            acceptedKg: it.orderedKg,
            rejectedKg: 0,
            orderedPieces: it.orderedPieces,
            receivedPieces: it.orderedPieces,
            acceptedPieces: it.orderedPieces,
            unitCostPerKg: it.unitCostPerKg,
          })),
        });
      expect(r.status).toBe(201);
      grnNumbers.push(r.body.grn.grnNumber);
    }
    expect(grnNumbers).toEqual(['GRN-0001', 'GRN-0002', 'GRN-0003', 'GRN-0004']);
    expect(new Set(grnNumbers).size).toBe(4);

    // Store sends GRN-0001 to Procurement
    const sendGrn = await request(app)
      .post(`/api/purchases/grns/${grn1.id}/send-to-procurement`)
      .set('Cookie', storeAuth.cookieHeader)
      .set('x-csrf-token', storeAuth.csrfToken)
      .send({});
    expect(sendGrn.status).toBe(200);

    // A5: Mismatched Supplier Invoice Amount (70,000 vs 72,500) flags mismatch & BLOCKS payment voucher!
    const mismatchRes = await request(app)
      .post(`/api/purchases/grns/${grn1.id}/procurement-decision`)
      .set('Cookie', procAuth.cookieHeader)
      .set('x-csrf-token', procAuth.csrfToken)
      .send({
        decision: 'FLAG_MISMATCH',
        supplierInvoiceRef: 'INV-DAL-700',
        invoiceDate: '2027-01-02',
        invoiceAmountKes: 70000,
        mismatchReason: 'Supplier billed 70,000 instead of 72,500 GRN total',
      });
    expect(mismatchRes.status).toBe(200);
    expect(mismatchRes.body.grn.invoiceMismatchFlag).toBe(true);

    const blockedVoucher = await request(app)
      .post('/api/purchases/vouchers')
      .set('Cookie', finAuth.cookieHeader)
      .set('x-csrf-token', finAuth.csrfToken)
      .send({ grnId: grn1.id, amountKes: 72500, paymentMethod: 'BANK', voucherDate: '2027-01-02' });
    expect(blockedVoucher.status).toBe(409);
    expect(blockedVoucher.body.error.code).toBe('INVOICE_MISMATCH_BLOCKED');

    // Resolve mismatch with exact matched total 72,500 -> voucher -> Admin approve -> Print -> Pay
    const resolved = await request(app)
      .post(`/api/purchases/grns/${grn1.id}/resolve-mismatch`)
      .set('Cookie', procAuth.cookieHeader)
      .set('x-csrf-token', procAuth.csrfToken)
      .send({
        supplierInvoiceRef: 'INV-DAL-725',
        invoiceDate: '2027-01-02',
        invoiceAmountKes: 72500,
        resolutionNote: 'Supplier sent corrected invoice for KSh 72,500',
        approveNow: true,
      });
    expect(resolved.status).toBe(200);
    expect(resolved.body.grn.invoiceMismatchFlag).toBe(false);

    const vRes = await request(app)
      .post('/api/purchases/vouchers')
      .set('Cookie', finAuth.cookieHeader)
      .set('x-csrf-token', finAuth.csrfToken)
      .send({ grnId: grn1.id, amountKes: 72500, paymentMethod: 'BANK', voucherDate: '2027-01-02' });
    expect(vRes.status).toBe(201);
    const vId = vRes.body.voucher.id as string;

    const vApp = await request(app)
      .post(`/api/purchases/vouchers/${vId}/decision`)
      .set('Cookie', adminAuth.cookieHeader)
      .set('x-csrf-token', adminAuth.csrfToken)
      .send({ decision: 'APPROVED' });
    expect(vApp.status).toBe(200);

    const vPrint = await request(app)
      .post(`/api/purchases/vouchers/${vId}/print`)
      .set('Cookie', finAuth.cookieHeader)
      .set('x-csrf-token', finAuth.csrfToken)
      .send({});
    expect(vPrint.status).toBe(200);

    const vPay = await request(app)
      .post(`/api/purchases/vouchers/${vId}/pay`)
      .set('Cookie', finAuth.cookieHeader)
      .set('x-csrf-token', finAuth.csrfToken)
      .send({
        amountKes: 72500,
        paymentDate: '2027-01-02',
        paymentMethod: 'BANK',
        paymentReference: 'KCB-DAL-72500',
      });
    expect(vPay.status).toBe(201);
    expect(vPay.body.voucher.status).toBe(PaymentVoucherStatus.PAID);

    // Purchase Statement lists all 4 suppliers cleanly
    const poStmt = await request(app)
      .get(`/api/purchases/orders/${poId}/statement`)
      .set('Cookie', finAuth.cookieHeader);
    expect(poStmt.status).toBe(200);
    expect(poStmt.body.suppliersBreakdown).toHaveLength(4);
    const sup1Row = poStmt.body.suppliersBreakdown.find((r: any) => r.supplierId === 'sup-1');
    expect(sup1Row.deliveredValueKes).toBe(72500);
    expect(sup1Row.paidKes).toBe(72500);
    expect(sup1Row.balanceKes).toBe(0);
  });

  it('enforces non-negative stock/pieces, executes Personal Use, Butchery->Store->Order, Butchery->Production, Monthly Item Profit & Balanced Trial Balance', async () => {
    const storeAuth = await loginAs('store@vb.co.ke');
    const finAuth = await loginAs('fin@vb.co.ke');
    const prodAuth = await loginAs('prod@vb.co.ke');
    const btchAuth = await loginAs('butchery@vb.co.ke');
    const mgrAuth = await loginAs('manager@vb.co.ke');

    // Seed Store stock batch from a GRN of 100kg Beef Carcass @ 420/kg (42,000 cost) with 4 pieces
    state.stockBatches = [
      {
        id: 'bat-store-beef',
        batchCode: 'GRN-0001-L1',
        productId: 'prd-1',
        branchId: 'br-glg',
        coldRoomId: 'cr-glg',
        initialKg: 100,
        remainingKg: 100,
        reservedKg: 0,
        initialPieces: 4,
        remainingPieces: 4,
        reservedPieces: 0,
        unitCostPerKg: 420,
        locationStage: 'STORE',
        expiryDate: new Date('2027-01-12'),
        receivedDate: new Date('2027-01-02'),
        receivedAt: new Date('2027-01-02'),
      },
      {
        id: 'bat-btch-beef',
        batchCode: 'BTCH-MAIN-01',
        productId: 'prd-1',
        branchId: 'br-glg',
        coldRoomId: 'cr-glg',
        initialKg: 50,
        remainingKg: 50,
        reservedKg: 0,
        initialPieces: 5,
        remainingPieces: 5,
        reservedPieces: 0,
        unitCostPerKg: 420,
        locationStage: 'BUTCHERY',
        expiryDate: new Date('2027-01-12'),
        receivedDate: new Date('2027-01-02'),
        receivedAt: new Date('2027-01-02'),
      },
    ];

    state.grns = [
      {
        id: 'grn-seed-1',
        grnNumber: 'GRN-0001',
        poId: 'po-seed-1',
        supplierId: 'sup-1',
        coldRoomId: 'cr-glg',
        receivedDate: new Date('2027-01-02T09:00:00Z'),
        receivedAt: new Date('2027-01-02T09:00:00Z'),
        totalWeightKg: 100,
        totalValueKes: 42000,
        paidKes: 0,
        grnStatus: GrnWorkflowStatus.PROCUREMENT_APPROVED,
      },
    ];
    state.purchaseOrders = [
      {
        id: 'po-seed-1',
        poNumber: 'VB-PO-2026-0195',
        supplierId: 'sup-1',
        destinationBranchId: 'br-glg',
        items: [{ id: 'poi-seed-1', productId: 'prd-1', supplierId: 'sup-1', orderedKg: 100, receivedKg: 100, unitCostPerKg: 420, lineTotalKes: 42000 }],
      },
    ];
    state.grnLines = [
      {
        id: 'grnl-seed-1',
        grnId: 'grn-seed-1',
        poItemId: 'poi-seed-1',
        productId: 'prd-1',
        orderedKg: 100,
        receivedKg: 100,
        acceptedKg: 100,
        unitCostPerKg: 420,
        lineValueKes: 42000,
      },
    ];

    // B1 & B4: Personal Use deducts stock immediately & rejects over-deduction (never goes negative)
    const puRes = await request(app)
      .post('/api/store/movements/personal-use')
      .set('Cookie', storeAuth.cookieHeader)
      .set('x-csrf-token', storeAuth.csrfToken)
      .send({
        batchId: 'bat-store-beef',
        quantityKg: 5,
        pieces: 1,
        recipientName: 'James Mwangi',
        reason: 'Staff director kitchen sample',
      });
    expect(puRes.status).toBe(201);
    expect(puRes.body.movement.movementType).toBe(StoreMovementType.PERSONAL_USE);
    expect(state.stockBatches[0].remainingKg).toBe(95);
    expect(state.stockBatches[0].remainingPieces).toBe(3);

    const negStockRes = await request(app)
      .post('/api/store/movements/personal-use')
      .set('Cookie', storeAuth.cookieHeader)
      .set('x-csrf-token', storeAuth.csrfToken)
      .send({
        batchId: 'bat-store-beef',
        quantityKg: 500,
        pieces: 0,
        recipientName: 'Invalid Overdraw',
        reason: 'Should fail safely',
      });
    expect(negStockRes.status).toBe(409);
    expect(state.stockBatches[0].remainingKg).toBe(95);

    const negPiecesRes = await request(app)
      .post('/api/store/movements/personal-use')
      .set('Cookie', storeAuth.cookieHeader)
      .set('x-csrf-token', storeAuth.csrfToken)
      .send({
        batchId: 'bat-store-beef',
        quantityKg: 1,
        pieces: 10,
        recipientName: 'Invalid Pieces',
        reason: 'Exceeds pieces',
      });
    expect(negPiecesRes.status).toBe(409);
    expect(state.stockBatches[0].remainingPieces).toBe(3);

    // Create an Open Client Order: 20 kg Beef Carcass @ 650/kg (13,000 Revenue)
    const ordRes = await request(app)
      .post('/api/orders')
      .set('Cookie', mgrAuth.cookieHeader)
      .set('x-csrf-token', mgrAuth.csrfToken)
      .send({
        customerId: 'cust-1',
        branchId: 'br-glg',
        deliveryDate: '2027-01-03',
        paymentMode: PaymentMode.CREDIT,
        lines: [{ productId: 'prd-1', quantityUnits: 20, unitPriceKes: 650 }],
      });
    expect(ordRes.status).toBe(201);
    const orderId = ordRes.body.order.id as string;

    // Simulate COGS on sold order lines (or full dispatch cost of 20 * 420 = 8,400)
    state.orders[0].actualCogsKes = 8400;

    // Record Customer Payment (partial 5,000 via M-Pesa)
    const payRes = await request(app)
      .post('/api/payments')
      .set('Cookie', finAuth.cookieHeader)
      .set('x-csrf-token', finAuth.csrfToken)
      .send({
        customerId: 'cust-1',
        orderId,
        amountKes: 5000,
        method: PaymentMode.MPESA,
        referenceCode: 'TX-SAV-5000',
      });
    expect(payRes.status).toBe(201);

    // B2: Butchery -> Store -> Confirm Receipt -> Release against Order
    const b2sRes = await request(app)
      .post('/api/store/movements/from-butchery')
      .set('Cookie', btchAuth.cookieHeader)
      .set('x-csrf-token', btchAuth.csrfToken)
      .send({
        batchId: 'bat-btch-beef',
        destination: 'STORE',
        quantityKg: 20,
        pieces: 2,
        toColdRoomId: 'cr-glg',
        targetOrderId: orderId,
        purposeCategory: 'CLIENT_ORDER_FULFILLMENT',
      });
    expect(b2sRes.status).toBe(201);
    const b2sId = b2sRes.body.movement.id as string;
    expect(state.stockBatches[1].remainingKg).toBe(30);
    expect(state.stockBatches[1].remainingPieces).toBe(3);

    const storeRecvRes = await request(app)
      .post(`/api/store/movements/${b2sId}/receive`)
      .set('Cookie', storeAuth.cookieHeader)
      .set('x-csrf-token', storeAuth.csrfToken)
      .send({ toColdRoomId: 'cr-glg' });
    expect(storeRecvRes.status).toBe(200);

    const releaseOrderRes = await request(app)
      .post(`/api/store/movements/${b2sId}/release-to-order`)
      .set('Cookie', storeAuth.cookieHeader)
      .set('x-csrf-token', storeAuth.csrfToken)
      .send({ targetOrderId: orderId, notes: 'Fulfilled Savannah Hotel order' });
    expect(releaseOrderRes.status).toBe(200);
    expect(releaseOrderRes.body.dispatchMovement.movementType).toBe(StoreMovementType.STORE_TO_ORDER);

    // B3: Butchery -> Production -> Production confirms receipt
    const b2pRes = await request(app)
      .post('/api/store/movements/from-butchery')
      .set('Cookie', btchAuth.cookieHeader)
      .set('x-csrf-token', btchAuth.csrfToken)
      .send({
        batchId: 'bat-btch-beef',
        destination: 'PRODUCTION',
        quantityKg: 10,
        pieces: 1,
        purposeCategory: 'PROCESSING',
      });
    expect(b2pRes.status).toBe(201);
    const b2pId = b2pRes.body.movement.id as string;

    const prodRecvRes = await request(app)
      .post(`/api/store/movements/${b2pId}/receive`)
      .set('Cookie', prodAuth.cookieHeader)
      .set('x-csrf-token', prodAuth.csrfToken)
      .send({ notes: 'Production confirmed butcher cuts' });
    expect(prodRecvRes.status).toBe(200);
    expect(state.stockBatches[1].remainingKg).toBe(20);
    expect(state.stockBatches[1].remainingPieces).toBe(2);

    // Retail POS sale of 10 kg Beef Carcass @ 650 (6,500 Revenue, 4,200 COGS -> 2,300 profit)
    const posRes = await request(app)
      .post('/api/butchery/sales')
      .set('Cookie', btchAuth.cookieHeader)
      .set('x-csrf-token', btchAuth.csrfToken)
      .send({
        clientReceiptId: 'POS-TEST-001',
        branchId: 'br-glg',
        paymentMethod: ButcheryPaymentMethod.CASH,
        cashKes: 6500,
        syncState: ButcherySaleSyncState.SYNCED_LIVE,
        items: [{ productId: 'prd-1', quantity: 10, scaleMeasured: true }],
      });
    expect([200, 201]).toContain(posRes.status);

    // D2: Monthly Item Profit uses COGS of actually sold goods ONLY (not full 42,000 purchase!)
    const profRes = await request(app)
      .get('/api/finance/monthly-item-profit?from=2027-01-01&to=2027-01-31')
      .set('Cookie', finAuth.cookieHeader);
    expect(profRes.status).toBe(200);
    const beefRow = profRes.body.items.find((r: any) => r.productId === 'prd-1');
    expect(beefRow).toBeTruthy();
    expect(beefRow.kgBought).toBe(100);
    expect(beefRow.originalCostKes).toBe(42000);
    expect(beefRow.kgSold).toBe(30); // 20 wholesale + 10 retail
    expect(beefRow.salesRevenueKes).toBe(19500);
    expect(beefRow.cogsOfSoldGoodsKes).toBe(12600); // 30 kg * 420
    expect(beefRow.profitKes).toBe(6900); // 19,500 - 12,600 (strictly sold goods!)

    // D3, D4, D5: Double-Entry Accounting Books + Trial Balance (Debits === Credits)
    const booksRes = await request(app)
      .get('/api/finance/accounting-books?from=2027-01-01&to=2027-01-31&sync=1')
      .set('Cookie', finAuth.cookieHeader);
    expect(booksRes.status).toBe(200);
    expect(booksRes.body.trialBalance.totals.balanced).toBe(true);
    expect(booksRes.body.trialBalance.totals.closingDebitsKes).toBeGreaterThan(0);
    expect(booksRes.body.trialBalance.totals.closingDebitsKes).toBe(
      booksRes.body.trialBalance.totals.closingCreditsKes
    );
    expect(booksRes.body.generalLedger.length).toBeGreaterThan(0);
    expect(booksRes.body.generalLedger.every((e: any) => e.totalDebitKes === e.totalCreditKes)).toBe(true);
    expect(booksRes.body.salesDaybook.rows.length).toBeGreaterThan(0);
    expect(booksRes.body.purchaseDaybook.rows.length).toBeGreaterThan(0);
    expect(booksRes.body.cashBookReceipts.rows.length).toBeGreaterThan(0);
    expect(booksRes.body.accountsReceivable.listing.some((c: any) => c.customerId === 'cust-1')).toBe(true);
    expect(booksRes.body.accountsPayable.listing.some((s: any) => s.supplierId === 'sup-1')).toBe(true);
  });

  it('gives Store Manager rights to return spoilt or bad goods to the supplier on arrival while keeping zero stock and zero payable', async () => {
    const storeAuth = await loginAs('store@vb.co.ke');
    const procAuth = await loginAs('proc@vb.co.ke');
    const mgrAuth = await loginAs('manager@vb.co.ke');
    const finAuth = await loginAs('fin@vb.co.ke');
    const adminAuth = await loginAs('admin@vb.co.ke');

    state.purchaseOrders = [
      {
        id: 'po-spoil-1',
        poNumber: 'VB-PO-2027-0301',
        supplierId: 'sup-1',
        destinationBranchId: 'br-glg',
        requisitionId: 'req-spoil-1',
        expectedDate: new Date('2027-01-05'),
        createdById: 'u-proc',
        createdByName: 'Procurement Officer',
        workflowStatus: LpoWorkflowStatus.SENT_TO_SUPPLIER,
        status: PurchaseOrderStatus.APPROVED,
        docStatus: DocumentStatus.COMPLETED,
        sentToSupplierAt: new Date(),
        createdAt: new Date('2027-01-02T08:00:00Z'),
        updatedAt: new Date('2027-01-02T08:00:00Z'),
        totalKes: 500 * 100 + 610 * 40,
        paidKes: 0,
        items: [
          {
            id: 'poi-sp-1',
            productId: 'prd-1',
            supplierId: 'sup-1',
            orderedKg: 100,
            receivedKg: 0,
            orderedPieces: 4,
            receivedPieces: 0,
            unitCostPerKg: 500,
            lineTotalKes: 50000,
          },
          {
            id: 'poi-sp-2',
            productId: 'prd-2',
            supplierId: 'sup-1',
            orderedKg: 40,
            receivedKg: 0,
            orderedPieces: 4,
            receivedPieces: 0,
            unitCostPerKg: 610,
            lineTotalKes: 24400,
          },
        ],
      },
    ];

    // Non-Store roles (Procurement, Manager, Finance, Admin) are strictly forbidden (403)
    for (const otherAuth of [procAuth, mgrAuth, finAuth, adminAuth]) {
      const denied = await request(app)
        .post('/api/purchases/supplier-returns')
        .set('Cookie', otherAuth.cookieHeader)
        .set('x-csrf-token', otherAuth.csrfToken)
        .send({
          poId: 'po-spoil-1',
          inspectionReason: SupplierReturnReason.SPOILT_BAD,
          conditionNotes: 'Off odour detected on truck arrival',
          items: [{ productId: 'prd-1', poItemId: 'poi-sp-1', returnedKg: 100, returnedPieces: 4 }],
        });
      expect(denied.status).toBe(403);
    }

    // 1. Store Manager rejects entire spoilt batch of prd-1 (100 kg) straight back to supplier on arrival
    const retFull = await request(app)
      .post('/api/purchases/supplier-returns')
      .set('Cookie', storeAuth.cookieHeader)
      .set('x-csrf-token', storeAuth.csrfToken)
      .send({
        poId: 'po-spoil-1',
        supplierId: 'sup-1',
        returnDate: '2027-01-02',
        deliveryNoteNumber: 'DN-SPOIL-99',
        tempAtInspectionC: 11.4,
        inspectionReason: SupplierReturnReason.SPOILT_BAD,
        conditionNotes: 'Strong putrid smell and warm surface temp (11.4C); turned away at receiving bay.',
        items: [
          {
            poItemId: 'poi-sp-1',
            productId: 'prd-1',
            returnedKg: 100,
            returnedPieces: 4,
            unitCostPerKg: 500,
            itemConditionNote: 'Spoilt beef carcass quarters',
          },
        ],
      });
    expect(retFull.status).toBe(201);
    expect(retFull.body.supplierReturn.returnNumber).toBe('RTS-2027-0001');
    expect(retFull.body.supplierReturn.totalReturnedKg).toBe(100);
    expect(retFull.body.supplierReturn.totalReturnedPieces).toBe(4);

    // Zero cold-room stock created & zero payable added for the returned spoilt meat!
    expect(state.stockBatches).toHaveLength(0);
    expect(state.grns).toHaveLength(0);
    expect(state.suppliers[0].payableBalanceKes).toBe(0);
    expect(state.purchaseOrders[0].workflowStatus).toBe(LpoWorkflowStatus.SENT_TO_SUPPLIER);

    // Procurement, Ops Manager, Finance & Admin all receive arrival rejection alerts
    const notifRoles = new Set(state.notifs.map((n) => n.targetRole));
    expect(notifRoles.has(Role.PROCUREMENT)).toBe(true);
    expect(notifRoles.has(Role.OPS)).toBe(true);
    expect(notifRoles.has(Role.FINANCE)).toBe(true);
    expect(notifRoles.has(Role.ADMIN)).toBe(true);

    // 2. Partial intake on clean prd-2 (30 kg accepted, 10 kg rejected) automatically logs RTS-2027-0002 & stocks ONLY 30 kg
    const partialGrn = await request(app)
      .post('/api/purchases/grn')
      .set('Cookie', storeAuth.cookieHeader)
      .set('x-csrf-token', storeAuth.csrfToken)
      .send({
        poId: 'po-spoil-1',
        supplierId: 'sup-1',
        coldRoomId: 'cr-glg',
        receivedDate: '2027-01-02',
        deliveryNoteNumber: 'DN-CLEAN-02',
        condition: 'Partial Trim / Damage',
        conditionNotes: '10 kg topside bruised & discoloured on arrival, returned with driver',
        tempAtIntakeC: 2.1,
        qualityGrade: 'Prime A',
        qualityPassed: true,
        expiryDate: '2027-01-12',
        rejectionReason: SupplierReturnReason.CONTAMINATED_DAMAGED,
        items: [
          {
            poItemId: 'poi-sp-2',
            receivedWeightKg: 40,
            acceptedKg: 30,
            rejectedKg: 10,
            orderedPieces: 4,
            receivedPieces: 4,
            acceptedPieces: 3,
            rejectedPieces: 1,
            unitCostPerKg: 610,
          },
        ],
      });
    expect(partialGrn.status).toBe(201);
    expect(partialGrn.body.grn.totalValueKes).toBe(30 * 610);
    expect(partialGrn.body.supplierReturn).toBeTruthy();
    expect(partialGrn.body.supplierReturn.returnNumber).toBe('RTS-2027-0002');
    expect(partialGrn.body.supplierReturn.totalReturnedKg).toBe(10);
    expect(state.stockBatches).toHaveLength(1);
    expect(state.stockBatches[0].remainingKg).toBe(30);
    expect(state.suppliers[0].payableBalanceKes).toBe(30 * 610);

    // Return list & PO statement reflect both return notes accurately
    const listRes = await request(app)
      .get('/api/purchases/supplier-returns')
      .set('Cookie', storeAuth.cookieHeader);
    expect(listRes.status).toBe(200);
    expect(listRes.body.supplierReturns).toHaveLength(2);

    const stmtRes = await request(app)
      .get('/api/purchases/orders/po-spoil-1/statement')
      .set('Cookie', procAuth.cookieHeader);
    expect(stmtRes.status).toBe(200);
    expect(stmtRes.body.summary.returnCount).toBe(2);
    expect(stmtRes.body.summary.returnedToSupplierKg).toBe(110);
    expect(stmtRes.body.supplierReturns).toHaveLength(2);
  });
});

