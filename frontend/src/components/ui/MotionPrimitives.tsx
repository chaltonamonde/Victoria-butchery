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
    border: 'rgba(20, 122, 80, 0.28)',
  },
  warning: {
    bg: 'var(--vb-warning-soft)',
    color: 'var(--vb-warning)',
    border: 'rgba(154, 91, 0, 0.28)',
  },
  danger: {
    bg: 'var(--vb-danger-soft)',
    color: 'var(--vb-danger)',
    border: 'rgba(185, 43, 59, 0.28)',
  },
  info: {
    bg: 'var(--vb-info-soft)',
    color: 'var(--vb-info)',
    border: 'rgba(75, 90, 200, 0.28)',
  },
  gold: {
    bg: 'var(--vb-accent-soft)',
    color: 'var(--vb-gold-bright)',
    border: 'var(--vb-line-gold)',
  },
  neutral: {
    bg: 'var(--vb-panel-solid)',
    color: 'var(--vb-text-muted)',
    border: 'var(--vb-line-strong)',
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
  readings,
}: {
  targetTempC: number;
  currentTempC: number;
  isOptimal: boolean;
  readings?: { tempC: number; targetTempC: number; isExcursion: boolean }[];
}) {
  const color = isOptimal ? 'var(--vb-success)' : 'var(--vb-warning)';
  const tol = 2.5;
  const ptsInput =
    readings && readings.length > 0
      ? [...readings].reverse().slice(-6)
      : [
          { tempC: targetTempC - 0.2, targetTempC, isExcursion: false },
          { tempC: targetTempC + 0.1, targetTempC, isExcursion: false },
          { tempC: targetTempC, targetTempC, isExcursion: false },
          { tempC: currentTempC, targetTempC, isExcursion: Math.abs(currentTempC - targetTempC) > tol },
        ];

  const bandLow = targetTempC - tol;
  const bandHigh = targetTempC + tol;
  const allVals = [...ptsInput.map((p) => p.tempC), bandLow - 0.8, bandHigh + 0.8];
  const minVal = Math.min(...allVals);
  const maxVal = Math.max(...allVals);
  const span = Math.max(2, maxVal - minVal);

  const toY = (t: number) => 28 - ((t - minVal) / span) * 24;
  const yBandTop = toY(bandHigh);
  const yBandBot = toY(bandLow);
  const yTarget = toY(targetTempC);

  const coords = ptsInput.map((p, idx) => ({
    x: ptsInput.length === 1 ? 72 : 8 + (idx / (ptsInput.length - 1)) * 130,
    y: toY(p.tempC),
    isExcursion: p.isExcursion,
  }));

  const polyline = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');

  return (
    <svg viewBox="0 0 144 32" className="w-full h-8 overflow-visible" aria-hidden="true">
      {/* Shaded ±2.5°C HACCP Safe Band */}
      <rect
        x="4"
        y={yBandTop}
        width="136"
        height={Math.max(4, yBandBot - yBandTop)}
        rx="3"
        fill="var(--vb-success-soft)"
      />
      {/* Target Setpoint Line */}
      <line
        x1="4"
        y1={yTarget}
        x2="140"
        y2={yTarget}
        stroke="var(--vb-line-strong)"
        strokeWidth="1"
        strokeDasharray="2.5 2.5"
      />
      {/* Temperature Trend */}
      <polyline
        fill="none"
        stroke={color}
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={polyline}
      />
      {/* Nominal Circles vs Excursion Triangles (Shape + Color Accessibility) */}
      {coords.map((pt, idx) =>
        pt.isExcursion ? (
          <polygon
            key={idx}
            points={`${pt.x},${pt.y - 3.5} ${pt.x - 3.2},${pt.y + 2.5} ${pt.x + 3.2},${pt.y + 2.5}`}
            fill="var(--vb-danger)"
          />
        ) : (
          <circle
            key={idx}
            cx={pt.x}
            cy={pt.y}
            r={idx === coords.length - 1 ? 3 : 2}
            fill={idx === coords.length - 1 ? color : 'var(--vb-text-soft)'}
          />
        )
      )}
    </svg>
  );
}

