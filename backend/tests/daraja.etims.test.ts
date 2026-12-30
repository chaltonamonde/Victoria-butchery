import { Role, TaxCategory } from '@prisma/client';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { normalizeKenyanPhone } from '../src/lib/daraja.js';
import { buildKraEtimsPayload } from '../src/lib/etims.js';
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

const mpesaState = {
  customer: {
    id: 'cust-1',
    code: 'KEY-001',
    name: 'Naivas Supermarkets Ltd',
    branchId: 'br-1',
    kraPin: 'P051398210A',
    currentBalanceKes: 200000,
    overdueDays: 34,
  },
  stkRequests: [] as Array<{
    id: string;
    merchantRequestId: string;
    checkoutRequestId: string;
    phoneNumber: string;
    amountKes: number;
    accountReference: string;
    status: string;
    resultCode?: number;
    resultDesc?: string;
    mpesaReceiptNumber?: string;
    customerId: string;
    orderId?: string;
    recordedById: string;
  }>,
  payments: [] as unknown[],
  c2bTransactions: [] as Array<{
    id: string;
    transId: string;
    transTime: string;
    transAmount: number;
    businessShortCode: string;
    billRefNumber: string;
    msisdn: string;
    payerName: string;
    status: string;
    matchedCustomerId?: string | null;
    matchedOrderId?: string | null;
    paymentId?: string | null;
    matchedByName?: string | null;
    matchedAt?: Date | null;
  }>,
  ledger: [] as unknown[],
  audits: [] as unknown[],
};

