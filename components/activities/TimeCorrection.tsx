'use client';

import { useState } from 'react';
import { correctActivityTime } from '@/lib/browser/activity-ops-api';
import type { ActivityRevisionRow } from '@/lib/activity-ops-api';
import { toManilaTimestampIso } from '@/lib/activity-logger-details';
import { eventTimeError } from '@/lib/late-entry';
import { addIsoDays, manilaToday, fmtTimeManila, formatShortDayDate } from '@/lib/date';
import { toManilaHHMM } from '@/components/activity-logger/types';
import type { DailyActivityRow } from '@/lib/activity-types';
import { FormField, Modal } from '@/components/ui';

/** Report types keep their dates inside the report form, so they are corrected there. */
const FORM_DATED = new Set(['well_pull_out', 'tank_cleaning']);

export function canCorrectActivityTime(act: DailyActivityRow) {
  return act.status !== 'verified' && !FORM_DATED.has(act.activity_type);
}

export default function TimeCorrection({ act, onCorrected, onDismiss }: { onDismiss?: () => void; act: DailyActivityRow; onCorrected?: (date: string) => void }) {
  const outage = act.activity_type === 'facility_outage';
  const eventLabel = act.details?.outageEvent === 'restoration' ? 'Restoration time' : 'Shutdown time';
  const visit = act.details?.workOngoing === true || Boolean(act.job_order_id);
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(act.activity_date);
  const [start, setStart] = useState(toManilaHHMM(act.started_at));
  const [time, setTime] = useState(toManilaHHMM(act.completed_at));
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  if (!canCorrectActivityTime(act)) return null;

  if (!open && !onDismiss) return (
    <button type="button" className="btn btn-sm" onClick={() => {
      setDate(act.activity_date);
      setStart(toManilaHHMM(act.started_at));
      setTime(toManilaHHMM(act.completed_at));
      setReason('');
      setError('');
      setOpen(true);
    }}>Correct date/time</button>
  );

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const completedAt = toManilaTimestampIso(date, time);
    // A start later than the completion time began the evening before.
    const startDate = start && start > time ? addIsoDays(date, -1) : date;
    const problem = eventTimeError(completedAt)
      ?? (act.activity_type === 'backwash' && (!start || start === time) ? 'Enter a backwash start time before completion.' : null)
      ?? (reason.trim().length < 3 ? 'Give a reason for the change.' : null);
    if (problem || !completedAt) { setError(problem ?? ''); return; }
    setSaving(true);
    setError('');
    const failed = await correctActivityTime({
      activityId: act.id, date, completedAt, startedAt: !outage && start ? toManilaTimestampIso(startDate, start) : null, reason: reason.trim(),
    }).catch(() => 'Could not save. Check your connection and try again.');
    setSaving(false);
    if (failed) { setError(failed); return; }
    setOpen(false);
    onCorrected?.(date);
  }

  const form = (
    <form onSubmit={save} className="stack-md" aria-label="Correct date and time">
      <FormField label="Date *"><input className="input" type="date" max={manilaToday()} required value={date} onChange={(e) => setDate(e.target.value)} /></FormField>
      {date !== act.activity_date && <p className="text-secondary-xs">The original shift and area will stay on this log.</p>}
      {!outage && <FormField label="Start time"><input className="input" type="time" value={start} onChange={(e) => setStart(e.target.value)} /></FormField>}
      <FormField label={outage ? eventLabel + ' *' : visit ? 'Visit end time *' : 'Completion time *'}><input className="input" type="time" required value={time} onChange={(e) => setTime(e.target.value)} /></FormField>
      <FormField label="Reason *"><input className="input" required maxLength={200} value={reason} placeholder="e.g. Plant stopped the night before" onChange={(e) => setReason(e.target.value)} /></FormField>
      {error && <p role="alert" className="text-secondary-sm">{error}</p>}
      <div className="row-wrap">
        <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>{saving ? 'Saving…' : 'Save correction'}</button>
        <button type="button" className="btn btn-sm" disabled={saving} onClick={() => { setOpen(false); setError(''); onDismiss?.(); }}>Cancel</button>
      </div>
    </form>
  );
  return onDismiss ? (
    <Modal open onClose={onDismiss} busy={saving} size="sm" title="Correct date/time" titleId="correct-time-title" subtitle={act.site_or_well}>
      {form}
    </Modal>
  ) : form;
}

export function TimeCorrectionEntry({ rev }: { rev: ActivityRevisionRow }) {
  const was = [
    rev.previous_activity_date ? formatShortDayDate(rev.previous_activity_date) : '',
    rev.previous_started_at ? 'Start ' + fmtTimeManila(rev.previous_started_at) : '',
    rev.previous_completed_at ? fmtTimeManila(rev.previous_completed_at) : '',
  ].filter(Boolean).join(' · ');
  return (
    <div className="detail-timeline-item">
      <span className="detail-timeline-dot is-warn" aria-hidden="true" />
      <div className="font-bold">Date/time corrected by admin</div>
      <div className="text-secondary-xs tabular-nums">{fmtTimeManila(rev.created_at)}</div>
      <div className="text-secondary-xs">Was: {was}</div>
      <div className="text-secondary-xs">Reason: {rev.correction_reason}</div>
    </div>
  );
}
