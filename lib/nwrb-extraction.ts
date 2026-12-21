/**
 * Pure domain types, period resolution, carry-forward & split-month consumption math,
 * Pavia daily reading derivation, allocation checks, 5-day meter replacement reminders,
 * and CSV export helpers for NWRB Quarterly Water Extraction Reporting
 * (NWRB-MED-21-Ro / MED FORM 2014).
 *
 * Intentionally free of `@/` path-alias imports so `node --test` executes it directly.
 */

import { csvEscape } from './csv.ts';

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

export const NWRB_MONTH_NAMES = [
  'JANUARY',
  'FEBRUARY',
  'MARCH',
  'APRIL',
  'MAY',
  'JUNE',
  'JULY',
  'AUGUST',
  'SEPTEMBER',
  'OCTOBER',
  'NOVEMBER',
  'DECEMBER',
] as const;

const MONTHS_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

export function roundNwrb(n: number, decimals = 2): number {
  const factor = 10 ** decimals;
  return Math.round(n * factor) / factor;
}

export function formatNwrbNumber(n: number | null | undefined, decimals = 2): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '';
  return n.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function daysInMonth(year: number, month1to12: number): number {
  return new Date(Date.UTC(year, month1to12, 0)).getUTCDate();
}

export function formatNwrbShortMonthDay(ymd: string): { monthDay: string; year: string } {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim());
  if (!m) return { monthDay: ymd, year: '' };
  const monthIdx = Number(m[2]) - 1;
  const abbr = MONTHS_ABBR[monthIdx] ?? m[2];
  return { monthDay: `${abbr}-${m[3]}`, year: m[1] };
}

export function formatNwrbLongDate(ymd: string | null | undefined): string {
  if (!ymd) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim());
  if (!m) return ymd;
  const monthIdx = Number(m[2]) - 1;
  const abbr = MONTHS_ABBR[monthIdx] ?? m[2];
  return `${abbr} ${Number(m[3])}, ${m[1]}`;
}

export function resolveNwrbQuarterForMonth(month1to12: number): 'Q1' | 'Q2' | 'Q3' | 'Q4' {
  if (month1to12 <= 3) return 'Q1';
  if (month1to12 <= 6) return 'Q2';
  if (month1to12 <= 9) return 'Q3';
  return 'Q4';
}

