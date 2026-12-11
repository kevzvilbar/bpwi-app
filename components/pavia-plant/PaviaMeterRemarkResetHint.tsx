'use client';

import {
  PAVIA_METER_REMARK_STATUS_LABELS,
  type PaviaMeterRemarkRow,
} from '@/lib/pavia-meter-remarks';

interface PaviaMeterRemarkResetHintProps {
  remark?: PaviaMeterRemarkRow;
  replaced: boolean;
}

/**
 * Compact notice inside PaviaDailyReadingModal showing when a meter has an open confirmed remark
 * and noting that saving with "Meter replaced?" checked will automatically resolve that remark.
 */
export default function PaviaMeterRemarkResetHint({
  remark,
  replaced,
}: PaviaMeterRemarkResetHintProps) {
  if (!remark) return null;
  const label = PAVIA_METER_REMARK_STATUS_LABELS[remark.status];
  return (
    <div className={replaced ? 'pavia-remark-reset-ok text-xs' : 'pavia-remark-reset-note text-xs'}>
      {replaced
        ? `✓ Saving with Meter Replaced checked will automatically resolve the open "${label}" remark (since ${remark.remark_date}).`
        : `Open remark: ${label} (since ${remark.remark_date}). Check "Meter replaced?" below if this meter was swapped.`}
    </div>
  );
}
