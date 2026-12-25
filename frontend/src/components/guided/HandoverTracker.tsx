import { Check, Clock, Lock, XCircle } from 'lucide-react';
import type { ProductionStockRequest, StoreMovement } from '../../types/domain';

interface HandoverStep {
  num: number;
  label: string;
  state: 'done' | 'current' | 'locked' | 'rejected';
  caption?: string;
}

export function ProductionRequestTracker({ req }: { req: ProductionStockRequest }) {
  const isSentBack = req.status === 'SENT_BACK_TO_PRODUCTION';
  const isRejected = req.status === 'REJECTED';
  const pastReview =
    req.status === 'APPROVED' ||
    req.status === 'PARTIALLY_FULFILLED' ||
    req.status === 'FULFILLED';
  const isFulfilled = req.status === 'FULFILLED';

  const steps: HandoverStep[] = [
    {
      num: 1,
      label: 'Production Requested',
      state: isSentBack ? 'current' : 'done',
      caption: isSentBack ? 'Fix & send again' : `${req.requestedKg} kg`,
    },
    {
      num: 2,
      label: 'Store Review',
      state: isRejected
        ? 'rejected'
        : req.status === 'PENDING_STORE_REVIEW'
          ? 'current'
          : pastReview
            ? 'done'
            : 'locked',
      caption: isRejected
        ? 'Closed'
        : req.status === 'PENDING_STORE_REVIEW'
          ? 'Waiting on Store'
          : pastReview
            ? `${req.approvedKg ?? req.requestedKg} kg OK`
            : 'Locked',
    },
    {
      num: 3,
      label: 'Store Issues Stock',
      state: isFulfilled
        ? 'done'
        : req.status === 'APPROVED' || req.status === 'PARTIALLY_FULFILLED'
          ? 'current'
          : 'locked',
      caption: isFulfilled
        ? `${req.issuedKg} kg issued`
        : pastReview
          ? `${req.issuedKg}/${req.approvedKg ?? req.requestedKg} kg`
          : 'Waiting approval',
    },
  ];

  return <TrackerStrip steps={steps} />;
}

export function MovementHandoverTracker({ mov }: { mov: StoreMovement }) {
  const isDone = mov.status === 'completed';
  const isRejected = mov.status === 'rejected';
  const destLabel =
    mov.movementType === 'STORE_TO_BUTCHERY' || mov.movementType === 'PRODUCTION_TO_BUTCHERY'
      ? 'Butchery Confirms'
      : mov.movementType === 'STORE_TO_ORDER'
        ? 'Customer Receipt'
        : mov.movementType === 'PRODUCTION_TO_STORE'
          ? 'Store Inspects'
          : 'Production Confirms';

  const steps: HandoverStep[] = [
    {
      num: 1,
      label:
        mov.movementType === 'PRODUCTION_TO_STORE'
          ? 'Production Returned'
          : 'Dispatched & Deducted',
      state: 'done',
      caption: `${mov.quantityKg} kg`,
    },
    {
      num: 2,
      label: destLabel,
      state: isRejected ? 'rejected' : isDone ? 'done' : 'current',
      caption: isRejected
        ? 'Rejected (restored)'
        : isDone
          ? mov.receivedByName ?? 'Confirmed'
          : 'Waiting confirmation',
    },
    {
      num: 3,
      label:
        mov.movementType === 'PRODUCTION_TO_STORE' && mov.lossKg && mov.lossKg > 0
          ? 'Stock / Loss Posted'
          : 'Destination Stock Updated',
      state: isDone ? 'done' : 'locked',
      caption: isDone
        ? mov.movementType === 'PRODUCTION_TO_STORE' && mov.lossKg && mov.lossKg > 0
          ? `${mov.usableKg ?? 0} kg OK · ${mov.lossKg} kg loss`
          : 'Completed'
        : 'Locked until confirmed',
    },
  ];

  return <TrackerStrip steps={steps} />;
}

function TrackerStrip({ steps }: { steps: HandoverStep[] }) {
  return (
    <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-3 gap-2">
      {steps.map((st) => {
        const cls =
          st.state === 'done'
            ? 'bg-emerald-50/90 border-emerald-200 text-emerald-900'
            : st.state === 'current'
              ? 'bg-amber-50/90 border-amber-300 text-amber-950'
              : st.state === 'rejected'
                ? 'bg-rose-50/90 border-rose-200 text-rose-900'
                : 'bg-slate-50/80 border-slate-200/80 text-slate-500';
        const Icon =
          st.state === 'done'
            ? Check
            : st.state === 'current'
              ? Clock
              : st.state === 'rejected'
                ? XCircle
                : Lock;
        return (
          <div
            key={st.num}
            className={`rounded-xl border px-2.5 py-2 flex items-center gap-2 ${cls}`}
          >
            <div className="w-5 h-5 rounded-full flex items-center justify-center bg-white/80 shrink-0 shadow-xs">
              <Icon className="w-3.5 h-3.5" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-bold leading-tight truncate">
                {st.num}. {st.label}
              </div>
              {st.caption && (
                <div className="text-[10px] opacity-85 truncate">{st.caption}</div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

