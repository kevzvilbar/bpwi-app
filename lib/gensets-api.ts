import type { SupabaseClient } from '@supabase/supabase-js';
import {
  isMissingGensetAssignmentsTableError,
  isMissingGensetsTableError,
  type GensetAssignmentRow,
  type GensetRow,
  type GensetStatus,
  type GensetTransferRow,
} from './gensets.ts';

export type GensetsApiClientFactory = () => SupabaseClient;

const GENSET_SELECT_COLS =
  'id, control_no, brand_model, kva_rating, fuel_type, status, current_location, notes';

export interface CreateGensetInput {
  orgId: string;
  controlNo: string;
  kvaRating: string | null;
  brandModel: string | null;
  status: GensetStatus;
  currentLocation: string | null;
}

export async function createGenset(
  getClient: GensetsApiClientFactory,
  input: CreateGensetInput,
): Promise<{ data: GensetRow | null; error: string | null }> {
  const { data, error } = await getClient()
    .from('gensets')
    .insert({
      organization_id: input.orgId,
      control_no: input.controlNo,
      kva_rating: input.kvaRating,
      brand_model: input.brandModel,
      status: input.status,
      current_location: input.currentLocation,
    })
    .select(GENSET_SELECT_COLS)
    .single();

  if (error) {
    return {
      data: null,
      error: isMissingGensetsTableError(error)
        ? 'Gensets registry table is not installed yet. Run migration 033_genset_registry.sql first.'
        : error.message,
    };
  }
  return { data: (data as GensetRow | null) ?? null, error: null };
}

export interface SaveGensetEditInput {
  original: GensetRow;
  controlNo: string;
  kvaRating: string | null;
  brandModel: string | null;
  notes: string | null;
  status: GensetStatus;
  nextLocation: string | null;
  metaChanged: boolean;
  transferChanged: boolean;
  isoEffectiveAt?: string;
  reason: string | null;
}

export async function saveGensetEdit(
  getClient: GensetsApiClientFactory,
  input: SaveGensetEditInput,
): Promise<{ latestRow: GensetRow | null; metaSaved: boolean; error: string | null }> {
  const sb = getClient();
  let latestRow: GensetRow | null = input.original;
  let metaSaved = false;

  if (input.metaChanged) {
    const { data: metaData, error: metaError } = await sb
      .from('gensets')
      .update({
        control_no: input.controlNo,
        kva_rating: input.kvaRating,
        brand_model: input.brandModel,
        notes: input.notes,
        updated_at: new Date().toISOString(),
      })
      .eq('id', input.original.id)
      .select(GENSET_SELECT_COLS)
      .single();

    if (metaError) {
      return { latestRow, metaSaved: false, error: metaError.message };
    }
    if (metaData) latestRow = metaData as GensetRow;
    metaSaved = true;
  }

  if (input.transferChanged) {
    const { data: rpcRes, error: rpcErr } = await sb.rpc('transfer_genset', {
      p_genset_id: input.original.id,
      p_to_location: input.nextLocation,
      p_new_status: input.status,
      ...(input.isoEffectiveAt ? { p_effective_at: input.isoEffectiveAt } : {}),
      p_reason: input.reason,
    });

    if (rpcErr) {
      return { latestRow, metaSaved, error: rpcErr.message };
    }

    const payload = (rpcRes ?? {}) as { genset?: GensetRow };
    if (payload.genset) latestRow = payload.genset;
  }

  return { latestRow, metaSaved, error: null };
}

export async function deleteGenset(
  getClient: GensetsApiClientFactory,
  gensetId: string,
): Promise<{ error: string | null }> {
  const { error } = await getClient().from('gensets').delete().eq('id', gensetId);
  return { error: error ? error.message : null };
}

export async function fetchGensetHistory(
  getClient: GensetsApiClientFactory,
  gensetId: string,
): Promise<{
  assignments: GensetAssignmentRow[];
  transfers: GensetTransferRow[];
  error: string | null;
}> {
  const sb = getClient();
  const asgRes = await sb
    .from('genset_assignments')
    .select(
      'id, genset_id, location_id, location_name, status, effective_from, effective_to, reason, assigned_by, created_at',
    )
    .eq('genset_id', gensetId)
    .order('effective_from', { ascending: false })
    .limit(20);

  if (!asgRes.error && Array.isArray(asgRes.data)) {
    return { assignments: asgRes.data as GensetAssignmentRow[], transfers: [], error: null };
  }

  if (asgRes.error && !isMissingGensetAssignmentsTableError(asgRes.error)) {
    return { assignments: [], transfers: [], error: asgRes.error.message };
  }

  const trRes = await sb
    .from('genset_transfers')
    .select(
      'id, genset_id, from_location, to_location, from_status, to_status, reason, moved_by, moved_at',
    )
    .eq('genset_id', gensetId)
    .order('moved_at', { ascending: false })
    .limit(20);

  if (trRes.error) {
    return { assignments: [], transfers: [], error: trRes.error.message };
  }
  return { assignments: [], transfers: (trRes.data ?? []) as GensetTransferRow[], error: null };
}

export async function swapGensetsRpc(
  getClient: GensetsApiClientFactory,
  input: {
    gensetAId: string;
    gensetBId: string;
    isoEffectiveAt?: string;
    reason: string | null;
  },
): Promise<{ gensetA?: GensetRow; gensetB?: GensetRow; error: string | null }> {
  const { data, error } = await getClient().rpc('swap_gensets', {
    p_genset_a_id: input.gensetAId,
    p_genset_b_id: input.gensetBId,
    ...(input.isoEffectiveAt ? { p_effective_at: input.isoEffectiveAt } : {}),
    p_reason: input.reason,
  });

  if (error) return { error: error.message };
  const payload = (data ?? {}) as { genset_a?: GensetRow; genset_b?: GensetRow };
  return { gensetA: payload.genset_a, gensetB: payload.genset_b, error: null };
}
