'use client';

import { useEffect, useState } from 'react';
import { correctDaily, dailyFor, meterFor, saveMeter, type Daily, type Meter } from '@/lib/field-registers-api';
import type { NwrbMonthlyReadingRow, NwrbSourceRow } from '@/lib/nwrb-extraction';
import { formatDateOnly, fmtTimeManila } from '@/lib/date';

type Props = {
  sources: NwrbSourceRow[];
  readings: NwrbMonthlyReadingRow[];
  year: number;
  canManage: boolean;
  reload: () => void;
};

function Register({ source, month, readings, canManage, reload }: Omit<Props,'year'|'sources'> & {
  source: NwrbSourceRow; month: string;
}) {
  const [config,setConfig] = useState<Meter | null>();
  const [rows,setRows] = useState<Daily[]>([]);
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const [version,setVersion] = useState(0);
  const [editing,setEditing] = useState('');
  const end = new Date(Date.parse(month+'-01T00:00:00Z'));
  end.setUTCMonth(end.getUTCMonth()+1,0);
  const last = end.toISOString().slice(0,10);
  const location = source.location_id!;
  useEffect(() => {
    let active = true;
    async function load() {
      const meter = await meterFor(location);
      if (meter && meter.source_id !== source.id) throw new Error('Another source is linked to this well.');
      const data = meter ? await dailyFor(meter.source_id,last,32) : [];
      if (active) { setConfig(meter); setRows(data); }
    }
    void load().catch(e => { if (active) setError(e.message); });
    return () => { active=false; };
  },[location,source.id,last,version]);
  async function submit(task: Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await task;
      setEditing('');
      setVersion(v => v+1);
      reload();
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to save.'); }
    finally { setBusy(false); }
  }
  const report = readings.find(r => r.source_id===source.id && r.reading_year===Number(month.slice(0,4)) &&
    r.reading_month===Number(month.slice(5)));
  const days = rows.filter(row => row.reading_date.startsWith(month));
  return <div className="stack-sm">
    {error && <p role="alert">{error}</p>}
    {config === undefined && !error && <p>Loading register…</p>}
    {config !== undefined && canManage && <form className="row-wrap" onSubmit={e => {
      e.preventDefault();
      const form = new FormData(e.currentTarget);
      void submit(saveMeter(source.organization_id,location,source.id,Number(form.get('factor')),String(form.get('target')),!!config));
    }}>
      <label>Multiplier (×)<input name="factor" className="input" type="number" min="0.000001" step="0.000001"
        required defaultValue={config?.multiplier ?? 1} /></label>
      <label>Daily target (Manila)<input name="target" className="input" type="time" required defaultValue={config?.target_time.slice(0,5)}/></label>
      <button className="btn" disabled={busy}>{config ? 'Save settings' : 'Enable daily readings'}</button>
    </form>}
    {config === null && !canManage && <p>Ask a department head to configure this well.</p>}
    {config && <>
      <strong>{days.length} of {end.getUTCDate()} days recorded · {days.filter(d => d.status==='verified').length} verified</strong>
      <div className="phr-note">
        {report?.data_source==='well_auto' ? 'Automatic NWRB month · '+report.consumption_m3+' m³' : report
          ? 'Existing monthly entry retained for review.'
          : 'Automatic totals need verified readings on both month ends. Verify outstanding logs and review meter changes separately.'}
      </div>
      {days.map((row,i) => {
        const prev = rows[i+1];
        const usable = prev && !row.reset_note && prev.serial_no===row.serial_no && prev.multiplier===row.multiplier &&
          row.register_value>=prev.register_value && ![row.status,prev.status].includes('flagged');
        return <div key={row.activity_id} className="field-subpanel stack-xs">
          <div className="row-between-wrap">
            <strong>{formatDateOnly(row.reading_date)} · {row.register_value} × {row.multiplier}</strong>
            <span>{row.status}</span>
          </div>
          <div>{row.operator_name} {row.observed_at && fmtTimeManila(row.observed_at)}</div>
          <div>{usable ? Number(((row.register_value-prev.register_value)*row.multiplier).toFixed(3))+' m³ since '+formatDateOnly(prev.reading_date)
            : prev ? 'Review interval' : 'Baseline'} {row.reset_note}</div>
          {row.history.map(h => <small key={h.at}>{h.from} → {h.to} · {h.reason} · {h.at.slice(0,10)}</small>)}
          {canManage && row.status==='verified' && (editing===row.activity_id ?
            <form className="stack-xs" onSubmit={e => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              void submit(correctDaily(row,Number(f.get('value')),String(f.get('reason')).trim()));
            }}>
              <label>Corrected register<input className="input" name="value" required type="number" step="0.001" min="0"/></label>
              <label>Reason<input name="reason" className="input" required /></label>
              <small>Updates the official register. The original signed activity and submitted periods are preserved.</small>
              <button className="btn btn-primary" disabled={busy}>Save correction</button>
              <button className="btn" type="button" onClick={() => setEditing('')}>Cancel</button>
            </form> : <button className="btn btn-sm" onClick={() => setEditing(row.activity_id)}>Correct reading</button>)}
        </div>;
      })}
    </>}
  </div>;
}

export default function WellRegister({ sources, year, ...props }: Props) {
  const wells = sources.filter(s => s.is_active && s.source_kind==='groundwater' && s.location_id);
  const [id,setId] = useState('');
  const [number,setNumber] = useState('');
  const source = wells.find(s => s.id===id);
  const month = year+'-'+(number || new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Manila',month:'2-digit'}).format(new Date()));
  return <details className="card shift-fold">
    <summary>Daily well register</summary>
    <div className="card-pad stack-sm">
      {!wells.length && <p>Import groundwater sources from Sites &amp; Wells or link a well in source setup.</p>}
      <div className="phr-meter-grid">
        <label>Well<select className="input" value={id} onChange={e => setId(e.target.value)}>
          <option value="">Choose a linked well</option>
          {wells.map(w => <option key={w.id} value={w.id}>{w.source_name} {w.meter_serial_no}</option>)}
        </select></label>
        <label>Month<select className="input" value={month.slice(5)} onChange={e => setNumber(e.target.value)}>
          {Array.from({length:12},(_,i) => <option key={i} value={String(i+1).padStart(2,'0')}>{year} / {i+1}</option>)}
        </select></label>
      </div>
      {source && <Register key={id+month} source={source} month={month} {...props}/>}
    </div>
  </details>;
}
