import type { SupabaseClient } from '@supabase/supabase-js';
import type { AccomplishmentReportRow, PaviaDailyReadingForReport } from './accomplishment-form.ts';
import type { ComplianceReportInput } from './accomplishment-compliance.ts';
import type { OperatorShiftAssignmentInput } from './accomplishment-shift-window.ts';
import type { DailyActivityRow } from './activity-types.ts';
import { addIsoDays } from './date.ts';
import { getErrorMessage } from './error-utils.ts';
import { isMissingGensetsTableError, isMissingWave2ColumnError, type GensetRow } from './gensets.ts';
import { isMissingCompletedByColumnError } from './pm-credit.ts';
import {
  ACCOMPLISHMENT_REPORT_COLUMNS,
  ACCOMPLISHMENT_REPORT_COLUMNS_058,
  ACCOMPLISHMENT_REPORT_COMPLIANCE_COLUMNS,
  DAILY_ACTIVITY_GENSET_COLUMNS,
  DAILY_ACTIVITY_GENSET_COLUMNS_056,
  DAILY_ACTIVITY_KPI_COLUMNS,
  DAILY_ACTIVITY_REPORT_COLUMNS,
  JOB_ORDER_KPI_COLUMNS,
  PM_TASK_KPI_COLUMNS,
  PM_TASK_KPI_COLUMNS_LEGACY,
  buildOwnActivityOrFilter,
  fetchPaviaReadingsForReport,
} from './query-columns.ts';
import { isMissingSignatureSchemaError } from './signature-utils.ts';

export type ReportingApiClientFactory = () => SupabaseClient;

export type KpiAsgRow = {
  operator_id: string;
  schedule_date: string;
  shift_type_id: string | null;
  area_code_id: string | null;
};

export type KpiPmRow = {
  id: string;
  scheduled_date: string;
  completed_at: string | null;
  status: string;
  assigned_operator_ids: string[];
  completed_by_operator_ids?: string[] | null;
};

export type KpiActRow = {
  id: string;
  activity_date: string;
  activity_type: string;
  status: string;
  logged_by?: string | null;
  lead_operator_id: string | null;
  crew_operator_ids: string[] | null;
  area_code_id: string | null;
  shift_type_id?: string | null;
  started_at?: string | null;
  completed_at?: string | null;
  created_at?: string | null;
};

export type KpiGensetActRow = {
  id: string;
  activity_date: string;
  activity_type?: string;
  area_code_id: string | null;
  site_or_well: string | null;
  location_id?: string | null;
  genset_id?: string | null;
  genset_assigned_at?: string | null;
  details: Record<string, unknown> | null;
};

export type KpiJoRow = {
  id: string;
  assigned_operator_ids: string[] | null;
  status: string;
  created_at: string;
  completed_at: string | null;
  deadline: string | null;
};

async function fetchAllClient<T>(
  build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<{ data: T[]; error: string }> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build(from, from + 999);
    if (error) return { data: out, error: error.message };
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return { data: out, error: '' };
}

