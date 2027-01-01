import {
  Role,
  SupplyGrnStatus,
  SupplyLpoStatus,
  SupplyRecordType,
  SupplyReqStatus,
  SupplyVoucherStatus,
} from '@prisma/client';
import { AppError } from '../middleware/errorHandler.js';

export const SUPPLIES_VIEW_ROLES: readonly Role[] = [
  Role.STORE,
  Role.PROCUREMENT,
  Role.FINANCE,
  Role.OPS,
  Role.ADMIN,
];

export const SUPPLIES_ITEM_MANAGER_ROLES: readonly Role[] = [
  Role.STORE,
  Role.PROCUREMENT,
];

export const SUPPLIES_VENDOR_MANAGER_ROLES: readonly Role[] = [
  Role.STORE,
  Role.PROCUREMENT,
  Role.OPS,
  Role.ADMIN,
];

export const SUPPLY_REQ_STATUS_LABELS: Record<SupplyReqStatus, string> = {
  DRAFT: 'Draft (Store)',
  PENDING_PROCUREMENT: 'Waiting Procurement Review',
  SENT_BACK_TO_STORE: 'Sent Back to Store — Fix & Resend',
  APPROVED_FOR_LPO: 'Approved by Procurement — Ready for LPO',
  LPO_CREATED: 'LPO Created',
  FULFILLED: 'Fulfilled & Received',
  REJECTED: 'Rejected',
};

export const SUPPLY_LPO_STATUS_LABELS: Record<SupplyLpoStatus, string> = {
  DRAFT: 'Draft (Procurement)',
  PENDING_FINANCE_APPROVAL: 'Waiting Finance Funds Check',
  PENDING_MANAGER_APPROVAL: 'Finance Approved — Waiting Manager',
  PENDING_DIRECTOR_APPROVAL: 'Manager Approved — Waiting Director',
  PENDING_FINANCE_RELEASE: 'Director Approved — Waiting Finance Release',
  READY_TO_SEND_SUPPLIER: 'Released by Finance — Send to Supplier',
  SENT_TO_SUPPLIER: 'Awaiting Delivery / Service (Sent to Supplier)',
  PARTIALLY_RECEIVED: 'Partially Received at Store',
  GOODS_RECEIVED: 'Goods Received at Store',
  SERVICE_CONFIRMED: 'Service / Fuel Confirmed Done — Ready for Procurement Review',
  CLOSED_PAID: 'Paid & Closed in Full',
  SENT_BACK_TO_PROCUREMENT: 'Sent Back to Procurement — Fix & Resend',
  REJECTED: 'Rejected & Closed',
};

export const SUPPLY_GRN_STATUS_LABELS: Record<SupplyGrnStatus, string> = {
  RECORDED: 'Recorded at Store (Stock Added) — Print & Send GRN to Procurement',
  SENT_TO_PROCUREMENT: 'Sent to Procurement — Waiting Review',
  RETURNED_TO_STORE: 'Returned by Procurement — Fix Details & Resend',
  PROCUREMENT_APPROVED: 'Approved by Procurement — Ready for Finance Payment Voucher',
};

export const SUPPLY_VOUCHER_STATUS_LABELS: Record<SupplyVoucherStatus, string> = {
  PENDING_ADMIN_APPROVAL: 'Waiting Admin Approval',
  ADMIN_APPROVED: 'Approved by Admin (Locked) — Print & Pay',
  REJECTED: 'Rejected by Admin — Prepare Corrected Voucher',
  PAID: 'Paid & Posted to Accounts',
};

