import { DocumentStatus, LpoWorkflowStatus, PurchaseOrderStatus } from '@prisma/client';
import type { Prisma } from '@prisma/client';
import { LPO_ACTIVE_CASH_COMMITTED_STATUSES } from './purchasingWorkflow.js';

export interface AccountCashSummary {
  hasCashAccountsConfigured: boolean;
  hasLpoBudgetAccount: boolean;
  lpoBudgetAccountId: string | null;
  lpoBudgetBalanceKes: number;
  accounts: Array<{
    id: string;
    code: string;
    name: string;
    accountType: string;
    balanceKes: number;
  }>;
  totalCashKes: number;
  committedPendingKes: number;
  availableForLpoKes: number;
}

export interface LpoFundsCheckResult {
  hasCashAccountsConfigured: boolean;
  hasLpoBudgetAccount: boolean;
  lpoBudgetAccountId: string | null;
  lpoBudgetBalanceKes: number;
  totalCashKes: number;
  committedOtherPosKes: number;
  availableForThisLpoKes: number;
  lpoTotalKes: number;
  shortfallKes: number;
  sufficient: boolean;
}

type DbLike = Pick<Prisma.TransactionClient, 'cashAccount' | 'purchaseOrder' | 'supplierInvoice'>;

export async function getAccountCashSummary(
  db: DbLike,
  options?: { excludePoId?: string }
): Promise<AccountCashSummary> {
  if (typeof db.cashAccount?.findMany !== 'function') {
    return {
      hasCashAccountsConfigured: false,
      hasLpoBudgetAccount: false,
      lpoBudgetAccountId: null,
      lpoBudgetBalanceKes: 0,
      accounts: [],
      totalCashKes: 0,
      committedPendingKes: 0,
      availableForLpoKes: 0,
    };
  }

  const rawAccounts = await db.cashAccount.findMany({
    where: { active: true },
    orderBy: { code: 'asc' },
  });

  if (rawAccounts.length === 0) {
    // Fail CLOSED: never silently bypass funds check when cash accounts are missing
    return {
      hasCashAccountsConfigured: false,
      hasLpoBudgetAccount: false,
      lpoBudgetAccountId: null,
      lpoBudgetBalanceKes: 0,
      accounts: [],
      totalCashKes: 0,
      committedPendingKes: 0,
      availableForLpoKes: 0,
    };
  }

  const accounts = rawAccounts.map((a) => ({
    id: a.id,
    code: a.code,
    name: a.name,
    accountType: a.accountType,
    balanceKes: Number(a.balanceKes),
  }));

  const totalCashKes = Number(
    accounts.reduce((s, a) => s + a.balanceKes, 0).toFixed(2)
  );
  const lpoBudgetAccount =
    accounts.find((a) => a.accountType === 'LPO_BUDGET' || a.code === 'LPO-BUDGET') ?? null;
  const lpoPoolKes = lpoBudgetAccount ? lpoBudgetAccount.balanceKes : totalCashKes;

  // Sum unpaid financial obligations across open LPOs (Pending Finance -> Partially Received)
  const openPos =
    typeof db.purchaseOrder?.findMany === 'function'
      ? await db.purchaseOrder.findMany({
          where: {
            ...(options?.excludePoId ? { id: { not: options.excludePoId } } : {}),
            OR: [
              { workflowStatus: { in: LPO_ACTIVE_CASH_COMMITTED_STATUSES } },
              {
                status: {
                  in: [
                    PurchaseOrderStatus.PENDING_FINANCE_APPROVAL,
                    PurchaseOrderStatus.APPROVED,
                    PurchaseOrderStatus.PARTIALLY_RECEIVED,
                  ],
                },
                docStatus: { notIn: [DocumentStatus.DRAFT, DocumentStatus.REJECTED] },
              },
            ],
          },
          select: { id: true, totalKes: true, workflowStatus: true, docStatus: true },
        })
      : [];

  // Filter strictly in JS too so test mocks without full Prisma `where` parsing stay exact
  const activeOpenPos = openPos.filter((po) => {
    if (options?.excludePoId && po.id === options.excludePoId) return false;
    if (po.workflowStatus) {
      return LPO_ACTIVE_CASH_COMMITTED_STATUSES.includes(po.workflowStatus);
    }
    return po.docStatus !== DocumentStatus.DRAFT && po.docStatus !== DocumentStatus.REJECTED;
  });

  const paidInvoices =
    typeof db.supplierInvoice?.findMany === 'function' && activeOpenPos.length > 0
      ? await db.supplierInvoice.findMany({
          where: {
            poId: { in: activeOpenPos.map((p) => p.id) },
            status: DocumentStatus.COMPLETED,
          },
          select: { poId: true, amountKes: true },
        })
      : [];

  const paidByPo = new Map<string, number>();
  for (const inv of paidInvoices) {
    paidByPo.set(inv.poId, (paidByPo.get(inv.poId) ?? 0) + Number(inv.amountKes));
  }

  const committedPendingKes = Number(
    activeOpenPos
      .reduce((sum, po) => {
        const paid = paidByPo.get(po.id) ?? 0;
        return sum + Math.max(0, Number(po.totalKes) - paid);
      }, 0)
      .toFixed(2)
  );

  const availableForLpoKes = Math.max(
    0,
    Number((lpoPoolKes - committedPendingKes).toFixed(2))
  );

  return {
    hasCashAccountsConfigured: true,
    hasLpoBudgetAccount: Boolean(lpoBudgetAccount),
    lpoBudgetAccountId: lpoBudgetAccount?.id ?? null,
    lpoBudgetBalanceKes: lpoBudgetAccount ? lpoBudgetAccount.balanceKes : 0,
    accounts,
    totalCashKes,
    committedPendingKes,
    availableForLpoKes,
  };
}

/**
 * Evaluates live Ksh cash availability for a specific LPO at Finance Approval (Step 4),
 * using the dedicated LPO Budget account when present and excluding the LPO itself.
 */
export async function checkLpoFundsAvailability(
  db: DbLike,
  poId: string,
  lpoTotalKes: number
): Promise<LpoFundsCheckResult> {
  const summary = await getAccountCashSummary(db, { excludePoId: poId });
  const cleanLpoTotal = Number(lpoTotalKes.toFixed(2));

  if (!summary.hasCashAccountsConfigured) {
    return {
      hasCashAccountsConfigured: false,
      hasLpoBudgetAccount: false,
      lpoBudgetAccountId: null,
      lpoBudgetBalanceKes: 0,
      totalCashKes: 0,
      committedOtherPosKes: 0,
      availableForThisLpoKes: 0,
      lpoTotalKes: cleanLpoTotal,
      shortfallKes: cleanLpoTotal,
      sufficient: false,
    };
  }

  const shortfallKes = Math.max(
    0,
    Number((cleanLpoTotal - summary.availableForLpoKes).toFixed(2))
  );

  return {
    hasCashAccountsConfigured: true,
    hasLpoBudgetAccount: summary.hasLpoBudgetAccount,
    lpoBudgetAccountId: summary.lpoBudgetAccountId,
    lpoBudgetBalanceKes: summary.lpoBudgetBalanceKes,
    totalCashKes: summary.totalCashKes,
    committedOtherPosKes: summary.committedPendingKes,
    availableForThisLpoKes: summary.availableForLpoKes,
    lpoTotalKes: cleanLpoTotal,
    shortfallKes,
    sufficient: cleanLpoTotal <= summary.availableForLpoKes + 0.01,
  };
}
