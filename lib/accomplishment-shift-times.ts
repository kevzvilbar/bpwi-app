/** Shift clock parsing and schedule-time resolution for accomplishment shift windows. */
export const EARLY_IN_GRACE_MINUTES = 60;

/** Minutes after scheduled shift end included in the shift window for wrap-up / overtime logs. */
export const LATE_OUT_GRACE_MINUTES = 90;

/** Minutes after an overnight shift ends during which opening "My Shift Report" auto-selects that just-finished shift. */
export const POST_SHIFT_AUTO_SELECT_MINUTES = 180;

export const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000;
export const MINUTE_MS = 60 * 1000;
export const DAY_MINUTES = 24 * 60;

export interface ShiftTypeWindowInput {
  id: string;
  code: string;
  description?: string | null;
  start_time?: string | null;
  end_time?: string | null;
  is_off?: boolean | null;
}

export interface OperatorShiftAssignmentInput {
  operator_id?: string;
  schedule_date: string;
  shift_type_id: string | null;
}

export interface ResolvedShiftScheduleTimes {
  startMinutes: number;
  endMinutes: number;
  crossesMidnight: boolean;
  startLabel12: string;
  endLabel12: string;
  timeRangeLabel: string;
  source: 'columns' | 'description';
}

export interface ShiftReportWindow {
  mode: 'shift_window' | 'calendar_day';
  reportDate: string;
  endDate: string;
  isOvernight: boolean;
  shiftId: string | null;
  shiftCode: string | null;
  scheduleTimes: ResolvedShiftScheduleTimes | null;
  /** Core shift start instant (UTC ms), or Manila 00:00 in calendar_day mode. */
  coreStartMs: number;
  /** Core shift end instant (UTC ms), or Manila 23:59:59.999 in calendar_day mode. */
  coreEndMs: number;
  /** Effective start instant including early-in grace buffer (UTC ms). */
  windowStartMs: number;
  /** Effective end instant including late-out grace buffer (UTC ms). */
  windowEndMs: number;
  /** Sorted unique Manila YYYY-MM-DD calendar dates spanned by [windowStartMs, windowEndMs]. */
  queryDates: string[];
  earlyGraceMinutes: number;
  lateGraceMinutes: number;
}

