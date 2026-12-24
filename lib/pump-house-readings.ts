/**
 * Pure helpers for the "Pump House Readings" block of a `pump_monitoring` log:
 * per-unit filter in/out pressure, an optional bag filter inlet pressure, a flow rate worked out from the time to fill
 * 100 L, and a meter reading with an optional multiplier.
 */
import { isPaviaPlantSite } from './chemical-dosing.ts';
import { PAVIA_MMF_UNITS } from './backwash-units.ts';
import { isWakeboardPlantSite, WAKEBOARD_FILTER_UNITS } from './site-topology.ts';

/** Volume of the container timed for the flow estimate. */
export const FLOW_FILL_LITERS = 100;
/** Highest gauge value accepted for a pressure input (PSI). */
export const MAX_PRESSURE_PSI = 500;
/** Longest accepted fill time, in seconds. */
export const MAX_FILL_SECONDS = 36000;

export interface FilterBank {
  /** Short heading noun: "MMF", "Zeomedia filter" or "IMF". */
  noun: string;
  units: readonly string[];
}

export interface FilterPressureInput {
  inPsi: string;
  outPsi: string;
}

export type FilterPressureState = Record<string, FilterPressureInput>;

export interface FilterPressureEntry {
  unit: string;
  inPsi: number | null;
  outPsi: number | null;
}

/** Wells that have an iron-media filter (IMF) with in/out gauges. */
const IMF_WELLS: ReadonlyMap<string, readonly string[]> = new Map([['prr well 1', ['IMF']]]);

function norm(raw: string | null | undefined): string {
  return (raw ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

/** The filter units whose in/out pressure is logged at a site, or null for a site without a filter bank. */
export function resolveFilterBank(site: string | null | undefined): FilterBank | null {
  if (isPaviaPlantSite(site)) return { noun: 'MMF', units: PAVIA_MMF_UNITS };
  if (isWakeboardPlantSite(site)) return { noun: 'Zeomedia filter', units: WAKEBOARD_FILTER_UNITS };
  const imf = IMF_WELLS.get(norm(site));
  return imf ? { noun: 'IMF', units: imf } : null;
}

/**
 * Whether the single "Pressure (PSI)" input is shown. It is the well gauge, so plants with a filter bank use the
 * per-unit gauges instead. A value already saved on the log is still shown so it can be seen and edited.
 */
export function showsWellPressure(site: string | null | undefined, currentValue: string): boolean {
  if (!isPaviaPlantSite(site) && !isWakeboardPlantSite(site)) return true;
  return currentValue.trim() !== '';
}

function parseNonNegative(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  const text = String(raw).trim();
  if (text === '') return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

/** Flow rate in L/s from the seconds taken to fill {@link FLOW_FILL_LITERS}; null for a blank or invalid time. */
export function flowLpsFromFillSeconds(rawSeconds: unknown): number | null {
  const seconds = parseNonNegative(rawSeconds);
  if (seconds === null || seconds <= 0) return null;
  return Math.round((FLOW_FILL_LITERS / seconds) * 100) / 100;
}

/** Meter volume (reading × multiplier), rounded to 2 decimals; a blank multiplier means 1. */
export function meterVolume(rawReading: unknown, rawMultiplier: unknown): number | null {
  const reading = parseNonNegative(rawReading);
  if (reading === null) return null;
  const multiplier = parseNonNegative(rawMultiplier);
  const factor = multiplier === null ? 1 : multiplier;
  return Math.round(reading * factor * 100) / 100;
}

/** Pressure lost across a filter (in − out), or null unless both gauges are filled. */
export function pressureDrop(inPsi: number | null, outPsi: number | null): number | null {
  if (inPsi === null || outPsi === null) return null;
  return Math.round((inPsi - outPsi) * 10) / 10;
}

export function emptyFilterPressures(units: readonly string[]): FilterPressureState {
  return Object.fromEntries(units.map((u) => [u, { inPsi: '', outPsi: '' }]));
}

/** Entries that have at least one gauge reading, in unit order. */
export function buildFilterPressureEntries(
  state: FilterPressureState | undefined,
  units: readonly string[],
): FilterPressureEntry[] {
  const out: FilterPressureEntry[] = [];
  for (const unit of units) {
    const row = state?.[unit];
    if (!row) continue;
    const inPsi = parseNonNegative(row.inPsi);
    const outPsi = parseNonNegative(row.outPsi);
    if (inPsi === null && outPsi === null) continue;
    out.push({ unit, inPsi, outPsi });
  }
  return out;
}

/** Reads the saved `filterPressures` array back into form state. Unknown shapes are ignored. */
export function hydrateFilterPressures(raw: unknown): FilterPressureState {
  const state: FilterPressureState = {};
  if (!Array.isArray(raw)) return state;
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const unit = typeof row.unit === 'string' ? row.unit.trim() : '';
    if (!unit) continue;
    state[unit] = {
      inPsi: row.inPsi == null ? '' : String(row.inPsi),
      outPsi: row.outPsi == null ? '' : String(row.outPsi),
    };
  }
  return state;
}

/** Saved `filterPressures` of a stored log, parsed into numbers (used for display and reports). */
export function readFilterPressureEntries(raw: unknown): FilterPressureEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: FilterPressureEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const unit = typeof row.unit === 'string' ? row.unit.trim() : '';
    if (!unit) continue;
    const inPsi = parseNonNegative(row.inPsi);
    const outPsi = parseNonNegative(row.outPsi);
    if (inPsi === null && outPsi === null) continue;
    out.push({ unit, inPsi, outPsi });
  }
  return out;
}