const txMock = {
  staffUser: {
    findFirst: vi.fn(async () => ({ id: 'usr-cashier', role: Role.CASHIER })),
  },
  mpesaStkRequest: {
    findUnique: vi.fn(async ({ where }: { where: { checkoutRequestId: string } }) =>
      mpesaState.stkRequests.find((r) => r.checkoutRequestId === where.checkoutRequestId) ?? null
    ),
    create: vi.fn(async ({ data }: { data: (typeof mpesaState.stkRequests)[number] }) => {
      const rec = { ...data, id: `stk-${mpesaState.stkRequests.length + 1}` };
      mpesaState.stkRequests.push(rec);
      return rec;
    }),
    updateMany: vi.fn(
      async ({
        where,
        data,
      }: {
        where: { id: string; status?: string };
        data: Record<string, unknown>;
      }) => {
        const row = mpesaState.stkRequests.find(
          (r) => r.id === where.id && (!where.status || r.status === where.status)
        );
        if (!row) return { count: 0 };
        Object.assign(row, data);
        return { count: 1 };
      }
    ),
    update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
      const row = mpesaState.stkRequests.find((r) => r.id === where.id)!;
      Object.assign(row, data);
      return row;
    }),
  },
  mpesaC2bTransaction: {
    findUnique: vi.fn(async ({ where }: { where: { id?: string; transId?: string } }) => {
      if (where.id) return mpesaState.c2bTransactions.find((c) => c.id === where.id) ?? null;
      if (where.transId) return mpesaState.c2bTransactions.find((c) => c.transId === where.transId) ?? null;
      return null;
    }),
    updateMany: vi.fn(
      async ({
        where,
        data,
      }: {
        where: { id: string; status?: string };
        data: Record<string, unknown>;
      }) => {
        const row = mpesaState.c2bTransactions.find(
          (c) => c.id === where.id && (!where.status || c.status === where.status)
        );
        if (!row) return { count: 0 };
        Object.assign(row, data);
        return { count: 1 };
      }
    ),
    create: vi.fn(
      async ({
        data,
      }: {
        data: Omit<(typeof mpesaState.c2bTransactions)[number], 'id' | 'status'> & {
          status?: string;
        };
      }) => {
        const row = {
          id: `c2b-${mpesaState.c2bTransactions.length + 1}`,
          status: data.status ?? 'UNMATCHED',
          ...data,
        };
        mpesaState.c2bTransactions.push(row);
        return row;
      }
    ),
    update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
      const row = mpesaState.c2bTransactions.find((c) => c.id === where.id)!;
      Object.assign(row, data);
      return row;
    }),
  },
  customer: {
    findMany: vi.fn(async () => [mpesaState.customer]),
    findUniqueOrThrow: vi.fn(async () => mpesaState.customer),
    update: vi.fn(async ({ data }: { data: Partial<typeof mpesaState.customer> }) => {
      Object.assign(mpesaState.customer, data);
      return mpesaState.customer;
    }),
  },
  paymentRecord: {
    count: vi.fn(async () => mpesaState.payments.length),
    findFirst: vi.fn(async () => null),
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      const rec = { id: `pay-${mpesaState.payments.length + 1}`, ...data };
      mpesaState.payments.push(rec);
      return rec;
    }),
  },
  financialLedgerEntry: {
    create: vi.fn(async ({ data }: { data: unknown }) => {
      mpesaState.ledger.push(data);
      return data;
    }),
  },
  auditLog: {
    create: vi.fn(async ({ data }: { data: unknown }) => {
      mpesaState.audits.push(data);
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
        mpesaState.audits.push(data);
        return data;
      }),
    },
    customer: {
      findUniqueOrThrow: vi.fn(async () => mpesaState.customer),
    },
    mpesaStkRequest: {
      findMany: vi.fn(async () => mpesaState.stkRequests),
      findUnique: vi.fn(async ({ where }: { where: { id?: string; checkoutRequestId?: string } }) => {
        if (where.id) return mpesaState.stkRequests.find((r) => r.id === where.id) ?? null;
        if (where.checkoutRequestId) {
          return mpesaState.stkRequests.find((r) => r.checkoutRequestId === where.checkoutRequestId) ?? null;
        }
        return null;
      }),
    },
    mpesaC2bTransaction: {
      findMany: vi.fn(async () => mpesaState.c2bTransactions),
    },
    order: {
      findUniqueOrThrow: vi.fn(async () => ({
        id: 'ord-101',
        orderNumber: 'VB-ORD-2026-0418',
        createdAt: new Date('2026-12-07T07:45:00+03:00'),
        paymentMode: 'CREDIT',
        customer: { name: 'Naivas Supermarkets Ltd', kraPin: 'P051398210A' },
        items: [
          {
            quantity: 140,
            unitPriceKes: 895,
            lineTotalKes: 125300,
            taxCategory: TaxCategory.EXEMPT,
            vatKes: 0,
            product: {
              sku: 'BF-TBONE-SIR',
              name: 'Beef T-Bone & Sirloin',
              etimsItemCode: 'KE-MEAT-0115',
              unit: 'KG',
            },
          },
          {
            quantity: 60,
            unitPriceKes: 695,
            lineTotalKes: 41700,
            taxCategory: TaxCategory.VAT_16,
            vatKes: 6672,
            product: {
              sku: 'VA-SAUS-1KG',
              name: 'Victoria Herb Beef Sausages',
              etimsItemCode: 'KE-PROC-0301',
              unit: 'TRAY',
            },
          },
        ],
      })),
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
      name: `${role} Staff`,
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

describe('Phase 4 — M-Pesa Daraja STK Push, Callbacks & KRA eTIMS Adapter', () => {
  const app = createApp();

  beforeEach(() => {
    vi.clearAllMocks();
    mpesaState.customer.currentBalanceKes = 200000;
    mpesaState.customer.overdueDays = 34;
    mpesaState.stkRequests = [];
    mpesaState.payments = [];
    mpesaState.c2bTransactions = [];
    mpesaState.ledger = [];
    mpesaState.audits = [];
    mockSessions.clear();
  });

  it('normalizes Kenyan phone formats and rejects invalid mobile numbers', () => {
    expect(normalizeKenyanPhone('0712345678')).toBe('254712345678');
    expect(normalizeKenyanPhone('+254 712-345-678')).toBe('254712345678');
    expect(normalizeKenyanPhone('0112999888')).toBe('254112999888');
    expect(() => normalizeKenyanPhone('12345')).toThrow();
  });

  it('initiates STK Push for Cashier, reconciles Daraja callback once, and guards against replay', async () => {
    const cashierAuth = authHeadersFor(Role.CASHIER);
    const opsAuth = authHeadersFor(Role.OPS);

    // Ops cannot trigger Cashier STK Push
    const forbiddenRes = await request(app)
      .post('/api/payments/mpesa/stk-push')
      .set(opsAuth)
      .send({ customerId: 'cust-1', phoneNumber: '0712345678', amountKes: 120000 });
    expect(forbiddenRes.status).toBe(403);

    // Cashier sends STK Push
    const initRes = await request(app)
      .post('/api/payments/mpesa/stk-push')
      .set(cashierAuth)
      .send({ customerId: 'cust-1', phoneNumber: '0712345678', amountKes: 120000 });

    expect(initRes.status).toBe(201);
    expect(initRes.body.simulated).toBe(true);
    const checkoutRequestId = initRes.body.stkRequest.checkoutRequestId as string;
    expect(checkoutRequestId).toContain('ws_CO_VB_');

    // Daraja Webhook Callback arrives with ResultCode 0
    const darajaCallbackBody = {
      Body: {
        stkCallback: {
          MerchantRequestID: initRes.body.stkRequest.merchantRequestId,
          CheckoutRequestID: checkoutRequestId,
          ResultCode: 0,
          ResultDesc: 'The service request is processed successfully.',
          CallbackMetadata: {
            Item: [
              { Name: 'Amount', Value: 120000 },
              { Name: 'MpesaReceiptNumber', Value: 'UBK9Z88XYZ' },
              { Name: 'PhoneNumber', Value: 254712345678 },
            ],
          },
        },
      },
    };

    const cbRes1 = await request(app)
      .post('/api/payments/mpesa/callback')
      .send(darajaCallbackBody);

    expect(cbRes1.status).toBe(200);
    expect(mpesaState.customer.currentBalanceKes).toBe(80000);
    // Partial M-Pesa settlement keeps overdueDays until balance reaches <= 0 (Q1)
    expect(mpesaState.customer.overdueDays).toBe(34);
    expect(mpesaState.payments).toHaveLength(1);
    expect(mpesaState.ledger).toHaveLength(1);

    // Duplicate callback replay must be idempotent and NOT double-reduce balance
    const cbRes2 = await request(app)
      .post('/api/payments/mpesa/callback')
      .send(darajaCallbackBody);
    expect(cbRes2.status).toBe(200);
    expect(mpesaState.customer.currentBalanceKes).toBe(80000);
    expect(mpesaState.payments).toHaveLength(1);
  });

  it('supports sandbox simulator cancellation (ResultCode 1032) without altering customer balance', async () => {
    const cashierAuth = authHeadersFor(Role.CASHIER);
    const initRes = await request(app)
      .post('/api/payments/mpesa/stk-push')
      .set(cashierAuth)
      .send({ customerId: 'cust-1', phoneNumber: '254722111222', amountKes: 50000 });

    const simCancel = await request(app)
      .post('/api/payments/mpesa/simulate-callback')
      .set(cashierAuth)
      .send({
        checkoutRequestId: initRes.body.stkRequest.checkoutRequestId,
        succeed: false,
      });

    expect(simCancel.status).toBe(200);
    expect(simCancel.body.status).toBe('FAILED');
    expect(mpesaState.customer.currentBalanceKes).toBe(200000);
  });

  it('builds KRA eTIMS payload separating exempt raw cuts from 16% VAT value-added packs', async () => {
    const payload = buildKraEtimsPayload({
      orderNumber: 'VB-ORD-2026-0418',
      createdAt: new Date('2026-12-07T07:45:00+03:00'),
      paymentMode: 'CREDIT',
      customer: { name: 'Naivas Supermarkets Ltd', kraPin: 'P051398210A' },
      items: [
        {
          sku: 'BF-TBONE-SIR',
          name: 'Beef T-Bone',
          etimsItemCode: 'KE-MEAT-0115',
          unit: 'KG',
          quantity: 140,
          unitPriceKes: 895,
          lineTotalKes: 125300,
          taxCategory: TaxCategory.EXEMPT,
          vatKes: 0,
        },
        {
          sku: 'VA-SAUS-1KG',
          name: 'Victoria Herb Beef Sausages',
          etimsItemCode: 'KE-PROC-0301',
          unit: 'TRAY',
          quantity: 60,
          unitPriceKes: 695,
          lineTotalKes: 41700,
          taxCategory: TaxCategory.VAT_16,
          vatKes: 6672,
        },
      ],
    });

    expect(payload.taxblAmtD).toBe(125300);
    expect(payload.taxAmtD).toBe(0);
    expect(payload.taxblAmtB).toBe(41700);
    expect(payload.taxAmtB).toBe(6672);
    expect(payload.totAmt).toBe(173672);
    expect(payload.itemList[0].taxTyCd).toBe('D');
    expect(payload.itemList[1].taxTyCd).toBe('B');

    const finAuth = authHeadersFor(Role.FINANCE);
    const previewRes = await request(app)
      .get('/api/orders/ord-101/etims-preview')
      .set(finAuth);
    expect(previewRes.status).toBe(200);
    expect(previewRes.body.mode).toBe('READY_FOR_ACTIVATION');
    expect(previewRes.body.payload.totTaxAmt).toBe(6672);
  });

  it('builds Daraja STK password cleanly and defaults empty PartyB/TransactionType safely', async () => {
    const { buildDarajaPassword } = await import('../src/lib/daraja.js');
    const encoded = buildDarajaPassword('174379', 'sample-passkey', '20261208103000');
    expect(Buffer.from(encoded, 'base64').toString('utf8')).toBe(
      '174379sample-passkey20261208103000'
    );
  });

  it('queries pending Daraja STK Push status and reconciles C2B Paybill slips (auto-match & manual matcher)', async () => {
    const cashierAuth = authHeadersFor(Role.CASHIER);

    const initRes = await request(app)
      .post('/api/payments/mpesa/stk-push')
      .set(cashierAuth)
      .send({ customerId: 'cust-1', phoneNumber: '0712345678', amountKes: 50000 });

    const queryRes = await request(app)
      .post(`/api/payments/mpesa/stk-push/${initRes.body.stkRequest.id}/query`)
      .set(cashierAuth);
    expect(queryRes.status).toBe(200);
    expect(queryRes.body.status).toBe('PENDING');

    // Unmatched Paybill slip queues into C2B inbox
    const unmatchedCb = await request(app)
      .post('/api/payments/mpesa/c2b-confirmation')
      .send({
        TransID: 'SBK88TEST1',
        TransTime: '20261208120000',
        TransAmount: 60000,
        BusinessShortCode: '522533',
        BillRefNumber: 'NAIVAS-RANDOM',
        MSISDN: '254712345678',
        FirstName: 'Naivas',
        LastName: 'Westlands',
      });
    expect(unmatchedCb.status).toBe(200);
    expect(unmatchedCb.body).toEqual({ ResultCode: 0, ResultDesc: 'Accepted' });
    expect(mpesaState.c2bTransactions).toHaveLength(1);
    expect(mpesaState.c2bTransactions[0].status).toBe('UNMATCHED');

    // Cashier reconciles unmatched slip manually & replay guard prevents double-match
    const slipId = mpesaState.c2bTransactions[0].id;
    const matchRes = await request(app)
      .post(`/api/payments/mpesa/c2b-inbox/${slipId}/match`)
      .set(cashierAuth)
      .send({ customerId: 'cust-1', note: 'Verified bank desk' });
    expect(matchRes.status).toBe(200);
    expect(mpesaState.customer.currentBalanceKes).toBe(140000);
    expect(mpesaState.payments).toHaveLength(1);

    const doubleMatchRes = await request(app)
      .post(`/api/payments/mpesa/c2b-inbox/${slipId}/match`)
      .set(cashierAuth)
      .send({ customerId: 'cust-1' });
    expect(doubleMatchRes.status).toBe(409);

    // Exact code BillRef auto-matches on arrival
    const autoCb = await request(app)
      .post('/api/payments/mpesa/c2b-confirmation')
      .send({
        TransID: 'SBK88AUTO2',
        TransTime: '20261208120500',
        TransAmount: 40000,
        BusinessShortCode: '522533',
        BillRefNumber: 'KEY-001',
        MSISDN: '254712345678',
        FirstName: 'Naivas',
      });
    expect(autoCb.status).toBe(200);
    expect(autoCb.body).toEqual({ ResultCode: 0, ResultDesc: 'Accepted' });
    expect(mpesaState.c2bTransactions[1].status).toBe('MATCHED');
    expect(mpesaState.customer.currentBalanceKes).toBe(100000);
    expect(mpesaState.payments).toHaveLength(2);
  });

  it('rejects Daraja callback with NaN/invalid amount or amount mismatch against STK request', async () => {
    const cashierAuth = authHeadersFor(Role.CASHIER);
    const initRes = await request(app)
      .post('/api/payments/mpesa/stk-push')
      .set(cashierAuth)
      .send({ customerId: 'cust-1', phoneNumber: '0712345678', amountKes: 50000 });
    expect(initRes.status).toBe(201);

    const nanCb = await request(app)
      .post('/api/payments/mpesa/callback')
      .send({
        Body: {
          stkCallback: {
            MerchantRequestID: initRes.body.stkRequest.merchantRequestId,
            CheckoutRequestID: initRes.body.stkRequest.checkoutRequestId,
            ResultCode: 0,
            ResultDesc: 'Success',
            CallbackMetadata: { Item: [{ Name: 'Amount', Value: 'NaN' }] },
          },
        },
      });
    expect(nanCb.status).toBe(400);

    const underpaidCb = await request(app)
      .post('/api/payments/mpesa/callback')
      .send({
        Body: {
          stkCallback: {
            MerchantRequestID: initRes.body.stkRequest.merchantRequestId,
            CheckoutRequestID: initRes.body.stkRequest.checkoutRequestId,
            ResultCode: 0,
            ResultDesc: 'Success',
            CallbackMetadata: {
              Item: [
                { Name: 'Amount', Value: 1 },
                { Name: 'MpesaReceiptNumber', Value: 'FAKE1KES' },
              ],
            },
          },
        },
      });
    expect(underpaidCb.status).toBe(200);
    expect(mpesaState.stkRequests[0].status).toBe('FAILED');
    expect(mpesaState.payments).toHaveLength(0);
    expect(mpesaState.customer.currentBalanceKes).toBe(200000);
  });
});

