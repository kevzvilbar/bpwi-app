import type { SupabaseClient } from '@supabase/supabase-js';
import type { PaviaDailyReadingRow, PaviaPlantActivityRow } from './pavia-plant-ops.ts';
import { supabaseBrowser } from '@/lib/supabase/client';
import { fetchAllPaged, fetchPaviaReadingWindow } from './pavia-readings-api.ts';

/** Activity types that feed PAC dose, raw turbidity and backwash in the Pavia summary. */
export const PAVIA_ANALYSIS_ACTIVITY_TYPES = ['chemical_dosing', 'backwash', 'water_sampling', 'pump_monitoring'] as const;

export interface PaviaAnalysisInputs {
  readings: PaviaDailyReadingRow[];
  priorReading: PaviaDailyReadingRow | null;
  nextReading: PaviaDailyReadingRow | null;
  activities: PaviaPlantActivityRow[];
  /** Friendly load problem, empty when fine. */
  error: string;
}

/**
 * Loads what the turbidity charts need for their own date range (independent of the dashboard month).
 * Readings come as one range query, so keep the range to MAX_ANALYSIS_MONTHS (see pavia-turbidity-analysis).
 */
export async function fetchPaviaAnalysisInputs(sb: SupabaseClient, fromDate: string, toDate: string): Promise<PaviaAnalysisInputs> {
  const [window, acts] = await Promise.all([
    fetchPaviaReadingWindow(sb, fromDate, toDate),
    fetchAllPaged<PaviaPlantActivityRow>((from, to) =>
      sb
        .from('daily_activities')
        .select('id, activity_date, activity_type, status, site_or_well, started_at, completed_at, details, is_sample')
        .eq('is_sample', false)
        .in('activity_type', [...PAVIA_ANALYSIS_ACTIVITY_TYPES])
        .gte('activity_date', fromDate)
        .lte('activity_date', toDate)
        .order('activity_date', { ascending: true })
        .range(from, to),
    ),
  ]);
  const readingsError = window.range.error?.message ?? '';
  return {
    readings: readingsError ? [] : ((window.range.data ?? []) as PaviaDailyReadingRow[]),
    priorReading: window.prior,
    nextReading: window.next,
    activities: acts.data,
    error: readingsError || acts.error,
  };
}

/** Browser entry point: never throws, so a missing client or network error becomes an `error` message. */
export async function loadPaviaAnalysisInputs(fromDate: string, toDate: string): Promise<PaviaAnalysisInputs> {
  try {
    return await fetchPaviaAnalysisInputs(supabaseBrowser(), fromDate, toDate);
  } catch {
    return { readings: [], priorReading: null, nextReading: null, activities: [], error: 'Could not load data for the turbidity charts.' };
  }
}
