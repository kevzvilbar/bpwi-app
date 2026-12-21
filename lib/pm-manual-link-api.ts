import type { SupabaseClient } from '@supabase/supabase-js';
import { resolveActivityTypeFromPm } from './activity-types.ts';
import { shiftIsoDate } from './pm-activity-match.ts';
import { completePmTaskFromActivity, reopenWrongDayPmTask } from './pm-activity-sync-api.ts';
import { buildPmActualPerformerIds } from './pm-credit.ts';
import {
  PM_MANUAL_LINK_WINDOW_DAYS,
  explainSkippedPmLogs,
  rankPmLinkCandidates,
  type PmSkippedLog,
  type PmLinkCandidate,
  type PmLinkLog,
  type PmLinkedElsewhere,
  type PmLinkTask,
} from './pm-log-candidates.ts';

type PmActivityTypes = Array<{ code: string; label: string; short_label?: string }>;
const LOG_COLUMNS = 'id, activity_type, activity_date, site_or_well, location_id, pm_task_id, status, is_sample, lead_operator_id, crew_operator_ids';

/** The task fields the manual link needs; `id` is the pm_tasks row. */
export type PmManualLinkTask = PmLinkTask & { id: string; assigned_operator_ids?: string[] | null };

/** Logs a person can pick to say "this log is the work for that PM". Never throws. */
export async function fetchPmLinkCandidates(
  getClient: () => SupabaseClient,
  task: PmManualLinkTask,
  pmActivityTypes?: PmActivityTypes,
): Promise<{ candidates: PmLinkCandidate[]; skipped: PmSkippedLog[]; error: string | null }> {
  try {
    const sb = getClient();
    const sites = await sb.from('pm_task_locations').select('location_id').eq('pm_task_id', task.id);
    if (sites.error) return { candidates: [], skipped: [], error: sites.error.message };
    const linkedTask = { ...task, locationIds: (sites.data ?? []).map(row=>row.location_id).filter(Boolean) };
    const { data, error } = await sb
      .from('daily_activities')
      .select(LOG_COLUMNS)
      .eq('is_sample', false)
      .eq('activity_type', resolveActivityTypeFromPm(task, pmActivityTypes))
      .gte('activity_date', shiftIsoDate(task.scheduled_date, -PM_MANUAL_LINK_WINDOW_DAYS))
      .lte('activity_date', shiftIsoDate(task.scheduled_date, PM_MANUAL_LINK_WINDOW_DAYS))
      .order('activity_date', { ascending: false })
      .limit(500);
    if (error) return { candidates: [], skipped: [], error: error.message };
    const logs = (data ?? []) as PmLinkLog[];
    // Logs linked to a different PM: look that PM up so a wrong-day link can be offered as a move.
    const otherIds = [...new Set(logs.map((l) => l.pm_task_id).filter((id): id is string => Boolean(id) && id !== task.id))];
    if (otherIds.length > 0) {
      const others = await getClient().from('pm_tasks').select('id, scheduled_date, status, completed_at').in('id', otherIds);
      const byId = new Map(((others.data ?? []) as PmLinkedElsewhere[]).map((t) => [t.id, t]));
      for (const l of logs) l.linkedPm = l.pm_task_id ? (byId.get(l.pm_task_id) ?? null) : null;
    }
    return {
      candidates: rankPmLinkCandidates(linkedTask, logs, pmActivityTypes),
      skipped: explainSkippedPmLogs(linkedTask, logs, pmActivityTypes),
      error: null,
    };
  } catch (err) {
    return { candidates: [], skipped: [], error: err instanceof Error ? err.message : 'Could not load activity logs.' };
  }
}

/**
 * Marks the still-planned PM done on the log's date, credits the log's lead and crew, and links the log to it.
 * Refuses (without changing anything) when the PM is no longer planned.
 */
export async function linkLogToPmTask(
  getClient: () => SupabaseClient,
  task: PmManualLinkTask,
  log: PmLinkLog,
): Promise<{ ok: boolean; errorMessage: string | null }> {
  const sb = getClient();
  const from = log.pm_task_id && log.pm_task_id !== task.id ? (log.linkedPm ?? null) : null;
  const res = await completePmTaskFromActivity(sb, {
    task: { ...task, locations: task.locations, status: 'planned', assigned_operator_ids: task.assigned_operator_ids ?? null },
    activity: log,
    relinkFromTaskId: from?.id,
    performerIds: buildPmActualPerformerIds(log.lead_operator_id ?? '', log.crew_operator_ids ?? []),
    remarks: `Linked to the activity log of ${log.activity_date}${log.site_or_well ? ` (${log.site_or_well})` : ''}`,
  });
  if (res.error) return { ok: false, errorMessage: res.error };
  if (!res.completed) return { ok: false, errorMessage: 'This PM is no longer planned (someone completed or changed it). Refresh and check.' };
  // The log was moved off a PM it had completed on the wrong day: put that PM back to planned unless another log covers it.
  if (from?.status === 'done' && from.completed_at) {
    const reopened = await reopenWrongDayPmTask(sb, from.id, from.completed_at);
    if (reopened.error) return { ok: true, errorMessage: `Linked, but the earlier PM could not be reopened: ${reopened.error}` };
  }
  return { ok: true, errorMessage: null };
}
