'use client';

import { EmptyState } from '@/components/ui';
import PumpFrequencyChart, { formatPumpTime } from '@/components/pump/PumpFrequencyChart';
import { formatHz, type PumpFreqLatest, type PumpFreqTimeline } from '@/lib/pump-freq-timeline';

const VALUE_STYLE = { fontSize: 'var(--text-xl)' } as const;

/** Latest set frequency per pump plus the step chart, shared by the monitor window and the site tab. */
export default function PumpFrequencyReadout({
  timeline,
  latest,
}: {
  timeline: PumpFreqTimeline | null;
  latest: readonly PumpFreqLatest[];
}) {
  return (
    <>
      <div className="grid-3">
        {latest.map((l) => (
          <div key={l.key} className="field-subpanel stack-xs">
            <div className="text-secondary-xs">{l.label}</div>
            <div className="font-bold" style={VALUE_STYLE}>{l.hz === null ? '—' : `${formatHz(l.hz)} Hz`}</div>
            <div className="text-secondary-xs">
              {l.hz === null
                ? 'No readings in this period'
                : l.lastChangeAt === null
                  ? 'No change in this period'
                  : `Changed ${formatPumpTime(l.lastChangeAt)}`}
            </div>
          </div>
        ))}
      </div>
      {timeline && timeline.range ? (
        <PumpFrequencyChart timeline={timeline} />
      ) : (
        <EmptyState compact title="No readings in this period." description="Try a longer range." />
      )}
    </>
  );
}
