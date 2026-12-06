import { buildSparklineGeometry, type SparklinePoint } from '@/lib/sparklines';

export type SparklineTone = 'accent' | 'ok' | 'warn' | 'danger';

const TONE_COLOR: Record<SparklineTone, string> = {
  accent: 'var(--accent)',
  ok: 'var(--dot-ok)',
  warn: 'var(--dot-warn)',
  danger: 'var(--dot-danger)',
};

export interface SparklineProps {
  points: readonly SparklinePoint[];
  label: string;
  unit?: string;
  tone?: SparklineTone;
  width?: number;
  height?: number;
  showSummary?: boolean;
  className?: string;
}

function fmtSparkVal(v: number): string {
  return Number.isInteger(v)
    ? v.toLocaleString('en-US')
    : v.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 1 });
}

/**
 * Compact, real-data-only SVG trend sparkline.
 * Renders nothing when fewer than 2 real historical points exist.
 */
export function Sparkline({
  points,
  label,
  unit = '',
  tone = 'accent',
  width = 112,
  height = 28,
  showSummary = true,
  className = '',
}: SparklineProps) {
  const geom = buildSparklineGeometry(points, { width, height });
  if (!geom) return null;

  const stroke = TONE_COLOR[tone];
  const unitSuffix = unit ? ` ${unit}` : '';
  const summaryText = `Last ${geom.count} days · ${fmtSparkVal(geom.min)}–${fmtSparkVal(geom.max)}${unitSuffix} a day`;
  const ariaLabel = `${label}: ${geom.count} days from ${geom.startDate} to ${geom.endDate}, latest ${fmtSparkVal(geom.latest)}${unitSuffix}, range ${fmtSparkVal(geom.min)} to ${fmtSparkVal(geom.max)}${unitSuffix}`;

  return (
    <div className={['sparkline-wrap', className].filter(Boolean).join(' ')}>
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={ariaLabel}
        style={{ overflow: 'visible', flexShrink: 0 }}
      >
        <path d={geom.areaPath} fill={stroke} fillOpacity={0.14} />
        <path
          d={geom.path}
          fill="none"
          stroke={stroke}
          strokeWidth={1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx={geom.lastX} cy={geom.lastY} r={2.4} fill={stroke} />
      </svg>
      {showSummary && (
        <span className="sparkline-meta tabular-nums" title={ariaLabel}>
          {summaryText}
        </span>
      )}
    </div>
  );
}
