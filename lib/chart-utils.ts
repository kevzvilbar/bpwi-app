/**
 * Pure helpers for the Pavia production charts (axis scaling, summary stats, CSV export).
 * Kept free of React/DOM so they can be unit-tested with `node --test`.
 *
 * Missing data is `null`, never `0`, so charts, tooltips and "days with no data" counts stay honest.
 */

export interface ChartSeries {
  key: string;
  label: string;
  color: string;
}

export interface ChartRow {
  /** `YYYY-MM-DD` */
  date: string;
  values: Record<string, number | null>;
}

export interface SeriesStat extends ChartSeries {
  total: number;
  avg: number | null;
  peak: { value: number; date: string } | null;
  latest: number | null;
  /** Days with no value (null), not zeros. */
  missing: number;
}

export const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Round a raw step up to 1 / 2 / 2.5 / 5 / 10 x 10^n so axis ticks read cleanly. */
function niceStep(raw: number): number {
  if (!(raw > 0)) return 1;
  const exp = Math.floor(Math.log10(raw));
  const base = 10 ** exp;
  const f = raw / base;
  const nice = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return nice * base;
}

/** Axis from 0 up to a rounded maximum with evenly spaced ticks (always includes 0 and `max`). */
export function niceScale(maxValue: number, targetTicks = 4): { max: number; ticks: number[] } {
  const safeMax = isNum(maxValue) && maxValue > 0 ? maxValue : 1;
  const step = niceStep(safeMax / Math.max(1, targetTicks));
  const count = Math.ceil(safeMax / step - 1e-9);
  const max = step * count;
  const ticks: number[] = [];
  for (let i = 0; i <= count; i += 1) ticks.push(Number((step * i).toFixed(10)));
  return { max, ticks };
}

export function compactNumber(n: number): string {
  return new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
}

/** Sum of the given series for a row, or null when none of them has a value. */
export function rowTotal(row: ChartRow, series: readonly ChartSeries[]): number | null {
  let total = 0;
  let any = false;
  for (const s of series) {
    const v = row.values[s.key];
    if (isNum(v)) {
      total += v;
      any = true;
    }
  }
  return any ? total : null;
}

export function summarizeSeries(rows: readonly ChartRow[], series: readonly ChartSeries[]): SeriesStat[] {
  return series.map((s) => {
    let total = 0;
    let count = 0;
    let peak: SeriesStat['peak'] = null;
    let latest: number | null = null;
    for (const r of rows) {
      const v = r.values[s.key];
      if (!isNum(v)) continue;
      total += v;
      count += 1;
      latest = v;
      if (!peak || v > peak.value) peak = { value: v, date: r.date };
    }
    return { ...s, total, avg: count ? total / count : null, peak, latest, missing: rows.length - count };
  });
}

export function summarizeTotals(rows: readonly ChartRow[], series: readonly ChartSeries[]) {
  let total = 0;
  let count = 0;
  let peak: { value: number; date: string } | null = null;
  for (const r of rows) {
    const t = rowTotal(r, series);
    if (t === null) continue;
    total += t;
    count += 1;
    if (!peak || t > peak.value) peak = { value: t, date: r.date };
  }
  return { total, avg: count ? total / count : null, peak, missing: rows.length - count };
}

/** Largest value the y-axis must reach for the given layout. */
export function plotMax(rows: readonly ChartRow[], series: readonly ChartSeries[], stacked: boolean): number {
  let max = 0;
  for (const r of rows) {
    if (stacked) {
      const t = rowTotal(r, series);
      if (t !== null && t > max) max = t;
    } else {
      for (const s of series) {
        const v = r.values[s.key];
        if (isNum(v) && v > max) max = v;
      }
    }
  }
  return max;
}

/** Show every n-th x label so labels never collide. */
export function labelStride(bandWidth: number, labelWidth: number): number {
  if (!(bandWidth > 0)) return 1;
  return Math.max(1, Math.ceil(labelWidth / bandWidth));
}

function csvCell(value: string): string {
  // Quote fields with separators/quotes/newlines, and neutralise spreadsheet formula injection.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function rowsToCsv(rows: readonly ChartRow[], series: readonly ChartSeries[], includeTotal = false): string {
  const header = ['Date', ...series.map((s) => s.label), ...(includeTotal ? ['Total'] : [])];
  const lines = [header.map(csvCell).join(',')];
  for (const r of rows) {
    const cells = series.map((s) => {
      const v = r.values[s.key];
      return isNum(v) ? String(v) : '';
    });
    if (includeTotal) {
      const t = rowTotal(r, series);
      cells.push(t === null ? '' : String(Number(t.toFixed(2))));
    }
    lines.push([r.date, ...cells].map(csvCell).join(','));
  }
  return lines.join('\n');
}

/** Filesystem-safe slug for downloaded file names. */
export function slugify(text: string): string {
  const s = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return s || 'chart';
}
