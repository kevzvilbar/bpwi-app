/**
 * Pure domain helpers for Pavia Plant persistent meter remarks (`pavia_meter_remarks`).
 *
 * Remarks are confirmed exclusively by Heads (`manager`) and `admin`. Once confirmed on an
 * operating date, an open remark stays visible on subsequent days until it is resolved
 * manually, by logging a real `plant_meter_repair` activity, or by saving a daily reading
 * with `meter_reset_flags[meterKey].replaced === true`.
 *
 * Intentionally free of `@/` alias imports so `node --test` executes it directly.
 */

import {
  DEFAULT_PAVIA_METER_LABELS,
  getActiveCustomMeters,
  resolvePaviaMeterLabel,
  type PaviaMeterFlagKind,
  type PaviaMeterKey,
  type PaviaPlantConfigRow,
} from './pavia-plant-ops.ts';

export type PaviaMeterRemarkStatus = 'stuck' | 'damaged' | 'reading_error' | 'no_flow';
export type PaviaMeterRemarkResolvedVia = 'manual' | 'plant_meter_repair' | 'meter_replacement';

export interface PaviaMeterRemarkRow {
  id: string;
  organization_id: string;
  meter_key: string;
  remark_date: string;
  status: PaviaMeterRemarkStatus;
  note: string | null;
  confirmed_by: string | null;
  confirmed_at: string;
  resolved_at: string | null;
  /** First operating day the remark no longer applies to (migration 075). */
  resolved_on?: string | null;
  resolved_by: string | null;
  resolved_via: PaviaMeterRemarkResolvedVia | null;
  resolved_activity_id: string | null;
  resolved_reading_id: string | null;
  resolution_note: string | null;
  created_at: string;
  updated_at: string;
}

export interface PaviaMeterRemarkStatusOption {
  value: PaviaMeterRemarkStatus;
  label: string;
  description: string;
  repairable: boolean;
}

export const PAVIA_METER_REMARK_STATUS_OPTIONS: readonly PaviaMeterRemarkStatusOption[] = [
  {
    value: 'stuck',
    label: 'Stuck',
    description: 'Register or impeller stopped advancing while flow is present. Needs repair or replacement.',
    repairable: true,
  },
  {
    value: 'damaged',
    label: 'Damaged',
    description: 'Physical damage, leaking housing, or broken display/sensor. Needs repair or replacement.',
    repairable: true,
  },
  {
    value: 'reading_error',
    label: 'Reading error',
    description: 'Typo, misread digit, or transcription mistake on the reading sheet.',
    repairable: false,
  },
  {
    value: 'no_flow',
    label: 'No flow',
    description: 'Line was isolated, bypassed, or shut down so zero volume is expected.',
    repairable: false,
  },
] as const;

export const PAVIA_METER_REMARK_STATUS_LABELS: Record<PaviaMeterRemarkStatus, string> = {
  stuck: 'Stuck',
  damaged: 'Damaged',
  reading_error: 'Reading error',
  no_flow: 'No flow',
};

export const PAVIA_METER_REMARK_RESOLVED_VIA_LABELS: Record<PaviaMeterRemarkResolvedVia, string> = {
  manual: 'Resolved by Head/Admin',
  plant_meter_repair: 'Resolved by Plant Meter Repair',
  meter_replacement: 'Resolved by Meter Replacement',
};

export const BUILT_IN_PAVIA_METER_KEYS: readonly PaviaMeterKey[] = [
  'intake_raw_m3',
  'pre_mmf_m3',
  'post_bf_product_m3',
  'distribution_m3',
  'belcy_commercial_m3',
  'free_water_m3',
  'power_meter_kwh',
];

export interface PaviaMeterOption {
  key: string;
  label: string;
  shortLabel: string;
  unit: string;
}

export function isPaviaMeterRemarkStatus(value: unknown): value is PaviaMeterRemarkStatus {
  return value === 'stuck' || value === 'damaged' || value === 'reading_error' || value === 'no_flow';
}

export function isRepairableRemarkStatus(status: PaviaMeterRemarkStatus): boolean {
  return status === 'stuck' || status === 'damaged';
}

export function suggestedRemarkStatusForFlag(kind: PaviaMeterFlagKind): PaviaMeterRemarkStatus {
  return kind === 'stuck' ? 'stuck' : 'reading_error';
}

/**
 * First operating day a resolved remark stops applying to, or null while it is open. Rows without `resolved_on`
 * (migration 075 not applied) use the Manila calendar date of `resolved_at`.
 */
function remarkEndDate(remark: Pick<PaviaMeterRemarkRow, 'resolved_at' | 'resolved_on'>): string | null {
  if (!remark.resolved_at) return null;
  if (remark.resolved_on) return remark.resolved_on;
  return new Date(Date.parse(remark.resolved_at) + 8 * 3_600_000).toISOString().slice(0, 10);
}

/**
 * Returns true when a remark applies to the operating date (`YYYY-MM-DD`): from `remark_date` onwards, up to
 * the day it was resolved. Resolved remarks stay on past days, so those days are not flagged again.
 */
