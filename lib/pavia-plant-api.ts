import type { SupabaseClient } from '@supabase/supabase-js';
import { getErrorMessage } from './error-utils.ts';
import { uploadActivityPhoto } from './image-compress.ts';
import {
  DEFAULT_PAVIA_PLANT_CONFIG,
  isMissingPaviaPlantTableError,
  normalizeCustomMeters,
  type PaviaCostRateRow,
  type PaviaCustomMeterDef,
  type PaviaDailyReadingRow,
  type PaviaMeterLabels,
  type PaviaPlantActivityRow,
  type PaviaPlantConfigRow,
} from './pavia-plant-ops.ts';
import { fetchAllPaged, fetchPaviaReadingWindow } from './pavia-readings-api.ts';
import { fetchPaviaMeterRemarks } from './pavia-meter-remarks-api.ts';
import type { PaviaMeterRemarkRow } from './pavia-meter-remarks.ts';
import {
  PAVIA_COST_RATE_COLUMNS,
  PAVIA_DAILY_READING_COLUMNS,
  PAVIA_DAILY_READING_COLUMNS_LEGACY,
  PAVIA_PLANT_CONFIG_COLUMNS,
  PAVIA_PLANT_CONFIG_COLUMNS_LEGACY,
} from './query-columns.ts';

export type PaviaApiClientFactory = () => SupabaseClient;

export interface PaviaConsumableRunwayItem {
  id: string;
  code: string | null;
  name: string;
  unit: string;
  low_stock_threshold: number;
  unit_cost?: number | null;
}

export interface PaviaSiteBalanceRow {
  item_id: string;
  site_name: string;
  balance: number;
}

export interface PaviaPlantTabBundle {
  schemaMissing: boolean;
  readings: PaviaDailyReadingRow[];
  priorReading: PaviaDailyReadingRow | null;
  nextReading: PaviaDailyReadingRow | null;
  activities: PaviaPlantActivityRow[];
  rateHistory: PaviaCostRateRow[];
  plantConfig: PaviaPlantConfigRow;
  consumableItems: PaviaConsumableRunwayItem[];
  unitCostsByCode: Map<string, number>;
  siteBalances: PaviaSiteBalanceRow[];
  remarks: PaviaMeterRemarkRow[] | null;
  error: string | null;
}

