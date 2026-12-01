/**
 * Pure helpers to format `daily_activities.details` into form-matched labels/order
 * and to resolve verifier / reviewer attribution from `user_profiles`.
 *
 * Intentionally free of runtime `@/` path-alias imports so `node --test` can load it directly.
 */

import { describeChlorineRefill } from './chlorine-refill.ts';
import { GPS_INTERNAL_DETAIL_KEYS } from './gps-accuracy.ts';
import { LEAK_INTERNAL_DETAIL_KEYS } from './leak-volume-loss.ts';
import { FLUSHING_INTERNAL_DETAIL_KEYS } from './flushing-volume.ts';
import { GENSET_INTERNAL_DETAIL_KEYS } from './genset-monitoring.ts';
import {
  formatBackwashFlowUnit,
  formatBackwashVolumeModeLabel,
  hydrateBackwashFlowUnit,
} from './backwash-volume.ts';

export interface ActivityProfileLookup {
  id: string;
  full_name: string | null;
  job_title?: string | null;
  role?: string | null;
}

export interface ActivityParameterRow {
  key: string;
  label: string;
  value: string;
}

export interface ActivityReviewerInfo {
  name: string;
  title: string | null;
  reviewedAt: string | null;
}

export interface ActivityResolvedReview extends ActivityReviewerInfo {
  action: 'verified' | 'flagged';
}

export type FormatActivityParameterOptions = {
  skipGensetChecklist?: boolean;
  skipLeakLossInternal?: boolean;
  skipFlushingInternal?: boolean;
};

type VerifiableActivityLike = {
  status?: string | null;
  verified_by?: string | null;
  verified_at?: string | null;
};

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function cleanTrim(v: string | null | undefined): string {
  return typeof v === 'string' ? v.trim() : '';
}

/**
 * Resolves the verifier's name, job title, and verification timestamp ONLY when
 * `activity.status === 'verified'`. Flagged or submitted activities return null so
 * `Checked / Verified By` signature lines never show a flagger's name.
 */
export function resolveActivityVerifier(
  activity: VerifiableActivityLike | null | undefined,
  profilesById: ReadonlyMap<string, ActivityProfileLookup>,
): ActivityReviewerInfo | null {
  if (!activity || activity.status !== 'verified' || !activity.verified_by) return null;
  const prof = profilesById.get(activity.verified_by);
  const name = cleanTrim(prof?.full_name);
  if (!name) return null;
  return {
    name,
    title: cleanTrim(prof?.job_title) || null,
    reviewedAt: activity.verified_at ?? null,
  };
}

/**
 * Resolves reviewer attribution (`verified` or `flagged`) for feed cards and badges.
 */
export function resolveActivityReviewer(
  activity: VerifiableActivityLike | null | undefined,
  profilesById: ReadonlyMap<string, ActivityProfileLookup>,
): ActivityResolvedReview | null {
  if (!activity || (activity.status !== 'verified' && activity.status !== 'flagged') || !activity.verified_by) {
    return null;
  }
  const prof = profilesById.get(activity.verified_by);
  const name = cleanTrim(prof?.full_name);
  if (!name) return null;
  return {
    action: activity.status,
    name,
    title: cleanTrim(prof?.job_title) || null,
    reviewedAt: activity.verified_at ?? null,
  };
}

type FieldSpec = {
  key: string;
  label: string;
  format?: (val: unknown, details: Record<string, unknown>) => string | null;
};

function scalarStr(val: unknown): string | null {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'boolean') return val ? 'Yes' : 'No';
  if (typeof val === 'number') return Number.isFinite(val) ? String(val) : null;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    return trimmed ? trimmed : null;
  }
  return null;
}

const withUnit =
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

const yesOnlyBool = (val: unknown): string | null => (val === true ? 'Yes' : null);

