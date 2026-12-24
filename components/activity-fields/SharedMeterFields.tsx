'use client';

import {useEffect,useState} from 'react';
import {registry,history,type Point,type Reading} from '@/lib/meter-registry-api';
import {fmtTimeManila,formatDateOnly} from '@/lib/date';
import type {ActivityDetailFieldsState as Fields} from '@/lib/activity-logger-details';
import {FormField} from '@/components/ui';
import {checkUnusualReading,GUARD_HISTORY_ROWS} from '@/lib/reading-guard';
import UnusualReadingField from './UnusualReadingField';

type Props={fields:Fields;patch:(p:Partial<Fields>)=>void;site?:string;date?:string;editingId?:string;repair?:boolean;pump?:boolean};

export default function SharedMeterFields(props:Props) {
  const {fields:f,site,patch,repair,pump}=props;
  const [points,setPoints]=useState<Point[]>();
  const [error,setError]=useState('');
  const [retry,setRetry]=useState(0);
  const individual=repair && f.meterClass==='Individual';
  useEffect(()=>{
    if (!site || individual) return;
    let live=true;
    void registry(site).then(rows=>{if(live)setPoints(rows);}).catch(e=>{if(live)setError(e.message);});
    return ()=>{live=false;};
  },[site,individual,retry]);
  const options=points?.filter(p=>!repair || (f.meterClass==='Plant')===
    (p.purpose==='Plant'||p.purpose==='Production'||/plant$/i.test(p.site)));
  const selected=options?.find(m=>m.meter_id===f.meterId);
  const reset={registerValue:'',unusualReadingNote:'',meterId:'',meterResetNote:'',readingKind:'daily',meterCondition:'Normal'};
  return <div className="phr-group">
    <div className="phr-title">{repair?'Meter service':pump?'Daily meter · Optional':'Meter reading'}</div>
    {repair && <FormField label="Meter classification">
      <select required className="input" value={f.meterClass||''} onChange={e=>patch({...reset,meterClass:e.target.value,
        plantMeterRepair:{...f.plantMeterRepair,meterKey:'',meterLabel:''}})}>
        <option value="">Choose classification</option>
        {['Individual','Bulk','Plant'].map(c=><option key={c}>{c}</option>)}
      </select>
    </FormField>}
    {individual ? <div className="field-row field-row-pair">
      <FormField label="Account number"><input className="input" value={f.accountNumber} onChange={e=>patch({accountNumber:e.target.value})}/></FormField>
      <FormField label="Account name"><input className="input" value={f.accountName} onChange={e=>patch({accountName:e.target.value})}/></FormField>
      <FormField label="Meter serial"><input className="input" value={f.meterSerialNumber} onChange={e=>patch({meterSerialNumber:e.target.value})}/></FormField>
    </div> : (!repair || f.meterClass) && <>
      {!site ? <small>Select a saved location first.</small> : error ? <div role="alert">{error}
        <button type="button" className="btn btn-sm" onClick={()=>{setError('');setRetry(r=>r+1);}}>Retry</button></div>
      : !options ? <small>Checking registered meters…</small> : !options.length ?
        <small>No matching meter. Check Sites &amp; Wells → Meters.</small> :
        <FormField label="Metering point">
          <select required={!pump} className="input" value={selected?.meter_id||''} onChange={e=>{
            const m=options.find(x=>x.meter_id===e.target.value);
            patch({...reset,meterId:m?.meter_id,meterName:m?.name,meterUnit:m?.unit,meterMultiplier:String(m?.multiplier??1),
              plantMeterRepair:{...f.plantMeterRepair,meterLabel:m?.name||'',meterKey:m?.meter_id.replace(/^pavia:/,'')||''}});
          }}>
            <option value="">Choose a meter</option>
            {options.map(m=><option key={m.meter_id} value={m.meter_id}>{m.name}{m.serial_no?' · '+m.serial_no:''}</option>)}
          </select>
        </FormField>}
      {selected && !repair && <Register key={selected.meter_id+props.date} {...props} meter={selected}/>}
    </>}
    {repair && <Service {...props}/>}
  </div>;
}

