'use client';

import { formatShortDayDate } from '@/lib/date';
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
  onInspectRemark?: (remark: PaviaMeterRemarkRow) => void;
  onLogMeterRepair?: (meterKey: string) => void;
}

/** Each open meter remark once, above the daily log, with its manage and repair actions. */
export default function PaviaMeterRemarkStrip({
  remarks,
  plantConfig,
  canConfirmRemarks,
  canLogRepair,
  onInspectRemark,
  onLogMeterRepair,
}: PaviaMeterRemarkStripProps) {
  const open = [...getOpenRemarksByMeter(remarks).values()].sort((a, b) => a.meter_key.localeCompare(b.meter_key));
  if (open.length === 0) return null;

  return (
    <section className="pavia-remark-strip" aria-label="Open meter remarks">
      {open.map((remark) => {
        const meter = resolvePaviaMeterShortLabel(remark.meter_key, plantConfig as PaviaPlantConfigRow | null);
        const repairable = isRepairableRemarkStatus(remark.status);
        return (
          <div key={remark.id} className={`pavia-remark-item${repairable ? ' is-repairable' : ''}`}>
            <div>
              <strong>
                {meter}: {PAVIA_METER_REMARK_STATUS_LABELS[remark.status]}
              </strong>
              <div className="text-secondary-xs">
                Since {formatShortDayDate(remark.remark_date)}
                {remark.note ? ` · ${remark.note}` : ''}
              </div>
            </div>
            <div className="pavia-remark-item-actions">
              {canConfirmRemarks && onInspectRemark && (
                <button type="button" className="btn btn-sm" aria-label={`Manage ${meter} remark`} onClick={() => onInspectRemark(remark)}>
                  Manage
                </button>
              )}
              {repairable && canLogRepair && onLogMeterRepair && (
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  aria-label={`Log repair for ${meter}`}
                  onClick={() => onLogMeterRepair(remark.meter_key)}
                >
                  Log repair
                </button>
              )}
            </div>
          </div>
        );
      })}
    </section>
  );
}
