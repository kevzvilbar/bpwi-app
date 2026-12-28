'use client';

import { useEffect, useState } from 'react';
import { lookUpOutage } from '@/lib/browser/outage-report';
import { outageTimeRows, type OutageLookup } from '@/lib/outage-report';
import type { DailyActivityRow } from '@/lib/activity-types';
import { formatReportPrintedTs } from '@/components/ReportSheetPrimitives';

export default function OutageTimes({ activity }: { activity: DailyActivityRow }) {
  const [other, setOther] = useState<{ id: string; found: OutageLookup } | null>(null);
  useEffect(() => {
    let live = true;
    void lookUpOutage(activity).then((found) => { if (live) setOther({ id: activity.id, found }); });
    return () => { live = false; };
  }, [activity]);

  const event = activity.details?.outageEvent === 'restoration' ? 'restoration' : 'shutdown';
  const found: OutageLookup = other?.id === activity.id ? other.found : { state: 'loading' };
  const rows = outageTimeRows(event, activity.completed_at ?? null, found, Date.now(), formatReportPrintedTs);
  return <>
    <div><b>Logged:</b> {formatReportPrintedTs(activity.created_at)}</div>
    {event === 'shutdown' && found.state !== 'loading' && found.state !== 'unknown' && (
      <div><b>Facility:</b> {found.state === 'ongoing' ? 'Ongoing shutdown' : 'Restored'}</div>
    )}
    {rows.map(([label, value]) => <div key={label}><b>{label}:</b> {value}</div>)}
  </>;
}
