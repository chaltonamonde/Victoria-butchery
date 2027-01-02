import type {
  CustomerTier,
  DeliveryStatus,
  DocumentStatus,
  ExpenseCategory,
  OrderStatus,
  ProductCategory,
  PurchaseOrderStatus,
  StoreMovementType,
} from '../types/domain';

export function formatKes(amount: number, decimals = 0): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `KSh ${safe.toLocaleString('en-KE', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function formatKg(weight: number, decimals = 1): string {
  const safe = Number.isFinite(weight) ? weight : 0;
  return `${safe.toLocaleString('en-KE', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })} kg`;
}

const NAIROBI_OFFSET_MS = 3 * 60 * 60 * 1000;

export function getNairobiDateKey(dateInput?: Date | string): string {
  const dt =
    dateInput instanceof Date
      ? dateInput
      : typeof dateInput === 'string' && dateInput
        ? new Date(dateInput)
        : new Date();
  const safeMs = Number.isNaN(dt.getTime()) ? Date.now() : dt.getTime();
  return new Date(safeMs + NAIROBI_OFFSET_MS).toISOString().slice(0, 10);
}

export function getNairobiDateOffsetKey(daysOffset: number): string {
  return getNairobiDateKey(new Date(Date.now() + daysOffset * 86_400_000));
}

export function formatNairobiTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-KE', {
      timeZone: 'Africa/Nairobi',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function daysUntil(dateStr: string): number {
  const target = new Date(`${dateStr}T23:59:59+03:00`).getTime();
  if (Number.isNaN(target)) return 0;
  return Math.ceil((target - Date.now()) / (1000 * 60 * 60 * 24));
}

export const TIER_LABELS: Record<CustomerTier, string> = {
  internal_branch: 'Internal Branch',
  key_supermarket: 'Key Supermarket',
  corporate_hotel: 'Corporate / Hotel',
  small_butchery: 'Small Butchery',
};

export const CUSTOMER_TYPE_OPTIONS = [
  'Hotel',
  'Institution',
  'Supermarket',
  'Butchery',
  'Internal Branch',
  'Other',
] as const;

export function customerTypeToTier(customerType: string): CustomerTier {
  switch (customerType.trim().toLowerCase()) {
    case 'hotel':
    case 'institution':
      return 'corporate_hotel';
    case 'supermarket':
      return 'key_supermarket';
    case 'internal branch':
      return 'internal_branch';
    default:
      return 'small_butchery';
  }
}

export function getCustomerTypeDisplay(c: { customerType?: string; tier: CustomerTier }): string {
  if (c.customerType && c.customerType.trim() && c.customerType !== 'Other') {
    return c.customerType;
  }
  switch (c.tier) {
    case 'corporate_hotel':
      return 'Hotel';
    case 'key_supermarket':
      return 'Supermarket';
    case 'internal_branch':
      return 'Internal Branch';
    default:
      return c.customerType?.trim() || 'Butchery';
  }
}

export const CATEGORY_LABELS: Record<ProductCategory, string> = {
  beef: 'Beef',
  goat: 'Goat',
  lamb: 'Lamb',
  mutton: 'Mutton',
  fish: 'Fish',
  chicken: 'Chicken',
  capon: 'Capon',
  pork: 'Pork',
  goat_lamb: 'Goat & Lamb',
  value_added: 'Value-Added',
  soup: 'Bone Soup',
  other: 'Other',
};

export function isActiveRetailButchery(b: {
  isCentralPlant: boolean;
  retailStatus?: 'ACTIVE' | 'COMING_SOON' | 'PAUSED' | 'PLANT_ONLY';
}): boolean {
  return !b.isCentralPlant && b.retailStatus === 'ACTIVE';
}

export function isOperationalBranch(b: {
  isCentralPlant: boolean;
  retailStatus?: 'ACTIVE' | 'COMING_SOON' | 'PAUSED' | 'PLANT_ONLY';
}): boolean {
  return b.isCentralPlant || !b.retailStatus || b.retailStatus === 'ACTIVE';
}

export const ORDER_STATUS_META: Record<
  OrderStatus,
  { label: string; tone: 'success' | 'warning' | 'danger' | 'info' | 'gold' }
> = {
  pending_credit_override: { label: 'Pending Credit Override', tone: 'warning' },
  approved: { label: 'Approved', tone: 'gold' },
  packing: { label: 'Ready for Dispatch', tone: 'info' },
  dispatched: { label: 'Dispatched', tone: 'info' },
  delivered: { label: 'Delivered', tone: 'success' },
  cancelled: { label: 'Cancelled', tone: 'danger' },
};

export const PO_STATUS_META: Record<
  PurchaseOrderStatus,
  { label: string; tone: 'success' | 'warning' | 'danger' | 'info' | 'gold' }
> = {
  pending_finance_approval: { label: 'Pending Finance Approval', tone: 'warning' },
  approved: { label: 'Approved for Delivery', tone: 'gold' },
  partially_received: { label: 'Partially Received', tone: 'info' },
  received: { label: 'Received (GRN Logged)', tone: 'success' },
  rejected: { label: 'Rejected', tone: 'danger' },
};

export const DELIVERY_STATUS_META: Record<
  DeliveryStatus,
  { label: string; tone: 'success' | 'warning' | 'danger' | 'info' | 'gold' }
> = {
  staged: { label: 'Staged at Dock', tone: 'gold' },
  in_transit: { label: 'In Transit', tone: 'info' },
  delivered: { label: 'Delivered & Signed', tone: 'success' },
  issue: { label: 'Delay / Cold Issue', tone: 'danger' },
};

export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  cold_room_power: 'Cold-Room Power',
  reefer_fuel: 'Fuel & Reefer Fleet',
  packaging: 'Packaging & Labels',
  veterinary_levy: 'Veterinary & Hygiene',
  branch_ops: 'Branch Operations',
  company_supplies: 'Company Supplies & Services',
  maintenance_repairs: 'Equipment Maintenance & Repairs',
};

export function resolveOptionId<T extends { id: string }>(
  currentId: string,
  items: readonly T[],
  fallbackIndex = 0
): string {
  if (currentId && items.some((item) => item.id === currentId)) {
    return currentId;
  }
  return items[fallbackIndex]?.id ?? items[0]?.id ?? '';
}

export function exportRowsToCsv(
  filename: string,
  headers: string[],
  rows: (string | number)[][]
): void {
  const escapeCell = (cell: string | number) => {
    const str = String(cell ?? '');
    return /[",\n\r]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
  };
  const csvBody = [
    headers.map(escapeCell).join(','),
    ...rows.map((r) => r.map(escapeCell).join(',')),
  ].join('\r\n');
  // UTF-8 BOM ensures Excel opens KSh and accented text properly
  const blob = new Blob([`\uFEFF${csvBody}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export const DOC_STATUS_META: Record<
  DocumentStatus,
  { label: string; tone: 'success' | 'warning' | 'danger' | 'info' | 'gold' }
> = {
  draft: { label: 'Draft', tone: 'info' },
  pending: { label: 'Pending', tone: 'warning' },
  approved: { label: 'Approved', tone: 'success' },
  rejected: { label: 'Rejected', tone: 'danger' },
  completed: { label: 'Completed', tone: 'gold' },
};

export const MOVEMENT_TYPE_LABELS: Record<StoreMovementType, string> = {
  SUPPLIER_TO_STORE: 'Supplier → Store (GRN)',
  STORE_TO_PRODUCTION: 'Store → Production',
  STORE_TO_BUTCHERY: 'Store → Butchery',
  STORE_TO_ORDER: 'Store → Customer Order',
  PRODUCTION_TO_STORE: 'Production → Store Return',
  PRODUCTION_TO_BUTCHERY: 'Production → Butchery',
  PRODUCTION_TO_ORDER: 'Production → Customer Order',
  PERSONAL_USE: 'Personal Use Issue (Store)',
  BUTCHERY_TO_STORE: 'Butchery → Store',
  BUTCHERY_TO_PRODUCTION: 'Butchery → Production',
};