export function isRemarkActiveOnDate(
  remark: Pick<PaviaMeterRemarkRow, 'remark_date' | 'resolved_at' | 'resolved_on'>,
  isoDate: string,
): boolean {
  if (!remark.remark_date || !isoDate || remark.remark_date > isoDate) return false;
  const end = remarkEndDate(remark);
  return end === null || isoDate < end;
}

/** Map of currently open remarks indexed by `meter_key` (at most one per meter by DB constraint). */
export function getOpenRemarksByMeter(
  remarks: readonly PaviaMeterRemarkRow[],
): Map<string, PaviaMeterRemarkRow> {
  const map = new Map<string, PaviaMeterRemarkRow>();
  for (const r of remarks) {
    if (r.resolved_at) continue;
    const prev = map.get(r.meter_key);
    if (!prev || r.remark_date > prev.remark_date || r.created_at > prev.created_at) {
      map.set(r.meter_key, r);
    }
  }
  return map;
}

/** Open Stuck or Damaged remarks by meter key: those meters have no trustworthy reading. */
export function getBrokenMeterRemarks(remarks: readonly PaviaMeterRemarkRow[]): Map<string, PaviaMeterRemarkRow> {
  const broken = new Map<string, PaviaMeterRemarkRow>();
  for (const [key, remark] of getOpenRemarksByMeter(remarks)) {
    if (isRepairableRemarkStatus(remark.status)) broken.set(key, remark);
  }
  return broken;
}

/** Remarks that apply to a specific operating day, at most one per meter (the latest start wins). */
export function getActiveRemarksForDate(
  remarks: readonly PaviaMeterRemarkRow[],
  isoDate: string,
): PaviaMeterRemarkRow[] {
  const byMeter = new Map<string, PaviaMeterRemarkRow>();
  for (const r of remarks) {
    const prev = byMeter.get(r.meter_key);
    if (isRemarkActiveOnDate(r, isoDate) && (!prev || r.remark_date > prev.remark_date)) byMeter.set(r.meter_key, r);
  }
  return [...byMeter.values()].sort((a, b) => a.meter_key.localeCompare(b.meter_key));
}

export function isMissingPaviaRemarksTableError(
  err: { code?: string; message?: string } | null | undefined,
): boolean {
  if (!err) return false;
  const text = `${err.code ?? ''} ${err.message ?? ''}`;
  if (/42703|PGRST204|column\s+.*does not exist/i.test(text)) return false;
  return /42P01|PGRST205|relation\s+"[^"]*pavia_meter_remarks"\s+does not exist|Could not find the table/i.test(
    text,
  );
}

export function isMissingPaviaRemarksColumnError(
  err: { code?: string; message?: string } | null | undefined,
): boolean {
  if (!err) return false;
  const text = `${err.code ?? ''} ${err.message ?? ''}`;
  return (
    /42703|PGRST204/i.test(text) ||
    /column\s+.*resolution_note.*does not exist|Could not find the ['"]resolution_note['"] column/i.test(text)
  );
}

/** Resolves a concise human-readable label (e.g. "Distribution" or custom meter name) for a meter key. */
export function resolvePaviaMeterShortLabel(
  meterKey: string,
  plantConfig?: PaviaPlantConfigRow | null,
): string {
  const builtIn = DEFAULT_PAVIA_METER_LABELS[meterKey as PaviaMeterKey];
  if (builtIn) {
    const customOverride = plantConfig?.meter_labels?.[meterKey as PaviaMeterKey]?.trim();
    if (customOverride) return customOverride;
    if (meterKey === 'distribution_m3') return 'Distribution';
    return builtIn.shortLabel;
  }
  const custom = (plantConfig?.custom_meters ?? []).find((m) => m.key === meterKey);
  if (custom) return custom.shortLabel?.trim() || custom.name;
  return meterKey.replace(/_/g, ' ');
}

/** Resolves the full display label for a Pavia Plant meter key. */
export function resolvePaviaMeterFullLabel(
  meterKey: string,
  plantConfig?: PaviaPlantConfigRow | null,
): string {
  if (meterKey in DEFAULT_PAVIA_METER_LABELS) {
    return resolvePaviaMeterLabel(plantConfig, meterKey as PaviaMeterKey);
  }
  const custom = (plantConfig?.custom_meters ?? []).find((m) => m.key === meterKey);
  if (custom) return custom.name;
  return meterKey.replace(/_/g, ' ');
}

/** Lists all built-in and active custom Pavia Plant meters for dropdowns and pickers. */
export function listPaviaMeterOptions(plantConfig?: PaviaPlantConfigRow | null): PaviaMeterOption[] {
  const builtIns: PaviaMeterOption[] = BUILT_IN_PAVIA_METER_KEYS.map((key) => ({
    key,
    label: resolvePaviaMeterLabel(plantConfig, key),
    shortLabel: resolvePaviaMeterShortLabel(key, plantConfig),
    unit: DEFAULT_PAVIA_METER_LABELS[key].unit,
  }));
  const customs: PaviaMeterOption[] = getActiveCustomMeters(plantConfig).map((m) => ({
    key: m.key,
    label: m.name,
    shortLabel: m.shortLabel?.trim() || m.name,
    unit: m.unit,
  }));
  return [...builtIns, ...customs];
}
