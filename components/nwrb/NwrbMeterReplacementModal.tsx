'use client';

import { useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';
import { getErrorMessage } from '@/lib/error-utils';
import {
  evaluateMeterReplacementNotice,
  type NwrbMeterReplacementRow,
  type NwrbSourceRow,
} from '@/lib/nwrb-extraction';
import { Badge, FormField, Modal } from '@/components/ui';

export interface NwrbMeterReplacementModalProps {
  open: boolean;
  onClose: () => void;
  orgId: string;
  userId: string;
  today: string;
  sources: NwrbSourceRow[];
  replacements: NwrbMeterReplacementRow[];
  initialSourceId?: string | null;
  onSaved: () => void;
}

export default function NwrbMeterReplacementModal({
  open,
  onClose,
  orgId,
  userId,
  today,
  sources,
  replacements,
  initialSourceId = null,
  onSaved,
}: NwrbMeterReplacementModalProps) {
  const activeSources = sources.filter((s) => s.is_active);
  const firstId =
    initialSourceId && activeSources.some((s) => s.id === initialSourceId)
      ? initialSourceId
      : activeSources[0]?.id ?? '';
  const initialSrc = activeSources.find((s) => s.id === firstId) ?? null;

  const [sourceId, setSourceId] = useState(firstId);
  const [dateReplaced, setDateReplaced] = useState(today);
  const [oldSerial, setOldSerial] = useState(initialSrc?.meter_serial_no ?? '');
  const [oldFinalReading, setOldFinalReading] = useState('');
  const [newSerial, setNewSerial] = useState('');
  const [newInitialReading, setNewInitialReading] = useState('0');
  const [reportedDate, setReportedDate] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function handleSave() {
    if (!sourceId) {
      setError('Select the Well or Plant where the production meter was replaced.');
      return;
    }
    if (!dateReplaced.trim()) {
      setError('Replacement date is required.');
      return;
    }
    const oldFinNum = oldFinalReading.trim() ? Number(oldFinalReading.trim()) : null;
    const newInitNum = newInitialReading.trim() ? Number(newInitialReading.trim()) : null;
    if ((oldFinNum !== null && (!Number.isFinite(oldFinNum) || oldFinNum < 0)) ||
        (newInitNum !== null && (!Number.isFinite(newInitNum) || newInitNum < 0))) {
      setError('Meter readings must be valid non-negative numbers.');
      return;
    }

    setBusy(true);
    setError('');
    try {
      const sb = supabaseBrowser();
      const { error: insErr } = await sb.from('nwrb_meter_replacements').insert({
        organization_id: orgId,
        source_id: sourceId,
        date_replaced: dateReplaced.trim(),
        old_serial_no: oldSerial.trim(),
        old_final_reading_m3: oldFinNum,
        new_serial_no: newSerial.trim(),
        new_initial_reading_m3: newInitNum,
        reported_to_nwrb_at: reportedDate.trim() || null,
        notes: notes.trim() || null,
        created_by: userId || null,
      });
      if (insErr) throw insErr;

      if (newSerial.trim()) {
        const { error: srcErr } = await sb
          .from('nwrb_sources')
          .update({ meter_serial_no: newSerial.trim(), updated_at: new Date().toISOString() })
          .eq('id', sourceId);
        if (srcErr) throw srcErr;
      }

      onSaved();
      onClose();
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'Failed to log production meter replacement.'));
    } finally {
      setBusy(false);
    }
  }

  async function markReported(repId: string) {
    setBusy(true);
    setError('');
    try {
      const sb = supabaseBrowser();
      const { error: updErr } = await sb
        .from('nwrb_meter_replacements')
        .update({ reported_to_nwrb_at: today })
        .eq('id', repId);
      if (updErr) throw updErr;
      onSaved();
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'Could not mark meter replacement as reported.'));
    } finally {
      setBusy(false);
    }
  }

  const sourceById = new Map(sources.map((s) => [s.id, s]));

  return (
    <Modal
      open={open}
      onClose={onClose}
      busy={busy}
      size="lg"
      title="Production Meter Replacement (NWRB Note #2)"
      subtitle="Must be reported to NWRB within 5 days; updates the OLD/NEW table on NWRB-MED-21-Ro and splits month volume"
      titleId="nwrb-meter-swap-title"
      footer={
        <>
          <button type="button" className="btn" disabled={busy} onClick={onClose}>
            Close
          </button>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void handleSave()}>
            {busy ? 'Saving…' : 'Log Meter Replacement'}
          </button>
        </>
      }
    >
      <div className="stack-md">
        {error && (
          <div className="alert-banner alert-danger" role="alert">
            {error}
          </div>
        )}

        <div className="form-grid-sm">
          <FormField label="Source (Well / Plant) *">
            <select
              className="input"
              value={sourceId}
              onChange={(e) => {
                setSourceId(e.target.value);
                const s = activeSources.find((x) => x.id === e.target.value);
                if (s) setOldSerial(s.meter_serial_no);
              }}
            >
              {activeSources.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.source_name}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label="Date Replaced *">
            <input className="input" type="date" value={dateReplaced} onChange={(e) => setDateReplaced(e.target.value)} />
          </FormField>
        </div>

        <div className="form-grid-sm">
          <div className="field-subpanel stack-xs">
            <strong className="text-sm">OLD Production Meter</strong>
            <FormField label="OLD Serial No.">
              <input className="input" value={oldSerial} onChange={(e) => setOldSerial(e.target.value)} />
            </FormField>
            <FormField label="OLD Final Reading (m³)">
              <input className="input" type="number" step="0.01" min="0" value={oldFinalReading} onChange={(e) => setOldFinalReading(e.target.value)} />
            </FormField>
          </div>
          <div className="field-subpanel stack-xs">
            <strong className="text-sm">NEW Production Meter</strong>
            <FormField label="NEW Serial No.">
              <input className="input" value={newSerial} onChange={(e) => setNewSerial(e.target.value)} />
            </FormField>
            <FormField label="NEW Initial Reading (m³)">
              <input className="input" type="number" step="0.01" min="0" value={newInitialReading} onChange={(e) => setNewInitialReading(e.target.value)} />
            </FormField>
          </div>
        </div>

        <div className="form-grid-sm">
          <FormField label="Reported to NWRB Date (optional if not yet filed)">
            <input className="input" type="date" value={reportedDate} onChange={(e) => setReportedDate(e.target.value)} />
          </FormField>
          <FormField label="Notes (optional)">
            <input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Reason / technician" />
          </FormField>
        </div>

        {replacements.length > 0 && (
          <div className="stack-xs">
            <strong className="text-sm">Meter Replacement Log ({replacements.length})</strong>
            <div className="stack-xs">
              {replacements.slice(0, 8).map((rep) => {
                const notice = evaluateMeterReplacementNotice(rep, today);
                const srcName = sourceById.get(rep.source_id)?.source_name ?? 'Unknown Source';
                return (
                  <div key={rep.id} className="field-subpanel row-between-wrap" style={{ gap: 8 }}>
                    <div>
                      <div className="font-bold text-sm">
                        {srcName} · {rep.date_replaced}
                      </div>
                      <div className="text-secondary-xs">
                        OLD SN {rep.old_serial_no || '—'} ({rep.old_final_reading_m3 ?? '—'} m³) → NEW SN{' '}
                        {rep.new_serial_no || '—'} ({rep.new_initial_reading_m3 ?? '—'} m³)
                      </div>
                    </div>
                    <div className="row-xs" style={{ gap: 6 }}>
                      {notice.status === 'reported' ? (
                        <Badge tone="ok" size="sm">Reported {rep.reported_to_nwrb_at}</Badge>
                      ) : notice.status === 'overdue' ? (
                        <Badge tone="danger" size="sm">Overdue ({notice.daysElapsed}d / 5d limit)</Badge>
                      ) : (
                        <Badge tone="warn" size="sm">Due in {Math.max(0, notice.daysRemaining)}d</Badge>
                      )}
                      {notice.status !== 'reported' && (
                        <button
                          type="button"
                          className="btn btn-xs btn-primary"
                          disabled={busy}
                          onClick={() => void markReported(rep.id)}
                        >
                          Mark Reported
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
