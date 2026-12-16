/**
 * Operations roll-ups for Area Reports: Water Quality, Water Loss (backwash + flushing),
 * Pavia Plant Operations & Cost (₱), and Wakeboard Plant Operations.
 *
 * Zero `@/` imports so Node's native test runner executes this module directly.
 */

import { BAG_FILTER_ACTIVITY_TYPE, extractBagFilterCounts } from './bag-filter.ts';
import { roundChemQty } from './chemical-dosing.ts';
import { extractChlorineReagentSachets } from './chlorine-reagent.ts';
import { CHLORINE_REFILL_ACTIVITY_TYPE } from './chlorine-refill.ts';
import { change, inPeriod, resolveAreaFromSite, type MetricChange, type ReportPeriod } from './area-report-core.ts';
import {
  buildPaviaPlantSummary,
  type PaviaCostRateRow,
  type PaviaDailyReadingRow,
  type PaviaPlantConfigRow,
  type PaviaPlantSummary,
} from './pavia-plant-ops.ts';
import type { SiteCatalogEntry } from './site-topology.ts';
import { extractBackwashWaterLoss, extractFlushingWaterLoss, roundM3 } from './water-loss-tabulation.ts';
import { extractActivityWaterQuality, PNSDW_MAX_TDS_PPM, PNSDW_MAX_TURBIDITY_NTU } from './water-quality.ts';

export interface OpsActivityInput {
  id: string;
  activity_date: string;
  activity_type: string;
  status: string;
  site_or_well: string | null;
  started_at?: string | null;
  completed_at?: string | null;
  is_sample?: boolean | null;
  details?: Record<string, unknown> | null;
}

export interface AreaWaterQualitySummary {
  samples: number;
  rawTurbAvg: number | null;
  rawTurbMax: number | null;
  prodTurbAvg: number | null;
  prodTurbMax: number | null;
  prodTurbExceedances: number;
  freeCl2Samples: number;
  freeCl2Min: number | null;
  freeCl2Max: number | null;
  tdsMax: number | null;
  tdsExceedances: number;
}

export interface AreaWaterLossSummary {
  backwashM3: number;
  backwashRuns: number;
  flushingM3: number;
  flushingRuns: number;
  totalM3: number;
}

export interface PaviaOpsCosts {
  chemicalPhp: number;
  bagFilterPhp: number;
  powerPhp: number;
  dieselPhp: number;
  totalPhp: number;
  costPerM3Php: number | null;
}

export interface PaviaOpsTotals {
  daysWithReadings: number;
  producedM3: number;
  distributedM3: number;
  intakeM3: number;
  powerKwh: number;
  backwashM3: number;
  backwashRuns: number;
  gensetDieselL: number;
  pacKg: number;
  polymerKg: number;
  chlorineGranularKg: number;
  chlorineLiquidL: number;
  chlorineReagentPcs: number;
  bagFiltersNew: number;
  bagFiltersWashed: number;
  costs: PaviaOpsCosts | null;
}

export interface PaviaDailyVolumePoint {
  date: string;
  rawM3: number | null;
  deliveredM3: number | null;
  distributedM3: number | null;
  producedM3: number | null;
  /** Active middle bar ("Delivered" when distributedM3 > 0, else "Produced" fallback). */
  valueM3: number | null;
  basis: 'delivered' | 'production' | 'none';
}

export interface PaviaDailyVolumeSummary {
  mode: 'delivered' | 'production' | 'mixed' | 'none';
  totalM3: number;
  rawTotalM3: number;
  distributedTotalM3: number;
  avgM3: number | null;
  peakM3: number | null;
  peakDate: string | null;
  daysWithData: number;
  deliveredDays: number;
  fallbackDays: number;
}

export interface PaviaAreaOpsReport {
  current: PaviaOpsTotals;
  previous: PaviaOpsTotals;
  dailySeries: PaviaDailyVolumePoint[];
  dailyVolumeSummary: PaviaDailyVolumeSummary;
  changes: {
    producedM3: MetricChange;
    distributedM3: MetricChange;
    intakeM3: MetricChange;
    powerKwh: MetricChange;
    backwashM3: MetricChange;
    backwashRuns: MetricChange;
    gensetDieselL: MetricChange;
    pacKg: MetricChange;
    polymerKg: MetricChange;
    chlorineGranularKg: MetricChange;
    chlorineLiquidL: MetricChange;
    chlorineReagentPcs: MetricChange;
    bagFiltersNew: MetricChange;
    bagFiltersWashed: MetricChange;
    totalCostPhp: MetricChange | null;
  };
}

