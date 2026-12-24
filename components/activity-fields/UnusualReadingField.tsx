import { FormField } from '@/components/ui';
import type { UnusualReading } from '@/lib/reading-guard';

/** The required reason blocks the form's submit until the operator has looked at the warning. */
export default function UnusualReadingField({ flag, unit, note, onNote }: {
  flag: UnusualReading; unit: string; note: string; onNote: (value: string) => void;
}) {
  return <>
    <div role="alert" className="text-danger-sm">
      <strong>Check the digits.</strong> This is {flag.perDay} {unit} per day{flag.days > 1 ? ` over ${flag.days} days` : ''},
      usually about {flag.typical} ({flag.percent > 0 ? '+' : ''}{flag.percent}%).
    </div>
    <FormField label="If the reading is correct, give the reason">
      <input className="input" required pattern=".*\S.*" maxLength={200} value={note}
        placeholder="e.g. leak, flushing, pump stopped" onChange={(e) => onNote(e.target.value)} />
    </FormField>
  </>;
}
