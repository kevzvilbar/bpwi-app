'use client';

import {useEffect,useState} from 'react';
import {registry,history,savePoint,type Point,type Reading} from '@/lib/meter-registry-api';
import {formatDateOnly} from '@/lib/date';
import {FormField} from '@/components/ui';
import type {PmLocationRow} from '@/lib/pm-locations';

export default function MeterRegistry({org,locations,today}:{org:string;locations:PmLocationRow[];today:string}) {
  const [rows,setRows]=useState<Point[]>();
  const [query,setQuery]=useState('');
  const [error,setError]=useState('');
  const [revision,setRevision]=useState(0);
  const [busy,setBusy]=useState(false);
  const [open,setOpen]=useState('');
  useEffect(()=>{
    let live=true;
    void registry().then(data=>{if(live)setRows(data);}).catch(e=>{if(live)setError(e.message);});
    return ()=>{live=false;};
  },[revision]);
  const filtered=(rows??[]).filter(m=>[m.name,m.site,m.serial_no,m.purpose].join(' ').toLowerCase().includes(query.toLowerCase().trim()));
  const editor=(point?:Point)=><form className="field-subpanel stack-sm" onSubmit={async e=>{
    e.preventDefault();
    const form=new FormData(e.currentTarget);
    setBusy(true);setError('');
    try {
      await savePoint(org,form,point);
      setOpen('');setRevision(n=>n+1);
    } catch(e){setError(e instanceof Error?e.message:'Unable to save meter.');}
    finally{setBusy(false);}
  }}>
    {!point && <>
      <FormField label="Saved location"><select name="site" required className="input">
        <option value="">Choose site</option>
        {locations.filter(l=>l.is_active!==false).map(l=><option key={l.id} value={l.id}>{l.name}</option>)}
      </select></FormField>
      <FormField label="Meter name"><input required maxLength={100} className="input" name="name"/></FormField>
      <FormField label="Purpose"><select name="purpose" className="input">
        {['Bulk','Distribution','Interconnection','Plant','Other'].map(p=><option key={p}>{p}</option>)}
      </select></FormField>
    </>}
    <FormField label="Serial number"><input className="input" name="serial" defaultValue={point?.serial_no??''}/></FormField>
    <div className="phr-meter-grid">
      <FormField label="Multiplier (×)"><input className="input" name="multiplier" type="number" required min="0.000001" step="0.000001" defaultValue={point?.multiplier??1}/></FormField>
      <FormField label="Target time (Manila)"><input className="input" name="time" type="time" defaultValue={point?.target_time?.slice(0,5)??''}/></FormField>
    </div>
    <label><input type="checkbox" name="active" defaultChecked={point?.is_active??true}/> Active</label>
    <div className="row-wrap">
      <button className="btn btn-primary" disabled={busy}>Save meter</button>
      <button type="button" className="btn" onClick={()=>setOpen('')}>Cancel</button>
    </div>
  </form>;
  return <section className="stack-sm">
    <div className="row-between-wrap">
      <h2>Operational meters</h2>
      <button className="btn btn-primary" onClick={()=>setOpen('new')}>Add meter</button>
    </div>
    <p className="phr-note">Production wells come from NWRB → Daily well register. Pavia meters follow Plant settings. Add standalone operational meters here.</p>
    {error && <div role="alert">{error} <button className="btn btn-sm" onClick={()=>{setError('');setRevision(n=>n+1);}}>Retry</button></div>}
    {open==='new' && editor()}
    <input className="input" aria-label="Search meters" placeholder="Search site, meter or serial" value={query} onChange={e=>setQuery(e.target.value)}/>
    {!rows && !error && <p>Loading meters…</p>}
    {rows && !filtered.length && <p>No matching meters.</p>}
    {filtered.map(m=><div key={m.meter_id} className="card card-pad stack-xs">
      <div className="row-between-wrap">
        <strong>{m.site} · {m.name}</strong>
        <button className="btn btn-sm" aria-expanded={open===m.meter_id}
          onClick={()=>setOpen(open===m.meter_id?'':m.meter_id)}>{open===m.meter_id?'Close':'Details'}</button>
      </div>
      <span>{m.is_active?'':'Inactive · '}{m.purpose} · {m.unit} × {m.multiplier}{m.serial_no?' · '+m.serial_no:''}
        {m.target_time?' · '+m.target_time.slice(0,5):''}</span>
      {open===m.meter_id && <>
        <MeterHistory id={m.meter_id} today={today} unit={m.unit}/>
        {m.meter_id.startsWith('point:') && <details><summary>Edit settings</summary>{editor(m)}</details>}
      </>}
    </div>)}
  </section>;
}

export function MeterHistory({id,today,unit}:{id:string;today:string;unit:string}) {
  const [data,setData]=useState<Reading[]>();
  const [error,setError]=useState('');
  useEffect(()=>{
    let live=true;
    void history(id,today).then(rows=>{if(live)setData(rows);}).catch(e=>{if(live)setError(e.message);});
    return ()=>{live=false;};
  },[id,today]);
  if(error)return <div role="alert">{error}</div>;
  if(!data?.length)return <small>{data?'No readings yet.':'Loading readings…'}</small>;
  return <div className="stack-xs">
    <strong>Recent daily readings</strong>
    {data.slice(0,31).map((r,i)=>{
      const prior=data[i+1];
      const usable=prior && r.status==='verified' && prior.status==='verified' && !r.reset_note &&
        r.serial_no===prior.serial_no && r.multiplier===prior.multiplier && r.register_value>=prior.register_value;
      return <div key={r.reading_date} className="field-subpanel stack-xs">
        <div className="row-between-wrap"><strong>{formatDateOnly(r.reading_date)}</strong><span>{r.status}</span></div>
        <div>{r.register_value} × {r.multiplier} · {r.operator_name}</div>
        {usable && <small>{Number(((r.register_value-prior.register_value)*r.multiplier).toFixed(3))} {unit} since {formatDateOnly(prior.reading_date)}</small>}
        {r.reset_note && <small>{r.reset_note}</small>}
      </div>;
    })}
  </div>;
}
