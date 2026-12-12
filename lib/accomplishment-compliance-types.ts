/**
 * Types, shift-window operating-date attribution, grace-window math, status labels,
 * and validated deep-link helpers for Accomplishment Report (BPEMS-F-002) compliance.
 *
 * Intentionally zero `@/` imports so Node's native test runner executes it directly.
 */

import {
  buildShiftReportWindow,
  EARLY_IN_GRACE_MINUTES,
  LATE_OUT_GRACE_MINUTES,
  POST_SHIFT_AUTO_SELECT_MINUTES,
  resolveShiftScheduleTimes,
  type ShiftReportWindow,
} from './accomplishment-shift-window.ts';

export const POST_SHIFT_GRACE_MINUTES = LATE_OUT_GRACE_MINUTES;
export const EARLY_SHIFT_GRACE_MINUTES = EARLY_IN_GRACE_MINUTES;

const MINUTE_MS = 60_000;
const REST_DAY_EARLY_SPILLOVER_MINUTES = 120;
const REST_DAY_EXPLICIT_SHIFT_EARLY_MINUTES = 180;
const REST_DAY_EXPLICIT_SHIFT_LATE_MINUTES = 240;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export type AccomplishmentComplianceStatus =
  | 'checked'
  | 'submitted'
  | 'returned'
  | 'draft'
  | 'missing_overdue'
  | 'in_grace';

export interface ComplianceActivityInput {
  id: string;
  activity_date: string;
  logged_by?: string | null;
  lead_operator_id?: string | null;
  is_sample?: boolean | null;
  shift_type_id?: string | null;
  started_at?: string | null;
  completed_at?: string | null;
  created_at?: string | null;
}

export interface ComplianceReportEntryRef {
  source_activity_id?: string | null;
}

export interface ComplianceReportInput {
  id: string;
  report_date: string;
  shift_type_id?: string | null;
  operator_id?: string | null;
  submitted_by?: string | null;
  status: 'draft' | 'submitted' | 'checked' | 'returned';
  head_remarks?: string | null;
  submitted_at?: string | null;
  checked_at?: string | null;
  prepared_by_name?: string | null;
  is_sample?: boolean | null;
  entries?: readonly ComplianceReportEntryRef[] | null;
}

export interface ComplianceOperatorInput {
  id: string;
  full_name: string;
  position?: string | null;
}

export interface ComplianceUserLinkInput {
  id: string;
  operator_id?: string | null;
  full_name?: string | null;
  is_active?: boolean | null;
}

export interface ComplianceShiftInput {
  id: string;
  code: string;
  description?: string | null;
  start_time?: string | null;
  end_time?: string | null;
  is_off?: boolean | null;
}

export interface ComplianceAssignmentInput {
  operator_id: string;
  schedule_date: string;
  shift_type_id?: string | null;
  area_code_id?: string | null;
}

export interface DailyAccomplishmentCheckItem {
  key: string;
  operatorId: string | null;
  userId: string | null;
  name: string;
  position: string | null;
  date: string;
  shiftId: string | null;
  shiftCode: string | null;
  logCount: number;
  status: AccomplishmentComplianceStatus;
  reportId: string | null;
  reportHref: string | null;
  headRemarks: string | null;
  submittedAt: string | null;
  checkedAt: string | null;
  canNudge: boolean;
}

export interface DailyComplianceSummary {
  total: number;
  checked: number;
  pendingReview: number;
  returned: number;
  draft: number;
  missingOverdue: number;
  inGrace: number;
  needsAction: number;
}

export interface OperatorComplianceStats {
  loggedDays: number;
  submittedDays: number;
  checkedDays: number;
  pendingReviewDays: number;
  returnedDays: number;
  draftDays: number;
  missingOverdueDays: number;
  compliancePct: number | null;
  latestPendingReportId: string | null;
  latestReturnedReportId: string | null;
  latestCheckedReportId: string | null;
}

export interface KpiMatrixRow {
  operatorId: string;
  userId: string | null;
  name: string;
  position: string | null;
  cells: Record<string, DailyAccomplishmentCheckItem | null>;
  stats: OperatorComplianceStats;
}

