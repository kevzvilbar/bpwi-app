'use client';

import { useId, useMemo, useState, type ReactNode } from 'react';
import { formatShortDayDate } from '@/lib/date';
import {
  computeReductionPct,
  type WaterQualityTrendPoint,
} from '@/lib/water-quality';
import { Badge, ChipButton, EmptyState } from '@/components/ui';

export interface WaterQualityTrendChartProps {
  title: string;
  subtitle?: string;
  unit: 'NTU' | 'ppm';
  decimals?: number;
  mode: 'dual' | 'single';
  points: readonly WaterQualityTrendPoint[];
  pnsdwLimit: number;
  pnsdwLabel?: string;
  targetLimit?: number | null;
  targetLabel?: string;
  /** When true in dual mode, adds a Product Focus toggle to keep low product readings legible beside muddy raw spikes. */
  allowProductFocusToggle?: boolean;
  emptyTitle?: string;
  emptyHint?: string;
  emptyAction?: ReactNode;
}

/** Smallest "round" step (1, 2, 2.5, 5 x 10^n) that is at least `raw`. */
function niceStep(raw: number): number {
  const pow = 10 ** Math.floor(Math.log10(raw));
  const f = raw / pow;
  const nice = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return nice * pow;
}

/**
 * Y scale with four equal intervals whose ticks are round numbers (0/200/400/600/800, not 0/175/350/525/700).
 * Padded so the highest value and the limit line never touch the top edge.
 */
function niceScale(maxVal: number, isTds: boolean): { max: number; step: number } {
  if (!Number.isFinite(maxVal) || maxVal <= 0) {
    const step = isTds ? 200 : 2;
    return { max: step * 4, step };
  }
  const step = niceStep((maxVal * 1.1) / 4);
  return { max: step * 4, step };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-12-08" -> "8 Dec": same day/month style as the readout strip ("Tue, 8 Dec"), not "12-08" (month-day vs day-month). */
function axisDateLabel(ymd: string): string {
  const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return ymd.slice(5);
  return `${Number(m[2])} ${MONTHS[Number(m[1]) - 1] ?? m[1]}`;
}

function formatVal(val: number | null | undefined, decimals: number): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return val.toFixed(decimals);
}

function buildPolylinePath(coords: ReadonlyArray<{ x: number; y: number } | null>): string {
  let d = '';
  let penDown = false;
  for (const pt of coords) {
    if (!pt) {
      penDown = false;
      continue;
    }
    d += `${penDown ? ' L ' : 'M '}${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`;
    penDown = true;
  }
  return d.trim();
}

