import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  AlertOctagon,
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  Bell,
  BellRing,
  CalendarCheck2,
  Check,
  CheckCheck,
  ClipboardCheck,
  ClipboardList,
  CreditCard,
  Factory,
  FileText,
  MonitorCheck,
  MonitorOff,
  PackageCheck,
  Receipt,
  Search,
  ShieldAlert,
  ShoppingBag,
  Smartphone,
  Snowflake,
  Sparkles,
  Store,
  Tag,
  Truck,
  UserCheck,
  Volume2,
  VolumeX,
  Wallet,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useVictoriaStore } from '../../store/storeContext';
import type {
  ModuleId,
  NotificationCategory,
  NotificationSeverity,
  RoleNotification,
} from '../../types/domain';

interface NotificationVisualMeta {
  icon: LucideIcon;
  typeLabel: string;
  severityLabel: string;
  accentBg: string;
  accentText: string;
  accentBorder: string;
  stripeColor: string;
}

const CATEGORY_LABELS: Record<NotificationCategory | 'ALL', string> = {
  ALL: 'All',
  PURCHASING: 'Buying',
  STOCK: 'Store & Cold',
  PRODUCTION: 'Production',
  ORDERS: 'Orders',
  DELIVERIES: 'Trucks',
  FINANCE: 'Finance',
  MPESA: 'M-Pesa',
  BUTCHERY: 'Butchery',
  PRICING: 'Prices',
  SECURITY: 'Staff',
  GENERAL: 'General',
};

function getEffectiveSeverity(n: RoleNotification): NotificationSeverity {
  if (n.severity) return n.severity;
  const titleLower = (n.title || '').toLowerCase();
  if (
    titleLower.includes('alarm') ||
    titleLower.includes('critical') ||
    titleLower.includes('temperature') ||
    titleLower.includes('written off')
  ) {
    return 'CRITICAL';
  }
  if (
    titleLower.includes('fix & send') ||
    titleLower.includes('sent back') ||
    titleLower.includes('rejected') ||
    titleLower.includes('low stock')
  ) {
    return 'WARNING';
  }
  if (
    titleLower.includes('action') ||
    titleLower.includes('approve') ||
    titleLower.includes('review') ||
    titleLower.includes('match') ||
    titleLower.includes('waiting')
  ) {
    return 'ACTION_REQUIRED';
  }
  if (
    titleLower.includes('approved') ||
    titleLower.includes('paid') ||
    titleLower.includes('delivered') ||
    titleLower.includes('confirmed')
  ) {
    return 'SUCCESS';
  }
  return 'INFO';
}

function getEffectiveCategory(n: RoleNotification): NotificationCategory {
  if (n.category) return n.category;
  const ref = (n.referenceType || '').toLowerCase();
  if (['requisition', 'purchase_order', 'supplier_invoice', 'grn', 'supply_requisition', 'supply_lpo', 'supply_grn'].includes(ref)) return 'PURCHASING';
  if (['movement', 'low_stock', 'wastage', 'cold_room', 'stock_audit', 'supply_item', 'supply_issue'].includes(ref)) return 'STOCK';
  if (['production_request', 'processing_run'].includes(ref)) return 'PRODUCTION';
  if (['order', 'carcass_order'].includes(ref)) return 'ORDERS';
  if (['delivery', 'dispatch_confirmed'].includes(ref)) return 'DELIVERIES';
  if (['mpesa', 'payment'].includes(ref)) return 'MPESA';
  if (['butchery_sale', 'butchery_loss', 'butchery_eod'].includes(ref)) return 'BUTCHERY';
  if (['price_change'].includes(ref)) return 'PRICING';
  if (['staff_user', 'security'].includes(ref)) return 'SECURITY';
  if (['cash_transaction', 'client_debt', 'financial_period', 'expense', 'approval', 'petty_cash', 'supply_payment_voucher', 'supply_voucher'].includes(ref)) {
    return 'FINANCE';
  }
  return 'GENERAL';
}

