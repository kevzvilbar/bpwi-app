'use client';

import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { formatHz, type PumpFreqChange, type PumpFreqTimeline } from '@/lib/pump-freq-timeline';
import { eventTimes, isStopped, nearestIndex, valueAt } from '@/lib/pump-freq-view';

const MAX_LOG_ROWS = 50;

/** Colour plus dash and marker shape so the pumps stay distinguishable without relying on colour alone. */
export const SERIES_STYLES = [
  { color: 'var(--text)', dash: undefined, marker: 'circle' },
  { color: 'var(--teal)', dash: '6 3', marker: 'square' },
  { color: 'var(--warn-fg)', dash: '2 3', marker: 'diamond' },
] as const;

const tickFmt = new Intl.DateTimeFormat('en-PH', {
  timeZone: 'Asia/Manila',
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
});
export const formatPumpTime = (t: number) => tickFmt.format(new Date(t));

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

function Marker({ kind, x, y, color, r }: { kind: string; x: number; y: number; color: string; r: number }) {
  if (kind === 'square') return <rect x={x - r} y={y - r} width={r * 2} height={r * 2} fill={color} />;
  if (kind === 'diamond') {
    return <polygon points={`${x},${y - r - 1} ${x + r + 1},${y} ${x},${y + r + 1} ${x - r - 1},${y}`} fill={color} />;
  }
  return <circle cx={x} cy={y} r={r} fill={color} />;
}

/** Swatch drawn with the same stroke, dash and marker as the pump's line in the chart. */
export function PumpSwatch({ index }: { index: number }) {
  const st = SERIES_STYLES[index % SERIES_STYLES.length]!;
  return (
    <svg width={26} height={12} aria-hidden="true" focusable="false" className="pf-swatch">
      <line x1={0} x2={26} y1={6} y2={6} stroke={st.color} strokeWidth={2} strokeDasharray={st.dash} />
      <Marker kind={st.marker} x={13} y={6} color={st.color} r={3} />
    </svg>
  );
}

function usePlotSize(detail: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => {
      const r = el.getBoundingClientRect();
      const w = Math.round(r.width);
      const h = Math.round(r.height);
      setSize((p) => (p.w === w && p.h === h ? p : { w, h }));
    };
    read();
    if (typeof ResizeObserver === 'undefined') {
      setSize((p) => (p.w > 0 ? p : { w: 720, h: detail ? 420 : 260 })); // no layout engine (jsdom)
      return;
    }
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [detail]);
  return { ref, ...size };
}

