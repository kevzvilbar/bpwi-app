import { describeFailedLoads } from '@/lib/load-errors';
import { reviewWindowStart } from '@/lib/activity-review-queue';
import { redirect } from 'next/navigation';
import { deriveFacilityStatuses } from '@/lib/facility-outage';
import { getProfile } from '@/lib/profile';
import { manilaNowMinutes, manilaToday } from '@/lib/date';
import {
  ACCOMPLISHMENT_REPORT_COMPLIANCE_COLUMNS,
  buildOwnActivityOrFilter,
  DAILY_ACTIVITY_LIST_COLUMNS,
  JOB_ORDER_COLUMNS,
  JOB_ORDER_COLUMNS_LEGACY,
  PM_TASK_MONITOR_COLUMNS,
  SHIFT_HANDOVER_COLUMNS,
} from '@/lib/query-columns';
import type {
  ComplianceActivityInput,
  ComplianceReportEntryRef,
  ComplianceReportInput,
  ComplianceUserLinkInput,
} from '@/lib/accomplishment-compliance';
import { fetchPmLocations, isMissingPmLocationsTableError, type PmLocationRow } from '@/lib/pm-locations';
import { type GensetRow } from '@/lib/gensets';
import { isMissingRouteBasesTableError, type RouteBaseRow } from '@/lib/route-bases';
import { isMissingPaviaPlantTableError } from '@/lib/pavia-plant-ops';
import { mergeJobOrders } from '@/lib/job-order-merge';
import type { DailyActivityRow, JobOrderRow, ShiftHandoverRow } from '@/lib/activity-types';
import type { ActivityProfileLookup } from '@/lib/activity-report-parameters';
import {
  buildDailyCountSeries,
  buildDailyMeterSeries,
  type SparklinePoint,
} from '@/lib/sparklines';
import { resolveActivitiesLegacyRedirect, resolveActivitiesTab } from '@/lib/navigation';
import { fetchAllPages } from '@/lib/query-pagination';
import { attachPhoneNumbers, canViewStaffPhones, fetchStaffPhoneMaps } from '@/lib/staff-phones';
import ActivitiesMonitor from '@/components/ActivitiesMonitor';

export const dynamic = 'force-dynamic';

function addDays(d: string, n: number) {
  const t = new Date(d + 'T00:00:00Z');
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}

function castJobOrderRows(rows: unknown[] | null | undefined): JobOrderRow[] {
  return (rows ?? []) as JobOrderRow[];
}

async function fetchAllOpenJobOrders(
  sb: Awaited<ReturnType<typeof getProfile>>['sb'],
): Promise<{ data: JobOrderRow[]; error: { message: string } | null }> {
  const PAGE_SIZE = 1000;
  const MAX_PAGES = 5;
  const all: JobOrderRow[] = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const from = page * PAGE_SIZE;
    const to = from + PAGE_SIZE - 1;
    const primary = await sb
      .from('job_orders')
      .select(JOB_ORDER_COLUMNS)
      .in('status', ['pending', 'in_progress'])
      .order('created_at', { ascending: false })
      .order('id', { ascending: true })
      .range(from, to);
    let data = castJobOrderRows(primary.data);
    let error: { message: string } | null = primary.error;
    if (error && /source_activity_id|42703/i.test(error.message ?? '')) {
      const legacy = await sb
        .from('job_orders')
        .select(JOB_ORDER_COLUMNS_LEGACY)
        .in('status', ['pending', 'in_progress'])
        .order('created_at', { ascending: false })
        .order('id', { ascending: true })
        .range(from, to);
      data = castJobOrderRows(legacy.data);
      error = legacy.error;
    }
    if (error) return { data: [], error };
    const chunk = data;
    all.push(...chunk);
    if (chunk.length < PAGE_SIZE) break;
  }
  return { data: all, error: null };
}

