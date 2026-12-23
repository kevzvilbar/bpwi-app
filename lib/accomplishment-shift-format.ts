/** Report-sheet date header + summary formatting for shift windows. */
import { addIsoDays } from './date.ts';
import type { ShiftTypeWindowInput, ShiftReportWindow } from './accomplishment-shift-times.ts';
import { resolveShiftScheduleTimes } from './accomplishment-shift-times.ts';

const LONG_MONTHS = [
  'JANUARY',
  'FEBRUARY',
  'MARCH',
  'APRIL',
  'MAY',
  'JUNE',
  'JULY',
  'AUGUST',
  'SEPTEMBER',
  'OCTOBER',
  'NOVEMBER',
  'DECEMBER',
] as const;


function parseYmd(ymd: string): { year: number; monthIdx: number; day: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return null;
  const year = Number(m[1]);
  const monthIdx = Number(m[2]) - 1;
  const day = Number(m[3]);
  if (monthIdx < 0 || monthIdx > 11 || day < 1 || day > 31) return null;
  return { year, monthIdx, day };
}

/**
 * Formats the BPEMS-F-002 header `DATE:` value:
 * - Standard single-day shift (or no shift): `"APRIL 10, 2026"`
 * - Overnight shift (crosses midnight): `"APRIL 10–11, 2026 (10:00 PM – 7:00 AM)"`
 * - Cross-month overnight: `"APRIL 30–MAY 1, 2026 (10:00 PM – 7:00 AM)"`
 * - Cross-year overnight: `"DECEMBER 31, 2026–JANUARY 1, 2027 (10:00 PM – 7:00 AM)"`
 */
export function formatReportSheetDateHeader(
  reportDate: string,
  shift?: ShiftTypeWindowInput | null,
): string {
  const start = parseYmd(reportDate);
  if (!start) return reportDate;

  const times = resolveShiftScheduleTimes(shift);
  if (!times || !times.crossesMidnight) {
    return `${LONG_MONTHS[start.monthIdx]} ${start.day}, ${start.year}`;
  }

  const end = parseYmd(addIsoDays(reportDate, 1));
  if (!end) {
    return `${LONG_MONTHS[start.monthIdx]} ${start.day}, ${start.year} (${times.timeRangeLabel})`;
  }

  let span: string;
  if (start.year === end.year && start.monthIdx === end.monthIdx) {
    span = `${LONG_MONTHS[start.monthIdx]} ${start.day}–${end.day}, ${start.year}`;
  } else if (start.year === end.year) {
    span = `${LONG_MONTHS[start.monthIdx]} ${start.day}–${LONG_MONTHS[end.monthIdx]} ${end.day}, ${start.year}`;
  } else {
    span = `${LONG_MONTHS[start.monthIdx]} ${start.day}, ${start.year}–${LONG_MONTHS[end.monthIdx]} ${end.day}, ${end.year}`;
  }

  return `${span} (${times.timeRangeLabel})`;
}

/**
 * Formats a concise human-readable summary of the active shift window for the report editor toolbar.
 */
export function describeShiftWindowSummary(window: ShiftReportWindow): string {
  if (window.mode === 'calendar_day' || !window.scheduleTimes) {
    return `Full calendar day (${window.reportDate})`;
  }
  const spanDates = window.isOvernight ? `${window.reportDate} → ${window.endDate}` : window.reportDate;
  const shiftTag = window.shiftCode ? `${window.shiftCode} · ` : '';
  return `${shiftTag}${window.scheduleTimes.timeRangeLabel} (${spanDates}, incl. -${window.earlyGraceMinutes}m / +${window.lateGraceMinutes}m grace)`;
}
