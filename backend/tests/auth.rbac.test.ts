import { Role } from '@prisma/client';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { signAuthToken } from '../src/lib/jwt.js';
import { hashPassword, verifyPassword } from '../src/lib/password.js';
import { hasCapability } from '../src/lib/rbac.js';
import { resetLoginRateLimit } from '../src/routes/auth.routes.js';

// Mock Prisma so auth & RBAC HTTP integration tests run deterministically without a live DB
const mockFindUnique = vi.fn();
const mockFindMany = vi.fn();
const mockUpdate = vi.fn();
const mockCreate = vi.fn();
const mockQueryRaw = vi.fn();

vi.mock('../src/lib/prisma.js', () => ({
  prisma: {
    $queryRaw: (...args: unknown[]) => mockQueryRaw(...args),
    $transaction: async (ops: unknown) => {
      if (typeof ops === 'function') {
        return ops({
          staffUser: {
            create: mockCreate,
            update: mockUpdate,
            findUniqueOrThrow: mockFindUnique,
          },
          auditLog: { create: vi.fn().mockResolvedValue({}) },
        });
      }
      return Promise.all(ops as Promise<unknown>[]);
    },
    staffUser: {
      findUnique: (...args: unknown[]) => mockFindUnique(...args),
      findUniqueOrThrow: (...args: unknown[]) => mockFindUnique(...args),
      findMany: (...args: unknown[]) => mockFindMany(...args),
      update: (...args: unknown[]) => mockUpdate(...args),
    },
    branch: { findMany: vi.fn().mockResolvedValue([]) },
    coldRoom: { findMany: vi.fn().mockResolvedValue([]) },
    product: { findMany: vi.fn().mockResolvedValue([]) },
    customer: { findMany: vi.fn().mockResolvedValue([]) },
    order: { findMany: vi.fn().mockResolvedValue([]) },
    expenseRecord: { findMany: vi.fn().mockResolvedValue([]) },
    auditLog: { create: vi.fn().mockResolvedValue({}) },
  },
}));

const { createApp } = await import('../src/app.js');

