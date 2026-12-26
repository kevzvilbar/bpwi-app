'use client';

import { formatShortDayDate } from '@/lib/date';
import { Sparkline } from '@/components/ui';
import type { SparklinePoint } from '@/lib/sparklines';

type Props = {
  canVerifyActivity: boolean;
  date: string;
  onDutyCount: number;
  idleOnDutyCount: number;
  dateActivitiesCount: number;
  verifiedCount: number;
  flaggedCount: number;
  openJoCount: number;
  openHighJos: number;
  paviaTodayDone: boolean;
  paviaStatusUnknown?: boolean;
  trends?: {
    activitiesDaily?: SparklinePoint[];
    plantDistDaily?: SparklinePoint[];
  };
};

export default function MonitorSummaryBand(p: Props) {
  return (
    <section
      aria-label="Today operations summary"
      className={`today-summary-band${!p.canVerifyActivity ? ' cols-3' : ''}`}
    >
      {p.canVerifyActivity && (
        <div className="today-summary-cell">
          <span className="today-summary-label">Crew on Duty</span>
          <span className="today-summary-value">{p.onDutyCount}</span>
          <span className={`today-summary-sub ${p.idleOnDutyCount > 0 ? 'tone-warn' : p.onDutyCount > 0 ? 'tone-ok' : ''}`}>
            {p.idleOnDutyCount > 0 ? `${p.idleOnDutyCount} without logs yet` : p.onDutyCount > 0 ? 'All on-duty crew active' : 'No one on duty'}
          </span>
        </div>
      )}
      <div className="today-summary-cell">
        <span className="today-summary-label">Logged Activities</span>
        <span className="today-summary-value">{p.dateActivitiesCount}</span>
        <span className="today-summary-sub">
          {p.verifiedCount} verified · {p.flaggedCount} flagged
        </span>
        {p.trends?.activitiesDaily && (
          <Sparkline points={p.trends.activitiesDaily} label="14-day activity log trend" tone="accent" width={96} height={22} />
        )}
      </div>
      <div className="today-summary-cell">
        <span className="today-summary-label">Open Job Orders</span>
        <span className="today-summary-value">{p.openJoCount}</span>
        <span className={`today-summary-sub ${p.openHighJos > 0 ? 'tone-danger' : 'tone-ok'}`}>
          {p.openHighJos > 0 ? `${p.openHighJos} high priority` : 'No high priority'}
        </span>
      </div>
      <div className="today-summary-cell">
        <span className="today-summary-label">Plant Meter</span>
        {/* Calm status only: the "due" alarm lives in the banner above, so it is not repeated here. */}
        <span className="today-summary-value">{p.paviaStatusUnknown ? 'Unavailable' : p.paviaTodayDone ? 'Logged' : 'Not yet'}</span>
        <span className={`today-summary-sub ${p.paviaTodayDone && !p.paviaStatusUnknown ? 'tone-ok' : ''}`}>
          {formatShortDayDate(p.date)}
        </span>
        {p.trends?.plantDistDaily && (
          <Sparkline points={p.trends.plantDistDaily} label="14-day Pavia distribution trend" unit="m³" tone="ok" width={96} height={22} />
        )}
      </div>
    </section>
  );
}
