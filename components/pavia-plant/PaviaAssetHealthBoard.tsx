'use client';

import type {
  PaviaAssetHealth,
  PaviaBfHousingHealth,
  PaviaStockRunwayItem,
  PumpDutyMode,
} from '@/lib/pavia-plant-ops';
import { PAVIA_BAG_FILTER_HOUSING_GROUPS } from '@/lib/bag-filter';
import PaviaProcessFlowDiagram, { type PaviaPfdWaterTotals } from '@/components/pavia-plant/PaviaProcessFlowDiagram';
import { Badge, type BadgeTone } from '@/components/ui';

interface PaviaAssetHealthBoardProps {
  stockRunway: readonly PaviaStockRunwayItem[];
  assetHealth: PaviaAssetHealth;
  waterTotals?: PaviaPfdWaterTotals | null;
}

const RUNWAY_TONE: Record<PaviaStockRunwayItem['status'], BadgeTone> = {
  out: 'danger',
  critical: 'danger',
  low: 'warn',
  ok: 'ok',
};

const BF_TONE: Record<PaviaBfHousingHealth['lastMode'], BadgeTone> = {
  new: 'ok',
  washed: 'info',
  mixed: 'ok',
  unlogged: 'neutral',
};

function fmtMode(m: PumpDutyMode): string {
  if (m === 'main') return 'Main Booster';
  if (m === 'spare') return 'Spare Booster';
  if (m === 'both') return 'Both Running';
  return 'Not logged';
}

/**
 * Displays Pavia Plant consumables "Days Left" stock runway (#6) and
 * live PFD equipment train health for MMF 1-4, BF1-12, Clarifiers 1-2,
 * Product Tanks 1-4, and Booster/Spare pairs (#4 & #5).
 */
