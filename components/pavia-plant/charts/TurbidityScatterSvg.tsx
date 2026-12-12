'use client';

import { niceScale } from '@/lib/chart-utils';
import type { TrendLine, TurbidityPoint } from '@/lib/pavia-turbidity-analysis';

const W = 560;
const H = 300;
const M = { l: 48, r: 14, t: 12, b: 38 };

/** One colour per calendar month (index 0 = January) so wet and dry months separate visually. */
export const MONTH_COLORS = [
  '#2563eb', '#0891b2', '#059669', '#65a30d', '#ca8a04', '#ea580c',
  '#dc2626', '#c026d3', '#7c3aed', '#4f46e5', '#0d9488', '#64748b',
];
export const monthColor = (ym: string) => MONTH_COLORS[(Number(ym.slice(5, 7)) - 1 + 12) % 12];

interface Props {
  points: readonly TurbidityPoint[];
  trend: TrendLine | null;
  xLabel: string;
  yLabel: string;
  /** Optional horizontal reference line, e.g. minimum recovery target. */
  refLine?: { value: number; label: string } | null;
  formatY: (n: number) => string;
  ariaLabel: string;
}

/** Dependency-free scatter plot: turbidity (x) vs a daily value (y), coloured by month, optional trend line. */
export default function TurbidityScatterSvg({ points, trend, xLabel, yLabel, refLine = null, formatY, ariaLabel }: Props) {
  const xMax = niceScale(Math.max(1, ...points.map((p) => p.turbidityNtu))).max;
  const yTop = Math.max(1, ...points.map((p) => p.value), refLine?.value ?? 0);
  const ys = niceScale(yTop);
  const x = (v: number) => M.l + (v / xMax) * (W - M.l - M.r);
  const y = (v: number) => H - M.b - (v / ys.max) * (H - M.t - M.b);
  const xTicks = niceScale(xMax).ticks;
  const trendY = (v: number) => Math.min(ys.max, Math.max(0, trend ? trend.slope * v + trend.intercept : 0));

  return (
    <svg className="pc-scatter" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={ariaLabel}>
      {ys.ticks.map((t) => (
        <g key={`y${t}`}>
          <line className="pc-scatter-grid" x1={M.l} x2={W - M.r} y1={y(t)} y2={y(t)} />
          <text className="pc-scatter-tick" x={M.l - 6} y={y(t) + 4} textAnchor="end">{formatY(t)}</text>
        </g>
      ))}
      {xTicks.map((t) => (
        <text key={`x${t}`} className="pc-scatter-tick" x={x(t)} y={H - M.b + 16} textAnchor="middle">{t}</text>
      ))}
      <text className="pc-scatter-axis" x={(M.l + W - M.r) / 2} y={H - 4} textAnchor="middle">{xLabel}</text>
      <text className="pc-scatter-axis" x={12} y={(M.t + H - M.b) / 2} textAnchor="middle" transform={`rotate(-90 12 ${(M.t + H - M.b) / 2})`}>{yLabel}</text>
      {refLine && refLine.value <= ys.max && (
        <g>
          <line className="pc-scatter-ref" x1={M.l} x2={W - M.r} y1={y(refLine.value)} y2={y(refLine.value)} />
          <text className="pc-scatter-tick" x={W - M.r} y={y(refLine.value) - 4} textAnchor="end">{refLine.label}</text>
        </g>
      )}
      {points.map((p) => (
        <circle key={p.date} cx={x(p.turbidityNtu)} cy={y(p.value)} r={4} fill={monthColor(p.month)} fillOpacity={0.8}>
          <title>{`${p.date}: ${p.turbidityNtu} NTU, ${formatY(p.value)}`}</title>
        </circle>
      ))}
      {trend && (
        <line className="pc-scatter-trend" x1={x(0)} y1={y(trendY(0))} x2={x(xMax)} y2={y(trendY(xMax))} />
      )}
    </svg>
  );
}
