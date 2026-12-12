import type { SupabaseClient } from '@supabase/supabase-js';
import { AREA_CODE_COLUMNS, SHIFT_TYPE_COLUMNS } from './query-columns.ts';
import { assignUserToOrgPositionRpc, type OrgChartMutationClient } from './org-chart-api.ts';

export type SetupApiClientFactory = () => SupabaseClient;

const OP_RETURN_COLS =
  'id, full_name, position, default_station, sort_order, is_active, department_head_id';
const PROFILE_RETURN_COLS = 'id, full_name, role, is_active, operator_id, job_title, can_approve';
const PERSON_COLS = 'id, full_name, role, is_active, job_title, can_approve';
const GRANT_COLS = 'id, user_id, starts_at, ends_at, date_from, date_to, note, revoked_at, created_at';
const HOLIDAY_COLS = 'id, holiday_date, name, holiday_type';

export async function assignSetupUserToOrgPosition(
  getClient: SetupApiClientFactory,
  userId: string,
  newPosId: string | null,
): Promise<{ error: string | null }> {
  const sb = getClient();
  return assignUserToOrgPositionRpc(
    sb as unknown as Pick<OrgChartMutationClient, 'rpc'>,
    userId,
    newPosId,
  );
}

export async function saveOrgAllowedSignupDomains(
  getClient: SetupApiClientFactory,
  orgId: string,
  domains: string[],
): Promise<{ error: string | null }> {
  const { error } = await getClient()
    .from('organizations')
    .update({ allowed_signup_domains: domains })
    .eq('id', orgId);
  return { error: error ? error.message : null };
}

export async function fetchRecentAuditLogs<T>(
  getClient: SetupApiClientFactory,
  limit = 50,
): Promise<{ data: T[]; error: string | null }> {
  const { data, error } = await getClient()
    .from('audit_logs')
    .select('id, created_at, user_id, action, table_name, record_id, old_value, new_value')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) return { data: [], error: error.message };
  return { data: (data ?? []) as T[], error: null };
}

export async function saveSetupTableRow(
  getClient: SetupApiClientFactory,
  table: string,
  orgId: string,
  row: { id?: string } & Record<string, unknown>,
): Promise<{ data: unknown; error: string | null }> {
  const { id, ...rest } = row;
  const sb = getClient();

  let res: { data: unknown; error: { message: string } | null };
  switch (table) {
    case 'operators':
      res = id
        ? await sb.from('operators').update(rest).eq('id', id).select(OP_RETURN_COLS).single()
        : await sb
            .from('operators')
            .insert({ ...rest, organization_id: orgId })
            .select(OP_RETURN_COLS)
            .single();
      break;
    case 'shift_types':
      res = id
        ? await sb.from('shift_types').update(rest).eq('id', id).select(SHIFT_TYPE_COLUMNS).single()
        : await sb
            .from('shift_types')
            .insert({ ...rest, organization_id: orgId })
            .select(SHIFT_TYPE_COLUMNS)
            .single();
      break;
    case 'area_codes':
      res = id
        ? await sb.from('area_codes').update(rest).eq('id', id).select(AREA_CODE_COLUMNS).single()
        : await sb
            .from('area_codes')
            .insert({ ...rest, organization_id: orgId })
            .select(AREA_CODE_COLUMNS)
            .single();
      break;
    case 'user_profiles':
      res = id
        ? await sb
            .from('user_profiles')
            .update(rest)
            .eq('id', id)
            .select(PROFILE_RETURN_COLS)
            .single()
        : { data: null, error: { message: 'User profile id is required for updates.' } };
      break;
    default:
      res = { data: null, error: { message: `Unsupported setup table: ${table}` } };
  }

  return { data: res.data, error: res.error ? res.error.message : null };
}

