import type { SupabaseClient } from '@supabase/supabase-js';
import { resolveActivityTypeFromPm } from './activity-types.ts';
import { isMissingCompletedByColumnError, buildPmActualPerformerIds } from './pm-credit.ts';
import {
  planPmSyncFromActivities,
  matchPlannedPmTask,
  daysBetween,
  shiftIsoDate,
  PM_MATCH_WINDOW_DAYS,
  type PmActivityPair,
  type PmMatchActivity,
  type PmMatchTask,
} from './pm-activity-match.ts';

type PmActivityTypes = Array<{ code: string; label: string; short_label?: string }>;

const PM_MATCH_COLUMNS = 'id, title, activity_type, locations, scheduled_date, status';
const ACTIVITY_MATCH_COLUMNS = 'id, activity_type, activity_date, site_or_well, pm_task_id, status, is_sample, lead_operator_id, crew_operator_ids';

export interface PmActivityLink {
  task: PmMatchTask;
  activity: PmMatchActivity;
  /** The log is currently linked to this other task; move the link to `task`. */
  relinkFromTaskId?: string;
  /** Operators credited with the PM: the log's lead operator and crew. */
  performerIds: string[];
  remarks: string;
}

/** Marks the PM task done and points the activity log at it. Only moves a task that is still planned. */
export async function completePmTaskFromActivity(sb: SupabaseClient, link: PmActivityLink): Promise<{ error: string | null }> {
  const base = {
    status: 'done' as const,
    completed_at: link.activity.activity_date,
    remarks: link.remarks,
  };
  let res = await sb
    .from('pm_tasks')
    .update({ ...base, completed_by_operator_ids: link.performerIds })
    .eq('id', link.task.id)
    .eq('status', 'planned');
  if (isMissingCompletedByColumnError(res.error)) {
    res = await sb.from('pm_tasks').update(base).eq('id', link.task.id).eq('status', 'planned');
  }
  if (res.error) return { error: res.error.message };
  const unlinked = sb.from('daily_activities').update({ pm_task_id: link.task.id }).eq('id', link.activity.id);
  const act = await (link.relinkFromTaskId ? unlinked.eq('pm_task_id', link.relinkFromTaskId) : unlinked.is('pm_task_id', null));
  return { error: act.error ? act.error.message : null };
}

interface SavedActivityForPm extends PmMatchActivity {
  lead_operator_id?: string | null;
  crew_operator_ids?: string[] | null;
  notes?: string | null;
}

/**
 * After a standalone activity log is saved, completes the planned PM task it fulfils (same day, type and site).
 * Never throws: a failed link must not turn a saved log into a failed save.
 */
export async function autoLinkPmForActivity(
  sb: SupabaseClient,
  activity: SavedActivityForPm,
  pmActivityTypes?: PmActivityTypes,
  /** Overrides lead + crew from the saved row, e.g. when a logged-in operator is credited too. */
  performerOverride?: string[],
): Promise<{ linked: PmMatchTask | null; performerIds: string[]; error: string | null }> {
  try {
    const { data, error } = await sb
      .from('pm_tasks')
      .select(PM_MATCH_COLUMNS)
      .gte('scheduled_date', shiftIsoDate(activity.activity_date, -PM_MATCH_WINDOW_DAYS))
      .lte('scheduled_date', shiftIsoDate(activity.activity_date, PM_MATCH_WINDOW_DAYS))
      .eq('status', 'planned');
    if (error) return { linked: null, performerIds: [], error: error.message };
    // A repeat log of the same type and site on one day must not take the neighbouring day's PM.
    const repeat = await sb
      .from('daily_activities')
      .select('id')
      .eq('activity_date', activity.activity_date)
      .eq('activity_type', activity.activity_type)
      .eq('site_or_well', activity.site_or_well ?? '')
      .eq('is_sample', false)
      .neq('status', 'draft')
      .neq('id', activity.id)
      .limit(1);
    const task = matchPlannedPmTask(activity, (data ?? []) as PmMatchTask[], pmActivityTypes, {
      allowAdjacentDays: !repeat.error && (repeat.data ?? []).length === 0,
    });
    if (!task) return { linked: null, performerIds: [], error: null };
    const performerIds = performerOverride ?? buildPmActualPerformerIds(activity.lead_operator_id ?? '', activity.crew_operator_ids ?? []);
    const done = await completePmTaskFromActivity(sb, {
      task,
      activity,
      performerIds,
      remarks: (activity.notes ?? '').trim() || `Logged via field activity (${activity.activity_type})`,
    });
    return { linked: done.error ? null : task, performerIds, error: done.error };
  } catch (err) {
    return { linked: null, performerIds: [], error: err instanceof Error ? err.message : 'PM link failed' };
  }
}