export function resolveNwrbPeriod(
  year: number,
  periodKey: NwrbPeriodKey,
  customStart?: string,
  customEnd?: string,
): NwrbResolvedPeriod {
  const safeYear = Number.isInteger(year) && year >= 2000 && year <= 2100 ? year : 2026;
  let startDate = `${safeYear}-01-01`;
  let endDate = `${safeYear}-03-31`;
  let label = `${safeYear} Q1 (Jan–Mar)`;

  if (periodKey === 'Q1') {
    startDate = `${safeYear}-01-01`;
    endDate = `${safeYear}-03-${pad2(daysInMonth(safeYear, 3))}`;
    label = `${safeYear} Q1 (Jan–Mar)`;
  } else if (periodKey === 'Q2') {
    startDate = `${safeYear}-04-01`;
    endDate = `${safeYear}-06-${pad2(daysInMonth(safeYear, 6))}`;
    label = `${safeYear} Q2 (Apr–Jun)`;
  } else if (periodKey === 'Q3') {
    startDate = `${safeYear}-07-01`;
    endDate = `${safeYear}-09-${pad2(daysInMonth(safeYear, 9))}`;
    label = `${safeYear} Q3 (Jul–Sep)`;
  } else if (periodKey === 'Q4') {
    startDate = `${safeYear}-10-01`;
    endDate = `${safeYear}-12-${pad2(daysInMonth(safeYear, 12))}`;
    label = `${safeYear} Q4 (Oct–Dec)`;
  } else if (periodKey === 'YTD') {
    startDate = `${safeYear}-01-01`;
    endDate = `${safeYear}-12-31`;
    label = `${safeYear} Full Year (Jan–Dec)`;
  } else {
    const validStart = customStart && /^\d{4}-\d{2}-\d{2}$/.test(customStart) ? customStart : `${safeYear}-01-01`;
    const validEnd = customEnd && /^\d{4}-\d{2}-\d{2}$/.test(customEnd) ? customEnd : `${safeYear}-12-31`;
    startDate = validStart <= validEnd ? validStart : validEnd;
    endDate = validStart <= validEnd ? validEnd : validStart;
    const sFmt = formatNwrbShortMonthDay(startDate);
    const eFmt = formatNwrbShortMonthDay(endDate);
    label = `${sFmt.monthDay} ${sFmt.year} – ${eFmt.monthDay} ${eFmt.year}`;
  }

  const startParts = formatNwrbShortMonthDay(startDate);
  const endParts = formatNwrbShortMonthDay(endDate);

  const sY = Number(startDate.slice(0, 4));
  const sM = Number(startDate.slice(5, 7));
  const eY = Number(endDate.slice(0, 4));
  const eM = Number(endDate.slice(5, 7));

  const includedMonths: number[] = [];
  for (let m = 1; m <= 12; m += 1) {
    if (periodKey !== 'CUSTOM') {
      if (periodKey === 'Q1' && m >= 1 && m <= 3) includedMonths.push(m);
      else if (periodKey === 'Q2' && m >= 4 && m <= 6) includedMonths.push(m);
      else if (periodKey === 'Q3' && m >= 7 && m <= 9) includedMonths.push(m);
      else if (periodKey === 'Q4' && m >= 10 && m <= 12) includedMonths.push(m);
      else if (periodKey === 'YTD') includedMonths.push(m);
    } else {
      const ym = safeYear * 100 + m;
      const startYm = sY * 100 + sM;
      const endYm = eY * 100 + eM;
      if (ym >= startYm && ym <= endYm) includedMonths.push(m);
    }
  }

  const startMs = Date.parse(`${startDate}T00:00:00Z`);
  const endMs = Date.parse(`${endDate}T00:00:00Z`);
  const dayCount =
    Number.isFinite(startMs) && Number.isFinite(endMs) && endMs >= startMs
      ? Math.floor((endMs - startMs) / 86_400_000) + 1
      : 0;

  return {
    year: safeYear,
    periodKey,
    label,
    startDate,
    endDate,
    startMonthDay: startParts.monthDay,
    startYear: startParts.year,
    endMonthDay: endParts.monthDay,
    endYear: endParts.year,
    includedMonths,
    dayCount,
  };
}

/**
 * Computes monthly consumption (m³) handling:
 *  1) Mid-month meter replacement split: `(old_final - initial) + (final - new_initial)`
 *  2) Normal cumulative dial difference: `final - initial`
 *  3) Direct consumption-only entries (e.g., May `2,995.00` when initial/final are blank)
 */
export function computeMonthlyConsumption(params: {
  initialM3: number | null | undefined;
  finalM3: number | null | undefined;
  directConsumptionM3?: number | null | undefined;
  replacementsInMonth?: readonly NwrbMeterReplacementRow[];
}): { consumptionM3: number | null; hasReplacement: boolean; hasWarning: boolean } {
  const init = params.initialM3 ?? null;
  const fin = params.finalM3 ?? null;
  const direct = params.directConsumptionM3 ?? null;
  const reps = (params.replacementsInMonth ?? []).slice().sort((a, b) => a.date_replaced.localeCompare(b.date_replaced));

  if (reps.length > 0 && init !== null && fin !== null) {
    // Support single or chained replacements inside one calendar month
    const first = reps[0];
    const last = reps[reps.length - 1];
    if (first.old_final_reading_m3 !== null && last.new_initial_reading_m3 !== null) {
      let midTotal = 0;
      let valid = first.old_final_reading_m3 >= init && fin >= last.new_initial_reading_m3;
      if (valid && reps.length > 1) {
        for (let i = 1; i < reps.length; i += 1) {
          const prevRep = reps[i - 1];
          const curRep = reps[i];
          if (
            curRep.old_final_reading_m3 !== null &&
            prevRep.new_initial_reading_m3 !== null &&
            curRep.old_final_reading_m3 >= prevRep.new_initial_reading_m3
          ) {
            midTotal += curRep.old_final_reading_m3 - prevRep.new_initial_reading_m3;
          } else {
            valid = false;
            break;
          }
        }
      }
      if (valid) {
        const total = roundNwrb((first.old_final_reading_m3 - init) + midTotal + (fin - last.new_initial_reading_m3), 2);
        return { consumptionM3: total, hasReplacement: true, hasWarning: false };
      }
      return { consumptionM3: direct, hasReplacement: true, hasWarning: true };
    }
  }

  if (init !== null && fin !== null) {
    if (fin >= init) {
      return {
        consumptionM3: roundNwrb(fin - init, 2),
        hasReplacement: reps.length > 0,
        hasWarning: false,
      };
    }
    // Dial rolled back without a replacement record — warn instead of outputting negative extraction
    return {
      consumptionM3: direct !== null && direct >= 0 ? roundNwrb(direct, 2) : null,
      hasReplacement: reps.length > 0,
      hasWarning: true,
    };
  }

  if (direct !== null && Number.isFinite(direct) && direct >= 0) {
    return {
      consumptionM3: roundNwrb(direct, 2),
      hasReplacement: reps.length > 0,
      hasWarning: false,
    };
  }

  return {
    consumptionM3: null,
    hasReplacement: reps.length > 0,
    hasWarning: false,
  };
}

