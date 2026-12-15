import type {
  ButcheryCreditCustomer,
  ButcheryOverviewResponse,
  ButcheryPosStateResponse,
  CreateButcherySaleInput,
} from '../api/victoriaApi';

const DB_NAME = 'victoria_butchery_offline_v1';
const DB_VERSION = 1;
const STORE_OUTBOX = 'outbox';
const STORE_SNAPSHOTS = 'snapshots';
const FALLBACK_OUTBOX_KEY = 'vb_butchery_outbox_fallback_v1';
const FALLBACK_SNAP_KEY = 'vb_butchery_snapshot_fallback_v1';

export interface OfflineQueuedSale {
  clientReceiptId: string;
  branchId: string;
  branchName: string;
  payload: CreateButcherySaleInput;
  totalKes: number;
  totalWeightKg: number;
  customerName: string | null;
  itemsSummary: string;
  queuedAt: string;
  status: 'PENDING' | 'SYNCING' | 'FAILED';
  attempts: number;
  lastError: string | null;
}

export interface OfflineBranchSnapshot {
  branchId: string;
  overview: ButcheryOverviewResponse;
  posState: ButcheryPosStateResponse;
  savedAt: string;
}

function hasIndexedDb(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
}

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_OUTBOX)) {
        db.createObjectStore(STORE_OUTBOX, { keyPath: 'clientReceiptId' });
      }
      if (!db.objectStoreNames.contains(STORE_SNAPSHOTS)) {
        db.createObjectStore(STORE_SNAPSHOTS, { keyPath: 'branchId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Unable to open IndexedDB.'));
  });
}

function readFallbackList(): OfflineQueuedSale[] {
  try {
    const raw = window.localStorage.getItem(FALLBACK_OUTBOX_KEY);
    return raw ? (JSON.parse(raw) as OfflineQueuedSale[]) : [];
  } catch {
    return [];
  }
}

function writeFallbackList(items: OfflineQueuedSale[]): void {
  try {
    window.localStorage.setItem(FALLBACK_OUTBOX_KEY, JSON.stringify(items));
  } catch {
    // ignore storage quota errors
  }
}

export async function saveBranchOfflineSnapshot(
  branchId: string,
  overview: ButcheryOverviewResponse,
  posState: ButcheryPosStateResponse
): Promise<void> {
  const record: OfflineBranchSnapshot = {
    branchId,
    overview,
    posState,
    savedAt: new Date().toISOString(),
  };

  if (!hasIndexedDb()) {
    try {
      window.localStorage.setItem(`${FALLBACK_SNAP_KEY}:${branchId}`, JSON.stringify(record));
    } catch {
      // ignore
    }
    return;
  }

  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_SNAPSHOTS, 'readwrite');
      tx.objectStore(STORE_SNAPSHOTS).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to cache offline snapshot.'));
    });
    db.close();
  } catch {
    try {
      window.localStorage.setItem(`${FALLBACK_SNAP_KEY}:${branchId}`, JSON.stringify(record));
    } catch {
      // ignore
    }
  }
}

function readFallbackSnapshot(branchId?: string): OfflineBranchSnapshot | null {
  try {
    if (branchId) {
      const raw = window.localStorage.getItem(`${FALLBACK_SNAP_KEY}:${branchId}`);
      return raw ? (JSON.parse(raw) as OfflineBranchSnapshot) : null;
    }
    const prefix = `${FALLBACK_SNAP_KEY}:`;
    const rows: OfflineBranchSnapshot[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(prefix)) {
        const raw = window.localStorage.getItem(k);
        if (raw) rows.push(JSON.parse(raw) as OfflineBranchSnapshot);
      }
    }
    rows.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
    return rows[0] ?? null;
  } catch {
    return null;
  }
}

export async function loadLatestOfflineSnapshot(
  branchId?: string
): Promise<OfflineBranchSnapshot | null> {
  if (!hasIndexedDb()) {
    return readFallbackSnapshot(branchId);
  }

  try {
    const db = await openOfflineDb();
    const result = await new Promise<OfflineBranchSnapshot | null>((resolve, reject) => {
      const tx = db.transaction(STORE_SNAPSHOTS, 'readonly');
      const store = tx.objectStore(STORE_SNAPSHOTS);
      if (branchId) {
        const req = store.get(branchId);
        req.onsuccess = () => resolve((req.result as OfflineBranchSnapshot | undefined) ?? null);
        req.onerror = () => reject(req.error);
      } else {
        const req = store.getAll();
        req.onsuccess = () => {
          const rows = (req.result as OfflineBranchSnapshot[]) ?? [];
          rows.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
          resolve(rows[0] ?? null);
        };
        req.onerror = () => reject(req.error);
      }
    });
    db.close();
    return result ?? readFallbackSnapshot(branchId);
  } catch {
    return readFallbackSnapshot(branchId);
  }
}

