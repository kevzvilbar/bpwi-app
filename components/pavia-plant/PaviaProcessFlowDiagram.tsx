'use client';

import Link from 'next/link';
import {
  PAVIA_PFD_FILTRATION_TRAINS,
  PAVIA_PFD_PIPE_LEGEND,
  PAVIA_PFD_STAGES,
  type PaviaPfdStageId,
  type PaviaPfdUnitItem,
} from '@/lib/pavia-pfd';
import type { PaviaAssetHealth, PumpDutyMode } from '@/lib/pavia-plant-ops';
import { siteHref } from '@/lib/site-detail';
import { Badge } from '@/components/ui';

export interface PaviaPfdWaterTotals {
  intakeRawM3: number;
  preMmfM3: number;
  postBfProductM3: number;
  postBfDaysCount: number;
  distributionM3: number;
  freeWaterM3: number;
  pacKg: number;
  polymerKg: number;
  chlorineGranKg: number;
  chlorineLiqL: number;
  backwashM3: number;
}

export interface PaviaProcessFlowDiagramProps {
  assetHealth?: PaviaAssetHealth | null;
  waterTotals?: PaviaPfdWaterTotals | null;
  linkUnits?: boolean;
  showOpsDashboardLink?: boolean;
}

function fmtVol(n: number | null | undefined, dec = 1): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  return n.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: dec });
}

function dutyLabel(mode: PumpDutyMode | undefined): string {
  if (mode === 'main') return 'Duty: Main';
  if (mode === 'spare') return 'Duty: Spare';
  if (mode === 'both') return 'Duty: Both';
  return 'Standby / Standby';
}

