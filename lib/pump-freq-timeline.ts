/**
 * Pure helpers that turn a site's `pump_monitoring` history into a frequency timeline:
 * one step series per VFD plus a log of every time a set frequency changed.
 *
 * Intentionally free of `@/` path-alias imports so `node --test` executes it directly.
 */

export interface PumpFreqSource {
  id: string;
  /** ISO timestamp the reading applies to (`started_at`, falling back to `created_at`). */
  at: string;
  details: Record<string, unknown> | null | undefined;
}

export interface PumpFreqSeriesSpec {
  key: string;
  label: string;
}

export interface PumpFreqPoint {
  /** Epoch milliseconds. */
  t: number;
  hz: number;
  activityId: string;
}

export interface PumpFreqSeries {
  key: string;
  label: string;
  points: PumpFreqPoint[];
}

export interface PumpFreqChange {
  t: number;
  key: string;
  label: string;
  /** `null` for the first reading in the window. */
  from: number | null;
  to: number;
  activityId: string;
}

export interface PumpFreqTimeline {
  series: PumpFreqSeries[];
  /** Real changes only (the first reading of each pump is the baseline, not a change). */
  changes: PumpFreqChange[];
  /** Earliest and latest timestamps across all points, or `null` when there is no data. */
  range: { start: number; end: number } | null;
}

function toHz(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (typeof raw === 'string' && raw.trim() !== '') {
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

export function buildPumpFreqTimeline(
  sources: readonly PumpFreqSource[],
  specs: readonly PumpFreqSeriesSpec[],
): PumpFreqTimeline {
  const ordered = sources
    .map((s) => ({ ...s, t: Date.parse(s.at) }))
    .filter((s) => Number.isFinite(s.t))
    .sort((a, b) => a.t - b.t);

  const series: PumpFreqSeries[] = [];
  const changes: PumpFreqChange[] = [];

  for (const spec of specs) {
    const points: PumpFreqPoint[] = [];
    let prev: number | null = null;
    for (const s of ordered) {
      const hz = toHz(s.details?.[spec.key]);
      if (hz === null) continue;
      points.push({ t: s.t, hz, activityId: s.id });
      if (prev !== null && hz !== prev) {
        changes.push({ t: s.t, key: spec.key, label: spec.label, from: prev, to: hz, activityId: s.id });
      }
      prev = hz;
    }
    series.push({ key: spec.key, label: spec.label, points });
  }

  changes.sort((a, b) => a.t - b.t);
  const all = series.flatMap((s) => s.points.map((p) => p.t));
  const range = all.length ? { start: Math.min(...all), end: Math.max(...all) } : null;
  return { series, changes, range };
}

/** Formats a frequency with at most one decimal and no trailing `.0`. */
export function formatHz(hz: number): string {
  return `${Math.round(hz * 10) / 10}`;
}

export interface PumpFreqLatest {
  key: string;
  label: string;
  /** Most recent recorded frequency, or `null` when the pump has no readings in range. */
  hz: number | null;
  /** When that value was recorded. */
  at: number | null;
  /** When the value last differed from the one before it. */
  lastChangeAt: number | null;
  changeCount: number;
}

/** One row per pump for the monitor's summary tiles. */
export function summarizeLatest(timeline: PumpFreqTimeline): PumpFreqLatest[] {
  return timeline.series.map((s) => {
    const last = s.points[s.points.length - 1];
    const own = timeline.changes.filter((c) => c.key === s.key);
    return {
      key: s.key,
      label: s.label,
      hz: last?.hz ?? null,
      at: last?.t ?? null,
      lastChangeAt: own.length ? own[own.length - 1]!.t : null,
      changeCount: own.length,
    };
  });
}