describe('Victoria Butchery Backend — Auth, Password Hashing & RBAC', () => {
  const app = createApp();

  beforeEach(() => {
    vi.clearAllMocks();
    resetLoginRateLimit();
  });

  it('hashes and verifies staff passwords securely via bcrypt', async () => {
    const hash = await hashPassword('NakuruMeats#2026');
    expect(hash).not.toBe('NakuruMeats#2026');
    expect(hash.startsWith('$2')).toBe(true);
    expect(await verifyPassword('NakuruMeats#2026', hash)).toBe(true);
    expect(await verifyPassword('WrongPassword', hash)).toBe(false);
  });

  it('enforces Victoria Butchery role capability matrix accurately', () => {
    expect(hasCapability(Role.ADMIN, 'canManageUsers')).toBe(true);
    expect(hasCapability(Role.OPS, 'canViewCompanyProfit')).toBe(false);
    expect(hasCapability(Role.OPS, 'canApproveWastageOver15kg')).toBe(true);
    expect(hasCapability(Role.FINANCE, 'canViewCompanyProfit')).toBe(true);
    expect(hasCapability(Role.FINANCE, 'canEditStockAndOrders')).toBe(false);
    expect(hasCapability(Role.FINANCE, 'canApprovePOOver250k')).toBe(true);
    expect(hasCapability(Role.CASHIER, 'canRecordPayments')).toBe(true);
    expect(hasCapability(Role.CASHIER, 'canEditFinance')).toBe(false);
    expect(hasCapability(Role.PROCUREMENT, 'canApprovePOOver250k')).toBe(false);
  });

  it('logs in valid user, sets httpOnly cookie, and strips passwordHash', async () => {
    const hash = await hashPassword('Victoria#2026!');
    mockFindUnique.mockResolvedValue({
      id: 'usr-ops-1',
      name: 'Samuel Kiprop',
      email: 'samuel.kiprop@victoriabutchery.co.ke',
      phone: '+254 712 340 110',
      passwordHash: hash,
      role: Role.OPS,
      active: true,
      branchId: 'br-nakuru-hq',
      branch: {
        id: 'br-nakuru-hq',
        code: 'NKR-HQ',
        name: 'Nakuru Central Plant & Cold Hub',
        city: 'Nakuru',
      },
    });
    mockUpdate.mockResolvedValue({});

    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'samuel.kiprop@victoriabutchery.co.ke', password: 'Victoria#2026!' });

    expect(res.status).toBe(200);
    expect(res.body.user.role).toBe('OPS');
    expect(res.body.user.capabilities.canViewCompanyProfit).toBe(false);
    expect(res.body.user.passwordHash).toBeUndefined();
    expect(res.headers['set-cookie']?.[0]).toContain('HttpOnly');
  });

  it('rejects invalid login credentials with 401 and malformed body with 400', async () => {
    const badValidation = await request(app)
      .post('/api/auth/login')
      .send({ email: 'not-an-email', password: '123' });
    expect(badValidation.status).toBe(400);
    expect(badValidation.body.error.code).toBe('VALIDATION_ERROR');

    mockFindUnique.mockResolvedValue(null);
    const badAuth = await request(app)
      .post('/api/auth/login')
      .send({ email: 'unknown@victoriabutchery.co.ke', password: 'Password123' });
    expect(badAuth.status).toBe(401);
  });

  it('blocks unauthenticated requests and restricts Admin /users routes from Cashier & Ops', async () => {
    const unauth = await request(app).get('/api/users');
    expect(unauth.status).toBe(401);

    const cashierToken = signAuthToken({
      sub: 'usr-cashier',
      email: 'mercy@victoriabutchery.co.ke',
      name: 'Mercy Chebet',
      role: Role.CASHIER,
      branchId: 'br-nakuru-rtl',
    });
    const cashierTry = await request(app)
      .get('/api/users')
      .set('Authorization', `Bearer ${cashierToken}`);
    expect(cashierTry.status).toBe(403);

    const adminToken = signAuthToken({
      sub: 'usr-admin',
      email: 'david@victoriabutchery.co.ke',
      name: 'David Kamau',
      role: Role.ADMIN,
      branchId: 'br-nakuru-hq',
    });
    mockFindMany.mockResolvedValue([
      { id: 'usr-admin', name: 'David Kamau', role: Role.ADMIN, active: true },
    ]);
    const adminOk = await request(app)
      .get('/api/users')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminOk.status).toBe(200);
    expect(adminOk.body.users).toHaveLength(1);
  });

  it('blocks Operations Manager from company-wide profit summary while allowing Finance Manager', async () => {
    const opsToken = signAuthToken({
      sub: 'usr-ops',
      email: 'samuel@victoriabutchery.co.ke',
      name: 'Samuel Kiprop',
      role: Role.OPS,
      branchId: 'br-nakuru-hq',
    });
    const opsProfitRes = await request(app)
      .get('/api/catalog/profit-summary')
      .set('Authorization', `Bearer ${opsToken}`);
    expect(opsProfitRes.status).toBe(403);

    const financeToken = signAuthToken({
      sub: 'usr-fin',
      email: 'grace@victoriabutchery.co.ke',
      name: 'Grace Wanjiku',
      role: Role.FINANCE,
      branchId: 'br-nakuru-hq',
    });
    const finProfitRes = await request(app)
      .get('/api/catalog/profit-summary')
      .set('Authorization', `Bearer ${financeToken}`);
    expect(finProfitRes.status).toBe(200);
  });

  it('returns health status cleanly even when database is unreachable', async () => {
    mockQueryRaw.mockRejectedValue(new Error('DB offline'));
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.db).toBe('unreachable');
    expect(res.body.currency).toBe('KES');
    expect(res.body.timezone).toBe('Africa/Nairobi');
  });

  it('allows authenticated user to change own password and restricts admin password resets', async () => {
    const hash = await hashPassword('OldPass#2026');
    const opsToken = signAuthToken({
      sub: 'usr-ops',
      email: 'samuel@victoriabutchery.co.ke',
      name: 'Samuel Kiprop',
      role: Role.OPS,
      branchId: 'br-nakuru-hq',
    });

    mockFindUnique.mockResolvedValueOnce({
      id: 'usr-ops',
      name: 'Samuel Kiprop',
      email: 'samuel@victoriabutchery.co.ke',
      passwordHash: hash,
      role: Role.OPS,
      active: true,
    });
    const wrongCurrent = await request(app)
      .patch('/api/auth/password')
      .set('Authorization', `Bearer ${opsToken}`)
      .send({ currentPassword: 'WrongPassword', newPassword: 'NewStrongPass#2026' });
    expect(wrongCurrent.status).toBe(401);

    mockFindUnique.mockResolvedValueOnce({
      id: 'usr-ops',
      name: 'Samuel Kiprop',
      email: 'samuel@victoriabutchery.co.ke',
      passwordHash: hash,
      role: Role.OPS,
      active: true,
    });
    mockUpdate.mockResolvedValueOnce({});
    const okChange = await request(app)
      .patch('/api/auth/password')
      .set('Authorization', `Bearer ${opsToken}`)
      .send({ currentPassword: 'OldPass#2026', newPassword: 'NewStrongPass#2026' });
    expect(okChange.status).toBe(200);
    expect(okChange.body.ok).toBe(true);

    const forbiddenReset = await request(app)
      .patch('/api/users/usr-cashier/password')
      .set('Authorization', `Bearer ${opsToken}`)
      .send({ password: 'ResetPass#2026' });
    expect(forbiddenReset.status).toBe(403);

    const adminToken = signAuthToken({
      sub: 'usr-admin',
      email: 'david@victoriabutchery.co.ke',
      name: 'David Kamau',
      role: Role.ADMIN,
      branchId: 'br-nakuru-hq',
    });
    mockFindUnique.mockResolvedValueOnce({
      id: 'usr-cashier',
      name: 'Mercy Chebet',
      email: 'mercy@victoriabutchery.co.ke',
    });
    mockUpdate.mockResolvedValueOnce({
      id: 'usr-cashier',
      name: 'Mercy Chebet',
      email: 'mercy@victoriabutchery.co.ke',
      role: Role.CASHIER,
    });
    const adminReset = await request(app)
      .patch('/api/users/usr-cashier/password')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ password: 'ResetPass#2026' });
    expect(adminReset.status).toBe(200);
    expect(adminReset.body.ok).toBe(true);
  });

  it('rate-limits repeated failed logins, sets no-store cache headers, and blocks reusing default password', async () => {
    mockFindUnique.mockResolvedValue(null);
    for (let i = 0; i < 8; i += 1) {
      const attempt = await request(app)
        .post('/api/auth/login')
        .send({ email: 'attacker@victoriabutchery.co.ke', password: 'WrongPassword1' });
      expect(attempt.status).toBe(401);
      expect(attempt.headers['cache-control']).toBe('no-store');
    }

    const blocked = await request(app)
      .post('/api/auth/login')
      .send({ email: 'attacker@victoriabutchery.co.ke', password: 'WrongPassword1' });
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('TOO_MANY_ATTEMPTS');

    const defaultHash = await hashPassword('Victoria#2026!');
    const opsToken = signAuthToken({
      sub: 'usr-ops',
      email: 'samuel@victoriabutchery.co.ke',
      name: 'Samuel Kiprop',
      role: Role.OPS,
      branchId: 'br-nakuru-hq',
    });
    mockFindUnique.mockResolvedValueOnce({
      id: 'usr-ops',
      passwordHash: defaultHash,
      role: Role.OPS,
      active: true,
    });
    const reuseRes = await request(app)
      .patch('/api/auth/password')
      .set('Authorization', `Bearer ${opsToken}`)
      .send({ currentPassword: 'Victoria#2026!', newPassword: 'Victoria#2026!' });
    expect(reuseRes.status).toBe(400);
    expect(reuseRes.body.error.code).toBe('WEAK_OR_REUSED_PASSWORD');
  });
});

