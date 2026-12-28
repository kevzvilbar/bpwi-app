import type { PumpRegisterFields } from '../pump-house-readings.ts';
import type { WellPulloutFormDetails } from '../well-pullout-types.ts';
import type { TankCleaningFormDetails } from '../tank-cleaning-types.ts';
import type { LeakVolumeLossFormState } from '../leak-volume-loss.ts';
import type { FlushingMeterStatus } from '../flushing-volume.ts';
import type { FuelActivitiesFormState } from '../fuel-activities.ts';
import type { ChlorineRefillFormState } from '../chlorine-refill.ts';
import type { ChemicalDosingFormState } from '../chemical-dosing.ts';
import type { BagFilterFormState } from '../bag-filter.ts';
import type { StockTransferFormState } from '../stock-transfer.ts';
import type { GensetMonitoringFormState } from '../genset-monitoring.ts';
import type { BackwashFlowUnit, BackwashVolumeMode } from '../backwash-volume.ts';
import type { ProductionMeterFormState } from '../production-meter-reading.ts';
import type { DesludgingFormState } from '../desludging.ts';
import type { PlantMeterRepairFormState } from './plant-meter-repair.ts';
import type { EquipmentRepairFormState } from './equipment-repair.ts';

export const GPS_INTERNAL_DETAIL_KEYS: ReadonlySet<string> = new Set(['gpsSource', 'gpsAccuracyM']);

export type ActivityCategory = 'plant' | 'network' | 'metering' | 'grounds';

export interface ActivityTypeDef {
  id: string;
  label: string;
  shortLabel: string;
  category: ActivityCategory;
  color: string;
}

export type MeterTestVerdict = 'Passed' | 'Fast Moving' | 'Slow Moving';
export type MeterTestRecommendation = 'Retain' | 'Replace';

export interface MeterTestCalculation {
  err1: number | null;
  err2: number | null;
  err3: number | null;
  avgErr: number | null;
  verdict: MeterTestVerdict | null;
  recommendation: MeterTestRecommendation | null;
}

export type DailyActivityRow = {
  id: string;
  organization_id: string;
  activity_date: string;
  logged_by: string | null;
  lead_operator_id: string | null;
  crew_operator_ids: string[];
  shift_type_id: string | null;
  area_code_id: string | null;
  site_or_well: string | null;
  location_id?: string | null;
  genset_id?: string | null;
  genset_assigned_at?: string | null;
  block_lot: string | null;
  activity_type: string;
  pm_task_id: string | null;
  job_order_id?: string | null;
  status: 'draft' | 'submitted' | 'verified' | 'flagged';
  started_at: string | null;
  completed_at: string | null;
  gps_lat: number | null;
  gps_lng: number | null;
  notes: string | null;
  details: Record<string, unknown>;
  photo_urls: string[];
  photo_storage_paths: string[];
  photos_expires_at: string | null;
  photos_purged_at: string | null;
  photo_hold?: boolean;
  photo_hold_by?: string | null;
  photo_hold_at?: string | null;
  signature_data?: string | null;
  prepared_signature_data?: string | null;
  verified_signature_data?: string | null;
  verified_by: string | null;
  verified_at: string | null;
  review_note: string | null; revision_count?: number;
  is_sample?: boolean;
  sample_expires_at?: string | null;
  created_at: string;
  updated_at: string;
};

export interface BlowOffItem {
  name: string;
  initialRead: string;
  finalRead: string;
  diameterMm?: string;
  pressurePsi?: string;
  dischargeCoeff?: string;
  startTime?: string;
  endTime?: string;
  durationMinutes?: string;
}

export interface UsedMaterialItem {
  item: string;
  qty: string;
  unit?: string;
}

export interface HaulingCycleItem {
  sourceLocation: string;
  deliveryLocation: string;
  volumeM3: string;
  loadingTime: string;
  injectionTime: string;
}

export interface ActivityDetailFieldsState extends PumpRegisterFields {
  // 1. Genset
  gensetInitialFuel: string;
  gensetFinalFuel: string;
  runningHours: string;
  gensetCause: 'Routine' | 'Power Outage' | 'PMS';
  genset: GensetMonitoringFormState;

  // 2. Pump Monitoring
  pressurePsi: string;
  flowLps: string;
  /** Seconds taken to fill 100 L; flow (LPS) is worked out from it. */
  fillSecondsPer100L: string;
  totalizerReading: string;
  meterMultiplier: string;
  /** Filter in/out gauges keyed by unit name (MMF 1, Zeomedia Filter 2, IMF, ...). */
  filterPressures: Record<string, { inPsi: string; outPsi: string }>;
  /** Bag filter inlet pressure (PSI); there is no outlet gauge. */
  bagFilterInPsi: string;
  chlorineResidual: string;
  chlorineReagentSachets: string;
  vfdSetFreqHz: string;
  vfdRawPumpFreqHz: string;
  vfdBoosterClarifierMmfFreqHz: string;
  vfdDistributionPumpFreqHz: string;

