import { addIsoDays } from '../date.ts';
import { applyMeterFlags } from '../pavia-meter-flags.ts';
import type { PaviaDayMetrics, PaviaPeriodTotals } from '../pavia-plant-metrics-types.ts';
import {
  aggregatePaviaActivitiesByDate,
  createEmptyActivitySignals,
} from './activity-signals.ts';
import { computePaviaDayMetrics } from './day-metrics.ts';
import {
  avgOrNull,
  enumerateIsoDates,
  normalizeCustomMeters,
  resolveEffectiveRates,
  round2,
  round3,
} from './meters-and-rates.ts';
import type {
  PaviaCostRateRow,
  PaviaDailyReadingRow,
  PaviaPlantActivityRow,
  PaviaPlantConfigRow,
  PaviaPlantSummary,
} from './types.ts';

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

  const allDates = enumerateIsoDates(fromDate, toDate);
  const dateSet = new Set(allDates);
  const actAggByDate = aggregatePaviaActivitiesByDate(activities, dateSet);
  const configuredCustomMeters = normalizeCustomMeters(plantConfig?.custom_meters);

  const days: PaviaDayMetrics[] = allDates.map((d) => {
    const reading = readingsByDate.get(d) ?? null;
    const prev =
      allSortedReadings
        .filter((r) => r.reading_date < d)
        .sort((a, b) => b.reading_date.localeCompare(a.reading_date))[0] ?? null;

    const rates = resolveEffectiveRates(d, rateHistory, consumableUnitCostsByCode, plantConfig);
    const act = actAggByDate.get(d) ?? createEmptyActivitySignals();

    return computePaviaDayMetrics({
      date: d,
      today,
      reading,
      prev,
      allSortedReadings,
      alignToOperatingDay,
      rates,
      act,
      actAggByDate,
      dateSet,
      configuredCustomMeters,
    });
  });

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
