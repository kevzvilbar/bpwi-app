'use client';

import {useEffect,useState} from 'react';
import {FormField, Modal} from '@/components/ui';
import {registry,type Point} from '@/lib/meter-registry-api';
import {MeterHistory} from '@/components/MeterRegistry';

export default function MeterReadingsReport({today,onClose}:{today:string;onClose:()=>void}) {
  const [points,setPoints]=useState<Point[]>();
  const [id,setId]=useState('');
  const [date,setDate]=useState(today);
  const [error,setError]=useState('');
  useEffect(()=>{
    let live=true;
    void registry().then(data=>{if(live)setPoints(data);}).catch(e=>{if(live)setError(e.message);});
    return ()=>{live=false;};
  },[]);
  const point=points?.find(m=>m.meter_id===id);
  return <Modal open onClose={onClose} titleId="meter-report" title="Meter Readings"
    subtitle="Last 31 official readings through the selected date. Spot readings are excluded.">
    {error && <div role="alert">{error}</div>}
    <div className="stack-sm">
      <FormField label="Metering point"><select className="input" value={id} onChange={e=>setId(e.target.value)}>
        <option value="">{!points?'Loading…':points.length?'Choose a meter':'No registered meters'}</option>
        {points?.map(m=><option key={m.meter_id} value={m.meter_id}>{m.site} · {m.name}</option>)}
      </select></FormField>
      <FormField label="Through"><input type="date" className="input" value={date} max={today} onChange={e=>setDate(e.target.value)}/></FormField>
      {point && date && <MeterHistory key={id+date} id={id} today={date} unit={point.unit}/>}
    </div>
  </Modal>;
}
