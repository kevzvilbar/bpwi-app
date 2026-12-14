'use client';

import { useState } from 'react';
import type { DailyActivityRow, JobOrderRow } from '@/lib/activity-types';
import { Badge } from '@/components/ui';
import JobOrderAttemptsList from './JobOrderAttemptsList';

export interface DetailFollowUpSectionProps {
  followUps: JobOrderRow[];
  opBy: Map<string, { full_name: string }>;
  attemptsByJoId?: Map<string, DailyActivityRow[]>;
  canLogActivity: boolean;
  canManageFollowUp?: boolean;
  onFulfillJobOrder: (jo: JobOrderRow) => void;
  onEditFollowUp?: (jo: JobOrderRow) => void;
  onCancelFollowUp?: (jo: JobOrderRow) => Promise<void> | void;
  onReopenFollowUp?: (jo: JobOrderRow) => void;
  onVerifyFollowUp?: (jo: JobOrderRow) => Promise<void> | void;
  onReturnFollowUp?: (jo: JobOrderRow) => Promise<void> | void;
}

const STATUS_META: Record<JobOrderRow['status'], { label: string; tone: 'warn' | 'info' | 'ok' | 'neutral' }> = {
  pending: { label: 'Pending', tone: 'warn' },
  in_progress: { label: 'In Progress', tone: 'info' },
  submitted: { label: 'For Verification', tone: 'info' },
  completed: { label: 'Completed', tone: 'ok' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
};

export default function DetailFollowUpSection({
  followUps,
  opBy,
  attemptsByJoId,
  canLogActivity,
  canManageFollowUp = false,
  onFulfillJobOrder,
  onEditFollowUp,
  onCancelFollowUp,
  onReopenFollowUp,
  onVerifyFollowUp,
  onReturnFollowUp,
}: DetailFollowUpSectionProps) {
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  if (followUps.length === 0) return null;

  async function handleConfirmCancel(jo: JobOrderRow) {
    if (!onCancelFollowUp) return;
    setCancellingId(jo.id);
    try {
      await onCancelFollowUp(jo);
      setConfirmCancelId(null);
    } finally {
      setCancellingId(null);
    }
  }

  return (
    <div className="detail-section">
      <div className="row-between-wrap u-gap-6px">
        <span className="detail-section-title">Follow-up Tasks</span>
        <Badge size="sm" tone="info">
          {followUps.length}
        </Badge>
      </div>
      <div className="detail-followup-list">
        {followUps.map((jo) => {
          const meta = STATUS_META[jo.status];
          const crewNames = (jo.assigned_operator_ids ?? [])
            .map((id) => opBy.get(id)?.full_name)
            .filter(Boolean);
          const isOpen = jo.status === 'pending' || jo.status === 'in_progress' || jo.status === 'submitted';
          const canVerify = jo.status === 'submitted' && (!jo.is_sample || canManageFollowUp) && Boolean(onVerifyFollowUp);
          const canReopen = !isOpen && canManageFollowUp && Boolean(onReopenFollowUp);
          const showActions =
            (isOpen && (canLogActivity || canVerify || (canManageFollowUp && (onEditFollowUp || onCancelFollowUp)))) || canReopen;
          const isConfirming = confirmCancelId === jo.id;
          const isBusy = cancellingId === jo.id;
          return (
            <div
              key={jo.id}
              className={`detail-followup-card${jo.status === 'completed' ? ' is-completed' : ''}`}
            >
              <div className="row-between-wrap u-gap-6px">
                <div className="row-wrap u-gap-6px">
                  <strong className="text-xs">{jo.jo_number}</strong>
                  <Badge size="sm" tone={jo.priority === 'high' ? 'danger' : jo.priority === 'medium' ? 'warn' : 'info'}>
                    {jo.priority.toUpperCase()}
                  </Badge>
                </div>
                <Badge size="sm" tone={meta.tone}>
                  {meta.label}
                </Badge>
              </div>
              <div className="text-sm font-bold">{jo.title}</div>
              <div className="text-secondary-xs">
                Assigned: <b>{crewNames.length > 0 ? crewNames.join(', ') : 'Unassigned'}</b>
              </div>
              {jo.description && <div className="text-secondary-xs">{jo.description}</div>}
              {attemptsByJoId && <JobOrderAttemptsList attempts={attemptsByJoId.get(jo.id) ?? []} opBy={opBy} />}
              {showActions && (
                <div className="row-end u-gap-6px">
                  {canReopen && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => onReopenFollowUp?.(jo)}
                      disabled={isBusy}
                    >
                      Reopen JO
                    </button>
                  )}
                  {isOpen && canManageFollowUp && onEditFollowUp && !isConfirming && (
                    <button type="button" className="btn btn-sm" onClick={() => onEditFollowUp(jo)} disabled={isBusy}>
                      Edit
                    </button>
                  )}
                  {isOpen && canManageFollowUp && onCancelFollowUp && !isConfirming && (
                    <button
                      type="button"
                      className="btn btn-sm btn-danger-soft"
                      onClick={() => setConfirmCancelId(jo.id)}
                      disabled={isBusy}
                    >
                      Cancel
                    </button>
                  )}
                  {isOpen && canManageFollowUp && onCancelFollowUp && isConfirming && (
                    <>
                      <button
                        type="button"
                        className="btn btn-sm btn-danger-soft"
                        onClick={() => void handleConfirmCancel(jo)}
                        disabled={isBusy}
                      >
                        {isBusy ? 'Cancelling…' : 'Confirm Cancel'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => setConfirmCancelId(null)}
                        disabled={isBusy}
                      >
                        Keep
                      </button>
                    </>
                  )}
                  {canVerify && (
                    <>
                      <button type="button" className="btn btn-primary btn-sm" onClick={() => void onVerifyFollowUp?.(jo)} disabled={isBusy}>Verify &amp; Close</button>
                      {onReturnFollowUp && (
                        <button type="button" className="btn btn-sm" onClick={() => void onReturnFollowUp(jo)} disabled={isBusy}>Return</button>
                      )}
                    </>
                  )}
                  {isOpen && jo.status !== 'submitted' && canLogActivity && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => onFulfillJobOrder(jo)}
                      disabled={isBusy}
                    >
                      Log Fix
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
