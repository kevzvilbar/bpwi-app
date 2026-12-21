import { supabaseBrowser } from '@/lib/supabase/client';
import type { SupabaseClient } from '@supabase/supabase-js';

export type Point = {
  meter_id:string; site:string; location_id:string; name:string; unit:string; purpose:string;
  multiplier:number; serial_no:string|null; target_time:string|null; is_active:boolean;
};
export type Reading = {
  meter_id:string; register_value:number; reading_date:string; multiplier:number; serial_no:string|null;
  operator_name:string|null; status:string; activity_id:string|null; plant_id:string|null;
  observed_at:string|null; reset_note:string|null;
};
const db = ():SupabaseClient=>supabaseBrowser();
function check(error:{message:string;code?:string}|null) {
  if (error) throw new Error(['42P01','PGRST205'].includes(error.code ?? '') ?
    'Shared meters unavailable. Apply migration 099.' : error.message);
}

export async function registry(site?:string) {
  let query=db().from('meter_registry').select('meter_id,location_id,name,site,purpose,unit,multiplier,serial_no,target_time,is_active').order('site').order('name');
  if(site) query=query.eq('site',site).eq('is_active',true);
  const {data,error}=await query.returns<Point[]>();
  check(error);
  return data ?? [];
}

export async function history(id:string,date:string,limit=32) {
  const {data,error}=await db().from('meter_history').select('meter_id,register_value,reading_date,multiplier,serial_no,operator_name,status,activity_id,plant_id,observed_at,reset_note').eq('meter_id',id)
    .lte('reading_date',date).order('reading_date',{ascending:false}).limit(limit).returns<Reading[]>();
  check(error);
  return data ?? [];
}

export async function sharedPlant(org:string,date:string) {
  const {data,error}=await db().from('meter_days').select('meter_id,register_value,status')
    .eq('organization_id',org).eq('reading_date',date).like('meter_id','pavia:%')
    .not('activity_id','is',null).returns<Pick<Reading,'meter_id'|'register_value'|'status'>[]>();
  check(error);
  return data ?? [];
}

export async function savePoint(org:string,form:FormData,point?:Point) {
  const settings={serial_no:String(form.get('serial')||'').trim() || null,
    multiplier:Number(form.get('multiplier')),target_time:form.get('time')||null,is_active:form.has('active')};
  const table=db().from('network_meters');
  const query=point ? table.update(settings).eq('id',point.meter_id.slice(6)) :
    table.insert({...settings,organization_id:org,location_id:form.get('site'),name:String(form.get('name')).trim(),
      purpose:form.get('purpose')});
  check((await query.select('id').single()).error);
}
