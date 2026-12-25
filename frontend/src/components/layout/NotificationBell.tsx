import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  Bell,
  CalendarCheck2,
  Check,
  CheckCheck,
  ClipboardList,
  CreditCard,
  FileText,
  PackageCheck,
  ShoppingBag,
  Sparkles,
  Store,
  Truck,
  Volume2,
  VolumeX,
  Wallet,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useVictoriaStore } from '../../store/storeContext';
import type { ModuleId, RoleNotification } from '../../types/domain';

interface NotificationVisualMeta {
  icon: LucideIcon;
  typeLabel: string;
  accentBg: string;
  accentText: string;
  accentBorder: string;
}

function getNotificationVisualMeta(n: RoleNotification): NotificationVisualMeta {
  const ref = (n.referenceType || '').toLowerCase();
  const titleLower = (n.title || '').toLowerCase();

  if (titleLower.includes('fix & send') || titleLower.includes('sent back') || titleLower.includes('rejected')) {
    return {
      icon: AlertTriangle,
      typeLabel: 'Needs Fix',
      accentBg: 'var(--vb-task-red-bg)',
      accentText: 'var(--vb-task-red-text)',
      accentBorder: 'var(--vb-task-red-border)',
    };
  }

  switch (ref) {
    case 'requisition':
      return {
        icon: ClipboardList,
        typeLabel: 'Buy Request',
        accentBg: 'var(--vb-accent-soft)',
        accentText: 'var(--vb-accent-strong)',
        accentBorder: 'rgba(139, 30, 50, 0.28)',
      };
    case 'purchase_order':
      return {
        icon: ShoppingBag,
        typeLabel: 'Supplier Order',
        accentBg: 'var(--vb-gold-soft)',
        accentText: 'var(--vb-gold-text)',
        accentBorder: 'var(--vb-line-gold)',
      };
    case 'supplier_invoice':
      return {
        icon: FileText,
        typeLabel: 'Supplier Bill',
        accentBg: 'var(--vb-gold-soft)',
        accentText: 'var(--vb-gold-text)',
        accentBorder: 'var(--vb-line-gold)',
      };
    case 'movement':
      return {
        icon: ArrowLeftRight,
        typeLabel: 'Stock Transfer',
        accentBg: 'var(--vb-task-green-bg)',
        accentText: 'var(--vb-task-green-text)',
        accentBorder: 'var(--vb-task-green-border)',
      };
    case 'cash_transaction':
      return {
        icon: Wallet,
        typeLabel: 'Money In / Out',
        accentBg: 'var(--vb-task-green-bg)',
        accentText: 'var(--vb-task-green-text)',
        accentBorder: 'var(--vb-task-green-border)',
      };
    case 'butchery_sale':
      return {
        icon: Store,
        typeLabel: 'Daily Sales',
        accentBg: 'var(--vb-gold-soft)',
        accentText: 'var(--vb-gold-text)',
        accentBorder: 'var(--vb-line-gold)',
      };
    case 'carcass_order':
      return {
        icon: PackageCheck,
        typeLabel: 'Meat Order',
        accentBg: 'var(--vb-accent-soft)',
        accentText: 'var(--vb-accent-strong)',
        accentBorder: 'rgba(139, 30, 50, 0.28)',
      };
    case 'client_debt':
      return {
        icon: CreditCard,
        typeLabel: 'Customer Debt',
        accentBg: 'var(--vb-accent-soft)',
        accentText: 'var(--vb-accent-strong)',
        accentBorder: 'rgba(139, 30, 50, 0.28)',
      };
    case 'shift_handover':
      return {
        icon: CalendarCheck2,
        typeLabel: 'End of Day',
        accentBg: 'var(--vb-task-green-bg)',
        accentText: 'var(--vb-task-green-text)',
        accentBorder: 'var(--vb-task-green-border)',
      };
    case 'grn':
    case 'order':
      return {
        icon: Truck,
        typeLabel: 'Delivery',
        accentBg: 'var(--vb-gold-soft)',
        accentText: 'var(--vb-gold-text)',
        accentBorder: 'var(--vb-line-gold)',
      };
    default:
      return {
        icon: Bell,
        typeLabel: 'Alert',
        accentBg: 'var(--vb-accent-soft)',
        accentText: 'var(--vb-accent-strong)',
        accentBorder: 'rgba(139, 30, 50, 0.24)',
      };
  }
}

