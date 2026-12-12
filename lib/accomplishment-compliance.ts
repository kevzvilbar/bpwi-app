/**
 * Pure domain builders for Daily Accomplishment Report (BPEMS-F-002) compliance checks
 * and multi-day KPI Analytics matrices.
 *
 * Intentionally zero `@/` imports so Node's native test runner executes it directly.
 */

import {
  addIsoDateDays,
  buildInboxReportHref,
  isPostShiftGraceElapsed,
  type AccomplishmentComplianceStatus,
  type ComplianceActivityInput,
  type ComplianceAssignmentInput,
  type ComplianceOperatorInput,
  type ComplianceReportInput,
  type ComplianceShiftInput,
  type ComplianceUserLinkInput,
  type DailyAccomplishmentCheckItem,
  type DailyComplianceSummary,
  type KpiAccomplishmentMatrix,
  type KpiMatrixRow,
  type OperatorComplianceStats,
} from './accomplishment-compliance-types.ts';

export * from './accomplishment-compliance-types.ts';

const REPORT_STATUS_RANK: Record<ComplianceReportInput['status'], number> = {
  checked: 4,
  submitted: 3,
  returned: 2,
  draft: 1,
};

const DISPLAY_URGENCY_RANK: Record<AccomplishmentComplianceStatus, number> = {
  returned: 0,
  missing_overdue: 1,
  draft: 2,
  submitted: 3,
  in_grace: 4,
  checked: 5,
};

