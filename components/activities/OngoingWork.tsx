'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Badge } from '@/components/ui';
import { formatElapsed, facilitiesNeedingAttention, type FacilityStatus } from '@/lib/facility-outage';
import { activeOrders, progressLabel, type WorkOrder, type UnassignedWork } from '@/lib/ongoing-work';
import { formatManila, formatShortDayDate } from '@/lib/date';
import { ACTIVITY_BY_ID, type DailyActivityRow } from '@/lib/activity-types';

export function useRestoration() {
  const [restoring, setRestoring] = useState<FacilityStatus | null>(null);
  return {
    start: setRestoring,
    reset: () => setRestoring(null),
    fields: restoring ? { restoring, initialActivityType: 'facility_outage', initialSiteOrWell: restoring.site } : {},
  };
}

type Restore = (facility: FacilityStatus) => void;

function FacilityLine({ facility, restore, orders }: { facility: FacilityStatus; restore?: Restore; orders: WorkOrder[] }) {
  const [now, setNow] = useState<number>();
  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(timer);
  }, []);
  const down = facility.state === 'shutdown';
  const linked = orders.filter(o => o.source_activity_id === facility.activityId);
  const followUp = progressLabel(linked);
  return (
    <div className="alert alert-warn stack-xs">
      <div className="row-between-wrap">
        <strong>{facility.site}</strong>
        <Badge tone="warn" size="sm">{down ? 'Ongoing shutdown' : 'Running on genset'}</Badge>
      </div>
      <div className="text-secondary-xs tabular-nums">
        Since {formatManila(facility.since)}
        {now && <> · {formatElapsed(facility.since, now)}</>}
      </div>
      {followUp && <div className="text-secondary-xs">{followUp.replace('Ongoing · ', '')}</div>}
      {down && restore && <button className="btn btn-sm" type="button" onClick={() => restore(facility)}>Log restoration</button>}
    </div>
  );
}

export function WorkDetail({ act, facilities, orders, restore, unassigned }: {
  unassigned?: UnassignedWork[]; act: DailyActivityRow; facilities?: FacilityStatus[]; orders: WorkOrder[]; restore?: Restore;
}) {
  const current = facilities?.find(f => f.activityId === act.id);
  if (current && (current.state === 'shutdown' || current.state === 'on_genset')) {
    return <FacilityLine facility={current} orders={orders} restore={restore} />;
  }
  const label = progressLabel(orders) || (unassigned?.some(a => a.id === act.id) ? 'Ongoing · Needs follow-up' : '');
  if (act.activity_type === 'facility_outage' && act.details?.outageEvent === 'restoration') {
    return <Badge size="sm" tone="ok">{act.details.outageCause === 'on_genset' ? 'Restored on genset' : 'Restored'}</Badge>;
  }
  return label ? <Badge tone={label === 'Follow-up completed' ? 'ok' : 'warn'} size="sm">{label}</Badge> : null;
}

export function OngoingWork({ facilities = [], orders = [], restore, onOrders, unassigned = [], onOpen }: {
  unassigned?: UnassignedWork[]; onOpen?: (act: UnassignedWork) => void;
  facilities?: FacilityStatus[]; orders?: WorkOrder[]; restore?: Restore; onOrders?: () => void;
}) {
  const attention = facilitiesNeedingAttention(facilities);
  const active = activeOrders(orders);
  const linked = new Set(orders.filter(o => o.status !== 'cancelled').map(o => o.source_activity_id));
  const waiting = unassigned.filter(a => !linked.has(a.id));
  if (!attention.length && !active.length && !waiting.length) return null;
  return (
    <section aria-label="Ongoing work" className="stack-sm">
      {attention.map(f => <FacilityLine key={f.activityId} facility={f} restore={restore} orders={orders} />)}
      {waiting.length > 0 && <details className="alert alert-warn">
        <summary className="font-bold">Ongoing · Needs follow-up ({waiting.length})</summary>
        <div className="stack-sm">
          {waiting.map(a => {
            const name = [a.site_or_well, ACTIVITY_BY_ID[a.activity_type]?.label || a.activity_type, formatShortDayDate(a.activity_date)].filter(Boolean).join(' · ');
            return onOpen ? <button key={a.id} type="button" className="btn btn-sm" onClick={() => onOpen(a)}>{name}</button>
              : <Link key={a.id} className="btn btn-sm" href={`/activities?d=${a.activity_date}&detail=${a.id}`}>{name}</Link>;
          })}
        </div>
      </details>}
      {active.length > 0 && <details className="alert alert-info">
        <summary className="font-bold">Open work orders ({active.length})</summary>
        <div className="stack-sm">
          {active.map(o => <div key={o.id}>
            <strong>{o.site_or_well || o.jo_number} · {o.title}</strong>
            <div className="text-secondary-xs">{o.jo_number} · {progressLabel([o])}</div>
          </div>)}
          {onOrders ? <button type="button" className="btn btn-sm" onClick={onOrders}>View job orders</button>
            : <Link className="btn btn-sm" href="/activities?tab=job-orders">View job orders</Link>}
        </div>
      </details>}
    </section>
  );
}
