import { getProfile } from '@/lib/profile';
import { manilaToday } from '@/lib/date';
import {
  buildOwnActivityOrFilter,
  DAILY_ACTIVITY_LIST_COLUMNS,
  JOB_ORDER_COLUMNS,
  PM_TASK_MONITOR_COLUMNS,
  PM_TASK_MONITOR_COLUMNS_LEGACY,
  SHIFT_HANDOVER_COLUMNS,
} from '@/lib/query-columns';
import { isMissingCompletedByColumnError } from '@/lib/pm-credit';
import { isMissingPmLocationsTableError, type PmLocationRow } from '@/lib/pm-locations';
import { isMissingRouteBasesTableError, type RouteBaseRow } from '@/lib/route-bases';
import { isMissingPaviaPlantTableError } from '@/lib/pavia-plant-ops';
import { mergeJobOrders } from '@/lib/job-order-merge';
import type { DailyActivityRow, JobOrderRow, ShiftHandoverRow } from '@/lib/activity-types';
import type { ActivityProfileLookup } from '@/lib/activity-report-parameters';
import { resolveActivitiesTab } from '@/lib/navigation';
import ActivitiesMonitor from '@/components/ActivitiesMonitor';

export const dynamic = 'force-dynamic';

function addDays(d: string, n: number) {
  const t = new Date(d + 'T00:00:00Z');
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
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
    const res = await sb
      .from('job_orders')
      .select(JOB_ORDER_COLUMNS)
      .in('status', ['pending', 'in_progress'])
      .order('created_at', { ascending: false })
      .order('id', { ascending: true })
      .range(from, to);
    if (res.error) return { data: [], error: res.error };
    const chunk = (res.data ?? []) as unknown as JobOrderRow[];
    all.push(...chunk);
    if (chunk.length < PAGE_SIZE) break;
  }
  return { data: all, error: null };
}

export default async function ActivitiesPage({ searchParams }: { searchParams: Promise<{ d?: string; tab?: string }> }) {
  const sp = await searchParams;
  const p = await getProfile();
  const initialTab = resolveActivitiesTab(sp.tab, p.canVerifyActivity);
  const today = manilaToday();
  const date = /^\d{4}-\d{2}-\d{2}$/.test(sp.d ?? '') ? sp.d! : today;
  const hoFrom = addDays(date, -14);
  const joFrom = addDays(date, -30);
  // Open PM tasks older than this are not surfaced as "overdue" here; it keeps the feed query bounded as history grows.
  const overdueFrom = addDays(date, -180);
  const ownActFilter = !p.canVerifyActivity ? buildOwnActivityOrFilter(p.user?.id, p.operatorId) : null;

  const [areasPrimary, opsRes, profilesRes, shiftsRes, asgRes, standbyRes, pmPrimary, actRes, openJoRes, recentClosedJoRes, hoRes, locationsRes, routeBasesRes, paviaTodayRes] = await Promise.all([
    p.sb
      .from('area_codes')
      .select('id, code, name, category, background_color, text_color, sub_sites')
      .order('code'),
    p.sb
      .from('operators')
      .select('id, full_name, position, phone_number, default_station')
      .eq('is_active', true)
      .order('sort_order'),
    p.sb
      .from('user_profiles')
      .select('id, full_name, job_title, role')
      .order('full_name'),
    p.sb
      .from('shift_types')
      .select('id, code, description, duration_hours, start_time, end_time, background_color, text_color, is_off')
      .order('code'),
    p.sb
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
    p.sb
      .from('job_orders')
      .select(JOB_ORDER_COLUMNS)
      .not('status', 'in', '(pending,in_progress)')
      .gte('created_at', `${joFrom}T00:00:00Z`)
      .order('created_at', { ascending: false })
      .limit(150),
    p.sb
      .from('shift_handovers')
      .select(SHIFT_HANDOVER_COLUMNS)
      .gte('handover_date', hoFrom)
      .lte('handover_date', date)
      .order('created_at', { ascending: false })
      .limit(30),
    p.sb.from('pm_locations').select('id, name, sort_order').order('sort_order').order('name'),
    p.sb.from('route_bases').select('id, name, lat, lng, is_default, operator_ids, sort_order').order('sort_order').order('name'),
    p.sb.from('pavia_plant_daily_readings').select('id').eq('reading_date', today).limit(1),
  ]);

  const joError = openJoRes.error ?? recentClosedJoRes.error;
  const mergedJobOrders = joError
    ? []
    : mergeJobOrders(openJoRes.data, (recentClosedJoRes.data ?? []) as unknown as JobOrderRow[]);

  let pmTasksData = pmPrimary.data ?? [];
  let pmError = pmPrimary.error;
  if (isMissingCompletedByColumnError(pmPrimary.error)) {
    const legacyPm = await p.sb
      .from('pm_tasks')
      .select(PM_TASK_MONITOR_COLUMNS_LEGACY)
      .or(`completed_at.eq.${date},and(status.neq.done,scheduled_date.lt.${date},scheduled_date.gte.${overdueFrom})`)
      .order('scheduled_date')
      .limit(1000);
    pmTasksData = (legacyPm.data ?? []).map((t) => ({ ...t, completed_by_operator_ids: [] as string[] }));
    pmError = legacyPm.error;
  }

  const areasRes = areasPrimary.error
    ? await p.sb
        .from('area_codes')
        .select('id, code, name, category, background_color, text_color')
        .order('code')
    : areasPrimary;

  const pmLocationsTableReady = !isMissingPmLocationsTableError(locationsRes.error);
  const pmLocations: PmLocationRow[] = locationsRes.error ? [] : (locationsRes.data ?? []);
  const routeBasesTableReady = !isMissingRouteBasesTableError(routeBasesRes.error);
  const routeBases: RouteBaseRow[] = routeBasesRes.error ? [] : (routeBasesRes.data ?? []);
  const paviaTableReady = !isMissingPaviaPlantTableError(paviaTodayRes.error);
  const paviaTodayReadingLogged =
    !paviaTableReady || Boolean(paviaTodayRes.error) || (paviaTodayRes.data ?? []).length > 0;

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

  return (
    <ActivitiesMonitor
      key={date}
      date={date}
      today={today}
      initialTab={initialTab}
      orgId={p.orgId}
      orgName={p.orgName}
      userId={p.user?.id ?? ''}
      role={p.role}
      operatorId={p.operatorId}
      canLogActivity={p.canLogActivity}
      canLogSampleActivity={p.canLogSampleActivity}
      canVerifyActivity={p.canVerifyActivity}
      isAdmin={p.isAdmin}
      operators={opsRes.data ?? []}
      profiles={profilesRes.error ? [] : ((profilesRes.data ?? []) as ActivityProfileLookup[])}
      shifts={shiftsRes.data ?? []}
      areas={areasRes.data ?? []}
      assignments={asgRes.data ?? []}
      standby={standbyRes.data ?? []}
      pmTasks={pmTasksData}
      activities={actRes.error ? [] : ((actRes.data ?? []) as DailyActivityRow[])}
      jobOrders={mergedJobOrders}
      handovers={hoRes.error ? [] : ((hoRes.data ?? []) as ShiftHandoverRow[])}
      pmLocations={pmLocations}
      routeBases={routeBases}
      routeBasesTableReady={routeBasesTableReady}
      canManagePmLocations={p.canEdit}
      paviaTodayReadingLogged={paviaTodayReadingLogged}
      schemaWarning={schemaWarning}
    />
  );
}
