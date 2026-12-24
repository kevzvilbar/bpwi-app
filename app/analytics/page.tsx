import { redirect } from 'next/navigation';
import { getProfile } from '@/lib/profile';
import { manilaNowMinutes, manilaToday } from '@/lib/date';
import { fetchPmLocations, isMissingPmLocationsTableError, type PmLocationRow } from '@/lib/pm-locations';
import { resolveAnalyticsTab } from '@/lib/navigation';
import type { ActivityProfileLookup } from '@/lib/activity-report-parameters';
import type { ComplianceUserLinkInput } from '@/lib/accomplishment-compliance';
import AnalyticsWorkspace from '@/components/AnalyticsWorkspace';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { describeFailedLoads } from '@/lib/load-errors';

export const dynamic = 'force-dynamic';

export default async function AnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; d?: string }>;
}) {
  const sp = await searchParams;
  const p = await getProfile();
  if (!p.user) redirect('/login');
  if (!p.canVerifyActivity) redirect('/activities');

  const today = manilaToday();
  const anchorDate = /^\d{4}-\d{2}-\d{2}$/.test(sp.d ?? '') ? sp.d! : today;
  const initialTab = resolveAnalyticsTab(sp.tab);

  const [opsRes, profilesRes, areasPrimary, shiftsRes, locationsRes] = await Promise.all([
    p.sb
      .from('operators')
      .select('id, full_name, position, default_station')
      .eq('is_active', true)
      .order('sort_order'),
    p.sb
      .from('user_profiles')
      .select('id, full_name, job_title, role, operator_id, is_active')
      .order('full_name'),
    p.sb
      .from('area_codes')
      .select('id, code, name, category, background_color, text_color, sub_sites')
      .order('code'),
    p.sb
      .from('shift_types')
      .select('id, code, description, duration_hours, start_time, end_time, background_color, text_color, is_off')
      .order('code'),
    fetchPmLocations(p.sb),
  ]);

  const areasRes = areasPrimary.error
    ? await p.sb
        .from('area_codes')
        .select('id, code, name, category, background_color, text_color')
        .order('code')
    : areasPrimary;

  const pmLocations: PmLocationRow[] =
    locationsRes.error || isMissingPmLocationsTableError(locationsRes.error)
      ? []
      : (locationsRes.data ?? []);

  const loadWarning = describeFailedLoads([
    ['operators', opsRes.error],
    ['user profiles', profilesRes.error],
    ['areas', areasRes.error],
    ['shift types', shiftsRes.error],
    ['saved locations', !isMissingPmLocationsTableError(locationsRes.error) && locationsRes.error],
  ]);

  return (
    <div className="analytics-page-wrap">
      {loadWarning && <AlertBanner tone="danger">{loadWarning}</AlertBanner>}
      <AnalyticsWorkspace
        key={anchorDate}
        anchorDate={anchorDate}
        today={today}
        initialTab={initialTab}
        orgId={p.orgId}
        orgName={p.orgName}
        role={p.role}
        userName={p.name}
        operators={opsRes.data ?? []}
        profiles={profilesRes.error ? [] : ((profilesRes.data ?? []) as ActivityProfileLookup[])}
        userLinks={profilesRes.error ? [] : ((profilesRes.data ?? []) as ComplianceUserLinkInput[])}
        nowManilaMinutes={manilaNowMinutes()}
        areas={areasRes.data ?? []}
        shifts={shiftsRes.data ?? []}
        pmLocations={pmLocations}
      />
    </div>
  );
}
