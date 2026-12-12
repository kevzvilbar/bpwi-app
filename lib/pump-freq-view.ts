/**
 * Pure view helpers for the pump frequency chart: hover/keyboard lookups, the "since last change" delta
 * and CSV export. No `@/` imports so `node --test` runs it directly.
 */
import type { PumpFreqSeries, PumpFreqTimeline } from './pump-freq-timeline.ts';

/** VFD drives top out at 60 Hz; used for the "how hard is it running" meter. */
export const VFD_MAX_HZ = 60;

/** Frequency a pump was set to at time `t` (a step function), or null before its first reading. */
export function valueAt(series: Pick<PumpFreqSeries, 'points'>, t: number): number | null {
  let value: number | null = null;
  for (const p of series.points) {
    if (p.t <= t) value = p.hz;
    else break;
  }
  return value;
}

/** Every distinct moment any pump was read, oldest first: the stops for keyboard/hover navigation. */
export function eventTimes(timeline: Pick<PumpFreqTimeline, 'series'>): number[] {
  return [...new Set(timeline.series.flatMap((s) => s.points.map((p) => p.t)))].sort((a, b) => a - b);
}

/** Index of the entry in `times` closest to `t`, or -1 when empty. */
export function nearestIndex(times: readonly number[], t: number): number {
  if (times.length === 0) return -1;
  let best = 0;
  for (let i = 1; i < times.length; i += 1) {
    if (Math.abs(times[i]! - t) < Math.abs(times[best]! - t)) best = i;
  }
  return best;
}

export interface PumpFreqDelta {
  from: number;
  to: number;
  /** Signed change in Hz, rounded to one decimal. */
  delta: number;
}

/** The most recent change for one pump, or null when it has not changed in range. */
export function lastDelta(timeline: Pick<PumpFreqTimeline, 'changes'>, key: string): PumpFreqDelta | null {
  for (let i = timeline.changes.length - 1; i >= 0; i -= 1) {
    const c = timeline.changes[i]!;
    if (c.key === key && c.from !== null) {
      return { from: c.from, to: c.to, delta: Math.round((c.to - c.from) * 10) / 10 };
    }
  }
  return null;
}

/** Share of the 60 Hz maximum, clamped 0..100, for the little meter on each tile. */
export function loadPercent(hz: number | null): number {
  if (hz === null || !Number.isFinite(hz)) return 0;
  return Math.max(0, Math.min(100, Math.round((hz / VFD_MAX_HZ) * 100)));
}

export const isStopped = (hz: number | null): boolean => hz === 0;

const csvCell = (v: string | number): string => {
  const s = String(v);
  const safe = typeof v === 'string' && /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** One row per recorded reading (Manila time) so the chart's data can be opened in a spreadsheet. */
export function timelineToCsv(timeline: Pick<PumpFreqTimeline, 'series'>, formatTime: (t: number) => string): string {
  const rows: { t: number; label: string; hz: number }[] = [];
  for (const s of timeline.series) for (const p of s.points) rows.push({ t: p.t, label: s.label, hz: p.hz });
  rows.sort((a, b) => a.t - b.t || a.label.localeCompare(b.label));
  return ['When (Manila),Pump,Set frequency (Hz)', ...rows.map((r) => [formatTime(r.t), r.label, r.hz].map(csvCell).join(','))].join('\n');
}
