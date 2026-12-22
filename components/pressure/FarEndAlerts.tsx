import Link from 'next/link';
import { fmtTimeManila } from '@/lib/date';
import type { FarEndAlert } from '@/lib/pressure';

export default function FarEndAlerts({ alerts, canLog }: { alerts: FarEndAlert[]; canLog: boolean }) {
  if (!alerts.length) return null;
  const low = alerts.filter(a => a.status === 'low').length;
  return <section className="card psi-alert no-print" aria-label="Far-end pressure checks">
    <strong>Far-end pressure · {low ? low + ' below minimum' : 'no reading yet today'}</strong>
    <ul>
      {alerts.map(({ point, status, latest }) => <li key={point.id}>
        <span>{point.area ? point.area + ' · ' : ''}{point.name}</span>
        {status === 'low' && latest
          ? <span className="psi-alert-low">{latest.psi} PSI (min {point.minimum}){latest.time ? ' · ' + fmtTimeManila(latest.time) : ''}</span>
          : <span>No reading today</span>}
      </li>)}
    </ul>
    <div className="psi-alert-actions">
      {canLog && <Link className="btn btn-primary" href="/activities?log=pressure">Log pressure</Link>}
      <Link className="btn" href="/activities/pressure">Open Pressure Monitor</Link>
    </div>
  </section>;
}
