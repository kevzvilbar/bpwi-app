/**
 * Pure domain logic for shift-window grouping in BPEMS-F-002 Daily Accomplishment Reports.
 *
 * Solves two overnight / boundary splitting issues without mutating `daily_activities.activity_date`:
 * 1. Overnight shifts (e.g. 10:00 PM – 7:00 AM): groups pre-midnight (Day D) and post-midnight
 *    (Day D+1) activities into one shift report anchored to Day D.
 * 2. Early time-in before midnight (e.g. 11:40 PM – 11:50 PM before a 12:00 AM – 8:00 AM shift):
 *    applies a 60-minute early-in and 90-minute late-out grace buffer so pre-shift and wrap-up
 *    activities belong to the intended shift rather than creating a stray report on the prior day.
 *
 * Intentionally free of `@/` path-alias imports so `tsx --test` runs directly.
 */

import { addIsoDays } from './date.ts';
import type { AccomplishmentReportRow, PaviaDailyReadingForReport } from './accomplishment-form.ts';
import type { DailyActivityRow } from './activities/types.ts';

/** Minutes before scheduled shift start included in the shift window (e.g. 11:40 PM for a 12:00 AM shift). */
export const EARLY_IN_GRACE_MINUTES = 60;

/** Minutes after scheduled shift end included in the shift window for wrap-up / overtime logs. */
export const LATE_OUT_GRACE_MINUTES = 90;

/** Minutes after an overnight shift ends during which opening "My Shift Report" auto-selects that just-finished shift. */
export const POST_SHIFT_AUTO_SELECT_MINUTES = 180;

const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;
const DAY_MINUTES = 24 * 60;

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
export function manilaDateMinutesToMs(ymd: string, minutesFromMidnight: number): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return Number.NaN;
  const utcMidnight = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  // Manila 00:00 is UTC midnight minus 8 hours.
  return utcMidnight - MANILA_OFFSET_MS + minutesFromMidnight * MINUTE_MS;
}

/** Converts a UTC epoch ms timestamp into its Manila calendar date `YYYY-MM-DD`. */
export function msToManilaDate(ms: number): string {
  return new Date(ms + MANILA_OFFSET_MS).toISOString().slice(0, 10);
}

function enumerateIsoDates(fromYmd: string, toYmd: string): string[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fromYmd) || !/^\d{4}-\d{2}-\d{2}$/.test(toYmd)) {
    return fromYmd ? [fromYmd] : [];
  }
  if (fromYmd > toYmd) return [fromYmd];
  const out: string[] = [];
  let cur = fromYmd;
  for (let i = 0; i < 5; i += 1) {
    out.push(cur);
    if (cur === toYmd) break;
    cur = addIsoDays(cur, 1);
  }
  return out;
}

/**
 * Builds the Manila time window and candidate `activity_date` list for an Accomplishment Report.
 * - When a shift has valid times (from columns or description), includes 60m early-in + 90m late-out.
 * - When no shift is selected (or shift has no parseable times), falls back to exact calendar day.
 */
export function buildShiftReportWindow(
  reportDate: string,
  shift: ShiftTypeWindowInput | null | undefined,
  opts?: {
    earlyGraceMinutes?: number;
    lateGraceMinutes?: number;
  },
): ShiftReportWindow {
  const earlyGrace = opts?.earlyGraceMinutes ?? EARLY_IN_GRACE_MINUTES;
  const lateGrace = opts?.lateGraceMinutes ?? LATE_OUT_GRACE_MINUTES;
  const times = resolveShiftScheduleTimes(shift);

  if (!shift || !times) {
    const dayStartMs = manilaDateMinutesToMs(reportDate, 0);
    const dayEndMs = manilaDateMinutesToMs(reportDate, DAY_MINUTES) - 1;
    return {
      mode: 'calendar_day',
      reportDate,
      endDate: reportDate,
      isOvernight: false,
      shiftId: shift?.id ?? null,
      shiftCode: shift?.code ?? null,
      scheduleTimes: null,
      coreStartMs: dayStartMs,
      coreEndMs: dayEndMs,
      windowStartMs: dayStartMs,
      windowEndMs: dayEndMs,
      queryDates: [reportDate],
      earlyGraceMinutes: 0,
      lateGraceMinutes: 0,
    };
  }

  const endDate = times.crossesMidnight ? addIsoDays(reportDate, 1) : reportDate;
  const coreStartMs = manilaDateMinutesToMs(reportDate, times.startMinutes);
  const coreEndMs = manilaDateMinutesToMs(endDate, times.endMinutes);
  const windowStartMs = coreStartMs - earlyGrace * MINUTE_MS;
  const windowEndMs = coreEndMs + lateGrace * MINUTE_MS;

  const firstDate = msToManilaDate(windowStartMs);
  const lastDate = msToManilaDate(windowEndMs);

  return {
    mode: 'shift_window',
    reportDate,
    endDate,
    isOvernight: times.crossesMidnight,
    shiftId: shift.id,
    shiftCode: shift.code,
    scheduleTimes: times,
    coreStartMs,
    coreEndMs,
    windowStartMs,
    windowEndMs,
    queryDates: enumerateIsoDates(firstDate, lastDate),
    earlyGraceMinutes: earlyGrace,
    lateGraceMinutes: lateGrace,
  };
}

