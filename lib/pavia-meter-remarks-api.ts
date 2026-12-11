import type { SupabaseClient } from '@supabase/supabase-js';
import {
  isMissingPaviaRemarksTableError,
  type PaviaMeterRemarkRow,
  type PaviaMeterRemarkStatus,
} from './pavia-meter-remarks.ts';
import { PAVIA_METER_REMARK_COLUMNS } from './query-columns.ts';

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
}

/**
 * Loads Pavia Plant meter remarks for the current organization (open remarks first, then recent).
 * Gracefully reports `tableMissing: true` when migration 074 has not yet been applied.
 */
export async function fetchPaviaMeterRemarks(sb: SupabaseClient): Promise<{
  data: PaviaMeterRemarkRow[];
  error: string | null;
  tableMissing: boolean;
}> {
  const res = await sb
    .from('pavia_meter_remarks')
    .select(PAVIA_METER_REMARK_COLUMNS)
    .order('remark_date', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(200);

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
    data: Array.isArray(res.data) ? (res.data as unknown as PaviaMeterRemarkRow[]) : [],
    error: null,
    tableMissing: false,
  };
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
    const res = await sb
      .from('pavia_meter_remarks')
      .update({
        status: input.status,
        note: cleanNote,
        remark_date: input.remarkDate,
      })
      .eq('id', input.existingOpenId)
      .select(PAVIA_METER_REMARK_COLUMNS)
      .single();

    if (res.error) {
      return { data: null, error: res.error.message || 'Failed to update meter remark.' };
    }
    return { data: res.data as unknown as PaviaMeterRemarkRow, error: null };
  }

  const res = await sb
    .from('pavia_meter_remarks')
    .insert({
      organization_id: input.organizationId,
      meter_key: input.meterKey.trim(),
      remark_date: input.remarkDate,
      status: input.status,
      note: cleanNote,
      confirmed_by: input.confirmedBy,
    })
    .select(PAVIA_METER_REMARK_COLUMNS)
    .single();

  if (res.error) {
    return { data: null, error: res.error.message || 'Failed to confirm meter remark.' };
  }
  return { data: res.data as unknown as PaviaMeterRemarkRow, error: null };
}

/**
 * Manually resolves an open meter remark (Heads & Admins only via RLS).
 */
export async function resolvePaviaMeterRemark(
  sb: SupabaseClient,
  input: ResolvePaviaMeterRemarkInput,
): Promise<{ data: PaviaMeterRemarkRow | null; error: string | null }> {
  const res = await sb
    .from('pavia_meter_remarks')
    .update({
      resolved_at: new Date().toISOString(),
      resolved_via: 'manual',
      resolution_note: input.resolutionNote?.trim() || null,
    })
    .eq('id', input.id)
    .select(PAVIA_METER_REMARK_COLUMNS)
    .single();

  if (res.error) {
    return { data: null, error: res.error.message || 'Failed to resolve meter remark.' };
  }
  return { data: res.data as unknown as PaviaMeterRemarkRow, error: null };
}
