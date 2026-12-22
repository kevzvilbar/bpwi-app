'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { DEFAULT_MIN_PSI, PRESSURE_AREAS } from '@/lib/pressure';
import { savePressurePoint } from '@/lib/pressure-api';
import ConfirmDialog from '@/components/ConfirmDialog';
import { AlertBanner, Button } from '@/components/ui';

export type PointSite = { id: string; name: string; area_code: string | null; pressure_min_psi: number | null; pressure_far_end: boolean };

export default function PressurePoints({ sites, orgId }: { sites: PointSite[]; orgId: string }) {
  const router = useRouter();
  const [area,setArea] = useState<string>('BAR');
  const [id,setId] = useState('');
  const [name,setName] = useState('');
  const [minimum,setMinimum] = useState(String(DEFAULT_MIN_PSI));
  const [farEnd,setFarEnd] = useState(false);
  const [message,setMessage] = useState('');
  const [failed,setFailed] = useState(false);
  const [confirmStop,setConfirmStop] = useState(false);
  const [busy,setBusy] = useState(false);
  const site = sites.find(s => s.id === id);
  function select(value: string) {
    setId(value);
    setMinimum(String(sites.find(s => s.id === value)?.pressure_min_psi ?? DEFAULT_MIN_PSI));
    setFarEnd(sites.find(s => s.id === value)?.pressure_far_end ?? false);
    setMessage('');
  }
  async function save(stop: boolean) {
    const label = site?.name ?? name.trim().replace(/\s+/g,' ');
    if (!label) { setFailed(true); return setMessage('Enter the name of the monitoring point.'); }
    setBusy(true);
    try {
      await savePressurePoint(orgId,id,label,area,stop ? null : Number(minimum), !stop && farEnd);
      select('');
      setName('');
      setFailed(false);
      setMessage(label + (stop ? ' removed from monitoring.' : ' saved.'));
      router.refresh();
    } catch (error) {
      setFailed(true);
      setMessage(error instanceof Error ? error.message : 'Could not save point.');
    } finally { setBusy(false); setConfirmStop(false); }
  }
  return <details className="card shift-fold">
    <summary>Manage monitoring points</summary>
    <form className="card-pad stack-sm" onSubmit={e => { e.preventDefault(); void save(false); }}>
      <div className="grid-auto-sm">
        <label>Area<select className="input" value={area} onChange={e => { setArea(e.target.value); select(''); }}>
          {PRESSURE_AREAS.map(code => <option value={code} key={code}>{code}</option>)}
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
      <label className="psi-farend-check"><input type="checkbox" checked={farEnd} onChange={e => setFarEnd(e.target.checked)} /> Far end of the network (checked first every day)</label>
      <div className="row-wrap">
        <Button variant="primary" type="submit" disabled={busy}>Save point</Button>
        {site?.pressure_min_psi != null && <Button disabled={busy} onClick={() => setConfirmStop(true)}>Stop monitoring</Button>}
      </div>
      <small>New points also appear in Sites. Changes to the minimum apply to new logs.</small>
      {message && <AlertBanner tone={failed ? 'danger' : 'ok'}>{message}</AlertBanner>}
    </form>
    <ConfirmDialog
      open={confirmStop} tone="danger" busy={busy}
      title={'Stop monitoring ' + (site?.name ?? 'this point') + '?'}
      description="Saved readings will be kept. The point is removed from the daily pressure view."
      confirmLabel="Stop monitoring"
      onConfirm={() => save(true)} onCancel={() => setConfirmStop(false)} />
  </details>;
}