export async function fetchKpiDashboardData(
  getClient: ReportingApiClientFactory,
  fetchStart: string,
  anchorDate: string,
): Promise<{
  acts: KpiActRow[];
  gensetActs: KpiGensetActRow[];
  gensets: GensetRow[];
  assignments: KpiAsgRow[];
  pmTasks: KpiPmRow[];
  jobOrders: KpiJoRow[];
  reports: ComplianceReportInput[];
  error: string | null;
}> {
  const sb = getClient();
  const bufferedStart = addIsoDays(fetchStart, -1);
  const bufferedEnd = addIsoDays(anchorDate, 1);

  const fetchPmTasks = (withCompletedBy: boolean) =>
    fetchAllClient<KpiPmRow>(async (from, to) => {
      const base = withCompletedBy
        ? sb.from('pm_tasks').select(PM_TASK_KPI_COLUMNS)
        : sb.from('pm_tasks').select(PM_TASK_KPI_COLUMNS_LEGACY);
      const { data, error } = await base
        .gte('scheduled_date', fetchStart)
        .lte('scheduled_date', anchorDate)
        .order('scheduled_date')
        .range(from, to);
      const raw: unknown = data;
      return { data: raw as KpiPmRow[] | null, error };
    });

  const fetchGensetActs = (withWave2: boolean) =>
    sb
      .from('daily_activities')
      .select(withWave2 ? DAILY_ACTIVITY_GENSET_COLUMNS_056 : DAILY_ACTIVITY_GENSET_COLUMNS)
      .eq('is_sample', false)
      .in('activity_type', ['genset_monitoring', 'genset_fuel_refill'])
      .gte('activity_date', fetchStart)
      .lte('activity_date', anchorDate)
      .order('activity_date', { ascending: false })
      .limit(100);

  const [actsRes, gensetPrimaryRes, gensetListRes, asgRes, pmPrimaryRes, joRes, reportsRes] = await Promise.all([
    fetchAllClient<KpiActRow>(async (from, to) => {
      const { data, error } = await sb
        .from('daily_activities')
        .select(DAILY_ACTIVITY_KPI_COLUMNS)
        .eq('is_sample', false)
        .gte('activity_date', bufferedStart)
        .lte('activity_date', bufferedEnd)
        .order('activity_date', { ascending: false })
        .range(from, to);
      return { data: data as KpiActRow[] | null, error };
    }),
    fetchGensetActs(true),
    sb
      .from('gensets')
      .select('id, control_no, brand_model, kva_rating, fuel_type, status, current_location, notes')
      .order('control_no'),
    fetchAllClient<KpiAsgRow>(async (from, to) => {
      const { data, error } = await sb
        .from('schedule_assignments')
        .select('operator_id, schedule_date, shift_type_id, area_code_id')
        .gte('schedule_date', bufferedStart)
        .lte('schedule_date', bufferedEnd)
        .order('schedule_date')
        .range(from, to);
      return { data: data as KpiAsgRow[] | null, error };
    }),
    fetchPmTasks(true),
    fetchAllClient<KpiJoRow>(async (from, to) => {
      const { data, error } = await sb
        .from('job_orders')
        .select(JOB_ORDER_KPI_COLUMNS)
        .eq('is_sample', false)
        .or(`completed_at.gte.${fetchStart}T00:00:00Z,created_at.gte.${fetchStart}T00:00:00Z`)
        .order('created_at', { ascending: false })
        .range(from, to);
      return { data: data as KpiJoRow[] | null, error };
    }),
    fetchAllClient<ComplianceReportInput>(async (from, to) => {
      const { data, error } = await sb
        .from('accomplishment_reports')
        .select(ACCOMPLISHMENT_REPORT_COMPLIANCE_COLUMNS)
        .eq('is_sample', false)
        .gte('report_date', bufferedStart)
        .lte('report_date', bufferedEnd)
        .order('report_date', { ascending: false })
        .range(from, to);
      return { data: data as ComplianceReportInput[] | null, error };
    }),
  ]);

  const gensetRes =
    gensetPrimaryRes.error && isMissingWave2ColumnError(gensetPrimaryRes.error)
      ? await fetchGensetActs(false)
      : gensetPrimaryRes;

  const pmRes =
    pmPrimaryRes.error && isMissingCompletedByColumnError({ message: pmPrimaryRes.error })
      ? await fetchPmTasks(false)
      : pmPrimaryRes;

  const firstErr =
    actsRes.error || gensetRes.error?.message || asgRes.error || pmRes.error || joRes.error || null;
  if (firstErr) {
    return {
      acts: [],
      gensetActs: [],
      gensets: [],
      assignments: [],
      pmTasks: [],
      jobOrders: [],
      reports: [],
      error: firstErr,
    };
  }

  const rawGensetActs: unknown = gensetRes.data ?? [];
  return {
    acts: actsRes.data,
    gensetActs: rawGensetActs as KpiGensetActRow[],
    gensets:
      gensetListRes.error || isMissingGensetsTableError(gensetListRes.error)
        ? []
        : ((gensetListRes.data ?? []) as GensetRow[]),
    assignments: asgRes.data,
    pmTasks: pmRes.data,
    jobOrders: joRes.data,
    reports: reportsRes.error ? [] : reportsRes.data,
    error: null,
  };
}

export async function fetchOperatorAdjacentAssignments(
  getClient: ReportingApiClientFactory,
  orgId: string,
  opId: string,
  adjacentDates: string[],
): Promise<OperatorShiftAssignmentInput[]> {
  try {
    const asgRes = await getClient()
      .from('schedule_assignments')
      .select('operator_id, schedule_date, shift_type_id')
      .eq('organization_id', orgId)
      .eq('operator_id', opId)
      .in('schedule_date', adjacentDates);
    if (!asgRes.error && Array.isArray(asgRes.data)) {
      return asgRes.data as OperatorShiftAssignmentInput[];
    }
  } catch {
    // Gracefully fall back to calendar day if schedule_assignments is unavailable.
  }
  return [];
}

