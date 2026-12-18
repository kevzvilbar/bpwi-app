import type { SupabaseClient } from '@supabase/supabase-js';
import { resolveActivityTypeFromPm } from './activity-types.ts';
import {
  isMissingCompletedByColumnError,
  buildPmActualPerformerIds,
  scopePmPerformersForRole,
} from './pm-credit.ts';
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

const PM_MATCH_COLUMNS = 'id, title, activity_type, locations, scheduled_date, status, completed_at, assigned_operator_ids';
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

/**
 * Marks the PM task done and points the activity log at it. Only moves a task that is still planned:
 * `completed` is false (and the log is left unlinked) when the task was no longer planned, e.g. another log or
 * another person completed it a moment earlier, so callers never report or count a completion that did not happen.
 */
export async function completePmTaskFromActivity(
  sb: SupabaseClient,
  link: PmActivityLink,
): Promise<{ error: string | null; completed: boolean }> {
  const base = {
    status: 'done' as const,
    completed_at: link.activity.activity_date,
    remarks: link.remarks,
  };
  const closePlanned = (patch: Record<string, unknown>) =>
    sb.from('pm_tasks').update(patch).eq('id', link.task.id).eq('status', 'planned').select('id');
  let res = await closePlanned({ ...base, completed_by_operator_ids: link.performerIds });
  if (isMissingCompletedByColumnError(res.error)) {
    res = await closePlanned(base);
  }
  if (res.error) return { error: res.error.message, completed: false };
  if ((res.data ?? []).length === 0) return { error: null, completed: false };
  if (link.activity.pm_task_id === link.task.id && !link.relinkFromTaskId) {
    return { error: null, completed: true };
  }
  const unlinked = sb.from('daily_activities').update({ pm_task_id: link.task.id }).eq('id', link.activity.id);
  const act = await (link.relinkFromTaskId ? unlinked.eq('pm_task_id', link.relinkFromTaskId) : unlinked.is('pm_task_id', null));
  return { error: act.error ? act.error.message : null, completed: true };
}

/**
 * Reopens a future-dated PM task that had been wrongly marked done by an earlier-day log,
 * provided no other real non-draft activity log still points to it.
 */
export async function reopenWrongDayPmTask(
  sb: SupabaseClient,
  wrongTaskId: string,
  wrongCompletedAt: string,
): Promise<{ reopened: boolean; error: string | null }> {
  const others = await sb
    .from('daily_activities')
    .select('id')
    .eq('pm_task_id', wrongTaskId)
    .eq('is_sample', false)
    .neq('status', 'draft')
    .limit(1);
  if (others.error) return { reopened: false, error: others.error.message };
  if ((others.data ?? []).length > 0) return { reopened: false, error: null };

  const resetBase = { status: 'planned' as const, completed_at: null, remarks: null };
  let res = await sb
    .from('pm_tasks')
    .update({ ...resetBase, completed_by_operator_ids: [] })
    .eq('id', wrongTaskId)
    .eq('status', 'done')
    .eq('completed_at', wrongCompletedAt);
  if (isMissingCompletedByColumnError(res.error)) {
    res = await sb
      .from('pm_tasks')
      .update(resetBase)
      .eq('id', wrongTaskId)
      .eq('status', 'done')
      .eq('completed_at', wrongCompletedAt);
  }
  if (res.error) return { reopened: false, error: res.error.message };
  return { reopened: true, error: null };
}

interface SavedActivityForPm extends PmMatchActivity {
  lead_operator_id?: string | null;
  crew_operator_ids?: string[] | null;
  notes?: string | null;
}

export interface PmCallerRoleContext {
  role?: string | null;
  operatorId?: string | null;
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
  callerContext?: PmCallerRoleContext,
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
    const rawPerformers = performerOverride ?? buildPmActualPerformerIds(activity.lead_operator_id ?? '', activity.crew_operator_ids ?? []);
    const performerIds = scopePmPerformersForRole(rawPerformers, {
      role: callerContext?.role,
      currentOperatorId: callerContext?.operatorId,
      assignedOperatorIds: task.assigned_operator_ids,
    });
    const done = await completePmTaskFromActivity(sb, {
      task,
      activity,
      performerIds,
      remarks: (activity.notes ?? '').trim() || `Logged via field activity (${activity.activity_type})`,
    });
    return { linked: done.error || !done.completed ? null : task, performerIds, error: done.error };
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
  assigned_operator_ids?: string[];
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
  siteOverride?: string | null,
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
    const fallbackSite = [(linked.locations ?? []).join(', '), linked.asset].filter(Boolean).join(' · ');
    const site = (siteOverride ?? '').trim() || fallbackSite;
    const match = matchPlannedPmTask(
      { id: 'pending', activity_type: resolveActivityTypeFromPm(linked, pmActivityTypes), activity_date: logDate, site_or_well: site || null },
      (near.data ?? []) as PmMatchTask[],
      pmActivityTypes,
    );
    if (!match || match.id === linked.id) return { linked };
    return {
      linked: {
        ...linked,
        id: match.id,
        title: match.title,
        activity_type: match.activity_type,
        locations: match.locations,
        assigned_operator_ids: match.assigned_operator_ids ?? linked.assigned_operator_ids,
      },
      note: `This log counted toward the PM scheduled ${match.scheduled_date}, not the one on ${task.scheduled_date}: a log only completes a PM within a day of its schedule.`,
    };
  } catch {
    return { linked };
  }
}

