import { ACTIVITY_BY_ID, type DailyActivityRow } from '@/lib/activity-types';
import { BAG_FILTER_ACTIVITY_TYPE, extractBagFilterCounts } from '@/lib/bag-filter';
import { Recorded } from './pavia-plant/PaviaShiftHistory';

const manilaDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' });

type SiteLog = Pick<DailyActivityRow, 'activity_type' | 'activity_date' | 'completed_at' | 'site_or_well' | 'status' | 'details' | 'is_sample'>;

export default function SiteActivityHistory({ activities, today }: { activities: SiteLog[]; today: string }) {
  const latest = new Map<string, { site: string | null; log_date: string; finished_at: string | null }>();
  for (const row of activities) {
    if (row.is_sample || row.activity_date > today || !['submitted', 'verified'].includes(row.status)) continue;
    if (row.activity_type === BAG_FILTER_ACTIVITY_TYPE) {
      const counts = extractBagFilterCounts(row.details ?? {});
      if (!counts.newCount && !counts.washedCount) continue;
    }
    const time = row.completed_at && manilaDate.format(new Date(row.completed_at)) === row.activity_date
      ? row.completed_at : null;
    const prev = latest.get(row.activity_type);
    if (!prev || row.activity_date > prev.log_date ||
        (row.activity_date === prev.log_date && (time ?? '') > (prev.finished_at ?? ''))) {
      latest.set(row.activity_type, { site: row.site_or_well, log_date: row.activity_date, finished_at: time });
    }
  }
  if (!latest.size) return null;
  return (
    <details className="card shift-fold shift-history u-grid-column-1-1">
      <summary>Last logged by activity · 90 days</summary>
      <div className="shift-footnote">Submitted and verified logs you can access · Manila time</div>
      <dl>
        {[...latest].sort(([, a], [, b]) => b.log_date.localeCompare(a.log_date)).map(([task, entry]) => (
          <div key={task}>
            <dt>{ACTIVITY_BY_ID[task]?.shortLabel ?? task.replaceAll('_', ' ')}{entry.site && <small>{entry.site}</small>}</dt>
            <dd><Recorded entry={entry} today={today} /></dd>
          </div>
        ))}
      </dl>
    </details>
  );
}
