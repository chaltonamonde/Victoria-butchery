import {
  Prisma,
  ProductionRequestStatus,
  ProductionReturnReason,
  ReturnInspectionOutcome,
  Role,
  StoreMovementType,
} from '@prisma/client';
import { AppError } from '../middleware/errorHandler.js';
import { getNairobiDateKey } from './financialPeriods.js';
import { createRoleNotification } from './notifications.js';

export const PRODUCTION_REQUEST_TRANSITIONS: Record<
  ProductionRequestStatus,
  ProductionRequestStatus[]
> = {
  [ProductionRequestStatus.DRAFT]: [ProductionRequestStatus.PENDING_STORE_REVIEW],
  [ProductionRequestStatus.PENDING_STORE_REVIEW]: [
    ProductionRequestStatus.APPROVED,
    ProductionRequestStatus.PARTIALLY_FULFILLED,
    ProductionRequestStatus.SENT_BACK_TO_PRODUCTION,
    ProductionRequestStatus.REJECTED,
  ],
  [ProductionRequestStatus.SENT_BACK_TO_PRODUCTION]: [
    ProductionRequestStatus.PENDING_STORE_REVIEW,
  ],
  [ProductionRequestStatus.APPROVED]: [
    ProductionRequestStatus.PARTIALLY_FULFILLED,
    ProductionRequestStatus.FULFILLED,
  ],
  [ProductionRequestStatus.PARTIALLY_FULFILLED]: [
    ProductionRequestStatus.PARTIALLY_FULFILLED,
    ProductionRequestStatus.FULFILLED,
  ],
  [ProductionRequestStatus.FULFILLED]: [],
  [ProductionRequestStatus.REJECTED]: [],
};

export const PRODUCTION_RETURN_REASON_LABELS: Record<ProductionReturnReason, string> = {
  EXCESS_UNUSED: 'Unused / Excess Meat',
  FINISHED_GOODS: 'Packed Finished Cuts',
  DAMAGED: 'Damaged Meat',
  SPOILED: 'Spoiled / Unusable Meat',
};

export const RETURN_INSPECTION_LABELS: Record<ReturnInspectionOutcome, string> = {
  RESTOCK_USABLE: 'Usable — Added Back to Store Stock',
  WRITE_OFF_LOSS: 'Unusable — Recorded as Loss / Write-Off',
  PARTIAL_SPLIT: 'Part Usable (Restocked) & Part Loss (Written Off)',
};

export const MOVEMENT_TYPE_PLAIN_LABELS: Record<StoreMovementType, string> = {
  SUPPLIER_TO_STORE: 'Supplier Delivery to Store',
  STORE_TO_PRODUCTION: 'Store Dispatch to Production',
  STORE_TO_BUTCHERY: 'Store Dispatch to Butchery',
  STORE_TO_ORDER: 'Store Dispatch to Customer Order',
  PRODUCTION_TO_STORE: 'Production Return to Store',
  PRODUCTION_TO_BUTCHERY: 'Production Dispatch to Butchery',
  PRODUCTION_TO_ORDER: 'Production Dispatch to Order',
};

export function assertProductionRequestTransition(
  current: ProductionRequestStatus,
  next: ProductionRequestStatus,
  requestCode: string
): void {
  const allowed = PRODUCTION_REQUEST_TRANSITIONS[current] ?? [];
  if (!allowed.includes(next)) {
    throw new AppError(
      409,
      'INVALID_PRODUCTION_REQUEST_STATUS',
      `No skipping steps: Request ${requestCode} is currently ${current.replace(/_/g, ' ').toLowerCase()} and cannot move directly to ${next.replace(/_/g, ' ').toLowerCase()}.`
    );
  }
}

export function assertNotSelfReceipt(
  createdById: string,
  actorId: string,
  movementCode: string
): void {
  if (createdById === actorId) {
    throw new AppError(
      403,
      'SELF_RECEIPT_FORBIDDEN',
      `You sent ${movementCode} yourself. A different person at the receiving side must confirm receipt.`
    );
  }
}

