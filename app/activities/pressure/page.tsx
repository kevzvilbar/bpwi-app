import ActivitySections from '@/components/activities/ActivitySections';
import { redirect } from 'next/navigation';
import { getProfile } from '@/lib/profile';
import { addIsoDays, manilaToday } from '@/lib/date';
import { fetchAllPages } from '@/lib/query-pagination';
import { buildOwnActivityOrFilter } from '@/lib/query-columns';
import { pressureReading } from '@/lib/pressure';
import PressureMonitor from '@/components/pressure/PressureMonitor';
import { AlertBanner, PageHeader } from '@/components/ui';

export const dynamic = 'force-dynamic';

export default async function PressurePage() {
  const p = await getProfile();
  if (!p.user || !p.orgId || !p.isActive) redirect('/login');
  const today = manilaToday();
  const own = !p.canVerifyActivity ? buildOwnActivityOrFilter(p.user.id, p.operatorId) : null;
  const [locations, logs] = await Promise.all([
    fetchAllPages((from, to) => p.sb.from('pm_locations')
      .select('id,name,area_code,pressure_min_psi,pressure_far_end,is_active')
      .eq('organization_id', p.orgId).eq('is_active', true)
      .order('name').order('id').range(from, to)),
    fetchAllPages((from, to) => {
      let q = p.sb.from('daily_activities')
        .select('id,site_or_well,activity_date,activity_type,completed_at,details,status')
        .eq('organization_id', p.orgId).eq('is_sample', false)
        .eq('activity_type','pressure_monitoring').in('status',['submitted','verified'])
        .gte('activity_date', addIsoDays(today,-27)).lte('activity_date', today)
        .order('activity_date').order('completed_at').order('id').range(from, to);
      if (own) q = q.or(own);
      return q;
    }),
  ]);
  if (locations.error || logs.error || locations.truncated || logs.truncated) {
    return <div className="psi-page stack-md">
      <PageHeader title="Pressure Monitor" />
      <ActivitySections value="pressure" personal={!p.canVerifyActivity} />
      <AlertBanner tone="danger">
        {locations.error?.message.includes('pressure_')
          ? 'Apply database migrations 097 and 101 to enable pressure monitoring.'
          : 'Could not load a complete pressure history. Reload to try again.'}
      </AlertBanner>
    </div>;
  }
  return <PressureMonitor today={today} sites={locations.data} orgId={p.orgId}
    readings={logs.data.map(pressureReading).filter(r => r !== null)}
    canManage={p.canEdit} canLog={p.canLogActivity} personal={!p.canVerifyActivity} />;
}
