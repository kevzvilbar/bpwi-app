'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { formatShortDayDate } from '@/lib/date';
import { buildDailyMeterSeries } from '@/lib/sparklines';
import {
  formatPhp,
  resolvePaviaMeterLabel,
  type PaviaAssetHealth,
  type PaviaPlantAlert,
  type PaviaPlantConfigRow,
  type PaviaPlantSummary,
  type PaviaStockRunwayItem,
} from '@/lib/pavia-plant-ops';
import PaviaAssetHealthBoard from '@/components/pavia-plant/PaviaAssetHealthBoard';
import PaviaChartsPanel from '@/components/pavia-plant/charts/PaviaChartsPanel';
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
  /** `status` = alerts, compliance, KPIs, runway; `analysis` = cost, water-quality and production charts. */
  view?: 'all' | 'status' | 'analysis';
  /** Daily log shown in the status view; `logFirst` puts it ahead of the KPI grid (operators). */
  logSlot?: ReactNode;
  logFirst?: boolean;
  operatorView?: boolean;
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
  view = 'all',
  logSlot,
  logFirst = false, operatorView = false,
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

  const showStatus = view !== 'analysis';
  const showAnalysis = view !== 'status';

  const extraCount = alerts.filter(a => a.id !== 'reading-due').slice(1).filter(a => a.tone !== 'danger').length;
  const statusTop = (
    <>
      {/* Operational Anomaly Alerts (non-cost, visible to all roles) */}
      {alerts.length > 0 && (
        <div className="stack-xs pavia-alert-stack" data-expanded={alertsExpanded ? 'true' : 'false'}>
          {alerts.map((al) => {
            // Phone: the compliance card below already says "Reading Due", so that alert is
            // desktop-only. Always keep critical alerts visible, even when collapsed.
            const phoneRank = alerts.filter((a) => a.id !== 'reading-due').indexOf(al);
            const cls =
              al.id === 'reading-due' ? 'desktop-only' : phoneRank > 0 && al.tone !== 'danger' ? 'pavia-alert-extra' : undefined;
            return (
              <AlertBanner key={al.id} tone={al.tone} className={cls}>
                <strong>{al.title}:</strong> {al.detail}
              </AlertBanner>
            );
          })}
          {extraCount > 0 && (
            <button
              type="button"
              className="btn btn-sm pavia-alert-toggle"
              aria-expanded={alertsExpanded}
              onClick={() => setAlertsExpanded((v) => !v)}
            >
              {alertsExpanded
                ? 'Show fewer alerts'
                : `Show ${extraCount} more alert${extraCount === 1 ? '' : 's'}`}
            </button>
          )}
        </div>
      )}

      {/* Daily Meter Reading Compliance Strip */}
      <div className="card card-pad-sm stack-xs">
        <div className="row-between-wrap">
          <div className="row-wrap u-align-items-center-gap-8px">
            <strong className="u-font-size-13-5px">Daily Meter Reading Compliance</strong>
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
            <div className="row-between-wrap u-gap-8px">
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
              <div className="row-wrap u-align-items-center-gap-6px">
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

    </>
  );
  const statusKpis = (
    <>
      {/* Primary KPI Grid */}
      <div
        className="u-6f82f3b"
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

      {/* Stock Runway & Live PFD Equipment Train Health */}
      {assetHealth && (
        <div className="stack-xs">
          <div className="row-between-wrap card card-pad-sm u-gap-8px">
            <strong className="u-font-size-13-5px">Process Train Health &amp; Stock Runway</strong>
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
              plantConfig={plantConfig} showEquipment={!operatorView}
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

    </>
  );
  const analysisBlocks = (
    <>
      {/* Heads & Admin Only: Production Cost KPI Cards */}
      {canManageCosts && (
        <div className="card card-pad stack-sm" style={{ borderColor: 'var(--accent)' }}>
          <div className="row-between-wrap u-gap-8px">
            <div>
              <strong className="u-font-size-14px">Production Cost Summary (Heads &amp; Admin Only)</strong>
              <div className="text-secondary-xs">
                Production Cost = Chemicals + Grid Power + Genset Diesel + New 5 µm Bag Filters; Washed/Recycled = ₱0.
              </div>
            </div>
            <div className="row-xs u-gap-6px">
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
            className="u-6f82f3b"
          >
            <StatCard
              label="Production Cost"
              value={formatPhp(totals.productionCostPhp)}
              subtitle={`Chem: ${formatPhp(totals.totalChemCostPhp)} · Grid: ${formatPhp(totals.powerCostPhp)}${totals.gensetDieselCostPhp > 0 ? ` · Diesel: ${formatPhp(totals.gensetDieselCostPhp)}` : ''} · Bags: ${formatPhp(totals.newBagFilterCostPhp)}`}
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
              label="New Bag Filters"
              value={formatPhp(totals.newBagFilterCostPhp)}
              subtitle={`Included in Production Cost · ${totals.newBagFilters} new pcs · ${totals.washedBagFilters} washed @ ₱0`}
            />
            <StatCard
              label="Chemical Cost"
              value={formatPhp(totals.totalChemCostPhp)}
              subtitle={`PAC ${formatPhp(totals.pacCostPhp)} · Poly ${formatPhp(totals.polymerCostPhp)} · Cl₂ ${formatPhp(totals.chlorineCostPhp)}${totals.chlorineReagentCostPhp > 0 ? ` · DPD ${formatPhp(totals.chlorineReagentCostPhp)}` : ''}`}
            />
          </div>
          )}
        </div>
      )}

      {/* Water Quality Trend Charts — Turbidity & TDS vs PNSDW */}
      <div className="stack-xs">
        <div className="row-between-wrap card card-pad-sm u-gap-8px">
          <div>
            <strong className="u-font-size-13-5px">Water Quality Trends — Turbidity &amp; TDS (PNSDW)</strong>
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
          <div className="row-between-wrap card card-pad-sm u-gap-8px">
            <strong className="u-font-size-13-5px">Daily Production, Power &amp; Cost Charts ({chartDays.length}d)</strong>
            <button
              type="button"
              className="pavia-collapsible-toggle"
              aria-expanded={chartsOpen}
              onClick={() => setChartsOpen((v) => !v)}
            >
              {chartsOpen ? 'Hide Charts' : 'Show Charts'}
            </button>
          </div>
          {chartsOpen && <PaviaChartsPanel days={chartDays} canManageCosts={canManageCosts} today={today} plantConfig={plantConfig} />}
        </div>
      )}
    </>
  );

  return (
    <div className="stack-md">
      {showStatus && statusTop}
      {showStatus && operatorView && <>
        <details className="card shift-fold"><summary>Daily meter log &amp; readings</summary>{logSlot}</details>
        <details className="card shift-fold"><summary>Production, stock &amp; equipment details</summary>{statusKpis}</details>
      </>}
      {showStatus && !operatorView && <>
        {logFirst && logSlot}
        {statusKpis}
        {!logFirst && logSlot}
      </>}
      {showAnalysis && analysisBlocks}
    </div>
  );
}