/**
 * Aggregates `pavia_plant_daily_readings` into monthly Initial / Final / Consumption rows
 * for `year`, carrying December of `year - 1` as January's Initial reading and respecting
 * `meter_reset_flags[meterColumn]` on any day within the month.
 */
export function derivePaviaMonthlyReadingsFromDaily(
  dailyReadings: readonly PaviaDailySnapshotForNwrb[],
  year: number,
  meterColumn: NwrbPaviaMeterColumn = 'intake_raw_m3',
): Array<{
  readingMonth: number;
  initialM3: number | null;
  finalM3: number | null;
  consumptionM3: number | null;
  readingDate: string | null;
  hasReset: boolean;
}> {
  const sorted = dailyReadings
    .filter((r) => typeof r.reading_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.reading_date))
    .slice()
    .sort((a, b) => a.reading_date.localeCompare(b.reading_date));

  const valueOf = (r: PaviaDailySnapshotForNwrb): number | null => {
    const raw = r[meterColumn];
    return raw !== null && raw !== undefined && Number.isFinite(Number(raw)) ? Number(raw) : null;
  };

  const decPrev = sorted
    .filter((r) => r.reading_date.startsWith(`${year - 1}-12`) && valueOf(r) !== null)
    .pop();

  let runningPrevRow: PaviaDailySnapshotForNwrb | null = decPrev ?? null;
  const out: Array<{
    readingMonth: number;
    initialM3: number | null;
    finalM3: number | null;
    consumptionM3: number | null;
    readingDate: string | null;
    hasReset: boolean;
  }> = [];

  for (let m = 1; m <= 12; m += 1) {
    const ym = `${year}-${pad2(m)}`;
    const rowsInMonth = sorted.filter((r) => r.reading_date.startsWith(ym) && valueOf(r) !== null);
    if (rowsInMonth.length === 0) {
      out.push({
        readingMonth: m,
        initialM3: null,
        finalM3: null,
        consumptionM3: null,
        readingDate: null,
        hasReset: false,
      });
      continue;
    }

    const firstRow = rowsInMonth[0];
    const lastRow = rowsInMonth[rowsInMonth.length - 1];
    const initialM3 = runningPrevRow ? valueOf(runningPrevRow) : valueOf(firstRow);
    const finalM3 = valueOf(lastRow);

    let hasReset = false;
    let deltaSum = 0;
    let prevInSeq = runningPrevRow ?? firstRow;
    const startIdx = runningPrevRow ? 0 : 1;

    for (let i = startIdx; i < rowsInMonth.length; i += 1) {
      const cur = rowsInMonth[i];
      const prevVal = valueOf(prevInSeq);
      const curVal = valueOf(cur);
      const resetFlag = Boolean(cur.meter_reset_flags?.[meterColumn]);
      if (resetFlag) {
        hasReset = true;
        if (curVal !== null) deltaSum += Math.max(0, curVal);
      } else if (prevVal !== null && curVal !== null) {
        if (curVal < prevVal) {
          hasReset = true;
        } else {
          deltaSum += curVal - prevVal;
        }
      }
      prevInSeq = cur;
    }

    let consumptionM3: number | null = null;
    if (hasReset) {
      consumptionM3 = roundNwrb(deltaSum, 2);
    } else if (initialM3 !== null && finalM3 !== null && finalM3 >= initialM3) {
      consumptionM3 = roundNwrb(finalM3 - initialM3, 2);
    }

    out.push({
      readingMonth: m,
      initialM3: initialM3 !== null ? roundNwrb(initialM3, 2) : null,
      finalM3: finalM3 !== null ? roundNwrb(finalM3, 2) : null,
      consumptionM3,
      readingDate: lastRow.reading_date,
      hasReset,
    });

    runningPrevRow = lastRow;
  }

  return out;
}