function formatRelativeTime(iso: string, nowMs: number): string {
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return 'Recently';
  const diffSec = Math.max(0, Math.floor((nowMs - parsed) / 1000));
  if (diffSec < 45) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin === 1) return '1 minute ago';
  if (diffMin < 60) return `${diffMin} minutes ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr === 1) return '1 hour ago';
  if (diffHr < 24) return `${diffHr} hours ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return `${diffDays} days ago`;
  return new Date(parsed).toLocaleDateString('en-KE', {
    day: 'numeric',
    month: 'short',
  });
}

function resolveNotificationTarget(
  n: RoleNotification,
  allowedModules: ModuleId[]
): { module: ModuleId; section?: string; itemId?: string } {
  const canOpen = (m: ModuleId) => allowedModules.includes(m);
  const ref = (n.referenceType || '').toLowerCase();

  if (ref === 'shift_handover') {
    return { module: canOpen('dashboard') ? 'dashboard' : (allowedModules[0] ?? 'dashboard') };
  }

  if (ref === 'requisition') {
    if (n.module === 'purchases' && canOpen('purchases')) {
      return { module: 'purchases', section: 'store_requests', itemId: n.referenceId };
    }
    if (canOpen('stock')) {
      return { module: 'stock', section: 'ask_to_buy', itemId: n.referenceId };
    }
    if (canOpen('purchases')) {
      return { module: 'purchases', section: 'store_requests', itemId: n.referenceId };
    }
  }

  if (ref === 'purchase_order') {
    if (n.module === 'stock' && canOpen('stock')) {
      return { module: 'stock', section: 'receive_meat', itemId: n.referenceId };
    }
    if (canOpen('purchases')) {
      return { module: 'purchases', section: 'orders_list', itemId: n.referenceId };
    }
    if (canOpen('stock')) {
      return { module: 'stock', section: 'receive_meat', itemId: n.referenceId };
    }
  }

  if (ref === 'supplier_invoice' && canOpen('purchases')) {
    return { module: 'purchases', section: 'invoices_list', itemId: n.referenceId };
  }

  if (ref === 'production_request') {
    if (n.module === 'processing' && canOpen('processing')) {
      return { module: 'processing', section: 'prod_requests', itemId: n.referenceId };
    }
    if (canOpen('stock')) {
      return { module: 'stock', section: 'store_distribution', itemId: n.referenceId };
    }
    if (canOpen('processing')) {
      return { module: 'processing', section: 'prod_requests', itemId: n.referenceId };
    }
  }

  if (ref === 'low_stock' && canOpen('stock')) {
    return { module: 'stock', section: 'ask_to_buy', itemId: n.referenceId };
  }

  if (ref === 'financial_period' && canOpen('reports')) {
    return { module: 'reports', section: 'periods', itemId: n.referenceId };
  }

  if (ref === 'movement' || ref === 'dispatch_confirmed') {
    if (n.module === 'processing' && canOpen('processing')) {
      return { module: 'processing', section: 'accept_from_store', itemId: n.referenceId };
    }
    if (n.module === 'butchery_hub' && canOpen('butchery_hub')) {
      return { module: 'butchery_hub', section: 'stock', itemId: n.referenceId };
    }
    if (n.module === 'deliveries' && canOpen('deliveries')) {
      return { module: 'deliveries', section: 'assign_truck', itemId: n.referenceId };
    }
    if (n.module === 'reports' && canOpen('reports')) {
      return { module: 'reports', section: 'stock_control', itemId: n.referenceId };
    }
    if (canOpen('stock')) {
      return { module: 'stock', section: 'store_distribution', itemId: n.referenceId };
    }
  }

  if (ref === 'cash_transaction') {
    if (n.module === 'reports' && canOpen('reports')) {
      return { module: 'reports', section: 'money_in_out', itemId: n.referenceId };
    }
    if (n.module === 'payments' && canOpen('payments')) {
      return { module: 'payments', section: 'money_in_out', itemId: n.referenceId };
    }
    if (canOpen('reports')) {
      return { module: 'reports', section: 'money_in_out', itemId: n.referenceId };
    }
    if (canOpen('payments')) {
      return { module: 'payments', section: 'money_in_out', itemId: n.referenceId };
    }
  }

  if (ref === 'butchery_sale') {
    if (n.module === 'reports' && canOpen('reports')) {
      return { module: 'reports', section: 'daily_sales', itemId: n.referenceId };
    }
    if (n.module === 'payments' && canOpen('payments')) {
      return { module: 'payments', section: 'daily_sales', itemId: n.referenceId };
    }
    if (canOpen('reports')) {
      return { module: 'reports', section: 'daily_sales', itemId: n.referenceId };
    }
    if (canOpen('payments')) {
      return { module: 'payments', section: 'daily_sales', itemId: n.referenceId };
    }
    if (canOpen('butchery_hub')) {
      return { module: 'butchery_hub', section: 'pos', itemId: n.referenceId };
    }
  }

  if (ref === 'carcass_order' && canOpen('butchery_hub')) {
    return { module: 'butchery_hub', section: 'orders_debts', itemId: n.referenceId };
  }

  if ((ref === 'butchery_loss' || ref === 'butchery_eod') && canOpen('butchery_hub')) {
    return { module: 'butchery_hub', section: 'stock', itemId: n.referenceId };
  }

  if (ref === 'client_debt') {
    if (canOpen('customers')) return { module: 'customers', itemId: n.referenceId };
    if (canOpen('butchery_hub')) {
      return { module: 'butchery_hub', section: 'orders_debts', itemId: n.referenceId };
    }
  }

  if (canOpen(n.module)) {
    const defaultSection =
      n.module === 'reports'
        ? 'approvals_section'
        : n.module === 'processing'
          ? 'accept_from_store'
          : undefined;
    return { module: n.module, section: defaultSection, itemId: n.referenceId };
  }

  return { module: allowedModules[0] ?? 'dashboard' };
}