export async function fetchPaviaPlantTabData(
  getClient: PaviaApiClientFactory,
  opts: {
    orgId: string;
    fromDate: string;
    toDate: string;
    canManageCosts: boolean;
    plantActivityTypes: readonly string[];
  },
): Promise<PaviaPlantTabBundle> {
  const defaultConfig: PaviaPlantConfigRow = {
    organization_id: opts.orgId,
    ...DEFAULT_PAVIA_PLANT_CONFIG,
  };
  try {
    const sb = getClient();
    const itemColumns = opts.canManageCosts
      ? 'id, code, name, unit, low_stock_threshold, unit_cost'
      : 'id, code, name, unit, low_stock_threshold';

    const [readingWindow, actsRes, ratesRes, itemsRes, configRes, balancesRes, remarksRes] = await Promise.all([
      fetchPaviaReadingWindow(sb, opts.fromDate, opts.toDate),
      fetchAllPaged<PaviaPlantActivityRow>((from, to) =>
        sb
          .from('daily_activities')
          .select('id, activity_date, activity_type, status, site_or_well, started_at, completed_at, details, is_sample')
          .eq('is_sample', false)
          .in('activity_type', [...opts.plantActivityTypes])
          .gte('activity_date', opts.fromDate)
          .lte('activity_date', opts.toDate)
          .order('activity_date', { ascending: true })
          .range(from, to),
      ),
      opts.canManageCosts
        ? sb.from('pavia_plant_cost_rates').select(PAVIA_COST_RATE_COLUMNS).order('effective_date', { ascending: false })
        : Promise.resolve({ data: [] as PaviaCostRateRow[], error: null }),
      sb.from('consumable_items').select(itemColumns).eq('is_active', true),
      sb.from('pavia_plant_config').select(PAVIA_PLANT_CONFIG_COLUMNS).limit(1),
      typeof sb.rpc === 'function'
        ? sb.rpc('get_consumable_site_balances')
        : Promise.resolve({ data: [] as PaviaSiteBalanceRow[], error: null }),
      fetchPaviaMeterRemarks(sb),
    ]);

    const rangeReadingsRes = readingWindow.range;
    if (
      isMissingPaviaPlantTableError(rangeReadingsRes.error) ||
      isMissingPaviaPlantTableError(ratesRes.error)
    ) {
      return {
        schemaMissing: true,
        readings: [],
        priorReading: null,
        nextReading: null,
        activities: [],
        rateHistory: [],
        plantConfig: defaultConfig,
        consumableItems: [],
        unitCostsByCode: new Map(),
        siteBalances: [],
        remarks: null,
        error: null,
      };
    }

    let errMsg = '';
    let readings: PaviaDailyReadingRow[] = [];
    if (rangeReadingsRes.error) {
      errMsg = rangeReadingsRes.error.message;
    } else {
      readings = (rangeReadingsRes.data ?? []) as PaviaDailyReadingRow[];
    }

    let activities: PaviaPlantActivityRow[] = [];
    if (actsRes.error) {
      errMsg = errMsg || actsRes.error;
    } else {
      activities = actsRes.data;
    }

    const rateHistory =
      opts.canManageCosts && !ratesRes.error ? ((ratesRes.data ?? []) as PaviaCostRateRow[]) : [];

    const plantConfig =
      !configRes.error && Array.isArray(configRes.data) && configRes.data[0]
        ? { ...DEFAULT_PAVIA_PLANT_CONFIG, ...(configRes.data[0] as PaviaPlantConfigRow) }
        : defaultConfig;

    let consumableItems: PaviaConsumableRunwayItem[] = [];
    const unitCostsByCode = new Map<string, number>();
    const rawItems: unknown = itemsRes.data;
    if (!itemsRes.error && Array.isArray(rawItems)) {
      consumableItems = rawItems as PaviaConsumableRunwayItem[];
      if (opts.canManageCosts) {
        for (const it of consumableItems) {
          if (it.code && it.unit_cost != null && Number.isFinite(Number(it.unit_cost))) {
            unitCostsByCode.set(it.code, Number(it.unit_cost));
          }
        }
      }
    }

    const siteBalances =
      !balancesRes.error && Array.isArray(balancesRes.data)
        ? (balancesRes.data as PaviaSiteBalanceRow[])
        : [];

    return {
      schemaMissing: false,
      readings,
      priorReading: readingWindow.prior,
      nextReading: readingWindow.next,
      activities,
      rateHistory,
      plantConfig,
      consumableItems,
      unitCostsByCode,
      siteBalances,
      remarks: !remarksRes.error ? remarksRes.data : null,
      error: errMsg || null,
    };
  } catch (ex: unknown) {
    return {
      schemaMissing: false,
      readings: [],
      priorReading: null,
      nextReading: null,
      activities: [],
      rateHistory: [],
      plantConfig: defaultConfig,
      consumableItems: [],
      unitCostsByCode: new Map(),
      siteBalances: [],
      remarks: null,
      error: getErrorMessage(ex, 'Failed to load Pavia Plant operations data.'),
    };
  }
}

export async function verifyPaviaDailyReading(
  getClient: PaviaApiClientFactory,
  readingId: string,
  userId: string,
): Promise<{ data: PaviaDailyReadingRow | null; error: string | null }> {
  try {
    const { data, error } = await getClient()
      .from('pavia_plant_daily_readings')
      .update({ verified_by: userId, verified_at: new Date().toISOString() })
      .eq('id', readingId)
      .select(PAVIA_DAILY_READING_COLUMNS)
      .single();
    if (error) return { data: null, error: error.message };
    return { data: data as PaviaDailyReadingRow, error: null };
  } catch (ex: unknown) {
    return { data: null, error: getErrorMessage(ex, 'Failed to verify meter reading.') };
  }
}

export async function upsertPaviaCostRate(
  getClient: PaviaApiClientFactory,
  payload: Record<string, unknown>,
): Promise<{ data: PaviaCostRateRow | null; error: string | null }> {
  try {
    const { data, error } = await getClient()
      .from('pavia_plant_cost_rates')
      .upsert(payload, { onConflict: 'organization_id,effective_date' })
      .select(PAVIA_COST_RATE_COLUMNS)
      .single();
    if (error) return { data: null, error: error.message };
    return { data: data as PaviaCostRateRow, error: null };
  } catch (ex: unknown) {
    return { data: null, error: getErrorMessage(ex, 'Failed to save Pavia Plant power tariff.') };
  }
}

