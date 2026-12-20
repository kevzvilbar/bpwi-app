import type { DailyActivityRow } from '@/lib/activity-types';
import { refreshEntriesFromLogs } from '@/lib/accomplishment-log-review';
import {
  buildReportEntriesFromSources,
  type AccomplishmentEntry,
  type AccomplishmentReportRow,
  type PaviaDailyReadingForReport,
} from '@/lib/accomplishment-form';
import {
  buildAdjacentShiftWindows,
  buildShiftReportWindow,
  collectClaimedSourceIds,
  filterActivitiesForShiftWindow,
  filterPaviaReadingsForShiftWindow,
  findMatchingUserReport,
  resolveShiftScheduleTimes,
  type OperatorShiftAssignmentInput,
  type ShiftTypeWindowInput,
} from '@/lib/accomplishment-shift-window';

export interface HeadOption {
  id: string;
  full_name: string | null;
  role: string;
  job_title: string | null;
}

export interface OperatorOption {
  id: string;
  full_name: string;
  position: string | null;
  department_head_id?: string | null;
}

export interface ShiftOption extends ShiftTypeWindowInput {
  id: string;
  code: string;
  description?: string | null;
  start_time?: string | null;
  end_time?: string | null;
  is_off?: boolean | null;
}

export interface AccomplishmentReportsProps {
  orgId: string;
  orgName?: string;
  userId: string;
  userName: string;
  userRole: string;
  userJobTitle: string | null;
  userSignatureData?: string | null;
  operatorId: string | null;
  today: string;
  initialTab?: string;
  initialSelectedReportId?: string | null;
  initialDefaultDate?: string;
  initialDefaultShiftId?: string;
  initialAutoDetectedReason?: string | null;
  initialAssignments?: OperatorShiftAssignmentInput[];
  canVerify: boolean;
  canLogSample?: boolean;
  heads: HeadOption[];
  operators: OperatorOption[];
  shifts: ShiftOption[];
  areas: Array<{ id: string; code: string; name: string | null }>;
  initialActivities: DailyActivityRow[];
  initialPaviaReadings?: PaviaDailyReadingForReport[];
  initialReports: AccomplishmentReportRow[];
  migrationMissing?: boolean;
  error?: string;
}

export function emptyEntry(idx: number): AccomplishmentEntry {
  return {
    id: `manual-${Date.now()}-${idx}`,
    source_activity_id: null,
    column_id: null,
    others_specify: 'W.M',
    location_project: '',
    location_ph: '',
    location_blk: '',
    location_lot: '',
    time_started: '',
    time_finished: '',
    remarks: '',
  };
}

export function mergeActivitiesIntoEntries(
  existing: AccomplishmentEntry[],
  acts: DailyActivityRow[],
  areaCodeById: Map<string, string>,
  paviaReadings: PaviaDailyReadingForReport[] = [],
): AccomplishmentEntry[] {
  const mapped = buildReportEntriesFromSources({
    activities: acts,
    paviaReadings,
    areaCodeById,
  });
  if (!mapped.length) return existing.length ? existing : [emptyEntry(0)];

  // Keep non-empty manual rows or previously edited activity rows, and auto-append any newly logged activities
  const isStarterBlank = (e: AccomplishmentEntry) =>
    !e.source_activity_id && !e.location_project.trim() && !e.remarks.trim() && !e.time_started.trim();
  const meaningfulExisting = existing.filter((e) => !isStarterBlank(e));
  const seenActivityIds = new Set(meaningfulExisting.map((e) => e.source_activity_id).filter(Boolean));
  const newOnes = mapped.filter((m) => m.source_activity_id && !seenActivityIds.has(m.source_activity_id));
  // Rows already in the report follow their log when it was corrected (hand-edited rows are kept).
  const refreshed = refreshEntriesFromLogs(meaningfulExisting, acts, areaCodeById).entries;
  const merged = [...refreshed, ...newOnes];
  return merged.length ? merged : [emptyEntry(0)];
}

