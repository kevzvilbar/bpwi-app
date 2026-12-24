import { LoadWarning } from '@/components/LoadWarning';
import { redirect } from 'next/navigation';
import {
  NWRB_EXTRA_PROFILE_COLUMNS,
  NWRB_SOURCE_COLUMNS,
  NWRB_SOURCE_COLUMNS_LEGACY,
  isMissingNwrbProfileSchemaError,
  type NwrbExtraPermitteeProfile,
} from '@/lib/nwrb-profiles';
import { getProfile } from '@/lib/profile';
import { manilaToday } from '@/lib/date';
import { fetchPmLocations, isMissingPmLocationsTableError, type PmLocationRow } from '@/lib/pm-locations';
import {
  isMissingNwrbSchemaError,
  type NwrbMeterReplacementRow,
  type NwrbMonthlyReadingRow,
  type NwrbPermitteeProfile,
  type NwrbQuarterlySubmissionRow,
  type NwrbSourceRow,
  type PaviaDailySnapshotForNwrb,
} from '@/lib/nwrb-extraction';
import NwrbManager from '@/components/nwrb/NwrbManager';

export const dynamic = 'force-dynamic';

export default async function NwrbPage() {
  const p = await getProfile();
  if (!p.user) redirect('/login');

  const today = manilaToday();
  const currentYear = Number(today.slice(0, 4)) || 2026;
  const canManage = p.canManageNwrbSources;
  const canLogReadings = canManage || p.canLogActivity;

  const emptyPermittee: NwrbPermitteeProfile = {
    organization_id: p.orgId,
    permittee_name: p.orgName || 'BP Waterworks, Inc.',
    mailing_address: '',
    contact_person: '',
    email: '',
    tel_nos: '',
    mobile_nos: '',
    fax_nos: '',
    default_prepared_by_name: p.name || '',
    default_prepared_by_title: p.jobTitle || '',
    default_submitted_by_name: '',
    default_submitted_by_title: '',
  };

  const [locRes, permRes, srcResNew, readRes, repRes, subRes, paviaRes, profilesRes] = await Promise.all([
    fetchPmLocations(p.sb, { includeOrganizationId: true }),
    p.sb
      .from('nwrb_permittee_profile')
      .select('organization_id, permittee_name, mailing_address, contact_person, email, tel_nos, mobile_nos, fax_nos, default_prepared_by_name, default_prepared_by_title, default_submitted_by_name, default_submitted_by_title, updated_at')
      .eq('organization_id', p.orgId)
      .maybeSingle(),
    p.sb
      .from('nwrb_sources')
      .select(NWRB_SOURCE_COLUMNS)
      .eq('organization_id', p.orgId)
      .order('sort_order')
      .order('source_name'),
    p.sb
      .from('nwrb_monthly_readings')
      .select('id, organization_id, source_id, reading_year, reading_month, reading_date, initial_m3, final_m3, consumption_m3, data_source, activity_id, photo_url, notes, logged_by, verified_by, verified_at')
      .eq('organization_id', p.orgId)
      .in('reading_year', [currentYear - 1, currentYear]),
    p.sb
      .from('nwrb_meter_replacements')
      .select('id, organization_id, source_id, date_replaced, old_serial_no, old_final_reading_m3, new_serial_no, new_initial_reading_m3, reported_to_nwrb_at, notes')
      .eq('organization_id', p.orgId)
      .order('date_replaced', { ascending: false }),
    p.sb
      .from('nwrb_quarterly_submissions')
      .select('id, organization_id, source_id, report_year, period_key, period_start, period_end, status, nwrb_ref_no, submitted_date, prepared_by, prepared_by_name, prepared_by_title, prepared_signature_data, submitted_by, submitted_by_name, submitted_by_title, submitted_signature_data, include_digital_signatures, notes')
      .eq('organization_id', p.orgId)
      .eq('report_year', currentYear),
    p.sb
      .from('pavia_plant_daily_readings')
      .select('reading_date, intake_raw_m3, pre_mmf_m3, distribution_m3, meter_reset_flags')
      .eq('organization_id', p.orgId)
      .gte('reading_date', `${currentYear - 1}-12-01`)
      .lte('reading_date', `${currentYear}-12-31`)
      .order('reading_date'),
    p.sb
      .from('nwrb_permittee_profiles')
      .select(NWRB_EXTRA_PROFILE_COLUMNS)
      .eq('organization_id', p.orgId)
      .order('sort_order')
      .order('profile_name'),
  ]);

  // Before migration 064 is applied the profile column does not exist: fall back to the legacy column list.
  const srcRes = isMissingNwrbProfileSchemaError(srcResNew.error)
    ? await p.sb
        .from('nwrb_sources')
        .select(NWRB_SOURCE_COLUMNS_LEGACY)
        .eq('organization_id', p.orgId)
        .order('sort_order')
        .order('source_name')
    : srcResNew;
  const profiles = profilesRes.error ? [] : ((profilesRes.data ?? []) as unknown as NwrbExtraPermitteeProfile[]);

  const pmLocationsReady = !locRes.error || !isMissingPmLocationsTableError(locRes.error);
  const pmLocations: PmLocationRow[] =
    !locRes.error && pmLocationsReady ? ((locRes.data ?? []) as PmLocationRow[]) : [];

  const schemaMissing =
    isMissingNwrbSchemaError(permRes.error) ||
    isMissingNwrbSchemaError(srcRes.error) ||
    isMissingNwrbSchemaError(readRes.error);

  const loadErrors = schemaMissing
    ? []
    : Array.from(
        new Set(
          [
            permRes.error?.message,
            srcRes.error?.message,
            readRes.error?.message,
            repRes.error?.message,
            subRes.error?.message,
          ].filter((e): e is string => Boolean(e)),
        ),
      );

  return (
    <>
      <LoadWarning
        results={[
          ['saved locations', !isMissingPmLocationsTableError(locRes.error) && locRes.error],
          ['permittee profiles', !isMissingNwrbProfileSchemaError(profilesRes.error) && profilesRes.error],
          ['Pavia Plant readings', paviaRes.error],
        ]}
      />
      <NwrbManager
        orgId={p.orgId}
        userId={p.user.id}
        userName={p.name}
        userJobTitle={p.jobTitle ?? ''}
        userSignatureData={p.signatureData}
        today={today}
        canManage={canManage}
        canLogReadings={canLogReadings}
        schemaMissing={schemaMissing}
        initialError={loadErrors.join(' · ')}
        pmLocations={pmLocations}
        initialPermittee={(permRes.data as NwrbPermitteeProfile | null) ?? emptyPermittee}
        initialSources={schemaMissing ? [] : ((srcRes.data ?? []) as unknown as NwrbSourceRow[])}
        initialProfiles={schemaMissing ? [] : profiles}
        initialReadings={schemaMissing ? [] : ((readRes.data ?? []) as NwrbMonthlyReadingRow[])}
        initialReplacements={schemaMissing ? [] : ((repRes.data ?? []) as NwrbMeterReplacementRow[])}
        initialSubmissions={schemaMissing ? [] : ((subRes.data ?? []) as NwrbQuarterlySubmissionRow[])}
        initialPaviaDailyReadings={paviaRes.error ? [] : ((paviaRes.data ?? []) as PaviaDailySnapshotForNwrb[])}
      />
    </>
  );
}