export default function PaviaAssetHealthBoard({
  stockRunway,
  assetHealth,
  waterTotals = null,
}: PaviaAssetHealthBoardProps) {
  const bfById = new Map(assetHealth.bfHousings.map((h) => [h.housing, h]));

  return (
    <div className="stack-md">
      {/* Stock Runway ("Days Left") */}
      <div className="card card-pad stack-sm">
        <div className="row-between-wrap">
          <div>
            <strong style={{ fontSize: 14 }}>Pavia Plant Stock Runway (&ldquo;Days Left&rdquo;)</strong>
            <div className="text-secondary-xs">
              Current Pavia Plant stock balance ÷ average daily burn in the selected period.
            </div>
          </div>
        </div>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(185px, 1fr))',
            gap: 8,
          }}
        >
          {stockRunway.map((item) => (
            <div key={item.code} className="field-subpanel stack-xs">
              <div className="row-between-wrap" style={{ gap: 6 }}>
                <strong style={{ fontSize: 12.5 }}>{item.label}</strong>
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
      <PaviaProcessFlowDiagram assetHealth={assetHealth} waterTotals={waterTotals} />

      {/* Equipment Train Health Board */}
      <div className="card card-pad stack-sm">
        <div>
          <strong style={{ fontSize: 14 }}>
            PFD Equipment Train Health (Floc 1–3, Clarifiers 1–2, Settling 1–2, MMF 1–4, BF1–BF12, Product Tanks &amp; Boosters)
          </strong>
          <div className="text-secondary-xs">
            Live status wired from Backwash logs, Bag Filter swaps, and daily Plant Snapshots.
          </div>
        </div>

        {/* MMF 1-4 */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))',
            gap: 8,
          }}
        >
          {assetHealth.mmfUnits.map((mmf) => (
            <div key={mmf.unitName} className="field-subpanel stack-xs">
              <div className="row-between-wrap">
                <strong style={{ fontSize: 13 }}>{mmf.unitName}</strong>
                <Badge tone={mmf.runs > 0 ? 'info' : 'neutral'} size="sm">
                  {mmf.runs} BW
                </Badge>
              </div>
              <div className="text-secondary-xs tabular-nums">
                Last BW: <strong>{mmf.lastBackwashDate ?? 'None in period'}</strong>
                {mmf.daysSinceBackwash !== null ? ` (${mmf.daysSinceBackwash}d ago)` : ''}
              </div>
              <div className="text-secondary-xs tabular-nums">
                Vol: {mmf.totalBackwashM3.toFixed(1)} m³
                {mmf.latestDeltaPsi !== null ? ` · ΔP: ${mmf.latestDeltaPsi} PSI` : ''}
                {mmf.latestEndTurbidityNtu !== null ? ` · End: ${mmf.latestEndTurbidityNtu} NTU` : ''}
              </div>
            </div>
          ))}
        </div>

        {/* BF1-BF12 grouped by MMF train */}
        <div className="stack-xs">
          <strong style={{ fontSize: 12.5 }}>Bag Filter Housings (BF1–BF12)</strong>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
              gap: 8,
            }}
          >
            {PAVIA_BAG_FILTER_HOUSING_GROUPS.map((grp) => (
              <div key={grp.unitLabel} className="field-subpanel stack-xs">
                <span className="text-secondary-xs" style={{ fontWeight: 700 }}>
                  {grp.unitLabel} Train
                </span>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6 }}>
                  {grp.housings.map((tag) => {
                    const info = bfById.get(tag);
                    const mode = info?.lastMode ?? 'unlogged';
                    return (
                      <div
                        key={tag}
                        style={{
                          padding: '5px 6px',
                          borderRadius: 6,
                          border: '1px solid var(--border-light)',
                          background: 'var(--surface)',
                          display: 'grid',
                          gap: 3,
                        }}
                      >
                        <div className="row-between" style={{ gap: 4 }}>
                          <strong style={{ fontSize: 11.5 }}>{tag}</strong>
                          <Badge tone={BF_TONE[mode]} size="sm">
                            {mode === 'unlogged'
                              ? '—'
                              : mode === 'new'
                                ? 'New'
                                : mode === 'washed'
                                  ? 'Wash'
                                  : 'Mix'}
                          </Badge>
                        </div>
                        <span className="text-secondary-xs" style={{ fontSize: 10.5 }}>
                          {info?.lastChangedDate ? info.lastChangedDate.slice(5) : 'No log'}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Product Tanks 1-4, Boosters Alternation & Clarifiers */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
            gap: 8,
          }}
        >
          <div className="field-subpanel stack-xs">
            <div className="row-between-wrap">
              <strong style={{ fontSize: 12.5 }}>Product Tanks 1–4 Levels</strong>
              {assetHealth.latestTankDate && (
                <Badge tone="info" size="sm">{assetHealth.latestTankDate}</Badge>
              )}
            </div>
            {assetHealth.latestTankLevels ? (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 6 }}>
                {(['tank1Pct', 'tank2Pct', 'tank3Pct', 'tank4Pct'] as const).map((k, idx) => {
                  const pct = assetHealth.latestTankLevels?.[k];
                  return (
                    <div key={k} className="stack-xs" style={{ textAlign: 'center' }}>
                      <span className="text-secondary-xs">T{idx + 1}</span>
                      <strong className="tabular-nums" style={{ fontSize: 13 }}>
                        {pct != null ? `${pct}%` : '—'}
                      </strong>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="text-secondary-xs">Log optional tank levels inside Daily Meters to track storage changes.</div>
            )}
          </div>

          <div className="field-subpanel stack-xs">
            <strong style={{ fontSize: 12.5 }}>Booster &amp; Spare Pump Alternation</strong>
            <div className="text-secondary-xs tabular-nums">
              Pre-MMF: <strong>{fmtMode(assetHealth.preMmfPumpCounts.latest)}</strong> (Main{' '}
              {assetHealth.preMmfPumpCounts.main}d · Spare {assetHealth.preMmfPumpCounts.spare}d)
            </div>
            <div className="text-secondary-xs tabular-nums">
              Distribution: <strong>{fmtMode(assetHealth.distPumpCounts.latest)}</strong> (Main{' '}
              {assetHealth.distPumpCounts.main}d · Spare {assetHealth.distPumpCounts.spare}d)
            </div>
          </div>

          <div className="field-subpanel stack-xs">
            <strong style={{ fontSize: 12.5 }}>Clarifiers 1 &amp; 2 Desludging</strong>
            <div className="text-secondary-xs tabular-nums">
              Clarifier 1 runs: <strong>{assetHealth.clarifier1Runs}</strong> · Clarifier 2 runs:{' '}
              <strong>{assetHealth.clarifier2Runs}</strong>
            </div>
            <div className="text-secondary-xs">Helps explain Clarifier / Settling Loss (Raw − Pre-MMF).</div>
          </div>
        </div>
      </div>
    </div>
  );
}
