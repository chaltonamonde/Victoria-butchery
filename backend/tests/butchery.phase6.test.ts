import { ButcheryMpesaPromptStatus, RetailButcheryStatus, Role } from '@prisma/client';
import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '../src/config/env.js';
import { hashPassword } from '../src/lib/password.js';

const { state } = vi.hoisted(() => ({
  state: {
    branches: [] as Array<Record<string, unknown>>,
    prompts: [] as Array<Record<string, unknown>>,
    users: [] as Array<Record<string, unknown>>,
    sessions: [] as Array<Record<string, unknown>>,
    audits: [] as Array<Record<string, unknown>>,
  },
}));

function makeMockPrisma() {
  const h = {
    branch: {
      findUnique: vi.fn(async ({ where }: { where: { id?: string } }) =>
        state.branches.find((b) => b.id === where.id) ?? null
      ),
    },
    butcheryBranchConfig: {
      findFirst: vi.fn(async () => ({ branchId: 'br-gilgil' })),
    },
    butcheryMpesaPrompt: {
      findMany: vi.fn(async () => state.prompts),
      findUnique: vi.fn(async ({ where }: { where: { checkoutRequestId?: string } }) =>
        state.prompts.find(
          (p) => where.checkoutRequestId && p.checkoutRequestId === where.checkoutRequestId
        ) ?? null
      ),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const rec = {
          id: `mp-${state.prompts.length + 1}`,
          mpesaReceiptCode: null,
          resultDesc: null,
          linkedSaleId: null,
          confirmedAt: null,
          createdAt: new Date(),
          ...data,
        };
        state.prompts.push(rec);
        return rec;
      }),
      update: vi.fn(
        async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
          const p = state.prompts.find((x) => x.id === where.id)!;
          Object.assign(p, data);
          return p;
        }
      ),
    },
    staffUser: {
      findUnique: vi.fn(async ({ where }: { where: { id?: string; email?: string } }) =>
        state.users.find((u) => (where.id && u.id === where.id) || (where.email && u.email === where.email)) ?? null
      ),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const u = state.users.find((x) => x.id === where.id)!;
        Object.assign(u, data);
        return u;
      }),
    },
    authSession: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const sess = {
          id: `sess-${state.sessions.length + 1}`,
          lockedAt: null,
          lockedReason: null,
          revokedAt: null,
          revokedReason: null,
          createdAt: new Date(),
          ...data,
        };
        state.sessions.push(sess);
        return sess;
      }),
      findUnique: vi.fn(
        async ({
          where,
          include,
        }: {
          where: { id?: string; tokenHash?: string };
          include?: { user?: unknown };
        }) => {
          const s = state.sessions.find(
            (x) => (where.id && x.id === where.id) || (where.tokenHash && x.tokenHash === where.tokenHash)
          );
          if (!s) return null;
          if (!include?.user) return s;
          return { ...s, user: state.users.find((u) => u.id === s.userId) ?? null };
        }
      ),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const s = state.sessions.find((x) => x.id === where.id)!;
        Object.assign(s, data);
        return s;
      }),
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
  };

  return {
    ...h,
    $transaction: vi.fn(async (fn: (tx: typeof h) => Promise<unknown>) => fn(h)),
  };
}

vi.mock('../src/lib/prisma.js', () => ({
  prisma: makeMockPrisma(),
}));

import { createApp } from '../src/app.js';

const app = createApp();
let adminHash = '';
let salesHash = '';

function extractCookiesAndCsrf(res: request.Response) {
  const raw = res.headers['set-cookie'];
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const cookieHeader = list.map((c) => c.split(';')[0]).join('; ');
  const csrfPair = list.find((c) => c.startsWith('vb_csrf='));
  const csrfToken = csrfPair ? csrfPair.split(';')[0].split('=')[1] : '';
  return { cookieHeader, csrfToken };
}

async function loginAs(email: string, password: string) {
  const pre = await request(app).get('/api/auth/csrf');
  const preAuth = extractCookiesAndCsrf(pre);
  const res = await request(app)
    .post('/api/auth/login')
    .set('Cookie', preAuth.cookieHeader)
    .set('x-csrf-token', preAuth.csrfToken)
    .send({ email, password });
  expect(res.status).toBe(200);
  return extractCookiesAndCsrf(res);
}

