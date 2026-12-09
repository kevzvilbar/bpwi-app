'use client';

import { useEffect, useState } from 'react';
import { formatManila } from '@/lib/date';
import {
  facilitiesNeedingAttention,
  formatElapsed,
  type FacilityPowerState,
  type FacilityStatus,
} from '@/lib/facility-outage';

const STATE_LABEL: Record<FacilityPowerState, string> = {
  shutdown: 'Shut down',
  on_genset: 'Online · genset',
  on_grid: 'Online · grid',
  restored: 'Restored',
};

/** Facilities that are down or on genset power, from their latest logged shutdown/restoration event. */
export default function FacilityStatusPanel({ statuses }: { statuses: readonly FacilityStatus[] }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);

  const attention = facilitiesNeedingAttention(statuses);
  if (attention.length === 0) return null;
  const down = attention.filter((s) => s.state === 'shutdown').length;

  return (
    <section aria-label="Facility power status" className="facility-status-panel card card-pad-xs">
      <div className="facility-status-head">
        <strong>Facility status</strong>
        <span className={down > 0 ? 'tone-danger' : 'tone-warn'}>
          {down > 0 ? `${down} shut down` : 'Running on genset'}
        </span>
      </div>
      <ul className="facility-status-list">
        {attention.map((s) => (
          <li key={s.site} className={`facility-status-row is-${s.state}`}>
            <span className="facility-status-site">{s.site}</span>
            <span className="facility-status-state">{STATE_LABEL[s.state]}</span>
            <span className="facility-status-cause">{s.cause}</span>
            <span className="facility-status-since">
              since {formatManila(s.since)}
              {now !== null ? ` · ${formatElapsed(s.since, now)}` : ''}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
