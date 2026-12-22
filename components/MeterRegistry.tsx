'use client';

import {useEffect,useMemo,useState,type FormEvent} from 'react';
import {ChevronDown,ChevronUp,Pencil,Plus,Search} from 'lucide-react';
import {registry,history,savePoint,type Point,type Reading} from '@/lib/meter-registry-api';
import {formatDateOnly} from '@/lib/date';
import {AlertBanner,Badge,Button,EmptyState,FormField,Skeleton,SlideOver,Toolbar} from '@/components/ui';
import type {PmLocationRow} from '@/lib/pm-locations';

const PURPOSES=['Bulk','Distribution','Interconnection','Plant','Other'];
const isNetworkMeter=(m:Point)=>m.meter_id.startsWith('point:');

function MeterEditor({point,locations,busy,error,onSubmit,onClose}:{
  point:Point|null;locations:PmLocationRow[];busy:boolean;error:string;
  onSubmit:(e:FormEvent)=>void;onClose:()=>void;
}) {
  return <SlideOver
    open asForm busy={busy} size="md" titleId="meter-editor-title"
    title={point?'Edit meter settings':'Add meter'}
    subtitle={point?`${point.site} · ${point.name}`:'Standalone operational meter for a saved location'}
    onClose={onClose} onSubmit={onSubmit}
    footer={<>
      <Button disabled={busy} onClick={onClose}>Cancel</Button>
      <Button variant="primary" type="submit" disabled={busy}>{busy?'Saving…':'Save meter'}</Button>
    </>}
  >
    <div className="stack-md">
      {error && <AlertBanner tone="danger">{error}</AlertBanner>}
      <div className="meter-form-grid">
        {!point && <>
          <FormField label="Saved location" className="is-wide"><select name="site" required className="input" defaultValue="">
            <option value="" disabled>Choose site</option>
            {locations.filter(l=>l.is_active!==false).map(l=><option key={l.id} value={l.id}>{l.name}</option>)}
          </select></FormField>
          <FormField label="Meter name"><input required maxLength={100} className="input" name="name"/></FormField>
          <FormField label="Purpose"><select name="purpose" className="input" defaultValue="Bulk">
            {PURPOSES.map(p=><option key={p}>{p}</option>)}
          </select></FormField>
        </>}
        <FormField label="Serial number" className="is-wide"><input className="input" name="serial" defaultValue={point?.serial_no??''}/></FormField>
        <FormField label="Multiplier (×)" hint="Applied to every register reading. Keep 1 unless the dial reads in tens or hundreds.">
          <input className="input" name="multiplier" type="number" inputMode="decimal" required min="0.000001" step="0.000001" defaultValue={point?.multiplier??1}/>
        </FormField>
        <FormField label="Target time (Manila)" hint="When the daily reading is due.">
          <input className="input" name="time" type="time" defaultValue={point?.target_time?.slice(0,5)??''}/>
        </FormField>
      </div>
      <label className="meter-active">
        <input type="checkbox" name="active" defaultChecked={point?.is_active??true}/>
        <span><strong>Active</strong><small>Inactive meters are no longer offered when logging a reading.</small></span>
      </label>
    </div>
  </SlideOver>;
}

