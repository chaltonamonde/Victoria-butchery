import { DocumentStatus, LpoWorkflowStatus, PurchaseOrderStatus } from '@prisma/client';
import type { Prisma } from '@prisma/client';
import { LPO_ACTIVE_CASH_COMMITTED_STATUSES } from './purchasingWorkflow.js';

export interface AccountCashSummary {
  hasCashAccountsConfigured: boolean;
  hasLpoBudgetAccount: boolean;
  lpoBudgetAccountId: string | null;
  lpoBudgetBalanceKes: number;
  lpoBudgetCreatedAt?: string | null;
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
  netHeadroomKes?: number;
}

export interface LpoFundsCheckResult {
  hasCashAccountsConfigured: boolean;
  hasLpoBudgetAccount: boolean;
  lpoBudgetAccountId: string | null;
  lpoBudgetBalanceKes: number;
  lpoBudgetCreatedAt?: string | null;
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
  const lpoBudgetRaw =
    rawAccounts.find((a) => a.accountType === 'LPO_BUDGET' || a.code === 'LPO-BUDGET') ?? null;
  const lpoBudgetAccount = lpoBudgetRaw
    ? accounts.find((a) => a.id === lpoBudgetRaw.id) ?? null
    : null;
  const lpoBudgetCreatedAtDate =
    lpoBudgetRaw && 'createdAt' in lpoBudgetRaw && lpoBudgetRaw.createdAt
      ? new Date(lpoBudgetRaw.createdAt as Date | string)
      : null;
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
        select: {
          id: true,
          totalKes: true,
          workflowStatus: true,
          docStatus: true,
          createdAt: true,
          financeApprovedAt: true,
        },
      })
      : [];

  // Filter strictly in JS too so test mocks without full Prisma `where` parsing stay exact.
  // When dedicated LPO-BUDGET exists, historical LPOs created/approved BEFORE LPO-BUDGET was
  // introduced do not retroactively drain the new 0-initialized LPO-BUDGET pool.
  const activeOpenPos = openPos.filter((po) => {
    if (options?.excludePoId && po.id === options.excludePoId) return false;
    const isCommittedStatus = po.workflowStatus
      ? LPO_ACTIVE_CASH_COMMITTED_STATUSES.includes(po.workflowStatus)
      : po.docStatus !== DocumentStatus.DRAFT && po.docStatus !== DocumentStatus.REJECTED;
    if (!isCommittedStatus) return false;
    if (lpoBudgetAccount && lpoBudgetCreatedAtDate) {
      const poRaw = po as { createdAt?: Date | string; financeApprovedAt?: Date | string | null };
      const commitDate = poRaw.financeApprovedAt ?? poRaw.createdAt;
      if (commitDate && new Date(commitDate) < lpoBudgetCreatedAtDate) {
        return false;
      }
    }
    return true;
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

  const netHeadroomKes = Number((lpoPoolKes - committedPendingKes).toFixed(2));
  const availableForLpoKes = Math.max(0, netHeadroomKes);

  return {
    hasCashAccountsConfigured: true,
    hasLpoBudgetAccount: Boolean(lpoBudgetAccount),
    lpoBudgetAccountId: lpoBudgetAccount?.id ?? null,
    lpoBudgetBalanceKes: lpoBudgetAccount ? lpoBudgetAccount.balanceKes : 0,
    lpoBudgetCreatedAt: lpoBudgetCreatedAtDate ? lpoBudgetCreatedAtDate.toISOString() : null,
    accounts,
    totalCashKes,
    committedPendingKes,
    availableForLpoKes,
    netHeadroomKes,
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
      lpoBudgetCreatedAt: null,
      totalCashKes: 0,
      committedOtherPosKes: 0,
      availableForThisLpoKes: 0,
      lpoTotalKes: cleanLpoTotal,
      shortfallKes: cleanLpoTotal,
      sufficient: false,
    };
  }

  const netHeadroom = summary.netHeadroomKes ?? summary.availableForLpoKes;
  const shortfallKes = Math.max(
    0,
    Number((cleanLpoTotal - netHeadroom).toFixed(2))
  );

  return {
    hasCashAccountsConfigured: true,
    hasLpoBudgetAccount: summary.hasLpoBudgetAccount,
    lpoBudgetAccountId: summary.lpoBudgetAccountId,
    lpoBudgetBalanceKes: summary.lpoBudgetBalanceKes,
    lpoBudgetCreatedAt: summary.lpoBudgetCreatedAt ?? null,
    totalCashKes: summary.totalCashKes,
    committedOtherPosKes: summary.committedPendingKes,
    availableForThisLpoKes: summary.availableForLpoKes,
    lpoTotalKes: cleanLpoTotal,
    shortfallKes,
    sufficient: cleanLpoTotal <= netHeadroom + 0.01,
  };
}
