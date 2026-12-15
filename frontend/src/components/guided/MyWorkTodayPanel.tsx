import {
  ArrowRight,
  CheckCircle2,
  Circle,
  ClipboardCheck,
  Clock,
  Flag,
  Hourglass,
  Play,
  Sun,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useVictoriaStore } from '../../store/storeContext';
import { formatNairobiTime } from '../../utils/formatters';
import { VICTORIA_BRAND } from '../brand/brandConstants';
import { VictoriaCrest } from '../brand/VictoriaCrest';
import { StatusPill } from '../ui/MotionPrimitives';
import { FinishMyDayModal } from './FinishMyDayModal';
import { buildMyWorkToday, getNairobiTodayKey, type WorkTodayPlan } from './workTodayBuilder';

function useWorkTodayPlan(): WorkTodayPlan {
  const {
    role,
    products,
    stockBatches,
    purchaseOrders,
    grns,
    stockRequisitions,
    storeMovements,
    wastageAdjustments,
    approvals,
    processingRuns,
    supplierInvoices,
    cashTransactions,
    butcheryDailySales,
    orders,
    deliveries,
    customers,
    payments,
    mpesaC2bInbox,
    todayHandover,
    teamHandoversToday,
  } = useVictoriaStore();

  return useMemo(
    () =>
      buildMyWorkToday({
        role,
        products,
        stockBatches,
        purchaseOrders,
        grns,
        stockRequisitions,
        storeMovements,
        wastageAdjustments,
        approvals,
        processingRuns,
        supplierInvoices,
        cashTransactions,
        butcheryDailySales,
        orders,
        deliveries,
        customers,
        payments,
        mpesaC2bInbox,
        todayHandover,
        teamHandoversToday,
      }),
    [
      approvals,
      butcheryDailySales,
      cashTransactions,
      customers,
      deliveries,
      grns,
      mpesaC2bInbox,
      orders,
      payments,
      processingRuns,
      products,
      purchaseOrders,
      role,
      stockBatches,
      stockRequisitions,
      storeMovements,
      supplierInvoices,
      teamHandoversToday,
      todayHandover,
      wastageAdjustments,
    ]
  );
}