/** Formats minutes since midnight (0..1439) as 12-hour label, e.g. `10:00 PM`, `12:00 AM`. */
export function formatMinutes12(totalMinutes: number): string {
  const norm = ((Math.round(totalMinutes) % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
  const hh = Math.floor(norm / 60);
  const mm = norm % 60;
  const period = hh >= 12 ? 'PM' : 'AM';
  const h12 = hh % 12 || 12;
  return `${h12}:${String(mm).padStart(2, '0')} ${period}`;
}

/** Parses a SQL `TIME` string (`HH:MM` or `HH:MM:SS`) into minutes since midnight (`0..1439`). */
export function parseSqlTimeToMinutes(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const m = raw.trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (!Number.isInteger(hh) || !Number.isInteger(mm) || mm < 0 || mm > 59) return null;
  if (hh === 24 && mm === 0) return 0;
  if (hh < 0 || hh > 23) return null;
  return hh * 60 + mm;
}

function parseSingleClockToken(
  hourRaw: string,
  minRaw: string | undefined,
  meridiemRaw: string | undefined,
): number | null {
  const hh = Number(hourRaw);
  const mm = minRaw !== undefined ? Number(minRaw) : 0;
  if (!Number.isInteger(hh) || !Number.isInteger(mm) || mm < 0 || mm > 59) return null;

  const mer = meridiemRaw?.toUpperCase().replace(/\./g, '') ?? '';
  if (mer === 'MN') {
    return hh === 12 ? mm : null;
  }
  if (mer === 'NN') {
    return hh === 12 ? 12 * 60 + mm : null;
  }
  if (mer === 'AM' || mer === 'PM') {
    if (hh < 1 || hh > 12) return null;
    const h24 = mer === 'AM' ? (hh === 12 ? 0 : hh) : (hh === 12 ? 12 : hh + 12);
    return h24 * 60 + mm;
  }
  // 24-hour clock token (must have minutes or be 00..24)
  if (hh === 24 && mm === 0) return 0;
  if (hh < 0 || hh > 23) return null;
  return hh * 60 + mm;
}

/**
 * Parses a shift time range from free-text `description` or `code`, such as:
 * - `"10PM-7AM"`, `"10:00 PM – 7:00 AM"`, `"22:00 - 07:00"`
 * - `"12MN-8AM"`, `"12:00 AM to 8:00 AM"`, `"00:00–08:00"`
 * - `"8am-5pm"`, `"6:30 AM - 2:30 PM"`
 */
export function parseShiftTimesFromText(
  ...texts: Array<string | null | undefined>
): { startMinutes: number; endMinutes: number } | null {
  const rangeRe =
    /(?:^|[\s([,/])(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?|mn|nn)?\s*(?:-|–|—|to)\s*(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?|mn|nn)?(?=$|[\s)\],/;])/i;

  for (const raw of texts) {
    if (!raw || !raw.trim()) continue;
    const m = raw.match(rangeRe);
    if (!m) continue;
    const [, h1, min1, mer1, h2, min2, mer2] = m;

    // Require at least one meridiem OR explicit `:MM` on both sides so we never confuse
    // unrelated numbers like "Shift 1-2" or "Phase 2-3" with clock hours.
    const hasMeridiem = Boolean(mer1 || mer2);
    const hasBothMinutes = min1 !== undefined && min2 !== undefined;
    if (!hasMeridiem && !hasBothMinutes) continue;

    // If only end has AM/PM (e.g. "8-5PM"), avoid guessing wrong unless clearly unambiguous;
    // when both have meridiems or explicit 24h `:MM`, parse directly.
    if (!mer1 && mer2 && min1 === undefined) continue;

    const startMinutes = parseSingleClockToken(h1, min1, mer1);
    const endMinutes = parseSingleClockToken(h2, min2, mer2);
    if (startMinutes === null || endMinutes === null) continue;
    if (startMinutes === endMinutes) continue;
    return { startMinutes, endMinutes };
  }
  return null;
}

/**
 * Resolves a shift's start/end times from DB `start_time`/`end_time` columns first,
 * falling back to parsing `description` and `code` (e.g. `"10PM-7AM"`).
 */
export function resolveShiftScheduleTimes(
  shift: ShiftTypeWindowInput | null | undefined,
): ResolvedShiftScheduleTimes | null {
  if (!shift || shift.is_off) return null;

  const colStart = parseSqlTimeToMinutes(shift.start_time);
  const colEnd = parseSqlTimeToMinutes(shift.end_time);
  if (colStart !== null && colEnd !== null && colStart !== colEnd) {
    const startLabel12 = formatMinutes12(colStart);
    const endLabel12 = formatMinutes12(colEnd);
    return {
      startMinutes: colStart,
      endMinutes: colEnd,
      crossesMidnight: colEnd <= colStart,
      startLabel12,
      endLabel12,
      timeRangeLabel: `${startLabel12} – ${endLabel12}`,
      source: 'columns',
    };
  }

  const parsed = parseShiftTimesFromText(shift.description, shift.code);
  if (!parsed) return null;

  const startLabel12 = formatMinutes12(parsed.startMinutes);
  const endLabel12 = formatMinutes12(parsed.endMinutes);
  return {
    startMinutes: parsed.startMinutes,
    endMinutes: parsed.endMinutes,
    crossesMidnight: parsed.endMinutes <= parsed.startMinutes,
    startLabel12,
    endLabel12,
    timeRangeLabel: `${startLabel12} – ${endLabel12}`,
    source: 'description',
  };
}

/** Converts a Manila YYYY-MM-DD date + offset minutes (can be negative or >= 1440) to UTC epoch ms. */
