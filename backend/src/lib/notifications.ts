import {
  NotificationCategory,
  NotificationSeverity,
  Role,
  type Prisma,
  type PrismaClient,
} from '@prisma/client';

export interface NotificationInput {
  targetRole: Role;
  title: string;
  message: string;
  module: string;
  referenceType: string;
  referenceId: string;
  severity?: NotificationSeverity;
  category?: NotificationCategory;
  actionLabel?: string;
  actorId?: string;
  actorName?: string;
  targetUserId?: string;
  branchId?: string;
  dedupeKey?: string;
  dedupeWindowMinutes?: number;
}

export interface NotificationActor {
  id: string;
  role: Role;
  name?: string;
  branchId?: string;
}

/**
 * Pluggable external channel interface (ready for Email / WhatsApp / SMS later).
 * Register adapters once at startup without modifying any business route.
 */
export interface ExternalNotificationPayload {
  id?: string;
  targetRole: Role;
  targetUserId?: string | null;
  branchId?: string | null;
  severity: NotificationSeverity;
  category: NotificationCategory;
  title: string;
  message: string;
  module: string;
  referenceType: string;
  referenceId: string;
  actionLabel?: string | null;
  actorName?: string | null;
  createdAt: Date;
}

export interface ExternalNotificationChannel {
  readonly channelName: 'email' | 'whatsapp' | 'sms' | 'web_push' | string;
  shouldSend(payload: ExternalNotificationPayload): boolean;
  send(payload: ExternalNotificationPayload): Promise<void>;
}

const externalChannels: ExternalNotificationChannel[] = [];

export function registerExternalNotificationChannel(channel: ExternalNotificationChannel): void {
  if (externalChannels.some((c) => c.channelName === channel.channelName)) return;
  externalChannels.push(channel);
}

export function getRegisteredExternalChannels(): string[] {
  return externalChannels.map((c) => c.channelName);
}

function dispatchExternalChannelsAsync(payload: ExternalNotificationPayload): void {
  if (externalChannels.length === 0) return;
  for (const channel of externalChannels) {
    try {
      if (!channel.shouldSend(payload)) continue;
      void channel.send(payload).catch((err) => {
        console.warn(`[NotificationChannel:${channel.channelName}] Delivery failed:`, err);
      });
    } catch (err) {
      console.warn(`[NotificationChannel:${channel.channelName}] Filter failed:`, err);
    }
  }
}

export function inferNotificationCategory(referenceType: string, moduleName?: string): NotificationCategory {
  const ref = (referenceType || '').toLowerCase();
  if (['requisition', 'purchase_order', 'supplier_invoice', 'grn', 'supplier'].includes(ref)) {
    return NotificationCategory.PURCHASING;
  }
  if (['movement', 'low_stock', 'wastage', 'cold_room', 'stock_audit'].includes(ref)) {
    return NotificationCategory.STOCK;
  }
  if (['production_request', 'processing_run'].includes(ref)) {
    return NotificationCategory.PRODUCTION;
  }
  if (['order', 'carcass_order'].includes(ref)) {
    return NotificationCategory.ORDERS;
  }
  if (['delivery', 'dispatch_confirmed'].includes(ref)) {
    return NotificationCategory.DELIVERIES;
  }
  if (['mpesa', 'payment'].includes(ref)) {
    return NotificationCategory.MPESA;
  }
  if (['butchery_loss', 'butchery_eod', 'butchery_sale', 'butchery_pos'].includes(ref)) {
    return NotificationCategory.BUTCHERY;
  }
  if (['price_change', 'product'].includes(ref)) {
    return NotificationCategory.PRICING;
  }
  if (['security', 'staff_user'].includes(ref)) {
    return NotificationCategory.SECURITY;
  }
  if (['cash_transaction', 'client_debt', 'financial_period', 'expense', 'approval', 'petty_cash'].includes(ref)) {
    return NotificationCategory.FINANCE;
  }
  const mod = (moduleName || '').toLowerCase();
  if (mod === 'purchases') return NotificationCategory.PURCHASING;
  if (mod === 'stock') return NotificationCategory.STOCK;
  if (mod === 'processing') return NotificationCategory.PRODUCTION;
  if (mod === 'orders') return NotificationCategory.ORDERS;
  if (mod === 'deliveries') return NotificationCategory.DELIVERIES;
  if (mod === 'payments') return NotificationCategory.MPESA;
  if (mod === 'butchery_hub') return NotificationCategory.BUTCHERY;
  if (mod === 'reports') return NotificationCategory.FINANCE;
  if (mod === 'users') return NotificationCategory.SECURITY;
  return NotificationCategory.GENERAL;
}

