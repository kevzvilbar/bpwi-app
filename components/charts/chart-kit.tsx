'use client';
// Shared helpers for ChartCard: types, formatting, stats, tooltip, CSV export.

/** Colour dot drawn as SVG so it needs no inline `style` (keeps the CSP/inline-style ratchet happy). */
export function Swatch({ color }: { color: string }) {
  return (
    <svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true" focusable="false" className="shrink-0">
      <circle cx="4" cy="4" r="4" fill={color} />
    </svg>
  );
}

export type Row = { date: string } & Record<string, string | number | null>; // date = 'YYYY-MM-DD'
export type SeriesDef = { key: string; label: string; color: string; unit?: string };

export const palette = { ink: '#0f172a', muted: '#64748b', grid: '#e8ecf2', cursor: 'rgba(15,23,42,0.05)' };

export const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export const fmt = (n: number | null | undefined, digits = 0) =>
  num(n) ? n.toLocaleString('en-PH', { minimumFractionDigits: digits, maximumFractionDigits: digits }) : '—';

export const compact = (n: number) =>
  Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n);

const asDate = (iso: string) => new Date(`${iso}T00:00:00`);
export const dayTick = (iso: string) => iso.slice(8, 10);
export const dateShort = (iso: string) => asDate(iso).toLocaleDateString('en-PH', { month: 'short', day: 'numeric' });
export const dateLong = (iso: string) =>
  asDate(iso).toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });

export type Stat = SeriesDef & {
  total: number;
  avg: number | null;
  peak: { value: number; date: string } | null;
  missing: number; // days with no value (null), not zeros
};

export function summarize(data: Row[], series: SeriesDef[]): Stat[] {
  return series.map((s) => {
    let total = 0, count = 0;
    let peak: Stat['peak'] = null;
    for (const r of data) {
      const v = r[s.key];
      if (!num(v)) continue;
      total += v;
      count++;
      if (!peak || v > peak.value) peak = { value: v, date: r.date };
    }
    return { ...s, total, avg: count ? total / count : null, peak, missing: data.length - count };
  });
}

export function summarizeTotal(data: Row[], series: SeriesDef[]) {
  const days = data
    .map((r) => {
      const vals = series.map((s) => r[s.key]).filter(num);
      return vals.length ? { date: r.date, v: vals.reduce((a, b) => a + b, 0) } : null;
    })
    .filter((d): d is { date: string; v: number } => d !== null);
  const total = days.reduce((a, d) => a + d.v, 0);
  const peak = days.reduce<{ value: number; date: string } | null>(
    (p, d) => (!p || d.v > p.value ? { value: d.v, date: d.date } : p),
    null,
  );
  return { total, avg: days.length ? total / days.length : null, peak };
}

export function ChartTooltip({
  active, payload, series, stacked, digits = 0, prefix = '', suffix = '',
}: {
  active?: boolean;
  payload?: { payload: Row }[];
  series: SeriesDef[];
  stacked?: boolean;
  digits?: number;
  prefix?: string;
  suffix?: string;
}) {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;
  const present = series.map((s) => row[s.key]).filter(num);
  const incomplete = series.length > 1 && present.length > 0 && present.length < series.length;
  const show = (v: number) => `${prefix}${fmt(v, digits)}${suffix}`;
  return (
    <div className="min-w-[190px] rounded-xl bg-white/95 p-3 text-xs shadow-xl ring-1 ring-slate-200 backdrop-blur">
      <p className="mb-2 font-semibold text-slate-900">{dateLong(row.date)}</p>
      <ul className="space-y-1.5">
        {series.map((s) => {
          const v = row[s.key];
          return (
            <li key={s.key} className="flex items-center justify-between gap-4">
              <span className="flex items-center gap-2 text-slate-600">
                <Swatch color={s.color} />
                {s.label}
              </span>
              <span className={num(v) ? 'font-medium tabular-nums text-slate-900' : 'text-slate-400'}>
                {num(v) ? show(v) : 'No data'}
              </span>
            </li>
          );
        })}
      </ul>
      {stacked && present.length > 0 && (
        <p className="mt-2 flex justify-between border-t border-slate-100 pt-2 font-semibold text-slate-900">
          <span>Total</span>
          <span className="tabular-nums">{show(present.reduce((a, b) => a + b, 0))}</span>
        </p>
      )}
      {incomplete && <p className="mt-2 text-amber-600">Some entries are missing for this day.</p>}
    </div>
  );
}

export function downloadCsv(name: string, data: Row[], series: SeriesDef[]) {
  const head = ['Date', ...series.map((s) => (s.unit ? `${s.label} (${s.unit})` : s.label))];
  const lines = data.map((r) => [r.date, ...series.map((s) => (num(r[s.key]) ? r[s.key] : ''))]);
  const csv = [head, ...lines].map((l) => l.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
  const url = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${name.replace(/[^\w]+/g, '-').toLowerCase()}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
