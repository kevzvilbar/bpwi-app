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

/**
 * The single planned PM task an activity log fulfils: same day, same activity type, and a location match.
 * Returns null when nothing matches or when more than one task fits and none is a clearly better match.
 */
export function matchPlannedPmTask(
  activity: PmMatchActivity,
  tasks: readonly PmMatchTask[],
  pmActivityTypes?: PmActivityTypes,
): PmMatchTask | null {
  if (activity.pm_task_id || activity.is_sample || activity.status === 'draft') return null;
  const candidates = tasks.filter(
    (t) =>
      t.status === 'planned' &&
      t.scheduled_date === activity.activity_date &&
      resolveActivityTypeFromPm(t, pmActivityTypes) === activity.activity_type &&
      (t.locations.length === 0 || t.locations.some((l) => siteMatchesPmLocation(l, activity.site_or_well))),
  );
  if (candidates.length === 1) return candidates[0];
  if (candidates.length === 0) return null;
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
  const ordered = [...activities].sort((a, b) => a.activity_date.localeCompare(b.activity_date) || a.id.localeCompare(b.id));
  for (const activity of ordered) {
    const task = matchPlannedPmTask(activity, remaining, pmActivityTypes);
    if (!task) continue;
    pairs.push({ task, activity });
    remaining.splice(remaining.indexOf(task), 1);
  }
  return pairs;
}