export function computeInitialAccomplishmentEntries(opts: {
  initialDate: string;
  initialShiftId: string;
  initialMatchingReport: AccomplishmentReportRow | null | undefined;
  initialReports: AccomplishmentReportRow[];
  initialAssignments: OperatorShiftAssignmentInput[];
  initialActivities: DailyActivityRow[];
  initialPaviaReadings: PaviaDailyReadingForReport[];
  userId: string;
  operatorId: string | null;
  shiftsById: Map<string, ShiftOption>;
  areaCodeById: Map<string, string>;
}): AccomplishmentEntry[] {
  const {
    initialDate,
    initialShiftId,
    initialMatchingReport,
    initialReports,
    initialAssignments,
    initialActivities,
    initialPaviaReadings,
    userId,
    operatorId,
    shiftsById,
    areaCodeById,
  } = opts;
  const initShift = initialShiftId ? shiftsById.get(initialShiftId) ?? null : null;
  const initWindow = buildShiftReportWindow(initialDate, initShift);
  const claimed = collectClaimedSourceIds({
    reports: initialReports,
    excludeReportId: initialMatchingReport?.id ?? null,
    userId,
    operatorId,
  });
  const adjacent = buildAdjacentShiftWindows({
    reportDate: initialDate,
    targetShiftId: initialShiftId || null,
    assignments: initialAssignments,
    shiftsById,
  });
  const scopedActs = filterActivitiesForShiftWindow({
    activities: initialActivities,
    window: initWindow,
    claimedSourceIds: claimed,
    adjacentWindows: adjacent,
  });
  const scopedPavia = filterPaviaReadingsForShiftWindow({
    readings: initialPaviaReadings,
    window: initWindow,
    claimedSourceIds: claimed,
    adjacentWindows: adjacent,
  });
  const mapped = buildReportEntriesFromSources({
    activities: scopedActs,
    paviaReadings: scopedPavia,
    areaCodeById,
  });

  if (!initialMatchingReport) return mapped.length ? mapped : [emptyEntry(0)];
  if (initialMatchingReport.status === 'draft' || initialMatchingReport.status === 'returned') {
    const base = initialMatchingReport.entries.length ? initialMatchingReport.entries : [];
    const seen = new Set(base.map((e) => e.source_activity_id).filter(Boolean));
    const merged = [...base, ...mapped.filter((m) => m.source_activity_id && !seen.has(m.source_activity_id))];
    return merged.length ? merged : [emptyEntry(0)];
  }
  return initialMatchingReport.entries.length ? initialMatchingReport.entries : [emptyEntry(0)];
}

export function applyReportSigCache(
  report: AccomplishmentReportRow | null | undefined,
  cache: Record<string, { prepared: string | null; checked: string | null }>,
): AccomplishmentReportRow | null {
  if (!report) return null;
  const cached = cache[report.id];
  if (!cached) return report;
  return {
    ...report,
    prepared_signature_data: report.prepared_signature_data ?? cached.prepared,
    checked_signature_data: report.checked_signature_data ?? cached.checked,
  };
}

export function filterCleanAccomplishmentEntries(entries: AccomplishmentEntry[]): AccomplishmentEntry[] {
  return entries.filter(
    (e) =>
      e.column_id ||
      e.others_specify.trim() ||
      e.location_project.trim() ||
      e.remarks.trim() ||
      e.time_started.trim(),
  );
}

export function buildAccomplishmentSavePayload(opts: {
  orgId: string;
  reportDate: string;
  shiftTypeId: string;
  operatorId: string | null;
  userId: string;
  userName: string;
  assignedHeadId: string;
  preparedName: string;
  preparedTitle: string;
  preparedSig: string | null;
  targetStatus: 'draft' | 'submitted';
  cleanEntries: AccomplishmentEntry[];
  summaryNotes: string;
  isSample: boolean;
}) {
  return {
    organization_id: opts.orgId,
    report_date: opts.reportDate,
    shift_type_id: opts.shiftTypeId || null,
    operator_id: opts.operatorId || null,
    submitted_by: opts.userId,
    assigned_head_id: opts.assignedHeadId || null,
    prepared_by_name: opts.preparedName.trim() || opts.userName,
    prepared_by_title: opts.preparedTitle.trim() || 'Project & Maintenance Staff',
    prepared_signature_data: opts.preparedSig ?? null,
    status: opts.targetStatus,
    entries: opts.cleanEntries,
    summary_notes: opts.summaryNotes.trim() || null,
    is_sample: opts.isSample,
    ...(opts.targetStatus === 'submitted' ? { submitted_at: new Date().toISOString() } : {}),
  };
}

export function resolvePreferredShiftForDate(opts: {
  nextDate: string;
  preferredShiftId?: string | null;
  assignments: readonly OperatorShiftAssignmentInput[];
  shiftsById: Map<string, ShiftOption>;
  reports: readonly AccomplishmentReportRow[];
  userId: string;
  operatorId: string | null;
}): { resolvedShiftId: string; autoShiftHint: string | null } {
  if (opts.preferredShiftId !== undefined) {
    return { resolvedShiftId: opts.preferredShiftId ?? '', autoShiftHint: null };
  }
  const scheduled = opts.assignments.find((a) => a.schedule_date === opts.nextDate)?.shift_type_id ?? '';
  const validScheduled = scheduled && opts.shiftsById.get(scheduled) && !opts.shiftsById.get(scheduled)?.is_off ? scheduled : '';
  const existingAny = findMatchingUserReport(opts.reports, {
    reportDate: opts.nextDate,
    shiftTypeId: validScheduled,
    userId: opts.userId,
    operatorId: opts.operatorId,
  });
  const resolvedShiftId = existingAny?.shift_type_id ?? validScheduled;
  if (validScheduled && resolvedShiftId === validScheduled) {
    const sh = opts.shiftsById.get(validScheduled);
    const t = resolveShiftScheduleTimes(sh);
    return {
      resolvedShiftId,
      autoShiftHint: sh ? `Scheduled shift: ${sh.code}${t ? ` (${t.timeRangeLabel})` : ''}` : null,
    };
  }
  return { resolvedShiftId, autoShiftHint: null };
}
