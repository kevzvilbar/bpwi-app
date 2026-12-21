import type { SupabaseClient } from '@supabase/supabase-js';
import { supabaseBrowser } from '@/lib/supabase/client';

export type Meter = { source_id: string; location_id: string; multiplier: number; target_time: string };
export type Daily = {
  activity_id: string; reading_date: string; register_value: number; multiplier: number; serial_no: string;
  observed_at: string | null; operator_name: string | null; status: string; reset_note: string | null;
  correction_reason: string | null; history: { from: number; to: number; at: string; reason: string }[];
};
type Tank = { genset_id: string; unit: 'L' | '%' | null; closing: number | null; additions_l: number; measured_at: string | null };
const client = (): SupabaseClient => supabaseBrowser();
const columns = 'activity_id,reading_date,register_value,multiplier,serial_no,observed_at,operator_name,status,reset_note,correction_reason,history';

function check(error: { message: string; code?: string } | null) {
  if (!error) return;
  throw new Error(['42P01','PGRST205'].includes(error.code ?? '') ? 'Apply database migration 098 to enable the field registers.' : error.message);
}

// Persist configuration only, never names or actual readings. The server revalidates
// source and multiplier on sync, including a change made while this device was offline.
export function cachedMeter(id: string): Meter | null {
  try {
    const parsed = JSON.parse(localStorage.getItem('well-meter-v1:'+id) ?? 'null');
    return parsed?.location_id === id && typeof parsed.source_id === 'string' &&
      parsed.multiplier > 0 && typeof parsed.target_time === 'string' ? parsed : null;
  } catch { return null; }
}

export async function meterFor(locationId: string): Promise<Meter | null> {
  const result = await client().from('well_meters').select('source_id,location_id,multiplier,target_time')
    .eq('location_id',locationId).maybeSingle<Meter>();
  check(result.error);
  try {
    if (result.data) localStorage.setItem('well-meter-v1:'+locationId, JSON.stringify(result.data));
    else localStorage.removeItem('well-meter-v1:'+locationId);
  } catch { /* Storage is optional while online. */ }
  return result.data;
}

export async function saveMeter(org: string, location: string, source: string, multiplier: number, time: string, existing: boolean) {
  const table = client().from('well_meters');
  const config = { multiplier, target_time: time };
  const query = existing ? table.update(config).eq('source_id',source).eq('location_id',location)
    : table.insert({ ...config, organization_id:org, source_id:source, location_id:location });
  check((await query.select('source_id').single()).error);
}

export async function dailyFor(source: string, date: string, limit: number): Promise<Daily[]> {
  const result = await client().from('well_daily_readings').select(columns).eq('source_id',source)
    .lte('reading_date',date).order('reading_date',{ascending:false}).limit(limit).returns<Daily[]>();
  check(result.error);
  return result.data ?? [];
}

export async function correctDaily(row: Daily, value: number, reason: string) {
  const result = await client().from('well_daily_readings').update({ register_value:value, correction_reason:reason })
    .eq('activity_id',row.activity_id).eq('register_value',row.register_value).select('activity_id').single();
  check(result.error);
}

export async function tankBalances(): Promise<Tank[]> {
  const result = await client().from('genset_tank_balances')
    .select('genset_id,unit,closing,additions_l,measured_at').returns<Tank[]>();
  check(result.error);
  return result.data ?? [];
}

export function tankLabel(t: Tank) {
  if (t.unit === 'L' && t.closing != null) return Number((t.closing + t.additions_l).toFixed(3)) + ' L';
  const level = t.closing != null ? t.closing + '%' : 'No baseline';
  return level + (t.additions_l ? ' + ' + t.additions_l + ' L added · recheck gauge' : '');
}
