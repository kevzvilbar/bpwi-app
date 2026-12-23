/**
 * Pure form-state helpers for the NWRB Permittee Profile & Source Setup modal.
 *
 * The modal keeps two plain objects (permittee form, source form) instead of ~35 separate
 * `useState` calls. Everything that maps rows <-> form state, trims values and validates input
 * lives here so it can be unit-tested without React.
 *
 * Intentionally free of `@/` path-alias imports so `node --test` executes it directly.
 */
import type {
  NwrbPaviaMeterColumn,
  NwrbPermitType,
  NwrbSourceKind,
  NwrbSourceRow,
} from './nwrb-types.ts';

export type MeterTestedChoice = 'unknown' | 'yes' | 'no';

export interface PermitteeFormState {
  profileName: string;
  permName: string;
  mailingAddr: string;
  contactPerson: string;
  email: string;
  telNos: string;
  mobileNos: string;
  faxNos: string;
  prepName: string;
  prepTitle: string;
  subName: string;
  subTitle: string;
}

/** The permittee columns shared by the default profile and extra profiles. */
export interface PermitteeSource {
  profile_name?: string | null;
  permittee_name?: string | null;
  mailing_address?: string | null;
  contact_person?: string | null;
  email?: string | null;
  tel_nos?: string | null;
  mobile_nos?: string | null;
  fax_nos?: string | null;
  default_prepared_by_name?: string | null;
  default_prepared_by_title?: string | null;
  default_submitted_by_name?: string | null;
  default_submitted_by_title?: string | null;
}

export function permitteeFormFrom(src: PermitteeSource | null | undefined): PermitteeFormState {
  return {
    profileName: src?.profile_name ?? '',
    permName: src?.permittee_name ?? '',
    mailingAddr: src?.mailing_address ?? '',
    contactPerson: src?.contact_person ?? '',
    email: src?.email ?? '',
    telNos: src?.tel_nos ?? '',
    mobileNos: src?.mobile_nos ?? '',
    faxNos: src?.fax_nos ?? '',
    prepName: src?.default_prepared_by_name ?? '',
    prepTitle: src?.default_prepared_by_title ?? '',
    subName: src?.default_submitted_by_name ?? '',
    subTitle: src?.default_submitted_by_title ?? '',
  };
}

/** Trimmed permittee columns (without `profile_name`, organization or audit fields). */
export function permitteeRowFields(f: PermitteeFormState) {
  return {
    permittee_name: f.permName.trim(),
    mailing_address: f.mailingAddr.trim(),
    contact_person: f.contactPerson.trim(),
    email: f.email.trim(),
    tel_nos: f.telNos.trim(),
    mobile_nos: f.mobileNos.trim(),
    fax_nos: f.faxNos.trim(),
    default_prepared_by_name: f.prepName.trim(),
    default_prepared_by_title: f.prepTitle.trim(),
    default_submitted_by_name: f.subName.trim(),
    default_submitted_by_title: f.subTitle.trim(),
  };
}

export interface SourceFormState {
  sourceName: string;
  locationId: string;
  sourceKind: NwrbSourceKind;
  permitType: NwrbPermitType;
  permitNo: string;
  purpose: string;
  grantedLps: string;
  dateIssued: string;
  sourceLocation: string;
  nwrbTagNo: string;
  latitude: string;
  longitude: string;
  permitteeOverride: string;
  sourceProfileId: string;
  meterBrand: string;
  meterSerial: string;
  meterSize: string;
  isTested: MeterTestedChoice;
  testResult: string;
  dateTested: string;
  testingLab: string;
  paviaCol: NwrbPaviaMeterColumn | '';
  isActive: boolean;
}

export const DEFAULT_SOURCE_PURPOSE = 'Domestic / Municipal';

export function sourceFormFrom(src: NwrbSourceRow | null | undefined): SourceFormState {
  return {
    sourceName: src?.source_name ?? '',
    locationId: src?.location_id ?? '',
    sourceKind: src?.source_kind ?? 'groundwater',
    permitType: src?.permit_type ?? 'water_permit',
    permitNo: src?.permit_no ?? '',
    purpose: src?.purpose ?? DEFAULT_SOURCE_PURPOSE,
    grantedLps: src?.granted_lps !== null && src?.granted_lps !== undefined ? String(src.granted_lps) : '',
    dateIssued: src?.date_issued ?? '',
    sourceLocation: src?.source_location ?? '',
    nwrbTagNo: src?.nwrb_tag_no ?? '',
    latitude: src?.latitude ?? '',
    longitude: src?.longitude ?? '',
    permitteeOverride: src?.permittee_override ?? '',
    sourceProfileId: src?.permittee_profile_id ?? '',
    meterBrand: src?.meter_brand ?? '',
    meterSerial: src?.meter_serial_no ?? '',
    meterSize: src?.meter_size ?? '',
    isTested: src?.is_meter_tested === true ? 'yes' : src?.is_meter_tested === false ? 'no' : 'unknown',
    testResult: src?.test_result ?? '',
    dateTested: src?.date_tested ?? '',
    testingLab: src?.testing_lab ?? '',
    paviaCol: src?.pavia_meter_column ?? '',
    isActive: src?.is_active ?? true,
  };
}

export type SourcePayloadResult =
  | { error: string }
  | { error: null; sourceName: string; payload: Record<string, unknown> };

/**
 * Validates the source form and builds the row payload.
 * `permittee_profile_id` is only sent once extra profiles exist (or the source already has one),
 * so saving keeps working before migration 064 is applied.
 */
export function buildSourcePayload(
  f: SourceFormState,
  opts: { orgId: string; hasProfiles: boolean; nowIso?: string },
): SourcePayloadResult {
  const cleanName = f.sourceName.trim();
  if (!cleanName) return { error: 'Name of Source is required.' };

  let parsedLps: number | null = null;
  if (f.grantedLps.trim()) {
    const n = Number(f.grantedLps.trim());
    if (!Number.isFinite(n) || n < 0) {
      return { error: 'Amount of Water Granted (lps) must be 0 or greater.' };
    }
    parsedLps = Math.round(n * 10000) / 10000;
  }

  return {
    error: null,
    sourceName: cleanName,
    payload: {
      organization_id: opts.orgId,
      location_id: f.locationId || null,
      source_name: cleanName,
      source_kind: f.sourceKind,
      permit_type: f.permitType,
      permit_no: f.permitNo.trim(),
      purpose: f.purpose.trim(),
      granted_lps: parsedLps,
      date_issued: f.dateIssued.trim() || null,
      source_location: f.sourceLocation.trim(),
      nwrb_tag_no: f.nwrbTagNo.trim(),
      latitude: f.latitude.trim(),
      longitude: f.longitude.trim(),
      permittee_override: f.permitteeOverride.trim() || null,
      ...(opts.hasProfiles || f.sourceProfileId ? { permittee_profile_id: f.sourceProfileId || null } : {}),
      meter_brand: f.meterBrand.trim(),
      meter_serial_no: f.meterSerial.trim(),
      meter_size: f.meterSize.trim(),
      is_meter_tested: f.isTested === 'yes' ? true : f.isTested === 'no' ? false : null,
      test_result: f.testResult.trim(),
      date_tested: f.dateTested.trim() || null,
      testing_lab: f.testingLab.trim(),
      pavia_meter_column: f.paviaCol || null,
      is_active: f.isActive,
      updated_at: opts.nowIso ?? new Date().toISOString(),
    },
  };
}
