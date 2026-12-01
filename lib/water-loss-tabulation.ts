/**
 * Pure Backwash & Line Flushing water loss extraction, grouping by location,
 * date range helpers, and CSV export.
 *
 * Intentionally free of `@/` path-alias imports so `node --test` executes it directly.
 */

import { csvEscape } from './csv.ts';
import {
  computeBackwashVolume,
  formatBackwashVolumeModeLabel,
  hydrateBackwashFlowUnit,
  hydrateBackwashVolumeMode,
} from './backwash-volume.ts';
import { hydrateFlushingSummaryFromDetails } from './flushing-volume.ts';
import { normalizeLocationKey } from './pm-locations.ts';

export type WaterLossActivityType = 'backwash' | 'flushing';
export type WaterLossTypeFilter = 'all' | WaterLossActivityType;
export type WaterLossStatusFilter = 'all' | 'verified' | 'unverified';

export interface WaterLossRawRow {
  id: string;
  activity_date: string;
  activity_type: string;
  status: string;
  area_code_id: string | null;
  site_or_well: string | null;
  lead_operator_id: string | null;
  crew_operator_ids?: string[] | null;
  verified_by?: string | null;
  started_at?: string | null;
  completed_at?: string | null;
  details: Record<string, unknown> | null;
  is_sample?: boolean | null;
}

export interface WaterLossExtractedVolume {
  volumeM3: number | null;
  methodLabel: string;
  basisDetail: string;
  durationMin: number | null;
}

export interface WaterLossEntry {
  id: string;
  activityDate: string;
  activityType: WaterLossActivityType;
  typeLabel: 'Backwash' | 'Flushing';
  status: string;
  verifiedByName: string | null;
  areaCode: string;
  areaName: string | null;
  location: string;
  locationKey: string;
  leadOperatorName: string;
  methodLabel: string;
  basisDetail: string;
  durationMin: number | null;
  volumeM3: number | null;
}

export interface WaterLossLocationRow {
  locationKey: string;
  location: string;
  areaCodes: string[];
  backwashRuns: number;
  backwashVolumeM3: number;
  flushingRuns: number;
  flushingVolumeM3: number;
  totalRuns: number;
  totalVolumeM3: number;
  missingVolumeRuns: number;
  sharePct: number;
}

export interface WaterLossTotals {
  backwashRuns: number;
  backwashVolumeM3: number;
  flushingRuns: number;
  flushingVolumeM3: number;
  totalRuns: number;
  totalVolumeM3: number;
  missingVolumeRuns: number;
  locationCount: number;
}

export interface WaterLossTabulation {
  entries: WaterLossEntry[];
  byLocation: WaterLossLocationRow[];
  totals: WaterLossTotals;
}

export function roundM3(n: number): number {
  return Math.round(n * 100) / 100;
}

function posFiniteNum(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? v : null;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v.trim());
    return Number.isFinite(n) && n >= 0 ? n : null;
  }
  return null;
}

/** Converts `YYYY-MM` to `{ from: 'YYYY-MM-01', to: 'YYYY-MM-DD' }`. */
export function monthToDateRange(ym: string): { from: string; to: string } {
  const m = /^(\d{4})-(\d{2})$/.exec(ym.trim());
  if (!m) {
    return { from: ym, to: ym };
  }
  const year = Number(m[1]);
  const month = Number(m[2]);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const mm = String(month).padStart(2, '0');
  const dd = String(lastDay).padStart(2, '0');
  return {
    from: `${year}-${mm}-01`,
    to: `${year}-${mm}-${dd}`,
  };
}

