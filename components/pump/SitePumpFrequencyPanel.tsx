'use client';

import { useMemo, useState } from 'react';
import { resolvePumpVfdConfig } from '@/lib/pump-vfd';
import { buildPumpFreqTimeline, summarizeLatest, type PumpFreqSource } from '@/lib/pump-freq-timeline';
import { matchesSiteName } from '@/lib/site-detail';
import { EmptyState, SegmentedTabs } from '@/components/ui';
import PumpFrequencyReadout from '@/components/pump/PumpFrequencyReadout';

const RANGES = [
  { id: '1', label: '24 hours' },
  { id: '7', label: '7 days' },
  { id: '30', label: '30 days' },
] as const;
type RangeId = (typeof RANGES)[number]['id'];
const DAY_MS = 24 * 60 * 60 * 1000;

interface SiteLogLike {
  id: string;
  activity_type: string;
  site_or_well: string | null;
  started_at: string | null;
  created_at: string;
  details: Record<string, unknown> | null;
}

/**
 * Pump frequency history for one site, built from the Pump Monitoring logs the site page has already
 * loaded (so opening the tab costs no extra query).
 */
export default function SitePumpFrequencyPanel({
  siteName,
  activities,
  nowMs,
}: {
  siteName: string;
  activities: readonly SiteLogLike[];
  /** Reference "now" for the range cut-off (injectable for tests). */
  nowMs?: number;
}) {
  const [range, setRange] = useState<RangeId>('7');
  const sources = useMemo<PumpFreqSource[]>(
    () =>
      activities
        .filter((a) => a.activity_type === 'pump_monitoring' && matchesSiteName(a.site_or_well, siteName))
        .map((a) => ({ id: a.id, at: a.started_at ?? a.created_at, details: a.details }))
        .sort((x, y) => Date.parse(x.at) - Date.parse(y.at)),
    [activities, siteName],
  );
  const specs = useMemo(
    () => resolvePumpVfdConfig(siteName).fields.map((f) => ({ key: f.key, label: f.label.replace(/ Set Freq\. \(Hz\)$/, '') })),
    [siteName],
  );
  // Monitoring logs can exist without any VFD frequency filled in; treat that as "no readings yet".
  const hasFrequencies = useMemo(() => buildPumpFreqTimeline(sources, specs).range !== null, [sources, specs]);
  const timeline = useMemo(() => {
    const cutoff = (nowMs ?? Date.now()) - Number(range) * DAY_MS;
    return buildPumpFreqTimeline(sources.filter((r) => Date.parse(r.at) >= cutoff), specs);
  }, [sources, specs, range, nowMs]);
  const latest = useMemo(() => summarizeLatest(timeline), [timeline]);

  const rangeTabs = (
    <SegmentedTabs ariaLabel="Time range" size="sm" items={RANGES.map((r) => ({ id: r.id, label: r.label }))} value={range} onChange={setRange} />
  );

  return (
    <section className="card card-pad stack-md" aria-label="Pump frequency">
      <div className="row-between-wrap">
        <div>
          <strong>Pump Frequency</strong>
          <div className="text-secondary-xs">Set frequency (Hz) of each VFD pump at {siteName}, from Pump Monitoring logs</div>
        </div>
        {rangeTabs}
      </div>
      {!hasFrequencies ? (
        <EmptyState
          compact
          title="No pump frequency readings yet"
          description="Log Pump Monitoring with VFD frequencies and they will appear here (last 90 days of this site's logs)."
        />
      ) : (
        <PumpFrequencyReadout timeline={timeline} latest={latest} title={`${siteName} · pump frequency`} controls={rangeTabs} />
      )}
    </section>
  );
}
