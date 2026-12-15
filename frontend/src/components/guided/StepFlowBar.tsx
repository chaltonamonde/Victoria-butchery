import { ArrowRight, CheckCircle2, Clock, Lock } from 'lucide-react';

export type GuidedStepStatus = 'done' | 'current' | 'next' | 'locked';

export interface GuidedStepItem {
  stepNumber: number;
  title: string;
  description: string;
  status: GuidedStepStatus;
  statusNote?: string;
  lockReason?: string;
  actionLabel?: string;
  onAction?: () => void;
}

export function StepFlowBar({
  heading,
  subheading,
  steps,
}: {
  heading: string;
  subheading?: string;
  steps: GuidedStepItem[];
}) {
  return (
    <section
      className="vb-card p-5 space-y-4"
      aria-label={heading}
    >
      <div>
        <h2 className="text-lg font-extrabold tracking-tight" style={{ color: 'var(--vb-text)' }}>
          {heading}
        </h2>
        {subheading && (
          <p className="text-sm mt-0.5" style={{ color: 'var(--vb-text-muted)' }}>
            {subheading}
          </p>
        )}
      </div>

      <div
        className={`grid grid-cols-1 gap-3 ${
          steps.length <= 4
            ? 'md:grid-cols-2 xl:grid-cols-4'
            : 'md:grid-cols-2 lg:grid-cols-3'
        }`}
      >
        {steps.map((step) => {
          const isCurrent = step.status === 'current';
          const isDone = step.status === 'done';
          const isLocked = step.status === 'locked';

          const badgeText = isDone
            ? 'Done'
            : isCurrent
              ? 'You are here'
              : isLocked
                ? 'Locked'
                : 'Next';

          const borderColor = isCurrent
            ? 'var(--vb-accent)'
            : isDone
              ? 'rgba(20, 122, 80, 0.35)'
              : 'var(--vb-line-strong)';

          const bgColor = isCurrent
            ? 'var(--vb-accent-soft)'
            : isDone
              ? 'var(--vb-success-soft)'
              : 'var(--vb-panel-solid)';

          return (
            <div
              key={step.stepNumber}
              className="rounded-2xl p-4 border-2 flex flex-col justify-between gap-3 transition-all"
              style={{
                borderColor,
                backgroundColor: bgColor,
                opacity: isLocked ? 0.85 : 1,
              }}
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="w-8 h-8 rounded-full flex items-center justify-center text-sm font-extrabold shrink-0"
                    style={{
                      backgroundColor: isCurrent
                        ? 'var(--vb-accent)'
                        : isDone
                          ? 'var(--vb-success)'
                          : 'var(--vb-bg-elevated)',
                      color: isCurrent || isDone ? '#ffffff' : 'var(--vb-text)',
                      border:
                        isCurrent || isDone ? 'none' : '1px solid var(--vb-line-strong)',
                    }}
                  >
                    {isDone ? (
                      <CheckCircle2 className="w-5 h-5" />
                    ) : isLocked ? (
                      <Lock className="w-4 h-4" />
                    ) : (
                      step.stepNumber
                    )}
                  </span>

                  <span
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold"
                    style={{
                      backgroundColor: isCurrent
                        ? 'var(--vb-accent)'
                        : isDone
                          ? 'var(--vb-success)'
                          : isLocked
                            ? 'var(--vb-bg-elevated)'
                            : 'var(--vb-info-soft)',
                      color:
                        isCurrent || isDone
                          ? '#ffffff'
                          : isLocked
                            ? 'var(--vb-text-muted)'
                            : 'var(--vb-info)',
                    }}
                  >
                    {isLocked && <Lock className="w-3 h-3" />}
                    {badgeText}
                  </span>
                </div>

                <div>
                  <p className="text-base font-bold leading-snug" style={{ color: 'var(--vb-text)' }}>
                    Step {step.stepNumber}: {step.title}
                  </p>
                  <p className="text-xs mt-1 leading-relaxed" style={{ color: 'var(--vb-text-muted)' }}>
                    {step.description}
                  </p>
                </div>

                {step.statusNote && (
                  <p
                    className="text-xs font-semibold flex items-center gap-1.5"
                    style={{
                      color: isDone
                        ? 'var(--vb-success)'
                        : isCurrent
                          ? 'var(--vb-accent-strong)'
                          : 'var(--vb-text-muted)',
                    }}
                  >
                    <Clock className="w-3.5 h-3.5 shrink-0" />
                    <span>{step.statusNote}</span>
                  </p>
                )}

                {isLocked && step.lockReason && (
                  <div
                    className="rounded-xl px-3 py-2 text-xs leading-snug border flex items-start gap-2"
                    style={{
                      backgroundColor: 'var(--vb-bg-elevated)',
                      borderColor: 'var(--vb-line-strong)',
                      color: 'var(--vb-text-muted)',
                    }}
                  >
                    <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{step.lockReason}</span>
                  </div>
                )}
              </div>

              {!isLocked && step.actionLabel && step.onAction && (
                <button
                  type="button"
                  onClick={step.onAction}
                  className={`${
                    isCurrent ? 'vb-btn-primary' : 'vb-btn-secondary'
                  } w-full py-2.5 px-4 text-sm font-bold flex items-center justify-center gap-2 cursor-pointer`}
                >
                  <span>{step.actionLabel}</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