function PumpPlot({
  timeline,
  hidden,
  detail,
}: {
  timeline: PumpFreqTimeline;
  hidden: ReadonlySet<string>;
  detail: boolean;
}) {
  const { series, range } = timeline;
  const { ref, w, h } = usePlotSize(detail);
  const svgRef = useRef<SVGSVGElement>(null);
  const [active, setActive] = useState<number | null>(null);
  const times = useMemo(() => eventTimes(timeline), [timeline]);
  const shown = series.map((s, i) => ({ s, i })).filter(({ s }) => !hidden.has(s.key) && s.points.length > 0);

  // Touch has no hover: a tap sets the moment and a tap elsewhere clears it.
  useEffect(() => {
    if (active === null) return;
    const onDown = (e: globalThis.PointerEvent) => {
      if (!svgRef.current?.contains(e.target as Node)) setActive(null);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [active]);

  if (!range) return null;
  const m = detail ? { t: 28, r: 22, b: 34, l: 50 } : { t: 24, r: 14, b: 30, l: 42 };
  const ready = w > 0 && h > 0;
  const plotW = Math.max(10, w - m.l - m.r);
  const plotH = Math.max(10, h - m.t - m.b);

  const hzAll = shown.flatMap(({ s }) => s.points.map((p) => p.hz));
  const lo = hzAll.length ? Math.min(...hzAll) : 0;
  const hi = hzAll.length ? Math.max(...hzAll) : 60;
  // Round the span up to a multiple of 4 so the five gridlines land on whole, evenly spaced Hz values.
  const yMin = Math.max(0, Math.floor(lo - 2));
  const ySpan = Math.max(4, Math.ceil((Math.ceil(hi + 2) - yMin) / 4) * 4);
  // A single reading has no width; give it room so the dot sits mid-chart.
  const pad = range.end === range.start ? 30 * 60_000 : 0;
  const x0 = range.start - pad;
  const xSpan = range.end + pad - x0;
  const px = (t: number) => m.l + ((t - x0) / xSpan) * plotW;
  const py = (hz: number) => m.t + (1 - (hz - yMin) / ySpan) * plotH;
  const yTicks = Array.from({ length: 5 }, (_, i) => yMin + (ySpan * i) / 4);
  const xCount = Math.max(2, Math.min(detail ? 8 : 5, Math.floor(plotW / (detail ? 150 : 120))));
  const xTicks = Array.from({ length: xCount }, (_, i) => x0 + (xSpan * i) / (xCount - 1));
  const anyStopped = shown.some(({ s }) => s.points.some((p) => isStopped(p.hz)));

  const activeT = active !== null ? times[active] : undefined;
  const readout =
    activeT === undefined
      ? ''
      : `${formatPumpTime(activeT)}: ${shown
          .map(({ s }) => {
            const v = valueAt(s, activeT);
            return `${s.label} ${v === null ? 'no reading' : isStopped(v) ? 'stopped' : `${formatHz(v)} Hz`}`;
          })
          .join(', ')}`;

  const moveTo = (clientX: number) => {
    const box = svgRef.current?.getBoundingClientRect();
    if (!box || times.length === 0) return;
    const t = x0 + ((clientX - box.left - m.l) / plotW) * xSpan;
    setActive(nearestIndex(times, t));
  };
  const onPointer = (e: PointerEvent<SVGRectElement>) => {
    if (e.pointerType === 'mouse' && e.type === 'pointerleave') return;
    moveTo(e.clientX);
  };
  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    const n = times.length;
    if (n === 0) return;
    const cur = active ?? n;
    if (e.key === 'ArrowRight') setActive(clamp(cur + 1, 0, n - 1));
    else if (e.key === 'ArrowLeft') setActive(clamp(cur - 1, 0, n - 1));
    else if (e.key === 'Home') setActive(0);
    else if (e.key === 'End') setActive(n - 1);
    else if (e.key === 'Escape' && active !== null) {
      setActive(null);
      e.stopPropagation(); // keep Escape from also closing a parent dialog while a readout is open
      return;
    } else return;
    e.preventDefault();
  };

  let tooltip: React.ReactNode = null;
  if (activeT !== undefined) {
    const cx = px(activeT);
    const rows = shown.map(({ s, i }) => ({ s, i, v: valueAt(s, activeT) }));
    const longest = Math.max(...rows.map(({ s }) => s.label.length), 8);
    const ttW = Math.max(detail ? 232 : 214, 38 + longest * 7 + 12 + 78);
    const ttH = 38 + rows.length * 21;
    let tx = cx + 14;
    if (tx + ttW > w - 4) tx = cx - 14 - ttW;
    tx = Math.max(4, tx);
    tooltip = (
      <g className="pf-tooltip" transform={`translate(${tx.toFixed(1)} ${m.t})`} pointerEvents="none">
        <rect width={ttW} height={ttH} rx={10} className="pf-tt-box" />
        <text x={12} y={23} className="pf-tt-title">{formatPumpTime(activeT)}</text>
        {rows.map(({ s, i, v }, r) => {
          const y = 46 + r * 21;
          const st = SERIES_STYLES[i % SERIES_STYLES.length]!;
          return (
            <g key={s.key}>
              <line x1={12} x2={30} y1={y - 4} y2={y - 4} stroke={st.color} strokeWidth={2} strokeDasharray={st.dash} />
              <text x={38} y={y} className="pf-tt-label">{s.label}</text>
              <text x={ttW - 12} y={y} textAnchor="end" className={v === null ? 'pf-tt-val pf-tt-muted' : 'pf-tt-val'}>
                {v === null ? 'No reading' : isStopped(v) ? 'Stopped' : `${formatHz(v)} Hz`}
              </text>
            </g>
          );
        })}
      </g>
    );
  }

  return (
    <>
    <div ref={ref} className={`pf-plot${detail ? ' pf-plot-detail' : ''}`}>
      {ready && (
        <svg
          ref={svgRef}
          width={w}
          height={h}
          className="pf-svg"
          role="img"
          tabIndex={0}
          aria-label={`Set frequency over time for ${shown.map(({ s }) => s.label).join(', ')}. Use the left and right arrow keys to step through readings.`}
          onKeyDown={onKey}
          onBlur={() => setActive(null)}
        >
          {yTicks.map((v) => (
            <g key={`y${v}`}>
              <line x1={m.l} x2={w - m.r} y1={py(v)} y2={py(v)} className="pf-grid" />
              <text x={m.l - 8} y={py(v) + 4} textAnchor="end" className="pf-axis">{v}</text>
            </g>
          ))}
          <text x={m.l - 8} y={m.t - 14} textAnchor="end" className="pf-axis pf-axis-unit">Hz</text>
          {xTicks.map((t, i) => (
            <text
              key={`x${i}`}
              x={px(t)}
              y={h - 10}
              textAnchor={i === 0 ? 'start' : i === xTicks.length - 1 ? 'end' : 'middle'}
              className="pf-axis"
            >
              {formatPumpTime(t)}
            </text>
          ))}
          {activeT !== undefined && <line x1={px(activeT)} x2={px(activeT)} y1={m.t} y2={m.t + plotH} className="pf-cross" />}
          {shown.map(({ s, i }) => {
            const st = SERIES_STYLES[i % SERIES_STYLES.length]!;
            let d = '';
            s.points.forEach((p, idx) => {
              d += idx === 0 ? `M${px(p.t)},${py(p.hz)}` : ` H${px(p.t)} V${py(p.hz)}`;
            });
            d += ` H${px(Math.max(range.end, s.points[s.points.length - 1]!.t))}`;
            const dim = activeT !== undefined;
            return (
              <g key={s.key}>
                <path d={d} fill="none" stroke={st.color} strokeWidth={detail ? 2.4 : 2} strokeDasharray={st.dash} opacity={dim ? 0.55 : 1} />
                {s.points.map((p) => (
                  <Marker key={`${s.key}-${p.t}`} kind={st.marker} x={px(p.t)} y={py(p.hz)} color={st.color} r={detail ? 3.5 : 3} />
                ))}
                {activeT !== undefined &&
                  (() => {
                    const v = valueAt(s, activeT);
                    return v === null ? null : <circle cx={px(activeT)} cy={py(v)} r={6} fill="none" stroke={st.color} strokeWidth={2} />;
                  })()}
              </g>
            );
          })}
          <rect
            x={m.l}
            y={m.t}
            width={plotW}
            height={plotH}
            className="pf-hit"
            onPointerMove={onPointer}
            onPointerDown={onPointer}
            onPointerLeave={(e) => e.pointerType === 'mouse' && setActive(null)}
          />
          {tooltip}
        </svg>
      )}
      <p className="pc-sr" role="status" aria-live="polite">{readout}</p>
    </div>
    {anyStopped && <p className="pf-note">0 Hz means the pump was stopped at that reading.</p>}
    </>
  );
}

export function PumpChangeLog({ changes }: { changes: readonly PumpFreqChange[] }) {
  const shown = changes.slice(-MAX_LOG_ROWS).reverse();
  const hidden = changes.length - shown.length;
  return (
    <div className="stack-xs">
      <div className="text-secondary-xs font-bold">Frequency changes</div>
      {shown.length > 0 ? (
        <div className="responsive-table-wrap">
          <table className="data-table pf-log">
            <thead>
              <tr>
                <th>When (Manila)</th>
                <th>Pump</th>
                <th>Change</th>
                <th className="pf-num">Δ Hz</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((c) => {
                const delta = c.from === null ? null : Math.round((c.to - c.from) * 10) / 10;
                return (
                  <tr key={`${c.key}-${c.t}`}>
                    <td>{formatPumpTime(c.t)}</td>
                    <td>{c.label}</td>
                    <td className="font-bold">
                      {c.from === null ? '' : `${formatHz(c.from)} → `}
                      {formatHz(c.to)} Hz
                    </td>
                    <td className={`pf-num pf-delta${delta === null || delta === 0 ? '' : delta > 0 ? ' is-up' : ' is-down'}`}>
                      {delta === null ? '' : `${delta > 0 ? '+' : ''}${formatHz(delta)}`}
                    </td>
                  </tr>
                );
              })}
              {hidden > 0 && (
                <tr>
                  <td colSpan={4}>
                    {hidden} older change{hidden === 1 ? '' : 's'} not shown
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="text-secondary-xs">No frequency changes recorded in this period.</div>
      )}
    </div>
  );
}

/**
 * Step chart of VFD set frequencies (hover, touch or arrow keys to read exact values, chips to isolate a pump)
 * plus the change log. Colours come from theme tokens, so it follows dark mode.
 */
export default function PumpFrequencyChart({ timeline, detail = false }: { timeline: PumpFreqTimeline; detail?: boolean }) {
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set());
  if (!timeline.range) return null;
  const toggle = (key: string) =>
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else if (timeline.series.length - prev.size > 1) next.add(key); // always keep at least one pump on
      return next;
    });
  return (
    <div className={`pf-chart${detail ? ' pf-chart-detail' : ''}`}>
      <div className="pf-chips" role="group" aria-label="Pumps shown">
        {timeline.series.map((s, i) => (
          <button key={s.key} type="button" className="pf-chip" aria-pressed={!hidden.has(s.key)} onClick={() => toggle(s.key)}>
            <PumpSwatch index={i} />
            {s.label}
          </button>
        ))}
      </div>
      <PumpPlot timeline={timeline} hidden={hidden} detail={detail} />
      <PumpChangeLog changes={timeline.changes} />
    </div>
  );
}
