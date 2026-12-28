import type { SupabaseClient } from '@supabase/supabase-js';
import type { DailyActivityRow } from './activity-types.ts';
import { getErrorMessage } from './error-utils.ts';
import { fetchAllPages } from './query-pagination.ts';
import { DAILY_ACTIVITY_LIST_COLUMNS, DAILY_ACTIVITY_WATER_LOSS_COLUMNS } from './query-columns.ts';
import { isMissingSignatureSchemaError } from './signature-utils.ts';
import type { SampleCleanupHealth } from './sample-logs.ts';
import type { WaterLossRawRow } from './water-loss-tabulation.ts';

export type ActivityOpsClientFactory = () => SupabaseClient;

export interface ActivityRevisionRow {
  id: string;
  revision_no: number;
  previous_status: string;
  previous_review_note: string | null;
  previous_site_or_well: string | null;
  previous_notes: string | null;
  previous_details: Record<string, unknown>;
  created_at: string;
  /** Set when an admin corrected the date or time (migration 104), with what it was before. */
  correction_reason?: string | null;
  previous_activity_date?: string | null;
  previous_started_at?: string | null;
  previous_completed_at?: string | null;
}

export interface PumpFrequencyActivityRow {
  id: string;
  site_or_well: string | null;
  started_at: string | null;
  created_at: string;
  details: Record<string, unknown> | null;
}

export async function fetchActivityRevisions(
  getClient: ActivityOpsClientFactory,
  activityId: string,
): Promise<ActivityRevisionRow[]> {
  try {
    const { data, error } = await getClient()
      .from('daily_activity_revisions')
      .select(
        'id, revision_no, previous_status, previous_review_note, previous_site_or_well, previous_notes, previous_details, created_at, correction_reason, previous_activity_date, previous_started_at, previous_completed_at',
      )
      .eq('activity_id', activityId)
      .order('revision_no', { ascending: false });
    if (error || !Array.isArray(data)) return [];
    const rows: unknown = data;
    return rows as ActivityRevisionRow[];
  } catch {
    return [];
  }
}

export interface ActivityTimeCorrection {
  activityId: string;
  date: string;
  startedAt: string | null;
  completedAt: string;
  reason: string;
}

/** Admin-only; the database checks the role and keeps the previous values. Returns an error message or null. */
export async function correctActivityTime(getClient: ActivityOpsClientFactory, c: ActivityTimeCorrection): Promise<string | null> {
  const { error } = await getClient().rpc('correct_activity_time', {
    p_activity_id: c.activityId, p_date: c.date, p_started_at: c.startedAt, p_completed_at: c.completedAt, p_reason: c.reason,
  });
  return error ? error.message : null;
}

export async function fetchSampleCleanupHealth(
  getClient: ActivityOpsClientFactory,
): Promise<SampleCleanupHealth | null> {
  try {
    const { data, error } = await getClient().rpc('sample_cleanup_health');
    if (error) return null;
    return (data ?? null) as SampleCleanupHealth | null;
  } catch {
    /* migration 035 not applied yet, or offline: stay silent */
    return null;
  }
}

export async function saveUserSignatureRpc(
  getClient: ActivityOpsClientFactory,
  signatureData: string | null,
): Promise<{ error: string | null }> {
  try {
    const { error } = await getClient().rpc('save_my_signature', {
      p_signature_data: signatureData,
    });
    if (error) {
      if (isMissingSignatureSchemaError(error)) {
        return {
          error:
            'Apply migrations 058 and 059 (059_server_bound_signatures_and_private_table.sql) in Supabase first to save profile signatures.',
        };
      }
      return { error: error.message };
    }
    return { error: null };
  } catch (ex: unknown) {
    return { error: getErrorMessage(ex, 'Failed to save signature.') };
  }
}

export async function updateOrganizationBranding(
  getClient: ActivityOpsClientFactory,
  orgId: string,
  appTitle: string,
  orgName: string,
): Promise<{ error: string | null }> {
  const { error } = await getClient()
    .from('organizations')
    .update({ app_title: appTitle, name: orgName })
    .eq('id', orgId);
  return { error: error ? error.message : null };
}

export async function deleteDailyActivityRow(
  getClient: ActivityOpsClientFactory,
  activityId: string,
): Promise<{ deleted: boolean; error: string | null }> {
  const { data, error } = await getClient()
    .from('daily_activities')
    .delete()
    .eq('id', activityId)
    .select('id');
  if (error) return { deleted: false, error: error.message };
  if (!data || data.length === 0) {
    return { deleted: false, error: 'Could not delete activity: reviewed logs cannot be deleted.' };
  }
  return { deleted: true, error: null };
}

export async function updateActivityPhotoHold(
  getClient: ActivityOpsClientFactory,
  activityId: string,
  nextHold: boolean,
  userId: string,
): Promise<{ data: DailyActivityRow | null; error: string | null }> {
  const { data, error } = await getClient()
    .from('daily_activities')
    .update({
      photo_hold: nextHold,
      photo_hold_by: nextHold ? userId : null,
      photo_hold_at: nextHold ? new Date().toISOString() : null,
    })
    .eq('id', activityId)
    .select(DAILY_ACTIVITY_LIST_COLUMNS)
    .single();
  if (error) return { data: null, error: error.message };
  const row: unknown = data;
  return { data: row as DailyActivityRow, error: null };
}

export async function updateMobilePmTaskStatus(
  getClient: ActivityOpsClientFactory,
  taskId: string,
  basePayload: Record<string, unknown>,
  completedByOperatorIds: string[],
): Promise<{ error: string | null }> {
  try {
    const { error } = await getClient()
      .from('pm_tasks')
      .update({ ...basePayload, completed_by_operator_ids: completedByOperatorIds })
      .eq('id', taskId);
    return { error: error ? error.message : null };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : 'PM task update failed' };
  }
}

export async function fetchPumpFrequencyActivities(
  getClient: ActivityOpsClientFactory,
  sinceDate: string,
): Promise<{ data: PumpFrequencyActivityRow[] | null; error: string | null }> {
  try {
    const sb = getClient();
    const { data, error } = await fetchAllPages((from, to) =>
      sb
        .from('daily_activities')
        .select('id, site_or_well, started_at, created_at, details')
        .eq('activity_type', 'pump_monitoring')
        .gte('activity_date', sinceDate)
        .order('created_at', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to),
    );
    if (error) return { data: null, error: error.message };
    const rows: unknown = data;
    return { data: rows as PumpFrequencyActivityRow[], error: null };
  } catch (err: unknown) {
    return { data: null, error: getErrorMessage(err, 'Failed to load pump frequency logs') };
  }
}

export async function fetchWaterLossActivities(
  getClient: ActivityOpsClientFactory,
  fromDate: string,
  toDate: string,
): Promise<{ data: WaterLossRawRow[]; error: string }> {
  const sb = getClient();
  const out: WaterLossRawRow[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb
      .from('daily_activities')
      .select(DAILY_ACTIVITY_WATER_LOSS_COLUMNS)
      .eq('is_sample', false)
      .in('activity_type', ['backwash', 'flushing'])
      .gte('activity_date', fromDate)
      .lte('activity_date', toDate)
      .order('activity_date', { ascending: false })
      .order('id', { ascending: true })
      .range(from, from + 999);
    if (error) return { data: out, error: error.message };
    const batch = (data ?? []) as WaterLossRawRow[];
    out.push(...batch);
    if (batch.length < 1000) break;
  }
  return { data: out, error: '' };
}
