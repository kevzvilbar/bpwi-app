import type { NwrbPermitteeProfile, NwrbSourceRow } from './nwrb-extraction.ts';

/**
 * An extra permittee profile (migration 064). The organization's original profile in `nwrb_permittee_profile`
 * stays the "default profile"; wells that are permitted under a different grantee are assigned to one of these.
 */
export interface NwrbExtraPermitteeProfile extends Omit<NwrbPermitteeProfile, 'organization_id'> {
  id: string;
  organization_id: string;
  profile_name: string;
  sort_order: number;
}

export const NWRB_DEFAULT_PROFILE_KEY = '__default__';

export const NWRB_EXTRA_PROFILE_COLUMNS =
  'id, organization_id, profile_name, permittee_name, mailing_address, contact_person, email, tel_nos, mobile_nos, fax_nos, default_prepared_by_name, default_prepared_by_title, default_submitted_by_name, default_submitted_by_title, sort_order, updated_at';

export const NWRB_SOURCE_COLUMNS_LEGACY =
  'id, organization_id, location_id, source_name, source_kind, permit_type, permit_no, purpose, granted_lps, date_issued, source_location, nwrb_tag_no, latitude, longitude, permittee_override, meter_brand, meter_serial_no, meter_size, is_meter_tested, test_result, date_tested, testing_lab, pavia_meter_column, is_active, sort_order';

/** Source columns once migration 064 is applied. Callers retry with the legacy list if the column is missing. */
export const NWRB_SOURCE_COLUMNS = `${NWRB_SOURCE_COLUMNS_LEGACY}, permittee_profile_id`;

const clean = (v: string | null | undefined) => (v ?? '').trim();

export function findProfileForSource(
  source: Pick<NwrbSourceRow, 'permittee_profile_id'>,
  profiles: readonly NwrbExtraPermitteeProfile[],
): NwrbExtraPermitteeProfile | null {
  const id = source.permittee_profile_id;
  if (!id) return null;
  return profiles.find((p) => p.id === id) ?? null;
}

/**
 * The Box 1 details and signatories that apply to one source.
 * - No profile assigned (or the profile no longer exists): the default profile.
 * - An assigned profile supplies its own grantee, address and contact details.
 * - Blank Prepared by / Submitted by fields fall back to the default profile's signatories.
 * The source's own `permittee_override` (name only) is applied by the form sheet on top of this.
 */
export function resolveSourcePermittee(
  source: Pick<NwrbSourceRow, 'permittee_profile_id'>,
  defaultProfile: NwrbPermitteeProfile,
  profiles: readonly NwrbExtraPermitteeProfile[],
): NwrbPermitteeProfile {
  const profile = findProfileForSource(source, profiles);
  if (!profile) return defaultProfile;
  const pick = (own: string, fallback: string) => (clean(own) ? own : fallback);
  return {
    organization_id: defaultProfile.organization_id,
    permittee_name: profile.permittee_name,
    mailing_address: profile.mailing_address,
    contact_person: profile.contact_person,
    email: profile.email,
    tel_nos: profile.tel_nos,
    mobile_nos: profile.mobile_nos,
    fax_nos: profile.fax_nos,
    default_prepared_by_name: pick(profile.default_prepared_by_name, defaultProfile.default_prepared_by_name),
    default_prepared_by_title: pick(profile.default_prepared_by_title, defaultProfile.default_prepared_by_title),
    default_submitted_by_name: pick(profile.default_submitted_by_name, defaultProfile.default_submitted_by_name),
    default_submitted_by_title: pick(profile.default_submitted_by_title, defaultProfile.default_submitted_by_title),
    updated_at: profile.updated_at ?? null,
  };
}

export interface NwrbProfileGroup<T extends Pick<NwrbSourceRow, 'permittee_profile_id'>> {
  /** `NWRB_DEFAULT_PROFILE_KEY` for the default profile, otherwise the extra profile id. */
  key: string;
  label: string;
  permittee: NwrbPermitteeProfile;
  sources: T[];
}

const byProfileOrder = (a: NwrbExtraPermitteeProfile, b: NwrbExtraPermitteeProfile) =>
  a.sort_order - b.sort_order || a.profile_name.localeCompare(b.profile_name);

/**
 * Groups sources by permittee profile: the default profile first, then extra profiles by sort order and name.
 * Empty groups are omitted. Within a group the incoming order of `sources` is preserved.
 */
export function groupSourcesByProfile<T extends Pick<NwrbSourceRow, 'permittee_profile_id'>>(
  sources: readonly T[],
  defaultProfile: NwrbPermitteeProfile,
  profiles: readonly NwrbExtraPermitteeProfile[],
): NwrbProfileGroup<T>[] {
  const known = new Set(profiles.map((p) => p.id));
  const groups: NwrbProfileGroup<T>[] = [
    {
      key: NWRB_DEFAULT_PROFILE_KEY,
      label: clean(defaultProfile.permittee_name) || 'Default profile',
      permittee: defaultProfile,
      sources: sources.filter((s) => !s.permittee_profile_id || !known.has(s.permittee_profile_id)),
    },
  ];
  for (const p of [...profiles].sort(byProfileOrder)) {
    groups.push({
      key: p.id,
      label: clean(p.profile_name) || clean(p.permittee_name) || 'Profile',
      permittee: resolveSourcePermittee({ permittee_profile_id: p.id }, defaultProfile, profiles),
      sources: sources.filter((s) => s.permittee_profile_id === p.id),
    });
  }
  return groups.filter((g) => g.sources.length > 0);
}

/** Sources flattened in profile-group order (used for the on-screen matrix and print order). */
export function orderSourcesByProfile<T extends Pick<NwrbSourceRow, 'permittee_profile_id'>>(
  sources: readonly T[],
  defaultProfile: NwrbPermitteeProfile,
  profiles: readonly NwrbExtraPermitteeProfile[],
): T[] {
  return groupSourcesByProfile(sources, defaultProfile, profiles).flatMap((g) => g.sources);
}

export function isMissingNwrbProfileSchemaError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  if (err.code === '42703' || err.code === '42P01' || err.code === 'PGRST204' || err.code === 'PGRST205') return true;
  return /permittee_profile|nwrb_permittee_profiles/i.test(err.message ?? '');
}
