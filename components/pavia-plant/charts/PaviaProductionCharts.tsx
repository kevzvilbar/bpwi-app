'use client';

import { useMemo } from 'react';
import { compactNumber, isNum, type ChartRow, type ChartSeries } from '@/lib/chart-utils';
import { formatPhp, type PaviaDayMetrics } from '@/lib/pavia-plant-ops';
import { formatNumber } from '@/lib/number-format';
import PaviaChartCard from './PaviaChartCard';

const WATER: ChartSeries[] = [
  { key: 'intake', label: 'Intake Raw', color: '#0284c7' },
  { key: 'delivered', label: 'Delivered', color: '#059669' },
  { key: 'backwash', label: 'Backwash', color: '#d97706' },
];
const POWER: ChartSeries[] = [{ key: 'kwh', label: 'Power (kWh)', color: '#7c3aed' }];
const COST: ChartSeries[] = [
  { key: 'power', label: 'Power ₱', color: '#7c3aed' },
  { key: 'diesel', label: 'Diesel ₱', color: '#ea580c' },
  { key: 'chem', label: 'Chem ₱', color: '#0284c7' },
  { key: 'bags', label: 'New Bags ₱', color: '#0f766e' },
];

const sumKey = (rows: readonly ChartRow[], key: string) =>
  rows.reduce((acc, r) => acc + (isNum(r.values[key]) ? (r.values[key] as number) : 0), 0);

interface PaviaProductionChartsProps {
  days: readonly PaviaDayMetrics[];
  /** Strict guard: when false, no ₱ rows are even built, let alone rendered. */
  canManageCosts: boolean;
}

export default function PaviaProductionCharts({ days, canManageCosts }: PaviaProductionChartsProps) {
  const waterRows = useMemo<ChartRow[]>(
    () =>
      days.map((d) => {
        const hasMeter = d.intakeRawM3 !== null || d.totalDeliveredM3 !== null;
        return {
          date: d.date,
          values: {
            intake: d.intakeRawM3,
            delivered: d.totalDeliveredM3,
            backwash: d.backwashM3 > 0 ? d.backwashM3 : hasMeter ? 0 : null,
          },
        };
      }),
    [days],
  );

  const powerRows = useMemo<ChartRow[]>(() => days.map((d) => ({ date: d.date, values: { kwh: d.powerKwh } })), [days]);

  const costRows = useMemo<ChartRow[]>(() => {
    if (!canManageCosts) return [];
    return days.map((d) => {
      const hasCost =
        (d.powerCostPhp ?? 0) > 0 || d.gensetDieselCostPhp > 0 || d.totalChemCostPhp > 0 || d.newBagFilterCostPhp > 0;
      return {
        date: d.date,
        values: hasCost
          ? { power: d.powerCostPhp ?? 0, diesel: d.gensetDieselCostPhp, chem: d.totalChemCostPhp, bags: d.newBagFilterCostPhp }
          : { power: null, diesel: null, chem: null, bags: null },
      };
    });
  }, [days, canManageCosts]);

  const n = days.length;
  const powerDays = powerRows.filter((r) => isNum(r.values.kwh));
  const avgPower = powerDays.length ? sumKey(powerRows, 'kwh') / powerDays.length : null;

  return (
    <div className="pc-grid-cards">
      <PaviaChartCard
        title="Daily Water Production (m³)"
        subtitle="Intake Raw vs Delivered (Dist + Free) vs Backwash"
        rows={waterRows}
        series={WATER}
        headline={{ value: `${formatNumber(sumKey(waterRows, 'delivered'), 0)} m³`, caption: `delivered · ${n}d` }}
        formatValue={(v) => `${formatNumber(v, 1)} m³`}
      />
      <PaviaChartCard
        title="Daily Power Consumption (kWh)"
        subtitle="Includes shared Power Meter Multiplier"
        rows={powerRows}
        series={POWER}
        headline={{ value: avgPower === null ? '—' : `${formatNumber(avgPower, 0)} kWh`, caption: 'avg per day' }}
        formatValue={(v) => `${formatNumber(v, 1)} kWh`}
      />
      {canManageCosts && (
        <PaviaChartCard
          title="Daily Cost Breakdown (₱)"
          subtitle="Grid Power + Genset Diesel + Chemicals + New 5 µm Bag Filters (Washed = ₱0)"
          rows={costRows}
          series={COST}
          stacked
          headline={{ value: formatPhp(COST.reduce((acc, s) => acc + sumKey(costRows, s.key), 0)), caption: `total · ${n}d` }}
          formatValue={formatPhp}
          formatAxis={(v) => `₱${compactNumber(v)}`}
        />
      )}
    </div>
  );
}