export async function fetchEmployeeAccomplishmentSources(
  getClient: ReportingApiClientFactory,
  opts: {
    orgId: string;
    opId: string;
    targetDate: string;
    queryDates: string[];
    adjacentDates: string[];
  },
): Promise<{
  activities: DailyActivityRow[];
  reports: AccomplishmentReportRow[];
  paviaReadings: PaviaDailyReadingForReport[];
  paviaError: string | null;
  error: string | null;
}> {
  const sb = getClient();
  const opFilter = buildOwnActivityOrFilter(null, opts.opId);
  let actQuery = sb
    .from('daily_activities')
    .select(DAILY_ACTIVITY_REPORT_COLUMNS)
    .eq('organization_id', opts.orgId)
    .eq('is_sample', false);
  actQuery =
    opts.queryDates.length === 1
      ? actQuery.eq('activity_date', opts.queryDates[0])
      : actQuery.in('activity_date', opts.queryDates);
  actQuery = actQuery.order('started_at', { ascending: true });
  if (opFilter) actQuery = actQuery.or(opFilter);

  let repQuery = sb
    .from('accomplishment_reports')
    .select(ACCOMPLISHMENT_REPORT_COLUMNS)
    .eq('organization_id', opts.orgId)
    .eq('is_sample', false)
    .eq('operator_id', opts.opId);
  repQuery =
    opts.queryDates.length === 1
      ? repQuery.eq('report_date', opts.targetDate)
      : repQuery.in('report_date', opts.adjacentDates);
  const repPromise = repQuery.order('updated_at', { ascending: false }).limit(6);

  const paviaPromise = fetchPaviaReadingsForReport<PaviaDailyReadingForReport>(sb, {
    orgId: opts.orgId,
    readingDate: opts.targetDate,
    readingDates: opts.queryDates,
    operatorId: opts.opId,
    matchBy: 'operator',
  });

  const [actsRes, repsRes, paviaRes] = await Promise.all([actQuery, repPromise, paviaPromise]);
  if (actsRes.error) {
    return {
      activities: [],
      reports: [],
      paviaReadings: [],
      paviaError: null,
      error: actsRes.error.message,
    };
  }
  const rawReports: unknown = !repsRes.error && Array.isArray(repsRes.data) ? repsRes.data : [];
  return {
    activities: (actsRes.data ?? []) as DailyActivityRow[],
    reports: rawReports as AccomplishmentReportRow[],
    paviaReadings: paviaRes.data,
    paviaError: paviaRes.error || null,
    error: null,
  };
}

export async function fetchCheckedAccomplishmentReportsForBulkPrint(
  getClient: ReportingApiClientFactory,
  opts: {
    orgId: string;
    userId: string;
    canVerify: boolean;
    scope: 'mine' | 'org';
    employeeOpId: string;
    rangeFrom: string;
    rangeTo: string;
  },
): Promise<{ rows: AccomplishmentReportRow[]; error: string | null }> {
  try {
    const sb = getClient();
    const buildQuery = (cols: string) => {
      let q = sb
        .from('accomplishment_reports')
        .select(cols)
        .eq('organization_id', opts.orgId)
        .eq('status', 'checked')
        .eq('is_sample', false)
        .gte('report_date', opts.rangeFrom)
        .lte('report_date', opts.rangeTo)
        .order('report_date', { ascending: true })
        .order('prepared_by_name', { ascending: true })
        .limit(200);

      if (!opts.canVerify) {
        q = q.eq('submitted_by', opts.userId);
      } else {
        if (opts.scope === 'mine') {
          q = q.eq('assigned_head_id', opts.userId);
        }
        if (opts.employeeOpId) {
          q = q.eq('operator_id', opts.employeeOpId);
        }
      }
      return q;
    };

    let res: { data: unknown; error: { code?: string; message: string } | null } = await buildQuery(
      ACCOMPLISHMENT_REPORT_COLUMNS_058,
    );
    if (res.error && isMissingSignatureSchemaError(res.error)) {
      res = await buildQuery(ACCOMPLISHMENT_REPORT_COLUMNS);
    }
    if (res.error) return { rows: [], error: res.error.message };
    return { rows: (res.data ?? []) as AccomplishmentReportRow[], error: null };
  } catch (err: unknown) {
    return {
      rows: [],
      error: getErrorMessage(err, 'Failed to load checked accomplishment reports'),
    };
  }
}

export async function fetchExistingScheduleAssignmentsForRange(
  getClient: ReportingApiClientFactory,
  operatorIds: string[],
  start: string,
  end: string,
): Promise<{
  rows: Array<{
    operator_id: string;
    schedule_date: string;
    shift_type_id: string | null;
    area_code_id: string | null;
  }>;
  error: string | null;
}> {
  const sb = getClient();
  const out: Array<{
    operator_id: string;
    schedule_date: string;
    shift_type_id: string | null;
    area_code_id: string | null;
  }> = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb
      .from('schedule_assignments')
      .select('operator_id, schedule_date, shift_type_id, area_code_id')
      .in('operator_id', operatorIds)
      .gte('schedule_date', start)
      .lte('schedule_date', end)
      .order('id')
      .range(from, from + 999);
    if (error) return { rows: [], error: error.message };
    const batch = (data ?? []) as Array<{
      operator_id: string;
      schedule_date: string;
      shift_type_id: string | null;
      area_code_id: string | null;
    }>;
    out.push(...batch);
    if (batch.length < 1000) break;
  }
  return { rows: out, error: null };
}

export async function upsertScheduleAssignmentsBatch(
  getClient: ReportingApiClientFactory,
  orgId: string,
  rows: Array<{
    operator_id: string;
    schedule_date: string;
    shift_type_id: string;
    area_code_id: string | null;
  }>,
): Promise<{ error: string | null }> {
  const sb = getClient();
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await sb
      .from('schedule_assignments')
      .upsert(
        rows.slice(i, i + 500).map((r) => ({ ...r, organization_id: orgId })),
        { onConflict: 'operator_id,schedule_date' },
      );
    if (error) {
      return { error: `Stopped after ${i} rows: ${error.message}` };
    }
  }
  return { error: null };
}
