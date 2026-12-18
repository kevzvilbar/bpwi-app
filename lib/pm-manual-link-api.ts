import type { SupabaseClient } from '@supabase/supabase-js';
import { resolveActivityTypeFromPm } from './activity-types.ts';
import { shiftIsoDate } from './pm-activity-match.ts';
import { completePmTaskFromActivity } from './pm-activity-sync-api.ts';
import { buildPmActualPerformerIds } from './pm-credit.ts';
import {
  PM_MANUAL_LINK_WINDOW_DAYS,
  explainSkippedPmLogs,
  rankPmLinkCandidates,
  type PmSkippedLog,
  type PmLinkCandidate,
  type PmLinkLog,
  type PmLinkTask,
} from './pm-log-candidates.ts';

type PmActivityTypes = Array<{ code: string; label: string; short_label?: string }>;
const LOG_COLUMNS = 'id, activity_type, activity_date, site_or_well, pm_task_id, status, is_sample, lead_operator_id, crew_operator_ids';

/** The task fields the manual link needs; `id` is the pm_tasks row. */
export type PmManualLinkTask = PmLinkTask & { id: string; assigned_operator_ids?: string[] | null };

/** Logs a person can pick to say "this log is the work for that PM". Never throws. */
export async function fetchPmLinkCandidates(
  getClient: () => SupabaseClient,
  task: PmManualLinkTask,
  pmActivityTypes?: PmActivityTypes,
): Promise<{ candidates: PmLinkCandidate[]; skipped: PmSkippedLog[]; error: string | null }> {
  try {
    const { data, error } = await getClient()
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
    return {
      candidates: rankPmLinkCandidates(task, logs, pmActivityTypes),
      skipped: explainSkippedPmLogs(task, logs, pmActivityTypes),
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
  const res = await completePmTaskFromActivity(getClient(), {
    task: { ...task, locations: task.locations, status: 'planned', assigned_operator_ids: task.assigned_operator_ids ?? null },
    activity: log,
    performerIds: buildPmActualPerformerIds(log.lead_operator_id ?? '', log.crew_operator_ids ?? []),
    remarks: `Linked to the activity log of ${log.activity_date}${log.site_or_well ? ` (${log.site_or_well})` : ''}`,
  });
  if (res.error) return { ok: false, errorMessage: res.error };
  if (!res.completed) return { ok: false, errorMessage: 'This PM is no longer planned (someone completed or changed it). Refresh and check.' };
  return { ok: true, errorMessage: null };
}
