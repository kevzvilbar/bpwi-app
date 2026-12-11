/**
 * Pure domain calculation engine for Pavia Plant Daily Operations, Water Balance,
 * Chemical & Backwash Integration, Bag Filter Tracking, Water Quality & Alerts,
 * Genset Diesel Energy Costing, Equipment Train Health, Stock Runway, and Compliance.
 *
 * Cost confidentiality note:
 * - Costs are calculated from `pavia_plant_cost_rates` + `consumable_items.unit_cost` when available.
 * - Technical settings (`power_meter_multiplier`, serials, thresholds) live in `pavia_plant_config`
 *   and apply identically for all roles without exposing ₱ prices to non-manager/non-admin roles.
 * - UI and CSV layers pass `{ includeCosts: canManageCosts }` so operators NEVER receive ₱ columns.
 *
 * Intentionally free of `@/` path-alias imports so `node --test` executes it directly.
 */

import { csvEscape } from './csv.ts';
import { addIsoDays } from './date.ts';
import { isPaviaPlantSite, CHEMICAL_DOSING_ACTIVITY_TYPE, roundChemQty } from './chemical-dosing.ts';
import {
  BAG_FILTER_ACTIVITY_TYPE,
  extractBagFilterCounts,
  PAVIA_BAG_FILTER_HOUSINGS,
} from './bag-filter.ts';
import { CHLORINE_REFILL_ACTIVITY_TYPE } from './chlorine-refill.ts';
import {
  CHLORINE_REAGENT_ITEM_CODE,
  extractChlorineReagentSachets,
} from './chlorine-reagent.ts';
import {
  DESLUDGING_ACTIVITY_TYPE,
  extractDesludgingSummary,
  isDesludgingSite,
} from './desludging.ts';
import { extractBackwashWaterLoss } from './water-loss-tabulation.ts';
import { hydrateBackwashVolumeMode, isEstimatedBackwashMode } from './backwash-volume.ts';
import { applyMeterFlags } from './pavia-meter-flags.ts';
import type { PaviaDayMetrics, PaviaMeterWindow, PaviaPeriodTotals, PaviaProducedBasis } from './pavia-plant-metrics-types.ts';

export type { PaviaDayMetrics, PaviaMeterFlag, PaviaMeterFlagKind, PaviaMeterWindow, PaviaPeriodTotals, PaviaProducedBasis } from './pavia-plant-metrics-types.ts';
export { METER_UNUSUAL_DEVIATION } from './pavia-meter-flags.ts';
import { backwashIncludesUnit, isPaviaMmfBackwash, parseBackwashUnits, PAVIA_MMF_UNITS } from './backwash-units.ts';
import {
  evaluateWaterQualityComplianceAlerts,
  extractActivityWaterQuality,
} from './water-quality.ts';

export type PaviaMeterKey =
  | 'power_meter_kwh'
  | 'intake_raw_m3'
  | 'pre_mmf_m3'
  | 'post_bf_product_m3'
  | 'belcy_commercial_m3'
  | 'distribution_m3'
  | 'free_water_m3';

export type PaviaCustomMeterUnit = 'm³' | 'kWh' | 'L' | 'units';

export type PaviaCustomMeterPfdStage =
  | 'none'
  | 'intake_dosing'
  | 'flocculation'
  | 'clarification'
  | 'settling'
  | 'pre_mmf_feed'
  | 'filtration'
  | 'product_storage'
  | 'distribution';

export interface PaviaCustomMeterDef {
  key: string;
  name: string;
  shortLabel?: string | null;
  unit: PaviaCustomMeterUnit;
  pipeSize?: string | null;
  serial?: string | null;
  pfdStage?: PaviaCustomMeterPfdStage;
  countAsDelivered?: boolean;
  isRequired?: boolean;
  isActive: boolean;
  sortOrder: number;
}

export type PaviaMeterLabels = Partial<Record<PaviaMeterKey, string>>;

export const DEFAULT_PAVIA_METER_LABELS: Record<PaviaMeterKey, { label: string; shortLabel: string; unit: string }> = {
  power_meter_kwh: { label: 'Power Meter Reading', shortLabel: 'Power', unit: 'kWh' },
  intake_raw_m3: { label: 'Intake Raw Water Meter', shortLabel: 'Intake', unit: 'm³' },
  pre_mmf_m3: { label: 'After Settling / Pre-MMF Water Meter', shortLabel: 'Pre-MMF', unit: 'm³' },
  post_bf_product_m3: { label: 'Post-BF Product Water Meter', shortLabel: 'Post-BF', unit: 'm³' },
  belcy_commercial_m3: { label: 'Belcy Bldg. Meter (1" Commercial)', shortLabel: 'Belcy Bldg. (1")', unit: 'm³' },
  distribution_m3: { label: 'Distribution Water Meter', shortLabel: 'Dist', unit: 'm³' },
  free_water_m3: { label: 'Free Community Water Meter', shortLabel: 'Free', unit: 'm³' },
};

export interface PaviaMeterResetSpec {
  replaced?: boolean;
  prevFinalReading?: number | null;
  newStartReading?: number | null;
}

export type PaviaMeterResetFlags = Record<string, PaviaMeterResetSpec | undefined>;

export interface PaviaProductTankLevels {
  tank1Pct?: number | null;
  tank2Pct?: number | null;
  tank3Pct?: number | null;
  tank4Pct?: number | null;
}

export type PumpDutyMode = 'main' | 'spare' | 'both' | null;

export interface PaviaActivePumps {
  preMmfBooster?: PumpDutyMode;
  distBooster?: PumpDutyMode;
}

export interface PaviaClarifierDesludging {
  clarifier1Runs?: number | null;
  clarifier2Runs?: number | null;
}

export interface PaviaPlantConfigRow {
  id?: string;
  organization_id?: string;
  power_meter_multiplier: number;
  target_reading_time: string;
  power_meter_serial?: string | null;
  intake_meter_serial?: string | null;
  pre_mmf_meter_serial?: string | null;
  post_bf_meter_serial?: string | null;
  belcy_meter_serial?: string | null;
  distribution_meter_serial?: string | null;
  free_water_meter_serial?: string | null;
  meter_labels?: PaviaMeterLabels | null;
  custom_meters?: readonly PaviaCustomMeterDef[] | null;
  min_recovery_pct: number;
  max_specific_energy_kwh_m3: number;
  max_product_turbidity_ntu: number;
  max_clarifier_loss_pct: number;
  max_pac_dose_mg_l: number;
}

export const DEFAULT_PAVIA_PLANT_CONFIG: PaviaPlantConfigRow = {
  power_meter_multiplier: 1,
  target_reading_time: '08:00:00',
  meter_labels: {},
  custom_meters: [],
  min_recovery_pct: 75,
  max_specific_energy_kwh_m3: 1.0,
  max_product_turbidity_ntu: 1.0,
  max_clarifier_loss_pct: 15,
  max_pac_dose_mg_l: 60,
};

