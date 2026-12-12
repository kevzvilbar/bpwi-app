/**
 * Pure domain builders for Daily Accomplishment Report (BPEMS-F-002) compliance checks
 * and multi-day KPI Analytics matrices with full shift-window attribution.
 *
 * Intentionally zero `@/` imports so Node's native test runner executes it directly.
 */

import {
  addIsoDateDays,
  buildInboxReportHref,
  DISPLAY_URGENCY_RANK,
  isPostShiftGraceElapsed,
  pickHigherPriorityReport,
  resolveActivityOperatingDate,
  summarizeDailyChecks,
  toAreaSet,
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

interface ComplianceIndexes {
  opById: Map<string, ComplianceOperatorInput>;
  shiftById: Map<string, ComplianceShiftInput>;
  userById: Map<string, ComplianceUserLinkInput>;
  activeUserByOpId: Map<string, ComplianceUserLinkInput>;
  assignmentsByOpDate: Map<string, ComplianceAssignmentInput>;
  nonWorkingAreaIds: ReadonlySet<string>;
  /** Key: `${personKey}|${sourceActivityId}` -> highest-priority report claiming that activity. */
  claimedReportByPersonAct: Map<string, ComplianceReportInput>;
}

function resolvePersonKey(
  operatorId: string | null | undefined,
  userId: string | null | undefined,
  userById: ReadonlyMap<string, ComplianceUserLinkInput>,
): { key: string | null; operatorId: string | null } {
  const resolvedOpId = operatorId ?? (userId ? userById.get(userId)?.operator_id ?? null : null);
  const key = resolvedOpId ? `op:${resolvedOpId}` : userId ? `user:${userId}` : null;
  return { key, operatorId: resolvedOpId };
}

function buildComplianceIndexes(opts: {
  operators: readonly ComplianceOperatorInput[];
  userLinks: readonly ComplianceUserLinkInput[];
  shifts: readonly ComplianceShiftInput[];
  assignments: readonly ComplianceAssignmentInput[];
  reports: readonly ComplianceReportInput[];
  nonWorkingAreaIds?: ReadonlySet<string> | readonly string[];
}): ComplianceIndexes {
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

  const assignmentsByOpDate = new Map<string, ComplianceAssignmentInput>();
  for (const a of opts.assignments) {
    assignmentsByOpDate.set(`${a.operator_id}|${a.schedule_date}`, a);
  }

  const claimedReportByPersonAct = new Map<string, ComplianceReportInput>();
  for (const rep of opts.reports) {
    if (rep.is_sample || !Array.isArray(rep.entries) || rep.entries.length === 0) continue;
    const { key } = resolvePersonKey(rep.operator_id, rep.submitted_by, userById);
    if (!key) continue;
    for (const entry of rep.entries) {
      const srcId = typeof entry?.source_activity_id === 'string' ? entry.source_activity_id.trim() : '';
      if (!srcId) continue;
      const claimKey = `${key}|${srcId}`;
      const existing = claimedReportByPersonAct.get(claimKey) ?? null;
      claimedReportByPersonAct.set(claimKey, pickHigherPriorityReport(existing, rep));
    }
  }

  return {
    opById,
    shiftById,
    userById,
    activeUserByOpId,
    assignmentsByOpDate,
    nonWorkingAreaIds: toAreaSet(opts.nonWorkingAreaIds),
    claimedReportByPersonAct,
  };
}

interface AttributedDayBucket {
  key: string;
  operatorId: string | null;
  userId: string | null;
  name: string;
  position: string | null;
  actIds: Set<string>;
  report: ComplianceReportInput | null;
  fallbackShiftId: string | null;
}

function buildBucketsByOperatingDate(opts: {
  indexes: ComplianceIndexes;
  activities: readonly ComplianceActivityInput[];
  reports: readonly ComplianceReportInput[];
  targetDate?: string;
}): Map<string, Map<string, AttributedDayBucket>> {
  const { indexes, activities, reports, targetDate } = opts;
  const byDate = new Map<string, Map<string, AttributedDayBucket>>();

  const ensureBucket = (
    ymd: string,
    operatorId: string | null,
    userId: string | null,
    fallbackName?: string | null,
  ): AttributedDayBucket | null => {
    if (targetDate && ymd !== targetDate) return null;
    const resolvedOpId = operatorId ?? (userId ? indexes.userById.get(userId)?.operator_id ?? null : null);
    const resolvedUser =
      (userId ? indexes.userById.get(userId) : undefined) ??
      (resolvedOpId ? indexes.activeUserByOpId.get(resolvedOpId) : undefined);
    const resolvedUserId = resolvedUser && resolvedUser.is_active !== false ? resolvedUser.id : null;
    const op = resolvedOpId ? indexes.opById.get(resolvedOpId) : undefined;
    const key = resolvedOpId ? `op:${resolvedOpId}` : resolvedUserId ? `user:${resolvedUserId}` : null;
    if (!key) return null;

    let dayMap = byDate.get(ymd);
    if (!dayMap) {
      dayMap = new Map<string, AttributedDayBucket>();
      byDate.set(ymd, dayMap);
    }

    let b = dayMap.get(key);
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
      dayMap.set(key, b);
    } else if (!b.userId && resolvedUserId) {
      b.userId = resolvedUserId;
    }
    return b;
  };

  const attributePersonActivity = (
    act: ComplianceActivityInput,
    operatorId: string | null,
    userId: string | null,
    seenPersonKeys: Set<string>,
  ) => {
    const resolved = resolvePersonKey(operatorId, userId, indexes.userById);
    if (!resolved.key || seenPersonKeys.has(resolved.key)) return;
    seenPersonKeys.add(resolved.key);

    const claimed = indexes.claimedReportByPersonAct.get(`${resolved.key}|${act.id}`);
    const opDate = resolveActivityOperatingDate({
      activity: act,
      operatorId: resolved.operatorId,
      assignmentsByOpDate: indexes.assignmentsByOpDate,
      shiftsById: indexes.shiftById,
      nonWorkingAreaIds: indexes.nonWorkingAreaIds,
      claimedReportDate: claimed?.report_date ?? null,
    });

    const b = ensureBucket(opDate.date, operatorId, userId);
    if (!b) return;
    b.actIds.add(act.id);
    if (!b.fallbackShiftId && (opDate.matchedShiftId || act.shift_type_id)) {
      b.fallbackShiftId = opDate.matchedShiftId ?? act.shift_type_id ?? null;
    }
  };

  // Attribute strictly real (non-sample) logs to Lead Operator OR Logger (never crew-only) on their operating shift date.
  for (const act of activities) {
    if (act.is_sample) continue;
    const seenPersonKeys = new Set<string>();
    if (act.lead_operator_id) {
      attributePersonActivity(act, act.lead_operator_id, null, seenPersonKeys);
    }
    if (act.logged_by) {
      attributePersonActivity(act, null, act.logged_by, seenPersonKeys);
    }
  }

  // Attach non-sample reports (also surface submitted/checked/returned reports even when 0 activities matched).
  for (const rep of reports) {
    if (rep.is_sample) continue;
    if (targetDate && rep.report_date !== targetDate) continue;
    const { key } = resolvePersonKey(rep.operator_id, rep.submitted_by, indexes.userById);
    if (!key) continue;
    const existing = byDate.get(rep.report_date)?.get(key);
    const shouldIncludeWithoutLogs = rep.status !== 'draft';
    const b =
      existing ??
      (shouldIncludeWithoutLogs
        ? ensureBucket(rep.report_date, rep.operator_id ?? null, rep.submitted_by ?? null, rep.prepared_by_name)
        : null);
    if (!b) continue;
    b.report = pickHigherPriorityReport(b.report, rep);
  }

  return byDate;
}

