/**
 * Plant Meter Repair activity plugin (`plant_meter_repair`) for Pavia Plant flow & power meters.
 *
 * Intentionally kept in its own dedicated module (separate from `lib/activities/plant.ts` and
 * customer-account `meter_replacement` in `lib/activities/metering.ts`).
 *
 * Logging a real (`is_sample = false`) `plant_meter_repair` activity resolves any open
 * `pavia_meter_remarks` entry on that meter via DB trigger `resolve_pavia_meter_remark_on_repair()`.
 *
 * Intentionally free of `@/` alias imports so `node --test` executes it directly.
 */

import {
  cleanTrim,
  createDetailReaders,
  isRecord,
  scalarStr,
  type ActivityPlugin,
} from './types.ts';

export const PLANT_METER_REPAIR_ACTIVITY_TYPE = 'plant_meter_repair';

export const BUILT_IN_PAVIA_REPAIR_METERS: ReadonlyArray<{
  key: string;
  label: string;
  unit: string;
}> = [
  { key: 'intake_raw_m3', label: 'Intake Raw Water Meter', unit: 'm³' },
  { key: 'pre_mmf_m3', label: 'After Settling / Pre-MMF Water Meter', unit: 'm³' },
  { key: 'post_bf_product_m3', label: 'Post-BF Product Water Meter', unit: 'm³' },
  { key: 'distribution_m3', label: 'Distribution Water Meter', unit: 'm³' },
  { key: 'belcy_commercial_m3', label: 'Belcy Bldg. Meter (1" Commercial)', unit: 'm³' },
  { key: 'free_water_m3', label: 'Free Community Water Meter', unit: 'm³' },
  { key: 'power_meter_kwh', label: 'Power Meter Reading', unit: 'kWh' },
];

export const PLANT_METER_REPAIR_ISSUE_OPTIONS: readonly string[] = [
  'Stuck register / impeller',
  'Damaged / leaking housing',
  'Clogged strainer / debris',
  'Sensor / wiring fault',
  'Calibration drift',
  'Other',
];

export interface PlantMeterRepairFormState {
  meterKey: string;
  meterLabel: string;
  issueFound: string;
  repairAction: string;
  meterReadingBefore: string;
  meterReadingAfter: string;
  partsUsed: string;
  returnedToService: 'Yes' | 'No';
}

export const INITIAL_PLANT_METER_REPAIR_STATE: PlantMeterRepairFormState = {
  meterKey: 'distribution_m3',
  meterLabel: 'Distribution Water Meter',
  issueFound: 'Stuck register / impeller',
  repairAction: '',
  meterReadingBefore: '',
  meterReadingAfter: '',
  partsUsed: '',
  returnedToService: 'Yes',
};

export function resolvePlantMeterDisplayName(
  meterKey: string,
  explicitLabel?: string | null,
): string {
  const custom = cleanTrim(explicitLabel);
  if (custom) return custom;
  const match = BUILT_IN_PAVIA_REPAIR_METERS.find((m) => m.key === meterKey);
  if (match) return match.label;
  return meterKey ? meterKey.replace(/_/g, ' ') : 'Plant Meter';
}

export function resolvePlantMeterUnit(meterKey: string): string {
  const match = BUILT_IN_PAVIA_REPAIR_METERS.find((m) => m.key === meterKey);
  if (match) return match.unit;
  if (/kwh|power/i.test(meterKey)) return 'kWh';
  return 'm³';
}

export function hydratePlantMeterRepairDetails(
  d: Record<string, unknown>,
): PlantMeterRepairFormState {
  const meterKey = cleanTrim(typeof d.meterKey === 'string' ? d.meterKey : '') || INITIAL_PLANT_METER_REPAIR_STATE.meterKey;
  const meterLabel = resolvePlantMeterDisplayName(
    meterKey,
    typeof d.meterLabel === 'string' ? d.meterLabel : undefined,
  );
  return {
    meterKey,
    meterLabel,
    issueFound: d.meterClass ? cleanTrim(typeof d.issueFound === 'string' ? d.issueFound : '') :
      cleanTrim(typeof d.issueFound === 'string' ? d.issueFound : '') ||
      INITIAL_PLANT_METER_REPAIR_STATE.issueFound,
    repairAction: cleanTrim(typeof d.repairAction === 'string' ? d.repairAction : ''),
    meterReadingBefore: d.meterReadingBefore != null ? String(d.meterReadingBefore) : '',
    meterReadingAfter: d.meterReadingAfter != null ? String(d.meterReadingAfter) : '',
    partsUsed: cleanTrim(typeof d.partsUsed === 'string' ? d.partsUsed : ''),
    returnedToService: d.returnedToService === 'No' ? 'No' : 'Yes',
  };
}

function parseOptionalNumber(raw: string): number | null {
  const s = cleanTrim(raw);
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : Number.NaN;
}