/**
 * Resolves the best default `(reportDate, shiftTypeId)` when an operator opens "My Shift Report":
 * 1. If yesterday's scheduled shift crossed midnight and the current Manila time is still within
 *    the overnight shift or within 3 hours after it ended (and today's shift has not started yet),
 *    auto-select yesterday's overnight shift.
 * 2. If tomorrow's scheduled shift starts right after midnight (e.g. 12:00 AM – 8:00 AM) and
 *    current Manila time is already inside its early-in window (e.g. 11:40 PM), auto-select tomorrow's shift.
 * 3. Otherwise, if today has a working shift on the roster, auto-select today + that shift.
 * 4. Fallback: today + empty shift (calendar day).
 */
export function resolveDefaultReportTarget(opts: {
  today: string;
  nowMinutes: number;
  assignments: readonly OperatorShiftAssignmentInput[];
  shiftsById: ReadonlyMap<string, ShiftTypeWindowInput>;
}): {
  reportDate: string;
  shiftTypeId: string;
  autoDetectedReason: string | null;
} {
  const { today, nowMinutes, assignments, shiftsById } = opts;
  const yesterday = addIsoDays(today, -1);
  const tomorrow = addIsoDays(today, 1);

  const byDate = new Map<string, OperatorShiftAssignmentInput>();
  for (const a of assignments) {
    if (a.schedule_date) byDate.set(a.schedule_date, a);
  }

  const yestAsg = byDate.get(yesterday);
  const yestShift = yestAsg?.shift_type_id ? shiftsById.get(yestAsg.shift_type_id) : undefined;
  const yestTimes = resolveShiftScheduleTimes(yestShift);

  const todayAsg = byDate.get(today);
  const todayShift = todayAsg?.shift_type_id ? shiftsById.get(todayAsg.shift_type_id) : undefined;
  const todayTimes = resolveShiftScheduleTimes(todayShift);

  const tmrwAsg = byDate.get(tomorrow);
  const tmrwShift = tmrwAsg?.shift_type_id ? shiftsById.get(tmrwAsg.shift_type_id) : undefined;
  const tmrwTimes = resolveShiftScheduleTimes(tmrwShift);

  // 1. Just finished or still on yesterday's overnight shift
  if (yestShift && yestTimes?.crossesMidnight) {
    const cutoff = yestTimes.endMinutes + POST_SHIFT_AUTO_SELECT_MINUTES;
    const todayAlreadyStarted =
      todayShift &&
      todayTimes &&
      !todayTimes.crossesMidnight &&
      nowMinutes >= Math.max(0, todayTimes.startMinutes - EARLY_IN_GRACE_MINUTES);
    const todayIsSameOvernight =
      todayShift &&
      todayTimes?.crossesMidnight &&
      nowMinutes >= Math.max(0, todayTimes.startMinutes - EARLY_IN_GRACE_MINUTES);

    if (nowMinutes <= cutoff && !todayAlreadyStarted && !todayIsSameOvernight) {
      return {
        reportDate: yesterday,
        shiftTypeId: yestShift.id,
        autoDetectedReason: `Auto-selected your overnight shift (${yestShift.code} · ${yestTimes.timeRangeLabel})`,
      };
    }
  }

  // 2. Early time-in late at night for tomorrow's midnight-start shift (e.g. 11:30 PM before 12:00 AM–8:00 AM)
  if (tmrwShift && tmrwTimes && tmrwTimes.startMinutes < EARLY_IN_GRACE_MINUTES) {
    const earlyThreshold = DAY_MINUTES - (EARLY_IN_GRACE_MINUTES - tmrwTimes.startMinutes);
    const todayStillActive =
      todayShift &&
      todayTimes &&
      (todayTimes.crossesMidnight
        ? nowMinutes >= todayTimes.startMinutes - EARLY_IN_GRACE_MINUTES
        : nowMinutes <= todayTimes.endMinutes + LATE_OUT_GRACE_MINUTES);
    if (nowMinutes >= earlyThreshold && !todayStillActive) {
      return {
        reportDate: tomorrow,
        shiftTypeId: tmrwShift.id,
        autoDetectedReason: `Auto-selected your upcoming shift (${tmrwShift.code} · ${tmrwTimes.timeRangeLabel})`,
      };
    }
  }

  // 3. Today's scheduled working shift
  if (todayShift && !todayShift.is_off) {
    return {
      reportDate: today,
      shiftTypeId: todayShift.id,
      autoDetectedReason: todayTimes
        ? `Scheduled shift: ${todayShift.code} (${todayTimes.timeRangeLabel})`
        : `Scheduled shift: ${todayShift.code}`,
    };
  }

  return { reportDate: today, shiftTypeId: '', autoDetectedReason: null };
}

