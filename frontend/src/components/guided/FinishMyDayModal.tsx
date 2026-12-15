import { AlertTriangle, CalendarArrowUp, CheckCircle2, Send } from 'lucide-react';
import { useState } from 'react';
import { useVictoriaStore } from '../../store/storeContext';
import { ModalShell } from '../ui/MotionPrimitives';
import type { WorkTodayPlan } from './workTodayBuilder';

const QUICK_UNFINISHED_REASONS = [
  'Supplier truck did not arrive today',
  'Waiting for Procurement or Finance approval',
  'Production did not finish cutting today',
  'Will finish first thing tomorrow morning',
];

export function FinishMyDayModal({
  open,
  onClose,
  plan,
}: {
  open: boolean;
  onClose: () => void;
  plan: WorkTodayPlan;
}) {
  const { submitShiftHandover } = useVictoriaStore();
  const [unfinishedReason, setUnfinishedReason] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Exclude the "Send End-of-Day summary" item itself when listing work done/unfinished
  const workItems = plan.checklist.filter((c) => !c.id.endsWith('_finish_day'));
  const doneItems = workItems.filter((c) => c.done).map((c) => c.label);
  const unfinishedItems = workItems.filter((c) => !c.done).map((c) => c.label);
  const carryToTomorrow =
    plan.endOfDay.carryToTomorrow.length > 0
      ? plan.endOfDay.carryToTomorrow
      : unfinishedItems;

  const needsReason = unfinishedItems.length > 0;

  async function handleSubmit() {
    setError(null);
    if (needsReason && unfinishedReason.trim().length < 5) {
      setError(
        'Please pick or write a short reason (at least 5 letters) so your Manager knows why some tasks are not finished yet.'
      );
      return;
    }
    setBusy(true);
    try {
      const res = await submitShiftHandover({
        doneItems,
        unfinishedItems,
        carryToTomorrow,
        unfinishedReason: needsReason ? unfinishedReason.trim() : undefined,
        notes: notes.trim() || undefined,
      });
      if (!res.ok) {
        setError(res.message);
        return;
      }
      setUnfinishedReason('');
      setNotes('');
      onClose();
    } finally {
      setBusy(false);
    }
  }

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title="Finish My Day"
      subtitle={`Your summary will be sent straight to ${plan.endOfDay.handTo}.`}
      maxWidthClass="max-w-xl"
    >
      <div className="space-y-5">
        {/* 1. Done today */}
        <div
          className="rounded-2xl p-4 border space-y-2"
          style={{
            backgroundColor: 'var(--vb-success-soft)',
            borderColor: 'rgba(20, 122, 80, 0.28)',
          }}
        >
          <p className="text-sm font-extrabold flex items-center gap-2" style={{ color: 'var(--vb-success)' }}>
            <CheckCircle2 className="w-5 h-5" />
            Done today ({doneItems.length})
          </p>
          {doneItems.length === 0 ? (
            <p className="text-sm" style={{ color: 'var(--vb-text-muted)' }}>
              No jobs marked done yet today.
            </p>
          ) : (
            <ul className="space-y-1.5 text-sm font-medium" style={{ color: 'var(--vb-text)' }}>
              {doneItems.map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--vb-success)' }} />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* 2. Missing / Not finished yet */}
        <div
          className="rounded-2xl p-4 border space-y-2"
          style={{
            backgroundColor: needsReason ? 'var(--vb-warning-soft)' : 'var(--vb-panel)',
            borderColor: needsReason ? 'rgba(154, 91, 0, 0.35)' : 'var(--vb-line)',
          }}
        >
          <p
            className="text-sm font-extrabold flex items-center gap-2"
            style={{ color: needsReason ? 'var(--vb-warning)' : 'var(--vb-success)' }}
          >
            <AlertTriangle className="w-5 h-5" />
            {needsReason ? `Not finished yet (${unfinishedItems.length})` : 'Nothing missing today!'}
          </p>
          {needsReason ? (
            <ul className="space-y-1.5 text-sm font-medium" style={{ color: 'var(--vb-text)' }}>
              {unfinishedItems.map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <span className="font-bold" style={{ color: 'var(--vb-warning)' }}>•</span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm" style={{ color: 'var(--vb-text-muted)' }}>
              Well done! All your Store work for today is complete.
            </p>
          )}
        </div>

        {/* 3. Carries to tomorrow */}
        {carryToTomorrow.length > 0 && (
          <div
            className="rounded-2xl p-4 border space-y-2"
            style={{
              backgroundColor: 'var(--vb-panel)',
              borderColor: 'var(--vb-line-strong)',
            }}
          >
            <p className="text-sm font-extrabold flex items-center gap-2" style={{ color: 'var(--vb-text)' }}>
              <CalendarArrowUp className="w-5 h-5" style={{ color: 'var(--vb-accent)' }} />
              Moves to tomorrow ({carryToTomorrow.length})
            </p>
            <ul className="space-y-1 text-sm" style={{ color: 'var(--vb-text-muted)' }}>
              {carryToTomorrow.map((item) => (
                <li key={item}>• {item}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Required reason when unfinished */}
        {needsReason && (
          <div className="space-y-2.5">
            <label className="block text-sm font-bold" style={{ color: 'var(--vb-text)' }}>
              Why is some work not finished today? <span style={{ color: 'var(--vb-danger)' }}>*</span>
            </label>
            <p className="text-xs" style={{ color: 'var(--vb-text-muted)' }}>
              Tap a quick reason below or type your own words. Your Manager will see this.
            </p>
            <div className="flex flex-wrap gap-2">
              {QUICK_UNFINISHED_REASONS.map((quick) => (
                <button
                  key={quick}
                  type="button"
                  onClick={() => {
                    setUnfinishedReason(quick);
                    setError(null);
                  }}
                  className="px-3 py-2 rounded-xl text-xs font-semibold border cursor-pointer transition-colors"
                  style={{
                    backgroundColor:
                      unfinishedReason === quick ? 'var(--vb-accent-soft)' : 'var(--vb-panel-solid)',
                    borderColor:
                      unfinishedReason === quick ? 'var(--vb-accent)' : 'var(--vb-line-strong)',
                    color: unfinishedReason === quick ? 'var(--vb-accent-strong)' : 'var(--vb-text)',
                  }}
                >
                  {quick}
                </button>
              ))}
            </div>
            <textarea
              rows={3}
              value={unfinishedReason}
              onChange={(e) => {
                setUnfinishedReason(e.target.value);
                if (error) setError(null);
              }}
              placeholder="Write why it could not be finished today..."
              className="vb-input w-full rounded-2xl px-4 py-3 text-sm"
            />
          </div>
        )}

        {/* Optional note */}
        <div className="space-y-1.5">
          <label className="block text-sm font-bold" style={{ color: 'var(--vb-text)' }}>
            Extra note for {plan.endOfDay.handTo} (optional)
          </label>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="e.g. Chiller 1 cleaned and locked at 5:30 PM"
            className="vb-input w-full rounded-2xl px-4 py-3 text-sm"
          />
        </div>

        {error && (
          <div
            className="rounded-2xl px-4 py-3 text-sm font-semibold border"
            style={{
              backgroundColor: 'var(--vb-danger-soft)',
              borderColor: 'rgba(196, 22, 36, 0.35)',
              color: 'var(--vb-danger)',
            }}
          >
            {error}
          </div>
        )}

        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 pt-2">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="vb-btn-secondary px-5 py-3 text-sm font-bold cursor-pointer"
          >
            Not yet — go back
          </button>
          <button
            type="button"
            onClick={() => void handleSubmit()}
            disabled={busy}
            className="vb-btn-primary px-6 py-3 text-base font-bold flex items-center justify-center gap-2 cursor-pointer"
          >
            <Send className="w-4 h-4" />
            <span>{busy ? 'Sending to Manager...' : 'Send to Manager & Finish My Day'}</span>
          </button>
        </div>
      </div>
    </ModalShell>
  );
}

