/**
 * Pure domain logic for Turbidity (NTU) and Total Dissolved Solids — TDS (ppm / mg/L)
 * monitoring across Pump House Monitoring and Water Quality Sampling activities.
 *
 * Standards reference:
 * - Philippine National Standards for Drinking Water (PNSDW 2017, DOH AO 2017-0010):
 *   - Maximum allowable Turbidity: 5.0 NTU
 *   - Maximum allowable TDS: 600 mg/L (ppm)
 * - Pavia Plant internal filtration target defaults to 1.0 NTU (configurable in plant config).
 *
 * Intentionally free of `@/` path-alias imports so `node --test` / `tsx --test` execute it directly.
 */

import { isPaviaPlantSite } from './chemical-dosing.ts';
import { addIsoDays } from './date.ts';

export const PNSDW_MAX_TURBIDITY_NTU = 5.0;
export const PNSDW_MAX_TDS_PPM = 600;
export const DEFAULT_PAVIA_TARGET_TURBIDITY_NTU = 1.0;

export const MAX_VALID_TURBIDITY_NTU = 10_000;
export const MAX_VALID_TDS_PPM = 50_000;

export const WATER_QUALITY_ACTIVITY_TYPES: ReadonlySet<string> = new Set([
  'pump_monitoring',
  'water_sampling',
]);

const RAW_SAMPLE_POINT_RE = /(raw|intake|clarifier|settled|inlet)/i;

export interface WaterQualityFieldInputs {
  turbidityNtu?: string;
  tdsPpm?: string;
  rawTurbidityNtu?: string;
  productTurbidityNtu?: string;
  rawTdsPpm?: string;
  productTdsPpm?: string;
}

export interface ExtractedWaterQuality {
  /** Pavia Plant raw/intake water turbidity (NTU) */
  rawTurbidityNtu: number | null;
  /** Pavia Plant treated/product water turbidity (NTU) */
  productTurbidityNtu: number | null;
  /** Pavia Plant raw/intake water TDS (ppm) */
  rawTdsPpm: number | null;
  /** Pavia Plant treated/product water TDS (ppm) */
  productTdsPpm: number | null;
  /** Non-Pavia single-point turbidity (NTU) */
  siteTurbidityNtu: number | null;
  /** Non-Pavia single-point TDS (ppm) */
  siteTdsPpm: number | null;
}

export interface InlineWaterQualityWarning {
  tone: 'danger' | 'warn';
  metric: 'turbidity' | 'tds';
  message: string;
}

export interface WaterQualityComplianceAlert {
  id: string;
  tone: 'danger' | 'warn';
  metric: 'turbidity' | 'tds';
  title: string;
  detail: string;
  date: string;
  value: number;
  limit: number;
}

export interface WaterQualityTrendPoint {
  date: string;
  /** Raw/intake reading (populated for Pavia Plant dual-stage logs) */
  rawValue: number | null;
  /** Treated/product reading (Pavia) or site reading (other pumphouses/wells) */
  value: number | null;
  /** Human-readable activity source labels captured on this date */
  sourceLabels: string[];
  /** Number of readings aggregated on this date */
  sampleCount: number;
}

export interface WaterQualityMetricStats {
  latest: number | null;
  latestDate: string | null;
  latestRaw: number | null;
  avg: number | null;
  max: number | null;
  avgRaw: number | null;
  reductionPct: number | null;
  exceedanceDays: number;
}

export interface WaterQualityActivityLike {
  activity_date: string;
  activity_type: string;
  site_or_well?: string | null;
  details?: Record<string, unknown> | null;
  is_sample?: boolean | null;
}

export interface SiteWaterQualitySummary {
  isPavia: boolean;
  turbidityPoints: WaterQualityTrendPoint[];
  tdsPoints: WaterQualityTrendPoint[];
  turbidityStats: WaterQualityMetricStats;
  tdsStats: WaterQualityMetricStats;
  alerts: WaterQualityComplianceAlert[];
  totalReadings: number;
}

