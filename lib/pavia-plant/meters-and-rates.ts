import { addIsoDays } from '../date.ts';
import { isPaviaPlantSite } from '../chemical-dosing.ts';
import { CHLORINE_REAGENT_ITEM_CODE } from '../chlorine-reagent.ts';
import {
  DESLUDGING_ACTIVITY_TYPE,
  extractDesludgingSummary,
  isDesludgingSite,
} from '../desludging.ts';
import {
  DEFAULT_PAVIA_METER_LABELS,
  type MeterDeltaResult,
  type PaviaCostRateRow,
  type PaviaCustomMeterDef,
  type PaviaCustomMeterPfdStage,
  type PaviaCustomMeterUnit,
  type PaviaDailyReadingRow,
  type PaviaDayDesludgingSummary,
  type PaviaEffectiveRates,
  type PaviaMeterKey,
  type PaviaMeterResetSpec,
  type PaviaPlantActivityRow,
  type PaviaPlantConfigRow,
} from './types.ts';

export function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function nonNegNum(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

export function posNumOrZero(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export function optNonNegNum(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export function avgOrNull(nums: readonly number[], dec = 2): number | null {
  if (nums.length === 0) return null;
  const total = nums.reduce((acc, n) => acc + n, 0);
  const pow = 10 ** dec;
  return Math.round((total / nums.length) * pow) / pow;
}

export function isoDayDiff(earlier: string, later: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(earlier) || !/^\d{4}-\d{2}-\d{2}$/.test(later)) return null;
  const t1 = Date.parse(`${earlier}T00:00:00Z`);
  const t2 = Date.parse(`${later}T00:00:00Z`);
  if (!Number.isFinite(t1) || !Number.isFinite(t2)) return null;
  return Math.round((t2 - t1) / 86_400_000);
}

export function summarizePaviaDesludgingForDate(
  dateYmd: string,
  activities: readonly PaviaPlantActivityRow[],
  legacyReading?: Pick<PaviaDailyReadingRow, 'clarifier_desludging'> | null,
): PaviaDayDesludgingSummary {
  let floc1Runs = 0;
  let floc2Runs = 0;
  let floc3Runs = 0;
  let clarifier1Runs = 0;
  let clarifier2Runs = 0;
  let hasActivityLogs = false;

  for (const a of activities) {
    if (a.is_sample || a.activity_type !== DESLUDGING_ACTIVITY_TYPE) continue;
    if (a.activity_date !== dateYmd) continue;
    if (!isPaviaPlantSite(a.site_or_well) && !isDesludgingSite(a.site_or_well)) continue;
    const summary = extractDesludgingSummary(a.details ?? {}, a.site_or_well);
    if (summary.units.length === 0) continue;
    hasActivityLogs = true;
    for (const unit of summary.units) {
      if (unit === 'Pavia Plant Floc Tank 1') floc1Runs += summary.runsPerUnit;
      else if (unit === 'Pavia Plant Floc Tank 2') floc2Runs += summary.runsPerUnit;
      else if (unit === 'Pavia Plant Floc Tank 3') floc3Runs += summary.runsPerUnit;
      else if (unit === 'Pavia Plant Clarifier 1') clarifier1Runs += summary.runsPerUnit;
      else if (unit === 'Pavia Plant Clarifier 2') clarifier2Runs += summary.runsPerUnit;
    }
  }

  let source: 'activities' | 'legacy' | 'none' = hasActivityLogs ? 'activities' : 'none';
  if (clarifier1Runs === 0 && legacyReading?.clarifier_desludging?.clarifier1Runs) {
    const leg1 = nonNegNum(legacyReading.clarifier_desludging.clarifier1Runs);
    if (leg1 > 0) {
      clarifier1Runs = leg1;
      if (source === 'none') source = 'legacy';
    }
  }
  if (clarifier2Runs === 0 && legacyReading?.clarifier_desludging?.clarifier2Runs) {
    const leg2 = nonNegNum(legacyReading.clarifier_desludging.clarifier2Runs);
    if (leg2 > 0) {
      clarifier2Runs = leg2;
      if (source === 'none') source = 'legacy';
    }
  }

  return {
    floc1Runs,
    floc2Runs,
    floc3Runs,
    clarifier1Runs,
    clarifier2Runs,
    totalRuns: floc1Runs + floc2Runs + floc3Runs + clarifier1Runs + clarifier2Runs,
    source,
  };
}

export function isMissingPaviaPlantTableError(
  err: { code?: string; message?: string } | null | undefined,
): boolean {
  if (!err) return false;
  if (err.code === '42P01' || err.code === 'PGRST205') return true;
  const msg = err.message ?? '';
  return /(pavia_plant_daily_readings|pavia_plant_cost_rates|pavia_plant_config).*does not exist|could not find the table.*(pavia_plant_daily_readings|pavia_plant_cost_rates|pavia_plant_config)/i.test(
    msg,
  );
}

export function enumerateIsoDates(fromDate: string, toDate: string): string[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fromDate) || !/^\d{4}-\d{2}-\d{2}$/.test(toDate) || fromDate > toDate) {
    return [];
  }
  const out: string[] = [];
  let cur = fromDate;
  for (let guard = 0; guard < 366; guard += 1) {
    out.push(cur);
    if (cur >= toDate) break;
    cur = addIsoDays(cur, 1);
  }
  return out;
}

