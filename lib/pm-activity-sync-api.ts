import type { SupabaseClient } from '@supabase/supabase-js';
import { isMissingCompletedByColumnError, buildPmActualPerformerIds } from './pm-credit.ts';
import {
  planPmSyncFromActivities,
  matchPlannedPmTask,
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
  const act = await sb.from('daily_activities').update({ pm_task_id: link.task.id }).eq('id', link.activity.id).is('pm_task_id', null);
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

export interface PmSyncResult {
  completed: number;
  failed: number;
  firstError: string | null;
}

/** Completes planned PM tasks that already have a matching, unlinked log made in the range (a day either side of it counts). */
export async function syncPmTasksFromActivityLogs(
  getClient: () => SupabaseClient,
  range: { from: string; to: string },
  pmActivityTypes?: PmActivityTypes,
): Promise<PmSyncResult> {
  const sb = getClient();
  const [tasksRes, actsRes] = await Promise.all([
    sb
      .from('pm_tasks')
      .select(PM_MATCH_COLUMNS)
      .eq('status', 'planned')
      .gte('scheduled_date', shiftIsoDate(range.from, -PM_MATCH_WINDOW_DAYS))
      .lte('scheduled_date', shiftIsoDate(range.to, PM_MATCH_WINDOW_DAYS))
      .limit(2000),
    sb
      .from('daily_activities')
      .select(ACTIVITY_MATCH_COLUMNS)
      .is('pm_task_id', null)
      .eq('is_sample', false)
      .in('status', ['submitted', 'verified'])
      .gte('activity_date', range.from)
      .lte('activity_date', range.to)
      .limit(5000),
  ]);
  const loadError = tasksRes.error ?? actsRes.error;
  if (loadError) return { completed: 0, failed: 0, firstError: loadError.message };

  const acts = (actsRes.data ?? []) as Array<PmMatchActivity & { lead_operator_id: string | null; crew_operator_ids: string[] | null }>;
  const byId = new Map(acts.map((a) => [a.id, a]));
  const pairs: PmActivityPair[] = planPmSyncFromActivities((tasksRes.data ?? []) as PmMatchTask[], acts, pmActivityTypes);
  let completed = 0;
  let failed = 0;
  let firstError: string | null = null;
  for (const { task, activity } of pairs) {
    const full = byId.get(activity.id);
    const res = await completePmTaskFromActivity(sb, {
      task,
      activity,
      performerIds: buildPmActualPerformerIds(full?.lead_operator_id ?? '', full?.crew_operator_ids ?? []),
      remarks: `Logged via field activity (${activity.activity_type})`,
    });
    if (res.error) {
      failed += 1;
      firstError ??= res.error;
    } else {
      completed += 1;
    }
  }
  return { completed, failed, firstError };
}
