import type { PaviaDayMetrics, PaviaMeterWindow, PaviaProducedBasis } from '../pavia-plant-metrics-types.ts';
import type { PaviaDayActivitySignals } from './activity-signals.ts';
import {
  avgOrNull,
  computeMeterDelta,
  enumerateIsoDates,
  isoDayDiff,
  round2,
  round3,
} from './meters-and-rates.ts';
import type {
  PaviaCustomMeterDef,
  PaviaDailyReadingRow,
  PaviaEffectiveRates,
} from './types.ts';

export function computePaviaDayMetrics(params: {
  date: string;
  today: string;
  reading: PaviaDailyReadingRow | null;
  prev: PaviaDailyReadingRow | null;
  allSortedReadings: readonly PaviaDailyReadingRow[];
  alignToOperatingDay: boolean;
  rates: PaviaEffectiveRates;
  act: PaviaDayActivitySignals;
  actAggByDate: ReadonlyMap<string, PaviaDayActivitySignals>;
  dateSet: ReadonlySet<string>;
  configuredCustomMeters: readonly PaviaCustomMeterDef[];
}): PaviaDayMetrics {
  const {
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
  } = params;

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
  const spanDates =
    alignToOperatingDay && endR && (meterSpanDays ?? 1) > 1
      ? enumerateIsoDates(d, endR.reading_date).slice(0, -1)
      : [d];
  const spanBackwashM3 = spanDates.reduce((sum, x) => sum + (actAggByDate.get(x)?.backwashM3 ?? 0), 0);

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
  const postBfUsableM3 = postBfProductM3 === 0 && (preMmfM3 ?? 0) > 0 ? null : postBfProductM3;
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
  const newBagFilterCostPhp = round2(act.newBagFilters * rates.bagFilter5umCostPerPc);
  // The one production-cost definition: chemicals + energy (grid + genset diesel) + new 5 µm bag filters.
  const productionCostPhp =
    totalEnergyCostPhp !== null ? round2(totalChemCostPhp + totalEnergyCostPhp + newBagFilterCostPhp) : null;

  const unitCostBasisPhp = spanDates.length === 1 ? productionCostPhp : null;
  const costPerDistM3 =
    unitCostBasisPhp !== null && distributionM3 !== null && distributionM3 > 0
      ? round2(unitCostBasisPhp / distributionM3)
      : null;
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

  return {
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
    costPerDistM3,
    costPerDeliveredM3,
    costPerProducedM3,
  };
}
