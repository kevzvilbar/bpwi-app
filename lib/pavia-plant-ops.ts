/**
 * Pure domain calculation engine for Pavia Plant Daily Operations, Water Balance,
 * Chemical & Backwash Integration, Bag Filter Tracking, Production Costing, and Compliance.
 *
 * Cost confidentiality note:
 * - Costs are calculated from `pavia_plant_cost_rates` + `consumable_items.unit_cost` when available.
 * - UI and CSV layers pass `{ includeCosts: canManageCosts }` so operators NEVER receive ₱ cost columns or panels.
 *
 * Intentionally free of `@/` path-alias imports so `node --test` executes it directly.
 */

import { csvEscape } from './csv.ts';
import { addIsoDays } from './date.ts';
import { isPaviaPlantSite, CHEMICAL_DOSING_ACTIVITY_TYPE, roundChemQty } from './chemical-dosing.ts';
import { BAG_FILTER_ACTIVITY_TYPE, extractBagFilterCounts } from './bag-filter.ts';
import { CHLORINE_REFILL_ACTIVITY_TYPE } from './chlorine-refill.ts';
import { extractBackwashWaterLoss } from './water-loss-tabulation.ts';

export type PaviaMeterKey =
  | 'power_meter_kwh'
  | 'intake_raw_m3'
  | 'pre_mmf_m3'
  | 'post_bf_product_m3'
  | 'distribution_m3'
  | 'free_water_m3';

export interface PaviaMeterResetSpec {
  replaced?: boolean;
  prevFinalReading?: number | null;
  newStartReading?: number | null;
}

export type PaviaMeterResetFlags = Partial<Record<PaviaMeterKey, PaviaMeterResetSpec>>;

