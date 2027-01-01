import {
  DocumentStatus,
  GrnWorkflowStatus,
  InvoiceWorkflowStatus,
  LpoWorkflowStatus,
  PaymentVoucherStatus,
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
  recordedById: string | null;
  qualityPassed: boolean;
  qualityGrade: string;
  tempAtIntakeC: number;
  totalWeightKg: number;
  orderedKgSnapshot: number;
  acceptedKg: number;
  rejectedKg: number;
  totalValueKes: number;
  batchCode: string;
  expiryDate: Date;
  receivedDate: Date;
  deliveryNoteNumber: string;
  condition: string;
  conditionNotes: string | null;
  grnStatus: GrnWorkflowStatus;
  sentToProcurementAt: Date | null;
  sentToProcurementById: string | null;
  sentToProcurementByName: string | null;
  procurementCheckedById: string | null;
  procurementCheckedByName: string | null;
  procurementCheckedAt: Date | null;
  procurementReturnReason: string | null;
  procurementApprovalNote: string | null;
  linkedSupplierInvoiceRef: string | null;
  linkedSupplierInvoiceDate: Date | null;
  linkedSupplierInvoiceKes: number | null;
  stockPostedAt: Date | null;
  stockBatchId: string | null;
  printCount: number;
  lastPrintedAt: Date | null;
  lastPrintedByName: string | null;
  receivedAt: Date;
}