const VALID_CUSTOM_UNITS = new Set<PaviaCustomMeterUnit>(['m³', 'kWh', 'L', 'units']);
const VALID_PFD_STAGES = new Set<PaviaCustomMeterPfdStage>([
  'none',
  'intake_dosing',
  'flocculation',
  'clarification',
  'settling',
  'pre_mmf_feed',
  'filtration',
  'product_storage',
  'distribution',
]);

export function resolvePaviaMeterLabel(
  config: Partial<PaviaPlantConfigRow> | null | undefined,
  key: PaviaMeterKey,
  opts?: { short?: boolean },
): string {
  const raw = config?.meter_labels?.[key];
  const custom = typeof raw === 'string' ? raw.trim() : '';
  if (custom) return custom;
  const def = DEFAULT_PAVIA_METER_LABELS[key];
  return opts?.short ? def.shortLabel : def.label;
}

export function normalizeCustomMeters(raw: unknown): PaviaCustomMeterDef[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: PaviaCustomMeterDef[] = [];
  raw.forEach((item, idx) => {
    if (!item || typeof item !== 'object') return;
    const obj = item as Record<string, unknown>;
    const key = typeof obj.key === 'string' ? obj.key.trim() : '';
    const name = typeof obj.name === 'string' ? obj.name.trim() : '';
    if (!key || !name || seen.has(key)) return;
    seen.add(key);
    const rawUnit = typeof obj.unit === 'string' ? (obj.unit.trim() as PaviaCustomMeterUnit) : 'm³';
    const unit: PaviaCustomMeterUnit = VALID_CUSTOM_UNITS.has(rawUnit) ? rawUnit : 'm³';
    const rawStage = typeof obj.pfdStage === 'string' ? (obj.pfdStage.trim() as PaviaCustomMeterPfdStage) : 'none';
    const pfdStage: PaviaCustomMeterPfdStage = VALID_PFD_STAGES.has(rawStage) ? rawStage : 'none';
    const shortRaw = typeof obj.shortLabel === 'string' ? obj.shortLabel.trim() : '';
    const pipeRaw = typeof obj.pipeSize === 'string' ? obj.pipeSize.trim() : '';
    const serialRaw = typeof obj.serial === 'string' ? obj.serial.trim() : '';
    out.push({
      key,
      name,
      shortLabel: shortRaw || null,
      unit,
      pipeSize: pipeRaw || null,
      serial: serialRaw || null,
      pfdStage,
      countAsDelivered: unit === 'm³' ? Boolean(obj.countAsDelivered) : false,
      isRequired: Boolean(obj.isRequired),
      isActive: obj.isActive !== false,
      sortOrder: Number.isFinite(Number(obj.sortOrder)) ? Number(obj.sortOrder) : (idx + 1) * 10,
    });
  });
  return out.sort((a, b) => a.sortOrder - b.sortOrder);
}

export function getActiveCustomMeters(config: Partial<PaviaPlantConfigRow> | null | undefined): PaviaCustomMeterDef[] {
  return normalizeCustomMeters(config?.custom_meters).filter((m) => m.isActive);
}

