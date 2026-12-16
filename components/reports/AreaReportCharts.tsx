import type { ReactNode } from 'react';
import type { PaviaDailyVolumePoint, PaviaDailyVolumeSummary } from '@/lib/area-report-ops';
import {
  DONUT_RADIUS,
  buildDailyColumnBars,
  buildDonutArcs,
  clampPct,
  pairedWidths,
  ringDash,
  trackPosition,
  trendOf,
  trendTone,
  type Slice,
} from '@/lib/area-report-visuals';

export function fmtNum(n: number, decimals = 0): string {
  return n.toLocaleString('en-PH', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

/* ───────────────────────── Cards ───────────────────────── */

export function VizCard({
  title,
  note,
  wide,
  accent,
  children,
}: {
  title: string;
  note?: string;
  wide?: boolean;
  accent?: 'teal' | 'navy' | 'amber';
  children: ReactNode;
}) {
  const accentCls = accent ? ` is-accent-${accent}` : '';
  return (
    <figure className={`ar-viz-card${wide ? ' is-wide' : ''}${accentCls}`}>
      <figcaption className="ar-viz-title">
        <span>{title}</span>
        {note && <span className="ar-viz-note">{note}</span>}
      </figcaption>
      {children}
    </figure>
  );
}

/* ───────────────────────── Progress ring ───────────────────────── */

export function RingGauge({
  pct,
  centerValue,
  centerLabel,
  label,
}: {
  pct: number | null;
  centerValue: string;
  centerLabel: string;
  label: string;
}) {
  return (
    <div className="ar-ring-wrap">
      <svg className="ar-ring" viewBox="0 0 36 36" role="img" aria-label={label}>
        <circle className="ar-ring-track" cx="18" cy="18" r={DONUT_RADIUS} />
        {pct !== null && (
          <circle
            className="ar-ring-value"
            cx="18"
            cy="18"
            r={DONUT_RADIUS}
            strokeDasharray={ringDash(pct)}
            strokeDashoffset={25}
          />
        )}
        <text className="ar-ring-num" x="18" y="19.2" textAnchor="middle">{centerValue}</text>
        <text className="ar-ring-cap" x="18" y="23.4" textAnchor="middle">{centerLabel}</text>
      </svg>
    </div>
  );
}

/* ───────────────────────── Donut + legend ───────────────────────── */

export function DonutChart({
  slices,
  centerValue,
  centerLabel,
  label,
  emptyText,
  unit = '',
  prefix = '',
  decimals = 0,
  maxSlices = 5,
}: {
  slices: readonly Slice[];
  centerValue: string;
  centerLabel: string;
  label: string;
  emptyText: string;
  unit?: string;
  prefix?: string;
  decimals?: number;
  maxSlices?: number;
}) {
  const arcs = buildDonutArcs(slices, maxSlices);
  if (arcs.length === 0) return <p className="ar-viz-empty">{emptyText}</p>;
  return (
    <div className="ar-donut-wrap">
      <svg className="ar-donut" viewBox="0 0 36 36" role="img" aria-label={label}>
        <circle className="ar-ring-track" cx="18" cy="18" r={DONUT_RADIUS} />
        {arcs.map((a) => (
          <circle
            key={a.key}
            className={`ar-donut-seg ar-tone-${a.tone}`}
            cx="18"
            cy="18"
            r={DONUT_RADIUS}
            strokeDasharray={a.dash}
            strokeDashoffset={a.offset}
          />
        ))}
        <text className="ar-ring-num" x="18" y="19.2" textAnchor="middle">{centerValue}</text>
        <text className="ar-ring-cap" x="18" y="23.4" textAnchor="middle">{centerLabel}</text>
      </svg>
      <ul className="ar-legend">
        {arcs.map((a) => (
          <li key={a.key}>
            <i className={`ar-dot ar-tone-${a.tone}`} aria-hidden="true" />
            <span className="ar-legend-label">{a.label}</span>
            <strong>{prefix}{fmtNum(a.value, decimals)}{unit ? ` ${unit}` : ''}</strong>
            <em>{a.pct}%</em>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ───────────────────────── Current vs previous bars ───────────────────────── */

export interface PairedRow {
  label: string;
  cur: number;
  prev: number;
  unit?: string;
  decimals?: number;
  lowerIsBetter?: boolean;
  /** Consumption-style metric: a rise or fall is not good or bad on its own. */
  neutral?: boolean;
}

function BarTrack({ width, className }: { width: number; className: string }) {
  return (
    <svg className="ar-bar-svg" viewBox="0 0 100 4" preserveAspectRatio="none" aria-hidden="true">
      <rect className="ar-bar-bg" x="0" y="0" width="100" height="4" />
      <rect className={className} x="0" y="0" width={clampPct(width)} height="4" />
    </svg>
  );
}

function ChangeChip({ row }: { row: PairedRow }) {
  const trend = trendOf(row.cur, row.prev);
  const tone = row.neutral ? 'neutral' : trendTone(row.cur, row.prev, row.lowerIsBetter);
  const arrow = trend === 'up' ? '▲' : trend === 'down' ? '▼' : '■';
  const pct = row.prev === 0 ? null : Math.round(((row.cur - row.prev) / row.prev) * 100);
  const text = trend === 'flat' ? 'no change' : pct === null ? 'new' : `${Math.abs(pct)}%`;
  return <span className={`ar-chip is-${tone}`}>{arrow} {text}</span>;
}

export function PairedBars({ rows, curLabel, prevLabel }: { rows: readonly PairedRow[]; curLabel: string; prevLabel: string }) {
  return (
    <div className="ar-paired">
      <div className="ar-paired-key" aria-hidden="true">
        <span><i className="ar-key-cur" />{curLabel}</span>
        <span><i className="ar-key-prev" />{prevLabel}</span>
      </div>
      {rows.map((r) => {
        const w = pairedWidths(r.cur, r.prev);
        const u = r.unit ? ` ${r.unit}` : '';
        const d = r.decimals ?? 0;
        return (
          <div key={r.label} className="ar-paired-row">
            <div className="ar-paired-head">
              <span>{r.label}</span>
              <ChangeChip row={r} />
            </div>
            <div className="ar-paired-line">
              <BarTrack width={w.cur} className="ar-bar-cur" />
              <strong>{fmtNum(r.cur, d)}{u}</strong>
            </div>
            <div className="ar-paired-line is-prev">
              <BarTrack width={w.prev} className="ar-bar-prev" />
              <span>{fmtNum(r.prev, d)}{u}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* ───────────────────────── Stacked status bar ───────────────────────── */

export function StackedBar({
  title,
  parts,
  emptyText,
}: {
  title: string;
  parts: ReadonlyArray<{ label: string; value: number; tone: number }>;
  emptyText: string;
}) {
  const total = parts.reduce((s, p) => s + p.value, 0);
  const segments = parts.map((p, i) => ({
    ...p,
    w: total === 0 ? 0 : (p.value / total) * 100,
    x: total === 0 ? 0 : (parts.slice(0, i).reduce((s, q) => s + q.value, 0) / total) * 100,
  }));
  return (
    <div className="ar-stack">
      <div className="ar-stack-title">{title}</div>
      {total === 0 ? (
        <p className="ar-viz-empty">{emptyText}</p>
      ) : (
        <>
          <svg className="ar-bar-svg is-tall" viewBox="0 0 100 6" preserveAspectRatio="none" role="img"
            aria-label={`${title}: ${parts.map((p) => `${p.label} ${p.value}`).join(', ')}`}>
            <rect className="ar-bar-bg" x="0" y="0" width="100" height="6" />
            {segments.map((s) => (
              <rect key={s.label} className={`ar-tone-${s.tone}`} x={s.x} y="0" width={s.w} height="6" />
            ))}
          </svg>
          <ul className="ar-legend is-inline">
            {parts.map((p) => (
              <li key={p.label}>
                <i className={`ar-dot ar-tone-${p.tone}`} aria-hidden="true" />
                <span className="ar-legend-label">{p.label}</span>
                <strong>{fmtNum(p.value)}</strong>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/* ───────────────────────── Limit track (turbidity etc.) ───────────────────────── */

export function LimitTrack({
  title,
  avg,
  peak,
  limit,
  scaleMax,
  unit,
  decimals = 2,
}: {
  title: string;
  avg: number | null;
  peak: number | null;
  limit: number;
  scaleMax: number;
  unit: string;
  decimals?: number;
}) {
  if (avg === null && peak === null) {
    return (
      <div className="ar-limit">
        <div className="ar-stack-title">{title}</div>
        <p className="ar-viz-empty">No readings in this period.</p>
      </div>
    );
  }
  const over = (peak ?? avg ?? 0) > limit;
  return (
    <div className="ar-limit">
      <div className="ar-stack-title">
        {title}
        <span className={`ar-chip ${over ? 'is-bad' : 'is-good'}`}>{over ? 'Peak over limit' : 'Within limit'}</span>
      </div>
      <svg className="ar-limit-svg" viewBox="0 0 100 10" preserveAspectRatio="none" role="img"
        aria-label={`${title}: average ${avg ?? 'n/a'} ${unit}, peak ${peak ?? 'n/a'} ${unit}, limit ${limit} ${unit}`}>
        <rect className="ar-bar-bg" x="0" y="3" width="100" height="4" />
        <rect className="ar-limit-ok" x="0" y="3" width={trackPosition(limit, scaleMax)} height="4" />
        {avg !== null && <rect className="ar-limit-avg" x="0" y="3" width={trackPosition(avg, scaleMax)} height="4" />}
        {peak !== null && <rect className={over ? 'ar-limit-peak is-over' : 'ar-limit-peak'} x={Math.max(0, trackPosition(peak, scaleMax) - 0.6)} y="1" width="1.2" height="8" />}
        <rect className="ar-limit-line" x={trackPosition(limit, scaleMax) - 0.3} y="0" width="0.6" height="10" />
      </svg>
      <div className="ar-limit-scale" aria-hidden="true">
        <span>0</span>
        <span>{fmtNum(scaleMax, 0)} {unit}</span>
      </div>
      <div className="ar-limit-read">
        <span>Avg <strong>{avg !== null ? fmtNum(avg, decimals) : '—'}</strong> {unit}</span>
        <span>Peak <strong>{peak !== null ? fmtNum(peak, decimals) : '—'}</strong> {unit}</span>
        <span className="ar-limit-legend">▎PNSDW limit {fmtNum(limit, 0)} {unit}</span>
      </div>
    </div>
  );
}

/* ───────────────────────── Horizontal ranking bars ───────────────────────── */

export function RankBars({
  rows,
  label,
}: {
  rows: ReadonlyArray<{ label: string; value: number; tone: number }>;
  label: string;
}) {
  const max = Math.max(0, ...rows.map((r) => r.value));
  return (
    <div className="ar-rank" role="img" aria-label={`${label}: ${rows.map((r) => `${r.label} ${r.value}`).join(', ')}`}>
      {rows.map((r) => (
        <div key={r.label} className="ar-rank-row">
          <span className="ar-rank-label">{r.label}</span>
          <svg className="ar-bar-svg is-tall" viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true">
            <rect className="ar-bar-bg" x="0" y="0" width="100" height="6" />
            <rect className={`ar-tone-${r.tone}`} x="0" y="0" width={max === 0 ? 0 : (r.value / max) * 100} height="6" />
          </svg>
          <strong>{fmtNum(r.value)}</strong>
        </div>
      ))}
    </div>
  );
}

/* ───────────────────────── Daily Delivered / Production column chart ───────────────────────── */

export function DailyVolumeBarChart({
  series,
  summary,
}: {
  series: readonly PaviaDailyVolumePoint[];
  summary: PaviaDailyVolumeSummary;
}) {
  if (summary.daysWithData === 0) {
    return <p className="ar-viz-empty">No daily delivered or production meter deltas recorded in this period.</p>;
  }

  const layout = buildDailyColumnBars(series);
  const { bars, scaleMax, avgM3, avgPct, peakM3, peakDate } = layout;
  const W = 680;
  const H = 176;
  const padL = 48;
  const padR = 14;
  const padT = 20;
  const padB = 28;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const stepW = bars.length > 0 ? plotW / bars.length : plotW;
  const barW = Math.min(34, stepW * 0.62);
  const dense = bars.length > 14;
  const tickEvery = bars.length > 20 ? 5 : dense ? 2 : 1;
  const midVal = Math.round(scaleMax / 2);

  const badgeText =
    summary.mode === 'production'
      ? 'Production fallback · delivered meter unavailable'
      : summary.mode === 'mixed'
        ? `Delivered + Production fallback (${summary.fallbackDays}d)`
        : 'Delivered meter';
  const badgeCls = summary.mode === 'delivered' ? 'is-good' : 'is-warn';

  return (
    <div className="ar-daily-chart">
      <div className="ar-daily-meta">
        <span className={`ar-chip ${badgeCls}`}>{badgeText}</span>
        <div className="ar-daily-stats">
          {avgM3 !== null && <span>Avg <strong>{fmtNum(avgM3, 0)}</strong> m³/d</span>}
          {peakM3 !== null && <span>Peak <strong>{fmtNum(peakM3, 0)}</strong> m³{peakDate ? ` (${peakDate.slice(5)})` : ''}</span>}
          <span>Total <strong>{fmtNum(summary.totalM3, 0)}</strong> m³</span>
        </div>
      </div>

      <svg
        className="ar-col-svg"
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`Daily water chart (${badgeText}): total ${fmtNum(summary.totalM3, 0)} m³ across ${summary.daysWithData} days`}
      >
        <line className="ar-grid-line" x1={padL} y1={padT} x2={padL + plotW} y2={padT} />
        <line className="ar-grid-line" x1={padL} y1={padT + plotH / 2} x2={padL + plotW} y2={padT + plotH / 2} />
        <line className="ar-grid-axis" x1={padL} y1={padT + plotH} x2={padL + plotW} y2={padT + plotH} />

        <text className="ar-axis-lbl" x={padL - 6} y={padT + 3} textAnchor="end">{fmtNum(scaleMax)}</text>
        <text className="ar-axis-lbl" x={padL - 6} y={padT + plotH / 2 + 3} textAnchor="end">{fmtNum(midVal)}</text>
        <text className="ar-axis-lbl" x={padL - 6} y={padT + plotH + 3} textAnchor="end">0</text>

        {bars.map((b, i) => {
          const x = padL + i * stepW + (stepW - barW) / 2;
          const cx = padL + i * stepW + stepW / 2;
          const baseBottom = padT + plotH;
          const showTick = !dense || i === 0 || i === bars.length - 1 || i % tickEvery === 0;
          const showVal = b.valueM3 !== null && (!dense || b.isPeak);
          if (b.valueM3 === null) {
            return (
              <g key={b.date}>
                <rect className="ar-col-missing" x={x} y={baseBottom - 2} width={barW} height={2} rx={1} />
                {showTick && <text className="ar-axis-lbl" x={cx} y={baseBottom + 15} textAnchor="middle">{b.shortLabel}</text>}
              </g>
            );
          }
          const h = (b.heightPct / 100) * plotH;
          const y = baseBottom - h;
          const cls = `${b.basis === 'production' ? 'ar-col-production' : 'ar-col-delivered'}${b.isPeak ? ' is-peak' : ''}`;
          return (
            <g key={b.date}>
              <rect className={cls} x={x} y={y} width={barW} height={h} rx={3} ry={3} />
              {showVal && (
                <text className={`ar-col-val${b.isPeak ? ' is-peak' : ''}`} x={cx} y={Math.max(10, y - 4)} textAnchor="middle">
                  {fmtNum(b.valueM3, 0)}
                </text>
              )}
              {showTick && <text className="ar-axis-lbl" x={cx} y={baseBottom + 15} textAnchor="middle">{b.shortLabel}</text>}
            </g>
          );
        })}

        {avgPct !== null && (
          <line
            className="ar-avg-line"
            x1={padL}
            y1={padT + plotH * (1 - avgPct / 100)}
            x2={padL + plotW}
            y2={padT + plotH * (1 - avgPct / 100)}
          />
        )}
      </svg>

      <div className="ar-daily-legend" aria-hidden="true">
        {summary.deliveredDays > 0 && <span><i className="ar-dot ar-dot-deliv" />Delivered (m³)</span>}
        {summary.fallbackDays > 0 && <span><i className="ar-dot ar-dot-prod" />Production fallback (delivered unavailable)</span>}
        {avgM3 !== null && <span><i className="ar-avg-swatch" />Daily avg ({fmtNum(avgM3, 0)} m³)</span>}
      </div>
    </div>
  );
}
