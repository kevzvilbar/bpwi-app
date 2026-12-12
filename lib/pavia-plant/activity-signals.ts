import { isPaviaPlantSite, CHEMICAL_DOSING_ACTIVITY_TYPE, roundChemQty } from '../chemical-dosing.ts';
import { BAG_FILTER_ACTIVITY_TYPE, extractBagFilterCounts } from '../bag-filter.ts';
import { CHLORINE_REFILL_ACTIVITY_TYPE } from '../chlorine-refill.ts';
import { extractChlorineReagentSachets } from '../chlorine-reagent.ts';
import { extractBackwashWaterLoss } from '../water-loss-tabulation.ts';
import { hydrateBackwashVolumeMode, isEstimatedBackwashMode } from '../backwash-volume.ts';
import { isPaviaMmfBackwash } from '../backwash-units.ts';
import { extractActivityWaterQuality } from '../water-quality.ts';
import { optNonNegNum, posNumOrZero, round2, round3 } from './meters-and-rates.ts';
import type { PaviaPlantActivityRow } from './types.ts';

export interface PaviaDayActivitySignals {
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

export function createEmptyActivitySignals(): PaviaDayActivitySignals {
  return {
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
}

export function extractActivitySignals(act: PaviaPlantActivityRow): PaviaDayActivitySignals {
  const out = createEmptyActivitySignals();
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

export function aggregatePaviaActivitiesByDate(
  activities: readonly PaviaPlantActivityRow[],
  dateSet: ReadonlySet<string>,
): Map<string, PaviaDayActivitySignals> {
  const actAggByDate = new Map<string, PaviaDayActivitySignals>();

  for (const act of activities) {
    if (act.is_sample === true) continue;
    if (!dateSet.has(act.activity_date)) continue;
    if (
      !isPaviaPlantSite(act.site_or_well) &&
      !(act.activity_type === 'backwash' && /^pavia\s+plant\b/i.test((act.site_or_well ?? '').trim()))
    ) {
      continue;
    }
    const agg = actAggByDate.get(act.activity_date) ?? createEmptyActivitySignals();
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

  return actAggByDate;
}
