'use client';

import { useEffect, useState } from 'react';
import { loadPmChoices } from '@/lib/pm-activity-sync-api';
import { resolveSavedLocation, type PmLocationOption } from '@/lib/pm-locations';
import type { PmMatchTask } from '@/lib/pm-activity-match';
import { supabaseBrowser } from '@/lib/supabase/client';
import { formatDateOnly } from '@/lib/date';
import { FormField } from '@/components/ui';
import type { ActivityLoggerModalProps } from './types';

export function usePmSelection(p: ActivityLoggerModalProps, form: {
  locationCatalog: PmLocationOption[]; siteOrWell: string; activityType: string; isSample: boolean;
}) {
  const { activityType, siteOrWell, isSample } = form;
  const { linkedPmTask: card, date, pmActivityTypes } = p;
  const active = p.open && !p.editingActivity && !p.sampleOnly && !isSample;
  const location = resolveSavedLocation(form.locationCatalog, siteOrWell)?.id;
  const lookup = active && !card && !p.linkedJobOrder && !!location;
  const key = [card?.id, card?.scheduled_date, date, activityType, location].join('|');
  const [data, setData] = useState<{key:string; tasks:PmMatchTask[]; failed?:boolean}>();
  const [choice, setChoice] = useState<{key:string; id:string}>();
  const [retry, setRetry] = useState(0);
  // A previous visit must never confirm a new completion or reuse a stale schedule.
  if (choice && (!active || choice.key !== key)) setChoice(undefined);
  if (data && (!lookup || data.key !== key)) setData(undefined);
  useEffect(() => {
    if (!lookup) return;
    let live = true;
    async function load() {
      try {
        const tasks = await loadPmChoices(supabaseBrowser, {
          id: 'new', location_id: location, activity_date: date, activity_type: activityType,
          site_or_well: null, status: 'submitted',
        }, pmActivityTypes);
        if (live) setData({key, tasks});
      } catch {
        if (live) setData({key, tasks:[], failed:true});
      }
    }
    void load();
    return () => { live = false; };
  }, [lookup, key, date, location, activityType, pmActivityTypes, retry]);

  const selected = choice?.key === key ? choice.id : '';
  if (!active) return {task:card};
  if (card) {
    const sites = (card.locations ?? []).map(name => resolveSavedLocation(form.locationCatalog, name)?.id);
    const wrongSite = !!location && sites.length > 0 && sites.every(Boolean) && !sites.includes(location);
    const different = card.scheduled_date && card.scheduled_date !== date;
    return {task:card, blocked:wrongSite || (!!different && selected !== card.id), field:
      <div className="field-subpanel stack-xs">
        <strong>{card.title}{card.asset ? ' · '+card.asset : ''}</strong>
        {card.scheduled_date && <span>Scheduled {formatDateOnly(card.scheduled_date)} · Performed {formatDateOnly(date)}</span>}
        {wrongSite && <span role="alert">Choose a site assigned to this task ({card.locations?.join(', ')}).</span>}
        {different && <label><input type="checkbox" required checked={selected===card.id}
          onChange={e=>setChoice({key,id:e.target.checked ? card.id : ''})}/> Confirm this work completes the selected PM on a different date.</label>}
      </div>};
  }
  if (!lookup) return {};
  if (data?.key !== key) return {blocked:true, field:<small role="status">Checking scheduled maintenance…</small>};
  if (data.failed) return {field:<div className="phr-note">PM schedule unavailable. Check the link in PM Plan after saving or syncing.{' '}
    <button className="btn btn-sm" type="button" onClick={()=>{setData(undefined);setRetry(n=>n+1);}}>Retry</button></div>};
  const same = data.tasks.filter(t=>t.scheduled_date===date);
  const id = selected || (same.length===1 ? same[0].id : '');
  const task = data.tasks.find(t=>t.id===id);
  if (!data.tasks.length) return {};
  return {
    task: task ? {...task,assigned_operator_ids:task.assigned_operator_ids ?? []} : undefined,
    field:<FormField label="PM task to complete" hint={task && task.scheduled_date!==date
      ? 'Confirm the scheduled date below.' : 'Only a unique same-day match is preselected.'}>
      <select className="input" value={id} required={same.length>1} onChange={e=>setChoice({key,id:e.target.value})}>
        {same.length!==1 && <option value="">{same.length ? 'Choose the correct task' : 'No linked PM'}</option>}
        {data.tasks.map(t=><option key={t.id} value={t.id}>
          {formatDateOnly(t.scheduled_date)} · {t.title}{t.asset ? ' · '+t.asset : ''}{data.tasks.length>1 ? ' · '+t.id.slice(-6):''}
        </option>)}
      </select>
    </FormField>,
    confirmation:task && task.scheduled_date!==date && <label key={key+id}><input type="checkbox" required/> Complete the PM scheduled {formatDateOnly(task.scheduled_date)} with work performed {formatDateOnly(date)}.</label>,
  };
}
