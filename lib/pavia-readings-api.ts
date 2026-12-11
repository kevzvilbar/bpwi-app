import type { SupabaseClient } from '@supabase/supabase-js';
import type { PaviaDailyReadingRow } from './pavia-plant-ops.ts';
import { PAVIA_DAILY_READING_COLUMNS } from './query-columns.ts';

/**
 * Data access for the Pavia Plant daily meter readings shown on the log.
 *
 * Rows are dated by operating day (meters = next morning's reading − this day's reading), so besides the
 * readings inside the range this also loads the one reading just before it and the one just after it. The
 * last row's window closes on the "after" reading; the "before" reading is the baseline for the older rule.
 */
export async function fetchPaviaReadingWindow(sb: SupabaseClient, fromDate: string, toDate: string) {
  const readings = () => sb.from('pavia_plant_daily_readings').select(PAVIA_DAILY_READING_COLUMNS);
  const [range, before, after] = await Promise.all([
    readings().gte('reading_date', fromDate).lte('reading_date', toDate).order('reading_date', { ascending: true }),
    readings().lt('reading_date', fromDate).order('reading_date', { ascending: false }).limit(1),
    readings().gt('reading_date', toDate).order('reading_date', { ascending: true }).limit(1),
  ]);
  const first = (res: { error: unknown; data: unknown }) =>
    !res.error && Array.isArray(res.data) ? ((res.data[0] as PaviaDailyReadingRow | undefined) ?? null) : null;
  return { range, prior: first(before), next: first(after) };
}

export async function fetchAllPaged<T>(
  build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<{ data: T[]; error: string }> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build(from, from + 999);
    if (error) return { data: out, error: error.message };
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return { data: out, error: '' };
}
