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
