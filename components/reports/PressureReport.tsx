import type { AreaReportSection } from '@/lib/area-report';
import { pressureStats, byPoint, pressureLabel } from '@/lib/pressure';

export default function PressureReport({ sec }: { sec: AreaReportSection }) {
  const current = pressureStats(sec.current.pressure);
  const previous = pressureStats(sec.previous.pressure);
  if (sec.kind !== 'service' && !(sec.kind === 'combined' && (current.count || previous.count))) return null;
  return (
    <div className="ar-block">
      <h3 className="ar-block-title">Network pressure (PSI) {sec.area === 'PR2' && '· PRR2'}</h3>
      <p>{current.count ? <>{current.low} of {current.count} below minimum · Lowest {current.min?.psi} PSI at {current.min?.name} on {current.min?.date} · Average {current.avg?.toFixed(2)} PSI</>
        : 'No submitted or verified pressure readings.'}</p>
      <p>Previous period · {previous.count ? <>{previous.low} of {previous.count} below minimum · Lowest {previous.min?.psi} PSI · Average {previous.avg?.toFixed(2)} PSI</> : 'No readings'}</p>
      {current.count > 0 && sec.kind === 'service' && <table className="ar-table">
        <thead><tr><th>Point</th><th>Readings</th><th>Minimum required</th><th>Lowest</th><th>Average</th><th>Below min.</th></tr></thead>
        <tbody>{[...byPoint(sec.current.pressure)].map(([id, rows]) => {
          const stats = pressureStats(rows);
          return <tr key={id}>
            <td>{pressureLabel(rows[0].area)} · {rows[0].name}</td>
            <td>{stats.count}</td><td>{[...new Set(rows.map(r => r.minimum))].join(' / ')}</td>
            <td>{stats.min?.psi}</td><td>{stats.avg?.toFixed(2)}</td><td>{stats.low}</td>
          </tr>;
        })}</tbody>
      </table>}
    </div>
  );
}
