import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  CheckCircle2,
  Info,
  X,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import type { ToastItem } from '../../types/domain';

type PillTone = 'success' | 'warning' | 'danger' | 'info' | 'gold' | 'neutral';

const PILL_STYLES: Record<PillTone, { bg: string; color: string; border: string }> = {
  success: {
    bg: 'var(--vb-success-soft)',
    color: 'var(--vb-success)',
    border: 'rgba(70, 196, 134, 0.3)',
  },
  warning: {
    bg: 'var(--vb-warning-soft)',
    color: 'var(--vb-warning)',
    border: 'rgba(234, 179, 73, 0.34)',
  },
  danger: {
    bg: 'var(--vb-danger-soft)',
    color: 'var(--vb-danger)',
    border: 'rgba(228, 93, 106, 0.34)',
  },
  info: {
    bg: 'var(--vb-info-soft)',
    color: 'var(--vb-info)',
    border: 'rgba(109, 179, 232, 0.32)',
  },
  gold: {
    bg: 'var(--vb-gold-soft)',
    color: 'var(--vb-gold)',
    border: 'var(--vb-line-gold)',
  },
  neutral: {
    bg: 'rgba(255, 255, 255, 0.05)',
    color: 'var(--vb-text-muted)',
    border: 'var(--vb-line)',
  },
};

export function StatusPill({
  label,
  tone = 'neutral',
  pulse = false,
}: {
  label: string;
  tone?: PillTone;
  pulse?: boolean;
}) {
  const style = PILL_STYLES[tone];
  return (
    <span
      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold tracking-wide whitespace-nowrap border"
      style={{
        backgroundColor: style.bg,
        color: style.color,
        borderColor: style.border,
      }}
    >
      {pulse && (
        <span
          className="relative w-2 h-2 rounded-full vb-pulse-dot"
          style={{ backgroundColor: style.color, color: style.color }}
        />
      )}
      {label}
    </span>
  );
}

export function ColdRoomSparkline({
  targetTempC,
  currentTempC,
  isOptimal,
}: {
  targetTempC: number;
  currentTempC: number;
  isOptimal: boolean;
}) {
  const color = isOptimal ? 'var(--vb-success)' : 'var(--vb-warning)';
  const offset = Math.max(-6, Math.min(6, (currentTempC - targetTempC) * 4));
  const path = `M 0 ${16 + offset} Q 18 ${12 - offset}, 36 ${15 + offset * 0.5} T 72 ${13 + offset} T 108 ${16 - offset * 0.4} T 144 ${14 + offset}`;

  return (
    <svg viewBox="0 0 144 28" className="w-full h-7 overflow-visible" aria-hidden="true">
      <motion.path
        d={path}
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        initial={{ pathLength: 0, opacity: 0.4 }}
        animate={{ pathLength: 1, opacity: 1 }}
        transition={{ duration: 1.1, ease: 'easeOut' }}
      />
      <motion.circle
        cx="144"
        cy={14 + offset}
        r="3"
        fill={color}
        animate={{ scale: [1, 1.35, 1], opacity: [0.85, 1, 0.85] }}
        transition={{ repeat: Infinity, duration: 2 }}
      />
    </svg>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="vb-card rounded-2xl p-10 text-center flex flex-col items-center justify-center gap-3">
      <div
        className="w-14 h-14 rounded-2xl flex items-center justify-center border"
        style={{
          backgroundColor: 'var(--vb-gold-soft)',
          borderColor: 'var(--vb-line-gold)',
          color: 'var(--vb-gold)',
        }}
      >
        <Icon className="w-6 h-6" />
      </div>
      <h3 className="font-display text-xl font-semibold">{title}</h3>
      <p className="text-sm max-w-md" style={{ color: 'var(--vb-text-muted)' }}>
        {description}
      </p>
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function SkeletonDashboard() {
  return (
    <div className="space-y-6 animate-fadeIn">
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {[0, 1, 2, 3].map((idx) => (
          <div key={idx} className="vb-card rounded-2xl p-5 space-y-3">
            <div className="vb-skeleton h-3.5 w-28 rounded" />
            <div className="vb-skeleton h-8 w-40 rounded" />
            <div className="vb-skeleton h-3 w-36 rounded" />
          </div>
        ))}
      </div>
      <div className="vb-card rounded-2xl p-6 space-y-4">
        <div className="vb-skeleton h-5 w-52 rounded" />
        <div className="vb-skeleton h-28 w-full rounded-xl" />
      </div>
    </div>
  );
}

export function ModalShell({
  open,
  onClose,
  title,
  subtitle,
  maxWidthClass = 'max-w-2xl',
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidthClass?: string;
  children: ReactNode;
}) {
  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 overflow-y-auto">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/70 backdrop-blur-sm"
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 12 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            className={`relative z-10 w-full ${maxWidthClass} vb-card-gold rounded-2xl overflow-hidden my-auto`}
          >
            <div
              className="flex items-start justify-between gap-4 px-6 py-4 border-b"
              style={{ borderColor: 'var(--vb-line)' }}
            >
              <div>
                <h3 className="font-display text-xl font-semibold">{title}</h3>
                {subtitle && (
                  <p className="text-xs mt-0.5" style={{ color: 'var(--vb-text-muted)' }}>
                    {subtitle}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 rounded-lg border transition-colors cursor-pointer"
                style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text-muted)' }}
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 max-h-[80vh] overflow-y-auto">{children}</div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

export function ToastStack({
  toasts,
  onDismiss,
}: {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}) {
  const iconMap = {
    success: CheckCircle2,
    warning: AlertTriangle,
    danger: XCircle,
    info: Info,
  };

  return (
    <div className="fixed bottom-20 md:bottom-6 right-4 z-50 flex flex-col gap-2.5 max-w-sm w-full pointer-events-none px-2">
      <AnimatePresence>
        {toasts.map((toast) => {
          const Icon = iconMap[toast.tone];
          const toneStyle = PILL_STYLES[toast.tone];
          return (
            <motion.div
              key={toast.id}
              initial={{ opacity: 0, x: 28, scale: 0.96 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: 28, scale: 0.96 }}
              transition={{ duration: 0.22 }}
              className="pointer-events-auto vb-card rounded-xl p-3.5 flex items-start gap-3 border"
              style={{ borderColor: toneStyle.border }}
            >
              <Icon className="w-5 h-5 shrink-0 mt-0.5" style={{ color: toneStyle.color }} />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold leading-snug">{toast.title}</p>
                {toast.description && (
                  <p className="text-xs mt-1 leading-relaxed" style={{ color: 'var(--vb-text-muted)' }}>
                    {toast.description}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => onDismiss(toast.id)}
                className="p-1 rounded hover:opacity-80 cursor-pointer"
                style={{ color: 'var(--vb-text-soft)' }}
                aria-label="Dismiss alert"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}

