'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { formatShortDayDate } from '@/lib/date';
import { buildDailyMeterSeries } from '@/lib/sparklines';
import {
  formatPhp,
  resolvePaviaMeterLabel,
  type PaviaAssetHealth,
  type PaviaDayMetrics,
  type PaviaPlantAlert,
  type PaviaPlantConfigRow,
  type PaviaPlantSummary,
  type PaviaStockRunwayItem,
} from '@/lib/pavia-plant-ops';
import PaviaAssetHealthBoard from '@/components/pavia-plant/PaviaAssetHealthBoard';
import WaterQualityTrendChart from '@/components/WaterQualityTrendChart';
import { AlertBanner, Badge, ChipButton, Sparkline, StatCard } from '@/components/ui';
import { formatNumber as fmtNum } from '@/lib/number-format';
import {
  computeReductionPct,
  DEFAULT_PAVIA_TARGET_TURBIDITY_NTU,
  PNSDW_MAX_TDS_PPM,
  PNSDW_MAX_TURBIDITY_NTU,
  type WaterQualityTrendPoint,
} from '@/lib/water-quality';

interface PaviaPlantDashboardProps {
  summary: PaviaPlantSummary;
  alerts?: readonly PaviaPlantAlert[];
  stockRunway?: readonly PaviaStockRunwayItem[];
  assetHealth?: PaviaAssetHealth | null;
  plantConfig?: Partial<PaviaPlantConfigRow> | null;
  today: string;
  canLogReadings: boolean;
  canManageCosts: boolean;
  onLogMissingDate: (date: string) => void;
}

function ChartCard({
  title,
  subtitle,
  legend,
  children,
}: {
  title: string;
  subtitle?: string;
  legend?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="card card-pad stack-xs">
      <div className="row-between-wrap">
        <div>
          <strong style={{ fontSize: 13.5 }}>{title}</strong>
          {subtitle && <div className="text-secondary-xs">{subtitle}</div>}
        </div>
        {legend && <div className="row-wrap" style={{ gap: 10 }}>{legend}</div>}
      </div>
      {children}
    </div>
  );
}

function LegendDot({ color, label }: { color: string; label: string }) {
  return (
    <span className="row-xs text-secondary-xs" style={{ alignItems: 'center', gap: 4 }}>
      <span
        aria-hidden="true"
        style={{ display: 'inline-block', width: 9, height: 9, borderRadius: 2, background: color }}
      />
      <span>{label}</span>
    </span>
  );
}

/**
 * Interactive operational & financial (Heads/Admin only) dashboard for Pavia Plant.
 * Strict guard: when `canManageCosts` is false, zero ₱ cost cards, cost charts, or rates render.
 */