export interface KpiAccomplishmentMatrix {
  dates: string[];
  rows: KpiMatrixRow[];
  statsByOperatorId: Map<string, OperatorComplianceStats>;
  summary: DailyComplianceSummary;
}

export function isValidUuid(value: string | null | undefined): value is string {
  return typeof value === 'string' && UUID_RE.test(value.trim());
}

export function isValidIsoDate(value: string | null | undefined): value is string {
  return typeof value === 'string' && ISO_DATE_RE.test(value.trim());
}

export function parseClockMinutes(clock: string | null | undefined): number | null {
  if (!clock) return null;
  const m = clock.trim().match(/^(\d{1,2}):(\d{2})/);
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (!Number.isFinite(hh) || !Number.isFinite(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) {
    return null;
  }
  return hh * 60 + mm;
}

function isoDateToEpochMinutes(ymd: string): number {
  const [y, m, d] = ymd.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 60_000);
}

export function addIsoDateDays(ymd: string, delta: number): string {
  const dt = new Date(`${ymd}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + delta);
  return dt.toISOString().slice(0, 10);
}

const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000;

export function resolveComplianceEventMs(
  act: Pick<ComplianceActivityInput, 'activity_date' | 'started_at' | 'completed_at' | 'created_at'>,
): number {
  for (const iso of [act.started_at, act.completed_at]) {
    if (!iso) continue;
    const ms = Date.parse(iso);
    if (Number.isFinite(ms)) return ms;
  }
  if (act.created_at) {
    const ms = Date.parse(act.created_at);
    if (Number.isFinite(ms)) {
      const createdManilaDate = new Date(ms + MANILA_OFFSET_MS).toISOString().slice(0, 10);
      if (createdManilaDate === act.activity_date) return ms;
    }
  }
  return Number.NaN;
}

function distanceToCoreMs(ms: number, w: ShiftReportWindow): number {
  if (ms >= w.coreStartMs && ms <= w.coreEndMs) return 0;
  if (ms < w.coreStartMs) return w.coreStartMs - ms;
  return ms - w.coreEndMs;
}

/**
 * Attributes a real activity to its operating shift date (`YYYY-MM-DD`) rather than blindly using
 * calendar `activity_date`, matching BPEMS-F-002's 60-min early-in + 90-min late-out shift window
 * and handling overnight / extended duty spillover onto adjacent Rest Days.
 */
export function resolveActivityOperatingDate(opts: {
  activity: ComplianceActivityInput;
  operatorId: string | null;
  assignmentsByOpDate: ReadonlyMap<string, ComplianceAssignmentInput>;
  shiftsById: ReadonlyMap<string, ComplianceShiftInput>;
  nonWorkingAreaIds: ReadonlySet<string>;
  claimedReportDate?: string | null;
}): { date: string; matchedShiftId: string | null } {
  const { activity, operatorId, assignmentsByOpDate, shiftsById, nonWorkingAreaIds, claimedReportDate } = opts;

  if (claimedReportDate && isValidIsoDate(claimedReportDate)) {
    return { date: claimedReportDate, matchedShiftId: activity.shift_type_id ?? null };
  }

  const eventMs = resolveComplianceEventMs(activity);
  if (!operatorId || !Number.isFinite(eventMs) || !isValidIsoDate(activity.activity_date)) {
    return { date: activity.activity_date, matchedShiftId: activity.shift_type_id ?? null };
  }

  const dPrev = addIsoDateDays(activity.activity_date, -1);
  const dSame = activity.activity_date;
  const dNext = addIsoDateDays(activity.activity_date, 1);

  const getWorkingWindow = (ymd: string): ShiftReportWindow | null => {
    const asg = assignmentsByOpDate.get(`${operatorId}|${ymd}`);
    if (!asg?.shift_type_id) return null;
    if (asg.area_code_id && nonWorkingAreaIds.has(asg.area_code_id)) return null;
    const shift = shiftsById.get(asg.shift_type_id);
    if (!shift || shift.is_off) return null;
    const w = buildShiftReportWindow(ymd, shift, {
      earlyGraceMinutes: EARLY_IN_GRACE_MINUTES,
      lateGraceMinutes: LATE_OUT_GRACE_MINUTES,
    });
    return w.mode === 'shift_window' ? w : null;
  };

  const wPrev = getWorkingWindow(dPrev);
  const wSame = getWorkingWindow(dSame);
  const wNext = getWorkingWindow(dNext);

  const candidates = [wPrev, wSame, wNext].filter(
    (w): w is ShiftReportWindow => w !== null && eventMs >= w.windowStartMs && eventMs <= w.windowEndMs,
  );

  if (candidates.length > 0) {
    candidates.sort((a, b) => {
      const aMatch = activity.shift_type_id && a.shiftId === activity.shift_type_id ? 1 : 0;
      const bMatch = activity.shift_type_id && b.shiftId === activity.shift_type_id ? 1 : 0;
      if (aMatch !== bMatch) return bMatch - aMatch;
      const aDist = distanceToCoreMs(eventMs, a);
      const bDist = distanceToCoreMs(eventMs, b);
      if (aDist !== bDist) return aDist - bDist;
      return a.coreStartMs - b.coreStartMs;
    });
    return { date: candidates[0].reportDate, matchedShiftId: candidates[0].shiftId };
  }

  // Rest-day / off-day boundary spillover: when today has no working shift, attribute late post-shift
  // wrap-ups from yesterday's shift (up to 3h, or 4h with explicit shift tag) or early check-ins
  // for tomorrow's shift (up to 2h, or 3h with explicit shift tag) to that working shift.
  if (!wSame) {
    if (wPrev && eventMs >= wPrev.coreStartMs) {
      const maxLateMin =
        activity.shift_type_id && activity.shift_type_id === wPrev.shiftId
          ? REST_DAY_EXPLICIT_SHIFT_LATE_MINUTES
          : POST_SHIFT_AUTO_SELECT_MINUTES;
      if (eventMs <= wPrev.coreEndMs + maxLateMin * MINUTE_MS) {
        return { date: wPrev.reportDate, matchedShiftId: wPrev.shiftId };
      }
    }
    if (wNext && eventMs <= wNext.coreEndMs) {
      const maxEarlyMin =
        activity.shift_type_id && activity.shift_type_id === wNext.shiftId
          ? REST_DAY_EXPLICIT_SHIFT_EARLY_MINUTES
          : REST_DAY_EARLY_SPILLOVER_MINUTES;
      if (eventMs >= wNext.coreStartMs - maxEarlyMin * MINUTE_MS) {
        return { date: wNext.reportDate, matchedShiftId: wNext.shiftId };
      }
    }
  }

  return { date: activity.activity_date, matchedShiftId: activity.shift_type_id ?? null };
}

/**
 * Evaluates whether the 90-minute post-shift grace window has elapsed in Asia/Manila wall-clock time.
 * Uses `resolveShiftScheduleTimes()` so shifts with hours in `description`/`code` work identically
 * to shifts with explicit `start_time`/`end_time` columns.
 */
export function isPostShiftGraceElapsed(opts: {
  date: string;
  shift?: ComplianceShiftInput | null;
  nowManilaDate: string;
  nowManilaMinutes: number;
  graceMinutes?: number;
}): boolean {
  const grace = opts.graceMinutes ?? POST_SHIFT_GRACE_MINUTES;
  const resolved = resolveShiftScheduleTimes(opts.shift);

  let shiftEndAbsMin: number;
  const dayStartMin = isoDateToEpochMinutes(opts.date);
  if (resolved) {
    shiftEndAbsMin = resolved.crossesMidnight
      ? dayStartMin + 1440 + resolved.endMinutes
      : dayStartMin + resolved.endMinutes;
  } else {
    shiftEndAbsMin = dayStartMin + 1440;
  }

  const nowAbsMin = isoDateToEpochMinutes(opts.nowManilaDate) + opts.nowManilaMinutes;
  return nowAbsMin >= shiftEndAbsMin + grace;
}

export function buildInboxReportHref(reportId: string): string {
  return `/reports?tab=inbox&report=${encodeURIComponent(reportId.trim())}`;
}

export function buildMyReportHref(date: string, shiftId?: string | null): string {
  const params = new URLSearchParams({ tab: 'my', date: date.trim() });
  if (isValidUuid(shiftId)) params.set('shift', shiftId.trim());
  return `/reports?${params.toString()}`;
}

export function parseReportDeepLinkParams(sp: {
  tab?: string;
  report?: string;
  date?: string;
  shift?: string;
}): {
  tab: string | undefined;
  reportId: string | null;
  date: string | null;
  shiftId: string | null;
} {
  return {
    tab: typeof sp.tab === 'string' && sp.tab.trim() ? sp.tab.trim() : undefined,
    reportId: isValidUuid(sp.report) ? sp.report.trim() : null,
    date: isValidIsoDate(sp.date) ? sp.date.trim() : null,
    shiftId: isValidUuid(sp.shift) ? sp.shift.trim() : null,
  };
}

export function resolveDeepLinkInboxState(
  report: { status: string; assigned_head_id?: string | null },
  currentUserId: string,
  defaultScope: 'mine' | 'org',
): { inboxFilter: 'pending' | 'checked' | 'all'; inboxScope: 'mine' | 'org' } {
  const inboxFilter: 'pending' | 'checked' | 'all' =
    report.status === 'submitted' ? 'pending' : report.status === 'checked' ? 'checked' : 'all';
  const inboxScope: 'mine' | 'org' =
    defaultScope === 'mine' && report.assigned_head_id !== currentUserId ? 'org' : defaultScope;
  return { inboxFilter, inboxScope };
}

export function formatComplianceStatusLabel(status: AccomplishmentComplianceStatus): string {
  switch (status) {
    case 'checked':
      return 'Checked';
    case 'submitted':
      return 'Pending Review';
    case 'returned':
      return 'Returned';
    case 'draft':
      return 'Draft';
    case 'missing_overdue':
      return 'Missing';
    case 'in_grace':
      return 'In Grace';
  }
}

export function formatComplianceStatusShort(status: AccomplishmentComplianceStatus): string {
  switch (status) {
    case 'checked':
      return 'OK';
    case 'submitted':
      return 'REV';
    case 'returned':
      return 'RET';
    case 'draft':
      return 'DRF';
    case 'missing_overdue':
      return 'MIS';
    case 'in_grace':
      return 'GRC';
  }
}

export const REPORT_STATUS_RANK: Record<ComplianceReportInput['status'], number> = {
  checked: 4,
  submitted: 3,
  returned: 2,
  draft: 1,
};

export const DISPLAY_URGENCY_RANK: Record<AccomplishmentComplianceStatus, number> = {
  returned: 0,
  missing_overdue: 1,
  draft: 2,
  submitted: 3,
  in_grace: 4,
  checked: 5,
};

export function pickHigherPriorityReport(
  current: ComplianceReportInput | null,
  candidate: ComplianceReportInput,
): ComplianceReportInput {
  if (!current) return candidate;
  const curRank = REPORT_STATUS_RANK[current.status];
  const candRank = REPORT_STATUS_RANK[candidate.status];
  if (candRank !== curRank) return candRank > curRank ? candidate : current;
  const curTime = current.checked_at ?? current.submitted_at ?? '';
  const candTime = candidate.checked_at ?? candidate.submitted_at ?? '';
  return candTime >= curTime ? candidate : current;
}

export function summarizeDailyChecks(items: readonly DailyAccomplishmentCheckItem[]): DailyComplianceSummary {
  const s: DailyComplianceSummary = {
    total: items.length,
    checked: 0,
    pendingReview: 0,
    returned: 0,
    draft: 0,
    missingOverdue: 0,
    inGrace: 0,
    needsAction: 0,
  };
  for (const item of items) {
    if (item.status === 'checked') s.checked += 1;
    else if (item.status === 'submitted') s.pendingReview += 1;
    else if (item.status === 'returned') s.returned += 1;
    else if (item.status === 'draft') s.draft += 1;
    else if (item.status === 'missing_overdue') s.missingOverdue += 1;
    else if (item.status === 'in_grace') s.inGrace += 1;
  }
  s.needsAction = s.missingOverdue + s.draft + s.returned;
  return s;
}

export function toAreaSet(nonWorkingAreaIds?: ReadonlySet<string> | readonly string[]): ReadonlySet<string> {
  if (!nonWorkingAreaIds) return new Set<string>();
  return nonWorkingAreaIds instanceof Set ? nonWorkingAreaIds : new Set(nonWorkingAreaIds);
}

