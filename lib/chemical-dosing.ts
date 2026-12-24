/**
 * Pure helpers for Poly Aluminum Chloride (PAC) & Polymer (Cationic) dosing logs
 * (`chemical_dosing`), restricted to Pavia Plant with 25 kg per sack/bag conversion.
 */

export const CHEMICAL_DOSING_ACTIVITY_TYPE = 'chemical_dosing';
export const PAVIA_PLANT_SITE_NAME = 'Pavia Plant';
export const KG_PER_SACK = 25;
export const PAC_CONSUMABLE_CODE = 'PAC';
export const POLYMER_CONSUMABLE_CODE = 'POLYMER_CATIONIC';

export type ChemicalDosingUnit = 'kg' | 'sacks';
/** Polymer doses are often small, so polymer (but not PAC) can also be entered in grams. */
export type PolymerDosingUnit = ChemicalDosingUnit | 'g';

export const GRAMS_PER_KG = 1000;

export interface ChemicalDosingFormState {
  pacAmount: string;
  pacUnit: ChemicalDosingUnit;
  polymerAmount: string;
  polymerUnit: PolymerDosingUnit;
  unusualReason?: string;
}

export const INITIAL_CHEMICAL_DOSING_STATE: ChemicalDosingFormState = {
  pacAmount: '',
  pacUnit: 'sacks',
  polymerAmount: '',
  polymerUnit: 'sacks',
};

