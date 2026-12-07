/**
 * Pure helpers for Bag Filter Replacement & Washing (`bag_filter_replacement`).
 *
 * Supports:
 * - Pavia Plant (`5 µm` default, BF1–BF12 housings grouped by MMF 1–4)
 * - Deep Wells (`50 µm`, `100 µm`, `150 µm`)
 * - New vs Washed/Recycled vs Dirty Washed & Restocked tracking:
 *   - `newCount` deducts new stock (`BAG_FILTER_<M>UM`) & adds unit cost.
 *   - `washedCount` deducts ready washed stock (`BAG_FILTER_<M>UM_WASHED`) & adds ₱0 cost so recycled filters are never double-charged.
 *   - `washedReturnedCount` adds cleaned filters back into ready washed stock (`BAG_FILTER_<M>UM_WASHED`) & adds ₱0 cost.
 *
 * Intentionally free of `@/` path-alias imports so `node --test` executes it directly.
 */

import { isPaviaPlantSite } from './chemical-dosing.ts';

export const BAG_FILTER_ACTIVITY_TYPE = 'bag_filter_replacement';

export const BAG_FILTER_MICRONS = ['5', '50', '100', '150'] as const;
export type BagFilterMicron = (typeof BAG_FILTER_MICRONS)[number];

export const PAVIA_BAG_FILTER_HOUSING_GROUPS = [
  { unitLabel: 'MMF 3', housings: ['BF1', 'BF2', 'BF3'] },
  { unitLabel: 'MMF 4', housings: ['BF4', 'BF5', 'BF6'] },
  { unitLabel: 'MMF 1', housings: ['BF7', 'BF8', 'BF9'] },
  { unitLabel: 'MMF 2', housings: ['BF10', 'BF11', 'BF12'] },
] as const;

export const PAVIA_BAG_FILTER_HOUSINGS = [
  'BF1',
  'BF2',
  'BF3',
  'BF4',
  'BF5',
  'BF6',
  'BF7',
  'BF8',
  'BF9',
  'BF10',
  'BF11',
  'BF12',
] as const;

export const BAG_FILTER_CODE_BY_MICRON: Record<BagFilterMicron, string> = {
  '5': 'BAG_FILTER_5UM',
  '50': 'BAG_FILTER_50UM',
  '100': 'BAG_FILTER_100UM',
  '150': 'BAG_FILTER_150UM',
};

export const BAG_FILTER_WASHED_CODE_BY_MICRON: Record<BagFilterMicron, string> = {
  '5': 'BAG_FILTER_5UM_WASHED',
  '50': 'BAG_FILTER_50UM_WASHED',
  '100': 'BAG_FILTER_100UM_WASHED',
  '150': 'BAG_FILTER_150UM_WASHED',
};

export interface BagFilterFormState {
  micronRating: BagFilterMicron;
  newCount: string;
  washedCount: string;
  washedReturnedCount: string;
  discardedCount: string;
  housings: string[];
  housingNote: string;
}

export const INITIAL_BAG_FILTER_STATE: BagFilterFormState = {
  micronRating: '5',
  newCount: '',
  washedCount: '',
  washedReturnedCount: '',
  discardedCount: '',
  housings: [],
  housingNote: '',
};

export function normalizeBagFilterMicron(raw: unknown): BagFilterMicron | null {
  if (raw == null) return null;
  const digits = String(raw).replace(/[^0-9]/g, '');
  if (digits === '5' || digits === '50' || digits === '100' || digits === '150') {
    return digits;
  }
  return null;
}

export function bagFilterConsumableCode(micron: BagFilterMicron): string {
  return BAG_FILTER_CODE_BY_MICRON[micron];
}

export function bagFilterWashedConsumableCode(micron: BagFilterMicron): string {
  return BAG_FILTER_WASHED_CODE_BY_MICRON[micron];
}