function roundTo(val: number, decimals: number): number {
  const pow = 10 ** decimals;
  return Math.round(val * pow) / pow;
}

function avgOrNull(nums: readonly number[], decimals = 2): number | null {
  if (nums.length === 0) return null;
  const total = nums.reduce((acc, n) => acc + n, 0);
  return roundTo(total / nums.length, decimals);
}

/**
 * Parses an optional non-negative numeric input.
 * - Returns `null` when blank/unset.
 * - Returns `NaN` when non-numeric or negative.
 * - Returns rounded finite number >= 0 otherwise.
 */
export function parseOptionalWaterQualityNum(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 0) return Number.NaN;
    return roundTo(raw, 3);
  }
  const s = String(raw).trim();
  if (!s) return null;
  const n = Number(s);
  if (!Number.isFinite(n) || n < 0) return Number.NaN;
  return roundTo(n, 3);
}

/**
 * Parses a stored JSONB numeric reading strictly as a non-negative finite number or null.
 */
export function readStoredWaterQualityNum(raw: unknown): number | null {
  const parsed = parseOptionalWaterQualityNum(raw);
  return parsed !== null && Number.isFinite(parsed) ? parsed : null;
}

/**
 * Validates optional Turbidity & TDS form strings before saving.
 * Never blocks legitimate high readings (operators must be able to record PNSDW exceedances).
 */
export function validateWaterQualityReadings(input: WaterQualityFieldInputs): string | null {
  const turbChecks: Array<[string | undefined, string]> = [
    [input.turbidityNtu, 'Turbidity (NTU)'],
    [input.rawTurbidityNtu, 'Raw Turbidity (NTU)'],
    [input.productTurbidityNtu, 'Product Turbidity (NTU)'],
  ];
  for (const [raw, label] of turbChecks) {
    const parsed = parseOptionalWaterQualityNum(raw);
    if (parsed !== null && (Number.isNaN(parsed) || parsed > MAX_VALID_TURBIDITY_NTU)) {
      return `${label} must be a valid number between 0 and ${MAX_VALID_TURBIDITY_NTU.toLocaleString('en-US')} NTU.`;
    }
  }

  const tdsChecks: Array<[string | undefined, string]> = [
    [input.tdsPpm, 'TDS (ppm)'],
    [input.rawTdsPpm, 'Raw TDS (ppm)'],
    [input.productTdsPpm, 'Product TDS (ppm)'],
  ];
  for (const [raw, label] of tdsChecks) {
    const parsed = parseOptionalWaterQualityNum(raw);
    if (parsed !== null && (Number.isNaN(parsed) || parsed > MAX_VALID_TDS_PPM)) {
      return `${label} must be a valid number between 0 and ${MAX_VALID_TDS_PPM.toLocaleString('en-US')} ppm.`;
    }
  }

  return null;
}

/**
 * Produces non-blocking inline PNSDW / Pavia target warning notes as operators type readings.
 * Only Product water (Pavia) or Site water (other pumphouses) triggers drinking-water compliance notes.
 */
