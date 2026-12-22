import { useMemo } from 'react';
import Link from 'next/link';
import { fmtTimeManila, formatShortDayDate } from '@/lib/date';
import { ACTIVITY_BY_ID } from '@/lib/activity-types';
import { formatTelemetrySummary } from '@/lib/activity-telemetry';
import { matchesSiteName, siteHref } from '@/lib/site-detail';
import { Badge, EmptyState, type BadgeTone } from '@/components/ui';
import type { SiteDetailViewProps, SiteOperatorIndex } from './types';

type Props = Pick<SiteDetailViewProps, 'activities' | 'areas' | 'siteName'> & {
  opById: SiteOperatorIndex;
  limit?: number;
};

export function SiteActivityList({ activities, areas, siteName, opById, limit }: Props) {
  const areaById = useMemo(() => new Map(areas.map((a) => [a.id, a])), [areas]);
  const slice = limit ? activities.slice(0, limit) : activities;
  if (slice.length === 0) {
    return <EmptyState minHeight={110} title="No field logs recorded for this site (last 90d)" />;
  }
  return (
    <div className="stack-xs">
      {slice.map((act) => {
        const def = ACTIVITY_BY_ID[act.activity_type];
        const area = act.area_code_id ? areaById.get(act.area_code_id) : undefined;
        const leadName = act.lead_operator_id ? opById.get(act.lead_operator_id)?.full_name : undefined;
        const telemetry = formatTelemetrySummary(act);
        const statusTone: BadgeTone = act.status === 'verified' ? 'ok' : act.status === 'flagged' ? 'danger' : 'info';
        return (
          <div
            key={act.id}
            className="card-pad-sm stack-xs site-detail-record"
          >
            <div className="row-between-wrap u-gap-6px">
              <div className="row-xs">
                <span
                  aria-hidden="true"
                  style={{ width: 7, height: 7, borderRadius: 999, background: def?.color ?? 'var(--primary)' }}
                />
                <strong className="u-font-size-13px">{def?.label ?? act.activity_type}</strong>
                {act.site_or_well && !matchesSiteName(act.site_or_well, siteName) && (
                  <Link href={siteHref(act.site_or_well)} className="site-record-link">
                    <Badge size="sm" tone="info">{act.site_or_well}</Badge>
                  </Link>
                )}
                {area && <Badge size="sm" tone="neutral">{area.code}</Badge>}
              </div>
              <div className="row-xs">
                <span className="text-secondary-xs tabular-nums">
                  {formatShortDayDate(act.activity_date)} · {fmtTimeManila(act.completed_at ?? act.created_at)}
                </span>
                <Badge size="sm" tone={statusTone}>
                  {act.status.charAt(0).toUpperCase() + act.status.slice(1)}
                </Badge>
              </div>
            </div>
            <div className="text-secondary-xs">Lead: {leadName ?? 'Unspecified'}</div>
            {telemetry.length > 0 && (
              <div className="text-xs tabular-nums u-color-var-text-secondary">
                {telemetry.slice(0, 3).join(' · ')}
              </div>
            )}
            {act.notes && <div className="text-xs">{act.notes}</div>}
            {act.review_note && (
              <div className="alert alert-danger card-pad-xs text-xs">
                <span>
                  <b>{act.status === 'submitted' ? 'Prior Supervisor Note:' : 'Supervisor Note:'}</b> {act.review_note}
                </span>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