function formatUsedMaterials(val: unknown): string | null {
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

function formatBlowOffs(val: unknown): string | null {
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

function formatHaulingCycles(val: unknown): string | null {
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

function formatFuelDistributions(val: unknown): string | null {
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

function formatGenericValue(key: string, val: unknown): string | null {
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

const BACKWASH_SPECS: readonly FieldSpec[] = [
  { key: 'filterUnit', label: 'Filter Unit' },
  { key: 'backwashDurationMin', label: 'Duration (mins)', format: withUnit('mins') },
  { key: 'backwashPressureInPsi', label: 'Pressure In — Before Backwash (PSI)', format: withUnit('PSI') },
  { key: 'backwashPressureOutPsi', label: 'Pressure Out — Before Backwash (PSI)', format: withUnit('PSI') },
  { key: 'pressurePsi', label: 'Pressure (PSI)', format: withUnit('PSI') },
  { key: 'waterClarity', label: 'Discharge Clarity' },
  { key: 'productTurbidityStartNtu', label: 'Product Turbidity — Start (NTU)', format: withUnit('NTU') },
  { key: 'productTurbidityEndNtu', label: 'Product Turbidity — End (NTU)', format: withUnit('NTU') },
  {
    key: 'backwashVolumeMode',
    label: 'Water Volume Method',
    format: (val) => {
      if (val === 'metered' || val === 'orifice' || val === 'bucket_test' || val === 'flow_rate') {
        return formatBackwashVolumeModeLabel(val);
      }
      return null;
    },
  },
  { key: 'backwashMeterBefore', label: 'Meter Reading — Before Backwash (m³)', format: withUnit('m³') },
  { key: 'backwashMeterAfter', label: 'Meter Reading — After Backwash (m³)', format: withUnit('m³') },
  { key: 'backwashPipeDiameterMm', label: 'Backwash Pipe / Drain Diameter (mm)', format: withUnit('mm') },
  { key: 'backwashOrificePressurePsi', label: 'Pressure During Backwash (PSI)', format: withUnit('PSI') },
  { key: 'backwashDischargeCoeff', label: 'Discharge Coefficient (μ)' },
  { key: 'backwashContainerLiters', label: 'Test Container Volume (L)', format: withUnit('L') },
  { key: 'backwashFillSeconds', label: 'Time to Fill Container (sec)', format: withUnit('sec') },
  { key: 'backwashEstimatedFlowLps', label: 'Computed Backwash Flow Rate (LPS)', format: withUnit('LPS') },
  {
    key: 'backwashFlowRate',
    label: 'Backwash Flow Rate',
    format: (val, d) => {
      const s = scalarStr(val);
      if (!s) return null;
      return `${s} ${formatBackwashFlowUnit(hydrateBackwashFlowUnit(d))}`;
    },
  },
  {
    key: 'backwashVolumeM3',
    label: 'Total Backwash Water Used (m³)',
    format: (val, d) => {
      const s = scalarStr(val);
      if (!s) return null;
      const n = Number(s);
      const formatted = Number.isFinite(n) ? `${n.toFixed(2)} m³` : `${s} m³`;
      if (d.backwashVolumeMode === 'orifice') return `${formatted} (Est. via Orifice Calc)`;
      if (d.backwashVolumeMode === 'bucket_test') return `${formatted} (Est. via Bucket Test)`;
      if (d.backwashVolumeMode === 'flow_rate') return `${formatted} (Est. from Flow × Time)`;
      return formatted;
    },
  },
];

const PUMP_MONITORING_SPECS: readonly FieldSpec[] = [
  { key: 'pressurePsi', label: 'Pressure (PSI)', format: withUnit('PSI') },
  { key: 'flowLps', label: 'Flow (LPS)', format: withUnit('LPS') },
  { key: 'totalizerReading', label: 'Totalizer (m³)', format: withUnit('m³') },
  { key: 'chlorineResidual', label: 'Chlorine Res. (mg/L)', format: withUnit('mg/L') },
];

const WATER_SAMPLING_SPECS: readonly FieldSpec[] = [
  { key: 'samplePoint', label: 'Sample Point' },
  { key: 'chlorineResidual', label: 'Free Cl₂ (mg/L)', format: withUnit('mg/L') },
  { key: 'turbidityNtu', label: 'Turbidity (NTU)', format: withUnit('NTU') },
  { key: 'phLevel', label: 'pH Level' },
];

const THERMAL_SCANNING_SPECS: readonly FieldSpec[] = [
  { key: 'scannedEquipment', label: 'Scanned Equipment' },
  { key: 'maxTempC', label: 'Max Temp (°C)', format: withUnit('°C') },
  { key: 'hotspotFound', label: 'Hotspot Detected?' },
];

const WATER_LEVEL_SPECS: readonly FieldSpec[] = [
  { key: 'swlMeters', label: 'Static Water Level — SWL (m)', format: withUnit('m') },
  { key: 'pwlMeters', label: 'Pumping Water Level — PWL (m)', format: withUnit('m') },
  { key: 'drawdownMeters', label: 'Drawdown (m)', format: withUnit('m') },
];

const LOW_PRESSURE_SPECS: readonly FieldSpec[] = [
  { key: 'accountNumber', label: 'Account #' },
  { key: 'accountName', label: 'Account Name' },
  { key: 'pressurePsi', label: 'Observed Line Pressure (PSI)', format: withUnit('PSI') },
];

const METER_TEST_SPECS: readonly FieldSpec[] = [
  { key: 'accountNumber', label: 'Account #' },
  { key: 'accountName', label: 'Account Name' },
  { key: 'meterBrand', label: 'Meter Brand' },
  { key: 'meterSerialNumber', label: 'Serial #' },
  { key: 'meterSize', label: 'Meter Size' },
  { key: 'meterNature', label: 'Meter Condition' },
  { key: 'testNature', label: 'Test Type' },
  { key: 'refVolumeM3', label: 'Ref. Volume (m³)', format: withUnit('m³') },
  { key: 'initialReading', label: 'Initial Reading (m³)', format: withUnit('m³') },
  { key: 'reading1', label: 'Trial 1 Reading (m³)', format: withUnit('m³') },
  { key: 'err1', label: 'Trial 1 Error (%)', format: withUnit('%') },
  { key: 'reading2', label: 'Trial 2 Reading (m³)', format: withUnit('m³') },
  { key: 'err2', label: 'Trial 2 Error (%)', format: withUnit('%') },
  { key: 'reading3', label: 'Trial 3 Reading (m³)', format: withUnit('m³') },
  { key: 'err3', label: 'Trial 3 Error (%)', format: withUnit('%') },
  { key: 'avgErr', label: 'Average Error (%)', format: withUnit('%') },
  { key: 'verdict', label: 'Verdict' },
  { key: 'recommendation', label: 'Recommendation' },
  { key: 'witnessedBy', label: 'Witnessed By' },
];

const METER_FIELD_SPECS: readonly FieldSpec[] = [
  { key: 'accountNumber', label: 'Account #' },
  { key: 'accountName', label: 'Account Name' },
  { key: 'isMeterRunning', label: 'Meter Running?' },
  { key: 'needsDeclogging', label: 'Needs Declogging?' },
  { key: 'oldMeterBrand', label: 'Old Meter Brand' },
  { key: 'oldMeterSerial', label: 'Old Brand / Serial' },
  { key: 'oldMeterReading', label: 'Old Reading (m³)', format: withUnit('m³') },
  { key: 'newMeterBrand', label: 'New Meter Brand' },
  { key: 'newMeterSerial', label: 'New Brand / Serial' },
  { key: 'newMeterReading', label: 'New Initial Read (m³)', format: withUnit('m³') },
];

const RECONNECTION_SPECS: readonly FieldSpec[] = [
  { key: 'accountNumber', label: 'Account #' },
  { key: 'accountName', label: 'Account Name' },
  { key: 'reconnectionReading', label: 'Current Meter Reading Upon Reconnection (m³)', format: withUnit('m³') },
  { key: 'currentMeterReading', label: 'Current Meter Reading Upon Reconnection (m³)', format: withUnit('m³') },
  // Legacy fallback fields for historical reconnection records
  { key: 'isMeterRunning', label: 'Meter Running?' },
  { key: 'needsDeclogging', label: 'Needs Declogging?' },
  { key: 'oldMeterBrand', label: 'Old Meter Brand' },
  { key: 'oldMeterSerial', label: 'Old Brand / Serial' },
  { key: 'oldMeterReading', label: 'Old Reading (m³)', format: withUnit('m³') },
  { key: 'newMeterBrand', label: 'New Meter Brand' },
  { key: 'newMeterSerial', label: 'New Brand / Serial' },
  { key: 'newMeterReading', label: 'New Initial Read (m³)', format: withUnit('m³') },
];

const DISCONNECTION_SPECS: readonly FieldSpec[] = [
  { key: 'accountNumber', label: 'Account #' },
  { key: 'accountName', label: 'Account Name' },
  { key: 'disconnectionReading', label: 'Meter Reading Upon Disconnection (m³)', format: withUnit('m³') },
  { key: 'currentMeterReading', label: 'Meter Reading Upon Disconnection (m³)', format: withUnit('m³') },
];

const LEAK_REPAIR_SPECS: readonly FieldSpec[] = [
  { key: 'pipeSize', label: 'Pipe Size & Spec' },
  { key: 'leakType', label: 'Leak Classification / Cause' },
  { key: 'usedMaterials', label: 'Materials Used', format: formatUsedMaterials },
];

const VALVE_REPLACEMENT_SPECS: readonly FieldSpec[] = [
  { key: 'pipeSize', label: 'Valve / Pipe Size & Spec' },
  { key: 'leakType', label: 'Replacement Cause / Action' },
  { key: 'usedMaterials', label: 'Materials Used', format: formatUsedMaterials },
];

const FLUSHING_SPECS: readonly FieldSpec[] = [
  { key: 'flushingInitialRead', label: 'Main Meter Initial (m³)', format: withUnit('m³') },
  { key: 'flushingFinalRead', label: 'Main Meter Final (m³)', format: withUnit('m³') },
  { key: 'blowOffs', label: 'Blow-Off Points', format: formatBlowOffs },
];

const TANKERING_SPECS: readonly FieldSpec[] = [
  { key: 'vehicleType', label: 'Vehicle Type' },
  { key: 'plateNumber', label: 'Plate #' },
  { key: 'driverName', label: 'Driver' },
  { key: 'haulingCycles', label: 'Hauling Trip Cycles', format: formatHaulingCycles },
];

const VEHICLE_FUELING_SPECS: readonly FieldSpec[] = [
  { key: 'vehicleType', label: 'Vehicle / Unit' },
  { key: 'plateNumber', label: 'Plate #' },
  { key: 'driverName', label: 'Driver' },
  { key: 'fuelType', label: 'Fuel Type' },
  { key: 'litersAdded', label: 'Liters Added (L)', format: withUnit('L') },
  { key: 'odometerKm', label: 'Odometer (km)', format: withUnit('km') },
  { key: 'supplierStation', label: 'Fuel Station / Supplier' },
  { key: 'receiptNumber', label: 'Receipt / PO / Slip #' },
  { key: 'totalCostPhp', label: 'Total Amount (Php)', format: withUnit('Php', 'prefix') },
];

const GENSET_FUEL_PURCHASE_SPECS: readonly FieldSpec[] = [
  { key: 'fuelType', label: 'Fuel Type' },
  { key: 'litersPurchased', label: 'Liters Purchased (L)', format: withUnit('L') },
  { key: 'containerDescription', label: 'Containers / Drums' },
  { key: 'supplierStation', label: 'Gas Station / Supplier' },
  { key: 'receiptNumber', label: 'Receipt / PO / Slip #' },
  { key: 'totalCostPhp', label: 'Total Amount (Php)', format: withUnit('Php', 'prefix') },
];

const GENSET_FUEL_DISTRIBUTION_SPECS: readonly FieldSpec[] = [
  { key: 'fuelType', label: 'Fuel Type' },
  { key: 'vehicleType', label: 'Transport Vehicle' },
  { key: 'plateNumber', label: 'Plate #' },
  { key: 'driverName', label: 'Driver / Personnel' },
  { key: 'containerDescription', label: 'Batch / Drum Note' },
  { key: 'totalDistributedLiters', label: 'Total Distributed (L)', format: withUnit('L') },
  { key: 'fuelDistributions', label: 'Area / Genset Drops', format: formatFuelDistributions },
];

const GENSET_FUEL_REFILL_SPECS: readonly FieldSpec[] = [
  { key: 'fuelType', label: 'Fuel Type' },
  { key: 'fuelSource', label: 'Fuel Source' },
  { key: 'litersAdded', label: 'Liters Refilled (L)', format: withUnit('L') },
  { key: 'fuelBefore', label: 'Fuel Level Before (L / %)' },
  { key: 'fuelAfter', label: 'Fuel Level After (L / %)' },
  { key: 'hourMeterReading', label: 'Hour Meter Reading (hrs)', format: withUnit('hrs') },
];

const GENSET_LEGACY_SPECS: readonly FieldSpec[] = [
  { key: 'gensetCause', label: 'Run Cause' },
  { key: 'runningHours', label: 'Hour Meter (hrs)', format: withUnit('hrs') },
  { key: 'gensetInitialFuel', label: 'Initial Fuel (L / %)' },
  { key: 'gensetFinalFuel', label: 'Final Fuel (L / %)' },
];

const TANK_CLEANING_SPECS: readonly FieldSpec[] = [
  { key: 'reportNo', label: 'Report No.' },
  { key: 'tankId', label: 'Tank ID / Name' },
  { key: 'tankType', label: 'Tank Type' },
  {
    key: 'tankCapacity',
    label: 'Tank Capacity',
    format: (val, d) => {
      const cap = scalarStr(val);
      if (!cap) return null;
      const unit = scalarStr(d.tankCapacityUnit);
      return unit ? `${cap} ${unit}` : cap;
    },
  },
  { key: 'dateStarted', label: 'Date Started' },
  { key: 'timeStarted', label: 'Time Started' },
  { key: 'dateFinished', label: 'Date Finished' },
  { key: 'timeFinished', label: 'Time Finished' },
  { key: 'totalDowntime', label: 'Total Downtime' },
  { key: 'sanitaryClearance', label: 'Sanitary Clearance' },
  { key: 'scopeSystemIsolation', label: 'Scope: System Isolation', format: yesOnlyBool },
  { key: 'scopeBypassEngaged', label: 'Scope: Bypass Line Engaged', format: yesOnlyBool },
  { key: 'scopeDrainingSludge', label: 'Scope: Draining & Sludge Removal', format: yesOnlyBool },
  { key: 'scopeSurfaceScrubbing', label: 'Scope: Surface Scrubbing & Washing', format: yesOnlyBool },
  { key: 'scopeDisinfection', label: 'Scope: Disinfection & Sanitization', format: yesOnlyBool },
  { key: 'disinfectionContactTime', label: 'Disinfection Contact Time' },
  { key: 'chlorinePre', label: 'Free Cl₂ — Pre (mg/L)', format: withUnit('mg/L') },
  { key: 'chlorineDisinfection', label: 'Free Cl₂ — Disinfection (ppm)', format: withUnit('ppm') },
  { key: 'chlorinePost', label: 'Free Cl₂ — Post (mg/L)', format: withUnit('mg/L') },
  { key: 'turbidityPre', label: 'Turbidity — Pre (NTU)', format: withUnit('NTU') },
  { key: 'turbidityPost', label: 'Turbidity — Post (NTU)', format: withUnit('NTU') },
  { key: 'phPre', label: 'pH Level — Pre' },
  { key: 'phDisinfection', label: 'pH Level — Disinfection' },
  { key: 'phPost', label: 'pH Level — Post' },
  { key: 'odorPre', label: 'Odor & Appearance — Pre' },
  { key: 'odorPost', label: 'Odor & Appearance — Post' },
  { key: 'disinfectantUsed', label: 'Disinfectant Used' },
  { key: 'disinfectantQuantity', label: 'Total Quantity Used' },
  { key: 'condWallsFloor', label: 'Condition: Interior Walls & Floor' },
  { key: 'remWallsFloor', label: 'Remarks: Interior Walls & Floor' },
  { key: 'condRoofHatch', label: 'Condition: Roof, Ceiling & Manhole Hatch' },
  { key: 'remRoofHatch', label: 'Remarks: Roof, Ceiling & Manhole Hatch' },
  { key: 'condVentsScreen', label: 'Condition: Air Vents & Overflow Screen' },
  { key: 'remVentsScreen', label: 'Remarks: Air Vents & Overflow Screen' },
  { key: 'condValves', label: 'Condition: Inlet, Outlet & Drain Valves' },
  { key: 'remValves', label: 'Remarks: Inlet, Outlet & Drain Valves' },
  { key: 'condLadderGauge', label: 'Condition: Access Ladder & Level Gauge' },
  { key: 'remLadderGauge', label: 'Remarks: Access Ladder & Level Gauge' },
  { key: 'conclusionRecommendations', label: 'Conclusion & Recommendations' },
  { key: 'nextScheduledCleaningDate', label: 'Next Scheduled Cleaning Date' },
  { key: 'startPhotoRemarks', label: 'Start Photo Remarks' },
  { key: 'endPhotoRemarks', label: 'End Photo Remarks' },
  { key: 'notedByName', label: 'Noted By' },
  { key: 'approvedByName', label: 'Approved By' },
];

const TANK_CLEANING_SKIP_KEYS = new Set<string>([
  'tankCleaning',
  'tankCapacityUnit',
  'objective',
  'disinfectionConcentrationPpm',
  'startPhotoTime',
  'endPhotoTime',
]);

const WELL_PULLOUT_SPECS: readonly FieldSpec[] = [
  { key: 'projectPumpStation', label: 'Project / Pump Station' },
  { key: 'contractorCoordinator', label: 'Contractor / Site Coordinator' },
  { key: 'timeReportedToEngineer', label: 'Time Reported to Electromech. Eng.' },
  { key: 'arrivalTimeAtSite', label: 'Arrival Time at Site' },
  { key: 'timeOfSetUp', label: 'Time of Set-up' },
  { key: 'dateStarted', label: 'Date Started' },
  { key: 'timeStarted', label: 'Time Started' },
  { key: 'dateFinished', label: 'Date Finished' },
  { key: 'timeFinished', label: 'Time Finished' },
  { key: 'beforePulloutFlowrateLps', label: 'Before Pull-Out Flowrate (LPS)', format: withUnit('LPS') },
  { key: 'beforePulloutPressurePsi', label: 'Before Pull-Out Discharge Pressure (PSI)', format: withUnit('PSI') },
  { key: 'beforePulloutRemarks', label: 'Before Pull-Out Remarks' },
  { key: 'afterPulloutTime', label: 'Time Completed (Pull-Out)' },
  { key: 'afterPulloutRemarks', label: 'After Pull-Out Remarks' },
  { key: 'pulledPumpBrand', label: 'Pulled Pump Brand' },
  { key: 'pulledPumpModel', label: 'Pulled Pump Model' },
  { key: 'pulledPumpStockNo', label: 'Pulled Pump Stock No.' },
  { key: 'pulledMotorBrand', label: 'Pulled Motor Brand' },
  { key: 'pulledMotorHpVoltPhase', label: 'Pulled Motor HP / Voltage / Phase' },
  { key: 'pulledMotorSerialNo', label: 'Pulled Motor Serial No.' },
  { key: 'pulledRiserPipeSizeMm', label: 'Pulled Riser Pipe Size (mm)', format: withUnit('mm') },
  { key: 'pulledRiserPipeMaterial', label: 'Riser Pipe Material' },
  { key: 'pulledRiserPipeCount', label: 'No. of Riser Pipes (Pulled)' },
  { key: 'wellCasingDiameterMm', label: 'Well Casing Dia. (mm)', format: withUnit('mm') },
  { key: 'wellDepthM', label: 'Well Depth (m)', format: withUnit('m') },
  { key: 'pumpSettingM', label: 'Pump Setting (m)', format: withUnit('m') },
  { key: 'swlMeters', label: 'Static Water Level — SWL (m)', format: withUnit('m') },
  { key: 'pwlMeters', label: 'Pumping Water Level — PWL (m)', format: withUnit('m') },
  { key: 'motorControlType', label: 'Motor Control Type' },
  { key: 'pulledCableSizeMm2', label: 'Pulled Cable Size (mm²)', format: withUnit('mm²') },
  { key: 'pulledCableLengthM', label: 'Pulled Cable Length (m)', format: withUnit('m') },
  { key: 'pulledCableSplicingCount', label: 'Pulled # of Splicing' },
  { key: 'pulledOverloadRelayRangeA', label: 'Pulled Overload Relay Range (A)', format: withUnit('A') },
  { key: 'pulledOverloadRelaySettingA', label: 'Pulled Overload Relay Setting (A)', format: withUnit('A') },
  { key: 'pulledMagneticContactorRatingA', label: 'Pulled Contactor Rating (A)', format: withUnit('A') },
  { key: 'beforeInstallTime', label: 'Time Started (Pre-Install)' },
  { key: 'checkNoLooseThread', label: 'Loose Threads on Couplings/Adapters?' },
  { key: 'checkNoVisibleCorrosion', label: 'Visible Damage / Corrosion on Pipes?' },
  { key: 'installPumpBrand', label: 'Installed Pump Brand' },
  { key: 'installPumpModel', label: 'Installed Pump Model' },
  { key: 'installPumpControlNo', label: 'Installed Pump Control No.' },
  { key: 'installPumpStatus', label: 'Installed Pump Status' },
  { key: 'installMotorBrand', label: 'Installed Motor Brand' },
  { key: 'installMotorHpVoltPhase', label: 'Installed Motor HP / Voltage / Phase' },
  { key: 'installMotorSerialNo', label: 'Installed Motor Serial No.' },
  { key: 'installMotorStatus', label: 'Installed Motor Status' },
  { key: 'afterInstallTime', label: 'Time Tested (Post-Install)' },
  { key: 'soundingPipeLengthM', label: 'Sounding Pipe Length (m)', format: withUnit('m') },
  { key: 'afterInstallFlowrateLps', label: 'Post-Install Flowrate (LPS)', format: withUnit('LPS') },
  { key: 'afterInstallPressurePsi', label: 'Post-Install Discharge Pressure (PSI)', format: withUnit('PSI') },
  { key: 'afterInstallRemarks', label: 'Post-Install Remarks' },
  { key: 'operationDuration', label: 'Operation Duration' },
  { key: 'reasonOfPullout', label: 'Reason of Pull-Out' },
  { key: 'overallRemarks', label: 'Over All Remarks' },
  { key: 'performedByContractor', label: 'Performed By (Contractor / Crew)' },
  { key: 'checkedByCoordinator', label: 'Checked By (Site Coordinator / Electrician)' },
  { key: 'notedByEngineer', label: 'Noted By (Electromechanical Eng. / Tech. Head)' },
];

const WELL_PULLOUT_SKIP_KEYS = new Set<string>([
  'wellPullout',
  'signatureDataUrl',
  'reportMonth',
  'reportYear',
  'checkElectrodeNotZeroMeg',
  'beforeSpliceRemarks',
  'afterSpliceRemarks',
  'acceptIrAbove2Meg',
  'acceptCurrentWithin14Pct',
  'acceptVoltageWithin10Pct',
  'beforePulloutIrL1',
  'beforePulloutIrL2',
  'beforePulloutIrL3',
  'beforePulloutCurrentL1',
  'beforePulloutCurrentL2',
  'beforePulloutCurrentL3',
  'beforePulloutVoltageL1',
  'beforePulloutVoltageL2',
  'beforePulloutVoltageL3',
  'motorIrBeforeSpliceL1',
  'motorIrBeforeSpliceL2',
  'motorIrBeforeSpliceL3',
  'splicedIrL1',
  'splicedIrL2',
  'splicedIrL3',
  'noLoadCurrentL1',
  'noLoadCurrentL2',
  'noLoadCurrentL3',
  'afterInstallIrL1',
  'afterInstallIrL2',
  'afterInstallIrL3',
  'afterInstallCurrentL1',
  'afterInstallCurrentL2',
  'afterInstallCurrentL3',
  'afterInstallVoltageL1',
  'afterInstallVoltageL2',
  'afterInstallVoltageL3',
]);

const SPECS_BY_ACTIVITY_TYPE: Record<string, readonly FieldSpec[]> = {
  backwash: BACKWASH_SPECS,
  pump_monitoring: PUMP_MONITORING_SPECS,
  water_sampling: WATER_SAMPLING_SPECS,
  thermal_scanning: THERMAL_SCANNING_SPECS,
  water_level_monitoring: WATER_LEVEL_SPECS,
  low_pressure: LOW_PRESSURE_SPECS,
  no_water_supply: LOW_PRESSURE_SPECS,
  meter_test: METER_TEST_SPECS,
  meter_inst: METER_FIELD_SPECS,
  meter_replacement: METER_FIELD_SPECS,
  meter_relocation: METER_FIELD_SPECS,
  meter_check_indiv: METER_FIELD_SPECS,
  meter_check_bulk: METER_FIELD_SPECS,
  reconnection: RECONNECTION_SPECS,
  disconnection: DISCONNECTION_SPECS,
  leak_repair: LEAK_REPAIR_SPECS,
  leak_detection: LEAK_REPAIR_SPECS,
  valve_replacement: VALVE_REPLACEMENT_SPECS,
  flushing: FLUSHING_SPECS,
  tankering: TANKERING_SPECS,
  vehicle_fueling: VEHICLE_FUELING_SPECS,
  genset_fuel_purchase: GENSET_FUEL_PURCHASE_SPECS,
  genset_fuel_distribution: GENSET_FUEL_DISTRIBUTION_SPECS,
  genset_fuel_refill: GENSET_FUEL_REFILL_SPECS,
  genset_monitoring: GENSET_LEGACY_SPECS,
  tank_cleaning: TANK_CLEANING_SPECS,
  well_pull_out: WELL_PULLOUT_SPECS,
};

const WORD_REPLACEMENTS: Record<string, string> = {
  psi: 'PSI',
  ntu: 'NTU',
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

function formatTriplet(
  details: Record<string, unknown>,
  keys: readonly [string, string, string],
  unit: string,
): string | null {
  const vals = keys.map((k) => scalarStr(details[k]));
  if (vals.every((v) => v === null)) return null;
  return vals.map((v, i) => `L${i + 1}: ${v ? `${v} ${unit}` : '—'}`).join(' · ');
}

/**
 * Formats an activity's `details` JSONB object into ordered, human-readable rows
 * matching the exact field descriptions asked in each activity input form.
 */
export function formatActivityParameterRows(
  activityType: string,
  details: Record<string, unknown> | null | undefined,
  opts?: FormatActivityParameterOptions,
): ActivityParameterRow[] {
  const raw = isRecord(details) ? details : {};

  if (activityType === 'chlorine_refill') {
    return describeChlorineRefill(raw).map((r, i) => ({
      key: `chlorine_${i}`,
      label: r.label,
      value: r.value,
    }));
  }

  // Merge nested structured payloads when present so Standard Activity Sheet renders readable fields instead of raw JSON.
  let source: Record<string, unknown> = raw;
  const skipKeys = new Set<string>();
  if (activityType === 'tank_cleaning') {
    for (const k of TANK_CLEANING_SKIP_KEYS) skipKeys.add(k);
    if (isRecord(raw.tankCleaning)) {
      source = { ...raw.tankCleaning, ...raw };
    }
  } else if (activityType === 'well_pull_out') {
    for (const k of WELL_PULLOUT_SKIP_KEYS) skipKeys.add(k);
    if (isRecord(raw.wellPullout)) {
      source = { ...raw.wellPullout, ...raw };
    }
  } else if (activityType === 'backwash') {
    skipKeys.add('backwashFlowUnit');
  }

  const skipLeak = opts?.skipLeakLossInternal !== false;
  const skipFlushing = opts?.skipFlushingInternal !== false;
  const skipGenset = opts?.skipGensetChecklist === true;

  const isInternalKey = (key: string): boolean =>
    GPS_INTERNAL_DETAIL_KEYS.has(key) ||
    skipKeys.has(key) ||
    (skipLeak && LEAK_INTERNAL_DETAIL_KEYS.has(key)) ||
    (skipFlushing && FLUSHING_INTERNAL_DETAIL_KEYS.has(key)) ||
    (skipGenset && GENSET_INTERNAL_DETAIL_KEYS.has(key));

  const rows: ActivityParameterRow[] = [];
  const emitted = new Set<string>();

  const specs = SPECS_BY_ACTIVITY_TYPE[activityType] ?? [];
  for (const spec of specs) {
    emitted.add(spec.key);
    if (isInternalKey(spec.key)) continue;
    const rawVal = source[spec.key];
    const formatted = spec.format
      ? spec.format(rawVal, source)
      : formatGenericValue(spec.key, rawVal);
    if (formatted) {
      rows.push({ key: spec.key, label: spec.label, value: formatted });
    }
  }

  // Append phase triplet summaries cleanly when viewing a well pull-out on the Standard Activity Sheet.
  if (activityType === 'well_pull_out') {
    const triplets: ReadonlyArray<[key: string, label: string, keys: readonly [string, string, string], unit: string]> = [
      ['beforePulloutIr', 'Before Pull-Out Insulation Resistance', ['beforePulloutIrL1', 'beforePulloutIrL2', 'beforePulloutIrL3'], 'mΩ'],
      ['beforePulloutCurrent', 'Before Pull-Out Current Reading', ['beforePulloutCurrentL1', 'beforePulloutCurrentL2', 'beforePulloutCurrentL3'], 'A'],
      ['beforePulloutVoltage', 'Before Pull-Out Voltage Reading', ['beforePulloutVoltageL1', 'beforePulloutVoltageL2', 'beforePulloutVoltageL3'], 'V'],
      ['motorIrBeforeSplice', 'Before Splicing IR', ['motorIrBeforeSpliceL1', 'motorIrBeforeSpliceL2', 'motorIrBeforeSpliceL3'], 'MΩ'],
      ['splicedIr', 'After Splicing IR', ['splicedIrL1', 'splicedIrL2', 'splicedIrL3'], 'MΩ'],
      ['noLoadCurrent', 'No Load Current Reading', ['noLoadCurrentL1', 'noLoadCurrentL2', 'noLoadCurrentL3'], 'A'],
      ['afterInstallIr', 'Post-Install Insulation Resistance', ['afterInstallIrL1', 'afterInstallIrL2', 'afterInstallIrL3'], 'MΩ'],
      ['afterInstallCurrent', 'Post-Install Current Reading', ['afterInstallCurrentL1', 'afterInstallCurrentL2', 'afterInstallCurrentL3'], 'A'],
      ['afterInstallVoltage', 'Post-Install Voltage Reading', ['afterInstallVoltageL1', 'afterInstallVoltageL2', 'afterInstallVoltageL3'], 'V'],
    ];
    for (const [tKey, label, keys, unit] of triplets) {
      const formatted = formatTriplet(source, keys, unit);
      if (formatted) rows.push({ key: tKey, label, value: formatted });
    }
  }

  // Gracefully include any extra unknown non-internal keys so future telemetry fields are never hidden.
  for (const [key, rawVal] of Object.entries(source)) {
    if (emitted.has(key) || isInternalKey(key)) continue;
    const formatted = formatGenericValue(key, rawVal);
    if (formatted) {
      rows.push({
        key,
        label: humanizeFallbackParameterKey(key),
        value: formatted,
      });
    }
  }

  return rows;
}
