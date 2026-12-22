import { useId, useMemo } from 'react';
import { formatShortDayDate } from '@/lib/date';
import type { WaterQualityTrendPoint } from '@/lib/water-quality';

interface PlotProps {
  title: string;
  unit: 'NTU' | 'ppm';
  decimals: number;
  mode: 'dual' | 'single';
  visiblePoints: readonly WaterQualityTrendPoint[];
  showRaw: boolean;
  pnsdwLimit: number;
  pnsdwLabel: string;
  target: number | null;
  targetLabel?: string;
  activeIndex: number | null;
  onHover: (date: string | null) => void;
  onPin: (date: string) => void;
}

export const rawSeriesColor = 'var(--accent, #6366f1)';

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

export function formatVal(val: number | null | undefined, decimals: number): string {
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

export function WaterQualityPlot({
  title, unit, decimals, mode, visiblePoints, showRaw, pnsdwLimit, pnsdwLabel,
  target, targetLabel, activeIndex, onHover, onPin,
}: PlotProps) {
  const gradId = useId().replace(/:/g, '');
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

  const yScale = useMemo(() => {
    const candidates: number[] = [pnsdwLimit];
    if (target !== null && Number.isFinite(target)) candidates.push(target);
    for (const p of visiblePoints) {
      if (p.value !== null) candidates.push(p.value);
      if (showRaw && p.rawValue !== null) candidates.push(p.rawValue);
    }
    return niceScale(Math.max(...candidates), unit === 'ppm');
  }, [visiblePoints, pnsdwLimit, target, showRaw, unit]);

  const { xFor, yFor, productCoords, rawCoords } = useMemo(() => {
    const yMax = yScale.max;
    const yFor = (val: number) => padTop + plotHeight - (Math.max(0, val) / yMax) * plotHeight;
    const xFor = (idx: number) => {
      if (visiblePoints.length <= 1) return padLeft + plotWidth / 2;
      return padLeft + 22 + (idx / (visiblePoints.length - 1)) * (plotWidth - 44);
    };
    const productCoords = visiblePoints.map((p, idx) =>
      p.value !== null ? { x: xFor(idx), y: yFor(p.value) } : null,
    );
    const rawCoords = showRaw
      ? visiblePoints.map((p, idx) => (p.rawValue !== null ? { x: xFor(idx), y: yFor(p.rawValue) } : null))
      : [];
    return { xFor, yFor, productCoords, rawCoords };
  }, [visiblePoints, showRaw, padLeft, plotWidth, yScale]);

  const yTicks = useMemo(() => Array.from({ length: 5 }, (_, i) => yScale.step * i), [yScale]);

  const productLineD = useMemo(() => buildPolylinePath(productCoords), [productCoords]);
  const rawLineD = useMemo(() => (showRaw ? buildPolylinePath(rawCoords) : ''), [rawCoords, showRaw]);

  const productAreaD = useMemo(() => {
    const valid = productCoords.filter((pt): pt is { x: number; y: number } => pt !== null);
    if (valid.length < 2) return '';
    const baseY = padTop + plotHeight;
    return `${buildPolylinePath(productCoords)} L ${valid[valid.length - 1].x.toFixed(1)} ${baseY} L ${valid[0].x.toFixed(1)} ${baseY} Z`;
  }, [productCoords]);

  const pnsdwY = yFor(pnsdwLimit);
  const targetY = target !== null && target <= yScale.max ? yFor(target) : null;
  const showInlineTargetLabel = targetY !== null && Math.abs(targetY - pnsdwY) >= 18;

  // Avoid overlapping X-axis labels when many days are plotted
  const xLabelStride =
    visiblePoints.length <= 8 ? 1 : visiblePoints.length <= 18 ? 2 : visiblePoints.length <= 32 ? 4 : 6;

  return (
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
        {activeIndex !== null && (
          <line
            x1={xFor(activeIndex)}
            y1={padTop}
            x2={xFor(activeIndex)}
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
          const isActive = activeIndex === idx;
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
              onMouseEnter={() => onHover(pt.date)}
              onMouseLeave={() => onHover(null)}
              onFocus={() => onHover(pt.date)}
              onBlur={() => onHover(null)}
              onClick={() => onPin(pt.date)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onPin(pt.date);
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
  );
}
