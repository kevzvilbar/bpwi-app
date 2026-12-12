'use client';

import type { PaviaDayMetrics, PaviaPlantConfigRow } from '@/lib/pavia-plant-ops';
import PaviaProductionCharts from './PaviaProductionCharts';
import PaviaTurbidityCharts from './PaviaTurbidityCharts';

interface Props {
  days: readonly PaviaDayMetrics[];
  canManageCosts: boolean;
  today: string;
  plantConfig?: Partial<PaviaPlantConfigRow> | null;
}

/** Production charts for the dashboard range, followed by the turbidity charts with their own range. */
export default function PaviaChartsPanel({ days, canManageCosts, today, plantConfig = null }: Props) {
  return (
    <div className="stack-md">
      <PaviaProductionCharts days={days} canManageCosts={canManageCosts} />
      <PaviaTurbidityCharts today={today} plantConfig={plantConfig} />
    </div>
  );
}
