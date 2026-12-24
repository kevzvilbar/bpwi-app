import { LoadWarning } from '@/components/LoadWarning';
import { redirect } from 'next/navigation';
import { getProfile } from '@/lib/profile';
import { manilaToday } from '@/lib/date';
import { INCIDENT_REPORT_COLUMNS } from '@/lib/query-columns';
import {
  canViewAllIncidents,
  isMissingIncidentReportsTableError,
  type IncidentHeadOption,
  type IncidentOperatorOption,
  type IncidentReportRow,
} from '@/lib/incident-reports';
import IncidentReportsHub from '@/components/incidents/IncidentReportsHub';

export const dynamic = 'force-dynamic';

export default async function IncidentsPage() {
  const { sb, user, role, orgId, operatorId, name, jobTitle, signatureData } = await getProfile();
  if (!user) {
    redirect('/login');
  }

  const today = manilaToday();
  const canViewAll = canViewAllIncidents(role);

  let incidentsQuery = sb
    .from('incident_reports')
    .select(INCIDENT_REPORT_COLUMNS)
    .eq('organization_id', orgId)
    .order('incident_date', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(100);

  if (!canViewAll) {
    incidentsQuery = incidentsQuery.eq('reported_by', user.id);
  }

  const [incidentsRes, opsPrimary, headsRes, pmLocsRes, areasRes] = await Promise.all([
    incidentsQuery,
    sb
      .from('operators')
      .select('id, full_name, position, default_station, department_head_id')
      .eq('is_active', true)
      .order('sort_order'),
    sb
      .from('user_profiles')
      .select('id, full_name, role, job_title')
      .eq('is_active', true)
      .in('role', ['manager', 'admin'])
      .order('full_name'),
    sb
      .from('pm_locations')
      .select('name')
      .eq('organization_id', orgId)
      .eq('is_active', true)
      .order('name'),
    sb.from('area_codes').select('name, sub_sites').order('code'),
  ]);

  const opsRes = opsPrimary.error
    ? await sb
        .from('operators')
        .select('id, full_name, position, default_station')
        .eq('is_active', true)
        .order('sort_order')
    : opsPrimary;

  const migrationMissing = isMissingIncidentReportsTableError(incidentsRes.error);

  const siteSet = new Set<string>();
  for (const row of (pmLocsRes.data ?? []) as Array<{ name?: string | null }>) {
    const clean = (row.name ?? '').trim();
    if (clean) siteSet.add(clean);
  }
  for (const area of (areasRes.data ?? []) as Array<{ name?: string | null; sub_sites?: string[] | null }>) {
    for (const sub of area.sub_sites ?? []) {
      const clean = (sub ?? '').trim();
      if (clean) siteSet.add(clean);
    }
  }
  const sites = Array.from(siteSet).sort((a, b) => a.localeCompare(b));

  const loadErrors = Array.from(
    new Set(
      [
        !migrationMissing ? incidentsRes.error?.message : undefined,
        opsRes.error?.message,
        headsRes.error?.message,
      ].filter((e): e is string => Boolean(e)),
    ),
  );

  return (
    <>
      <LoadWarning
        results={[
          ['saved locations', pmLocsRes.error],
          ['areas', areasRes.error],
        ]}
      />
      <IncidentReportsHub
        orgId={orgId}
        userId={user.id}
        userName={name}
        userRole={role}
        userJobTitle={jobTitle}
        operatorId={operatorId}
        today={today}
        initialSignatureData={signatureData}
        initialReports={
          migrationMissing
            ? []
            : ((incidentsRes.data ?? []) as unknown as IncidentReportRow[])
        }
        operators={(opsRes.data ?? []) as IncidentOperatorOption[]}
        heads={(headsRes.data ?? []) as IncidentHeadOption[]}
        sites={sites}
        migrationMissing={migrationMissing}
        initialError={loadErrors.join(' · ')}
      />
    </>
  );
}