export function buildCustomMeterKey(name: string, existingKeys: ReadonlySet<string> | readonly string[]): string {
  const taken = existingKeys instanceof Set ? existingKeys : new Set(existingKeys);
  const slug =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 32) || 'meter';
  const base = `custom_${slug}`;
  if (!taken.has(base)) return base;
  for (let i = 2; i < 1000; i += 1) {
    const cand = `${base}_${i}`;
    if (!taken.has(cand)) return cand;
  }
  return `${base}_${Date.now()}`;
}

export function computeMeterDelta(
  prevReading: number | null | undefined,
  currReading: number | null | undefined,
  resetSpec?: PaviaMeterResetSpec | null,
): MeterDeltaResult {
  const curr = optNonNegNum(currReading);
  const prev = optNonNegNum(prevReading);
  if (curr === null || prev === null) {
    return { delta: null, isNegativeAnomaly: false, wasReset: false };
  }

  if (resetSpec?.replaced) {
    const prevFinal = optNonNegNum(resetSpec.prevFinalReading) ?? prev;
    const newStart = optNonNegNum(resetSpec.newStartReading) ?? 0;
    const oldPart = Math.max(0, prevFinal - prev);
    const newPart = Math.max(0, curr - newStart);
    return {
      delta: round3(oldPart + newPart),
      isNegativeAnomaly: false,
      wasReset: true,
    };
  }

  const diff = round3(curr - prev);
  if (diff < 0) {
    return { delta: null, isNegativeAnomaly: true, wasReset: false };
  }
  return { delta: diff, isNegativeAnomaly: false, wasReset: false };
}

/**
 * Resolves effective-dated tariff & unit costs for `date`, falling back to `plantConfig.power_meter_multiplier`
 * whenever no rate override is loaded (e.g. for operators) and to `consumable_items.unit_cost` for materials.
 */
export function resolveEffectiveRates(
  date: string,
  rateHistory: readonly PaviaCostRateRow[],
  consumableUnitCostsByCode: ReadonlyMap<string, number> = new Map(),
  plantConfig?: Partial<PaviaPlantConfigRow> | null,
): PaviaEffectiveRates {
  const sorted = rateHistory
    .slice()
    .sort((a, b) => a.effective_date.localeCompare(b.effective_date));

  let matched: PaviaCostRateRow | null = null;
  for (const row of sorted) {
    if (row.effective_date <= date) matched = row;
    else break;
  }

  const pickCost = (override: number | null | undefined, code: string): number => {
    const ov = optNonNegNum(override);
    if (ov !== null) return ov;
    return nonNegNum(consumableUnitCostsByCode.get(code) ?? 0);
  };

  const configMult = Number(plantConfig?.power_meter_multiplier ?? 0);
  const rateMult = Number(matched?.power_meter_multiplier ?? 0);
  const effectiveMultiplier =
    Number.isFinite(configMult) && configMult > 0
      ? configMult
      : Number.isFinite(rateMult) && rateMult > 0 && matched
        ? rateMult
        : 1;

  return {
    effectiveDate: matched?.effective_date ?? null,
    powerRatePerKwh: nonNegNum(matched?.power_rate_per_kwh ?? 0),
    powerMeterMultiplier: effectiveMultiplier,
    pacCostPerKg: pickCost(matched?.pac_cost_per_kg, 'PAC'),
    polymerCostPerKg: pickCost(matched?.polymer_cost_per_kg, 'POLYMER_CATIONIC'),
    chlorineGranCostPerKg: pickCost(matched?.chlorine_gran_cost_per_kg, 'CHLORINE_GRAN'),
    chlorineLiqCostPerL: pickCost(matched?.chlorine_liq_cost_per_l, 'CHLORINE_LIQ'),
    chlorineReagentCostPerPc: pickCost(null, CHLORINE_REAGENT_ITEM_CODE),
    bagFilter5umCostPerPc: pickCost(matched?.bag_filter_5um_cost_per_pc, 'BAG_FILTER_5UM'),
    dieselCostPerL: pickCost(matched?.diesel_cost_per_l, 'DIESEL'),
  };
}
