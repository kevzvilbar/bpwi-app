/**
 * Pure helpers for the Chlorine Refilling (Dosing Drum) activity (`chlorine_refill`):
 * drum level, chlorine added (kg or L), water added, and optional residual chlorine
 * (strictly gated on Chlorine DPD Reagent sachets used).
 */

import {
  parseReagentSachets,
  validateChlorineResidualWithReagent,
} from './chlorine-reagent.ts';

export const CHLORINE_REFILL_ACTIVITY_TYPE = 'chlorine_refill';

export type ChlorineAmountUnit = 'kg' | 'L';
export type DrumLevelUnit = 'L' | '%' | 'cm';
export type ChlorinationPoint = '' | 'raw_water' | 'product_water' | 'both';

export const CHLORINATION_POINT_OPTIONS: ReadonlyArray<{
  value: Exclude<ChlorinationPoint, ''>;
  label: string;
  shortLabel: string;
}> = [
  { value: 'raw_water', label: 'Raw Water Chlorination', shortLabel: 'Raw Water' },
  { value: 'product_water', label: 'Product Water Chlorination', shortLabel: 'Product Water' },
  { value: 'both', label: 'Both (Raw & Product Water)', shortLabel: 'Both (Raw & Product)' },
];

/**
 * True for Pavia Plant and Wakeboard Plant (including legacy sub-asset names), which operate
 * separate raw-water and product-water chlorination points.
 */
