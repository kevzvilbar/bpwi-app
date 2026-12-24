import { LoadWarning } from '@/components/LoadWarning';
import { redirect } from 'next/navigation';
import { getProfile } from '@/lib/profile';
import { manilaToday } from '@/lib/date';
import { fetchPmLocations, isMissingPmLocationsTableError, type PmLocationRow } from '@/lib/pm-locations';
import { attachPhoneNumbers, canViewStaffPhones, fetchStaffPhoneMaps } from '@/lib/staff-phones';
import ActivitiesPaviaPlantTab from '@/components/ActivitiesPaviaPlantTab';

export const dynamic = 'force-dynamic';

export default async function PaviaPlantCockpitPage({
  searchParams,
}: {
  searchParams: Promise<{ d?: string; log?: string }>;
}) {
  const sp = await searchParams;
  const p = await getProfile();
  if (!p.user) redirect('/login');

  const today = manilaToday();
  const anchorDate = /^\d{4}-\d{2}-\d{2}$/.test(sp.d ?? '') ? sp.d! : today;
  const openReadingOnMount = sp.log === '1';

  const [areasRes, opsRes, staffPhones, shiftsRes, asgRes, locationsRes] = await Promise.all([
    p.sb
      .from('area_codes')
      .select('id, code, name, category, background_color, text_color, sub_sites')
      .order('code'),
    p.sb
      .from('operators')
      .select('id, full_name, position, default_station')
      .eq('is_active', true)
      .order('sort_order'),
    fetchStaffPhoneMaps(p.sb, p.role),
    p.sb
      .from('shift_types')
      .select('id, code, description, duration_hours, start_time, end_time, background_color, text_color, is_off')
      .order('code'),
    p.sb
      .from('schedule_assignments')
      .select('operator_id, schedule_date, shift_type_id, area_code_id')
      .eq('schedule_date', anchorDate),
    fetchPmLocations(p.sb, { includeOrganizationId: true }),
  ]);

  const pmLocationsReady = !locationsRes.error || !isMissingPmLocationsTableError(locationsRes.error);
  const pmLocations: PmLocationRow[] =
    !locationsRes.error && pmLocationsReady ? ((locationsRes.data ?? []) as PmLocationRow[]) : [];

  return (
    <div className="stack-md x-c4a9ab">
      <LoadWarning
        results={[
          ['areas', areasRes.error],
          ['operators', opsRes.error],
          ['shift types', shiftsRes.error],
          ['today\u2019s schedule', asgRes.error],
          ['saved locations', !isMissingPmLocationsTableError(locationsRes.error) && locationsRes.error],
        ]}
      />
      <ActivitiesPaviaPlantTab
        openReadingOnMount={openReadingOnMount}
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
        operators={attachPhoneNumbers(opsRes.data ?? [], staffPhones.operatorPhones, canViewStaffPhones(p.role))}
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