/** Computes UTC epoch ms for an activity's primary timestamp (`started_at`, fallback `completed_at`, fallback date noon). */
export function resolveActivityEventMs(a: Pick<DailyActivityRow, 'started_at' | 'completed_at' | 'activity_date'>): number {
  for (const iso of [a.started_at, a.completed_at]) {
    if (!iso) continue;
    const ms = Date.parse(iso);
    if (Number.isFinite(ms)) return ms;
  }
  if (a.activity_date) {
    return manilaDateMinutesToMs(a.activity_date, 12 * 60);
  }
  return Number.NaN;
}

/** Computes UTC epoch ms for a Pavia Plant daily reading (`reading_date` + `reading_time`, fallback `created_at`). */
export function resolvePaviaReadingEventMs(r: Pick<PaviaDailyReadingForReport, 'reading_date' | 'reading_time' | 'created_at'>): number {
  const mins = parseSqlTimeToMinutes(r.reading_time);
  if (mins !== null && /^\d{4}-\d{2}-\d{2}$/.test(r.reading_date)) {
    return manilaDateMinutesToMs(r.reading_date, mins);
  }
  if (r.created_at) {
    const ms = Date.parse(r.created_at);
    if (Number.isFinite(ms)) return ms;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(r.reading_date)) {
    return manilaDateMinutesToMs(r.reading_date, 8 * 60);
  }
  return Number.NaN;
}

function distanceToCoreMs(ms: number, w: ShiftReportWindow): number {
  if (ms >= w.coreStartMs && ms <= w.coreEndMs) return 0;
  if (ms < w.coreStartMs) return w.coreStartMs - ms;
  return ms - w.coreEndMs;
}

function belongsToWindowOverAdjacent(
  eventMs: number,
  eventShiftTypeId: string | null | undefined,
  target: ShiftReportWindow,
  adjacentWindows: readonly ShiftReportWindow[],
): boolean {
  if (!Number.isFinite(eventMs)) return false;
  if (eventMs < target.windowStartMs || eventMs > target.windowEndMs) return false;

  const targetDist = distanceToCoreMs(eventMs, target);

  for (const adj of adjacentWindows) {
    if (adj.mode !== 'shift_window') continue;
    if (adj.reportDate === target.reportDate && adj.shiftId === target.shiftId) continue;
    if (eventMs < adj.windowStartMs || eventMs > adj.windowEndMs) continue;

    const adjDist = distanceToCoreMs(eventMs, adj);

    // 1. Explicit shift_type_id match breaks ties when the event lies inside an adjacent window too.
    if (eventShiftTypeId && adj.shiftId && eventShiftTypeId === adj.shiftId && eventShiftTypeId !== target.shiftId) {
      return false;
    }
    if (eventShiftTypeId && target.shiftId && eventShiftTypeId === target.shiftId && eventShiftTypeId !== adj.shiftId) {
      continue;
    }

    // 2. Otherwise, snap to whichever shift's core hours are strictly closer.
    if (adjDist < targetDist) {
      return false;
    }
    // Exact equidistant tie: prefer the earlier-starting shift deterministically.
    if (adjDist === targetDist && adj.coreStartMs < target.coreStartMs) {
      return false;
    }
  }

  return true;
}

/**
 * Collects all `source_activity_id` values already claimed by OTHER non-sample accomplishment reports
 * for the same operator/submitter so an activity is never duplicated across two shift reports.
 */
export function collectClaimedSourceIds(opts: {
  reports: readonly AccomplishmentReportRow[];
  excludeReportId?: string | null;
  userId?: string | null;
  operatorId?: string | null;
}): Set<string> {
  const claimed = new Set<string>();
  for (const r of opts.reports) {
    if (r.is_sample) continue;
    if (opts.excludeReportId && r.id === opts.excludeReportId) continue;
    const samePerson =
      (opts.operatorId && r.operator_id === opts.operatorId) ||
      (opts.userId && r.submitted_by === opts.userId);
    if (!samePerson) continue;
    for (const entry of r.entries ?? []) {
      if (entry.source_activity_id) claimed.add(entry.source_activity_id);
    }
  }
  return claimed;
}

