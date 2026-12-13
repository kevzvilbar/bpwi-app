/**
 * Per-day and per-period metric shapes for the Pavia Plant daily log. Type declarations only (erased at
 * runtime); `lib/pavia-plant-ops.ts` re-exports them, so existing imports keep working.
 */
import type { PaviaDailyReadingRow, PaviaEffectiveRates } from './pavia-plant-ops.ts';

/**
 * State of a row's meter window.
 * - `complete`: both the start and end readings exist, so the meter deltas are real.
 * - `pending`: operating-day mode, the day's own reading exists but the next morning's reading is not in yet.
 * - `incomplete`: a reading needed for the window is missing.
 */
export type PaviaMeterWindow = 'complete' | 'pending' | 'incomplete';

export type PaviaMeterFlagKind = 'stuck' | 'unusual';

/** Automatic, unconfirmed suspicion about a meter. A person still has to confirm it (not persisted here). */
export interface PaviaMeterFlag {
  meter: 'intake_raw_m3' | 'pre_mmf_m3' | 'distribution_m3';
  kind: PaviaMeterFlagKind;
  detail: string;
}

/** Where a day's produced volume came from. Post-BF is a real meter; the other basis is calculated. */
export type PaviaProducedBasis = 'post_bf' | 'pre_mmf_less_backwash';

export interface PaviaDayMetrics {
  date: string;
  reading: PaviaDailyReadingRow | null;
  priorReadingDate: string | null;
  hasBaseline: boolean;
  hasNegativeAnomaly: boolean;
  meterWindow: PaviaMeterWindow;
  /** Date of the reading that closes the window (operating-day mode: the next reading after `date`). */
  meterWindowEndDate: string | null;
  /** Days the meter window spans; above 1 means a reading day was skipped and the delta covers several days. */
  meterSpanDays: number | null;
  meterFlags: PaviaMeterFlag[];
  /**
   * Water produced into the product tanks. Post-BF meter when read, otherwise Pre-MMF minus MMF backwash.
   * Calculated only: never stored in the Distribution field (NWRB reads the Pavia meters).
   */
  producedM3: number | null;
  producedBasis: PaviaProducedBasis | null;
  producedIsDerived: boolean;
  powerMeterMultiplier: number;
  powerRawDeltaKwh: number | null;
  powerKwh: number | null;
  intakeRawM3: number | null;
  preMmfM3: number | null;
  postBfProductM3: number | null;
  belcyCommercialM3: number | null;
  distributionM3: number | null;
  freeWaterM3: number | null;
  customMeterDeltas: Record<string, number | null>;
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
  chlorineReagentPcs: number;
  pacDoseMgL: number | null;
  polymerDoseMgL: number | null;
  chlorineDoseMgL: number | null;
  backwashM3: number;
  backwashRuns: number;
  /** MMF backwash runs with no recorded volume. They count as 0 m³, which overstates derived production. */
  backwashUnmeteredRuns: number;
  /** MMF backwash runs whose volume is an estimate (orifice, bucket test or flow rate), not a meter. */
  backwashEstimatedRuns: number;
  newBagFilters: number;
  washedBagFilters: number;
  washedReturnedBagFilters: number;
  discardedBagFilters: number;
  // Water quality & Genset (#3 & #4)
  rawTurbidityNtu: number | null;
  productTurbidityNtu: number | null;
  rawTdsPpm: number | null;
  productTdsPpm: number | null;
  phLevel: number | null;
  chlorineResidualMgL: number | null;
  gensetDieselL: number;
  gensetRunHours: number;
  // Costs (₱) — rendered/exported ONLY when includeCosts = true
  rates: PaviaEffectiveRates;
  pacCostPhp: number;
  polymerCostPhp: number;
  chlorineCostPhp: number;
  chlorineReagentCostPhp: number;
  totalChemCostPhp: number;
  powerCostPhp: number | null;
  gensetDieselCostPhp: number;
  totalEnergyCostPhp: number | null;
  productionCostPhp: number | null; // Chem + Grid Power + Genset Diesel + New Bag Filters
  newBagFilterCostPhp: number; // Component of productionCostPhp, kept for the breakdown; washed = ₱0
  costPerDistM3: number | null;
  costPerDeliveredM3: number | null;
  costPerProducedM3: number | null;
}

export interface PaviaPeriodTotals {
  daysWithMeters: number;
  daysWithPowerDelta: number;
  powerKwh: number;
  intakeRawM3: number;
  preMmfM3: number;
  postBfProductM3: number;
  postBfDaysCount: number;
  belcyCommercialM3: number;
  belcyCommercialDaysCount: number;
  distributionM3: number;
  freeWaterM3: number;
  customMeterTotals: Record<string, number>;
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
  chlorineReagentPcs: number;
  backwashM3: number;
  backwashRuns: number;
  newBagFilters: number;
  washedBagFilters: number;
  washedReturnedBagFilters: number;
  discardedBagFilters: number;
  avgRawTurbidityNtu: number | null;
  avgProductTurbidityNtu: number | null;
  maxProductTurbidityNtu: number | null;
  avgRawTdsPpm: number | null;
  avgProductTdsPpm: number | null;
  maxProductTdsPpm: number | null;
  avgPhLevel: number | null;
  avgChlorineResidualMgL: number | null;
  gensetDieselL: number;
  gensetRunHours: number;
  pacCostPhp: number;
  polymerCostPhp: number;
  chlorineCostPhp: number;
  chlorineReagentCostPhp: number;
  totalChemCostPhp: number;
  powerCostPhp: number;
  gensetDieselCostPhp: number;
  totalEnergyCostPhp: number;
  productionCostPhp: number; // Chem + Energy + New Bag Filters
  newBagFilterCostPhp: number; // Component of productionCostPhp
  costPerDistM3: number | null;
  costPerDeliveredM3: number | null;
  producedM3: number;
  producedDaysCount: number;
  costPerProducedM3: number | null;
}
