import type { SupabaseClient } from '@supabase/supabase-js';
import {
  buildPmActualPerformerIds,
  scopePmPerformersForRole,
} from './pm-credit.ts';
import {
  planPmSyncFromActivities,
  matchPlannedPmTask,
  pmChoices,
  shiftIsoDate,
  type PmMatchActivity,
  type PmMatchTask,
} from './pm-activity-match.ts';

type PmActivityTypes = Array<{ code: string; label: string; short_label?: string }>;

const PM_MATCH_COLUMNS = 'id, title, activity_type, asset, locations, scheduled_date, status, completed_at, assigned_operator_ids, pm_task_locations(location_id)';
const ACTIVITY_MATCH_COLUMNS = 'id, activity_type, activity_date, site_or_well, location_id, pm_task_id, status, is_sample, lead_operator_id, crew_operator_ids';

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
  const res = await sb
    .from('pm_tasks')
    .update({
      status: 'done' as const,
      completed_at: link.activity.activity_date,
      remarks: link.remarks,
      completed_by_operator_ids: link.performerIds,
    })
    .eq('id', link.task.id)
    .eq('status', 'planned')
    .select('id');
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

  const res = await sb
    .from('pm_tasks')
    .update({ status: 'planned' as const, completed_at: null, remarks: null, completed_by_operator_ids: [] })
    .eq('id', wrongTaskId)
    .eq('status', 'done')
    .eq('completed_at', wrongCompletedAt);
  if (res.error) return { reopened: false, error: res.error.message };
  return { reopened: true, error: null };
}

async function completeSiteMatch(sb: SupabaseClient, link: PmActivityLink) {
  const { task, activity } = link;
  const { data, error } = await sb.rpc('complete_matched_pm', {
    p_task: task.id, p_log: activity.id, p_site: activity.location_id, p_day: activity.activity_date,
    p_pm_type: task.activity_type, p_log_type: activity.activity_type,
    p_performers: link.performerIds, p_remarks: link.remarks,
  });
  return { completed: data === true, error: error?.message ?? null };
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
    if (!activity.location_id) return { linked: null, performerIds: [], error: null };
    const tasks = await loadPmChoices(() => sb, activity, pmActivityTypes);
    const task = matchPlannedPmTask(activity, tasks, pmActivityTypes);
    if (!task) return { linked: null, performerIds: [], error: null };
    const rawPerformers = performerOverride ?? buildPmActualPerformerIds(activity.lead_operator_id ?? '', activity.crew_operator_ids ?? []);
    const performerIds = scopePmPerformersForRole(rawPerformers, {
      role: callerContext?.role,
      currentOperatorId: callerContext?.operatorId,
      assignedOperatorIds: task.assigned_operator_ids,
    });
    const done = await completeSiteMatch(sb, {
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

// Query the junction instead of parsing display text. Adjacent dates are suggestions only.
export async function loadPmChoices(getClient: () => SupabaseClient, activity: PmMatchActivity, types?: PmActivityTypes) {
  if (!activity.location_id) return [];
  const { data, error, count } = await getClient().from('pm_tasks')
    .select(PM_MATCH_COLUMNS.replace('pm_task_locations(', 'pm_task_locations!inner('), { count: 'exact' })
    .eq('pm_task_locations.location_id', activity.location_id)
    .eq('status', 'planned')
    .gte('scheduled_date', shiftIsoDate(activity.activity_date, -1))
    .lte('scheduled_date', shiftIsoDate(activity.activity_date, 1)).returns<PmMatchTask[]>();
  if (error) throw new Error(error.message);
  if (count != null && count > (data ?? []).length) throw new Error('Incomplete PM schedule. Review in PM Plan.');
  return pmChoices(activity, (data ?? []) as PmMatchTask[], types);
}

type SyncActivity = PmMatchActivity & { lead_operator_id: string | null; crew_operator_ids: string[] | null };
export interface PmSyncResult {
  completed: number;
  failed: number;
  firstError: string | null;
  review: string[];
}

export async function syncPmTasksFromActivityLogs(
  getClient: () => SupabaseClient,
  range: { from: string; to: string },
  pmActivityTypes?: PmActivityTypes,
): Promise<PmSyncResult> {
  const sb = getClient();
  const result: PmSyncResult = { completed: 0, failed: 0, firstError: null, review: [] };
  const tasks = sb.from('pm_tasks').select(PM_MATCH_COLUMNS, { count: 'exact' })
    .eq('status', 'planned').gte('scheduled_date', range.from).lte('scheduled_date', range.to);
  const logs = sb.from('daily_activities').select(ACTIVITY_MATCH_COLUMNS, { count: 'exact' })
    .eq('is_sample', false).in('status', ['submitted','verified'])
    .gte('activity_date', range.from).lte('activity_date', range.to);
  const [t, a] = await Promise.all([tasks, logs]);
  const error = t.error ?? a.error;
  if (error) return { ...result, firstError: error.message };
  if ([t,a].some(r => r.count != null && r.count > (r.data ?? []).length)) {
    return { ...result, firstError: 'Incomplete schedule or log list. No tasks changed.' };
  }
  const planned = (t.data ?? []) as PmMatchTask[];
  const activities = (a.data ?? []) as SyncActivity[];
  const linked = new Set(activities.map(l => l.pm_task_id).filter(Boolean));
  const available = planned.filter(p => !linked.has(p.id));
  const pairs = planPmSyncFromActivities(available, activities, pmActivityTypes);
  const matched = new Set(pairs.map(p => p.activity.id));
  for (const log of activities) {
    if (matched.has(log.id)) continue;
    const linkedTask = planned.find(p => p.id === log.pm_task_id);
    if (!log.location_id || linkedTask || (!log.pm_task_id && pmChoices(log, planned, pmActivityTypes).length)) {
      result.review.push(`${log.activity_date} · ${log.site_or_well || 'No saved site'} · ${log.activity_type}`);
    }
  }
  for (const { task, activity } of pairs) {
    const log = activity as SyncActivity;
    const outcome = await completeSiteMatch(sb, {
      task, activity,
      performerIds: buildPmActualPerformerIds(log.lead_operator_id ?? '', log.crew_operator_ids ?? []),
      remarks: 'Matched to activity on ' + activity.activity_date,
    });
    if (outcome.error) {
      result.failed++;
      result.firstError ??= outcome.error;
    } else if (outcome.completed) result.completed++;
  }
  return result;
}