export function evaluateInlineWaterQualityWarnings(input: {
  isPavia: boolean;
  turbidityNtu?: string;
  tdsPpm?: string;
  productTurbidityNtu?: string;
  productTdsPpm?: string;
  paviaTargetTurbidityNtu?: number;
}): InlineWaterQualityWarning[] {
  const warnings: InlineWaterQualityWarning[] = [];
  const targetTurb =
    typeof input.paviaTargetTurbidityNtu === 'number' &&
    Number.isFinite(input.paviaTargetTurbidityNtu) &&
    input.paviaTargetTurbidityNtu > 0
      ? input.paviaTargetTurbidityNtu
      : DEFAULT_PAVIA_TARGET_TURBIDITY_NTU;

  const turb = parseOptionalWaterQualityNum(input.isPavia ? input.productTurbidityNtu : input.turbidityNtu);
  if (turb !== null && Number.isFinite(turb)) {
    if (turb > PNSDW_MAX_TURBIDITY_NTU) {
      warnings.push({
        tone: 'danger',
        metric: 'turbidity',
        message: `${input.isPavia ? 'Product turbidity' : 'Turbidity'} (${turb.toFixed(2)} NTU) exceeds the PNSDW 2017 limit of ${PNSDW_MAX_TURBIDITY_NTU.toFixed(1)} NTU. Log this reading so compliance alerts trigger.`,
      });
    } else if (input.isPavia && turb > targetTurb) {
      warnings.push({
        tone: 'warn',
        metric: 'turbidity',
        message: `Product turbidity (${turb.toFixed(2)} NTU) is above Pavia Plant's ${targetTurb.toFixed(1)} NTU filtration target (within PNSDW ${PNSDW_MAX_TURBIDITY_NTU.toFixed(1)} NTU). Consider MMF backwash or bag-filter check.`,
      });
    }
  }

  const tds = parseOptionalWaterQualityNum(input.isPavia ? input.productTdsPpm : input.tdsPpm);
  if (tds !== null && Number.isFinite(tds) && tds > PNSDW_MAX_TDS_PPM) {
    warnings.push({
      tone: 'danger',
      metric: 'tds',
      message: `${input.isPavia ? 'Product TDS' : 'TDS'} (${tds.toFixed(0)} ppm) exceeds the PNSDW 2017 limit of ${PNSDW_MAX_TDS_PPM} ppm. Log this reading so compliance alerts trigger.`,
    });
  }

  return warnings;
}

/**
 * Extracts normalized Turbidity (NTU) & TDS (ppm) fields from a Pump House Monitoring or
 * Water Quality Sampling activity, remaining 100% backward-compatible with legacy logs
 * that only stored `turbidityNtu` (+ optional `samplePoint`).
 */
export function extractActivityWaterQuality(
  activity: Pick<WaterQualityActivityLike, 'activity_type' | 'site_or_well' | 'details'>,
): ExtractedWaterQuality {
  const empty: ExtractedWaterQuality = {
    rawTurbidityNtu: null,
    productTurbidityNtu: null,
    rawTdsPpm: null,
    productTdsPpm: null,
    siteTurbidityNtu: null,
    siteTdsPpm: null,
  };

  if (!WATER_QUALITY_ACTIVITY_TYPES.has(activity.activity_type)) {
    return empty;
  }

  const d = activity.details ?? {};
  const isPavia = isPaviaPlantSite(activity.site_or_well);
  const samplePoint = typeof d.samplePoint === 'string' ? d.samplePoint.trim() : '';
  const sampleIsRaw = samplePoint.length > 0 && RAW_SAMPLE_POINT_RE.test(samplePoint);

  const explicitRawTurb = readStoredWaterQualityNum(d.rawTurbidityNtu);
  const explicitProdTurb = readStoredWaterQualityNum(d.productTurbidityNtu);
  const singleTurb = readStoredWaterQualityNum(d.turbidityNtu);

  const explicitRawTds = readStoredWaterQualityNum(d.rawTdsPpm);
  const explicitProdTds = readStoredWaterQualityNum(d.productTdsPpm);
  const singleTds = readStoredWaterQualityNum(d.tdsPpm);

  if (isPavia) {
    let rawTurb = explicitRawTurb;
    let prodTurb = explicitProdTurb;
    if (singleTurb !== null) {
      if (sampleIsRaw && rawTurb === null) rawTurb = singleTurb;
      else if (!sampleIsRaw && prodTurb === null) prodTurb = singleTurb;
    }

    let rawTds = explicitRawTds;
    let prodTds = explicitProdTds;
    if (singleTds !== null) {
      if (sampleIsRaw && rawTds === null) rawTds = singleTds;
      else if (!sampleIsRaw && prodTds === null) prodTds = singleTds;
    }

    return {
      rawTurbidityNtu: rawTurb,
      productTurbidityNtu: prodTurb,
      rawTdsPpm: rawTds,
      productTdsPpm: prodTds,
      siteTurbidityNtu: prodTurb,
      siteTdsPpm: prodTds,
    };
  }

  return {
    rawTurbidityNtu: null,
    productTurbidityNtu: null,
    rawTdsPpm: null,
    productTdsPpm: null,
    siteTurbidityNtu: singleTurb ?? explicitProdTurb,
    siteTdsPpm: singleTds ?? explicitProdTds,
  };
}

