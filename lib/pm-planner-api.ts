import type { SupabaseClient } from '@supabase/supabase-js';
import { buildPmSeriesPrefix, expandPmTaskGroups } from './pm-locations.ts';
import { resolveTaskAssetForLocations, type GensetRow } from './gensets.ts';

export type PmApiClientFactory = () => SupabaseClient;

export interface SavePmTaskInput {
  id?: string;
  orgId: string;
  activityType: string;
  title: string;
  locations: string[];
  splitLocations: boolean;
  assetInput: string;
  gensets: GensetRow[];
  assignees: string[];
  completedBy: string[];
  date: string;
  repeatDates: string[];
  today: string;
  status: 'planned' | 'done' | 'postponed';
  remarks: string;
}

export async function savePmTaskOrSeries(
  getClient: PmApiClientFactory,
  input: SavePmTaskInput,
): Promise<{ error: string | null }> {
  const body = {
    organization_id: input.orgId,
    activity_type: input.activityType,
    title: input.title,
    locations: input.locations,
    asset: resolveTaskAssetForLocations(input.activityType, input.locations, input.gensets, input.assetInput),
    assigned_operator_ids: input.assignees,
    completed_by_operator_ids: input.completedBy,
    status: input.status,
    remarks: input.remarks.trim() || null,
    completed_at: input.status === 'done' ? input.today : null,
  };

  const sb = getClient();
  if (input.id) {
    const { error } = await sb.from('pm_tasks').update({ ...body, scheduled_date: input.date }).eq('id', input.id);
    return { error: error ? error.message : null };
  }

  const locationGroups = expandPmTaskGroups(input.locations, input.splitLocations);
  const ts = Date.now().toString(36);
  const rows = locationGroups.flatMap((locs, locIdx) => {
    const series = buildPmSeriesPrefix(ts, locIdx, locationGroups.length);
    const groupAsset = resolveTaskAssetForLocations(input.activityType, locs, input.gensets, input.assetInput);
    return input.repeatDates.map((d, i) => ({
      ...body,
      locations: locs,
      asset: groupAsset,
      ...(i > 0
        ? {
            status: 'planned' as const,
            completed_at: null,
            completed_by_operator_ids: [] as string[],
          }
        : {}),
      legacy_key: input.repeatDates.length > 1 ? `${series}-${i}` : null,
      scheduled_date: d,
    }));
  });
  const { error } = await sb.from('pm_tasks').insert(rows);
  return { error: error ? error.message : null };
}

export async function deletePmTaskScope(
  getClient: PmApiClientFactory,
  opts: {
    scope: 'one' | 'series' | 'following';
    id: string;
    legacyKey: string | null;
    date: string;
  },
): Promise<{ error: string | null }> {
  const sb = getClient();
  const series = opts.legacyKey?.split('-')[0];
  let q = sb.from('pm_tasks').delete();
  if (opts.scope === 'one' || !series) {
    q = q.eq('id', opts.id);
  } else {
    q = q.like('legacy_key', `${series}-%`);
    if (opts.scope === 'following') q = q.gte('scheduled_date', opts.date);
  }
  const { error } = await q;
  return { error: error ? error.message : null };
}

export async function updatePmTaskFields(
  getClient: PmApiClientFactory,
  taskId: string,
  fullPatch: Record<string, unknown>,
): Promise<{ error: string | null }> {
  const { error } = await getClient().from('pm_tasks').update(fullPatch).eq('id', taskId);
  return { error: error ? error.message : null };
}

export async function reschedulePmTaskDate(
  getClient: PmApiClientFactory,
  taskId: string,
  newDate: string,
): Promise<{ error: string | null }> {
  const { error } = await getClient().from('pm_tasks').update({ scheduled_date: newDate }).eq('id', taskId);
  return { error: error ? error.message : null };
}

export interface PmActivityTypeUpsertRow {
  organization_id: string;
  code: string;
  label: string;
  short_label: string;
  color: string;
  sort_order: number;
}

export async function upsertPmActivityTypes(
  getClient: PmApiClientFactory,
  rows: PmActivityTypeUpsertRow[],
): Promise<{ error: string | null }> {
  const { error } = await getClient()
    .from('pm_activity_types')
    .upsert(rows, { onConflict: 'organization_id,code' });
  return { error: error ? error.message : null };
}
