import type {
  PaviaDayMetrics,
  PaviaMeterFlag,
  PaviaMeterFlagKind,
  PaviaMeterWindow,
  PaviaPeriodTotals,
  PaviaProducedBasis,
} from '../pavia-plant-metrics-types.ts';

export type {
  PaviaDayMetrics,
  PaviaMeterFlag,
  PaviaMeterFlagKind,
  PaviaMeterWindow,
  PaviaPeriodTotals,
  PaviaProducedBasis,
};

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

export type PaviaCustomMeterDef = {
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
};

export type PaviaMeterLabels = Partial<Record<PaviaMeterKey, string>>;

export const DEFAULT_PAVIA_METER_LABELS: Record<
  PaviaMeterKey,
  { label: string; shortLabel: string; unit: string }
> = {
  power_meter_kwh: { label: 'Power Meter Reading', shortLabel: 'Power', unit: 'kWh' },
  intake_raw_m3: { label: 'Intake Raw Water Meter', shortLabel: 'Intake', unit: 'm³' },
  pre_mmf_m3: { label: 'After Settling / Pre-MMF Water Meter', shortLabel: 'Pre-MMF', unit: 'm³' },
  post_bf_product_m3: { label: 'Post-BF Product Water Meter', shortLabel: 'Post-BF', unit: 'm³' },
  belcy_commercial_m3: { label: 'Belcy Bldg. Meter (1" Commercial)', shortLabel: 'Belcy Bldg. (1")', unit: 'm³' },
  distribution_m3: { label: 'Distribution Water Meter', shortLabel: 'Dist', unit: 'm³' },
  free_water_m3: { label: 'Free Community Water Meter', shortLabel: 'Free', unit: 'm³' },
};

export type PaviaMeterResetSpec = {
  replaced?: boolean;
  prevFinalReading?: number | null;
  newStartReading?: number | null;
};

export type PaviaMeterResetFlags = Record<string, PaviaMeterResetSpec | undefined>;

export type PaviaProductTankLevels = {
  tank1Pct?: number | null;
  tank2Pct?: number | null;
  tank3Pct?: number | null;
  tank4Pct?: number | null;
};

export type PumpDutyMode = 'main' | 'spare' | 'both' | null;

export type PaviaActivePumps = {
  preMmfBooster?: PumpDutyMode;
  distBooster?: PumpDutyMode;
};

export type PaviaClarifierDesludging = {
  clarifier1Runs?: number | null;
  clarifier2Runs?: number | null;
};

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
  /** Last backwash across all periods (shift history); falls back to the period value. */
  lastEverDate?: string | null;
  latestDeltaPsi: number | null;
  latestEndTurbidityNtu: number | null;
  latestClarity: string | null;
}

export interface PaviaBfHousingHealth {
  housing: string;
  mmfGroup: 'MMF 1' | 'MMF 2' | 'MMF 3' | 'MMF 4';
  lastChangedDate: string | null;
  daysSinceChange: number | null;
  /** Last bag filter change across all periods (shift history); falls back to the period value. */
  lastEverDate?: string | null;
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