export default function MeterRegistry({org,locations,today}:{org:string;locations:PmLocationRow[];today:string}) {
  const [rows,setRows]=useState<Point[]>();
  const [query,setQuery]=useState('');
  const [loadError,setLoadError]=useState('');
  const [revision,setRevision]=useState(0);
  const [busy,setBusy]=useState(false);
  const [formError,setFormError]=useState('');
  const [expanded,setExpanded]=useState('');
  const [editor,setEditor]=useState<null|'new'|Point>(null);
  useEffect(()=>{
    let live=true;
    void registry().then(data=>{if(live){setRows(data);setLoadError('');}}).catch(e=>{if(live)setLoadError(e.message);});
    return ()=>{live=false;};
  },[revision]);
  const filtered=useMemo(()=>(rows??[]).filter(m=>[m.name,m.site,m.serial_no,m.purpose].join(' ').toLowerCase().includes(query.toLowerCase().trim())),[rows,query]);
  const groups=useMemo(()=>{
    const bySite=new Map<string,Point[]>();
    for(const m of filtered) bySite.set(m.site,[...(bySite.get(m.site)??[]),m]);
    return [...bySite];
  },[filtered]);
  const closeEditor=()=>{if(!busy){setEditor(null);setFormError('');}};
  async function submit(e:FormEvent) {
    e.preventDefault();
    const form=new FormData(e.currentTarget as HTMLFormElement);
    setBusy(true);setFormError('');
    try {
      await savePoint(org,form,editor==='new'||editor===null?undefined:editor);
      setEditor(null);setRevision(n=>n+1);
    } catch(err){setFormError(err instanceof Error?err.message:'Unable to save meter.');}
    finally{setBusy(false);}
  }
  return <section className="stack-md" aria-label="Operational meters">
    <AlertBanner tone="info">Production wells come from NWRB → Daily well register. Pavia meters follow Plant settings. Add standalone operational meters here.</AlertBanner>
    <Toolbar className="meter-toolbar">
      <div className="meter-search">
        <Search size={16} aria-hidden="true"/>
        <input className="input" type="search" aria-label="Search meters" placeholder="Search site, meter or serial" value={query} onChange={e=>setQuery(e.target.value)}/>
      </div>
      {rows && <span className="meter-count" aria-live="polite">{query.trim()?`${filtered.length} of ${rows.length}`:rows.length} {rows.length===1?'meter':'meters'}</span>}
      <Button variant="primary" onClick={()=>{setFormError('');setEditor('new');}}><Plus size={16} aria-hidden="true"/> Add meter</Button>
    </Toolbar>
    {loadError && <AlertBanner tone="danger" action={<Button size="sm" onClick={()=>{setLoadError('');setRevision(n=>n+1);}}>Retry</Button>}>{loadError}</AlertBanner>}
    {!rows && !loadError && <div className="card card-pad stack-sm" role="status" aria-label="Loading meters">
      {Array.from({length:4}).map((_,i)=><Skeleton key={i} width="100%" height={44}/>)}
    </div>}
    {rows && !filtered.length && <EmptyState
      title={query.trim()?'No matching meters':'No meters yet'}
      description={query.trim()?'Try a different site, meter name or serial number.':'Add a standalone operational meter to start tracking readings.'}/>}
    {groups.map(([site,meters])=><section key={site} className="card meter-group" aria-label={site}>
      <div className="meter-group-head"><h3>{site}</h3><Badge size="sm">{meters.length}</Badge></div>
      <ul className="meter-list">
        {meters.map(m=>{
          const open=expanded===m.meter_id;
          return <li key={m.meter_id} className="meter-row">
            <div className="meter-row-main">
              <div className="meter-title">
                <strong>{m.name}</strong>
                <div className="meter-meta">
                  <Badge size="sm">{m.purpose}</Badge>
                  <span>{m.unit}</span>
                  {m.multiplier!==1 && <Badge size="sm" tone="violet" title="Reading multiplier">× {m.multiplier}</Badge>}
                  {m.serial_no && <span>S/N {m.serial_no}</span>}
                  {m.target_time && <span>Due {m.target_time.slice(0,5)}</span>}
                  {!m.is_active && <Badge size="sm" tone="warn">Inactive</Badge>}
                </div>
              </div>
              <div className="meter-actions">
                {isNetworkMeter(m) && <Button size="sm" aria-label={`Edit ${m.site} ${m.name}`} title="Edit settings" onClick={()=>{setFormError('');setEditor(m);}}><Pencil size={14} aria-hidden="true"/></Button>}
                <Button size="sm" aria-expanded={open} aria-label={`${open?'Close':'Details for'} ${m.site} ${m.name}`}
                  onClick={()=>setExpanded(open?'':m.meter_id)}>
                  {open?'Close':'Details'}{open?<ChevronUp size={14} aria-hidden="true"/>:<ChevronDown size={14} aria-hidden="true"/>}
                </Button>
              </div>
            </div>
            {open && <div className="meter-detail"><MeterHistory id={m.meter_id} today={today} unit={m.unit}/></div>}
          </li>;
        })}
      </ul>
    </section>)}
    {editor && <MeterEditor key={editor==='new'?'new':editor.meter_id} point={editor==='new'?null:editor}
      locations={locations} busy={busy} error={formError} onSubmit={e=>void submit(e)} onClose={closeEditor}/>}
  </section>;
}

const STATUS_TONE:Record<string,'ok'|'info'|'neutral'>={verified:'ok',submitted:'info'};

export function MeterHistory({id,today,unit}:{id:string;today:string;unit:string}) {
  const [data,setData]=useState<Reading[]>();
  const [error,setError]=useState('');
  useEffect(()=>{
    let live=true;
    void history(id,today).then(rows=>{if(live)setData(rows);}).catch(e=>{if(live)setError(e.message);});
    return ()=>{live=false;};
  },[id,today]);
  if(error)return <AlertBanner tone="danger">{error}</AlertBanner>;
  if(!data?.length)return <small className="meter-empty">{data?'No readings yet.':'Loading readings…'}</small>;
  return <div className="stack-sm">
    <strong className="meter-history-title">Recent daily readings</strong>
    <ul className="meter-history">
      {data.slice(0,31).map((r,i)=>{
        const prior=data[i+1];
        const usable=prior && r.status==='verified' && prior.status==='verified' && !r.reset_note &&
          r.serial_no===prior.serial_no && r.multiplier===prior.multiplier && r.register_value>=prior.register_value;
        return <li key={r.reading_date}>
          <div className="meter-history-head">
            <strong>{formatDateOnly(r.reading_date)}</strong>
            <Badge size="sm" tone={STATUS_TONE[r.status]??'neutral'}>{r.status}</Badge>
          </div>
          <div>{r.register_value} × {r.multiplier} · {r.operator_name}</div>
          {usable && <small>{Number(((r.register_value-prior.register_value)*r.multiplier).toFixed(3))} {unit} since {formatDateOnly(prior.reading_date)}</small>}
          {r.reset_note && <small>{r.reset_note}</small>}
        </li>;
      })}
    </ul>
  </div>;
}