export interface PaviaDailyReadingRow {
  id: string;
  organization_id?: string;
  reading_date: string;
  reading_time: string | null;
  power_meter_kwh: number;
  intake_raw_m3: number;
  pre_mmf_m3: number;
  post_bf_product_m3: number | null;
  belcy_commercial_m3?: number | null;
  distribution_m3: number;
  free_water_m3: number;
  custom_meter_readings?: Record<string, number | null | undefined> | null;
  meter_reset_flags?: PaviaMeterResetFlags | null;
  meter_photo_urls?: string[] | null;
  meter_photo_storage_paths?: string[] | null;
  product_tank_levels?: PaviaProductTankLevels | null;
  active_pumps?: PaviaActivePumps | null;
  clarifier_desludging?: PaviaClarifierDesludging | null;
  logged_by?: string | null;
  logged_by_operator_id?: string | null;
  verified_by?: string | null;
  verified_at?: string | null;
  notes?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface PaviaCostRateRow {
  id: string;
  organization_id?: string;
  effective_date: string;
  power_rate_per_kwh: number;
  power_meter_multiplier: number;
  pac_cost_per_kg: number | null;
  polymer_cost_per_kg: number | null;
  chlorine_gran_cost_per_kg: number | null;
  chlorine_liq_cost_per_l: number | null;
  bag_filter_5um_cost_per_pc: number | null;
  diesel_cost_per_l?: number | null;
  notes?: string | null;
  updated_by?: string | null;
}

export interface PaviaEffectiveRates {
  effectiveDate: string | null;
  powerRatePerKwh: number;
  powerMeterMultiplier: number;
  pacCostPerKg: number;
  polymerCostPerKg: number;
  chlorineGranCostPerKg: number;
  chlorineLiqCostPerL: number;
  chlorineReagentCostPerPc: number;
  bagFilter5umCostPerPc: number;
  dieselCostPerL: number;
}

export interface PaviaPlantActivityRow {
  id: string;
  activity_date: string;
  activity_type: string;
  status?: string;
  site_or_well: string | null;
  started_at?: string | null;
  completed_at?: string | null;
  details: Record<string, unknown> | null;
  is_sample?: boolean | null;
}

export interface MeterDeltaResult {
  delta: number | null;
  isNegativeAnomaly: boolean;
  wasReset: boolean;
}

export interface PaviaPlantCompliance {
  expectedDays: number;
  loggedDays: number;
  missingDates: string[];
  todayLogged: boolean;
  currentStreakDays: number;
}

export interface PaviaPlantSummary {
  fromDate: string;
  toDate: string;
  days: PaviaDayMetrics[];
  totals: PaviaPeriodTotals;
  compliance: PaviaPlantCompliance;
}

export interface PaviaStockRunwayItem {
  code: string;
  label: string;
  unit: string;
  currentBalance: number;
  lowThreshold: number;
  avgDailyBurn: number;
  daysRemaining: number | null;
  status: 'out' | 'critical' | 'low' | 'ok';
}

export interface PaviaPlantAlert {
  id: string;
  tone: 'danger' | 'warn' | 'info';
  title: string;
  detail: string;
}

export interface PaviaMmfUnitHealth {
  unitName: 'MMF 1' | 'MMF 2' | 'MMF 3' | 'MMF 4';
  runs: number;
  totalBackwashM3: number;
  lastBackwashDate: string | null;
  daysSinceBackwash: number | null;
  latestDeltaPsi: number | null;
  latestEndTurbidityNtu: number | null;
  latestClarity: string | null;
}

export interface PaviaBfHousingHealth {
  housing: string;
  mmfGroup: 'MMF 1' | 'MMF 2' | 'MMF 3' | 'MMF 4';
  lastChangedDate: string | null;
  daysSinceChange: number | null;
  lastMode: 'new' | 'washed' | 'mixed' | 'unlogged';
  swapCount: number;
}

export interface PaviaAssetHealth {
  mmfUnits: PaviaMmfUnitHealth[];
  bfHousings: PaviaBfHousingHealth[];
  floc1Runs: number;
  floc2Runs: number;
  floc3Runs: number;
  clarifier1Runs: number;
  clarifier2Runs: number;
  desludgeWaterLossM3: number;
  latestTankLevels: PaviaProductTankLevels | null;
  latestTankDate: string | null;
  preMmfPumpCounts: { main: number; spare: number; both: number; latest: PumpDutyMode };
  distPumpCounts: { main: number; spare: number; both: number; latest: PumpDutyMode };
}

export interface PaviaDayDesludgingSummary {
  floc1Runs: number;
  floc2Runs: number;
  floc3Runs: number;
  clarifier1Runs: number;
  clarifier2Runs: number;
  totalRuns: number;
  source: 'activities' | 'legacy' | 'none';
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

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function nonNegNum(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

function posNumOrZero(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function optNonNegNum(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function isoDayDiff(earlier: string, later: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(earlier) || !/^\d{4}-\d{2}-\d{2}$/.test(later)) return null;
  const t1 = Date.parse(`${earlier}T00:00:00Z`);
  const t2 = Date.parse(`${later}T00:00:00Z`);
  if (!Number.isFinite(t1) || !Number.isFinite(t2)) return null;
  return Math.round((t2 - t1) / 86_400_000);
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

function extractActivitySignals(act: PaviaPlantActivityRow) {
  const out = {
    pacKg: 0,
    polymerKg: 0,
    chlorineGranKg: 0,
    chlorineLiqL: 0,
    chlorineReagentPcs: 0,
    backwashM3: 0,
    backwashRuns: 0,
    backwashUnmeteredRuns: 0,
    backwashEstimatedRuns: 0,
    newBagFilters: 0,
    washedBagFilters: 0,
    washedReturnedBagFilters: 0,
    discardedBagFilters: 0,
    rawTurbiditySamples: [] as number[],
    productTurbiditySamples: [] as number[],
    rawTdsSamples: [] as number[],
    productTdsSamples: [] as number[],
    phSamples: [] as number[],
    chlorineResidualSamples: [] as number[],
    gensetDieselL: 0,
    gensetRunHours: 0,
  };
  const d = act.details && typeof act.details === 'object' ? act.details : {};

  if (act.activity_type === CHEMICAL_DOSING_ACTIVITY_TYPE) {
    let pac = posNumOrZero(d.pacKg);
    if (pac <= 0) {
      const amt = posNumOrZero(d.pacAmount);
      if (amt > 0) {
        const u = String(d.pacUnit ?? 'kg').trim().toLowerCase();
        pac = u === 'sack' || u === 'sacks' || u === 'bag' || u === 'bags' ? roundChemQty(amt * 25) : roundChemQty(amt);
      }
    }
    let poly = posNumOrZero(d.polymerKg);
    if (poly <= 0) {
      const amt = posNumOrZero(d.polymerAmount);
      if (amt > 0) {
        const u = String(d.polymerUnit ?? 'kg').trim().toLowerCase();
        poly =
          u === 'sack' || u === 'sacks' || u === 'bag' || u === 'bags'
            ? roundChemQty(amt * 25)
            : u === 'g' || u === 'gram' || u === 'grams' || u === 'gm'
              ? roundChemQty(amt / 1000)
              : roundChemQty(amt);
      }
    }
    out.pacKg = pac;
    out.polymerKg = poly;
  } else if (act.activity_type === CHLORINE_REFILL_ACTIVITY_TYPE) {
    const qty = posNumOrZero(d.amountAdded);
    if (qty > 0) {
      const chem = String(d.chemicalType ?? '').toLowerCase();
      const unit = String(d.amountUnit ?? '').trim().toLowerCase();
      if (/(sodium|liquid|12\.5)/i.test(chem) || unit === 'l' || unit === 'liter' || unit === 'liters') {
        out.chlorineLiqL = roundChemQty(qty);
      } else {
        out.chlorineGranKg = roundChemQty(qty);
      }
    }
    out.chlorineReagentPcs = extractChlorineReagentSachets(d);
  } else if (act.activity_type === 'backwash') {
    // Only MMF backwash is taken out of Pre-MMF (older entries with no unit or legacy "Pavia Plant" fallback count as MMF).
    if (isPaviaMmfBackwash(d.filterUnits, d.filterUnit)) {
      const bw = extractBackwashWaterLoss(d, act.started_at, act.completed_at);
      out.backwashRuns = 1;
      out.backwashM3 = bw.volumeM3 ?? 0;
      if (bw.volumeM3 === null) out.backwashUnmeteredRuns = 1;
      else if (isEstimatedBackwashMode(hydrateBackwashVolumeMode(d))) out.backwashEstimatedRuns = 1;
    }
  } else if (act.activity_type === BAG_FILTER_ACTIVITY_TYPE) {
    const counts = extractBagFilterCounts(d);
    out.newBagFilters = counts.newCount;
    out.washedBagFilters = counts.washedCount;
    out.washedReturnedBagFilters = counts.washedReturnedCount;
    out.discardedBagFilters = counts.discardedCount;
  } else if (act.activity_type === 'water_sampling' || act.activity_type === 'pump_monitoring') {
    const wq = extractActivityWaterQuality({
      activity_type: act.activity_type,
      site_or_well: act.site_or_well ?? 'Pavia Plant',
      details: d,
    });
    if (wq.rawTurbidityNtu !== null) out.rawTurbiditySamples.push(wq.rawTurbidityNtu);
    if (wq.productTurbidityNtu !== null) out.productTurbiditySamples.push(wq.productTurbidityNtu);
    if (wq.rawTdsPpm !== null) out.rawTdsSamples.push(wq.rawTdsPpm);
    if (wq.productTdsPpm !== null) out.productTdsSamples.push(wq.productTdsPpm);
    const ph = optNonNegNum(d.phLevel);
    const cl = optNonNegNum(d.chlorineResidual);
    if (ph !== null) out.phSamples.push(ph);
    if (cl !== null) out.chlorineResidualSamples.push(cl);
    out.chlorineReagentPcs = extractChlorineReagentSachets(d);
  } else if (act.activity_type === 'tank_cleaning') {
    out.chlorineReagentPcs = extractChlorineReagentSachets(d);
  } else if (act.activity_type === 'genset_fuel_refill') {
    const liters = posNumOrZero(d.litersAdded);
    const fuel = String(d.fuelType ?? 'Diesel').toLowerCase();
    if (liters > 0 && fuel !== 'gasoline') {
      out.gensetDieselL = round3(liters);
    }
  } else if (act.activity_type === 'genset_monitoring') {
    const runHrs = posNumOrZero(d.runningHours);
    if (runHrs > 0) out.gensetRunHours = round2(runHrs);
    const initF = optNonNegNum(d.gensetInitialFuel);
    const finF = optNonNegNum(d.gensetFinalFuel);
    if (initF !== null && finF !== null && initF > finF) {
      out.gensetDieselL = round3(initF - finF);
    }
  }

  return out;
}

function avgOrNull(nums: readonly number[], dec = 2): number | null {
  if (nums.length === 0) return null;
  const total = nums.reduce((acc, n) => acc + n, 0);
  const pow = 10 ** dec;
  return Math.round((total / nums.length) * pow) / pow;
}

export function buildPaviaPlantSummary(params: {
  fromDate: string;
  toDate: string;
  today: string;
  readings: readonly PaviaDailyReadingRow[];
  priorReading?: PaviaDailyReadingRow | null;
  /** First reading dated after `toDate`. Closes the last row's window in operating-day mode. */
  nextReading?: PaviaDailyReadingRow | null;
  /**
   * Date each row by operating day: meter deltas are (next reading − this day's reading), matched with this
   * day's own backwash and chemicals. Right when meters are read in the morning. Default false keeps the
   * older rule (this day's reading − previous reading).
   */
  alignToOperatingDay?: boolean;
  activities: readonly PaviaPlantActivityRow[];
  rateHistory?: readonly PaviaCostRateRow[];
  consumableUnitCostsByCode?: ReadonlyMap<string, number>;
  plantConfig?: Partial<PaviaPlantConfigRow> | null;
}): PaviaPlantSummary {
  const {
    fromDate,
    toDate,
    today,
    readings,
    priorReading = null,
    nextReading = null,
    alignToOperatingDay = false,
    activities,
    rateHistory = [],
    consumableUnitCostsByCode = new Map(),
    plantConfig = null,
  } = params;

  const readingsByDate = new Map<string, PaviaDailyReadingRow>();
  for (const r of readings) {
    if (r?.reading_date) readingsByDate.set(r.reading_date, r);
  }

  const allSortedReadings = [
    ...(priorReading ? [priorReading] : []),
    ...readings,
    ...(nextReading && !readingsByDate.has(nextReading.reading_date) ? [nextReading] : []),
  ]
    .filter((r) => Boolean(r?.reading_date))
    .sort((a, b) => a.reading_date.localeCompare(b.reading_date));

  const actAggByDate = new Map<
    string,
    {
      pacKg: number;
      polymerKg: number;
      chlorineGranKg: number;
      chlorineLiqL: number;
      chlorineReagentPcs: number;
      backwashM3: number;
      backwashRuns: number;
      backwashUnmeteredRuns: number;
      backwashEstimatedRuns: number;
      newBagFilters: number;
      washedBagFilters: number;
      washedReturnedBagFilters: number;
      discardedBagFilters: number;
      rawTurbiditySamples: number[];
      productTurbiditySamples: number[];
      rawTdsSamples: number[];
      productTdsSamples: number[];
      phSamples: number[];
      chlorineResidualSamples: number[];
      gensetDieselL: number;
      gensetRunHours: number;
    }
  >();

  const dateSet = new Set(enumerateIsoDates(fromDate, toDate));
  for (const act of activities) {
    if (act.is_sample === true) continue;
    if (!dateSet.has(act.activity_date)) continue;
    if (!isPaviaPlantSite(act.site_or_well) && !(act.activity_type === 'backwash' && /^pavia\s+plant\b/i.test((act.site_or_well ?? '').trim()))) continue;
    const agg = actAggByDate.get(act.activity_date) ?? {
      pacKg: 0,
      polymerKg: 0,
      chlorineGranKg: 0,
      chlorineLiqL: 0,
      chlorineReagentPcs: 0,
      backwashM3: 0,
      backwashRuns: 0,
      backwashUnmeteredRuns: 0,
      backwashEstimatedRuns: 0,
      newBagFilters: 0,
      washedBagFilters: 0,
      washedReturnedBagFilters: 0,
      discardedBagFilters: 0,
      rawTurbiditySamples: [],
      productTurbiditySamples: [],
      rawTdsSamples: [],
      productTdsSamples: [],
      phSamples: [],
      chlorineResidualSamples: [],
      gensetDieselL: 0,
      gensetRunHours: 0,
    };
    const ext = extractActivitySignals(act);
    agg.pacKg = round3(agg.pacKg + ext.pacKg);
    agg.polymerKg = round3(agg.polymerKg + ext.polymerKg);
    agg.chlorineGranKg = round3(agg.chlorineGranKg + ext.chlorineGranKg);
    agg.chlorineLiqL = round3(agg.chlorineLiqL + ext.chlorineLiqL);
    agg.chlorineReagentPcs += ext.chlorineReagentPcs;
    agg.backwashM3 = round3(agg.backwashM3 + ext.backwashM3);
    agg.backwashRuns += ext.backwashRuns;
    agg.backwashUnmeteredRuns += ext.backwashUnmeteredRuns;
    agg.backwashEstimatedRuns += ext.backwashEstimatedRuns;
    agg.newBagFilters += ext.newBagFilters;
    agg.washedBagFilters += ext.washedBagFilters;
    agg.washedReturnedBagFilters += ext.washedReturnedBagFilters;
    agg.discardedBagFilters += ext.discardedBagFilters;
    agg.rawTurbiditySamples.push(...ext.rawTurbiditySamples);
    agg.productTurbiditySamples.push(...ext.productTurbiditySamples);
    agg.rawTdsSamples.push(...ext.rawTdsSamples);
    agg.productTdsSamples.push(...ext.productTdsSamples);
    agg.phSamples.push(...ext.phSamples);
    agg.chlorineResidualSamples.push(...ext.chlorineResidualSamples);
    agg.gensetDieselL = round3(agg.gensetDieselL + ext.gensetDieselL);
    agg.gensetRunHours = round2(agg.gensetRunHours + ext.gensetRunHours);
    actAggByDate.set(act.activity_date, agg);
  }

  const days: PaviaDayMetrics[] = [];
  const allDates = enumerateIsoDates(fromDate, toDate);

  const configuredCustomMeters = normalizeCustomMeters(plantConfig?.custom_meters);

  for (const d of allDates) {
    const reading = readingsByDate.get(d) ?? null;
    const prev =
      allSortedReadings
        .filter((r) => r.reading_date < d)
        .sort((a, b) => b.reading_date.localeCompare(a.reading_date))[0] ?? null;

    const rates = resolveEffectiveRates(d, rateHistory, consumableUnitCostsByCode, plantConfig);
    const act = actAggByDate.get(d) ?? {
      pacKg: 0,
      polymerKg: 0,
      chlorineGranKg: 0,
      chlorineLiqL: 0,
      chlorineReagentPcs: 0,
      backwashM3: 0,
      backwashRuns: 0,
      backwashUnmeteredRuns: 0,
      backwashEstimatedRuns: 0,
      newBagFilters: 0,
      washedBagFilters: 0,
      washedReturnedBagFilters: 0,
      discardedBagFilters: 0,
      rawTurbiditySamples: [],
      productTurbiditySamples: [],
      rawTdsSamples: [],
      productTdsSamples: [],
      phSamples: [],
      chlorineResidualSamples: [],
      gensetDieselL: 0,
      gensetRunHours: 0,
    };

    // The meter window runs from `startR` to `endR`. Older rule: previous reading -> this day's reading.
    // Operating-day rule (morning readings): this day's reading -> the next reading, so row D holds D's own
    // flow, backwash and chemicals. Reset ("Meter replaced?") flags live on the reading that closes the window.
    const nextAfter = alignToOperatingDay
      ? (allSortedReadings.find((r) => r.reading_date > d) ?? null)
      : null;
    const startR = alignToOperatingDay ? reading : prev;
    const endR = alignToOperatingDay ? nextAfter : reading;
    const meterWindow: PaviaMeterWindow =
      startR && endR
        ? 'complete'
        : alignToOperatingDay && startR && d >= today
          ? 'pending'
          : 'incomplete';
    const meterSpanDays = startR && endR ? isoDayDiff(startR.reading_date, endR.reading_date) : null;
    const spanDates = alignToOperatingDay && endR && (meterSpanDays ?? 1) > 1 ? enumerateIsoDates(d, endR.reading_date).slice(0, -1) : [d];
    const spanBackwashM3 = spanDates.reduce((sum, x) => sum + (actAggByDate.get(x)?.backwashM3 ?? 0), 0); // all days a skipped reading covers

    const resets = endR?.meter_reset_flags ?? {};
    const pwrDelta = startR && endR ? computeMeterDelta(startR.power_meter_kwh, endR.power_meter_kwh, resets.power_meter_kwh) : null;
    const intakeDelta = startR && endR ? computeMeterDelta(startR.intake_raw_m3, endR.intake_raw_m3, resets.intake_raw_m3) : null;
    const preMmfDelta = startR && endR ? computeMeterDelta(startR.pre_mmf_m3, endR.pre_mmf_m3, resets.pre_mmf_m3) : null;
    const postBfDelta =
      startR && endR && endR.post_bf_product_m3 != null && startR.post_bf_product_m3 != null
        ? computeMeterDelta(startR.post_bf_product_m3, endR.post_bf_product_m3, resets.post_bf_product_m3)
        : null;
    const belcyDelta =
      startR && endR && endR.belcy_commercial_m3 != null && startR.belcy_commercial_m3 != null
        ? computeMeterDelta(startR.belcy_commercial_m3, endR.belcy_commercial_m3, resets.belcy_commercial_m3)
        : null;
    const distDelta = startR && endR ? computeMeterDelta(startR.distribution_m3, endR.distribution_m3, resets.distribution_m3) : null;
    const freeDelta = startR && endR ? computeMeterDelta(startR.free_water_m3, endR.free_water_m3, resets.free_water_m3) : null;

    const customMeterDeltas: Record<string, number | null> = {};
    let deliveredCustomM3 = 0;
    let hasDeliveredCustom = false;
    let customNegAnomaly = false;
    const currCustom = endR?.custom_meter_readings ?? {};
    const prevCustom = startR?.custom_meter_readings ?? {};
    for (const cm of configuredCustomMeters) {
      const cVal = currCustom[cm.key];
      const pVal = prevCustom[cm.key];
      if (startR && endR && cVal != null && pVal != null) {
        const res = computeMeterDelta(pVal, cVal, resets[cm.key]);
        customMeterDeltas[cm.key] = res.delta;
        if (res.isNegativeAnomaly) customNegAnomaly = true;
        if (res.delta !== null && cm.isActive && cm.unit === 'm³' && cm.countAsDelivered) {
          deliveredCustomM3 = round3(deliveredCustomM3 + res.delta);
          hasDeliveredCustom = true;
        }
      } else {
        customMeterDeltas[cm.key] = null;
      }
    }

    const hasNegativeAnomaly = Boolean(
      pwrDelta?.isNegativeAnomaly ||
        intakeDelta?.isNegativeAnomaly ||
        preMmfDelta?.isNegativeAnomaly ||
        postBfDelta?.isNegativeAnomaly ||
        belcyDelta?.isNegativeAnomaly ||
        distDelta?.isNegativeAnomaly ||
        freeDelta?.isNegativeAnomaly ||
        customNegAnomaly,
    );

    const powerRawDeltaKwh = pwrDelta?.delta ?? null;
    const powerKwh = powerRawDeltaKwh !== null ? round3(powerRawDeltaKwh * rates.powerMeterMultiplier) : null;
    const intakeRawM3 = intakeDelta?.delta ?? null;
    const preMmfM3 = preMmfDelta?.delta ?? null;
    const postBfProductM3 = postBfDelta?.delta ?? null;
    const postBfUsableM3 = postBfProductM3 === 0 && (preMmfM3 ?? 0) > 0 ? null : postBfProductM3; // 0 while water flows = not metering
    const belcyCommercialM3 = belcyDelta?.delta ?? null;
    const distributionM3 = distDelta?.delta ?? null;
    const freeWaterM3 = freeDelta?.delta ?? null;
    const extraDeliveredM3 = round3((belcyCommercialM3 ?? 0) + deliveredCustomM3);
    const totalDeliveredM3 =
      distributionM3 !== null
        ? round3(distributionM3 + (freeWaterM3 ?? 0) + extraDeliveredM3)
        : belcyCommercialM3 !== null || freeWaterM3 !== null || hasDeliveredCustom
          ? round3((freeWaterM3 ?? 0) + extraDeliveredM3)
          : null;

    const clarifierSettlingLossM3 =
      intakeRawM3 !== null && preMmfM3 !== null ? round3(intakeRawM3 - preMmfM3) : null;
    const filtrationLossM3 =
      preMmfM3 !== null && postBfUsableM3 !== null
        ? round3(preMmfM3 - postBfUsableM3 - spanBackwashM3)
        : null;
    const tankStorageVarianceM3 =
      postBfUsableM3 !== null && totalDeliveredM3 !== null
        ? round3(postBfUsableM3 - totalDeliveredM3)
        : null;
    const postMmfBalanceM3 =
      preMmfM3 !== null && totalDeliveredM3 !== null
        ? round3(preMmfM3 - spanBackwashM3 - totalDeliveredM3)
        : null;

    const recoveryPct =
      intakeRawM3 !== null && intakeRawM3 > 0 && totalDeliveredM3 !== null
        ? round2((totalDeliveredM3 / intakeRawM3) * 100)
        : null;
    const distributionRecoveryPct =
      intakeRawM3 !== null && intakeRawM3 > 0 && distributionM3 !== null
        ? round2((distributionM3 / intakeRawM3) * 100)
        : null;

    const specificEnergyDistKwhPerM3 =
      powerKwh !== null && distributionM3 !== null && distributionM3 > 0
        ? round3(powerKwh / distributionM3)
        : null;
    const specificEnergyDeliveredKwhPerM3 =
      powerKwh !== null && totalDeliveredM3 !== null && totalDeliveredM3 > 0
        ? round3(powerKwh / totalDeliveredM3)
        : null;

    const pacDoseMgL =
      intakeRawM3 !== null && intakeRawM3 > 0 && act.pacKg > 0
        ? round2((act.pacKg * 1000) / intakeRawM3)
        : null;
    const polymerDoseMgL =
      intakeRawM3 !== null && intakeRawM3 > 0 && act.polymerKg > 0
        ? round2((act.polymerKg * 1000) / intakeRawM3)
        : null;
    const chlorineDoseMgL =
      distributionM3 !== null && distributionM3 > 0 && act.chlorineGranKg > 0
        ? round2((act.chlorineGranKg * 1000) / distributionM3)
        : null;

    const pacCostPhp = round2(act.pacKg * rates.pacCostPerKg);
    const polymerCostPhp = round2(act.polymerKg * rates.polymerCostPerKg);
    const chlorineCostPhp = round2(
      act.chlorineGranKg * rates.chlorineGranCostPerKg + act.chlorineLiqL * rates.chlorineLiqCostPerL,
    );
    const chlorineReagentCostPhp = round2(act.chlorineReagentPcs * rates.chlorineReagentCostPerPc);
    const totalChemCostPhp = round2(pacCostPhp + polymerCostPhp + chlorineCostPhp + chlorineReagentCostPhp);
    const powerCostPhp = powerKwh !== null ? round2(powerKwh * rates.powerRatePerKwh) : null;
    const gensetDieselCostPhp = round2(act.gensetDieselL * rates.dieselCostPerL);
    const totalEnergyCostPhp = powerCostPhp !== null ? round2(powerCostPhp + gensetDieselCostPhp) : null;
    const productionCostPhp = totalEnergyCostPhp !== null ? round2(totalChemCostPhp + totalEnergyCostPhp) : null;
    const newBagFilterCostPhp = round2(act.newBagFilters * rates.bagFilter5umCostPerPc);
    const allInCostPhp = productionCostPhp !== null ? round2(productionCostPhp + newBagFilterCostPhp) : null;

    const unitCostBasisPhp = spanDates.length === 1 ? productionCostPhp : null;
    const costPerDistM3 =
      unitCostBasisPhp !== null && distributionM3 !== null && distributionM3 > 0
        ? round2(unitCostBasisPhp / distributionM3)
        : null;
    // Delivered volume is Distribution + Free + Belcy + custom meters. Without a working Distribution reading it
    // is only a partial sum (1 m³ of Free water would take the whole day's cost), so no per-m³ figure is given.
    const costPerDeliveredM3 =
      unitCostBasisPhp !== null &&
      distributionM3 !== null &&
      distributionM3 > 0 &&
      totalDeliveredM3 !== null &&
      totalDeliveredM3 > 0
        ? round2(unitCostBasisPhp / totalDeliveredM3)
        : null;

    // Produced into the product tanks: the Post-BF meter, else Pre-MMF less MMF backwash (drawn after Pre-MMF).
    let producedM3: number | null = null;
    let producedBasis: PaviaProducedBasis | null = null;
    if (postBfUsableM3 !== null) {
      producedM3 = postBfUsableM3;
      producedBasis = 'post_bf';
    } else if (preMmfM3 !== null && spanDates.every((x) => dateSet.has(x))) {
      const derived = round3(preMmfM3 - spanBackwashM3);
      if (derived >= 0) {
        producedM3 = derived;
        producedBasis = 'pre_mmf_less_backwash';
      }
    }
    const costPerProducedM3 =
      unitCostBasisPhp !== null && producedM3 !== null && producedM3 > 0
        ? round2(unitCostBasisPhp / producedM3)
        : null;

    days.push({
      date: d,
      reading,
      priorReadingDate: startR?.reading_date ?? null,
      hasBaseline: Boolean(startR && endR),
      hasNegativeAnomaly,
      meterWindow,
      meterWindowEndDate: endR?.reading_date ?? null,
      meterSpanDays,
      meterFlags: [],
      producedM3,
      producedBasis,
      producedIsDerived: producedBasis === 'pre_mmf_less_backwash',
      powerMeterMultiplier: rates.powerMeterMultiplier,
      powerRawDeltaKwh,
      powerKwh,
      intakeRawM3,
      preMmfM3,
      postBfProductM3,
      belcyCommercialM3,
      distributionM3,
      freeWaterM3,
      customMeterDeltas,
      totalDeliveredM3,
      clarifierSettlingLossM3,
      filtrationLossM3,
      tankStorageVarianceM3,
      postMmfBalanceM3,
      recoveryPct,
      distributionRecoveryPct,
      specificEnergyDistKwhPerM3,
      specificEnergyDeliveredKwhPerM3,
      pacKg: act.pacKg,
      polymerKg: act.polymerKg,
      chlorineGranKg: act.chlorineGranKg,
      chlorineLiqL: act.chlorineLiqL,
      chlorineReagentPcs: act.chlorineReagentPcs,
      pacDoseMgL,
      polymerDoseMgL,
      chlorineDoseMgL,
      backwashM3: act.backwashM3,
      backwashRuns: act.backwashRuns,
      backwashUnmeteredRuns: act.backwashUnmeteredRuns,
      backwashEstimatedRuns: act.backwashEstimatedRuns,
      newBagFilters: act.newBagFilters,
      washedBagFilters: act.washedBagFilters,
      washedReturnedBagFilters: act.washedReturnedBagFilters,
      discardedBagFilters: act.discardedBagFilters,
      rawTurbidityNtu: avgOrNull(act.rawTurbiditySamples, 2),
      productTurbidityNtu:
        act.productTurbiditySamples.length > 0 ? Math.max(...act.productTurbiditySamples) : null,
      rawTdsPpm: avgOrNull(act.rawTdsSamples, 0),
      productTdsPpm:
        act.productTdsSamples.length > 0 ? Math.round(Math.max(...act.productTdsSamples)) : null,
      phLevel: avgOrNull(act.phSamples, 2),
      chlorineResidualMgL: avgOrNull(act.chlorineResidualSamples, 2),
      gensetDieselL: act.gensetDieselL,
      gensetRunHours: act.gensetRunHours,
      rates,
      pacCostPhp,
      polymerCostPhp,
      chlorineCostPhp,
      chlorineReagentCostPhp,
      totalChemCostPhp,
      powerCostPhp,
      gensetDieselCostPhp,
      totalEnergyCostPhp,
      productionCostPhp,
      newBagFilterCostPhp,
      allInCostPhp,
      costPerDistM3,
      costPerDeliveredM3,
      costPerProducedM3,
    });
  }

  applyMeterFlags(days);

  const totals: PaviaPeriodTotals = {
    daysWithMeters: 0,
    daysWithPowerDelta: 0,
    powerKwh: 0,
    intakeRawM3: 0,
    preMmfM3: 0,
    postBfProductM3: 0,
    postBfDaysCount: 0,
    belcyCommercialM3: 0,
    belcyCommercialDaysCount: 0,
    distributionM3: 0,
    freeWaterM3: 0,
    customMeterTotals: {},
    totalDeliveredM3: 0,
    clarifierSettlingLossM3: 0,
    postMmfBalanceM3: 0,
    recoveryPct: null,
    distributionRecoveryPct: null,
    specificEnergyDistKwhPerM3: null,
    specificEnergyDeliveredKwhPerM3: null,
    pacKg: 0,
    polymerKg: 0,
    chlorineGranKg: 0,
    chlorineLiqL: 0,
    chlorineReagentPcs: 0,
    backwashM3: 0,
    backwashRuns: 0,
    newBagFilters: 0,
    washedBagFilters: 0,
    washedReturnedBagFilters: 0,
    discardedBagFilters: 0,
    avgRawTurbidityNtu: null,
    avgProductTurbidityNtu: null,
    maxProductTurbidityNtu: null,
    avgRawTdsPpm: null,
    avgProductTdsPpm: null,
    maxProductTdsPpm: null,
    avgPhLevel: null,
    avgChlorineResidualMgL: null,
    gensetDieselL: 0,
    gensetRunHours: 0,
    pacCostPhp: 0,
    polymerCostPhp: 0,
    chlorineCostPhp: 0,
    chlorineReagentCostPhp: 0,
    totalChemCostPhp: 0,
    powerCostPhp: 0,
    gensetDieselCostPhp: 0,
    totalEnergyCostPhp: 0,
    productionCostPhp: 0,
    newBagFilterCostPhp: 0,
    allInCostPhp: 0,
    costPerDistM3: null,
    costPerDeliveredM3: null,
    producedM3: 0,
    producedDaysCount: 0,
    costPerProducedM3: null,
  };

  // Per-m³ period costs only pair a day's cost with that same day's volume, so a day with no usable volume
  // cannot inflate the figure.
  let costOnDistDays = 0;
  let distOnCostDays = 0;
  let costOnDeliveredDays = 0;
  let deliveredOnCostDays = 0;
  let costOnProducedDays = 0;
  let producedOnCostDays = 0;

  const rawTurbs: number[] = [];
  const prodTurbs: number[] = [];
  const rawTdsList: number[] = [];
  const prodTdsList: number[] = [];
  const phs: number[] = [];
  const clRes: number[] = [];

  for (const day of days) {
    if (day.hasBaseline) totals.daysWithMeters += 1;
    if (day.powerKwh !== null) {
      totals.daysWithPowerDelta += 1;
      totals.powerKwh = round3(totals.powerKwh + day.powerKwh);
    }
    if (day.intakeRawM3 !== null) totals.intakeRawM3 = round3(totals.intakeRawM3 + day.intakeRawM3);
    if (day.preMmfM3 !== null) totals.preMmfM3 = round3(totals.preMmfM3 + day.preMmfM3);
    if (day.postBfProductM3 !== null) {
      totals.postBfProductM3 = round3(totals.postBfProductM3 + day.postBfProductM3);
      totals.postBfDaysCount += 1;
    }
    if (day.belcyCommercialM3 !== null) {
      totals.belcyCommercialM3 = round3(totals.belcyCommercialM3 + day.belcyCommercialM3);
      totals.belcyCommercialDaysCount += 1;
    }
    if (day.distributionM3 !== null) totals.distributionM3 = round3(totals.distributionM3 + day.distributionM3);
    if (day.freeWaterM3 !== null) totals.freeWaterM3 = round3(totals.freeWaterM3 + day.freeWaterM3);
    for (const [cKey, cVal] of Object.entries(day.customMeterDeltas)) {
      if (cVal !== null) {
        totals.customMeterTotals[cKey] = round3((totals.customMeterTotals[cKey] ?? 0) + cVal);
      }
    }
    if (day.totalDeliveredM3 !== null) totals.totalDeliveredM3 = round3(totals.totalDeliveredM3 + day.totalDeliveredM3);
    if (day.producedM3 !== null) {
      totals.producedM3 = round3(totals.producedM3 + day.producedM3);
      totals.producedDaysCount += 1;
    }
    if (day.costPerDistM3 !== null && day.productionCostPhp !== null && day.distributionM3 !== null) {
      costOnDistDays += day.productionCostPhp;
      distOnCostDays += day.distributionM3;
    }
    if (day.costPerDeliveredM3 !== null && day.productionCostPhp !== null && day.totalDeliveredM3 !== null) {
      costOnDeliveredDays += day.productionCostPhp;
      deliveredOnCostDays += day.totalDeliveredM3;
    }
    if (day.costPerProducedM3 !== null && day.productionCostPhp !== null && day.producedM3 !== null) {
      costOnProducedDays += day.productionCostPhp;
      producedOnCostDays += day.producedM3;
    }
    if (day.clarifierSettlingLossM3 !== null) {
      totals.clarifierSettlingLossM3 = round3(totals.clarifierSettlingLossM3 + day.clarifierSettlingLossM3);
    }
    if (day.postMmfBalanceM3 !== null) {
      totals.postMmfBalanceM3 = round3(totals.postMmfBalanceM3 + day.postMmfBalanceM3);
    }

    totals.pacKg = round3(totals.pacKg + day.pacKg);
    totals.polymerKg = round3(totals.polymerKg + day.polymerKg);
    totals.chlorineGranKg = round3(totals.chlorineGranKg + day.chlorineGranKg);
    totals.chlorineLiqL = round3(totals.chlorineLiqL + day.chlorineLiqL);
    totals.chlorineReagentPcs += day.chlorineReagentPcs;
    totals.backwashM3 = round3(totals.backwashM3 + day.backwashM3);
    totals.backwashRuns += day.backwashRuns;
    totals.newBagFilters += day.newBagFilters;
    totals.washedBagFilters += day.washedBagFilters;
    totals.washedReturnedBagFilters += day.washedReturnedBagFilters;
    totals.discardedBagFilters += day.discardedBagFilters;

    if (day.rawTurbidityNtu !== null) rawTurbs.push(day.rawTurbidityNtu);
    if (day.productTurbidityNtu !== null) prodTurbs.push(day.productTurbidityNtu);
    if (day.rawTdsPpm !== null) rawTdsList.push(day.rawTdsPpm);
    if (day.productTdsPpm !== null) prodTdsList.push(day.productTdsPpm);
    if (day.phLevel !== null) phs.push(day.phLevel);
    if (day.chlorineResidualMgL !== null) clRes.push(day.chlorineResidualMgL);
    totals.gensetDieselL = round3(totals.gensetDieselL + day.gensetDieselL);
    totals.gensetRunHours = round2(totals.gensetRunHours + day.gensetRunHours);

    totals.pacCostPhp = round2(totals.pacCostPhp + day.pacCostPhp);
    totals.polymerCostPhp = round2(totals.polymerCostPhp + day.polymerCostPhp);
    totals.chlorineCostPhp = round2(totals.chlorineCostPhp + day.chlorineCostPhp);
    totals.chlorineReagentCostPhp = round2(totals.chlorineReagentCostPhp + day.chlorineReagentCostPhp);
    totals.totalChemCostPhp = round2(totals.totalChemCostPhp + day.totalChemCostPhp);
    if (day.powerCostPhp !== null) totals.powerCostPhp = round2(totals.powerCostPhp + day.powerCostPhp);
    totals.gensetDieselCostPhp = round2(totals.gensetDieselCostPhp + day.gensetDieselCostPhp);
    totals.newBagFilterCostPhp = round2(totals.newBagFilterCostPhp + day.newBagFilterCostPhp);
  }

  totals.avgRawTurbidityNtu = avgOrNull(rawTurbs, 2);
  totals.avgProductTurbidityNtu = avgOrNull(prodTurbs, 2);
  totals.maxProductTurbidityNtu = prodTurbs.length > 0 ? Math.max(...prodTurbs) : null;
  totals.avgRawTdsPpm = avgOrNull(rawTdsList, 0);
  totals.avgProductTdsPpm = avgOrNull(prodTdsList, 0);
  totals.maxProductTdsPpm = prodTdsList.length > 0 ? Math.round(Math.max(...prodTdsList)) : null;
  totals.avgPhLevel = avgOrNull(phs, 2);
  totals.avgChlorineResidualMgL = avgOrNull(clRes, 2);

  totals.totalEnergyCostPhp = round2(totals.powerCostPhp + totals.gensetDieselCostPhp);
  totals.productionCostPhp = round2(totals.totalChemCostPhp + totals.totalEnergyCostPhp);
  totals.allInCostPhp = round2(totals.productionCostPhp + totals.newBagFilterCostPhp);

  if (totals.intakeRawM3 > 0) {
    totals.recoveryPct = round2((totals.totalDeliveredM3 / totals.intakeRawM3) * 100);
    totals.distributionRecoveryPct = round2((totals.distributionM3 / totals.intakeRawM3) * 100);
  }
  if (totals.distributionM3 > 0) {
    totals.specificEnergyDistKwhPerM3 = round3(totals.powerKwh / totals.distributionM3);
  }
  if (distOnCostDays > 0) totals.costPerDistM3 = round2(costOnDistDays / distOnCostDays);
  if (totals.totalDeliveredM3 > 0) {
    totals.specificEnergyDeliveredKwhPerM3 = round3(totals.powerKwh / totals.totalDeliveredM3);
  }
  if (deliveredOnCostDays > 0) totals.costPerDeliveredM3 = round2(costOnDeliveredDays / deliveredOnCostDays);
  if (producedOnCostDays > 0) totals.costPerProducedM3 = round2(costOnProducedDays / producedOnCostDays);

  const effectiveEnd = toDate > today ? today : toDate;
  const dueDates = enumerateIsoDates(fromDate, effectiveEnd);
  const missingDates = dueDates.filter((d) => !readingsByDate.has(d));
  const todayLogged = readingsByDate.has(today);

  let currentStreakDays = 0;
  let cursor = todayLogged ? today : addIsoDays(today, -1);
  for (let guard = 0; guard < 366; guard += 1) {
    if (!readingsByDate.has(cursor)) break;
    currentStreakDays += 1;
    cursor = addIsoDays(cursor, -1);
  }

  return {
    fromDate,
    toDate,
    days,
    totals,
    compliance: {
      expectedDays: dueDates.length,
      loggedDays: dueDates.length - missingDates.length,
      missingDates,
      todayLogged,
      currentStreakDays,
    },
  };
}

const PAVIA_RUNWAY_CODES = [
  { code: 'PAC', label: 'Poly Aluminum Chloride (PAC)', defaultUnit: 'kg' },
  { code: 'POLYMER_CATIONIC', label: 'Polymer (Cationic)', defaultUnit: 'kg' },
  { code: 'CHLORINE_GRAN', label: 'Chlorine (Granules)', defaultUnit: 'kg' },
  { code: CHLORINE_REAGENT_ITEM_CODE, label: 'Cl₂ DPD Reagents', defaultUnit: 'pcs' },
  { code: 'BAG_FILTER_5UM', label: 'Bag Filter — 5 µm (New)', defaultUnit: 'pcs' },
  { code: 'BAG_FILTER_5UM_WASHED', label: 'Bag Filter — 5 µm (Washed Ready)', defaultUnit: 'pcs' },
] as const;

/**
 * Estimates days of remaining stock at Pavia Plant using current inventory balances
 * divided by average daily burn over active operating days in `summary`.
 */
export function buildPaviaStockRunway(params: {
  summary: PaviaPlantSummary;
  balances: ReadonlyArray<{ site_name: string; site_key?: string; item_id: string; balance: number }>;
  items: ReadonlyArray<{ id: string; code: string | null; name?: string; unit: string; low_stock_threshold: number }>;
}): PaviaStockRunwayItem[] {
  const { summary, balances, items } = params;
  const itemByCode = new Map(items.filter((i) => i.code).map((i) => [i.code!, i]));
  const paviaBalByItem = new Map<string, number>();
  for (const b of balances) {
    if (!isPaviaPlantSite(b.site_name || b.site_key)) continue;
    paviaBalByItem.set(b.item_id, (paviaBalByItem.get(b.item_id) ?? 0) + Number(b.balance ?? 0));
  }

  const windowDays = Math.max(
    1,
    summary.compliance.loggedDays ||
      summary.days.filter(
        (d) =>
          d.pacKg > 0 ||
          d.polymerKg > 0 ||
          d.chlorineReagentPcs > 0 ||
          d.newBagFilters > 0 ||
          d.washedBagFilters > 0 ||
          d.washedReturnedBagFilters > 0,
      ).length ||
      1,
  );

  const burnTotals: Record<string, number> = {
    PAC: summary.totals.pacKg,
    POLYMER_CATIONIC: summary.totals.polymerKg,
    CHLORINE_GRAN: summary.totals.chlorineGranKg,
    [CHLORINE_REAGENT_ITEM_CODE]: summary.totals.chlorineReagentPcs,
    BAG_FILTER_5UM: summary.totals.newBagFilters,
    BAG_FILTER_5UM_WASHED: summary.totals.washedBagFilters,
  };

  const hasWashedSkuOrActivity =
    itemByCode.has('BAG_FILTER_5UM_WASHED') ||
    summary.totals.washedBagFilters > 0 ||
    summary.totals.washedReturnedBagFilters > 0;
  const hasReagentSkuOrActivity =
    itemByCode.has(CHLORINE_REAGENT_ITEM_CODE) || summary.totals.chlorineReagentPcs > 0;

  return PAVIA_RUNWAY_CODES.filter((spec) => {
    if (spec.code === 'BAG_FILTER_5UM_WASHED') return hasWashedSkuOrActivity;
    if (spec.code === CHLORINE_REAGENT_ITEM_CODE) return hasReagentSkuOrActivity;
    return true;
  }).map((spec) => {
    const item = itemByCode.get(spec.code);
    const currentBalance = item ? round3(paviaBalByItem.get(item.id) ?? 0) : 0;
    const lowThreshold = Number(item?.low_stock_threshold ?? 0);
    const avgDailyBurn = round3((burnTotals[spec.code] ?? 0) / windowDays);
    const daysRemaining = avgDailyBurn > 0 ? Math.max(0, Math.round((currentBalance / avgDailyBurn) * 10) / 10) : null;

    let status: PaviaStockRunwayItem['status'] = 'ok';
    if (currentBalance <= 0) status = 'out';
    else if ((daysRemaining !== null && daysRemaining <= 3) || (lowThreshold > 0 && currentBalance <= lowThreshold * 0.5)) {
      status = 'critical';
    } else if ((daysRemaining !== null && daysRemaining <= 7) || (lowThreshold > 0 && currentBalance <= lowThreshold)) {
      status = 'low';
    }

    return {
      code: spec.code,
      label: spec.label,
      unit: item?.unit ?? spec.defaultUnit,
      currentBalance,
      lowThreshold,
      avgDailyBurn,
      daysRemaining,
      status,
    };
  });
}

/**
 * Evaluates operational, water quality, energy, and stock runway anomalies using `pavia_plant_config`.
 * Intentionally emits zero ₱ cost numbers so alerts are safe for both operators and supervisors.
 */
export function evaluatePaviaPlantAlerts(params: {
  summary: PaviaPlantSummary;
  config?: Partial<PaviaPlantConfigRow> | null;
  stockRunway?: readonly PaviaStockRunwayItem[];
  nowManilaHHMM?: string;
  today: string;
}): PaviaPlantAlert[] {
  const { summary, stockRunway = [], nowManilaHHMM, today } = params;
  const cfg: PaviaPlantConfigRow = { ...DEFAULT_PAVIA_PLANT_CONFIG, ...(params.config ?? {}) };
  const alerts: PaviaPlantAlert[] = [];

  if (!summary.compliance.todayLogged && summary.toDate >= today) {
    const cutoff = (cfg.target_reading_time || '08:00').slice(0, 5);
    const pastCutoff = Boolean(nowManilaHHMM && nowManilaHHMM > cutoff);
    alerts.push({
      id: 'reading-due',
      tone: pastCutoff ? 'warn' : 'info',
      title: pastCutoff ? `Daily meter reading overdue (cutoff ${cutoff})` : `Daily meter reading due (${today})`,
      detail: 'Log today’s Power, Intake Raw, Pre-MMF, Distribution & Free Water meter readings.',
    });
  }

  const latestBaselineDay = [...summary.days].reverse().find((d) => d.hasBaseline);
  if (latestBaselineDay) {
    if (latestBaselineDay.recoveryPct !== null && latestBaselineDay.recoveryPct < cfg.min_recovery_pct) {
      alerts.push({
        id: 'low-recovery',
        tone: 'warn',
        title: `Plant recovery ${latestBaselineDay.recoveryPct.toFixed(1)}% (< ${cfg.min_recovery_pct}%)`,
        detail: `On ${latestBaselineDay.date}, Delivered (${latestBaselineDay.totalDeliveredM3?.toFixed(1)} m³) vs Intake (${latestBaselineDay.intakeRawM3?.toFixed(1)} m³) dipped below target.`,
      });
    }

    if (
      latestBaselineDay.clarifierSettlingLossM3 !== null &&
      latestBaselineDay.intakeRawM3 &&
      latestBaselineDay.intakeRawM3 > 0
    ) {
      const lossPct = (latestBaselineDay.clarifierSettlingLossM3 / latestBaselineDay.intakeRawM3) * 100;
      if (lossPct > cfg.max_clarifier_loss_pct) {
        alerts.push({
          id: 'clarifier-loss',
          tone: 'warn',
          title: `High Clarifier/Settling loss (${lossPct.toFixed(1)}% on ${latestBaselineDay.date})`,
          detail: `${latestBaselineDay.clarifierSettlingLossM3.toFixed(1)} m³ lost between Intake and Pre-MMF — check Clarifier 1/2 drain valves.`,
        });
      }
    }

    if (
      latestBaselineDay.specificEnergyDistKwhPerM3 !== null &&
      latestBaselineDay.specificEnergyDistKwhPerM3 > cfg.max_specific_energy_kwh_m3
    ) {
      alerts.push({
        id: 'high-specific-energy',
        tone: 'warn',
        title: `Elevated specific energy (${latestBaselineDay.specificEnergyDistKwhPerM3.toFixed(2)} kWh/m³)`,
        detail: `Exceeded ${cfg.max_specific_energy_kwh_m3.toFixed(2)} kWh/m³ on ${latestBaselineDay.date}. Inspect pump throttling or fouled MMF/BF beds.`,
      });
    }

    if (
      latestBaselineDay.pacDoseMgL !== null &&
      latestBaselineDay.pacDoseMgL > cfg.max_pac_dose_mg_l &&
      (latestBaselineDay.rawTurbidityNtu === null || latestBaselineDay.rawTurbidityNtu < 20)
    ) {
      alerts.push({
        id: 'pac-overdose',
        tone: 'warn',
        title: `High PAC dose (${latestBaselineDay.pacDoseMgL.toFixed(1)} mg/L on ${latestBaselineDay.date})`,
        detail: `PAC dosing exceeded ${cfg.max_pac_dose_mg_l} mg/L threshold; verify jar test / flocculant feed setting.`,
      });
    }
  }

  const latestTurbDay = [...summary.days].reverse().find((d) => d.productTurbidityNtu !== null);
  const latestTdsDay = [...summary.days].reverse().find((d) => d.productTdsPpm !== null);
  const wqAlerts = evaluateWaterQualityComplianceAlerts({
    isPavia: true,
    latestTurbidity:
      latestTurbDay?.productTurbidityNtu !== null && latestTurbDay?.productTurbidityNtu !== undefined
        ? { date: latestTurbDay.date, value: latestTurbDay.productTurbidityNtu }
        : null,
    latestTds:
      latestTdsDay?.productTdsPpm !== null && latestTdsDay?.productTdsPpm !== undefined
        ? { date: latestTdsDay.date, value: latestTdsDay.productTdsPpm }
        : null,
    paviaTargetTurbidityNtu: cfg.max_product_turbidity_ntu,
  });
  for (const wqa of wqAlerts) {
    alerts.push({
      id: wqa.id,
      tone: wqa.tone,
      title: wqa.title,
      detail: wqa.detail,
    });
  }

  // One alert per severity instead of one per item, so a phone does not open on a wall of near-identical rows.
  const outItems: PaviaStockRunwayItem[] = [];
  const lowItems: PaviaStockRunwayItem[] = [];
  for (const item of stockRunway) {
    if (item.code === 'BAG_FILTER_5UM_WASHED') {
      if (summary.totals.washedBagFilters > 0 && (item.status === 'out' || item.status === 'critical')) {
        alerts.push({
          id: `stock-${item.code}`,
          tone: 'warn',
          title: `${item.label} ${item.status === 'out' ? 'out of stock' : `low (${item.daysRemaining ?? '<3'} days left)`}`,
          detail: `Pavia Plant washed 5 µm balance: ${item.currentBalance} ${item.unit}. Wash dirty filters to replenish ready stock.`,
        });
      }
      continue;
    }
    if (item.status === 'out') outItems.push(item);
    else if (item.status === 'critical') lowItems.push(item);
  }
  const balanceText = (items: readonly PaviaStockRunwayItem[]) =>
    items.map((i) => `${i.label} ${i.currentBalance} ${i.unit}`).join(' · ');
  if (outItems.length > 0) {
    alerts.push({
      id: 'stock-out',
      tone: 'danger',
      title: `Out of stock (${outItems.length}): ${outItems.map((i) => i.label).join(', ')}`,
      detail: `Pavia Plant balances: ${balanceText(outItems)}. Schedule delivery soon.`,
    });
  }
  if (lowItems.length > 0) {
    alerts.push({
      id: 'stock-low',
      tone: 'warn',
      title: `Running low (${lowItems.length}): ${lowItems.map((i) => `${i.label} (${i.daysRemaining ?? '<3'} days left)`).join(', ')}`,
      detail: `Pavia Plant balances: ${balanceText(lowItems)}. Schedule delivery soon.`,
    });
  }

  return alerts;
}

/**
 * Computes PFD train health across MMF 1-4, BF1-BF12 housings, Clarifiers 1-2,
 * Product Tanks 1-4, and Booster/Spare alternation.
 */
export function buildPaviaAssetHealth(params: {
  readings: readonly PaviaDailyReadingRow[];
  activities: readonly PaviaPlantActivityRow[];
  today: string;
}): PaviaAssetHealth {
  const { readings, activities, today } = params;
  const paviaActs = activities
    .filter((a) => !a.is_sample && (isPaviaPlantSite(a.site_or_well) || isDesludgingSite(a.site_or_well)))
    .slice()
    .sort((a, b) => a.activity_date.localeCompare(b.activity_date));

  const backwashedUnits = (d: Record<string, unknown>) => parseBackwashUnits(d.filterUnits ?? d.filterUnit);
  const mmfUnits: PaviaMmfUnitHealth[] = PAVIA_MMF_UNITS.map((unitName) => {
    const matching = paviaActs.filter((a) => {
      if (a.activity_type !== 'backwash') return false;
      return backwashIncludesUnit(a.details?.filterUnits ?? a.details?.filterUnit, unitName);
    });
    const latest = matching[matching.length - 1] ?? null;
    const ld = latest?.details ?? {};
    const pIn = optNonNegNum(ld.backwashPressureInPsi);
    const pOut = optNonNegNum(ld.backwashPressureOutPsi);
    // A run covering several MMFs is split evenly, so one log never counts its full volume against each unit.
    const totalBw = matching.reduce((sum, a) => {
      const volume = extractBackwashWaterLoss(a.details ?? {}, a.started_at, a.completed_at).volumeM3 ?? 0;
      const share = backwashedUnits(a.details ?? {}).filter((u) => (PAVIA_MMF_UNITS as readonly string[]).includes(u)).length;
      return sum + volume / Math.max(1, share);
    }, 0);
    return {
      unitName,
      runs: matching.length,
      totalBackwashM3: round3(totalBw),
      lastBackwashDate: latest?.activity_date ?? null,
      daysSinceBackwash: latest ? isoDayDiff(latest.activity_date, today) : null,
      latestDeltaPsi: pIn !== null && pOut !== null ? round2(pIn - pOut) : null,
      latestEndTurbidityNtu: optNonNegNum(ld.productTurbidityEndNtu),
      latestClarity: typeof ld.waterClarity === 'string' ? ld.waterClarity : null,
    };
  });

  const groupForHousing = (h: string): PaviaBfHousingHealth['mmfGroup'] => {
    if (h === 'BF1' || h === 'BF2' || h === 'BF3') return 'MMF 1';
    if (h === 'BF4' || h === 'BF5' || h === 'BF6') return 'MMF 2';
    if (h === 'BF7' || h === 'BF8' || h === 'BF9') return 'MMF 3';
    return 'MMF 4';
  };

  const bfActs = paviaActs.filter((a) => a.activity_type === BAG_FILTER_ACTIVITY_TYPE);
  const bfHousings: PaviaBfHousingHealth[] = PAVIA_BAG_FILTER_HOUSINGS.map((housing) => {
    const matching = bfActs.filter((a) => extractBagFilterCounts(a.details ?? {}).housings.includes(housing));
    const latest = matching[matching.length - 1] ?? null;
    let lastMode: PaviaBfHousingHealth['lastMode'] = 'unlogged';
    if (latest) {
      const counts = extractBagFilterCounts(latest.details ?? {});
      if (counts.newCount > 0 && counts.washedCount > 0) lastMode = 'mixed';
      else if (counts.newCount > 0) lastMode = 'new';
      else if (counts.washedCount > 0) lastMode = 'washed';
    }
    return {
      housing,
      mmfGroup: groupForHousing(housing),
      lastChangedDate: latest?.activity_date ?? null,
      daysSinceChange: latest ? isoDayDiff(latest.activity_date, today) : null,
      lastMode,
      swapCount: matching.length,
    };
  });

  let floc1Runs = 0;
  let floc2Runs = 0;
  let floc3Runs = 0;
  let clarifier1Runs = 0;
  let clarifier2Runs = 0;
  let desludgeWaterLossM3 = 0;
  const c1ActivityDates = new Set<string>();
  const c2ActivityDates = new Set<string>();

  for (const a of paviaActs) {
    if (a.activity_type !== DESLUDGING_ACTIVITY_TYPE) continue;
    const summary = extractDesludgingSummary(a.details ?? {}, a.site_or_well);
    if (summary.waterLossM3 !== null) {
      desludgeWaterLossM3 += summary.waterLossM3;
    }
    for (const unit of summary.units) {
      if (unit === 'Pavia Plant Floc Tank 1') floc1Runs += summary.runsPerUnit;
      else if (unit === 'Pavia Plant Floc Tank 2') floc2Runs += summary.runsPerUnit;
      else if (unit === 'Pavia Plant Floc Tank 3') floc3Runs += summary.runsPerUnit;
      else if (unit === 'Pavia Plant Clarifier 1') {
        clarifier1Runs += summary.runsPerUnit;
        c1ActivityDates.add(a.activity_date);
      } else if (unit === 'Pavia Plant Clarifier 2') {
        clarifier2Runs += summary.runsPerUnit;
        c2ActivityDates.add(a.activity_date);
      }
    }
  }

  let latestTankLevels: PaviaProductTankLevels | null = null;
  let latestTankDate: string | null = null;
  const preMmfPumpCounts = { main: 0, spare: 0, both: 0, latest: null as PumpDutyMode };
  const distPumpCounts = { main: 0, spare: 0, both: 0, latest: null as PumpDutyMode };

  const sortedReadings = readings.slice().sort((a, b) => a.reading_date.localeCompare(b.reading_date));
  for (const r of sortedReadings) {
    if (r.clarifier_desludging) {
      if (!c1ActivityDates.has(r.reading_date)) {
        clarifier1Runs += nonNegNum(r.clarifier_desludging.clarifier1Runs);
      }
      if (!c2ActivityDates.has(r.reading_date)) {
        clarifier2Runs += nonNegNum(r.clarifier_desludging.clarifier2Runs);
      }
    }
    const tl = r.product_tank_levels;
    if (
      tl &&
      (tl.tank1Pct != null || tl.tank2Pct != null || tl.tank3Pct != null || tl.tank4Pct != null)
    ) {
      latestTankLevels = tl;
      latestTankDate = r.reading_date;
    }
    const pre = r.active_pumps?.preMmfBooster;
    if (pre === 'main' || pre === 'spare' || pre === 'both') {
      preMmfPumpCounts[pre] += 1;
      preMmfPumpCounts.latest = pre;
    }
    const dist = r.active_pumps?.distBooster;
    if (dist === 'main' || dist === 'spare' || dist === 'both') {
      distPumpCounts[dist] += 1;
      distPumpCounts.latest = dist;
    }
  }

  return {
    mmfUnits,
    bfHousings,
    floc1Runs,
    floc2Runs,
    floc3Runs,
    clarifier1Runs,
    clarifier2Runs,
    desludgeWaterLossM3: round3(desludgeWaterLossM3),
    latestTankLevels,
    latestTankDate,
    preMmfPumpCounts,
    distPumpCounts,
  };
}

export function formatPhp(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) return '—';
  return `₱${amount.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function buildPaviaPlantCsv(
  summary: PaviaPlantSummary,
  opts: { includeCosts: boolean; config?: Partial<PaviaPlantConfigRow> | null },
): string {
  const cfg = opts.config ?? null;
  const activeCustom = getActiveCustomMeters(cfg);
  const baseHeaders = [
    'Date',
    `${resolvePaviaMeterLabel(cfg, 'power_meter_kwh', { short: true })} (kWh)`,
    'Genset Diesel (L)',
    `${resolvePaviaMeterLabel(cfg, 'intake_raw_m3', { short: true })} (m3)`,
    `${resolvePaviaMeterLabel(cfg, 'pre_mmf_m3', { short: true })} (m3)`,
    `${resolvePaviaMeterLabel(cfg, 'post_bf_product_m3', { short: true })} (m3)`,
    `${resolvePaviaMeterLabel(cfg, 'belcy_commercial_m3', { short: true })} (m3)`,
    `${resolvePaviaMeterLabel(cfg, 'distribution_m3', { short: true })} (m3)`,
    `${resolvePaviaMeterLabel(cfg, 'free_water_m3', { short: true })} (m3)`,
    ...activeCustom.map((cm) => `${cm.name} (${cm.unit === 'm³' ? 'm3' : cm.unit})`),
    'Total Delivered (m3)',
    'Backwash (m3)',
    'Clarifier Loss (m3)',
    'Recovery (%)',
    'Raw Turb (NTU)',
    'Prod Turb (NTU)',
    'Raw TDS (ppm)',
    'Prod TDS (ppm)',
    'PAC (kg)',
    'Polymer (kg)',
    'Chlorine Gran (kg)',
    'Chlorine Liq (L)',
    'Cl2 DPD Reagents (pcs)',
    'New Bag Filters (pcs)',
    'Washed Bag Filters (pcs)',
    'Washed Filters Restocked (pcs)',
    'Specific Energy (kWh/m3 Dist)',
  ];
  const costHeaders = opts.includeCosts
    ? [
        'Power Cost (PHP)',
        'Genset Diesel Cost (PHP)',
        'Cl2 DPD Reagents Cost (PHP)',
        'Chem Cost (PHP)',
        'Production Cost Chem+Energy (PHP)',
        'New Bag Filters Cost (PHP)',
        'All-In Cost (PHP)',
        'Unit Cost Dist (PHP/m3)',
        'Unit Cost Total Delivered (PHP/m3)',
      ]
    : [];

  const rows: string[][] = [[...baseHeaders, ...costHeaders]];
  const fmt = (n: number | null | undefined, dec = 2) => (n === null || n === undefined ? '' : n.toFixed(dec));

  for (const day of summary.days) {
    const baseRow = [
      day.date,
      fmt(day.powerKwh, 2),
      day.gensetDieselL.toFixed(2),
      fmt(day.intakeRawM3, 2),
      fmt(day.preMmfM3, 2),
      fmt(day.postBfProductM3, 2),
      fmt(day.belcyCommercialM3, 2),
      fmt(day.distributionM3, 2),
      fmt(day.freeWaterM3, 2),
      ...activeCustom.map((cm) => fmt(day.customMeterDeltas[cm.key], 2)),
      fmt(day.totalDeliveredM3, 2),
      day.backwashM3.toFixed(2),
      fmt(day.clarifierSettlingLossM3, 2),
      fmt(day.recoveryPct, 1),
      fmt(day.rawTurbidityNtu, 2),
      fmt(day.productTurbidityNtu, 2),
      fmt(day.rawTdsPpm, 0),
      fmt(day.productTdsPpm, 0),
      day.pacKg.toFixed(2),
      day.polymerKg.toFixed(2),
      day.chlorineGranKg.toFixed(2),
      day.chlorineLiqL.toFixed(2),
      String(day.chlorineReagentPcs),
      String(day.newBagFilters),
      String(day.washedBagFilters),
      String(day.washedReturnedBagFilters),
      fmt(day.specificEnergyDistKwhPerM3, 3),
    ];
    const costRow = opts.includeCosts
      ? [
          fmt(day.powerCostPhp, 2),
          day.gensetDieselCostPhp.toFixed(2),
          day.chlorineReagentCostPhp.toFixed(2),
          day.totalChemCostPhp.toFixed(2),
          fmt(day.productionCostPhp, 2),
          day.newBagFilterCostPhp.toFixed(2),
          fmt(day.allInCostPhp, 2),
          fmt(day.costPerDistM3, 2),
          fmt(day.costPerDeliveredM3, 2),
        ]
      : [];
    rows.push([...baseRow, ...costRow]);
  }

  return rows.map((cols) => cols.map(csvEscape).join(',')).join('\n');
}