export default function PaviaPlantDashboard({
  summary,
  alerts = [],
  stockRunway = [],
  assetHealth = null,
  plantConfig = null,
  today,
  canLogReadings,
  canManageCosts,
  onLogMissingDate,
}: PaviaPlantDashboardProps) {
  const { totals, compliance, days } = summary;
  const [missingOpen, setMissingOpen] = useState(false);
  const [alertsExpanded, setAlertsExpanded] = useState(false);
  const [costsOpen, setCostsOpen] = useState(true);
  const [processOpen, setProcessOpen] = useState(true);
  const [chartsOpen, setChartsOpen] = useState(true);

  useEffect(() => {
    if (typeof window !== 'undefined' && window.innerWidth <= 768) {
      setProcessOpen(false);
      setChartsOpen(false);
    }
  }, []);
  const { distSeries, intakeSeries, powerSeries, chemSeries, chemLabel, chemUnit } = useMemo(() => {
    const dist = buildDailyMeterSeries(days.map((d) => ({ date: d.date, value: d.distributionM3 })));
    const intake = buildDailyMeterSeries(days.map((d) => ({ date: d.date, value: d.intakeRawM3 })));
    const power = buildDailyMeterSeries(days.map((d) => ({ date: d.date, value: d.powerKwh })));
    const chlorinePts = buildDailyMeterSeries(
      days.map((d) => ({ date: d.date, value: d.chlorineGranKg > 0 ? d.chlorineGranKg : null })),
    );
    const pacPts = buildDailyMeterSeries(
      days.map((d) => ({ date: d.date, value: d.pacKg > 0 ? d.pacKg : null })),
    );
    const bwPts = buildDailyMeterSeries(
      days.map((d) => ({ date: d.date, value: d.backwashM3 > 0 ? d.backwashM3 : null })),
    );
    const useChlorine = chlorinePts.length >= 2;
    const usePac = !useChlorine && pacPts.length >= 2;
    return {
      distSeries: dist,
      intakeSeries: intake,
      powerSeries: power,
      chemSeries: useChlorine ? chlorinePts : usePac ? pacPts : bwPts,
      chemLabel: useChlorine ? 'Daily Cl2 trend' : usePac ? 'Daily PAC trend' : 'Daily backwash trend',
      chemUnit: useChlorine || usePac ? 'kg' : 'm3',
    };
  }, [days]);
  const chartDays = days.filter(
    (d) =>
      d.hasBaseline ||
      d.pacKg > 0 ||
      d.polymerKg > 0 ||
      d.chlorineGranKg > 0 ||
      d.chlorineLiqL > 0 ||
      d.chlorineReagentPcs > 0 ||
      d.backwashM3 > 0 ||
      d.newBagFilters > 0 ||
      d.washedBagFilters > 0 ||
      d.washedReturnedBagFilters > 0 ||
      d.gensetDieselL > 0 ||
      d.rawTurbidityNtu !== null ||
      d.productTurbidityNtu !== null ||
      d.rawTdsPpm !== null ||
      d.productTdsPpm !== null,
  );

  const paviaTargetTurbidityNtu =
    typeof plantConfig?.max_product_turbidity_ntu === 'number' &&
    Number.isFinite(plantConfig.max_product_turbidity_ntu) &&
    plantConfig.max_product_turbidity_ntu > 0
      ? plantConfig.max_product_turbidity_ntu
      : DEFAULT_PAVIA_TARGET_TURBIDITY_NTU;

  const { turbidityPoints, tdsPoints } = useMemo(() => {
    const turbPts: WaterQualityTrendPoint[] = [];
    const tdsPts: WaterQualityTrendPoint[] = [];
    for (const d of days) {
      if (d.rawTurbidityNtu !== null || d.productTurbidityNtu !== null) {
        turbPts.push({
          date: d.date,
          rawValue: d.rawTurbidityNtu,
          value: d.productTurbidityNtu,
          sourceLabels: ['Pavia Plant Logs'],
          sampleCount: 1,
        });
      }
      if (d.rawTdsPpm !== null || d.productTdsPpm !== null) {
        tdsPts.push({
          date: d.date,
          rawValue: d.rawTdsPpm,
          value: d.productTdsPpm,
          sourceLabels: ['Pavia Plant Logs'],
          sampleCount: 1,
        });
      }
    }
    return { turbidityPoints: turbPts, tdsPoints: tdsPts };
  }, [days]);

  const turbidityRemovalPct = computeReductionPct(
    totals.avgRawTurbidityNtu,
    totals.avgProductTurbidityNtu,
  );
  const wqSubtitleTone: 'danger' | 'warn' | 'default' =
    (totals.maxProductTurbidityNtu !== null && totals.maxProductTurbidityNtu > PNSDW_MAX_TURBIDITY_NTU) ||
    (totals.maxProductTdsPpm !== null && totals.maxProductTdsPpm > PNSDW_MAX_TDS_PPM)
      ? 'danger'
      : totals.maxProductTurbidityNtu !== null && totals.maxProductTurbidityNtu > paviaTargetTurbidityNtu
        ? 'warn'
        : 'default';

  const visibleWaterDays: PaviaDayMetrics[] = chartDays.filter(
    (d) => d.intakeRawM3 !== null || d.distributionM3 !== null || d.freeWaterM3 !== null || d.backwashM3 > 0,
  );
  const maxWaterM3 = Math.max(
    1,
    ...visibleWaterDays.flatMap((d) => [
      d.intakeRawM3 ?? 0,
      d.totalDeliveredM3 ?? 0,
      d.backwashM3,
    ]),
  );

  const visiblePowerDays: PaviaDayMetrics[] = chartDays.filter((d) => d.powerKwh !== null);
  const maxPowerKwh = Math.max(1, ...visiblePowerDays.map((d) => d.powerKwh ?? 0));

  const visibleCostDays: PaviaDayMetrics[] = canManageCosts
    ? chartDays.filter(
        (d) =>
          (d.productionCostPhp ?? 0) > 0 ||
          d.totalChemCostPhp > 0 ||
          d.gensetDieselCostPhp > 0 ||
          d.newBagFilterCostPhp > 0,
      )
    : [];
  const maxCostPhp = Math.max(
    1,
    ...visibleCostDays.map(
      (d) => (d.productionCostPhp ?? d.totalChemCostPhp + d.gensetDieselCostPhp) + d.newBagFilterCostPhp,
    ),
  );

  const svgWidth = Math.max(360, chartDays.length * 26 + 44);
  const svgHeight = 148;
  const plotH = 110;

  return (
    <div className="stack-md">
      {/* Operational Anomaly Alerts (non-cost, visible to all roles) */}
      {alerts.length > 0 && (
        <div className="stack-xs pavia-alert-stack" data-expanded={alertsExpanded ? 'true' : 'false'}>
          {alerts.map((al) => {
            // Phone: the compliance card below already says "Reading Due", so that alert is
            // desktop-only; of the rest only the first stays visible until expanded.
            const phoneRank = alerts.filter((a) => a.id !== 'reading-due').indexOf(al);
            const cls =
              al.id === 'reading-due' ? 'desktop-only' : phoneRank > 0 ? 'pavia-alert-extra' : undefined;
            return (
              <AlertBanner key={al.id} tone={al.tone} className={cls}>
                <strong>{al.title}:</strong> {al.detail}
              </AlertBanner>
            );
          })}
          {alerts.filter((a) => a.id !== 'reading-due').length > 1 && (
            <button
              type="button"
              className="btn btn-sm pavia-alert-toggle"
              aria-expanded={alertsExpanded}
              onClick={() => setAlertsExpanded((v) => !v)}
            >
              {alertsExpanded
                ? 'Show fewer alerts'
                : `Show ${alerts.filter((a) => a.id !== 'reading-due').length - 1} more alert${alerts.filter((a) => a.id !== 'reading-due').length - 1 === 1 ? '' : 's'}`}
            </button>
          )}
        </div>
      )}

      {/* Daily Meter Reading Compliance Strip */}
      <div className="card card-pad-sm stack-xs">
        <div className="row-between-wrap">
          <div className="row-wrap" style={{ alignItems: 'center', gap: 8 }}>
            <strong style={{ fontSize: 13.5 }}>Daily Meter Reading Compliance</strong>
            <Badge tone={compliance.todayLogged ? 'ok' : 'warn'}>
              {compliance.todayLogged ? 'Today Logged' : `Reading Due (${formatShortDayDate(today)})`}
            </Badge>
            <Badge tone="info">
              {compliance.loggedDays}/{compliance.expectedDays} days logged
            </Badge>
            {compliance.currentStreakDays > 0 && (
              <Badge tone="ok">{compliance.currentStreakDays}d streak</Badge>
            )}
          </div>
        </div>

        {compliance.missingDates.length > 0 && (
          <div className="stack-xs">
            <div className="row-between-wrap" style={{ gap: 8 }}>
              <button
                type="button"
                className="pavia-collapsible-toggle"
                aria-expanded={missingOpen}
                onClick={() => setMissingOpen((v) => !v)}
              >
                <span>
                  Missing {compliance.missingDates.length} {compliance.missingDates.length === 1 ? 'day' : 'days'}
                </span>
                <span aria-hidden="true">{missingOpen ? '▴' : '▾'}</span>
              </button>
            </div>
            {missingOpen && (
              <div className="row-wrap" style={{ alignItems: 'center', gap: 6 }}>
                {compliance.missingDates.slice(0, 8).map((md) => (
                  <ChipButton
                    key={md}
                    size="xs"
                    tone="warn"
                    disabled={!canLogReadings}
                    onClick={() => canLogReadings && onLogMissingDate(md)}
                  >
                    {formatShortDayDate(md)}
                  </ChipButton>
                ))}
                {compliance.missingDates.length > 8 && (
                  <span className="text-secondary-xs">+{compliance.missingDates.length - 8} more</span>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Primary KPI Grid */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(240px, 100%), 1fr))',
          gap: 10,
        }}
      >
        <StatCard
          label="Distribution Volume"
          value={`${fmtNum(totals.distributionM3, 1)} m³`}
          subtitle={
            <>
              {totals.belcyCommercialDaysCount > 0 || totals.belcyCommercialM3 > 0 ? (
                <>
                  {resolvePaviaMeterLabel(plantConfig, 'belcy_commercial_m3', { short: true })}:{' '}
                  <strong>{fmtNum(totals.belcyCommercialM3, 1)} m³</strong> ·{' '}
                </>
              ) : null}
              Free Water: <strong>{fmtNum(totals.freeWaterM3, 1)} m³</strong> · Total Delivered:{' '}
              <strong>{fmtNum(totals.totalDeliveredM3, 1)} m³</strong>
            </>
          }
          sparkline={<Sparkline points={distSeries} label="Distribution meter trend" unit="m³" tone="accent" />}
        />
        <StatCard
          label="Intake Raw & Recovery"
          value={`${fmtNum(totals.intakeRawM3, 1)} m³`}
          subtitle={
            totals.recoveryPct !== null
              ? `${totals.recoveryPct.toFixed(1)}% Total Recovery (${totals.distributionRecoveryPct?.toFixed(1) ?? '—'}% Dist)`
              : 'Need consecutive readings for delta'
          }
          subtitleTone={totals.recoveryPct !== null && totals.recoveryPct < 75 ? 'warn' : 'ok'}
          sparkline={<Sparkline points={intakeSeries} label="Intake raw water trend" unit="m³" tone="ok" />}
        />
        <StatCard
          label="Clarifier / Settling Loss"
          value={`${fmtNum(totals.clarifierSettlingLossM3, 1)} m³`}
          subtitle={
            <>
              Raw − Pre-MMF (desludging) · Pre-MMF {fmtNum(totals.preMmfM3, 1)} m³ · Post-MMF variance{' '}
              {fmtNum(totals.postMmfBalanceM3, 1)} m³
            </>
          }
        />
        <StatCard
          label="Grid Power & Outage Genset"
          value={`${fmtNum(totals.powerKwh, 1)} kWh`}
          subtitle={
            <>
              {totals.specificEnergyDistKwhPerM3 !== null
                ? `${totals.specificEnergyDistKwhPerM3.toFixed(2)} kWh/m³ Dist`
                : `${totals.daysWithPowerDelta} day(s) metered`}
              {totals.gensetDieselL > 0 || totals.gensetRunHours > 0
                ? ` · Genset: ${fmtNum(totals.gensetDieselL, 1)} L (${fmtNum(totals.gensetRunHours, 1)} hrs)`
                : ''}
            </>
          }
          sparkline={<Sparkline points={powerSeries} label="Grid power meter trend" unit="kWh" tone="accent" />}
        />
        <StatCard
          label="Water Quality (Product Avg)"
          value={
            totals.avgProductTurbidityNtu !== null || totals.avgProductTdsPpm !== null
              ? [
                  totals.avgProductTurbidityNtu !== null
                    ? `${totals.avgProductTurbidityNtu.toFixed(2)} NTU`
                    : null,
                  totals.avgProductTdsPpm !== null
                    ? `${Math.round(totals.avgProductTdsPpm)} ppm TDS`
                    : null,
                ]
                  .filter(Boolean)
                  .join(' · ')
              : 'No samples'
          }
          subtitle={
            <>
              Raw: {totals.avgRawTurbidityNtu !== null ? `${totals.avgRawTurbidityNtu.toFixed(2)} NTU` : '—'}
              {turbidityRemovalPct !== null ? ` (${turbidityRemovalPct.toFixed(1)}% rem.)` : ''}
              {totals.avgRawTdsPpm !== null ? ` / ${Math.round(totals.avgRawTdsPpm)} ppm` : ''} · Cl₂:{' '}
              {totals.avgChlorineResidualMgL !== null ? `${totals.avgChlorineResidualMgL.toFixed(2)} mg/L` : '—'} · pH:{' '}
              {totals.avgPhLevel !== null ? totals.avgPhLevel.toFixed(2) : '—'}
              {totals.chlorineReagentPcs > 0 ? ` · DPD: ${totals.chlorineReagentPcs} pcs` : ''}
            </>
          }
          subtitleTone={wqSubtitleTone}
        />
        <StatCard
          label="Chemicals & Backwash"
          value={`${fmtNum(totals.pacKg, 1)} kg PAC`}
          subtitle={
            <>
              Poly: {fmtNum(totals.polymerKg, 1)} kg · Cl₂: {fmtNum(totals.chlorineGranKg, 1)} kg
              {totals.chlorineLiqL > 0 ? ` / ${fmtNum(totals.chlorineLiqL, 1)} L` : ''} · BW:{' '}
              {fmtNum(totals.backwashM3, 1)} m³ ({totals.backwashRuns}×)
            </>
          }
          sparkline={<Sparkline points={chemSeries} label={chemLabel} unit={chemUnit} tone="warn" />}
        />
        {(() => {
          const washedReadyStock = stockRunway.find((r) => r.code === 'BAG_FILTER_5UM_WASHED') ?? null;
          return (
            <StatCard
              label="5-micron Bag Filters (BF1–12)"
              value={`${totals.newBagFilters} new · ${totals.washedBagFilters} washed${
                totals.washedReturnedBagFilters > 0 ? ` · +${totals.washedReturnedBagFilters} restocked` : ''
              }`}
              subtitle={
                washedReadyStock
                  ? canManageCosts
                    ? `Ready washed stock: ${washedReadyStock.currentBalance} ${washedReadyStock.unit} · Washed = ₱0`
                    : `Ready washed stock: ${washedReadyStock.currentBalance} ${washedReadyStock.unit} · Recycled ready stock`
                  : 'New & washed draw from separate stocks'
              }
            />
          );
        })()}
      </div>

      {/* Heads & Admin Only: Production Cost KPI Cards */}
      {canManageCosts && (
        <div className="card card-pad stack-sm" style={{ borderColor: 'var(--accent)' }}>
          <div className="row-between-wrap" style={{ gap: 8 }}>
            <div>
              <strong style={{ fontSize: 14 }}>Production Cost Summary (Heads &amp; Admin Only)</strong>
              <div className="text-secondary-xs">
                Production Cost = Chemicals + Grid Power + Genset Diesel. New 5 µm Bag Filters shown separately; Washed/Recycled = ₱0.
              </div>
            </div>
            <div className="row-xs" style={{ gap: 6 }}>
              <Badge tone="info" size="sm">Confidential · Heads &amp; Admin</Badge>
              <button
                type="button"
                className="pavia-collapsible-toggle"
                aria-expanded={costsOpen}
                onClick={() => setCostsOpen((v) => !v)}
              >
                {costsOpen ? 'Hide' : 'Show'}
              </button>
            </div>
          </div>
          {costsOpen && (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(240px, 100%), 1fr))',
              gap: 10,
            }}
          >
            <StatCard
              label="Production Cost (Chem + Energy)"
              value={formatPhp(totals.productionCostPhp)}
              subtitle={`Chem: ${formatPhp(totals.totalChemCostPhp)} · Grid: ${formatPhp(totals.powerCostPhp)}${totals.gensetDieselCostPhp > 0 ? ` · Diesel: ${formatPhp(totals.gensetDieselCostPhp)}` : ''}`}
            />
            <StatCard
              label="Unit Cost (Distribution m³)"
              value={totals.costPerDistM3 !== null ? `${formatPhp(totals.costPerDistM3)} / m³` : '—'}
              subtitle={
                totals.costPerDeliveredM3 !== null
                  ? `Total Delivered (incl. Free): ${formatPhp(totals.costPerDeliveredM3)} / m³`
                  : 'Needs metered Distribution volume'
              }
            />
            <StatCard
              label="New Bag Filters (Separate)"
              value={formatPhp(totals.newBagFilterCostPhp)}
              subtitle={`${totals.newBagFilters} new pcs · ${totals.washedBagFilters} washed @ ₱0`}
            />
            <StatCard
              label="All-In Plant Cost (incl. New Bags)"
              value={formatPhp(totals.allInCostPhp)}
              subtitle={`PAC ${formatPhp(totals.pacCostPhp)} · Poly ${formatPhp(totals.polymerCostPhp)} · Cl₂ ${formatPhp(totals.chlorineCostPhp)}${totals.chlorineReagentCostPhp > 0 ? ` · DPD ${formatPhp(totals.chlorineReagentCostPhp)}` : ''}`}
            />
          </div>
          )}
        </div>
      )}

      {/* Stock Runway & Live PFD Equipment Train Health */}
      {assetHealth && (
        <div className="stack-xs">
          <div className="row-between-wrap card card-pad-sm" style={{ gap: 8 }}>
            <strong style={{ fontSize: 13.5 }}>Process Train Health &amp; Stock Runway</strong>
            <button
              type="button"
              className="pavia-collapsible-toggle"
              aria-expanded={processOpen}
              onClick={() => setProcessOpen((v) => !v)}
            >
              {processOpen ? 'Hide Process Flow' : 'Show Process Flow'}
            </button>
          </div>
          {processOpen && (
            <PaviaAssetHealthBoard
              stockRunway={stockRunway}
              assetHealth={assetHealth}
              plantConfig={plantConfig}
              waterTotals={{
                intakeRawM3: totals.intakeRawM3,
                preMmfM3: totals.preMmfM3,
                postBfProductM3: totals.postBfProductM3,
                postBfDaysCount: totals.postBfDaysCount,
                belcyCommercialM3: totals.belcyCommercialM3,
                belcyCommercialDaysCount: totals.belcyCommercialDaysCount,
                distributionM3: totals.distributionM3,
                freeWaterM3: totals.freeWaterM3,
                customMeterTotals: totals.customMeterTotals,
                pacKg: totals.pacKg,
                polymerKg: totals.polymerKg,
                chlorineGranKg: totals.chlorineGranKg,
                chlorineLiqL: totals.chlorineLiqL,
                backwashM3: totals.backwashM3,
              }}
            />
          )}
        </div>
      )}

      {/* Water Quality Trend Charts — Turbidity & TDS vs PNSDW */}
      <div className="stack-xs">
        <div className="row-between-wrap card card-pad-sm" style={{ gap: 8 }}>
          <div>
            <strong style={{ fontSize: 13.5 }}>Water Quality Trends — Turbidity &amp; TDS (PNSDW)</strong>
            <div className="text-secondary-xs tabular-nums">
              Raw vs. Product readings from Pump House Monitoring &amp; Water Quality Sampling · PNSDW ≤{' '}
              {PNSDW_MAX_TURBIDITY_NTU.toFixed(1)} NTU · ≤ {PNSDW_MAX_TDS_PPM} ppm
            </div>
          </div>
          <span className="text-secondary-xs tabular-nums">
            {turbidityPoints.length} {turbidityPoints.length === 1 ? 'day' : 'days'} of turbidity ·{' '}
            {tdsPoints.length} {tdsPoints.length === 1 ? 'day' : 'days'} of TDS
          </span>
        </div>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(360px, 100%), 1fr))',
            gap: 12,
          }}
        >
          <WaterQualityTrendChart
            title="Daily Turbidity Trend (NTU)"
            subtitle="Raw Intake vs. Product Water · Peak daily product plotted for compliance"
            unit="NTU"
            decimals={2}
            mode="dual"
            points={turbidityPoints}
            pnsdwLimit={PNSDW_MAX_TURBIDITY_NTU}
            pnsdwLabel={`PNSDW ${PNSDW_MAX_TURBIDITY_NTU.toFixed(1)} NTU`}
            targetLimit={paviaTargetTurbidityNtu}
            targetLabel={`Target ${paviaTargetTurbidityNtu.toFixed(1)} NTU`}
            allowProductFocusToggle
            emptyTitle="No Turbidity readings in this period"
            emptyHint="Log Raw and Product Turbidity (NTU) in Pump House Monitoring or Water Quality Sampling."
          />
          <WaterQualityTrendChart
            title="Daily TDS Trend (ppm)"
            subtitle="Raw Intake vs. Product Water · Total Dissolved Solids (mg/L)"
            unit="ppm"
            decimals={0}
            mode="dual"
            points={tdsPoints}
            pnsdwLimit={PNSDW_MAX_TDS_PPM}
            pnsdwLabel={`PNSDW ${PNSDW_MAX_TDS_PPM} ppm`}
            emptyTitle="No TDS readings in this period"
            emptyHint="Log Raw and Product TDS (ppm) in Pump House Monitoring or Water Quality Sampling."
          />
        </div>
      </div>

      {/* SVG Charts */}
      {chartDays.length === 0 ? (
        <AlertBanner tone="info">
          Log consecutive daily meter readings (baseline day + current day) or Pavia Plant activities to render daily production, energy, and process trends.
        </AlertBanner>
      ) : (
        <div className="stack-xs">
          <div className="row-between-wrap card card-pad-sm" style={{ gap: 8 }}>
            <strong style={{ fontSize: 13.5 }}>Daily Production, Power &amp; Cost Charts ({chartDays.length}d)</strong>
            <button
              type="button"
              className="pavia-collapsible-toggle"
              aria-expanded={chartsOpen}
              onClick={() => setChartsOpen((v) => !v)}
            >
              {chartsOpen ? 'Hide Charts' : 'Show Charts'}
            </button>
          </div>
          {chartsOpen && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(310px, 100%), 1fr))',
            gap: 12,
          }}
        >
          <ChartCard
            title="Daily Water Production (m³)"
            subtitle="Intake Raw vs Delivered (Dist + Free) vs Backwash"
            legend={
              <>
                <LegendDot color="#0284c7" label="Intake Raw" />
                <LegendDot color="#059669" label="Delivered" />
                <LegendDot color="#d97706" label="Backwash" />
              </>
            }
          >
            <div className="scroll-x">
              <svg
                width={svgWidth}
                height={svgHeight}
                viewBox={`0 0 ${svgWidth} ${svgHeight}`}
                style={{ width: '100%', minWidth: svgWidth, display: 'block' }}
                role="img"
                aria-label="Daily water production chart"
              >
                {chartDays.map((d, idx) => {
                  const x = 16 + idx * 26;
                  const hIn = ((d.intakeRawM3 ?? 0) / maxWaterM3) * plotH;
                  const hDel = ((d.totalDeliveredM3 ?? 0) / maxWaterM3) * plotH;
                  const hBw = (d.backwashM3 / maxWaterM3) * plotH;
                  return (
                    <g key={`w-${d.date}`}>
                      <title>{`${d.date}: Intake ${fmtNum(d.intakeRawM3, 1)} m³, Delivered ${fmtNum(d.totalDeliveredM3, 1)} m³, BW ${fmtNum(d.backwashM3, 1)} m³`}</title>
                      <rect x={x} y={12 + plotH - hIn} width={6} height={Math.max(1, hIn)} rx={1.5} fill="#0284c7" />
                      <rect x={x + 7} y={12 + plotH - hDel} width={6} height={Math.max(1, hDel)} rx={1.5} fill="#059669" />
                      <rect x={x + 14} y={12 + plotH - hBw} width={5} height={Math.max(1, hBw)} rx={1.5} fill="#d97706" />
                      <text x={x + 9} y={svgHeight - 6} textAnchor="middle" fontSize="9" fill="var(--text-secondary)">
                        {d.date.slice(8)}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          </ChartCard>

          <ChartCard
            title="Daily Power Consumption (kWh)"
            subtitle="Includes shared Power Meter Multiplier"
            legend={<LegendDot color="#7c3aed" label="kWh" />}
          >
            <div className="scroll-x">
              <svg
                width={svgWidth}
                height={svgHeight}
                viewBox={`0 0 ${svgWidth} ${svgHeight}`}
                style={{ width: '100%', minWidth: svgWidth, display: 'block' }}
                role="img"
                aria-label="Daily power consumption chart"
              >
                {chartDays.map((d, idx) => {
                  const x = 16 + idx * 26;
                  const val = d.powerKwh ?? 0;
                  const hPwr = (val / maxPowerKwh) * plotH;
                  return (
                    <g key={`p-${d.date}`}>
                      <title>{`${d.date}: ${fmtNum(d.powerKwh, 1)} kWh (${d.specificEnergyDistKwhPerM3?.toFixed(2) ?? '—'} kWh/m³ Dist)`}</title>
                      <rect
                        x={x + 3}
                        y={12 + plotH - hPwr}
                        width={14}
                        height={val > 0 ? Math.max(2, hPwr) : 1}
                        rx={2}
                        fill="#7c3aed"
                        opacity={val > 0 ? 1 : 0.25}
                      />
                      <text x={x + 10} y={svgHeight - 6} textAnchor="middle" fontSize="9" fill="var(--text-secondary)">
                        {d.date.slice(8)}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          </ChartCard>

          {canManageCosts && (
            <ChartCard
              title="Daily Cost Breakdown (₱)"
              subtitle="Grid Power + Genset Diesel + Chemicals + New 5 µm Bag Filters (Washed = ₱0)"
              legend={
                <>
                  <LegendDot color="#7c3aed" label="Power ₱" />
                  <LegendDot color="#ea580c" label="Diesel ₱" />
                  <LegendDot color="#0284c7" label="Chem ₱" />
                  <LegendDot color="#0f766e" label="New Bags ₱" />
                </>
              }
            >
              <div className="scroll-x">
                <svg
                  width={svgWidth}
                  height={svgHeight}
                  viewBox={`0 0 ${svgWidth} ${svgHeight}`}
                  style={{ width: '100%', minWidth: svgWidth, display: 'block' }}
                  role="img"
                  aria-label="Daily production cost chart"
                >
                  {chartDays.map((d, idx) => {
                    const x = 16 + idx * 26;
                    const pCost = d.powerCostPhp ?? 0;
                    const dCost = d.gensetDieselCostPhp;
                    const cCost = d.totalChemCostPhp;
                    const bCost = d.newBagFilterCostPhp;
                    const hP = (pCost / maxCostPhp) * plotH;
                    const hD = (dCost / maxCostPhp) * plotH;
                    const hC = (cCost / maxCostPhp) * plotH;
                    const hB = (bCost / maxCostPhp) * plotH;
                    const yBase = 12 + plotH;
                    return (
                      <g key={`c-${d.date}`}>
                        <title>{`${d.date}: Power ${formatPhp(pCost)}, Diesel ${formatPhp(dCost)}, Chem ${formatPhp(cCost)}, New Bags ${formatPhp(bCost)}`}</title>
                        <rect x={x + 3} y={yBase - hP} width={14} height={hP} fill="#7c3aed" />
                        <rect x={x + 3} y={yBase - hP - hD} width={14} height={hD} fill="#ea580c" />
                        <rect x={x + 3} y={yBase - hP - hD - hC} width={14} height={hC} fill="#0284c7" />
                        <rect x={x + 3} y={yBase - hP - hD - hC - hB} width={14} height={hB} fill="#0f766e" />
                        <text x={x + 10} y={svgHeight - 6} textAnchor="middle" fontSize="9" fill="var(--text-secondary)">
                          {d.date.slice(8)}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>
            </ChartCard>
          )}
        </div>
          )}
        </div>
      )}
    </div>
  );
}