/**
 * Builds all 12 rows (`JANUARY`–`DECEMBER`) for an NWRB source & period,
 * carrying forward prior month's `final_m3` (including prior Dec for Jan) whenever `initial_m3` is null.
 */
export function buildNwrbTwelveMonthRows(params: {
  sourceId: string;
  year: number;
  includedMonths: readonly number[];
  readings: readonly NwrbMonthlyReadingRow[];
  replacements?: readonly NwrbMeterReplacementRow[];
  priorDecFinalM3?: number | null;
  onlyIncludePeriodValues?: boolean;
}): NwrbTwelveMonthRow[] {
  const includedSet = new Set(params.includedMonths);
  const byMonth = new Map<number, NwrbMonthlyReadingRow>();
  for (const r of params.readings) {
    if (r.source_id === params.sourceId && r.reading_year === params.year) {
      byMonth.set(r.reading_month, r);
    }
  }

  const repsByMonth = new Map<number, NwrbMeterReplacementRow[]>();
  for (const rep of params.replacements ?? []) {
    if (rep.source_id !== params.sourceId) continue;
    if (!rep.date_replaced.startsWith(`${params.year}-`)) continue;
    const mNum = Number(rep.date_replaced.slice(5, 7));
    if (mNum >= 1 && mNum <= 12) {
      const list = repsByMonth.get(mNum) ?? [];
      list.push(rep);
      repsByMonth.set(mNum, list);
    }
  }

  let carryFinal: number | null = params.priorDecFinalM3 ?? null;
  const rows: NwrbTwelveMonthRow[] = [];

  for (let m = 1; m <= 12; m += 1) {
    const rec = byMonth.get(m);
    const reps = repsByMonth.get(m) ?? [];
    const inPeriod = includedSet.has(m);

    const rawInitial = rec?.initial_m3 ?? null;
    const effectiveInitial = rawInitial !== null ? rawInitial : rec?.final_m3 != null ? carryFinal : null;
    const finalM3 = rec?.final_m3 ?? null;

    const computed = computeMonthlyConsumption({
      initialM3: effectiveInitial,
      finalM3,
      directConsumptionM3: rec?.consumption_m3 ?? null,
      replacementsInMonth: reps,
    });

    if (finalM3 !== null) {
      carryFinal = finalM3;
    }

    const maskOutside = Boolean(params.onlyIncludePeriodValues && !inPeriod);

    rows.push({
      monthNumber: m,
      monthLabel: NWRB_MONTH_NAMES[m - 1],
      inSelectedPeriod: inPeriod,
      initialM3: maskOutside ? null : effectiveInitial,
      finalM3: maskOutside ? null : finalM3,
      consumptionM3: maskOutside ? null : computed.consumptionM3,
      dataSource: rec?.data_source ?? null,
      hasMeterReplacement: reps.length > 0,
      hasResetOrNegativeWarning: computed.hasWarning,
      readingDate: rec?.reading_date ?? null,
      photoUrl: rec?.photo_url ?? null,
      notes: rec?.notes ?? null,
    });
  }

  return rows;
}