export function inferNotificationSeverity(title: string, referenceType?: string): NotificationSeverity {
  const t = (title || '').toLowerCase();
  const ref = (referenceType || '').toLowerCase();
  if (
    t.includes('alarm') ||
    t.includes('critical') ||
    t.includes('breach') ||
    t.includes('written off') ||
    t.includes('temperature') ||
    t.includes('locked') ||
    t.includes('shortfall')
  ) {
    return NotificationSeverity.CRITICAL;
  }
  if (
    t.includes('fix & send') ||
    t.includes('sent back') ||
    t.includes('rejected') ||
    t.includes('low stock') ||
    t.includes('loss') ||
    t.includes('wastage') ||
    t.includes('overdue') ||
    t.includes('suspended') ||
    ref === 'low_stock'
  ) {
    return NotificationSeverity.WARNING;
  }
  if (
    t.includes('action') ||
    t.includes('approve') ||
    t.includes('review') ||
    t.includes('waiting') ||
    t.includes('confirm') ||
    t.includes('needs') ||
    t.includes('match') ||
    t.includes('new ')
  ) {
    return NotificationSeverity.ACTION_REQUIRED;
  }
  if (
    t.includes('approved') ||
    t.includes('paid') ||
    t.includes('received') ||
    t.includes('confirmed') ||
    t.includes('delivered') ||
    t.includes('completed') ||
    t.includes('settled')
  ) {
    return NotificationSeverity.SUCCESS;
  }
  return NotificationSeverity.INFO;
}

export function inferActionLabel(referenceType: string, severity: NotificationSeverity): string {
  const ref = (referenceType || '').toLowerCase();
  if (ref === 'cold_room') return 'Check Cold Room';
  if (ref === 'mpesa') return 'Open M-Pesa';
  if (ref === 'payment') return 'View Payment';
  if (ref === 'approval') return 'Open Approval';
  if (ref === 'purchase_order') return severity === NotificationSeverity.ACTION_REQUIRED ? 'Review LPO' : 'View LPO';
  if (ref === 'requisition') return 'Open Request';
  if (ref === 'supplier_invoice') return 'Open Bill';
  if (ref === 'production_request') return 'Open Stock Order';
  if (ref === 'movement' || ref === 'dispatch_confirmed') return 'Open Transfer';
  if (ref === 'order' || ref === 'carcass_order') return 'Open Order';
  if (ref === 'delivery') return 'Track Delivery';
  if (ref === 'low_stock') return 'Request Stock';
  if (ref === 'wastage' || ref === 'butchery_loss') return 'View Loss';
  if (ref === 'price_change') return 'View Prices';
  if (ref === 'financial_period') return 'View Periods';
  if (ref === 'client_debt') return 'View Debt';
  if (ref === 'staff_user' || ref === 'security') return 'View Staff';
  if (ref === 'shift_handover') return 'View Report';
  return 'Open Item';
}

export async function createRoleNotification(
  tx: Prisma.TransactionClient | PrismaClient,
  input: NotificationInput
): Promise<void> {
  if (typeof tx.roleNotification?.create !== 'function') {
    return;
  }

  const category = input.category ?? inferNotificationCategory(input.referenceType, input.module);
  const severity = input.severity ?? inferNotificationSeverity(input.title, input.referenceType);
  const actionLabel = input.actionLabel ?? inferActionLabel(input.referenceType, severity);

  // Deduplicate if caller supplies a dedupeKey within the window
  if (input.dedupeKey && typeof tx.roleNotification?.findFirst === 'function') {
    const windowMins = input.dedupeWindowMinutes ?? 10;
    const since = new Date(Date.now() - windowMins * 60_000);
    const existing = await tx.roleNotification.findFirst({
      where: {
        targetRole: input.targetRole,
        dedupeKey: input.dedupeKey,
        createdAt: { gte: since },
      },
      select: { id: true },
    });
    if (existing) {
      return;
    }
  }

  const created = await tx.roleNotification.create({
    data: {
      targetRole: input.targetRole,
      targetUserId: input.targetUserId ?? null,
      branchId: input.branchId ?? null,
      severity,
      category,
      actionLabel,
      actorId: input.actorId ?? null,
      actorName: input.actorName ?? null,
      dedupeKey: input.dedupeKey ?? null,
      title: input.title,
      message: input.message,
      module: input.module,
      referenceType: input.referenceType,
      referenceId: input.referenceId,
    },
  });

  dispatchExternalChannelsAsync({
    id: created?.id,
    targetRole: input.targetRole,
    targetUserId: input.targetUserId ?? null,
    branchId: input.branchId ?? null,
    severity,
    category,
    title: input.title,
    message: input.message,
    module: input.module,
    referenceType: input.referenceType,
    referenceId: input.referenceId,
    actionLabel,
    actorName: input.actorName ?? null,
    createdAt: created?.createdAt ?? new Date(),
  });
}

