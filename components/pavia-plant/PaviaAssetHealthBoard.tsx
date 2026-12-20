'use client';

import type { PaviaAssetHealth, PaviaPlantConfigRow, PaviaStockRunwayItem } from '@/lib/pavia-plant-ops';
import PaviaEquipmentHealthCard from '@/components/pavia-plant/PaviaEquipmentHealthCard';
import PaviaProcessFlowDiagram, { type PaviaPfdWaterTotals } from '@/components/pavia-plant/PaviaProcessFlowDiagram';
import { Badge, type BadgeTone } from '@/components/ui';

interface PaviaAssetHealthBoardProps {
  stockRunway: readonly PaviaStockRunwayItem[];
  assetHealth: PaviaAssetHealth;
  waterTotals?: PaviaPfdWaterTotals | null;
  plantConfig?: Partial<PaviaPlantConfigRow> | null;
  /** Operators see the equipment card at the top of the page instead. */
  showEquipment?: boolean;
}

const RUNWAY_TONE: Record<PaviaStockRunwayItem['status'], BadgeTone> = {
  out: 'danger',
  critical: 'danger',
  low: 'warn',
  ok: 'ok',
};

/**
 * Pavia Plant consumables "Days Left" stock runway, the process flow diagram, and (unless the page
 * shows it elsewhere) the equipment health card. Tank levels and clarifier desludge counts are
 * rendered by the PFD itself, so they are not repeated here.
 */
export default function PaviaAssetHealthBoard({
  stockRunway,
  assetHealth,
  waterTotals = null,
  plantConfig = null,
  showEquipment = true,
}: PaviaAssetHealthBoardProps) {

  return (
    <div className="stack-md">
      {/* Stock Runway ("Days Left") */}
      <div className="card card-pad stack-sm">
        <div className="row-between-wrap">
          <div>
            <strong className="u-font-size-14px">Pavia Plant Stock Runway (&ldquo;Days Left&rdquo;)</strong>
            <div className="text-secondary-xs">
              Current Pavia Plant stock balance ÷ average daily burn in the selected period.
            </div>
          </div>
        </div>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(200px, 100%), 1fr))',
            gap: 8,
          }}
        >
          {stockRunway.map((item) => (
            <div key={item.code} className="field-subpanel stack-xs">
              <div className="row-between-wrap u-gap-6px">
                <strong className="u-font-size-12-5px">{item.label}</strong>
                <Badge tone={RUNWAY_TONE[item.status]} size="sm">
                  {item.status === 'out'
                    ? 'Out'
                    : item.daysRemaining !== null
                      ? `${item.daysRemaining}d left`
                      : item.status === 'low'
                        ? 'Low'
                        : 'Stock OK'}
                </Badge>
              </div>
              <div className="tabular-nums" style={{ fontSize: 15, fontWeight: 800 }}>
                {item.currentBalance} {item.unit}
              </div>
              <div className="text-secondary-xs tabular-nums">
                {item.avgDailyBurn > 0
                  ? `Avg burn: ${item.avgDailyBurn} ${item.unit}/day`
                  : 'No usage logged in period yet'}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Visual 8-Stage Process Flow Diagram */}
      <PaviaProcessFlowDiagram assetHealth={assetHealth} waterTotals={waterTotals} plantConfig={plantConfig} />

      {showEquipment && <PaviaEquipmentHealthCard assetHealth={assetHealth} />}
    </div>
  );
}