export interface PaviaDailyReadingRow {
  id: string;
  organization_id?: string;
  reading_date: string;
  reading_time: string | null;
  power_meter_kwh: number;
  intake_raw_m3: number;
  pre_mmf_m3: number;
  post_bf_product_m3: number | null;
  distribution_m3: number;
  free_water_m3: number;
  meter_reset_flags?: PaviaMeterResetFlags | null;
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
  bagFilter5umCostPerPc: number;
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

export interface PaviaDayMetrics {
  date: string;
  reading: PaviaDailyReadingRow | null;
  priorReadingDate: string | null;
  hasBaseline: boolean;
  hasNegativeAnomaly: boolean;
  powerMeterMultiplier: number;
  powerRawDeltaKwh: number | null;
  powerKwh: number | null;
  intakeRawM3: number | null;
  preMmfM3: number | null;
  postBfProductM3: number | null;
  distributionM3: number | null;
  freeWaterM3: number | null;
  totalDeliveredM3: number | null;
  clarifierSettlingLossM3: number | null;
  filtrationLossM3: number | null;
  tankStorageVarianceM3: number | null;
  postMmfBalanceM3: number | null;
  recoveryPct: number | null;
  distributionRecoveryPct: number | null;
  specificEnergyDistKwhPerM3: number | null;
  specificEnergyDeliveredKwhPerM3: number | null;
  pacKg: number;
  polymerKg: number;
  chlorineGranKg: number;
  chlorineLiqL: number;
  pacDoseMgL: number | null;
  polymerDoseMgL: number | null;
  chlorineDoseMgL: number | null;
  backwashM3: number;
  backwashRuns: number;
  newBagFilters: number;
  washedBagFilters: number;
  discardedBagFilters: number;
  // Costs (₱) — rendered/exported ONLY when includeCosts = true
  rates: PaviaEffectiveRates;
  pacCostPhp: number;
  polymerCostPhp: number;
  chlorineCostPhp: number;
  totalChemCostPhp: number;
  powerCostPhp: number | null;
  productionCostPhp: number | null; // Chem + Power
  newBagFilterCostPhp: number; // Separate line; washed = ₱0
  allInCostPhp: number | null;
  costPerDistM3: number | null;
  costPerDeliveredM3: number | null;
}

export interface PaviaPeriodTotals {
  daysWithMeters: number;
  daysWithPowerDelta: number;
  powerKwh: number;
  intakeRawM3: number;
  preMmfM3: number;
  postBfProductM3: number;
  postBfDaysCount: number;
  distributionM3: number;
  freeWaterM3: number;
  totalDeliveredM3: number;
  clarifierSettlingLossM3: number;
  postMmfBalanceM3: number;
  recoveryPct: number | null;
  distributionRecoveryPct: number | null;
  specificEnergyDistKwhPerM3: number | null;
  specificEnergyDeliveredKwhPerM3: number | null;
  pacKg: number;
  polymerKg: number;
  chlorineGranKg: number;
  chlorineLiqL: number;
  backwashM3: number;
  backwashRuns: number;
  newBagFilters: number;
  washedBagFilters: number;
  discardedBagFilters: number;
  pacCostPhp: number;
  polymerCostPhp: number;
  chlorineCostPhp: number;
  totalChemCostPhp: number;
  powerCostPhp: number;
  productionCostPhp: number;
  newBagFilterCostPhp: number;
  allInCostPhp: number;
  costPerDistM3: number | null;
  costPerDeliveredM3: number | null;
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

export function isMissingPaviaPlantTableError(
  err: { code?: string; message?: string } | null | undefined,
): boolean {
  if (!err) return false;
  if (err.code === '42P01' || err.code === 'PGRST205') return true;
  const msg = err.message ?? '';
  return /(pavia_plant_daily_readings|pavia_plant_cost_rates).*does not exist|could not find the table.*(pavia_plant_daily_readings|pavia_plant_cost_rates)/i.test(
    msg,
  );
}

/**
 * Enumerates YYYY-MM-DD dates from `fromDate` to `toDate` inclusive.
 */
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

/**
 * Computes daily meter difference between consecutive cumulative readings,
 * supporting explicit meter swaps/rollovers via `resetSpec` without negative spikes.
 */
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
 * Picks the effective-dated tariff & chemical rates for `date`, falling back to
 * `consumable_items.unit_cost` by item code when a rate field override is null.
 */
export function resolveEffectiveRates(
  date: string,
  rateHistory: readonly PaviaCostRateRow[],
  consumableUnitCostsByCode: ReadonlyMap<string, number> = new Map(),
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

  const multRaw = Number(matched?.power_meter_multiplier ?? 1);
  return {
    effectiveDate: matched?.effective_date ?? null,
    powerRatePerKwh: nonNegNum(matched?.power_rate_per_kwh ?? 0),
    powerMeterMultiplier: Number.isFinite(multRaw) && multRaw > 0 ? multRaw : 1,
    pacCostPerKg: pickCost(matched?.pac_cost_per_kg, 'PAC'),
    polymerCostPerKg: pickCost(matched?.polymer_cost_per_kg, 'POLYMER_CATIONIC'),
    chlorineGranCostPerKg: pickCost(matched?.chlorine_gran_cost_per_kg, 'CHLORINE_GRAN'),
    chlorineLiqCostPerL: pickCost(matched?.chlorine_liq_cost_per_l, 'CHLORINE_LIQ'),
    bagFilter5umCostPerPc: pickCost(matched?.bag_filter_5um_cost_per_pc, 'BAG_FILTER_5UM'),
  };
}

function extractActivityChemicalQuantities(act: PaviaPlantActivityRow): {
  pacKg: number;
  polymerKg: number;
  chlorineGranKg: number;
  chlorineLiqL: number;
  backwashM3: number;
  backwashRuns: number;
  newBagFilters: number;
  washedBagFilters: number;
  discardedBagFilters: number;
} {
  const out = {
    pacKg: 0,
    polymerKg: 0,
    chlorineGranKg: 0,
    chlorineLiqL: 0,
    backwashM3: 0,
    backwashRuns: 0,
    newBagFilters: 0,
    washedBagFilters: 0,
    discardedBagFilters: 0,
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
        poly = u === 'sack' || u === 'sacks' || u === 'bag' || u === 'bags' ? roundChemQty(amt * 25) : roundChemQty(amt);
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
  } else if (act.activity_type === 'backwash') {
    const bw = extractBackwashWaterLoss(d, act.started_at, act.completed_at);
    out.backwashRuns = 1;
    out.backwashM3 = bw.volumeM3 ?? 0;
  } else if (act.activity_type === BAG_FILTER_ACTIVITY_TYPE) {
    const counts = extractBagFilterCounts(d);
    out.newBagFilters = counts.newCount;
    out.washedBagFilters = counts.washedCount;
    out.discardedBagFilters = counts.discardedCount;
  }

  return out;
}

export function buildPaviaPlantSummary(params: {
  fromDate: string;
  toDate: string;
  today: string;
  readings: readonly PaviaDailyReadingRow[];
  priorReading?: PaviaDailyReadingRow | null;
  activities: readonly PaviaPlantActivityRow[];
  rateHistory?: readonly PaviaCostRateRow[];
  consumableUnitCostsByCode?: ReadonlyMap<string, number>;
}): PaviaPlantSummary {
  const {
    fromDate,
    toDate,
    today,
    readings,
    priorReading = null,
    activities,
    rateHistory = [],
    consumableUnitCostsByCode = new Map(),
  } = params;

  const readingsByDate = new Map<string, PaviaDailyReadingRow>();
  for (const r of readings) {
    if (r?.reading_date) readingsByDate.set(r.reading_date, r);
  }

  const allSortedReadings = [
    ...(priorReading ? [priorReading] : []),
    ...readings,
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
      backwashM3: number;
      backwashRuns: number;
      newBagFilters: number;
      washedBagFilters: number;
      discardedBagFilters: number;
    }
  >();

  const dateSet = new Set(enumerateIsoDates(fromDate, toDate));
  for (const act of activities) {
    if (act.is_sample === true) continue;
    if (!dateSet.has(act.activity_date)) continue;
    if (!isPaviaPlantSite(act.site_or_well)) continue;
    const agg = actAggByDate.get(act.activity_date) ?? {
      pacKg: 0,
      polymerKg: 0,
      chlorineGranKg: 0,
      chlorineLiqL: 0,
      backwashM3: 0,
      backwashRuns: 0,
      newBagFilters: 0,
      washedBagFilters: 0,
      discardedBagFilters: 0,
    };
    const ext = extractActivityChemicalQuantities(act);
    agg.pacKg = round3(agg.pacKg + ext.pacKg);
    agg.polymerKg = round3(agg.polymerKg + ext.polymerKg);
    agg.chlorineGranKg = round3(agg.chlorineGranKg + ext.chlorineGranKg);
    agg.chlorineLiqL = round3(agg.chlorineLiqL + ext.chlorineLiqL);
    agg.backwashM3 = round3(agg.backwashM3 + ext.backwashM3);
    agg.backwashRuns += ext.backwashRuns;
    agg.newBagFilters += ext.newBagFilters;
    agg.washedBagFilters += ext.washedBagFilters;
    agg.discardedBagFilters += ext.discardedBagFilters;
    actAggByDate.set(act.activity_date, agg);
  }

  const days: PaviaDayMetrics[] = [];
  const allDates = enumerateIsoDates(fromDate, toDate);

  for (const d of allDates) {
    const reading = readingsByDate.get(d) ?? null;
    const prev =
      allSortedReadings
        .filter((r) => r.reading_date < d)
        .sort((a, b) => b.reading_date.localeCompare(a.reading_date))[0] ?? null;

    const rates = resolveEffectiveRates(d, rateHistory, consumableUnitCostsByCode);
    const act = actAggByDate.get(d) ?? {
      pacKg: 0,
      polymerKg: 0,
      chlorineGranKg: 0,
      chlorineLiqL: 0,
      backwashM3: 0,
      backwashRuns: 0,
      newBagFilters: 0,
      washedBagFilters: 0,
      discardedBagFilters: 0,
    };

    const resets = reading?.meter_reset_flags ?? {};
    const pwrDelta = reading && prev ? computeMeterDelta(prev.power_meter_kwh, reading.power_meter_kwh, resets.power_meter_kwh) : null;
    const intakeDelta = reading && prev ? computeMeterDelta(prev.intake_raw_m3, reading.intake_raw_m3, resets.intake_raw_m3) : null;
    const preMmfDelta = reading && prev ? computeMeterDelta(prev.pre_mmf_m3, reading.pre_mmf_m3, resets.pre_mmf_m3) : null;
    const postBfDelta =
      reading && prev && reading.post_bf_product_m3 != null && prev.post_bf_product_m3 != null
        ? computeMeterDelta(prev.post_bf_product_m3, reading.post_bf_product_m3, resets.post_bf_product_m3)
        : null;
    const distDelta = reading && prev ? computeMeterDelta(prev.distribution_m3, reading.distribution_m3, resets.distribution_m3) : null;
    const freeDelta = reading && prev ? computeMeterDelta(prev.free_water_m3, reading.free_water_m3, resets.free_water_m3) : null;

    const hasNegativeAnomaly = Boolean(
      pwrDelta?.isNegativeAnomaly ||
        intakeDelta?.isNegativeAnomaly ||
        preMmfDelta?.isNegativeAnomaly ||
        postBfDelta?.isNegativeAnomaly ||
        distDelta?.isNegativeAnomaly ||
        freeDelta?.isNegativeAnomaly,
    );

    const powerRawDeltaKwh = pwrDelta?.delta ?? null;
    const powerKwh = powerRawDeltaKwh !== null ? round3(powerRawDeltaKwh * rates.powerMeterMultiplier) : null;
    const intakeRawM3 = intakeDelta?.delta ?? null;
    const preMmfM3 = preMmfDelta?.delta ?? null;
    const postBfProductM3 = postBfDelta?.delta ?? null;
    const distributionM3 = distDelta?.delta ?? null;
    const freeWaterM3 = freeDelta?.delta ?? null;
    const totalDeliveredM3 =
      distributionM3 !== null && freeWaterM3 !== null
        ? round3(distributionM3 + freeWaterM3)
        : distributionM3;

    const clarifierSettlingLossM3 =
      intakeRawM3 !== null && preMmfM3 !== null ? round3(intakeRawM3 - preMmfM3) : null;
    const filtrationLossM3 =
      preMmfM3 !== null && postBfProductM3 !== null
        ? round3(preMmfM3 - postBfProductM3 - act.backwashM3)
        : null;
    const tankStorageVarianceM3 =
      postBfProductM3 !== null && totalDeliveredM3 !== null
        ? round3(postBfProductM3 - totalDeliveredM3)
        : null;
    const postMmfBalanceM3 =
      preMmfM3 !== null && totalDeliveredM3 !== null
        ? round3(preMmfM3 - act.backwashM3 - totalDeliveredM3)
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
    const totalChemCostPhp = round2(pacCostPhp + polymerCostPhp + chlorineCostPhp);
    const powerCostPhp = powerKwh !== null ? round2(powerKwh * rates.powerRatePerKwh) : null;
    const productionCostPhp = powerCostPhp !== null ? round2(totalChemCostPhp + powerCostPhp) : null;
    const newBagFilterCostPhp = round2(act.newBagFilters * rates.bagFilter5umCostPerPc);
    const allInCostPhp = productionCostPhp !== null ? round2(productionCostPhp + newBagFilterCostPhp) : null;

    const costPerDistM3 =
      productionCostPhp !== null && distributionM3 !== null && distributionM3 > 0
        ? round2(productionCostPhp / distributionM3)
        : null;
    const costPerDeliveredM3 =
      productionCostPhp !== null && totalDeliveredM3 !== null && totalDeliveredM3 > 0
        ? round2(productionCostPhp / totalDeliveredM3)
        : null;

    days.push({
      date: d,
      reading,
      priorReadingDate: prev?.reading_date ?? null,
      hasBaseline: Boolean(reading && prev),
      hasNegativeAnomaly,
      powerMeterMultiplier: rates.powerMeterMultiplier,
      powerRawDeltaKwh,
      powerKwh,
      intakeRawM3,
      preMmfM3,
      postBfProductM3,
      distributionM3,
      freeWaterM3,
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
      pacDoseMgL,
      polymerDoseMgL,
      chlorineDoseMgL,
      backwashM3: act.backwashM3,
      backwashRuns: act.backwashRuns,
      newBagFilters: act.newBagFilters,
      washedBagFilters: act.washedBagFilters,
      discardedBagFilters: act.discardedBagFilters,
      rates,
      pacCostPhp,
      polymerCostPhp,
      chlorineCostPhp,
      totalChemCostPhp,
      powerCostPhp,
      productionCostPhp,
      newBagFilterCostPhp,
      allInCostPhp,
      costPerDistM3,
      costPerDeliveredM3,
    });
  }

  const totals: PaviaPeriodTotals = {
    daysWithMeters: 0,
    daysWithPowerDelta: 0,
    powerKwh: 0,
    intakeRawM3: 0,
    preMmfM3: 0,
    postBfProductM3: 0,
    postBfDaysCount: 0,
    distributionM3: 0,
    freeWaterM3: 0,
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
    backwashM3: 0,
    backwashRuns: 0,
    newBagFilters: 0,
    washedBagFilters: 0,
    discardedBagFilters: 0,
    pacCostPhp: 0,
    polymerCostPhp: 0,
    chlorineCostPhp: 0,
    totalChemCostPhp: 0,
    powerCostPhp: 0,
    productionCostPhp: 0,
    newBagFilterCostPhp: 0,
    allInCostPhp: 0,
    costPerDistM3: null,
    costPerDeliveredM3: null,
  };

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
    if (day.distributionM3 !== null) totals.distributionM3 = round3(totals.distributionM3 + day.distributionM3);
    if (day.freeWaterM3 !== null) totals.freeWaterM3 = round3(totals.freeWaterM3 + day.freeWaterM3);
    if (day.totalDeliveredM3 !== null) totals.totalDeliveredM3 = round3(totals.totalDeliveredM3 + day.totalDeliveredM3);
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
    totals.backwashM3 = round3(totals.backwashM3 + day.backwashM3);
    totals.backwashRuns += day.backwashRuns;
    totals.newBagFilters += day.newBagFilters;
    totals.washedBagFilters += day.washedBagFilters;
    totals.discardedBagFilters += day.discardedBagFilters;

    totals.pacCostPhp = round2(totals.pacCostPhp + day.pacCostPhp);
    totals.polymerCostPhp = round2(totals.polymerCostPhp + day.polymerCostPhp);
    totals.chlorineCostPhp = round2(totals.chlorineCostPhp + day.chlorineCostPhp);
    totals.totalChemCostPhp = round2(totals.totalChemCostPhp + day.totalChemCostPhp);
    if (day.powerCostPhp !== null) totals.powerCostPhp = round2(totals.powerCostPhp + day.powerCostPhp);
    totals.newBagFilterCostPhp = round2(totals.newBagFilterCostPhp + day.newBagFilterCostPhp);
  }