/** Max allowed extraction volume (m³) for `granted_lps` over `dayCount` days: `(lps / 1000) * 86400 * days`. */
export function computeGrantedPeriodVolumeM3(
  grantedLps: number | null | undefined,
  dayCount: number,
): number | null {
  if (grantedLps === null || grantedLps === undefined || !Number.isFinite(grantedLps) || grantedLps <= 0) {
    return null;
  }
  if (dayCount <= 0) return null;
  return roundNwrb((grantedLps / 1000) * 86_400 * dayCount, 2);
}

export function computeGrantUtilizationPct(
  totalExtractedM3: number,
  grantedVolumeM3: number | null,
): number | null {
  if (grantedVolumeM3 === null || grantedVolumeM3 <= 0) return null;
  return roundNwrb((totalExtractedM3 / grantedVolumeM3) * 100, 1);
}

/**
 * NOTE #2 on MED FORM 2014:
 * Any replacement of production meter must be reported to NWRB within 5 days.
 */
export function evaluateMeterReplacementNotice(
  replacement: Pick<NwrbMeterReplacementRow, 'date_replaced' | 'reported_to_nwrb_at'>,
  todayYmd: string,
): { status: 'reported' | 'due_soon' | 'overdue'; daysElapsed: number; daysRemaining: number } {
  if (replacement.reported_to_nwrb_at) {
    return { status: 'reported', daysElapsed: 0, daysRemaining: 0 };
  }
  const repMs = Date.parse(`${replacement.date_replaced}T00:00:00Z`);
  const todayMs = Date.parse(`${todayYmd}T00:00:00Z`);
  const elapsed = Number.isFinite(repMs) && Number.isFinite(todayMs) ? Math.floor((todayMs - repMs) / 86_400_000) : 0;
  const remaining = 5 - elapsed;
  return {
    status: elapsed > 5 ? 'overdue' : 'due_soon',
    daysElapsed: Math.max(0, elapsed),
    daysRemaining: remaining,
  };
}

export function isMissingNwrbSchemaError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  if (err.code === '42P01' || err.code === 'PGRST205') return true;
  return /nwrb_(permittee_profile|sources|monthly_readings|meter_replacements|quarterly_submissions)/i.test(
    err.message ?? '',
  );
}

export interface NwrbCsvSourceBundle {
  source: NwrbSourceRow;
  rows: readonly NwrbTwelveMonthRow[];
  submission?: NwrbQuarterlySubmissionRow | null;
}

export function buildNwrbQuarterCsv(
  period: NwrbResolvedPeriod,
  bundles: readonly NwrbCsvSourceBundle[],
): string {
  const headers = [
    'Period',
    'Period Start',
    'Period End',
    'Source Name',
    'Source Kind',
    'Permit Type',
    'Permit No',
    'NWRB Tag No',
    'Granted LPS',
    'Granted Period Max (m3)',
    'Meter Serial No',
    'Month',
    'Initial Reading (m3)',
    'Final Reading (m3)',
    'Consumption (m3)',
    'Data Source',
    'Submission Status',
  ];

  const csvRows: string[][] = [headers];
  const grantedM3Cache = new Map<string, number | null>();

  for (const b of bundles) {
    const grantedMax = computeGrantedPeriodVolumeM3(b.source.granted_lps, period.dayCount);
    grantedM3Cache.set(b.source.id, grantedMax);
    for (const r of b.rows) {
      if (!r.inSelectedPeriod && r.consumptionM3 === null && r.finalM3 === null) continue;
      csvRows.push([
        period.label,
        period.startDate,
        period.endDate,
        b.source.source_name,
        b.source.source_kind,
        b.source.permit_type,
        b.source.permit_no || '',
        b.source.nwrb_tag_no || '',
        b.source.granted_lps !== null ? String(b.source.granted_lps) : '',
        grantedMax !== null ? grantedMax.toFixed(2) : '',
        b.source.meter_serial_no || '',
        r.monthLabel,
        r.initialM3 !== null ? r.initialM3.toFixed(2) : '',
        r.finalM3 !== null ? r.finalM3.toFixed(2) : '',
        r.consumptionM3 !== null ? r.consumptionM3.toFixed(2) : '',
        r.dataSource ?? '',
        b.submission?.status ?? 'draft',
      ]);
    }
  }

  return csvRows.map((row) => row.map(csvEscape).join(',')).join('\n');
}