interface LinkedPmLike {
  id: string;
  title: string;
  activity_type: string;
  locations?: string[];
  asset?: string | null;
}

/**
 * A log saved from a PM card normally completes that card's task. When the card is for a task more than a
 * day after the log's date (a "next" or upcoming card) and a planned task of the same type and site is due on
 * the log's day (or a day either side), the log counts toward that one instead. Never throws.
 */
export async function resolveLinkedPmForLogDate<T extends LinkedPmLike>(
  sb: SupabaseClient,
  linked: T,
  logDate: string,
  pmActivityTypes?: PmActivityTypes,
): Promise<{ linked: T; note?: string }> {
  try {
    const own = await sb.from('pm_tasks').select(PM_MATCH_COLUMNS).eq('id', linked.id).maybeSingle();
    const task = own.data as PmMatchTask | null;
    if (own.error || !task || daysBetween(logDate, task.scheduled_date) <= PM_MATCH_WINDOW_DAYS) return { linked };
    const near = await sb
      .from('pm_tasks')
      .select(PM_MATCH_COLUMNS)
      .eq('status', 'planned')
      .gte('scheduled_date', shiftIsoDate(logDate, -PM_MATCH_WINDOW_DAYS))
      .lte('scheduled_date', shiftIsoDate(logDate, PM_MATCH_WINDOW_DAYS));
    if (near.error) return { linked };
    const site = [(linked.locations ?? []).join(', '), linked.asset].filter(Boolean).join(' · ');
    const match = matchPlannedPmTask(
      { id: 'pending', activity_type: resolveActivityTypeFromPm(linked, pmActivityTypes), activity_date: logDate, site_or_well: site || null },
      (near.data ?? []) as PmMatchTask[],
      pmActivityTypes,
    );
    if (!match || match.id === linked.id) return { linked };
    return {
      linked: { ...linked, id: match.id, title: match.title, activity_type: match.activity_type, locations: match.locations },
      note: `This log counted toward the PM scheduled ${match.scheduled_date}, not the one on ${task.scheduled_date}: a log only completes a PM within a day of its schedule.`,
    };
  } catch {
    return { linked };
  }
}

export interface PmSyncResult {
  completed: number;
  /** Of `completed`, logs that were linked to a PM on the wrong day and moved to the right one. */
  relinked: number;
  failed: number;
  firstError: string | null;
}

type SyncActivity = PmMatchActivity & { lead_operator_id: string | null; crew_operator_ids: string[] | null };

/**
 * Completes planned PM tasks that have a matching log made in the range (a day either side of it counts), and
 * repairs logs already linked to a PM that is still planned:
 * - linked to a task more than a day after the log: moved to the planned task of the same type and site due
 *   within a day of the log, when there is one;
 * - linked to a task due on or before the log's day (the earlier PM update did not go through): completes it.
 */
