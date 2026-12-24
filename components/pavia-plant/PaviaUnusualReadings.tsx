import { useEffect, useRef } from 'react';
import { FormField } from '@/components/ui';
import { checkUnusualReading, notesWithReason, reasonFromNotes } from '@/lib/reading-guard';
import { guardedMeters, type MeterSources } from './guarded-meters';

export type GuardedMeter = {
  key: string; label: string; unit: string; multiplier: number; value: string;
  history: { date: string; value: number | null | undefined; replaced: boolean }[];
};

/** Lists Pavia meters whose daily volume is far from usual and requires one reason before saving. */
export default function PaviaUnusualReadings({ date, sources, notes, setNotes }: {
  date: string; sources: MeterSources; notes: string; setNotes: (next: string) => void;
}) {
  const meters = guardedMeters(sources);
  const flags = meters.flatMap((m) => {
    if (!m.value.trim()) return [];
    const history = m.history.flatMap((h) => h.value == null ? [] : [{
      reading_date: h.date, register_value: Number(h.value), multiplier: m.multiplier,
      serial_no: '', status: 'verified', reset_note: h.replaced ? 'replaced' : null,
    }]);
    const flag = checkUnusualReading(history, { reading_date: date, register_value: Number(m.value), multiplier: m.multiplier, serial_no: '' });
    return flag ? [{ ...flag, key: m.key, label: m.label, unit: m.unit }] : [];
  });
  const reason = reasonFromNotes(notes);

  // Drop the reason once the operator corrects the figures that raised the warning.
  const wasFlagged = useRef(false);
  useEffect(() => {
    if (flags.length > 0) wasFlagged.current = true;
    else if (wasFlagged.current && reason) setNotes(notesWithReason(notes, ''));
  }, [flags.length, reason, notes, setNotes]);

  if (flags.length === 0) return null;
  return <>
    <div role="alert" className="text-danger-sm">
      <strong>Check the digits.</strong>
      {flags.map((f) => <div key={f.key}>
        {f.label}: {f.perDay} {f.unit} per day, usually about {f.typical} ({f.percent > 0 ? '+' : ''}{f.percent}%).
      </div>)}
    </div>
    <FormField label="If the readings are correct, give the reason">
      <input className="input" required pattern=".*\S.*" maxLength={200} value={reason}
        onChange={(e) => setNotes(notesWithReason(notes, e.target.value))} />
    </FormField>
  </>;
}