  // 3. Flushing
  flushingMeterStatus: FlushingMeterStatus;
  flushingInitialRead: string;
  flushingFinalRead: string;
  blowOffs: BlowOffItem[];

  // 4. Customer & Metering (common + meter test)
  accountNumber: string;
  accountName: string;
  meterBrand: string;
  meterSerialNumber: string;
  meterSize: string;
  meterNature: 'Old' | 'New';
  testNature: 'Re-testing' | 'Initial';
  refVolumeM3: string;
  initialReading: string;
  reading1: string;
  reading2: string;
  reading3: string;
  witnessedBy: string;

  // Replacement / check fields
  oldMeterBrand: string;
  oldMeterSerial: string;
  oldMeterReading: string;
  newMeterBrand: string;
  newMeterSerial: string;
  newMeterReading: string;
  currentMeterReading: string;
  isMeterRunning: 'Yes' | 'No';
  needsDeclogging: 'No' | 'Yes';

  // 5. Leak Repair / Detection
  pipeSize: string;
  leakType: string;
  usedMaterials: UsedMaterialItem[];
  leakLoss: LeakVolumeLossFormState;

  // 6. Water Hauling
  vehicleType: string;
  plateNumber: string;
  driverName: string;
  haulingCycles: HaulingCycleItem[];

  // 7. Water Sampling & Pump Monitoring Water Quality (Turbidity & TDS)
  turbidityNtu: string;
  tdsPpm: string;
  rawTurbidityNtu: string;
  productTurbidityNtu: string;
  rawTdsPpm: string;
  productTdsPpm: string;
  phLevel: string;
  samplePoint: string;

  // 8. Backwash / Thermal Scanning / Water Level Monitoring
  filterUnit: string;
  backwashDurationMin: string;
  backwashPressureInPsi: string;
  backwashPressureOutPsi: string;
  waterClarity: 'Clear' | 'Slightly Turbid' | 'Turbid';
  productTurbidityStartNtu: string;
  productTurbidityEndNtu: string;
  backwashVolumeMode: BackwashVolumeMode;
  backwashMeterBefore: string;
  backwashMeterAfter: string;
  backwashPipeDiameterMm: string;
  backwashOrificePressurePsi: string;
  backwashDischargeCoeff: string;
  backwashContainerLiters: string;
  backwashFillSeconds: string;
  backwashFlowRate: string;
  backwashFlowUnit: BackwashFlowUnit;
  scannedEquipment: string;
  maxTempC: string;
  hotspotFound: 'No' | 'Yes';
  outageEvent: 'shutdown' | 'restoration';
  outageCause: string; outageCauseOther: string;
  outageDate: string; outageTime: string;
  ongoingRepairType?: string;
  swlMeters: string; pwlMeters: string;

  // 9. Deep Well Pump & Motor Pull-Out
  wellPullout: WellPulloutFormDetails;

  // 10. Tank Cleaning & Sanitation
  tankCleaning: TankCleaningFormDetails;

  // 11. Vehicle & Genset Fuel Operations
  fuel: FuelActivitiesFormState;

  // 12. Chlorine Refilling (Dosing Drum); residual reuses `chlorineResidual`
  chlorine: ChlorineRefillFormState;

  // 13. Chemical Dosing (PAC & Polymer) — Pavia Plant
  chemicalDosing: ChemicalDosingFormState;

  // 14. Bag Filter Replacement / Washing (Pavia Plant & Wells)
  bagFilter: BagFilterFormState;

  // 15. Chemical & Stock Transfer Between Sites
  stockTransfer: StockTransferFormState;

  // 16. NWRB Production / Flow Meter Reading
  productionMeter: ProductionMeterFormState;

  // 17. Clarifier & Flocculation Tank Desludging (Pavia Plant)
  desludging: DesludgingFormState;

  // 18. Plant Meter Repair (Pavia Plant)
  plantMeterRepair: PlantMeterRepairFormState;

  // 19. Equipment / Pump Repair & Declogging
  equipmentRepair: EquipmentRepairFormState;
}

export type ActivityPrintMode =
  | 'activity'
  | 'meter_test'
  | 'well_pull_out'
  | 'tank_cleaning'
  | 'leak_volume_loss'
  | 'flushing_volume';

export interface ActivitySpecialPrintDef {
  mode: ActivityPrintMode;
  label: string;
  color: string;
}

