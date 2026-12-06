'use client';

import { useMemo, type ReactNode } from 'react';
import { formatShortDayDate } from '@/lib/date';
import { buildDailyMeterSeries } from '@/lib/sparklines';
import {
  formatPhp,
  type PaviaAssetHealth,
  type PaviaDayMetrics,
  type PaviaPlantAlert,
  type PaviaPlantSummary,
  type PaviaStockRunwayItem,
} from '@/lib/pavia-plant-ops';
import PaviaAssetHealthBoard from '@/components/pavia-plant/PaviaAssetHealthBoard';
import { AlertBanner, Badge, ChipButton, Sparkline, StatCard } from '@/components/ui';

interface PaviaPlantDashboardProps {
  summary: PaviaPlantSummary;
  alerts?: readonly PaviaPlantAlert[];
  stockRunway?: readonly PaviaStockRunwayItem[];
  assetHealth?: PaviaAssetHealth | null;
  today: string;
  canLogReadings: boolean;
  canManageCosts: boolean;
  onLogMissingDate: (date: string) => void;
}

function fmtNum(n: number | null | undefined, dec = 1): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  return n.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: dec });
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
  today,
  canLogReadings,
  canManageCosts,
  onLogMissingDate,
}: PaviaPlantDashboardProps) {
  const { totals, compliance, days } = summary;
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
      d.backwashM3 > 0 ||
      d.newBagFilters > 0 ||
      d.washedBagFilters > 0 ||
      d.gensetDieselL > 0 ||
      d.rawTurbidityNtu !== null ||
      d.productTurbidityNtu !== null,
  );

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
        <div className="stack-xs">
          {alerts.map((al) => (
            <AlertBanner key={al.id} tone={al.tone}>
              <strong>{al.title}:</strong> {al.detail}
            </AlertBanner>
          ))}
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
          {canLogReadings && !compliance.todayLogged && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => onLogMissingDate(today)}
            >
              Log Today&apos;s Reading
            </button>
          )}
        </div>

        {compliance.missingDates.length > 0 && (
          <div className="row-wrap" style={{ alignItems: 'center', gap: 6 }}>
            <span className="text-secondary-xs">
              Missing ({compliance.missingDates.length}):
            </span>
            {compliance.missingDates.slice(0, 8).map((md) => (
              <ChipButton
                key={md}
                size="xs"
                tone="warn"
                disabled={!canLogReadings}
                onClick={() => canLogReadings && onLogMissingDate(md)}
              >
                {md}
              </ChipButton>
            ))}
            {compliance.missingDates.length > 8 && (
              <span className="text-secondary-xs">+{compliance.missingDates.length - 8} more</span>
            )}
          </div>
        )}
      </div>

      {/* Primary KPI Grid */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))',
          gap: 10,
        }}
      >
        <StatCard
          label="Distribution Volume"
          value={`${fmtNum(totals.distributionM3, 1)} m³`}
          subtitle={
            <>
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
          label="Water Quality (Avg / Max)"
          value={
            totals.avgProductTurbidityNtu !== null
              ? `${totals.avgProductTurbidityNtu.toFixed(2)} NTU Prod`
              : 'No samples'
          }
          subtitle={
            <>
              Raw: {totals.avgRawTurbidityNtu !== null ? `${totals.avgRawTurbidityNtu.toFixed(2)} NTU` : '—'} · Cl₂:{' '}
              {totals.avgChlorineResidualMgL !== null ? `${totals.avgChlorineResidualMgL.toFixed(2)} mg/L` : '—'} · pH:{' '}
              {totals.avgPhLevel !== null ? totals.avgPhLevel.toFixed(2) : '—'}
            </>
          }
          subtitleTone={totals.maxProductTurbidityNtu !== null && totals.maxProductTurbidityNtu > 1 ? 'danger' : 'default'}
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
        <StatCard
          label="5 µm Bag Filters (BF1–12)"
          value={`${totals.newBagFilters} new · ${totals.washedBagFilters} washed`}
          subtitle="New deducts stock · Washed = 0 stock reuse"
        />
      </div>

      {/* Heads & Admin Only: Production Cost KPI Cards */}
      {canManageCosts && (
        <div className="card card-pad stack-sm" style={{ borderColor: 'var(--accent)' }}>
          <div className="row-between-wrap">
            <div>
              <strong style={{ fontSize: 14 }}>Production Cost Summary (Heads &amp; Admin Only)</strong>
              <div className="text-secondary-xs">
                Production Cost = Chemicals + Grid Power + Genset Diesel. New 5 µm Bag Filters shown separately; Washed/Recycled = ₱0.
              </div>
            </div>
            <Badge tone="info" size="sm">Confidential · Heads &amp; Admin</Badge>
          </div>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))',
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
              subtitle={`PAC ${formatPhp(totals.pacCostPhp)} · Poly ${formatPhp(totals.polymerCostPhp)} · Cl₂ ${formatPhp(totals.chlorineCostPhp)}`}
            />
          </div>
        </div>
      )}

      {/* PFD Water Balance Flow */}
      <div className="card card-pad stack-sm">
        <div className="row-between-wrap">
          <div>
            <strong style={{ fontSize: 14 }}>Pavia Plant Process Water Balance (PFD Flow)</strong>
            <div className="text-secondary-xs">
              Intake Ultrasonic &amp; Dosing → Floc Tanks 1–3 → Clarifiers 1–2 → Settling 1–2 → Pre-MMF Ultrasonic → MMF/Backwash &amp; BF1–12 → Product Tanks 1–4 → Distribution + Free Water
            </div>
          </div>
          {totals.postBfDaysCount > 0 && (
            <Badge tone="info" size="sm">
              Post-BF FE logged on {totals.postBfDaysCount} day(s): {fmtNum(totals.postBfProductM3, 1)} m³
            </Badge>
          )}
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
            gap: 8,
          }}
        >
          <div className="field-subpanel">
            <div className="text-secondary-xs">1. Raw Water Intake</div>
            <strong className="tabular-nums" style={{ fontSize: 16 }}>
              {fmtNum(totals.intakeRawM3, 1)} m³
            </strong>
          </div>
          <div className="field-subpanel">
            <div className="text-secondary-xs">2. Clarifier / Settling Loss</div>
            <strong className="tabular-nums" style={{ fontSize: 16 }}>
              {fmtNum(totals.clarifierSettlingLossM3, 1)} m³
            </strong>
            <div className="text-secondary-xs">Raw − Pre-MMF (desludging)</div>
          </div>
          <div className="field-subpanel">
            <div className="text-secondary-xs">3. After Settling / Pre-MMF</div>
            <strong className="tabular-nums" style={{ fontSize: 16 }}>
              {fmtNum(totals.preMmfM3, 1)} m³
            </strong>
          </div>
          <div className="field-subpanel">
            <div className="text-secondary-xs">4. MMF Backwash Drain</div>
            <strong className="tabular-nums" style={{ fontSize: 16 }}>
              {fmtNum(totals.backwashM3, 1)} m³
            </strong>
            <div className="text-secondary-xs">{totals.backwashRuns} backwash run(s)</div>
          </div>
          <div className="field-subpanel">
            <div className="text-secondary-xs">5. Delivered + Free Water</div>
            <strong className="tabular-nums" style={{ fontSize: 16 }}>
              {fmtNum(totals.totalDeliveredM3, 1)} m³
            </strong>
            <div className="text-secondary-xs">
              Dist {fmtNum(totals.distributionM3, 1)} + Free {fmtNum(totals.freeWaterM3, 1)}
            </div>
          </div>
          <div className="field-subpanel">
            <div className="text-secondary-xs">6. Post-MMF / Tank Variance</div>
            <strong className="tabular-nums" style={{ fontSize: 16 }}>
              {fmtNum(totals.postMmfBalanceM3, 1)} m³
            </strong>
            <div className="text-secondary-xs">Pre-MMF − BW − Delivered</div>
          </div>
        </div>
      </div>

      {/* Stock Runway & Live PFD Equipment Train Health */}
      {assetHealth && (
        <PaviaAssetHealthBoard
          stockRunway={stockRunway}
          assetHealth={assetHealth}
          waterTotals={{
            intakeRawM3: totals.intakeRawM3,
            preMmfM3: totals.preMmfM3,
            postBfProductM3: totals.postBfProductM3,
            postBfDaysCount: totals.postBfDaysCount,
            distributionM3: totals.distributionM3,
            freeWaterM3: totals.freeWaterM3,
            pacKg: totals.pacKg,
            polymerKg: totals.polymerKg,
            chlorineGranKg: totals.chlorineGranKg,
            chlorineLiqL: totals.chlorineLiqL,
            backwashM3: totals.backwashM3,
          }}
        />
      )}

      {/* SVG Charts */}
      {chartDays.length === 0 ? (
        <AlertBanner tone="info">
          Log consecutive daily meter readings (baseline day + current day) or Pavia Plant activities to render daily production, energy, and process trends.
        </AlertBanner>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(310px, 1fr))',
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
                width="100%"
                height={svgHeight}
                viewBox={`0 0 ${svgWidth} ${svgHeight}`}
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
                width="100%"
                height={svgHeight}
                viewBox={`0 0 ${svgWidth} ${svgHeight}`}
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
                  width="100%"
                  height={svgHeight}
                  viewBox={`0 0 ${svgWidth} ${svgHeight}`}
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
  );
}