/**
 * Resolves a queued offline activity's `pm_task_id` before insert so an offline log started from a
 * future PM card (e.g. Dec 24) still completes the matching planned task on the log's own day (Dec 17).
 * Never throws; returns the original `pmTaskId` if lookup fails or no nearer task is planned.
 */
export async function resolveOfflinePmTaskId(
  sb: SupabaseClient,
  opts: {
    pmTaskId: string;
    activityDate: string;
    activityType: string;
    siteOrWell?: string | null;
  },
): Promise<{ pmTaskId: string; assignedOperatorIds?: string[] | null }> {
  try {
    const own = await sb.from('pm_tasks').select(PM_MATCH_COLUMNS).eq('id', opts.pmTaskId).maybeSingle();
    const task = own.data as PmMatchTask | null;
    if (own.error || !task) return { pmTaskId: opts.pmTaskId };
    if (daysBetween(opts.activityDate, task.scheduled_date) <= PM_MATCH_WINDOW_DAYS) {
      return { pmTaskId: task.id, assignedOperatorIds: task.assigned_operator_ids };
    }
    const near = await sb
      .from('pm_tasks')
      .select(PM_MATCH_COLUMNS)
      .eq('status', 'planned')
      .gte('scheduled_date', shiftIsoDate(opts.activityDate, -PM_MATCH_WINDOW_DAYS))
      .lte('scheduled_date', shiftIsoDate(opts.activityDate, PM_MATCH_WINDOW_DAYS));
    if (near.error) return { pmTaskId: task.id, assignedOperatorIds: task.assigned_operator_ids };
    const site = (opts.siteOrWell ?? '').trim() || (task.locations ?? []).join(', ');
    const match = matchPlannedPmTask(
      { id: 'pending', activity_type: opts.activityType || resolveActivityTypeFromPm(task), activity_date: opts.activityDate, site_or_well: site || null },
      (near.data ?? []) as PmMatchTask[],
    );
    if (!match || match.id === task.id) {
      return { pmTaskId: task.id, assignedOperatorIds: task.assigned_operator_ids };
    }
    return { pmTaskId: match.id, assignedOperatorIds: match.assigned_operator_ids };
  } catch {
    return { pmTaskId: opts.pmTaskId };
  }
}

export interface PmSyncResult {
  completed: number;
  /** Of `completed` + relinked-to-done, logs moved from a wrong-day PM to the right one. */
  relinked: number;
  /** Wrong-day future PM tasks reopened to `planned` after their mislinked log was moved away. */
  reopened: number;
  failed: number;
  firstError: string | null;
}

type SyncActivity = PmMatchActivity & { lead_operator_id: string | null; crew_operator_ids: string[] | null };

interface PlannedSyncAction {
  kind: 'complete' | 'relink_done';
  task: PmMatchTask;
  activity: SyncActivity;
  relinkFromTaskId?: string;
  reopenWrongTask?: { id: string; completedAt: string };
}

