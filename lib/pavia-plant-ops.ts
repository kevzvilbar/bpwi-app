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

export { METER_UNUSUAL_DEVIATION } from './pavia-meter-flags.ts';

export {
  DEFAULT_PAVIA_METER_LABELS,
  DEFAULT_PAVIA_PLANT_CONFIG,
  type MeterDeltaResult,
  type PaviaActivePumps,
  type PaviaAssetHealth,
  type PaviaBfHousingHealth,
  type PaviaClarifierDesludging,
  type PaviaCostRateRow,
  type PaviaCustomMeterDef,
  type PaviaCustomMeterPfdStage,
  type PaviaCustomMeterUnit,
  type PaviaDailyReadingRow,
  type PaviaDayDesludgingSummary,
  type PaviaDayMetrics,
  type PaviaEffectiveRates,
  type PaviaMeterFlag,
  type PaviaMeterFlagKind,
  type PaviaMeterKey,
  type PaviaMeterLabels,
  type PaviaMeterResetFlags,
  type PaviaMeterResetSpec,
  type PaviaMeterWindow,
  type PaviaMmfUnitHealth,
  type PaviaPeriodTotals,
  type PaviaPlantActivityRow,
  type PaviaPlantAlert,
  type PaviaPlantCompliance,
  type PaviaPlantConfigRow,
  type PaviaPlantSummary,
  type PaviaProducedBasis,
  type PaviaProductTankLevels,
  type PaviaStockRunwayItem,
  type PumpDutyMode,
} from './pavia-plant/types.ts';

export {
  buildCustomMeterKey,
  computeMeterDelta,
  enumerateIsoDates,
  getActiveCustomMeters,
  isMissingPaviaPlantTableError,
  normalizeCustomMeters,
  resolveEffectiveRates,
  resolvePaviaMeterLabel,
  summarizePaviaDesludgingForDate,
} from './pavia-plant/meters-and-rates.ts';

export { buildPaviaPlantSummary } from './pavia-plant/summary.ts';

export {
  buildPaviaAssetHealth,
  buildPaviaStockRunway,
  evaluatePaviaPlantAlerts,
} from './pavia-plant/health-and-alerts.ts';

export { buildPaviaPlantCsv, formatPhp } from './pavia-plant/csv-export.ts';
