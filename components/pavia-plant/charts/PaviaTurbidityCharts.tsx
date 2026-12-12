'use client';

import { useEffect, useMemo, useState } from 'react';
import { loadPaviaAnalysisInputs, type PaviaAnalysisInputs } from '@/lib/pavia-analysis-api';
import { buildPaviaPlantSummary, DEFAULT_PAVIA_PLANT_CONFIG, type PaviaPlantConfigRow } from '@/lib/pavia-plant-ops';
import {
  DEFAULT_ANALYSIS_MONTHS,
  MIN_TREND_POINTS,
  analyzeTurbidity,
  clampAnalysisRange,
  monthsPresent,
  rollingRange,
  type TurbidityAnalysis,
  type TurbidityMetric,
} from '@/lib/pavia-turbidity-analysis';
import { formatNumber } from '@/lib/number-format';
import TurbidityScatterSvg from './TurbidityScatterSvg';

type Preset = '12' | '6' | '3' | 'custom';
const PRESET_MONTHS: Record<Exclude<Preset, 'custom'>, number> = { '12': 12, '6': 6, '3': 3 };

interface Props {
  today: string;
  plantConfig?: Partial<PaviaPlantConfigRow> | null;
}

const EMPTY: PaviaAnalysisInputs = { readings: [], priorReading: null, nextReading: null, activities: [], error: '' };

function BandBars({ analysis, unit }: { analysis: TurbidityAnalysis; unit: string }) {
  const max = Math.max(1, ...analysis.bands.map((b) => b.median ?? 0));
  return (
    <table className="data-table" aria-label={`Median ${unit} by raw turbidity band`}>
      <thead>
        <tr><th>Raw turbidity (NTU)</th><th>Days</th><th>Median {unit}</th><th aria-hidden="true" /></tr>
      </thead>
      <tbody>
        {analysis.bands.map((b) => (
          <tr key={b.label}>
            <td>{b.label}</td>
            <td>{b.days}</td>
            <td>{b.median === null ? '—' : formatNumber(b.median, 1)}</td>
            <td className="pc-band-cell">
              {b.median !== null && (
                <svg viewBox="0 0 100 8" width="100%" height="8" role="presentation" preserveAspectRatio="none">
                  <rect className="pc-band-bar" x="0" y="0" width={(b.median / max) * 100} height="8" rx="2" />
                </svg>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function ChartBlock({ title, metric, analysis, unit, yLabel, refLine }: {
  title: string;
  metric: TurbidityMetric;
  analysis: TurbidityAnalysis;
  unit: string;
  yLabel: string;
  refLine?: { value: number; label: string } | null;
}) {
  const n = analysis.points.length;
  const months = monthsPresent(analysis.points);
  return (
    <section className="pc-card" aria-label={title}>
      <div className="pc-card-head">
        <div className="pc-card-titles">
          <h3>{title}</h3>
          <p>
            {n} {n === 1 ? 'day' : 'days'} plotted, {analysis.excluded} excluded (missing a value)
            {analysis.skippedWindow > 0 ? `, ${analysis.skippedWindow} skipped (meter window not complete)` : ''}
          </p>
        </div>
      </div>
      {n === 0 ? (
        <p className="pc-turb-note">No days have both values in this range yet.</p>
      ) : (
        <>
          <TurbidityScatterSvg
            points={analysis.points}
            trend={analysis.trend}
            xLabel="Raw turbidity (NTU)"
            yLabel={yLabel}
            refLine={refLine}
            formatY={(v) => formatNumber(v, metric === 'recoveryPct' ? 0 : 1)}
            ariaLabel={`${title} scatter chart`}
          />
          <div className="pc-month-legend" aria-label="Month colours">
            {months.map((m) => (
              <span key={m}>
                <span className={`pc-month-dot pc-month-dot-${Number(m.slice(5, 7)) - 1}`} />
                {m}
              </span>
            ))}
          </div>
          <p className="pc-turb-note">
            {analysis.trend
              ? `Dashed line: straight-line fit (R² ${analysis.trend.r2.toFixed(2)}). It shows a pattern, not proof.`
              : `Trend line appears once at least ${MIN_TREND_POINTS} days are plotted.`}
          </p>
          <BandBars analysis={analysis} unit={unit} />
        </>
      )}
    </section>
  );
}

/** PAC dose and recovery vs raw turbidity. Own date range (rolling 12 months by default), computed in the browser. */
export default function PaviaTurbidityCharts({ today, plantConfig = null }: Props) {
  const [preset, setPreset] = useState<Preset>('12');
  const [customFrom, setCustomFrom] = useState(() => rollingRange(today, DEFAULT_ANALYSIS_MONTHS).from);
  const [customTo, setCustomTo] = useState(today);
  const [inputs, setInputs] = useState<PaviaAnalysisInputs>(EMPTY);
  const [loading, setLoading] = useState(true);

  const range = useMemo(
    () => (preset === 'custom' ? clampAnalysisRange(customFrom, customTo) : { ...rollingRange(today, PRESET_MONTHS[preset]), clamped: false }),
    [preset, customFrom, customTo, today],
  );

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void loadPaviaAnalysisInputs(range.from, range.to).then((res) => {
      if (cancelled) return;
      setInputs(res);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [range.from, range.to]);

  const days = useMemo(
    () =>
      buildPaviaPlantSummary({
        fromDate: range.from,
        toDate: range.to,
        today,
        readings: inputs.readings,
        priorReading: inputs.priorReading,
        nextReading: inputs.nextReading,
        alignToOperatingDay: true,
        activities: inputs.activities,
        plantConfig,
      }).days,
    [range.from, range.to, today, inputs, plantConfig],
  );

  const pac = useMemo(() => analyzeTurbidity(days, 'pacDoseMgL'), [days]);
  const recovery = useMemo(() => analyzeTurbidity(days, 'recoveryPct'), [days]);
  const minRecovery = plantConfig?.min_recovery_pct ?? DEFAULT_PAVIA_PLANT_CONFIG.min_recovery_pct;

  return (
    <div className="stack-sm" aria-busy={loading}>
      <div className="pc-turb-toolbar">
        <strong>Raw turbidity vs PAC dose and recovery</strong>
        <select className="input" aria-label="Turbidity chart period" value={preset} onChange={(e) => setPreset(e.target.value as Preset)}>
          <option value="12">Rolling 12 months</option>
          <option value="6">Rolling 6 months</option>
          <option value="3">Rolling 3 months</option>
          <option value="custom">Custom range</option>
        </select>
        {preset === 'custom' && (
          <>
            <input className="input" type="date" aria-label="Turbidity chart from date" value={customFrom} max={customTo} onChange={(e) => setCustomFrom(e.target.value)} />
            <input className="input" type="date" aria-label="Turbidity chart to date" value={customTo} min={customFrom} max={today} onChange={(e) => setCustomTo(e.target.value)} />
          </>
        )}
        <span className="pc-turb-note">{range.from} to {range.to}{range.clamped ? ' (limited to 24 months)' : ''}</span>
      </div>
      {inputs.error && <p className="pc-turb-note" role="alert">{inputs.error}</p>}
      <div className="pc-turb-grid">
        <ChartBlock title="PAC dose vs raw turbidity" metric="pacDoseMgL" analysis={pac} unit="mg/L" yLabel="PAC dose (mg/L)" />
        <ChartBlock
          title="Recovery vs raw turbidity"
          metric="recoveryPct"
          analysis={recovery}
          unit="%"
          yLabel="Recovery (%)"
          refLine={{ value: minRecovery, label: `Min ${minRecovery}%` }}
        />
      </div>
    </div>
  );
}
