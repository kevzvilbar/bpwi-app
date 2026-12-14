import type { SupabaseClient } from '@supabase/supabase-js';
import type { JobOrderRow, ShiftHandoverRow } from './activity-types.ts';
import { getErrorMessage } from './error-utils.ts';
import { JOB_ORDER_COLUMNS, JOB_ORDER_COLUMNS_LEGACY, SHIFT_HANDOVER_COLUMNS } from './query-columns.ts';
import { isMissingSignatureSchemaError, stripSignatureColumns } from './signature-utils.ts';

function isMissingSourceActivityError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  return err.code === '42703' || err.code === 'PGRST204' || /source_activity_id/i.test(err.message ?? '');
}

function stripOptionalJobOrderCols(row: Record<string, unknown>, dropSig: boolean, dropSource: boolean): Record<string, unknown> {
  const base = dropSig ? stripSignatureColumns(row) : { ...row };
  if (dropSource && 'source_activity_id' in base) {
    const rest = { ...base };
    delete rest.source_activity_id;
    return rest;
  }
  return base;
}

export type FieldOpsApiClientFactory = () => SupabaseClient;

export async function createJobOrderRow(
  getClient: FieldOpsApiClientFactory,
  insertBody: Record<string, unknown>,
  preparedSignatureData: string | null,
): Promise<{ data: JobOrderRow | null; error: string | null }> {
  const sb = getClient();
  let { data, error } = await sb
    .from('job_orders')
    .insert(insertBody)
    .select(JOB_ORDER_COLUMNS)
    .single();
  if (error && (isMissingSignatureSchemaError(error) || isMissingSourceActivityError(error))) {
    const dropSig = isMissingSignatureSchemaError(error);
    const dropSource = isMissingSourceActivityError(error);
    ({ data, error } = await sb
      .from('job_orders')
      .insert(stripOptionalJobOrderCols(insertBody, dropSig, dropSource))
      .select(dropSource ? JOB_ORDER_COLUMNS_LEGACY : JOB_ORDER_COLUMNS)
      .single());
  }
  if (error) return { data: null, error: error.message };
  return {
    data: {
      ...(data as JobOrderRow),
      prepared_signature_data: preparedSignatureData,
    },
    error: null,
  };
}

export async function updateJobOrderStatusRow(
  getClient: FieldOpsApiClientFactory,
  jobOrderId: string,
  updates: {
    status: JobOrderRow['status'];
    completed_at: string | null;
    tat_justification?: string | null;
    verified_signature_data?: string | null;
    description?: string | null;
  },
): Promise<{ data: JobOrderRow | null; error: string | null }> {
  try {
    const sb = getClient();
    let { data, error } = await sb
      .from('job_orders')
      .update(updates)
      .eq('id', jobOrderId)
      .select(JOB_ORDER_COLUMNS)
      .single();
    if (error && (isMissingSignatureSchemaError(error) || isMissingSourceActivityError(error))) {
      const dropSig = isMissingSignatureSchemaError(error);
      const dropSource = isMissingSourceActivityError(error);
      ({ data, error } = await sb
        .from('job_orders')
        .update(stripOptionalJobOrderCols(updates, dropSig, dropSource))
        .eq('id', jobOrderId)
        .select(dropSource ? JOB_ORDER_COLUMNS_LEGACY : JOB_ORDER_COLUMNS)
        .single());
    }
    if (error) return { data: null, error: error.message };
    return {
      data: {
        ...(data as JobOrderRow),
        verified_signature_data: updates.verified_signature_data ?? null,
      },
      error: null,
    };
  } catch (err: unknown) {
    return { data: null, error: getErrorMessage(err, 'Update failed') };
  }
}

export async function updateJobOrderDetailsRow(
  getClient: FieldOpsApiClientFactory,
  jobOrderId: string,
  updates: {
    title: string;
    activity_type: string | null;
    priority: JobOrderRow['priority'];
    area_code_id: string | null;
    site_or_well: string | null;
    description: string | null;
    assigned_operator_ids: string[];
    estimated_hours: number | null;
  },
): Promise<{ data: JobOrderRow | null; error: string | null }> {
  try {
    const sb = getClient();
    let { data, error } = await sb
      .from('job_orders')
      .update(updates)
      .eq('id', jobOrderId)
      .select(JOB_ORDER_COLUMNS)
      .single();
    if (error && isMissingSourceActivityError(error)) {
      ({ data, error } = await sb
        .from('job_orders')
        .update(updates)
        .eq('id', jobOrderId)
        .select(JOB_ORDER_COLUMNS_LEGACY)
        .single());
    }
    if (error) return { data: null, error: error.message };
    return { data: data as JobOrderRow, error: null };
  } catch (err: unknown) {
    return { data: null, error: getErrorMessage(err, 'Update failed') };
  }
}

