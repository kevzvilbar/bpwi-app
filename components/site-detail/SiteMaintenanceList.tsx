import { formatShortDayDate } from '@/lib/date';
import { Badge, EmptyState } from '@/components/ui';
import type { SiteDetailViewProps, SiteOperatorIndex } from './types';

type Props = Pick<SiteDetailViewProps, 'pmTasks' | 'today'> & {
  opById: SiteOperatorIndex;
  limit?: number;
};

export function SiteMaintenanceList({ pmTasks, today, opById, limit }: Props) {
  const slice = limit ? pmTasks.slice(0, limit) : pmTasks;
  if (slice.length === 0) {
    return <EmptyState minHeight={110} title="No PM tasks scheduled for this site" />;
  }
  return (
    <div className="stack-xs">
      {slice.map((t) => {
        const isDone = t.status === 'done';
        const isOverdue = !isDone && t.scheduled_date < today;
        const crew = t.assigned_operator_ids.map((id) => opById.get(id)?.full_name).filter(Boolean);
        return (
          <div
            key={t.id}
            className="card-pad-sm row-between-wrap site-detail-record"
          >
            <div className="u-min-width-0">
              <div className="site-maintenance-title">{t.title}</div>
              <div className="text-secondary-xs">
                {formatShortDayDate(t.scheduled_date)}
                {t.asset ? ` · ${t.asset}` : ''}
                {crew.length > 0 ? ` · ${crew.join(', ')}` : ''}
              </div>
            </div>
            <Badge size="sm" tone={isDone ? 'ok' : isOverdue ? 'danger' : 'info'}>
              {isDone ? 'Done' : isOverdue ? 'Overdue' : 'Planned'}
            </Badge>
          </div>
        );
      })}
    </div>
  );
}