export function MiniBarChart({
  values,
  labels,
}: {
  values: number[];
  labels?: string[];
}) {
  const safe = values.length > 0 ? values : [35, 55, 42, 78, 92];
  const max = Math.max(1, ...safe);

  return (
    <div className="flex flex-col items-end gap-1 select-none shrink-0" aria-hidden="true">
      <div className="flex items-end gap-1 h-10">
        {safe.slice(0, 5).map((val, idx) => {
          const h = Math.max(20, Math.round((val / max) * 100));
          const isLead = idx === safe.slice(0, 5).length - 1 || val === max;
          return (
            <div
              key={idx}
              className="w-2 rounded-t-md transition-all duration-200"
              style={{
                height: `${h}%`,
                background: isLead ? 'var(--vb-accent-gradient)' : 'var(--vb-accent-soft)',
              }}
            />
          );
        })}
      </div>
      {labels && labels.length > 0 && (
        <div className="flex items-center gap-1 text-[8px] font-medium" style={{ color: 'var(--vb-text-soft)' }}>
          {labels.slice(0, 5).map((l, idx) => (
            <span key={idx} className="w-2 text-center truncate">
              {l}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export function MiniRangeChart({
  values,
  labels,
}: {
  values: number[];
  labels?: string[];
}) {
  const safe = values.length > 0 ? values : [45, 70, 52, 84, 62, 74];
  const max = Math.max(1, ...safe);

  return (
    <div className="flex flex-col items-end gap-1 select-none shrink-0" aria-hidden="true">
      <div className="flex items-center gap-1.5 h-10">
        {safe.slice(0, 6).map((val, idx) => {
          const fillH = Math.max(24, Math.min(90, Math.round((val / max) * 85)));
          const offset = idx % 2 === 0 ? 4 : 10;
          return (
            <div
              key={idx}
              className="w-1.5 h-9 rounded-full relative overflow-hidden"
              style={{ backgroundColor: 'var(--vb-line)' }}
            >
              <div
                className="w-full rounded-full absolute left-0"
                style={{
                  top: `${offset}%`,
                  height: `${Math.min(100 - offset, fillH)}%`,
                  backgroundColor: idx % 2 === 0 ? 'var(--vb-accent-strong)' : 'var(--vb-text)',
                }}
              />
            </div>
          );
        })}
      </div>
      {labels && labels.length > 0 && (
        <div className="flex items-center gap-1.5 text-[8px] font-medium" style={{ color: 'var(--vb-text-soft)' }}>
          {labels.slice(0, 6).map((l, idx) => (
            <span key={idx} className="w-1.5 text-center truncate">
              {l}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export function MiniDotLineChart({ values }: { values: number[] }) {
  const safe = values.length >= 2 ? values.slice(0, 6) : [30, 58, 44, 72, 62, 88];
  const max = Math.max(1, ...safe);
  const min = Math.min(0, ...safe);
  const span = Math.max(1, max - min);

  const pts = safe.map((v, i) => {
    const x = 6 + (i / (safe.length - 1)) * 52;
    const y = 32 - ((v - min) / span) * 24;
    return { x, y };
  });

  const polyline = pts.map((p) => `${p.x},${p.y}`).join(' ');

  return (
    <svg viewBox="0 0 64 40" className="w-16 h-10 shrink-0 overflow-visible" aria-hidden="true">
      <polyline
        fill="none"
        stroke="var(--vb-accent)"
        strokeWidth="1.75"
        strokeDasharray="2 2.5"
        points={polyline}
      />
      {pts.map((p, idx) => (
        <circle
          key={idx}
          cx={p.x}
          cy={p.y}
          r={idx === pts.length - 1 ? 3.5 : 2.5}
          fill={idx === pts.length - 1 ? 'var(--vb-accent-strong)' : 'var(--vb-text)'}
        />
      ))}
    </svg>
  );
}

export function SegmentedGauge({
  valuePct,
  centerLabel,
  subLabel,
}: {
  valuePct: number;
  centerLabel: string;
  subLabel: string;
}) {
  const clamped = Math.max(0, Math.min(100, valuePct));
  const totalTicks = 28;
  const activeTicks = Math.round((clamped / 100) * totalTicks);
  const outerRingTicks = 28;
  const activeOuter = Math.max(0, Math.round(((clamped * 0.72) / 100) * outerRingTicks));

  return (
    <div className="relative w-44 h-44 mx-auto flex items-center justify-center">
      <svg viewBox="0 0 180 180" className="w-full h-full -rotate-90" aria-hidden="true">
        {Array.from({ length: totalTicks }).map((_, idx) => {
          const angle = (idx / totalTicks) * 2 * Math.PI;
          const x1 = 90 + Math.cos(angle) * 56;
          const y1 = 90 + Math.sin(angle) * 56;
          const x2 = 90 + Math.cos(angle) * 68;
          const y2 = 90 + Math.sin(angle) * 68;
          const filled = idx < activeTicks;
          return (
            <line
              key={`inner-${idx}`}
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke={filled ? 'var(--vb-text)' : 'var(--vb-line)'}
              strokeWidth="4.5"
              strokeLinecap="round"
            />
          );
        })}

        {Array.from({ length: outerRingTicks }).map((_, idx) => {
          const angle = (idx / outerRingTicks) * 2 * Math.PI;
          const x1 = 90 + Math.cos(angle) * 74;
          const y1 = 90 + Math.sin(angle) * 74;
          const x2 = 90 + Math.cos(angle) * 84;
          const y2 = 90 + Math.sin(angle) * 84;
          const filled = idx < activeOuter;
          return (
            <line
              key={`outer-${idx}`}
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke={filled ? 'var(--vb-accent)' : 'var(--vb-line)'}
              strokeWidth="4"
              strokeLinecap="round"
            />
          );
        })}
      </svg>

      <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-5">
        <span className="text-[24px] font-bold tracking-tight tabular-nums leading-none">
          {centerLabel}
        </span>
        <span
          className="text-[10px] font-medium mt-1 leading-tight max-w-[82px]"
          style={{ color: 'var(--vb-text-muted)' }}
        >
          {subLabel}
        </span>
      </div>
    </div>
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
        className="w-12 h-12 rounded-2xl flex items-center justify-center border"
        style={{
          backgroundColor: 'var(--vb-accent-soft)',
          borderColor: 'var(--vb-line-gold)',
          color: 'var(--vb-accent-strong)',
        }}
      >
        <Icon className="w-5 h-5" strokeWidth={1.65} />
      </div>
      <h3 className="text-lg font-bold tracking-tight">{title}</h3>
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
            <div className="vb-skeleton h-8 w-36 rounded" />
            <div className="vb-skeleton h-3 w-32 rounded" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        {[0, 1, 2].map((idx) => (
          <div key={idx} className="vb-card rounded-2xl p-6 space-y-4">
            <div className="vb-skeleton h-5 w-44 rounded" />
            <div className="vb-skeleton h-36 w-full rounded-xl" />
          </div>
        ))}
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
            transition={{ duration: 0.18 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/45 backdrop-blur-xs"
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 10 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            role="dialog"
            aria-modal="true"
            aria-label={title}
            className={`relative z-10 w-full ${maxWidthClass} rounded-3xl overflow-hidden my-auto border`}
            style={{
              backgroundColor: 'var(--vb-panel-solid)',
              borderColor: 'var(--vb-line-strong)',
              boxShadow: 'var(--vb-shell-shadow)',
              color: 'var(--vb-text)',
            }}
          >
            <div
              className="flex items-start justify-between gap-4 px-6 py-4 border-b"
              style={{ borderColor: 'var(--vb-line)' }}
            >
              <div>
                <h3 className="text-lg font-bold tracking-tight">{title}</h3>
                {subtitle && (
                  <p className="text-xs mt-0.5" style={{ color: 'var(--vb-text-muted)' }}>
                    {subtitle}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                className="w-8 h-8 rounded-full border flex items-center justify-center transition-colors cursor-pointer shrink-0 hover:opacity-80"
                style={{
                  borderColor: 'var(--vb-line-strong)',
                  backgroundColor: 'var(--vb-bg-elevated)',
                  color: 'var(--vb-text-muted)',
                }}
                aria-label="Close modal"
              >
                <X className="w-4 h-4" strokeWidth={1.75} />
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
    <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2.5 max-w-sm w-[calc(100vw-2rem)] sm:w-full pointer-events-none">
      <AnimatePresence>
        {toasts.map((toast) => {
          const Icon = iconMap[toast.tone];
          const toneStyle = PILL_STYLES[toast.tone];
          return (
            <motion.div
              key={toast.id}
              initial={{ opacity: 0, x: 24, scale: 0.96 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: 24, scale: 0.96 }}
              transition={{ duration: 0.2 }}
              className="pointer-events-auto rounded-2xl p-3.5 flex items-start gap-3 border shadow-lg"
              style={{
                backgroundColor: 'var(--vb-panel-solid)',
                borderColor: toneStyle.border,
                color: 'var(--vb-text)',
              }}
            >
              <Icon className="w-5 h-5 shrink-0 mt-0.5" style={{ color: toneStyle.color }} strokeWidth={1.75} />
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
                className="p-1 rounded-full hover:opacity-80 cursor-pointer"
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
