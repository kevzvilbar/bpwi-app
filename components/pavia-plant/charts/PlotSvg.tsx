'use client';

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import {
  compactNumber,
  isNum,
  labelStride,
  niceScale,
  plotMax,
  rowTotal,
  type ChartRow,
  type ChartSeries,
} from '@/lib/chart-utils';

export type PlotKind = 'bar' | 'line';

interface PlotSvgProps {
  rows: readonly ChartRow[];
  /** Visible series only. */
  series: readonly ChartSeries[];
  kind: PlotKind;
  stacked?: boolean;
  /** Larger margins, `Mon D` x labels, dashed average line, always-on points. */
  detail?: boolean;
  formatValue: (n: number) => string;
  formatAxis?: (n: number) => string;
  ariaLabel: string;
  /** Show a dashed average line (single-series detail view only). */
  avg?: number | null;
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

function parseDay(iso: string): Date {
  return new Date(`${iso}T00:00:00`);
}
export const shortDate = (iso: string) => parseDay(iso).toLocaleDateString('en-PH', { month: 'short', day: 'numeric' });
export const longDate = (iso: string) =>
  parseDay(iso).toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });

/** Split a series into runs of consecutive non-null points so missing days leave a gap instead of a false zero. */
function runs(points: { x: number; y: number | null }[]): { x: number; y: number }[][] {
  const out: { x: number; y: number }[][] = [];
  let cur: { x: number; y: number }[] = [];
  for (const p of points) {
    if (p.y === null) {
      if (cur.length) out.push(cur);
      cur = [];
    } else {
      cur.push({ x: p.x, y: p.y });
    }
  }
  if (cur.length) out.push(cur);
  return out;
}

const linePath = (pts: { x: number; y: number }[]) =>
  pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');