/**
 * Builds adjacent scheduled shift windows (day-1, day, day+1) for tie-breaking grace-buffer overlaps.
 */
export function buildAdjacentShiftWindows(opts: {
  reportDate: string;
  targetShiftId: string | null;
  assignments: readonly OperatorShiftAssignmentInput[];
  shiftsById: ReadonlyMap<string, ShiftTypeWindowInput>;
}): ShiftReportWindow[] {
  const validDates = new Set([
    addIsoDays(opts.reportDate, -1),
    opts.reportDate,
    addIsoDays(opts.reportDate, 1),
  ]);
  const out: ShiftReportWindow[] = [];
  for (const a of opts.assignments) {
    if (!validDates.has(a.schedule_date) || !a.shift_type_id) continue;
    if (a.schedule_date === opts.reportDate && a.shift_type_id === opts.targetShiftId) continue;
    const sh = opts.shiftsById.get(a.shift_type_id);
    if (!sh || sh.is_off) continue;
    const w = buildShiftReportWindow(a.schedule_date, sh);
    if (w.mode === 'shift_window') out.push(w);
  }
  return out;
}

/**
 * Filters candidate `daily_activities` down to those belonging to `window`, preventing duplicates
 * via `claimedSourceIds` and adjacent-shift tie-breaking.
 */
export function filterActivitiesForShiftWindow<
  T extends Pick<DailyActivityRow, 'id' | 'activity_date' | 'started_at' | 'completed_at' | 'shift_type_id' | 'is_sample'>,
>(opts: {
  activities: readonly T[];
  window: ShiftReportWindow;
  claimedSourceIds?: ReadonlySet<string>;
  adjacentWindows?: readonly ShiftReportWindow[];
}): T[] {
  const claimed = opts.claimedSourceIds;
  const adjacent = opts.adjacentWindows ?? [];

  return opts.activities.filter((a) => {
    if (a.is_sample) return false;
    if (claimed?.has(a.id)) return false;

    if (opts.window.mode === 'calendar_day') {
      return a.activity_date === opts.window.reportDate;
    }

    const eventMs = resolveActivityEventMs(a);
    return belongsToWindowOverAdjacent(eventMs, a.shift_type_id, opts.window, adjacent);
  });
}

/**
 * Filters candidate `pavia_plant_daily_readings` down to those belonging to `window`.
 */
export function filterPaviaReadingsForShiftWindow<T extends PaviaDailyReadingForReport>(opts: {
  readings: readonly T[];
  window: ShiftReportWindow;
  claimedSourceIds?: ReadonlySet<string>;
  adjacentWindows?: readonly ShiftReportWindow[];
}): T[] {
  const claimed = opts.claimedSourceIds;
  const adjacent = opts.adjacentWindows ?? [];

  return opts.readings.filter((r) => {
    if (claimed?.has(`pavia-meter-${r.id}`)) return false;

    if (opts.window.mode === 'calendar_day') {
      return r.reading_date === opts.window.reportDate;
    }

    const eventMs = resolvePaviaReadingEventMs(r);
    return belongsToWindowOverAdjacent(eventMs, null, opts.window, adjacent);
  });
}

/**
 * Finds an existing saved report for `(reportDate, shiftTypeId)` for the given user/operator,
 * supporting two distinct shifts on the same calendar date without overwriting each other.
 */
export function findMatchingUserReport(
  reports: readonly AccomplishmentReportRow[],
  opts: {
    reportDate: string;
    shiftTypeId: string;
    userId: string;
    operatorId: string | null;
    isSample?: boolean;
  },
): AccomplishmentReportRow | null {
  const candidates = reports.filter(
    (r) =>
      r.report_date === opts.reportDate &&
      (opts.isSample === undefined || Boolean(r.is_sample) === opts.isSample) &&
      (r.submitted_by === opts.userId || (opts.operatorId && r.operator_id === opts.operatorId)),
  );
  if (!candidates.length) return null;

  const targetShift = opts.shiftTypeId || '';
  const exact = candidates.find((r) => (r.shift_type_id ?? '') === targetShift);
  if (exact) return exact;

  // Backward compatibility: if the user picked a shift and there is only a legacy shiftless report
  // on that date (no shift-tagged reports yet), reuse that legacy report instead of stranding it.
  if (targetShift) {
    const hasAnyShiftTagged = candidates.some((r) => Boolean(r.shift_type_id));
    if (!hasAnyShiftTagged) {
      return candidates.find((r) => !r.shift_type_id) ?? null;
    }
    return null;
  }

  // If no shift is selected in the UI, return the most recent report on that date.
  return candidates[0] ?? null;
}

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