/** Shifts a `YYYY-MM` string by `delta` months (positive or negative). */
export function shiftMonth(ym: string, delta: number): string {
  const m = /^(\d{4})-(\d{2})$/.exec(ym.trim());
  if (!m) return ym;
  const year = Number(m[1]);
  const monthIdx = Number(m[2]) - 1 + delta;
  const d = new Date(Date.UTC(year, monthIdx, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function calcDurationFromTimestamps(startedAt?: string | null, completedAt?: string | null): number | null {
  if (!startedAt || !completedAt) return null;
  const s = new Date(startedAt).getTime();
  const e = new Date(completedAt).getTime();
  if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) return null;
  const mins = Math.round(((e - s) / 60_000) * 100) / 100;
  return mins > 0 ? mins : null;
}

export function extractBackwashWaterLoss(
  details: Record<string, unknown>,
  startedAt?: string | null,
  completedAt?: string | null,
): WaterLossExtractedVolume {
  const mode = hydrateBackwashVolumeMode(details);
  const flowUnit = hydrateBackwashFlowUnit(details);
  const durationMin = posFiniteNum(details.backwashDurationMin) ?? calcDurationFromTimestamps(startedAt, completedAt);

  const computed = computeBackwashVolume({
    mode,
    meterBefore: details.backwashMeterBefore as string | number | null | undefined,
    meterAfter: details.backwashMeterAfter as string | number | null | undefined,
    pipeDiameterMm: details.backwashPipeDiameterMm as string | number | null | undefined,
    orificePressurePsi: details.backwashOrificePressurePsi as string | number | null | undefined,
    dischargeCoeff: details.backwashDischargeCoeff as string | number | null | undefined,
    containerLiters: details.backwashContainerLiters as string | number | null | undefined,
    fillSeconds: details.backwashFillSeconds as string | number | null | undefined,
    flowRate: details.backwashFlowRate as string | number | null | undefined,
    flowUnit,
    durationMin,
  });

  const storedVol = posFiniteNum(details.backwashVolumeM3);
  const volumeM3 = computed.volumeM3 !== null ? roundM3(computed.volumeM3) : storedVol !== null ? roundM3(storedVol) : null;

  return {
    volumeM3,
    methodLabel: volumeM3 !== null ? formatBackwashVolumeModeLabel(mode) : 'Not recorded',
    basisDetail: computed.formulaText ?? (storedVol !== null ? `${storedVol.toFixed(2)} m³ stored` : ''),
    durationMin,
  };
}

export function extractFlushingWaterLoss(details: Record<string, unknown>): WaterLossExtractedVolume {
  const summary = hydrateFlushingSummaryFromDetails(details);
  const volumeM3 = summary.totalVolumeM3 !== null ? roundM3(summary.totalVolumeM3) : null;

  let methodLabel = 'Not recorded';
  let basisDetail = '';

  if (summary.basis === 'mother_meter') {
    methodLabel = 'Mother Meter';
    if (summary.motherMeterInitial !== null && summary.motherMeterFinal !== null) {
      basisDetail = `${summary.motherMeterInitial} → ${summary.motherMeterFinal} m³`;
    }
  } else if (summary.basis === 'blowoff_meters') {
    methodLabel = 'Blow-Off Meters';
    basisDetail = `${summary.computedPointCount} blow-off pt${summary.computedPointCount === 1 ? '' : 's'}`;
  } else if (summary.basis === 'orifice_theoretical') {
    methodLabel = 'Torricelli Orifice Calc';
    basisDetail = `${summary.computedPointCount} blow-off pt${summary.computedPointCount === 1 ? '' : 's'}`;
  }

  return {
    volumeM3,
    methodLabel,
    basisDetail,
    durationMin: null,
  };
}

export function resolveWaterLossLocation(row: Pick<WaterLossRawRow, 'activity_type' | 'site_or_well' | 'details'>): string {
  const primary = (row.site_or_well ?? '').trim().replace(/\s+/g, ' ');
  if (primary) return primary;
  const d = row.details && typeof row.details === 'object' ? row.details : {};
  if (row.activity_type === 'backwash' && typeof d.filterUnit === 'string') {
    const fallback = d.filterUnit.trim().replace(/\s+/g, ' ');
    if (fallback) return fallback;
  }
  return 'Unspecified Location';
}

export interface BuildWaterLossTabulationOpts {
  typeFilter?: WaterLossTypeFilter;
  locationFilter?: string;
  statusFilter?: WaterLossStatusFilter;
  areaById?: Map<string, { code: string; name?: string | null }>;
  opById?: Map<string, { full_name: string }>;
  profileById?: Map<string, { full_name: string | null }>;
}

export function buildWaterLossTabulation(
  rows: readonly WaterLossRawRow[],
  opts: BuildWaterLossTabulationOpts = {},
): WaterLossTabulation {
  const typeFilter: WaterLossTypeFilter = opts.typeFilter ?? 'all';
  const statusFilter: WaterLossStatusFilter = opts.statusFilter ?? 'all';
  const rawLocFilter = (opts.locationFilter ?? '').trim();
  const locFilterKey = rawLocFilter && rawLocFilter !== 'all' ? normalizeLocationKey(rawLocFilter) : '';

  const entries: WaterLossEntry[] = [];

  for (const row of rows) {
    if (row.is_sample === true) continue;
    if (row.activity_type !== 'backwash' && row.activity_type !== 'flushing') continue;
    if (typeFilter !== 'all' && row.activity_type !== typeFilter) continue;
    if (statusFilter === 'verified' && row.status !== 'verified') continue;
    if (statusFilter === 'unverified' && row.status === 'verified') continue;

    const location = resolveWaterLossLocation(row);
    const locationKey = normalizeLocationKey(location) || 'unspecified-location';
    if (locFilterKey && locationKey !== locFilterKey) continue;

    const details = row.details && typeof row.details === 'object' ? row.details : {};
    const extracted =
      row.activity_type === 'backwash'
        ? extractBackwashWaterLoss(details, row.started_at, row.completed_at)
        : extractFlushingWaterLoss(details);

    const area = row.area_code_id ? opts.areaById?.get(row.area_code_id) : undefined;
    const leadOp = row.lead_operator_id ? opts.opById?.get(row.lead_operator_id) : undefined;
    const verifier =
      row.status === 'verified' && row.verified_by ? opts.profileById?.get(row.verified_by) : undefined;

    entries.push({
      id: row.id,
      activityDate: row.activity_date,
      activityType: row.activity_type,
      typeLabel: row.activity_type === 'backwash' ? 'Backwash' : 'Flushing',
      status: row.status,
      verifiedByName: verifier?.full_name?.trim() || null,
      areaCode: area?.code ?? '—',
      areaName: area?.name ?? null,
      location,
      locationKey,
      leadOperatorName: leadOp?.full_name ?? 'Unspecified',
      methodLabel: extracted.methodLabel,
      basisDetail: extracted.basisDetail,
      durationMin: extracted.durationMin,
      volumeM3: extracted.volumeM3,
    });
  }

  entries.sort((a, b) => {
    if (a.activityDate !== b.activityDate) return b.activityDate.localeCompare(a.activityDate);
    const locCmp = a.location.localeCompare(b.location);
    if (locCmp !== 0) return locCmp;
    return a.id.localeCompare(b.id);
  });

  const locMap = new Map<
    string,
    {
      location: string;
      areaCodes: Set<string>;
      backwashRuns: number;
      backwashVolumeM3: number;
      flushingRuns: number;
      flushingVolumeM3: number;
      totalRuns: number;
      totalVolumeM3: number;
      missingVolumeRuns: number;
    }
  >();

  let grandBackwashRuns = 0;
  let grandBackwashM3 = 0;
  let grandFlushingRuns = 0;
  let grandFlushingM3 = 0;
  let grandTotalRuns = 0;
  let grandTotalM3 = 0;
  let grandMissingRuns = 0;

  for (const e of entries) {
    let agg = locMap.get(e.locationKey);
    if (!agg) {
      agg = {
        location: e.location,
        areaCodes: new Set<string>(),
        backwashRuns: 0,
        backwashVolumeM3: 0,
        flushingRuns: 0,
        flushingVolumeM3: 0,
        totalRuns: 0,
        totalVolumeM3: 0,
        missingVolumeRuns: 0,
      };
      locMap.set(e.locationKey, agg);
    } else if (agg.location === agg.location.toLowerCase() && e.location !== e.location.toLowerCase()) {
      agg.location = e.location;
    }
    if (e.areaCode && e.areaCode !== '—') agg.areaCodes.add(e.areaCode);

    const vol = e.volumeM3 ?? 0;
    if (e.volumeM3 === null) {
      agg.missingVolumeRuns += 1;
      grandMissingRuns += 1;
    }

    agg.totalRuns += 1;
    agg.totalVolumeM3 += vol;
    grandTotalRuns += 1;
    grandTotalM3 += vol;

    if (e.activityType === 'backwash') {
      agg.backwashRuns += 1;
      agg.backwashVolumeM3 += vol;
      grandBackwashRuns += 1;
      grandBackwashM3 += vol;
    } else {
      agg.flushingRuns += 1;
      agg.flushingVolumeM3 += vol;
      grandFlushingRuns += 1;
      grandFlushingM3 += vol;
    }
  }

  const roundedGrandTotal = roundM3(grandTotalM3);
  const byLocation: WaterLossLocationRow[] = Array.from(locMap.entries()).map(([locationKey, agg]) => {
    const totalVolumeM3 = roundM3(agg.totalVolumeM3);
    const sharePct =
      roundedGrandTotal > 0 ? Math.round((totalVolumeM3 / roundedGrandTotal) * 1000) / 10 : 0;
    return {
      locationKey,
      location: agg.location,
      areaCodes: Array.from(agg.areaCodes).sort(),
      backwashRuns: agg.backwashRuns,
      backwashVolumeM3: roundM3(agg.backwashVolumeM3),
      flushingRuns: agg.flushingRuns,
      flushingVolumeM3: roundM3(agg.flushingVolumeM3),
      totalRuns: agg.totalRuns,
      totalVolumeM3,
      missingVolumeRuns: agg.missingVolumeRuns,
      sharePct,
    };
  });

  byLocation.sort(
    (a, b) => b.totalVolumeM3 - a.totalVolumeM3 || b.totalRuns - a.totalRuns || a.location.localeCompare(b.location),
  );

  return {
    entries,
    byLocation,
    totals: {
      backwashRuns: grandBackwashRuns,
      backwashVolumeM3: roundM3(grandBackwashM3),
      flushingRuns: grandFlushingRuns,
      flushingVolumeM3: roundM3(grandFlushingM3),
      totalRuns: grandTotalRuns,
      totalVolumeM3: roundedGrandTotal,
      missingVolumeRuns: grandMissingRuns,
      locationCount: byLocation.length,
    },
  };
}

export function buildWaterLossCsv(
  tabulation: WaterLossTabulation,
  meta: {
    fromDate: string;
    toDate: string;
    typeFilter: WaterLossTypeFilter;
    locationFilter: string;
    statusFilter: WaterLossStatusFilter;
  },
): string {
  const row = (cells: Array<string | number | null | undefined>) => cells.map(csvEscape).join(',');
  const lines: string[] = [
    row(['Water Loss Tabulation — Backwash & Flushing']),
    row(['Period', `${meta.fromDate} to ${meta.toDate}`]),
    row([
      'Filters',
      `Type: ${meta.typeFilter}`,
      `Location: ${meta.locationFilter || 'all'}`,
      `Status: ${meta.statusFilter}`,
    ]),
    '',
    row(['SUMMARY BY LOCATION']),
    row([
      'Location / Site',
      'Station(s)',
      'Backwash Runs',
      'Backwash Volume (m³)',
      'Flushing Runs',
      'Flushing Volume (m³)',
      'Total Runs',
      'Total Loss (m³)',
      'Share (%)',
    ]),
  ];

  for (const loc of tabulation.byLocation) {
    lines.push(
      row([
        loc.location,
        loc.areaCodes.join(' / ') || '—',
        loc.backwashRuns,
        loc.backwashVolumeM3.toFixed(2),
        loc.flushingRuns,
        loc.flushingVolumeM3.toFixed(2),
        loc.totalRuns,
        loc.totalVolumeM3.toFixed(2),
        `${loc.sharePct.toFixed(1)}%`,
      ]),
    );
  }

  lines.push(
    row([
      'GRAND TOTAL',
      `${tabulation.totals.locationCount} location(s)`,
      tabulation.totals.backwashRuns,
      tabulation.totals.backwashVolumeM3.toFixed(2),
      tabulation.totals.flushingRuns,
      tabulation.totals.flushingVolumeM3.toFixed(2),
      tabulation.totals.totalRuns,
      tabulation.totals.totalVolumeM3.toFixed(2),
      tabulation.totals.totalVolumeM3 > 0 ? '100.0%' : '0.0%',
    ]),
  );

  lines.push('');
  lines.push(row(['DETAILED BACKWASH & FLUSHING LOGS']));
  lines.push(
    row([
      'Date',
      'Activity Type',
      'Location / Site',
      'Station',
      'Lead Operator',
      'Method / Basis',
      'Formula / Details',
      'Volume (m³)',
      'Status',
      'Verified By',
    ]),
  );

  for (const e of tabulation.entries) {
    lines.push(
      row([
        e.activityDate,
        e.typeLabel,
        e.location,
        e.areaCode,
        e.leadOperatorName,
        e.methodLabel,
        e.basisDetail,
        e.volumeM3 !== null ? e.volumeM3.toFixed(2) : '',
        e.status,
        e.verifiedByName ?? '',
      ]),
    );
  }

  lines.push(
    row([
      'FILTERED TOTAL',
      '',
      `${tabulation.totals.locationCount} location(s)`,
      '',
      '',
      '',
      `${tabulation.totals.totalRuns} run(s)`,
      tabulation.totals.totalVolumeM3.toFixed(2),
      '',
      '',
    ]),
  );

  return lines.join('\n');
}
