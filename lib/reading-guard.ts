/**
 * Warns before saving a meter reading whose daily volume is far from that meter's usual volume.
 * A warning, not a rule: leaks, flushing and fires are real. The operator confirms with a reason.
 */
export type GuardRow = {
  reading_date: string; register_value: number; multiplier: number;
  serial_no: string | null; status: string; reset_note: string | null;
};
export type UnusualReading = { perDay: number; typical: number; percent: number; days: number };

export const UNUSUAL_DEVIATION = 0.5; // same starting threshold as the Pavia daily log flags
export const GUARD_HISTORY_ROWS = 10;
const MIN_HISTORY = 3;
const WINDOW = 7;

const dayNumber = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / 86_400_000;
const round1 = (n: number) => Math.round(n * 10) / 10;

/** Volume per day between two readings, or null when they are not comparable. */
function perDayVolume(from: GuardRow, to: Pick<GuardRow, 'reading_date' | 'register_value' | 'multiplier' | 'serial_no'>) {
  const days = dayNumber(to.reading_date) - dayNumber(from.reading_date);
  const delta = to.register_value - from.register_value;
  const sameMeter = from.multiplier === to.multiplier && (from.serial_no ?? '') === (to.serial_no ?? '');
  return days > 0 && delta >= 0 && sameMeter ? { perDay: (delta * to.multiplier) / days, days } : null;
}

/** `history` is any order; only accepted readings before `current.reading_date` are used. */
export function checkUnusualReading(
  history: readonly GuardRow[],
  current: Pick<GuardRow, 'reading_date' | 'register_value' | 'multiplier' | 'serial_no'>,
): UnusualReading | null {
  const rows = history
    .filter((r) => r.reading_date < current.reading_date && (r.status === 'submitted' || r.status === 'verified'))
    .sort((a, b) => a.reading_date.localeCompare(b.reading_date));
  const previous = rows.at(-1);
  if (!previous || !Number.isFinite(current.register_value)) return null;
  const now = perDayVolume(previous, current);
  if (!now) return null; // lower reading or meter change: the form already asks for an explanation

  const volumes = rows.slice(1)
    .flatMap((row, i) => (row.reset_note ? [] : (perDayVolume(rows[i], row)?.perDay ?? [])))
    .filter((v) => v > 0)
    .slice(-WINDOW);
  if (volumes.length < MIN_HISTORY) return null;
  const sorted = [...volumes].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const typical = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;

  const deviation = (now.perDay - typical) / typical;
  if (Math.abs(deviation) <= UNUSUAL_DEVIATION) return null;
  return { perDay: round1(now.perDay), typical: round1(typical), percent: Math.round(deviation * 100), days: now.days };
}

/** Dosing swings with raw water quality, so only flag entries 3x off: typos and sack / kg / g mix-ups. */
export const UNUSUAL_DOSE_FACTOR = 3;

export function checkUnusualDose(historyKg: readonly number[], kg: number): { typical: number } | null {
  const past = historyKg.filter((v) => v > 0).sort((a, b) => a - b);
  if (past.length < MIN_HISTORY || !(kg > 0)) return null;
  const mid = Math.floor(past.length / 2);
  const typical = past.length % 2 ? past[mid] : (past[mid - 1] + past[mid]) / 2;
  return kg > typical * UNUSUAL_DOSE_FACTOR || kg < typical / UNUSUAL_DOSE_FACTOR ? { typical: round1(typical) } : null;
}

const NOTE_PREFIX = 'Unusual reading: ';

/** The Pavia daily row has no field of its own for the reason, so it is one line of the remarks. */
export const reasonFromNotes = (notes: string) =>
  notes.split('\n').find((l) => l.startsWith(NOTE_PREFIX))?.slice(NOTE_PREFIX.length) ?? '';

export function notesWithReason(notes: string, reason: string): string {
  const rest = notes.split('\n').filter((l) => !l.startsWith(NOTE_PREFIX)).join('\n');
  return reason ? [rest, NOTE_PREFIX + reason].filter(Boolean).join('\n') : rest;
}