/**
 * Completes planned PM tasks that have a matching log made in the range (a day either side of it counts), and
 * repairs logs already linked to a PM on the wrong day or a PM that is still planned:
 * - linked to a task more than a day after the log (whether that task is still planned or was already marked done
 *   on the log's date): moves the link to the matching task due within a day of the log, completes it if planned,
 *   and reopens the wrong-day task back to planned if no other log points to it;
 * - linked to a task due within a day of the log (or overdue) that is still planned: completes it.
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
      .in('status', ['planned', 'done'])
      .gte('scheduled_date', shiftIsoDate(range.from, -PM_MATCH_WINDOW_DAYS))
      .lte('scheduled_date', shiftIsoDate(range.to, PM_MATCH_WINDOW_DAYS))
      .limit(2000),
    activityQuery().is('pm_task_id', null),
    activityQuery().not('pm_task_id', 'is', null),
  ]);
  const loadError = tasksRes.error ?? unlinkedRes.error ?? linkedRes.error;
  if (loadError) return { completed: 0, relinked: 0, reopened: 0, failed: 0, firstError: loadError.message };

  const allWindowTasks = (tasksRes.data ?? []) as PmMatchTask[];
  const plannedTasks = allWindowTasks.filter((t) => t.status === 'planned');
  const doneTasks = allWindowTasks.filter((t) => t.status === 'done');
  const unlinked = (unlinkedRes.data ?? []) as SyncActivity[];
  const linked = (linkedRes.data ?? []) as SyncActivity[];
  const actions: PlannedSyncAction[] = [];

  const byId = new Map(unlinked.map((a) => [a.id, a]));
  const pairs: PmActivityPair[] = planPmSyncFromActivities(plannedTasks, unlinked, pmActivityTypes);
  for (const { task, activity } of pairs) {
    actions.push({ kind: 'complete', task, activity: byId.get(activity.id) ?? (activity as SyncActivity) });
  }

  // Inspect ALL PM tasks referenced by linked logs (both `planned` and already-`done` wrong-day tasks).
  const linkedIds = [...new Set(linked.map((a) => a.pm_task_id).filter((id): id is string => Boolean(id)))];
  const refRes = linkedIds.length > 0 ? await sb.from('pm_tasks').select(PM_MATCH_COLUMNS).in('id', linkedIds) : null;
  if (refRes?.error) return { completed: 0, relinked: 0, reopened: 0, failed: 0, firstError: refRes.error.message };
  const refById = new Map(((refRes?.data ?? []) as PmMatchTask[]).map((t) => [t.id, t]));
  const claimed = new Set<string>(actions.map((a) => a.task.id));

  for (const activity of [...linked].sort((a, b) => a.activity_date.localeCompare(b.activity_date) || a.id.localeCompare(b.id))) {
    const current = refById.get(activity.pm_task_id ?? '');
    if (!current) continue;
    const isFarAhead = daysBetween(activity.activity_date, current.scheduled_date) > PM_MATCH_WINDOW_DAYS;
    if (isFarAhead) {
      const wrongCompletedAt = current.completed_at ?? '';
      const completedByThisLog =
        current.status === 'done' &&
        Boolean(wrongCompletedAt) &&
        daysBetween(wrongCompletedAt, current.scheduled_date) > PM_MATCH_WINDOW_DAYS &&
        Math.abs(daysBetween(activity.activity_date, wrongCompletedAt)) <= PM_MATCH_WINDOW_DAYS;
      const reopenWrongTask = completedByThisLog
        ? { id: current.id, completedAt: wrongCompletedAt }
        : undefined;
      const better = matchPlannedPmTask(
        { ...activity, pm_task_id: null },
        plannedTasks.filter((t) => !claimed.has(t.id)),
        pmActivityTypes,
      );
      if (better) {
        claimed.add(better.id);
        actions.push({ kind: 'complete', task: better, activity, relinkFromTaskId: current.id, reopenWrongTask });
      } else if (reopenWrongTask) {
        const alreadyCovered = [...doneTasks, ...plannedTasks.filter((t) => claimed.has(t.id))];
        const existingDone = matchPlannedPmTask(
          { ...activity, pm_task_id: null },
          alreadyCovered,
          pmActivityTypes,
          { allowedStatuses: ['done', 'planned'] },
        );
        if (existingDone && existingDone.id !== current.id) {
          actions.push({ kind: 'relink_done', task: existingDone, activity, relinkFromTaskId: current.id, reopenWrongTask });
        }
      }
    } else if (current.status === 'planned' && !claimed.has(current.id)) {
      claimed.add(current.id);
      actions.push({ kind: 'complete', task: current, activity });
    }
  }

  let completed = 0;
  let relinked = 0;
  let reopened = 0;
  let failed = 0;
  let firstError: string | null = null;
  for (const action of actions) {
    if (action.kind === 'complete') {
      const res = await completePmTaskFromActivity(sb, {
        task: action.task,
        activity: action.activity,
        relinkFromTaskId: action.relinkFromTaskId,
        performerIds: buildPmActualPerformerIds(action.activity.lead_operator_id ?? '', action.activity.crew_operator_ids ?? []),
        remarks: `Logged via field activity (${action.activity.activity_type})`,
      });
      if (res.error) {
        failed += 1;
        firstError ??= res.error;
        continue;
      }
      // Someone completed the task since it was loaded: nothing was changed, so nothing to count or reopen.
      if (!res.completed) continue;
      completed += 1;
      if (action.relinkFromTaskId) relinked += 1;
    } else {
      const act = await sb
        .from('daily_activities')
        .update({ pm_task_id: action.task.id })
        .eq('id', action.activity.id)
        .eq('pm_task_id', action.relinkFromTaskId as string);
      if (act.error) {
        failed += 1;
        firstError ??= act.error.message;
        continue;
      }
      relinked += 1;
    }

    if (action.reopenWrongTask) {
      const reo = await reopenWrongDayPmTask(sb, action.reopenWrongTask.id, action.reopenWrongTask.completedAt);
      if (reo.error) {
        failed += 1;
        firstError ??= reo.error;
      } else if (reo.reopened) {
        reopened += 1;
      }
    }
  }
  return { completed, relinked, reopened, failed, firstError };
}