/**
 * Computes % reduction from Raw water to Product water (e.g. 96.4% turbidity removal).
 * Returns null if raw is missing or <= 0, or if product is missing.
 */
export function computeReductionPct(rawVal: number | null, productVal: number | null): number | null {
  if (rawVal === null || productVal === null || !Number.isFinite(rawVal) || !Number.isFinite(productVal)) {
    return null;
  }
  if (rawVal <= 0) return null;
  return roundTo(((rawVal - productVal) / rawVal) * 100, 1);
}

/**
 * Evaluates PNSDW 2017 & Pavia Plant filtration-target alerts from the latest Product (Pavia)
 * or Site (other pumphouses) readings. Never fires drinking-water alerts on Raw intake values.
 */
export function evaluateWaterQualityComplianceAlerts(params: {
  isPavia: boolean;
  siteLabel?: string;
  latestTurbidity: { date: string; value: number } | null;
  latestTds: { date: string; value: number } | null;
  paviaTargetTurbidityNtu?: number;
}): WaterQualityComplianceAlert[] {
  const { isPavia, latestTurbidity, latestTds } = params;
  const sitePrefix = isPavia ? 'Product' : params.siteLabel ? `${params.siteLabel}` : 'Site';
  const targetTurb =
    typeof params.paviaTargetTurbidityNtu === 'number' &&
    Number.isFinite(params.paviaTargetTurbidityNtu) &&
    params.paviaTargetTurbidityNtu > 0
      ? params.paviaTargetTurbidityNtu
      : DEFAULT_PAVIA_TARGET_TURBIDITY_NTU;

  const alerts: WaterQualityComplianceAlert[] = [];

  if (latestTurbidity && Number.isFinite(latestTurbidity.value)) {
    if (latestTurbidity.value > PNSDW_MAX_TURBIDITY_NTU) {
      alerts.push({
        id: 'high-turbidity',
        tone: 'danger',
        metric: 'turbidity',
        date: latestTurbidity.date,
        value: latestTurbidity.value,
        limit: PNSDW_MAX_TURBIDITY_NTU,
        title: `${sitePrefix} turbidity ${latestTurbidity.value.toFixed(2)} NTU exceeds PNSDW limit (${PNSDW_MAX_TURBIDITY_NTU.toFixed(1)} NTU)`,
        detail: isPavia
          ? `Logged on ${latestTurbidity.date}. Immediate MMF backwash, coagulant jar-test check, and 5 µm Bag Filter inspection required.`
          : `Logged on ${latestTurbidity.date}. Inspect source well, flushing line, and filtration media for sediment carry-over.`,
      });
    } else if (isPavia && latestTurbidity.value > targetTurb) {
      alerts.push({
        id: 'high-turbidity',
        tone: 'warn',
        metric: 'turbidity',
        date: latestTurbidity.date,
        value: latestTurbidity.value,
        limit: targetTurb,
        title: `Product turbidity ${latestTurbidity.value.toFixed(2)} NTU exceeds plant target (${targetTurb.toFixed(1)} NTU)`,
        detail: `Logged on ${latestTurbidity.date} (within PNSDW ${PNSDW_MAX_TURBIDITY_NTU.toFixed(1)} NTU limit). Trigger MMF backwash or inspect 5 µm Bag Filters.`,
      });
    }
  }

  if (latestTds && Number.isFinite(latestTds.value) && latestTds.value > PNSDW_MAX_TDS_PPM) {
    alerts.push({
      id: 'high-tds',
      tone: 'danger',
      metric: 'tds',
      date: latestTds.date,
      value: latestTds.value,
      limit: PNSDW_MAX_TDS_PPM,
      title: `${sitePrefix} TDS ${latestTds.value.toFixed(0)} ppm exceeds PNSDW limit (${PNSDW_MAX_TDS_PPM} ppm)`,
      detail: isPavia
        ? `Logged on ${latestTds.date}. Verify raw-water mineral load, chemical dosing balance, and conduct confirmatory laboratory check.`
        : `Logged on ${latestTds.date}. Check groundwater salinity/mineral intrusion and verify conductivity/TDS meter calibration.`,
    });
  }

  return alerts;
}

