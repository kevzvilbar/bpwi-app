'use client';

import { useEffect, useState } from 'react';
import { FormField } from '@/components/ui';
import { cachedMeter, dailyFor, meterFor, type Daily, type Meter } from '@/lib/field-registers-api';
import type { ActivityDetailFieldsState } from '@/lib/activity-logger-details';
import { fmtTimeManila, formatDateOnly } from '@/lib/date';
import {checkUnusualReading,GUARD_HISTORY_ROWS} from '@/lib/reading-guard';
import UnusualReadingField from './UnusualReadingField';

type Props = {
  locationId?: string; date: string; editingId?: string;
  fields: ActivityDetailFieldsState;
  patch: (changes: Partial<ActivityDetailFieldsState>) => void;
};

export default function WellReadingFields({ locationId, date, editingId, fields, patch }: Props) {
  const [data,setData] = useState<{meter: Meter; rows: Daily[]}>();
  const [offline,setOffline] = useState(false);
  const [message,setMessage] = useState('');
  const [retry,setRetry] = useState(0);
  useEffect(() => {
    if (!locationId) return;
    let alive = true;
    async function load(id: string) {
      try {
        const meter = await meterFor(id);
        if (!alive) return;
        if (!meter) return setMessage('Set the reading time and multiplier in NWRB › Daily well register to enable this meter.');
        const rows = await dailyFor(meter.source_id,date,GUARD_HISTORY_ROWS);
        if (alive) {setData({meter,rows}); setOffline(false);}
      } catch (e) {
        if (!alive) return;
        const fallback = cachedMeter(id);
        if (fallback && (!navigator.onLine || /network|fetch|timeout/i.test(String(e)))) {
          setData({meter:fallback,rows:[]});
          setOffline(true);
          return;
        }
        setMessage(e instanceof Error ? e.message : 'Daily register unavailable.');
      }
    }
    const reload = () => void load(locationId);
    reload();
    window.addEventListener('online',reload);
    return () => { alive = false; window.removeEventListener('online',reload); };
  },[date, locationId, retry]);

  if (!locationId) return <div className="phr-note">Select a saved well to see its production meter.</div>;
  if (!data) return <div className="phr-group">
    <strong>Daily production meter</strong>
    <div role="status">{message || 'Checking the daily register…'}</div>
    {message && <button type="button" className="btn btn-sm" onClick={() => {setMessage('');setRetry(r => r+1);}}>Retry</button>}
    <small>Other pump checks can be saved independently.</small>
  </div>;

  const {meter,rows} = data;
  const today = rows.find(r => r.reading_date === date);
  const previous = rows.find(r => r.reading_date < date && r.status !== 'flagged');
  const locked = today && (today.activity_id !== editingId || today.status === 'verified' || !!today.correction_reason);
  const factor = today?.multiplier ?? meter.multiplier;
  const current = fields.totalizerReading.trim() ? Number(fields.totalizerReading) : null;
  const lower = previous && current != null && current < previous.register_value;
  const volume = previous && current != null && !lower && previous.multiplier === factor && !fields.meterResetNote
    ? Number(((current-previous.register_value)*factor).toFixed(3)) : null;
  const unusual = current != null && !fields.meterResetNote
    ? checkUnusualReading(rows, {reading_date:date, register_value:current, multiplier:factor, serial_no:previous?.serial_no ?? ''})
    : null;
  return <div className="phr-group">
    <div className="phr-title">Daily production meter · Target {meter.target_time.slice(0,5)} Manila</div>
    {offline && <strong role="status">Offline · Cached meter settings. Duplicates will be checked on sync.</strong>}
    {locked ? <div className="phr-note" role="status">
      <strong>Already recorded · {today.register_value} × {factor}</strong>
      <div>{today.operator_name || 'Operator'} {today.observed_at && fmtTimeManila(today.observed_at)} · {today.status}</div>
      {fields.totalizerReading && today.activity_id !== editingId &&
        <button type="button" className="btn" onClick={() => patch({totalizerReading:'',meterResetNote:'',wellSourceId:''})}>Clear duplicate from draft</button>}
    </div> : <>
      <div className="field-row field-row-pair">
        <FormField label="Previous register" hint={previous && formatDateOnly(previous.reading_date)}>
          <input className="input input-readonly" readOnly value={previous?.register_value ?? 'No baseline'} />
        </FormField>
        <FormField label="Current register" hint="Enter the digits on the meter">
          <input className="input" type="number" min="0" step="0.001" inputMode="decimal"
            value={fields.totalizerReading} onChange={e => patch({totalizerReading:e.target.value,
              meterMultiplier:String(factor), wellSourceId:meter.source_id, meterResetNote:'', unusualReadingNote:''})}/>
        </FormField>
        <FormField label="Multiplier (×)"><input className="input input-readonly" readOnly value={factor}/></FormField>
        <FormField label="Interval volume (m³)">
          <input className="input input-readonly" readOnly value={volume ?? '—'}/>
        </FormField>
      </div>
      {lower && <FormField label="Explain meter reset, rollover or replacement">
        <input className="input" required value={fields.meterResetNote ?? ''} onChange={e => patch({meterResetNote:e.target.value})}/>
      </FormField>}
      {unusual && <UnusualReadingField flag={unusual} unit="m³" note={fields.unusualReadingNote ?? ''}
        onNote={v => patch({unusualReadingNote:v})}/>}
      <small>{offline ? 'The previous reading is unavailable.' : !previous ? 'First reading establishes a baseline.' : previous.multiplier !== factor || lower
        ? 'Meter change needs review. Volume withheld.' : 'Volume covers the interval since the previous reading.'}</small>
    </>}
  </div>;
}
