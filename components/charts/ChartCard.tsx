'use client';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Bar, BarChart, Brush, CartesianGrid, Line, LineChart, ReferenceLine,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { BarChart3, Download, LineChart as LineIcon, Maximize, Maximize2, Minimize, Table2, X } from 'lucide-react';
import {
  ChartTooltip, compact, dateShort, dayTick, downloadCsv, fmt, num, palette, summarize, summarizeTotal,
  type Row, type SeriesDef,
} from './chart-kit';

export type ChartCardProps = {
  title: string;
  subtitle?: string;
  data: Row[];
  series: SeriesDef[];
  stacked?: boolean;
  digits?: number;
  prefix?: string; // e.g. '₱'
  suffix?: string; // e.g. ' kWh'
  headline?: { value: string; caption: string };
  /** Optional: lets the detail view switch 10d / 30d / 90d. Parent refetches. */
  range?: { value: number; options: number[]; onChange: (days: number) => void };
};

type Kind = 'bar' | 'line';
const focus = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500';

/* ---------- small UI pieces ---------- */

function Segmented<T extends string | number>({ label, value, options, onChange }: {
  label: string; value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[];
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex rounded-full bg-slate-100 p-0.5 text-sm">
      {options.map((o) => (
        <button
          key={String(o.value)} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}
          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 font-medium transition-colors ${focus} ${
            o.value === value ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button" onClick={onClick} aria-label={label} title={label}
      className={`grid size-9 place-items-center rounded-full text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 ${focus}`}
    >
      {children}
    </button>
  );
}

function Chips({ all, hidden, onToggle }: { all: SeriesDef[]; hidden: Set<string>; onToggle: (k: string) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {all.map((s) => {
        const off = hidden.has(s.key);
        return (
          <button
            key={s.key} type="button" aria-pressed={!off} onClick={() => onToggle(s.key)}
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ring-1 transition ${focus} ${
              off ? 'text-slate-400 ring-slate-200 line-through' : 'text-slate-700 ring-slate-200 hover:bg-slate-50'
            }`}
          >
            <span className="size-2 rounded-full" style={{ background: off ? '#cbd5e1' : s.color }} />
            {s.label}
          </button>
        );
      })}
    </div>
  );
}

/* ---------- the plot (compact + detail) ---------- */

type PlotProps = {
  data: Row[]; series: SeriesDef[]; stacked?: boolean; kind: Kind; detail?: boolean;
  digits?: number; prefix?: string; suffix?: string; avg?: number | null;
};

function Plot({ data, series, stacked, kind, detail, digits, prefix = '', suffix = '', avg }: PlotProps) {
  if (series.length === 0) {
    return <p className="grid h-full place-items-center text-sm text-slate-400">Turn on a series to see the chart.</p>;
  }
  const last = series.length - 1;
  const margin = detail ? { top: 12, right: 20, left: 4, bottom: 0 } : { top: 8, right: 4, left: 4, bottom: 0 };
  const common = [
    detail && <CartesianGrid key="grid" vertical={false} stroke={palette.grid} />,
    <XAxis
      key="x" dataKey="date" tickFormatter={detail ? dateShort : dayTick} tickLine={false}
      axisLine={{ stroke: palette.grid }} tick={{ fill: palette.muted, fontSize: 12 }}
      interval={detail ? 'preserveStartEnd' : 0} minTickGap={detail ? 16 : 0}
    />,
    detail && (
      <YAxis
        key="y" tickLine={false} axisLine={false} width={54} tick={{ fill: palette.muted, fontSize: 12 }}
        tickFormatter={(v: number) => `${prefix}${compact(v)}`}
      />
    ),
    <Tooltip
      key="tip" isAnimationActive={false}
      cursor={kind === 'bar' ? { fill: palette.cursor } : { stroke: '#94a3b8', strokeDasharray: '3 3' }}
      content={<ChartTooltip series={series} stacked={stacked} digits={digits} prefix={prefix} suffix={suffix} />}
    />,
    detail && num(avg) && (
      <ReferenceLine
        key="avg" y={avg} stroke="#94a3b8" strokeDasharray="4 4"
        label={{ value: `avg ${prefix}${compact(avg)}`, position: 'insideTopRight', fill: palette.muted, fontSize: 11 }}
      />
    ),
    detail && data.length > 14 && (
      <Brush key="brush" dataKey="date" height={24} stroke="#cbd5e1" travellerWidth={8} tickFormatter={dateShort} />
    ),
  ].filter(Boolean) as ReactNode[];

  return (
    <ResponsiveContainer width="100%" height="100%">
      {kind === 'bar' ? (
        <BarChart data={data} margin={margin} barCategoryGap={detail ? '22%' : '18%'}>
          {common}
          {series.map((s, i) => (
            <Bar
              key={s.key} dataKey={s.key} name={s.label} fill={s.color} stackId={stacked ? 'a' : undefined}
              radius={!stacked || i === last ? [4, 4, 0, 0] : 0} maxBarSize={detail ? 40 : 28} isAnimationActive={false}
            />
          ))}
        </BarChart>
      ) : (
        <LineChart data={data} margin={margin}>
          {common}
          {series.map((s) => (
            <Line
              key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={s.color} strokeWidth={2.25}
              dot={detail ? { r: 2.5 } : false} activeDot={{ r: 4 }} connectNulls={false} isAnimationActive={false}
            />
          ))}
        </LineChart>
      )}
    </ResponsiveContainer>
  );
}

/* ---------- detail / fullscreen dialog ---------- */

type DialogProps = ChartCardProps & {
  hidden: Set<string>; onToggle: (k: string) => void; onClose: () => void;
};

function DetailDialog(p: DialogProps) {
  const { title, subtitle, data, series, stacked, digits = 0, prefix = '', suffix = '', range, hidden, onToggle, onClose } = p;
  const ref = useRef<HTMLDialogElement>(null);
  const [kind, setKind] = useState<Kind>('bar');
  const [view, setView] = useState<'chart' | 'table'>('chart');
  const [isFs, setIsFs] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!el.open) el.showModal(); // native modal: focus trap + Esc + inert background
    const onFs = () => setIsFs(document.fullscreenElement === el);
    document.addEventListener('fullscreenchange', onFs);
    return () => {
      document.removeEventListener('fullscreenchange', onFs);
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    };
  }, []);

  const toggleFs = () => {
    const el = ref.current;
    if (!el) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else void el.requestFullscreen?.().catch(() => {});
  };

  const visible = series.filter((s) => !hidden.has(s.key));
  const stats = useMemo(() => summarize(data, visible), [data, visible]);
  const totals = useMemo(() => (stacked ? summarizeTotal(data, visible) : null), [data, visible, stacked]);
  const f = (n: number | null | undefined) => (num(n) ? `${prefix}${fmt(n, digits)}${suffix}` : '—');
  const avgLine = !stacked && stats.length === 1 ? stats[0].avg : null;

  return (
    <dialog
      ref={ref} onClose={onClose} aria-labelledby="chart-dialog-title"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      className="m-0 h-dvh max-h-none w-dvw max-w-none overflow-hidden bg-white p-0 text-slate-900 backdrop:bg-slate-900/50 backdrop:backdrop-blur-sm md:m-auto md:h-[min(90dvh,880px)] md:w-[min(1200px,94vw)] md:rounded-3xl md:shadow-2xl [&:fullscreen]:h-dvh [&:fullscreen]:w-dvw [&:fullscreen]:rounded-none"
    >
      <div className="flex h-full flex-col">
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 px-4 py-4 md:px-6">
          <div className="min-w-0">
            <h2 id="chart-dialog-title" className="text-lg font-semibold">{title}</h2>
            {subtitle && <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {range && (
              <Segmented
                label="Date range" value={range.value} onChange={range.onChange}
                options={range.options.map((d) => ({ value: d, label: `${d}d` }))}
              />
            )}
            <Segmented
              label="View" value={view} onChange={setView}
              options={[
                { value: 'chart', label: <><BarChart3 className="size-4" />Chart</> },
                { value: 'table', label: <><Table2 className="size-4" />Table</> },
              ]}
            />
            {view === 'chart' && (
              <Segmented
                label="Chart type" value={kind} onChange={setKind}
                options={[
                  { value: 'bar', label: <><BarChart3 className="size-4" />{stacked ? 'Stacked' : 'Bars'}</> },
                  { value: 'line', label: <><LineIcon className="size-4" />Lines</> },
                ]}
              />
            )}
            <IconButton label="Download CSV" onClick={() => downloadCsv(title, data, series)}><Download className="size-[18px]" /></IconButton>
            {typeof document !== 'undefined' && !!document.documentElement.requestFullscreen && (
              <IconButton label={isFs ? 'Exit full screen' : 'Full screen'} onClick={toggleFs}>
                {isFs ? <Minimize className="size-[18px]" /> : <Maximize className="size-[18px]" />}
              </IconButton>
            )}
            <IconButton label="Close" onClick={onClose}><X className="size-5" /></IconButton>
          </div>
        </header>

        <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-4 md:p-6">
          <Chips all={series} hidden={hidden} onToggle={onToggle} />

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {totals && (
              <div className="rounded-2xl bg-slate-900 p-4 text-white">
                <p className="text-xs text-slate-300">Total</p>
                <p className="mt-1 text-xl font-semibold tabular-nums">{f(totals.total)}</p>
                <p className="mt-1 text-xs text-slate-300">avg {f(totals.avg)}/day · peak {f(totals.peak?.value)}{totals.peak ? ` on ${dateShort(totals.peak.date)}` : ''}</p>
              </div>
            )}
            {stats.map((s) => (
              <div key={s.key} className="rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-100">
                <p className="flex items-center gap-2 text-xs text-slate-500">
                  <span className="size-2 rounded-full" style={{ background: s.color }} />{s.label}
                </p>
                <p className="mt-1 text-xl font-semibold tabular-nums">{f(s.total)}</p>
                <p className="mt-1 text-xs text-slate-500">avg {f(s.avg)}/day · peak {f(s.peak?.value)}{s.peak ? ` on ${dateShort(s.peak.date)}` : ''}</p>
                {s.missing > 0 && <p className="mt-1 text-xs font-medium text-amber-600">{s.missing} {s.missing === 1 ? 'day' : 'days'} with no data</p>}
              </div>
            ))}
          </div>

          {view === 'chart' ? (
            <div className="min-h-[320px] flex-1">
              <Plot data={data} series={visible} stacked={stacked} kind={kind} detail digits={digits} prefix={prefix} suffix={suffix} avg={avgLine} />
            </div>
          ) : (
            <div className="min-h-[320px] flex-1 overflow-auto rounded-2xl ring-1 ring-slate-100">
              <table className="w-full text-sm tabular-nums">
                <thead className="sticky top-0 bg-white">
                  <tr className="border-b border-slate-100 text-slate-500">
                    <th className="px-4 py-2.5 text-left font-medium">Date</th>
                    {visible.map((s) => <th key={s.key} className="px-4 py-2.5 text-right font-medium">{s.label}</th>)}
                    {stacked && <th className="px-4 py-2.5 text-right font-medium">Total</th>}
                  </tr>
                </thead>
                <tbody>
                  {[...data].reverse().map((r) => {
                    const vals = visible.map((s) => r[s.key]);
                    const sum = vals.filter(num).reduce((a, b) => a + b, 0);
                    return (
                      <tr key={r.date} className="border-b border-slate-50 hover:bg-slate-50/70">
                        <td className="px-4 py-2 text-slate-600">{dateShort(r.date)}</td>
                        {vals.map((v, i) => (
                          <td key={visible[i].key} className={`px-4 py-2 text-right ${num(v) ? '' : 'text-slate-300'}`} title={num(v) ? undefined : 'No data'}>{f(num(v) ? v : null)}</td>
                        ))}
                        {stacked && <td className="px-4 py-2 text-right font-medium">{f(vals.some(num) ? sum : null)}</td>}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </dialog>
  );
}

/* ---------- the card you drop into the dashboard ---------- */

export default function ChartCard(props: ChartCardProps) {
  const { title, subtitle, data, series, stacked, digits = 0, prefix = '', suffix = '', headline } = props;
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState(false);

  const toggle = (key: string) =>
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else if (series.length - prev.size > 1) next.add(key); // always keep one series on
      return next;
    });

  const visible = series.filter((s) => !hidden.has(s.key));

  return (
    <section className="flex flex-col rounded-2xl bg-white p-5 shadow-[0_1px_2px_rgba(16,24,40,.04),0_12px_28px_-16px_rgba(16,24,40,.14)] ring-1 ring-slate-200/70">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-[15px] font-semibold text-slate-900">{title}</h3>
          {subtitle && <p className="mt-0.5 line-clamp-2 text-[13px] leading-snug text-slate-500">{subtitle}</p>}
        </div>
        <IconButton label={`Expand ${title}`} onClick={() => setOpen(true)}><Maximize2 className="size-[18px]" /></IconButton>
      </div>

      {headline && (
        <div className="mt-3 flex items-baseline gap-2">
          <span className="text-2xl font-semibold tabular-nums text-slate-900">{headline.value}</span>
          <span className="text-sm text-slate-500">{headline.caption}</span>
        </div>
      )}

      <div className="mt-3"><Chips all={series} hidden={hidden} onToggle={toggle} /></div>

      <div className="mt-4 h-[200px]">
        <Plot data={data} series={visible} stacked={stacked} kind="bar" digits={digits} prefix={prefix} suffix={suffix} />
      </div>

      {open && <DetailDialog {...props} hidden={hidden} onToggle={toggle} onClose={() => setOpen(false)} />}
    </section>
  );
}
