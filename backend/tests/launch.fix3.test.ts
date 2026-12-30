import { DocumentStatus, LpoWorkflowStatus, Role } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { getAccountCashSummary } from '../src/lib/cashAccounts.js';
import { parseNairobiDateBoundary } from '../src/lib/domainRules.js';
import { LPO_ACTIVE_CASH_COMMITTED_STATUSES } from '../src/lib/purchasingWorkflow.js';
import { notifyStoreIfLowStock } from '../src/lib/stockDistributionWorkflow.js';

describe('Launch Fix 3 — Cash Commitment, Nairobi Boundaries & Low Stock Re-Alert', () => {
  it('keeps GOODS_RECEIVED unpaid LPOs inside committedPendingKes until paid', async () => {
    expect(LPO_ACTIVE_CASH_COMMITTED_STATUSES).toContain(LpoWorkflowStatus.GOODS_RECEIVED);

    const mockDb = {
      cashAccount: {
        findMany: vi.fn(async () => [
          { id: 'acc-1', code: 'KCB-MAIN', name: 'KCB Main', accountType: 'BANK', balanceKes: 500000 },
        ]),
      },
      purchaseOrder: {
        findMany: vi.fn(async () => [
          {
            id: 'po-1',
            totalKes: 200000,
            workflowStatus: LpoWorkflowStatus.GOODS_RECEIVED,
            docStatus: DocumentStatus.COMPLETED,
          },
        ]),
      },
      supplierInvoice: {
        findMany: vi.fn(async () => [{ poId: 'po-1', amountKes: 50000 }]),
      },
    };

    const summary = await getAccountCashSummary(mockDb as never);
    expect(summary.totalCashKes).toBe(500000);
    expect(summary.committedPendingKes).toBe(150000);
    expect(summary.availableForLpoKes).toBe(350000);
  });

  it('parses YYYY-MM-DD and full ISO strings in Africa/Nairobi without Invalid Date', () => {
    const start = parseNairobiDateBoundary('2026-12-30', 'start');
    const end = parseNairobiDateBoundary('2026-12-30', 'end');
    const noonIso = parseNairobiDateBoundary('2026-12-30T10:00:00.000Z', 'noon');

    expect(start.toISOString()).toBe('2026-12-29T21:00:00.000Z');
    expect(end.toISOString()).toBe('2026-12-30T20:59:59.999Z');
    expect(Number.isNaN(noonIso.getTime())).toBe(false);
    expect(noonIso.toISOString()).toBe('2026-12-30T10:00:00.000Z');
  });

  it('fires Store low-stock alert on current Nairobi day even if an older unread alert exists from a prior day', async () => {
    const createdNotifs: Array<Record<string, unknown>> = [];
    const yesterdayAlert = {
      id: 'notif-old',
      targetRole: Role.STORE,
      referenceType: 'low_stock',
      referenceId: 'prd-1',
      isRead: false,
      createdAt: new Date(Date.now() - 48 * 3600_000),
    };

    const mockTx = {
      product: {
        findUnique: vi.fn(async () => ({ id: 'prd-1', name: 'Beef Fillet', reorderLevelKg: 50 })),
      },
      stockBatch: {
        findMany: vi.fn(async () => [
          {
            remainingKg: 20,
            reservedKg: 5,
            coldRoom: { branch: { isCentralPlant: true } },
          },
        ]),
      },
      roleNotification: {
        findFirst: vi.fn(async ({ where }: { where: { createdAt?: { gte: Date } } }) => {
          const gte = where?.createdAt?.gte;
          if (gte && yesterdayAlert.createdAt < gte) return null;
          return yesterdayAlert;
        }),
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          createdNotifs.push(data);
          return data;
        }),
      },
    };

    const sent = await notifyStoreIfLowStock(mockTx as never, 'prd-1');
    expect(sent).toBe(true);
    expect(createdNotifs).toHaveLength(1);
    expect(String(createdNotifs[0].title)).toContain('Low Stock Alert');
  });
});

