'use client';

import type { JobOrderRow } from '@/lib/activity-types';
import { Badge } from '@/components/ui';

export interface DetailFollowUpSectionProps {
  followUps: JobOrderRow[];
  opBy: Map<string, { full_name: string }>;
  canLogActivity: boolean;
  onFulfillJobOrder: (jo: JobOrderRow) => void;
}

const STATUS_META: Record<JobOrderRow['status'], { label: string; tone: 'warn' | 'info' | 'ok' | 'neutral' }> = {
  pending: { label: 'Pending', tone: 'warn' },
  in_progress: { label: 'In Progress', tone: 'info' },
  completed: { label: 'Completed', tone: 'ok' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
};

export default function DetailFollowUpSection({
  followUps,
  opBy,
  canLogActivity,
  onFulfillJobOrder,
}: DetailFollowUpSectionProps) {
  if (followUps.length === 0) return null;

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
          const isOpen = jo.status === 'pending' || jo.status === 'in_progress';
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
              {canLogActivity && isOpen && (
                <div className="row-end">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => onFulfillJobOrder(jo)}
                  >
                    Log Fix
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