export async function approveChangeRequestRpc<T = unknown>(
  getClient: FieldOpsApiClientFactory,
  params: {
    requestId: string;
    approveIds: string[];
    rejectIds: string[] | null;
    reviewNotes: string | null;
    forceConflicts: boolean;
    allowSelfOverride: boolean;
  },
): Promise<{ data: T | null; error: string | null }> {
  try {
    const { data, error } = await getClient().rpc('approve_change_request', {
      p_request_id: params.requestId,
      p_item_ids: params.approveIds,
      p_reject_item_ids: params.rejectIds,
      p_review_notes: params.reviewNotes,
      p_force_conflicts: params.forceConflicts,
      p_allow_self_override: params.allowSelfOverride,
    });
    if (error) return { data: null, error: error.message };
    return { data: (data ?? null) as T | null, error: null };
  } catch (err: unknown) {
    return { data: null, error: getErrorMessage(err, 'Network error during review') };
  }
}

export async function rejectChangeRequestRpc(
  getClient: FieldOpsApiClientFactory,
  requestId: string,
  reason: string,
): Promise<{ error: string | null }> {
  try {
    const { error } = await getClient().rpc('reject_change_request', {
      p_request_id: requestId,
      p_reason: reason,
    });
    return { error: error ? error.message : null };
  } catch (err: unknown) {
    return { error: getErrorMessage(err, 'Network error during rejection') };
  }
}

export async function insertShiftHandoverRow(
  getClient: FieldOpsApiClientFactory,
  payload: Record<string, unknown>,
): Promise<{ data: ShiftHandoverRow | null; error: string | null }> {
  try {
    const { data, error } = await getClient()
      .from('shift_handovers')
      .insert(payload)
      .select(SHIFT_HANDOVER_COLUMNS)
      .single();
    if (error) return { data: null, error: error.message };
    return { data: data as ShiftHandoverRow, error: null };
  } catch (err: unknown) {
    return { data: null, error: getErrorMessage(err, 'Handover save failed') };
  }
}

export interface ActiveEditGrantLite {
  starts_at: string;
  ends_at: string;
  date_from: string | null;
  date_to: string | null;
  note: string | null;
}

export async function fetchActiveEditGrant(
  getClient: FieldOpsApiClientFactory,
  userId: string,
  nowIso: string,
): Promise<ActiveEditGrantLite | null> {
  const { data } = await getClient()
    .from('edit_grants')
    .select('starts_at, ends_at, date_from, date_to, note')
    .eq('user_id', userId)
    .is('revoked_at', null)
    .lte('starts_at', nowIso)
    .gt('ends_at', nowIso)
    .order('ends_at', { ascending: false })
    .limit(1);
  return ((data ?? [])[0] as ActiveEditGrantLite | undefined) ?? null;
}

export async function fetchActivityPrintSignatures(
  getClient: FieldOpsApiClientFactory,
  actId: string,
): Promise<{ signature: string | null; prepared: string | null; verified: string | null }> {
  const sb = getClient();
  let res: { data: unknown; error: { code?: string; message?: string } | null } = await sb
    .from('daily_activities')
    .select('signature_data, prepared_signature_data, verified_signature_data')
    .eq('id', actId)
    .maybeSingle();
  if (res.error && isMissingSignatureSchemaError(res.error)) {
    res = await sb
      .from('daily_activities')
      .select('signature_data')
      .eq('id', actId)
      .maybeSingle();
  }
  const row = (res.data ?? null) as Record<string, unknown> | null;
  return {
    signature: (row?.signature_data as string | null | undefined) ?? null,
    prepared: (row?.prepared_signature_data as string | null | undefined) ?? null,
    verified: (row?.verified_signature_data as string | null | undefined) ?? null,
  };
}

export async function fetchJobOrderPrintSignatures(
  getClient: FieldOpsApiClientFactory,
  joId: string,
): Promise<{ prepared: string | null; verified: string | null } | null> {
  const { data, error } = await getClient()
    .from('job_orders')
    .select('prepared_signature_data, verified_signature_data')
    .eq('id', joId)
    .maybeSingle();
  if (error) return null;
  const row = (data ?? null) as Record<string, unknown> | null;
  return {
    prepared: (row?.prepared_signature_data as string | null | undefined) ?? null,
    verified: (row?.verified_signature_data as string | null | undefined) ?? null,
  };
}

export async function fetchVerifierProfileLookup<T>(
  getClient: FieldOpsApiClientFactory,
  verifiedById: string,
): Promise<T | null> {
  const { data } = await getClient()
    .from('user_profiles')
    .select('id, full_name, job_title, role')
    .eq('id', verifiedById)
    .maybeSingle();
  return (data ?? null) as T | null;
}