function getNotificationVisualMeta(n: RoleNotification): NotificationVisualMeta {
  const ref = (n.referenceType || '').toLowerCase();
  const severity = getEffectiveSeverity(n);

  const severityPalette: Record<
    NotificationSeverity,
    { label: string; bg: string; text: string; border: string; stripe: string }
  > = {
    CRITICAL: {
      label: 'Urgent',
      bg: 'var(--vb-danger-soft)',
      text: 'var(--vb-danger)',
      border: 'var(--vb-task-red-border)',
      stripe: 'var(--vb-danger)',
    },
    WARNING: {
      label: 'Attention',
      bg: 'var(--vb-warning-soft)',
      text: 'var(--vb-warning)',
      border: 'rgba(180, 110, 0, 0.35)',
      stripe: 'var(--vb-warning)',
    },
    ACTION_REQUIRED: {
      label: 'Action Needed',
      bg: 'var(--vb-accent-soft)',
      text: 'var(--vb-accent-strong)',
      border: 'var(--vb-line-gold)',
      stripe: 'var(--vb-accent-strong)',
    },
    SUCCESS: {
      label: 'Done',
      bg: 'var(--vb-task-green-bg)',
      text: 'var(--vb-task-green-ink)',
      border: 'var(--vb-task-green-border)',
      stripe: 'var(--vb-success)',
    },
    INFO: {
      label: 'Update',
      bg: 'var(--vb-info-soft)',
      text: 'var(--vb-info)',
      border: 'var(--vb-line-strong)',
      stripe: 'var(--vb-text-soft)',
    },
  };

  const pal = severityPalette[severity];

  const iconAndLabel = (): { icon: LucideIcon; typeLabel: string } => {
    if (severity === 'CRITICAL' && ref === 'cold_room') {
      return { icon: Snowflake, typeLabel: 'Cold Room Alarm' };
    }
    if (severity === 'CRITICAL') {
      return { icon: AlertOctagon, typeLabel: 'Urgent Alert' };
    }
    switch (ref) {
      case 'requisition':
        return { icon: ClipboardList, typeLabel: 'Buy Request' };
      case 'purchase_order':
        return { icon: ShoppingBag, typeLabel: 'Supplier LPO' };
      case 'supplier_invoice':
        return { icon: FileText, typeLabel: 'Supplier Bill' };
      case 'production_request':
        return { icon: Factory, typeLabel: 'Production Order' };
      case 'processing_run':
        return { icon: Factory, typeLabel: 'Cutting Run' };
      case 'movement':
      case 'dispatch_confirmed':
        return { icon: ArrowLeftRight, typeLabel: 'Stock Handover' };
      case 'low_stock':
        return { icon: AlertTriangle, typeLabel: 'Low Stock' };
      case 'cold_room':
        return { icon: Snowflake, typeLabel: 'Cold Room' };
      case 'wastage':
      case 'butchery_loss':
        return { icon: AlertTriangle, typeLabel: 'Stock Loss' };
      case 'mpesa':
        return { icon: Smartphone, typeLabel: 'M-Pesa Paybill' };
      case 'payment':
        return { icon: Wallet, typeLabel: 'Payment' };
      case 'cash_transaction':
      case 'petty_cash':
        return { icon: Wallet, typeLabel: 'Cash / Petty Cash' };
      case 'expense':
        return { icon: FileText, typeLabel: 'Expense' };
      case 'financial_period':
        return { icon: CalendarCheck2, typeLabel: 'Financial Period' };
      case 'approval':
        return { icon: ShieldAlert, typeLabel: 'Approval' };
      case 'butchery_sale':
      case 'butchery_eod':
        return { icon: Store, typeLabel: 'Butchery Counter' };
      case 'carcass_order':
      case 'order':
        return { icon: PackageCheck, typeLabel: 'Client Order' };
      case 'client_debt':
        return { icon: CreditCard, typeLabel: 'Customer Credit' };
      case 'price_change':
        return { icon: Tag, typeLabel: 'Price Change' };
      case 'staff_user':
      case 'security':
        return { icon: UserCheck, typeLabel: 'Staff Account' };
      case 'shift_handover':
        return { icon: CalendarCheck2, typeLabel: 'End of Day' };
      case 'grn':
        return { icon: ClipboardCheck, typeLabel: 'GRN' };
      case 'supply_grn':
        return { icon: ClipboardCheck, typeLabel: 'Supply GRN' };
      case 'supply_lpo':
        return { icon: ShoppingBag, typeLabel: 'Supply LPO' };
      case 'supply_voucher':
        return { icon: Receipt, typeLabel: 'Supply Voucher' };
      case 'delivery':
        return { icon: Truck, typeLabel: 'Delivery' };
      case 'payment_voucher':
        return { icon: Receipt, typeLabel: 'Payment Voucher' };
      default:
        return { icon: Bell, typeLabel: 'Alert' };
    }
  };

  const { icon, typeLabel } = iconAndLabel();
  return {
    icon,
    typeLabel,
    severityLabel: pal.label,
    accentBg: pal.bg,
    accentText: pal.text,
    accentBorder: pal.border,
    stripeColor: pal.stripe,
  };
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

  if (n.module === 'supplies' || ref.startsWith('supply_')) {
    if (canOpen('supplies')) {
      const section =
        ref.includes('item')
          ? 'items'
          : ref.includes('issue')
            ? 'issuing'
            : ref.includes('fuel') || ref.includes('repair')
              ? 'fuel_repairs'
              : 'buying';
      return { module: 'supplies', section, itemId: n.referenceId };
    }
  }

  if (ref === 'shift_handover' || ref === 'approval') {
    if (n.module === 'orders' && canOpen('orders')) {
      return { module: 'orders', itemId: n.referenceId };
    }
    if (n.module === 'stock' && canOpen('stock')) {
      return { module: 'stock', itemId: n.referenceId };
    }
    return {
      module: canOpen('dashboard') ? 'dashboard' : (allowedModules[0] ?? 'dashboard'),
      section: ref === 'approval' ? 'approvals_inbox' : 'team_handovers',
      itemId: n.referenceId,
    };
  }

  if (ref === 'requisition') {
    if (n.module === 'purchases' && canOpen('purchases')) {
      return { module: 'purchases', section: 'store_requests', itemId: n.referenceId };
    }
    if (canOpen('stock')) return { module: 'stock', section: 'ask_to_buy', itemId: n.referenceId };
    if (canOpen('purchases')) return { module: 'purchases', section: 'store_requests', itemId: n.referenceId };
  }

  if (ref === 'purchase_order') {
    if (n.module === 'stock' && canOpen('stock')) {
      return { module: 'stock', section: 'receive_meat', itemId: n.referenceId };
    }
    if (canOpen('purchases')) return { module: 'purchases', section: 'orders_list', itemId: n.referenceId };
    if (canOpen('stock')) return { module: 'stock', section: 'receive_meat', itemId: n.referenceId };
  }

  if (ref === 'grn') {
    if (n.module === 'stock' && canOpen('stock')) {
      return { module: 'stock', section: 'receive_meat', itemId: n.referenceId };
    }
    if (canOpen('purchases')) {
      return { module: 'purchases', section: 'grn_flow', itemId: n.referenceId };
    }
  }

  if (ref === 'payment_voucher') {
    if (n.module === 'approvals' && canOpen('approvals')) {
      return { module: 'approvals', section: 'pending', itemId: n.referenceId };
    }
    if (canOpen('purchases')) {
      return { module: 'purchases', section: 'grn_flow', itemId: n.referenceId };
    }
  }

  if (ref === 'supplier_invoice' && canOpen('purchases')) {
    return { module: 'purchases', section: 'invoices_list', itemId: n.referenceId };
  }

  if (ref === 'production_request') {
    if (n.module === 'processing' && canOpen('processing')) {
      return { module: 'processing', section: 'prod_requests', itemId: n.referenceId };
    }
    if (canOpen('stock')) return { module: 'stock', section: 'store_distribution', itemId: n.referenceId };
    if (canOpen('processing')) return { module: 'processing', section: 'prod_requests', itemId: n.referenceId };
  }

  if (ref === 'processing_run') {
    if (n.module === 'reports' && canOpen('reports')) {
      return { module: 'reports', section: 'stock_control', itemId: n.referenceId };
    }
    if (canOpen('processing')) return { module: 'processing', itemId: n.referenceId };
    if (canOpen('stock')) return { module: 'stock', itemId: n.referenceId };
  }

  if (ref === 'low_stock' || ref === 'cold_room' || ref === 'wastage') {
    if (n.module === 'reports' && canOpen('reports')) {
      return { module: 'reports', section: 'stock_control', itemId: n.referenceId };
    }
    if (canOpen('stock')) {
      return {
        module: 'stock',
        section: ref === 'low_stock' ? 'ask_to_buy' : 'top',
        itemId: n.referenceId,
      };
    }
  }

  if (ref === 'financial_period' && canOpen('reports')) {
    return { module: 'reports', section: 'periods', itemId: n.referenceId };
  }

  if (ref === 'petty_cash' && canOpen('reports')) {
    return { module: 'reports', section: 'petty_cash', itemId: n.referenceId };
  }

  if (ref === 'price_change') {
    if (n.module === 'butchery_hub' && canOpen('butchery_hub')) {
      return { module: 'butchery_hub', section: 'catalog', itemId: n.referenceId };
    }
    if (canOpen('reports')) return { module: 'reports', section: 'items_prices', itemId: n.referenceId };
    if (canOpen('orders')) return { module: 'orders', itemId: n.referenceId };
  }

  if (ref === 'staff_user' || ref === 'security') {
    if (canOpen('users')) return { module: 'users', itemId: n.referenceId };
    if (canOpen('reports')) return { module: 'reports', section: 'employees', itemId: n.referenceId };
  }

  if (ref === 'mpesa' || ref === 'payment') {
    if (canOpen('payments')) return { module: 'payments', section: 'mpesa_inbox', itemId: n.referenceId };
    if (canOpen('reports')) return { module: 'reports', section: 'revenue', itemId: n.referenceId };
  }

  if (ref === 'order') {
    if (n.module === 'stock' && canOpen('stock')) {
      return { module: 'stock', section: 'store_distribution', itemId: n.referenceId };
    }
    if (canOpen('orders')) return { module: 'orders', itemId: n.referenceId };
  }

  if (ref === 'delivery') {
    if (canOpen('deliveries')) return { module: 'deliveries', itemId: n.referenceId };
    if (canOpen('orders')) return { module: 'orders', itemId: n.referenceId };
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
    if (canOpen('payments')) return { module: 'payments', section: 'money_in_out', itemId: n.referenceId };
    if (canOpen('reports')) return { module: 'reports', section: 'money_in_out', itemId: n.referenceId };
  }

  if (ref === 'butchery_sale') {
    if (n.module === 'reports' && canOpen('reports')) {
      return { module: 'reports', section: 'daily_sales', itemId: n.referenceId };
    }
    if (canOpen('payments')) return { module: 'payments', section: 'daily_sales', itemId: n.referenceId };
    if (canOpen('reports')) return { module: 'reports', section: 'daily_sales', itemId: n.referenceId };
    if (canOpen('butchery_hub')) return { module: 'butchery_hub', section: 'pos', itemId: n.referenceId };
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

type QuickFilter = 'all' | 'unread' | 'action' | 'urgent';

export function NotificationBell() {
  const {
    role,
    roleMeta,
    notifications,
    markNotificationRead,
    markAllNotificationsRead,
    latestIncomingNotification,
    incomingNotificationQueue,
    dismissIncomingNotification,
    notificationSoundMuted,
    toggleNotificationSound,
    browserAlertsEnabled,
    browserAlertPermission,
    toggleBrowserAlerts,
    openGuidedTask,
    setActiveModule,
  } = useVictoriaStore();

  const prefersReducedMotion = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [quickFilter, setQuickFilter] = useState<QuickFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<NotificationCategory | 'ALL'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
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

  // Auto-dismiss non-critical stacked arrival toasts after 8.5 seconds
  useEffect(() => {
    if (incomingNotificationQueue.length === 0) return;
    const timers: number[] = [];
    for (const evt of incomingNotificationQueue) {
      const sev = getEffectiveSeverity(evt.notification);
      if (sev === 'CRITICAL') continue; // Critical alarms stay visible until user clicks or dismisses
      const t = window.setTimeout(() => {
        dismissIncomingNotification(evt.notification.id);
      }, 8500);
      timers.push(t);
    }
    return () => {
      for (const t of timers) window.clearTimeout(t);
    };
  }, [dismissIncomingNotification, incomingNotificationQueue]);

  const myNotifications = useMemo(
    () =>
      notifications
        .filter((n) => role === 'admin' || n.targetRole === role)
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)),
    [notifications, role]
  );

  const unreadCount = useMemo(
    () => myNotifications.filter((n) => !n.isRead).length,
    [myNotifications]
  );

  const urgentUnreadCount = useMemo(
    () =>
      myNotifications.filter((n) => {
        if (n.isRead) return false;
        const sev = getEffectiveSeverity(n);
        return sev === 'CRITICAL' || sev === 'WARNING';
      }).length,
    [myNotifications]
  );

  const actionUnreadCount = useMemo(
    () =>
      myNotifications.filter(
        (n) => !n.isRead && getEffectiveSeverity(n) === 'ACTION_REQUIRED'
      ).length,
    [myNotifications]
  );

  // Build available category chips dynamically based on alerts this user actually has
  const categoryCounts = useMemo(() => {
    const map = new Map<NotificationCategory, { total: number; unread: number }>();
    for (const n of myNotifications) {
      const cat = getEffectiveCategory(n);
      const entry = map.get(cat) ?? { total: 0, unread: 0 };
      entry.total += 1;
      if (!n.isRead) entry.unread += 1;
      map.set(cat, entry);
    }
    return Array.from(map.entries()).sort((a, b) => b[1].unread - a[1].unread || b[1].total - a[1].total);
  }, [myNotifications]);

  const filteredNotifications = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return myNotifications.filter((n) => {
      const sev = getEffectiveSeverity(n);
      const cat = getEffectiveCategory(n);
      if (quickFilter === 'unread' && n.isRead) return false;
      if (quickFilter === 'action' && sev !== 'ACTION_REQUIRED') return false;
      if (quickFilter === 'urgent' && sev !== 'CRITICAL' && sev !== 'WARNING') return false;
      if (categoryFilter !== 'ALL' && cat !== categoryFilter) return false;
      if (q) {
        const hay = `${n.title} ${n.message} ${n.actorName ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [categoryFilter, myNotifications, quickFilter, searchQuery]);

  const unreadList = useMemo(
    () => filteredNotifications.filter((n) => !n.isRead),
    [filteredNotifications]
  );
  const earlierList = useMemo(
    () => filteredNotifications.filter((n) => n.isRead),
    [filteredNotifications]
  );

  const arrivalNonce = latestIncomingNotification?.nonce ?? 0;

  const handleOpenNotification = useCallback(
    (n: RoleNotification) => {
      if (!n.isRead) {
        void markNotificationRead(n.id);
      }
      dismissIncomingNotification(n.id);
      setOpen(false);
      const target = resolveNotificationTarget(n, roleMeta.allowedModules);
      if (target.section) {
        openGuidedTask(target.module, target.section, target.itemId);
      } else {
        setActiveModule(target.module);
      }
    },
    [dismissIncomingNotification, markNotificationRead, openGuidedTask, roleMeta.allowedModules, setActiveModule]
  );

  const handleMarkOneRead = useCallback(
    (e: React.MouseEvent, id: string) => {
      e.stopPropagation();
      void markNotificationRead(id);
    },
    [markNotificationRead]
  );

  const renderRow = (n: RoleNotification, isNew: boolean) => {
    const meta = getNotificationVisualMeta(n);
    const Icon = meta.icon;
    const isCritical = getEffectiveSeverity(n) === 'CRITICAL';
    const actionText = n.actionLabel || 'Open';

    return (
      <motion.div
        key={n.id}
        layout={!prefersReducedMotion}
        initial={prefersReducedMotion ? false : { opacity: 0, y: -6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: prefersReducedMotion ? 0 : 0.2 }}
        onClick={() => handleOpenNotification(n)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleOpenNotification(n);
          }
        }}
        className={`group relative rounded-2xl border p-3 transition-all cursor-pointer ${
          isNew
            ? 'hover:brightness-[0.985] shadow-sm'
            : 'opacity-85 hover:opacity-100 hover:bg-[var(--vb-panel-hover)]'
        }`}
        style={{
          backgroundColor: isNew
            ? isCritical
              ? 'var(--vb-danger-soft)'
              : 'var(--vb-panel-solid)'
            : 'var(--vb-panel)',
          borderColor: isNew ? meta.accentBorder : 'var(--vb-line)',
          boxShadow: isNew ? `inset 4px 0 0 0 ${meta.stripeColor}` : undefined,
        }}
      >
        <div className="flex items-start gap-3">
          <div
            className="w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 mt-0.5"
            style={{
              backgroundColor: meta.accentBg,
              color: meta.accentText,
              borderColor: meta.accentBorder,
            }}
          >
            <Icon className="w-4 h-4" strokeWidth={2} />
          </div>

          <div className="flex-1 min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 mb-0.5">
              <span
                className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider"
                style={{
                  backgroundColor: meta.accentBg,
                  color: meta.accentText,
                }}
              >
                {meta.typeLabel}
              </span>
              {isNew && (
                <span
                  className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider"
                  style={{ color: meta.stripeColor }}
                >
                  <span
                    className="w-1.5 h-1.5 rounded-full"
                    style={{ backgroundColor: meta.stripeColor }}
                  />
                  {meta.severityLabel}
                </span>
              )}
              {role === 'admin' && n.targetRole !== 'admin' && (
                <span
                  className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded-md"
                  style={{
                    backgroundColor: 'var(--vb-bg-elevated)',
                    color: 'var(--vb-text-muted)',
                  }}
                >
                  {n.targetRole.replace(/_/g, ' ')}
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
              className={`text-[13px] leading-snug break-words ${
                isNew ? 'font-bold' : 'font-semibold'
              }`}
              style={{ color: 'var(--vb-text)' }}
            >
              {n.title}
            </p>
            <p
              className="text-xs mt-0.5 leading-relaxed line-clamp-2 break-words"
              style={{ color: 'var(--vb-text-muted)' }}
            >
              {n.message}
            </p>

            <div className="flex items-center justify-between gap-2 mt-2">
              <span
                className="inline-flex items-center gap-1 text-[11px] font-bold group-hover:underline"
                style={{ color: isNew ? meta.stripeColor : 'var(--vb-text-muted)' }}
              >
                <span>{actionText}</span>
                <ArrowRight className="w-3 h-3 transition-transform group-hover:translate-x-0.5" />
              </span>

              <div className="flex items-center gap-2">
                {n.actorName && (
                  <span
                    className="text-[10px] font-medium truncate max-w-[120px]"
                    style={{ color: 'var(--vb-text-soft)' }}
                  >
                    By {n.actorName}
                  </span>
                )}
                {isNew ? (
                  <button
                    type="button"
                    onClick={(e) => handleMarkOneRead(e, n.id)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border cursor-pointer transition-colors hover:bg-[var(--vb-panel-hover)]"
                    style={{
                      borderColor: 'var(--vb-line-strong)',
                      color: 'var(--vb-text-muted)',
                      backgroundColor: 'var(--vb-panel)',
                    }}
                    title="Mark this alert as read"
                  >
                    <Check className="w-3 h-3" />
                    Read
                  </button>
                ) : (
                  <span
                    className="inline-flex items-center gap-1 text-[10px] font-semibold"
                    style={{ color: 'var(--vb-text-soft)' }}
                  >
                    <CheckCheck className="w-3 h-3" />
                    Checked
                  </span>
                )}
              </div>
            </div>
          </div>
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
          onClick={() => setOpen((v) => !v)}
          aria-label={
            unreadCount > 0
              ? `Notifications: ${unreadCount} unread`
              : 'Notifications: all caught up'
          }
          aria-expanded={open}
          aria-haspopup="dialog"
          className="relative w-10 h-10 rounded-full border flex items-center justify-center cursor-pointer transition-all hover:bg-[var(--vb-panel-hover)]"
          style={{
            backgroundColor: open
              ? 'var(--vb-accent-soft)'
              : urgentUnreadCount > 0
                ? 'var(--vb-danger-soft)'
                : unreadCount > 0
                  ? 'var(--vb-panel-solid)'
                  : 'var(--vb-panel)',
            borderColor: open
              ? 'var(--vb-accent-strong)'
              : urgentUnreadCount > 0
                ? 'var(--vb-danger)'
                : unreadCount > 0
                  ? 'var(--vb-line-gold)'
                  : 'var(--vb-line-strong)',
            color:
              urgentUnreadCount > 0
                ? 'var(--vb-danger)'
                : unreadCount > 0 || open
                  ? 'var(--vb-accent-strong)'
                  : 'var(--vb-text-muted)',
          }}
        >
          <span
            key={arrivalNonce > 0 ? `bell-ring-${arrivalNonce}` : 'bell-idle'}
            className={arrivalNonce > 0 && !prefersReducedMotion ? 'vb-bell-ringing inline-flex' : 'inline-flex'}
          >
            {urgentUnreadCount > 0 ? (
              <BellRing className="w-[18px] h-[18px]" strokeWidth={2.1} />
            ) : (
              <Bell className="w-[18px] h-[18px]" strokeWidth={2} />
            )}
          </span>

          {unreadCount > 0 && (
            <span
              key={`badge-${unreadCount}-${arrivalNonce}`}
              className={`absolute -top-1 -right-1 min-w-[1.25rem] h-5 px-1 rounded-full text-[10px] font-extrabold text-white flex items-center justify-center shadow-sm tabular-nums ${
                arrivalNonce > 0 && !prefersReducedMotion ? 'vb-badge-popping' : ''
              }`}
              style={{
                backgroundColor: urgentUnreadCount > 0 ? 'var(--vb-danger)' : 'var(--vb-accent-strong)',
                border: '2px solid var(--vb-bg)',
              }}
            >
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          )}
        </button>

        {/* Premium Soft-Glass Notification Center Panel */}
        <AnimatePresence>
          {open && (
            <motion.div
              role="dialog"
              aria-label="Notification Center"
              initial={prefersReducedMotion ? false : { opacity: 0, y: -8, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.98 }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="fixed sm:absolute right-3 sm:right-0 top-[4.4rem] sm:top-12 w-[calc(100vw-1.5rem)] sm:w-[27rem] max-w-[29rem] rounded-3xl vb-soft-glass z-50 overflow-hidden"
              style={{
                boxShadow: 'var(--vb-shell-shadow)',
              }}
            >
              {/* Header */}
              <div
                className="px-4 py-3.5 border-b flex items-center justify-between gap-2"
                style={{
                  borderColor: 'var(--vb-line)',
                  background: 'var(--vb-glass-hero)',
                }}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className="w-9 h-9 rounded-2xl flex items-center justify-center shrink-0"
                    style={{
                      backgroundColor: 'var(--vb-accent-soft)',
                      color: 'var(--vb-accent-strong)',
                    }}
                  >
                    <Bell className="w-4 h-4" strokeWidth={2.2} />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-extrabold tracking-tight" style={{ color: 'var(--vb-text)' }}>
                        Alerts &amp; Actions
                      </h3>
                      {unreadCount > 0 && (
                        <span
                          className="px-2 py-0.5 rounded-full text-[10px] font-extrabold text-white tabular-nums"
                          style={{ backgroundColor: 'var(--vb-accent-strong)' }}
                        >
                          {unreadCount} new
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] truncate" style={{ color: 'var(--vb-text-muted)' }}>
                      {unreadCount > 0
                        ? `${actionUnreadCount > 0 ? `${actionUnreadCount} action` : `${unreadCount} unread`} · live sync`
                        : 'All caught up · live sync active'}
                    </p>
                  </div>
                </div>

                {/* Sound + Native OS Alerts + Close */}
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => void toggleBrowserAlerts()}
                    aria-label={
                      browserAlertsEnabled
                        ? 'Disable desktop and phone OS alerts'
                        : 'Enable desktop and phone OS alerts'
                    }
                    title={
                      browserAlertPermission === 'denied'
                        ? 'OS alerts blocked in browser settings'
                        : browserAlertsEnabled
                          ? 'Desktop/Phone OS alerts ON (click to pause)'
                          : 'Turn on Desktop/Phone alerts even when you switch tabs'
                    }
                    className="h-8 px-2 rounded-full border inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer transition-colors hover:bg-[var(--vb-panel-hover)]"
                    style={{
                      backgroundColor: browserAlertsEnabled
                        ? 'var(--vb-success-soft)'
                        : 'var(--vb-panel)',
                      borderColor: browserAlertsEnabled
                        ? 'var(--vb-task-green-border)'
                        : 'var(--vb-line-strong)',
                      color: browserAlertsEnabled
                        ? 'var(--vb-task-green-ink)'
                        : 'var(--vb-text-muted)',
                    }}
                  >
                    {browserAlertsEnabled ? (
                      <>
                        <MonitorCheck className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">OS On</span>
                      </>
                    ) : (
                      <>
                        <MonitorOff className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">OS Off</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={toggleNotificationSound}
                    aria-label={
                      notificationSoundMuted
                        ? 'Turn notification sound on'
                        : 'Mute notification sound'
                    }
                    title={
                      notificationSoundMuted
                        ? 'Sound muted — tap to turn on'
                        : 'Multi-tone sound on — tap to mute'
                    }
                    className="h-8 px-2 rounded-full border inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer transition-colors hover:bg-[var(--vb-panel-hover)]"
                    style={{
                      backgroundColor: notificationSoundMuted
                        ? 'var(--vb-panel)'
                        : 'var(--vb-accent-soft)',
                      borderColor: notificationSoundMuted
                        ? 'var(--vb-line-strong)'
                        : 'var(--vb-line-gold)',
                      color: notificationSoundMuted
                        ? 'var(--vb-text-muted)'
                        : 'var(--vb-accent-strong)',
                    }}
                  >
                    {notificationSoundMuted ? (
                      <VolumeX className="w-3.5 h-3.5" />
                    ) : (
                      <Volume2 className="w-3.5 h-3.5" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    aria-label="Close notifications"
                    className="w-8 h-8 rounded-full border inline-flex items-center justify-center cursor-pointer hover:bg-[var(--vb-panel-hover)]"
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

              {/* Filter Pills + Search */}
              <div
                className="px-3.5 py-2.5 border-b space-y-2"
                style={{
                  borderColor: 'var(--vb-line)',
                  backgroundColor: 'var(--vb-bg-elevated)',
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1">
                    {(
                      [
                        { id: 'all', label: 'All', count: myNotifications.length },
                        { id: 'unread', label: 'Unread', count: unreadCount },
                        { id: 'action', label: 'Action', count: actionUnreadCount },
                        { id: 'urgent', label: 'Urgent', count: urgentUnreadCount },
                      ] as const
                    ).map((tab) => {
                      const active = quickFilter === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setQuickFilter(tab.id)}
                          className="px-2.5 py-1 rounded-full text-[11px] font-bold border cursor-pointer transition-colors"
                          style={{
                            backgroundColor: active
                              ? tab.id === 'urgent'
                                ? 'var(--vb-danger)'
                                : 'var(--vb-accent-strong)'
                              : 'var(--vb-panel-solid)',
                            borderColor: active ? 'transparent' : 'var(--vb-line)',
                            color: active ? '#ffffff' : 'var(--vb-text-muted)',
                          }}
                        >
                          {tab.label}
                          {tab.count > 0 ? ` (${tab.count})` : ''}
                        </button>
                      );
                    })}
                  </div>

                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        void markAllNotificationsRead(
                          categoryFilter === 'ALL' ? undefined : categoryFilter
                        )
                      }
                      className="inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer hover:underline shrink-0"
                      style={{ color: 'var(--vb-accent-strong)' }}
                    >
                      <CheckCheck className="w-3.5 h-3.5" />
                      {categoryFilter === 'ALL' ? 'Read all' : `Read ${CATEGORY_LABELS[categoryFilter]}`}
                    </button>
                  )}
                </div>

                {/* Category Chips */}
                {categoryCounts.length > 1 && (
                  <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                    <button
                      type="button"
                      onClick={() => setCategoryFilter('ALL')}
                      className="px-2 py-0.5 rounded-lg text-[10px] font-bold border shrink-0 cursor-pointer"
                      style={{
                        backgroundColor:
                          categoryFilter === 'ALL' ? 'var(--vb-accent-soft)' : 'var(--vb-panel-solid)',
                        borderColor:
                          categoryFilter === 'ALL' ? 'var(--vb-line-gold)' : 'var(--vb-line)',
                        color:
                          categoryFilter === 'ALL' ? 'var(--vb-accent-strong)' : 'var(--vb-text-muted)',
                      }}
                    >
                      All Areas
                    </button>
                    {categoryCounts.map(([cat, stats]) => {
                      const active = categoryFilter === cat;
                      return (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setCategoryFilter(cat)}
                          className="px-2 py-0.5 rounded-lg text-[10px] font-bold border shrink-0 cursor-pointer"
                          style={{
                            backgroundColor: active ? 'var(--vb-accent-soft)' : 'var(--vb-panel-solid)',
                            borderColor: active ? 'var(--vb-line-gold)' : 'var(--vb-line)',
                            color: active ? 'var(--vb-accent-strong)' : 'var(--vb-text-muted)',
                          }}
                        >
                          {CATEGORY_LABELS[cat]}
                          {stats.unread > 0 ? ` · ${stats.unread}` : ''}
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Search Box */}
                <div className="relative">
                  <Search
                    className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    style={{ color: 'var(--vb-text-soft)' }}
                  />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search alerts (code, staff, item)..."
                    className="vb-input w-full pl-8 pr-7 py-1.5 text-xs"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Clear search"
                      className="absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
                      style={{ color: 'var(--vb-text-soft)' }}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Grouped Notification Feed */}
              <div className="max-h-[25rem] overflow-y-auto p-3 space-y-4">
                {filteredNotifications.length === 0 ? (
                  <div className="py-10 px-4 text-center space-y-2">
                    <div
                      className="w-12 h-12 rounded-2xl mx-auto flex items-center justify-center"
                      style={{
                        backgroundColor: 'var(--vb-task-green-bg)',
                        color: 'var(--vb-task-green-ink)',
                      }}
                    >
                      <CheckCheck className="w-6 h-6" />
                    </div>
                    <p className="text-sm font-bold" style={{ color: 'var(--vb-text)' }}>
                      {myNotifications.length === 0 ? 'No alerts right now' : 'No matching alerts'}
                    </p>
                    <p className="text-xs max-w-xs mx-auto" style={{ color: 'var(--vb-text-muted)' }}>
                      {myNotifications.length === 0
                        ? `New requests, approvals, M-Pesa payments, and deliveries for ${roleMeta.shortLabel} will appear here live.`
                        : 'Try switching back to All or clearing your search box.'}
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
                        <div className="space-y-2">{unreadList.map((n) => renderRow(n, true))}</div>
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
                        <div className="space-y-1.5">{earlierList.map((n) => renderRow(n, false))}</div>
                      </section>
                    )}
                  </>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Stacked Live Arrival Banners (Up to 3 simultaneous Soft-Glass Toasts) */}
      <div className="fixed top-[4.6rem] right-3 sm:right-6 z-50 w-[calc(100vw-1.5rem)] max-w-sm space-y-2.5 pointer-events-none">
        <AnimatePresence>
          {!open &&
            incomingNotificationQueue.map((evt) => {
              const incoming = evt.notification;
              const meta = getNotificationVisualMeta(incoming);
              const Icon = meta.icon;
              const isCritical = getEffectiveSeverity(incoming) === 'CRITICAL';
              return (
                <motion.div
                  key={`incoming-toast-${incoming.id}-${evt.nonce}`}
                  layout={!prefersReducedMotion}
                  initial={prefersReducedMotion ? false : { opacity: 0, y: -16, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, x: 24, scale: 0.95 }}
                  transition={{ duration: prefersReducedMotion ? 0 : 0.24, ease: [0.22, 1, 0.36, 1] }}
                  role={isCritical ? 'alert' : 'status'}
                  aria-live={isCritical ? 'assertive' : 'polite'}
                  className="pointer-events-auto rounded-2xl vb-soft-glass p-3.5"
                  style={{
                    borderColor: meta.accentBorder,
                    boxShadow: `var(--vb-glass-shadow), inset 4px 0 0 0 ${meta.stripeColor}`,
                  }}
                >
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
                        <Sparkles
                          className="w-3.5 h-3.5 shrink-0"
                          style={{ color: meta.stripeColor }}
                        />
                        <span
                          className="text-[10.5px] font-extrabold uppercase tracking-wider"
                          style={{ color: meta.stripeColor }}
                        >
                          {meta.severityLabel} · {meta.typeLabel}
                        </span>
                      </div>
                      <p
                        className="text-[13px] font-extrabold leading-snug mt-0.5 break-words"
                        style={{ color: 'var(--vb-text)' }}
                      >
                        {incoming.title}
                      </p>
                      <p
                        className="text-xs mt-0.5 line-clamp-2 leading-relaxed"
                        style={{ color: 'var(--vb-text-muted)' }}
                      >
                        {incoming.message}
                      </p>
                      <div className="flex items-center gap-2 mt-2.5">
                        <button
                          type="button"
                          onClick={() => handleOpenNotification(incoming)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold text-white cursor-pointer shadow-sm transition-transform active:scale-95"
                          style={{ backgroundColor: meta.stripeColor }}
                        >
                          <span>{incoming.actionLabel || 'Open now'}</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => dismissIncomingNotification(incoming.id)}
                          className="px-2.5 py-1.5 rounded-full text-xs font-semibold cursor-pointer hover:underline"
                          style={{ color: 'var(--vb-text-muted)' }}
                        >
                          Dismiss
                        </button>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => dismissIncomingNotification(incoming.id)}
                      aria-label="Close new notification banner"
                      className="w-6 h-6 rounded-full flex items-center justify-center shrink-0 cursor-pointer"
                      style={{ color: 'var(--vb-text-muted)' }}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </motion.div>
              );
            })}
        </AnimatePresence>
      </div>
    </>
  );
}
