import type { SupabaseClient } from '@supabase/supabase-js';
import { getErrorMessage } from './error-utils.ts';
import {
  isMissingNwrbSchemaError,
  type NwrbMeterReplacementRow,
  type NwrbMonthlyReadingRow,
  type NwrbPermitteeProfile,
  type NwrbQuarterlySubmissionRow,
  type NwrbSourceRow,
  type PaviaDailySnapshotForNwrb,
} from './nwrb-extraction.ts';
import {
  NWRB_EXTRA_PROFILE_COLUMNS,
  NWRB_SOURCE_COLUMNS,
  NWRB_SOURCE_COLUMNS_LEGACY,
  isMissingNwrbProfileSchemaError,
  type NwrbExtraPermitteeProfile,
} from './nwrb-profiles.ts';

export type NwrbApiClientFactory = () => SupabaseClient;

export interface NwrbYearBundle {
  schemaMissing: boolean;
  permittee: NwrbPermitteeProfile | null;
  sources: NwrbSourceRow[];
  profiles: NwrbExtraPermitteeProfile[];
  readings: NwrbMonthlyReadingRow[];
  replacements: NwrbMeterReplacementRow[];
  submissions: NwrbQuarterlySubmissionRow[];
  paviaDaily: PaviaDailySnapshotForNwrb[] | null;
  error: string | null;
}

export async function fetchNwrbYearBundle(
  getClient: NwrbApiClientFactory,
  orgId: string,
  targetYear: number,
): Promise<NwrbYearBundle> {
  try {
    const sb = getClient();
    const [permRes, srcResNew, readRes, repRes, subRes, paviaRes, profilesRes] = await Promise.all([
      sb
        .from('nwrb_permittee_profile')
        .select(
          'organization_id, permittee_name, mailing_address, contact_person, email, tel_nos, mobile_nos, fax_nos, default_prepared_by_name, default_prepared_by_title, default_submitted_by_name, default_submitted_by_title, updated_at',
        )
        .eq('organization_id', orgId)
        .maybeSingle(),
      sb
        .from('nwrb_sources')
        .select(NWRB_SOURCE_COLUMNS)
        .eq('organization_id', orgId)
        .order('sort_order')
        .order('source_name'),
      sb
        .from('nwrb_monthly_readings')
        .select(
          'id, organization_id, source_id, reading_year, reading_month, reading_date, initial_m3, final_m3, consumption_m3, data_source, activity_id, photo_url, notes, logged_by, verified_by, verified_at',
        )
        .eq('organization_id', orgId)
        .in('reading_year', [targetYear - 1, targetYear]),
      sb
        .from('nwrb_meter_replacements')
        .select(
          'id, organization_id, source_id, date_replaced, old_serial_no, old_final_reading_m3, new_serial_no, new_initial_reading_m3, reported_to_nwrb_at, notes',
        )
        .eq('organization_id', orgId)
        .order('date_replaced', { ascending: false }),
      sb
        .from('nwrb_quarterly_submissions')
        .select(
          'id, organization_id, source_id, report_year, period_key, period_start, period_end, status, nwrb_ref_no, submitted_date, prepared_by, prepared_by_name, prepared_by_title, prepared_signature_data, submitted_by, submitted_by_name, submitted_by_title, submitted_signature_data, include_digital_signatures, notes',
        )
        .eq('organization_id', orgId)
        .eq('report_year', targetYear),
      sb
        .from('pavia_plant_daily_readings')
        .select('reading_date, intake_raw_m3, pre_mmf_m3, distribution_m3, meter_reset_flags')
        .eq('organization_id', orgId)
        .gte('reading_date', `${targetYear - 1}-12-01`)
        .lte('reading_date', `${targetYear}-12-31`)
        .order('reading_date'),
      sb
        .from('nwrb_permittee_profiles')
        .select(NWRB_EXTRA_PROFILE_COLUMNS)
        .eq('organization_id', orgId)
        .order('sort_order')
        .order('profile_name'),
    ]);

    const srcRes = isMissingNwrbProfileSchemaError(srcResNew.error)
      ? await sb
          .from('nwrb_sources')
          .select(NWRB_SOURCE_COLUMNS_LEGACY)
          .eq('organization_id', orgId)
          .order('sort_order')
          .order('source_name')
      : srcResNew;

    if (srcRes.error && isMissingNwrbSchemaError(srcRes.error)) {
      return {
        schemaMissing: true,
        permittee: null,
        sources: [],
        profiles: [],
        readings: [],
        replacements: [],
        submissions: [],
        paviaDaily: null,
        error: null,
      };
    }

    const firstErr = permRes.error || srcRes.error || readRes.error || repRes.error || subRes.error;
    if (firstErr) throw firstErr;

    return {
      schemaMissing: false,
      permittee: (permRes.data as NwrbPermitteeProfile | null) ?? null,
      sources: (srcRes.data ?? []) as unknown as NwrbSourceRow[],
      profiles: profilesRes.error
        ? []
        : ((profilesRes.data ?? []) as unknown as NwrbExtraPermitteeProfile[]),
      readings: (readRes.data ?? []) as NwrbMonthlyReadingRow[],
      replacements: (repRes.data ?? []) as NwrbMeterReplacementRow[],
      submissions: (subRes.data ?? []) as NwrbQuarterlySubmissionRow[],
      paviaDaily:
        !paviaRes.error && paviaRes.data
          ? (paviaRes.data as PaviaDailySnapshotForNwrb[])
          : null,
      error: null,
    };
  } catch (err: unknown) {
    return {
      schemaMissing: false,
      permittee: null,
      sources: [],
      profiles: [],
      readings: [],
      replacements: [],
      submissions: [],
      paviaDaily: null,
      error: getErrorMessage(err, 'Failed to load NWRB records.'),
    };
  }
}

