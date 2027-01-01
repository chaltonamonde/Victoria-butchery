import {
  AlertTriangle,
  Check,
  Clock,
  Lock,
  MessageSquare,
  RotateCcw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  buildLpoProgressSteps,
  LPO_PLAIN_LABELS,
  resolveLpoStatus,
  rolePlainLabel,
} from '../../lib/purchasingWorkflow';
import type { PurchaseOrder, StockRequisition, SupplierInvoice } from '../../types/domain';
import { formatKes, formatNairobiTime } from '../../utils/formatters';

interface PurchasingProgressTrackerProps {
  po: PurchaseOrder;
  linkedReq?: StockRequisition;
  poInvoices?: SupplierInvoice[];
  compact?: boolean;
}

export function PurchasingProgressTracker({
  po,
  linkedReq,
  poInvoices = [],
  compact = false,
}: PurchasingProgressTrackerProps) {
  const wf = resolveLpoStatus(po);
  const steps = buildLpoProgressSteps(po, linkedReq, poInvoices);

  const timelineEntries: Array<{
    key: string;
    label: string;
    who: string;
    when?: string | null;
    note?: string | null;
    tone: 'success' | 'warning' | 'danger' | 'info';
  }> = [];

  if (po.financeApprovedAt && po.financeApprovedByName) {
    const cashNote =
      po.financeAvailableCashKes !== undefined && po.financeAvailableCashKes !== null
        ? `Available cash verified: ${formatKes(po.financeAvailableCashKes)}`
        : null;
    const combinedNote = [cashNote, po.financeComment].filter(Boolean).join(' · ');
    timelineEntries.push({
      key: 'fin',
      label: 'Step 4 · Finance Funds Checked',
      who: po.financeApprovedByName,
      when: po.financeApprovedAt,
      note: combinedNote || null,
      tone: 'success',
    });
  }

  if (po.managerApprovedAt && po.managerApprovedByName) {
    timelineEntries.push({
      key: 'mgr',
      label: 'Step 5 · Manager Approved',
      who: po.managerApprovedByName,
      when: po.managerApprovedAt,
      note: po.managerComment,
      tone: 'success',
    });
  }

  if (po.directorApprovedAt && po.directorApprovedByName) {
    timelineEntries.push({
      key: 'dir',
      label: 'Step 6 · Director Approved',
      who: po.directorApprovedByName,
      when: po.directorApprovedAt,
      note: po.directorComment,
      tone: 'success',
    });
  }

  if (po.releasedToProcurementAt && po.releasedToProcurementByName) {
    timelineEntries.push({
      key: 'rel',
      label: 'Step 7 · Finance Released to Procurement',
      who: po.releasedToProcurementByName,
      when: po.releasedToProcurementAt,
      tone: 'info',
    });
  }

  if (po.sentToSupplierAt) {
    timelineEntries.push({
      key: 'sent',
      label: `Step 8 · Awaiting delivery (${po.supplierDispatchChannel ?? 'Verified'})`,
      who: po.sentToSupplierBy ?? 'Procurement',
      when: po.sentToSupplierAt,
      tone: 'info',
    });
  }

  if (po.shortClosedAt) {
    timelineEntries.push({
      key: 'short',
      label: 'Step 9 · Short Delivery Closed',
      who: po.shortClosedByName ?? 'Staff',
      when: po.shortClosedAt,
      note: po.shortCloseReason ?? undefined,
      tone: 'warning',
    });
  } else if (wf === 'GOODS_RECEIVED' || wf === 'CLOSED_PAID') {
    timelineEntries.push({
      key: 'grn_ok',
      label: 'Step 9 · Store Goods Received (GRN)',
      who: 'Storekeeper',
      when: null,
      tone: 'success',
    });
  }

  if ((po.paidKes ?? 0) > 0) {
    timelineEntries.push({
      key: 'paid_amt',
      label:
        wf === 'CLOSED_PAID'
          ? 'Step 10 · Settled in Full'
          : 'Step 10 · Partial / Advance Payment Recorded',
      who: 'Finance',
      when: null,
      note: `Paid so far: ${formatKes(po.paidKes ?? 0)}`,
      tone: wf === 'CLOSED_PAID' ? 'success' : 'warning',
    });
  }

  if (wf === 'SENT_BACK_TO_PROCUREMENT' && po.rejectionReason) {
    timelineEntries.push({
      key: 'sb',
      label: `Sent Back by ${rolePlainLabel(po.sentBackByRole)}`,
      who: po.sentBackByName ?? po.reviewedByName ?? 'Approver',
      when: po.sentBackAt ?? po.reviewedAt,
      note: po.rejectionReason,
      tone: 'warning',
    });
  }

  if (wf === 'REJECTED' && po.rejectionReason) {
    timelineEntries.push({
      key: 'rej',
      label: `Rejected & Closed by ${rolePlainLabel(po.rejectedByRole)}`,
      who: po.rejectedByName ?? po.reviewedByName ?? 'Approver',
      when: po.rejectedAt ?? po.reviewedAt,
      note: po.rejectionReason,
      tone: 'danger',
    });
  }

  return (
    <div
      className="rounded-xl border p-3 space-y-2.5"
      style={{
        backgroundColor: 'var(--vb-bg-elevated)',
        borderColor: 'var(--vb-line)',
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <span className="font-bold uppercase tracking-wider inline-flex items-center gap-1.5" style={{ color: 'var(--vb-text-soft)' }}>
          <ShieldCheck className="w-3.5 h-3.5" style={{ color: 'var(--vb-accent-strong)' }} />
          10-Step Purchasing Progress
        </span>
        <span
          className="font-bold"
          style={{
            color:
              wf === 'REJECTED'
                ? 'var(--vb-danger)'
                : wf === 'SENT_BACK_TO_PROCUREMENT' || wf === 'PARTIALLY_RECEIVED'
                  ? 'var(--vb-warning)'
                  : wf === 'CLOSED_PAID' || wf === 'GOODS_RECEIVED' || wf === 'READY_TO_SEND_SUPPLIER' || wf === 'SENT_TO_SUPPLIER'
                    ? 'var(--vb-success)'
                    : 'var(--vb-accent-strong)',
          }}
        >
          {LPO_PLAIN_LABELS[wf]}
        </span>
      </div>

      {/* 10-step horizontal pills */}
      <div className="grid grid-cols-2 sm:grid-cols-5 lg:grid-cols-10 gap-1.5">
        {steps.map((step) => {
          const styles =
            step.state === 'done'
              ? {
                  bg: 'var(--vb-task-green-bg)',
                  border: 'var(--vb-task-green-border)',
                  text: 'var(--vb-task-green-text)',
                  dotBg: 'var(--vb-task-green-solid)',
                  dotColor: '#ffffff',
                }
              : step.state === 'current'
                ? {
                    bg: 'var(--vb-accent-soft)',
                    border: 'var(--vb-accent)',
                    text: 'var(--vb-accent-strong)',
                    dotBg: 'var(--vb-accent)',
                    dotColor: '#ffffff',
                  }
                : step.state === 'sent_back' || step.state === 'partial'
                  ? {
                      bg: 'var(--vb-warning-soft)',
                      border: 'var(--vb-warning)',
                      text: 'var(--vb-warning)',
                      dotBg: 'var(--vb-warning)',
                      dotColor: '#ffffff',
                    }
                  : step.state === 'rejected'
                    ? {
                        bg: 'var(--vb-danger-soft)',
                        border: 'var(--vb-danger)',
                        text: 'var(--vb-danger)',
                        dotBg: 'var(--vb-danger)',
                        dotColor: '#ffffff',
                      }
                    : {
                        bg: 'var(--vb-panel-solid)',
                        border: 'var(--vb-line)',
                        text: 'var(--vb-text-soft)',
                        dotBg: 'var(--vb-bg-elevated)',
                        dotColor: 'var(--vb-text-soft)',
                      };

          return (
            <div
              key={step.stepNumber}
              title={`${step.stepNumber}. ${step.shortLabel} (${step.roleLabel}) — ${step.detail ?? ''}`}
              className="rounded-lg border px-2 py-1.5 flex flex-col gap-0.5 min-w-0"
              style={{
                backgroundColor: styles.bg,
                borderColor: styles.border,
              }}
            >
              <div className="flex items-center justify-between gap-1">
                <span
                  className="w-4 h-4 rounded-full text-[10px] font-extrabold inline-flex items-center justify-center shrink-0"
                  style={{ backgroundColor: styles.dotBg, color: styles.dotColor }}
                >
                  {step.state === 'done' ? (
                    <Check className="w-2.5 h-2.5" strokeWidth={3} />
                  ) : step.state === 'current' || step.state === 'partial' ? (
                    <Clock className="w-2.5 h-2.5" />
                  ) : step.state === 'sent_back' ? (
                    <RotateCcw className="w-2.5 h-2.5" />
                  ) : step.state === 'rejected' ? (
                    <XCircle className="w-2.5 h-2.5" />
                  ) : (
                    <Lock className="w-2.5 h-2.5" />
                  )}
                </span>
                <span className="text-[9px] font-mono font-bold truncate" style={{ color: styles.text }}>
                  Step {step.stepNumber}
                </span>
              </div>
              <span className="text-[11px] font-bold leading-tight truncate" style={{ color: styles.text }}>
                {step.shortLabel}
              </span>
              {!compact && (
                <span className="text-[9.5px] leading-tight truncate" style={{ color: 'var(--vb-text-muted)' }}>
                  {step.roleLabel}
                </span>
              )}
            </div>
          );
        })}
      </div>

      {/* OPT-4: Approver Stamps & Comments Timeline */}
      {!compact && timelineEntries.length > 0 && (
        <div
          className="pt-2 border-t flex flex-wrap gap-2"
          style={{ borderColor: 'var(--vb-line)' }}
        >
          {timelineEntries.map((entry) => {
            const colorVar =
              entry.tone === 'success'
                ? 'var(--vb-success)'
                : entry.tone === 'warning'
                  ? 'var(--vb-warning)'
                  : entry.tone === 'danger'
                    ? 'var(--vb-danger)'
                    : 'var(--vb-text-muted)';
            const bgVar =
              entry.tone === 'success'
                ? 'var(--vb-success-soft)'
                : entry.tone === 'warning'
                  ? 'var(--vb-warning-soft)'
                  : entry.tone === 'danger'
                    ? 'var(--vb-danger-soft)'
                    : 'var(--vb-panel-solid)';
            return (
              <div
                key={entry.key}
                className="rounded-lg border px-2.5 py-1.5 text-[11px] space-y-0.5 max-w-full"
                style={{
                  backgroundColor: bgVar,
                  borderColor: 'var(--vb-line)',
                }}
              >
                <div className="flex flex-wrap items-center gap-1.5 font-bold" style={{ color: colorVar }}>
                  {entry.tone === 'warning' || entry.tone === 'danger' ? (
                    <AlertTriangle className="w-3 h-3 shrink-0" />
                  ) : (
                    <Check className="w-3 h-3 shrink-0" />
                  )}
                  <span>{entry.label}</span>
                  <span style={{ color: 'var(--vb-text)' }}>· {entry.who}</span>
                  {entry.when && (
                    <span className="font-normal text-[10px]" style={{ color: 'var(--vb-text-soft)' }}>
                      ({formatNairobiTime(entry.when)})
                    </span>
                  )}
                </div>
                {entry.note && (
                  <p className="text-[11px] inline-flex items-start gap-1" style={{ color: 'var(--vb-text-muted)' }}>
                    <MessageSquare className="w-3 h-3 shrink-0 mt-0.5" />
                    <span>{entry.note}</span>
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