function sourceLabelForActivity(activityType: string): string {
  if (activityType === 'pump_monitoring') return 'Pump Monitoring';
  if (activityType === 'water_sampling') return 'Water Sampling';
  return activityType;
}

function buildStatsFromPoints(
  points: readonly WaterQualityTrendPoint[],
  pnsdwLimit: number,
  decimals: number,
): WaterQualityMetricStats {
  const values = points.map((p) => p.value).filter((v): v is number => v !== null);
  const rawValues = points.map((p) => p.rawValue).filter((v): v is number => v !== null);
  const latestPoint = [...points].reverse().find((p) => p.value !== null) ?? null;
  const latestRawPoint = [...points].reverse().find((p) => p.rawValue !== null) ?? null;

  const avg = avgOrNull(values, decimals);
  const avgRaw = avgOrNull(rawValues, decimals);
  const max = values.length > 0 ? roundTo(Math.max(...values), decimals) : null;
  const exceedanceDays = values.filter((v) => v > pnsdwLimit).length;

  return {
    latest: latestPoint?.value ?? null,
    latestDate: latestPoint?.date ?? null,
    latestRaw: latestPoint?.rawValue ?? latestRawPoint?.rawValue ?? null,
    avg,
    max,
    avgRaw,
    reductionPct: computeReductionPct(avgRaw, avg),
    exceedanceDays,
  };
}

/**
 * Aggregates chronological daily Turbidity (NTU) and TDS (ppm) series, summary statistics,
 * and PNSDW compliance alerts for any facility Site Detail view.
 *
 * Aggregation safety rule:
 * - Product / Site values use daily maximum (worst-case) so brief compliance spikes are never averaged away.
 * - Raw intake values (Pavia) use daily average to represent source-water load cleanly.
 */
