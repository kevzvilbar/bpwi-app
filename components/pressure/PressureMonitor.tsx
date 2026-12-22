'use client';

import ActivitySections from '@/components/activities/ActivitySections';
import Link from 'next/link';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowDown, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Plus, RefreshCw } from 'lucide-react';
import { addIsoDays, formatDateOnly, fmtTimeManila } from '@/lib/date';
import { byPoint, PRESSURE_AREAS, pressureStats, type Reading } from '@/lib/pressure';
import { Button, EmptyState, PageHeader, StatStrip, Toolbar } from '@/components/ui';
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
            <path className="psi-threshold" d={'M-20 ' + threshold + ' h40'} strokeWidth="2" strokeDasharray="4 2" />
          </>}
          <text className="psi-value" textAnchor="middle" y={101-height}>{min ? min.psi : '–'}</text>
          <text className="psi-axis" textAnchor="middle" y="131">{date.slice(8)}</text>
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
    .map(s => [s.id,{ name: s.name, area: s.area_code ?? '', minimum: s.pressure_min_psi, farEnd: s.pressure_far_end }]));
  for (const r of rows) if (!points.has(r.point)) points.set(r.point, { name: r.name, area: r.area, minimum: null, farEnd: false });
  const stats = pressureStats(rows);
  const ordered = [...points].map(([id,p]) => {
    const logs = groups.get(id) ?? [];
    return { ...p, id, logs, low: pressureStats(logs).low };
  }).sort((a,b) => Number(b.farEnd) - Number(a.farEnd) || b.low - a.low || a.area.localeCompare(b.area) || a.name.localeCompare(b.name));
  // The app shell already provides the single <main id="main-content"> landmark.
  return <div className="psi-page stack-md">
    <PageHeader
      title="Pressure Monitor"
      subtitle={personal ? 'Daily lowest pressure per monitoring point · your logs only' : 'Daily lowest pressure per monitoring point · Manila time'}
      actions={<>
        <Button aria-label="Refresh readings" title="Refresh readings" onClick={() => router.refresh()}><RefreshCw size={16} aria-hidden="true"/></Button>
        {canLog && <Link className="btn btn-primary" href="/activities?log=pressure"><Plus size={16} aria-hidden="true"/> Log pressure</Link>}
      </>}
    />
    <ActivitySections value="pressure" personal={personal} />
    <Toolbar className="psi-toolbar">
      <select className="input" aria-label="Service area" value={area} onChange={e => { setArea(e.target.value); setSelected(''); }}>
        <option value="">All areas</option>
        {PRESSURE_AREAS.map(code => <option key={code} value={code}>{code}</option>)}
      </select>
      <div className="psi-weeknav">
        <Button aria-label="Previous seven days" disabled={week===3} onClick={() => setWeek(week+1)}><ChevronLeft size={16} aria-hidden="true"/></Button>
        <strong>{formatDateOnly(dates[0])} – {formatDateOnly(dates[6])}</strong>
        <Button aria-label="Next seven days" disabled={!week} onClick={() => setWeek(week-1)}><ChevronRight size={16} aria-hidden="true"/></Button>
      </div>
    </Toolbar>
    <StatStrip ariaLabel="Pressure summary for the selected week" items={[
      { label: 'Readings', value: stats.count },
      { label: 'Below minimum', value: stats.low, tone: stats.low ? 'danger' : 'default' },
      { label: 'Lowest PSI', value: stats.min?.psi ?? '–', detail: stats.min ? stats.min.name : undefined,
        tone: stats.min && stats.min.psi < stats.min.minimum ? 'danger' : 'default' },
    ]} />
    <section className="card psi-panel">
      <div className="psi-note"><strong>Daily low · PSI</strong> · Tap a point for its chart and all readings.</div>
      <ul className="psi-legend" aria-label="Legend">
        <li><span className="psi-key psi-low"><ArrowDown size={12} aria-hidden="true"/></span>Below minimum</li>
        <li><span className="psi-key psi-ok"/>At or above minimum</li>
        <li><span className="psi-key">–</span>No reading</li>
      </ul>
      {ordered.length ? <div className="psi-scroll">
        <table aria-label="Daily minimum pressure in PSI">
          <thead><tr><th scope="col">Point</th>{newestFirst.map(d => <th key={d} scope="col">{d.slice(5).replace('-','/')}</th>)}</tr></thead>
          {ordered.map(p => {
            const open = selected === p.id;
            const toggle = () => setSelected(open ? '' : p.id);
            return <tbody key={p.id}>
              <tr>
                <th scope="row"><button type="button" aria-expanded={open} onClick={toggle}>
                  <span className="psi-point">
                    <small>{p.area} · {p.minimum == null ? 'Past logs' : 'Min ' + p.minimum}{p.farEnd && <b className="psi-farend">Far end</b>}</small>
                    {p.name}
                  </span>
                  {open ? <ChevronUp size={16} aria-hidden="true"/> : <ChevronDown size={16} aria-hidden="true"/>}
                </button></th>
                {newestFirst.map(date => {
                  const { min,low } = pressureStats(p.logs.filter(r => r.date === date));
                  return <td key={date}>
                    <button type="button" aria-expanded={open} onClick={toggle} className={low ? 'psi-low' : min ? 'psi-ok' : ''}
                      aria-label={p.name + ' ' + date + (min ? ' ' + min.psi + ' PSI' + (low ? ' below minimum' : '') : ' no reading')}>
                      {low > 0 && <ArrowDown size={13} aria-hidden="true"/>}{min?.psi ?? '–'}
                    </button>
                  </td>;
                })}
              </tr>
              {open && <tr><td colSpan={8}><PointChart name={p.name} dates={dates} rows={p.logs}/></td></tr>}
            </tbody>;
          })}
        </table>
      </div> : <EmptyState
        title="No monitoring points in this view"
        description={canManage ? 'Add a monitoring point below to start tracking pressure.' : 'Ask a site editor to add a monitoring point.'} />}
    </section>
    {canManage && <PressurePoints sites={sites} orgId={orgId} />}
  </div>;
}