/**
 * Returns true when a ColdRoom serves as an active Store / Central Storage room
 * (either flagged explicitly as isStoreHub — e.g. single Gilgil Main Cold Room — or on a central plant branch).
 */
export function isStoreColdRoom(
  coldRoom?: {
    isStoreHub?: boolean | null;
    branch?: { isCentralPlant?: boolean | null } | null;
  } | null
): boolean {
  if (!coldRoom) return true;
  if (coldRoom.isStoreHub) return true;
  if (coldRoom.branch && coldRoom.branch.isCentralPlant === false) return false;
  return true;
}

/**
 * Verifies a StockBatch physically belongs to Store (locationStage === 'STORE')
 * and sits in an authorized Store cold room (Store Hub or Central Plant).
 */
export function assertDispatchableStoreBatch(batch: {
  batchCode: string;
  locationStage: string;
  coldRoom?: {
    name: string;
    isStoreHub?: boolean | null;
    branch?: { isCentralPlant: boolean; name: string } | null;
  } | null;
}): void {
  if (batch.locationStage !== 'STORE') {
    throw new AppError(
      409,
      'BATCH_NOT_IN_STORE',
      `Batch ${batch.batchCode} is currently in ${batch.locationStage}, not in Store cold rooms. Only Store stock can be dispatched from Store.`
    );
  }
  if (!isStoreColdRoom(batch.coldRoom)) {
    throw new AppError(
      409,
      'BATCH_IN_RETAIL_OUTLET',
      `Batch ${batch.batchCode} is at ${batch.coldRoom?.name ?? 'Retail'} (${batch.coldRoom?.branch?.name ?? 'Branch'}), not in the main Store cold room.`
    );
  }
}

/**
 * OPT-2: After any Store outbound dispatch, checks total remaining free Store kg for that product.
 * If below reorderLevelKg, triggers a low-stock notification bell alert to Store (deduplicated per day).
 */
export async function notifyStoreIfLowStock(
  tx: Prisma.TransactionClient,
  productId: string
): Promise<boolean> {
  if (
    typeof tx.product?.findUnique !== 'function' ||
    typeof tx.stockBatch?.findMany !== 'function'
  ) {
    return false;
  }
  const product = await tx.product.findUnique({ where: { id: productId } });
  if (!product) return false;
  const reorderKg = Number(product.reorderLevelKg ?? 0);
  if (reorderKg <= 0) return false;

  const storeBatches = await tx.stockBatch.findMany({
    where: { productId, locationStage: 'STORE', remainingKg: { gt: 0 } },
    select: {
      remainingKg: true,
      reservedKg: true,
      coldRoom: { select: { isStoreHub: true, branch: { select: { isCentralPlant: true } } } },
    },
  });
  const freeStoreKg = storeBatches.reduce((sum, b) => {
    if (!isStoreColdRoom((b as { coldRoom?: { isStoreHub?: boolean | null; branch?: { isCentralPlant?: boolean | null } | null } | null }).coldRoom)) {
      return sum;
    }
    return sum + Math.max(0, Number(b.remainingKg) - Number(b.reservedKg));
  }, 0);
  if (freeStoreKg >= reorderKg) return false;

  // Deduplicate within the current Nairobi day (shared role notifications do not flip RoleNotification.isRead)
  const dayStart = new Date(`${getNairobiDateKey()}T00:00:00.000+03:00`);
  if (typeof tx.roleNotification?.findFirst === 'function') {
    const existingToday = await tx.roleNotification.findFirst({
      where: {
        targetRole: Role.STORE,
        referenceType: 'low_stock',
        referenceId: product.id,
        createdAt: { gte: dayStart },
      },
      orderBy: { createdAt: 'desc' },
    });
    if (existingToday) return true;
  }

  await createRoleNotification(tx, {
    targetRole: Role.STORE,
    title: `Low Stock Alert: ${product.name}`,
    message: `${product.name} in Store is down to ${freeStoreKg.toFixed(1)} kg (reorder level: ${reorderKg.toFixed(1)} kg). Tap to ask Procurement to buy stock.`,
    module: 'stock',
    referenceType: 'low_stock',
    referenceId: product.id,
  });
  return true;
}

