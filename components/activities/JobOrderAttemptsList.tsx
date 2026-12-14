'use client';

import type { DailyActivityRow } from '@/lib/activity-types';
import { fmtTimeManila } from '@/lib/date';
import {
  computeAttemptDurationMinutes,
  formatAttemptDurationLabel,
  STILL_DOWN_STATUS_VALUE,
} from '@/lib/job-order-attempts';
import { Badge } from '@/components/ui';

interface JobOrderAttemptsListProps {
  attempts: DailyActivityRow[];
  opBy: Map<string, { full_name: string }>;
}

export default function JobOrderAttemptsList({ attempts, opBy }: JobOrderAttemptsListProps) {
  if (attempts.length === 0) return null;

  const totalMinutes = attempts.reduce((sum, a) => sum + computeAttemptDurationMinutes(a), 0);
  const totalDur = formatAttemptDurationLabel(totalMinutes);
  const latestDetails = attempts[0].details as Record<string, unknown> | null | undefined;
  const latestStatus =
    typeof latestDetails?.statusAfterRepair === 'string' ? latestDetails.statusAfterRepair : null;
  const isStillDown = latestStatus === STILL_DOWN_STATUS_VALUE;

  return (
    <div className="jo-attempts-box">
      <div className="row-between-wrap u-gap-6px">
        <span className="text-xs font-bold">
          {attempts.length} repair attempt{attempts.length === 1 ? '' : 's'}
          {totalDur ? ` · ${totalDur} logged` : ''}
        </span>
        {latestStatus && (
          <Badge size="sm" tone={isStillDown ? 'danger' : latestStatus === 'Monitoring' ? 'warn' : 'ok'}>
            {latestStatus}
          </Badge>
        )}
      </div>
      {attempts.map((a) => {
        const d = a.details as Record<string, unknown> | null | undefined;
        const opName = a.lead_operator_id ? opBy.get(a.lead_operator_id)?.full_name ?? 'Operator' : 'Operator';
        const dur = formatAttemptDurationLabel(computeAttemptDurationMinutes(a));
        const when = a.completed_at ? fmtTimeManila(a.completed_at) : a.activity_date;
        const summary =
          (typeof d?.actionTaken === 'string' && d.actionTaken.trim()) ||
          (typeof d?.issueFound === 'string' && d.issueFound.trim()) ||
          a.notes?.trim() ||
          'Attempt logged';
        return (
          <div key={a.id} className="jo-attempt-row text-secondary-xs">
            <span>
              <b>{opName}</b> ({when}{dur ? `, ${dur}` : ''}): {summary}
            </span>
          </div>
        );
      })}
    </div>
  );
}