export interface ActivityParameterRow {
  key: string;
  label: string;
  value: string;
}

export type FormatActivityParameterOptions = {
  skipGensetChecklist?: boolean;
  skipLeakLossInternal?: boolean;
  skipFlushingInternal?: boolean;
};

export interface ActivityFieldSpec {
  key: string;
  label: string;
  format?: (val: unknown, details: Record<string, unknown>) => string | null;
}

export interface ActivityValidationContext {
  activityType: string;
  startedHHMM: string;
  completedHHMM: string;
  details: ActivityDetailFieldsState;
  siteOrWell?: string;
}

export interface ActivityPlugin extends ActivityTypeDef {
  formColumn: { column_id: string | null; others_specify: string };
  specialPrint?: ActivitySpecialPrintDef;
  validate?: (ctx: ActivityValidationContext) => string | null;
  buildDetails?: (f: ActivityDetailFieldsState, meterCalc: MeterTestCalculation) => Record<string, unknown>;
  formatTelemetry?: (act: DailyActivityRow) => string[];
  /** Controls whether legacy accountNumber/accountName fallback telemetry runs before plugin telemetry. Defaults to true when plugin does not skip it. */
  skipDefaultAccountTelemetry?: boolean;
  parameterSpecs?: readonly ActivityFieldSpec[];
  parameterConfig?: {
    flattenNestedKey?: string;
    skipKeys?: ReadonlySet<string>;
  };
  /** Optional full override for parameter row formatting (e.g. chlorine_refill). */
  formatParameterRowsOverride?: (raw: Record<string, unknown>) => ActivityParameterRow[];
  /** Optional extra rows appended after parameterSpecs (e.g. well_pull_out electrical triplets). */
  appendParameterRows?: (source: Record<string, unknown>) => ActivityParameterRow[];
}

export const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

export function cleanTrim(v: string | null | undefined): string {
  return typeof v === 'string' ? v.trim() : '';
}

export function scalarStr(val: unknown): string | null {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'boolean') return val ? 'Yes' : 'No';
  if (typeof val === 'number') return Number.isFinite(val) ? String(val) : null;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    return trimmed ? trimmed : null;
  }
  return null;
}

export const withUnit =
  (unit: string, position: 'suffix' | 'prefix' = 'suffix') =>
  (val: unknown): string | null => {
    const s = scalarStr(val);
    if (!s) return null;
    if (position === 'prefix') {
      return s.toLowerCase().startsWith(unit.toLowerCase()) ? s : `${unit} ${s}`;
    }
    if (s.toLowerCase().endsWith(unit.toLowerCase())) return s;
    if (unit === '%') return `${s}%`;
    return `${s} ${unit}`;
  };

export const yesOnlyBool = (val: unknown): string | null => (val === true ? 'Yes' : null);

export function formatUsedMaterials(val: unknown): string | null {
  if (!Array.isArray(val) || val.length === 0) return null;
  const parts = val
    .map((item) => {
      if (isRecord(item)) {
        const itemName = cleanTrim(typeof item.item === 'string' ? item.item : String(item.item ?? ''));
        if (!itemName) return '';
        const qty = item.qty !== undefined && item.qty !== null && String(item.qty).trim() !== '' ? String(item.qty).trim() : '1';
        const unit = typeof item.unit === 'string' && item.unit.trim() ? ` ${item.unit.trim()}` : '';
        return `${itemName} (${qty}${unit})`;
      }
      return scalarStr(item) ?? '';
    })
    .filter(Boolean);
  return parts.length > 0 ? parts.join('; ') : null;
}

export function formatBlowOffs(val: unknown): string | null {
  if (!Array.isArray(val) || val.length === 0) return null;
  const parts = val
    .map((item) => {
      if (!isRecord(item)) return scalarStr(item) ?? '';
      const name = cleanTrim(typeof item.name === 'string' ? item.name : String(item.name ?? '')) || 'Blow-off';
      if (item.volumeM3 != null && item.diameterMm != null) {
        return `${name} (${String(item.diameterMm)}mm @ ${String(item.pressurePsi ?? '—')} PSI, ${String(item.durationMinutes ?? '—')} min = ${Number(item.volumeM3).toFixed(2)} m³)`;
      }
      if (item.initialRead != null || item.finalRead != null) {
        return `${name} (${String(item.initialRead ?? '—')} → ${String(item.finalRead ?? '—')} m³)`;
      }
      return name;
    })
    .filter(Boolean);
  return parts.length > 0 ? parts.join('; ') : null;
}

