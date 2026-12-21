import { formatTelemetryFromRegistry, mapActivityToFormColumnFromRegistry } from './activities/registry.ts';
import { DESLUDGING_ACTIVITY_TYPE } from './desludging.ts';
import type { DailyActivityRow } from './activities/types.ts';

export interface FormColumnDef {
  id: string;
  label: string;
  group: 'technical' | 'project';
}

export const TECHNICAL_COLUMNS: FormColumnDef[] = [
  { id: 'leak_repair', label: 'LEAK REPAIR', group: 'technical' },
  { id: 'leak_detection', label: 'LEAK DETECTION', group: 'technical' },
  { id: 'pm_pull_out', label: 'P&M PULL-OUT', group: 'technical' },
  { id: 'tank_cleaning', label: 'TANK CLEANING', group: 'technical' },
  { id: 'flushing', label: 'FLUSHING', group: 'technical' },
  { id: 'meter_installation', label: 'METER INSTALLATION', group: 'technical' },
  { id: 'pm_testing', label: 'P&M TESTING', group: 'technical' },
];

export const PROJECT_COLUMNS: FormColumnDef[] = [
  { id: 'disc', label: 'DISC', group: 'project' },
  { id: 'rec', label: 'REC', group: 'project' },
  { id: 'ps_mon', label: 'PS MON', group: 'project' },
  { id: 'wq_insp', label: 'WQ INSP', group: 'project' },
  { id: 'nw_insp', label: 'NW INSP', group: 'project' },
  { id: 'lp_insp', label: 'LP INSP', group: 'project' },
  { id: 'meter_test', label: 'METER TEST', group: 'project' },
];

export const ALL_FORM_COLUMNS: FormColumnDef[] = [...TECHNICAL_COLUMNS, ...PROJECT_COLUMNS];

export const FORM_CODE = 'BPEMS-F-002';
export const FORM_REV = 'Rev. 0 07/2024';
export const FORM_TITLE = 'TECHNICAL AND PROJECT ACCOMPLISHMENT REPORT';
export const FORM_FOOTER_NOTE =
  'NOTE FOR REMARKS: 1. FOR LR, NOTE IF MAINLINE (ML), SERVICE PIPE (SP), OR MSA; 2. FOR LD, NOTE ADDRESS OF LEAK/S FOUND, INITIAL ASSESSMENT IF ML, SP OR MSA; 3. FOR PULL-OUT, NOTE READING OF FM AND PG, AND PUMP AND MOTOR SPECS (NEW AND REPLACED); 4. FOR TC AND FLUSHING, NOTE READING OF FM AND PG.';

export interface AccomplishmentEntry {
  id: string;
  source_activity_id?: string | null;
  column_id: string | null; // one of ALL_FORM_COLUMNS ids, or null when using others_specify
  others_specify: string;
  location_project: string;
  location_ph: string;
  location_blk: string;
  location_lot: string;
  time_started: string; // e.g. "3:10 PM" or "15:10"
  time_finished: string;
  remarks: string;
  /**
   * The row exactly as it was generated from its log (see `entrySnapshotKey`). A row that still equals this has
   * not been hand-edited, so it can be refreshed when the log is corrected; a row that differs keeps the edit.
   */
  source_snapshot?: string | null;
}

/** Compact fingerprint of the fields a log fills in, used to tell an untouched synced row from an edited one. */
export function entrySnapshotKey(e: AccomplishmentEntry): string {
  return JSON.stringify([
    e.column_id, e.others_specify, e.location_project, e.location_ph, e.location_blk, e.location_lot,
    e.time_started, e.time_finished, e.remarks,
  ]);
}