export async function upsertNwrbMonthlyReadings(
  getClient: NwrbApiClientFactory,
  rows: Record<string, unknown>[],
  fallbackMessage = 'Failed to save monthly NWRB readings.',
): Promise<{ error: string | null }> {
  try {
    const { error } = await getClient()
      .from('nwrb_monthly_readings')
      .upsert(rows, { onConflict: 'source_id,reading_year,reading_month' });
    if (error) throw error;
    return { error: null };
  } catch (err: unknown) {
    return { error: getErrorMessage(err, fallbackMessage) };
  }
}

export async function seedNwrbSourcesRpc(
  getClient: NwrbApiClientFactory,
  orgId: string,
  fallbackMessage = 'Failed to seed NWRB sources.',
): Promise<{ count: number; error: string | null }> {
  try {
    const { data, error } = await getClient().rpc('seed_nwrb_sources_from_locations', {
      p_org_id: orgId,
    });
    if (error) throw error;
    return { count: typeof data === 'number' ? data : 0, error: null };
  } catch (err: unknown) {
    return { count: 0, error: getErrorMessage(err, fallbackMessage) };
  }
}

export async function upsertNwrbQuarterlySubmission(
  getClient: NwrbApiClientFactory,
  payload: Record<string, unknown>,
): Promise<{ error: string | null }> {
  try {
    const { error } = await getClient()
      .from('nwrb_quarterly_submissions')
      .upsert(payload, { onConflict: 'source_id,report_year,period_key' });
    if (error) throw error;
    return { error: null };
  } catch (err: unknown) {
    return { error: getErrorMessage(err, 'Failed to update submission status.') };
  }
}

export async function upsertNwrbDefaultPermittee(
  getClient: NwrbApiClientFactory,
  payload: Record<string, unknown>,
): Promise<{ error: string | null }> {
  try {
    const { error } = await getClient()
      .from('nwrb_permittee_profile')
      .upsert(payload, { onConflict: 'organization_id' });
    if (error) throw error;
    return { error: null };
  } catch (err: unknown) {
    return { error: getErrorMessage(err, 'Could not save permittee profile.') };
  }
}