export async function syncPmTasksFromActivityLogs(
  getClient: () => SupabaseClient,
  range: { from: string; to: string },
  pmActivityTypes?: PmActivityTypes,
): Promise<PmSyncResult> {
  const sb = getClient();
  const activityQuery = () =>
    sb
      .from('daily_activities')
      .select(ACTIVITY_MATCH_COLUMNS)
      .eq('is_sample', false)
      .in('status', ['submitted', 'verified'])
      .gte('activity_date', range.from)
      .lte('activity_date', range.to)
      .limit(5000);
  const [tasksRes, unlinkedRes, linkedRes] = await Promise.all([
    sb
      .from('pm_tasks')
      .select(PM_MATCH_COLUMNS)
      .eq('status', 'planned')
      .gte('scheduled_date', shiftIsoDate(range.from, -PM_MATCH_WINDOW_DAYS))
      .lte('scheduled_date', shiftIsoDate(range.to, PM_MATCH_WINDOW_DAYS))
      .limit(2000),
    activityQuery().is('pm_task_id', null),
    activityQuery().not('pm_task_id', 'is', null),
  ]);
  const loadError = tasksRes.error ?? unlinkedRes.error ?? linkedRes.error;
  if (loadError) return { completed: 0, relinked: 0, failed: 0, firstError: loadError.message };

  const tasks = (tasksRes.data ?? []) as PmMatchTask[];
  const unlinked = (unlinkedRes.data ?? []) as SyncActivity[];
  const linked = (linkedRes.data ?? []) as SyncActivity[];
  const links: Array<{ task: PmMatchTask; activity: SyncActivity; relinkFromTaskId?: string }> = [];

  const byId = new Map(unlinked.map((a) => [a.id, a]));
  const pairs: PmActivityPair[] = planPmSyncFromActivities(tasks, unlinked, pmActivityTypes);
  for (const { task, activity } of pairs) links.push({ task, activity: byId.get(activity.id) ?? (activity as SyncActivity) });

  // Logs whose linked PM is still planned.
  const linkedIds = [...new Set(linked.map((a) => a.pm_task_id).filter((id): id is string => Boolean(id)))];
  const staleRes = linkedIds.length > 0 ? await sb.from('pm_tasks').select(PM_MATCH_COLUMNS).in('id', linkedIds).eq('status', 'planned') : null;
  if (staleRes?.error) return { completed: 0, relinked: 0, failed: 0, firstError: staleRes.error.message };
  const staleById = new Map(((staleRes?.data ?? []) as PmMatchTask[]).map((t) => [t.id, t]));
  const pool = tasks.filter((t) => !links.some((l) => l.task.id === t.id));
  const claimed = new Set<string>();
  for (const activity of [...linked].sort((a, b) => a.activity_date.localeCompare(b.activity_date) || a.id.localeCompare(b.id))) {
    const stale = staleById.get(activity.pm_task_id ?? '');
    if (!stale || claimed.has(stale.id)) continue;
    if (daysBetween(activity.activity_date, stale.scheduled_date) > PM_MATCH_WINDOW_DAYS) {
      const better = matchPlannedPmTask(
        { ...activity, pm_task_id: null },
        pool.filter((t) => !links.some((l) => l.task.id === t.id)),
        pmActivityTypes,
      );
      if (better) links.push({ task: better, activity, relinkFromTaskId: stale.id });
    } else {
      claimed.add(stale.id);
      links.push({ task: stale, activity });
    }
  }

  let completed = 0;
  let relinked = 0;
  let failed = 0;
  let firstError: string | null = null;
  for (const { task, activity, relinkFromTaskId } of links) {
    const res = await completePmTaskFromActivity(sb, {
      task,
      activity,
      relinkFromTaskId,
      performerIds: buildPmActualPerformerIds(activity.lead_operator_id ?? '', activity.crew_operator_ids ?? []),
      remarks: `Logged via field activity (${activity.activity_type})`,
    });
    if (res.error) {
      failed += 1;
      firstError ??= res.error;
    } else {
      completed += 1;
      if (relinkFromTaskId) relinked += 1;
    }
  }
  return { completed, relinked, failed, firstError };
}
