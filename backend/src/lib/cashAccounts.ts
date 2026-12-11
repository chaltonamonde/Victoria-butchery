import { DocumentStatus, PurchaseOrderStatus } from '@prisma/client';
import type { Prisma } from '@prisma/client';

export interface AccountCashSummary {
  hasCashAccountsConfigured: boolean;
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

type DbLike = Pick<Prisma.TransactionClient, 'cashAccount' | 'purchaseOrder' | 'supplierInvoice'>;

export async function getAccountCashSummary(db: DbLike): Promise<AccountCashSummary> {
  if (typeof db.cashAccount?.findMany !== 'function') {
    return {
      hasCashAccountsConfigured: false,
      accounts: [],
      totalCashKes: 0,
      committedPendingKes: 0,
      availableForLpoKes: Number.MAX_SAFE_INTEGER,
    };
  }

  const rawAccounts = await db.cashAccount.findMany({
    where: { active: true },
    orderBy: { code: 'asc' },
  });

  if (rawAccounts.length === 0) {
    return {
      hasCashAccountsConfigured: false,
      accounts: [],
      totalCashKes: 0,
      committedPendingKes: 0,
      availableForLpoKes: Number.MAX_SAFE_INTEGER,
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

  // Sum unpaid financial obligations across open LPOs (Pending/Approved/Partially Received)
  const openPos =
    typeof db.purchaseOrder?.findMany === 'function'
      ? await db.purchaseOrder.findMany({
          where: {
            status: {
              in: [
                PurchaseOrderStatus.PENDING_FINANCE_APPROVAL,
                PurchaseOrderStatus.APPROVED,
                PurchaseOrderStatus.PARTIALLY_RECEIVED,
              ],
            },
            docStatus: { notIn: [DocumentStatus.DRAFT, DocumentStatus.REJECTED] },
          },
          select: { id: true, totalKes: true },
        })
      : [];

  const paidInvoices =
    typeof db.supplierInvoice?.findMany === 'function' && openPos.length > 0
      ? await db.supplierInvoice.findMany({
          where: {
            poId: { in: openPos.map((p) => p.id) },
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
    openPos
      .reduce((sum, po) => {
        const paid = paidByPo.get(po.id) ?? 0;
        return sum + Math.max(0, Number(po.totalKes) - paid);
      }, 0)
      .toFixed(2)
  );

  const availableForLpoKes = Math.max(
    0,
    Number((totalCashKes - committedPendingKes).toFixed(2))
  );

  return {
    hasCashAccountsConfigured: true,
    accounts,
    totalCashKes,
    committedPendingKes,
    availableForLpoKes,
  };
}