export function validatePlantMeterRepair(
  state: PlantMeterRepairFormState,
  siteOrWell?: string,
): string | null {
  const siteNorm = cleanTrim(siteOrWell).toLowerCase();
  if (siteNorm && siteNorm !== 'pavia plant') {
    return 'Plant Meter Repair can only be logged at Pavia Plant.';
  }
  if (!cleanTrim(state.meterKey)) {
    return 'Select which Pavia Plant meter was repaired.';
  }
  if (!cleanTrim(state.repairAction)) {
    return 'Enter the repair or servicing action taken on the plant meter.';
  }
  const before = parseOptionalNumber(state.meterReadingBefore);
  if (before !== null && (Number.isNaN(before) || before < 0)) {
    return 'Meter reading before repair must be a valid non-negative number.';
  }
  const after = parseOptionalNumber(state.meterReadingAfter);
  if (after !== null && (Number.isNaN(after) || after < 0)) {
    return 'Meter reading after repair must be a valid non-negative number.';
  }
  return null;
}

export function buildPlantMeterRepairPayload(
  state: PlantMeterRepairFormState,
): Record<string, unknown> {
  const meterKey = cleanTrim(state.meterKey);
  const meterLabel = resolvePlantMeterDisplayName(meterKey, state.meterLabel);
  const before = parseOptionalNumber(state.meterReadingBefore);
  const after = parseOptionalNumber(state.meterReadingAfter);
  const payload: Record<string, unknown> = {
    meterKey,
    meterLabel,
    issueFound: cleanTrim(state.issueFound) || null,
    repairAction: cleanTrim(state.repairAction),
    returnedToService: state.returnedToService,
  };
  if (before !== null && !Number.isNaN(before)) payload.meterReadingBefore = before;
  if (after !== null && !Number.isNaN(after)) payload.meterReadingAfter = after;
  if (cleanTrim(state.partsUsed)) payload.partsUsed = cleanTrim(state.partsUsed);
  return payload;
}

export function describePlantMeterRepair(raw: Record<string, unknown>): string[] {
  const { str } = createDetailReaders(raw);
  const meterKey = str('meterKey');
  const label = resolvePlantMeterDisplayName(meterKey, str('meterLabel'));
  const unit = resolvePlantMeterUnit(meterKey);
  const parts: string[] = [];
  if (label) parts.push(`Meter: ${label}`);
  const issue = str('issueFound');
  if (issue) parts.push(`Issue: ${issue}`);
  const action = str('repairAction');
  if (action) parts.push(action.length > 72 ? `${action.slice(0, 69)}…` : action);
  const before = str('meterReadingBefore');
  const after = str('meterReadingAfter');
  if (before && after) parts.push(`Reading: ${before} → ${after} ${unit}`);
  else if (after) parts.push(`After: ${after} ${unit}`);
  if (str('returnedToService') === 'No') parts.push('Still out of service');
  return parts;
}

export const PLANT_METER_REPAIR_PLUGIN: ActivityPlugin = {
  id: PLANT_METER_REPAIR_ACTIVITY_TYPE,
  label: 'Plant Meter Repair',
  shortLabel: 'Meter Repair',
  category: 'plant',
  color: '#d97706',
  formColumn: { column_id: null, others_specify: 'METER REPAIR' },
  skipDefaultAccountTelemetry: true,
  validate: ({ details, siteOrWell }) => validatePlantMeterRepair(details.plantMeterRepair, siteOrWell),
  buildDetails: (f) => buildPlantMeterRepairPayload(f.plantMeterRepair),
  formatTelemetry: (act) => describePlantMeterRepair(isRecord(act.details) ? act.details : {}),
  parameterConfig: {
    skipKeys: new Set(['meterKey']),
  },
  parameterSpecs: [
    {
      key: 'meterLabel',
      label: 'Plant Meter',
      format: (v, d) => resolvePlantMeterDisplayName(scalarStr(d.meterKey) ?? '', scalarStr(v)),
    },
    { key: 'issueFound', label: 'Issue Found' },
    { key: 'repairAction', label: 'Repair Action' },
    {
      key: 'meterReadingBefore',
      label: 'Reading Before',
      format: (v, d) => {
        const s = scalarStr(v);
        return s ? `${s} ${resolvePlantMeterUnit(scalarStr(d.meterKey) ?? '')}` : null;
      },
    },
    {
      key: 'meterReadingAfter',
      label: 'Reading After',
      format: (v, d) => {
        const s = scalarStr(v);
        return s ? `${s} ${resolvePlantMeterUnit(scalarStr(d.meterKey) ?? '')}` : null;
      },
    },
    { key: 'partsUsed', label: 'Parts / Materials Used' },
    { key: 'returnedToService', label: 'Returned to Service' },
  ],
};
