import {useEffect,useState} from 'react';
import {sharedPlant} from '@/lib/meter-registry-api';

// Overlay the authoritative values without mutating a draft when the operator changes dates.
export function useSharedPlant(open:boolean,org:string,date:string) {
  const [result,setResult]=useState<{key:string;values:Record<string,string>;error?:string}>();
  const key=org+date;
  useEffect(()=>{
    if(!open || !date) return;
    let live=true;
    const load=()=>void sharedPlant(org,date).then(rows=>{
      if(!live)return;
      const values=Object.fromEntries(rows.filter(r=>r.status!=='flagged')
        .map(r=>[r.meter_id.slice(6),String(r.register_value)]));
      setResult({key,values,error:rows.some(r=>r.status==='flagged')?'Review flagged meter readings before completing this day.':undefined});
    }).catch(e=>{
      if(live)setResult({key,values:{},error:'Unable to check shared readings. '+e.message+' Conflicts are checked on save or sync.'});
    });
    load();
    window.addEventListener('online',load);
    return ()=>{live=false;window.removeEventListener('online',load);};
  },[open,org,date,key]);
  if(result?.key!==key)return {values:{},loading:true,message:'Checking shared readings…'};
  const count=Object.keys(result.values).length;
  return {values:result.values,loading:false,message:result.error || (count ? count+' shared meter reading'+(count===1?'':'s')+' applied. Recorded fields are locked.' : '')};
}