export async function enqueueOfflineSale(entry: OfflineQueuedSale): Promise<void> {
  if (!hasIndexedDb()) {
    const list = readFallbackList().filter((x) => x.clientReceiptId !== entry.clientReceiptId);
    list.push(entry);
    writeFallbackList(list);
    return;
  }

  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_OUTBOX, 'readwrite');
      tx.objectStore(STORE_OUTBOX).put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to queue offline sale.'));
    });
    db.close();
  } catch {
    const list = readFallbackList().filter((x) => x.clientReceiptId !== entry.clientReceiptId);
    list.push(entry);
    writeFallbackList(list);
  }
}

export async function listOfflineSales(branchId?: string): Promise<OfflineQueuedSale[]> {
  let rows: OfflineQueuedSale[] = [];

  if (!hasIndexedDb()) {
    rows = readFallbackList();
  } else {
    try {
      const db = await openOfflineDb();
      rows = await new Promise<OfflineQueuedSale[]>((resolve, reject) => {
        const tx = db.transaction(STORE_OUTBOX, 'readonly');
        const req = tx.objectStore(STORE_OUTBOX).getAll();
        req.onsuccess = () => resolve((req.result as OfflineQueuedSale[]) ?? []);
        req.onerror = () => reject(req.error);
      });
      db.close();
    } catch {
      rows = readFallbackList();
    }
  }

  return rows
    .filter((r) => (!branchId ? true : r.branchId === branchId))
    .sort((a, b) => a.queuedAt.localeCompare(b.queuedAt));
}

export async function removeOfflineSale(clientReceiptId: string): Promise<void> {
  if (!hasIndexedDb()) {
    writeFallbackList(readFallbackList().filter((x) => x.clientReceiptId !== clientReceiptId));
    return;
  }

  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_OUTBOX, 'readwrite');
      tx.objectStore(STORE_OUTBOX).delete(clientReceiptId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    writeFallbackList(readFallbackList().filter((x) => x.clientReceiptId !== clientReceiptId));
  }
}

export async function updateOfflineSaleStatus(
  clientReceiptId: string,
  patch: Partial<Pick<OfflineQueuedSale, 'status' | 'attempts' | 'lastError'>>
): Promise<void> {
  const all = await listOfflineSales();
  const target = all.find((x) => x.clientReceiptId === clientReceiptId);
  if (!target) return;
  await enqueueOfflineSale({ ...target, ...patch });
}

/**
 * Pure offline credit guard: checks cached customer limit minus any already-queued offline
 * credit receipts for the same customer so offline sales cannot exceed approved credit limits.
 */
export function evaluateOfflineCreditGuard(params: {
  customer: ButcheryCreditCustomer;
  queuedSales: OfflineQueuedSale[];
  requestedCreditKes: number;
}): { allowed: boolean; remainingAfterQueuedKes: number; reason: string | null } {
  const { customer, queuedSales, requestedCreditKes } = params;
  if (customer.overdueDays > 30) {
    return {
      allowed: false,
      remainingAfterQueuedKes: 0,
      reason: `${customer.name} is ${customer.overdueDays} days overdue (>30d) — Finance hold.`,
    };
  }

  const alreadyQueuedCredit = queuedSales
    .filter((q) => q.payload.customerId === customer.id)
    .reduce((sum, q) => {
      if (q.payload.paymentMethod === 'CREDIT') return sum + q.totalKes;
      if (q.payload.paymentMethod === 'SPLIT') return sum + (q.payload.creditKes ?? 0);
      return sum;
    }, 0);

  const remainingAfterQueuedKes = Math.max(
    0,
    Math.round((customer.availableCreditKes - alreadyQueuedCredit) * 100) / 100
  );

  if (requestedCreditKes > remainingAfterQueuedKes + 0.01) {
    return {
      allowed: false,
      remainingAfterQueuedKes,
      reason: `${customer.name} has KES ${remainingAfterQueuedKes.toLocaleString()} cached credit remaining (after queued offline receipts), below KES ${requestedCreditKes.toLocaleString()}.`,
    };
  }

  return { allowed: true, remainingAfterQueuedKes, reason: null };
}

export function isLikelyNetworkDisconnectError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  if (!(err instanceof Error)) return false;
  const msg = err.message.toLowerCase();
  return (
    err.name === 'TypeError' ||
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('load failed')
  );
}