function pickHigherPriorityReport(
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

export function buildDailyAccomplishmentChecks(opts: {
  date: string;
  nowManilaDate: string;
  nowManilaMinutes: number;
  operators: readonly ComplianceOperatorInput[];
  userLinks: readonly ComplianceUserLinkInput[];
  shifts: readonly ComplianceShiftInput[];
  assignments: readonly ComplianceAssignmentInput[];
  activities: readonly ComplianceActivityInput[];
  reports: readonly ComplianceReportInput[];
}): { items: DailyAccomplishmentCheckItem[]; summary: DailyComplianceSummary } {
  const opById = new Map(opts.operators.map((o) => [o.id, o]));
  const shiftById = new Map(opts.shifts.map((s) => [s.id, s]));

  const activeUserByOpId = new Map<string, ComplianceUserLinkInput>();
  const userById = new Map<string, ComplianceUserLinkInput>();
  for (const u of opts.userLinks) {
    userById.set(u.id, u);
    if (u.operator_id && u.is_active !== false && !activeUserByOpId.has(u.operator_id)) {
      activeUserByOpId.set(u.operator_id, u);
    }
  }

  const assignmentByOp = new Map<string, ComplianceAssignmentInput>();
  for (const a of opts.assignments) {
    if (a.schedule_date === opts.date) {
      assignmentByOp.set(a.operator_id, a);
    }
  }

  type Bucket = {
    key: string;
    operatorId: string | null;
    userId: string | null;
    name: string;
    position: string | null;
    actIds: Set<string>;
    report: ComplianceReportInput | null;
    fallbackShiftId: string | null;
  };

  const buckets = new Map<string, Bucket>();

  const ensureBucket = (operatorId: string | null, userId: string | null, fallbackName?: string | null): Bucket | null => {
    const resolvedOpId = operatorId ?? (userId ? userById.get(userId)?.operator_id ?? null : null);
    const resolvedUser =
      (userId ? userById.get(userId) : undefined) ??
      (resolvedOpId ? activeUserByOpId.get(resolvedOpId) : undefined);
    const resolvedUserId = resolvedUser && resolvedUser.is_active !== false ? resolvedUser.id : null;
    const op = resolvedOpId ? opById.get(resolvedOpId) : undefined;
    const key = resolvedOpId ? `op:${resolvedOpId}` : resolvedUserId ? `user:${resolvedUserId}` : null;
    if (!key) return null;

    let b = buckets.get(key);
    if (!b) {
      b = {
        key,
        operatorId: resolvedOpId,
        userId: resolvedUserId,
        name: op?.full_name ?? resolvedUser?.full_name ?? fallbackName?.trim() ?? 'Staff',
        position: op?.position ?? null,
        actIds: new Set<string>(),
        report: null,
        fallbackShiftId: null,
      };
      buckets.set(key, b);
    } else if (!b.userId && resolvedUserId) {
      b.userId = resolvedUserId;
    }
    return b;
  };

  // Attribute strictly real (non-sample) logs to Lead Operator OR Logger (never crew-only).
  for (const act of opts.activities) {
    if (act.is_sample || act.activity_date !== opts.date) continue;
    const seenKeys = new Set<string>();

    if (act.lead_operator_id) {
      const b = ensureBucket(act.lead_operator_id, null);
      if (b) {
        b.actIds.add(act.id);
        if (!b.fallbackShiftId && act.shift_type_id) b.fallbackShiftId = act.shift_type_id;
        seenKeys.add(b.key);
      }
    }
    if (act.logged_by) {
      const b = ensureBucket(null, act.logged_by);
      if (b && !seenKeys.has(b.key)) {
        b.actIds.add(act.id);
        if (!b.fallbackShiftId && act.shift_type_id) b.fallbackShiftId = act.shift_type_id;
      }
    }
  }

  // Attach non-sample reports for this date (also surface submitted/checked/returned reports even with 0 activities).
  for (const rep of opts.reports) {
    if (rep.is_sample || rep.report_date !== opts.date) continue;
    const resolvedOpId = rep.operator_id ?? (rep.submitted_by ? userById.get(rep.submitted_by)?.operator_id ?? null : null);
    const key = resolvedOpId ? `op:${resolvedOpId}` : rep.submitted_by ? `user:${rep.submitted_by}` : null;
    if (!key) continue;
    const existing = buckets.get(key);
    const shouldIncludeWithoutLogs = rep.status !== 'draft';
    const b = existing ?? (shouldIncludeWithoutLogs ? ensureBucket(rep.operator_id ?? null, rep.submitted_by ?? null, rep.prepared_by_name) : null);
    if (!b) continue;
    b.report = pickHigherPriorityReport(b.report, rep);
  }

  const items: DailyAccomplishmentCheckItem[] = [];
  for (const b of buckets.values()) {
    const asgShiftId = b.operatorId ? assignmentByOp.get(b.operatorId)?.shift_type_id ?? null : null;
    const shiftId = b.report?.shift_type_id ?? asgShiftId ?? b.fallbackShiftId ?? null;
    const shift = shiftId ? shiftById.get(shiftId) ?? null : null;
    const graceElapsed = isPostShiftGraceElapsed({
      date: opts.date,
      shift,
      nowManilaDate: opts.nowManilaDate,
      nowManilaMinutes: opts.nowManilaMinutes,
    });

    let status: AccomplishmentComplianceStatus;
    if (b.report) {
      status = b.report.status;
    } else {
      status = graceElapsed ? 'missing_overdue' : 'in_grace';
    }

    const linkableReport =
      b.report && (b.report.status === 'checked' || b.report.status === 'submitted' || b.report.status === 'returned')
        ? b.report
        : null;

    const canNudge = Boolean(
      b.userId && (status === 'missing_overdue' || status === 'draft' || status === 'returned'),
    );

    items.push({
      key: b.key,
      operatorId: b.operatorId,
      userId: b.userId,
      name: b.name,
      position: b.position,
      date: opts.date,
      shiftId,
      shiftCode: shift && !shift.is_off ? shift.code : null,
      logCount: b.actIds.size,
      status,
      reportId: b.report?.id ?? null,
      reportHref: linkableReport ? buildInboxReportHref(linkableReport.id) : null,
      headRemarks: b.report?.head_remarks ?? null,
      submittedAt: b.report?.submitted_at ?? null,
      checkedAt: b.report?.checked_at ?? null,
      canNudge,
    });
  }

  items.sort(
    (a, b) =>
      DISPLAY_URGENCY_RANK[a.status] - DISPLAY_URGENCY_RANK[b.status] ||
      a.name.localeCompare(b.name),
  );

  return { items, summary: summarizeDailyChecks(items) };
}

export function buildKpiAccomplishmentMatrix(opts: {
  startDate: string;
  anchorDate: string;
  matrixDays?: number;
  nowManilaDate: string;
  nowManilaMinutes: number;
  operators: readonly ComplianceOperatorInput[];
  userLinks: readonly ComplianceUserLinkInput[];
  shifts: readonly ComplianceShiftInput[];
  assignments: readonly ComplianceAssignmentInput[];
  activities: readonly ComplianceActivityInput[];
  reports: readonly ComplianceReportInput[];
}): KpiAccomplishmentMatrix {
  const matrixLen = Math.max(1, opts.matrixDays ?? 7);
  const dates: string[] = [];
  for (let i = matrixLen - 1; i >= 0; i -= 1) {
    const d = addIsoDateDays(opts.anchorDate, -i);
    if (d >= opts.startDate) dates.push(d);
  }

  const allDatesSet = new Set<string>(dates);
  const actsByDate = new Map<string, ComplianceActivityInput[]>();
  for (const a of opts.activities) {
    if (a.is_sample || a.activity_date < opts.startDate || a.activity_date > opts.anchorDate) continue;
    allDatesSet.add(a.activity_date);
    const list = actsByDate.get(a.activity_date) ?? [];
    list.push(a);
    actsByDate.set(a.activity_date, list);
  }

  const repsByDate = new Map<string, ComplianceReportInput[]>();
  for (const r of opts.reports) {
    if (r.is_sample || r.report_date < opts.startDate || r.report_date > opts.anchorDate) continue;
    allDatesSet.add(r.report_date);
    const list = repsByDate.get(r.report_date) ?? [];
    list.push(r);
    repsByDate.set(r.report_date, list);
  }

  const asgByDate = new Map<string, ComplianceAssignmentInput[]>();
  for (const a of opts.assignments) {
    if (a.schedule_date < opts.startDate || a.schedule_date > opts.anchorDate) continue;
    const list = asgByDate.get(a.schedule_date) ?? [];
    list.push(a);
    asgByDate.set(a.schedule_date, list);
  }

  const activeUserByOp = new Map<string, string>();
  for (const u of opts.userLinks) {
    if (u.operator_id && u.is_active !== false && !activeUserByOp.has(u.operator_id)) {
      activeUserByOp.set(u.operator_id, u.id);
    }
  }

  const statsByOperatorId = new Map<string, OperatorComplianceStats>();
  const emptyStats = (): OperatorComplianceStats => ({
    loggedDays: 0,
    submittedDays: 0,
    checkedDays: 0,
    pendingReviewDays: 0,
    returnedDays: 0,
    draftDays: 0,
    missingOverdueDays: 0,
    compliancePct: null,
    latestPendingReportId: null,
    latestReturnedReportId: null,
    latestCheckedReportId: null,
  });

  for (const op of opts.operators) {
    statsByOperatorId.set(op.id, emptyStats());
  }

  const matrixCellsByOp = new Map<string, Record<string, DailyAccomplishmentCheckItem | null>>();
  const matrixDateSet = new Set(dates);
  const allMatrixItems: DailyAccomplishmentCheckItem[] = [];

  const sortedAllDates = Array.from(allDatesSet).sort();
  for (const d of sortedAllDates) {
    const { items } = buildDailyAccomplishmentChecks({
      date: d,
      nowManilaDate: opts.nowManilaDate,
      nowManilaMinutes: opts.nowManilaMinutes,
      operators: opts.operators,
      userLinks: opts.userLinks,
      shifts: opts.shifts,
      assignments: asgByDate.get(d) ?? [],
      activities: actsByDate.get(d) ?? [],
      reports: repsByDate.get(d) ?? [],
    });

    for (const item of items) {
      if (!item.operatorId) continue;
      const st = statsByOperatorId.get(item.operatorId) ?? emptyStats();
      statsByOperatorId.set(item.operatorId, st);

      const countsTowardsCompliance = item.logCount > 0 || item.status === 'checked' || item.status === 'submitted';
      if (countsTowardsCompliance && item.status !== 'in_grace') {
        st.loggedDays += 1;
        if (item.status === 'checked') {
          st.submittedDays += 1;
          st.checkedDays += 1;
          if (item.reportId) st.latestCheckedReportId = item.reportId;
        } else if (item.status === 'submitted') {
          st.submittedDays += 1;
          st.pendingReviewDays += 1;
          if (item.reportId) st.latestPendingReportId = item.reportId;
        } else if (item.status === 'returned') {
          st.returnedDays += 1;
          if (item.reportId) st.latestReturnedReportId = item.reportId;
        } else if (item.status === 'draft') {
          st.draftDays += 1;
        } else if (item.status === 'missing_overdue') {
          st.missingOverdueDays += 1;
        }
      } else if (item.status === 'checked' && item.reportId) {
        st.latestCheckedReportId = item.reportId;
      } else if (item.status === 'submitted' && item.reportId) {
        st.latestPendingReportId = item.reportId;
      } else if (item.status === 'returned' && item.reportId) {
        st.latestReturnedReportId = item.reportId;
      }

      if (matrixDateSet.has(d)) {
        const rec = matrixCellsByOp.get(item.operatorId) ?? {};
        rec[d] = item;
        matrixCellsByOp.set(item.operatorId, rec);
        allMatrixItems.push(item);
      }
    }
  }

  for (const st of statsByOperatorId.values()) {
    st.compliancePct = st.loggedDays > 0 ? Math.round((st.submittedDays / st.loggedDays) * 100) : null;
  }

  const rows: KpiMatrixRow[] = [];
  for (const op of opts.operators) {
    const cells = matrixCellsByOp.get(op.id);
    if (!cells) continue;
    const hasAnyCell = dates.some((d) => Boolean(cells[d]));
    if (!hasAnyCell) continue;
    rows.push({
      operatorId: op.id,
      userId: activeUserByOp.get(op.id) ?? null,
      name: op.full_name,
      position: op.position ?? null,
      cells,
      stats: statsByOperatorId.get(op.id) ?? emptyStats(),
    });
  }

  rows.sort((a, b) => {
    const aIssues = a.stats.returnedDays + a.stats.missingOverdueDays + a.stats.draftDays + a.stats.pendingReviewDays;
    const bIssues = b.stats.returnedDays + b.stats.missingOverdueDays + b.stats.draftDays + b.stats.pendingReviewDays;
    return bIssues - aIssues || a.name.localeCompare(b.name);
  });

  return {
    dates,
    rows,
    statsByOperatorId,
    summary: summarizeDailyChecks(allMatrixItems),
  };
}
