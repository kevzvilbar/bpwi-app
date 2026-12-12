/**
 * Types, shift grace math, status labels, and validated deep-link helpers for
 * Accomplishment Report (BPEMS-F-002) compliance monitoring.
 *
 * Intentionally zero `@/` imports so Node's native test runner executes it directly.
 */

export const POST_SHIFT_GRACE_MINUTES = 90;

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
  start_time?: string | null;
  end_time?: string | null;
  is_off?: boolean | null;
}

export interface ComplianceAssignmentInput {
  operator_id: string;
  schedule_date: string;
  shift_type_id?: string | null;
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

/**
 * Evaluates whether the 90-minute post-shift grace window has elapsed in Asia/Manila wall-clock time.
 * Overnight shifts (`end_time <= start_time`) naturally roll their shift end to `date + 1 day`.
 * Unscheduled/ad-hoc logs default to midnight (`date + 1 day` 00:00 + 90m = 01:30 next morning).
 */
export function isPostShiftGraceElapsed(opts: {
  date: string;
  shift?: ComplianceShiftInput | null;
  nowManilaDate: string;
  nowManilaMinutes: number;
  graceMinutes?: number;
}): boolean {
  const grace = opts.graceMinutes ?? POST_SHIFT_GRACE_MINUTES;
  const startMin = opts.shift && !opts.shift.is_off ? parseClockMinutes(opts.shift.start_time) : null;
  const endMin = opts.shift && !opts.shift.is_off ? parseClockMinutes(opts.shift.end_time) : null;

  let shiftEndAbsMin: number;
  const dayStartMin = isoDateToEpochMinutes(opts.date);
  if (startMin !== null && endMin !== null) {
    shiftEndAbsMin = endMin > startMin ? dayStartMin + endMin : dayStartMin + 1440 + endMin;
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