export interface AccomplishmentReportRow {
  id: string;
  organization_id: string;
  report_date: string;
  shift_type_id: string | null;
  operator_id: string | null;
  submitted_by: string;
  assigned_head_id: string | null;
  prepared_by_name: string;
  prepared_by_title: string;
  prepared_signature_data?: string | null;
  checked_by_name: string | null;
  checked_by_title: string | null;
  checked_signature_data?: string | null;
  status: 'draft' | 'submitted' | 'checked' | 'returned';
  entries: AccomplishmentEntry[];
  summary_notes: string | null;
  head_remarks: string | null;
  submitted_at: string | null;
  checked_by: string | null;
  checked_at: string | null;
  is_sample?: boolean;
  sample_expires_at?: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * Maps an internal `daily_activities.activity_type` to the exact BPEMS-F-002
 * column checkbox or `OTHERS (SPECIFY)` code (e.g. `W.M`).
 */
export function mapActivityToFormColumn(activityType: string): {
  column_id: string | null;
  others_specify: string;
} {
  return mapActivityToFormColumnFromRegistry(activityType);
}

/**
 * Formats an ISO timestamp or `HH:MM` string into Manila 12-hour time (`h:mm AM/PM`).
 */
export function formatManilaTime12(isoOrTime: string | null | undefined): string {
  if (!isoOrTime) return '';
  const trimmed = isoOrTime.trim();
  if (/^\d{1,2}:\d{2}(\s*[AP]M)$/i.test(trimmed)) return trimmed.toUpperCase();
  const hmMatch = trimmed.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (hmMatch) {
    const hh = Number(hmMatch[1]);
    const mm = Number(hmMatch[2]);
    const period = hh >= 12 ? 'PM' : 'AM';
    const h12 = hh % 12 || 12;
    return `${h12}:${String(mm).padStart(2, '0')} ${period}`;
  }
  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) return trimmed;
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Manila',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(d);
}

/**
 * Extracts PH / Village / Site (`ph`), BLK (`blk`), and LOT (`lot`) from a free-text
 * `block_lot` or subdivision string like `"Ph 2 Blk 4 Lot 12"`, `"Village 3 Blk 1 Lot 5"`, or `"Site 4 B2 L8"`.
 */
