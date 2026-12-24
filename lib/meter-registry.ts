import type { ActivityDetailFieldsState, ActivityPlugin } from './activities/types.ts';
import { buildPlantMeterRepairPayload, describePlantMeterRepair } from './activities/plant-meter-repair.ts';

export type SharedMeterFields = {
  meterId?: string; meterName?: string; meterUnit?: string; registerValue?: string;
  readingKind?: string; meterClass?: string; workPerformed?: string; repairResult?: string;
  meterCondition?: string; unusualReadingNote?: string;
};

export function hydrateShared(d: Record<string,unknown>): SharedMeterFields {
  const keys = ['meterId','meterName','meterUnit','registerValue','readingKind','meterClass','workPerformed','repairResult','meterCondition','unusualReadingNote'];
  return Object.fromEntries(keys.filter(k => d[k] != null).map(k => [k,String(d[k])]));
}

export function sharedReading(f: ActivityDetailFieldsState) {
  if (!f.registerValue?.trim()) return {};
  return { meterId:f.meterId, meterName:f.meterName, registerValue:Number(f.registerValue),
    meterUnit:f.meterUnit, meterMultiplier:Number(f.meterMultiplier), readingKind:f.readingKind || 'daily',
    meterCondition:f.meterCondition || 'Normal', meterResetNote:f.meterResetNote?.trim() || null,
    ...(f.unusualReadingNote?.trim() ? { unusualReadingNote: f.unusualReadingNote.trim() } : {}) };
}

export function sharedSummary(d: Record<string,unknown>) {
  return d.registerValue == null ? [] :
    [String(d.meterName), (d.readingKind==='spot'?'Spot':'Daily')+' register '+d.registerValue+' × '+d.meterMultiplier,
      String(d.meterCondition ?? 'Normal'),
      ...(d.unusualReadingNote ? ['Unusual reading: '+d.unusualReadingNote] : [])];
}

export const sharedPlugins: ActivityPlugin[] = [
  {
    id:'meter_reading', label:'Meter Reading', shortLabel:'Meter Reading', category:'metering', color:'#036b89',
    formColumn:{column_id:null,others_specify:'METER READING'},
    skipDefaultAccountTelemetry:true,
    validate:({details:f}) => !f.meterId || !f.registerValue?.trim() || !(Number(f.registerValue)>=0)
      ? 'Select a meter and enter a reading. Recorded meters need no further entry.' : null,
    buildDetails:sharedReading, formatTelemetry:a=>sharedSummary(a.details ?? {}),
    parameterConfig:{skipKeys:new Set(['meterId'])},
  },
  {
    id:'meter_repair',label:'Meter Repair',shortLabel:'Meter Repair',category:'metering',color:'#d97706',
    formColumn:{column_id:null,others_specify:'METER REPAIR'},
    validate:({details:f})=>{
      if (!f.meterClass || (f.meterClass==='Individual' ? !f.accountNumber.trim() && !f.meterSerialNumber.trim() : !f.meterId))
        return 'Identify the meter using its account, serial or registered point.';
      if (!f.workPerformed || !f.repairResult || !f.plantMeterRepair.repairAction.trim())
        return 'Enter the work performed, action and result.';
      return null;
    },
    buildDetails:f=>({
      ...buildPlantMeterRepairPayload(f.plantMeterRepair),
      ...(f.meterClass==='Individual' ? {accountNumber:f.accountNumber,accountName:f.accountName,
        meterKey:'individual',meterSerialNumber:f.meterSerialNumber,meterLabel:f.meterSerialNumber || f.accountNumber} : {meterId:f.meterId}),
      meterClass:f.meterClass,workPerformed:f.workPerformed,repairResult:f.repairResult,
      returnedToService:f.repairResult==='Operational'?'Yes':'No',
    }),
    formatTelemetry:a=>[String(a.details?.workPerformed??''),String(a.details?.repairResult??''),...describePlantMeterRepair(a.details ?? {})],
    parameterConfig:{skipKeys:new Set(['meterId','meterKey'])},
  },
];

export function currentMeterType(id:string) {
  if (['meter_check_bulk','meter_check_indiv','plant_meter_repair'].includes(id)) return 'meter_repair';
  return id==='production_meter_reading' ? 'meter_reading' : id;
}