export function buildSiteWaterQualitySummary(params: {
  siteName: string;
  activities: readonly WaterQualityActivityLike[];
  maxDays?: number | null;
  today?: string;
  paviaTargetTurbidityNtu?: number;
}): SiteWaterQualitySummary {
  const { siteName, activities, maxDays = null, today, paviaTargetTurbidityNtu } = params;
  const isPavia = isPaviaPlantSite(siteName);
  const minDate =
    maxDays && maxDays > 0 && today && /^\d{4}-\d{2}-\d{2}$/.test(today)
      ? addIsoDays(today, -(maxDays - 1))
      : null;

  interface DayBucket {
    rawTurb: number[];
    valTurb: number[];
    rawTds: number[];
    valTds: number[];
    turbSources: Set<string>;
    tdsSources: Set<string>;
    turbCount: number;
    tdsCount: number;
  }

  const byDate = new Map<string, DayBucket>();
  let totalReadings = 0;

  for (const act of activities) {
    if (act.is_sample === true) continue;
    if (!WATER_QUALITY_ACTIVITY_TYPES.has(act.activity_type)) continue;
    if (!act.activity_date) continue;
    if (minDate && act.activity_date < minDate) continue;

    // Normalize using the site's own context (Pavia vs non-Pavia) even if a sub-unit logged under it.
    const extracted = extractActivityWaterQuality({
      activity_type: act.activity_type,
      site_or_well: isPavia ? siteName : act.site_or_well ?? siteName,
      details: act.details,
    });

    const rawTurb = isPavia ? extracted.rawTurbidityNtu : null;
    const valTurb = isPavia ? extracted.productTurbidityNtu : extracted.siteTurbidityNtu;
    const rawTds = isPavia ? extracted.rawTdsPpm : null;
    const valTds = isPavia ? extracted.productTdsPpm : extracted.siteTdsPpm;

    const hasTurb = rawTurb !== null || valTurb !== null;
    const hasTds = rawTds !== null || valTds !== null;
    if (!hasTurb && !hasTds) continue;

    totalReadings += 1;
    const bucket = byDate.get(act.activity_date) ?? {
      rawTurb: [],
      valTurb: [],
      rawTds: [],
      valTds: [],
      turbSources: new Set<string>(),
      tdsSources: new Set<string>(),
      turbCount: 0,
      tdsCount: 0,
    };

    const srcLabel = sourceLabelForActivity(act.activity_type);
    if (hasTurb) {
      if (rawTurb !== null) bucket.rawTurb.push(rawTurb);
      if (valTurb !== null) bucket.valTurb.push(valTurb);
      bucket.turbSources.add(srcLabel);
      bucket.turbCount += 1;
    }
    if (hasTds) {
      if (rawTds !== null) bucket.rawTds.push(rawTds);
      if (valTds !== null) bucket.valTds.push(valTds);
      bucket.tdsSources.add(srcLabel);
      bucket.tdsCount += 1;
    }
    byDate.set(act.activity_date, bucket);
  }

  const sortedDates = [...byDate.keys()].sort((a, b) => a.localeCompare(b));
  const turbidityPoints: WaterQualityTrendPoint[] = [];
  const tdsPoints: WaterQualityTrendPoint[] = [];

  for (const date of sortedDates) {
    const b = byDate.get(date)!;
    if (b.turbCount > 0) {
      turbidityPoints.push({
        date,
        rawValue: avgOrNull(b.rawTurb, 2),
        value: b.valTurb.length > 0 ? roundTo(Math.max(...b.valTurb), 2) : null,
        sourceLabels: [...b.turbSources],
        sampleCount: b.turbCount,
      });
    }
    if (b.tdsCount > 0) {
      tdsPoints.push({
        date,
        rawValue: avgOrNull(b.rawTds, 0),
        value: b.valTds.length > 0 ? roundTo(Math.max(...b.valTds), 0) : null,
        sourceLabels: [...b.tdsSources],
        sampleCount: b.tdsCount,
      });
    }
  }

  const turbidityStats = buildStatsFromPoints(turbidityPoints, PNSDW_MAX_TURBIDITY_NTU, 2);
  const tdsStats = buildStatsFromPoints(tdsPoints, PNSDW_MAX_TDS_PPM, 0);

  const alerts = evaluateWaterQualityComplianceAlerts({
    isPavia,
    siteLabel: siteName,
    latestTurbidity:
      turbidityStats.latest !== null && turbidityStats.latestDate
        ? { date: turbidityStats.latestDate, value: turbidityStats.latest }
        : null,
    latestTds:
      tdsStats.latest !== null && tdsStats.latestDate
        ? { date: tdsStats.latestDate, value: tdsStats.latest }
        : null,
    paviaTargetTurbidityNtu,
  });

  return {
    isPavia,
    turbidityPoints,
    tdsPoints,
    turbidityStats,
    tdsStats,
    alerts,
    totalReadings,
  };
}
