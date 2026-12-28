import type { FieldOpsApiClientFactory } from './field-ops-api.ts';
import type {
  WellInterval,
  AreaReportActivity,
  AreaReportData,
  AreaReportIncident,
  AreaReportJobOrder,
  AreaReportPmTask,
  ReportPeriod,
} from './area-report.ts';
import { getErrorMessage } from './error-utils.ts';
import {
  DEFAULT_PAVIA_PLANT_CONFIG,
  isMissingPaviaPlantTableError,
  type PaviaCostRateRow,
  type PaviaDailyReadingRow,
  type PaviaPlantConfigRow,
} from './pavia-plant-ops.ts';
import { fetchAllPaged, fetchPaviaReadingWindow } from './pavia-readings-api.ts';
import { fetchPmLocations, isMissingPmLocationsTableError } from './pm-locations.ts';
import { PAVIA_COST_RATE_COLUMNS, PAVIA_PLANT_CONFIG_COLUMNS } from './query-columns.ts';
import type { SiteCatalogEntry } from './site-topology.ts';

export interface AreaReportBundle {
  data: AreaReportData;
  catalog: SiteCatalogEntry[];
  readings: PaviaDailyReadingRow[];
  priorReading: PaviaDailyReadingRow | null;
  nextReading: PaviaDailyReadingRow | null;
  plantConfig: PaviaPlantConfigRow;
  costRates: PaviaCostRateRow[];
  inventoryUnitCosts: Map<string, number>;
  error: string | null;
}

export interface FetchAreaReportBundleParams {
  orgId: string;
  currentPeriod: ReportPeriod;
  previousPeriod: ReportPeriod;
  includePavia: boolean;
  includeCosts: boolean;
}

function isMissingOptionalTableError(err: { code?: string | null; message?: string | null } | null | undefined): boolean {
  if (!err) return false;
  return err.code === '42P01' || err.code === 'PGRST205' || /does not exist|schema cache/i.test(err.message ?? '');
}

