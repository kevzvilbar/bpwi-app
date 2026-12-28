import { supabaseBrowser } from '@/lib/supabase/client';
import { CHEMICAL_DOSING_ACTIVITY_TYPE } from '@/lib/chemical-dosing';

export type DoseHistory = { pac: number[]; polymer: number[] };

/** Amounts (kg) of this site's latest dosing logs. Empty when offline or unreadable, so no warning is guessed. */
export async function recentDoses(site: string, excludeId?: string): Promise<DoseHistory> {
  const none: DoseHistory = { pac: [], polymer: [] };
  if (!site) return none;
  try {
    const { data, error } = await supabaseBrowser().from('daily_activities')
      .select('id, details, status').eq('activity_type', CHEMICAL_DOSING_ACTIVITY_TYPE).eq('is_sample', false)
      .eq('site_or_well', site)
      .order('activity_date', { ascending: false }).limit(15);
    if (error) return none;
    const rows = (data ?? []).filter((r) => r.id !== excludeId && r.status !== 'flagged' && r.status !== 'draft');
    const kg = (key: string) => rows.map((r) => Number((r.details as Record<string, unknown> | null)?.[key] ?? 0))
      .filter((v) => v > 0).slice(0, 7);
    return { pac: kg('pacKg'), polymer: kg('polymerKg') };
  } catch {
    return none;
  }
}