describe('Phase 6 — Per-Branch Daraja BuyGoods Till (Sandbox + Callback + Replay Safety)', () => {
  beforeAll(async () => {
    adminHash = await hashPassword('AdminP6Pass#2026');
    salesHash = await hashPassword('SalesP6Pass#2026');
  });

  beforeEach(() => {
    state.sessions = [];
    state.prompts = [];
    state.audits = [];
    state.branches = [
      {
        id: 'br-gilgil',
        code: 'GLG-MAIN',
        name: 'Gilgil Main Butchery',
        city: 'Gilgil',
        butcheryConfig: {
          retailStatus: RetailButcheryStatus.ACTIVE,
          isMainButchery: true,
          mpesaMode: 'SANDBOX',
          mpesaTransactionType: 'CustomerBuyGoodsOnline',
          mpesaTillNumber: '174379',
          mpesaStoreNumber: '174379',
        },
      },
      {
        id: 'br-nakuru-rtl',
        code: 'NKR-RTL',
        name: 'Nakuru Flagship Butchery',
        city: 'Nakuru',
        butcheryConfig: {
          retailStatus: RetailButcheryStatus.COMING_SOON,
          isMainButchery: false,
          mpesaMode: 'SANDBOX',
        },
      },
    ];
    state.users = [
      {
        id: 'u-admin',
        name: 'David Kamau',
        email: 'admin@victoriabutchery.co.ke',
        phone: '+254700000001',
        passwordHash: adminHash,
        pinHash: null,
        pinUpdatedAt: null,
        role: Role.ADMIN,
        active: true,
        lastLoginAt: null,
        createdAt: new Date(),
        branchId: 'br-gilgil',
        branch: { id: 'br-gilgil', code: 'GLG-MAIN', name: 'Gilgil Main Butchery', city: 'Gilgil' },
      },
      {
        id: 'u-sales',
        name: 'Grace Njeri',
        email: 'sales.gilgil@victoriabutchery.co.ke',
        phone: '+254719888246',
        passwordHash: salesHash,
        pinHash: null,
        pinUpdatedAt: null,
        role: Role.BUTCHERY_SALESPERSON,
        active: true,
        lastLoginAt: null,
        createdAt: new Date(),
        branchId: 'br-gilgil',
        branch: { id: 'br-gilgil', code: 'GLG-MAIN', name: 'Gilgil Main Butchery', city: 'Gilgil' },
      },
    ];
  });

  it('initiates Sandbox BuyGoods STK push and confirms via simulator cleanly', async () => {
    const auth = await loginAs('sales.gilgil@victoriabutchery.co.ke', 'SalesP6Pass#2026');

    const init = await request(app)
      .post('/api/butchery/mpesa/stk-push')
      .set('Cookie', auth.cookieHeader)
      .set('x-csrf-token', auth.csrfToken)
      .send({ phoneNumber: '0712 345 678', amountKes: 1290 });

    expect(init.status).toBe(201);
    expect(init.body.prompt.transactionType).toBe('CustomerBuyGoodsOnline');
    expect(init.body.prompt.mpesaMode).toBe('SANDBOX');
    expect(init.body.prompt.phone254).toBe('254712345678');
    expect(init.body.prompt.status).toBe(ButcheryMpesaPromptStatus.PENDING);

    const sim = await request(app)
      .post('/api/butchery/mpesa/simulate')
      .set('Cookie', auth.cookieHeader)
      .set('x-csrf-token', auth.csrfToken)
      .send({ checkoutRequestId: init.body.prompt.checkoutRequestId, succeed: true });

    expect(sim.status).toBe(200);
    expect(sim.body.prompt.status).toBe(ButcheryMpesaPromptStatus.CONFIRMED);
    expect(sim.body.prompt.mpesaReceiptCode).toMatch(/^SBX/);
  });

  it('reconciles Daraja BuyGoods callback without CSRF cookie and guards against replay overwrite', async () => {
    state.prompts.push({
      id: 'mp-cb-1',
      branchId: 'br-gilgil',
      checkoutRequestId: 'ws_CO_GLG_CB_001',
      merchantRequestId: 'MR_GLG_001',
      phone254: '254712345678',
      amountKes: 950,
      tillNumber: '174379',
      storeNumber: '174379',
      transactionType: 'CustomerBuyGoodsOnline',
      mpesaMode: 'SANDBOX',
      simulated: false,
      status: ButcheryMpesaPromptStatus.PENDING,
      mpesaReceiptCode: null,
      resultDesc: null,
      customerMessage: null,
      linkedSaleId: null,
      requestedById: 'u-sales',
      requestedByName: 'Grace Njeri',
      confirmedAt: null,
      createdAt: new Date(),
    });

    const tokenQs = env.MPESA_CALLBACK_TOKEN
      ? `?token=${encodeURIComponent(env.MPESA_CALLBACK_TOKEN)}`
      : '';

    const okCb = await request(app)
      .post(`/api/butchery/mpesa/callback${tokenQs}`)
      .send({
        Body: {
          stkCallback: {
            MerchantRequestID: 'MR_GLG_001',
            CheckoutRequestID: 'ws_CO_GLG_CB_001',
            ResultCode: 0,
            ResultDesc: 'The service request is processed successfully.',
            CallbackMetadata: {
              Item: [
                { Name: 'Amount', Value: 950 },
                { Name: 'MpesaReceiptNumber', Value: 'SLK99BUY12' },
                { Name: 'PhoneNumber', Value: 254712345678 },
              ],
            },
          },
        },
      });
    expect(okCb.status).toBe(200);
    expect(state.prompts[0].status).toBe(ButcheryMpesaPromptStatus.CONFIRMED);
    expect(state.prompts[0].mpesaReceiptCode).toBe('SLK99BUY12');

    // Replay with failure must NOT overwrite CONFIRMED payment
    const replayFail = await request(app)
      .post(`/api/butchery/mpesa/callback${tokenQs}`)
      .send({
        Body: {
          stkCallback: {
            MerchantRequestID: 'MR_GLG_001',
            CheckoutRequestID: 'ws_CO_GLG_CB_001',
            ResultCode: 1032,
            ResultDesc: 'Cancelled',
          },
        },
      });
    expect(replayFail.status).toBe(200);
    expect(state.prompts[0].status).toBe(ButcheryMpesaPromptStatus.CONFIRMED);
    expect(state.prompts[0].mpesaReceiptCode).toBe('SLK99BUY12');
  });

  it('blocks STK prompts on COMING_SOON branches and blocks simulating LIVE prompts', async () => {
    const adminAuth = await loginAs('admin@victoriabutchery.co.ke', 'AdminP6Pass#2026');

    const comingSoonRes = await request(app)
      .post('/api/butchery/mpesa/stk-push')
      .set('Cookie', adminAuth.cookieHeader)
      .set('x-csrf-token', adminAuth.csrfToken)
      .send({ branchId: 'br-nakuru-rtl', phoneNumber: '0712345678', amountKes: 500 });
    expect(comingSoonRes.status).toBe(400);

    state.prompts.push({
      id: 'mp-live-guard',
      branchId: 'br-gilgil',
      checkoutRequestId: 'ws_CO_LIVE_GUARD',
      merchantRequestId: 'MR_LIVE',
      phone254: '254712345678',
      amountKes: 500,
      tillNumber: '555555',
      storeNumber: '555555',
      transactionType: 'CustomerBuyGoodsOnline',
      mpesaMode: 'LIVE',
      simulated: false,
      status: ButcheryMpesaPromptStatus.PENDING,
      mpesaReceiptCode: null,
      resultDesc: null,
      customerMessage: null,
      linkedSaleId: null,
      requestedById: 'u-admin',
      requestedByName: 'David Kamau',
      confirmedAt: null,
      createdAt: new Date(),
    });

    const liveSim = await request(app)
      .post('/api/butchery/mpesa/simulate')
      .set('Cookie', adminAuth.cookieHeader)
      .set('x-csrf-token', adminAuth.csrfToken)
      .send({ checkoutRequestId: 'ws_CO_LIVE_GUARD', succeed: true });
    expect(liveSim.status).toBe(400);
  });

  it('rejects BuyGoods callback amount mismatch inside transaction without confirming prompt', async () => {
    state.prompts.push({
      id: 'mp-mismatch',
      branchId: 'br-gilgil',
      checkoutRequestId: 'ws_CO_MISMATCH',
      merchantRequestId: 'MR_MISMATCH',
      phone254: '254712345678',
      amountKes: 2500,
      tillNumber: '174379',
      storeNumber: '174379',
      transactionType: 'CustomerBuyGoodsOnline',
      mpesaMode: 'SANDBOX',
      simulated: false,
      status: ButcheryMpesaPromptStatus.PENDING,
      mpesaReceiptCode: null,
      resultDesc: null,
      customerMessage: null,
      linkedSaleId: null,
      requestedById: 'u-sales',
      requestedByName: 'Grace Njeri',
      confirmedAt: null,
      createdAt: new Date(),
    });

    const tokenQs = env.MPESA_CALLBACK_TOKEN
      ? `?token=${encodeURIComponent(env.MPESA_CALLBACK_TOKEN)}`
      : '';

    const badCb = await request(app)
      .post(`/api/butchery/mpesa/callback${tokenQs}`)
      .send({
        Body: {
          stkCallback: {
            MerchantRequestID: 'MR_MISMATCH',
            CheckoutRequestID: 'ws_CO_MISMATCH',
            ResultCode: 0,
            ResultDesc: 'Success',
            CallbackMetadata: {
              Item: [
                { Name: 'Amount', Value: 10 },
                { Name: 'MpesaReceiptNumber', Value: 'UNDERPAID10' },
              ],
            },
          },
        },
      });
    expect(badCb.status).toBe(200);
    expect(state.prompts[0].status).toBe(ButcheryMpesaPromptStatus.FAILED);
    expect(state.prompts[0].mpesaReceiptCode).toBeNull();
  });
});