function Register({meter,fields:f,patch,date,editingId,pump}:Props & {meter:Point}) {
  const [rows,setRows]=useState<Reading[]>();
  const [error,setError]=useState('');
  const [retry,setRetry]=useState(0);
  useEffect(()=>{
    if(!date)return;
    let live=true;
    void history(meter.meter_id,date,GUARD_HISTORY_ROWS).then(data=>{if(live)setRows(data);}).catch(e=>{if(live)setError(e.message);});
    return ()=>{live=false;};
  },[meter.meter_id,date,retry]);
  if(error)return <div role="alert">{error}<button className="btn btn-sm" type="button" onClick={()=>{setError('');setRetry(n=>n+1);}}>Retry</button></div>;
  if(!rows)return <small>Checking today’s register…</small>;
  const today=rows.find(r=>r.reading_date===date);
  const previous=rows.find(r=>r.reading_date!==date && ['submitted','verified'].includes(r.status));
  const spot=f.readingKind==='spot';
  const locked=!spot && today && (today.activity_id!==editingId || today.status==='verified'||today.plant_id);
  const raw=f.registerValue?.trim()?Number(f.registerValue):null;
  const lower=previous && raw!=null && raw<previous.register_value;
  const volume=!spot && previous && raw!=null && !lower && previous.multiplier===meter.multiplier &&
    (previous.serial_no||'')===(meter.serial_no||'') ? Number(((raw-previous.register_value)*meter.multiplier).toFixed(3)) : null;
  const unusual=!spot && raw!=null && date
    ? checkUnusualReading(rows,{reading_date:date,register_value:raw,multiplier:meter.multiplier,serial_no:meter.serial_no})
    : null;
  return <>
    <small>{meter.purpose} · ×{meter.multiplier}{meter.target_time?' · Target '+meter.target_time.slice(0,5)+' Manila':''}</small>
    {today && <div className="field-subpanel" role="status">
      <strong>Already recorded · {today.register_value} × {today.multiplier}</strong>
      <div>{today.operator_name||'Operator'} {today.observed_at && fmtTimeManila(today.observed_at)} · {today.status}</div>
      {locked && f.registerValue && editingId!==today.activity_id && <button type="button" className="btn btn-sm"
        onClick={()=>patch({registerValue:'',meterResetNote:''})}>Clear duplicate from draft</button>}
    </div>}
    {!editingId && !pump && <details open={spot || undefined}>
      <summary>Additional measurement</summary>
      <label><input type="checkbox" checked={spot} onChange={e=>patch({readingKind:e.target.checked?'spot':'daily',registerValue:'',meterResetNote:''})}/>
        Spot reading only · excluded from daily totals</label>
    </details>}
    {!locked && <>
      <div className="field-row field-row-pair">
        <FormField label="Previous register" hint={previous && formatDateOnly(previous.reading_date)}>
          <input readOnly className="input input-readonly" value={previous?.register_value??'No baseline'}/>
        </FormField>
        <FormField label={spot?'Spot register':'Current register'}>
          <input required={!pump} className="input" type="number" min="0" step="0.001" inputMode="decimal" value={f.registerValue??''}
            onChange={e=>patch({registerValue:e.target.value,meterResetNote:'',unusualReadingNote:'',meterMultiplier:String(meter.multiplier),meterName:meter.name,meterUnit:meter.unit})}/>
        </FormField>
      </div>
      {!spot && lower && <FormField label="Explain rollover or replacement"><input required className="input"
        value={f.meterResetNote||''} onChange={e=>patch({meterResetNote:e.target.value})}/></FormField>}
      {unusual && <UnusualReadingField flag={unusual} unit={meter.unit} note={f.unusualReadingNote??''}
        onNote={v=>patch({unusualReadingNote:v})}/>}
      {volume!=null && <strong>Since previous reading · {volume} {meter.unit}</strong>}
      <FormField label="Meter condition"><select className="input" value={f.meterCondition||'Normal'} onChange={e=>patch({meterCondition:e.target.value})}>
        <option>Normal</option><option>Stuck</option><option>Damaged</option>
      </select></FormField>
    </>}
  </>;
}

function Service({fields:f,patch}:Props) {
  const repair=f.plantMeterRepair;
  return <>
    <FormField label="Work performed"><select required className="input" value={f.workPerformed||''} onChange={e=>patch({workPerformed:e.target.value})}>
      <option value="">Select work</option><option>Checking</option><option>Repair</option><option>Both</option>
    </select></FormField>
    <FormField label="Findings"><input className="input" placeholder="Describe the condition found" value={repair.issueFound} onChange={e=>patch({plantMeterRepair:{...repair,issueFound:e.target.value}})}/></FormField>
    <FormField label="Action taken"><input className="input" required value={repair.repairAction} onChange={e=>patch({plantMeterRepair:{...repair,repairAction:e.target.value}})}/></FormField>
    <FormField label="Result"><select required className="input" value={f.repairResult||''} onChange={e=>patch({repairResult:e.target.value})}>
      <option value="">Select result</option><option>Operational</option><option>For Replacement</option><option>For Follow-up</option>
    </select></FormField>
    <details><summary>Materials and service readings</summary>
      <FormField label="Parts used"><input className="input" value={repair.partsUsed} onChange={e=>patch({plantMeterRepair:{...repair,partsUsed:e.target.value}})}/></FormField>
      <div className="field-row field-row-pair">{(['meterReadingBefore','meterReadingAfter'] as const).map(key=>
        <FormField key={key} label={key==='meterReadingBefore'?'Before service':'After service'}><input className="input" type="number"
          min="0" step="0.001" value={repair[key]} onChange={e=>patch({plantMeterRepair:{...repair,[key]:e.target.value}})}/></FormField>)}</div>
    </details>
  </>;
}
