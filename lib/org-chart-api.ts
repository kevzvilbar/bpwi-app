import type { SupabaseClient } from '@supabase/supabase-js';
import type { OrgPositionRow } from './org-chart.ts';
import { ORG_POSITION_COLUMNS } from './query-columns.ts';
import type { Database } from './supabase/database.types.ts';

export interface OrgChartMutationClient {
  rpc: (
    fn: string,
    args?: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>;
  from: (table: string) => {
    select: (cols: string) => {
      eq: (col: string, val: string) => {
        order: (
          col: string,
        ) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>;
      };
    };
    insert: (payload: Record<string, unknown>) => {
      select: (cols: string) => {
        single: () => PromiseLike<{ data: unknown; error: { message: string } | null }>;
      };
    };
    update: (payload: Record<string, unknown>) => {
      eq: (col: string, val: string) => {
        select: (cols: string) => {
          single: () => PromiseLike<{ data: unknown; error: { message: string } | null }>;
        };
      };
    };
    delete: () => {
      eq: (col: string, val: string) => PromiseLike<{ error: { message: string } | null }>;
    };
  };
}

export type OrgChartClient = OrgChartMutationClient | SupabaseClient<Database> | SupabaseClient;

function asOrgMutationClient(client: OrgChartClient): OrgChartMutationClient {
  return client as OrgChartMutationClient;
}

export async function saveOrgPosition(
  client: OrgChartClient,
  payload: Record<string, unknown>,
  editingId?: string | null,
): Promise<{ data: OrgPositionRow | null; error: string | null }> {
  const c = asOrgMutationClient(client);
  const res = editingId
    ? await c.from('org_positions').update(payload).eq('id', editingId).select(ORG_POSITION_COLUMNS).single()
    : await c.from('org_positions').insert(payload).select(ORG_POSITION_COLUMNS).single();
  if (res.error || !res.data) {
    return { data: null, error: res.error?.message ?? 'Failed to save position.' };
  }
  return { data: res.data as OrgPositionRow, error: null };
}

export async function deleteOrgPosition(
  client: OrgChartClient,
  posId: string,
): Promise<{ error: string | null }> {
  const c = asOrgMutationClient(client);
  const { error } = await c.from('org_positions').delete().eq('id', posId);
  return { error: error ? error.message : null };
}

export async function restructureOrgPositions(
  client: OrgChartClient,
  opts: { orgId: string; sourceId: string; targetId: string; archiveSource: boolean },
): Promise<{
  movedCount: number;
  positions: OrgPositionRow[] | null;
  error: string | null;
}> {
  const c = asOrgMutationClient(client);
  const rpcRes = await c.rpc('restructure_org_positions', {
    p_source_id: opts.sourceId,
    p_target_id: opts.targetId,
    p_archive_source: opts.archiveSource,
  });
  if (rpcRes.error) {
    return { movedCount: 0, positions: null, error: rpcRes.error.message };
  }

  const refreshed = await c
    .from('org_positions')
    .select(ORG_POSITION_COLUMNS)
    .eq('organization_id', opts.orgId)
    .order('sort_order');
  if (refreshed.error) {
    return { movedCount: 0, positions: null, error: refreshed.error.message };
  }

  const movedCount =
    typeof (rpcRes.data as { moved_count?: unknown } | null)?.moved_count === 'number'
      ? (rpcRes.data as { moved_count: number }).moved_count
      : 0;

  return {
    movedCount,
    positions: (refreshed.data ?? []) as OrgPositionRow[],
    error: null,
  };
}

export async function assignUserToOrgPositionRpc(
  client: Pick<OrgChartMutationClient, 'rpc'> | Pick<SupabaseClient<Database>, 'rpc'> | Pick<SupabaseClient, 'rpc'>,
  userId: string,
  positionId: string | null,
): Promise<{ error: string | null }> {
  const c = client as Pick<OrgChartMutationClient, 'rpc'>;
  const { error } = await c.rpc('assign_user_to_position', {
    p_user_id: userId,
    p_position_id: positionId || null,
  });
  return { error: error ? error.message : null };
}

export async function updateOrgChartMetaRpc(
  client: Pick<OrgChartMutationClient, 'rpc'> | Pick<SupabaseClient<Database>, 'rpc'> | Pick<SupabaseClient, 'rpc'>,
  orgId: string,
  meta: Record<string, unknown>,
): Promise<{ error: string | null }> {
  const c = client as Pick<OrgChartMutationClient, 'rpc'>;
  const { error } = await c.rpc('update_org_chart_meta', { p_org_id: orgId, p_meta: meta });
  return { error: error ? error.message : null };
}

