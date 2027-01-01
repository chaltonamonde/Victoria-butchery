import {
  CashDirection,
  CustomerTier,
  DocumentStatus,
  FinancialPeriodStatus,
  FinancialPeriodType,
  InvoiceStatus,
  LedgerEntryType,
  LpoWorkflowStatus,
  MoneyRequestStatus,
  MoneyRequestType,
  OrderStatus,
  PaymentMode,
  ProductCategory,
  PurchaseOrderStatus,
  RequisitionWorkflowStatus,
  RetailButcheryStatus,
  Role,
  SellingUnit,
  TaxCategory,
} from '@prisma/client';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '../src/config/env.js';
import {
  CSRF_COOKIE_NAME,
  generateOpaqueSecret,
  sha256Hex,
} from '../src/lib/sessions.js';

const { prismaMock, state, mockSessions, resetState } = vi.hoisted(() => {
  const sessions = new Map<string, any>();

  const s = {
    branches: [] as any[],
    coldRooms: [] as any[],
    products: [] as any[],
    customerSpecialPrices: [] as any[],
    customers: [] as any[],
    batches: [] as any[],
    orders: [] as any[],
    invoices: [] as any[],
    creditNotes: [] as any[],
    paymentRecords: [] as any[],
    paymentAllocations: [] as any[],
    suppliers: [] as any[],
    stockRequisitions: [] as any[],
    purchaseOrders: [] as any[],
    cashAccounts: [] as any[],
    cashTransactions: [] as any[],
    expenseRecords: [] as any[],
    moneyRequests: [] as any[],
    clientDebts: [] as any[],
    priceHistory: [] as any[],
    ledger: [] as any[],
    notifications: [] as any[],
    auditLogs: [] as any[],
    periods: [] as any[],
    approvals: [] as any[],
  };

  function reset() {
    s.branches = [
      {
        id: 'br-hq',
        code: 'NKR-HQ',
        name: 'Nakuru Central Plant',
        city: 'Nakuru',
        isCentralPlant: true,
        address: 'Industrial Area',
        phone: '+254700000010',
        butcheryConfig: null,
      },
      {
        id: 'br-glg',
        code: 'GLG-MAIN',
        name: 'Gilgil Main Butchery',
        city: 'Gilgil',
        isCentralPlant: false,
        address: 'Kenyatta Ave, Gilgil',
        phone: '+254700000011',
        butcheryConfig: { retailStatus: RetailButcheryStatus.ACTIVE },
      },
    ];
    s.coldRooms = [
      { id: 'cr-hq', branchId: 'br-hq', name: 'Chiller 1', zoneType: 'PRIMAL_AGING', branch: s.branches[0] },
    ];
    s.products = [
      {
        id: 'prd-ribeye',
        sku: 'BF-RIBEYE',
        name: 'Beef Rib Eye',
        category: ProductCategory.BEEF,
        isRawInput: false,
        unit: SellingUnit.KG,
        unitWeightKg: 1,
        standardCostPerKg: 750,
        reorderLevelKg: 20,
        taxCategory: TaxCategory.EXEMPT,
        etimsItemCode: 'KE1RIB001',
        active: true,
        imageUrl: '/images/beef-primal.jpg',
        createdAt: new Date('2026-10-01T08:00:00Z'),
        updatedAt: new Date('2026-10-01T08:00:00Z'),
        tierPrices: [
          { id: 'ptp-1', productId: 'prd-ribeye', tier: CustomerTier.INTERNAL_BRANCH, priceKes: 850 },
          { id: 'ptp-2', productId: 'prd-ribeye', tier: CustomerTier.KEY_SUPERMARKET, priceKes: 950 },
          { id: 'ptp-3', productId: 'prd-ribeye', tier: CustomerTier.CORPORATE_HOTEL, priceKes: 1000 },
          { id: 'ptp-4', productId: 'prd-ribeye', tier: CustomerTier.SMALL_BUTCHERY, priceKes: 920 },
        ],
      },
    ];
    s.customerSpecialPrices = [];
    s.customers = [
      {
        id: 'cust-samara',
        code: 'HTL-SAMARA',
        name: 'Samara Hotel',
        tier: CustomerTier.CORPORATE_HOTEL,
        city: 'Nakuru',
        route: 'Nakuru CBD',
        branchId: 'br-hq',
        phone: '+254712345678',
        email: 'procurement@samarahotel.co.ke',
        kraPin: 'P051112223S',
        paymentTermsDays: 30,
        creditLimitKes: 2000000,
        currentBalanceKes: 0,
        overdueDays: 0,
        active: true,
        branch: { name: 'Nakuru Central Plant' },
      },
      {
        id: 'cust-other',
        code: 'KEY-NAIVAS',
        name: 'Other Client Ltd',
        tier: CustomerTier.KEY_SUPERMARKET,
        city: 'Naivasha',
        route: 'Naivasha Hwy',
        branchId: 'br-hq',
        phone: '+254799888777',
        email: 'orders@otherclient.co.ke',
        kraPin: 'P059998887K',
        paymentTermsDays: 14,
        creditLimitKes: 500000,
        currentBalanceKes: 0,
        overdueDays: 0,
        active: true,
        branch: { name: 'Nakuru Central Plant' },
      },
    ];
    s.batches = [
      {
        id: 'bat-ribeye-1',
        batchCode: 'NKR-GRN-100',
        productId: 'prd-ribeye',
        branchId: 'br-hq',
        coldRoomId: 'cr-hq',
        initialKg: 500,
        remainingKg: 500,
        reservedKg: 0,
        unitCostPerKg: 750,
        receivedDate: new Date('2026-10-01T08:00:00Z'),
        expiryDate: new Date('2027-02-15T08:00:00Z'),
        sourceType: 'grn',
        locationStage: 'STORE',
        qualityGrade: 'Prime A',
      },
    ];
    s.orders = [
      {
        id: 'ord-other',
        orderNumber: 'VB-ORD-2026-0999',
        customerId: 'cust-other',
        branchId: 'br-hq',
        createdById: 'usr-ops',
        createdAt: new Date('2026-12-05T09:00:00Z'),
        deliveryDate: new Date('2026-12-06T09:00:00Z'),
        status: OrderStatus.APPROVED,
        paymentMode: PaymentMode.CREDIT,
        subtotalKes: 9500,
        vatKes: 0,
        totalKes: 9500,
        notes: 'Other client order',
        items: [
          {
            id: 'oi-other-1',
            orderId: 'ord-other',
            productId: 'prd-ribeye',
            unit: SellingUnit.KG,
            quantity: 10,
            weightKg: 10,
            unitPriceKes: 950,
            lineTotalKes: 9500,
            taxCategory: TaxCategory.EXEMPT,
            vatKes: 0,
            isAddition: false,
            addedAt: new Date('2026-12-05T09:00:00Z'),
            addedById: 'usr-ops',
            addedByName: 'Ops User',
            addedByRole: Role.OPS,
          },
        ],
      },
    ];
    s.invoices = [];
    s.creditNotes = [];
    s.paymentRecords = [];
    s.paymentAllocations = [];
    s.suppliers = [
      {
        id: 'sup-marula',
        code: 'SUP-01',
        name: 'Marula Livestock Suppliers',
        region: 'Laikipia',
        specialty: 'Prime Steers',
        phone: '+254700111222',
        kraPin: 'P051100220M',
        payableBalanceKes: 0,
        rating: 4.9,
      },
    ];
    s.stockRequisitions = [
      {
        id: 'req-1',
        reqNumber: 'VB-REQ-2026-0001',
        title: 'Ribeye Restock Request',
        status: DocumentStatus.APPROVED,
        workflowStatus: RequisitionWorkflowStatus.APPROVED_FOR_LPO,
        targetBranchId: 'br-hq',
        requestedById: 'usr-store',
        requestedByName: 'Store Officer',
        items: [
          {
            id: 'reqi-1',
            requisitionId: 'req-1',
            productId: 'prd-ribeye',
            requestedKg: 150,
            currentStockKg: 20,
          },
        ],
      },
    ];
    s.purchaseOrders = [];
    s.cashAccounts = [
      { id: 'acc-kcb', code: 'BANK-KCB', name: 'KCB Corporate', accountType: 'BANK', balanceKes: 500000, active: true },
      { id: 'acc-mpesa', code: 'MPESA-PAYBILL', name: 'M-Pesa Paybill 522533', accountType: 'MPESA', balanceKes: 150000, active: true },
      { id: 'acc-lpo', code: 'LPO-BUDGET', name: 'LPO Operating Fund', accountType: 'LPO_BUDGET', balanceKes: 30000, active: true },
    ];
    s.cashTransactions = [];
    s.expenseRecords = [];
    s.moneyRequests = [];
    s.clientDebts = [];
    s.priceHistory = [];
    s.ledger = [];
    s.notifications = [];
    s.auditLogs = [];
    s.approvals = [];
    s.periods = [
      {
        id: 'fp-2026',
        periodKey: '2026',
        periodType: FinancialPeriodType.ANNUAL,
        label: 'FY 2026',
        startDate: new Date('2025-12-31T21:00:00Z'),
        endDate: new Date('2026-12-31T20:59:59Z'),
        status: FinancialPeriodStatus.OPEN,
      },
      {
        id: 'fp-2026-11',
        periodKey: '2026-11',
        periodType: FinancialPeriodType.MONTHLY,
        label: 'November 2026',
        startDate: new Date('2026-10-31T21:00:00Z'),
        endDate: new Date('2026-11-30T20:59:59Z'),
        status: FinancialPeriodStatus.OPEN,
      },
      {
        id: 'fp-2026-12',
        periodKey: '2026-12',
        periodType: FinancialPeriodType.MONTHLY,
        label: 'December 2026',
        startDate: new Date('2026-11-30T21:00:00Z'),
        endDate: new Date('2026-12-31T20:59:59Z'),
        status: FinancialPeriodStatus.OPEN,
      },
    ];
    sessions.clear();
  }

  function hydrateOrder(o: any) {
    const cust = s.customers.find((c) => c.id === o.customerId) ?? null;
    const br = s.branches.find((b) => b.id === o.branchId) ?? s.branches[0];
    const items = (o.items ?? []).map((it: any) => ({
      ...it,
      product: s.products.find((p) => p.id === it.productId) ?? s.products[0],
      invoiceLine:
        s.invoices
          .filter((inv) => inv.status !== InvoiceStatus.CANCELLED)
          .flatMap((inv) => inv.lines ?? [])
          .find((il) => il.orderItemId === it.id) ?? null,
    }));
    const invs = s.invoices.filter((inv) => inv.orderId === o.id);
    return {
      ...o,
      customer: cust,
      branch: br,
      items,
      invoices: invs.map((inv) => ({
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        isSupplementary: inv.isSupplementary,
        status: inv.status,
        issueDate: inv.issueDate,
        dueDate: inv.dueDate,
        totalKes: inv.totalKes,
        paidKes: inv.paidKes,
        creditedKes: inv.creditedKes,
      })),
    };
  }

  function hydrateInvoice(inv: any) {
    const cust = s.customers.find((c) => c.id === inv.customerId) ?? null;
    const br = s.branches.find((b) => b.id === inv.branchId) ?? s.branches[0];
    const ord = s.orders.find((o) => o.id === inv.orderId) ?? null;
    const lines = (inv.lines ?? []).map((l: any) => ({
      ...l,
      product: s.products.find((p) => p.id === l.productId) ?? s.products[0],
    }));
    const creditNotes = s.creditNotes.filter((cn) => cn.invoiceId === inv.id);
    const allocations = s.paymentAllocations
      .filter((a) => a.invoiceId === inv.id)
      .map((a) => ({
        ...a,
        payment: s.paymentRecords.find((p) => p.id === a.paymentId) ?? null,
      }));
    return {
      ...inv,
      customer: cust,
      branch: br,
      order: ord,
      lines,
      creditNotes,
      allocations,
    };
  }

  function hydrateMoneyRequest(r: any) {
    return {
      ...r,
      sourceAccount: s.cashAccounts.find((a) => a.id === r.sourceAccountId) ?? null,
      targetAccount: s.cashAccounts.find((a) => a.id === r.targetAccountId) ?? null,
    };
  }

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
        const b = s.branches.find((x) => x.id === where.id);
        if (!b) throw new Error('Branch not found');
        return b;
      }),
    },
    product: {
      findMany: vi.fn(async () => s.products),
      findUnique: vi.fn(async ({ where }: any) =>
        s.products.find((p) => (where.id ? p.id === where.id : p.sku === where.sku)) ?? null
      ),
      findUniqueOrThrow: vi.fn(async ({ where }: any) => {
        const p = s.products.find((x) => x.id === where.id);
        if (!p) throw new Error('Product not found');
        return p;
      }),
      create: vi.fn(async ({ data }: any) => {
        const id = `prd-${s.products.length + 1}`;
        const tPrices = (data.tierPrices?.create ?? []).map((t: any, i: number) => ({
          id: `ptp-${id}-${i + 1}`,
          productId: id,
          ...t,
        }));
        const created = {
          id,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
          tierPrices: tPrices,
        };
        s.products.push(created);
        return created;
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
        if (existing) {
          existing.priceKes = update.priceKes;
          return existing;
        }
        const row = { id: `ptp-${p.id}-${p.tierPrices.length + 1}`, ...create };
        p.tierPrices.push(row);
        return row;
      }),
    },
    customerProductPrice: {
      findMany: vi.fn(async ({ where }: any = {}) =>
        s.customerSpecialPrices
          .filter((cp) => {
            if (where?.active !== undefined && cp.active !== where.active) return false;
            if (where?.customerId && cp.customerId !== where.customerId) return false;
            return true;
          })
          .map((cp) => ({
            ...cp,
            customer: s.customers.find((c) => c.id === cp.customerId) ?? null,
            product: s.products.find((p) => p.id === cp.productId) ?? null,
          }))
      ),
      findUnique: vi.fn(async ({ where }: any) =>
        s.customerSpecialPrices.find(
          (cp) =>
            cp.customerId === where.customerId_productId.customerId &&
            cp.productId === where.customerId_productId.productId
        ) ?? null
      ),
      upsert: vi.fn(async ({ where, update, create }: any) => {
        const existing = s.customerSpecialPrices.find(
          (cp) =>
            cp.customerId === where.customerId_productId.customerId &&
            cp.productId === where.customerId_productId.productId
        );
        if (existing) {
          Object.assign(existing, update, { updatedAt: new Date() });
          return existing;
        }
        const row = {
          id: `csp-${s.customerSpecialPrices.length + 1}`,
          updatedAt: new Date(),
          ...create,
        };
        s.customerSpecialPrices.push(row);
        return row;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const existing = s.customerSpecialPrices.find((cp) => cp.id === where.id)!;
        Object.assign(existing, data, { updatedAt: new Date() });
        return existing;
      }),
    },
    priceHistory: {
      findMany: vi.fn(async () =>
        s.priceHistory.map((h) => ({
          ...h,
          product: s.products.find((p) => p.id === h.productId) ?? null,
        }))
      ),
      create: vi.fn(async ({ data }: any) => {
        const row = { id: `ph-${s.priceHistory.length + 1}`, changedAt: new Date(), ...data };
        s.priceHistory.unshift(row);
        return row;
      }),
      createMany: vi.fn(async ({ data }: any) => {
        for (const r of data) {
          s.priceHistory.unshift({ id: `ph-${s.priceHistory.length + 1}`, changedAt: new Date(), ...r });
        }
        return { count: data.length };
      }),
    },
    customer: {
      count: vi.fn(async () => s.customers.length),
      findMany: vi.fn(async ({ where }: any = {}) =>
        s.customers.filter((c) => {
          if (where?.id && c.id !== where.id) return false;
          if (where?.active !== undefined && c.active !== where.active) return false;
          return true;
        })
      ),
      findFirst: vi.fn(async ({ where }: any = {}) => {
        const targetName = where?.name?.equals;
        const excludeId = where?.id?.not;
        return (
          s.customers.find((c) => {
            if (excludeId && c.id === excludeId) return false;
            if (targetName) {
              return c.name.trim().toLowerCase() === String(targetName).trim().toLowerCase();
            }
            return true;
          }) ?? null
        );
      }),
      findUniqueOrThrow: vi.fn(async ({ where }: any) => {
        const c = s.customers.find((x) => x.id === where.id);
        if (!c) throw new Error('Customer not found');
        return c;
      }),
      create: vi.fn(async ({ data }: any) => {
        const created = {
          id: `cust-${s.customers.length + 1}`,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        };
        s.customers.push(created);
        return created;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const c = s.customers.find((x) => x.id === where.id)!;
        Object.assign(c, data);
        return c;
      }),
    },
    stockBatch: {
      findMany: vi.fn(async ({ where }: any = {}) =>
        s.batches.filter((b) => {
          if (where?.productId && b.productId !== where.productId) return false;
          if (where?.locationStage && b.locationStage !== where.locationStage) return false;
          if (where?.remainingKg?.gt !== undefined && !(Number(b.remainingKg) > where.remainingKg.gt)) {
            return false;
          }
          return true;
        })
      ),
      update: vi.fn(async ({ where, data }: any) => {
        const b = s.batches.find((x) => x.id === where.id)!;
        Object.assign(b, data);
        return b;
      }),
    },
    order: {
      count: vi.fn(async () => s.orders.length),
      findMany: vi.fn(async ({ where }: any = {}) =>
        s.orders
          .filter((o) => {
            if (where?.customerId && o.customerId !== where.customerId) return false;
            if (where?.status?.not && o.status === where.status.not) return false;
            return true;
          })
          .map(hydrateOrder)
      ),
      findUniqueOrThrow: vi.fn(async ({ where }: any) => {
        const o = s.orders.find((x) => x.id === where.id);
        if (!o) throw new Error('Order not found');
        return hydrateOrder(o);
      }),
      create: vi.fn(async ({ data }: any) => {
        const id = `ord-${s.orders.length + 1}`;
        const rawItems = data.items?.create ?? [];
        const items = rawItems.map((it: any, idx: number) => ({
          id: `oi-${id}-${idx + 1}`,
          orderId: id,
          ...it,
        }));
        const created = { id, createdAt: new Date(), ...data, items };
        s.orders.push(created);
        return hydrateOrder(created);
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const o = s.orders.find((x) => x.id === where.id)!;
        Object.assign(o, data);
        return hydrateOrder(o);
      }),
    },
    orderItem: {
      findFirst: vi.fn(async ({ where }: any = {}) => {
        const matchingOrders = s.orders
          .filter((o) => {
            if (where?.order?.customerId && o.customerId !== where.order.customerId) return false;
            if (where?.order?.status?.not && o.status === where.order.status.not) return false;
            return true;
          })
          .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        for (const ord of matchingOrders) {
          const items = (ord.items ?? []).filter((it: any) => {
            if (where?.productId && it.productId !== where.productId) return false;
            if (where?.unitPriceKes?.gt !== undefined && !(Number(it.unitPriceKes) > where.unitPriceKes.gt)) {
              return false;
            }
            return true;
          });
          if (items.length > 0) {
            return items[items.length - 1];
          }
        }
        return null;
      }),
      create: vi.fn(async ({ data }: any) => {
        const ord = s.orders.find((x) => x.id === data.orderId)!;
        const row = { id: `oi-${ord.id}-${ord.items.length + 1}`, ...data };
        ord.items.push(row);
        return row;
      }),
    },
    invoice: {
      count: vi.fn(async () => s.invoices.length),
      findMany: vi.fn(async ({ where, orderBy }: any = {}) => {
        let rows = s.invoices.filter((inv) => {
          if (where?.customerId && inv.customerId !== where.customerId) return false;
          if (where?.orderId && inv.orderId !== where.orderId) return false;
          if (where?.status?.in && !where.status.in.includes(inv.status)) return false;
          if (where?.status?.not && inv.status === where.status.not) return false;
          return true;
        });
        if (Array.isArray(orderBy)) {
          const first = orderBy[0];
          if (first?.dueDate === 'asc') {
            rows = [...rows].sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime());
          } else if (first?.issueDate === 'asc') {
            rows = [...rows].sort((a, b) => new Date(a.issueDate).getTime() - new Date(b.issueDate).getTime());
          }
        }
        return rows.map(hydrateInvoice);
      }),
      findUniqueOrThrow: vi.fn(async ({ where }: any) => {
        const inv = s.invoices.find((x) => x.id === where.id);
        if (!inv) throw new Error('Invoice not found');
        return hydrateInvoice(inv);
      }),
      create: vi.fn(async ({ data }: any) => {
        const id = `inv-${s.invoices.length + 1}`;
        const rawLines = data.lines?.create ?? [];
        const lines = rawLines.map((l: any, idx: number) => ({
          id: `inl-${id}-${idx + 1}`,
          invoiceId: id,
          createdAt: new Date(),
          ...l,
        }));
        const created = {
          id,
          etimsStatus: 'NOT_SUBMITTED',
          etimsReceiptNo: null,
          etimsQrUrl: null,
          etimsSubmittedAt: null,
          cancelledAt: null,
          cancelledById: null,
          cancelledByName: null,
          cancellationReason: null,
          createdAt: new Date(),
          ...data,
          lines,
        };
        s.invoices.push(created);
        return hydrateInvoice(created);
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const inv = s.invoices.find((x) => x.id === where.id)!;
        Object.assign(inv, data);
        return hydrateInvoice(inv);
      }),
    },
    invoiceLine: {
      updateMany: vi.fn(async ({ where, data }: any) => {
        const inv = s.invoices.find((x) => x.id === where.invoiceId);
        let count = 0;
        if (inv) {
          for (const l of inv.lines) {
            Object.assign(l, data);
            count += 1;
          }
        }
        return { count };
      }),
    },
    creditNote: {
      count: vi.fn(async () => s.creditNotes.length),
      findMany: vi.fn(async ({ where }: any = {}) =>
        s.creditNotes
          .filter((cn) => (!where?.customerId || cn.customerId === where.customerId))
          .map((cn) => ({
            ...cn,
            invoice: s.invoices.find((inv) => inv.id === cn.invoiceId) ?? null,
          }))
      ),
      create: vi.fn(async ({ data }: any) => {
        const row = { id: `cn-${s.creditNotes.length + 1}`, issuedAt: new Date(), ...data };
        s.creditNotes.push(row);
        return row;
      }),
    },
    paymentRecord: {
      count: vi.fn(async () => s.paymentRecords.length),
      findFirst: vi.fn(async () => null),
      findMany: vi.fn(async ({ where }: any = {}) =>
        s.paymentRecords
          .filter((p) => {
            if (where?.customerId && p.customerId !== where.customerId) return false;
            return true;
          })
          .map((p) => ({
            ...p,
            customer: s.customers.find((c) => c.id === p.customerId) ?? null,
            allocations: s.paymentAllocations
              .filter((a) => a.paymentId === p.id)
              .map((a) => ({
                ...a,
                invoice: s.invoices.find((inv) => inv.id === a.invoiceId) ?? null,
              })),
          }))
      ),
      create: vi.fn(async ({ data }: any) => {
        const row = { id: `pay-${s.paymentRecords.length + 1}`, recordedAt: new Date(), ...data };
        s.paymentRecords.push(row);
        return row;
      }),
    },
    paymentAllocation: {
      findMany: vi.fn(async () => s.paymentAllocations),
      create: vi.fn(async ({ data }: any) => {
        const row = { id: `pa-${s.paymentAllocations.length + 1}`, allocatedAt: new Date(), ...data };
        s.paymentAllocations.push(row);
        return row;
      }),
    },
    supplier: {
      findUniqueOrThrow: vi.fn(async ({ where }: any) => {
        const sup = s.suppliers.find((x) => x.id === where.id);
        if (!sup) throw new Error('Supplier not found');
        return sup;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const sup = s.suppliers.find((x) => x.id === where.id)!;
        if (typeof data.payableBalanceKes === 'object' && 'increment' in data.payableBalanceKes) {
          sup.payableBalanceKes += data.payableBalanceKes.increment;
        } else {
          Object.assign(sup, data);
        }
        return sup;
      }),
    },
    stockRequisition: {
      findUnique: vi.fn(async ({ where }: any) => s.stockRequisitions.find((r) => r.id === where.id) ?? null),
      findUniqueOrThrow: vi.fn(async ({ where }: any) => {
        const found = s.stockRequisitions.find((r) => r.id === where.id);
        if (!found) throw new Error('Requisition not found');
        return found;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const found = s.stockRequisitions.find((r) => r.id === where.id)!;
        Object.assign(found, data);
        return found;
      }),
    },
    purchaseOrder: {
      count: vi.fn(async () => s.purchaseOrders.length),
      findMany: vi.fn(async ({ where }: any = {}) =>
        s.purchaseOrders.filter((p) => {
          if (where?.requisitionId && p.requisitionId !== where.requisitionId) return false;
          if (where?.id?.not && p.id === where.id.not) return false;
          if (where?.workflowStatus?.in && !where.workflowStatus.in.includes(p.workflowStatus)) {
            return false;
          }
          return true;
        })
      ),
      findUniqueOrThrow: vi.fn(async ({ where }: any) => {
        const po = s.purchaseOrders.find((x) => x.id === where.id);
        if (!po) throw new Error('PO not found');
        return {
          ...po,
          supplier: s.suppliers.find((x) => x.id === po.supplierId) ?? s.suppliers[0],
          destinationBranch: s.branches.find((b) => b.id === po.destinationBranchId) ?? s.branches[0],
          grns: [],
        };
      }),
      create: vi.fn(async ({ data }: any) => {
        const id = `po-${s.purchaseOrders.length + 1}`;
        const created = {
          id,
          createdAt: new Date(),
          ...data,
          items: (data.items?.create ?? []).map((it: any, idx: number) => ({
            id: `poi-${id}-${idx + 1}`,
            receivedKg: 0,
            ...it,
          })),
        };
        s.purchaseOrders.push(created);
        return created;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const po = s.purchaseOrders.find((x) => x.id === where.id)!;
        Object.assign(po, data);
        return po;
      }),
    },
    supplierInvoice: {
      findMany: vi.fn(async () => []),
    },
    cashAccount: {
      findMany: vi.fn(async ({ where }: any = {}) =>
        s.cashAccounts.filter((a) => (where?.active === undefined ? true : a.active === where.active))
      ),
      findFirst: vi.fn(async ({ where }: any = {}) => {
        if (where?.code) return s.cashAccounts.find((a) => a.code === where.code) ?? null;
        if (where?.OR) {
          return (
            s.cashAccounts.find(
              (a) =>
                (where.active === undefined || a.active === where.active) &&
                where.OR.some(
                  (c: any) =>
                    (c.accountType && a.accountType === c.accountType) || (c.code && a.code === c.code)
                )
            ) ?? null
          );
        }
        return s.cashAccounts[0] ?? null;
      }),
      findUnique: vi.fn(async ({ where }: any) =>
        s.cashAccounts.find((a) => (where.id ? a.id === where.id : a.code === where.code)) ?? null
      ),
      findUniqueOrThrow: vi.fn(async ({ where }: any) => {
        const acc = s.cashAccounts.find((a) => a.id === where.id);
        if (!acc) throw new Error('Account not found');
        return acc;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const acc = s.cashAccounts.find((a) => a.id === where.id)!;
        Object.assign(acc, data);
        return acc;
      }),
    },
    cashTransaction: {
      count: vi.fn(async () => s.cashTransactions.length),
      create: vi.fn(async ({ data }: any) => {
        const row = { id: `ctx-${s.cashTransactions.length + 1}`, createdAt: new Date(), ...data };
        s.cashTransactions.push(row);
        return row;
      }),
    },
    expenseRecord: {
      count: vi.fn(async () => s.expenseRecords.length),
      create: vi.fn(async ({ data }: any) => {
        const row = { id: `exp-${s.expenseRecords.length + 1}`, ...data };
        s.expenseRecords.push(row);
        return row;
      }),
    },
    moneyRequest: {
      count: vi.fn(async () => s.moneyRequests.length),
      findMany: vi.fn(async ({ where }: any = {}) =>
        s.moneyRequests
          .filter((r) => (!where?.status || r.status === where.status))
          .map(hydrateMoneyRequest)
      ),
      findFirst: vi.fn(async ({ where }: any = {}) => {
        const found = s.moneyRequests.find((r) => {
          if (where?.reversalOfRequestId && r.reversalOfRequestId !== where.reversalOfRequestId) return false;
          if (where?.status?.not && r.status === where.status.not) return false;
          return true;
        });
        return found ? hydrateMoneyRequest(found) : null;
      }),
      findUniqueOrThrow: vi.fn(async ({ where }: any) => {
        const found = s.moneyRequests.find((r) => r.id === where.id);
        if (!found) throw new Error('MoneyRequest not found');
        return hydrateMoneyRequest(found);
      }),
      create: vi.fn(async ({ data }: any) => {
        const row = {
          id: `mreq-${s.moneyRequests.length + 1}`,
          createdAt: new Date(),
          updatedAt: new Date(),
          executedAt: null,
          ...data,
        };
        s.moneyRequests.push(row);
        return hydrateMoneyRequest(row);
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const found = s.moneyRequests.find((r) => r.id === where.id)!;
        Object.assign(found, data, { updatedAt: new Date() });
        return hydrateMoneyRequest(found);
      }),
      updateMany: vi.fn(async ({ where, data }: any) => {
        const found = s.moneyRequests.find(
          (r) =>
            (!where.id || r.id === where.id) &&
            (!where.status || r.status === where.status) &&
            (where.executedAt === undefined || r.executedAt === where.executedAt)
        );
        if (found) Object.assign(found, data, { updatedAt: new Date() });
        return { count: found ? 1 : 0 };
      }),
    },
    clientDebt: {
      findMany: vi.fn(async ({ where }: any = {}) =>
        s.clientDebts.filter((d) => (!where?.customerId || d.customerId === where.customerId))
      ),
    },
    approvalRequest: {
      create: vi.fn(async ({ data }: any) => {
        const row = { id: `apr-${s.approvals.length + 1}`, ...data };
        s.approvals.push(row);
        return row;
      }),
    },
    financialLedgerEntry: {
      findMany: vi.fn(async ({ where }: any = {}) =>
        s.ledger.filter((e) => {
          if (where?.customerId && e.customerId !== where.customerId) return false;
          if (where?.entryType && e.entryType !== where.entryType) return false;
          if (where?.referenceCode?.in && !where.referenceCode.in.includes(e.referenceCode)) {
            return false;
          }
          return true;
        })
      ),
      create: vi.fn(async ({ data }: any) => {
        const row = { id: `led-${s.ledger.length + 1}`, createdAt: new Date(), ...data };
        s.ledger.push(row);
        return row;
      }),
    },
    financialPeriod: {
      findMany: vi.fn(async ({ where }: any = {}) =>
        s.periods.filter((p) => {
          if (where?.status && p.status !== where.status) return false;
          return true;
        })
      ),
    },
    roleNotification: {
      findFirst: vi.fn(async () => null),
      create: vi.fn(async ({ data }: any) => {
        const row = { id: `ntf-${s.notifications.length + 1}`, isRead: false, createdAt: new Date(), ...data };
        s.notifications.push(row);
        return row;
      }),
    },
    auditLog: {
      findMany: vi.fn(async () => s.auditLogs),
      create: vi.fn(async ({ data }: any) => {
        const row = { id: `aud-${s.auditLogs.length + 1}`, createdAt: new Date(), ...data };
        s.auditLogs.push(row);
        return row;
      }),
    },
    $transaction: vi.fn(async (fn: any) => fn(txMock)),
  };

  return { prismaMock: txMock, state: s, mockSessions: sessions, resetState: reset };
});

