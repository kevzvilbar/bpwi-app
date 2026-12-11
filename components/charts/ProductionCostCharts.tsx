'use client';
import ChartCard from './ChartCard';
import { fmt, num, type Row, type SeriesDef } from './chart-kit';

// Map these keys to your real column names. Missing days must be null, not 0,
// so charts, tooltips and "days with no data" counts stay honest.
const WATER: SeriesDef[] = [
  { key: 'intake_raw', label: 'Intake raw', color: '#2563eb', unit: 'm³' },
  { key: 'delivered', label: 'Delivered', color: '#059669', unit: 'm³' },
  { key: 'backwash', label: 'Backwash', color: '#f59e0b', unit: 'm³' },
];
const POWER: SeriesDef[] = [{ key: 'kwh', label: 'Power', color: '#7c3aed', unit: 'kWh' }];
const COST: SeriesDef[] = [
  { key: 'power_cost', label: 'Power', color: '#7c3aed', unit: '₱' },
  { key: 'diesel_cost', label: 'Diesel', color: '#ea580c', unit: '₱' },
  { key: 'chem_cost', label: 'Chemicals', color: '#0891b2', unit: '₱' },
  { key: 'bag_cost', label: 'New bags', color: '#0f766e', unit: '₱' },
];

const sum = (rows: Row[], keys: string[]) =>
  rows.reduce((a, r) => a + keys.reduce((b, k) => b + (num(r[k]) ? (r[k] as number) : 0), 0), 0);
const avgOf = (rows: Row[], key: string) => {
  const v = rows.map((r) => r[key]).filter(num);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};

export default function ProductionCostCharts({
  data, days, onDaysChange,
}: { data: Row[]; days: number; onDaysChange: (d: number) => void }) {
  const range = { value: days, options: [10, 30, 90], onChange: onDaysChange };
  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
      <ChartCard
        title="Daily water production" subtitle="Intake raw vs delivered (distribution + free) vs backwash"
        data={data} series={WATER} suffix=" m³" range={range}
        headline={{ value: `${fmt(sum(data, ['delivered']))} m³`, caption: `delivered, ${days}d` }}
      />
      <ChartCard
        title="Daily power consumption" subtitle="Includes shared power meter multiplier"
        data={data} series={POWER} suffix=" kWh" range={range}
        headline={{ value: `${fmt(avgOf(data, 'kwh'))} kWh`, caption: 'avg per day' }}
      />
      <ChartCard
        title="Daily cost breakdown" subtitle="Grid power + genset diesel + chemicals + new 5 µm bag filters (washed = ₱0)"
        data={data} series={COST} stacked prefix="₱" range={range}
        headline={{ value: `₱${fmt(sum(data, COST.map((s) => s.key)))}`, caption: `total, ${days}d` }}
      />
    </div>
  );
}
