/**
 * Pure helpers for the Chlorine Refilling (Dosing Drum) activity (`chlorine_refill`):
 * drum level, chlorine added (kg or L), water added, and optional residual chlorine
 * (strictly gated on Chlorine DPD Reagent sachets used).
 */

import {
  parseReagentSachets,
  validateChlorineResidualWithReagent,
} from './chlorine-reagent.ts';
import {
  buildDirectManualChlorinePayload,
  describeDirectManualChlorine,
  DIRECT_DOSING_TARGETS,
  MANUAL_DOSING_REASONS,
  normalizeChlorineDosingMethod,
  validateDirectManualChlorine,
  type ChlorineDosingMethod,
} from './chlorine-direct-dosing.ts';

export { DIRECT_DOSING_TARGETS, MANUAL_DOSING_REASONS, normalizeChlorineDosingMethod, type ChlorineDosingMethod };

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
  dosingMethod: ChlorineDosingMethod;
  directTarget: string;
  manualDosingReason: string;
  chlorinationPoint: ChlorinationPoint;
  chemicalType: string;
  drumLevelUnit: DrumLevelUnit;
  drumLevelBefore: string;
  drumLevelAfter: string;
  amountAdded: string;
  amountUnit: ChlorineAmountUnit;
  waterAddedLiters: string;
  rawDrumLevelBefore: string;
  rawDrumLevelAfter: string;
  rawAmountAdded: string;
  rawWaterAddedLiters: string;
  productDrumLevelBefore: string;
  productDrumLevelAfter: string;
  productAmountAdded: string;
  productWaterAddedLiters: string;
}

export const INITIAL_CHLORINE_REFILL_STATE: ChlorineRefillFormState = {
  dosingMethod: 'dosing_drum',
  directTarget: '',
  manualDosingReason: '',
  chlorinationPoint: '',
  chemicalType: '',
  drumLevelUnit: 'L',
  drumLevelBefore: '',
  drumLevelAfter: '',
  amountAdded: '',
  amountUnit: 'kg',
  waterAddedLiters: '',
  rawDrumLevelBefore: '',
  rawDrumLevelAfter: '',
  rawAmountAdded: '',
  rawWaterAddedLiters: '',
  productDrumLevelBefore: '',
  productDrumLevelAfter: '',
  productAmountAdded: '',
  productWaterAddedLiters: '',
};

const NUMERIC_KEYS = [
  'drumLevelBefore',
  'drumLevelAfter',
  'amountAdded',
  'waterAddedLiters',
  'rawDrumLevelBefore',
  'rawDrumLevelAfter',
  'rawAmountAdded',
  'rawWaterAddedLiters',
  'productDrumLevelBefore',
  'productDrumLevelAfter',
  'productAmountAdded',
  'productWaterAddedLiters',
] as const;

function numOrNull(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : null;
}

function roundQty(n: number): number {
  return Math.round(n * 10000) / 10000;
}

export function computeCombinedChlorineAdded(
  f: Pick<ChlorineRefillFormState, 'rawAmountAdded' | 'productAmountAdded'>,
): number | null {
  const raw = numOrNull(f.rawAmountAdded);
  const prod = numOrNull(f.productAmountAdded);
  if (raw === null && prod === null) return null;
  return roundQty((raw ?? 0) + (prod ?? 0));
}

export function computeCombinedWaterAdded(
  f: Pick<ChlorineRefillFormState, 'rawWaterAddedLiters' | 'productWaterAddedLiters'>,
): number | null {
  const raw = numOrNull(f.rawWaterAddedLiters);
  const prod = numOrNull(f.productWaterAddedLiters);
  if (raw === null && prod === null) return null;
  return roundQty((raw ?? 0) + (prod ?? 0));
}

/**
 * Transitions between Raw Water, Product Water, and Both while carrying already-entered
 * drum readings into the appropriate fields so operators do not lose typed values.
 */
