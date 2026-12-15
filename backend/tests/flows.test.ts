import {
  ApprovalStatus,
  ApprovalType,
  CustomerTier,
  DocumentStatus,
  OrderStatus,
  PaymentMode,
  PurchaseOrderStatus,
  Role,
  StoreMovementType,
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
    locationStage: 'STORE' as 'STORE' | 'PRODUCTION',
    qualityGrade: 'Prime A',
    expiryDate: new Date('2026-12-16'),
  },
  prodBatch: {
    id: 'bat-prod-1',
    batchCode: 'PRD-2026-0100',
    productId: 'prd-ribeye',
    branchId: 'br-1',
    coldRoomId: 'cr-1',
    remainingKg: 60,
    reservedKg: 0,
    unitCostPerKg: 890,
    locationStage: 'PRODUCTION' as 'STORE' | 'PRODUCTION',
    qualityGrade: 'Prime A',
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
    docStatus: DocumentStatus.APPROVED as DocumentStatus,
    rejectionReason: null as string | null,
    sentToSupplierAt: null as Date | null,
    sentToSupplierBy: null as string | null,
    supplierDispatchChannel: null as string | null,
    approvedByName: 'Grace Wanjiku' as string | null,
    items: [
      { id: 'poi-1', productId: 'prd-ribeye', orderedKg: 100, receivedKg: 0, unitCostPerKg: 495 },
    ],
  },
  cashAccounts: [
    { id: 'acc-1', code: 'BANK-KCB', name: 'KCB Corporate', accountType: 'BANK', balanceKes: 500000, active: true },
    { id: 'acc-2', code: 'CASH-MAIN', name: 'Cash Safe', accountType: 'CASH', balanceKes: 100000, active: true },
  ],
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
  createdPos: [] as Array<Record<string, unknown>>,
  createdInvoices: [] as Array<Record<string, unknown>>,
  createdCashTxs: [] as Array<Record<string, unknown>>,
  createdClientDebts: [] as Array<Record<string, unknown>>,
  createdDailySales: [] as Array<Record<string, unknown>>,
  createdBatches: [] as Array<Record<string, unknown>>,
  createdPayments: [] as unknown[],
  createdLedger: [] as unknown[],
  createdRequisitions: [] as Array<Record<string, unknown>>,
  createdMovements: [] as Array<Record<string, unknown>>,
  createdNotifications: [] as Array<Record<string, unknown>>,
  createdRuns: [] as Array<Record<string, unknown>>,
  createdDispatches: [] as Array<Record<string, unknown>>,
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
    findFirst: vi.fn(async ({ where }: { where: { branchId: string } }) =>
      where.branchId === 'br-2' ? dbState.coldRoom2 : dbState.coldRoom
    ),
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
      id: 'cr-new',
      ...data,
    })),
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
    findMany: vi.fn(async ({ where }: { where?: { productId?: string; locationStage?: string } } = {}) => {
      const all = [
        dbState.batch,
        dbState.prodBatch,
        ...(dbState.createdBatches as Array<typeof dbState.batch>),
      ];
      const list = all.filter(
        (b) =>
          (!where?.productId || b.productId === where.productId) &&
          (!where?.locationStage || b.locationStage === where.locationStage)
      );
      return list;
    }),
    findUniqueOrThrow: vi.fn(async ({ where }: { where?: { id?: string } } = {}) => {
      const createdMatch = where?.id
        ? (dbState.createdBatches.find((x) => x.id === where.id) as typeof dbState.batch | undefined)
        : undefined;
      const b = createdMatch ?? (where?.id === 'bat-prod-1' ? dbState.prodBatch : dbState.batch);
      return {
        ...b,
        product: dbState.product,
        coldRoom: dbState.coldRoom,
      };
    }),
    update: vi.fn(async ({ where, data }: { where?: { id?: string }; data: Partial<typeof dbState.batch> }) => {
      const createdMatch = where?.id
        ? (dbState.createdBatches.find((x) => x.id === where.id) as typeof dbState.batch | undefined)
        : undefined;
      const target = createdMatch ?? (where?.id === 'bat-prod-1' ? dbState.prodBatch : dbState.batch);
      Object.assign(target, data);
      return target;
    }),
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      const row = {
        id: `bat-gen-${dbState.createdBatches.length + 1}`,
        reservedKg: 0,
        ...data,
      };
      dbState.createdBatches.push(row);
      return row;
    }),
    count: vi.fn(async () => 2 + dbState.createdBatches.length),
  },
  order: {
    count: vi.fn(async () => dbState.createdOrders.length),
    findUniqueOrThrow: vi.fn(async ({ where }: { where?: { id?: string } } = {}) => {
      const createdMatch = where?.id
        ? (dbState.createdOrders as Array<typeof dbState.order>).find((o) => o.id === where.id)
        : undefined;
      const base = createdMatch ?? dbState.order;
      return { ...base, customer: dbState.customer };
    }),
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      const id = `ord-new-${dbState.createdOrders.length + 1}`;
      const rawItems = (data.items as { create?: Array<Record<string, unknown>> } | undefined)?.create ?? [];
      const items = rawItems.map((it, idx) => ({
        id: `oi-${id}-${idx + 1}`,
        orderId: id,
        orderedWeightKg: (it.orderedWeightKg as number | null | undefined) ?? null,
        actualWeightKg: (it.actualWeightKg as number | null | undefined) ?? null,
        ...it,
        product: dbState.product,
      }));
      const created = { id, ...data, items };
      dbState.createdOrders.push(created);
      return created;
    }),
    update: vi.fn(async ({ where, data }: { where?: { id?: string }; data: Partial<typeof dbState.order> }) => {
      const createdMatch = where?.id
        ? (dbState.createdOrders as Array<typeof dbState.order>).find((o) => o.id === where.id)
        : undefined;
      const target = createdMatch ?? dbState.order;
      Object.assign(target, data);
      return target;
    }),
  },
  orderItem: {
    update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
      for (const ord of dbState.createdOrders as Array<typeof dbState.order>) {
        const match = ord.items?.find((i) => i.id === where.id);
        if (match) {
          Object.assign(match, data);
          return match;
        }
      }
      const row = dbState.order.items.find((i) => i.id === where.id)!;
      Object.assign(row, data);
      return row;
    }),
    findMany: vi.fn(async ({ where }: { where?: { orderId?: string } } = {}) => {
      if (where?.orderId) {
        const match = (dbState.createdOrders as Array<typeof dbState.order>).find(
          (o) => o.id === where.orderId
        );
        if (match) return match.items;
      }
      return dbState.order.items;
    }),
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
    count: vi.fn(async () => dbState.createdPos.length),
    findMany: vi.fn(async ({ where }: { where?: { docStatus?: { notIn?: DocumentStatus[] } } } = {}) =>
      dbState.createdPos.filter((p) => {
        const activeStatus =
          p.status === PurchaseOrderStatus.PENDING_FINANCE_APPROVAL ||
          p.status === PurchaseOrderStatus.APPROVED ||
          p.status === PurchaseOrderStatus.PARTIALLY_RECEIVED;
        if (!activeStatus) return false;
        const excludedDocs = where?.docStatus?.notIn ?? [];
        if (excludedDocs.length > 0 && excludedDocs.includes(p.docStatus as DocumentStatus)) {
          return false;
        }
        return true;
      })
    ),
    findUniqueOrThrow: vi.fn(async ({ where }: { where: { id: string } }) => {
      const createdMatch = dbState.createdPos.find((p) => p.id === where.id);
      const base = createdMatch ?? dbState.po;
      return {
        ...base,
        supplier: dbState.supplier,
        destinationBranch: { id: 'br-1', code: 'NKR-HQ', name: 'Nakuru HQ', city: 'Nakuru' },
      };
    }),
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      const id = `po-${dbState.createdPos.length + 2}`;
      const itemsRaw = (data.items as { create?: unknown[] } | undefined)?.create ?? [];
      const created = {
        id,
        ...data,
        items: itemsRaw.map((it, idx) => ({
          id: `poi-${id}-${idx + 1}`,
          receivedKg: 0,
          ...(it as object),
        })),
      };
      dbState.createdPos.push(created);
      return created;
    }),
    update: vi.fn(async ({ where, data }: { where?: { id: string }; data: Partial<typeof dbState.po> }) => {
      const target =
        (where?.id ? dbState.createdPos.find((p) => p.id === where.id) : undefined) ?? dbState.po;
      Object.assign(target, data);
      return target;
    }),
  },
  purchaseOrderItem: {
    update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
      for (const po of dbState.createdPos) {
        const items = po.items as Array<Record<string, unknown>> | undefined;
        const match = items?.find((i) => i.id === where.id);
        if (match) {
          Object.assign(match, data);
          return match;
        }
      }
      const row = dbState.po.items.find((i) => i.id === where.id);
      if (row) Object.assign(row, data);
      return row;
    }),
  },
  processingRun: {
    count: vi.fn(async () => dbState.createdRuns.length),
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      const row = {
        id: `run-${dbState.createdRuns.length + 1}`,
        createdAt: new Date(),
        ...data,
        outputs: (data.outputs as { create?: unknown[] } | undefined)?.create ?? [],
      };
      dbState.createdRuns.push(row);
      return row;
    }),
  },
  deliveryDispatch: {
    count: vi.fn(async () => dbState.createdDispatches.length),
    findUnique: vi.fn(async ({ where }: { where: { orderId?: string; id?: string } }) =>
      dbState.createdDispatches.find(
        (d) => (where.orderId && d.orderId === where.orderId) || (where.id && d.id === where.id)
      ) ?? null
    ),
    findUniqueOrThrow: vi.fn(async ({ where }: { where: { id: string } }) => {
      const found = dbState.createdDispatches.find((d) => d.id === where.id);
      if (!found) throw new Error('Dispatch not found');
      return found;
    }),
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      const row = {
        id: `dsp-${dbState.createdDispatches.length + 1}`,
        departureTime: new Date(),
        ...data,
      };
      dbState.createdDispatches.push(row);
      return row;
    }),
    update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
      const found = dbState.createdDispatches.find((d) => d.id === where.id)!;
      Object.assign(found, data);
      return found;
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
    updateMany: vi.fn(async ({ where, data }: { where: { referenceId?: string }; data: Record<string, unknown> }) => {
      for (const a of dbState.createdApprovals as Array<Record<string, unknown>>) {
        if (!where.referenceId || a.referenceId === where.referenceId) {
          Object.assign(a, data);
        }
      }
      return { count: 1 };
    }),
  },
  financialLedgerEntry: {
    create: vi.fn(async ({ data }: { data: unknown }) => {
      dbState.createdLedger.push(data);
      return data;
    }),
  },
  auditLog: {
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      const row = {
        id: `aud-${dbState.auditEntries.length + 1}`,
        createdAt: new Date(),
        ...data,
      };
      dbState.auditEntries.push(row);
      return row;
    }),
  },
  branch: {
    findUniqueOrThrow: vi.fn(async ({ where }: { where: { id: string } }) => ({
      id: where.id,
      code: where.id === 'br-2' ? 'NKR-RTL' : 'NKR-HQ',
      name: where.id === 'br-2' ? 'Nakuru Flagship Butchery' : 'Nakuru Central Plant',
      city: 'Nakuru',
    })),
  },
  stockRequisition: {
    count: vi.fn(async () => dbState.createdRequisitions.length),
    findUniqueOrThrow: vi.fn(async ({ where }: { where: { id: string } }) => {
      const found = dbState.createdRequisitions.find((r) => r.id === where.id);
      if (!found) throw new Error('Requisition not found');
      return found;
    }),
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      const row = { id: `req-${dbState.createdRequisitions.length + 1}`, ...data };
      dbState.createdRequisitions.push(row);
      return row;
    }),
    update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
      const found = dbState.createdRequisitions.find((r) => r.id === where.id)!;
      Object.assign(found, data);
      return found;
    }),
    updateMany: vi.fn(async ({ where, data }: { where: { id?: string }; data: Record<string, unknown> }) => {
      const found = dbState.createdRequisitions.find((r) => r.id === where.id);
      if (found) Object.assign(found, data);
      return { count: found ? 1 : 0 };
    }),
  },
  stockRequisitionItem: {
    deleteMany: vi.fn(async ({ where }: { where: { requisitionId: string } }) => {
      const found = dbState.createdRequisitions.find((r) => r.id === where.requisitionId);
      if (found) found.items = [];
      return { count: 1 };
    }),
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      const found = dbState.createdRequisitions.find((r) => r.id === data.requisitionId);
      const item = { id: `reqi-${Math.random().toString(36).slice(2, 6)}`, ...data };
      if (found) {
        if (!Array.isArray(found.items)) found.items = [];
        (found.items as Array<Record<string, unknown>>).push(item);
      }
      return item;
    }),
  },
  cashAccount: {
    findMany: vi.fn(async () => dbState.cashAccounts),
    findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
      dbState.cashAccounts.find((a) => a.id === where.id) ?? null
    ),
    update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
      const acc = dbState.cashAccounts.find((a) => a.id === where.id)!;
      Object.assign(acc, data);
      return acc;
    }),
  },
  cashTransaction: {
    count: vi.fn(async () => dbState.createdCashTxs.length),
    findMany: vi.fn(async () => dbState.createdCashTxs),
    findUniqueOrThrow: vi.fn(async ({ where }: { where: { id: string } }) => {
      const found = dbState.createdCashTxs.find((c) => c.id === where.id);
      if (!found) throw new Error('CashTransaction not found');
      const cashAccount =
        dbState.cashAccounts.find((a) => a.id === found.cashAccountId) ?? dbState.cashAccounts[0];
      return { ...found, cashAccount };
    }),
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      const row = {
        id: `csh-${dbState.createdCashTxs.length + 1}`,
        createdAt: new Date(),
        ...data,
      };
      dbState.createdCashTxs.push(row);
      return row;
    }),
    update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
      const found = dbState.createdCashTxs.find((c) => c.id === where.id)!;
      Object.assign(found, data);
      return found;
    }),
  },
  clientDebt: {
    count: vi.fn(async () => dbState.createdClientDebts.length),
    findMany: vi.fn(async () => dbState.createdClientDebts),
    findUniqueOrThrow: vi.fn(async ({ where }: { where: { id: string } }) => {
      const found = dbState.createdClientDebts.find((d) => d.id === where.id);
      if (!found) throw new Error('ClientDebt not found');
      return found;
    }),
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      const row = {
        id: `dbt-${dbState.createdClientDebts.length + 1}`,
        createdAt: new Date(),
        ...data,
      };
      dbState.createdClientDebts.push(row);
      return row;
    }),
    update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
      const found = dbState.createdClientDebts.find((d) => d.id === where.id)!;
      Object.assign(found, data);
      return found;
    }),
    updateMany: vi.fn(async ({ where, data }: { where: { customerId?: string }; data: Record<string, unknown> }) => {
      for (const d of dbState.createdClientDebts) {
        if (!where.customerId || d.customerId === where.customerId) Object.assign(d, data);
      }
      return { count: dbState.createdClientDebts.length };
    }),
  },
  butcheryDailySale: {
    count: vi.fn(async () => dbState.createdDailySales.length),
    findMany: vi.fn(async () => dbState.createdDailySales),
    findUniqueOrThrow: vi.fn(async ({ where }: { where: { id: string } }) => {
      const found = dbState.createdDailySales.find((s) => s.id === where.id);
      if (!found) throw new Error('ButcheryDailySale not found');
      return { ...found, branch: { id: 'br-1', name: 'Nakuru Central Plant' } };
    }),
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      const row = {
        id: `dsl-${dbState.createdDailySales.length + 1}`,
        createdAt: new Date(),
        ...data,
      };
      dbState.createdDailySales.push(row);
      return row;
    }),
    update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
      const found = dbState.createdDailySales.find((s) => s.id === where.id)!;
      Object.assign(found, data);
      return found;
    }),
  },
  supplierInvoice: {
    count: vi.fn(async () => dbState.createdInvoices.length),
    findMany: vi.fn(async () => dbState.createdInvoices),
    findUniqueOrThrow: vi.fn(async ({ where }: { where: { id: string } }) => {
      const found = dbState.createdInvoices.find((i) => i.id === where.id);
      if (!found) throw new Error('Invoice not found');
      const po = dbState.createdPos.find((p) => p.id === found.poId) ?? dbState.po;
      return { ...found, po, supplier: dbState.supplier };
    }),
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      const row = { id: `sinv-${dbState.createdInvoices.length + 1}`, ...data };
      dbState.createdInvoices.push(row);
      return row;
    }),
    update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
      const found = dbState.createdInvoices.find((i) => i.id === where.id)!;
      Object.assign(found, data);
      return found;
    }),
  },
  storeMovement: {
    count: vi.fn(async () => dbState.createdMovements.length),
    findUniqueOrThrow: vi.fn(async ({ where }: { where: { id: string } }) => {
      const found = dbState.createdMovements.find((m) => m.id === where.id);
      if (!found) throw new Error('Movement not found');
      return found;
    }),
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      const row = { id: `mov-${dbState.createdMovements.length + 1}`, ...data };
      dbState.createdMovements.push(row);
      return row;
    }),
    update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
      const found = dbState.createdMovements.find((m) => m.id === where.id)!;
      Object.assign(found, data);
      return found;
    }),
  },
  roleNotification: {
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      const row = { id: `notif-${dbState.createdNotifications.length + 1}`, isRead: false, ...data };
      dbState.createdNotifications.push(row);
      return row;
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
    customer: {
      findMany: vi.fn(async () => []),
      findUniqueOrThrow: vi.fn(async () => ({
        ...dbState.customer,
        branch: { name: 'Nakuru Central HQ' },
      })),
    },
    supplier: { findMany: vi.fn(async () => []) },
    purchaseOrder: {
      findUniqueOrThrow: vi.fn(async ({ where }: { where: { id: string } }) => {
        const createdMatch = dbState.createdPos.find((p) => p.id === where.id);
        const base = createdMatch ?? dbState.po;
        return {
          ...base,
          supplier: dbState.supplier,
          destinationBranch: { id: 'br-1', code: 'NKR-HQ', name: 'Nakuru HQ', city: 'Nakuru' },
        };
      }),
    },
    branch: { findMany: vi.fn(async () => []) },
    wastageAdjustment: { findMany: vi.fn(async () => []) },
    financialLedgerEntry: { findMany: vi.fn(async () => []) },
    paymentRecord: {
      findMany: vi.fn(async () =>
        (dbState.createdPayments as Array<Record<string, unknown>>).map((p) => ({
          ...p,
          recordedAt: (p.recordedAt as Date | undefined) ?? new Date(),
          customer: { name: dbState.customer.name },
        }))
      ),
    },
    stockRequisitionItem: {
    deleteMany: vi.fn(async ({ where }: { where: { requisitionId: string } }) => {
      const found = dbState.createdRequisitions.find((r) => r.id === where.requisitionId);
      if (found) found.items = [];
      return { count: 1 };
    }),
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      const found = dbState.createdRequisitions.find((r) => r.id === data.requisitionId);
      const item = { id: `reqi-${Math.random().toString(36).slice(2, 6)}`, ...data };
      if (found) {
        if (!Array.isArray(found.items)) found.items = [];
        (found.items as Array<Record<string, unknown>>).push(item);
      }
      return item;
    }),
  },
  cashAccount: {
      findMany: vi.fn(async () => dbState.cashAccounts),
    },
    cashTransaction: {
      findMany: vi.fn(async () =>
        dbState.createdCashTxs.map((c) => ({
          ...c,
          cashAccount:
            dbState.cashAccounts.find((a) => a.id === c.cashAccountId) ?? dbState.cashAccounts[0],
        }))
      ),
    },
    clientDebt: {
      findMany: vi.fn(async () => dbState.createdClientDebts),
    },
    butcheryDailySale: {
      findMany: vi.fn(async () =>
        dbState.createdDailySales.map((d) => ({
          ...d,
          branch: { name: 'Nakuru Central Plant' },
        }))
      ),
    },
    supplierInvoice: {
      findMany: vi.fn(async () =>
        dbState.createdInvoices.map((i) => ({ ...i, supplier: dbState.supplier }))
      ),
      findUniqueOrThrow: vi.fn(async ({ where }: { where: { id: string } }) => {
        const found = dbState.createdInvoices.find((i) => i.id === where.id);
        if (!found) throw new Error('Invoice not found');
        return found;
      }),
    },
    roleNotification: {
      findMany: vi.fn(
        async ({ where, take }: { where?: { targetRole?: Role }; take?: number } = {}) => {
          const rows = where?.targetRole
            ? dbState.createdNotifications.filter((n) => n.targetRole === where.targetRole)
            : [...dbState.createdNotifications];
          return typeof take === 'number' ? rows.slice(0, take) : rows;
        }
      ),
      count: vi.fn(
        async ({
          where,
        }: { where?: { targetRole?: Role; isRead?: boolean } } = {}) => {
          return dbState.createdNotifications.filter((n) => {
            if (where?.targetRole && n.targetRole !== where.targetRole) return false;
            if (typeof where?.isRead === 'boolean' && Boolean(n.isRead) !== where.isRead) {
              return false;
            }
            return true;
          }).length;
        }
      ),
      findUniqueOrThrow: vi.fn(async ({ where }: { where: { id: string } }) => {
        const found = dbState.createdNotifications.find((n) => n.id === where.id);
        if (!found) throw new Error('Notification not found');
        return found;
      }),
      update: vi.fn(
        async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
          const found = dbState.createdNotifications.find((n) => n.id === where.id);
          if (!found) throw new Error('Notification not found');
          Object.assign(found, data);
          return found;
        }
      ),
      updateMany: vi.fn(
        async ({
          where,
          data,
        }: {
          where?: { targetRole?: Role; isRead?: boolean };
          data: Record<string, unknown>;
        }) => {
          let count = 0;
          for (const n of dbState.createdNotifications) {
            if (where?.targetRole && n.targetRole !== where.targetRole) continue;
            if (typeof where?.isRead === 'boolean' && Boolean(n.isRead) !== where.isRead) continue;
            Object.assign(n, data);
            count += 1;
          }
          return { count };
        }
      ),
    },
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
    dbState.batch.locationStage = 'STORE';
    dbState.batch.coldRoomId = 'cr-1';
    dbState.batch.branchId = 'br-1';
    dbState.prodBatch.remainingKg = 60;
    dbState.prodBatch.reservedKg = 0;
    dbState.prodBatch.locationStage = 'PRODUCTION';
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
    dbState.po.docStatus = DocumentStatus.APPROVED;
    dbState.po.rejectionReason = null;
    dbState.po.sentToSupplierAt = null;
    dbState.po.sentToSupplierBy = null;
    dbState.po.supplierDispatchChannel = null;
    dbState.po.approvedByName = 'Grace Wanjiku';
    dbState.approval.status = ApprovalStatus.PENDING;
    dbState.createdOrders = [];
    dbState.createdApprovals = [];
    dbState.createdWastages = [];
    dbState.createdPos = [];
    dbState.createdInvoices = [];
    dbState.createdCashTxs = [];
    dbState.createdClientDebts = [];
    dbState.createdDailySales = [];
    dbState.cashAccounts[0].balanceKes = 500000;
    dbState.cashAccounts[1].balanceKes = 100000;
    dbState.createdBatches = [];
    dbState.createdPayments = [];
    dbState.createdLedger = [];
    dbState.createdRequisitions = [];
    dbState.createdMovements = [];
    dbState.createdNotifications = [];
    dbState.createdRuns = [];
    dbState.createdDispatches = [];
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

    // Store cannot approve LPOs (403); Finance approves
    const storeTry = await request(app)
      .post('/api/approvals/apr-po-1/decision')
      .set(authHeadersFor(Role.STORE))
      .send({ decision: 'APPROVED' });
    expect(storeTry.status).toBe(403);

    // Finance approves
    const finApprove = await request(app)
      .post('/api/approvals/apr-po-1/decision')
      .set(financeAuth)
      .send({ decision: 'APPROVED' });
    expect(finApprove.status).toBe(200);

    // Store records GRN (Procurement blocked from physical dock receiving) -> increases stock, logs SUPPLIER_TO_STORE movement & payable
    dbState.po.status = PurchaseOrderStatus.APPROVED;
    const procGrnBlocked = await request(app)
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
    expect(procGrnBlocked.status).toBe(403);

    const storeAuth = authHeadersFor(Role.STORE);
    const grnRes = await request(app)
      .post('/api/purchases/grn')
      .set(storeAuth)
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
    expect(
      dbState.createdMovements.some((m) => m.movementType === StoreMovementType.SUPPLIER_TO_STORE)
    ).toBe(true);
    expect(
      dbState.createdNotifications.some((n) => n.targetRole === Role.PROCUREMENT)
    ).toBe(true);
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

  it('Stage 1 Store workflow: requisitions to Procurement, rejection reason loop, Store->Production->Store/Butchery/Order movements & RBAC', async () => {
    const storeAuth = authHeadersFor(Role.STORE);
    const prodAuth = authHeadersFor(Role.PRODUCTION);
    const procAuth = authHeadersFor(Role.PROCUREMENT);

    // 1. Server RBAC separation: Store cannot create POs or customer orders; Production cannot issue Store supplies
    const storePoBlocked = await request(app)
      .post('/api/purchases/orders')
      .set(storeAuth)
      .send({
        supplierId: 'sup-1',
        destinationBranchId: 'br-1',
        expectedDate: '2026-12-12',
        items: [{ productId: 'prd-ribeye', orderedKg: 100, unitCostPerKg: 495 }],
      });
    expect(storePoBlocked.status).toBe(403);

    const storeOrderBlocked = await request(app)
      .post('/api/orders')
      .set(storeAuth)
      .send({
        customerId: 'cust-1',
        branchId: 'br-1',
        deliveryDate: '2026-12-12',
        paymentMode: 'CASH',
        lines: [{ productId: 'prd-ribeye', quantityUnits: 5 }],
      });
    expect(storeOrderBlocked.status).toBe(403);

    const prodIssueBlocked = await request(app)
      .post('/api/store/movements/issue-to-production')
      .set(prodAuth)
      .send({ batchId: 'bat-1', quantityKg: 20 });
    expect(prodIssueBlocked.status).toBe(403);

    // Production cannot run processing on unissued STORE batches
    const prodRunStoreBlocked = await request(app)
      .post('/api/processing/runs')
      .set(prodAuth)
      .send({
        inputBatchId: 'bat-1',
        inputWeightKg: 50,
        trimWasteKg: 5,
        outputs: [{ productId: 'prd-ribeye', outputWeightKg: 42, trayCount: 42 }],
      });
    expect(prodRunStoreBlocked.status).toBe(403);

    // 2. Store drafts & submits Stock Requisition -> straight to Procurement with notification + rejection reason enforcement
    const draftReq = await request(app)
      .post('/api/store/requisitions')
      .set(storeAuth)
      .send({
        title: 'Weekend Beef Ribeye Replenishment',
        targetBranchId: 'br-1',
        submitNow: false,
        items: [{ productId: 'prd-ribeye', requestedKg: 350, purpose: 'Low chiller reserve' }],
      });
    expect(draftReq.status).toBe(201);
    expect(draftReq.body.requisition.status).toBe(DocumentStatus.DRAFT);

    const reqId = draftReq.body.requisition.id as string;
    const submitRes = await request(app)
      .patch(`/api/store/requisitions/${reqId}/submit`)
      .set(storeAuth)
      .send({});
    expect(submitRes.status).toBe(200);
    expect(submitRes.body.requisition.status).toBe(DocumentStatus.PENDING);
    expect(dbState.createdNotifications.some((n) => n.targetRole === Role.PROCUREMENT)).toBe(true);

    // Reject without reason fails (400); reject with reason returns to Store
    const rejectMissingReason = await request(app)
      .post(`/api/store/requisitions/${reqId}/decision`)
      .set(procAuth)
      .send({ decision: 'REJECTED' });
    expect(rejectMissingReason.status).toBe(400);

    const rejected = await request(app)
      .post(`/api/store/requisitions/${reqId}/decision`)
      .set(procAuth)
      .send({ decision: 'REJECTED', rejectionReason: 'Combine with Tuesday lamb order' });
    expect(rejected.status).toBe(200);
    expect(rejected.body.requisition.status).toBe(DocumentStatus.REJECTED);
    expect(rejected.body.requisition.rejectionReason).toContain('Tuesday lamb order');
    expect(dbState.createdNotifications.some((n) => n.targetRole === Role.STORE)).toBe(true);

    // Store resubmits and Procurement approves
    await request(app).patch(`/api/store/requisitions/${reqId}/submit`).set(storeAuth).send({});
    const approvedReq = await request(app)
      .post(`/api/store/requisitions/${reqId}/decision`)
      .set(procAuth)
      .send({ decision: 'APPROVED' });
    expect(approvedReq.status).toBe(200);
    expect(approvedReq.body.requisition.status).toBe(DocumentStatus.APPROVED);

    // 3. Store issues 50 kg to Production -> rejects return releases reservation -> second issue confirmed by Production
    const issue1 = await request(app)
      .post('/api/store/movements/issue-to-production')
      .set(storeAuth)
      .send({ batchId: 'bat-1', quantityKg: 50, notes: 'Morning trim shift' });
    expect(issue1.status).toBe(201);
    expect(issue1.body.movement.status).toBe(DocumentStatus.PENDING);
    expect(dbState.batch.reservedKg).toBe(50);

    const rejectMissingMovReason = await request(app)
      .post(`/api/store/movements/${issue1.body.movement.id}/reject`)
      .set(prodAuth)
      .send({ rejectionReason: 'a' });
    expect(rejectMissingMovReason.status).toBe(400);

    const rejectedMov = await request(app)
      .post(`/api/store/movements/${issue1.body.movement.id}/reject`)
      .set(prodAuth)
      .send({ rejectionReason: 'Wrong primal cut issued' });
    expect(rejectedMov.status).toBe(200);
    expect(rejectedMov.body.movement.status).toBe(DocumentStatus.REJECTED);
    expect(dbState.batch.reservedKg).toBe(0);

    const issue2 = await request(app)
      .post('/api/store/movements/issue-to-production')
      .set(storeAuth)
      .send({ batchId: 'bat-1', quantityKg: 40 });
    expect(issue2.status).toBe(201);
    expect(dbState.batch.reservedKg).toBe(40);

    const receivedProd = await request(app)
      .post(`/api/store/movements/${issue2.body.movement.id}/receive`)
      .set(prodAuth)
      .send({});
    expect(receivedProd.status).toBe(200);
    expect(receivedProd.body.movement.status).toBe(DocumentStatus.COMPLETED);
    expect(dbState.batch.remainingKg).toBe(160);
    expect(dbState.batch.reservedKg).toBe(0);

    // 4. Production sends finished outputs: back to Store (pending intake -> Store receives), to Butchery, and to Customer Order
    const returnToStore = await request(app)
      .post('/api/store/movements/from-production')
      .set(prodAuth)
      .send({ batchId: 'bat-prod-1', quantityKg: 20, destination: 'STORE', toColdRoomId: 'cr-1' });
    expect(returnToStore.status).toBe(201);
    expect(returnToStore.body.movement.status).toBe(DocumentStatus.PENDING);
    expect(dbState.prodBatch.reservedKg).toBe(20);

    const storeAcceptReturn = await request(app)
      .post(`/api/store/movements/${returnToStore.body.movement.id}/receive`)
      .set(storeAuth)
      .send({ toColdRoomId: 'cr-2' });
    expect(storeAcceptReturn.status).toBe(200);
    expect(storeAcceptReturn.body.movement.status).toBe(DocumentStatus.COMPLETED);
    expect(dbState.prodBatch.remainingKg).toBe(40);
    expect(dbState.prodBatch.reservedKg).toBe(0);

    const sendButchery = await request(app)
      .post('/api/store/movements/from-production')
      .set(prodAuth)
      .send({ batchId: 'bat-prod-1', quantityKg: 15, destination: 'BUTCHERY', targetBranchId: 'br-2' });
    expect(sendButchery.status).toBe(201);
    expect(sendButchery.body.movement.status).toBe(DocumentStatus.COMPLETED);
    expect(dbState.prodBatch.remainingKg).toBe(25);

    const sendOrder = await request(app)
      .post('/api/store/movements/from-production')
      .set(prodAuth)
      .send({ batchId: 'bat-prod-1', quantityKg: 10, destination: 'ORDER', targetOrderId: 'ord-1' });
    expect(sendOrder.status).toBe(201);
    expect(sendOrder.body.movement.status).toBe(DocumentStatus.COMPLETED);
    expect(dbState.prodBatch.remainingKg).toBe(15);
    expect(dbState.order.status).toBe(OrderStatus.PACKING);
  });

  it('Stage 2 Procurement workflow: cash headroom guard, Finance-first + backup approvals, LPO print/send lock, and supplier invoice uploads', async () => {
    const procAuth = authHeadersFor(Role.PROCUREMENT);
    const finAuth = authHeadersFor(Role.FINANCE);
    const opsAuth = authHeadersFor(Role.OPS);
    const storeAuth = authHeadersFor(Role.STORE);

    // 1. Over-cash LPO blocked (500k + 100k = 600k available; 650k LPO -> 409 INSUFFICIENT_ACCOUNT_CASH)
    const tooBigPo = await request(app)
      .post('/api/purchases/orders')
      .set(procAuth)
      .send({
        supplierId: 'sup-1',
        destinationBranchId: 'br-1',
        expectedDate: '2026-12-15',
        items: [{ productId: 'prd-ribeye', orderedKg: 1300, unitCostPerKg: 500 }],
      });
    expect(tooBigPo.status).toBe(409);
    expect(tooBigPo.body.error.code).toBe('INSUFFICIENT_ACCOUNT_CASH');

    // 2. Save Draft LPO -> Blocked from Printing, Sending & Receiving while DRAFT
    const draftPoRes = await request(app)
      .post('/api/purchases/orders')
      .set(procAuth)
      .send({
        supplierId: 'sup-1',
        destinationBranchId: 'br-1',
        expectedDate: '2026-12-15',
        saveAsDraft: true,
        items: [{ productId: 'prd-ribeye', orderedKg: 200, unitCostPerKg: 500 }],
      });
    expect(draftPoRes.status).toBe(201);
    const poId = draftPoRes.body.purchaseOrder.id;
    expect(draftPoRes.body.purchaseOrder.docStatus).toBe(DocumentStatus.DRAFT);

    const blockedPrintDraft = await request(app)
      .get(`/api/purchases/orders/${poId}/printable`)
      .set(procAuth);
    expect(blockedPrintDraft.status).toBe(403);
    expect(blockedPrintDraft.body.error.code).toBe('LPO_NOT_APPROVED');

    const blockedSendDraft = await request(app)
      .post(`/api/purchases/orders/${poId}/send-to-supplier`)
      .set(procAuth)
      .send({ channel: 'WhatsApp' });
    expect(blockedSendDraft.status).toBe(403);

    // 3. Submit LPO to Finance -> Reject without reason 400 -> Reject with reason -> Edit & Resubmit -> Manager backup approve
    const submittedPo = await request(app)
      .patch(`/api/purchases/orders/${poId}/submit`)
      .set(procAuth)
      .send({});
    expect(submittedPo.status).toBe(200);
    expect(submittedPo.body.purchaseOrder.docStatus).toBe(DocumentStatus.PENDING);
    expect(dbState.createdNotifications.some((n) => n.targetRole === Role.FINANCE)).toBe(true);

    const badReject = await request(app)
      .post(`/api/purchases/orders/${poId}/decision`)
      .set(finAuth)
      .send({ decision: 'REJECTED', rejectionReason: 'no' });
    expect(badReject.status).toBe(400);

    const rejectedPo = await request(app)
      .post(`/api/purchases/orders/${poId}/decision`)
      .set(finAuth)
      .send({ decision: 'REJECTED', rejectionReason: 'Negotiate KES 480/kg rate' });
    expect(rejectedPo.status).toBe(200);
    expect(rejectedPo.body.purchaseOrder.docStatus).toBe(DocumentStatus.REJECTED);
    expect(rejectedPo.body.purchaseOrder.rejectionReason).toContain('Negotiate KES 480/kg');

    // Resubmit adjusted LPO -> Ops Manager acts as backup approver when Finance is away
    const resubmitted = await request(app)
      .patch(`/api/purchases/orders/${poId}/submit`)
      .set(procAuth)
      .send({ items: [{ productId: 'prd-ribeye', orderedKg: 200, unitCostPerKg: 480 }] });
    expect(resubmitted.status).toBe(200);
    expect(resubmitted.body.purchaseOrder.docStatus).toBe(DocumentStatus.PENDING);

    const backupApprove = await request(app)
      .post(`/api/purchases/orders/${poId}/decision`)
      .set(opsAuth)
      .send({ decision: 'APPROVED' });
    expect(backupApprove.status).toBe(200);
    expect(backupApprove.body.purchaseOrder.docStatus).toBe(DocumentStatus.APPROVED);
    expect(backupApprove.body.purchaseOrder.status).toBe(PurchaseOrderStatus.APPROVED);

    // 4. Print & Send unlocked now -> Send notifies STORE
    const okPrint = await request(app)
      .get(`/api/purchases/orders/${poId}/printable`)
      .set(procAuth);
    expect(okPrint.status).toBe(200);

    const sentRes = await request(app)
      .post(`/api/purchases/orders/${poId}/send-to-supplier`)
      .set(procAuth)
      .send({ channel: 'Email' });
    expect(sentRes.status).toBe(200);
    expect(sentRes.body.purchaseOrder.supplierDispatchChannel).toBe('Email');
    expect(dbState.createdNotifications.some((n) => n.targetRole === Role.STORE)).toBe(true);

    // 5. Procurement uploads supplier invoice BEFORE delivery (payment & delivery tracked separately!)
    const invUpload = await request(app)
      .post(`/api/purchases/orders/${poId}/invoices`)
      .set(procAuth)
      .send({
        supplierInvoiceRef: 'INV-MRL-7741',
        amountKes: 96000,
        invoiceDate: '2026-12-11',
        dueDate: '2026-12-25',
        submitNow: true,
        fileName: 'marula-inv.pdf',
        mimeType: 'application/pdf',
        fileSizeBytes: 12,
        fileDataBase64: Buffer.from('PDF-TEST-123').toString('base64'),
      });
    expect(invUpload.status).toBe(201);
    const invId = invUpload.body.invoice.id;
    expect(invUpload.body.invoice.status).toBe(DocumentStatus.PENDING);

    // Store cannot approve invoice payments (403); Finance approves payment
    const storeInvTry = await request(app)
      .post(`/api/purchases/invoices/${invId}/decision`)
      .set(storeAuth)
      .send({ decision: 'APPROVED' });
    expect(storeInvTry.status).toBe(403);

    const finInvApprove = await request(app)
      .post(`/api/purchases/invoices/${invId}/decision`)
      .set(finAuth)
      .send({ decision: 'APPROVED' });
    expect(finInvApprove.status).toBe(200);
    expect(finInvApprove.body.invoice.status).toBe(DocumentStatus.APPROVED);
  });

  it('Stage 3 Finance & Accounts workflow: pays approved invoice from CashAccount, decides Money In/Out, tracks client debt/statement/reminder, records daily sales & cash flow', async () => {
    const finAuth = authHeadersFor(Role.FINANCE);
    const opsAuth = authHeadersFor(Role.OPS);
    const cashierAuth = authHeadersFor(Role.CASHIER);
    const procAuth = authHeadersFor(Role.PROCUREMENT);

    // 1. Setup approved supplier invoice via Stage 2 endpoint
    const poRes = await request(app)
      .post('/api/purchases/orders')
      .set(procAuth)
      .send({
        supplierId: 'sup-1',
        destinationBranchId: 'br-1',
        expectedDate: '2026-12-12',
        saveAsDraft: false,
        items: [{ productId: 'prd-ribeye', orderedKg: 100, unitCostPerKg: 500 }],
      });
    expect(poRes.status).toBe(201);
    const poId = poRes.body.purchaseOrder.id;

    await request(app)
      .post(`/api/purchases/orders/${poId}/decision`)
      .set(finAuth)
      .send({ decision: 'APPROVED' });

    const invRes = await request(app)
      .post(`/api/purchases/orders/${poId}/invoices`)
      .set(procAuth)
      .send({
        supplierInvoiceRef: 'ABT-INV-S3',
        amountKes: 50000,
        invoiceDate: '2026-12-11',
        submitNow: true,
      });
    const invId = invRes.body.invoice.id;

    // Attempting payment before Finance approves invoice -> 409
    const payBeforeApprove = await request(app)
      .post(`/api/purchases/invoices/${invId}/pay`)
      .set(finAuth)
      .send({
        cashAccountId: 'acc-1',
        paymentMethod: 'BANK',
        paymentReference: 'KCB-EARLY-01',
      });
    expect(payBeforeApprove.status).toBe(409);

    await request(app)
      .post(`/api/purchases/invoices/${invId}/decision`)
      .set(finAuth)
      .send({ decision: 'APPROVED' });

    // Finance pays approved invoice from KCB Bank (500k -> 450k)
    const payInvRes = await request(app)
      .post(`/api/purchases/invoices/${invId}/pay`)
      .set(finAuth)
      .send({
        cashAccountId: 'acc-1',
        paymentMethod: 'BANK',
        paymentReference: 'KCB-EFT-8821',
      });
    expect(payInvRes.status).toBe(201);
    expect(payInvRes.body.invoice.status).toBe(DocumentStatus.COMPLETED);
    expect(dbState.cashAccounts[0].balanceKes).toBe(450000);
    expect(dbState.supplier.payableBalanceKes).toBe(50000);

    // 2. Money In / Out workflow: Cashier submits Money Out -> Finance rejects empty fails -> rejects with reason -> resubmitted -> OPS backup approves
    const cashierCashOut = await request(app)
      .post('/api/finance/cash-transactions')
      .set(cashierAuth)
      .send({
        direction: 'OUT',
        category: 'PETTY_CASH',
        cashAccountId: 'acc-2',
        amountKes: 15000,
        description: 'Packaging bags & ice blocks',
        submitNow: true,
      });
    expect(cashierCashOut.status).toBe(201);
    const txId = cashierCashOut.body.cashTransaction.id;
    expect(cashierCashOut.body.cashTransaction.status).toBe(DocumentStatus.PENDING);

    // Reject without reason -> 400
    const rejectEmpty = await request(app)
      .post(`/api/finance/cash-transactions/${txId}/decision`)
      .set(finAuth)
      .send({ decision: 'REJECTED', rejectionReason: '' });
    expect(rejectEmpty.status).toBe(400);

    const rejectOk = await request(app)
      .post(`/api/finance/cash-transactions/${txId}/decision`)
      .set(finAuth)
      .send({ decision: 'REJECTED', rejectionReason: 'Attach ETR slip ref' });
    expect(rejectOk.status).toBe(200);
    expect(rejectOk.body.cashTransaction.status).toBe(DocumentStatus.REJECTED);

    const resubmitTx = await request(app)
      .patch(`/api/finance/cash-transactions/${txId}/submit`)
      .set(cashierAuth)
      .send({});
    expect(resubmitTx.status).toBe(200);
    expect(resubmitTx.body.cashTransaction.status).toBe(DocumentStatus.PENDING);

    const opsApproveTx = await request(app)
      .post(`/api/finance/cash-transactions/${txId}/decision`)
      .set(opsAuth)
      .send({ decision: 'APPROVED' });
    expect(opsApproveTx.status).toBe(200);
    expect(opsApproveTx.body.cashTransaction.status).toBe(DocumentStatus.COMPLETED);
    expect(dbState.cashAccounts[1].balanceKes).toBe(85000);

    // 3. Client Debt + Settlement + Statement + WhatsApp Reminder
    const debtRes = await request(app)
      .post('/api/finance/customers/cust-1/debts')
      .set(finAuth)
      .send({
        branchId: 'br-1',
        referenceCode: 'OB-INV-109',
        description: 'Unpaid corporate hotel meat delivery',
        amountKes: 40000,
        dueDate: '2026-12-01',
      });
    expect(debtRes.status).toBe(201);
    const debtId = debtRes.body.debt.id;
    expect(dbState.customer.currentBalanceKes).toBe(340000);

    const settleDebtRes = await request(app)
      .post(`/api/finance/customers/cust-1/debts/${debtId}/settle`)
      .set(finAuth)
      .send({
        amountKes: 40000,
        cashAccountId: 'acc-1',
        method: 'BANK',
        referenceCode: 'KCB-REC-401',
      });
    expect(settleDebtRes.status).toBe(201);
    expect(settleDebtRes.body.debt.status).toBe(DocumentStatus.COMPLETED);
    expect(dbState.cashAccounts[0].balanceKes).toBe(490000);

    const statementRes = await request(app)
      .get('/api/finance/customers/cust-1/statement')
      .set(finAuth);
    expect(statementRes.status).toBe(200);
    expect(statementRes.body.statementLines.length).toBeGreaterThanOrEqual(2);

    const remindRes = await request(app)
      .post('/api/finance/customers/cust-1/reminder')
      .set(finAuth)
      .send({ channel: 'WHATSAPP' });
    expect(remindRes.status).toBe(200);

    // 4. Finance records Butchery Daily Sale + checks Cash Flow & P&L
    const dailySaleRes = await request(app)
      .post('/api/finance/butchery-sales')
      .set(finAuth)
      .send({
        branchId: 'br-1',
        saleDate: '2026-12-11',
        cashKes: 45000,
        mpesaKes: 80000,
        bankKes: 0,
        creditKes: 15000,
        estimatedCogsKes: 98000,
        totalKgSold: 190,
        receiptsCount: 34,
        cashAccountId: 'acc-2',
        notes: 'Nakuru HQ retail counter day total',
      });
    expect(dailySaleRes.status).toBe(201);
    expect(dailySaleRes.body.butcherySale.status).toBe(DocumentStatus.COMPLETED);
    // Cash + M-Pesa (125k) added to Cash Safe (85k -> 210k)
    expect(dbState.cashAccounts[1].balanceKes).toBe(210000);

    const cashFlowRes = await request(app)
      .get('/api/finance/cash-flow')
      .set(finAuth);
    expect(cashFlowRes.status).toBe(200);
    expect(cashFlowRes.body.totalInflowsKes).toBeGreaterThanOrEqual(165000);
    expect(cashFlowRes.body.totalOutflowsKes).toBeGreaterThanOrEqual(65000);

    // Cashier blocked from company Cash Flow Statement (403)
    const cashierCashFlowTry = await request(app)
      .get('/api/finance/cash-flow')
      .set(cashierAuth);
    expect(cashierCashFlowTry.status).toBe(403);

    const pnlRes = await request(app).get('/api/reports/pnl').set(finAuth);
    expect(pnlRes.status).toBe(200);
    expect(pnlRes.body.butcheryDailySalesRevenueKes).toBe(140000);
    expect(pnlRes.body.dailySalesSeries.length).toBeGreaterThanOrEqual(1);
    expect(pnlRes.body.monthlySalesSeries.length).toBeGreaterThanOrEqual(1);
  });

  it('Stage 4 Cashier workflow: exposes masked destination accounts without balances, tracks Cashier daily sales & Money In/Out Draft->Pending->Reject->Resubmit->Approve loop', async () => {
    const cashierAuth = authHeadersFor(Role.CASHIER);
    const finAuth = authHeadersFor(Role.FINANCE);

    // 1. Cashier overview masks CashAccount balances & cashSummary while providing account targets
    const overview = await request(app).get('/api/finance/overview').set(cashierAuth);
    expect(overview.status).toBe(200);
    expect(overview.body.cashSummary).toBeNull();
    expect(overview.body.cashAccounts.length).toBe(2);
    expect(overview.body.cashAccounts.every((a: { balanceKes: number }) => a.balanceKes === 0)).toBe(true);

    // 2. Cashier drafts & submits Butchery Daily Sale -> Finance rejects w/ reason -> Cashier revises & resubmits -> Finance approves
    const draftSale = await request(app)
      .post('/api/finance/butchery-sales')
      .set(cashierAuth)
      .send({
        branchId: 'br-2',
        saleDate: '2026-12-11',
        cashKes: 20000,
        mpesaKes: 30000,
        bankKes: 0,
        creditKes: 0,
        totalKgSold: 80,
        receiptsCount: 15,
        cashAccountId: 'acc-2',
        notes: 'Afternoon shift draft',
        saveAsDraft: true,
      });
    expect(draftSale.status).toBe(201);
    const saleId = draftSale.body.butcherySale.id;
    expect(draftSale.body.butcherySale.status).toBe(DocumentStatus.DRAFT);

    const submitSale = await request(app)
      .patch(`/api/finance/butchery-sales/${saleId}/submit`)
      .set(cashierAuth)
      .send({});
    expect(submitSale.status).toBe(200);
    expect(submitSale.body.butcherySale.status).toBe(DocumentStatus.PENDING);

    // Cashier blocked from approving own daily sale (403)
    const selfApprove = await request(app)
      .post(`/api/finance/butchery-sales/${saleId}/decision`)
      .set(cashierAuth)
      .send({ decision: 'APPROVED' });
    expect(selfApprove.status).toBe(403);

    // Finance rejects w/ mandatory reason
    const rejSale = await request(app)
      .post(`/api/finance/butchery-sales/${saleId}/decision`)
      .set(finAuth)
      .send({ decision: 'REJECTED', rejectionReason: 'Add missing M-Pesa Kes 5,000 slip' });
    expect(rejSale.status).toBe(200);
    expect(rejSale.body.butcherySale.status).toBe(DocumentStatus.REJECTED);

    // Cashier revises amount on resubmit -> Finance approves -> Cash Safe increases by revised total (55,000)
    const resubmitRevised = await request(app)
      .patch(`/api/finance/butchery-sales/${saleId}/submit`)
      .set(cashierAuth)
      .send({ mpesaKes: 35000, notes: 'Corrected M-Pesa total included' });
    expect(resubmitRevised.status).toBe(200);
    expect(resubmitRevised.body.butcherySale.status).toBe(DocumentStatus.PENDING);
    expect(Number(resubmitRevised.body.butcherySale.totalSalesKes)).toBe(55000);

    const finApproveSale = await request(app)
      .post(`/api/finance/butchery-sales/${saleId}/decision`)
      .set(finAuth)
      .send({ decision: 'APPROVED' });
    expect(finApproveSale.status).toBe(200);
    expect(finApproveSale.body.butcherySale.status).toBe(DocumentStatus.COMPLETED);
    expect(dbState.cashAccounts[1].balanceKes).toBe(155000);

    // 3. Cashier creates Draft Money In -> submits revised amount -> Finance approves
    const draftIn = await request(app)
      .post('/api/finance/cash-transactions')
      .set(cashierAuth)
      .send({
        direction: 'IN',
        category: 'FLOAT_TOPUP',
        cashAccountId: 'acc-2',
        amountKes: 10000,
        description: 'Morning change float deposit',
        submitNow: false,
      });
    expect(draftIn.status).toBe(201);
    const txId = draftIn.body.cashTransaction.id;
    expect(draftIn.body.cashTransaction.status).toBe(DocumentStatus.DRAFT);

    const submitTxRevised = await request(app)
      .patch(`/api/finance/cash-transactions/${txId}/submit`)
      .set(cashierAuth)
      .send({ amountKes: 12000, description: 'Adjusted change float deposit' });
    expect(submitTxRevised.status).toBe(200);
    expect(submitTxRevised.body.cashTransaction.status).toBe(DocumentStatus.PENDING);

    const approveTx = await request(app)
      .post(`/api/finance/cash-transactions/${txId}/decision`)
      .set(finAuth)
      .send({ decision: 'APPROVED' });
    expect(approveTx.status).toBe(200);
    expect(approveTx.body.cashTransaction.status).toBe(DocumentStatus.COMPLETED);
    expect(dbState.cashAccounts[1].balanceKes).toBe(167000);
  });

  it('Guided Store workflow: supports SENT_BACK request -> edit & resubmit, enforces Finish My Day unfinished reason, and blocks unapproved GRN', async () => {
    const storeAuth = authHeadersFor(Role.STORE);
    const procAuth = authHeadersFor(Role.PROCUREMENT);
    const opsAuth = authHeadersFor(Role.OPS);

    // 1. Store creates & sends Request to buy -> Procurement sends back (SENT_BACK)
    const createReq = await request(app)
      .post('/api/store/requisitions')
      .set(storeAuth)
      .send({
        title: 'Need ribeye for weekend',
        targetBranchId: 'br-1',
        submitNow: true,
        items: [{ productId: 'prd-ribeye', requestedKg: 120, purpose: 'Low stock' }],
      });
    expect(createReq.status).toBe(201);
    const reqId = createReq.body.requisition.id as string;
    expect(createReq.body.requisition.status).toBe(DocumentStatus.PENDING);

    // Send back without reason -> 400
    const sendBackNoReason = await request(app)
      .post(`/api/store/requisitions/${reqId}/decision`)
      .set(procAuth)
      .send({ decision: 'SENT_BACK', rejectionReason: '' });
    expect(sendBackNoReason.status).toBe(400);
    expect(sendBackNoReason.body.error.code).toBe('REJECTION_REASON_REQUIRED');

    // Send back with plain reason -> returns to DRAFT and notifies Store
    const sendBackOk = await request(app)
      .post(`/api/store/requisitions/${reqId}/decision`)
      .set(procAuth)
      .send({ decision: 'SENT_BACK', rejectionReason: 'Reduce from 120 kg to 80 kg' });
    expect(sendBackOk.status).toBe(200);
    expect(sendBackOk.body.requisition.status).toBe(DocumentStatus.DRAFT);
    expect(sendBackOk.body.requisition.rejectionReason).toBe('Reduce from 120 kg to 80 kg');
    expect(
      dbState.createdNotifications.some(
        (n) => n.targetRole === Role.STORE && String(n.title).includes('Fix & Send Again')
      )
    ).toBe(true);

    // Store fixes title & weight and resubmits in place
    const resubmitFixed = await request(app)
      .patch(`/api/store/requisitions/${reqId}/submit`)
      .set(storeAuth)
      .send({
        title: 'Need ribeye for weekend (80 kg)',
        notes: 'Adjusted as requested',
        items: [{ productId: 'prd-ribeye', requestedKg: 80, purpose: 'Updated kg' }],
      });
    expect(resubmitFixed.status).toBe(200);
    expect(resubmitFixed.body.requisition.status).toBe(DocumentStatus.PENDING);
    expect(resubmitFixed.body.requisition.rejectionReason).toBeNull();
    expect(resubmitFixed.body.requisition.title).toBe('Need ribeye for weekend (80 kg)');

    // Manager (OPS) backup approves
    const opsApproveReq = await request(app)
      .post(`/api/store/requisitions/${reqId}/decision`)
      .set(opsAuth)
      .send({ decision: 'APPROVED' });
    expect(opsApproveReq.status).toBe(200);
    expect(opsApproveReq.body.requisition.status).toBe(DocumentStatus.APPROVED);

    // 2. Server-side approval lock: unapproved PO cannot be received by Store
    dbState.po.status = PurchaseOrderStatus.PENDING_FINANCE_APPROVAL;
    const blockedGrn = await request(app)
      .post('/api/purchases/grn')
      .set(storeAuth)
      .send({
        poId: 'po-1',
        coldRoomId: 'cr-1',
        receivedWeightKg: 100,
        tempAtIntakeC: 1.5,
        qualityGrade: 'Prime A',
        qualityPassed: true,
        expiryDate: '2026-12-22',
      });
    expect(blockedGrn.status).toBe(409);
    expect(blockedGrn.body.error.code).toBe('PO_NOT_APPROVED');

    // 3. Finish My Day handover: unfinished items without reason -> 400 HANDOVER_REASON_REQUIRED
    const missingReasonHandover = await request(app)
      .post('/api/store/handover')
      .set(storeAuth)
      .send({
        doneItems: ['Accept meat returned from Production'],
        unfinishedItems: ['Receive waiting meat from suppliers'],
        carryToTomorrow: ['1 approved supplier delivery still expected'],
      });
    expect(missingReasonHandover.status).toBe(400);
    expect(missingReasonHandover.body.error.code).toBe('HANDOVER_REASON_REQUIRED');

    // Finish My Day with clear reason -> 201, persists audit handover, notifies OPS (Manager) & ADMIN (CEO)
    const okHandover = await request(app)
      .post('/api/store/handover')
      .set(storeAuth)
      .send({
        doneItems: ['Accept meat returned from Production', 'Give today\'s meat to Production'],
        unfinishedItems: ['Receive waiting meat from suppliers'],
        carryToTomorrow: ['1 approved supplier delivery still expected'],
        unfinishedReason: 'Supplier truck was delayed on Nakuru road',
        notes: 'Chillers locked at 5:30 PM',
      });
    expect(okHandover.status).toBe(201);
    expect(okHandover.body.handover.unfinishedReason).toBe('Supplier truck was delayed on Nakuru road');
    expect(
      dbState.createdNotifications.some(
        (n) => n.targetRole === Role.OPS && n.referenceType === 'shift_handover'
      )
    ).toBe(true);
    expect(
      dbState.createdNotifications.some(
        (n) => n.targetRole === Role.ADMIN && n.referenceType === 'shift_handover'
      )
    ).toBe(true);
  });

  it('Full End-to-End Guided Flow: Restocking (with Send Back) -> Store GRN -> Production -> Customer Order -> Truck Delivery -> Payment -> Cashier Send Back -> Finish My Day', async () => {
    const storeAuth = authHeadersFor(Role.STORE);
    const procAuth = authHeadersFor(Role.PROCUREMENT);
    const finAuth = authHeadersFor(Role.FINANCE);
    const prodAuth = authHeadersFor(Role.PRODUCTION);
    const opsAuth = authHeadersFor(Role.OPS);
    const cashierAuth = authHeadersFor(Role.CASHIER);
    const adminAuth = authHeadersFor(Role.ADMIN);

    // ------------------------------------------------------------------
    // STAGE 1: Store creates Request to buy -> Procurement sends back -> Store fixes & resends -> Procurement approves
    // ------------------------------------------------------------------
    const reqCreate = await request(app)
      .post('/api/store/requisitions')
      .set(storeAuth)
      .send({
        title: 'Weekend beef restock',
        targetBranchId: 'br-1',
        submitNow: true,
        items: [{ productId: 'prd-ribeye', requestedKg: 150, purpose: 'Low chiller stock' }],
      });
    expect(reqCreate.status).toBe(201);
    const reqId = reqCreate.body.requisition.id as string;

    const reqSendBack = await request(app)
      .post(`/api/store/requisitions/${reqId}/decision`)
      .set(procAuth)
      .send({ decision: 'SENT_BACK', rejectionReason: 'Change quantity to 100 kg for today' });
    expect(reqSendBack.status).toBe(200);
    expect(reqSendBack.body.requisition.status).toBe(DocumentStatus.DRAFT);

    const reqResubmit = await request(app)
      .patch(`/api/store/requisitions/${reqId}/submit`)
      .set(storeAuth)
      .send({
        title: 'Weekend beef restock (100 kg)',
        items: [{ productId: 'prd-ribeye', requestedKg: 100, purpose: 'Adjusted to 100 kg' }],
      });
    expect(reqResubmit.status).toBe(200);
    expect(reqResubmit.body.requisition.status).toBe(DocumentStatus.PENDING);

    const reqApprove = await request(app)
      .post(`/api/store/requisitions/${reqId}/decision`)
      .set(procAuth)
      .send({ decision: 'APPROVED' });
    expect(reqApprove.status).toBe(200);
    expect(reqApprove.body.requisition.status).toBe(DocumentStatus.APPROVED);

    // ------------------------------------------------------------------
    // STAGE 2: Procurement raises Supplier Order (LPO) -> Finance sends back (SENT_BACK) -> Print/Send/GRN blocked -> Resubmit -> Finance approves -> Send to Supplier
    // ------------------------------------------------------------------
    const poCreate = await request(app)
      .post('/api/purchases/orders')
      .set(procAuth)
      .send({
        supplierId: 'sup-1',
        destinationBranchId: 'br-1',
        expectedDate: '2026-12-18',
        requisitionId: reqId,
        saveAsDraft: false,
        items: [{ productId: 'prd-ribeye', orderedKg: 100, unitCostPerKg: 500 }],
      });
    expect(poCreate.status).toBe(201);
    const poId = poCreate.body.purchaseOrder.id as string;
    expect(poCreate.body.purchaseOrder.docStatus).toBe(DocumentStatus.PENDING);

    // Finance sends LPO back for correction (returns to DRAFT)
    const poSendBack = await request(app)
      .post(`/api/purchases/orders/${poId}/decision`)
      .set(finAuth)
      .send({ decision: 'SENT_BACK', rejectionReason: 'Negotiate down to KSh 480/kg' });
    expect(poSendBack.status).toBe(200);
    expect(poSendBack.body.purchaseOrder.docStatus).toBe(DocumentStatus.DRAFT);
    expect(
      dbState.createdNotifications.some(
        (n) => n.targetRole === Role.PROCUREMENT && String(n.title).includes('Fix & Send Again')
      )
    ).toBe(true);

    // Server-enforced approval gate: cannot send draft LPO to supplier or receive GRN before Finance approves
    const blockedSend = await request(app)
      .post(`/api/purchases/orders/${poId}/send-to-supplier`)
      .set(procAuth)
      .send({ channel: 'WhatsApp' });
    expect(blockedSend.status).toBe(403);
    expect(blockedSend.body.error.code).toBe('LPO_NOT_APPROVED');

    const blockedGrn = await request(app)
      .post('/api/purchases/grn')
      .set(storeAuth)
      .send({
        poId,
        coldRoomId: 'cr-1',
        receivedWeightKg: 100,
        tempAtIntakeC: 1.5,
        qualityGrade: 'Prime A',
        qualityPassed: true,
        expiryDate: '2026-12-25',
      });
    expect(blockedGrn.status).toBe(409);
    expect(blockedGrn.body.error.code).toBe('PO_NOT_APPROVED');

    // Procurement resubmits LPO -> Finance approves -> Procurement sends to supplier
    const poResubmit = await request(app)
      .patch(`/api/purchases/orders/${poId}/submit`)
      .set(procAuth)
      .send({});
    expect(poResubmit.status).toBe(200);
    expect(poResubmit.body.purchaseOrder.docStatus).toBe(DocumentStatus.PENDING);

    const poApprove = await request(app)
      .post(`/api/purchases/orders/${poId}/decision`)
      .set(finAuth)
      .send({ decision: 'APPROVED' });
    expect(poApprove.status).toBe(200);
    expect(poApprove.body.purchaseOrder.docStatus).toBe(DocumentStatus.APPROVED);
    expect(poApprove.body.purchaseOrder.status).toBe(PurchaseOrderStatus.APPROVED);

    const sendToSup = await request(app)
      .post(`/api/purchases/orders/${poId}/send-to-supplier`)
      .set(procAuth)
      .send({ channel: 'WhatsApp' });
    expect(sendToSup.status).toBe(200);
    expect(sendToSup.body.purchaseOrder.supplierDispatchChannel).toBe('WhatsApp');

    // ------------------------------------------------------------------
    // STAGE 3: Store receives meat (GRN) + Procurement uploads Supplier Bill -> Finance sends back -> Procurement fixes -> CEO backup approves -> Finance pays
    // ------------------------------------------------------------------
    const grnRes = await request(app)
      .post('/api/purchases/grn')
      .set(storeAuth)
      .send({
        poId,
        coldRoomId: 'cr-1',
        receivedWeightKg: 100,
        tempAtIntakeC: 1.6,
        qualityGrade: 'Prime A',
        qualityPassed: true,
        expiryDate: '2026-12-25',
      });
    expect(grnRes.status).toBe(201);
    const receivedBatch = dbState.createdBatches[dbState.createdBatches.length - 1];
    const receivedBatchId = receivedBatch.id as string;
    expect(receivedBatch.locationStage).toBe('STORE');

    const invUpload = await request(app)
      .post(`/api/purchases/orders/${poId}/invoices`)
      .set(procAuth)
      .send({
        supplierInvoiceRef: 'SUP-INV-9901',
        amountKes: 50000,
        invoiceDate: '2026-12-16',
        submitNow: true,
      });
    expect(invUpload.status).toBe(201);
    const invId = invUpload.body.invoice.id as string;

    const invSendBack = await request(app)
      .post(`/api/purchases/invoices/${invId}/decision`)
      .set(finAuth)
      .send({ decision: 'SENT_BACK', rejectionReason: 'Match invoice ref to paper copy SUP-INV-9901A' });
    expect(invSendBack.status).toBe(200);
    expect(invSendBack.body.invoice.status).toBe(DocumentStatus.DRAFT);

    const invFixResubmit = await request(app)
      .patch(`/api/purchases/invoices/${invId}/submit`)
      .set(procAuth)
      .send({ supplierInvoiceRef: 'SUP-INV-9901A', notes: 'Matched paper bill' });
    expect(invFixResubmit.status).toBe(200);
    expect(invFixResubmit.body.invoice.status).toBe(DocumentStatus.PENDING);
    expect(invFixResubmit.body.invoice.supplierInvoiceRef).toBe('SUP-INV-9901A');

    // CEO backup-approves the supplier bill, then Finance pays it
    const invApprove = await request(app)
      .post(`/api/purchases/invoices/${invId}/decision`)
      .set(adminAuth)
      .send({ decision: 'APPROVED' });
    expect(invApprove.status).toBe(200);
    expect(invApprove.body.invoice.status).toBe(DocumentStatus.APPROVED);

    const invPay = await request(app)
      .post(`/api/purchases/invoices/${invId}/pay`)
      .set(finAuth)
      .send({
        cashAccountId: 'acc-1',
        paymentMethod: 'BANK',
        paymentReference: 'KCB-EFT-7788',
      });
    expect(invPay.status).toBe(201);
    expect(invPay.body.invoice.status).toBe(DocumentStatus.COMPLETED);
    expect(dbState.cashAccounts[0].balanceKes).toBe(450000);

    // ------------------------------------------------------------------
    // STAGE 4: Store issues meat to Production -> Production accepts -> Cuts & packs -> Returns finished cuts to Store -> Store accepts
    // ------------------------------------------------------------------
    const issueRes = await request(app)
      .post('/api/store/movements/issue-to-production')
      .set(storeAuth)
      .send({
        batchId: receivedBatchId,
        quantityKg: 80,
        notes: 'Morning cut run',
      });
    expect(issueRes.status).toBe(201);
    const issueMovId = issueRes.body.movement.id as string;

    const prodReceive = await request(app)
      .post(`/api/store/movements/${issueMovId}/receive`)
      .set(prodAuth)
      .send({});
    expect(prodReceive.status).toBe(200);
    expect(prodReceive.body.movement.status).toBe(DocumentStatus.COMPLETED);
    const prodFloorBatch = dbState.createdBatches[dbState.createdBatches.length - 1];
    const prodFloorBatchId = prodFloorBatch.id as string;
    expect(prodFloorBatch.locationStage).toBe('PRODUCTION');

    const cutRun = await request(app)
      .post('/api/processing/runs')
      .set(prodAuth)
      .send({
        inputBatchId: prodFloorBatchId,
        inputWeightKg: 80,
        targetColdRoomId: 'cr-1',
        trimWasteKg: 5,
        outputs: [{ productId: 'prd-ribeye', outputWeightKg: 72, trayCount: 18 }],
        notes: 'Packed 18 trays of Prime Ribeye',
      });
    expect(cutRun.status).toBe(201);
    const finishedBatch = dbState.createdBatches[dbState.createdBatches.length - 1];
    const finishedBatchId = finishedBatch.id as string;
    expect(finishedBatch.locationStage).toBe('PRODUCTION');

    const sendBackToStore = await request(app)
      .post('/api/store/movements/from-production')
      .set(prodAuth)
      .send({
        batchId: finishedBatchId,
        quantityKg: 70,
        destination: 'STORE',
        toColdRoomId: 'cr-1',
        notes: 'Ready for customer order',
      });
    expect(sendBackToStore.status).toBe(201);
    const returnMovId = sendBackToStore.body.movement.id as string;

    const storeAcceptReturn = await request(app)
      .post(`/api/store/movements/${returnMovId}/receive`)
      .set(storeAuth)
      .send({ toColdRoomId: 'cr-1' });
    expect(storeAcceptReturn.status).toBe(200);
    expect(storeAcceptReturn.body.movement.status).toBe(DocumentStatus.COMPLETED);
    const returnedStoreBatch = dbState.createdBatches[dbState.createdBatches.length - 1];
    expect(returnedStoreBatch.locationStage).toBe('STORE');

    // ------------------------------------------------------------------
    // STAGE 5: Manager (OPS) creates Customer Order -> Enters scale weight -> Assigns truck -> Confirms delivery -> Cashier records payment
    // ------------------------------------------------------------------
    const orderCreate = await request(app)
      .post('/api/orders')
      .set(opsAuth)
      .send({
        customerId: 'cust-1',
        branchId: 'br-1',
        deliveryDate: '2026-12-18',
        paymentMode: 'CREDIT',
        lines: [{ productId: 'prd-ribeye', quantityUnits: 40 }],
      });
    expect(orderCreate.status).toBe(201);
    const newOrderId = orderCreate.body.order.id as string;
    const newOrderItemId = orderCreate.body.order.items[0].id as string;
    expect(orderCreate.body.order.status).toBe(OrderStatus.APPROVED);

    const weighRes = await request(app)
      .post(`/api/orders/${newOrderId}/catch-weight`)
      .set(opsAuth)
      .send({
        lines: [{ orderItemId: newOrderItemId, productId: 'prd-ribeye', actualWeightKg: 41.5 }],
        notes: 'Scale verified',
      });
    expect(weighRes.status).toBe(200);
    expect(Number(weighRes.body.order.totalKes)).toBe(41500);

    const truckAssign = await request(app)
      .post('/api/deliveries')
      .set(opsAuth)
      .send({
        orderId: newOrderId,
        vehicleReg: 'KDP 618L',
        driverName: 'Peter Kamau',
        driverPhone: '+254 722 908 114',
        coldBoxTempC: 1.4,
        etaText: '15:00 EAT Today',
      });
    expect(truckAssign.status).toBe(201);
    const dispatchId = truckAssign.body.dispatch.id as string;
    expect(truckAssign.body.dispatch.status).toBe('IN_TRANSIT');

    const confirmDelivered = await request(app)
      .patch(`/api/deliveries/${dispatchId}/status`)
      .set(opsAuth)
      .send({ status: 'DELIVERED', receiverName: 'Naivas Receiving Clerk' });
    expect(confirmDelivered.status).toBe(200);
    expect(confirmDelivered.body.dispatch.status).toBe('DELIVERED');

    const paymentRes = await request(app)
      .post('/api/payments')
      .set(cashierAuth)
      .send({
        customerId: 'cust-1',
        orderId: newOrderId,
        amountKes: 41500,
        method: 'MPESA',
        referenceCode: 'SJK8E2E991',
      });
    expect(paymentRes.status).toBe(201);

    // ------------------------------------------------------------------
    // STAGE 6: Cashier Money Out -> Finance sends back (SENT_BACK) -> Cashier fixes -> Manager backup approves -> Staff Finish My Day
    // ------------------------------------------------------------------
    const cashOut = await request(app)
      .post('/api/finance/cash-transactions')
      .set(cashierAuth)
      .send({
        direction: 'OUT',
        category: 'PETTY_CASH',
        cashAccountId: 'acc-2',
        amountKes: 5000,
        description: 'Packaging bags purchase',
        submitNow: true,
      });
    expect(cashOut.status).toBe(201);
    const cashTxId = cashOut.body.cashTransaction.id as string;

    const cashSendBack = await request(app)
      .post(`/api/finance/cash-transactions/${cashTxId}/decision`)
      .set(finAuth)
      .send({ decision: 'SENT_BACK', rejectionReason: 'Add receipt number from shop' });
    expect(cashSendBack.status).toBe(200);
    expect(cashSendBack.body.cashTransaction.status).toBe(DocumentStatus.DRAFT);

    const cashFix = await request(app)
      .patch(`/api/finance/cash-transactions/${cashTxId}/submit`)
      .set(cashierAuth)
      .send({ description: 'Packaging bags purchase — Receipt #442' });
    expect(cashFix.status).toBe(200);
    expect(cashFix.body.cashTransaction.status).toBe(DocumentStatus.PENDING);

    const cashOpsApprove = await request(app)
      .post(`/api/finance/cash-transactions/${cashTxId}/decision`)
      .set(opsAuth)
      .send({ decision: 'APPROVED' });
    expect(cashOpsApprove.status).toBe(200);
    expect(cashOpsApprove.body.cashTransaction.status).toBe(DocumentStatus.COMPLETED);

    // Finish my day for Cashier (all done)
    const eodRes = await request(app)
      .post('/api/store/handover')
      .set(cashierAuth)
      .send({
        doneItems: ['Match M-Pesa Paybill payments', 'Submit Daily Sales sheet', 'Fix sent-back cash entry'],
        unfinishedItems: [],
        carryToTomorrow: [],
        notes: 'Till balanced to KSh 0 difference',
      });
    expect(eodRes.status).toBe(201);
    expect(eodRes.body.handover.doneItems.length).toBe(3);
  });

  it('serves live notification feed for all roles and keeps Admin read-all isolated from other roles', async () => {
    const adminAuth = authHeadersFor(Role.ADMIN);
    const storeAuth = authHeadersFor(Role.STORE);
    const procAuth = authHeadersFor(Role.PROCUREMENT);
    const cashierAuth = authHeadersFor(Role.CASHIER);
    const butcheryAuth = authHeadersFor(Role.BUTCHERY_SALESPERSON);

    dbState.createdNotifications.push(
      {
        id: 'notif-admin-1',
        targetRole: Role.ADMIN,
        title: 'Shift Handover',
        message: 'End of day summary submitted',
        severity: 'INFO',
        referenceType: 'shift_handover',
        referenceId: 'h-1',
        isRead: false,
        createdAt: new Date('2026-12-15T09:00:00Z'),
      },
      {
        id: 'notif-proc-1',
        targetRole: Role.PROCUREMENT,
        title: 'New Stock Request',
        message: 'Store asked to buy 200 kg beef',
        severity: 'WARNING',
        referenceType: 'requisition',
        referenceId: 'req-99',
        isRead: false,
        createdAt: new Date('2026-12-15T09:05:00Z'),
      },
      {
        id: 'notif-store-1',
        targetRole: Role.STORE,
        title: 'Purchase Order Approved',
        message: 'PO sent to supplier — prepare to receive',
        severity: 'SUCCESS',
        referenceType: 'purchase_order',
        referenceId: 'po-99',
        isRead: false,
        createdAt: new Date('2026-12-15T09:10:00Z'),
      },
      {
        id: 'notif-butchery-1',
        targetRole: Role.BUTCHERY_SALESPERSON,
        title: 'Daily Sheet Sent Back',
        message: 'Check cash total and send again',
        severity: 'WARNING',
        referenceType: 'butchery_sale',
        referenceId: 'bs-99',
        isRead: false,
        createdAt: new Date('2026-12-15T09:12:00Z'),
      }
    );

    // 1. Live feed works for every role (including Cashier & Butchery Salesperson) with no-store header
    const procFeed = await request(app).get('/api/notifications/feed').set(procAuth);
    expect(procFeed.status).toBe(200);
    expect(procFeed.headers['cache-control']).toBe('no-store');
    expect(procFeed.body.unreadCount).toBe(1);
    expect(procFeed.body.notifications).toHaveLength(1);
    expect(procFeed.body.notifications[0].id).toBe('notif-proc-1');

    const cashierFeed = await request(app).get('/api/notifications/feed').set(cashierAuth);
    expect(cashierFeed.status).toBe(200);
    expect(cashierFeed.body.unreadCount).toBe(0);

    const butcheryFeed = await request(app).get('/api/notifications/feed').set(butcheryAuth);
    expect(butcheryFeed.status).toBe(200);
    expect(butcheryFeed.body.unreadCount).toBe(1);
    expect(butcheryFeed.body.notifications[0].id).toBe('notif-butchery-1');

    // Admin sees full team feed
    const adminFeed = await request(app).get('/api/notifications/feed').set(adminAuth);
    expect(adminFeed.status).toBe(200);
    expect(adminFeed.body.notifications).toHaveLength(4);
    expect(adminFeed.body.unreadCount).toBe(4);

    // 2. Admin clicking single notification belonging to Procurement does NOT mutate DB isRead
    const adminReadProc = await request(app)
      .post('/api/store/notifications/notif-proc-1/read')
      .set(adminAuth);
    expect(adminReadProc.status).toBe(200);
    expect(adminReadProc.body.localOnly).toBe(true);
    expect(dbState.createdNotifications.find((n) => n.id === 'notif-proc-1')?.isRead).toBe(false);

    // 3. Admin clicking "Mark all read" only marks Role.ADMIN rows read; Store/Procurement/Butchery stay unread
    const adminReadAll = await request(app)
      .post('/api/store/notifications/read-all')
      .set(adminAuth);
    expect(adminReadAll.status).toBe(200);
    expect(dbState.createdNotifications.find((n) => n.id === 'notif-admin-1')?.isRead).toBe(true);
    expect(dbState.createdNotifications.find((n) => n.id === 'notif-proc-1')?.isRead).toBe(false);
    expect(dbState.createdNotifications.find((n) => n.id === 'notif-store-1')?.isRead).toBe(false);
    expect(dbState.createdNotifications.find((n) => n.id === 'notif-butchery-1')?.isRead).toBe(false);

    // 4. Store cannot mark Procurement's notification read (403), but CAN mark its own read
    const storeCrossRead = await request(app)
      .post('/api/store/notifications/notif-proc-1/read')
      .set(storeAuth);
    expect(storeCrossRead.status).toBe(403);

    const storeOwnRead = await request(app)
      .post('/api/store/notifications/notif-store-1/read')
      .set(storeAuth);
    expect(storeOwnRead.status).toBe(200);
    expect(dbState.createdNotifications.find((n) => n.id === 'notif-store-1')?.isRead).toBe(true);
  });
});