export function formatBagFilterMicronLabel(micron: BagFilterMicron): string {
  if (micron === '5') return '5 µm (Pavia Plant)';
  return `${micron} µm (Wells)`;
}

export function defaultMicronForSite(siteOrWell: string | null | undefined): BagFilterMicron {
  return isPaviaPlantSite(siteOrWell) ? '5' : '50';
}

function parseNonNegIntOrNull(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  const trimmed = typeof raw === 'number' ? String(raw) : typeof raw === 'string' ? raw.trim() : '';
  if (!trimmed) return null;
  if (!/^\d+$/.test(trimmed)) return null;
  const n = Number(trimmed);
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
}

function parseIntFieldState(raw: string): { present: boolean; valid: boolean; value: number } {
  const trimmed = raw.trim();
  if (!trimmed) return { present: false, valid: true, value: 0 };
  if (!/^\d+$/.test(trimmed)) return { present: true, valid: false, value: 0 };
  const n = Number(trimmed);
  if (!Number.isSafeInteger(n) || n < 0) return { present: true, valid: false, value: 0 };
  return { present: true, valid: true, value: n };
}

function cleanHousings(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const clean = item.trim().toUpperCase();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

export function hydrateBagFilterDetails(d: Record<string, unknown>): BagFilterFormState {
  const next: BagFilterFormState = { ...INITIAL_BAG_FILTER_STATE, housings: [] };
  const micron = normalizeBagFilterMicron(d.micronRating);
  if (micron) next.micronRating = micron;
  const newVal = parseNonNegIntOrNull(d.newCount);
  if (newVal !== null && newVal > 0) next.newCount = String(newVal);
  else if (newVal === 0 && typeof d.newCount === 'string' && d.newCount.trim() === '0') next.newCount = '0';

  const washedVal = parseNonNegIntOrNull(d.washedCount);
  if (washedVal !== null && washedVal > 0) next.washedCount = String(washedVal);
  else if (washedVal === 0 && typeof d.washedCount === 'string' && d.washedCount.trim() === '0') next.washedCount = '0';

  const washedRetVal = parseNonNegIntOrNull(d.washedReturnedCount);
  if (washedRetVal !== null && washedRetVal > 0) next.washedReturnedCount = String(washedRetVal);
  else if (washedRetVal === 0 && typeof d.washedReturnedCount === 'string' && d.washedReturnedCount.trim() === '0') {
    next.washedReturnedCount = '0';
  }

  const discVal = parseNonNegIntOrNull(d.discardedCount);
  if (discVal !== null && discVal > 0) next.discardedCount = String(discVal);

  next.housings = cleanHousings(d.housings);
  if (typeof d.housingNote === 'string' && d.housingNote.trim()) {
    next.housingNote = d.housingNote.trim();
  }
  return next;
}

function resolveBagFilterState(f?: Partial<BagFilterFormState> | null): BagFilterFormState {
  return {
    ...INITIAL_BAG_FILTER_STATE,
    ...(f ?? {}),
    housings: Array.isArray(f?.housings) ? cleanHousings(f.housings) : [],
  };
}

export function buildBagFilterPayload(f?: Partial<BagFilterFormState> | null): Record<string, unknown> {
  const state = resolveBagFilterState(f);
  const newParsed = parseIntFieldState(state.newCount);
  const washedParsed = parseIntFieldState(state.washedCount);
  const washedReturnedParsed = parseIntFieldState(state.washedReturnedCount);
  const discardedParsed = parseIntFieldState(state.discardedCount);
  const micron = normalizeBagFilterMicron(state.micronRating) ?? '5';
  const housings = cleanHousings(state.housings);
  const housingNote = state.housingNote.trim() || null;

  return {
    micronRating: micron,
    consumableCode: bagFilterConsumableCode(micron),
    washedConsumableCode: bagFilterWashedConsumableCode(micron),
    newCount: newParsed.valid ? newParsed.value : 0,
    washedCount: washedParsed.valid ? washedParsed.value : 0,
    washedReturnedCount: washedReturnedParsed.valid ? washedReturnedParsed.value : 0,
    discardedCount: discardedParsed.valid && discardedParsed.present ? discardedParsed.value : null,
    housings: housings.length > 0 ? housings : null,
    housingNote,
  };
}

export function validateBagFilter(
  f?: Partial<BagFilterFormState> | null,
  siteOrWell?: string | null,
): string | null {
  if (siteOrWell !== undefined && !(siteOrWell ?? '').trim()) {
    return 'Select Pavia Plant or the Well / Pump Station where the bag filters were used.';
  }
  const state = resolveBagFilterState(f);
  const micron = normalizeBagFilterMicron(state.micronRating);
  if (!micron) {
    return 'Select a valid Bag Filter micron rating (5, 50, 100, or 150 µm).';
  }
  const newParsed = parseIntFieldState(state.newCount);
  if (!newParsed.valid) {
    return 'New bag filter count must be a whole number (0 or more).';
  }
  const washedParsed = parseIntFieldState(state.washedCount);
  if (!washedParsed.valid) {
    return 'Washed / recycled bag filter count must be a whole number (0 or more).';
  }
  const washedReturnedParsed = parseIntFieldState(state.washedReturnedCount);
  if (!washedReturnedParsed.valid) {
    return 'Washed & restocked bag filter count must be a whole number (0 or more).';
  }
  const discardedParsed = parseIntFieldState(state.discardedCount);
  if (!discardedParsed.valid) {
    return 'Retired / damaged bag filter count must be a whole number (0 or more).';
  }
  if (newParsed.value + washedParsed.value + washedReturnedParsed.value <= 0) {
    return 'Enter at least 1 New, Washed/Recycled installed, or Washed & restocked bag filter.';
  }
  return null;
}

export function extractBagFilterCounts(d: Record<string, unknown>): {
  micron: BagFilterMicron;
  newCount: number;
  washedCount: number;
  washedReturnedCount: number;
  discardedCount: number;
  housings: string[];
  housingNote: string;
} {
  const micron = normalizeBagFilterMicron(d.micronRating) ?? '5';
  const newCount = parseNonNegIntOrNull(d.newCount) ?? 0;
  const washedCount = parseNonNegIntOrNull(d.washedCount) ?? 0;
  const washedReturnedCount = parseNonNegIntOrNull(d.washedReturnedCount) ?? 0;
  const discardedCount = parseNonNegIntOrNull(d.discardedCount) ?? 0;
  const housings = cleanHousings(d.housings);
  const housingNote = typeof d.housingNote === 'string' ? d.housingNote.trim() : '';
  return { micron, newCount, washedCount, washedReturnedCount, discardedCount, housings, housingNote };
}

export function describeBagFilter(d: Record<string, unknown>): Array<{ label: string; value: string }> {
  const { micron, newCount, washedCount, washedReturnedCount, discardedCount, housings, housingNote } =
    extractBagFilterCounts(d);
  const out: Array<{ label: string; value: string }> = [
    { label: 'Micron Rating', value: `${micron} µm` },
  ];
  if (newCount > 0) {
    out.push({ label: 'New Installed', value: `${newCount} pcs (new stock -${newCount})` });
  }
  if (washedCount > 0) {
    out.push({ label: 'Washed Installed', value: `${washedCount} pcs (washed stock -${washedCount} · ₱0)` });
  }
  if (washedReturnedCount > 0) {
    out.push({ label: 'Washed & Restocked', value: `${washedReturnedCount} pcs (washed stock +${washedReturnedCount})` });
  }
  if (discardedCount > 0) {
    out.push({ label: 'Retired / Damaged', value: `${discardedCount} pcs` });
  }
  const locText = [housings.join(', '), housingNote].filter(Boolean).join(' · ');
  if (locText) {
    out.push({ label: 'Filter Housings', value: locText });
  }
  return out;
}
