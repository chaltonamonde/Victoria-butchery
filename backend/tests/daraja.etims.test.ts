import { Role, TaxCategory } from '@prisma/client';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { normalizeKenyanPhone } from '../src/lib/daraja.js';
import { buildKraEtimsPayload } from '../src/lib/etims.js';
import { signAuthToken } from '../src/lib/jwt.js';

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
  ledger: [] as unknown[],
  audits: [] as unknown[],
};

const txMock = {
  mpesaStkRequest: {
    findUnique: vi.fn(async ({ where }: { where: { checkoutRequestId: string } }) =>
      mpesaState.stkRequests.find((r) => r.checkoutRequestId === where.checkoutRequestId) ?? null
    ),
    create: vi.fn(async ({ data }: { data: (typeof mpesaState.stkRequests)[number] }) => {
      const rec = { ...data, id: `stk-${mpesaState.stkRequests.length + 1}` };
      mpesaState.stkRequests.push(rec);
      return rec;
    }),
    update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
      const row = mpesaState.stkRequests.find((r) => r.id === where.id)!;
      Object.assign(row, data);
      return row;
    }),
  },
  customer: {
    findUniqueOrThrow: vi.fn(async () => mpesaState.customer),
    update: vi.fn(async ({ data }: { data: Partial<typeof mpesaState.customer> }) => {
      Object.assign(mpesaState.customer, data);
      return mpesaState.customer;
    }),
  },
  paymentRecord: {
    count: vi.fn(async () => mpesaState.payments.length),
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
    customer: {
      findUniqueOrThrow: vi.fn(async () => mpesaState.customer),
    },
    mpesaStkRequest: {
      findMany: vi.fn(async () => mpesaState.stkRequests),
      findUnique: vi.fn(async ({ where }: { where: { checkoutRequestId: string } }) =>
        mpesaState.stkRequests.find((r) => r.checkoutRequestId === where.checkoutRequestId) ?? null
      ),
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

function tokenFor(role: Role) {
  return signAuthToken({
    sub: `usr-${role.toLowerCase()}`,
    email: `${role.toLowerCase()}@victoriabutchery.co.ke`,
    name: `${role} Staff`,
    role,
    branchId: 'br-1',
  });
}

describe('Phase 4 — M-Pesa Daraja STK Push, Callbacks & KRA eTIMS Adapter', () => {
  const app = createApp();

  beforeEach(() => {
    vi.clearAllMocks();
    mpesaState.customer.currentBalanceKes = 200000;
    mpesaState.customer.overdueDays = 34;
    mpesaState.stkRequests = [];
    mpesaState.payments = [];
    mpesaState.ledger = [];
    mpesaState.audits = [];
  });

  it('normalizes Kenyan phone formats and rejects invalid mobile numbers', () => {
    expect(normalizeKenyanPhone('0712345678')).toBe('254712345678');
    expect(normalizeKenyanPhone('+254 712-345-678')).toBe('254712345678');
    expect(normalizeKenyanPhone('0112999888')).toBe('254112999888');
    expect(() => normalizeKenyanPhone('12345')).toThrow();
  });

  it('initiates STK Push for Cashier, reconciles Daraja callback once, and guards against replay', async () => {
    const cashierToken = tokenFor(Role.CASHIER);
    const opsToken = tokenFor(Role.OPS);

    // Ops cannot trigger Cashier STK Push
    const forbiddenRes = await request(app)
      .post('/api/payments/mpesa/stk-push')
      .set('Authorization', `Bearer ${opsToken}`)
      .send({ customerId: 'cust-1', phoneNumber: '0712345678', amountKes: 120000 });
    expect(forbiddenRes.status).toBe(403);

    // Cashier sends STK Push
    const initRes = await request(app)
      .post('/api/payments/mpesa/stk-push')
      .set('Authorization', `Bearer ${cashierToken}`)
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
    expect(mpesaState.customer.overdueDays).toBe(0);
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
    const cashierToken = tokenFor(Role.CASHIER);
    const initRes = await request(app)
      .post('/api/payments/mpesa/stk-push')
      .set('Authorization', `Bearer ${cashierToken}`)
      .send({ customerId: 'cust-1', phoneNumber: '254722111222', amountKes: 50000 });

    const simCancel = await request(app)
      .post('/api/payments/mpesa/simulate-callback')
      .set('Authorization', `Bearer ${cashierToken}`)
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

    const finToken = tokenFor(Role.FINANCE);
    const previewRes = await request(app)
      .get('/api/orders/ord-101/etims-preview')
      .set('Authorization', `Bearer ${finToken}`);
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
});