export interface WakeboardOpsTotals {
  backwashM3: number;
  backwashRuns: number;
  chlorineGranularKg: number;
  chlorineLiquidL: number;
  chlorineReagentPcs: number;
  gensetDieselL: number;
  bagFiltersNew: number;
  bagFiltersWashed: number;
}

export interface WakeboardAreaOpsReport {
  current: WakeboardOpsTotals;
  previous: WakeboardOpsTotals;
  changes: {
    backwashM3: MetricChange;
    backwashRuns: MetricChange;
    chlorineGranularKg: MetricChange;
    chlorineLiquidL: MetricChange;
    chlorineReagentPcs: MetricChange;
    gensetDieselL: MetricChange;
    bagFiltersNew: MetricChange;
    bagFiltersWashed: MetricChange;
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function avg(vals: readonly number[]): number | null {
  if (vals.length === 0) return null;
  return round2(vals.reduce((a, b) => a + b, 0) / vals.length);
}

function optNum(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const n = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(n) ? n : null;
}

function posOrZero(raw: unknown): number {
  const n = optNum(raw);
  return n !== null && n > 0 ? n : 0;
}

function extractFreeCl2(d: Record<string, unknown>): number | null {
  for (const key of ['chlorineResidual', 'freeChlorine', 'postChlorineResidual', 'cl2Residual']) {
    const val = optNum(d[key]);
    if (val !== null && val >= 0 && val <= 20) return round2(val);
  }
  return null;
}

export function emptyWaterQuality(): AreaWaterQualitySummary {
  return {
    samples: 0,
    rawTurbAvg: null,
    rawTurbMax: null,
    prodTurbAvg: null,
    prodTurbMax: null,
    prodTurbExceedances: 0,
    freeCl2Samples: 0,
    freeCl2Min: null,
    freeCl2Max: null,
    tdsMax: null,
    tdsExceedances: 0,
  };
}

export function extractAreaWaterQuality(activities: readonly OpsActivityInput[]): AreaWaterQualitySummary {
  const rawTurbs: number[] = [];
  const prodTurbs: number[] = [];
  const freeCl2: number[] = [];
  const tdsVals: number[] = [];
  let samples = 0;

  for (const act of activities) {
    if (act.is_sample || act.status === 'draft') continue;
    const d = act.details && typeof act.details === 'object' ? act.details : {};
    const wq = extractActivityWaterQuality({
      activity_type: act.activity_type,
      site_or_well: act.site_or_well,
      details: d,
    });
    const cl2 = extractFreeCl2(d);
    const hasMetric =
      wq.rawTurbidityNtu !== null ||
      wq.siteTurbidityNtu !== null ||
      wq.siteTdsPpm !== null ||
      cl2 !== null;
    if (!hasMetric) continue;

    samples += 1;
    if (wq.rawTurbidityNtu !== null) rawTurbs.push(wq.rawTurbidityNtu);
    if (wq.siteTurbidityNtu !== null) prodTurbs.push(wq.siteTurbidityNtu);
    if (wq.siteTdsPpm !== null) tdsVals.push(wq.siteTdsPpm);
    if (cl2 !== null) freeCl2.push(cl2);
  }

  return {
    samples,
    rawTurbAvg: avg(rawTurbs),
    rawTurbMax: rawTurbs.length > 0 ? round2(Math.max(...rawTurbs)) : null,
    prodTurbAvg: avg(prodTurbs),
    prodTurbMax: prodTurbs.length > 0 ? round2(Math.max(...prodTurbs)) : null,
    prodTurbExceedances: prodTurbs.filter((v) => v > PNSDW_MAX_TURBIDITY_NTU).length,
    freeCl2Samples: freeCl2.length,
    freeCl2Min: freeCl2.length > 0 ? round2(Math.min(...freeCl2)) : null,
    freeCl2Max: freeCl2.length > 0 ? round2(Math.max(...freeCl2)) : null,
    tdsMax: tdsVals.length > 0 ? Math.round(Math.max(...tdsVals)) : null,
    tdsExceedances: tdsVals.filter((v) => v > PNSDW_MAX_TDS_PPM).length,
  };
}

export function emptyWaterLoss(): AreaWaterLossSummary {
  return { backwashM3: 0, backwashRuns: 0, flushingM3: 0, flushingRuns: 0, totalM3: 0 };
}

export function extractAreaWaterLoss(activities: readonly OpsActivityInput[]): AreaWaterLossSummary {
  let backwashM3 = 0;
  let backwashRuns = 0;
  let flushingM3 = 0;
  let flushingRuns = 0;

  for (const act of activities) {
    if (act.is_sample || act.status === 'draft') continue;
    const d = act.details && typeof act.details === 'object' ? act.details : {};
    if (act.activity_type === 'backwash') {
      const bw = extractBackwashWaterLoss(d, act.started_at, act.completed_at);
      backwashRuns += 1;
      backwashM3 = roundM3(backwashM3 + (bw.volumeM3 ?? 0));
    } else if (act.activity_type === 'flushing') {
      const fl = extractFlushingWaterLoss(d);
      flushingRuns += 1;
      flushingM3 = roundM3(flushingM3 + (fl.volumeM3 ?? 0));
    }
  }

  return {
    backwashM3,
    backwashRuns,
    flushingM3,
    flushingRuns,
    totalM3: roundM3(backwashM3 + flushingM3),
  };
}

function toPaviaOpsTotals(summary: PaviaPlantSummary, includeCosts: boolean): PaviaOpsTotals {
  const t = summary.totals;
  return {
    daysWithReadings: t.daysWithMeters,
    producedM3: roundM3(t.producedM3),
    distributedM3: roundM3(t.distributionM3),
    intakeM3: roundM3(t.intakeRawM3),
    powerKwh: round2(t.powerKwh),
    backwashM3: roundM3(t.backwashM3),
    backwashRuns: t.backwashRuns,
    gensetDieselL: round2(t.gensetDieselL),
    pacKg: round3(t.pacKg),
    polymerKg: round3(t.polymerKg),
    chlorineGranularKg: round3(t.chlorineGranKg),
    chlorineLiquidL: round3(t.chlorineLiqL),
    chlorineReagentPcs: t.chlorineReagentPcs,
    bagFiltersNew: t.newBagFilters,
    bagFiltersWashed: t.washedBagFilters,
    costs: includeCosts
      ? {
          chemicalPhp: round2(t.totalChemCostPhp),
          bagFilterPhp: round2(t.newBagFilterCostPhp),
          powerPhp: round2(t.powerCostPhp),
          dieselPhp: round2(t.gensetDieselCostPhp),
          totalPhp: round2(t.productionCostPhp),
          costPerM3Php: t.costPerProducedM3 ?? t.costPerDeliveredM3 ?? t.costPerDistM3 ?? null,
        }
      : null,
  };
}

export function buildPaviaAreaOpsReport(opts: {
  currentPeriod: ReportPeriod;
  previousPeriod: ReportPeriod;
  today: string;
  readings: readonly PaviaDailyReadingRow[];
  priorReading?: PaviaDailyReadingRow | null;
  nextReading?: PaviaDailyReadingRow | null;
  activities: readonly OpsActivityInput[];
  costRates?: readonly PaviaCostRateRow[];
  plantConfig?: Partial<PaviaPlantConfigRow> | null;
  inventoryUnitCosts?: ReadonlyMap<string, number>;
  includeCosts: boolean;
}): PaviaAreaOpsReport {
  const nonDraftActs = opts.activities
    .filter((a) => !a.is_sample && a.status !== 'draft')
    .map((a) => ({ ...a, details: a.details ?? null }));
  const rateHistory = opts.includeCosts ? (opts.costRates ?? []) : [];
  const consumableUnitCostsByCode = opts.includeCosts ? (opts.inventoryUnitCosts ?? new Map()) : new Map<string, number>();

  const curSum = buildPaviaPlantSummary({
    fromDate: opts.currentPeriod.start,
    toDate: opts.currentPeriod.end,
    today: opts.today,
    readings: opts.readings,
    priorReading: opts.priorReading ?? null,
    nextReading: opts.nextReading ?? null,
    alignToOperatingDay: true,
    activities: nonDraftActs,
    rateHistory,
    consumableUnitCostsByCode,
    plantConfig: opts.plantConfig ?? null,
  });
  const prevSum = buildPaviaPlantSummary({
    fromDate: opts.previousPeriod.start,
    toDate: opts.previousPeriod.end,
    today: opts.today,
    readings: opts.readings,
    priorReading: opts.priorReading ?? null,
    nextReading: opts.nextReading ?? null,
    alignToOperatingDay: true,
    activities: nonDraftActs,
    rateHistory,
    consumableUnitCostsByCode,
    plantConfig: opts.plantConfig ?? null,
  });

  const current = toPaviaOpsTotals(curSum, opts.includeCosts);
  const previous = toPaviaOpsTotals(prevSum, opts.includeCosts);
  let totalM3 = 0;
  let rawTotalM3 = 0;
  let distributedTotalM3 = 0;
  let deliveredDays = 0;
  let fallbackDays = 0;
  let peakM3: number | null = null;
  let peakDate: string | null = null;
  const dailySeries: PaviaDailyVolumePoint[] = curSum.days.map((day) => {
    const rawM3 = day.intakeRawM3 !== null && day.intakeRawM3 > 0 ? roundM3(day.intakeRawM3) : null;
    const distributedM3 = day.distributionM3 !== null && day.distributionM3 > 0 ? roundM3(day.distributionM3) : null;
    const totalDeliv = day.totalDeliveredM3 !== null && day.totalDeliveredM3 > 0 ? roundM3(day.totalDeliveredM3) : null;
    const producedM3 = day.producedM3 !== null && day.producedM3 > 0 ? roundM3(day.producedM3) : null;
    // Only treat a day as Delivered when the Distribution meter recorded flow; tiny free-water readings fall back cleanly to Production.
    const basis: PaviaDailyVolumePoint['basis'] = distributedM3 !== null ? 'delivered' : producedM3 !== null ? 'production' : 'none';
    const deliveredM3 = basis === 'delivered' ? (totalDeliv ?? distributedM3) : null;
    const valueM3 = basis === 'delivered' ? deliveredM3 : basis === 'production' ? producedM3 : null;
    if (rawM3 !== null) rawTotalM3 = roundM3(rawTotalM3 + rawM3);
    if (distributedM3 !== null) distributedTotalM3 = roundM3(distributedTotalM3 + distributedM3);
    if (valueM3 !== null) {
      totalM3 = roundM3(totalM3 + valueM3);
      if (basis === 'delivered') deliveredDays += 1;
      else fallbackDays += 1;
      if (peakM3 === null || valueM3 > peakM3) { peakM3 = valueM3; peakDate = day.date; }
    }
    return { date: day.date, rawM3, deliveredM3, distributedM3, producedM3, valueM3, basis };
  });
  const daysWithData = deliveredDays + fallbackDays;
  const dailyVolumeSummary: PaviaDailyVolumeSummary = {
    mode: daysWithData === 0 ? 'none' : fallbackDays === 0 ? 'delivered' : deliveredDays === 0 ? 'production' : 'mixed',
    totalM3, rawTotalM3, distributedTotalM3, avgM3: daysWithData > 0 ? round2(totalM3 / daysWithData) : null,
    peakM3, peakDate, daysWithData, deliveredDays, fallbackDays,
  };

  return { current, previous, dailySeries, dailyVolumeSummary, changes: {
      producedM3: change(current.producedM3, previous.producedM3),
      distributedM3: change(current.distributedM3, previous.distributedM3),
      intakeM3: change(current.intakeM3, previous.intakeM3),
      powerKwh: change(current.powerKwh, previous.powerKwh),
      backwashM3: change(current.backwashM3, previous.backwashM3),
      backwashRuns: change(current.backwashRuns, previous.backwashRuns),
      gensetDieselL: change(current.gensetDieselL, previous.gensetDieselL),
      pacKg: change(current.pacKg, previous.pacKg),
      polymerKg: change(current.polymerKg, previous.polymerKg),
      chlorineGranularKg: change(current.chlorineGranularKg, previous.chlorineGranularKg),
      chlorineLiquidL: change(current.chlorineLiquidL, previous.chlorineLiquidL),
      chlorineReagentPcs: change(current.chlorineReagentPcs, previous.chlorineReagentPcs),
      bagFiltersNew: change(current.bagFiltersNew, previous.bagFiltersNew),
      bagFiltersWashed: change(current.bagFiltersWashed, previous.bagFiltersWashed),
      totalCostPhp:
        current.costs && previous.costs ? change(current.costs.totalPhp, previous.costs.totalPhp) : null,
    },
  };
}

function summarizeWakeboardPeriod(period: ReportPeriod, activities: readonly OpsActivityInput[], catalog?: readonly SiteCatalogEntry[]): WakeboardOpsTotals {
  const out: WakeboardOpsTotals = {
    backwashM3: 0, backwashRuns: 0, chlorineGranularKg: 0, chlorineLiquidL: 0,
    chlorineReagentPcs: 0, gensetDieselL: 0, bagFiltersNew: 0, bagFiltersWashed: 0,
  };

  for (const act of activities) {
    if (act.is_sample || act.status === 'draft') continue;
    if (!inPeriod(act.activity_date, period)) continue;
    if (resolveAreaFromSite(act.site_or_well, catalog) !== 'WAKEBOARD') continue;
    const d = act.details && typeof act.details === 'object' ? act.details : {};

    if (act.activity_type === 'backwash') {
      const bw = extractBackwashWaterLoss(d, act.started_at, act.completed_at);
      out.backwashRuns += 1;
      out.backwashM3 = roundM3(out.backwashM3 + (bw.volumeM3 ?? 0));
    } else if (act.activity_type === CHLORINE_REFILL_ACTIVITY_TYPE) {
      const qty = posOrZero(d.amountAdded);
      if (qty > 0) {
        const chem = String(d.chemicalType ?? '').toLowerCase();
        const unit = String(d.amountUnit ?? '').trim().toLowerCase();
        if (/(sodium|liquid|12\.5)/i.test(chem) || unit === 'l' || unit === 'liter' || unit === 'liters') {
          out.chlorineLiquidL = roundChemQty(out.chlorineLiquidL + qty);
        } else {
          out.chlorineGranularKg = roundChemQty(out.chlorineGranularKg + qty);
        }
      }
      out.chlorineReagentPcs += extractChlorineReagentSachets(d);
    } else if (act.activity_type === BAG_FILTER_ACTIVITY_TYPE) {
      const counts = extractBagFilterCounts(d);
      out.bagFiltersNew += counts.newCount;
      out.bagFiltersWashed += counts.washedCount;
    } else if (act.activity_type === 'water_sampling' || act.activity_type === 'pump_monitoring' || act.activity_type === 'tank_cleaning') {
      out.chlorineReagentPcs += extractChlorineReagentSachets(d);
    } else if (act.activity_type === 'genset_fuel_refill') {
      const liters = posOrZero(d.litersAdded);
      const fuel = String(d.fuelType ?? 'Diesel').toLowerCase();
      if (liters > 0 && fuel !== 'gasoline') out.gensetDieselL = round3(out.gensetDieselL + liters);
    } else if (act.activity_type === 'genset_monitoring') {
      const initF = optNum(d.gensetInitialFuel);
      const finF = optNum(d.gensetFinalFuel);
      if (initF !== null && finF !== null && initF >= 0 && finF >= 0 && initF > finF) {
        out.gensetDieselL = round3(out.gensetDieselL + (initF - finF));
      }
    }
  }

  return out;
}

export function buildWakeboardAreaOpsReport(opts: {
  currentPeriod: ReportPeriod;
  previousPeriod: ReportPeriod;
  activities: readonly OpsActivityInput[];
  catalog?: readonly SiteCatalogEntry[];
}): WakeboardAreaOpsReport {
  const current = summarizeWakeboardPeriod(opts.currentPeriod, opts.activities, opts.catalog);
  const previous = summarizeWakeboardPeriod(opts.previousPeriod, opts.activities, opts.catalog);
  return {
    current,
    previous,
    changes: {
      backwashM3: change(current.backwashM3, previous.backwashM3),
      backwashRuns: change(current.backwashRuns, previous.backwashRuns),
      chlorineGranularKg: change(current.chlorineGranularKg, previous.chlorineGranularKg),
      chlorineLiquidL: change(current.chlorineLiquidL, previous.chlorineLiquidL),
      chlorineReagentPcs: change(current.chlorineReagentPcs, previous.chlorineReagentPcs),
      gensetDieselL: change(current.gensetDieselL, previous.gensetDieselL),
      bagFiltersNew: change(current.bagFiltersNew, previous.bagFiltersNew),
      bagFiltersWashed: change(current.bagFiltersWashed, previous.bagFiltersWashed),
    },
  };
}
