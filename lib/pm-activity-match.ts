import { resolveActivityTypeFromPm } from './activity-types.ts';
import { currentMeterType } from './meter-registry.ts';
import { normalizeLocationKey } from './pm-locations.ts';

/** The PM task fields needed to match it against an activity log. */
export interface PmMatchTask {
  id: string;
  title: string;
  activity_type: string;
  locations: string[];
  asset?: string | null;
  pm_task_locations?: { location_id: string }[];
  scheduled_date: string;
  status: 'planned' | 'done' | 'postponed';
  completed_at?: string | null;
  assigned_operator_ids?: string[] | null;
}

/** The activity log fields needed to match it against a PM task. */
export interface PmMatchActivity {
  id: string;
  activity_type: string;
  activity_date: string;
  site_or_well: string | null;
  location_id?: string | null;
  pm_task_id?: string | null;
  status?: string | null;
  is_sample?: boolean | null;
}

type PmActivityTypes = Array<{ code: string; label: string; short_label?: string }>;

// Logs name a sub-site after the PM location ("Pavia Plant · Genset", "BAR Well 3 - Pump House").
const SITE_SUFFIX_SEPARATOR = /^(?:\s*[·•\-–—/,:|]\s*|\s+)/;

/**
 * True when an activity's site is the PM location itself, or a part of it
 * ("Pavia Plant · Genset" belongs to the PM location "Pavia Plant").
 * Plain prefixes such as "BAR Well 1" vs "BAR Well 12" are not matches.
 */
export function siteMatchesPmLocation(pmLocation: string, site: string | null | undefined): boolean {
  const loc = normalizeLocationKey(pmLocation);
  const act = normalizeLocationKey(site ?? '');
  if (!loc || !act) return false;
  if (loc === act) return true;
  const startsWithOther = (long: string, short: string) =>
    long.startsWith(short) && SITE_SUFFIX_SEPARATOR.test(long.slice(short.length));
  return startsWithOther(act, loc) || startsWithOther(loc, act);
}

/** Whole days from `from` to `to` (both `YYYY-MM-DD`); positive when `to` is later. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** `YYYY-MM-DD` shifted by a number of days. */
export function shiftIsoDate(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

// Names are only a hint for the manual review screen. A claim needs a registered site.
export function pmChoices(
  activity: PmMatchActivity,
  tasks: readonly PmMatchTask[],
  types?: PmActivityTypes,
): PmMatchTask[] {
  if (!activity.location_id || activity.pm_task_id || activity.is_sample ||
      !['submitted', 'verified'].includes(activity.status ?? '')) return [];
  return tasks.filter(t => t.status === 'planned' &&
    t.pm_task_locations?.some(l => l.location_id === activity.location_id) &&
    currentMeterType(resolveActivityTypeFromPm(t, types)) === activity.activity_type);
}

export function matchPlannedPmTask(
  activity: PmMatchActivity,
  tasks: readonly PmMatchTask[],
  types?: PmActivityTypes,
): PmMatchTask | null {
  const matches = pmChoices(activity, tasks, types).filter(t => t.scheduled_date === activity.activity_date);
  return matches.length === 1 ? matches[0] : null;
}

export interface PmActivityPair {
  task: PmMatchTask;
  activity: PmMatchActivity;
}

// Never break ties by row order in either direction.
export function planPmSyncFromActivities(
  tasks: readonly PmMatchTask[],
  activities: readonly PmMatchActivity[],
  types?: PmActivityTypes,
): PmActivityPair[] {
  const pairs = new Map<string, PmActivityPair | null>();
  for (const activity of activities) {
    const matches = pmChoices(activity, tasks, types).filter(t => t.scheduled_date === activity.activity_date);
    for (const task of matches) {
      pairs.set(task.id, matches.length === 1 && !pairs.has(task.id) ? { activity, task } : null);
    }
  }
  return Array.from(pairs.values()).filter((p): p is PmActivityPair => p !== null);
}