export function applyChlorinationPointChange(
  prev: ChlorineRefillFormState,
  nextPoint: ChlorinationPoint,
): ChlorineRefillFormState {
  if (prev.chlorinationPoint === nextPoint) return prev;
  const next: ChlorineRefillFormState = { ...prev, chlorinationPoint: nextPoint };

  if (nextPoint === 'both') {
    const hasSingle = Boolean(
      prev.drumLevelBefore.trim() ||
        prev.drumLevelAfter.trim() ||
        prev.amountAdded.trim() ||
        prev.waterAddedLiters.trim(),
    );
    if (hasSingle) {
      if (prev.chlorinationPoint === 'product_water') {
        if (!next.productDrumLevelBefore.trim()) next.productDrumLevelBefore = prev.drumLevelBefore;
        if (!next.productDrumLevelAfter.trim()) next.productDrumLevelAfter = prev.drumLevelAfter;
        if (!next.productAmountAdded.trim()) next.productAmountAdded = prev.amountAdded;
        if (!next.productWaterAddedLiters.trim()) next.productWaterAddedLiters = prev.waterAddedLiters;
      } else {
        if (!next.rawDrumLevelBefore.trim()) next.rawDrumLevelBefore = prev.drumLevelBefore;
        if (!next.rawDrumLevelAfter.trim()) next.rawDrumLevelAfter = prev.drumLevelAfter;
        if (!next.rawAmountAdded.trim()) next.rawAmountAdded = prev.amountAdded;
        if (!next.rawWaterAddedLiters.trim()) next.rawWaterAddedLiters = prev.waterAddedLiters;
      }
    }
    return next;
  }

  if (prev.chlorinationPoint === 'both') {
    if (nextPoint === 'raw_water') {
      if (prev.rawDrumLevelBefore.trim()) next.drumLevelBefore = prev.rawDrumLevelBefore;
      if (prev.rawDrumLevelAfter.trim()) next.drumLevelAfter = prev.rawDrumLevelAfter;
      if (prev.rawAmountAdded.trim()) next.amountAdded = prev.rawAmountAdded;
      if (prev.rawWaterAddedLiters.trim()) next.waterAddedLiters = prev.rawWaterAddedLiters;
    } else if (nextPoint === 'product_water') {
      if (prev.productDrumLevelBefore.trim()) next.drumLevelBefore = prev.productDrumLevelBefore;
      if (prev.productDrumLevelAfter.trim()) next.drumLevelAfter = prev.productDrumLevelAfter;
      if (prev.productAmountAdded.trim()) next.amountAdded = prev.productAmountAdded;
      if (prev.productWaterAddedLiters.trim()) next.waterAddedLiters = prev.productWaterAddedLiters;
    }
  }

  return next;
}

/** Clears chlorination point and dual-drum fields when switching to a single-chlorination site. */
export function clearDualChlorinationPointState(prev: ChlorineRefillFormState): ChlorineRefillFormState {
  const hasDualFields = Boolean(
    prev.chlorinationPoint ||
      prev.rawDrumLevelBefore ||
      prev.rawDrumLevelAfter ||
      prev.rawAmountAdded ||
      prev.rawWaterAddedLiters ||
      prev.productDrumLevelBefore ||
      prev.productDrumLevelAfter ||
      prev.productAmountAdded ||
      prev.productWaterAddedLiters,
  );
  if (!hasDualFields) return prev;
  return {
    ...prev,
    chlorinationPoint: '',
    rawDrumLevelBefore: '',
    rawDrumLevelAfter: '',
    rawAmountAdded: '',
    rawWaterAddedLiters: '',
    productDrumLevelBefore: '',
    productDrumLevelAfter: '',
    productAmountAdded: '',
    productWaterAddedLiters: '',
  };
}

