import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getProfile } from '@/lib/profile';
import { manilaToday } from '@/lib/date';
import { isMissingPmLocationsTableError, type PmLocationRow } from '@/lib/pm-locations';
import ActivitiesPaviaPlantTab from '@/components/ActivitiesPaviaPlantTab';

export const dynamic = 'force-dynamic';

export default async function PaviaPlantCockpitPage({
  searchParams,
}: {
  searchParams: Promise<{ d?: string }>;
}) {
  const sp = await searchParams;
  const p = await getProfile();
  if (!p.user) redirect('/login');

  const today = manilaToday();
  const anchorDate = /^\d{4}-\d{2}-\d{2}$/.test(sp.d ?? '') ? sp.d! : today;

  const [areasRes, opsRes, shiftsRes, asgRes, locationsRes] = await Promise.all([
    p.sb
      .from('area_codes')
      .select('id, code, name, category, background_color, text_color, sub_sites')
      .order('code'),
    p.sb
      .from('operators')
      .select('id, full_name, position, phone_number, default_station')
      .eq('is_active', true)
      .order('sort_order'),
    p.sb
      .from('shift_types')
      .select('id, code, description, duration_hours, start_time, end_time, background_color, text_color, is_off')
      .order('code'),
    p.sb
      .from('schedule_assignments')
      .select('operator_id, schedule_date, shift_type_id, area_code_id')
      .eq('schedule_date', today),
    p.sb.from('pm_locations').select('id, organization_id, name, sort_order').order('sort_order').order('name'),
  ]);

  const pmLocationsReady = !locationsRes.error || !isMissingPmLocationsTableError(locationsRes.error);
  const pmLocations: PmLocationRow[] =
    !locationsRes.error && pmLocationsReady ? ((locationsRes.data ?? []) as PmLocationRow[]) : [];

  return (
    <div style={{ maxWidth: 1440, margin: '0 auto', padding: '12px 16px 48px' }} className="stack-md">
      <div className="card card-pad row-between-wrap" style={{ gap: 10 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 18 }}>Pavia Water Treatment Plant — Operations Cockpit</h1>
          <div className="text-secondary-xs">
            Daily meters, PFD equipment train health, chemical &amp; 5 µm bag filter stock runway, genset diesel, and operational alerts.
          </div>
        </div>
        <div className="row-wrap" style={{ gap: 8 }}>
          <Link href="/activities" className="btn btn-sm">
            ← Activities Monitor
          </Link>
        </div>
      </div>

      <ActivitiesPaviaPlantTab
        anchorDate={anchorDate}
        today={today}
        orgId={p.orgId}
        orgName={p.orgName}
        userId={p.user.id}
        role={p.role}
        operatorId={p.operatorId}
        canLogReadings={p.canLogActivity || p.isAdmin || p.role === 'manager'}
        canManageCosts={p.isAdmin || p.role === 'manager'}
        canLogActivity={p.canLogActivity}
        canLogSampleActivity={p.canLogSampleActivity}
        operators={opsRes.data ?? []}
        areas={areasRes.data ?? []}
        shifts={shiftsRes.data ?? []}
        assignments={asgRes.data ?? []}
        pmLocations={pmLocations}
        canManagePmLocations={p.canEdit}
        isCockpitPage
      />
    </div>
  );
}
