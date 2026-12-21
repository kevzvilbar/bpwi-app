'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronLeft, ChevronRight, Plus, RefreshCw } from 'lucide-react';
import { addIsoDays, formatDateOnly, fmtTimeManila } from '@/lib/date';
import { byPoint, pressureLabel, PRESSURE_AREAS, pressureStats, type Reading } from '@/lib/pressure';
import PressurePoints, { type PointSite } from './PressurePoints';

type Props = {
  sites: PointSite[]; readings: Reading[]; today: string; orgId: string;
  canManage: boolean; personal: boolean; canLog: boolean;
};

function PointChart({ rows, dates, name }: { rows: Reading[]; dates: string[]; name: string }) {
  const peak = Math.max(1, ...rows.map(r => Math.max(r.minimum, r.psi)));
  return <div className="psi-chart">
    <strong>{name} · Daily low (PSI)</strong>
    <svg viewBox="0 0 350 142" role="img" aria-label={'Lowest daily pressure at ' + name + '. Lines mark the minimum for each reading.'}>
      {dates.map((date,i) => {
        const { min } = pressureStats(rows.filter(r => r.date === date));
        const height = min ? 88 * min.psi / peak : 0;
        const threshold = min ? 110 - 88 * min.minimum / peak : 0;
        return <g key={date} transform={'translate(' + (25 + 50*i) + ',0)'}>
          {min && <>
            <rect x="-14" width="28" y={110-height} height={height} rx="3"
              fill={min.psi < min.minimum ? 'var(--danger)' : 'var(--accent)'} />
            <path d={'M-20 ' + threshold + ' h40'} stroke="currentColor" strokeWidth="2" strokeDasharray="4 2" />
          </>}
          <text textAnchor="middle" y={101-height} fill="currentColor">{min ? min.psi : '–'}</text>
          <text textAnchor="middle" y="131" fill="currentColor">{date.slice(8)}</text>
        </g>;
      })}
    </svg>
    <small>Dashed lines show the minimum required at the time of the daily low.</small>
    <div className="psi-readings">
      {rows.slice().reverse().map(r => <div key={r.id}>
        <span>{formatDateOnly(r.date)} {r.time && fmtTimeManila(r.time)}</span>
        <b>{r.psi} PSI</b>
        <span>{r.psi < r.minimum ? 'Low' : 'OK'} · Min {r.minimum}</span>
      </div>)}
      {!rows.length && <p>No readings in this period.</p>}
    </div>
  </div>;
}

export default function PressureMonitor({ sites, readings, today, orgId, canManage, personal, canLog }: Props) {
  const router = useRouter();
  const [week,setWeek] = useState(0);
  const [area,setArea] = useState('');
  const [selected,setSelected] = useState('');
  const dates = Array.from({length:7}, (_,i) => addIsoDays(today, i-6-week*7));
  const newestFirst = dates.slice().reverse();
  const rows = readings.filter(r => dates.includes(r.date) && (!area || r.area === area));
  const groups = byPoint(rows);
  const points = new Map(sites.filter(s => s.pressure_min_psi != null && (!area || s.area_code === area))
    .map(s => [s.id,{ name: s.name, area: s.area_code ?? '', minimum: s.pressure_min_psi }]));
  for (const r of rows) if (!points.has(r.point)) points.set(r.point, { name: r.name, area: r.area, minimum: null });
  const stats = pressureStats(rows);
  const ordered = [...points].map(([id,p]) => {
    const logs = groups.get(id) ?? [];
    return { ...p, id, logs, low: pressureStats(logs).low };
  }).sort((a,b) => b.low - a.low || a.area.localeCompare(b.area) || a.name.localeCompare(b.name));
  return <main className="psi-page stack-md">
    <div className="row-between">
      <h1>Pressure Monitor</h1>
      <div className="row-wrap">
        <button className="btn" aria-label="Refresh readings" onClick={() => router.refresh()}><RefreshCw size={16}/></button>
        {canLog && <Link className="btn btn-primary" href="/activities?log=pressure"><Plus size={16}/> Log pressure</Link>}
      </div>
    </div>
    <div className="psi-toolbar">
      <select className="input" aria-label="Service area" value={area} onChange={e => { setArea(e.target.value); setSelected(''); }}>
        <option value="">All areas</option>
        {PRESSURE_AREAS.map(code => <option key={code} value={code}>{pressureLabel(code)}</option>)}
      </select>
      <div className="row-between">
        <button className="btn" aria-label="Previous seven days" disabled={week===3} onClick={() => setWeek(week+1)}><ChevronLeft size={16}/></button>
        <strong>{formatDateOnly(dates[0])} – {formatDateOnly(dates[6])}</strong>
        <button className="btn" aria-label="Next seven days" disabled={!week} onClick={() => setWeek(week-1)}><ChevronRight size={16}/></button>
      </div>
    </div>
    <section className="card psi-panel">
      <div className="psi-totals">
        <div>Readings<b>{stats.count}</b></div>
        <div>Below min.<b className={stats.low ? 'psi-danger' : ''}>{stats.low}</b></div>
        <div>Lowest PSI<b>{stats.min?.psi ?? '–'}</b></div>
      </div>
      <div className="psi-note">
        <strong>Daily low · PSI</strong> · Tap a point for its chart and all readings.
        <div>↓ Below minimum · – No reading · Manila time</div>
        {personal && <div>Only logs you submitted or worked on are shown.</div>}
      </div>
      {ordered.length ? <div className="psi-scroll">
        <table aria-label="Daily minimum pressure in PSI">
          <thead><tr><th scope="col">Point</th>{newestFirst.map(d => <th key={d} scope="col">{d.slice(5).replace('-','/')}</th>)}</tr></thead>
          {ordered.map(p => {
            const open = selected === p.id;
            const toggle = () => setSelected(open ? '' : p.id);
            return <tbody key={p.id}>
              <tr>
                <th scope="row"><button aria-expanded={open} onClick={toggle}>
                  <small>{pressureLabel(p.area)} · {p.minimum == null ? 'Past logs' : 'Min ' + p.minimum}</small>
                  {p.name} {open ? '▴' : '▾'}
                </button></th>
                {newestFirst.map(date => {
                  const { min,low } = pressureStats(p.logs.filter(r => r.date === date));
                  return <td key={date}>
                    <button aria-expanded={open} onClick={toggle} className={low ? 'psi-low' : min ? 'psi-ok' : ''}
                      aria-label={p.name + ' ' + date + (min ? ' ' + min.psi + ' PSI' + (low ? ' below minimum' : '') : ' no reading')}>
                      {low > 0 && '↓'}{min?.psi ?? '–'}
                    </button>
                  </td>;
                })}
              </tr>
              {open && <tr><td colSpan={8}><PointChart name={p.name} dates={dates} rows={p.logs}/></td></tr>}
            </tbody>;
          })}
        </table>
      </div> : <p className="psi-note">{canManage ? 'Add a monitoring point below to start tracking pressure.' : 'No points in this view. Ask a site editor to add a monitoring point.'}</p>}
    </section>
    {canManage && <PressurePoints sites={sites} orgId={orgId} />}
  </main>;
}
