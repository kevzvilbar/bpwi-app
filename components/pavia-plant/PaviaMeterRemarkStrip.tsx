'use client';

import { formatShortDayDate } from '@/lib/date';
import type { JobOrderRow } from '@/lib/activity-types';
import { formatMeterJoStatusLabel } from '@/lib/pavia-meter-jo';
import type { PaviaPlantConfigRow } from '@/lib/pavia-plant-ops';
import {
  getOpenRemarksByMeter,
  isRepairableRemarkStatus,
  PAVIA_METER_REMARK_STATUS_LABELS,
  resolvePaviaMeterShortLabel,
  type PaviaMeterRemarkRow,
} from '@/lib/pavia-meter-remarks';

export interface PaviaMeterRemarkStripProps {
  remarks: readonly PaviaMeterRemarkRow[];
  plantConfig?: Partial<PaviaPlantConfigRow> | null;
  canConfirmRemarks: boolean;
  canLogRepair: boolean;
  openJoByMeter?: ReadonlyMap<string, JobOrderRow>;
  onInspectRemark?: (remark: PaviaMeterRemarkRow) => void;
  onLogMeterRepair?: (meterKey: string) => void;
  onCreateJobOrder?: (remark: PaviaMeterRemarkRow) => void;
}

/** Each open meter remark once, above the daily log, with its manage and repair actions. */
export default function PaviaMeterRemarkStrip({
  remarks,
  plantConfig,
  canConfirmRemarks,
  canLogRepair,
  openJoByMeter,
  onInspectRemark,
  onLogMeterRepair,
  onCreateJobOrder,
}: PaviaMeterRemarkStripProps) {
  const open = [...getOpenRemarksByMeter(remarks).values()].sort((a, b) => a.meter_key.localeCompare(b.meter_key));
  if (open.length === 0) return null;

  return (
    <section className="pavia-remark-strip" aria-label="Open meter remarks">
      {open.map((remark) => {
        const meter = resolvePaviaMeterShortLabel(remark.meter_key, plantConfig as PaviaPlantConfigRow | null);
        const statusLabel = PAVIA_METER_REMARK_STATUS_LABELS[remark.status];
        const repairable = isRepairableRemarkStatus(remark.status);
        const linkedJo = repairable ? openJoByMeter?.get(remark.meter_key) : undefined;
        const canCreateJoHere = repairable && canConfirmRemarks && Boolean(onCreateJobOrder) && !linkedJo;
        return (
          <div key={remark.id} className={`pavia-remark-row${repairable ? ' is-repairable' : ''}`}>
            <div className="pavia-remark-main">
              <span className={`pavia-remark-dot${repairable ? ' is-repairable' : ''}`} aria-hidden="true" />
              <strong className="pavia-remark-meter">{meter}</strong>
              <span className={`pavia-remark-status${repairable ? ' is-repairable' : ''}`}>{statusLabel}</span>
              <span className="pavia-remark-meta text-secondary-xs">
                Since {formatShortDayDate(remark.remark_date)}
                {remark.note ? ` · ${remark.note}` : ''}
              </span>
            </div>
            {(canConfirmRemarks && onInspectRemark) || (repairable && canLogRepair && onLogMeterRepair) || linkedJo || canCreateJoHere ? (
              <div className="pavia-remark-item-actions">
                {canConfirmRemarks && onInspectRemark && (
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    aria-label={`Manage ${meter} remark`}
                    onClick={() => onInspectRemark(remark)}
                  >
                    Manage
                  </button>
                )}
                {linkedJo && (
                  <a
                    href="/activities?tab=job-orders"
                    className="btn btn-sm btn-ghost"
                    aria-label={`View ${linkedJo.jo_number} for ${meter}`}
                  >
                    {linkedJo.jo_number} · {formatMeterJoStatusLabel(linkedJo.status)}
                  </a>
                )}
                {canCreateJoHere && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    aria-label={`Create JO for ${meter}`}
                    onClick={() => onCreateJobOrder?.(remark)}
                  >
                    + Create JO
                  </button>
                )}
                {repairable && canLogRepair && onLogMeterRepair && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    aria-label={`Log repair for ${meter}`}
                    onClick={() => onLogMeterRepair(remark.meter_key)}
                  >
                    Log repair
                  </button>
                )}
              </div>
            ) : null}
          </div>
        );
      })}
    </section>
  );
}