export function isDualChlorinationPlantSite(siteOrWell: string | null | undefined): boolean {
  const n = (siteOrWell ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
  if (!n) return false;
  return n === 'pavia plant' || n.startsWith('pavia plant ') || n === 'wakeboard' || n.startsWith('wakeboard ');
}

export function normalizeChlorinationPoint(raw: unknown): ChlorinationPoint {
  if (raw === 'raw_water' || raw === 'product_water' || raw === 'both') return raw;
  return '';
}

export function formatChlorinationPointLabel(raw: unknown): string {
  const normalized = normalizeChlorinationPoint(raw);
  if (!normalized) return '';
  return CHLORINATION_POINT_OPTIONS.find((o) => o.value === normalized)?.label ?? '';
}

export const CHLORINE_CHEMICALS: ReadonlyArray<{ name: string; unit: ChlorineAmountUnit }> = [
  { name: 'Sodium Hypochlorite 12.5% (liquid)', unit: 'L' },
  { name: 'Calcium Hypochlorite 70% (granules)', unit: 'kg' },
];

/** Returns the expected measurement unit ('L' or 'kg') for a recognized chlorine chemical, or null. */
export function expectedChlorineUnit(chemicalType: string): ChlorineAmountUnit | null {
  const trimmed = chemicalType.trim();
  if (!trimmed) return null;
  const exact = CHLORINE_CHEMICALS.find((c) => c.name === trimmed);
  if (exact) return exact.unit;
  const lower = trimmed.toLowerCase();
  if (/(sodium|liquid|12\.5)/.test(lower)) return 'L';
  if (/(calcium|granul|powder|70%|tablet)/.test(lower)) return 'kg';
  return null;
}

export const DRUM_LEVEL_UNITS: ReadonlyArray<{ value: DrumLevelUnit; label: string }> = [
  { value: 'L', label: 'Liters (L)' },
  { value: '%', label: 'Percent (%)' },
  { value: 'cm', label: 'Dipstick (cm)' },
];

export interface ChlorineRefillFormState {
  chlorinationPoint: ChlorinationPoint;
  chemicalType: string;
  drumLevelUnit: DrumLevelUnit;
  drumLevelBefore: string;
  drumLevelAfter: string;
  amountAdded: string;
  amountUnit: ChlorineAmountUnit;
  waterAddedLiters: string;
}

export const INITIAL_CHLORINE_REFILL_STATE: ChlorineRefillFormState = {
  chlorinationPoint: '',
  chemicalType: '',
  drumLevelUnit: 'L',
  drumLevelBefore: '',
  drumLevelAfter: '',
  amountAdded: '',
  amountUnit: 'kg',
  waterAddedLiters: '',
};

const NUMERIC_KEYS = [
  'drumLevelBefore',
  'drumLevelAfter',
  'amountAdded',
  'waterAddedLiters',
] as const;

function numOrNull(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : null;
}

export function hydrateChlorineRefillDetails(d: Record<string, unknown>): ChlorineRefillFormState {
  const next: ChlorineRefillFormState = { ...INITIAL_CHLORINE_REFILL_STATE };
  next.chlorinationPoint = normalizeChlorinationPoint(d.chlorinationPoint);
  if (typeof d.chemicalType === 'string') next.chemicalType = d.chemicalType;
  if (d.drumLevelUnit === 'L' || d.drumLevelUnit === '%' || d.drumLevelUnit === 'cm') next.drumLevelUnit = d.drumLevelUnit;
  if (d.amountUnit === 'kg' || d.amountUnit === 'L') next.amountUnit = d.amountUnit;
  for (const key of NUMERIC_KEYS) {
    if (d[key] != null) next[key] = String(d[key]);
  }
  return next;
}

export function buildChlorineRefillPayload(
  f: ChlorineRefillFormState,
  chlorineResidual: string,
  chlorineReagentSachets = '',
): Record<string, unknown> {
  const sachets = parseReagentSachets(chlorineReagentSachets);
  const validSachets = sachets !== null && Number.isFinite(sachets) && sachets > 0 ? sachets : null;
  const chlorinationPoint = normalizeChlorinationPoint(f.chlorinationPoint);
  return {
    ...(chlorinationPoint ? { chlorinationPoint } : {}),
    chemicalType: f.chemicalType || null,
    drumLevelUnit: f.drumLevelUnit,
    drumLevelBefore: numOrNull(f.drumLevelBefore),
    amountAdded: numOrNull(f.amountAdded),
    amountUnit: f.amountUnit,
    waterAddedLiters: numOrNull(f.waterAddedLiters),
    drumLevelAfter: numOrNull(f.drumLevelAfter),
    chlorineResidual: numOrNull(chlorineResidual),
    ...(validSachets !== null ? { chlorineReagentSachets: validSachets } : {}),
  };
}

/** Returns the first problem that must be fixed before the log can be saved, or null. */
export function validateChlorineRefill(
  f: ChlorineRefillFormState,
  chlorineResidual: string,
  chlorineReagentSachets = '',
  siteOrWell?: string | null,
): string | null {
  if (isDualChlorinationPlantSite(siteOrWell) && !normalizeChlorinationPoint(f.chlorinationPoint)) {
    return 'Select which chlorination point was refilled (Raw Water, Product Water, or Both).';
  }
  const levelMax = f.drumLevelUnit === '%' ? 100 : null;
  const fields: Array<[label: string, raw: string, max: number | null]> = [
    ['Drum level before refill', f.drumLevelBefore, levelMax],
    ['Drum level after refill', f.drumLevelAfter, levelMax],
    ['Chlorine added', f.amountAdded, null],
    ['Water added', f.waterAddedLiters, null],
    ['Residual chlorine', chlorineResidual, null],
  ];
  for (const [label, raw, max] of fields) {
    if (!raw.trim()) continue;
    const n = numOrNull(raw);
    if (n === null || n < 0) return `${label} must be a number of 0 or more.`;
    if (max !== null && n > max) return `${label} cannot be more than ${max}%.`;
  }
  const reagentErr = validateChlorineResidualWithReagent({
    chlorineResidual,
    reagentSachets: chlorineReagentSachets,
    readingLabel: 'Residual chlorine (mg/L / ppm)',
  });
  if (reagentErr) return reagentErr;
  if (!f.drumLevelBefore.trim()) return 'Enter the chlorine level of the drum before refilling.';
  if (!f.chemicalType.trim()) return 'Select the chlorine chemical type.';
  const expectedUnit = expectedChlorineUnit(f.chemicalType);
  if (!expectedUnit) {
    return 'Select a valid chlorine chemical type (liquid 12.5% or granules 70%).';
  }
  if (f.amountUnit !== expectedUnit) {
    return `${f.chemicalType} must be measured in ${expectedUnit === 'L' ? 'liters (L)' : 'kilograms (kg)'}.`;
  }
  if (!((numOrNull(f.amountAdded) ?? 0) > 0)) return 'Enter how much chlorine was added (more than 0).';
  return null;
}

/** True when the drum reads lower after the refill than before it, which usually means a typing mistake. */
export function isDrumLevelLowerAfterRefill(f: ChlorineRefillFormState): boolean {
  const before = numOrNull(f.drumLevelBefore);
  const after = numOrNull(f.drumLevelAfter);
  return before !== null && after !== null && after < before;
}

export interface ChlorineRefillRow {
  label: string;
  value: string;
}

/** Labelled readings shared by the activity feed, printed report, and accomplishment report. */
export function describeChlorineRefill(d: Record<string, unknown>): ChlorineRefillRow[] {
  const f = hydrateChlorineRefillDetails(d);
  const rows: ChlorineRefillRow[] = [];
  const add = (label: string, value: string) => rows.push({ label, value });
  const level = (v: string) => (v ? `${v}${f.drumLevelUnit === '%' ? '%' : ` ${f.drumLevelUnit}`}` : '—');
  const rawStr = (key: string) => (d[key] != null ? String(d[key]).trim() : '');
  const setting = (current: string, changed: string) => {
    if (changed && changed !== current) return `${current ? `${current}%` : '—'} → ${changed}%`;
    return current ? `${current}%` : '';
  };

  const pointLabel = formatChlorinationPointLabel(f.chlorinationPoint);
  if (pointLabel) add('Chlorination point', pointLabel);
  if (f.chemicalType) add('Chemical', f.chemicalType);
  if (f.drumLevelBefore || f.drumLevelAfter) {
    add('Drum level (before → after)', `${level(f.drumLevelBefore)} → ${level(f.drumLevelAfter)}`);
  }
  if (f.amountAdded) add('Chlorine added', `${f.amountAdded} ${f.amountUnit}`);
  if (f.waterAddedLiters) add('Water added', `${f.waterAddedLiters} L`);
  const stroke = setting(rawStr('pumpStrokePct'), rawStr('newPumpStrokePct'));
  if (stroke) add('Dosing pump stroke', stroke);
  const speed = setting(rawStr('pumpSpeedPct'), rawStr('newPumpSpeedPct'));
  if (speed) add('Dosing pump speed', speed);
  const sachets = parseReagentSachets(d.chlorineReagentSachets);
  if (sachets !== null && Number.isFinite(sachets) && sachets > 0) {
    add('Cl₂ DPD Reagents Used', `${sachets} pcs`);
  }
  if (d.chlorineResidual != null && d.chlorineResidual !== '') add('Residual Cl₂', `${String(d.chlorineResidual)} mg/L`);
  return rows;
}
