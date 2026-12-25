import { NotificationCategory, NotificationSeverity, Role } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import {
  createRoleNotification,
  fetchNotificationsForActor,
  inferNotificationCategory,
  inferNotificationSeverity,
  registerExternalNotificationChannel,
  type ExternalNotificationPayload,
} from '../src/lib/notifications.js';

describe('Option 3 — Premium Notification Engine (Per-User Reads, Severity, Dedupe & External Channel Hook)', () => {
  it('isolates per-user reads, branch scoping, self-mute, category/severity filters, and dedupeKey', async () => {
    const notifications: Array<Record<string, unknown>> = [];
    const reads: Array<{ notificationId: string; userId: string; readAt: Date }> = [];

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mockDb: any = {
      roleNotification: {
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          const row = {
            id: `ntf-${notifications.length + 1}`,
            isRead: false,
            readAt: null,
            createdAt: new Date(Date.now() + notifications.length * 1000),
            ...data,
          };
          notifications.push(row);
          return row;
        }),
        findFirst: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
          return (
            notifications.find(
              (n) =>
                n.targetRole === where.targetRole &&
                n.dedupeKey === where.dedupeKey &&
                (n.createdAt as Date).getTime() >=
                  ((where.createdAt as { gte?: Date })?.gte?.getTime() ?? 0)
            ) ?? null
          );
        }),
        findMany: vi.fn(async ({ where }: { where?: { targetRole?: Role } }) => {
          const base = where?.targetRole
            ? notifications.filter((n) => n.targetRole === where.targetRole)
            : [...notifications];
          return base.sort(
            (a, b) => (b.createdAt as Date).getTime() - (a.createdAt as Date).getTime()
          );
        }),
      },
      notificationRead: {
        findMany: vi.fn(async ({ where }: { where: { userId: string; notificationId: { in: string[] } } }) =>
          reads.filter(
            (r) => r.userId === where.userId && where.notificationId.in.includes(r.notificationId)
          )
        ),
      },
    };

    // 1. Cold-room alarm with dedupeKey fires once even if logged twice
    await createRoleNotification(mockDb, {
      targetRole: Role.STORE,
      severity: NotificationSeverity.CRITICAL,
      category: NotificationCategory.STOCK,
      actorId: 'u-ops-1',
      actorName: 'Grace Ops',
      dedupeKey: 'cold_room_cr1',
      title: 'Temperature Alarm: Chiller A1',
      message: 'Chiller A1 at 9.5°C',
      module: 'stock',
      referenceType: 'cold_room',
      referenceId: 'rd-1',
    });
    await createRoleNotification(mockDb, {
      targetRole: Role.STORE,
      severity: NotificationSeverity.CRITICAL,
      category: NotificationCategory.STOCK,
      actorId: 'u-ops-1',
      actorName: 'Grace Ops',
      dedupeKey: 'cold_room_cr1',
      title: 'Temperature Alarm: Chiller A1',
      message: 'Duplicate alarm within 10 mins',
      module: 'stock',
      referenceType: 'cold_room',
      referenceId: 'rd-2',
    });
    expect(notifications).toHaveLength(1);

    // 2. Store user A triggers an alert for STORE (self-mute should hide from A, show to B)
    await createRoleNotification(mockDb, {
      targetRole: Role.STORE,
      actorId: 'u-store-a',
      actorName: 'Store User A',
      title: 'New Client Order: VB-ORD-99',
      message: 'Hotel order needs dispatch',
      module: 'stock',
      referenceType: 'order',
      referenceId: 'ord-99',
    });

    // 3. Branch-scoped butchery alert for Gilgil only
    await createRoleNotification(mockDb, {
      targetRole: Role.BUTCHERY_SALESPERSON,
      branchId: 'br-gilgil',
      title: 'Retail Price Updated: Beef Steak',
      message: 'Updated to KSh 780/kg',
      module: 'butchery_hub',
      referenceType: 'price_change',
      referenceId: 'prod-1',
    });

    // Mark first notification read ONLY for Store User A
    reads.push({ notificationId: 'ntf-1', userId: 'u-store-a', readAt: new Date() });

    const feedA = await fetchNotificationsForActor(mockDb, {
      id: 'u-store-a',
      role: Role.STORE,
    });
    const feedB = await fetchNotificationsForActor(mockDb, {
      id: 'u-store-b',
      role: Role.STORE,
    });

    // Store User A: ntf-1 is read, ntf-2 is self-muted -> 0 unread
    expect(feedA.notifications).toHaveLength(1);
    expect(feedA.notifications[0].isRead).toBe(true);
    expect(feedA.unreadCount).toBe(0);

    // Store User B: sees BOTH ntf-1 and ntf-2 as UNREAD!
    expect(feedB.notifications).toHaveLength(2);
    expect(feedB.unreadCount).toBe(2);
    expect(feedB.unreadByCategory[NotificationCategory.STOCK]).toBe(1);
    expect(feedB.unreadByCategory[NotificationCategory.ORDERS]).toBe(1);

    // Category filter on Store User B
    const stockOnly = await fetchNotificationsForActor(
      mockDb,
      { id: 'u-store-b', role: Role.STORE },
      { category: NotificationCategory.STOCK }
    );
    expect(stockOnly.notifications).toHaveLength(1);
    expect(stockOnly.notifications[0].severity).toBe(NotificationSeverity.CRITICAL);

    // Branch scoping: Gilgil salesperson sees the alert; Nairobi salesperson does not
    const gilgilFeed = await fetchNotificationsForActor(mockDb, {
      id: 'u-glg',
      role: Role.BUTCHERY_SALESPERSON,
      branchId: 'br-gilgil',
    });
    const nairobiFeed = await fetchNotificationsForActor(mockDb, {
      id: 'u-nbo',
      role: Role.BUTCHERY_SALESPERSON,
      branchId: 'br-nairobi',
    });
    expect(gilgilFeed.notifications).toHaveLength(1);
    expect(nairobiFeed.notifications).toHaveLength(0);
  });

  it('infers severity/category for legacy callers and dispatches to pluggable Email/WhatsApp hook', async () => {
    expect(inferNotificationCategory('mpesa')).toBe(NotificationCategory.MPESA);
    expect(inferNotificationCategory('production_request')).toBe(NotificationCategory.PRODUCTION);
    expect(inferNotificationSeverity('Temperature Alarm: Chiller A1')).toBe(
      NotificationSeverity.CRITICAL
    );
    expect(inferNotificationSeverity('Fix & Send Again: REQ-01')).toBe(NotificationSeverity.WARNING);

    const dispatched: ExternalNotificationPayload[] = [];
    registerExternalNotificationChannel({
      channelName: 'whatsapp_test_hook',
      shouldSend: (p) => p.severity === NotificationSeverity.CRITICAL,
      send: async (p) => {
        dispatched.push(p);
      },
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mockDb: any = {
      roleNotification: {
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
          id: 'ntf-ext-1',
          createdAt: new Date(),
          ...data,
        })),
      },
    };

    await createRoleNotification(mockDb, {
      targetRole: Role.ADMIN,
      severity: NotificationSeverity.CRITICAL,
      category: NotificationCategory.STOCK,
      title: 'Critical Cold Room Breach',
      message: 'Blast freezer at +5°C',
      module: 'stock',
      referenceType: 'cold_room',
      referenceId: 'cr-1',
    });

    expect(dispatched).toHaveLength(1);
    expect(dispatched[0].title).toBe('Critical Cold Room Breach');
  });
});