function StageArrow() {
  return (
    <span className="pfd-connector" aria-hidden="true">
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
        <path
          d="M3 8h10m0 0L9.5 4.5M13 8l-3.5 3.5"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

export default function PaviaProcessFlowDiagram({
  assetHealth = null,
  waterTotals = null,
  linkUnits = true,
  showOpsDashboardLink = false,
}: PaviaProcessFlowDiagramProps) {
  const mmfByName = new Map((assetHealth?.mmfUnits ?? []).map((m) => [m.unitName, m]));
  const bfById = new Map((assetHealth?.bfHousings ?? []).map((b) => [b.housing, b]));

  const tankPctBySiteName: Record<string, number | null | undefined> = {
    'Pavia Plant Product Tank 1': assetHealth?.latestTankLevels?.tank1Pct,
    'Pavia Plant Product Tank 2': assetHealth?.latestTankLevels?.tank2Pct,
    'Pavia Plant Product Tank 3': assetHealth?.latestTankLevels?.tank3Pct,
    'Pavia Plant Product Tank 4': assetHealth?.latestTankLevels?.tank4Pct,
  };

  function getStageMetric(stageId: PaviaPfdStageId): string | null {
    if (stageId === 'intake_dosing' && waterTotals) {
      return `Intake: ${fmtVol(waterTotals.intakeRawM3)} m³ · PAC ${fmtVol(waterTotals.pacKg)} kg · Poly ${fmtVol(waterTotals.polymerKg)} kg`;
    }
    if (stageId === 'clarification' && assetHealth) {
      return `Desludge: C1 ${assetHealth.clarifier1Runs}× · C2 ${assetHealth.clarifier2Runs}×`;
    }
    if (stageId === 'pre_mmf_feed') {
      const parts: string[] = [];
      if (assetHealth) parts.push(dutyLabel(assetHealth.preMmfPumpCounts.latest));
      if (waterTotals) parts.push(`Pre-MMF: ${fmtVol(waterTotals.preMmfM3)} m³`);
      return parts.length > 0 ? parts.join(' · ') : null;
    }
    if (stageId === 'filtration' && waterTotals) {
      const bw = `BW ${fmtVol(waterTotals.backwashM3)} m³`;
      if (waterTotals.postBfDaysCount > 0) {
        return `Post-BF FE: ${fmtVol(waterTotals.postBfProductM3)} m³ · ${bw}`;
      }
      return bw;
    }
    if (stageId === 'product_storage' && assetHealth?.latestTankDate) {
      return `Levels logged ${assetHealth.latestTankDate}`;
    }
    if (stageId === 'distribution') {
      const parts: string[] = [];
      if (assetHealth) parts.push(dutyLabel(assetHealth.distPumpCounts.latest));
      if (waterTotals) {
        parts.push(`Dist ${fmtVol(waterTotals.distributionM3)} m³`);
        if (waterTotals.freeWaterM3 > 0) parts.push(`Free ${fmtVol(waterTotals.freeWaterM3)} m³`);
      }
      return parts.length > 0 ? parts.join(' · ') : null;
    }
    return null;
  }

  function renderUnitPill(unit: PaviaPfdUnitItem) {
    let tag: string | null = unit.detail ?? null;
    if (unit.siteName === 'Pavia Plant Clarifier 1' && assetHealth) {
      tag = `${assetHealth.clarifier1Runs} desludge`;
    } else if (unit.siteName === 'Pavia Plant Clarifier 2' && assetHealth) {
      tag = `${assetHealth.clarifier2Runs} desludge`;
    } else if (unit.siteName && unit.kind === 'tank') {
      const pct = tankPctBySiteName[unit.siteName];
      if (pct != null) tag = `${pct}%`;
    } else if (unit.id === 'pre-mmf-booster' && assetHealth) {
      tag =
        assetHealth.preMmfPumpCounts.latest === 'main' || assetHealth.preMmfPumpCounts.latest === 'both'
          ? 'Active'
          : null;
    } else if (unit.id === 'pre-mmf-spare' && assetHealth) {
      tag =
        assetHealth.preMmfPumpCounts.latest === 'spare' || assetHealth.preMmfPumpCounts.latest === 'both'
          ? 'Active'
          : 'Standby';
    } else if (unit.id === 'dist-booster' && assetHealth) {
      tag =
        assetHealth.distPumpCounts.latest === 'main' || assetHealth.distPumpCounts.latest === 'both'
          ? 'Active'
          : null;
    } else if (unit.id === 'dist-spare' && assetHealth) {
      tag =
        assetHealth.distPumpCounts.latest === 'spare' || assetHealth.distPumpCounts.latest === 'both'
          ? 'Active'
          : 'Standby';
    }

    const content = (
      <>
        <span className="pfd-unit-name">{unit.shortLabel}</span>
        {tag && <span className="pfd-unit-meta tabular-nums">{tag}</span>}
      </>
    );

    if (linkUnits && unit.siteName) {
      return (
        <Link
          key={unit.id}
          href={siteHref(unit.siteName)}
          className={`pfd-unit is-link kind-${unit.kind}`}
          title={`Open ${unit.siteName}`}
        >
          {content}
        </Link>
      );
    }

    return (
      <div key={unit.id} className={`pfd-unit kind-${unit.kind}`}>
        {content}
      </div>
    );
  }

  return (
    <section
      className="card card-pad stack-sm pfd-board"
      aria-label="Pavia Plant Process Flow Diagram"
    >
      <div className="row-between-wrap" style={{ gap: 8 }}>
        <div>
          <div className="row-xs" style={{ gap: 6 }}>
            <strong style={{ fontSize: 14 }}>Pavia Plant Process Flow Diagram (Sheet No. 1)</strong>
            <Badge size="sm" tone="info">8-Stage Treatment Train</Badge>
          </div>
          <div className="text-secondary-xs">
            Raw Intake &amp; PAC/Polymer → 3 Floc Tanks → 2 Clarifiers → 2 Settling Tanks → Pre-MMF Boosters → MMF 3/4/1/2 + BF1–12 → 4 Product Tanks → Distribution &amp; Cl₂
          </div>
        </div>
        {showOpsDashboardLink && (
          <Link href="/activities?tab=pavia-plant" className="btn btn-xs btn-primary">
            Open Plant Ops Dashboard
          </Link>
        )}
      </div>

      <div className="pfd-train-scroll">
        <div className="pfd-train">
          {PAVIA_PFD_STAGES.map((stage, idx) => {
            const metric = getStageMetric(stage.id);
            const isFiltration = stage.id === 'filtration';
            return (
              <div key={stage.id} className="pfd-stage-slot">
                {idx > 0 && <StageArrow />}
                <div className={`pfd-stage-card${isFiltration ? ' is-wide' : ''}`}>
                  <div className="pfd-stage-head">
                    <span className="pfd-stage-step tabular-nums">{stage.step}</span>
                    <div style={{ minWidth: 0 }}>
                      <div className="pfd-stage-title">{stage.title}</div>
                      <div className="pfd-stage-sub">{stage.subtitle}</div>
                    </div>
                  </div>

                  {isFiltration ? (
                    <div className="pfd-mmf-grid">
                      {PAVIA_PFD_FILTRATION_TRAINS.map((train) => {
                        const mmfHealth = mmfByName.get(train.mmfUnit);
                        const changedCount = train.housings.filter(
                          (tag) => (bfById.get(tag)?.lastMode ?? 'unlogged') !== 'unlogged',
                        ).length;
                        return (
                          <div key={train.mmfUnit} className="pfd-mmf-node">
                            <div className="row-between" style={{ gap: 4 }}>
                              <span className="pfd-unit-name">{train.mmfUnit} · {train.housingRangeLabel}</span>
                              {mmfHealth && (
                                <span className="pfd-unit-meta tabular-nums">{mmfHealth.runs} BW</span>
                              )}
                            </div>
                            <span className="pfd-stage-sub tabular-nums">
                              Backwash drain
                              {assetHealth ? ` · ${changedCount}/3 BF logged` : ''}
                            </span>
                          </div>
                        );
                      })}
                      <div className="pfd-unit kind-meter" style={{ gridColumn: '1 / -1' }}>
                        <span className="pfd-unit-name">Post-BF Water Meter (FE)</span>
                        <span className="pfd-unit-meta tabular-nums">
                          {waterTotals && waterTotals.postBfDaysCount > 0
                            ? `${fmtVol(waterTotals.postBfProductM3)} m³`
                            : 'Combined header'}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="pfd-unit-list">
                      {stage.units.map((u) => renderUnitPill(u))}
                    </div>
                  )}

                  {metric && <div className="pfd-stage-metric tabular-nums">{metric}</div>}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="pfd-legend">
        {PAVIA_PFD_PIPE_LEGEND.map((item) => (
          <span key={item.size} className="pfd-legend-item">
            <strong>{item.size}</strong>
            <span>{item.role}</span>
          </span>
        ))}
      </div>
    </section>
  );
}
