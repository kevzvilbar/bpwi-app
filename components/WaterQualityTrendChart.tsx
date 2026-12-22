'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { formatShortDayDate } from '@/lib/date';
import {
  computeReductionPct,
  type WaterQualityTrendPoint,
} from '@/lib/water-quality';
import { Badge, ChipButton, EmptyState } from '@/components/ui';
import { WaterQualityPlot, formatVal, rawSeriesColor } from './WaterQualityPlot';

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

  const indexOfDate = (date: string | null) => (date === null ? -1 : visiblePoints.findIndex((p) => p.date === date));
  const hoverIdx = indexOfDate(hoverDate);
  const pinnedIdx = indexOfDate(pinnedDate);
  // hover > pinned > latest day: the readout falls back to the latest reading as soon as the pointer leaves
  const resolvedActiveIdx =
    hoverIdx >= 0 ? hoverIdx : pinnedIdx >= 0 ? pinnedIdx : visiblePoints.length > 0 ? visiblePoints.length - 1 : null;
  const activePoint = resolvedActiveIdx !== null ? visiblePoints[resolvedActiveIdx] : null;
  const activeReduction =
    activePoint && mode === 'dual' ? computeReductionPct(activePoint.rawValue, activePoint.value) : null;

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
          <WaterQualityPlot
            title={title}
            unit={unit}
            decimals={decimals}
            mode={mode}
            visiblePoints={visiblePoints}
            showRaw={showRaw}
            pnsdwLimit={pnsdwLimit}
            pnsdwLabel={pnsdwLabel}
            target={target}
            targetLabel={targetLabel}
            activeIndex={resolvedActiveIdx}
            onHover={setHoverDate}
            onPin={(date) => setPinnedDate((current) => current === date ? null : date)}
          />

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
