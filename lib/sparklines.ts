/**
 * Pure real-history sparkline geometry & aggregation helpers.
 * Uses only observed historical records (never synthetic or interpolated points).
 * Intentionally free of `@/` aliases so Node's native test runner executes it directly.
 */

export interface SparklinePoint {
  date: string;
  value: number;
  label?: string;
}

export interface SparklineGeometry {
  path: string;
  areaPath: string;
  lastX: number;
  lastY: number;
  min: number;
  max: number;
  first: number;
  latest: number;
  deltaPct: number | null;
  count: number;
  startDate: string;
  endDate: string;
}

/**
 * Computes SVG polyline & soft area coordinates for >= 2 finite real data points.
 * Returns `null` when fewer than 2 real points exist so flat/fake lines are never drawn.
 */
export function buildSparklineGeometry(
  points: readonly SparklinePoint[],
  opts?: { width?: number; height?: number; pad?: number },
): SparklineGeometry | null {
  const clean = points
    .filter((pt) => typeof pt.value === 'number' && Number.isFinite(pt.value) && Boolean(pt.date))
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date));

  if (clean.length < 2) return null;

  const width = opts?.width ?? 112;
  const height = opts?.height ?? 28;
  const pad = opts?.pad ?? 2.5;
  const innerW = Math.max(1, width - pad * 2);
  const innerH = Math.max(1, height - pad * 2);

  let min = clean[0].value;
  let max = clean[0].value;
  for (const pt of clean) {
    if (pt.value < min) min = pt.value;
    if (pt.value > max) max = pt.value;
  }

  const span = max - min;
  const coords = clean.map((pt, idx) => {
    const x = pad + (idx / (clean.length - 1)) * innerW;
    const normY = span > 0 ? (pt.value - min) / span : 0.5;
    const y = pad + (1 - normY) * innerH;
    return {
      x: Math.round(x * 100) / 100,
      y: Math.round(y * 100) / 100,
    };
  });

  const path = coords.map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x},${c.y}`).join(' ');
  const bottomY = Math.round((height - pad) * 100) / 100;
  const last = coords[coords.length - 1];
  const firstCoord = coords[0];
  const areaPath = `${path} L${last.x},${bottomY} L${firstCoord.x},${bottomY} Z`;

  const first = clean[0].value;
  const latest = clean[clean.length - 1].value;
  const deltaPct = first > 0 ? Math.round(((latest - first) / first) * 1000) / 10 : null;

  return {
    path,
    areaPath,
    lastX: last.x,
    lastY: last.y,
    min,
    max,
    first,
    latest,
    deltaPct,
    count: clean.length,
    startDate: clean[0].date,
    endDate: clean[clean.length - 1].date,
  };
}

/** Aggregates positive daily backwash + flushing volumes (m3) per YYYY-MM-DD date. */
export function buildDailyWaterLossSeries(
  rows: readonly { activity_date: string; volumeM3: number }[],
): SparklinePoint[] {
  const byDate = new Map<string, number>();
  for (const row of rows) {
    if (!row.activity_date || !Number.isFinite(row.volumeM3) || row.volumeM3 <= 0) continue;
    byDate.set(row.activity_date, (byDate.get(row.activity_date) ?? 0) + row.volumeM3);
  }
  return Array.from(byDate.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, value]) => ({ date, value: Math.round(value * 100) / 100 }));
}

/** Aggregates real daily chlorine consumption from negative stock usage movements (excluding inter-site transfers). */
export function buildDailyChlorineUseSeries(
  movements: readonly { movement_date: string; quantity_delta: number; movement_type?: string }[],
): SparklinePoint[] {
  const byDate = new Map<string, number>();
  for (const m of movements) {
    if (!m.movement_date || !Number.isFinite(m.quantity_delta)) continue;
    if (m.movement_type === 'transfer_out' || m.movement_type === 'transfer_in') continue;
    if (m.movement_type !== 'activity_usage' && m.movement_type !== 'manual_usage') continue;
    if (m.quantity_delta >= 0) continue;
    byDate.set(m.movement_date, (byDate.get(m.movement_date) ?? 0) + Math.abs(m.quantity_delta));
  }
  return Array.from(byDate.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, value]) => ({ date, value: Math.round(value * 100) / 100 }));
}

/** Filters daily plant/meter metrics to real non-null finite values sorted chronologically. */
export function buildDailyMeterSeries(
  days: readonly { date: string; value: number | null | undefined }[],
): SparklinePoint[] {
  return days
    .filter((d): d is { date: string; value: number } => Boolean(d.date) && typeof d.value === 'number' && Number.isFinite(d.value))
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((d) => ({ date: d.date, value: Math.round(d.value * 100) / 100 }));
}

/** Counts real logged events per YYYY-MM-DD date sorted chronologically. */
export function buildDailyCountSeries(dates: readonly string[]): SparklinePoint[] {
  const byDate = new Map<string, number>();
  for (const d of dates) {
    if (!d) continue;
    byDate.set(d, (byDate.get(d) ?? 0) + 1);
  }
  return Array.from(byDate.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, value]) => ({ date, value }));
}