/** "MMF 1: 32 in / 15 out PSI" for one filter entry. */
export function formatFilterPressure(entry: FilterPressureEntry): string {
  const parts: string[] = [];
  if (entry.inPsi !== null) parts.push(`${entry.inPsi} in`);
  if (entry.outPsi !== null) parts.push(`${entry.outPsi} out`);
  return `${entry.unit}: ${parts.join(' / ')} PSI`;
}

/** "Meter: 1234 × 10 = 12340 m³", or "Meter: 1234 m³" when there is no multiplier other than 1. */
export function formatMeterReading(rawReading: unknown, rawMultiplier: unknown): string | null {
  const reading = parseNonNegative(rawReading);
  if (reading === null) return null;
  const multiplier = parseNonNegative(rawMultiplier);
  if (multiplier === null || multiplier === 1) return `Meter: ${reading} m³`;
  return `Meter: ${reading} × ${multiplier} = ${meterVolume(reading, multiplier)} m³`;
}

function checkPsi(label: string, raw: string): string | null {
  const text = raw.trim();
  if (text === '') return null;
  const n = Number(text);
  if (!Number.isFinite(n) || n < 0 || n > MAX_PRESSURE_PSI) {
    return `${label} must be between 0 and ${MAX_PRESSURE_PSI} PSI.`;
  }
  return null;
}

export interface PumpHouseReadingInput {
  site: string | null | undefined;
  filterPressures: FilterPressureState | undefined;
  bagFilterInPsi: string;
  fillSecondsPer100L: string;
  meterMultiplier: string;
}

/** First problem found in the new readings, or null when they are valid (all of them are optional). */
export function validatePumpHouseReadings(input: PumpHouseReadingInput): string | null {
  const bank = resolveFilterBank(input.site);
  for (const unit of bank?.units ?? []) {
    const row = input.filterPressures?.[unit];
    if (!row) continue;
    const bad = checkPsi(`${unit} in pressure`, row.inPsi) ?? checkPsi(`${unit} out pressure`, row.outPsi);
    if (bad) return bad;
  }
  const bag = checkPsi('Bag filter in pressure', input.bagFilterInPsi);
  if (bag) return bag;

  const seconds = input.fillSecondsPer100L.trim();
  if (seconds !== '') {
    const n = Number(seconds);
    if (!Number.isFinite(n) || n <= 0 || n > MAX_FILL_SECONDS) {
      return `Time to fill ${FLOW_FILL_LITERS} L must be greater than 0 and at most ${MAX_FILL_SECONDS} seconds.`;
    }
  }
  const multiplier = input.meterMultiplier.trim();
  if (multiplier !== '') {
    const n = Number(multiplier);
    if (!Number.isFinite(n) || n <= 0) return 'Meter multiplier must be greater than 0.';
  }
  return null;
}

/** Form defaults for the readings added to the pump monitoring log. */
export type PumpRegisterFields = import('./meter-registry.ts').SharedMeterFields & { wellSourceId?: string; meterResetNote?: string };
export const INITIAL_PUMP_HOUSE_READINGS = {
  fillSecondsPer100L: '',
  meterMultiplier: '',
  filterPressures: {} as FilterPressureState,
  bagFilterInPsi: '',
};

/** Form values for the readings of a stored log (flow and meter reading are hydrated with the other fields). */
export function hydratePumpHouseReadings(d: Record<string, unknown>): typeof INITIAL_PUMP_HOUSE_READINGS & PumpRegisterFields {
  const text = (v: unknown) => (v == null ? '' : String(v));
  return {
    ...(typeof d.wellSourceId === 'string' ? {wellSourceId:d.wellSourceId} : {}),
    ...(typeof d.meterResetNote === 'string' ? {meterResetNote:d.meterResetNote} : {}),
    ...(typeof d.unusualReadingNote === 'string' ? {unusualReadingNote:d.unusualReadingNote} : {}),
    fillSecondsPer100L: text(d.fillSecondsPer100L),
    meterMultiplier: text(d.meterMultiplier),
    filterPressures: hydrateFilterPressures(d.filterPressures),
    bagFilterInPsi: text(d.bagFilterInPsi),
  };
}