export async function createRoleNotifications(
  tx: Prisma.TransactionClient | PrismaClient,
  inputs: NotificationInput[]
): Promise<void> {
  for (const item of inputs) {
    await createRoleNotification(tx, item);
  }
}

export interface FetchNotificationsOptions {
  take?: number;
  category?: NotificationCategory;
  severity?: NotificationSeverity;
  unreadOnly?: boolean;
  search?: string;
}

export async function fetchNotificationsForActor(
  db: PrismaClient,
  actor: NotificationActor,
  options: FetchNotificationsOptions = {}
) {
  if (typeof db.roleNotification?.findMany !== 'function') {
    return {
      notifications: [] as Array<Record<string, unknown>>,
      unreadCount: 0,
      unreadByCategory: {} as Record<string, number>,
      hasPerUserTracking: false,
    };
  }

  const hasPerUserRead = typeof db.notificationRead?.findMany === 'function';
  const take = Math.min(Math.max(options.take ?? 60, 1), 150);

  // Keep top-level targetRole filter clean for both real Prisma & existing unit-test mocks
  const roleWhere = actor.role === Role.ADMIN ? undefined : { targetRole: actor.role };

  const rawRows = await db.roleNotification.findMany({
    where: roleWhere,
    orderBy: { createdAt: 'desc' },
    take: hasPerUserRead ? Math.max(take, 120) : take,
  });

  // Load this user's independent read set from NotificationRead (if supported)
  let userReadMap = new Map<string, Date>();
  if (hasPerUserRead && rawRows.length > 0) {
    const readRows = await db.notificationRead.findMany({
      where: {
        userId: actor.id,
        notificationId: { in: rawRows.map((r) => r.id) },
      },
      select: { notificationId: true, readAt: true },
    });
    userReadMap = new Map(readRows.map((r) => [r.notificationId, r.readAt]));
  }

  // Filter visibility cleanly (direct user targeting, branch scoping for retail counters, actor self-mute)
  const scoped = rawRows.filter((row) => {
    const r = row as typeof row & {
      targetUserId?: string | null;
      branchId?: string | null;
      actorId?: string | null;
    };
    if (actor.role !== Role.ADMIN) {
      if (r.targetUserId && r.targetUserId !== actor.id) return false;
      if (
        actor.role === Role.BUTCHERY_SALESPERSON &&
        r.branchId &&
        actor.branchId &&
        r.branchId !== actor.branchId
      ) {
        return false;
      }
      // Avoid buzzing the same user for their own action unless explicitly targeted to them
      if (r.actorId && r.actorId === actor.id && !r.targetUserId) {
        return false;
      }
    }
    return true;
  });

  const enriched = scoped.map((row) => {
    const r = row as typeof row & {
      severity?: NotificationSeverity;
      category?: NotificationCategory;
      actionLabel?: string | null;
      actorId?: string | null;
      actorName?: string | null;
      targetUserId?: string | null;
      branchId?: string | null;
    };
    const perUserReadAt = userReadMap.get(r.id);
    const effectiveIsRead = hasPerUserRead ? Boolean(perUserReadAt) : Boolean(r.isRead);
    const effectiveCategory =
      r.category && r.category !== NotificationCategory.GENERAL
        ? r.category
        : inferNotificationCategory(r.referenceType, r.module);
    const effectiveSeverity = r.severity ?? inferNotificationSeverity(r.title, r.referenceType);
    const effectiveActionLabel = r.actionLabel ?? inferActionLabel(r.referenceType, effectiveSeverity);

    return {
      ...r,
      severity: effectiveSeverity,
      category: effectiveCategory,
      actionLabel: effectiveActionLabel,
      isRead: effectiveIsRead,
      readAt: hasPerUserRead ? (perUserReadAt ?? null) : r.readAt,
    };
  });

  const unreadByCategory: Record<string, number> = {};
  let unreadCount = 0;
  for (const item of enriched) {
    if (!item.isRead) {
      unreadCount += 1;
      unreadByCategory[item.category] = (unreadByCategory[item.category] ?? 0) + 1;
    }
  }

  let filtered = enriched;
  if (options.category) {
    filtered = filtered.filter((n) => n.category === options.category);
  }
  if (options.severity) {
    filtered = filtered.filter((n) => n.severity === options.severity);
  }
  if (options.unreadOnly) {
    filtered = filtered.filter((n) => !n.isRead);
  }
  if (options.search && options.search.trim().length > 0) {
    const q = options.search.trim().toLowerCase();
    filtered = filtered.filter(
      (n) =>
        n.title.toLowerCase().includes(q) ||
        n.message.toLowerCase().includes(q) ||
        (n.actorName ?? '').toLowerCase().includes(q)
    );
  }

  return {
    notifications: filtered.slice(0, take),
    unreadCount,
    unreadByCategory,
    hasPerUserTracking: hasPerUserRead,
  };
}
