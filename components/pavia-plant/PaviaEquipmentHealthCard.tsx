'use client';

import { Plus } from 'lucide-react';
import type { PaviaAssetHealth, PumpDutyMode } from '@/lib/pavia-plant-ops';
import { BAG_FILTER_ACTIVITY_TYPE, PAVIA_BAG_FILTER_HOUSING_GROUPS } from '@/lib/bag-filter';
import {
  BAG_FILTER_MAX_DAYS, MMF_BACKWASH_MAX_DAYS, classifyDue, type DueInfo, type DueState,
} from '@/lib/pavia-plant/equipment-due';
import { manilaToday } from '@/lib/date';
import { Badge, type BadgeTone } from '@/components/ui';

const DUE_TONE: Record<DueState, BadgeTone> = { ok: 'ok', due: 'warn', overdue: 'danger', never: 'danger' };
const BF_MODE_TEXT = { new: 'New', washed: 'Wash', mixed: 'Mix', unlogged: 'None' } as const;

function dueLabel(d: DueInfo): string {
  if (d.state === 'never') return 'No log';
  if (d.state === 'overdue') return `Overdue ${d.overdueBy}d`;
  return d.state === 'due' ? 'Due today' : 'OK';
}

function fmtMode(m: PumpDutyMode): string {
  if (m === 'main') return 'Main Booster';
  if (m === 'spare') return 'Spare Booster';
  if (m === 'both') return 'Both Running';
  return 'Not logged';
}

const late = (d: DueInfo) => d.state === 'overdue' || d.state === 'never';

/**
 * One place for MMF, bag filter and booster status. MMFs must be backwashed every day and bag
 * filters changed within 5 days; the last-ever dates come from shift history, so a quiet period
 * never reads as "never logged". The Log buttons appear only when `onLog` is given.
 */
export default function PaviaEquipmentHealthCard({ assetHealth, today = manilaToday(), onLog }: {
  assetHealth: PaviaAssetHealth;
  today?: string;
  onLog?: (activityType: string) => void;
}) {
  const bfById = new Map(assetHealth.bfHousings.map((h) => [h.housing, h]));
  const mmf = assetHealth.mmfUnits.map((u) => ({ u, due: classifyDue(u.lastEverDate ?? u.lastBackwashDate, today, MMF_BACKWASH_MAX_DAYS) }));
  const bf = assetHealth.bfHousings.map((h) => classifyDue(h.lastEverDate ?? h.lastChangedDate, today, BAG_FILTER_MAX_DAYS));
  const mmfLate = mmf.filter((m) => late(m.due)).length;
  const bfLate = bf.filter(late).length;

  const logButton = (type: string, label: string, urgent: boolean) => onLog && (
    <button type="button" className={`btn btn-sm pavia-eq-log${urgent ? ' btn-primary' : ''}`} onClick={() => onLog(type)}>
      <Plus size={15} aria-hidden="true" />{label}
    </button>
  );

  return (
    <div className="card card-pad stack-sm" aria-label="Equipment health">
      <div>
        <strong className="u-font-size-14px">Equipment Health (MMF, Bag Filters &amp; Boosters)</strong>
        <div className="text-secondary-xs">
          MMF backwash every {MMF_BACKWASH_MAX_DAYS} day · bag filter change every {BAG_FILTER_MAX_DAYS} days. Dates come
          from all submitted logs, not only the selected period.
        </div>
      </div>

      <div className="pavia-eq-head">
        <strong className="u-font-size-12-5px">MMF 1–4 backwash</strong>
        <span className="pavia-eq-row">
          <Badge tone={mmfLate ? 'danger' : 'ok'} size="sm">{mmfLate ? `${mmfLate} of ${mmf.length} overdue` : 'All on time'}</Badge>
          {logButton('backwash', 'Log backwash', mmfLate > 0)}
        </span>
      </div>
      <div className="pavia-eq-grid">
        {mmf.map(({ u, due }) => {
          const last = u.lastEverDate ?? u.lastBackwashDate;
          return (
            <div key={u.unitName} className="field-subpanel stack-xs">
              <div className="row-between-wrap">
                <strong className="u-font-size-13px">{u.unitName}</strong>
                <Badge tone={DUE_TONE[due.state]} size="sm">{dueLabel(due)}</Badge>
              </div>
              <div className="text-secondary-xs tabular-nums">
                Last BW: <strong>{last ?? 'No log found'}</strong>{due.days !== null ? ` (${due.days}d ago)` : ''}
              </div>
              <div className="text-secondary-xs tabular-nums">
                Period: {u.runs} BW · {u.totalBackwashM3.toFixed(1)} m³
                {u.latestDeltaPsi !== null ? ` · ΔP: ${u.latestDeltaPsi} PSI` : ''}
                {u.latestEndTurbidityNtu !== null ? ` · End: ${u.latestEndTurbidityNtu} NTU` : ''}
              </div>
            </div>
          );
        })}
      </div>

      <div className="pavia-eq-head">
        <strong className="u-font-size-12-5px">Bag Filter Housings (BF1–BF12)</strong>
        <span className="pavia-eq-row">
          <Badge tone={bfLate ? 'danger' : 'ok'} size="sm">{bfLate ? `${bfLate} of ${bf.length} overdue` : 'All on time'}</Badge>
          {logButton(BAG_FILTER_ACTIVITY_TYPE, 'Log bag filter', bfLate > 0)}
        </span>
      </div>
      <div className="pavia-eq-grid pavia-eq-grid-bf">
        {PAVIA_BAG_FILTER_HOUSING_GROUPS.map((grp) => (
          <div key={grp.unitLabel} className="field-subpanel stack-xs">
            <span className="text-secondary-xs u-font-weight-700">{grp.unitLabel} Train</span>
            <div className="pavia-eq-tiles">
              {grp.housings.map((tag) => {
                const info = bfById.get(tag);
                const last = info?.lastEverDate ?? info?.lastChangedDate ?? null;
                const due = classifyDue(last, today, BAG_FILTER_MAX_DAYS);
                return (
                  <div key={tag} className="bf-housing-tile" title={`${tag}: ${dueLabel(due)}${due.days !== null ? ` · ${due.days}d since last change` : ''}`}>
                    <div className="row-between-wrap pavia-eq-tilehead">
                      <strong className="u-font-size-12px">{tag}</strong>
                      <Badge tone={DUE_TONE[due.state]} size="sm">
                        {due.state === 'overdue' || due.state === 'due' ? `${due.days}d` : BF_MODE_TEXT[info?.lastMode ?? 'unlogged']}
                      </Badge>
                    </div>
                    <span className="text-secondary-xs u-font-size-12px">{last ? last.slice(5) : 'No log'}</span>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <div className="field-subpanel stack-xs">
        <strong className="u-font-size-12-5px">Booster &amp; Spare Pump Alternation</strong>
        <div className="text-secondary-xs tabular-nums">
          Pre-MMF: <strong>{fmtMode(assetHealth.preMmfPumpCounts.latest)}</strong> (Main {assetHealth.preMmfPumpCounts.main}d · Spare {assetHealth.preMmfPumpCounts.spare}d)
        </div>
        <div className="text-secondary-xs tabular-nums">
          Distribution: <strong>{fmtMode(assetHealth.distPumpCounts.latest)}</strong> (Main {assetHealth.distPumpCounts.main}d · Spare {assetHealth.distPumpCounts.spare}d)
        </div>
      </div>
    </div>
  );
}