export async function clearLegacyPaviaMaterialOverrides(
  getClient: PaviaApiClientFactory,
  legacyIds: string[],
  nullOverrides: Record<string, null>,
): Promise<{ data: PaviaCostRateRow[]; error: string | null }> {
  try {
    const { data, error } = await getClient()
      .from('pavia_plant_cost_rates')
      .update(nullOverrides)
      .in('id', legacyIds)
      .select(PAVIA_COST_RATE_COLUMNS);
    if (error) return { data: [], error: error.message };
    return { data: (data ?? []) as PaviaCostRateRow[], error: null };
  } catch (ex: unknown) {
    return { data: [], error: getErrorMessage(ex, 'Failed to clear legacy overrides.') };
  }
}

export async function deletePaviaCostRate(
  getClient: PaviaApiClientFactory,
  id: string,
): Promise<{ error: string | null }> {
  try {
    const { error } = await getClient().from('pavia_plant_cost_rates').delete().eq('id', id);
    if (error) return { error: error.message };
    return { error: null };
  } catch (ex: unknown) {
    return { error: getErrorMessage(ex, 'Failed to delete cost rate entry.') };
  }
}

export async function savePaviaPlantConfig(
  getClient: PaviaApiClientFactory,
  input: {
    basePayload: Record<string, unknown>;
    fullPayload: Record<string, unknown>;
    belcySerialFallback: string | null;
    cleanedLabels: PaviaMeterLabels;
    cleanedCustom: readonly PaviaCustomMeterDef[];
  },
): Promise<{ data: PaviaPlantConfigRow | null; error: string | null }> {
  try {
    const sb = getClient();
    let res: { data: unknown; error: { code?: string; message: string } | null } = await sb
      .from('pavia_plant_config')
      .upsert(input.fullPayload, { onConflict: 'organization_id' })
      .select(PAVIA_PLANT_CONFIG_COLUMNS)
      .single();

    if (
      res.error &&
      /42703|PGRST204|belcy_meter_serial|meter_labels|custom_meters/i.test(
        `${res.error.code ?? ''} ${res.error.message ?? ''}`,
      )
    ) {
      res = await sb
        .from('pavia_plant_config')
        .upsert(input.basePayload, { onConflict: 'organization_id' })
        .select(PAVIA_PLANT_CONFIG_COLUMNS_LEGACY)
        .single();
    }

    if (res.error) return { data: null, error: res.error.message };
    const saved = (res.data ?? {}) as PaviaPlantConfigRow;
    return {
      data: {
        ...DEFAULT_PAVIA_PLANT_CONFIG,
        ...saved,
        belcy_meter_serial: saved.belcy_meter_serial ?? input.belcySerialFallback,
        meter_labels: (saved.meter_labels ?? input.cleanedLabels) as PaviaMeterLabels,
        custom_meters: normalizeCustomMeters(saved.custom_meters ?? input.cleanedCustom),
      },
      error: null,
    };
  } catch (ex: unknown) {
    return { data: null, error: getErrorMessage(ex, 'Failed to save Pavia Plant technical settings.') };
  }
}

export async function savePaviaDailyReading(
  getClient: PaviaApiClientFactory,
  input: {
    fullPayload: Record<string, unknown>;
    legacyPayload: Record<string, unknown>;
  },
): Promise<{ data: PaviaDailyReadingRow | null; error: string | null }> {
  try {
    const sb = getClient();
    let res: { data: unknown; error: { code?: string; message: string } | null } = await sb
      .from('pavia_plant_daily_readings')
      .upsert(input.fullPayload, { onConflict: 'id' })
      .select(PAVIA_DAILY_READING_COLUMNS)
      .single();

    if (
      res.error &&
      /42703|PGRST204|belcy_commercial_m3|custom_meter_readings|meter_photo|product_tank|active_pumps|clarifier_desludging/i.test(
        `${res.error.code ?? ''} ${res.error.message ?? ''}`,
      )
    ) {
      res = await sb
        .from('pavia_plant_daily_readings')
        .upsert(input.legacyPayload, { onConflict: 'id' })
        .select(PAVIA_DAILY_READING_COLUMNS_LEGACY)
        .single();
    }

    if (res.error) return { data: null, error: res.error.code==='23505' ? 'Conflict: Pavia readings already saved for this date. Reload the daily form.' : res.error.message };
    return { data: res.data as PaviaDailyReadingRow, error: null };
  } catch (ex: unknown) {
    return { data: null, error: getErrorMessage(ex, 'Failed to save Pavia Plant daily meter reading.') };
  }
}

export async function uploadPaviaMeterPhoto(
  getClient: PaviaApiClientFactory,
  orgId: string,
  file: File,
) {
  return uploadActivityPhoto(getClient(), orgId, file, { filePrefix: 'pavia-meter-' });
}
