import { LoadWarning } from '@/components/LoadWarning';
import { getProfile } from '@/lib/profile';
import { addIsoDays, manilaNowMinutes, manilaToday } from '@/lib/date';
import {
  ACCOMPLISHMENT_REPORT_COLUMNS,
  buildOwnActivityOrFilter,
  DAILY_ACTIVITY_REPORT_COLUMNS,
  fetchPaviaReadingsForReport,
} from '@/lib/query-columns';
import {
  buildShiftReportWindow,
  resolveDefaultReportTarget,
  type OperatorShiftAssignmentInput,
  type ShiftTypeWindowInput,
} from '@/lib/accomplishment-shift-window';
import { parseReportDeepLinkParams } from '@/lib/accomplishment-compliance';
import AccomplishmentReports from '@/components/AccomplishmentReports';
import type { DailyActivityRow } from '@/lib/activity-types';
import type { AccomplishmentReportRow, PaviaDailyReadingForReport } from '@/lib/accomplishment-form';

export const dynamic = 'force-dynamic';

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; report?: string; date?: string; shift?: string }>;
}) {
  const sp = await searchParams;
  const deepLink = parseReportDeepLinkParams(sp);
  const { sb, user, role, orgId, orgName, operatorId, name, jobTitle, signatureData, canLogSampleActivity, canVerifyActivity } = await getProfile();
  const today = manilaToday();
  const nowMinutes = manilaNowMinutes();
  const ownActFilter = buildOwnActivityOrFilter(user?.id, operatorId);
  const anchorDate = deepLink.date ?? today;
  const adjacentDates = Array.from(
    new Set([
      addIsoDays(today, -2),
      addIsoDays(today, -1),
      today,
      addIsoDays(today, 1),
      addIsoDays(anchorDate, -1),
      anchorDate,
      addIsoDays(anchorDate, 1),
    ]),
  );

  const fetchReportsQuery = (cols: string) => {
    let q = sb
      .from('accomplishment_reports')
      .select(cols)
      .eq('organization_id', orgId)
      .order('report_date', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(35);
    if (!canVerifyActivity && user) q = q.eq('submitted_by', user.id);
    return q;
  };

  const [opsPrimary, headsRes, shiftsRes, areasRes, myAsgRes, reportsRes] = await Promise.all([
    sb
      .from('operators')
      .select('id, full_name, position, department_head_id')
      .eq('is_active', true)
      .order('sort_order'),
    sb
      .from('user_profiles')
      .select('id, full_name, role, job_title')
      .eq('is_active', true)
      .in('role', ['manager', 'admin'])
      .order('full_name'),
    sb
      .from('shift_types')
      .select('id, code, description, start_time, end_time, is_off')
      .eq('is_off', false)
      .order('code'),
    sb.from('area_codes').select('id, code, name').order('code'),
    operatorId
      ? sb
          .from('schedule_assignments')
          .select('operator_id, schedule_date, shift_type_id')
          .eq('organization_id', orgId)
          .eq('operator_id', operatorId)
          .in('schedule_date', adjacentDates)
      : Promise.resolve({ data: [], error: null }),
    fetchReportsQuery(ACCOMPLISHMENT_REPORT_COLUMNS),
  ]);

  const shifts = (shiftsRes.data ?? []) as ShiftTypeWindowInput[];
  const shiftsById = new Map(shifts.map((s) => [s.id, s]));
  const myAssignments = (myAsgRes.data ?? []) as OperatorShiftAssignmentInput[];

  const computedTarget = resolveDefaultReportTarget({
    today,
    nowMinutes,
    assignments: myAssignments,
    shiftsById,
  });
  const scheduledDeepLinkShift = deepLink.date
    ? myAssignments.find((a) => a.schedule_date === deepLink.date)?.shift_type_id ?? ''
    : '';
  const defaultTarget = deepLink.date
    ? {
        reportDate: deepLink.date,
        shiftTypeId:
          (deepLink.shiftId && shiftsById.has(deepLink.shiftId) ? deepLink.shiftId : '') ||
          (scheduledDeepLinkShift && shiftsById.has(scheduledDeepLinkShift) ? scheduledDeepLinkShift : ''),
        autoDetectedReason: null,
      }
    : computedTarget;
  const defaultShift = defaultTarget.shiftTypeId ? shiftsById.get(defaultTarget.shiftTypeId) ?? null : null;
  const defaultWindow = buildShiftReportWindow(defaultTarget.reportDate, defaultShift);

  const rawReports: unknown[] = [...(reportsRes.data ?? [])];
  const migrationMissing = Boolean(reportsRes.error && /accomplishment_reports/i.test(reportsRes.error.message));

  if (!migrationMissing && deepLink.reportId && !rawReports.some((r) => (r as { id?: string }).id === deepLink.reportId)) {
    const deepRes = await sb
      .from('accomplishment_reports')
      .select(ACCOMPLISHMENT_REPORT_COLUMNS)
      .eq('organization_id', orgId)
      .eq('id', deepLink.reportId)
      .maybeSingle();
    if (!deepRes.error && deepRes.data) {
      rawReports.unshift(deepRes.data);
    }
  }
  const initialReportsList = rawReports as AccomplishmentReportRow[];

  const [actsRes, paviaRes] = await Promise.all([
    ownActFilter
      ? (() => {
          let q = sb
            .from('daily_activities')
            .select(DAILY_ACTIVITY_REPORT_COLUMNS)
            .eq('organization_id', orgId)
            .eq('is_sample', false);
          q =
            defaultWindow.queryDates.length === 1
              ? q.eq('activity_date', defaultWindow.queryDates[0])
              : q.in('activity_date', defaultWindow.queryDates);
          return q.or(ownActFilter).order('started_at', { ascending: true });
        })()
      : Promise.resolve({ data: [], error: null }),
    fetchPaviaReadingsForReport<PaviaDailyReadingForReport>(sb, {
      orgId,
      readingDate: defaultTarget.reportDate,
      readingDates: defaultWindow.queryDates,
      operatorId,
      userId: user?.id,
      matchBy: 'own',
    }),
  ]);

  const opsRes = opsPrimary.error
    ? await sb.from('operators').select('id, full_name, position').eq('is_active', true).order('sort_order')
    : opsPrimary;

  const loadErrors = Array.from(
    new Set(
      [
        reportsRes.error?.message,
        actsRes.error?.message,
        paviaRes.error ? `Pavia Plant readings: ${paviaRes.error}` : undefined,
        headsRes.error?.message,
        opsRes.error?.message,
        shiftsRes.error?.message,
        areasRes.error?.message,
      ].filter((e): e is string => Boolean(e)),
    ),
  );

  return (
    <>
      <LoadWarning
        results={[
          ['your shift schedule', myAsgRes.error],
        ]}
      />
      <AccomplishmentReports
        key={`${deepLink.reportId ?? ''}|${deepLink.date ?? ''}|${deepLink.shiftId ?? ''}`}
        orgId={orgId}
        orgName={orgName}
        userId={user?.id ?? ''}
        userName={name}
        userRole={role}
        userJobTitle={jobTitle}
        userSignatureData={signatureData}
        operatorId={operatorId}
        today={today}
        initialTab={deepLink.tab}
        initialSelectedReportId={deepLink.reportId}
        initialDefaultDate={defaultTarget.reportDate}
        initialDefaultShiftId={defaultTarget.shiftTypeId}
        initialAutoDetectedReason={defaultTarget.autoDetectedReason}
        initialAssignments={myAssignments}
        canVerify={canVerifyActivity}
        canLogSample={canLogSampleActivity}
        heads={headsRes.data ?? []}
        operators={opsRes.data ?? []}
        shifts={shifts}
        areas={areasRes.data ?? []}
        initialActivities={(actsRes.data ?? []) as DailyActivityRow[]}
        initialPaviaReadings={paviaRes.data}
        initialReports={migrationMissing ? [] : initialReportsList}
        migrationMissing={migrationMissing}
        error={!migrationMissing ? loadErrors.join(' · ') : ''}
      />
    </>
  );
}