export function normalizeSiteToken(raw: string | null | undefined): string {
  return (raw ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

export function isPaviaPlantSite(site: string | null | undefined): boolean {
  return normalizeSiteToken(site) === 'pavia plant';
}

export function resolvePaviaPlantSiteName(catalogNames?: readonly string[]): string {
  if (Array.isArray(catalogNames)) {
    const matched = catalogNames.find((name) => isPaviaPlantSite(name));
    if (matched) return matched;
  }
  return PAVIA_PLANT_SITE_NAME;
}

export function roundChemQty(n: number): number {
  return Math.round(n * 1000) / 1000;
}

export function convertChemicalToKg(amount: number, unit: PolymerDosingUnit): number {
  if (unit === 'g') return roundChemQty(amount / GRAMS_PER_KG);
  return roundChemQty(unit === 'sacks' ? amount * KG_PER_SACK : amount);
}

export function convertChemicalKgToSacks(kg: number): number {
  return roundChemQty(kg / KG_PER_SACK);
}

export function formatChemNumber(n: number): string {
  const rounded = Math.round(n * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2).replace(/\.?0+$/, '');
}

export function formatSackCount(sacks: number): string {
  return `${formatChemNumber(sacks)} ${Math.abs(sacks) === 1 ? 'sack' : 'sacks'}`;
}

export function formatKgWithSacks(kg: number): string {
  return `${formatChemNumber(kg)} kg (${formatSackCount(convertChemicalKgToSacks(kg))})`;
}

function posNumOrNull(raw: unknown): number | null {
  if (raw == null) return null;
  const s = typeof raw === 'number' ? String(raw) : typeof raw === 'string' ? raw.trim() : '';
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? roundChemQty(n) : null;
}

function anyNumOrNull(raw: string): number | null {
  const s = raw.trim();
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function normalizeUnit(raw: unknown): ChemicalDosingUnit | null;
function normalizeUnit(raw: unknown, allowGrams: true): PolymerDosingUnit | null;
function normalizeUnit(raw: unknown, allowGrams = false): PolymerDosingUnit | null {
  if (typeof raw !== 'string') return null;
  const clean = raw.trim().toLowerCase();
  if (clean === 'kg' || clean === 'kilogram' || clean === 'kilograms' || clean === 'kgs') return 'kg';
  if (clean === 'sack' || clean === 'sacks' || clean === 'bag' || clean === 'bags') return 'sacks';
  if (allowGrams && (clean === 'g' || clean === 'gram' || clean === 'grams' || clean === 'gm')) return 'g';
  return null;
}

export function hydrateChemicalDosingDetails(d: Record<string, unknown> | null | undefined): ChemicalDosingFormState {
  const next: ChemicalDosingFormState = { ...INITIAL_CHEMICAL_DOSING_STATE };
  if (!d || typeof d !== 'object') return next;
  const pacUnit = normalizeUnit(d.pacUnit);
  if (pacUnit) next.pacUnit = pacUnit;
  if (d.pacAmount != null && String(d.pacAmount).trim() !== '') {
    next.pacAmount = String(d.pacAmount);
  } else if (d.pacKg != null && String(d.pacKg).trim() !== '') {
    next.pacAmount = String(d.pacKg);
    next.pacUnit = 'kg';
  }

  if (typeof d.unusualReason === 'string') next.unusualReason = d.unusualReason;
  const polymerUnit = normalizeUnit(d.polymerUnit, true);
  if (polymerUnit) next.polymerUnit = polymerUnit;
  if (d.polymerAmount != null && String(d.polymerAmount).trim() !== '') {
    next.polymerAmount = String(d.polymerAmount);
  } else if (d.polymerKg != null && String(d.polymerKg).trim() !== '') {
    next.polymerAmount = String(d.polymerKg);
    next.polymerUnit = 'kg';
  }
  return next;
}

function resolveChemicalDosingState(
  f?: Partial<ChemicalDosingFormState> | null,
): ChemicalDosingFormState {
  return { ...INITIAL_CHEMICAL_DOSING_STATE, ...(f ?? {}) };
}

export function buildChemicalDosingPayload(
  f?: Partial<ChemicalDosingFormState> | null,
): Record<string, unknown> {
  const state = resolveChemicalDosingState(f);
  const pacAmount = posNumOrNull(state.pacAmount);
  const pacKg = pacAmount !== null ? convertChemicalToKg(pacAmount, state.pacUnit) : null;
  const pacSacks = pacKg !== null ? convertChemicalKgToSacks(pacKg) : null;

  const polymerAmount = posNumOrNull(state.polymerAmount);
  const polymerKg = polymerAmount !== null ? convertChemicalToKg(polymerAmount, state.polymerUnit) : null;
  const polymerSacks = polymerKg !== null ? convertChemicalKgToSacks(polymerKg) : null;

  return {
    pacAmount,
    pacUnit: pacAmount !== null ? state.pacUnit : null,
    pacKg,
    pacSacks,
    polymerAmount,
    polymerUnit: polymerAmount !== null ? state.polymerUnit : null,
    polymerKg,
    polymerSacks,
    ...(state.unusualReason?.trim() ? { unusualReason: state.unusualReason.trim() } : {}),
  };
}

export function validateChemicalDosing(
  f?: Partial<ChemicalDosingFormState> | null,
  siteOrWell?: string | null,
): string | null {
  if (siteOrWell !== undefined && !isPaviaPlantSite(siteOrWell)) {
    return 'PAC & Polymer Dosing is applicable only at Pavia Plant.';
  }
  const state = resolveChemicalDosingState(f);
  const fields: Array<[label: string, raw: string]> = [
    ['Poly Aluminum Chloride (PAC)', state.pacAmount],
    ['Polymer (Cationic)', state.polymerAmount],
  ];
  for (const [label, raw] of fields) {
    if (!raw.trim()) continue;
    const n = anyNumOrNull(raw);
    if (n === null || n < 0) {
      return `${label} quantity must be a number of 0 or more.`;
    }
  }
  const pacVal = posNumOrNull(state.pacAmount);
  const polyVal = posNumOrNull(state.polymerAmount);
  if (pacVal === null && polyVal === null) {
    return 'Enter a positive quantity (kg, g or sacks/bags) for PAC, Polymer (Cationic), or both.';
  }
  // Inventory is tracked to 0.001 kg, so a polymer dose below 1 g would be recorded as zero.
  if (polyVal !== null && convertChemicalToKg(polyVal, state.polymerUnit) <= 0) {
    return 'Polymer (Cationic) quantity must be at least 1 g.';
  }
  return null;
}

export function describeChemicalDosing(d: Record<string, unknown> | null | undefined): Array<{ label: string; value: string }> {
  const out: Array<{ label: string; value: string }> = [];
  if (!d || typeof d !== 'object') return out;

  let pacKg = posNumOrNull(d.pacKg);
  if (pacKg === null) {
    const rawAmt = posNumOrNull(d.pacAmount);
    if (rawAmt !== null) {
      pacKg = convertChemicalToKg(rawAmt, normalizeUnit(d.pacUnit) ?? 'kg');
    }
  }
  if (pacKg !== null && pacKg > 0) {
    out.push({ label: 'Poly Aluminum Chloride (PAC)', value: formatKgWithSacks(pacKg) });
  }

  let polyKg = posNumOrNull(d.polymerKg);
  if (polyKg === null) {
    const rawAmt = posNumOrNull(d.polymerAmount);
    if (rawAmt !== null) {
      polyKg = convertChemicalToKg(rawAmt, normalizeUnit(d.polymerUnit, true) ?? 'kg');
    }
  }
  if (polyKg !== null && polyKg > 0) {
    out.push({ label: 'Polymer (Cationic)', value: formatKgWithSacks(polyKg) });
  }

  if (typeof d.unusualReason === 'string' && d.unusualReason) {
    out.push({ label: 'Unusual dose reason', value: d.unusualReason });
  }

  return out;
}