export async function fetchAreaReportBundle(
  getClient: FieldOpsApiClientFactory,
  params: FetchAreaReportBundleParams,
): Promise<AreaReportBundle> {
  const { orgId, currentPeriod, previousPeriod, includePavia, includeCosts } = params;
  const fromDate = previousPeriod.start;
  const toDate = currentPeriod.end;
  const defaultConfig: PaviaPlantConfigRow = {
    organization_id: orgId,
    ...DEFAULT_PAVIA_PLANT_CONFIG,
  };

  try {
    const sb = getClient();

    const [actsRes, josRes, pmRes, incRes, locRes, paviaWinRes, configRes, ratesRes, itemsRes, wellsRes] = await Promise.all([
      fetchAllPaged<AreaReportActivity>((from, to) =>
        sb
          .from('daily_activities')
          .select('id, activity_date, activity_type, status, site_or_well, created_at, started_at, completed_at, is_sample, details')
          .eq('organization_id', orgId)
          .eq('is_sample', false)
          .neq('status', 'draft')
          .or(`activity_date.gte.${fromDate},activity_type.eq.facility_outage`)
          .lte('activity_date', toDate)
          .order('activity_date', { ascending: true }).order('id')
          .range(from, to),
      ),
      fetchAllPaged<AreaReportJobOrder>((from, to) =>
        sb
          .from('job_orders')
          .select('id, site_or_well, account_number, status, deadline, created_at, completed_at, is_sample')
          .eq('organization_id', orgId)
          .eq('is_sample', false)
          .lte('created_at', `${toDate}T23:59:59+08:00`)
          .order('created_at', { ascending: true })
          .range(from, to),
      ),
      fetchAllPaged<AreaReportPmTask>((from, to) =>
        sb
          .from('pm_tasks')
          .select('id, locations, scheduled_date, status')
          .eq('organization_id', orgId)
          .gte('scheduled_date', fromDate)
          .lte('scheduled_date', toDate)
          .order('scheduled_date', { ascending: true })
          .range(from, to),
      ),
      sb
        .from('incident_reports')
        .select('id, status, site_or_well, location, incident_date')
        .eq('organization_id', orgId)
        .neq('status', 'draft')
        .gte('incident_date', fromDate)
        .lte('incident_date', toDate)
        .order('incident_date', { ascending: true }),
      fetchPmLocations(sb),
      includePavia
        ? fetchPaviaReadingWindow(sb, fromDate, toDate)
        : Promise.resolve({ range: { data: [], error: null }, prior: null, next: null }),
      includePavia
        ? sb.from('pavia_plant_config').select(PAVIA_PLANT_CONFIG_COLUMNS).limit(1)
        : Promise.resolve({ data: [], error: null }),
      includePavia && includeCosts
        ? sb.from('pavia_plant_cost_rates').select(PAVIA_COST_RATE_COLUMNS).order('effective_date', { ascending: false })
        : Promise.resolve({ data: [], error: null }),
      includePavia && includeCosts
        ? sb.from('consumable_items').select('id, code, unit_cost').eq('is_active', true)
        : Promise.resolve({ data: [], error: null }),
      fetchAllPaged<WellInterval>((from,to) => sb.from('well_production_intervals')
        .select('site,reading_date,prior_date,volume_m3').eq('organization_id',orgId)
        .gte('reading_date',fromDate).lte('reading_date',toDate)
        .order('reading_date').order('source_id').range(from,to)),
    ]);

    const errors: string[] = [];
    if (wellsRes.error) errors.push('Well register unavailable. Check migration 098. ' + wellsRes.error);
    if (actsRes.error) errors.push(actsRes.error);
    if (josRes.error) errors.push(josRes.error);
    if (pmRes.error) errors.push(pmRes.error);
    if (incRes.error && !isMissingOptionalTableError(incRes.error)) {
      errors.push(incRes.error.message);
    }

    const catalog: SiteCatalogEntry[] =
      !locRes.error && !isMissingPmLocationsTableError(locRes.error) ? (locRes.data ?? []) : [];

    let readings: PaviaDailyReadingRow[] = [];
    if (paviaWinRes.range.error) {
      if (!isMissingPaviaPlantTableError(paviaWinRes.range.error)) {
        errors.push(paviaWinRes.range.error.message);
      }
    } else {
      readings = (paviaWinRes.range.data ?? []) as PaviaDailyReadingRow[];
    }

    const plantConfig: PaviaPlantConfigRow =
      !configRes.error && Array.isArray(configRes.data) && configRes.data[0]
        ? { ...DEFAULT_PAVIA_PLANT_CONFIG, ...(configRes.data[0] as PaviaPlantConfigRow) }
        : defaultConfig;

    const costRates: PaviaCostRateRow[] =
      includeCosts && !ratesRes.error && Array.isArray(ratesRes.data)
        ? (ratesRes.data as PaviaCostRateRow[])
        : [];

    const inventoryUnitCosts = new Map<string, number>();
    if (includeCosts && !itemsRes.error && Array.isArray(itemsRes.data)) {
      for (const it of itemsRes.data as Array<{ code?: string | null; unit_cost?: number | null }>) {
        if (it.code && it.unit_cost != null && Number.isFinite(Number(it.unit_cost))) {
          inventoryUnitCosts.set(it.code, Number(it.unit_cost));
        }
      }
    }

    return {
      data: {
        wells: wellsRes.data,
        activities: actsRes.data,
        jobOrders: josRes.data,
        pmTasks: pmRes.data,
        incidents: !incRes.error && Array.isArray(incRes.data) ? (incRes.data as AreaReportIncident[]) : [],
      },
      catalog,
      readings,
      priorReading: paviaWinRes.prior,
      nextReading: paviaWinRes.next,
      plantConfig,
      costRates,
      inventoryUnitCosts,
      error: errors.length > 0 ? errors.join(' · ') : null,
    };
  } catch (err: unknown) {
    return {
      data: { activities: [], jobOrders: [], pmTasks: [], incidents: [] },
      catalog: [],
      readings: [],
      priorReading: null,
      nextReading: null,
      plantConfig: defaultConfig,
      costRates: [],
      inventoryUnitCosts: new Map(),
      error: getErrorMessage(err, 'Could not load area report data'),
    };
  }
}
