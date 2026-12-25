import type { getProfile } from '@/lib/profile';
import { fetchAllPages } from '@/lib/query-pagination';
import { farEndAlerts, pressureReading, type FarEndAlert } from '@/lib/pressure';

type Sb = Awaited<ReturnType<typeof getProfile>>['sb'];

/** Far-end alerts for today's Manila date. Returns [] when migration 101 is missing or a query fails. */
export async function loadFarEndAlerts(
  sb: Sb, orgId: string, today: string, opts: { strict?: boolean } = {},
): Promise<FarEndAlert[]> {
  const points = await sb.from('pm_locations')
    .select('id,name,area_code,pressure_min_psi')
    .eq('organization_id', orgId).eq('is_active', true).eq('pressure_far_end', true)
    .not('pressure_min_psi', 'is', null).limit(500);
  if (opts.strict && points.error) throw new Error(points.error.message);
  if (points.error || !points.data?.length) return [];
  const logs = await fetchAllPages((from, to) => sb.from('daily_activities')
    .select('id,site_or_well,activity_date,activity_type,completed_at,details,status')
    .eq('organization_id', orgId).eq('is_sample', false)
    .eq('activity_type', 'pressure_monitoring').in('status', ['submitted', 'verified'])
    .eq('activity_date', today).order('id').range(from, to));
  if (opts.strict && (logs.error || logs.truncated)) throw new Error(logs.error?.message ?? 'Pressure logs truncated');
  if (logs.error || logs.truncated) return [];
  return farEndAlerts(
    points.data.map(p => ({ id: p.id, name: p.name, area: p.area_code, minimum: Number(p.pressure_min_psi) })),
    logs.data.map(pressureReading).filter(r => r !== null), today);
}