export default function WaterQualityTrendChart({
  title,
  subtitle,
  unit,
  decimals = unit === 'NTU' ? 2 : 0,
  mode,
  points,
  pnsdwLimit,
  pnsdwLabel = `PNSDW ${pnsdwLimit.toFixed(unit === 'NTU' ? 1 : 0)} ${unit}`,
  targetLimit = null,
  targetLabel,
  allowProductFocusToggle = false,
  emptyTitle,
  emptyHint,
  emptyAction,
}: WaterQualityTrendChartProps) {
  const gradId = useId().replace(/:/g, '');
  const [focusProductOnly, setFocusProductOnly] = useState(false);
  // Hover/focus is transient and must not outlive the pointer; a click pins a day until clicked again. Both are
  // keyed by date (not array index) so they survive toggling Product Focus, which changes which days are visible.
  const [hoverDate, setHoverDate] = useState<string | null>(null);
  const [pinnedDate, setPinnedDate] = useState<string | null>(null);
  // A plant target equal to (or looser than) the legal limit adds nothing: its line hides under the PNSDW line.
  const target = targetLimit !== null && Number.isFinite(targetLimit) && targetLimit < pnsdwLimit ? targetLimit : null;

  const visiblePoints = useMemo(
    () =>
      points.filter((p) =>
        focusProductOnly ? p.value !== null : p.value !== null || (mode === 'dual' && p.rawValue !== null),
      ),
    [points, focusProductOnly, mode],
  );

  const hasRawSeries = useMemo(
    () => mode === 'dual' && points.some((p) => p.rawValue !== null),
    [mode, points],
  );
  const hasProductSeries = useMemo(() => points.some((p) => p.value !== null), [points]);

  const showRaw = mode === 'dual' && hasRawSeries && !focusProductOnly;
  const canToggleFocus = allowProductFocusToggle && mode === 'dual' && hasRawSeries && hasProductSeries;

  const summaryStats = useMemo(() => {
    const vals = points.map((p) => p.value).filter((v): v is number => v !== null);
    const raws = points.map((p) => p.rawValue).filter((v): v is number => v !== null);
    const latestPt = [...points].reverse().find((p) => p.value !== null) ?? null;
    const avgVal = vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
    const maxVal = vals.length > 0 ? Math.max(...vals) : null;
    const avgRaw = raws.length > 0 ? raws.reduce((a, b) => a + b, 0) / raws.length : null;
    const exceedanceDays = vals.filter((v) => v > pnsdwLimit).length;
    // Removal compares like with like: only days that have BOTH a raw and a product reading. Dividing the average of
    // all raw readings by the average of all product readings mixes different days and overstates removal.
    const paired = points.filter((p) => p.value !== null && p.rawValue !== null);
    const pairedRaw = paired.length > 0 ? paired.reduce((a, p) => a + (p.rawValue as number), 0) / paired.length : null;
    const pairedProduct = paired.length > 0 ? paired.reduce((a, p) => a + (p.value as number), 0) / paired.length : null;
    const reductionPct = mode === 'dual' ? computeReductionPct(pairedRaw, pairedProduct) : null;
    return {
      pairedDays: paired.length,
      rawDays: raws.length,
      latest: latestPt?.value ?? null,
      latestDate: latestPt?.date ?? null,
      latestRaw: latestPt?.rawValue ?? null,
      avgVal,
      maxVal,
      avgRaw,
      exceedanceDays,
      reductionPct,
    };
  }, [points, pnsdwLimit, mode]);

  const complianceTone: 'danger' | 'warn' | 'ok' | 'neutral' =
    summaryStats.latest === null
      ? 'neutral'
      : summaryStats.latest > pnsdwLimit
        ? 'danger'
        : target !== null && summaryStats.latest > target
          ? 'warn'
          : 'ok';

  const complianceLabel =
    summaryStats.latest === null
      ? 'No product reading'
      : summaryStats.latest > pnsdwLimit
        ? 'Exceeds PNSDW'
        : target !== null && summaryStats.latest > target
          ? 'Above Target'
          : 'PNSDW Compliant';

  const padLeft = unit === 'ppm' ? 44 : 40;
  const padRight = 18;
  const padTop = 20;
  const padBottom = 26;
  const plotHeight = 152;
  const svgHeight = padTop + plotHeight + padBottom;
  const isDenseTimeline = visiblePoints.length > 10;
  const pointStep = visiblePoints.length <= 14 ? 38 : visiblePoints.length <= 24 ? 28 : 22;
  const plotWidth = isDenseTimeline
    ? Math.max(460, Math.max(1, visiblePoints.length - 1) * pointStep + 36)
    : 460;
  const svgWidth = padLeft + plotWidth + padRight;

  // Accessible indigo/violet tone that holds contrast in both light and dark themes
  const rawSeriesColor = 'var(--accent, #6366f1)';

  const yScale = useMemo(() => {
    const candidates: number[] = [pnsdwLimit];
    if (target !== null && Number.isFinite(target)) candidates.push(target);
    for (const p of visiblePoints) {
      if (p.value !== null) candidates.push(p.value);
      if (showRaw && p.rawValue !== null) candidates.push(p.rawValue);
    }
    return niceScale(Math.max(...candidates), unit === 'ppm');
  }, [visiblePoints, pnsdwLimit, target, showRaw, unit]);

  const yMax = yScale.max;
  const yFor = (val: number) => padTop + plotHeight - (Math.max(0, val) / yMax) * plotHeight;
  const xFor = (idx: number) => {
    if (visiblePoints.length <= 1) return padLeft + plotWidth / 2;
    return padLeft + 22 + (idx / (visiblePoints.length - 1)) * (plotWidth - 44);
  };

  const yTicks = useMemo(() => Array.from({ length: 5 }, (_, i) => yScale.step * i), [yScale]);

  const productCoords = useMemo(
    () => visiblePoints.map((p, idx) => (p.value !== null ? { x: xFor(idx), y: yFor(p.value) } : null)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [visiblePoints, yMax, plotWidth],
  );

  const rawCoords = useMemo(
    () =>
      showRaw
        ? visiblePoints.map((p, idx) => (p.rawValue !== null ? { x: xFor(idx), y: yFor(p.rawValue) } : null))
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [visiblePoints, yMax, plotWidth, showRaw],
  );

  const productLineD = useMemo(() => buildPolylinePath(productCoords), [productCoords]);
  const rawLineD = useMemo(() => (showRaw ? buildPolylinePath(rawCoords) : ''), [rawCoords, showRaw]);

  const productAreaD = useMemo(() => {
    const valid = productCoords.filter((pt): pt is { x: number; y: number } => pt !== null);
    if (valid.length < 2) return '';
    const baseY = padTop + plotHeight;
    return `${buildPolylinePath(productCoords)} L ${valid[valid.length - 1].x.toFixed(1)} ${baseY} L ${valid[0].x.toFixed(1)} ${baseY} Z`;
  }, [productCoords]);

  const indexOfDate = (date: string | null) => (date === null ? -1 : visiblePoints.findIndex((p) => p.date === date));
  const hoverIdx = indexOfDate(hoverDate);
  const pinnedIdx = indexOfDate(pinnedDate);
  // hover > pinned > latest day: the readout falls back to the latest reading as soon as the pointer leaves
  const resolvedActiveIdx =
    hoverIdx >= 0 ? hoverIdx : pinnedIdx >= 0 ? pinnedIdx : visiblePoints.length > 0 ? visiblePoints.length - 1 : null;
  const activePoint = resolvedActiveIdx !== null ? visiblePoints[resolvedActiveIdx] : null;
  const activeReduction =
    activePoint && mode === 'dual' ? computeReductionPct(activePoint.rawValue, activePoint.value) : null;

  const pnsdwY = yFor(pnsdwLimit);
  const targetY = target !== null && target <= yMax ? yFor(target) : null;
  const showInlineTargetLabel = targetY !== null && Math.abs(targetY - pnsdwY) >= 18;

  // Avoid overlapping X-axis labels when many days are plotted
  const xLabelStride =
    visiblePoints.length <= 8 ? 1 : visiblePoints.length <= 18 ? 2 : visiblePoints.length <= 32 ? 4 : 6;

  return (
    <div
      className="card card-pad stack-xs wq-card-start"
      data-testid={`wq-chart-${unit.toLowerCase()}`}
    >
      <div className="row-between-wrap">
        <div>
          <div className="wq-title-row">
            <strong className="fs-title-sm">{title}</strong>
            <Badge tone={complianceTone} size="sm">
              {complianceLabel}
            </Badge>
          </div>
          {subtitle && <div className="text-secondary-xs">{subtitle}</div>}
        </div>

        <div className="row-wrap">
          {canToggleFocus && (
            <div className="row-xs" role="group" aria-label={`${title} scale mode`}>
              <ChipButton
                size="xs"
                active={!focusProductOnly}
                onClick={() => setFocusProductOnly(false)}
              >
                Raw + Product
              </ChipButton>
              <ChipButton
                size="xs"
                active={focusProductOnly}
                onClick={() => setFocusProductOnly(true)}
              >
                Product Focus
              </ChipButton>
            </div>
          )}
        </div>
      </div>

      {/* Compact inline legend + tabular KPI readout (zero noisy pills) */}
      <div
        className="row-between-wrap text-secondary-xs wq-summary"
      >
        <div className="row-wrap tabular-nums wq-gap-10">
          <span>
            Latest:{' '}
            <strong
              className={
                complianceTone === 'danger' ? 'wq-tone-danger' : complianceTone === 'warn' ? 'wq-tone-warn' : 'wq-tone-text'
              }
            >
              {summaryStats.latest !== null ? `${formatVal(summaryStats.latest, decimals)} ${unit}` : '—'}
            </strong>
          </span>
          <span>
            Avg: <strong>{summaryStats.avgVal !== null ? `${formatVal(summaryStats.avgVal, decimals)} ${unit}` : '—'}</strong>
          </span>
          <span>
            Peak: <strong>{summaryStats.maxVal !== null ? `${formatVal(summaryStats.maxVal, decimals)} ${unit}` : '—'}</strong>
          </span>
          {mode === 'dual' && summaryStats.avgRaw !== null && (
            <span>
              Raw Avg: <strong>{formatVal(summaryStats.avgRaw, decimals)} {unit}</strong>
              {summaryStats.reductionPct !== null
                ? ` (${summaryStats.reductionPct.toFixed(1)}% removal${
                    summaryStats.pairedDays !== summaryStats.rawDays
                      ? ` · ${summaryStats.pairedDays} paired day${summaryStats.pairedDays === 1 ? '' : 's'}`
                      : ''
                  })`
                : ''}
            </span>
          )}
          {summaryStats.exceedanceDays > 0 && (
            <span className="wq-danger-strong">
              {summaryStats.exceedanceDays}d &gt; PNSDW
            </span>
          )}
        </div>

        <div className="row-wrap wq-gap-10">
          <span className="row-xs">
            <svg width="14" height="8" aria-hidden="true">
              <line x1="0" y1="4" x2="14" y2="4" stroke="var(--teal, #0d9488)" strokeWidth="2.2" />
              <circle cx="7" cy="4" r="2.6" fill="var(--teal, #0d9488)" />
            </svg>
            <span>{mode === 'dual' ? 'Product' : 'Site'}</span>
          </span>
          {showRaw && (
            <span className="row-xs">
              <svg width="14" height="8" aria-hidden="true">
                <line x1="0" y1="4" x2="14" y2="4" stroke={rawSeriesColor} strokeWidth="1.8" strokeDasharray="3 2" />
                <rect x="4.8" y="1.8" width="4.4" height="4.4" fill="var(--surface)" stroke={rawSeriesColor} strokeWidth="1.4" transform="rotate(45 7 4)" />
              </svg>
              <span>Raw Intake</span>
            </span>
          )}
          <span className="row-xs">
            <svg width="14" height="8" aria-hidden="true">
              <line x1="0" y1="4" x2="14" y2="4" stroke="var(--danger)" strokeWidth="1.5" strokeDasharray="4 2" />
            </svg>
            <span>{pnsdwLabel}</span>
          </span>
          {target !== null && targetLabel && (
            <span className="row-xs">
              <svg width="14" height="8" aria-hidden="true">
                <line x1="0" y1="4" x2="14" y2="4" stroke="var(--warn-fg)" strokeWidth="1.4" strokeDasharray="2 2" />
              </svg>
              <span>{targetLabel}</span>
            </span>
          )}
        </div>
      </div>

      {visiblePoints.length === 0 ? (
        <EmptyState
          minHeight={136}
          title={emptyTitle ?? `No ${unit === 'NTU' ? 'Turbidity' : 'TDS'} readings logged yet`}
          description={
            emptyHint ??
            'Log Pump House Monitoring or Water Quality Sampling readings to render trends against PNSDW limits.'
          }
          action={emptyAction}
        />
      ) : (
        <>
          <div className={isDenseTimeline ? 'scroll-x' : undefined}>
            <svg
              viewBox={`0 0 ${svgWidth} ${svgHeight}`}
              className="wq-svg"
              style={isDenseTimeline ? { minWidth: svgWidth } : undefined}
              role="img"
              aria-label={`${title} chart showing ${visiblePoints.length} logged day${visiblePoints.length === 1 ? '' : 's'}`}
            >
              <defs>
                <linearGradient id={`wq-grad-${gradId}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--teal, #0d9488)" stopOpacity="0.18" />
                  <stop offset="100%" stopColor="var(--teal, #0d9488)" stopOpacity="0.01" />
                </linearGradient>
              </defs>

              {/* Y-axis horizontal grid lines & tabular tick labels */}
              {yTicks.map((tick) => {
                const y = yFor(tick);
                return (
                  <g key={`yt-${tick}`}>
                    <line
                      x1={padLeft}
                      y1={y}
                      x2={svgWidth - padRight}
                      y2={y}
                      stroke="var(--border-subtle, var(--border))"
                      strokeWidth="1"
                    />
                    <text
                      x={padLeft - 6}
                      y={y + 3}
                      textAnchor="end"
                      fontSize="10"
                      fill="var(--text-secondary)"
                      className="tabular-nums"
                    >
                      {unit === 'ppm' ? Math.round(tick) : Number(tick.toFixed(1))}
                    </text>
                  </g>
                );
              })}

              {/* Optional Pavia internal filtration target line */}
              {targetY !== null && target !== null && (
                <g>
                  <line
                    x1={padLeft}
                    y1={targetY}
                    x2={svgWidth - padRight}
                    y2={targetY}
                    stroke="var(--warn-fg)"
                    strokeWidth="1.25"
                    strokeDasharray="2 3"
                    opacity="0.9"
                  />
                  {showInlineTargetLabel && targetLabel && (
                    <text
                      x={padLeft + 6}
                      y={Math.max(padTop + 10, targetY - 4)}
                      textAnchor="start"
                      fontSize="9.5"
                      fontWeight="600"
                      fill="var(--warn-fg)"
                      className="wq-halo"
                    >
                      {targetLabel}
                    </text>
                  )}
                </g>
              )}

              {/* PNSDW 2017 Compliance Reference Line */}
              <g>
                <line
                  x1={padLeft}
                  y1={pnsdwY}
                  x2={svgWidth - padRight}
                  y2={pnsdwY}
                  stroke="var(--danger)"
                  strokeWidth="1.5"
                  strokeDasharray="6 4"
                />
                <text
                  x={padLeft + 6}
                  y={Math.max(padTop + 10, pnsdwY - 5)}
                  textAnchor="start"
                  fontSize="10"
                  fontWeight="700"
                  fill="var(--danger)"
                  className="wq-halo wq-halo-lg"
                >
                  {pnsdwLabel}
                </text>
              </g>

              {/* Subtle Product / Site area fill */}
              {productAreaD && <path d={productAreaD} fill={`url(#wq-grad-${gradId})`} />}

              {/* Raw Intake dashed series (Pavia dual mode) */}
              {showRaw && rawLineD && (
                <path
                  d={rawLineD}
                  fill="none"
                  stroke={rawSeriesColor}
                  strokeWidth="1.8"
                  strokeDasharray="4 3"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              )}

              {/* Product / Site solid series */}
              {productLineD && (
                <path
                  d={productLineD}
                  fill="none"
                  stroke="var(--teal, #0d9488)"
                  strokeWidth="2.2"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              )}

              {/* Active vertical crosshair */}
              {resolvedActiveIdx !== null && (
                <line
                  x1={xFor(resolvedActiveIdx)}
                  y1={padTop}
                  x2={xFor(resolvedActiveIdx)}
                  y2={padTop + plotHeight}
                  stroke="var(--text-secondary)"
                  strokeWidth="1"
                  strokeDasharray="2 2"
                  opacity="0.45"
                />
              )}

              {/* Interactive columns, markers & X-axis labels */}
              {visiblePoints.map((pt, idx) => {
                const cx = xFor(idx);
                const prodPt = productCoords[idx];
                const rawPt = showRaw ? rawCoords[idx] : null;
                const isActive = resolvedActiveIdx === idx;
                const exceedsPnsdw = pt.value !== null && pt.value > pnsdwLimit;
                const exceedsTarget = !exceedsPnsdw && target !== null && pt.value !== null && pt.value > target;
                const showLabel =
                  idx === 0 || idx === visiblePoints.length - 1 || idx % xLabelStride === 0;
                const hitW = Math.max(20, pointStep);

                const ariaSummary = [
                  formatShortDayDate(pt.date),
                  mode === 'dual' && pt.rawValue !== null ? `Raw ${formatVal(pt.rawValue, decimals)} ${unit}` : null,
                  pt.value !== null
                    ? `${mode === 'dual' ? 'Product' : 'Reading'} ${formatVal(pt.value, decimals)} ${unit}`
                    : null,
                  exceedsPnsdw ? 'Exceeds PNSDW limit' : exceedsTarget ? 'Above plant target' : null,
                ]
                  .filter(Boolean)
                  .join(', ');

                return (
                  <g
                    key={pt.date}
                    role="button"
                    tabIndex={0}
                    aria-label={ariaSummary}
                    className="wq-hit"
                    onMouseEnter={() => setHoverDate(pt.date)}
                    onMouseLeave={() => setHoverDate(null)}
                    onFocus={() => setHoverDate(pt.date)}
                    onBlur={() => setHoverDate(null)}
                    onClick={() => setPinnedDate((cur) => (cur === pt.date ? null : pt.date))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setPinnedDate((cur) => (cur === pt.date ? null : pt.date));
                      }
                    }}
                  >
                    <title>{ariaSummary}</title>
                    <rect
                      x={cx - hitW / 2}
                      y={padTop}
                      width={hitW}
                      height={plotHeight}
                      fill="transparent"
                    />

                    {/* Raw hollow diamond marker */}
                    {rawPt && (
                      <rect
                        x={rawPt.x - (isActive ? 4 : 3.2)}
                        y={rawPt.y - (isActive ? 4 : 3.2)}
                        width={isActive ? 8 : 6.4}
                        height={isActive ? 8 : 6.4}
                        fill="var(--surface)"
                        stroke={rawSeriesColor}
                        strokeWidth={isActive ? 2 : 1.6}
                        transform={`rotate(45 ${rawPt.x} ${rawPt.y})`}
                      />
                    )}

                    {/* Product / Site circular node with compliance emphasis */}
                    {prodPt && (
                      <>
                        {exceedsPnsdw && (
                          <circle
                            cx={prodPt.x}
                            cy={prodPt.y}
                            r={isActive ? 7.2 : 5.8}
                            fill="none"
                            stroke="var(--danger)"
                            strokeWidth="1.5"
                            opacity="0.75"
                          />
                        )}
                        <circle
                          cx={prodPt.x}
                          cy={prodPt.y}
                          r={isActive ? 4.5 : 3.5}
                          fill={
                            exceedsPnsdw
                              ? 'var(--danger)'
                              : exceedsTarget
                                ? 'var(--warn-fg)'
                                : 'var(--teal, #0d9488)'
                          }
                          stroke="var(--surface)"
                          strokeWidth="1.5"
                        />
                      </>
                    )}

                    {showLabel && (
                      <text
                        x={cx}
                        y={svgHeight - 6}
                        textAnchor="middle"
                        fontSize="10"
                        fontWeight={isActive ? '700' : '400'}
                        fill={isActive ? 'var(--text)' : 'var(--text-secondary)'}
                        className="tabular-nums"
                      >
                        {axisDateLabel(pt.date)}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>

          {visiblePoints.length === 1 && (
            <div className="text-secondary-xs">
              Only 1 day logged so far. A trend line appears once 2 or more days have readings.
            </div>
          )}

          {/* Synchronized point-inspection readout strip */}
          {activePoint && (
            <div
              className="row-between-wrap text-xs tabular-nums wq-readout"
            >
              <div className="row-wrap wq-gap-10">
                <strong>{formatShortDayDate(activePoint.date)}</strong>
                {mode === 'dual' && (
                  <span>
                    Raw:{' '}
                    <strong style={{ color: rawSeriesColor }}>
                      {activePoint.rawValue !== null ? `${formatVal(activePoint.rawValue, decimals)} ${unit}` : '—'}
                    </strong>
                  </span>
                )}
                <span>
                  {mode === 'dual' ? 'Product' : 'Reading'}:{' '}
                  <strong
                    className={
                      activePoint.value !== null && activePoint.value > pnsdwLimit
                        ? 'wq-tone-danger'
                        : activePoint.value !== null && target !== null && activePoint.value > target
                          ? 'wq-tone-warn'
                          : 'wq-tone-teal'
                    }
                  >
                    {activePoint.value !== null ? `${formatVal(activePoint.value, decimals)} ${unit}` : '—'}
                  </strong>
                </span>
                {activeReduction !== null && (
                  <span className="text-secondary-xs">
                    Removal: <strong>{activeReduction.toFixed(1)}%</strong>
                  </span>
                )}
              </div>
              <div className="text-secondary-xs">
                {activePoint.sourceLabels.length > 0 ? activePoint.sourceLabels.join(' + ') : 'Daily Summary'}
                {activePoint.sampleCount > 1 ? ` · ${activePoint.sampleCount} logs` : ''}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
