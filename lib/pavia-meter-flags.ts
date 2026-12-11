/**
 * Automatic meter suspicion flags for the Pavia Plant daily log (stuck / unusual). Pure and unconfirmed:
 * a person still has to confirm a flag. Free of `@/` alias imports so `node --test` loads it directly.
 */
import type { PaviaDayMetrics, PaviaMeterFlag } from './pavia-plant-metrics-types.ts';

const METER_FLAG_MIN_HISTORY = 3;
const METER_FLAG_WINDOW = 7;
/** Starting threshold: a reading more than 50% above or below the 7-day typical volume is "unusual". */
export const METER_UNUSUAL_DEVIATION = 0.5;

function medianOf(nums: readonly number[]): number {
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

/**
 * Adds automatic, unconfirmed meter flags (days ascending, complete windows only):
 * - stuck: Intake or Distribution shows zero/nothing while Pre-MMF is flowing;
 * - unusual: more than 50% off the median of the previous 7 valid days (needs 3 days of history).
 * A person must still confirm a flag (Stuck, Damaged, Reading error or No flow). Days where Pre-MMF is not
 * flowing never raise "stuck", so a plant that was simply stopped is not flagged.
 */
export function applyMeterFlags(days: PaviaDayMetrics[]): void {
  const meters = [
    { key: 'intake_raw_m3', label: 'Intake', stuckCheck: true, get: (d: PaviaDayMetrics) => d.intakeRawM3 },
    { key: 'pre_mmf_m3', label: 'Pre-MMF', stuckCheck: false, get: (d: PaviaDayMetrics) => d.preMmfM3 },
    { key: 'distribution_m3', label: 'Distribution', stuckCheck: true, get: (d: PaviaDayMetrics) => d.distributionM3 },
  ] as const;
  const history: Record<string, number[]> = { intake_raw_m3: [], pre_mmf_m3: [], distribution_m3: [] };

  for (const day of days) {
    if (day.meterWindow !== 'complete') continue;
    const preFlowing = (day.preMmfM3 ?? 0) > 0;
    const flags: PaviaMeterFlag[] = [];
    for (const m of meters) {
      const v = m.get(day);
      const past = history[m.key];
      let flagged = false;
      // A skipped reading puts several days of water in one row, which is not comparable with single days.
      const multiDay = (day.meterSpanDays ?? 1) > 1;
      if (m.stuckCheck && preFlowing && (v === null || v === 0)) {
        flags.push({
          meter: m.key,
          kind: 'stuck',
          detail:
            v === null
              ? `${m.label} has no reading while Pre-MMF recorded ${round1(day.preMmfM3 ?? 0)} m³.`
              : `${m.label} did not move while Pre-MMF recorded ${round1(day.preMmfM3 ?? 0)} m³.`,
        });
        flagged = true;
      } else if (!multiDay && v !== null && v > 0 && past.length >= METER_FLAG_MIN_HISTORY) {
        const typical = medianOf(past.slice(-METER_FLAG_WINDOW));
        if (typical > 0 && Math.abs(v - typical) / typical > METER_UNUSUAL_DEVIATION) {
          const pct = Math.round(((v - typical) / typical) * 100);
          flags.push({
            meter: m.key,
            kind: 'unusual',
            detail: `${m.label} ${round1(v)} m³ is ${pct > 0 ? '+' : ''}${pct}% against the 7-day typical ${round1(typical)} m³.`,
          });
          flagged = true;
        }
      }
      if (!flagged && !multiDay && v !== null && v > 0) past.push(v);
    }
    day.meterFlags = flags;
  }
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