export function normalizeSupplyToken(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function findSimilarSupplyItems<
  T extends { id: string; code: string; name: string; active: boolean; currentQty: unknown; unit: string },
>(candidateName: string, items: T[], excludeId?: string) {
  const norm = normalizeSupplyToken(candidateName);
  if (!norm) return [];
  const candidateTokens = new Set(norm.split(' ').filter((w) => w.length >= 2));

  return items.filter((item) => {
    if (excludeId && item.id === excludeId) return false;
    const itemNorm = normalizeSupplyToken(item.name);
    if (!itemNorm) return false;
    if (itemNorm === norm) return true;
    if (itemNorm.includes(norm) || norm.includes(itemNorm)) return true;

    const itemTokens = itemNorm.split(' ').filter((w) => w.length >= 2);
    if (candidateTokens.size === 0 || itemTokens.length === 0) return false;
    let shared = 0;
    for (const tok of itemTokens) {
      if (candidateTokens.has(tok)) shared += 1;
    }
    const minLen = Math.min(candidateTokens.size, itemTokens.length);
    return shared > 0 && shared >= Math.max(1, minLen - (minLen > 1 ? 1 : 0)) && shared / Math.max(candidateTokens.size, itemTokens.length) >= 0.5;
  });
}

export function buildCategoryPrefixCandidate(name: string, takenPrefixes: Set<string>): string {
  const letters = name.toUpperCase().replace(/[^A-Z]/g, '');
  const base = (letters.slice(0, 3) || 'SUP').padEnd(3, 'X');
  if (!takenPrefixes.has(base)) return base;
  for (let i = 2; i <= 99; i++) {
    const candidate = `${base.slice(0, 2)}${i}`;
    if (!takenPrefixes.has(candidate)) return candidate;
  }
  return `S${Date.now().toString().slice(-3)}`;
}

export function getSupplyLpoStageRequirement(status: SupplyLpoStatus) {
  switch (status) {
    case SupplyLpoStatus.PENDING_FINANCE_APPROVAL:
      return {
        stageName: 'Finance Funds Check & Approval',
        requiredRole: Role.FINANCE,
        nextStatus: SupplyLpoStatus.PENDING_MANAGER_APPROVAL,
      };
    case SupplyLpoStatus.PENDING_MANAGER_APPROVAL:
      return {
        stageName: 'Manager Approval',
        requiredRole: Role.OPS,
        nextStatus: SupplyLpoStatus.PENDING_DIRECTOR_APPROVAL,
      };
    case SupplyLpoStatus.PENDING_DIRECTOR_APPROVAL:
      return {
        stageName: 'Director Approval',
        requiredRole: Role.ADMIN,
        nextStatus: SupplyLpoStatus.PENDING_FINANCE_RELEASE,
      };
    default:
      return null;
  }
}

export function assertCanDecideSupplyLpo(
  lpo: { poNumber: string; workflowStatus: SupplyLpoStatus },
  actorRole: Role
) {
  const req = getSupplyLpoStageRequirement(lpo.workflowStatus);
  if (!req) {
    throw new AppError(
      409,
      'SUPPLY_LPO_NOT_AWAITING_APPROVAL',
      `Supply LPO ${lpo.poNumber} is currently "${SUPPLY_LPO_STATUS_LABELS[lpo.workflowStatus]}" and cannot take an approval decision.`
    );
  }
  if (actorRole !== req.requiredRole) {
    throw new AppError(
      403,
      'SUPPLY_LPO_WRONG_APPROVER',
      `No skipping steps: Supply LPO ${lpo.poNumber} requires ${req.stageName} first.`
    );
  }
  return req;
}

export function assertCanConfirmSupplyService(
  lpo: { poNumber: string; requestType: SupplyRecordType; workflowStatus: SupplyLpoStatus },
  actorId: string,
  actorRole: Role,
  requesterId?: string | null
) {
  if (lpo.requestType === SupplyRecordType.ITEM_PURCHASE) {
    throw new AppError(
      409,
      'ITEM_PURCHASE_REQUIRES_GRN',
      `Physical item order ${lpo.poNumber} requires Store GRN receipt instead of service confirmation.`
    );
  }
  if (lpo.workflowStatus !== SupplyLpoStatus.SENT_TO_SUPPLIER) {
    throw new AppError(
      409,
      'SUPPLY_LPO_NOT_SENT',
      `No skipping steps: Send LPO ${lpo.poNumber} to the vendor before confirming completion.`
    );
  }
  if (requesterId && requesterId !== actorId && actorRole !== Role.STORE && actorRole !== Role.ADMIN) {
    throw new AppError(
      403,
      'REQUESTER_CONFIRMATION_REQUIRED',
      `Only the original requester (or Store/Admin backup) can confirm ${lpo.poNumber} service/fuel completion.`
    );
  }
}