vi.mock('../src/lib/prisma.js', () => ({ prisma: prismaMock }));

import { createApp } from '../src/app.js';

function authFor(role: Role, sub = `usr-${role.toLowerCase()}`, customerId: string | null = null) {
  const rawToken = generateOpaqueSecret(24);
  const csrf = generateOpaqueSecret(16);
  const tokenHash = sha256Hex(rawToken);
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
      name: role === Role.CLIENT ? 'Samara Buyer' : `${role} Officer`,
      email: `${sub}@victoriabutchery.co.ke`,
      phone: '+254700000000',
      role,
      active: true,
      branchId: 'br-hq',
      customerId,
      branch: { id: 'br-hq', code: 'NKR-HQ', name: 'Nakuru Central Plant', city: 'Nakuru' },
    },
  });
  return {
    Cookie: `${env.COOKIE_NAME}=${rawToken}; ${CSRF_COOKIE_NAME}=${csrf}`,
    'X-CSRF-Token': csrf,
  };
}

describe('Finance Features — Price Lists, Client Portal, 30d Invoicing, LPO Funds & 3-Stage Director Approvals', () => {
  const app = createApp();

  beforeEach(() => {
    vi.clearAllMocks();
    resetState();
  });

  it('Feature 1: supports units & blank prices, refuses KES 0 sale, restricts edits to Finance/Director, keeps price history & order snapshots', async () => {
    const finAuth = authFor(Role.FINANCE, 'usr-fin');
    const opsAuth = authFor(Role.OPS, 'usr-ops');
    const cashierAuth = authFor(Role.CASHIER, 'usr-cashier');
    const samaraAuth = authFor(Role.CLIENT, 'usr-samara', 'cust-samara');

    // Create new item in PACK unit with blank prices
    const createBlank = await request(app)
      .post('/api/catalog/products')
      .set(finAuth)
      .send({
        sku: 'PK-BURGER-2KG',
        name: 'Beef Burger Pack',
        category: ProductCategory.VALUE_ADDED,
        unit: SellingUnit.PACK,
        unitWeightKg: 2,
        reorderLevelKg: 10,
        taxCategory: TaxCategory.VAT_16,
        etimsItemCode: 'KE1PAK002',
      });
    expect(createBlank.status).toBe(201);
    const packId = createBlank.body.product.id as string;
    expect(createBlank.body.product.unit).toBe(SellingUnit.PACK);

    // Ordering unpriced item MUST fail cleanly and NEVER sell at KES 0
    const zeroBlocked = await request(app)
      .post('/api/orders')
      .set(opsAuth)
      .send({
        customerId: 'cust-samara',
        branchId: 'br-hq',
        deliveryDate: '2026-12-30',
        paymentMode: PaymentMode.CREDIT,
        lines: [{ productId: packId, quantityUnits: 2 }],
      });
    expect(zeroBlocked.status).toBe(400);
    expect(zeroBlocked.body.error.code).toBe('PRICE_MISSING');

    // Non-Finance roles cannot update product details or prices
    const opsEditBlocked = await request(app)
      .patch(`/api/catalog/products/${packId}`)
      .set(opsAuth)
      .send({ name: 'Renamed By Ops' });
    expect(opsEditBlocked.status).toBe(403);

    const cashierSpecialBlocked = await request(app)
      .put('/api/catalog/customer-prices')
      .set(cashierAuth)
      .send({ customerId: 'cust-samara', productId: 'prd-ribeye', unitPriceKes: 900 });
    expect(cashierSpecialBlocked.status).toBe(403);

    const clientSpecialBlocked = await request(app)
      .put('/api/catalog/customer-prices')
      .set(samaraAuth)
      .send({ customerId: 'cust-samara', productId: 'prd-ribeye', unitPriceKes: 100 });
    expect(clientSpecialBlocked.status).toBe(403);

    // Finance edits item name & unit, sets Samara Hotel special price on Beef Rib Eye (950 instead of 1000)
    const editProd = await request(app)
      .patch(`/api/catalog/products/${packId}`)
      .set(finAuth)
      .send({ name: 'Prime Beef Burger Pack', unit: SellingUnit.PACK, reason: 'Updated pack title' });
    expect(editProd.status).toBe(200);
    expect(editProd.body.product.name).toBe('Prime Beef Burger Pack');

    const setSpecial = await request(app)
      .put('/api/catalog/customer-prices')
      .set(finAuth)
      .send({
        customerId: 'cust-samara',
        productId: 'prd-ribeye',
        unitPriceKes: 950,
        reason: 'Samara Hotel contracted Q4 rate',
      });
    expect(setSpecial.status).toBe(200);
    expect(state.priceHistory.some((h) => h.priceType === 'CUSTOMER_SPECIAL_PRICE' && Number(h.newPriceKes) === 950)).toBe(true);
    expect(state.priceHistory.some((h) => h.priceType === 'ITEM_METADATA')).toBe(true);

    // Samara Hotel orders 10 kg at 950 = 9,500
    const orderRes = await request(app)
      .post('/api/orders')
      .set(samaraAuth)
      .send({
        customerId: 'cust-samara',
        branchId: 'br-hq',
        deliveryDate: '2026-12-30',
        paymentMode: PaymentMode.CREDIT,
        lines: [{ productId: 'prd-ribeye', quantityUnits: 10 }],
      });
    expect(orderRes.status).toBe(201);
    const ordId = orderRes.body.order.id as string;
    expect(Number(orderRes.body.order.items[0].unitPriceKes)).toBe(950);
    expect(Number(orderRes.body.order.totalKes)).toBe(9500);

    // Finance subsequently raises special price to 1,250 -> old order & generated invoice keep 950!
    const raiseSpecial = await request(app)
      .put('/api/catalog/customer-prices')
      .set(finAuth)
      .send({ customerId: 'cust-samara', productId: 'prd-ribeye', unitPriceKes: 1250 });
    expect(raiseSpecial.status).toBe(200);

    const invRes = await request(app)
      .post(`/api/invoices/from-order/${ordId}`)
      .set(finAuth)
      .send({});
    expect(invRes.status).toBe(201);
    expect(Number(invRes.body.invoice.lines[0].unitPriceKes)).toBe(950);
    expect(Number(invRes.body.invoice.totalKes)).toBe(9500);
    expect(Number(state.orders.find((o) => o.id === ordId).totalKes)).toBe(9500);
  });

  it('Feature 2 & 3: Samara Hotel (30d terms) orders 3 times before paying, client isolation, open-order additions before & after invoicing, FIFO partial payments, credit note, cancel, statement & eTIMS', async () => {
    const finAuth = authFor(Role.FINANCE, 'usr-fin');
    const opsAuth = authFor(Role.OPS, 'usr-ops');
    const cashierAuth = authFor(Role.CASHIER, 'usr-cashier');
    const samaraAuth = authFor(Role.CLIENT, 'usr-samara', 'cust-samara');

    // Client isolation checks
    const custList = await request(app).get('/api/customers').set(samaraAuth);
    expect(custList.status).toBe(200);
    expect(custList.body.customers).toHaveLength(1);
    expect(custList.body.customers[0].id).toBe('cust-samara');

    const ordersList = await request(app).get('/api/orders').set(samaraAuth);
    expect(ordersList.status).toBe(200);
    expect(ordersList.body.orders.every((o: any) => o.customerId === 'cust-samara')).toBe(true);

    const otherStmtBlocked = await request(app)
      .get('/api/finance/customers/cust-other/statement')
      .set(samaraAuth);
    expect(otherStmtBlocked.status).toBe(403);

    const otherOrderBlocked = await request(app)
      .post('/api/orders')
      .set(samaraAuth)
      .send({
        customerId: 'cust-other',
        branchId: 'br-hq',
        deliveryDate: '2026-12-30',
        paymentMode: PaymentMode.CREDIT,
        lines: [{ productId: 'prd-ribeye', quantityUnits: 2 }],
      });
    expect(otherOrderBlocked.status).toBe(403);

    const otherAddBlocked = await request(app)
      .post('/api/orders/ord-other/items')
      .set(samaraAuth)
      .send({ lines: [{ productId: 'prd-ribeye', quantityUnits: 2 }] });
    expect(otherAddBlocked.status).toBe(403);

    // Order 1 placed by Samara Hotel (10 kg * 1000 = 10,000) -> Finance immediately notified
    const ord1Res = await request(app)
      .post('/api/orders')
      .set(samaraAuth)
      .send({
        customerId: 'cust-samara',
        branchId: 'br-hq',
        deliveryDate: '2026-12-01',
        paymentMode: PaymentMode.CREDIT,
        lines: [{ productId: 'prd-ribeye', quantityUnits: 10 }],
      });
    expect(ord1Res.status).toBe(201);
    const ord1Id = ord1Res.body.order.id as string;
    expect(
      state.notifications.some(
        (n) => n.targetRole === Role.FINANCE && n.title.includes(ord1Res.body.order.orderNumber)
      )
    ).toBe(true);

    // Add items BEFORE invoicing -> appends with timestamp & actor, updates Order 1 to 15,000
    const addBefore = await request(app)
      .post(`/api/orders/${ord1Id}/items`)
      .set(samaraAuth)
      .send({
        notes: 'Extra ribeye requested by chef',
        lines: [{ productId: 'prd-ribeye', quantityUnits: 5 }],
      });
    expect(addBefore.status).toBe(201);
    expect(Number(addBefore.body.order.totalKes)).toBe(15000);
    const addedLine = addBefore.body.order.items.find((it: any) => it.isAddition);
    expect(addedLine).toBeTruthy();
    expect(addedLine.addedByName).toBe('Samara Buyer');
    expect(addedLine.addedByRole).toBe(Role.CLIENT);

    // Issue Invoice 1 on 2026-11-15 -> due 2026-12-15 (Net 30)
    const inv1Res = await request(app)
      .post(`/api/invoices/from-order/${ord1Id}`)
      .set(finAuth)
      .send({ issueDate: '2026-11-15' });
    expect(inv1Res.status).toBe(201);
    const inv1 = inv1Res.body.invoice;
    expect(Number(inv1.totalKes)).toBe(15000);
    expect(String(inv1.dueDate).slice(0, 10)).toBe('2026-12-15');
    expect(inv1.isSupplementary).toBe(false);

    // Direct edit to issued invoice MUST fail (409 INVOICE_IMMUTABLE)
    const editInvBlocked = await request(app)
      .patch(`/api/invoices/${inv1.id}`)
      .set(finAuth)
      .send({ totalKes: 100 });
    expect(editInvBlocked.status).toBe(409);
    expect(editInvBlocked.body.error.code).toBe('INVOICE_IMMUTABLE');

    // Add items AFTER invoicing -> Invoice 1 total & dueDate DO NOT CHANGE; generates linked Supplementary Invoice
    const addAfter = await request(app)
      .post(`/api/orders/${ord1Id}/items`)
      .set(opsAuth)
      .send({
        notes: 'Last-minute addition after invoicing',
        lines: [{ productId: 'prd-ribeye', quantityUnits: 4 }],
      });
    expect(addAfter.status).toBe(201);
    expect(Number(state.invoices.find((i) => i.id === inv1.id).totalKes)).toBe(15000);
    expect(new Date(state.invoices.find((i) => i.id === inv1.id).dueDate).toISOString().slice(0, 10)).toBe('2026-12-15');

    const suppInvRes = await request(app)
      .post(`/api/invoices/from-order/${ord1Id}`)
      .set(finAuth)
      .send({ issueDate: '2026-11-22' });
    expect(suppInvRes.status).toBe(201);
    const suppInv = suppInvRes.body.invoice;
    expect(suppInv.isSupplementary).toBe(true);
    expect(suppInv.parentInvoiceId).toBe(inv1.id);
    expect(Number(suppInv.totalKes)).toBe(4000);
    expect(String(suppInv.dueDate).slice(0, 10)).toBe('2026-12-22');

    // Samara Hotel places Order 2 (20,000) & Order 3 (12,000) before paying anything
    const ord2Res = await request(app)
      .post('/api/orders')
      .set(samaraAuth)
      .send({
        customerId: 'cust-samara',
        branchId: 'br-hq',
        deliveryDate: '2026-12-05',
        paymentMode: PaymentMode.CREDIT,
        lines: [{ productId: 'prd-ribeye', quantityUnits: 20 }],
      });
    expect(ord2Res.status).toBe(201);
    const inv2Res = await request(app)
      .post(`/api/invoices/from-order/${ord2Res.body.order.id}`)
      .set(finAuth)
      .send({ issueDate: '2026-11-25' }); // due 2026-12-25 -> OVERDUE on 2026-12-30
    expect(inv2Res.status).toBe(201);
    const inv2 = inv2Res.body.invoice;

    const ord3Res = await request(app)
      .post('/api/orders')
      .set(samaraAuth)
      .send({
        customerId: 'cust-samara',
        branchId: 'br-hq',
        deliveryDate: '2026-12-10',
        paymentMode: PaymentMode.CREDIT,
        lines: [{ productId: 'prd-ribeye', quantityUnits: 12 }],
      });
    expect(ord3Res.status).toBe(201);
    const inv3Res = await request(app)
      .post(`/api/invoices/from-order/${ord3Res.body.order.id}`)
      .set(finAuth)
      .send({ issueDate: '2026-12-05' }); // due 2027-01-04 -> DUE SOON (<=7d from 2026-12-30)
    expect(inv3Res.status).toBe(201);
    const inv3 = inv3Res.body.invoice;

    // Total AR = 15,000 + 4,000 + 20,000 + 12,000 = 51,000
    expect(Number(state.customers[0].currentBalanceKes)).toBe(51000);

    // Partial payment (17,000) auto-allocates OLDEST unpaid invoices first (Inv 1: 15,000 PAID; Supp Inv: 2,000 PARTIALLY_PAID)
    const partialAuto = await request(app)
      .post('/api/payments')
      .set(cashierAuth)
      .send({
        customerId: 'cust-samara',
        amountKes: 17000,
        method: 'BANK',
        referenceCode: 'KCB-SAM-01',
      });
    expect(partialAuto.status).toBe(201);
    expect(partialAuto.body.allocations).toHaveLength(2);
    expect(partialAuto.body.allocations[0].invoiceId).toBe(inv1.id);
    expect(partialAuto.body.allocations[0].amountKes).toBe(15000);
    expect(partialAuto.body.allocations[1].invoiceId).toBe(suppInv.id);
    expect(partialAuto.body.allocations[1].amountKes).toBe(2000);
    expect(Number(state.customers[0].currentBalanceKes)).toBe(34000);

    // Finance chooses specific manual allocation of 5,000 to Invoice 3
    const manualAlloc = await request(app)
      .post('/api/payments')
      .set(finAuth)
      .send({
        customerId: 'cust-samara',
        amountKes: 5000,
        method: 'MPESA',
        referenceCode: 'MP-SAM-02',
        allocations: [{ invoiceId: inv3.id, amountKes: 5000 }],
      });
    expect(manualAlloc.status).toBe(201);
    expect(Number(state.invoices.find((i) => i.id === inv3.id).paidKes)).toBe(5000);
    expect(Number(state.customers[0].currentBalanceKes)).toBe(29000);

    // Credit Note requires reason; clears remaining 2,000 on Supplementary Invoice -> balance drops to 27,000
    const cnNoReason = await request(app)
      .post(`/api/invoices/${suppInv.id}/credit-notes`)
      .set(finAuth)
      .send({ amountKes: 2000, reason: '' });
    expect(cnNoReason.status).toBe(400);

    const cnOk = await request(app)
      .post(`/api/invoices/${suppInv.id}/credit-notes`)
      .set(finAuth)
      .send({ amountKes: 2000, reason: 'Short-weight trim allowance confirmed by driver' });
    expect(cnOk.status).toBe(201);
    expect(Number(state.customers[0].currentBalanceKes)).toBe(27000);

    // Cancel requires reason and refuses invoices with payments; Order 4 -> cancelled with reason -> balance restored
    const cancelPaidBlocked = await request(app)
      .post(`/api/invoices/${inv1.id}/cancel`)
      .set(finAuth)
      .send({ reason: 'Cannot cancel paid invoice' });
    expect(cancelPaidBlocked.status).toBe(409);

    const ord4Res = await request(app)
      .post('/api/orders')
      .set(samaraAuth)
      .send({
        customerId: 'cust-samara',
        branchId: 'br-hq',
        deliveryDate: '2026-12-30',
        paymentMode: PaymentMode.CREDIT,
        lines: [{ productId: 'prd-ribeye', quantityUnits: 3 }],
      });
    const inv4Res = await request(app)
      .post(`/api/invoices/from-order/${ord4Res.body.order.id}`)
      .set(finAuth)
      .send({});
    expect(inv4Res.status).toBe(201);
    expect(Number(state.customers[0].currentBalanceKes)).toBe(30000);

    const cancelNoReason = await request(app)
      .post(`/api/invoices/${inv4Res.body.invoice.id}/cancel`)
      .set(finAuth)
      .send({ reason: 'no' });
    expect(cancelNoReason.status).toBe(400);

    const cancelOk = await request(app)
      .post(`/api/invoices/${inv4Res.body.invoice.id}/cancel`)
      .set(finAuth)
      .send({ reason: 'Duplicate client entry cancelled before dispatch' });
    expect(cancelOk.status).toBe(200);
    expect(cancelOk.body.invoice.status).toBe(InvoiceStatus.CANCELLED);
    expect(Number(state.customers[0].currentBalanceKes)).toBe(27000);

    // Consolidated Statement as Samara Hotel (overdue: Inv 2 = 20,000; due soon: Inv 3 = 7,000; balance = 27,000)
    const stmtRes = await request(app)
      .get('/api/finance/customers/cust-samara/statement')
      .set(samaraAuth);
    expect(stmtRes.status).toBe(200);
    expect(stmtRes.body.closingBalanceKes).toBe(27000);
    expect(stmtRes.body.orders.length).toBeGreaterThanOrEqual(4);
    expect(stmtRes.body.invoices.length).toBe(5);
    expect(stmtRes.body.creditNotes).toHaveLength(1);
    expect(stmtRes.body.overdueKes).toBe(20000);
    expect(stmtRes.body.dueSoonKes).toBe(7000);

    // KRA eTIMS integration point on Inv 2
    const etimsRes = await request(app)
      .post(`/api/invoices/${inv2.id}/etims-submit`)
      .set(finAuth)
      .send({});
    expect(etimsRes.status).toBe(200);
    expect(etimsRes.body.invoice.etimsStatus).toBe('READY_SANDBOX');
    expect(etimsRes.body.invoice.etimsReceiptNo).toBeTruthy();
  });

  it('Feature 4 & 5: enforces LPO-BUDGET shortfall -> Add Funds -> Director 3-stage approval -> zero early balance change -> rejections -> Reversal & RBAC', async () => {
    const procAuth = authFor(Role.PROCUREMENT, 'usr-proc');
    const finAuth = authFor(Role.FINANCE, 'usr-fin');
    const opsAuth = authFor(Role.OPS, 'usr-ops');
    const dirAuth = authFor(Role.ADMIN, 'usr-dir');
    const samaraAuth = authFor(Role.CLIENT, 'usr-samara', 'cust-samara');

    // Procurement creates LPO for 120,000 while LPO-BUDGET has only 30,000 (shortfall 90,000)
    const lpoCreate = await request(app)
      .post('/api/purchases/orders')
      .set(procAuth)
      .send({
        supplierId: 'sup-marula',
        destinationBranchId: 'br-hq',
        requisitionId: 'req-1',
        expectedDate: '2026-12-31',
        saveAsDraft: false,
        items: [{ productId: 'prd-ribeye', orderedKg: 150, unitCostPerKg: 800 }],
      });
    expect(lpoCreate.status).toBe(201);
    const poId = lpoCreate.body.purchaseOrder.id as string;

    const fundsPreview = await request(app)
      .get(`/api/purchases/lpo-funds-check?poId=${poId}&totalKes=120000`)
      .set(finAuth);
    expect(fundsPreview.status).toBe(200);
    expect(fundsPreview.body.funds.sufficient).toBe(false);
    expect(fundsPreview.body.funds.lpoBudgetBalanceKes).toBe(30000);
    expect(fundsPreview.body.funds.shortfallKes).toBe(90000);

    // Step 4 approval hard-blocked with exact shortfall
    const step4Shortfall = await request(app)
      .post(`/api/purchases/orders/${poId}/decision`)
      .set(finAuth)
      .send({ decision: 'APPROVED' });
    expect(step4Shortfall.status).toBe(409);
    expect(step4Shortfall.body.error.code).toBe('INSUFFICIENT_ACCOUNT_CASH');
    expect(step4Shortfall.body.error.details.shortfallKes).toBe(90000);

    // Transfer exceeding source balance MUST fail (600k > KCB 500k)
    const exceedSourceBlocked = await request(app)
      .post('/api/finance/money-requests')
      .set(finAuth)
      .send({
        requestType: MoneyRequestType.LPO_TOPUP,
        sourceAccountId: 'acc-kcb',
        targetAccountId: 'acc-lpo',
        amountKes: 600000,
        purchaseOrderId: poId,
        reason: 'Over-sized transfer test',
      });
    expect(exceedSourceBlocked.status).toBe(409);
    expect(exceedSourceBlocked.body.error.code).toBe('TRANSFER_EXCEEDS_SOURCE_BALANCE');

    // Finance requests valid 95,000 LPO_TOPUP from KCB Bank -> LPO-BUDGET
    const topupReqRes = await request(app)
      .post('/api/finance/money-requests')
      .set(finAuth)
      .send({
        requestType: MoneyRequestType.LPO_TOPUP,
        sourceAccountId: 'acc-kcb',
        targetAccountId: 'acc-lpo',
        amountKes: 95000,
        purchaseOrderId: poId,
        reason: 'Fund Marula steers LPO shortfall',
      });
    expect(topupReqRes.status).toBe(201);
    const topupReqId = topupReqRes.body.moneyRequest.id as string;
    // Zero balance change on creation!
    expect(state.cashAccounts[0].balanceKes).toBe(500000);
    expect(state.cashAccounts[2].balanceKes).toBe(30000);

    // Unauthorized checks: self-approval blocked, non-Director blocked, Client blocked
    const selfApproveBlocked = await request(app)
      .post(`/api/finance/money-requests/${topupReqId}/decision`)
      .set(finAuth)
      .send({ decision: 'APPROVED' });
    expect(selfApproveBlocked.status).toBe(403);
    expect(selfApproveBlocked.body.error.code).toBe('SELF_APPROVAL_FORBIDDEN');

    const opsApproveBlocked = await request(app)
      .post(`/api/finance/money-requests/${topupReqId}/decision`)
      .set(opsAuth)
      .send({ decision: 'APPROVED' });
    expect(opsApproveBlocked.status).toBe(403);

    const clientBlocked = await request(app)
      .get('/api/finance/money-requests')
      .set(samaraAuth);
    expect(clientBlocked.status).toBe(403);

    // Director sees pending approval badge count = 1 and approves -> STILL ZERO balance change before Finance executes!
    const dirList = await request(app).get('/api/finance/money-requests').set(dirAuth);
    expect(dirList.status).toBe(200);
    expect(dirList.body.pendingDirectorApprovalCount).toBe(1);

    const dirApprove = await request(app)
      .post(`/api/finance/money-requests/${topupReqId}/decision`)
      .set(dirAuth)
      .send({ decision: 'APPROVED' });
    expect(dirApprove.status).toBe(200);
    expect(dirApprove.body.moneyRequest.status).toBe(MoneyRequestStatus.APPROVED);
    expect(state.cashAccounts[0].balanceKes).toBe(500000);
    expect(state.cashAccounts[2].balanceKes).toBe(30000);

    // Approved request cannot be edited, deleted, or executed by Director
    const editApprovedBlocked = await request(app)
      .patch(`/api/finance/money-requests/${topupReqId}`)
      .set(finAuth)
      .send({ amountKes: 1 });
    expect(editApprovedBlocked.status).toBe(409);

    const delBlocked = await request(app)
      .delete(`/api/finance/money-requests/${topupReqId}`)
      .set(dirAuth);
    expect(delBlocked.status).toBe(409);

    const dirExecBlocked = await request(app)
      .post(`/api/finance/money-requests/${topupReqId}/execute`)
      .set(dirAuth)
      .send({});
    expect(dirExecBlocked.status).toBe(403);

    // Finance executes once -> KCB 405,000; LPO-BUDGET 125,000 -> Replay returns 409 ALREADY_EXECUTED!
    const execOnce = await request(app)
      .post(`/api/finance/money-requests/${topupReqId}/execute`)
      .set(finAuth)
      .send({});
    expect(execOnce.status).toBe(200);
    expect(execOnce.body.moneyRequest.status).toBe(MoneyRequestStatus.EXECUTED);
    expect(state.cashAccounts[0].balanceKes).toBe(405000);
    expect(state.cashAccounts[2].balanceKes).toBe(125000);

    const execTwiceBlocked = await request(app)
      .post(`/api/finance/money-requests/${topupReqId}/execute`)
      .set(finAuth)
      .send({});
    expect(execTwiceBlocked.status).toBe(409);
    expect(execTwiceBlocked.body.error.code).toBe('ALREADY_EXECUTED');

    // Step 4 on the SAME LPO now succeeds cleanly!
    const step4Ok = await request(app)
      .post(`/api/purchases/orders/${poId}/decision`)
      .set(finAuth)
      .send({ decision: 'APPROVED' });
    expect(step4Ok.status).toBe(200);
    expect(step4Ok.body.purchaseOrder.workflowStatus).toBe(LpoWorkflowStatus.PENDING_MANAGER_APPROVAL);

    // Rejected Money Request test (reason required -> keeps balances untouched -> cannot be executed)
    const wagesReqRes = await request(app)
      .post('/api/finance/money-requests')
      .set(finAuth)
      .send({
        requestType: MoneyRequestType.WAGES,
        sourceAccountId: 'acc-mpesa',
        amountKes: 25000,
        payeeName: 'Casual Loaders',
        reason: 'Weekend shift overtime',
      });
    const wagesReqId = wagesReqRes.body.moneyRequest.id as string;

    const rejectEmptyBlocked = await request(app)
      .post(`/api/finance/money-requests/${wagesReqId}/decision`)
      .set(dirAuth)
      .send({ decision: 'REJECTED', rejectionReason: '' });
    expect(rejectEmptyBlocked.status).toBe(400);

    const rejectOk = await request(app)
      .post(`/api/finance/money-requests/${wagesReqId}/decision`)
      .set(dirAuth)
      .send({ decision: 'REJECTED', rejectionReason: 'Use approved casual payroll batch' });
    expect(rejectOk.status).toBe(200);
    expect(rejectOk.body.moneyRequest.status).toBe(MoneyRequestStatus.REJECTED);
    expect(state.cashAccounts[1].balanceKes).toBe(150000);

    const execRejectedBlocked = await request(app)
      .post(`/api/finance/money-requests/${wagesReqId}/execute`)
      .set(finAuth)
      .send({});
    expect(execRejectedBlocked.status).toBe(409);

    // Reversal flow (never deletes; needs Director approval before reversing funds)
    const revReqRes = await request(app)
      .post('/api/finance/money-requests')
      .set(finAuth)
      .send({
        requestType: MoneyRequestType.REVERSAL,
        reversalOfRequestId: topupReqId,
        amountKes: 95000,
        reason: 'Reverse LPO top-up after supplier cancellation',
      });
    expect(revReqRes.status).toBe(201);
    const revReqId = revReqRes.body.moneyRequest.id as string;

    // Balance untouched until Director approves & Finance executes reversal
    expect(state.cashAccounts[0].balanceKes).toBe(405000);
    expect(state.cashAccounts[2].balanceKes).toBe(125000);

    await request(app)
      .post(`/api/finance/money-requests/${revReqId}/decision`)
      .set(dirAuth)
      .send({ decision: 'APPROVED' });
    const execRev = await request(app)
      .post(`/api/finance/money-requests/${revReqId}/execute`)
      .set(finAuth)
      .send({});
    expect(execRev.status).toBe(200);
    expect(state.cashAccounts[0].balanceKes).toBe(500000);
    expect(state.cashAccounts[2].balanceKes).toBe(30000);
    expect(state.ledger.some((l) => l.entryType === LedgerEntryType.REVERSAL)).toBe(true);
    expect(state.moneyRequests.some((r) => r.id === topupReqId)).toBe(true);
  });

  it('excludes legacy pre-LPO-BUDGET LPOs from new LPO-BUDGET commitments and computes exact unclamped shortfallKes', async () => {
    const finAuth = authFor(Role.FINANCE, 'usr-fin');
    const dirAuth = authFor(Role.ADMIN, 'usr-dir');

    // Simulate production upgrade: LPO-BUDGET created Dec 30 with balance 0,
    // while legacy Dec 12 LPOs (8.3M total) existed BEFORE LPO-BUDGET existed.
    state.cashAccounts[2].createdAt = new Date('2026-12-30T10:00:00Z');
    state.cashAccounts[2].balanceKes = 0;

    state.purchaseOrders.push(
      {
        id: 'po-legacy-approved',
        poNumber: 'VB-PO-2026-0197',
        supplierId: 'sup-marula',
        destinationBranchId: 'br-hq',
        workflowStatus: LpoWorkflowStatus.READY_TO_SEND_SUPPLIER,
        status: PurchaseOrderStatus.APPROVED,
        docStatus: DocumentStatus.APPROVED,
        totalKes: 2920000,
        createdAt: new Date('2026-12-08T20:00:00Z'),
        financeApprovedAt: new Date('2026-12-09T08:00:00Z'),
        items: [{ id: 'poi-leg-1', productId: 'prd-ribeye', orderedKg: 3000, receivedKg: 0, unitCostPerKg: 973.33 }],
      },
      {
        id: 'po-target-0211',
        poNumber: 'VB-PO-2026-0211',
        supplierId: 'sup-marula',
        destinationBranchId: 'br-hq',
        workflowStatus: LpoWorkflowStatus.PENDING_FINANCE_APPROVAL,
        status: PurchaseOrderStatus.PENDING_FINANCE_APPROVAL,
        docStatus: DocumentStatus.PENDING,
        totalKes: 15000,
        createdAt: new Date('2026-12-13T07:04:52Z'),
        financeApprovedAt: null,
        items: [{ id: 'poi-0211', productId: 'prd-ribeye', orderedKg: 15, receivedKg: 0, unitCostPerKg: 1000 }],
      }
    );

    const checkBefore = await request(app)
      .get('/api/purchases/lpo-funds-check?poId=po-target-0211&totalKes=15000')
      .set(finAuth);
    expect(checkBefore.status).toBe(200);
    expect(checkBefore.body.funds.committedOtherPosKes).toBe(0);
    expect(checkBefore.body.funds.shortfallKes).toBe(15000);

    // Top up by exact 15,000 -> Director approves -> Finance executes -> Step 4 MUST succeed!
    const topupRes = await request(app)
      .post('/api/finance/money-requests')
      .set(finAuth)
      .send({
        requestType: MoneyRequestType.LPO_TOPUP,
        sourceAccountId: 'acc-kcb',
        targetAccountId: 'acc-lpo',
        amountKes: 15000,
        purchaseOrderId: 'po-target-0211',
        reason: 'Fund exact 15,000 shortfall for VB-PO-2026-0211',
      });
    expect(topupRes.status).toBe(201);
    const reqId = topupRes.body.moneyRequest.id as string;

    await request(app)
      .post(`/api/finance/money-requests/${reqId}/decision`)
      .set(dirAuth)
      .send({ decision: 'APPROVED' });
    await request(app)
      .post(`/api/finance/money-requests/${reqId}/execute`)
      .set(finAuth)
      .send({});

    const approve0211 = await request(app)
      .post('/api/purchases/orders/po-target-0211/decision')
      .set(finAuth)
      .send({ decision: 'APPROVED' });
    expect(approve0211.status).toBe(200);
    expect(approve0211.body.purchaseOrder.workflowStatus).toBe(LpoWorkflowStatus.PENDING_MANAGER_APPROVAL);

    // Now simulate post-LPO-BUDGET committed LPO (50,000 > LPO-BUDGET 15,000 => headroom = -35,000)
    // and check a new 20,000 LPO: exact unclamped shortfall MUST be 20,000 + 35,000 = 55,000!
    state.purchaseOrders.push({
      id: 'po-post-budget-committed',
      poNumber: 'VB-PO-2026-0215',
      supplierId: 'sup-marula',
      destinationBranchId: 'br-hq',
      workflowStatus: LpoWorkflowStatus.PENDING_MANAGER_APPROVAL,
      status: PurchaseOrderStatus.PENDING_FINANCE_APPROVAL,
      docStatus: DocumentStatus.PENDING,
      totalKes: 50000,
      createdAt: new Date('2026-12-30T22:00:00Z'),
      financeApprovedAt: new Date('2026-12-30T22:05:00Z'),
      items: [],
    });

    const checkUnclamped = await request(app)
      .get('/api/purchases/lpo-funds-check?poId=po-new-20k&totalKes=20000')
      .set(finAuth);
    expect(checkUnclamped.status).toBe(200);
    expect(checkUnclamped.body.funds.committedOtherPosKes).toBe(65000);
    expect(checkUnclamped.body.funds.availableForThisLpoKes).toBe(0);
    expect(checkUnclamped.body.funds.shortfallKes).toBe(70000);
  });

  it('Admin Order Validation names failing fields cleanly, uses standard tier price when no special price exists, and releases reserved stock on cancel', async () => {
    const adminAuth = authFor(Role.ADMIN, 'usr-admin');

    // 1. Blank customerId must return 400 with field name Customer in error.message
    const emptyCustomerRes = await request(app)
      .post('/api/orders')
      .set(adminAuth)
      .send({
        customerId: '',
        branchId: 'br-hq',
        deliveryDate: '2026-12-30',
        paymentMode: PaymentMode.CREDIT,
        lines: [{ productId: 'prd-ribeye', quantityUnits: 5 }],
      });
    expect(emptyCustomerRes.status).toBe(400);
    expect(emptyCustomerRes.body.error.code).toBe('VALIDATION_ERROR');
    expect(emptyCustomerRes.body.error.message).toContain('Customer');

    // 2. Non-positive nested quantity must identify Line 1 Quantity
    const badQtyRes = await request(app)
      .post('/api/orders')
      .set(adminAuth)
      .send({
        customerId: 'cust-samara',
        branchId: 'br-hq',
        deliveryDate: '2026-12-30',
        paymentMode: PaymentMode.CREDIT,
        lines: [{ productId: 'prd-ribeye', quantityUnits: 0 }],
      });
    expect(badQtyRes.status).toBe(400);
    expect(badQtyRes.body.error.code).toBe('VALIDATION_ERROR');
    expect(badQtyRes.body.error.message).toContain('Line 1 Quantity');

    // 3. Valid order by Admin with NO special price falls back cleanly to standard tier price (1000/kg * 5 = 5000)
    const createOk = await request(app)
      .post('/api/orders')
      .set(adminAuth)
      .send({
        customerId: 'cust-samara',
        branchId: 'br-hq',
        deliveryDate: '2026-12-30',
        paymentMode: PaymentMode.CREDIT,
        lines: [{ productId: 'prd-ribeye', quantityUnits: 5 }],
      });
    expect(createOk.status).toBe(201);
    const createdOrder = createOk.body.order;
    expect(Number(createdOrder.totalKes)).toBe(5000);
    expect(Number(state.batches[0].reservedKg)).toBe(5);

    // 4. Cancelling order as Admin releases reserved stock back to 0
    const cancelRes = await request(app)
      .patch(`/api/orders/${createdOrder.id}/status`)
      .set(adminAuth)
      .send({ status: OrderStatus.CANCELLED });
    expect(cancelRes.status).toBe(200);
    expect(Number(state.batches[0].reservedKg)).toBe(0);
  });

  it('Customer management (add, edit, deactivate, no hard delete) and Admin/Manager/Finance per-kg order pricing with decimals and history preservation', async () => {
    const adminAuth = authFor(Role.ADMIN, 'usr-admin');
    const finAuth = authFor(Role.FINANCE, 'usr-fin');
    const opsAuth = authFor(Role.OPS, 'usr-ops');
    const cashierAuth = authFor(Role.CASHIER, 'usr-cashier');

    // 1. Admin creates customer with ONLY required name + customerType (optional location/contact/creditDays blank)
    const addNysGilgil = await request(app)
      .post('/api/customers')
      .set(adminAuth)
      .send({
        name: 'NYS Gilgil',
        customerType: 'Institution',
        location: 'Gilgil',
        contactPerson: '',
        phone: '',
        email: '',
        deliveryAddress: '',
        paymentTermsDays: null,
      });
    expect(addNysGilgil.status).toBe(201);
    const nysId = addNysGilgil.body.customer.id as string;
    expect(addNysGilgil.body.customer.customerType).toBe('Institution');
    expect(addNysGilgil.body.customer.paymentTermsDays).toBeNull();

    // Duplicate customer name is rejected cleanly
    const dupRes = await request(app)
      .post('/api/customers')
      .set(adminAuth)
      .send({ name: 'nys gilgil', customerType: 'Institution' });
    expect(dupRes.status).toBe(409);

    // Non-Admin (Finance) cannot edit customer core profile or deactivate
    const finDeactivateBlocked = await request(app)
      .patch(`/api/customers/${nysId}`)
      .set(finAuth)
      .send({ active: false });
    expect(finDeactivateBlocked.status).toBe(403);

    // Admin edits contact & address, then deactivates and reactivates (never hard deleted)
    const editOk = await request(app)
      .patch(`/api/customers/${nysId}`)
      .set(adminAuth)
      .send({
        contactPerson: 'Supply Officer',
        deliveryAddress: 'NYS Gate B',
        paymentTermsDays: 45,
      });
    expect(editOk.status).toBe(200);
    expect(editOk.body.customer.contactPerson).toBe('Supply Officer');
    expect(editOk.body.customer.paymentTermsDays).toBe(45);

    const deactOk = await request(app)
      .patch(`/api/customers/${nysId}`)
      .set(adminAuth)
      .send({ active: false });
    expect(deactOk.status).toBe(200);
    expect(deactOk.body.customer.active).toBe(false);

    const activeOnlyList = await request(app).get('/api/customers').set(adminAuth);
    expect(activeOnlyList.body.customers.some((c: any) => c.id === nysId)).toBe(false);

    const allList = await request(app).get('/api/customers?includeInactive=true').set(adminAuth);
    expect(allList.body.customers.some((c: any) => c.id === nysId && c.active === false)).toBe(true);

    // Reactivate for ordering
    await request(app).patch(`/api/customers/${nysId}`).set(adminAuth).send({ active: true });

    // 2. Add unpriced product (Beef Topside) + batch to test 20 kg @ KES 900 = 18,000
    state.products.push({
      id: 'prd-topside',
      sku: 'BF-TOPSIDE-KG',
      name: 'Beef Topside',
      category: ProductCategory.BEEF,
      isRawInput: false,
      unit: SellingUnit.KG,
      unitWeightKg: 1,
      standardCostPerKg: 0,
      reorderLevelKg: 15,
      taxCategory: TaxCategory.EXEMPT,
      etimsItemCode: 'KE-VB-BF-TOPSIDE',
      active: true,
      tierPrices: [],
    });
    state.batches.push({
      id: 'bat-topside-1',
      batchCode: 'NKR-GRN-06',
      productId: 'prd-topside',
      branchId: 'br-hq',
      coldRoomId: 'cr-hq',
      initialKg: 1800,
      remainingKg: 1800,
      reservedKg: 0,
      unitCostPerKg: 495,
      receivedDate: new Date('2026-12-30T08:00:00Z'),
      expiryDate: new Date('2027-01-15T08:00:00Z'),
      sourceType: 'grn',
      locationStage: 'STORE',
      qualityGrade: 'Prime A',
    });

    // Zero price fails clearly naming Line 1 Price per kg
    const zeroPriceRes = await request(app)
      .post('/api/orders')
      .set(adminAuth)
      .send({
        customerId: nysId,
        branchId: 'br-hq',
        deliveryDate: '2026-12-30',
        paymentMode: PaymentMode.CASH,
        lines: [{ productId: 'prd-topside', quantityUnits: 20, unitPriceKes: 0 }],
      });
    expect(zeroPriceRes.status).toBe(400);
    expect(zeroPriceRes.body.error.message).toContain('Line 1 Price per kg');

    // Cashier cannot inject a custom unitPriceKes (403); Manager & Finance CAN edit price per kg
    const cashierCustomPriceBlocked = await request(app)
      .post('/api/orders')
      .set(cashierAuth)
      .send({
        customerId: nysId,
        branchId: 'br-hq',
        deliveryDate: '2026-12-30',
        paymentMode: PaymentMode.CASH,
        lines: [{ productId: 'prd-topside', quantityUnits: 20, unitPriceKes: 900 }],
      });
    expect(cashierCustomPriceBlocked.status).toBe(403);

    const opsPriceRes = await request(app)
      .post('/api/orders')
      .set(opsAuth)
      .send({
        customerId: nysId,
        branchId: 'br-hq',
        deliveryDate: '2026-12-30',
        paymentMode: PaymentMode.CASH,
        lines: [{ productId: 'prd-topside', quantityUnits: 1, unitPriceKes: 910 }],
      });
    expect(opsPriceRes.status).toBe(201);
    expect(Number(opsPriceRes.body.order.totalKes)).toBe(910);

    const finPriceRes = await request(app)
      .post('/api/orders')
      .set(finAuth)
      .send({
        customerId: nysId,
        branchId: 'br-hq',
        deliveryDate: '2026-12-30',
        paymentMode: PaymentMode.CASH,
        lines: [{ productId: 'prd-topside', quantityUnits: 1, unitPriceKes: 905 }],
      });
    expect(finPriceRes.status).toBe(201);
    expect(Number(finPriceRes.body.order.totalKes)).toBe(905);

    // Admin creates 20 kg Beef Topside at KES 900 => Total MUST be KES 18,000
    const ord20 = await request(app)
      .post('/api/orders')
      .set(adminAuth)
      .send({
        customerId: nysId,
        branchId: 'br-hq',
        deliveryDate: '2026-12-30',
        paymentMode: PaymentMode.CASH,
        lines: [{ productId: 'prd-topside', quantityUnits: 20, unitPriceKes: 900 }],
      });
    expect(ord20.status).toBe(201);
    expect(Number(ord20.body.order.totalKes)).toBe(18000);
    expect(Number(ord20.body.order.items[0].unitPriceKes)).toBe(900);

    // Next order with decimals (2.5 kg) omitting unitPriceKes resolves last price charged (900) => 2250
    const ordDecimalRepeat = await request(app)
      .post('/api/orders')
      .set(adminAuth)
      .send({
        customerId: nysId,
        branchId: 'br-hq',
        deliveryDate: '2026-12-30',
        paymentMode: PaymentMode.CASH,
        lines: [{ productId: 'prd-topside', quantityUnits: 2.5 }],
      });
    expect(ordDecimalRepeat.status).toBe(201);
    expect(Number(ordDecimalRepeat.body.order.totalKes)).toBe(2250);

    // Admin orders with decimal price (2.5 * 950.5 = 2376.25), old order remains 18,000
    const ordDecimalPrice = await request(app)
      .post('/api/orders')
      .set(adminAuth)
      .send({
        customerId: nysId,
        branchId: 'br-hq',
        deliveryDate: '2026-12-30',
        paymentMode: PaymentMode.CASH,
        lines: [{ productId: 'prd-topside', quantityUnits: 2.5, unitPriceKes: 950.5 }],
      });
    expect(ordDecimalPrice.status).toBe(201);
    expect(Number(ordDecimalPrice.body.order.totalKes)).toBe(2376.25);

    const oldOrderCheck = await request(app).get('/api/orders').set(adminAuth);
    const firstOrd = oldOrderCheck.body.orders.find((o: any) => o.id === ord20.body.order.id);
    expect(Number(firstOrd.totalKes)).toBe(18000);
  });
});