interface MockVoucher {
  id: string;
  voucherNumber: string;
  status: PaymentVoucherStatus;
  voucherDate: Date;
  amountKes: number;
  acceptedGoodsKes: number;
  amountInWords: string;
  paymentMethod: string;
  notes: string | null;
  preparedById: string;
  preparedByName: string;
  preparedAt: Date;
  approvedById: string | null;
  approvedByName: string | null;
  approvedAt: Date | null;
  rejectedById: string | null;
  rejectedByName: string | null;
  rejectedAt: Date | null;
  rejectionReason: string | null;
  printCount: number;
  firstPrintedAt: Date | null;
  firstPrintedByName: string | null;
  lastPrintedAt: Date | null;
  lastPrintedByName: string | null;
  paidAmountKes: number | null;
  paymentDate: Date | null;
  paymentReference: string | null;
  paidById: string | null;
  paidByName: string | null;
  paidAt: Date | null;
  poId: string;
  grnId: string;
  supplierId: string;
  supplierInvoiceId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const { state } = vi.hoisted(() => ({
  state: {
    grnLines: [] as Array<Record<string, unknown>>,
    storeMovements: [] as Array<Record<string, unknown>>,
    suppliers: [] as MockSupplier[],
    purchaseOrders: [] as MockPo[],
    grns: [] as MockGrn[],
    vouchers: [] as MockVoucher[],
    payments: [] as Array<Record<string, unknown>>,
    supplierInvoices: [] as Array<Record<string, unknown>>,
    stockBatches: [] as Array<Record<string, unknown>>,
    cashAccounts: [] as Array<Record<string, unknown>>,
    ledgerEntries: [] as Array<Record<string, unknown>>,
    requisitions: [] as Array<Record<string, unknown>>,
    users: [] as Array<Record<string, unknown>>,
    sessions: [] as Array<Record<string, unknown>>,
    audits: [] as Array<Record<string, unknown>>,
    notifs: [] as Array<Record<string, unknown>>,
    coldRooms: [] as Array<Record<string, unknown>>,
    products: [] as Array<Record<string, unknown>>,
    priceHistory: [] as Array<Record<string, unknown>>,
    orderItems: [] as Array<Record<string, unknown>>,
    butcherySaleItems: [] as Array<Record<string, unknown>>,
    customerSpecialPrices: [] as Array<Record<string, unknown>>,
  },
}));

function applyNumericUpdate(target: Record<string, unknown>, data: Record<string, unknown>) {
  for (const [key, val] of Object.entries(data)) {
    if (val && typeof val === 'object' && 'increment' in val) {
      target[key] = Number(target[key] ?? 0) + Number((val as { increment: number }).increment);
    } else {
      target[key] = val;
    }
  }
}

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
      findUniqueOrThrow: vi.fn(async ({ where }: { where: { id: string } }) => {
        const cr = state.coldRooms.find((r) => r.id === where.id);
        if (!cr) throw new Error('ColdRoom not found');
        return cr;
      }),
    },
    staffUser: {
      findUnique: vi.fn(async ({ where }: { where: { id?: string; email?: string } }) =>
        state.users.find((u) => (where.id && u.id === where.id) || (where.email && u.email === where.email)) ?? null
      ),
      findFirst: vi.fn(async ({ where }: { where?: { OR?: Array<{ username?: { equals?: string }; email?: string }> } }) => {
        const or = where?.OR ?? [];
        for (const clause of or) {
          if (clause.username?.equals) {
            const target = clause.username.equals.toLowerCase();
            const found = state.users.find((u) => String(u.username ?? '').toLowerCase() === target);
            if (found) return found;
          }
          if (clause.email) {
            const target = clause.email.toLowerCase();
            const found = state.users.find((u) => String(u.email ?? '').toLowerCase() === target);
            if (found) return found;
          }
        }
        return null;
      }),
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
    financialPeriod: { findFirst: vi.fn(async () => null) },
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
      count: vi.fn(async () => state.requisitions.length),
      findMany: vi.fn(async ({ where }: { where?: { id?: { in?: string[] } } } = {}) => {
        const ids = where?.id?.in;
        return ids
          ? state.requisitions.filter((r) => ids.includes(String(r.id)))
          : state.requisitions;
      }),
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
        state.requisitions.find((r) => r.id === where.id) ?? null
      ),
      findUniqueOrThrow: vi.fn(async ({ where }: { where: { id: string } }) => {
        const r = state.requisitions.find((x) => x.id === where.id);
        if (!r) throw new Error('StockRequisition not found');
        return r;
      }),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const reqId = `req-${state.requisitions.length + 1}`;
        const rawItems = ((data.items as { create?: Array<Record<string, unknown>> })?.create ?? []).map(
          (it, idx) => ({
            id: `reqi-${state.requisitions.length + 1}-${idx + 1}`,
            requisitionId: reqId,
            ...it,
          })
        );
        const created = {
          id: reqId,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
          items: rawItems,
        };
        state.requisitions.push(created);
        return created;
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const r = state.requisitions.find((x) => x.id === where.id)!;
        Object.assign(r, data, { updatedAt: new Date() });
        return r;
      }),
      updateMany: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        for (const r of state.requisitions) {
          if (r.id === where.id) Object.assign(r, data);
        }
        return { count: 1 };
      }),
    },
    stockRequisitionItem: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const parent = state.requisitions.find((r) => r.id === data.requisitionId);
        const items = (parent?.items as Array<Record<string, unknown>>) ?? [];
        const line = { id: `reqi-${items.length + 1}`, ...data };
        items.push(line);
        if (parent) parent.items = items;
        return line;
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        for (const r of state.requisitions) {
          const items = (r.items as Array<Record<string, unknown>>) ?? [];
          const found = items.find((i) => i.id === where.id);
          if (found) {
            Object.assign(found, data);
            return found;
          }
        }
        return null;
      }),
    },
    purchaseOrder: {
      count: vi.fn(async () => state.purchaseOrders.length),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const poId = `po-${state.purchaseOrders.length + 1}`;
        const rawItems = ((data.items as { create?: Array<Record<string, unknown>> })?.create ?? []).map(
          (it, idx) => ({
            id: `poi-${state.purchaseOrders.length + 1}-${idx + 1}`,
            receivedKg: 0,
            ...it,
          })
        );
        const po: MockPo = {
          id: poId,
          requisitionId: (data.requisitionId as string | null) ?? null,
          paidKes: 0,
          rejectionReason: null,
          sentToSupplierAt: null,
          sentToSupplierBy: null,
          supplierDispatchChannel: null,
          financeApprovedAt: null,
          shortClosedAt: null,
          shortClosedByName: null,
          shortCloseReason: null,
          notes: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...(data as Partial<MockPo>),
          items: rawItems as unknown as MockPoItem[],
        } as MockPo;
        state.purchaseOrders.push(po);
        return po;
      }),
      findMany: vi.fn(async () =>
        state.purchaseOrders.map((p) => ({
          ...p,
          supplier: state.suppliers.find((s) => s.id === p.supplierId)!,
          destinationBranch: { id: 'br-hq', code: 'NKR-HQ', name: 'Nakuru HQ', city: 'Nakuru' },
          items: p.items.map((i) => ({
            ...i,
            product: state.products.find((pr) => pr.id === i.productId) ?? {
              id: i.productId,
              sku: 'SKU-BEEF',
              name: 'Beef Carcass',
              category: 'BEEF',
              unit: 'KG',
            },
          })),
          grns: state.grns.filter((g) => g.poId === p.id),
          paymentVouchers: state.vouchers.filter((v) => v.poId === p.id),
          payments: state.payments.filter((pay) => pay.poId === p.id),
        }))
      ),
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
        const po = state.purchaseOrders.find((p) => p.id === where.id);
        if (!po) return null;
        return {
          ...po,
          supplier: state.suppliers.find((s) => s.id === po.supplierId)!,
          destinationBranch: { id: 'br-hq', code: 'NKR-HQ', name: 'Nakuru HQ', city: 'Nakuru' },
          items: po.items.map((i) => ({
            ...i,
            product: state.products.find((pr) => pr.id === i.productId) ?? {
              id: i.productId,
              sku: 'SKU-BEEF',
              name: 'Beef Carcass',
              category: 'BEEF',
              unit: 'KG',
            },
          })),
        };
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
    goodsReceivedNoteLine: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const ln = { id: `grnl-${state.grnLines.length + 1}`, ...data };
        state.grnLines.push(ln);
        return ln;
      }),
    },
    storeMovement: {
      count: vi.fn(async () => state.storeMovements.length),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const mov = { id: `mov-${state.storeMovements.length + 1}`, ...data };
        state.storeMovements.push(mov);
        return mov;
      }),
    },
    goodsReceivedNote: {
      findMany: vi.fn(async ({ where }: { where?: { poId?: string } } = {}) =>
        (where?.poId ? state.grns.filter((g) => g.poId === where.poId) : state.grns).map((g) => ({
          ...g,
          lines: state.grnLines
            .filter((ln) => ln.grnId === g.id)
            .map((ln) => ({
              ...ln,
              product: state.products.find((pr) => pr.id === ln.productId) ?? null,
            })),
          po: state.purchaseOrders.find((p) => p.id === g.poId)!,
          supplier: state.suppliers.find((s) => s.id === g.supplierId)!,
          coldRoom: state.coldRooms.find((r) => r.id === g.coldRoomId) ?? { id: g.coldRoomId, name: 'Gilgil Main Cold Room' },
        }))
      ),
      findUniqueOrThrow: vi.fn(async ({ where }: { where: { id: string } }) => {
        const g = state.grns.find((x) => x.id === where.id);
        if (!g) throw new Error('GRN not found');
        return {
          ...g,
          po: state.purchaseOrders.find((p) => p.id === g.poId)!,
          supplier: state.suppliers.find((s) => s.id === g.supplierId)!,
        };
      }),
      count: vi.fn(async () => state.grns.length),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const grn: MockGrn = {
          id: `grn-${state.grns.length + 1}`,
          receivedAt: new Date(),
          printCount: 0,
          ...(data as Partial<MockGrn>),
        } as MockGrn;
        state.grns.push(grn);
        return grn;
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const g = state.grns.find((x) => x.id === where.id)!;
        applyNumericUpdate(g as unknown as Record<string, unknown>, data);
        return g;
      }),
    },
    supplierInvoice: {
      findMany: vi.fn(async () => state.supplierInvoices),
      findFirst: vi.fn(async ({ where }: { where: { poId?: string; supplierInvoiceRef?: string } }) =>
        state.supplierInvoices.find(
          (i) =>
            (!where.poId || i.poId === where.poId) &&
            (!where.supplierInvoiceRef || i.supplierInvoiceRef === where.supplierInvoiceRef)
        ) ?? null
      ),
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
        state.supplierInvoices.find((i) => i.id === where.id) ?? null
      ),
      count: vi.fn(async () => state.supplierInvoices.length),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const inv = { id: `sinv-${state.supplierInvoices.length + 1}`, paidKes: 0, ...data };
        state.supplierInvoices.push(inv);
        return inv;
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const inv = state.supplierInvoices.find((i) => i.id === where.id)!;
        Object.assign(inv, data);
        return inv;
      }),
    },
    paymentVoucher: {
      findMany: vi.fn(async ({ where }: { where?: { grnId?: string; poId?: string } } = {}) =>
        state.vouchers.filter((v) => {
          if (where?.grnId && v.grnId !== where.grnId) return false;
          if (where?.poId && v.poId !== where.poId) return false;
          return true;
        })
      ),
      findUniqueOrThrow: vi.fn(async ({ where }: { where: { id: string } }) => {
        const v = state.vouchers.find((x) => x.id === where.id);
        if (!v) throw new Error('PaymentVoucher not found');
        return {
          ...v,
          po: state.purchaseOrders.find((p) => p.id === v.poId)!,
          grn: state.grns.find((g) => g.id === v.grnId)!,
          supplier: state.suppliers.find((s) => s.id === v.supplierId)!,
        };
      }),
      count: vi.fn(async () => state.vouchers.length),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const pv: MockVoucher = {
          id: `pv-${state.vouchers.length + 1}`,
          status: PaymentVoucherStatus.PENDING_ADMIN_APPROVAL,
          printCount: 0,
          firstPrintedAt: null,
          firstPrintedByName: null,
          lastPrintedAt: null,
          lastPrintedByName: null,
          approvedById: null,
          approvedByName: null,
          approvedAt: null,
          rejectedById: null,
          rejectedByName: null,
          rejectedAt: null,
          rejectionReason: null,
          paidAmountKes: null,
          paymentDate: null,
          paymentReference: null,
          paidById: null,
          paidByName: null,
          paidAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...(data as Partial<MockVoucher>),
        } as MockVoucher;
        state.vouchers.push(pv);
        return pv;
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const pv = state.vouchers.find((x) => x.id === where.id)!;
        applyNumericUpdate(pv as unknown as Record<string, unknown>, data);
        return pv;
      }),
    },
    supplierPayment: {
      findMany: vi.fn(async () => state.payments),
      count: vi.fn(async () => state.payments.length),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const pay = { id: `spay-${state.payments.length + 1}`, createdAt: new Date(), ...data };
        state.payments.push(pay);
        return pay;
      }),
    },
    stockBatch: {
      findMany: vi.fn(async () => state.stockBatches),
      count: vi.fn(async () => state.stockBatches.length),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const b = { id: `sb-${state.stockBatches.length + 1}`, ...data };
        state.stockBatches.push(b);
        return b;
      }),
    },
    cashAccount: {
      findMany: vi.fn(async () => state.cashAccounts),
      findUnique: vi.fn(async () => null),
    },
    financialLedgerEntry: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const e = { id: `fle-${state.ledgerEntries.length + 1}`, ...data };
        state.ledgerEntries.push(e);
        return e;
      }),
    },
    product: {
      findMany: vi.fn(async () => state.products),
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
        state.products.find((p) => p.id === where.id) ?? null
      ),
      findUniqueOrThrow: vi.fn(async ({ where }: { where: { id: string } }) => {
        const p = state.products.find((x) => x.id === where.id);
        if (!p) throw new Error('Product not found');
        return p;
      }),
    },
    priceHistory: {
      findMany: vi.fn(async () => state.priceHistory),
    },
    customerProductPrice: {
      findMany: vi.fn(async () => state.customerSpecialPrices),
    },
    orderItem: {
      findMany: vi.fn(async () => state.orderItems),
    },
    butcherySaleItem: {
      findMany: vi.fn(async () => state.butcherySaleItems),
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

async function loginAs(identifier: string) {
  const boot = await request(app).get('/api/auth/session');
  const preAuth = extractCookiesAndCsrf(boot);
  const res = await request(app)
    .post('/api/auth/login')
    .set('Cookie', preAuth.cookieHeader)
    .set('x-csrf-token', preAuth.csrfToken)
    .send({ email: identifier, password: 'FlowTestPass#2026' });
  expect(res.status).toBe(200);
  return extractCookiesAndCsrf(res);
}

describe('Part 4 Strict Flow — LPO Sent (Awaiting delivery) -> Store GRN -> Procurement 3-Way Check -> Payment Voucher -> Admin Approval -> Print/COPY -> External Paid', () => {
  beforeAll(async () => {
    passHash = await hashPassword('FlowTestPass#2026');
  });

  beforeEach(() => {
    state.sessions = [];
    state.audits = [];
    state.notifs = [];
    state.grns = [];
    state.grnLines = [];
    state.storeMovements = [];
    state.vouchers = [];
    state.payments = [];
    state.stockBatches = [];
    state.supplierInvoices = [];
    state.ledgerEntries = [];
    state.requisitions = [{ id: 'req-1', workflowStatus: RequisitionWorkflowStatus.LPO_CREATED }];
    state.coldRooms = [
      { id: 'cr-gilgil', name: 'Gilgil Main Cold Room', branchId: 'br-gilgil', active: true, isStoreHub: true },
    ];
    state.products = [
      {
        id: 'prod-beef',
        sku: 'BEEF-CARC',
        name: 'Beef Carcass',
        category: 'BEEF',
        isRawInput: true,
        unit: 'KG',
        unitWeightKg: 1,
        taxCategory: 'EXEMPT',
        standardCostPerKg: 500,
        reorderLevelKg: 50,
        active: true,
        updatedAt: new Date(),
        tierPrices: [
          { tier: 'KEY_SUPERMARKET', priceKes: 620 },
          { tier: 'CORPORATE_HOTEL', priceKes: 650 },
          { tier: 'SMALL_BUTCHERY', priceKes: 580 },
        ],
        butcherySetting: { retailPriceKes: 680, updatedByName: 'Finance Brian' },
      },
      {
        id: 'prod-loss',
        sku: 'GOAT-RIBS',
        name: 'Goat Ribs',
        category: 'GOAT',
        isRawInput: false,
        unit: 'KG',
        unitWeightKg: 1,
        taxCategory: 'EXEMPT',
        standardCostPerKg: 550,
        reorderLevelKg: 20,
        active: true,
        updatedAt: new Date(),
        tierPrices: [{ tier: 'KEY_SUPERMARKET', priceKes: 600 }],
        butcherySetting: { retailPriceKes: 510, updatedByName: 'Finance Brian' },
      },
    ];
    state.priceHistory = [
      {
        id: 'ph-1',
        productId: 'prod-beef',
        priceType: 'RETAIL_COUNTER',
        oldPriceKes: 640,
        newPriceKes: 680,
        customerId: null,
        customerName: null,
        reason: 'Market update',
        changedByName: 'Finance Brian',
        changedByRole: Role.FINANCE,
        changedAt: new Date('2027-01-01T08:00:00Z'),
        product: { id: 'prod-beef', sku: 'BEEF-CARC', name: 'Beef Carcass', unit: 'KG' },
      },
    ];
    state.orderItems = [
      {
        id: 'oi-1',
        productId: 'prod-beef',
        quantity: 20,
        weightKg: 20,
        unitPriceKes: 660,
        lineTotalKes: 13200,
        addedAt: new Date('2027-01-01T10:00:00Z'),
        order: {
          id: 'ord-1',
          orderNumber: 'VB-ORD-2027-0001',
          createdAt: new Date('2027-01-01T10:00:00Z'),
          status: 'APPROVED',
          customer: { id: 'cust-1', code: 'CUS-001', name: 'Savannah Hotel', tier: 'CORPORATE_HOTEL' },
        },
        product: { id: 'prod-beef', sku: 'BEEF-CARC', name: 'Beef Carcass', unit: 'KG' },
      },
      {
        id: 'oi-2',
        productId: 'prod-loss',
        quantity: 5,
        weightKg: 5,
        unitPriceKes: 500,
        lineTotalKes: 2500,
        addedAt: new Date('2027-01-01T11:00:00Z'),
        order: {
          id: 'ord-2',
          orderNumber: 'VB-ORD-2027-0002',
          createdAt: new Date('2027-01-01T11:00:00Z'),
          status: 'APPROVED',
          customer: { id: 'cust-1', code: 'CUS-001', name: 'Savannah Hotel', tier: 'CORPORATE_HOTEL' },
        },
        product: { id: 'prod-loss', sku: 'GOAT-RIBS', name: 'Goat Ribs', unit: 'KG' },
      },
    ];
    state.butcherySaleItems = [
      {
        id: 'bsi-1',
        productId: 'prod-beef',
        quantity: 10,
        weightKg: 10,
        unitPriceKes: 700,
        lineTotalKes: 7000,
        unitCostKes: 500,
        lineCostKes: 5000,
        createdAt: new Date('2027-01-01T12:00:00Z'),
        sale: {
          id: 'bs-1',
          receiptNumber: 'GIL-POS-2027-0001',
          soldAt: new Date('2027-01-01T12:00:00Z'),
          customerName: null,
          branch: { name: 'Victoria Butchery Gilgil' },
        },
        product: { id: 'prod-beef', sku: 'BEEF-CARC', name: 'Beef Carcass', unit: 'KG' },
      },
    ];
    state.customerSpecialPrices = [];
    state.cashAccounts = [
      { id: 'acc-bank', code: 'BANK-KCB', name: 'KCB Corporate', accountType: 'BANK', balanceKes: 500000, active: true },
    ];
    state.users = [
      {
        id: 'u-admin',
        name: 'Admin Boniface',
        username: 'admin.boniface',
        email: 'admin.boniface@victoriabutchery.co.ke',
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
        id: 'u-fin',
        name: 'Finance Brian',
        username: 'finance.brian',
        email: 'finance.brian@victoriabutchery.co.ke',
        phone: '+254700000002',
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
        id: 'u-proc',
        name: 'Procurement Okoth',
        username: 'procurement.okoth',
        email: 'procurement.okoth@victoriabutchery.co.ke',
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
        id: 'u-store',
        name: 'Stores Rchamanga',
        username: 'stores.rchamanga',
        email: 'stores.rchamanga@victoriabutchery.co.ke',
        phone: '+254700000004',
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
        id: 'u-ops',
        name: 'Manager Felix',
        username: 'manager.felix',
        email: 'manager.felix@victoriabutchery.co.ke',
        phone: '+254700000005',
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
    state.purchaseOrders = [
      {
        id: 'po-1',
        poNumber: 'VB-PO-2026-0010',
        supplierId: 'sup-1',
        destinationBranchId: 'br-hq',
        requisitionId: 'req-1',
        expectedDate: new Date('2027-01-05'),
        createdById: 'u-proc',
        createdByName: 'Procurement Okoth',
        workflowStatus: LpoWorkflowStatus.READY_TO_SEND_SUPPLIER,
        status: PurchaseOrderStatus.APPROVED,
        docStatus: DocumentStatus.APPROVED,
        rejectionReason: null,
        sentToSupplierAt: null,
        sentToSupplierBy: null,
        supplierDispatchChannel: null,
        financeApprovedAt: new Date(),
        totalKes: 25000, // 50 kg @ KES 500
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
            orderedKg: 50,
            receivedKg: 0,
            unitCostPerKg: 500,
            lineTotalKes: 25000,
          },
        ],
      },
    ];
  });

  it('enforces full 8-step post-approval flow with short delivery, accepted-only once-only stock, GRN return & resend, rejected voucher, Admin approval, A4 print/COPY watermark, and external Paid settlement', async () => {
    const adminAuth = await loginAs('admin.boniface');
    const finAuth = await loginAs('finance.brian');
    const procAuth = await loginAs('procurement.okoth');
    const storeAuth = await loginAs('stores.rchamanga');

    // Step 1: Procurement sends LPO to supplier -> "Awaiting delivery" (SENT_TO_SUPPLIER)
    const sendRes = await request(app)
      .post('/api/purchases/orders/po-1/send-to-supplier')
      .set('Cookie', procAuth.cookieHeader)
      .set('x-csrf-token', procAuth.csrfToken)
      .send({ channel: 'WhatsApp' });
    expect(sendRes.status).toBe(200);
    expect(sendRes.body.purchaseOrder.workflowStatus).toBe(LpoWorkflowStatus.SENT_TO_SUPPLIER);

    // Step 2 validations: missing deliveryNoteNumber / receivedDate / mismatched accepted+rejected must fail naming field
    const missingDnRes = await request(app)
      .post('/api/purchases/grn')
      .set('Cookie', storeAuth.cookieHeader)
      .set('x-csrf-token', storeAuth.csrfToken)
      .send({
        poId: 'po-1',
        poItemId: 'poi-1',
        coldRoomId: 'cr-gilgil',
        receivedWeightKg: 35,
        acceptedKg: 30,
        rejectedKg: 5,
        receivedDate: '2027-01-01',
        deliveryNoteNumber: '',
        condition: 'Good - 5kg rejected trim',
        qualityGrade: 'Prime A',
        qualityPassed: true,
        expiryDate: '2027-01-12',
      });
    expect(missingDnRes.status).toBe(400);
    expect(missingDnRes.body.error.message).toContain('Delivery Note Number');

    // Step 2 & 3: Store records short delivery (35 kg received -> 30 kg accepted, 5 kg rejected vs 50 kg ordered)
    const grnRes = await request(app)
      .post('/api/purchases/grn')
      .set('Cookie', storeAuth.cookieHeader)
      .set('x-csrf-token', storeAuth.csrfToken)
      .send({
        poId: 'po-1',
        poItemId: 'poi-1',
        coldRoomId: 'cr-gilgil',
        receivedWeightKg: 35,
        acceptedKg: 30,
        rejectedKg: 5,
        receivedDate: '2027-01-01',
        deliveryNoteNumber: 'DN-DAL-901',
        condition: 'Partial Reject',
        conditionNotes: '30 kg accepted Prime A; 5 kg bruised rejected at dock',
        qualityGrade: 'Prime A',
        qualityPassed: true,
        expiryDate: '2027-01-12',
      });
    expect(grnRes.status).toBe(201);
    const grnId = grnRes.body.grn.id as string;
    expect(grnRes.body.grn.grnStatus).toBe(GrnWorkflowStatus.RECORDED);
    expect(grnRes.body.workflowStatus).toBe(LpoWorkflowStatus.PARTIALLY_RECEIVED);
    // Stock increases ONCE ONLY and strictly by ACCEPTED quantity (30 kg * 500 = KES 15,000)
    expect(state.stockBatches).toHaveLength(1);
    expect(state.stockBatches[0].remainingKg).toBe(30);
    expect(state.suppliers[0].payableBalanceKes).toBe(15000);

    // Duplicate delivery note cannot double-add stock (409 DUPLICATE_DELIVERY_NOTE)
    const dupGrnRes = await request(app)
      .post('/api/purchases/grn')
      .set('Cookie', storeAuth.cookieHeader)
      .set('x-csrf-token', storeAuth.csrfToken)
      .send({
        poId: 'po-1',
        poItemId: 'poi-1',
        coldRoomId: 'cr-gilgil',
        receivedWeightKg: 10,
        acceptedKg: 10,
        rejectedKg: 0,
        receivedDate: '2027-01-01',
        deliveryNoteNumber: 'dn-dal-901',
        condition: 'Good',
        qualityGrade: 'Prime A',
        qualityPassed: true,
        expiryDate: '2027-01-12',
      });
    expect(dupGrnRes.status).toBe(409);
    expect(dupGrnRes.body.error.code).toBe('DUPLICATE_DELIVERY_NOTE');
    expect(state.stockBatches).toHaveLength(1);

    // Step 4 & 5 No-Skip Checks:
    // Procurement cannot inspect GRN before Store sends it (409)
    const skipProcCheck = await request(app)
      .post(`/api/purchases/grns/${grnId}/procurement-decision`)
      .set('Cookie', procAuth.cookieHeader)
      .set('x-csrf-token', procAuth.csrfToken)
      .send({ decision: 'APPROVED', supplierInvoiceRef: 'INV-DAL-1', invoiceAmountKes: 15000, invoiceDate: '2027-01-01' });
    expect(skipProcCheck.status).toBe(409);

    // Direct external payment without voucher is blocked (409)
    const skipDirectPay = await request(app)
      .post('/api/purchases/orders/po-1/payments')
      .set('Cookie', finAuth.cookieHeader)
      .set('x-csrf-token', finAuth.csrfToken)
      .send({
        sourceType: 'EXTERNAL',
        amountKes: 15000,
        paymentDate: '2027-01-01',
        paymentMethod: 'MPESA',
        paymentReference: 'SKIP-001',
      });
    expect(skipDirectPay.status).toBe(409);

    // Store sends GRN to Procurement -> Procurement is notified with referenceType 'grn' (never 'purchase_order') and PO stays in PARTIALLY_RECEIVED
    const sendGrnRes = await request(app)
      .post(`/api/purchases/grns/${grnId}/send-to-procurement`)
      .set('Cookie', storeAuth.cookieHeader)
      .set('x-csrf-token', storeAuth.csrfToken)
      .send({});
    expect(sendRes.body.purchaseOrder.workflowStatus).toBe(LpoWorkflowStatus.SENT_TO_SUPPLIER);
    expect(sendGrnRes.status).toBe(200);
    expect(sendGrnRes.body.grn.grnStatus).toBe(GrnWorkflowStatus.SENT_TO_PROCUREMENT);
    expect(state.purchaseOrders).toHaveLength(1);
    expect(state.purchaseOrders[0].workflowStatus).toBe(LpoWorkflowStatus.PARTIALLY_RECEIVED);
    expect(
      state.notifs.some(
        (n) =>
          n.targetRole === Role.PROCUREMENT &&
          n.referenceType === 'grn' &&
          n.referenceId === grnId &&
          n.module === 'purchases'
      )
    ).toBe(true);

    // Finance cannot create Payment Voucher before Procurement approves GRN (409)
    const skipFinVoucher = await request(app)
      .post('/api/purchases/vouchers')
      .set('Cookie', finAuth.cookieHeader)
      .set('x-csrf-token', finAuth.csrfToken)
      .send({ grnId, amountKes: 15000, paymentMethod: 'MPESA' });
    expect(skipFinVoucher.status).toBe(409);

    // Step 5: Procurement returns GRN to Store with reason -> Store notified -> Store updates DN & cannot alter stock -> resends -> Procurement approves
    const retGrn = await request(app)
      .post(`/api/purchases/grns/${grnId}/procurement-decision`)
      .set('Cookie', procAuth.cookieHeader)
      .set('x-csrf-token', procAuth.csrfToken)
      .send({ decision: 'RETURNED', reason: 'Delivery note number missing stamped prefix' });
    expect(retGrn.status).toBe(200);
    expect(retGrn.body.grn.grnStatus).toBe(GrnWorkflowStatus.RETURNED_TO_STORE);
    expect(state.notifs.some((n) => n.targetRole === Role.STORE && n.referenceId === grnId)).toBe(true);

    // Trying to alter stock on returned GRN fails (409 STOCK_ALREADY_POSTED)
    const editStockBlocked = await request(app)
      .patch(`/api/purchases/grns/${grnId}`)
      .set('Cookie', storeAuth.cookieHeader)
      .set('x-csrf-token', storeAuth.csrfToken)
      .send({ acceptedKg: 40 });
    expect(editStockBlocked.status).toBe(409);

    // Updating non-stock metadata succeeds & resends cleanly
    const fixMetaRes = await request(app)
      .patch(`/api/purchases/grns/${grnId}`)
      .set('Cookie', storeAuth.cookieHeader)
      .set('x-csrf-token', storeAuth.csrfToken)
      .send({ deliveryNoteNumber: 'DN-DAL-0901-STAMPED' });
    expect(fixMetaRes.status).toBe(200);

    await request(app)
      .post(`/api/purchases/grns/${grnId}/send-to-procurement`)
      .set('Cookie', storeAuth.cookieHeader)
      .set('x-csrf-token', storeAuth.csrfToken)
      .send({});

    // Reject supplier invoice exceeding accepted GRN value (422) so over-billed mistakes cannot pass 3-way check
    const overInvoiceRes = await request(app)
      .post(`/api/purchases/grns/${grnId}/procurement-decision`)
      .set('Cookie', procAuth.cookieHeader)
      .set('x-csrf-token', procAuth.csrfToken)
      .send({
        decision: 'APPROVED',
        supplierInvoiceRef: 'DAL-INV-OVER',
        invoiceDate: '2027-01-01',
        invoiceAmountKes: 79200,
      });
    expect(overInvoiceRes.status).toBe(422);
    expect(overInvoiceRes.body.error.code).toBe('INVOICE_EXCEEDS_ACCEPTED_GRN');

    const procApproveGrn = await request(app)
      .post(`/api/purchases/grns/${grnId}/procurement-decision`)
      .set('Cookie', procAuth.cookieHeader)
      .set('x-csrf-token', procAuth.csrfToken)
      .send({
        decision: 'APPROVED',
        supplierInvoiceRef: 'DAL-INV-881',
        invoiceDate: '2027-01-01',
        invoiceAmountKes: 15000,
        comment: '3-way match verified for 30 kg accepted beef',
      });
    expect(procApproveGrn.status).toBe(200);
    expect(procApproveGrn.body.grn.grnStatus).toBe(GrnWorkflowStatus.PROCUREMENT_APPROVED);
    expect(
      state.notifs.some(
        (n) =>
          n.targetRole === Role.FINANCE &&
          n.referenceType === 'grn' &&
          n.referenceId === grnId &&
          n.module === 'purchases'
      )
    ).toBe(true);
    // Sending GRN & Procurement review must never create a duplicate PO or restart PO approvals
    expect(state.purchaseOrders).toHaveLength(1);
    expect(state.purchaseOrders[0].workflowStatus).toBe(LpoWorkflowStatus.PARTIALLY_RECEIVED);

    // Step 6: Finance tries voucher exceeding accepted goods (25,000 ordered > 15,000 accepted) -> blocked 422
    const overVoucherRes = await request(app)
      .post('/api/purchases/vouchers')
      .set('Cookie', finAuth.cookieHeader)
      .set('x-csrf-token', finAuth.csrfToken)
      .send({ grnId, amountKes: 25000, paymentMethod: 'MPESA' });
    expect(overVoucherRes.status).toBe(422);

    // Finance creates Payment Voucher #1 for KES 15,000 -> sent to Admin
    const pv1Res = await request(app)
      .post('/api/purchases/vouchers')
      .set('Cookie', finAuth.cookieHeader)
      .set('x-csrf-token', finAuth.csrfToken)
      .send({ grnId, amountKes: 15000, paymentMethod: 'MPESA', voucherDate: '2027-01-01' });
    expect(pv1Res.status).toBe(201);
    const pv1Id = pv1Res.body.voucher.id as string;
    expect(pv1Res.body.voucher.amountInWords).toBe('Fifteen Thousand Kenya Shillings Only');
    expect(pv1Res.body.voucher.status).toBe(PaymentVoucherStatus.PENDING_ADMIN_APPROVAL);

    // Unapproved voucher CANNOT be printed or paid!
    expect(
      (await request(app).post(`/api/purchases/vouchers/${pv1Id}/print`).set('Cookie', finAuth.cookieHeader).set('x-csrf-token', finAuth.csrfToken).send({})).status
    ).toBe(403);
    expect(
      (await request(app).post(`/api/purchases/vouchers/${pv1Id}/pay`).set('Cookie', finAuth.cookieHeader).set('x-csrf-token', finAuth.csrfToken).send({
        amountKes: 15000,
        paymentDate: '2027-01-01',
        paymentMethod: 'MPESA',
        paymentReference: 'MPESA-01',
      })).status
    ).toBe(409);

    // Step 7a: Non-Admin cannot approve/reject voucher (403); Admin rejects PV #1 with reason
    expect(
      (await request(app).post(`/api/purchases/vouchers/${pv1Id}/decision`).set('Cookie', finAuth.cookieHeader).set('x-csrf-token', finAuth.csrfToken).send({ decision: 'APPROVED' })).status
    ).toBe(403);
    const rejectPv1 = await request(app)
      .post(`/api/purchases/vouchers/${pv1Id}/decision`)
      .set('Cookie', adminAuth.cookieHeader)
      .set('x-csrf-token', adminAuth.csrfToken)
      .send({ decision: 'REJECTED', reason: 'Use Bank EFT reference per finance policy' });
    expect(rejectPv1.status).toBe(200);
    expect(rejectPv1.body.voucher.status).toBe(PaymentVoucherStatus.REJECTED);

    // Finance creates corrected PV #2 for KES 15,000 -> Admin approves
    const pv2Res = await request(app)
      .post('/api/purchases/vouchers')
      .set('Cookie', finAuth.cookieHeader)
      .set('x-csrf-token', finAuth.csrfToken)
      .send({ grnId, amountKes: 15000, paymentMethod: 'BANK', voucherDate: '2027-01-01', notes: 'Corrected per Admin review' });
    expect(pv2Res.status).toBe(201);
    const pv2Id = pv2Res.body.voucher.id as string;

    const approvePv2 = await request(app)
      .post(`/api/purchases/vouchers/${pv2Id}/decision`)
      .set('Cookie', adminAuth.cookieHeader)
      .set('x-csrf-token', adminAuth.csrfToken)
      .send({ decision: 'APPROVED' });
    expect(approvePv2.status).toBe(200);
    expect(approvePv2.body.voucher.status).toBe(PaymentVoucherStatus.ADMIN_APPROVED);

    // Approved voucher CANNOT be edited or deleted!
    expect(
      (await request(app).patch(`/api/purchases/vouchers/${pv2Id}`).set('Cookie', finAuth.cookieHeader).set('x-csrf-token', finAuth.csrfToken).send({ amountKes: 16000 })).status
    ).toBe(409);

    // Step 8: Payment blocked before first print -> First Print (Original) -> Reprint (COPY) -> Paid outside system
    expect(
      (await request(app).post(`/api/purchases/vouchers/${pv2Id}/pay`).set('Cookie', finAuth.cookieHeader).set('x-csrf-token', finAuth.csrfToken).send({
        amountKes: 15000,
        paymentDate: '2027-01-01',
        paymentMethod: 'BANK',
        paymentReference: 'KCB-EXT-881',
      })).status
    ).toBe(409);

    const print1 = await request(app)
      .post(`/api/purchases/vouchers/${pv2Id}/print`)
      .set('Cookie', finAuth.cookieHeader)
      .set('x-csrf-token', finAuth.csrfToken)
      .send({});
    expect(print1.status).toBe(200);
    expect(print1.body.printCount).toBe(1);
    expect(print1.body.isCopy).toBe(false);

    const print2 = await request(app)
      .post(`/api/purchases/vouchers/${pv2Id}/print`)
      .set('Cookie', finAuth.cookieHeader)
      .set('x-csrf-token', finAuth.csrfToken)
      .send({});
    expect(print2.status).toBe(200);
    expect(print2.body.printCount).toBe(2);
    expect(print2.body.isCopy).toBe(true);

    // Store closes short delivery of 30/50 kg -> GOODS_RECEIVED, then Finance pays voucher outside system -> CLOSED_PAID & supplier balance = 0
    await request(app)
      .post('/api/purchases/orders/po-1/close-short')
      .set('Cookie', storeAuth.cookieHeader)
      .set('x-csrf-token', storeAuth.csrfToken)
      .send({ reason: 'Short delivery: 30 kg accepted, remainder cancelled' });

    const payRes = await request(app)
      .post(`/api/purchases/vouchers/${pv2Id}/pay`)
      .set('Cookie', finAuth.cookieHeader)
      .set('x-csrf-token', finAuth.csrfToken)
      .send({
        amountKes: 15000,
        paymentDate: '2027-01-01',
        paymentMethod: 'BANK',
        paymentReference: 'KCB-EXT-881',
      });
    expect(payRes.status).toBe(201);
    expect(payRes.body.voucher.status).toBe(PaymentVoucherStatus.PAID);
    expect(payRes.body.supplierPayableBalanceKes).toBe(0);
    expect(payRes.body.workflowStatus).toBe(LpoWorkflowStatus.CLOSED_PAID);

    // Complete audit log recorded who did each step
    const actions = state.audits.map((a) => a.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        'LPO_SENT_TO_SUPPLIER',
        'GRN_RECEIVED_STOCKED',
        'GRN_SENT_TO_PROCUREMENT',
        'GRN_RETURNED_TO_STORE',
        'GRN_DETAILS_UPDATED',
        'GRN_PROCUREMENT_APPROVED',
        'PAYMENT_VOUCHER_CREATED',
        'PAYMENT_VOUCHER_REJECTED',
        'PAYMENT_VOUCHER_APPROVED',
        'PAYMENT_VOUCHER_PRINTED',
        'PAYMENT_VOUCHER_REPRINTED_COPY',
        'PAYMENT_VOUCHER_PAID',
      ])
    );

    // PART 2 VERIFICATION: Per-Purchase Statement + Monthly Tracking + Price Immutability + Selling/Margin/Below-Cost Flag
    const stmtRes = await request(app)
      .get('/api/purchases/orders/po-1/statement')
      .set('Cookie', finAuth.cookieHeader);
    expect(stmtRes.status).toBe(200);
    expect(stmtRes.body.purchaseOrder.poNumber).toBe('VB-PO-2026-0010');
    expect(stmtRes.body.supplier.name).toBe('Dalamere Estates Ltd');
    expect(stmtRes.body.grns).toHaveLength(1);
    expect(stmtRes.body.grns[0].totalValueKes).toBe(15000);
    expect(stmtRes.body.vouchers).toHaveLength(2);
    expect(stmtRes.body.items[0].buyingPricePerKg).toBe(500);
    expect(stmtRes.body.summary.deliveredValueKes).toBe(15000);
    expect(stmtRes.body.summary.paidKes).toBe(15000);
    expect(stmtRes.body.summary.balanceKes).toBe(0);

    // Monthly Purchases Tracking filtered by month, supplier & product
    const trackRes = await request(app)
      .get('/api/finance/purchases-tracking?month=2027-01&supplierId=sup-1&productId=prod-beef')
      .set('Cookie', finAuth.cookieHeader);
    expect(trackRes.status).toBe(200);
    expect(trackRes.body.summary.totalBoughtKes).toBe(15000);
    expect(trackRes.body.summary.totalKgBought).toBe(30);
    expect(trackRes.body.summary.totalPaidKes).toBe(15000);
    expect(trackRes.body.summary.totalBalanceKes).toBe(0);
    expect(trackRes.body.purchases[0].items[0].buyingPricePerKg).toBe(500);

    // Simulate later catalog buying price increase (500 -> 680): historical purchase MUST stay 500 & 15,000!
    state.products[0].standardCostPerKg = 680;
    const stmtAfterPriceRise = await request(app)
      .get('/api/purchases/orders/po-1/statement')
      .set('Cookie', finAuth.cookieHeader);
    expect(stmtAfterPriceRise.status).toBe(200);
    expect(stmtAfterPriceRise.body.items[0].buyingPricePerKg).toBe(500);
    expect(stmtAfterPriceRise.body.summary.deliveredValueKes).toBe(15000);

    // Finance Items & Prices: shows latest buying cost vs selling price, charged prices, history, margin & BELOW COST flag
    const itemsPricesRes = await request(app)
      .get('/api/finance/items-prices')
      .set('Cookie', finAuth.cookieHeader);
    expect(itemsPricesRes.status).toBe(200);
    expect(itemsPricesRes.body.belowCostCount).toBe(1);
    const beefRow = itemsPricesRes.body.items.find((i: any) => i.id === 'prod-beef');
    expect(beefRow.latestBuyingPricePerKg).toBe(500);
    expect(beefRow.retailPriceKes).toBe(680);
    // Weighted average across 20kg @ 660 Order + 10kg @ 700 Butchery POS = 673.33
    expect(beefRow.avgChargedPriceKes).toBeCloseTo(673.33, 1);
    expect(beefRow.marginKes).toBe(180);
    expect(beefRow.belowCost).toBe(false);
    const lossRow = itemsPricesRes.body.items.find((i: any) => i.id === 'prod-loss');
    expect(lossRow.belowCost).toBe(true);
    expect(lossRow.marginKes).toBe(-40);
    expect(itemsPricesRes.body.chargedPrices.length).toBeGreaterThanOrEqual(3);
    expect(itemsPricesRes.body.history).toHaveLength(1);
  });

  it('keeps multiple Store requisitions and cuts inside 1 combined sheet all the way from Store Requisition -> 1 Combined LPO -> 1 Multi-Line GRN -> 1 Invoice/Voucher -> Payment & Statement', async () => {
    const storeAuth = await loginAs('stores.rchamanga');
    const procAuth = await loginAs('procurement.okoth');
    const finAuth = await loginAs('finance.brian');
    const opsAuth = await loginAs('manager.felix');
    const adminAuth = await loginAs('admin.boniface');

    // 1. Store creates Requisition 1 (Beef Carcass 30 kg), then appends Goat Ribs 20 kg into the SAME sheet
    const req1Res = await request(app)
      .post('/api/store/requisitions')
      .set('Cookie', storeAuth.cookieHeader)
      .set('x-csrf-token', storeAuth.csrfToken)
      .send({
        title: 'Weekend Store Restock',
        targetBranchId: 'br-hq',
        submitNow: true,
        items: [{ productId: 'prod-beef', requestedKg: 30, purpose: 'Beef display' }],
      });
    expect(req1Res.status).toBe(201);
    const req1Id = req1Res.body.requisition.id as string;

    const addItemsRes = await request(app)
      .post(`/api/store/requisitions/${req1Id}/add-items`)
      .set('Cookie', storeAuth.cookieHeader)
      .set('x-csrf-token', storeAuth.csrfToken)
      .send({
        items: [{ productId: 'prod-loss', requestedKg: 20, purpose: 'Add goat ribs on same sheet' }],
      });
    expect(addItemsRes.status).toBe(200);
    expect(addItemsRes.body.requisition.items).toHaveLength(2);

    // 2. Store creates a second open Requisition 2 (Beef Carcass 10 kg), Procurement approves both
    const req2Res = await request(app)
      .post('/api/store/requisitions')
      .set('Cookie', storeAuth.cookieHeader)
      .set('x-csrf-token', storeAuth.csrfToken)
      .send({
        title: 'Top-up Beef Order',
        targetBranchId: 'br-hq',
        submitNow: true,
        items: [{ productId: 'prod-beef', requestedKg: 10 }],
      });
    expect(req2Res.status).toBe(201);
    const req2Id = req2Res.body.requisition.id as string;

    for (const rid of [req1Id, req2Id]) {
      const appReqRes = await request(app)
        .post(`/api/store/requisitions/${rid}/decision`)
        .set('Cookie', procAuth.cookieHeader)
        .set('x-csrf-token', procAuth.csrfToken)
        .send({ decision: 'APPROVED' });
      expect(appReqRes.status).toBe(200);
    }

    // 3. Procurement merges BOTH approved Requisitions into 1 combined LPO (40 kg Beef @ 500 + 20 kg Goat @ 550 = 31,000)
    const createLpoRes = await request(app)
      .post('/api/purchases/orders')
      .set('Cookie', procAuth.cookieHeader)
      .set('x-csrf-token', procAuth.csrfToken)
      .send({
        supplierId: 'sup-1',
        destinationBranchId: 'br-hq',
        expectedDate: '2027-01-06',
        requisitionId: req1Id,
        requisitionIds: [req1Id, req2Id],
        items: [
          { productId: 'prod-beef', orderedKg: 40, unitCostPerKg: 500 },
          { productId: 'prod-loss', orderedKg: 20, unitCostPerKg: 550 },
        ],
      });
    expect(createLpoRes.status).toBe(201);
    const combinedPo = createLpoRes.body.purchaseOrder;
    const poId = combinedPo.id as string;
    expect(combinedPo.totalKes).toBe(31000);
    expect(combinedPo.items).toHaveLength(2);
    // Both requisitions transitioned cleanly to LPO_CREATED
    for (const rid of [req1Id, req2Id]) {
      expect(state.requisitions.find((r) => r.id === rid)?.workflowStatus).toBe(
        RequisitionWorkflowStatus.LPO_CREATED
      );
    }

    // 4. Advance combined LPO through Finance -> Manager -> Director -> Finance Release -> Send to Supplier
    for (const decider of [finAuth, opsAuth, adminAuth]) {
      const decRes = await request(app)
        .post(`/api/purchases/orders/${poId}/decision`)
        .set('Cookie', decider.cookieHeader)
        .set('x-csrf-token', decider.csrfToken)
        .send({ decision: 'APPROVED' });
      expect(decRes.status).toBe(200);
    }
    const relRes = await request(app)
      .post(`/api/purchases/orders/${poId}/release`)
      .set('Cookie', finAuth.cookieHeader)
      .set('x-csrf-token', finAuth.csrfToken)
      .send({});
    expect(relRes.status).toBe(200);

    const sendLpoRes = await request(app)
      .post(`/api/purchases/orders/${poId}/send-to-supplier`)
      .set('Cookie', procAuth.cookieHeader)
      .set('x-csrf-token', procAuth.csrfToken)
      .send({ channel: 'Email' });
    expect(sendLpoRes.status).toBe(200);

    // 5. Store receives ALL items together inside 1 SINGLE combined GRN (38/40 Beef acc, 2 rej; 20/20 Goat acc)
    const grnRes = await request(app)
      .post('/api/purchases/grn')
      .set('Cookie', storeAuth.cookieHeader)
      .set('x-csrf-token', storeAuth.csrfToken)
      .send({
        poId,
        coldRoomId: 'cr-gilgil',
        receivedDate: '2027-01-02',
        deliveryNoteNumber: 'DN-COMBINED-01',
        condition: 'Fresh / Good',
        qualityGrade: 'Prime A',
        qualityPassed: true,
        expiryDate: '2027-01-12',
        items: [
          {
            poItemId: combinedPo.items[0].id,
            receivedWeightKg: 40,
            acceptedKg: 38,
            rejectedKg: 2,
          },
          {
            poItemId: combinedPo.items[1].id,
            receivedWeightKg: 20,
            acceptedKg: 20,
            rejectedKg: 0,
          },
        ],
      });
    expect(grnRes.status).toBe(201);
    const combinedGrn = grnRes.body.grn;
    const grnId = combinedGrn.id as string;
    // Exactly 1 combined GRN created, with 2 line items & total accepted value 30,000
    expect(state.grns).toHaveLength(1);
    expect(state.grnLines).toHaveLength(2);
    expect(combinedGrn.acceptedKg).toBe(58);
    expect(combinedGrn.rejectedKg).toBe(2);
    expect(combinedGrn.totalValueKes).toBe(30000);
    expect(state.stockBatches).toHaveLength(2);
    expect(state.suppliers[0].payableBalanceKes).toBe(30000);

    // 6. Store sends 1 GRN -> Procurement 3-Way Match -> Finance 1 Voucher -> Admin Approves -> Print & Paid
    const sendGrnRes = await request(app)
      .post(`/api/purchases/grns/${grnId}/send-to-procurement`)
      .set('Cookie', storeAuth.cookieHeader)
      .set('x-csrf-token', storeAuth.csrfToken)
      .send({});
    expect(sendGrnRes.status).toBe(200);

    const checkGrnRes = await request(app)
      .post(`/api/purchases/grns/${grnId}/procurement-decision`)
      .set('Cookie', procAuth.cookieHeader)
      .set('x-csrf-token', procAuth.csrfToken)
      .send({
        decision: 'APPROVED',
        supplierInvoiceRef: 'INV-MULTI-2027',
        invoiceDate: '2027-01-02',
        invoiceAmountKes: 30000,
      });
    expect(checkGrnRes.status).toBe(200);

    const pvRes = await request(app)
      .post('/api/purchases/vouchers')
      .set('Cookie', finAuth.cookieHeader)
      .set('x-csrf-token', finAuth.csrfToken)
      .send({
        grnId,
        amountKes: 30000,
        paymentMethod: 'BANK',
        voucherDate: '2027-01-02',
      });
    expect(pvRes.status).toBe(201);
    const pvId = pvRes.body.voucher.id as string;

    const appPvRes = await request(app)
      .post(`/api/purchases/vouchers/${pvId}/decision`)
      .set('Cookie', adminAuth.cookieHeader)
      .set('x-csrf-token', adminAuth.csrfToken)
      .send({ decision: 'APPROVED' });
    expect(appPvRes.status).toBe(200);

    const printPvRes = await request(app)
      .post(`/api/purchases/vouchers/${pvId}/print`)
      .set('Cookie', finAuth.cookieHeader)
      .set('x-csrf-token', finAuth.csrfToken)
      .send({});
    expect(printPvRes.status).toBe(200);

    const payPvRes = await request(app)
      .post(`/api/purchases/vouchers/${pvId}/pay`)
      .set('Cookie', finAuth.cookieHeader)
      .set('x-csrf-token', finAuth.csrfToken)
      .send({
        amountKes: 30000,
        paymentDate: '2027-01-02',
        paymentMethod: 'BANK',
        paymentReference: 'KCB-COMB-99',
      });
    expect(payPvRes.status).toBe(201);
    expect(payPvRes.body.workflowStatus).toBe(LpoWorkflowStatus.CLOSED_PAID);
    expect(state.vouchers).toHaveLength(1);
    expect(state.suppliers[0].payableBalanceKes).toBe(0);

    // 7. Purchase statement & Monthly Purchases Tracking summarize all items from the combined 1-sheet GRN
    const stmtRes = await request(app)
      .get(`/api/purchases/orders/${poId}/statement`)
      .set('Cookie', finAuth.cookieHeader);
    expect(stmtRes.status).toBe(200);
    expect(stmtRes.body.purchaseOrder.requisitionNumbers).toHaveLength(2);
    expect(stmtRes.body.grns).toHaveLength(1);
    expect(stmtRes.body.grns[0].lines).toHaveLength(2);
    expect(stmtRes.body.items).toHaveLength(2);
    expect(stmtRes.body.summary.deliveredValueKes).toBe(30000);
    expect(stmtRes.body.summary.paidKes).toBe(30000);
    expect(stmtRes.body.summary.balanceKes).toBe(0);

    const trackRes = await request(app)
      .get('/api/finance/purchases-tracking?month=2027-01')
      .set('Cookie', finAuth.cookieHeader);
    expect(trackRes.status).toBe(200);
    expect(trackRes.body.summary.totalBoughtKes).toBe(30000);
    expect(trackRes.body.summary.totalKgBought).toBe(58);
    const combinedRow = trackRes.body.purchases.find((p: any) => p.poId === poId);
    expect(combinedRow).toBeDefined();
    expect(combinedRow.items).toHaveLength(2);
  });
});