export function formatHaulingCycles(val: unknown): string | null {
  if (!Array.isArray(val) || val.length === 0) return null;
  const parts = val
    .map((item) => {
      if (!isRecord(item)) return scalarStr(item) ?? '';
      const source = cleanTrim(typeof item.sourceLocation === 'string' ? item.sourceLocation : '');
      const delivery = cleanTrim(typeof item.deliveryLocation === 'string' ? item.deliveryLocation : '');
      const vol = item.volumeM3 != null && String(item.volumeM3).trim() !== '' ? String(item.volumeM3).trim() : '';
      const route = `${source || '—'} → ${delivery || '—'}`;
      return vol ? `${route} (${vol} m³)` : route;
    })
    .filter(Boolean);
  return parts.length > 0 ? parts.join('; ') : null;
}

export function formatFuelDistributions(val: unknown): string | null {
  if (!Array.isArray(val) || val.length === 0) return null;
  const parts = val
    .map((item) => {
      if (!isRecord(item)) return scalarStr(item) ?? '';
      const site = cleanTrim(typeof item.destinationSite === 'string' ? item.destinationSite : '') || 'Site';
      const liters = item.liters != null && String(item.liters).trim() !== '' ? String(item.liters).trim() : '—';
      const note = typeof item.containerNote === 'string' && item.containerNote.trim() ? ` (${item.containerNote.trim()})` : '';
      return `${site}: ${liters} L${note}`;
    })
    .filter(Boolean);
  return parts.length > 0 ? parts.join('; ') : null;
}

export function formatGenericValue(key: string, val: unknown): string | null {
  if (val === null || val === undefined || val === '') return null;
  if (key === 'usedMaterials') return formatUsedMaterials(val);
  if (key === 'blowOffs') return formatBlowOffs(val);
  if (key === 'haulingCycles') return formatHaulingCycles(val);
  if (key === 'fuelDistributions') return formatFuelDistributions(val);
  if (Array.isArray(val)) {
    const items = val
      .map((item) => {
        if (isRecord(item)) return Object.values(item).filter((x) => x !== null && x !== undefined && x !== '').join(' · ');
        return scalarStr(item) ?? '';
      })
      .filter(Boolean);
    return items.length > 0 ? items.join('; ') : null;
  }
  if (isRecord(val)) return JSON.stringify(val);
  return scalarStr(val);
}

const WORD_REPLACEMENTS: Record<string, string> = {
  psi: 'PSI',
  ntu: 'NTU',
  tds: 'TDS',
  ppm: 'ppm',
  lps: 'LPS',
  swl: 'SWL',
  pwl: 'PWL',
  ph: 'pH',
  km: 'km',
  php: 'Php',
  min: 'mins',
  mins: 'mins',
  hrs: 'hrs',
  mm: 'mm',
  mm2: 'mm²',
  m3: 'm³',
  c: '°C',
  id: 'ID',
  no: 'No.',
  ir: 'IR',
  hp: 'HP',
};

export function humanizeFallbackParameterKey(key: string): string {
  const spaced = key
    .replace(/_/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .trim();
  return spaced
    .split(/\s+/)
    .map((word) => {
      const mapped = WORD_REPLACEMENTS[word.toLowerCase()];
      if (mapped) return mapped;
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(' ');
}

export function formatTriplet(
  details: Record<string, unknown>,
  keys: readonly [string, string, string],
  unit: string,
): string | null {
  const vals = keys.map((k) => scalarStr(details[k]));
  if (vals.every((v) => v === null)) return null;
  return vals.map((v, i) => `L${i + 1}: ${v ? `${v} ${unit}` : '—'}`).join(' · ');
}

export function calcDurationMinutes(startHHMM: string, endHHMM: string): string {
  if (!/^\d{2}:\d{2}$/.test(startHHMM) || !/^\d{2}:\d{2}$/.test(endHHMM)) return '';
  const [sh, sm] = startHHMM.split(':').map(Number);
  const [eh, em] = endHHMM.split(':').map(Number);
  const startM = sh * 60 + sm;
  let endM = eh * 60 + em;
  if (endM < startM) endM += 24 * 60;
  const diff = endM - startM;
  return diff > 0 ? String(diff) : '';
}

export function createDetailReaders(d: Record<string, unknown>) {
  const str = (k: string) => (typeof d[k] === 'string' || typeof d[k] === 'number' ? String(d[k]) : '');
  const prim = (k: string): string | number | null =>
    typeof d[k] === 'string' || typeof d[k] === 'number' ? d[k] : null;
  return { str, prim };
}

export function formatAccountTelemetry(d: Record<string, unknown>): string | null {
  const { str } = createDetailReaders(d);
  if (!str('accountNumber') && !str('accountName')) return null;
  return `Acct: ${[str('accountNumber'), str('accountName')].filter(Boolean).join(' · ')}`;
}
