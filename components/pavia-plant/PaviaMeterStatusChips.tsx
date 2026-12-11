'use client';

import type { PaviaMeterFlag, PaviaPlantConfigRow, PaviaPlantSummary } from '@/lib/pavia-plant-ops';
import {
  getActiveRemarksForDate,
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
  onConfirmFlag?: (flag: PaviaMeterFlag, date: string) => void;
}

/**
 * Status chips for the meter window and automatic unconfirmed meter flags (one-tap confirm buttons for
 * Heads/Admins, badges for others). Confirmed remarks are shown by the remark strip and the marked cells.
 */
export default function PaviaMeterStatusChips({
  d,
  plantConfig,
  remarks,
  canConfirmRemarks,
  onConfirmFlag,
}: PaviaMeterStatusChipsProps) {
  const remarkedMeters = new Set(getActiveRemarksForDate(remarks, d.date).map((r) => r.meter_key));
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
