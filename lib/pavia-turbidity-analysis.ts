/**
 * Pure calculations behind the "PAC dose vs raw turbidity" and "Recovery vs raw turbidity" charts.
 * No React, no data access: it takes the per-day metrics the Pavia summary already computes.
 *
 * Honesty rules:
 *  - A day is used only when both values exist. Missing is never treated as 0.
 *  - A day with no logged PAC has no dose (we cannot tell "not dosed" from "not logged").
 *  - A day still waiting on the next morning's meter reading, with an incomplete window, or spanning more than
 *    one day of meter readings is skipped, because its meter volumes do not match that day's own chemicals.
 *  - A trend line needs at least MIN_TREND_POINTS days and is a pattern, not proof.
 */

export const MIN_TREND_POINTS = 10;
export const MAX_ANALYSIS_MONTHS = 24;
export const DEFAULT_ANALYSIS_MONTHS = 12;

export interface TurbidityDayInput {
  date: string;
  rawTurbidityNtu: number | null;
  pacDoseMgL: number | null;
  recoveryPct: number | null;
  meterWindow: 'complete' | 'pending' | 'incomplete';
  meterSpanDays: number | null;
}

export interface TurbidityPoint {
  date: string;
  /** `YYYY-MM` */
  month: string;
  turbidityNtu: number;
  value: number;
}

export type TurbidityMetric = 'pacDoseMgL' | 'recoveryPct';

export interface TrendLine {
  slope: number;
  intercept: number;
  r2: number;
}

export interface TurbidityBand {
  label: string;
  /** Inclusive lower bound, exclusive upper bound (null = open ended). */
  from: number;
  to: number | null;
  days: number;
  median: number | null;
}

export interface TurbidityAnalysis {
  points: TurbidityPoint[];
  /** Days in range that had a usable window but were left out because a needed value was missing. */
  excluded: number;
  /** Days skipped because their meter window is pending, incomplete or spans several days. */
  skippedWindow: number;
  bands: TurbidityBand[];
  trend: TrendLine | null;
}

export const TURBIDITY_BANDS: ReadonlyArray<{ label: string; from: number; to: number | null }> = [
  { label: '<10', from: 0, to: 10 },
  { label: '10–25', from: 10, to: 25 },
  { label: '25–50', from: 25, to: 50 },
  { label: '50–100', from: 50, to: 100 },
  { label: '>100', from: 100, to: null },
];

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** Ordinary least squares. Returns null when there are too few points or no spread in x. */
export function fitTrend(points: ReadonlyArray<{ x: number; y: number }>, minPoints = MIN_TREND_POINTS): TrendLine | null {
  const n = points.length;
  if (n < minPoints) return null;
  const mx = points.reduce((a, p) => a + p.x, 0) / n;
  const my = points.reduce((a, p) => a + p.y, 0) / n;
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (const p of points) {
    sxx += (p.x - mx) ** 2;
    sxy += (p.x - mx) * (p.y - my);
    syy += (p.y - my) ** 2;
  }
  if (sxx === 0) return null;
  const slope = sxy / sxx;
  const intercept = my - slope * mx;
  const r2 = syy === 0 ? 0 : (sxy * sxy) / (sxx * syy);
  return { slope, intercept, r2 };
}

export function bandMedians(points: readonly TurbidityPoint[]): TurbidityBand[] {
  return TURBIDITY_BANDS.map((b) => {
    const inBand = points.filter((p) => p.turbidityNtu >= b.from && (b.to === null || p.turbidityNtu < b.to));
    return { ...b, days: inBand.length, median: median(inBand.map((p) => p.value)) };
  });
}

const windowUsable = (d: TurbidityDayInput) =>
  d.meterWindow === 'complete' && (d.meterSpanDays === null || d.meterSpanDays <= 1);

/** Pair each usable day's raw turbidity with the chosen metric and derive bands and the trend line. */
export function analyzeTurbidity(days: readonly TurbidityDayInput[], metric: TurbidityMetric): TurbidityAnalysis {
  const points: TurbidityPoint[] = [];
  let excluded = 0;
  let skippedWindow = 0;
  for (const d of days) {
    if (!windowUsable(d)) {
      if (d.rawTurbidityNtu !== null || d[metric] !== null) skippedWindow += 1;
      continue;
    }
    const x = d.rawTurbidityNtu;
    const y = d[metric];
    if (!isNum(x) || !isNum(y) || x < 0) {
      if (x !== null || y !== null) excluded += 1;
      continue;
    }
    points.push({ date: d.date, month: d.date.slice(0, 7), turbidityNtu: x, value: y });
  }
  return {
    points,
    excluded,
    skippedWindow,
    bands: bandMedians(points),
    trend: fitTrend(points.map((p) => ({ x: p.turbidityNtu, y: p.value }))),
  };
}

const pad = (n: number) => String(n).padStart(2, '0');
const toYmd = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

/** Rolling window ending `today`: for 12 months on 2026-12-12 it starts 2025-12-13. Month ends are clamped. */
export function rollingRange(today: string, months: number): { from: string; to: string } {
  const [y, m, day] = today.split('-').map(Number);
  const back = new Date(Date.UTC(y, m - 1 - months, 1));
  const lastOfTarget = new Date(Date.UTC(back.getUTCFullYear(), back.getUTCMonth() + 1, 0)).getUTCDate();
  const start = new Date(Date.UTC(back.getUTCFullYear(), back.getUTCMonth(), Math.min(day, lastOfTarget)));
  start.setUTCDate(start.getUTCDate() + 1);
  return { from: toYmd(start), to: today };
}

/** Normalizes a requested range: swaps reversed dates and limits the span to MAX_ANALYSIS_MONTHS. */
export function clampAnalysisRange(from: string, to: string): { from: string; to: string; clamped: boolean } {
  const [a, b] = from <= to ? [from, to] : [to, from];
  const earliest = rollingRange(b, MAX_ANALYSIS_MONTHS).from;
  return a < earliest ? { from: earliest, to: b, clamped: true } : { from: a, to: b, clamped: false };
}

/** Distinct, ordered months present in the points, for the colour legend. */
export const monthsPresent = (points: readonly TurbidityPoint[]): string[] =>
  [...new Set(points.map((p) => p.month))].sort();
