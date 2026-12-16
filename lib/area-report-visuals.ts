/**
 * Pure geometry/data helpers for the Area Report PDF charts.
 * No React here so the maths can be unit-tested.
 */

/** Donut circumference used by the SVG (r = 100 / (2π)) so 1 unit of value = 1 dash unit. */
export const DONUT_RADIUS = 15.9155;

export interface Slice {
  key: string;
  label: string;
  value: number;
}

export interface DonutArc extends Slice {
  /** Share of the total, 0-100, one decimal. */
  pct: number;
  /** stroke-dasharray value for the circle (circumference = 100). */
  dash: string;
  /** stroke-dashoffset so that the first slice starts at 12 o'clock. */
  offset: number;
  /** 0-based colour slot, stable per position. */
  tone: number;
}

/**
 * Turns slices into donut arcs: positive values only, largest first, anything beyond
 * `maxSlices` is folded into a single "Other" slice.
 */
export function buildDonutArcs(slices: readonly Slice[], maxSlices = 5): DonutArc[] {
  const positive = slices
    .filter((s) => Number.isFinite(s.value) && s.value > 0)
    .sort((a, b) => b.value - a.value);
  if (positive.length === 0) return [];

  let list: Slice[] = positive;
  if (positive.length > maxSlices) {
    const head = positive.slice(0, maxSlices - 1);
    const rest = positive.slice(maxSlices - 1);
    list = [...head, { key: '__other', label: 'Other', value: rest.reduce((sum, s) => sum + s.value, 0) }];
  }

  const total = list.reduce((sum, s) => sum + s.value, 0);
  let cumulative = 0;
  return list.map((s, i) => {
    const share = (s.value / total) * 100;
    const arc: DonutArc = {
      ...s,
      pct: Math.round(share * 10) / 10,
      dash: `${share.toFixed(3)} ${(100 - share).toFixed(3)}`,
      offset: Math.round((25 - cumulative) * 1000) / 1000,
      tone: i,
    };
    cumulative += share;
    return arc;
  });
}

/** Clamp to 0-100 and round to one decimal. */
export function clampPct(n: number | null | undefined): number {
  if (n === null || n === undefined || !Number.isFinite(n)) return 0;
  return Math.round(Math.min(100, Math.max(0, n)) * 10) / 10;
}

/** stroke-dasharray for a progress ring (circumference = 100). */
export function ringDash(pct: number | null | undefined): string {
  const p = clampPct(pct);
  return `${p} ${100 - p}`;
}

export interface PairedWidths {
  /** Bar widths as 0-100 of the track, both scaled against the larger value. */
  cur: number;
  prev: number;
}

/** Scales a current/previous pair against the larger of the two. */
export function pairedWidths(cur: number, prev: number): PairedWidths {
  const c = Number.isFinite(cur) && cur > 0 ? cur : 0;
  const p = Number.isFinite(prev) && prev > 0 ? prev : 0;
  const max = Math.max(c, p);
  if (max === 0) return { cur: 0, prev: 0 };
  return { cur: Math.round((c / max) * 1000) / 10, prev: Math.round((p / max) * 1000) / 10 };
}

/** Position (0-100) of a value on a track that runs 0..scaleMax. */
export function trackPosition(value: number | null | undefined, scaleMax: number): number {
  if (value === null || value === undefined || !Number.isFinite(value) || scaleMax <= 0) return 0;
  return clampPct((value / scaleMax) * 100);
}

export type Trend = 'up' | 'down' | 'flat';

export function trendOf(cur: number, prev: number): Trend {
  if (cur === prev) return 'flat';
  return cur > prev ? 'up' : 'down';
}

/** Tone for a change chip: lower-is-better metrics (overdue, incidents, shutdowns) invert. */
export function trendTone(cur: number, prev: number, lowerIsBetter = false): 'good' | 'bad' | 'neutral' {
  const t = trendOf(cur, prev);
  if (t === 'flat') return 'neutral';
  const rising = t === 'up';
  return rising === !lowerIsBetter ? 'good' : 'bad';
}

/** Percent of `part` in `whole`, null when whole is 0. */
export function sharePct(part: number, whole: number): number | null {
  if (!Number.isFinite(part) || !Number.isFinite(whole) || whole <= 0) return null;
  return Math.round((part / whole) * 1000) / 10;
}

/** Scale max for the PNSDW 5 NTU turbidity track: at least 6 so the limit sits clear of the end. */
export function turbidityScaleMax(...values: Array<number | null | undefined>): number {
  const top = Math.max(6, ...values.map((v) => (v !== null && v !== undefined && Number.isFinite(v) ? v : 0)));
  return Math.ceil(top);
}
