import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Clock,
  Flag,
  Hourglass,
  Play,
  Sparkles,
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
    productionRequests,
    storeMovements,
    wastageAdjustments,
    approvals,
    processingRuns,
    supplierInvoices,
    paymentVouchers,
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
        productionRequests,
        storeMovements,
        wastageAdjustments,
        approvals,
        processingRuns,
        supplierInvoices,
        paymentVouchers,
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
      paymentVouchers,
      payments,
      processingRuns,
      products,
      productionRequests,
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

/**
 * Super-premium compact Daily Task Reminder pinned at the top of every sub-page.
 * Uses the EXACT same `useWorkTodayPlan()` rules as `MyWorkTodayPanel` (red = not done, green = done).
 */
export function TopDailyTaskBar() {
  const { openGuidedTask } = useVictoriaStore();
  const plan = useWorkTodayPlan();
  const prefersReducedMotion = useReducedMotion();
  const [expanded, setExpanded] = useState(false);
  const [finishModalOpen, setFinishModalOpen] = useState(false);

  const allDone = plan.totalCount > 0 && plan.doneCount === plan.totalCount;
  const remainingCount = Math.max(0, plan.totalCount - plan.doneCount);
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
      openGuidedTask('dashboard', section, referenceId);
      return;
    }
    openGuidedTask(module, section, referenceId);
  }

  return (
    <>
      <section
        aria-label="Daily Task Reminder"
        className="vb-soft-glass-hero rounded-[22px] p-3.5 sm:p-4 space-y-3"
        style={{
          borderColor: allDone ? 'var(--vb-task-green-border)' : 'var(--vb-task-red-border)',
        }}
      >
        {/* Compact Summary Row */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <motion.div
              layout={!prefersReducedMotion}
              className="w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 shadow-xs"
              style={{
                background: allDone
                  ? 'linear-gradient(135deg, #147a50 0%, #0e5a3a 100%)'
                  : 'var(--vb-accent-gradient)',
                color: '#ffffff',
              }}
            >
              {allDone ? (
                <Sparkles className="w-5 h-5" />
              ) : (
                <ClipboardCheck className="w-5 h-5" />
              )}
            </motion.div>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className="text-[11px] font-extrabold uppercase tracking-[0.12em]"
                  style={{
                    color: allDone ? 'var(--vb-task-green-ink)' : 'var(--vb-task-red-ink)',
                  }}
                >
                  Today&apos;s Tasks · {plan.doneCount} of {plan.totalCount} done today
                </span>
                <span
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold"
                  style={{
                    backgroundColor: allDone ? 'var(--vb-task-green-bg)' : 'var(--vb-task-red-bg)',
                    color: allDone ? 'var(--vb-task-green-ink)' : 'var(--vb-task-red-ink)',
                    border: `1px solid ${allDone ? 'var(--vb-task-green-border)' : 'var(--vb-task-red-border)'}`,
                  }}
                >
                  {allDone
                    ? 'All done'
                    : `${remainingCount} left`}
                </span>
              </div>

              <p
                className="text-sm sm:text-[15px] font-extrabold leading-snug truncate mt-0.5"
                style={{ color: 'var(--vb-text)' }}
                title={plan.doNow.title}
              >
                {allDone ? plan.doNow.title : `Next: ${plan.doNow.title}`}
              </p>
            </div>
          </div>

          {/* Right Controls: Progress Bar + Primary Action + Expand */}
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <div className="hidden sm:flex items-center gap-2 pr-1">
              <div
                className="w-24 h-2.5 rounded-full overflow-hidden"
                style={{ backgroundColor: 'var(--vb-line)' }}
              >
                <motion.div
                  initial={false}
                  animate={{ width: `${progressPct}%` }}
                  transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.45, ease: 'easeOut' }}
                  className="h-full rounded-full"
                  style={{
                    backgroundColor: allDone ? 'var(--vb-success)' : 'var(--vb-accent)',
                  }}
                />
              </div>
              <span
                className="text-xs font-extrabold tabular-nums min-w-[34px] text-right"
                style={{ color: allDone ? 'var(--vb-task-green-ink)' : 'var(--vb-task-red-ink)' }}
              >
                {progressPct}%
              </span>
            </div>

            {!allDone && (
              <button
                type="button"
                onClick={() =>
                  triggerTask(
                    plan.doNow.targetModule,
                    plan.doNow.targetSection,
                    plan.doNow.referenceId
                  )
                }
                className="vb-btn-primary px-4 py-2 text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <span>{plan.doNow.buttonLabel}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            )}

            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              aria-expanded={expanded}
              className="vb-btn-secondary px-3.5 py-2 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <span>{expanded ? 'Hide list' : 'See all tasks'}</span>
              {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Always-Visible Red/Green Live Task Pills */}
        <div className="flex flex-wrap gap-2">
          {plan.checklist.map((item) => (
            <motion.button
              key={item.id}
              type="button"
              layout={!prefersReducedMotion}
              transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.28 }}
              onClick={() => triggerTask(item.targetModule, item.targetSection)}
              className={`px-3 py-1.5 rounded-full border text-xs font-bold inline-flex items-center gap-2 cursor-pointer transition-all hover:opacity-95 ${
                item.done ? 'vb-task-green' : 'vb-task-red'
              }`}
              title={item.detail}
            >
              <AnimatePresence mode="wait" initial={false}>
                {item.done ? (
                  <motion.span
                    key="done"
                    initial={prefersReducedMotion ? false : { scale: 0.55, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    exit={prefersReducedMotion ? undefined : { scale: 0.55, opacity: 0 }}
                    transition={{ type: 'spring', stiffness: 480, damping: 24 }}
                    className="inline-flex items-center"
                    style={{ color: 'var(--vb-task-green-ink)' }}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  </motion.span>
                ) : (
                  <motion.span
                    key="pending"
                    initial={prefersReducedMotion ? false : { scale: 0.55, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    exit={prefersReducedMotion ? undefined : { scale: 0.55, opacity: 0 }}
                    className="relative w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: 'var(--vb-accent)' }}
                  />
                )}
              </AnimatePresence>
              <span
                className={item.done ? 'line-through opacity-85' : ''}
                style={{
                  color: item.done ? 'var(--vb-task-green-ink)' : 'var(--vb-task-red-ink)',
                }}
              >
                {item.label}
              </span>
            </motion.button>
          ))}
        </div>

        {/* Expandable Detailed Checklist + Finish My Day Bar */}
        <AnimatePresence initial={false}>
          {expanded && (
            <motion.div
              initial={prefersReducedMotion ? false : { height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={prefersReducedMotion ? undefined : { height: 0, opacity: 0 }}
              transition={{ duration: 0.22 }}
              className="overflow-hidden"
            >
              <div
                className="pt-3 mt-1 border-t grid grid-cols-1 md:grid-cols-2 gap-2.5"
                style={{ borderColor: 'var(--vb-line)' }}
              >
                {plan.checklist.map((item) => (
                  <div
                    key={item.id}
                    className={`rounded-2xl px-3.5 py-2.5 border flex items-center justify-between gap-2.5 ${
                      item.done ? 'vb-task-green' : 'vb-task-red'
                    }`}
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      {item.done ? (
                        <CheckCircle2
                          className="w-4 h-4 shrink-0 mt-0.5"
                          style={{ color: 'var(--vb-task-green-ink)' }}
                        />
                      ) : (
                        <AlertCircle
                          className="w-4 h-4 shrink-0 mt-0.5"
                          style={{ color: 'var(--vb-task-red-ink)' }}
                        />
                      )}
                      <div className="min-w-0">
                        <p
                          className={`text-xs sm:text-sm font-bold leading-snug ${
                            item.done ? 'line-through opacity-80' : ''
                          }`}
                        >
                          {item.label}
                        </p>
                        <p className="text-[11px] mt-0.5" style={{ color: 'var(--vb-text-muted)' }}>
                          {item.detail}
                        </p>
                      </div>
                    </div>
                    {!item.done && item.actionLabel && (
                      <button
                        type="button"
                        onClick={() => triggerTask(item.targetModule, item.targetSection)}
                        className="vb-btn-primary px-3 py-1.5 text-[11px] font-bold shrink-0 cursor-pointer"
                      >
                        {item.actionLabel}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </section>

      <FinishMyDayModal
        open={finishModalOpen}
        onClose={() => setFinishModalOpen(false)}
        plan={plan}
      />
    </>
  );
}

export function MyWorkTodayPanel() {
  const { roleMeta, openGuidedTask } = useVictoriaStore();
  const plan = useWorkTodayPlan();
  const prefersReducedMotion = useReducedMotion();
  const [finishModalOpen, setFinishModalOpen] = useState(false);

  const allDone = plan.totalCount > 0 && plan.doneCount === plan.totalCount;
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
        className="vb-soft-glass-hero rounded-[26px] p-5 sm:p-6 space-y-5"
        aria-label="My Work Today"
      >
        {/* Header Row + Animated Progress Card */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div
              className="w-13 h-13 rounded-2xl flex items-center justify-center shrink-0 shadow-sm"
              style={{
                background: allDone
                  ? 'linear-gradient(135deg, #147a50 0%, #0d5c3b 100%)'
                  : 'var(--vb-accent-gradient)',
                color: '#ffffff',
              }}
            >
              {allDone ? <Sparkles className="w-6 h-6" /> : <Sun className="w-6 h-6" />}
            </div>
            <div>
              <p
                className="text-xs font-extrabold uppercase tracking-[0.15em]"
                style={{
                  color: allDone ? 'var(--vb-task-green-ink)' : 'var(--vb-task-red-ink)',
                }}
              >
                My Work Today · {plan.todayLabel}
              </p>
              <h2
                className="text-xl sm:text-2xl font-extrabold tracking-tight mt-0.5"
                style={{ color: 'var(--vb-text)' }}
              >
                {plan.greeting}, {roleMeta.userName.split(' ')[0]}
              </h2>
              <p className="text-sm mt-0.5 font-medium" style={{ color: 'var(--vb-text-muted)' }}>
                {plan.rolePlainTitle} · {roleMeta.branchName}
              </p>
            </div>
          </div>

          {/* Super-Clear Segmented Daily Progress Indicator */}
          <div
            className="vb-soft-glass rounded-2xl px-4 py-3.5 flex flex-col gap-2 min-w-[230px] self-start md:self-center"
            style={{
              borderColor: allDone ? 'var(--vb-task-green-border)' : 'var(--vb-task-red-border)',
            }}
          >
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-bold" style={{ color: 'var(--vb-text-muted)' }}>
                Today&apos;s Progress
              </span>
              <span
                className="text-xs font-extrabold tabular-nums px-2 py-0.5 rounded-full"
                style={{
                  backgroundColor: allDone ? 'var(--vb-task-green-bg)' : 'var(--vb-task-red-bg)',
                  color: allDone ? 'var(--vb-task-green-ink)' : 'var(--vb-task-red-ink)',
                }}
              >
                {progressPct}%
              </span>
            </div>
            <p className="text-lg font-extrabold tabular-nums leading-none" style={{ color: 'var(--vb-text)' }}>
              {plan.doneCount} of {plan.totalCount} done today
            </p>
            <div className="flex items-center gap-1.5 pt-0.5" aria-hidden="true">
              {plan.checklist.map((item) => (
                <motion.div
                  key={item.id}
                  layout={!prefersReducedMotion}
                  transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.35 }}
                  className="h-2.5 flex-1 rounded-full"
                  style={{
                    backgroundColor: item.done ? 'var(--vb-success)' : 'var(--vb-accent)',
                    opacity: item.done ? 1 : 0.38,
                  }}
                />
              ))}
            </div>
          </div>
        </div>

        {/* 1. DO NOW — Unmissable Next Task */}
        <motion.div
          layout={!prefersReducedMotion}
          transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.3 }}
          className="rounded-2xl p-5 border-2 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4"
          style={{
            backgroundColor:
              plan.doNow.urgency === 'done'
                ? 'var(--vb-task-green-bg)'
                : 'var(--vb-task-red-bg)',
            borderColor:
              plan.doNow.urgency === 'done' ? 'var(--vb-success)' : 'var(--vb-accent)',
          }}
        >
          <div className="space-y-1.5">
            <span
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-extrabold uppercase tracking-wider shadow-xs"
              style={{
                backgroundColor:
                  plan.doNow.urgency === 'done' ? 'var(--vb-success)' : 'var(--vb-accent)',
                color: '#ffffff',
              }}
            >
              {plan.doNow.urgency === 'done' ? (
                <CheckCircle2 className="w-3.5 h-3.5" />
              ) : (
                <Play className="w-3.5 h-3.5 fill-current" />
              )}
              {plan.doNow.urgency === 'done' ? 'All Clear' : 'Do Now'}
            </span>
            <h3 className="text-xl font-extrabold leading-snug" style={{ color: 'var(--vb-text)' }}>
              {plan.doNow.title}
            </h3>
            <p className="text-sm sm:text-[15px] leading-relaxed max-w-2xl" style={{ color: 'var(--vb-text-muted)' }}>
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
        </motion.div>

        {/* 2. BEFORE YOU LEAVE (Red = Not Done -> Green = Done) + 3. WAITING */}
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {/* Before you leave checklist */}
          <div className="vb-soft-glass rounded-2xl p-4 sm:p-5 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-extrabold flex items-center gap-2" style={{ color: 'var(--vb-text)' }}>
                  <ClipboardCheck className="w-5 h-5" style={{ color: 'var(--vb-accent)' }} />
                  Before You Leave
                </h3>
                <p className="text-xs mt-0.5" style={{ color: 'var(--vb-text-muted)' }}>
                  Red = still to do · Turns green automatically once done.
                </p>
              </div>
              <StatusPill
                label={`${plan.doneCount} of ${plan.totalCount} done`}
                tone={allDone ? 'success' : 'danger'}
              />
            </div>

            <div className="space-y-2.5">
              {plan.checklist.map((item) => (
                <motion.div
                  key={item.id}
                  layout={!prefersReducedMotion}
                  transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.3, ease: 'easeOut' }}
                  className={`rounded-2xl px-4 py-3.5 border-2 flex items-center justify-between gap-3 ${
                    item.done ? 'vb-task-green' : 'vb-task-red'
                  }`}
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <AnimatePresence mode="wait" initial={false}>
                      {item.done ? (
                        <motion.div
                          key="done-icon"
                          initial={prefersReducedMotion ? false : { scale: 0.45, rotate: -20, opacity: 0 }}
                          animate={{ scale: 1, rotate: 0, opacity: 1 }}
                          exit={prefersReducedMotion ? undefined : { scale: 0.5, opacity: 0 }}
                          transition={{ type: 'spring', stiffness: 460, damping: 22 }}
                          className="w-7 h-7 rounded-full flex items-center justify-center shrink-0 mt-0.5"
                          style={{ backgroundColor: 'var(--vb-success)', color: '#ffffff' }}
                        >
                          <CheckCircle2 className="w-4 h-4" />
                        </motion.div>
                      ) : (
                        <motion.div
                          key="todo-icon"
                          initial={prefersReducedMotion ? false : { scale: 0.7, opacity: 0 }}
                          animate={{ scale: 1, opacity: 1 }}
                          exit={prefersReducedMotion ? undefined : { scale: 0.5, opacity: 0 }}
                          className="w-7 h-7 rounded-full flex items-center justify-center shrink-0 mt-0.5"
                          style={{ backgroundColor: 'var(--vb-accent)', color: '#ffffff' }}
                        >
                          <AlertCircle className="w-4 h-4" />
                        </motion.div>
                      )}
                    </AnimatePresence>

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p
                          className={`text-sm sm:text-[15px] font-extrabold leading-snug ${
                            item.done ? 'line-through opacity-80' : ''
                          }`}
                          style={{ color: 'var(--vb-text)' }}
                        >
                          {item.label}
                        </p>
                        <span
                          className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full"
                          style={{
                            backgroundColor: item.done ? 'var(--vb-success)' : 'var(--vb-accent)',
                            color: '#ffffff',
                          }}
                        >
                          {item.done ? 'Done' : 'To do'}
                        </span>
                      </div>
                      <p className="text-xs sm:text-[13px] mt-0.5 font-medium" style={{ color: 'var(--vb-text-muted)' }}>
                        {item.detail}
                      </p>
                    </div>
                  </div>

                  {!item.done && item.actionLabel && (
                    <button
                      type="button"
                      onClick={() => triggerTask(item.targetModule, item.targetSection)}
                      className="vb-btn-primary px-4 py-2 text-xs font-extrabold shrink-0 cursor-pointer"
                    >
                      {item.actionLabel}
                    </button>
                  )}
                </motion.div>
              ))}
            </div>
          </div>

          {/* Waiting + End of Day stack */}
          <div className="space-y-4 flex flex-col justify-between">
            {/* Waiting panel */}
            <div className="vb-soft-glass rounded-2xl p-4 sm:p-5 space-y-3 flex-1">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-extrabold flex items-center gap-2" style={{ color: 'var(--vb-text)' }}>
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
                  className="rounded-xl p-4 text-sm font-semibold border"
                  style={{
                    backgroundColor: 'var(--vb-task-green-bg)',
                    borderColor: 'var(--vb-task-green-border)',
                    color: 'var(--vb-task-green-ink)',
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
                            : 'var(--vb-panel-solid)',
                        borderColor:
                          item.tone === 'warning'
                            ? 'rgba(154, 91, 0, 0.32)'
                            : 'var(--vb-line-strong)',
                      }}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-sm font-bold leading-snug" style={{ color: 'var(--vb-text)' }}>
                          {item.title}
                        </p>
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
                      <p className="text-xs font-extrabold" style={{ color: 'var(--vb-warning)' }}>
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
              className="vb-soft-glass rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
              style={{
                backgroundColor: plan.endOfDay.isSubmittedToday
                  ? 'var(--vb-task-green-bg)'
                  : undefined,
                borderColor: plan.endOfDay.isSubmittedToday
                  ? 'var(--vb-task-green-border)'
                  : 'var(--vb-glass-border)',
              }}
            >
              <div className="space-y-1">
                <p className="text-sm font-extrabold flex items-center gap-2" style={{ color: 'var(--vb-text)' }}>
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
                <p className="text-xs sm:text-[13px] leading-relaxed" style={{ color: 'var(--vb-text-muted)' }}>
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
      style={{ backgroundColor: 'rgba(20, 12, 14, 0.62)', backdropFilter: 'blur(8px)' }}
      role="dialog"
      aria-modal="true"
      aria-label="My Work Today — Start your shift"
    >
      <div className="vb-soft-glass-hero rounded-3xl w-full max-w-3xl p-6 sm:p-8 space-y-6 my-auto">
        {/* Brand + Greeting */}
        <div className="flex items-center justify-between gap-4 border-b pb-4" style={{ borderColor: 'var(--vb-line)' }}>
          <div className="flex items-center gap-3.5">
            <VictoriaCrest size={52} />
            <div>
              <p
                className="text-xs font-extrabold uppercase tracking-[0.16em]"
                style={{ color: 'var(--vb-task-red-ink)' }}
              >
                {VICTORIA_BRAND.legalName} · My Work Today
              </p>
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight mt-0.5" style={{ color: 'var(--vb-text)' }}>
                {plan.greeting}, {roleMeta.userName.split(' ')[0]}!
              </h1>
              <p className="text-sm font-medium" style={{ color: 'var(--vb-text-muted)' }}>
                {plan.todayLabel} · {plan.rolePlainTitle} ({roleMeta.branchName})
              </p>
            </div>
          </div>
          <StatusPill
            label={`${plan.doneCount} of ${plan.totalCount} done today`}
            tone={plan.doneCount === plan.totalCount ? 'success' : 'danger'}
          />
        </div>

        {/* Highlighted First Job */}
        <div
          className="rounded-2xl p-5 border-2 space-y-2"
          style={{
            backgroundColor: plan.doNow.urgency === 'done' ? 'var(--vb-task-green-bg)' : 'var(--vb-task-red-bg)',
            borderColor: plan.doNow.urgency === 'done' ? 'var(--vb-success)' : 'var(--vb-accent)',
          }}
        >
          <span
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-extrabold uppercase tracking-wider"
            style={{
              backgroundColor: plan.doNow.urgency === 'done' ? 'var(--vb-success)' : 'var(--vb-accent)',
              color: '#ffffff',
            }}
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            Start with this job first
          </span>
          <h2 className="text-xl sm:text-2xl font-extrabold leading-snug" style={{ color: 'var(--vb-text)' }}>
            {plan.doNow.title}
          </h2>
          <p className="text-sm sm:text-base leading-relaxed" style={{ color: 'var(--vb-text-muted)' }}>
            {plan.doNow.reason}
          </p>
        </div>

        {/* Quick Checklist Preview + Waiting */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="vb-soft-glass rounded-2xl p-4 space-y-2.5">
            <p className="text-sm font-extrabold" style={{ color: 'var(--vb-text)' }}>
              Today&apos;s Checklist (Red = To Do, Green = Done)
            </p>
            <ul className="space-y-2">
              {plan.checklist.map((item) => (
                <li
                  key={item.id}
                  className={`flex items-start gap-2.5 text-sm px-2.5 py-2 rounded-xl border ${
                    item.done ? 'vb-task-green' : 'vb-task-red'
                  }`}
                >
                  {item.done ? (
                    <CheckCircle2
                      className="w-4 h-4 shrink-0 mt-0.5"
                      style={{ color: 'var(--vb-task-green-ink)' }}
                    />
                  ) : (
                    <AlertCircle
                      className="w-4 h-4 shrink-0 mt-0.5"
                      style={{ color: 'var(--vb-task-red-ink)' }}
                    />
                  )}
                  <span className={item.done ? 'line-through opacity-80 font-medium' : 'font-bold'}>
                    {item.label}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <div className="vb-soft-glass rounded-2xl p-4 space-y-2.5">
            <p className="text-sm font-extrabold" style={{ color: 'var(--vb-text)' }}>
              Waiting on Others ({plan.waiting.length})
            </p>
            {plan.waiting.length === 0 ? (
              <p className="text-sm font-semibold" style={{ color: 'var(--vb-task-green-ink)' }}>
                Nothing is held up right now.
              </p>
            ) : (
              <ul className="space-y-2">
                {plan.waiting.slice(0, 4).map((w) => (
                  <li key={w.id} className="text-xs leading-snug" style={{ color: 'var(--vb-text)' }}>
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
