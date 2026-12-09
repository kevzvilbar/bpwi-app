import type { SupabaseClient } from '@supabase/supabase-js';
import type { DailyActivityRow } from './activity-types.ts';
import { DAILY_ACTIVITY_LIST_COLUMNS } from './query-columns.ts';
import { isMissingSignatureSchemaError } from './signature-utils.ts';

/**
 * Data access for verifying / flagging / un-verifying `daily_activities` rows.
 *
 * Every verification write tries to stamp `verified_signature_data` first and, when the database predates the
 * signature columns (migration not applied yet), retries without it. That retry used to be copy-pasted into three
 * handlers in ActivitiesMonitor; it now lives here once, with the returned rows carrying the stamped signature.
 */

export interface VerificationPatch {
  status: DailyActivityRow['status'];
  verified_by: string | null;
  verified_at: string | null;
  review_note: string | null;
}

export interface UpdateResult<T> {
  data: T;
  error: { message: string; code?: string } | null;
}

type Sb = Pick<SupabaseClient, 'from'>;

/** Update one activity and return the refreshed row (with `verified_signature_data` set to `signature`). */
export async function updateActivityVerification(
  sb: Sb,
  id: string,
  patch: VerificationPatch,
  signature: string | null,
): Promise<UpdateResult<DailyActivityRow | null>> {
  const run = (body: Record<string, unknown>) =>
    sb.from('daily_activities').update(body).eq('id', id).select(DAILY_ACTIVITY_LIST_COLUMNS).single();

  let { data, error } = await run({ ...patch, verified_signature_data: signature });
  if (error && isMissingSignatureSchemaError(error)) {
    ({ data, error } = await run({ ...patch }));
  }
  if (error || !data) return { data: null, error: error ?? null };
  return { data: { ...(data as unknown as DailyActivityRow), verified_signature_data: signature }, error: null };
}

/** Apply the same patch to many activities and return the refreshed rows. */
export async function updateActivitiesVerification(
  sb: Sb,
  ids: string[],
  patch: VerificationPatch,
  signature: string | null,
): Promise<UpdateResult<DailyActivityRow[]>> {
  const run = (body: Record<string, unknown>) =>
    sb.from('daily_activities').update(body).in('id', ids).select(DAILY_ACTIVITY_LIST_COLUMNS);

  let { data, error } = await run({ ...patch, verified_signature_data: signature });
  if (error && isMissingSignatureSchemaError(error)) {
    ({ data, error } = await run({ ...patch }));
  }
  if (error) return { data: [], error };
  const rows = ((data ?? []) as unknown as DailyActivityRow[]).map((r) => ({ ...r, verified_signature_data: signature }));
  return { data: rows, error: null };
}