export default async function ActivitiesPage({
  searchParams,
}: {
  searchParams: Promise<{ d?: string; tab?: string; op?: string; log?: string }>;
}) {
  const sp = await searchParams;
  const p = await getProfile();
  const legacyRedirect = resolveActivitiesLegacyRedirect(sp.tab, sp.d, p.canVerifyActivity);
  if (legacyRedirect) redirect(legacyRedirect);
  const initialTab = resolveActivitiesTab(sp.tab);
  const initialOpId = typeof sp.op === 'string' && sp.op.trim() ? sp.op.trim() : '';
  const today = manilaToday();
  const date = /^\d{4}-\d{2}-\d{2}$/.test(sp.d ?? '') ? sp.d! : today;
  const hoFrom = addDays(date, -14);
  const joFrom = addDays(date, -30);
  const trendFrom = addDays(date, -13);
  const plantTrendFrom = addDays(date, -14);
  // Open PM tasks older than this are not surfaced as "overdue" here; it keeps the feed query bounded as history grows.
  const overdueFrom = addDays(date, -180);
  const ownActFilter = !p.canVerifyActivity ? buildOwnActivityOrFilter(p.user?.id, p.operatorId) : null;

  const prevDate = addDays(date, -1);
  const nextDate = addDays(date, 1);
  const complianceDates = [prevDate, date, nextDate];

  const [areasPrimary, opsRes, staffPhonesRes, profilesRes, shiftsRes, asgRes, standbyRes, pmPrimary, actRes, openJoRes, recentClosedJoRes, hoRes, locationsRes, routeBasesRes, paviaTodayRes, recentActsTrendRes, paviaTrendRes, gensetsRes, openAsgRes, outageRes, reviewQueueRes, dailyReportsRes, adjacentActsRes] = await Promise.all([
    p.sb
      .from('area_codes')
      .select('id, code, name, category, background_color, text_color, sub_sites')
      .order('code'),
    p.sb
      .from('operators')
      .select('id, full_name, position, default_station')
      .eq('is_active', true)
      .order('sort_order'),
    fetchStaffPhoneMaps(p.sb, p.role),
    p.sb
      .from('user_profiles')
      .select('id, full_name, job_title, role, operator_id, is_active')
      .order('full_name'),
    p.sb
      .from('shift_types')
      .select('id, code, description, duration_hours, start_time, end_time, background_color, text_color, is_off')
      .order('code'),
    p.canVerifyActivity
      ? p.sb
          .from('schedule_assignments')
          .select('operator_id, schedule_date, shift_type_id, area_code_id')
          .in('schedule_date', complianceDates)
      : p.sb
          .from('schedule_assignments')
          .select('operator_id, schedule_date, shift_type_id, area_code_id')
          .eq('schedule_date', date),
    p.sb.from('standby_assignments').select('operator_id, standby_type').eq('schedule_date', date),
    p.sb
      .from('pm_tasks')
      .select(PM_TASK_MONITOR_COLUMNS)
      .or(`completed_at.eq.${date},and(status.neq.done,scheduled_date.lt.${date},scheduled_date.gte.${overdueFrom})`)
      .order('scheduled_date')
      .limit(1000),
    (() => {
      let q = p.sb
        .from('daily_activities')
        .select(DAILY_ACTIVITY_LIST_COLUMNS)
        .eq('activity_date', date)
        .order('created_at', { ascending: false });
      if (ownActFilter) q = q.or(ownActFilter);
      return q;
    })(),
    fetchAllOpenJobOrders(p.sb),
    (async (): Promise<{ data: JobOrderRow[]; error: { message: string } | null }> => {
      const primary = await p.sb
        .from('job_orders')
        .select(JOB_ORDER_COLUMNS)
        .not('status', 'in', '(pending,in_progress)')
        .gte('created_at', `${joFrom}T00:00:00Z`)
        .order('created_at', { ascending: false })
        .limit(150);
      if (primary.error && /source_activity_id|42703/i.test(primary.error.message ?? '')) {
        const legacy = await p.sb
          .from('job_orders')
          .select(JOB_ORDER_COLUMNS_LEGACY)
          .not('status', 'in', '(pending,in_progress)')
          .gte('created_at', `${joFrom}T00:00:00Z`)
          .order('created_at', { ascending: false })
          .limit(150);
        return { data: castJobOrderRows(legacy.data), error: legacy.error };
      }
      return { data: castJobOrderRows(primary.data), error: primary.error };
    })(),
    p.sb
      .from('shift_handovers')
      .select(SHIFT_HANDOVER_COLUMNS)
      .gte('handover_date', hoFrom)
      .lte('handover_date', date)
      .order('created_at', { ascending: false })
      .limit(30),
    fetchPmLocations(p.sb),
    p.sb.from('route_bases').select('id, name, lat, lng, is_default, operator_ids, sort_order').order('sort_order').order('name'),
    p.sb.from('pavia_plant_daily_readings').select('id').eq('reading_date', today).limit(1),
    fetchAllPages((from, to) => {
      let q = p.sb
        .from('daily_activities')
        .select('id, activity_date')
        .eq('is_sample', false)
        .gte('activity_date', trendFrom)
        .lte('activity_date', date)
        .order('activity_date', { ascending: false })
        .order('id', { ascending: true })
        .range(from, to);
      if (ownActFilter) q = q.or(ownActFilter);
      return q;
    }),
    p.sb
      .from('pavia_plant_daily_readings')
      .select('reading_date, distribution_m3')
      .gte('reading_date', plantTrendFrom)
      .lte('reading_date', date)
      .order('reading_date', { ascending: true })
      .limit(20),
    p.sb
      .from('gensets')
      .select('id, control_no, brand_model, kva_rating, fuel_type, status, current_location, notes')
      .order('control_no'),
    p.sb
      .from('genset_assignments')
      .select('genset_id, effective_from')
      .is('effective_to', null),
    // Latest shutdown/restoration events (any date) so the monitor can show who is down right now.
    p.sb
      .from('daily_activities')
      .select('id, activity_type, activity_date, site_or_well, started_at, completed_at, created_at, is_sample, details')
      .eq('activity_type', 'facility_outage')
      .eq('is_sample', false)
      .gte('activity_date', addDays(date, -60))
      .lte('activity_date', date)
      .order('created_at', { ascending: false })
      .limit(300),
    // Flagged + resubmitted logs from the last 14 days (any day, not just the one on screen) so nothing
    // needing correction or re-review is hidden by navigating to another date.
    (() => {
      let q = p.sb
        .from('daily_activities')
        .select(DAILY_ACTIVITY_LIST_COLUMNS)
        .gte('activity_date', reviewWindowStart(today))
        .lte('activity_date', today)
        .or('status.eq.flagged,and(status.eq.submitted,review_note.not.is.null)')
        .order('activity_date', { ascending: true })
        .order('created_at', { ascending: true })
        .limit(200);
      if (ownActFilter) q = q.or(ownActFilter);
      return q;
    })(),
    p.canVerifyActivity
      ? p.sb
          .from('accomplishment_reports')
          .select(ACCOMPLISHMENT_REPORT_COMPLIANCE_COLUMNS)
          .in('report_date', complianceDates)
          .eq('is_sample', false)
      : Promise.resolve({ data: [], error: null }),
    p.canVerifyActivity
      ? p.sb
          .from('daily_activities')
          .select('id, activity_date, logged_by, lead_operator_id, shift_type_id, started_at, completed_at, created_at, is_sample')
          .in('activity_date', [prevDate, nextDate])
          .eq('is_sample', false)
      : Promise.resolve({ data: [], error: null }),
  ]);

  const joError = openJoRes.error ?? recentClosedJoRes.error;
  const mergedJobOrders = joError
    ? []
    : mergeJobOrders(openJoRes.data, recentClosedJoRes.data);

  const pmTasksData = pmPrimary.data ?? [];
  const pmError = pmPrimary.error;

  const areasRes = areasPrimary.error
    ? await p.sb
        .from('area_codes')
        .select('id, code, name, category, background_color, text_color')
        .order('code')
    : areasPrimary;

  const pmLocationsTableReady = !isMissingPmLocationsTableError(locationsRes.error);
  const pmLocations: PmLocationRow[] = locationsRes.error ? [] : (locationsRes.data ?? []);
  const openAssignedAtByGenset = new Map<string, string>();
  if (!openAsgRes.error && Array.isArray(openAsgRes.data)) {
    for (const r of openAsgRes.data as Array<{ genset_id: string; effective_from: string }>) {
      if (r.genset_id && r.effective_from) openAssignedAtByGenset.set(r.genset_id, r.effective_from);
    }
  }
  const gensets: GensetRow[] = gensetsRes.error
    ? []
    : ((gensetsRes.data ?? []) as GensetRow[]).map((g) => ({
        ...g,
        assigned_at: openAssignedAtByGenset.get(g.id) ?? null,
      }));
  const routeBasesTableReady = !isMissingRouteBasesTableError(routeBasesRes.error);
  const routeBases: RouteBaseRow[] = routeBasesRes.error ? [] : (routeBasesRes.data ?? []);
  const paviaTableReady = !isMissingPaviaPlantTableError(paviaTodayRes.error);
  // null = unknown (query failed): show neither "Logged" nor the "due" reminder.
  const paviaTodayReadingLogged = !paviaTableReady
    ? true
    : paviaTodayRes.error
      ? null
      : (paviaTodayRes.data ?? []).length > 0;

  const recentTrendRows = recentActsTrendRes.error ? [] : (recentActsTrendRes.data ?? []);
  const activitiesDaily = buildDailyCountSeries(recentTrendRows.map((r) => String(r.activity_date)));
  let plantDistDaily: SparklinePoint[] = [];
  if (paviaTableReady && !paviaTrendRes.error && Array.isArray(paviaTrendRes.data)) {
    const rawReadings = paviaTrendRes.data.filter(
      (r) => typeof r.distribution_m3 === 'number' && Number.isFinite(r.distribution_m3),
    );
    const deltas: Array<{ date: string; value: number }> = [];
    for (let i = 1; i < rawReadings.length; i += 1) {
      const diff = Number(rawReadings[i].distribution_m3) - Number(rawReadings[i - 1].distribution_m3);
      if (Number.isFinite(diff) && diff >= 0) {
        deltas.push({ date: String(rawReadings[i].reading_date), value: diff });
      }
    }
    plantDistDaily = buildDailyMeterSeries(deltas);
  }

  const missing010 = actRes.error && /daily_activities/i.test(actRes.error.message);
  const missing011 =
    (joError && /job_orders/i.test(joError.message)) ||
    (hoRes.error && /shift_handovers/i.test(hoRes.error.message));

  let schemaWarning = '';
  if (missing010 || missing011) {
    const missingList = [
      missing010 ? '010_daily_activities.sql' : null,
      missing011 ? '011_job_orders_and_handovers.sql' : null,
    ].filter(Boolean);
    schemaWarning = `Database migrations required: run ${missingList.join(' and ')} in Supabase SQL Editor to enable full activity logging, job orders, and shift handovers.`;
  } else {
    schemaWarning =
      opsRes.error?.message ||
      shiftsRes.error?.message ||
      areasRes.error?.message ||
      asgRes.error?.message ||
      standbyRes.error?.message ||
      pmError?.message ||
      actRes.error?.message ||
      joError?.message ||
      hoRes.error?.message ||
      (pmLocationsTableReady ? locationsRes.error?.message : '') ||
      (routeBasesTableReady ? routeBasesRes.error?.message : '') ||
      '';
  }

  // Errors not already covered by schemaWarning above.
  const loadWarning = describeFailedLoads([
    ['facility outage status', outageRes.error],
    ['logs needing review', reviewQueueRes.error],
    ['today\u2019s Pavia reading', paviaTableReady && paviaTodayRes.error],
    ['accomplishment reports', dailyReportsRes.error],
    ['adjacent-day logs', adjacentActsRes.error],
    ['gensets', gensetsRes.error],
    ['genset assignments', openAsgRes.error],
    ['user profiles', profilesRes.error],
    ['staff phone numbers', staffPhonesRes.rpcAvailable && staffPhonesRes.error],
    ['activity trend', recentActsTrendRes.error],
    ['plant distribution trend', paviaTableReady && paviaTrendRes.error],
  ]);

  return (
    <ActivitiesMonitor
      key={date}
      date={date}
      today={today}
      initialTab={initialTab}
      initialOpId={initialOpId} openPressure={p.canLogActivity && sp.log === 'pressure'}
      orgId={p.orgId}
      orgName={p.orgName}
      userId={p.user?.id ?? ''}
      role={p.role}
      operatorId={p.operatorId}
      userSignatureData={p.signatureData}
      canLogActivity={p.canLogActivity}
      canLogSampleActivity={p.canLogSampleActivity}
      canDispatchJobOrders={p.canDispatchJobOrders}
      canVerifyActivity={p.canVerifyActivity}
      isAdmin={p.isAdmin}
      operators={attachPhoneNumbers(
        opsRes.data ?? [],
        staffPhonesRes.operatorPhones,
        canViewStaffPhones(p.role),
      )}
      profiles={profilesRes.error ? [] : ((profilesRes.data ?? []) as ActivityProfileLookup[])}
      userLinks={profilesRes.error ? [] : ((profilesRes.data ?? []) as ComplianceUserLinkInput[])}
      dailyReports={
        dailyReportsRes.error
          ? []
          : (dailyReportsRes.data ?? []).map((r) => ({
              ...r,
              status: r.status as ComplianceReportInput['status'],
              entries: Array.isArray(r.entries) ? (r.entries as ComplianceReportEntryRef[]) : null,
            }))
      }
      complianceAssignments={asgRes.data ?? []}
      adjacentComplianceActivities={
        adjacentActsRes.error ? [] : ((adjacentActsRes.data ?? []) as ComplianceActivityInput[])
      }
      nowManilaMinutes={manilaNowMinutes()}
      shifts={shiftsRes.data ?? []}
      areas={areasRes.data ?? []}
      assignments={(asgRes.data ?? []).filter((a) => a.schedule_date === date)}
      standby={standbyRes.data ?? []}
      pmTasks={pmTasksData}
      activities={actRes.error ? [] : ((actRes.data ?? []) as DailyActivityRow[])}
      reviewQueue={reviewQueueRes.error ? [] : ((reviewQueueRes.data ?? []) as DailyActivityRow[])}
      jobOrders={mergedJobOrders}
      handovers={hoRes.error ? [] : ((hoRes.data ?? []) as ShiftHandoverRow[])}
      pmLocations={pmLocations}
      gensets={gensets}
      routeBases={routeBases}
      routeBasesTableReady={routeBasesTableReady}
      canManagePmLocations={p.canEdit}
      paviaTodayReadingLogged={paviaTodayReadingLogged}
      trends={{ activitiesDaily, plantDistDaily }}
      facilityStatuses={deriveFacilityStatuses((outageRes.data ?? []) as Parameters<typeof deriveFacilityStatuses>[0])}
      schemaWarning={schemaWarning}
      loadWarning={loadWarning}
    />
  );
}
