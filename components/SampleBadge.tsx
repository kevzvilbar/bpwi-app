'use client';

import { formatSampleRemaining } from '@/lib/sample-logs';

export function SampleBadge({ expiresAt }: { expiresAt?: string | null }) {
  return (
    <span
      title="Sample log — excluded from KPIs/reports and automatically deleted after 24 hours"
      className="x-c7603c"
    >
      SAMPLE · {formatSampleRemaining(expiresAt)}
    </span>
  );
}

export function SamplePrintWatermark() {
  return (
    <div className="sample-print-watermark" aria-hidden="true">
      SAMPLE — AUTO-DELETES IN 24H
    </div>
  );
}