export function NotificationBell() {
  const {
    role,
    roleMeta,
    notifications,
    markNotificationRead,
    markAllNotificationsRead,
    latestIncomingNotification,
    dismissIncomingNotification,
    notificationSoundMuted,
    toggleNotificationSound,
    openGuidedTask,
    setActiveModule,
  } = useVictoriaStore();

  const prefersReducedMotion = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const containerRef = useRef<HTMLDivElement | null>(null);

  // Refresh relative timestamps ("2 minutes ago") once per minute
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  // Close dropdown on outside click or Escape key
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  // Auto-dismiss live arrival banner after 9 seconds
  useEffect(() => {
    if (!latestIncomingNotification) return;
    const timer = window.setTimeout(() => {
      dismissIncomingNotification();
    }, 9000);
    return () => window.clearTimeout(timer);
  }, [dismissIncomingNotification, latestIncomingNotification]);

  const myNotifications = useMemo(
    () =>
      notifications
        .filter((n) => role === 'admin' || n.targetRole === role)
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)),
    [notifications, role]
  );

  const unreadList = useMemo(
    () => myNotifications.filter((n) => !n.isRead),
    [myNotifications]
  );
  const earlierList = useMemo(
    () => myNotifications.filter((n) => n.isRead),
    [myNotifications]
  );

  const unreadCount = unreadList.length;
  const arrivalNonce = latestIncomingNotification?.nonce ?? 0;

  const handleOpenNotification = useCallback(
    (n: RoleNotification) => {
      if (!n.isRead) {
        void markNotificationRead(n.id);
      }
      const target = resolveNotificationTarget(n, roleMeta.allowedModules);
      if (target.section) {
        openGuidedTask(target.module, target.section, target.itemId);
      } else {
        setActiveModule(target.module);
      }
      setOpen(false);
      dismissIncomingNotification();
    },
    [
      dismissIncomingNotification,
      markNotificationRead,
      openGuidedTask,
      roleMeta.allowedModules,
      setActiveModule,
    ]
  );

  const renderRow = (n: RoleNotification, isNewSection: boolean) => {
    const meta = getNotificationVisualMeta(n);
    const Icon = meta.icon;
    const isFreshArrival = latestIncomingNotification?.notification.id === n.id;

    return (
      <motion.div
        key={n.id}
        layout={!prefersReducedMotion}
        initial={
          prefersReducedMotion
            ? false
            : isFreshArrival
              ? { opacity: 0, x: 18, scale: 0.98 }
              : { opacity: 0, y: 4 }
        }
        animate={{ opacity: 1, x: 0, y: 0, scale: 1 }}
        transition={{ duration: prefersReducedMotion ? 0 : 0.24, ease: [0.22, 1, 0.36, 1] }}
        className="group relative rounded-2xl border transition-all duration-200"
        style={{
          backgroundColor: isNewSection ? 'var(--vb-panel)' : 'var(--vb-bg-elevated)',
          borderColor: isNewSection ? 'rgba(139, 30, 50, 0.32)' : 'var(--vb-line)',
          boxShadow: isNewSection
            ? '0 4px 14px -6px rgba(107, 22, 38, 0.16), inset 3px 0 0 0 var(--vb-accent-strong)'
            : 'none',
        }}
      >
        <div className="flex items-start gap-2.5 p-3">
          {/* Type Icon */}
          <button
            type="button"
            onClick={() => handleOpenNotification(n)}
            className="w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 mt-0.5 cursor-pointer"
            style={{
              backgroundColor: isNewSection ? meta.accentBg : 'var(--vb-bg-muted)',
              color: isNewSection ? meta.accentText : 'var(--vb-text-muted)',
              borderColor: isNewSection ? meta.accentBorder : 'var(--vb-line)',
            }}
            aria-label={`Open ${n.title}`}
          >
            <Icon className="w-4 h-4" strokeWidth={2} />
          </button>

          {/* Main clickable content */}
          <button
            type="button"
            onClick={() => handleOpenNotification(n)}
            className="flex-1 min-w-0 text-left cursor-pointer"
          >
            <div className="flex items-center gap-1.5 flex-wrap">
              <span
                className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-md"
                style={{
                  backgroundColor: isNewSection ? meta.accentBg : 'var(--vb-bg-muted)',
                  color: isNewSection ? meta.accentText : 'var(--vb-text-muted)',
                }}
              >
                {meta.typeLabel}
              </span>
              {role === 'admin' && n.targetRole !== 'admin' && (
                <span
                  className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md capitalize"
                  style={{
                    backgroundColor: 'var(--vb-bg-muted)',
                    color: 'var(--vb-text-secondary)',
                  }}
                >
                  {n.targetRole.replace('_', ' ')}
                </span>
              )}
              <span
                className="text-[11px] font-medium ml-auto shrink-0"
                style={{ color: 'var(--vb-text-muted)' }}
              >
                {formatRelativeTime(n.createdAt, nowMs)}
              </span>
            </div>

            <p
              className="text-[13px] leading-snug mt-1 break-words"
              style={{
                fontWeight: isNewSection ? 700 : 600,
                color: isNewSection ? 'var(--vb-text)' : 'var(--vb-text-secondary)',
              }}
            >
              {n.title}
            </p>
            <p
              className="text-xs leading-relaxed mt-0.5 break-words"
              style={{
                color: isNewSection ? 'var(--vb-text-secondary)' : 'var(--vb-text-muted)',
              }}
            >
              {n.message}
            </p>

            <div className="flex items-center gap-2 mt-2">
              <span
                className="inline-flex items-center gap-1 text-[11px] font-bold"
                style={{
                  color: isNewSection ? 'var(--vb-accent-strong)' : 'var(--vb-text-muted)',
                }}
              >
                <span>Open item</span>
                <ArrowRight className="w-3 h-3" />
              </span>
              {!isNewSection && (
                <span
                  className="inline-flex items-center gap-1 text-[10px] font-semibold ml-auto"
                  style={{ color: 'var(--vb-task-green-text)' }}
                >
                  <Check className="w-3 h-3" strokeWidth={2.5} />
                  Checked
                </span>
              )}
            </div>
          </button>

          {/* Individual Mark as Read button for unread items */}
          {isNewSection && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void markNotificationRead(n.id);
              }}
              title="Mark as read"
              aria-label={`Mark "${n.title}" as read`}
              className="w-7 h-7 rounded-full border flex items-center justify-center shrink-0 cursor-pointer transition-colors hover:scale-105"
              style={{
                backgroundColor: 'var(--vb-bg-elevated)',
                borderColor: 'var(--vb-line-strong)',
                color: 'var(--vb-accent-strong)',
              }}
            >
              <Check className="w-3.5 h-3.5" strokeWidth={2.4} />
            </button>
          )}
        </div>
      </motion.div>
    );
  };

  return (
    <>
      <div ref={containerRef} className="relative">
        {/* Bell Trigger Button */}
        <button
          type="button"
          onClick={() => {
            setNowMs(Date.now());
            setOpen((prev) => !prev);
          }}
          aria-label={
            unreadCount > 0
              ? `Notifications (${unreadCount} unread)`
              : 'Notifications (all caught up)'
          }
          aria-expanded={open}
          title={
            unreadCount > 0
              ? `${unreadCount} new notification${unreadCount === 1 ? '' : 's'}`
              : 'No unread notifications'
          }
          className="relative w-10 h-10 vb-icon-circle inline-flex items-center justify-center cursor-pointer transition-transform active:scale-95"
          style={
            open
              ? {
                borderColor: 'var(--vb-accent-strong)',
                backgroundColor: 'var(--vb-accent-soft)',
                color: 'var(--vb-accent-strong)',
              }
              : unreadCount > 0
                ? {
                  borderColor: 'rgba(139, 30, 50, 0.35)',
                  color: 'var(--vb-accent-strong)',
                }
                : undefined
          }
        >
          <span
            key={`bell-icon-${arrivalNonce}`}
            className={
              arrivalNonce > 0 && !prefersReducedMotion
                ? 'inline-flex vb-bell-ringing'
                : 'inline-flex'
            }
          >
            <Bell className="w-[18px] h-[18px]" strokeWidth={1.85} />
          </span>

          {unreadCount > 0 && (
            <span
              key={`bell-badge-${arrivalNonce}-${unreadCount}`}
              className={`absolute -top-1 -right-1 min-w-[19px] h-[19px] px-1 rounded-full text-[10px] font-extrabold flex items-center justify-center text-white shadow-sm ring-2 ring-[var(--vb-panel)] ${arrivalNonce > 0 && !prefersReducedMotion ? 'vb-badge-popping' : ''
                }`}
              style={{ backgroundColor: 'var(--vb-accent-strong)' }}
            >
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          )}
        </button>

        {/* Premium Soft Glass Dropdown Panel */}
        <AnimatePresence>
          {open && (
            <motion.div
              initial={prefersReducedMotion ? false : { opacity: 0, y: -8, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.98 }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="fixed sm:absolute right-3 sm:right-0 top-[4.25rem] sm:top-full sm:mt-2.5 w-[calc(100vw-1.5rem)] max-w-[26rem] sm:w-[26rem] rounded-3xl vb-soft-glass overflow-hidden z-50"
              role="dialog"
              aria-label="Notifications panel"
            >
              {/* Header */}
              <div
                className="px-4 py-3.5 border-b flex items-center justify-between gap-2"
                style={{
                  borderColor: 'var(--vb-line)',
                  background:
                    'linear-gradient(135deg, rgba(139, 30, 50, 0.09) 0%, rgba(182, 134, 46, 0.06) 100%)',
                }}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-extrabold tracking-tight">Notifications</h3>
                    {unreadCount > 0 ? (
                      <span
                        className="px-2 py-0.5 rounded-full text-[11px] font-bold text-white"
                        style={{ backgroundColor: 'var(--vb-accent-strong)' }}
                      >
                        {unreadCount} new
                      </span>
                    ) : (
                      <span
                        className="px-2 py-0.5 rounded-full text-[11px] font-bold"
                        style={{
                          backgroundColor: 'var(--vb-task-green-bg)',
                          color: 'var(--vb-task-green-text)',
                        }}
                      >
                        All caught up
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] mt-0.5 truncate" style={{ color: 'var(--vb-text-muted)' }}>
                    Live alerts for {roleMeta.shortLabel}
                  </p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {/* Sound Mute / Unmute Toggle */}
                  <button
                    type="button"
                    onClick={toggleNotificationSound}
                    title={
                      notificationSoundMuted
                        ? 'Alert sound is muted — tap to turn on'
                        : 'Alert sound is on — tap to mute'
                    }
                    aria-label={
                      notificationSoundMuted
                        ? 'Unmute notification sound'
                        : 'Mute notification sound'
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full border text-[11px] font-semibold cursor-pointer transition-colors"
                    style={{
                      backgroundColor: notificationSoundMuted
                        ? 'var(--vb-bg-muted)'
                        : 'var(--vb-panel)',
                      borderColor: notificationSoundMuted
                        ? 'var(--vb-line)'
                        : 'rgba(139, 30, 50, 0.3)',
                      color: notificationSoundMuted
                        ? 'var(--vb-text-muted)'
                        : 'var(--vb-accent-strong)',
                    }}
                  >
                    {notificationSoundMuted ? (
                      <>
                        <VolumeX className="w-3.5 h-3.5" />
                        <span className="hidden xs:inline">Muted</span>
                      </>
                    ) : (
                      <>
                        <Volume2 className="w-3.5 h-3.5" />
                        <span className="hidden xs:inline">Sound</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    aria-label="Close notifications"
                    className="w-8 h-8 rounded-full border inline-flex items-center justify-center cursor-pointer"
                    style={{
                      backgroundColor: 'var(--vb-panel)',
                      borderColor: 'var(--vb-line)',
                      color: 'var(--vb-text-muted)',
                    }}
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Action Strip when unread items exist */}
              {unreadCount > 0 && (
                <div
                  className="px-4 py-2 border-b flex items-center justify-between gap-2"
                  style={{
                    borderColor: 'var(--vb-line)',
                    backgroundColor: 'var(--vb-bg-elevated)',
                  }}
                >
                  <span className="text-[11px] font-semibold" style={{ color: 'var(--vb-text-secondary)' }}>
                    Tap any alert to jump straight to that job
                  </span>
                  <button
                    type="button"
                    onClick={() => void markAllNotificationsRead()}
                    className="inline-flex items-center gap-1 text-xs font-bold cursor-pointer hover:underline shrink-0"
                    style={{ color: 'var(--vb-accent-strong)' }}
                  >
                    <CheckCheck className="w-3.5 h-3.5" />
                    Mark all read
                  </button>
                </div>
              )}

              {/* Grouped Notification Feed */}
              <div className="max-h-[26rem] overflow-y-auto p-3 space-y-4">
                {myNotifications.length === 0 ? (
                  <div className="py-10 px-4 text-center space-y-2">
                    <div
                      className="w-12 h-12 rounded-2xl mx-auto flex items-center justify-center"
                      style={{
                        backgroundColor: 'var(--vb-task-green-bg)',
                        color: 'var(--vb-task-green-text)',
                      }}
                    >
                      <CheckCheck className="w-6 h-6" />
                    </div>
                    <p className="text-sm font-bold">No alerts right now</p>
                    <p className="text-xs max-w-xs mx-auto" style={{ color: 'var(--vb-text-muted)' }}>
                      New requests, approvals, and deliveries for {roleMeta.shortLabel} will appear here automatically.
                    </p>
                  </div>
                ) : (
                  <>
                    {/* NEW (Unread) Group */}
                    {unreadList.length > 0 && (
                      <section aria-label="New notifications" className="space-y-2">
                        <div className="flex items-center justify-between px-1">
                          <span
                            className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider"
                            style={{ color: 'var(--vb-accent-strong)' }}
                          >
                            <span
                              className="w-2 h-2 rounded-full"
                              style={{ backgroundColor: 'var(--vb-accent-strong)' }}
                            />
                            New ({unreadList.length})
                          </span>
                        </div>
                        <div className="space-y-2">
                          {unreadList.map((n) => renderRow(n, true))}
                        </div>
                      </section>
                    )}

                    {/* EARLIER (Read) Group */}
                    {earlierList.length > 0 && (
                      <section aria-label="Earlier notifications" className="space-y-2">
                        <div className="flex items-center justify-between px-1 pt-1">
                          <span
                            className="text-[11px] font-bold uppercase tracking-wider"
                            style={{ color: 'var(--vb-text-muted)' }}
                          >
                            Earlier ({earlierList.length})
                          </span>
                        </div>
                        <div className="space-y-1.5">
                          {earlierList.map((n) => renderRow(n, false))}
                        </div>
                      </section>
                    )}
                  </>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Tasteful Live Arrival Banner Toast */}
      <AnimatePresence>
        {latestIncomingNotification && !open && (
          <motion.div
            key={`incoming-toast-${latestIncomingNotification.nonce}`}
            initial={prefersReducedMotion ? false : { opacity: 0, y: -16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -12, scale: 0.96 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.25, ease: [0.22, 1, 0.36, 1] }}
            role="status"
            aria-live="polite"
            className="fixed top-[4.6rem] right-3 sm:right-6 z-50 w-[calc(100vw-1.5rem)] max-w-sm rounded-2xl vb-soft-glass p-3.5"
            style={{
              borderColor: 'rgba(139, 30, 50, 0.38)',
              boxShadow:
                '0 18px 42px -12px rgba(74, 15, 28, 0.32), inset 4px 0 0 0 var(--vb-accent-strong)',
            }}
          >
            {(() => {
              const incoming = latestIncomingNotification.notification;
              const meta = getNotificationVisualMeta(incoming);
              const Icon = meta.icon;
              return (
                <div className="flex items-start gap-3">
                  <div
                    className="w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 mt-0.5"
                    style={{
                      backgroundColor: meta.accentBg,
                      color: meta.accentText,
                      borderColor: meta.accentBorder,
                    }}
                  >
                    <Icon className="w-5 h-5" strokeWidth={2} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--vb-accent-strong)' }} />
                      <span
                        className="text-[11px] font-extrabold uppercase tracking-wider"
                        style={{ color: 'var(--vb-accent-strong)' }}
                      >
                        New notification
                      </span>
                    </div>
                    <p className="text-[13px] font-extrabold leading-snug mt-0.5 break-words">
                      {incoming.title}
                    </p>
                    <p
                      className="text-xs mt-0.5 line-clamp-2 leading-relaxed"
                      style={{ color: 'var(--vb-text-secondary)' }}
                    >
                      {incoming.message}
                    </p>
                    <div className="flex items-center gap-2 mt-2.5">
                      <button
                        type="button"
                        onClick={() => handleOpenNotification(incoming)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold text-white cursor-pointer shadow-sm transition-transform active:scale-95"
                        style={{ backgroundColor: 'var(--vb-accent-strong)' }}
                      >
                        <span>Open now</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={dismissIncomingNotification}
                        className="px-2.5 py-1.5 rounded-full text-xs font-semibold cursor-pointer"
                        style={{ color: 'var(--vb-text-muted)' }}
                      >
                        Dismiss
                      </button>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={dismissIncomingNotification}
                    aria-label="Close new notification banner"
                    className="w-6 h-6 rounded-full flex items-center justify-center shrink-0 cursor-pointer"
                    style={{ color: 'var(--vb-text-muted)' }}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })()}
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

