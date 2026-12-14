import type { SupabaseClient } from '@supabase/supabase-js';
import { PLANT_METER_REPAIR_ACTIVITY_TYPE } from './activities/plant-meter-repair.ts';
import type { JobOrderRow } from './activity-types.ts';
import {
  isMissingPaviaRemarksColumnError,
  isMissingPaviaRemarksTableError,
  type PaviaMeterRemarkResolvedVia,
  type PaviaMeterRemarkRow,
  type PaviaMeterRemarkStatus,
} from './pavia-meter-remarks.ts';
import {
  JOB_ORDER_COLUMNS_LEGACY,
  PAVIA_METER_REMARK_COLUMNS,
  PAVIA_METER_REMARK_COLUMNS_BASE,
} from './query-columns.ts';

export interface ConfirmPaviaMeterRemarkInput {
  organizationId: string;
  meterKey: string;
  remarkDate: string;
  status: PaviaMeterRemarkStatus;
  note?: string | null;
  confirmedBy: string;
  existingOpenId?: string | null;
}

export interface ResolvePaviaMeterRemarkInput {
  id: string;
  resolutionNote?: string | null;
  resolvedOn?: string | null;
}

function normalizeResolvedVia(raw: unknown): PaviaMeterRemarkResolvedVia | null {
  if (raw === 'manual' || raw === 'plant_meter_repair' || raw === 'meter_replacement') return raw;
  if (raw === 'repair') return 'plant_meter_repair';
  if (raw === 'replacement') return 'meter_replacement';
  return null;
}

function normalizeRemarkRow(raw: unknown): PaviaMeterRemarkRow {
  const r = raw as PaviaMeterRemarkRow;
  return {
    ...r,
    resolved_via: normalizeResolvedVia(r.resolved_via),
    resolution_note: typeof r.resolution_note === 'string' ? r.resolution_note : null,
  };
}

/**
 * Loads Pavia Plant meter remarks for the current organization (open remarks first, then recent).
 * Gracefully reports `tableMissing: true` when migration 074 has not yet been applied, and falls
 * back to base columns if the database still has the earlier draft table without `resolution_note`.
 */
export async function fetchPaviaMeterRemarks(sb: SupabaseClient): Promise<{
  data: PaviaMeterRemarkRow[];
  error: string | null;
  tableMissing: boolean;
}> {
  const load = (columns: string) =>
    sb
      .from('pavia_meter_remarks')
      .select(columns)
      .order('remark_date', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(200);

  // Newest shape first (075), then 074, then the first draft of 074.
  let res = await load(`${PAVIA_METER_REMARK_COLUMNS}, resolved_on`);
  if (res.error && isMissingPaviaRemarksColumnError(res.error)) res = await load(PAVIA_METER_REMARK_COLUMNS);
  if (res.error && isMissingPaviaRemarksColumnError(res.error)) res = await load(PAVIA_METER_REMARK_COLUMNS_BASE);

  if (res.error) {
    if (isMissingPaviaRemarksTableError(res.error)) {
      return { data: [], error: null, tableMissing: true };
    }
    return {
      data: [],
      error: res.error.message || 'Failed to load Pavia Plant meter remarks.',
      tableMissing: false,
    };
  }
  return {
    data: Array.isArray(res.data) ? res.data.map(normalizeRemarkRow) : [],
    error: null,
    tableMissing: false,
  };
}

/** Loads open non-sample `plant_meter_repair` Job Orders so meter remarks display active JO links. */
export async function fetchOpenPlantMeterJobOrders(sb: SupabaseClient): Promise<JobOrderRow[]> {
  try {
    const res = await sb
      .from('job_orders')
      .select(JOB_ORDER_COLUMNS_LEGACY)
      .eq('activity_type', PLANT_METER_REPAIR_ACTIVITY_TYPE)
      .eq('is_sample', false)
      .in('status', ['pending', 'in_progress', 'submitted'])
      .order('created_at', { ascending: false });
    return !res.error && Array.isArray(res.data) ? (res.data as JobOrderRow[]) : [];
  } catch {
    return [];
  }
}

/**
 * Confirms a new remark (or updates an existing open remark for the same meter).
 * Enforced server-side by RLS so only Heads (`manager`) and `admin` may write.
 */
export async function confirmPaviaMeterRemark(
  sb: SupabaseClient,
  input: ConfirmPaviaMeterRemarkInput,
): Promise<{ data: PaviaMeterRemarkRow | null; error: string | null }> {
  const cleanNote = input.note?.trim() || null;

  if (input.existingOpenId) {
    const primary = await sb
      .from('pavia_meter_remarks')
      .update({
        status: input.status,
        note: cleanNote,
        remark_date: input.remarkDate,
      })
      .eq('id', input.existingOpenId)
      .select(PAVIA_METER_REMARK_COLUMNS)
      .single();

    const res =
      primary.error && isMissingPaviaRemarksColumnError(primary.error)
        ? await sb
            .from('pavia_meter_remarks')
            .update({
              status: input.status,
              note: cleanNote,
            })
            .eq('id', input.existingOpenId)
            .select(PAVIA_METER_REMARK_COLUMNS_BASE)
            .single()
        : primary;

    if (res.error) {
      return { data: null, error: res.error.message || 'Failed to update meter remark.' };
    }
    return { data: normalizeRemarkRow(res.data), error: null };
  }

  const insertPayload = {
    organization_id: input.organizationId,
    meter_key: input.meterKey.trim(),
    remark_date: input.remarkDate,
    status: input.status,
    note: cleanNote,
    confirmed_by: input.confirmedBy,
  };

  const primary = await sb
    .from('pavia_meter_remarks')
    .insert(insertPayload)
    .select(PAVIA_METER_REMARK_COLUMNS)
    .single();

  const res =
    primary.error && isMissingPaviaRemarksColumnError(primary.error)
      ? await sb
          .from('pavia_meter_remarks')
          .insert(insertPayload)
          .select(PAVIA_METER_REMARK_COLUMNS_BASE)
          .single()
      : primary;

  if (res.error) {
    return { data: null, error: res.error.message || 'Failed to confirm meter remark.' };
  }
  return { data: normalizeRemarkRow(res.data), error: null };
}

/**
 * Manually resolves an open meter remark (Heads & Admins only via RLS).
 */
export async function resolvePaviaMeterRemark(
  sb: SupabaseClient,
  input: ResolvePaviaMeterRemarkInput,
): Promise<{ data: PaviaMeterRemarkRow | null; error: string | null }> {
  const nowIso = new Date().toISOString();
  const primary = await sb
    .from('pavia_meter_remarks')
    .update({
      resolved_at: nowIso,
      resolved_via: 'manual',
      resolution_note: input.resolutionNote?.trim() || null,
    })
    .eq('id', input.id)
    .select(PAVIA_METER_REMARK_COLUMNS)
    .single();

  const res =
    primary.error && isMissingPaviaRemarksColumnError(primary.error)
      ? await sb
          .from('pavia_meter_remarks')
          .update({
            resolved_at: nowIso,
            resolved_on: input.resolvedOn || nowIso.slice(0, 10),
            resolved_via: 'manual',
          })
          .eq('id', input.id)
          .select(PAVIA_METER_REMARK_COLUMNS_BASE)
          .single()
      : primary;

  if (res.error) {
    return { data: null, error: res.error.message || 'Failed to resolve meter remark.' };
  }
  return { data: normalizeRemarkRow(res.data), error: null };
}
