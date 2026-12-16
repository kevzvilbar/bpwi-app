/**
 * Pure geometry/data helpers for the Area Report PDF charts.
 * Zero `@/` imports so Node's native test runner executes it directly.
 */

import type { PaviaDailyVolumePoint } from './area-report-ops.ts';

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

export interface DailyBarGeometry {
  date: string;
  shortLabel: string;
  rawM3: number | null;
  rawHeightPct: number;
  valueM3: number | null;
  heightPct: number;
  distributedM3: number | null;
  distributedHeightPct: number;
  basis: PaviaDailyVolumePoint['basis'];
  isPeak: boolean;
}

export interface DailyBarChartLayout {
  bars: DailyBarGeometry[];
  scaleMax: number;
  avgM3: number | null;
  avgPct: number | null;
  peakM3: number | null;
  peakDate: string | null;
}

const WEEKDAYS_UTC = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

/** Rounds a positive maximum up to a clean 1 / 2 / 2.5 / 5 × 10^n axis ceiling. */
export function niceAxisMax(maxVal: number): number {
  if (!Number.isFinite(maxVal) || maxVal <= 0) return 100;
  const exp = Math.floor(Math.log10(maxVal));
  const base = Math.pow(10, exp);
  const norm = maxVal / base;
  const step = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
  return Math.ceil(step * base);
}

function formatDayTick(ymd: string, idx: number, total: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd);
  if (!m) return ymd;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  const day = d.getUTCDate();
  if (total <= 10) return `${WEEKDAYS_UTC[d.getUTCDay()]} ${day}`;
  if (idx === 0 || day === 1) return `${MONTHS_SHORT[d.getUTCMonth()]} ${day}`;
  return String(day);
}

function posOrNull(v: number | null | undefined): number | null {
  return v !== null && v !== undefined && Number.isFinite(v) && v > 0 ? v : null;
}

function barPct(val: number | null, scaleMax: number): number {
  return val !== null && scaleMax > 0 ? Math.max(2, clampPct((val / scaleMax) * 100)) : 0;
}

export function buildDailyColumnBars(points: readonly PaviaDailyVolumePoint[]): DailyBarChartLayout {
  let maxVal = 0;
  let sum = 0;
  let count = 0;
  let peakM3: number | null = null;
  let peakDate: string | null = null;

  for (const pt of points) {
    const raw = posOrNull(pt.rawM3);
    const mid = posOrNull(pt.valueM3);
    const dist = posOrNull(pt.distributedM3);
    for (const v of [raw, mid, dist]) {
      if (v !== null && v > maxVal) maxVal = v;
    }
    if (mid !== null) {
      sum += mid;
      count += 1;
      if (peakM3 === null || mid > peakM3) {
        peakM3 = mid;
        peakDate = pt.date;
      }
    }
  }

  const scaleMax = niceAxisMax(maxVal);
  const avgM3 = count > 0 ? Math.round((sum / count) * 10) / 10 : null;
  const avgPct = avgM3 !== null && scaleMax > 0 ? clampPct((avgM3 / scaleMax) * 100) : null;

  const bars: DailyBarGeometry[] = points.map((pt, idx) => {
    const rawM3 = posOrNull(pt.rawM3);
    const valueM3 = posOrNull(pt.valueM3);
    const distributedM3 = posOrNull(pt.distributedM3);
    return {
      date: pt.date,
      shortLabel: formatDayTick(pt.date, idx, points.length),
      rawM3,
      rawHeightPct: barPct(rawM3, scaleMax),
      valueM3,
      heightPct: barPct(valueM3, scaleMax),
      distributedM3,
      distributedHeightPct: barPct(distributedM3, scaleMax),
      basis: pt.basis,
      isPeak: valueM3 !== null && peakM3 !== null && pt.date === peakDate && valueM3 === peakM3,
    };
  });

  return { bars, scaleMax, avgM3, avgPct, peakM3, peakDate };
}