export function MyWorkTodayPanel() {
  const { roleMeta, openGuidedTask } = useVictoriaStore();
  const plan = useWorkTodayPlan();
  const [finishModalOpen, setFinishModalOpen] = useState(false);

  const progressPct =
    plan.totalCount > 0 ? Math.round((plan.doneCount / plan.totalCount) * 100) : 0;

  function triggerTask(
    module: WorkTodayPlan['doNow']['targetModule'],
    section: string,
    referenceId?: string
  ) {
    if (section === 'finish_day') {
      setFinishModalOpen(true);
      return;
    }
    if (module === 'dashboard' && (section === 'approvals_inbox' || section === 'team_handovers')) {
      const elId =
        section === 'team_handovers' ? 'dashboard-team-handovers' : 'dashboard-approvals';
      document.getElementById(elId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    openGuidedTask(module, section, referenceId);
  }

  return (
    <>
      <section
        className="vb-card-gold p-5 sm:p-6 space-y-5"
        aria-label="My Work Today"
      >
        {/* Header Row */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-3">
            <div
              className="w-12 h-12 rounded-2xl flex items-center justify-center shrink-0"
              style={{ background: 'var(--vb-accent-gradient)', color: '#ffffff' }}
            >
              <Sun className="w-6 h-6" />
            </div>
            <div>
              <p
                className="text-xs font-extrabold uppercase tracking-[0.14em]"
                style={{ color: 'var(--vb-accent-strong)' }}
              >
                My Work Today · {plan.todayLabel}
              </p>
              <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight mt-0.5">
                {plan.greeting}, {roleMeta.userName.split(' ')[0]}
              </h2>
              <p className="text-sm mt-0.5" style={{ color: 'var(--vb-text-muted)' }}>
                {plan.rolePlainTitle} · {roleMeta.branchName}
              </p>
            </div>
          </div>

          <div
            className="rounded-2xl px-4 py-3 border flex items-center gap-3 self-start sm:self-center"
            style={{
              backgroundColor: 'var(--vb-panel-solid)',
              borderColor: 'var(--vb-line-strong)',
            }}
          >
            <div>
              <p className="text-xs font-semibold" style={{ color: 'var(--vb-text-muted)' }}>
                Today&apos;s Progress
              </p>
              <p className="text-lg font-extrabold tabular-nums">
                {plan.doneCount} of {plan.totalCount} done
              </p>
            </div>
            <div className="w-20 h-3 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--vb-line)' }}>
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${progressPct}%`,
                  backgroundColor:
                    plan.doneCount === plan.totalCount ? 'var(--vb-success)' : 'var(--vb-accent)',
                }}
              />
            </div>
          </div>
        </div>

        {/* 1. DO NOW — impossible to miss */}
        <div
          className="rounded-2xl p-5 border-2 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4"
          style={{
            backgroundColor:
              plan.doNow.urgency === 'done'
                ? 'var(--vb-success-soft)'
                : 'var(--vb-accent-soft)',
            borderColor:
              plan.doNow.urgency === 'done' ? 'var(--vb-success)' : 'var(--vb-accent)',
          }}
        >
          <div className="space-y-1.5">
            <span
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-extrabold uppercase tracking-wider"
              style={{
                backgroundColor:
                  plan.doNow.urgency === 'done' ? 'var(--vb-success)' : 'var(--vb-accent)',
                color: '#ffffff',
              }}
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              Do Now
            </span>
            <h3 className="text-xl font-extrabold leading-snug" style={{ color: 'var(--vb-text)' }}>
              {plan.doNow.title}
            </h3>
            <p className="text-sm leading-relaxed max-w-2xl" style={{ color: 'var(--vb-text-muted)' }}>
              {plan.doNow.reason}
            </p>
          </div>

          <button
            type="button"
            onClick={() =>
              triggerTask(
                plan.doNow.targetModule,
                plan.doNow.targetSection,
                plan.doNow.referenceId
              )
            }
            className="vb-btn-primary px-6 py-4 text-base font-extrabold flex items-center justify-center gap-2.5 shrink-0 cursor-pointer"
          >
            <span>{plan.doNow.buttonLabel}</span>
            <ArrowRight className="w-5 h-5" />
          </button>
        </div>

        {/* 2. BEFORE YOU LEAVE + 3. WAITING */}
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {/* Before you leave checklist */}
          <div
            className="rounded-2xl p-4 sm:p-5 border space-y-3"
            style={{
              backgroundColor: 'var(--vb-panel-solid)',
              borderColor: 'var(--vb-line)',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-extrabold flex items-center gap-2">
                <ClipboardCheck className="w-5 h-5" style={{ color: 'var(--vb-accent)' }} />
                Before You Leave
              </h3>
              <StatusPill
                label={`${plan.doneCount} of ${plan.totalCount} done`}
                tone={plan.doneCount === plan.totalCount ? 'success' : 'gold'}
              />
            </div>

            <div className="space-y-2">
              {plan.checklist.map((item) => (
                <div
                  key={item.id}
                  className="rounded-xl px-3.5 py-3 border flex items-center justify-between gap-3"
                  style={{
                    backgroundColor: item.done ? 'var(--vb-success-soft)' : 'var(--vb-panel)',
                    borderColor: item.done
                      ? 'rgba(20, 122, 80, 0.28)'
                      : 'var(--vb-line-strong)',
                  }}
                >
                  <div className="flex items-start gap-3 min-w-0">
                    {item.done ? (
                      <CheckCircle2
                        className="w-5 h-5 shrink-0 mt-0.5"
                        style={{ color: 'var(--vb-success)' }}
                      />
                    ) : (
                      <Circle
                        className="w-5 h-5 shrink-0 mt-0.5"
                        style={{ color: 'var(--vb-text-soft)' }}
                      />
                    )}
                    <div className="min-w-0">
                      <p
                        className={`text-sm font-bold leading-snug ${
                          item.done ? 'line-through opacity-80' : ''
                        }`}
                      >
                        {item.label}
                      </p>
                      <p className="text-xs mt-0.5" style={{ color: 'var(--vb-text-muted)' }}>
                        {item.detail}
                      </p>
                    </div>
                  </div>

                  {!item.done && item.actionLabel && (
                    <button
                      type="button"
                      onClick={() => triggerTask(item.targetModule, item.targetSection)}
                      className="vb-btn-secondary px-3.5 py-2 text-xs font-bold shrink-0 cursor-pointer"
                    >
                      {item.actionLabel}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Waiting + End of Day stack */}
          <div className="space-y-4 flex flex-col justify-between">
            {/* Waiting panel */}
            <div
              className="rounded-2xl p-4 sm:p-5 border space-y-3 flex-1"
              style={{
                backgroundColor: 'var(--vb-panel-solid)',
                borderColor: 'var(--vb-line)',
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-extrabold flex items-center gap-2">
                  <Hourglass className="w-5 h-5" style={{ color: 'var(--vb-warning)' }} />
                  Waiting on Others
                </h3>
                <StatusPill
                  label={plan.waiting.length === 0 ? 'None held up' : `${plan.waiting.length} waiting`}
                  tone={plan.waiting.length === 0 ? 'success' : 'warning'}
                />
              </div>

              {plan.waiting.length === 0 ? (
                <div
                  className="rounded-xl p-4 text-sm font-medium border"
                  style={{
                    backgroundColor: 'var(--vb-success-soft)',
                    borderColor: 'rgba(20, 122, 80, 0.25)',
                    color: 'var(--vb-success)',
                  }}
                >
                  Nothing is held up right now. You are not waiting on anyone.
                </div>
              ) : (
                <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
                  {plan.waiting.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-xl p-3.5 border space-y-1.5"
                      style={{
                        backgroundColor:
                          item.tone === 'warning'
                            ? 'var(--vb-warning-soft)'
                            : 'var(--vb-panel)',
                        borderColor:
                          item.tone === 'warning'
                            ? 'rgba(154, 91, 0, 0.3)'
                            : 'var(--vb-line-strong)',
                      }}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-sm font-bold leading-snug">{item.title}</p>
                        <span
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold shrink-0"
                          style={{
                            backgroundColor: 'var(--vb-panel-solid)',
                            color: 'var(--vb-text-muted)',
                            border: '1px solid var(--vb-line-strong)',
                          }}
                        >
                          <Clock className="w-3 h-3" />
                          {item.waitedText}
                        </span>
                      </div>
                      <p className="text-xs font-bold" style={{ color: 'var(--vb-warning)' }}>
                        Held by: {item.waitingOn}
                      </p>
                      <p className="text-xs leading-relaxed" style={{ color: 'var(--vb-text-muted)' }}>
                        {item.message}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 4. END OF DAY */}
            <div
              className="rounded-2xl p-4 sm:p-5 border flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
              style={{
                backgroundColor: plan.endOfDay.isSubmittedToday
                  ? 'var(--vb-success-soft)'
                  : 'var(--vb-panel-solid)',
                borderColor: plan.endOfDay.isSubmittedToday
                  ? 'rgba(20, 122, 80, 0.35)'
                  : 'var(--vb-line-strong)',
              }}
            >
              <div className="space-y-1">
                <p className="text-sm font-extrabold flex items-center gap-2">
                  <Flag
                    className="w-4 h-4"
                    style={{
                      color: plan.endOfDay.isSubmittedToday
                        ? 'var(--vb-success)'
                        : 'var(--vb-accent)',
                    }}
                  />
                  End of Day · Hand over to {plan.endOfDay.handTo}
                </p>
                <p className="text-xs leading-relaxed" style={{ color: 'var(--vb-text-muted)' }}>
                  {plan.endOfDay.isSubmittedToday
                    ? plan.endOfDay.submittedAt
                      ? `Sent today at ${formatNairobiTime(plan.endOfDay.submittedAt)}. You can update it again if anything changes.`
                      : 'Sent today. You can update it again if anything changes.'
                    : plan.endOfDay.submitText}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFinishModalOpen(true)}
                className={`${
                  plan.endOfDay.isSubmittedToday ? 'vb-btn-secondary' : 'vb-btn-primary'
                } px-5 py-3 text-sm font-extrabold shrink-0 cursor-pointer`}
              >
                {plan.endOfDay.isSubmittedToday ? 'Update End of Day' : 'Finish my day'}
              </button>
            </div>
          </div>
        </div>
      </section>

      <FinishMyDayModal
        open={finishModalOpen}
        onClose={() => setFinishModalOpen(false)}
        plan={plan}
      />
    </>
  );
}

/**
 * Full-screen "My Work Today" cover shown on first login each day
 * until the staff member taps "Start my work".
 */
export function FirstLoginWorkOverlay({ enabledForRoles }: { enabledForRoles: string[] }) {
  const { role, roleMeta, liveUser, openGuidedTask } = useVictoriaStore();
  const plan = useWorkTodayPlan();
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);

  const isEnabledRole = enabledForRoles.includes(role);
  const todayKey = getNairobiTodayKey();
  const userKey = liveUser?.id ?? role;
  const storageKey = `vb_day_started:${userKey}:${todayKey}`;

  const alreadyStartedToday = (() => {
    if (dismissedKey === storageKey) return true;
    try {
      return localStorage.getItem(storageKey) === '1';
    } catch {
      return false;
    }
  })();

  if (!isEnabledRole || alreadyStartedToday) {
    return null;
  }

  function markStarted() {
    try {
      localStorage.setItem(storageKey, '1');
    } catch {
      // ignore storage errors
    }
    setDismissedKey(storageKey);
  }

  function handleStartAndOpenTask() {
    markStarted();
    if (plan.doNow.targetSection !== 'finish_day') {
      openGuidedTask(
        plan.doNow.targetModule,
        plan.doNow.targetSection,
        plan.doNow.referenceId
      );
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto p-4 sm:p-8 flex items-center justify-center"
      style={{ backgroundColor: 'var(--vb-backdrop)' }}
      role="dialog"
      aria-modal="true"
      aria-label="My Work Today — Start your shift"
    >
      <div className="vb-shell-frame rounded-3xl w-full max-w-3xl p-6 sm:p-8 space-y-6 my-auto">
        {/* Brand + Greeting */}
        <div className="flex items-center justify-between gap-4 border-b pb-4" style={{ borderColor: 'var(--vb-line)' }}>
          <div className="flex items-center gap-3.5">
            <VictoriaCrest size={52} />
            <div>
              <p
                className="text-xs font-extrabold uppercase tracking-[0.16em]"
                style={{ color: 'var(--vb-accent-strong)' }}
              >
                {VICTORIA_BRAND.legalName} · My Work Today
              </p>
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight mt-0.5">
                {plan.greeting}, {roleMeta.userName.split(' ')[0]}!
              </h1>
              <p className="text-sm" style={{ color: 'var(--vb-text-muted)' }}>
                {plan.todayLabel} · {plan.rolePlainTitle} ({roleMeta.branchName})
              </p>
            </div>
          </div>
          <StatusPill label={`${plan.doneCount} of ${plan.totalCount} done`} tone="gold" />
        </div>

        {/* Highlighted First Job */}
        <div
          className="rounded-2xl p-5 border-2 space-y-2"
          style={{
            backgroundColor: 'var(--vb-accent-soft)',
            borderColor: 'var(--vb-accent)',
          }}
        >
          <span
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-extrabold uppercase tracking-wider"
            style={{ backgroundColor: 'var(--vb-accent)', color: '#ffffff' }}
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            Start with this job first
          </span>
          <h2 className="text-xl sm:text-2xl font-extrabold leading-snug">{plan.doNow.title}</h2>
          <p className="text-sm sm:text-base leading-relaxed" style={{ color: 'var(--vb-text-muted)' }}>
            {plan.doNow.reason}
          </p>
        </div>

        {/* Quick Checklist Preview + Waiting */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div
            className="rounded-2xl p-4 border space-y-2.5"
            style={{ backgroundColor: 'var(--vb-panel)', borderColor: 'var(--vb-line)' }}
          >
            <p className="text-sm font-extrabold">Today&apos;s Checklist</p>
            <ul className="space-y-2">
              {plan.checklist.map((item) => (
                <li key={item.id} className="flex items-start gap-2.5 text-sm">
                  {item.done ? (
                    <CheckCircle2
                      className="w-4 h-4 shrink-0 mt-0.5"
                      style={{ color: 'var(--vb-success)' }}
                    />
                  ) : (
                    <Circle
                      className="w-4 h-4 shrink-0 mt-0.5"
                      style={{ color: 'var(--vb-text-soft)' }}
                    />
                  )}
                  <span className={item.done ? 'line-through opacity-75' : 'font-medium'}>
                    {item.label}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <div
            className="rounded-2xl p-4 border space-y-2.5"
            style={{ backgroundColor: 'var(--vb-panel)', borderColor: 'var(--vb-line)' }}
          >
            <p className="text-sm font-extrabold">
              Waiting on Others ({plan.waiting.length})
            </p>
            {plan.waiting.length === 0 ? (
              <p className="text-sm" style={{ color: 'var(--vb-success)' }}>
                Nothing is held up right now.
              </p>
            ) : (
              <ul className="space-y-2">
                {plan.waiting.slice(0, 4).map((w) => (
                  <li key={w.id} className="text-xs leading-snug">
                    <span className="font-bold">{w.waitingOn}:</span> {w.title}{' '}
                    <span style={{ color: 'var(--vb-text-soft)' }}>({w.waitedText})</span>
                  </li>
                ))}
              </ul>
            )}
            <div
              className="pt-2 border-t text-xs"
              style={{ borderColor: 'var(--vb-line)', color: 'var(--vb-text-muted)' }}
            >
              <strong>Before you leave:</strong> Tap <em>&ldquo;Finish my day&rdquo;</em> to send your
              summary to {plan.endOfDay.handTo}.
            </div>
          </div>
        </div>

        {/* Big Clear Start Buttons */}
        <div className="flex flex-col sm:flex-row gap-3 pt-1">
          <button
            type="button"
            onClick={markStarted}
            className="vb-btn-primary flex-1 py-4 px-6 text-lg font-extrabold flex items-center justify-center gap-2.5 cursor-pointer"
          >
            <Play className="w-5 h-5 fill-current" />
            <span>Start my work</span>
          </button>
          {plan.doNow.targetSection !== 'finish_day' && (
            <button
              type="button"
              onClick={handleStartAndOpenTask}
              className="vb-btn-secondary py-4 px-6 text-base font-bold flex items-center justify-center gap-2 cursor-pointer"
            >
              <span>Start &amp; {plan.doNow.buttonLabel}</span>
              <ArrowRight className="w-5 h-5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
