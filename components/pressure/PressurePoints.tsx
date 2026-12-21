'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { DEFAULT_MIN_PSI, PRESSURE_AREAS, pressureLabel } from '@/lib/pressure';
import { savePressurePoint } from '@/lib/pressure-api';

export type PointSite = { id: string; name: string; area_code: string | null; pressure_min_psi: number | null };

export default function PressurePoints({ sites, orgId }: { sites: PointSite[]; orgId: string }) {
  const router = useRouter();
  const [area,setArea] = useState<string>('BAR');
  const [id,setId] = useState('');
  const [name,setName] = useState('');
  const [minimum,setMinimum] = useState(String(DEFAULT_MIN_PSI));
  const [message,setMessage] = useState('');
  const [busy,setBusy] = useState(false);
  const site = sites.find(s => s.id === id);
  function select(value: string) {
    setId(value);
    setMinimum(String(sites.find(s => s.id === value)?.pressure_min_psi ?? DEFAULT_MIN_PSI));
    setMessage('');
  }
  async function save(stop: boolean) {
    const label = site?.name ?? name.trim().replace(/\s+/g,' ');
    if (!label) return setMessage('Enter the name of the monitoring point.');
    if (stop && !window.confirm('Stop monitoring ' + label + '? Saved readings will be kept.')) return;
    setBusy(true);
    try {
      await savePressurePoint(orgId,id,label,area,stop ? null : Number(minimum));
      select('');
      setName('');
      setMessage(label + (stop ? ' removed from monitoring.' : ' saved.'));
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not save point.');
    } finally { setBusy(false); }
  }
  return <details className="card shift-fold">
    <summary>Manage monitoring points</summary>
    <form className="card-pad stack-sm" onSubmit={e => { e.preventDefault(); void save(false); }}>
      <div className="grid-auto-sm">
        <label>Area<select className="input" value={area} onChange={e => { setArea(e.target.value); select(''); }}>
          {PRESSURE_AREAS.map(code => <option value={code} key={code}>{pressureLabel(code)}</option>)}
        </select></label>
        <label>Saved site<select className="input" value={id} onChange={e => select(e.target.value)}>
          <option value="">Create a new point</option>
          {sites.filter(s => s.area_code === area).map(s => <option key={s.id} value={s.id}>
            {s.name}{s.pressure_min_psi != null ? ' (' + s.pressure_min_psi + ' PSI)' : ''}
          </option>)}
        </select></label>
        {!id && <label>Point name<input className="input" value={name} required maxLength={120}
          placeholder="BAR far end, Blk 12" onChange={e => setName(e.target.value)} /></label>}
        <label>Minimum PSI (1–60)<input className="input" required type="number" inputMode="decimal"
          min="1" max="60" step="any" value={minimum} onChange={e => setMinimum(e.target.value)} /></label>
      </div>
      <div className="row-wrap">
        <button className="btn btn-primary" disabled={busy}>Save point</button>
        {site?.pressure_min_psi != null && <button className="btn" type="button" disabled={busy} onClick={() => void save(true)}>Stop monitoring</button>}
      </div>
      <small>New points also appear in Sites. Changes to the minimum apply to new logs.</small>
      {message && <div role="status">{message}</div>}
    </form>
  </details>;
}
