import type { SupabaseClient } from '@supabase/supabase-js';
import { getErrorMessage } from './error-utils.ts';
import {
  insertPmLocationWithFallback,
  isMissingPmLocationCapacityError,
  isMissingPmLocationMetadataError,
  isMissingPmLocationsTableError,
  type PmLocationInsertPayload,
  type PmLocationRow,
} from './pm-locations.ts';
import {
  computeBaseOperatorReassignments,
  isMissingRouteBasesTableError,
  type RouteBaseRow,
} from './route-bases.ts';

export type LocationsApiClientFactory = () => SupabaseClient;

export interface MergeLocationSummary {
  target_name?: string;
  activities_updated?: number;
  pm_tasks_updated?: number;
  movements_updated?: number;
  job_orders_updated?: number;
  gensets_updated?: number;
}

export async function createPmLocation(
  getClient: LocationsApiClientFactory,
  payload: PmLocationInsertPayload,
  opts?: { missingTableMessage?: string },
): Promise<{ data: PmLocationRow | null; error: string | null; code?: string | null }> {
  try {
    const { data, error } = await insertPmLocationWithFallback(getClient(), payload);
    if (error) {
      return {
        data: null,
        error: isMissingPmLocationsTableError(error)
          ? (opts?.missingTableMessage ??
            'Sites & Locations table is not yet installed. Run migration 027_pm_locations.sql first.')
          : error.message,
        code: error.code ?? null,
      };
    }
    return { data: (data as PmLocationRow | null) ?? null, error: null };
  } catch (err: unknown) {
    return { data: null, error: getErrorMessage(err, 'Could not save new PM location.') };
  }
}

export async function setPmLocationActive(
  getClient: LocationsApiClientFactory,
  id: string,
  isActive: boolean,
): Promise<{ error: string | null }> {
  const { error } = await getClient()
    .from('pm_locations')
    .update({ is_active: isActive })
    .eq('id', id);
  if (!error) return { error: null };
  return {
    error: isMissingPmLocationMetadataError(error)
      ? 'Apply migration 050_service_areas_and_site_topology.sql to toggle active/inactive sites.'
      : error.message,
  };
}

export async function mergePmLocationRpc(
  getClient: LocationsApiClientFactory,
  sourceId: string,
  targetId: string,
): Promise<{ data: MergeLocationSummary | null; error: string | null }> {
  const { data, error } = await getClient().rpc('merge_pm_location', {
    p_source_id: sourceId,
    p_target_id: targetId,
  });
  if (error) return { data: null, error: error.message };
  return { data: (data ?? {}) as MergeLocationSummary, error: null };
}

export async function setPmLocationMaxGensets(
  getClient: LocationsApiClientFactory,
  id: string,
  maxActiveGensets: number,
): Promise<{ error: string | null }> {
  const { error } = await getClient()
    .from('pm_locations')
    .update({ max_active_gensets: maxActiveGensets })
    .eq('id', id);
  if (!error) return { error: null };
  return {
    error: isMissingPmLocationCapacityError(error)
      ? 'Apply migration 055_non_destructive_seed_and_genset_hardening.sql to configure per-site genset capacity.'
      : error.message,
  };
}

export async function renamePmLocation(
  getClient: LocationsApiClientFactory,
  id: string,
  name: string,
): Promise<{ error: string | null }> {
  const { error } = await getClient()
    .from('pm_locations')
    .update({ name })
    .eq('id', id);
  return { error: error ? error.message : null };
}

export async function deletePmLocation(
  getClient: LocationsApiClientFactory,
  id: string,
): Promise<{ error: string | null }> {
  const { error } = await getClient().from('pm_locations').delete().eq('id', id);
  return { error: error ? error.message : null };
}

export interface SaveRouteBaseInput {
  orgId: string;
  targetId: string | null;
  name: string;
  lat: number;
  lng: number;
  isDefault: boolean;
  operatorIds: string[];
  existingBases: RouteBaseRow[];
}

export async function saveRouteBase(
  getClient: LocationsApiClientFactory,
  input: SaveRouteBaseInput,
): Promise<{ savedRow: RouteBaseRow | null; nextList: RouteBaseRow[] | null; error: string | null }> {
  const sb = getClient();
  try {
    const { targetOperatorIds, updatedOthers } = computeBaseOperatorReassignments(
      input.existingBases,
      input.targetId,
      input.operatorIds,
    );

    const prevDefaults = input.isDefault
      ? input.existingBases.filter((b) => b.is_default && b.id !== input.targetId)
      : [];
    for (const oldDef of prevDefaults) {
      const { error: clearErr } = await sb
        .from('route_bases')
        .update({ is_default: false })
        .eq('id', oldDef.id);
      if (clearErr) throw new Error(clearErr.message);
    }

    for (const upd of updatedOthers) {
      const { error: moveErr } = await sb
        .from('route_bases')
        .update({ operator_ids: upd.operator_ids })
        .eq('id', upd.id);
      if (moveErr) throw new Error(moveErr.message);
    }

    let savedRow: RouteBaseRow;
    if (input.targetId) {
      const { data, error } = await sb
        .from('route_bases')
        .update({
          name: input.name,
          lat: input.lat,
          lng: input.lng,
          is_default: input.isDefault,
          operator_ids: targetOperatorIds,
        })
        .eq('id', input.targetId)
        .select('id, name, lat, lng, is_default, operator_ids, sort_order')
        .single();
      if (error || !data) throw new Error(error?.message || 'Could not update starting base.');
      savedRow = data as RouteBaseRow;
    } else {
      const nextSort =
        input.existingBases.length > 0 ? Math.max(...input.existingBases.map((b) => b.sort_order)) + 1 : 0;
      const { data, error } = await sb
        .from('route_bases')
        .insert({
          organization_id: input.orgId,
          name: input.name,
          lat: input.lat,
          lng: input.lng,
          is_default: input.isDefault,
          operator_ids: targetOperatorIds,
          sort_order: nextSort,
        })
        .select('id, name, lat, lng, is_default, operator_ids, sort_order')
        .single();
      if (error || !data) {
        if (isMissingRouteBasesTableError(error)) {
          throw new Error('Route bases table is not installed yet. Run migration 044_route_bases.sql first.');
        }
        throw new Error(error?.message || 'Could not save starting base.');
      }
      savedRow = data as RouteBaseRow;
    }

    const otherMap = new Map(updatedOthers.map((u) => [u.id, u.operator_ids]));
    const clearedDefaultIds = new Set(prevDefaults.map((d) => d.id));
    let nextList = input.existingBases.map((b) => {
      if (b.id === savedRow.id) return savedRow;
      return {
        ...b,
        ...(clearedDefaultIds.has(b.id) ? { is_default: false } : {}),
        ...(otherMap.has(b.id) ? { operator_ids: otherMap.get(b.id)! } : {}),
      };
    });
    if (!input.targetId) nextList = [...nextList, savedRow];
    nextList.sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));
    return { savedRow, nextList, error: null };
  } catch (err: unknown) {
    return { savedRow: null, nextList: null, error: getErrorMessage(err, 'Failed to save starting base.') };
  }
}

export async function deleteRouteBase(
  getClient: LocationsApiClientFactory,
  id: string,
): Promise<{ error: string | null }> {
  const { error } = await getClient().from('route_bases').delete().eq('id', id);
  return { error: error ? error.message : null };
}
