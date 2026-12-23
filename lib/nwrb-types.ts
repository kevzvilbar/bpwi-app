/** Pure NWRB extraction-reporting types (no runtime code). */

export type NwrbSourceKind = 'groundwater' | 'surfacewater';
export type NwrbPermitType = 'water_permit' | 'conditional_water_permit';
export type NwrbPeriodKey = 'Q1' | 'Q2' | 'Q3' | 'Q4' | 'YTD' | 'CUSTOM';
export type NwrbSubmissionStatus = 'draft' | 'prepared' | 'submitted';
export type NwrbPaviaMeterColumn = 'intake_raw_m3' | 'pre_mmf_m3' | 'distribution_m3';

export interface NwrbPermitteeProfile {
  organization_id: string;
  permittee_name: string;
  mailing_address: string;
  contact_person: string;
  email: string;
  tel_nos: string;
  mobile_nos: string;
  fax_nos: string;
  default_prepared_by_name: string;
  default_prepared_by_title: string;
  default_submitted_by_name: string;
  default_submitted_by_title: string;
  updated_at?: string | null;
}

export interface NwrbSourceRow {
  id: string;
  organization_id: string;
  location_id: string | null;
  source_name: string;
  source_kind: NwrbSourceKind;
  permit_type: NwrbPermitType;
  permit_no: string;
  purpose: string;
  granted_lps: number | null;
  date_issued: string | null;
  source_location: string;
  nwrb_tag_no: string;
  latitude: string;
  longitude: string;
  permittee_override: string | null;
  /** Extra permittee profile (migration 064). null/undefined = the organization's default profile. */
  permittee_profile_id?: string | null;
  meter_brand: string;
  meter_serial_no: string;
  meter_size: string;
  is_meter_tested: boolean | null;
  test_result: string;
  date_tested: string | null;
  testing_lab: string;
  pavia_meter_column: NwrbPaviaMeterColumn | null;
  is_active: boolean;
  sort_order: number;
}

export interface NwrbMonthlyReadingRow {
  id?: string;
  organization_id: string;
  source_id: string;
  reading_year: number;
  reading_month: number;
  reading_date: string | null;
  initial_m3: number | null;
  final_m3: number | null;
  consumption_m3: number | null;
  data_source: 'manual' | 'pavia_auto' | 'activity_log' | 'well_auto';
  activity_id?: string | null;
  photo_url?: string | null;
  notes?: string | null;
  logged_by?: string | null;
  verified_by?: string | null;
  verified_at?: string | null;
}

export interface NwrbMeterReplacementRow {
  id: string;
  organization_id: string;
  source_id: string;
  date_replaced: string;
  old_serial_no: string;
  old_final_reading_m3: number | null;
  new_serial_no: string;
  new_initial_reading_m3: number | null;
  reported_to_nwrb_at: string | null;
  notes?: string | null;
}

export interface NwrbQuarterlySubmissionRow {
  id?: string;
  organization_id: string;
  source_id: string;
  report_year: number;
  period_key: NwrbPeriodKey;
  period_start: string;
  period_end: string;
  status: NwrbSubmissionStatus;
  nwrb_ref_no?: string | null;
  submitted_date?: string | null;
  prepared_by?: string | null;
  prepared_by_name: string;
  prepared_by_title: string;
  prepared_signature_data?: string | null;
  submitted_by?: string | null;
  submitted_by_name: string;
  submitted_by_title: string;
  submitted_signature_data?: string | null;
  include_digital_signatures: boolean;
  notes?: string | null;
}

export interface PaviaDailySnapshotForNwrb {
  reading_date: string;
  intake_raw_m3: number | null;
  pre_mmf_m3: number | null;
  distribution_m3: number | null;
  meter_reset_flags?: Record<string, boolean> | null;
}

export interface NwrbResolvedPeriod {
  year: number;
  periodKey: NwrbPeriodKey;
  label: string;
  startDate: string;
  endDate: string;
  startMonthDay: string;
  startYear: string;
  endMonthDay: string;
  endYear: string;
  includedMonths: number[];
  dayCount: number;
}

export interface NwrbTwelveMonthRow {
  monthNumber: number;
  monthLabel: string;
  inSelectedPeriod: boolean;
  initialM3: number | null;
  finalM3: number | null;
  consumptionM3: number | null;
  dataSource: 'manual' | 'pavia_auto' | 'activity_log' | 'well_auto' | null;
  hasMeterReplacement: boolean;
  hasResetOrNegativeWarning: boolean;
  readingDate: string | null;
  photoUrl: string | null;
  notes: string | null;
}
