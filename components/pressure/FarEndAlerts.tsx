import Link from 'next/link';
import { fmtTimeManila } from '@/lib/date';
import type { FarEndAlert } from '@/lib/pressure';

export default function FarEndAlerts({ alerts, canLog }: { alerts: FarEndAlert[]; canLog: boolean }) {
  if (!alerts.length) return null;
  const low = alerts.filter(a => a.status === 'low').length;
  const actions = <div className="psi-alert-actions">
    {canLog && <Link className="btn btn-primary" href="/activities?log=pressure">Log pressure</Link>}
    <Link className="btn" href="/activities/pressure">Open Pressure Monitor</Link>
  </div>;
  // Nothing is low: a reminder to take readings only needs one line.
  if (!low) return <section className="card psi-alert is-quiet no-print" aria-label="Far-end pressure checks">
    <span><strong>Far-end pressure</strong> · no reading yet today at {alerts.map(({ point }) => point.area && !point.name.startsWith(point.area) ? point.area + ' ' + point.name : point.name).join(', ')}</span>
    {actions}
  </section>;
  return <section className="card psi-alert no-print" aria-label="Far-end pressure checks">
    <strong>Far-end pressure · {low} below minimum</strong>
    <ul>
      {alerts.map(({ point, status, latest }) => <li key={point.id}>
        <span>{point.area ? point.area + ' · ' : ''}{point.name}</span>
        {status === 'low' && latest
          ? <span className="psi-alert-low">{latest.psi} PSI (min {point.minimum}){latest.time ? ' · ' + fmtTimeManila(latest.time) : ''}</span>
          : <span>No reading today</span>}
      </li>)}
    </ul>
    {actions}
  </section>;
}