export function parseLocationParts(blockLot: string | null | undefined): {
  ph: string;
  blk: string;
  lot: string;
} {
  const raw = (blockLot ?? '').trim();
  if (!raw) return { ph: '', blk: '', lot: '' };
  const phMatch = raw.match(/\b(?:ph(?:ase)?\.?\s*)([a-z0-9-]+)/i);
  const vilMatch = raw.match(/\b(?:vil(?:lage)?\.?\s*)([a-z0-9-]+)/i);
  const siteMatch = raw.match(/\b(?:site\.?\s*)([a-z0-9-]+)/i);
  const blkMatch = raw.match(/\b(?:block|blk|b(?=\s*\d))\.?\s*([a-z0-9-]+)/i);
  const lotMatch = raw.match(/\b(?:lot|l(?=\s*\d))\.?\s*([a-z0-9-]+)/i);
  const ph = phMatch?.[1]?.toUpperCase()
    ?? (vilMatch ? `V${vilMatch[1].toUpperCase()}` : siteMatch ? `S${siteMatch[1].toUpperCase()}` : '');
  return {
    ph,
    blk: blkMatch?.[1]?.toUpperCase() ?? '',
    lot: lotMatch?.[1]?.toUpperCase() ?? '',
  };
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Builds a concise REMARKS line from a `DailyActivityRow`'s site, readings (`details`), and `notes`.
 * Uses `formatTelemetryFromRegistry(a)` as the single source of truth across all 37 activity types
 * so logged details shown in ActivityDetailPanel are reflected in BPEMS-F-002 remarks, while
 * keeping deduplicated fallbacks for legacy snake_case / generic detail keys.
 */
export function buildActivityRemarks(a: DailyActivityRow): string {
  const parts: string[] = [];
  if (a.site_or_well) parts.push(a.site_or_well);
  const d = (a.details ?? {}) as Record<string, unknown>;
  const pick = (...keys: string[]): unknown => {
    for (const k of keys) {
      if (d[k] != null && d[k] !== '') return d[k];
    }
    return null;
  };

  const readings: string[] = [];
  const registryItems = formatTelemetryFromRegistry(a);
  if (a.activity_type === DESLUDGING_ACTIVITY_TYPE) {
    readings.push(registryItems.length > 0 ? `Desludging: ${registryItems.join(' · ')}` : 'Desludging');
  } else {
    readings.push(...registryItems);
  }

  const hasAny = (re: RegExp): boolean => readings.some((r) => re.test(r));

  const pressure = pick('pressure_psi', 'pressurePsi');
  const flow = pick('flow_lps', 'flowLps');
  const totalizer = pick('totalizer_m3', 'totalizerReading');
  const chlorine = pick('chlorine_mg_l', 'chlorineResidual');
  if (pressure !== null && !hasAny(/\bPSI\b/i)) readings.push(`PG: ${pressure} PSI`);
  if (flow !== null && !hasAny(/\bLPS\b/i)) readings.push(`Flow: ${flow} LPS`);
  if (totalizer !== null && !hasAny(/\b(Totalizer|FM|Meter):/i)) readings.push(d.wellSourceId ? `Register: ${totalizer} × ${d.meterMultiplier ?? 1}` : `FM: ${totalizer} m³`);
  if (chlorine !== null && a.activity_type !== 'chlorine_refill' && !hasAny(/Cl[2₂]:/i)) {
    readings.push(`Cl2: ${chlorine} mg/L`);
  }

  const turbidity = pick('turbidityNtu');
  const ph = pick('phLevel');
  if (turbidity !== null && !hasAny(/\bTurb(?:idity)?:/i)) readings.push(`Turbidity: ${turbidity} NTU`);
  if (ph !== null && !hasAny(/\bpH:/i)) readings.push(`pH: ${ph}`);

  const swl = pick('swlMeters');
  const pwl = pick('pwlMeters');
  const drawdown = pick('drawdownMeters');
  if (swl !== null && !hasAny(/\bSWL/i)) readings.push(`SWL: ${swl} m`);
  if (pwl !== null && !hasAny(/\bPWL/i)) readings.push(`PWL: ${pwl} m`);
  if (drawdown !== null && !hasAny(/\bDrawdown/i)) readings.push(`Drawdown: ${drawdown} m`);

  if (d.pipe_scope) readings.push(String(d.pipe_scope));
  const legacyPipeSize = pick('pipe_size');
  if (legacyPipeSize !== null && !hasAny(/\bPipe:/i)) readings.push(`Ø${legacyPipeSize}`);

  const fmBefore = pick('fm_before');
  const fmAfter = pick('fm_after');
  if (fmBefore !== null && !hasAny(/\b(Main Read|FM Before):/i)) readings.push(`FM Before: ${fmBefore}`);
  if (fmAfter !== null && !hasAny(/\b(Main Read|FM After):/i)) readings.push(`FM After: ${fmAfter}`);

  if (d.verdict) {
    const verdictStr = String(d.verdict);
    if (!hasAny(new RegExp(escapeRegExp(verdictStr), 'i'))) {
      readings.push(`${verdictStr}${d.recommendation ? ` (${d.recommendation})` : ''}`);
    }
  }

  if (readings.length) parts.push(readings.join(' · '));
  if (a.notes) parts.push(a.notes);
  return parts.join(' — ');
}

/**
 * Converts a `DailyActivityRow` into an editable `AccomplishmentEntry` matching BPEMS-F-002.
 */
export function activityToAccomplishmentEntry(
  a: DailyActivityRow,
  areaLabel?: string,
): AccomplishmentEntry {
  const mapped = mapActivityToFormColumn(a.activity_type);
  const loc = parseLocationParts(a.block_lot);
  const siteParts = !loc.ph && a.site_or_well ? parseLocationParts(a.site_or_well) : null;
  const entry: AccomplishmentEntry = {
    id: `act-${a.id}`,
    source_activity_id: a.id,
    column_id: mapped.column_id,
    others_specify: mapped.others_specify,
    location_project: a.site_or_well || areaLabel || '',
    location_ph: loc.ph || siteParts?.ph || '',
    location_blk: loc.blk,
    location_lot: loc.lot,
    time_started: formatManilaTime12(a.started_at),
    time_finished: formatManilaTime12(a.completed_at ?? a.started_at),
    remarks: buildActivityRemarks(a),
  };
  return { ...entry, source_snapshot: entrySnapshotKey(entry) };
}

export function createBlankAccomplishmentEntry(idx = 0): AccomplishmentEntry {
  return {
    id: `manual-${Date.now()}-${idx}`,
    source_activity_id: null,
    column_id: null,
    others_specify: 'W.M',
    location_project: '',
    location_ph: '',
    location_blk: '',
    location_lot: '',
    time_started: '',
    time_finished: '',
    remarks: '',
  };
}

export interface PaviaDailyReadingForReport {
  id: string;
  reading_date: string;
  reading_time: string | null;
  power_meter_kwh: number;
  intake_raw_m3: number;
  pre_mmf_m3: number;
  post_bf_product_m3: number | null;
  distribution_m3: number;
  free_water_m3: number;
  clarifier_desludging?: {
    clarifier1Runs?: number | null;
    clarifier2Runs?: number | null;
  } | null;
  logged_by?: string | null;
  logged_by_operator_id?: string | null;
  notes?: string | null;
  created_at?: string | null;
}

function fmtMeterVal(val: number | null | undefined, unit: string): string | null {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return null;
  return `${Number(val).toLocaleString('en-US', { maximumFractionDigits: 2 })} ${unit}`;
}

function paviaReadingSortIso(r: PaviaDailyReadingForReport): string {
  const t = (r.reading_time ?? '').trim();
  const hm = t.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (hm && /^\d{4}-\d{2}-\d{2}$/.test(r.reading_date)) {
    const hh = hm[1].padStart(2, '0');
    const mm = hm[2].padStart(2, '0');
    const ss = (hm[3] ?? '00').padStart(2, '0');
    const d = new Date(`${r.reading_date}T${hh}:${mm}:${ss}+08:00`);
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }
  return r.created_at ?? `${r.reading_date}T00:00:00Z`;
}

/**
 * Converts a `pavia_plant_daily_readings` record into editable BPEMS-F-002 entries:
 * 1) Daily Meter Reading under `OTHERS (PLANT METERS)`
 * 2) Separate Clarifier / Floc Desludging row under `OTHERS (W.M)` when desludge runs > 0
 */
export function paviaReadingToAccomplishmentEntries(
  r: PaviaDailyReadingForReport,
  opts?: { suppressLegacyDesludge?: boolean },
): AccomplishmentEntry[] {
  const timeLabel = formatManilaTime12(r.reading_time ?? r.created_at);
  const meterParts = [
    fmtMeterVal(r.power_meter_kwh, 'kWh') ? `Power: ${fmtMeterVal(r.power_meter_kwh, 'kWh')}` : null,
    fmtMeterVal(r.intake_raw_m3, 'm³') ? `Intake: ${fmtMeterVal(r.intake_raw_m3, 'm³')}` : null,
    fmtMeterVal(r.pre_mmf_m3, 'm³') ? `Pre-MMF: ${fmtMeterVal(r.pre_mmf_m3, 'm³')}` : null,
    r.post_bf_product_m3 != null && fmtMeterVal(r.post_bf_product_m3, 'm³')
      ? `Post-BF: ${fmtMeterVal(r.post_bf_product_m3, 'm³')}`
      : null,
    fmtMeterVal(r.distribution_m3, 'm³') ? `Dist: ${fmtMeterVal(r.distribution_m3, 'm³')}` : null,
    fmtMeterVal(r.free_water_m3, 'm³') ? `Free Water: ${fmtMeterVal(r.free_water_m3, 'm³')}` : null,
  ].filter((x): x is string => Boolean(x));

  const notesText = (r.notes ?? '').trim();
  const meterRemarks = [
    `Pavia Plant Daily Meter Reading${meterParts.length ? ` — ${meterParts.join(' · ')}` : ''}`,
    notesText || null,
  ]
    .filter(Boolean)
    .join(' — ');

  const out: AccomplishmentEntry[] = [
    {
      id: `pavia-meter-${r.id}`,
      source_activity_id: `pavia-meter-${r.id}`,
      column_id: null,
      others_specify: 'PLANT METERS',
      location_project: 'Pavia Plant',
      location_ph: '',
      location_blk: '',
      location_lot: '',
      time_started: timeLabel,
      time_finished: timeLabel,
      remarks: meterRemarks,
    },
  ];

  const c1 = Number(r.clarifier_desludging?.clarifier1Runs ?? 0);
  const c2 = Number(r.clarifier_desludging?.clarifier2Runs ?? 0);
  const hasC1 = Number.isFinite(c1) && c1 > 0;
  const hasC2 = Number.isFinite(c2) && c2 > 0;
  if (!opts?.suppressLegacyDesludge && (hasC1 || hasC2)) {
    const runParts = [
      hasC1 ? `Clarifier 1: ${c1} run(s)` : null,
      hasC2 ? `Clarifier 2: ${c2} run(s)` : null,
    ].filter((x): x is string => Boolean(x));
    out.push({
      id: `pavia-desludge-${r.id}`,
      source_activity_id: `pavia-desludge-${r.id}`,
      column_id: null,
      others_specify: 'W.M',
      location_project: 'Pavia Plant',
      location_ph: '',
      location_blk: '',
      location_lot: '',
      time_started: '',
      time_finished: '',
      remarks: `Clarifier / Floc Desludging (Daily total) — ${runParts.join(' · ')}`,
    });
  }

  return out;
}

/**
 * Merges pre-filtered `daily_activities` and `pavia_plant_daily_readings` into chronologically
 * sorted BPEMS-F-002 entries.
 */
export function buildReportEntriesFromSources(opts: {
  activities: readonly DailyActivityRow[];
  paviaReadings?: readonly PaviaDailyReadingForReport[];
  areaCodeById: ReadonlyMap<string, string>;
}): AccomplishmentEntry[] {
  const items: Array<{ sortIso: string; tieKey: string; entry: AccomplishmentEntry }> = [];
  const desludgeDates = new Set(
    opts.activities
      .filter((a) => !a.is_sample && a.activity_type === DESLUDGING_ACTIVITY_TYPE && a.activity_date)
      .map((a) => a.activity_date),
  );

  for (const a of opts.activities) {
    items.push({
      sortIso: a.started_at ?? a.completed_at ?? a.created_at ?? '',
      tieKey: `0-${a.id}`,
      entry: activityToAccomplishmentEntry(a, a.area_code_id ? opts.areaCodeById.get(a.area_code_id) : undefined),
    });
  }

  for (const r of opts.paviaReadings ?? []) {
    const sortIso = paviaReadingSortIso(r);
    const converted = paviaReadingToAccomplishmentEntries(r, {
      suppressLegacyDesludge: desludgeDates.has(r.reading_date),
    });
    converted.forEach((entry, idx) => {
      items.push({
        sortIso,
        tieKey: `1-${r.id}-${idx}`,
        entry,
      });
    });
  }

  items.sort((a, b) => a.sortIso.localeCompare(b.sortIso) || a.tieKey.localeCompare(b.tieKey));
  return items.map((x) => x.entry);
}

/**
 * Filters non-sample activities (as Lead Operator or tagged Crew) and Pavia Plant daily
 * readings (by `logged_by_operator_id`) for a specific operator, sorts chronologically,
 * and converts them to editable BPEMS-F-002 entries.
 */
export function buildEmployeeAccomplishmentEntries(
  activities: readonly DailyActivityRow[],
  operatorId: string,
  areaCodeById: ReadonlyMap<string, string>,
  paviaReadings: readonly PaviaDailyReadingForReport[] = [],
): AccomplishmentEntry[] {
  if (!operatorId) return [];
  const filteredActs = activities.filter(
    (a) =>
      !a.is_sample &&
      (a.lead_operator_id === operatorId || (a.crew_operator_ids ?? []).includes(operatorId)),
  );
  const filteredPavia = paviaReadings.filter((r) => r.logged_by_operator_id === operatorId);
  return buildReportEntriesFromSources({
    activities: filteredActs,
    paviaReadings: filteredPavia,
    areaCodeById,
  });
}