export default function PlotSvg({
  rows,
  series,
  kind,
  stacked = false,
  detail = false,
  formatValue,
  formatAxis,
  ariaLabel,
  avg = null,
}: PlotSvgProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [active, setActive] = useState<number | null>(null);
  const gradId = `pcg-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const read = () => {
      const r = el.getBoundingClientRect();
      const w = Math.round(r.width);
      const h = Math.round(r.height);
      setSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    read();
    if (typeof ResizeObserver === 'undefined') {
      // No layout engine (e.g. jsdom): fall back to a fixed size so the chart still renders.
      setSize((prev) => (prev.w > 0 ? prev : { w: 640, h: detail ? 400 : 220 }));
      return;
    }
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [detail]);

  // Touch has no hover: a tap sets the active day and a tap anywhere else clears it.
  useEffect(() => {
    if (active === null) return;
    const onDown = (e: PointerEvent) => {
      if (!svgRef.current?.contains(e.target as Node)) setActive(null);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [active]);

  // Nothing is drawn until the container has been measured, so the server-rendered HTML never shows a mis-scaled chart.
  const { w, h } = size;
  const ready = w > 0 && h > 0;
  const m = detail ? { t: 16, r: 18, b: 32, l: 56 } : { t: 10, r: 8, b: 24, l: 42 };
  const plotW = Math.max(10, w - m.l - m.r);
  const plotH = Math.max(10, h - m.t - m.b);
  const n = rows.length;
  const band = n > 0 ? plotW / n : plotW;
  const stackedBars = stacked && kind === 'bar' && series.length > 1;

  const scale = useMemo(() => niceScale(plotMax(rows, series, stackedBars), detail ? 5 : 4), [rows, series, stackedBars, detail]);
  const yOf = (v: number) => m.t + plotH - (v / scale.max) * plotH;
  const xMid = (i: number) => m.l + band * (i + 0.5);
  const axisFmt = formatAxis ?? ((v: number) => compactNumber(v));
  const stride = labelStride(band, detail ? 52 : 22);
  const showTotal = stacked && series.length > 1;

  const activeRow = active !== null ? rows[active] : null;

  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    if (n === 0) return;
    const cur = active ?? n;
    if (e.key === 'ArrowRight') setActive(clamp(cur + 1, 0, n - 1));
    else if (e.key === 'ArrowLeft') setActive(clamp(cur - 1, 0, n - 1));
    else if (e.key === 'Home') setActive(0);
    else if (e.key === 'End') setActive(n - 1);
    else if (e.key === 'Escape' && active !== null) {
      setActive(null);
      return; // keep Escape from also closing a parent dialog while a tooltip is open
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };

  /* ---------- tooltip (drawn in the SVG so it needs no inline styles) ---------- */
  let tooltip: React.ReactNode = null;
  if (activeRow && active !== null) {
    const lines: { key: string; label: string; color: string | null; value: string; muted: boolean }[] = series.map((s) => {
      const v = activeRow.values[s.key];
      return { key: s.key, label: s.label, color: s.color, value: isNum(v) ? formatValue(v) : 'No data', muted: !isNum(v) };
    });
    if (showTotal) {
      const t = rowTotal(activeRow, series);
      lines.push({ key: '__total', label: 'Total', color: null, value: t === null ? 'No data' : formatValue(t), muted: t === null });
    }
    const longest = Math.max(...lines.map((l) => l.label.length + l.value.length), activeRow.date.length);
    const ttW = clamp(longest * 7 + 52, 156, 280);
    const ttH = 36 + lines.length * 19;
    const cx = xMid(active);
    let tx = cx + 14;
    if (tx + ttW > w - 4) tx = cx - 14 - ttW;
    tx = Math.max(4, tx);
    const ty = Math.max(4, m.t);
    tooltip = (
      <g className="pc-tooltip" transform={`translate(${tx.toFixed(1)} ${ty})`} pointerEvents="none">
        <rect width={ttW} height={ttH} rx={10} className="pc-tt-box" />
        <text x={12} y={22} className="pc-tt-title">{longDate(activeRow.date)}</text>
        {lines.map((l, i) => {
          const y = 44 + i * 19;
          const total = l.key === '__total';
          return (
            <g key={l.key}>
              {l.color ? <circle cx={16} cy={y - 4} r={4} fill={l.color} /> : null}
              <text x={l.color ? 27 : 12} y={y} className={total ? 'pc-tt-label pc-tt-strong' : 'pc-tt-label'}>{l.label}</text>
              <text x={ttW - 12} y={y} textAnchor="end" className={l.muted ? 'pc-tt-val pc-tt-muted' : total ? 'pc-tt-val pc-tt-strong' : 'pc-tt-val'}>
                {l.value}
              </text>
            </g>
          );
        })}
      </g>
    );
  }

  const live = activeRow
    ? `${longDate(activeRow.date)}: ${series
        .map((s) => {
          const v = activeRow.values[s.key];
          return `${s.label} ${isNum(v) ? formatValue(v) : 'no data'}`;
        })
        .join(', ')}`
    : '';

  /* ---------- marks ---------- */
  const marks: React.ReactNode[] = [];
  if (kind === 'bar') {
    rows.forEach((r, i) => {
      const cx = xMid(i);
      if (rowTotal(r, series) === null) {
        marks.push(<rect key={`nd-${r.date}`} x={cx - 4} y={m.t + plotH - 1.5} width={8} height={1.5} rx={0.75} className="pc-nodata" />);
        return;
      }
      if (stackedBars) {
        const barW = clamp(band * 0.62, 3, 48);
        let acc = 0;
        series.forEach((s, si) => {
          const v = r.values[s.key];
          if (!isNum(v) || v <= 0) return;
          const y1 = yOf(acc + v);
          const hgt = Math.max(1, yOf(acc) - y1);
          acc += v;
          marks.push(
            <rect
              key={`${r.date}-${s.key}`}
              x={cx - barW / 2}
              y={y1}
              width={barW}
              height={hgt}
              rx={si === series.length - 1 ? 2 : 0}
              fill={s.color}
              className="pc-bar"
              data-on={active === i ? 'true' : undefined}
            />,
          );
        });
      } else {
        const k = series.length;
        const gap = k > 1 ? 2 : 0;
        const groupW = clamp(band * 0.74, 4, 52 * k);
        const barW = Math.max(2, (groupW - gap * (k - 1)) / k);
        series.forEach((s, si) => {
          const v = r.values[s.key];
          if (!isNum(v) || v <= 0) return;
          const x = cx - groupW / 2 + si * (barW + gap);
          const hgt = Math.max(1.5, m.t + plotH - yOf(v));
          marks.push(
            <rect
              key={`${r.date}-${s.key}`}
              x={x}
              y={m.t + plotH - hgt}
              width={barW}
              height={hgt}
              rx={Math.min(3, barW / 2)}
              fill={s.color}
              className="pc-bar"
              data-on={active === i ? 'true' : undefined}
            />,
          );
        });
      }
    });
  } else {
    series.forEach((s) => {
      const pts = rows.map((r, i) => {
        const v = r.values[s.key];
        return { x: xMid(i), y: isNum(v) ? yOf(v) : null };
      });
      const segs = runs(pts);
      if (series.length === 1) {
        segs.forEach((seg, si) => {
          if (seg.length < 2) return;
          const base = m.t + plotH;
          marks.push(
            <path
              key={`area-${s.key}-${si}`}
              d={`${linePath(seg)} L${seg[seg.length - 1].x.toFixed(1)} ${base} L${seg[0].x.toFixed(1)} ${base} Z`}
              fill={`url(#${gradId}-${s.key})`}
            />,
          );
        });
      }
      segs.forEach((seg, si) => {
        if (seg.length > 1) {
          marks.push(<path key={`ln-${s.key}-${si}`} d={linePath(seg)} fill="none" stroke={s.color} strokeWidth={detail ? 2.5 : 2} strokeLinejoin="round" strokeLinecap="round" className="pc-line" />);
        }
      });
      if (detail || n <= 16) {
        rows.forEach((r, i) => {
          const v = r.values[s.key];
          if (!isNum(v)) return;
          marks.push(<circle key={`pt-${s.key}-${r.date}`} cx={xMid(i)} cy={yOf(v)} r={active === i ? 5 : detail ? 3 : 2.5} fill={s.color} className="pc-point" />);
        });
      } else if (active !== null) {
        const v = rows[active]?.values[s.key];
        if (isNum(v)) marks.push(<circle key={`pt-a-${s.key}`} cx={xMid(active)} cy={yOf(v)} r={4.5} fill={s.color} className="pc-point" />);
      }
    });
  }

  return (
    <div ref={wrapRef} className={detail ? 'pc-plot pc-plot-detail' : 'pc-plot'}>
      {ready && (
      <svg
        ref={svgRef}
        width={w}
        height={h}
        viewBox={`0 0 ${w} ${h}`}
        className="pc-svg"
        data-hover={active !== null ? 'true' : undefined}
        role="group"
        aria-roledescription="chart"
        aria-label={`${ariaLabel}. Use left and right arrow keys to read each day.`}
        tabIndex={0}
        onKeyDown={onKey}
        onBlur={() => setActive(null)}
      >
        {kind === 'line' && series.length === 1 && (
          <defs>
            <linearGradient id={`${gradId}-${series[0].key}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={series[0].color} stopOpacity={0.22} />
              <stop offset="100%" stopColor={series[0].color} stopOpacity={0} />
            </linearGradient>
          </defs>
        )}

        {scale.ticks.map((t) => (
          <g key={`g-${t}`}>
            <line x1={m.l} x2={m.l + plotW} y1={yOf(t)} y2={yOf(t)} className={t === 0 ? 'pc-baseline' : 'pc-grid'} />
            <text x={m.l - 8} y={yOf(t) + 4} textAnchor="end" className="pc-axis-text">{axisFmt(t)}</text>
          </g>
        ))}

        {rows.map((r, i) =>
          (n - 1 - i) % stride === 0 ? (
            <text key={`x-${r.date}`} x={xMid(i)} y={h - 8} textAnchor="middle" className="pc-axis-text" data-on={active === i ? 'true' : undefined}>
              {detail ? shortDate(r.date) : r.date.slice(8, 10)}
            </text>
          ) : null,
        )}

        {active !== null && kind === 'bar' && (
          <rect x={m.l + band * active} y={m.t} width={band} height={plotH} rx={6} className="pc-cursor" />
        )}
        {active !== null && kind === 'line' && (
          <line x1={xMid(active)} x2={xMid(active)} y1={m.t} y2={m.t + plotH} className="pc-cursor-line" />
        )}

        {detail && isNum(avg) && avg > 0 && avg <= scale.max && series.length === 1 && (
          <g>
            <line x1={m.l} x2={m.l + plotW} y1={yOf(avg)} y2={yOf(avg)} className="pc-avg" />
            <text x={m.l + plotW} y={yOf(avg) - 6} textAnchor="end" className="pc-avg-text">avg {axisFmt(avg)}</text>
          </g>
        )}

        {marks}

        {rows.map((r, i) => (
          <rect
            key={`hit-${r.date}`}
            x={m.l + band * i}
            y={m.t}
            width={band}
            height={plotH}
            className="pc-hit"
            onPointerEnter={() => setActive(i)}
            onPointerMove={() => active !== i && setActive(i)}
            onPointerDown={() => setActive(i)}
            onPointerLeave={(e) => e.pointerType === 'mouse' && setActive((cur) => (cur === i ? null : cur))}
          />
        ))}

        {tooltip}
      </svg>
      )}
      <p className="pc-sr" aria-live="polite">{live}</p>
    </div>
  );
}
