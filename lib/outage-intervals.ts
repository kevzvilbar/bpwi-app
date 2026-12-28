import type { AreaReportActivity } from './area-report.ts';

const midnight = (day: string) => Date.parse(day + 'T00:00:00+08:00');
const nextDay = (day: string) => midnight(day) + 86400000;

/** Pair physical events before clipping. A return to genset ends downtime even if repairs remain open. */
export function outageIntervals(rows: readonly AreaReportActivity[], start: string, end: string, now: number) {
  const lower = midnight(start);
  const upper = Math.min(nextDay(end), now);
  const open = new Map<string, { site: string; at: number }>();
  const result: { site: string; at: number; ms: number; ongoing: boolean }[] = [];
  const events = rows.flatMap(row => {
    const site = row.site_or_well?.trim().replace(/\s+/g, ' ');
    if (!site || row.activity_type !== 'facility_outage' || row.status === 'draft' || row.is_sample) return [];
    const at = Date.parse(row.completed_at || row.started_at || row.created_at || '');
    return at < upper ? [{ site, at, event: row.details?.outageEvent }] : [];
  }).sort((a,b) => a.at - b.at);
  function finish(entry: { site: string; at: number }, until: number, ongoing: boolean) {
    const ms = until - Math.max(entry.at, lower);
    if (ms > 0) result.push({ site: entry.site, at: entry.at, ms, ongoing });
  }
  for (const event of events) {
    const key = event.site.toLowerCase();
    const current = open.get(key);
    if (event.event === 'shutdown' && !current) open.set(key, event);
    if (event.event === 'restoration' && current) {
      finish(current, event.at, false);
      open.delete(key);
    }
  }
  for (const entry of open.values()) finish(entry, upper, true);
  return result;
}