function finalizeDayItems(opts: {
  date: string;
  buckets: ReadonlyMap<string, AttributedDayBucket> | undefined;
  indexes: ComplianceIndexes;
  nowManilaDate: string;
  nowManilaMinutes: number;
}): DailyAccomplishmentCheckItem[] {
  if (!opts.buckets || opts.buckets.size === 0) return [];
  const items: DailyAccomplishmentCheckItem[] = [];

  for (const b of opts.buckets.values()) {
    const asg = b.operatorId ? opts.indexes.assignmentsByOpDate.get(`${b.operatorId}|${opts.date}`) : undefined;
    const asgIsWorking =
      asg && !(asg.area_code_id && opts.indexes.nonWorkingAreaIds.has(asg.area_code_id));
    const asgShiftId = asgIsWorking ? asg.shift_type_id ?? null : null;
    const shiftId = b.report?.shift_type_id ?? asgShiftId ?? b.fallbackShiftId ?? null;
    const shift = shiftId ? opts.indexes.shiftById.get(shiftId) ?? null : null;
    const graceElapsed = isPostShiftGraceElapsed({
      date: opts.date,
      shift,
      nowManilaDate: opts.nowManilaDate,
      nowManilaMinutes: opts.nowManilaMinutes,
    });

    const status: AccomplishmentComplianceStatus = b.report
      ? b.report.status
      : graceElapsed
        ? 'missing_overdue'
        : 'in_grace';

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

  return items;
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
  nonWorkingAreaIds?: ReadonlySet<string> | readonly string[];
}): { items: DailyAccomplishmentCheckItem[]; summary: DailyComplianceSummary } {
  const indexes = buildComplianceIndexes({
    operators: opts.operators,
    userLinks: opts.userLinks,
    shifts: opts.shifts,
    assignments: opts.assignments,
    reports: opts.reports,
    nonWorkingAreaIds: opts.nonWorkingAreaIds,
  });

  const byDate = buildBucketsByOperatingDate({
    indexes,
    activities: opts.activities,
    reports: opts.reports,
    targetDate: opts.date,
  });

  const items = finalizeDayItems({
    date: opts.date,
    buckets: byDate.get(opts.date),
    indexes,
    nowManilaDate: opts.nowManilaDate,
    nowManilaMinutes: opts.nowManilaMinutes,
  });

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
  nonWorkingAreaIds?: ReadonlySet<string> | readonly string[];
}): KpiAccomplishmentMatrix {
  const matrixLen = Math.max(1, opts.matrixDays ?? 7);
  const dates: string[] = [];
  for (let i = matrixLen - 1; i >= 0; i -= 1) {
    const d = addIsoDateDays(opts.anchorDate, -i);
    if (d >= opts.startDate) dates.push(d);
  }

  const indexes = buildComplianceIndexes({
    operators: opts.operators,
    userLinks: opts.userLinks,
    shifts: opts.shifts,
    assignments: opts.assignments,
    reports: opts.reports,
    nonWorkingAreaIds: opts.nonWorkingAreaIds,
  });

  // Attribute every activity once across the buffered assignment/report window, then slice to [startDate, anchorDate].
  const byDate = buildBucketsByOperatingDate({
    indexes,
    activities: opts.activities,
    reports: opts.reports,
  });

  const allDatesSet = new Set<string>(dates);
  for (const d of byDate.keys()) {
    if (d >= opts.startDate && d <= opts.anchorDate) {
      allDatesSet.add(d);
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
    const items = finalizeDayItems({
      date: d,
      buckets: byDate.get(d),
      indexes,
      nowManilaDate: opts.nowManilaDate,
      nowManilaMinutes: opts.nowManilaMinutes,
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
    if (!dates.some((d) => Boolean(cells[d]))) continue;
    rows.push({
      operatorId: op.id,
      userId: indexes.activeUserByOpId.get(op.id)?.id ?? null,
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
