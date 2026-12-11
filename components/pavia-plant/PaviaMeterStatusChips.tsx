'use client';

import { formatShortDayDate } from '@/lib/date';
import type { PaviaMeterFlag, PaviaPlantConfigRow, PaviaPlantSummary } from '@/lib/pavia-plant-ops';
import {
  getActiveRemarksForDate,
  isRepairableRemarkStatus,
  PAVIA_METER_REMARK_STATUS_LABELS,
  resolvePaviaMeterShortLabel,
  type PaviaMeterRemarkRow,
} from '@/lib/pavia-meter-remarks';
import { Badge } from '@/components/ui';

type PaviaSummaryDayRow = PaviaPlantSummary['days'][number];

export interface PaviaMeterStatusChipsProps {
  d: PaviaSummaryDayRow;
  plantConfig?: Partial<PaviaPlantConfigRow> | null;
  remarks: readonly PaviaMeterRemarkRow[];
  canConfirmRemarks: boolean;
  canLogRepair: boolean;
  onConfirmFlag?: (flag: PaviaMeterFlag, date: string) => void;
  onInspectRemark?: (remark: PaviaMeterRemarkRow) => void;
  onLogMeterRepair?: (meterKey: string) => void;
}

/**
 * Status chips for the meter window, confirmed remarks (carry forward across later days until resolved),
 * and automatic unconfirmed meter flags (one-tap confirm buttons for Heads/Admins, badges for others).
 */
export default function PaviaMeterStatusChips({
  d,
  plantConfig,
  remarks,
  canConfirmRemarks,
  canLogRepair,
  onConfirmFlag,
  onInspectRemark,
  onLogMeterRepair,
}: PaviaMeterStatusChipsProps) {
  const activeRemarks = getActiveRemarksForDate(remarks, d.date);
  const remarkedMeters = new Set(activeRemarks.map((r) => r.meter_key));
  const unconfirmedFlags = d.meterFlags.filter((f) => !remarkedMeters.has(f.meter));

  return (
    <>
      {d.meterWindow === 'pending' && d.reading && (
        <Badge tone="info" size="sm">
          <span title="This row's meter figures use tomorrow's morning reading">Pending next reading</span>
        </Badge>
      )}
      {d.meterSpanDays !== null && d.meterSpanDays > 1 && (
        <Badge tone="warn" size="sm">
          <span title={`A reading day was skipped, so the meter figures here cover ${d.meterSpanDays} days`}>
            Spans {d.meterSpanDays} days
          </span>
        </Badge>
      )}
      {activeRemarks.map((remark) => {
        const meterShort = resolvePaviaMeterShortLabel(remark.meter_key, plantConfig as PaviaPlantConfigRow | null);
        const statusLabel = PAVIA_METER_REMARK_STATUS_LABELS[remark.status];
        const repairable = isRepairableRemarkStatus(remark.status);
        const chipText = `${meterShort}: ${statusLabel}`;
        const title = `${chipText} (since ${formatShortDayDate(remark.remark_date)})${remark.note ? ` — ${remark.note}` : ''}`;
        // A resolved remark is history on the days it covered: nothing left to manage or repair.
        if (remark.resolved_at) {
          return (
            <Badge key={remark.id} tone="neutral" size="sm">
              <span title={`${title} · since resolved`}>{chipText}</span>
            </Badge>
          );
        }
        return (
          <span key={remark.id} className="pavia-remark-chip-group">
            {canConfirmRemarks && onInspectRemark ? (
              <button
                type="button"
                className={`pavia-remark-chip-btn${repairable ? ' is-repairable' : ''}`}
                title={`${title} · Click to manage or resolve`}
                onClick={() => onInspectRemark(remark)}
              >
                {chipText}
              </button>
            ) : (
              <Badge tone={repairable ? 'danger' : 'info'} size="sm">
                <span title={title}>{chipText}</span>
              </Badge>
            )}
            {repairable && canLogRepair && onLogMeterRepair && (
              <button
                type="button"
                className="pavia-repair-link-btn"
                title={`Log Plant Meter Repair for ${meterShort}`}
                onClick={() => onLogMeterRepair(remark.meter_key)}
              >
                Log repair →
              </button>
            )}
          </span>
        );
      })}
      {unconfirmedFlags.map((flag) => {
        const baseLabel = flag.kind === 'stuck' ? 'Meter stuck?' : 'Unusual reading';
        const label =
          unconfirmedFlags.length > 1
            ? `${resolvePaviaMeterShortLabel(flag.meter, plantConfig as PaviaPlantConfigRow | null)}: ${baseLabel}`
            : baseLabel;
        if (canConfirmRemarks && onConfirmFlag) {
          return (
            <button
              key={`${flag.meter}-${flag.kind}`}
              type="button"
              className="pavia-flag-chip-btn"
              title={`${flag.detail} Click to confirm remark.`}
              onClick={() => onConfirmFlag(flag, d.date)}
            >
              {label}
            </button>
          );
        }
        return (
          <Badge key={`${flag.meter}-${flag.kind}`} tone="warn" size="sm">
            <span title={flag.detail}>{label}</span>
          </Badge>
        );
      })}
    </>
  );
}