export async function saveNwrbExtraProfile(
  getClient: NwrbApiClientFactory,
  input: {
    profileKey: string;
    isNewProfile: boolean;
    row: Record<string, unknown>;
    sources: NwrbSourceRow[];
    assignedSourceIds: string[];
  },
): Promise<{ profileId: string | null; error: string | null }> {
  try {
    const sb = getClient();
    let profileId = input.profileKey;
    if (input.isNewProfile) {
      const { data, error: insErr } = await sb
        .from('nwrb_permittee_profiles')
        .insert(input.row)
        .select('id')
        .single();
      if (insErr) throw insErr;
      profileId = data.id;
    } else {
      const { error: updErr } = await sb
        .from('nwrb_permittee_profiles')
        .update(input.row)
        .eq('id', input.profileKey);
      if (updErr) throw updErr;
    }

    const previouslyAssigned = input.sources
      .filter((src) => src.permittee_profile_id === profileId)
      .map((src) => src.id);
    const toRelease = previouslyAssigned.filter((id) => !input.assignedSourceIds.includes(id));
    const toAssign = input.assignedSourceIds.filter((id) => !previouslyAssigned.includes(id));

    if (toRelease.length > 0) {
      const { error: relErr } = await sb
        .from('nwrb_sources')
        .update({ permittee_profile_id: null })
        .in('id', toRelease);
      if (relErr) throw relErr;
    }
    if (toAssign.length > 0) {
      const { error: asnErr } = await sb
        .from('nwrb_sources')
        .update({ permittee_profile_id: profileId })
        .in('id', toAssign);
      if (asnErr) throw asnErr;
    }

    return { profileId, error: null };
  } catch (err: unknown) {
    return { profileId: null, error: getErrorMessage(err, 'Could not save permittee profile.') };
  }
}

export async function deleteNwrbExtraProfile(
  getClient: NwrbApiClientFactory,
  profileId: string,
): Promise<{ error: string | null }> {
  try {
    const { error } = await getClient().from('nwrb_permittee_profiles').delete().eq('id', profileId);
    if (error) throw error;
    return { error: null };
  } catch (err: unknown) {
    return { error: getErrorMessage(err, 'Could not delete permittee profile.') };
  }
}

export async function saveNwrbSource(
  getClient: NwrbApiClientFactory,
  selectedSourceId: string,
  payload: Record<string, unknown>,
): Promise<{ id: string | null; error: string | null }> {
  try {
    const sb = getClient();
    if (selectedSourceId && selectedSourceId !== '__new__') {
      const { error: updErr } = await sb.from('nwrb_sources').update(payload).eq('id', selectedSourceId);
      if (updErr) throw updErr;
      return { id: selectedSourceId, error: null };
    }
    const { data: insData, error: insErr } = await sb
      .from('nwrb_sources')
      .insert(payload)
      .select('id')
      .single();
    if (insErr) throw insErr;
    return { id: (insData?.id as string | undefined) ?? null, error: null };
  } catch (err: unknown) {
    return { id: null, error: getErrorMessage(err, 'Could not save NWRB source.') };
  }
}

export async function logNwrbMeterReplacement(
  getClient: NwrbApiClientFactory,
  input: {
    row: Record<string, unknown>;
    sourceId: string;
    newSerialTrimmed: string;
  },
): Promise<{ error: string | null }> {
  try {
    const sb = getClient();
    const { error: insErr } = await sb.from('nwrb_meter_replacements').insert(input.row);
    if (insErr) throw insErr;

    if (input.newSerialTrimmed) {
      const { error: srcErr } = await sb
        .from('nwrb_sources')
        .update({ meter_serial_no: input.newSerialTrimmed, updated_at: new Date().toISOString() })
        .eq('id', input.sourceId);
      if (srcErr) throw srcErr;
    }
    return { error: null };
  } catch (err: unknown) {
    return { error: getErrorMessage(err, 'Failed to log production meter replacement.') };
  }
}

export async function markNwrbMeterReplacementReported(
  getClient: NwrbApiClientFactory,
  repId: string,
  reportedDate: string,
): Promise<{ error: string | null }> {
  try {
    const { error } = await getClient()
      .from('nwrb_meter_replacements')
      .update({ reported_to_nwrb_at: reportedDate })
      .eq('id', repId);
    if (error) throw error;
    return { error: null };
  } catch (err: unknown) {
    return { error: getErrorMessage(err, 'Could not mark meter replacement as reported.') };
  }
}