export function hydrateChlorineRefillDetails(d: Record<string, unknown>): ChlorineRefillFormState {
  const next: ChlorineRefillFormState = { ...INITIAL_CHLORINE_REFILL_STATE };
  next.dosingMethod = normalizeChlorineDosingMethod(d.dosingMethod);
  if (typeof d.directTarget === 'string') next.directTarget = d.directTarget;
  if (typeof d.manualDosingReason === 'string') next.manualDosingReason = d.manualDosingReason;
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
  if (f.dosingMethod === 'direct_manual') {
    return buildDirectManualChlorinePayload(f, chlorineResidual, chlorineReagentSachets, numOrNull);
  }
  const sachets = parseReagentSachets(chlorineReagentSachets);
  const validSachets = sachets !== null && Number.isFinite(sachets) && sachets > 0 ? sachets : null;
  const chlorinationPoint = normalizeChlorinationPoint(f.chlorinationPoint);

  if (chlorinationPoint === 'both') {
    const rawAmountAdded = numOrNull(f.rawAmountAdded);
    const productAmountAdded = numOrNull(f.productAmountAdded);
    const combinedAmountAdded = computeCombinedChlorineAdded(f);
    const combinedWaterAdded = computeCombinedWaterAdded(f);
    return {
      chlorinationPoint: 'both',
      chemicalType: f.chemicalType || null,
      drumLevelUnit: f.drumLevelUnit,
      drumLevelBefore: null,
      drumLevelAfter: null,
      amountAdded: combinedAmountAdded,
      amountUnit: f.amountUnit,
      waterAddedLiters: combinedWaterAdded,
      rawDrumLevelBefore: numOrNull(f.rawDrumLevelBefore),
      rawDrumLevelAfter: numOrNull(f.rawDrumLevelAfter),
      rawAmountAdded,
      rawWaterAddedLiters: numOrNull(f.rawWaterAddedLiters),
      productDrumLevelBefore: numOrNull(f.productDrumLevelBefore),
      productDrumLevelAfter: numOrNull(f.productDrumLevelAfter),
      productAmountAdded,
      productWaterAddedLiters: numOrNull(f.productWaterAddedLiters),
      chlorineResidual: numOrNull(chlorineResidual),
      ...(validSachets !== null ? { chlorineReagentSachets: validSachets } : {}),
    };
  }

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
  if (f.dosingMethod === 'direct_manual') {
    return validateDirectManualChlorine(f, chlorineResidual, chlorineReagentSachets, expectedChlorineUnit, numOrNull);
  }
  const chlorinationPoint = normalizeChlorinationPoint(f.chlorinationPoint);
  if (isDualChlorinationPlantSite(siteOrWell) && !chlorinationPoint) {
    return 'Select which chlorination point was refilled (Raw Water, Product Water, or Both).';
  }
  const levelMax = f.drumLevelUnit === '%' ? 100 : null;
  const isBoth = chlorinationPoint === 'both';

  const fields: Array<[label: string, raw: string, max: number | null]> = isBoth
    ? [
        ['Raw Water drum level before refill', f.rawDrumLevelBefore, levelMax],
        ['Raw Water drum level after refill', f.rawDrumLevelAfter, levelMax],
        ['Raw Water chlorine added', f.rawAmountAdded, null],
        ['Raw Water water added', f.rawWaterAddedLiters, null],
        ['Product Water drum level before refill', f.productDrumLevelBefore, levelMax],
        ['Product Water drum level after refill', f.productDrumLevelAfter, levelMax],
        ['Product Water chlorine added', f.productAmountAdded, null],
        ['Product Water water added', f.productWaterAddedLiters, null],
        ['Residual chlorine', chlorineResidual, null],
      ]
    : [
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

  if (!f.chemicalType.trim()) {
    if (!isBoth && !f.drumLevelBefore.trim()) {
      return 'Enter the chlorine level of the drum before refilling.';
    }
    return 'Select the chlorine chemical type.';
  }
  const expectedUnit = expectedChlorineUnit(f.chemicalType);
  if (!expectedUnit) {
    return 'Select a valid chlorine chemical type (liquid 12.5% or granules 70%).';
  }
  if (f.amountUnit !== expectedUnit) {
    return `${f.chemicalType} must be measured in ${expectedUnit === 'L' ? 'liters (L)' : 'kilograms (kg)'}.`;
  }

  if (isBoth) {
    if (!f.rawDrumLevelBefore.trim()) return 'Enter the Raw Water drum level before refilling.';
    if (!((numOrNull(f.rawAmountAdded) ?? 0) > 0)) {
      return 'Enter how much chlorine was added to the Raw Water drum (more than 0).';
    }
    if (!f.productDrumLevelBefore.trim()) return 'Enter the Product Water drum level before refilling.';
    if (!((numOrNull(f.productAmountAdded) ?? 0) > 0)) {
      return 'Enter how much chlorine was added to the Product Water drum (more than 0).';
    }
    return null;
  }

  if (!f.drumLevelBefore.trim()) return 'Enter the chlorine level of the drum before refilling.';
  if (!((numOrNull(f.amountAdded) ?? 0) > 0)) return 'Enter how much chlorine was added (more than 0).';
  return null;
}

/** True when the drum reads lower after the refill than before it, which usually means a typing mistake. */
export function isDrumLevelLowerAfterRefill(f: ChlorineRefillFormState): boolean {
  const before = numOrNull(f.drumLevelBefore);
  const after = numOrNull(f.drumLevelAfter);
  return before !== null && after !== null && after < before;
}

export function isRawDrumLevelLowerAfterRefill(f: ChlorineRefillFormState): boolean {
  const before = numOrNull(f.rawDrumLevelBefore);
  const after = numOrNull(f.rawDrumLevelAfter);
  return before !== null && after !== null && after < before;
}

export function isProductDrumLevelLowerAfterRefill(f: ChlorineRefillFormState): boolean {
  const before = numOrNull(f.productDrumLevelBefore);
  const after = numOrNull(f.productDrumLevelAfter);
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

  if (f.dosingMethod === 'direct_manual') {
    rows.push(...describeDirectManualChlorine(f));
  } else {
    const pointLabel = formatChlorinationPointLabel(f.chlorinationPoint);
    if (pointLabel) add('Chlorination point', pointLabel);
    if (f.chemicalType) add('Chemical', f.chemicalType);
  }

  const hasDualDrum =
    f.dosingMethod !== 'direct_manual' &&
    f.chlorinationPoint === 'both' &&
    Boolean(
      f.rawDrumLevelBefore ||
        f.rawDrumLevelAfter ||
        f.rawAmountAdded ||
        f.productDrumLevelBefore ||
        f.productDrumLevelAfter ||
        f.productAmountAdded,
    );

  if (f.dosingMethod !== 'direct_manual' && hasDualDrum) {
    if (f.rawDrumLevelBefore || f.rawDrumLevelAfter) {
      add('Raw Water drum (before → after)', `${level(f.rawDrumLevelBefore)} → ${level(f.rawDrumLevelAfter)}`);
    }
    if (f.rawAmountAdded) add('Raw Water chlorine added', `${f.rawAmountAdded} ${f.amountUnit}`);
    if (f.rawWaterAddedLiters) add('Raw Water water added', `${f.rawWaterAddedLiters} L`);

    if (f.productDrumLevelBefore || f.productDrumLevelAfter) {
      add('Product Water drum (before → after)', `${level(f.productDrumLevelBefore)} → ${level(f.productDrumLevelAfter)}`);
    }
    if (f.productAmountAdded) add('Product Water chlorine added', `${f.productAmountAdded} ${f.amountUnit}`);
    if (f.productWaterAddedLiters) add('Product Water water added', `${f.productWaterAddedLiters} L`);

    const totalAmt = f.amountAdded || (computeCombinedChlorineAdded(f) != null ? String(computeCombinedChlorineAdded(f)) : '');
    if (totalAmt) add('Total chlorine added', `${totalAmt} ${f.amountUnit}`);
    if (f.rawWaterAddedLiters && f.productWaterAddedLiters) {
      const totalWater = f.waterAddedLiters || (computeCombinedWaterAdded(f) != null ? String(computeCombinedWaterAdded(f)) : '');
      if (totalWater) add('Total water added', `${totalWater} L`);
    }
  } else if (f.dosingMethod !== 'direct_manual') {
    if (f.drumLevelBefore || f.drumLevelAfter) {
      add('Drum level (before → after)', `${level(f.drumLevelBefore)} → ${level(f.drumLevelAfter)}`);
    }
    if (f.amountAdded) add('Chlorine added', `${f.amountAdded} ${f.amountUnit}`);
    if (f.waterAddedLiters) add('Water added', `${f.waterAddedLiters} L`);
  }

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
