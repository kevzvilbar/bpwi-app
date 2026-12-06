export function manilaToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
}

export function manilaYear() {
  return Number(manilaToday().slice(0, 4));
}

export function manilaNowMinutes() {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Manila',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date());
  const h = Number(parts.find((p) => p.type === 'hour')?.value ?? 0);
  const m = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
  return (h % 24) * 60 + m;
}

// Manila has no daylight saving, so a fixed +08:00 offset is exact.
const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000;

/** "Thu, 20 Nov, 5:00 PM" in Manila time. */
export function formatManila(iso: string) {
  return new Intl.DateTimeFormat('en-PH', {
    timeZone: 'Asia/Manila',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(iso));
}

/** "20 Nov 2026" for a plain YYYY-MM-DD date. */
export function formatDateOnly(ymd: string) {
  return new Intl.DateTimeFormat('en-PH', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' }).format(
    new Date(ymd + 'T00:00:00Z'),
  );
}

const SHORT_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

/** Format a plain YYYY-MM-DD date as "Sat, 5 Dec" (returns input unchanged if invalid). */
export function formatShortDayDate(ymd: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return ymd;
  const year = Number(m[1]);
  const monthIdx = Number(m[2]) - 1;
  const day = Number(m[3]);
  const dt = new Date(Date.UTC(year, monthIdx, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== monthIdx ||
    dt.getUTCDate() !== day
  ) {
    return ymd;
  }
  return `${SHORT_WEEKDAYS[dt.getUTCDay()]}, ${day} ${SHORT_MONTHS[monthIdx]}`;
}

/** Format a plain YYYY-MM-DD date with year as "Sat, 5 Dec 2026" (returns input unchanged if invalid). */
export function formatPrintDate(ymd: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return ymd;
  const year = Number(m[1]);
  const monthIdx = Number(m[2]) - 1;
  const day = Number(m[3]);
  const dt = new Date(Date.UTC(year, monthIdx, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== monthIdx ||
    dt.getUTCDate() !== day
  ) {
    return ymd;
  }
  return `${SHORT_WEEKDAYS[dt.getUTCDay()]}, ${day} ${SHORT_MONTHS[monthIdx]} ${year}`;
}

function parseYmdParts(ymd: string): { year: number; monthIdx: number; day: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return null;
  const year = Number(m[1]);
  const monthIdx = Number(m[2]) - 1;
  const day = Number(m[3]);
  const dt = new Date(Date.UTC(year, monthIdx, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== monthIdx ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, monthIdx, day };
}

/** Formats two YYYY-MM-DD dates into a compact human range such as "Dec 1–31" or "Nov 28–Dec 6". */
export function formatShortDateRange(fromYmd: string, toYmd: string): string {
  const a = parseYmdParts(fromYmd);
  const b = parseYmdParts(toYmd);
  if (!a || !b) return `${fromYmd} – ${toYmd}`;
  if (fromYmd === toYmd) {
    return `${SHORT_MONTHS[a.monthIdx]} ${a.day}`;
  }
  if (a.year === b.year && a.monthIdx === b.monthIdx) {
    return `${SHORT_MONTHS[a.monthIdx]} ${a.day}–${b.day}`;
  }
  if (a.year === b.year) {
    return `${SHORT_MONTHS[a.monthIdx]} ${a.day}–${SHORT_MONTHS[b.monthIdx]} ${b.day}`;
  }
  return `${SHORT_MONTHS[a.monthIdx]} ${a.day}, ${a.year}–${SHORT_MONTHS[b.monthIdx]} ${b.day}, ${b.year}`;
}

/** Value for <input type="datetime-local"> showing `date` in Manila time. */
export function toManilaInput(date: Date) {
  return new Date(date.getTime() + MANILA_OFFSET_MS).toISOString().slice(0, 16);
}

/** Convert a <input type="datetime-local"> value, read as Manila time, to an ISO instant. */
export function manilaInputToIso(value: string) {
  return new Date(`${value}:00+08:00`).toISOString();
}

/** Add `n` UTC calendar days to a YYYY-MM-DD date string. */
export function addIsoDays(ymd: string, n: number): string {
  const t = new Date(ymd + 'T00:00:00Z');
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}

/** Format an ISO timestamp in Manila 12-hour clock (`hour:minute`). */
export function fmtTimeManila(iso: string | null | undefined): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return new Intl.DateTimeFormat('en-PH', {
    timeZone: 'Asia/Manila',
    hour: 'numeric',
    minute: '2-digit',
  }).format(dt);
}