  totals.productionCostPhp = round2(totals.totalChemCostPhp + totals.powerCostPhp);
  totals.allInCostPhp = round2(totals.productionCostPhp + totals.newBagFilterCostPhp);

  if (totals.intakeRawM3 > 0) {
    totals.recoveryPct = round2((totals.totalDeliveredM3 / totals.intakeRawM3) * 100);
    totals.distributionRecoveryPct = round2((totals.distributionM3 / totals.intakeRawM3) * 100);
  }
  if (totals.distributionM3 > 0) {
    totals.specificEnergyDistKwhPerM3 = round3(totals.powerKwh / totals.distributionM3);
    totals.costPerDistM3 = round2(totals.productionCostPhp / totals.distributionM3);
  }
  if (totals.totalDeliveredM3 > 0) {
    totals.specificEnergyDeliveredKwhPerM3 = round3(totals.powerKwh / totals.totalDeliveredM3);
    totals.costPerDeliveredM3 = round2(totals.productionCostPhp / totals.totalDeliveredM3);
  }

  // Compliance: count up to `min(toDate, today)` so future days in the current month don't count as missing.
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

export function formatPhp(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) return '—';
  return `₱${amount.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function buildPaviaPlantCsv(
  summary: PaviaPlantSummary,
  opts: { includeCosts: boolean },
): string {
  const baseHeaders = [
    'Date',
    'Power (kWh)',
    'Intake Raw (m3)',
    'Pre-MMF (m3)',
    'Post-BF Product (m3)',
    'Distribution (m3)',
    'Free Water (m3)',
    'Total Delivered (m3)',
    'Backwash (m3)',
    'Clarifier Loss (m3)',
    'Recovery (%)',
    'PAC (kg)',
    'Polymer (kg)',
    'Chlorine Gran (kg)',
    'Chlorine Liq (L)',
    'New Bag Filters (pcs)',
    'Washed Bag Filters (pcs)',
    'Specific Energy (kWh/m3 Dist)',
  ];
  const costHeaders = opts.includeCosts
    ? [
        'Power Cost (PHP)',
        'Chem Cost (PHP)',
        'Production Cost Chem+Power (PHP)',
        'New Bag Filters Cost (PHP)',
        'All-In Cost (PHP)',
        'Unit Cost Dist (PHP/m3)',
        'Unit Cost Total Delivered (PHP/m3)',
      ]
    : [];

  const rows: string[][] = [[...baseHeaders, ...costHeaders]];
  const fmt = (n: number | null, dec = 2) => (n === null ? '' : n.toFixed(dec));

  for (const day of summary.days) {
    const baseRow = [
      day.date,
      fmt(day.powerKwh, 2),
      fmt(day.intakeRawM3, 2),
      fmt(day.preMmfM3, 2),
      fmt(day.postBfProductM3, 2),
      fmt(day.distributionM3, 2),
      fmt(day.freeWaterM3, 2),
      fmt(day.totalDeliveredM3, 2),
      day.backwashM3.toFixed(2),
      fmt(day.clarifierSettlingLossM3, 2),
      fmt(day.recoveryPct, 1),
      day.pacKg.toFixed(2),
      day.polymerKg.toFixed(2),
      day.chlorineGranKg.toFixed(2),
      day.chlorineLiqL.toFixed(2),
      String(day.newBagFilters),
      String(day.washedBagFilters),
      fmt(day.specificEnergyDistKwhPerM3, 3),
    ];
    const costRow = opts.includeCosts
      ? [
          fmt(day.powerCostPhp, 2),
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
