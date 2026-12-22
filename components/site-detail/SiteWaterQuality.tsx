import { useMemo } from 'react';
import Link from 'next/link';
import WaterQualityTrendChart from '@/components/WaterQualityTrendChart';
import {
  buildSiteWaterQualitySummary,
  DEFAULT_PAVIA_TARGET_TURBIDITY_NTU,
  PNSDW_MAX_TDS_PPM,
  PNSDW_MAX_TURBIDITY_NTU,
} from '@/lib/water-quality';
import { AlertBanner, ChipButton } from '@/components/ui';
import type { SiteDetailViewProps } from './types';

export type WaterQualityRange = '30d' | '90d' | 'all';

type Props = Pick<SiteDetailViewProps, 'siteName' | 'activities' | 'today'> & {
  range: WaterQualityRange;
  onRangeChange: (range: WaterQualityRange) => void;
};

export function SiteWaterQuality({ siteName, activities, today, range, onRangeChange }: Props) {
  const waterQuality = useMemo(
    () =>
      buildSiteWaterQualitySummary({
        siteName,
        activities,
        maxDays: range === '30d' ? 30 : range === '90d' ? 90 : null,
        today,
      }),
    [siteName, activities, range, today],
  );

  return (
    <section className="stack-sm u-grid-column-1-1" aria-label="Water Quality Trends">
      <div className="card card-pad-sm row-between-wrap u-gap-8px">
        <div>
          <strong className="u-font-size-14-5px">Water Quality Trends (Turbidity &amp; TDS)</strong>
          <div className="text-secondary-xs tabular-nums">
            {waterQuality.isPavia
              ? `Raw vs. Product readings · PNSDW ≤ ${PNSDW_MAX_TURBIDITY_NTU.toFixed(1)} NTU (Target ≤ ${DEFAULT_PAVIA_TARGET_TURBIDITY_NTU.toFixed(1)}) · TDS ≤ ${PNSDW_MAX_TDS_PPM} ppm`
              : `Pump House Monitoring & Water Quality Sampling · PNSDW limits ≤ ${PNSDW_MAX_TURBIDITY_NTU.toFixed(1)} NTU · ≤ ${PNSDW_MAX_TDS_PPM} ppm`}
          </div>
        </div>
        <div className="row-xs u-gap-4px" role="group" aria-label="Water quality date window">
          {(['30d', '90d', 'all'] as const).map((r) => (
            <ChipButton
              key={r}
              size="xs"
              active={range === r}
              onClick={() => onRangeChange(r)}
            >
              {r === '30d' ? '30d' : r === '90d' ? '90d' : 'All'}
            </ChipButton>
          ))}
        </div>
      </div>

      {waterQuality.alerts.length > 0 && (
        <div className="stack-xs">
          {waterQuality.alerts.map((al) => (
            <AlertBanner key={al.id} tone={al.tone}>
              <strong>{al.title}:</strong> {al.detail}
            </AlertBanner>
          ))}
        </div>
      )}

      <div className="site-water-charts">
        <WaterQualityTrendChart
          title="Turbidity Trend (NTU)"
          subtitle={
            waterQuality.isPavia
              ? 'Raw Intake vs. Treated Product Water'
              : `${siteName} daily turbidity readings`
          }
          unit="NTU"
          decimals={2}
          mode={waterQuality.isPavia ? 'dual' : 'single'}
          points={waterQuality.turbidityPoints}
          pnsdwLimit={PNSDW_MAX_TURBIDITY_NTU}
          pnsdwLabel={`PNSDW ${PNSDW_MAX_TURBIDITY_NTU.toFixed(1)} NTU`}
          targetLimit={waterQuality.isPavia ? DEFAULT_PAVIA_TARGET_TURBIDITY_NTU : null}
          targetLabel={
            waterQuality.isPavia ? `Target ${DEFAULT_PAVIA_TARGET_TURBIDITY_NTU.toFixed(1)} NTU` : undefined
          }
          allowProductFocusToggle={waterQuality.isPavia}
          emptyTitle="No Turbidity readings recorded yet"
          emptyHint="Log Turbidity (NTU) via Pump House Monitoring or Water Quality Sampling."
          emptyAction={
            <Link href="/activities" className="btn btn-xs">
              Log Reading
            </Link>
          }
        />
        <WaterQualityTrendChart
          title="TDS Trend (ppm)"
          subtitle={
            waterQuality.isPavia
              ? 'Raw Intake vs. Treated Product Water'
              : `${siteName} daily Total Dissolved Solids`
          }
          unit="ppm"
          decimals={0}
          mode={waterQuality.isPavia ? 'dual' : 'single'}
          points={waterQuality.tdsPoints}
          pnsdwLimit={PNSDW_MAX_TDS_PPM}
          pnsdwLabel={`PNSDW ${PNSDW_MAX_TDS_PPM} ppm`}
          emptyTitle="No TDS readings recorded yet"
          emptyHint="Log TDS (ppm) via Pump House Monitoring or Water Quality Sampling."
          emptyAction={
            <Link href="/activities" className="btn btn-xs">
              Log Reading
            </Link>
          }
        />
      </div>
    </section>
  );
}