export async function deleteSetupTableRow(
  getClient: SetupApiClientFactory,
  table: string,
  id: string,
): Promise<{ error: string | null }> {
  const sb = getClient();
  let error: { message: string } | null = null;
  if (table === 'operators') ({ error } = await sb.from('operators').delete().eq('id', id));
  else if (table === 'shift_types') ({ error } = await sb.from('shift_types').delete().eq('id', id));
  else if (table === 'area_codes') ({ error } = await sb.from('area_codes').delete().eq('id', id));
  else error = { message: `Unsupported delete table: ${table}` };

  if (!error) return { error: null };
  const msgLower = error.message.toLowerCase();
  if (
    msgLower.includes('foreign key') ||
    msgLower.includes('restrict') ||
    msgLower.includes('violates')
  ) {
    return {
      error:
        table === 'operators'
          ? 'Cannot delete: this operator has schedule, standby, leave, or request history. Use Deactivate instead.'
          : 'Cannot delete: it is still used in the schedule.',
    };
  }
  return { error: error.message };
}

export async function updateDepartmentHeadContact<T>(
  getClient: SetupApiClientFactory,
  id: string,
  jobTitle: string | null,
  phoneNumber: string | null,
): Promise<{ data: T | null; error: string | null }> {
  const { data, error } = await getClient()
    .from('user_profiles')
    .update({ job_title: jobTitle, phone_number: phoneNumber })
    .eq('id', id)
    .select(PERSON_COLS)
    .single();
  if (error) return { data: null, error: error.message };
  return { data: data as T, error: null };
}

export async function setDelegatedApprover<T>(
  getClient: SetupApiClientFactory,
  id: string,
  canApprove: boolean,
): Promise<{ data: T | null; error: string | null }> {
  const { data, error } = await getClient()
    .from('user_profiles')
    .update({ can_approve: canApprove })
    .eq('id', id)
    .select(PERSON_COLS)
    .single();
  if (error) return { data: null, error: error.message };
  return { data: data as T, error: null };
}

export async function createEditGrant<T>(
  getClient: SetupApiClientFactory,
  payload: {
    organization_id: string;
    user_id: string;
    starts_at: string;
    ends_at: string;
    date_from: string | null;
    date_to: string | null;
    note: string | null;
  },
): Promise<{ data: T | null; error: string | null }> {
  const { data, error } = await getClient()
    .from('edit_grants')
    .insert(payload)
    .select(GRANT_COLS)
    .single();
  if (error) return { data: null, error: error.message };
  return { data: data as T, error: null };
}

export async function revokeEditGrant<T>(
  getClient: SetupApiClientFactory,
  grantId: string,
): Promise<{ data: T | null; error: string | null }> {
  const sb = getClient();
  const { data: auth } = await sb.auth.getUser();
  const { data, error } = await sb
    .from('edit_grants')
    .update({ revoked_at: new Date().toISOString(), revoked_by: auth.user?.id ?? null })
    .eq('id', grantId)
    .select(GRANT_COLS)
    .single();
  if (error) return { data: null, error: error.message };
  return { data: data as T, error: null };
}

export async function upsertHoliday<T>(
  getClient: SetupApiClientFactory,
  row: {
    organization_id: string;
    holiday_date: string;
    name: string;
    holiday_type: string;
  },
): Promise<{ data: T | null; error: string | null }> {
  const { data, error } = await getClient()
    .from('holidays')
    .upsert(row, { onConflict: 'organization_id,holiday_date' })
    .select(HOLIDAY_COLS)
    .single();
  if (error) return { data: null, error: error.message };
  return { data: data as T, error: null };
}

export async function upsertHolidayBatch<T>(
  getClient: SetupApiClientFactory,
  rows: Array<{
    organization_id: string;
    holiday_date: string;
    name: string;
    holiday_type: string;
  }>,
): Promise<{ data: T[]; error: string | null }> {
  const { data, error } = await getClient()
    .from('holidays')
    .upsert(rows, { onConflict: 'organization_id,holiday_date' })
    .select(HOLIDAY_COLS);
  if (error) return { data: [], error: error.message };
  return { data: (data ?? []) as T[], error: null };
}

export async function deleteHoliday(
  getClient: SetupApiClientFactory,
  id: string,
): Promise<{ error: string | null }> {
  const { error } = await getClient().from('holidays').delete().eq('id', id);
  return { error: error ? error.message : null };
}
