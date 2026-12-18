import { resolveActivityTypeFromPm } from './activity-types.ts';
import { normalizeLocationKey } from './pm-locations.ts';

/** The PM task fields needed to match it against an activity log. */
export interface PmMatchTask {
  id: string;
  title: string;
  activity_type: string;
  locations: string[];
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

function isExactLocation(task: PmMatchTask, site: string | null | undefined): boolean {
  const act = normalizeLocationKey(site ?? '');
  return act !== '' && task.locations.some((l) => normalizeLocationKey(l) === act);
}

/** How many days away from the log's date a PM task may be scheduled and still be fulfilled by that log. */
export const PM_MATCH_WINDOW_DAYS = 1;

/** Whole days from `from` to `to` (both `YYYY-MM-DD`); positive when `to` is later. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** `YYYY-MM-DD` shifted by a number of days. */
export function shiftIsoDate(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** Same day first, then the next scheduled day, then the day before (a PM that ran a day late). */
function offsetPriority(offset: number): number {
  return offset === 0 ? 0 : offset > 0 ? 1 : 2;
}

export interface PmMatchOptions {
  /**
   * When false only a PM task on the log's own day can match. Used for a second log of the same type and
   * site on one day, which must not spill onto the neighbouring day's task.
   */
  allowAdjacentDays?: boolean;
  /** Task statuses eligible for matching. Defaults to `['planned']`. */
  allowedStatuses?: readonly PmMatchTask['status'][];
}

/**
 * The single planned PM task an activity log fulfils: same activity type, a location match, and scheduled on
 * the log's day or the day after or before. The same day wins, then the next day, then the previous day.
 * Returns null when nothing matches or when more than one task fits and none is a clearly better match.
 */
export function matchPlannedPmTask(
  activity: PmMatchActivity,
  tasks: readonly PmMatchTask[],
  pmActivityTypes?: PmActivityTypes,
  options: PmMatchOptions = {},
): PmMatchTask | null {
  if (activity.pm_task_id || activity.is_sample || activity.status === 'draft') return null;
  const window = options.allowAdjacentDays === false ? 0 : PM_MATCH_WINDOW_DAYS;
  const allowedStatuses = options.allowedStatuses ?? ['planned'];
  const fits = tasks
    .map((t) => ({ t, offset: daysBetween(activity.activity_date, t.scheduled_date) }))
    .filter(
      ({ t, offset }) =>
        allowedStatuses.includes(t.status) &&
        Math.abs(offset) <= window &&
        resolveActivityTypeFromPm(t, pmActivityTypes) === activity.activity_type &&
        (t.locations.length === 0 || t.locations.some((l) => siteMatchesPmLocation(l, activity.site_or_well))),
    );
  if (fits.length === 0) return null;
  const best = Math.min(...fits.map(({ offset }) => offsetPriority(offset)));
  const candidates = fits.filter(({ offset }) => offsetPriority(offset) === best).map(({ t }) => t);
  if (candidates.length === 1) return candidates[0];
  const exact = candidates.filter((t) => isExactLocation(t, activity.site_or_well));
  return exact.length === 1 ? exact[0] : null;
}

export interface PmActivityPair {
  task: PmMatchTask;
  activity: PmMatchActivity;
}

/**
 * Pairs existing logs with the planned PM tasks they fulfil. Each task and each log is used once,
 * oldest logs first, so one log never completes two tasks.
 */
export function planPmSyncFromActivities(
  tasks: readonly PmMatchTask[],
  activities: readonly PmMatchActivity[],
  pmActivityTypes?: PmActivityTypes,
): PmActivityPair[] {
  const remaining = [...tasks];
  const pairs: PmActivityPair[] = [];
  const seenKeys = new Set<string>();
  const ordered = [...activities].sort((a, b) => a.activity_date.localeCompare(b.activity_date) || a.id.localeCompare(b.id));
  for (const activity of ordered) {
    // Only the first log of a type and site on a day may reach the neighbouring day's task.
    const key = `${activity.activity_date}|${activity.activity_type}|${normalizeLocationKey(activity.site_or_well ?? '')}`;
    const firstOfKey = !seenKeys.has(key);
    seenKeys.add(key);
    const task = matchPlannedPmTask(activity, remaining, pmActivityTypes, { allowAdjacentDays: firstOfKey });
    if (!task) continue;
    pairs.push({ task, activity });
    remaining.splice(remaining.indexOf(task), 1);
  }
  return pairs;
}
