import { ACTIVITY_PLUGINS } from './activities/registry.ts';
import type {
  ActivityCategory,
  ActivityTypeDef,
  DailyActivityRow,
  MeterTestCalculation,
  MeterTestRecommendation,
  MeterTestVerdict,
} from './activities/types.ts';

export type {
  ActivityCategory,
  ActivityTypeDef,
  DailyActivityRow,
  MeterTestCalculation,
  MeterTestRecommendation,
  MeterTestVerdict,
};

export const ACTIVITY_CATEGORIES: ActivityCategory[] = ['plant', 'network', 'metering', 'grounds'];

export const ACTIVITY_CATEGORY_LABELS: Record<ActivityCategory, string> = {
  plant: 'Plant & Pump Ops',
  network: 'Network & Distribution',
  metering: 'Customer & Metering',
  grounds: 'Grounds, Fleet & General',
};

export const ACTIVITY_TYPES: ActivityTypeDef[] = ACTIVITY_PLUGINS.map(
  ({ id, label, shortLabel, category, color }) => ({ id, label, shortLabel, category, color }),
);

export const ACTIVITY_BY_ID: Record<string, ActivityTypeDef> = Object.fromEntries(
  ACTIVITY_TYPES.map((a) => [a.id, a]),
);

export const ACTIVITY_TYPE_MAP: Record<string, string> = Object.fromEntries(
  ACTIVITY_TYPES.map((a) => [a.id, a.label]),
);

const PM_CODE_TO_ACTIVITY: Record<string, string> = {
  FLUSH: 'flushing',
  TANK: 'tank_cleaning',
  PULL: 'well_pull_out',
  THERM: 'thermal_scanning',
  LEVEL: 'water_level_monitoring',
  BACKWASH: 'backwash',
  MMF: 'backwash',
  GENSET: 'genset_monitoring',
  DESLUDG: 'desludging',
  DESLUDGE: 'desludging',
  DESLUDGING: 'desludging',
  PUMP: 'pump_monitoring',
  CHLOR: 'water_sampling',
  CHLREF: 'chlorine_refill',
  SAMPLING: 'water_sampling',
  LEAK: 'leak_repair',
  HYDRO: 'hydro_testing',
};

// "Chlorine refill", "Refill hypochlorite", "Dosing drum"... but not plain "Chlorination" or "Chlorine sampling".
const CHLORINE_REFILL_PATTERN =
  /(chlorin|hypochlor|\bcl2\b).*(re-?fill|replenish|drum)|(re-?fill|replenish).*(chlorin|hypochlor|\bcl2\b)|dosing\s*(drum|tank)/;

/**
 * Reconciles a PM task (its preset/custom `activity_type`, `title`, and optional `pm_activity_types` label)
 * to the canonical `ACTIVITY_TYPES` id for daily field logging.
 */
export function resolveActivityTypeFromPm(
  pm: { activity_type?: string | null; title?: string | null },
  pmActivityTypes?: Array<{ code: string; label: string; short_label?: string }>,
  fallback: string = 'pump_monitoring',
): string {
  const rawCode = (pm.activity_type ?? '').trim();
  const upperCode = rawCode.toUpperCase();

  if (rawCode && ACTIVITY_BY_ID[rawCode]) return rawCode;

  const customMeta = pmActivityTypes?.find((a) => a.code === rawCode || a.code.toUpperCase() === upperCode);
  const combined = `${pm.title ?? ''} ${customMeta?.label ?? ''} ${customMeta?.short_label ?? ''} ${rawCode}`.toLowerCase();

  // Checked before the code map: a refill task filed under the CHLOR code is not a water sampling task,
  // and desludging tasks filed under TANK or custom codes must route to the dedicated desludging workflow.
  if (CHLORINE_REFILL_PATTERN.test(combined)) return 'chlorine_refill';
  if (/desludg/.test(combined)) return 'desludging';
  if (upperCode && PM_CODE_TO_ACTIVITY[upperCode]) return PM_CODE_TO_ACTIVITY[upperCode];

  if (/plant\s*meter.*repair|pavia.*meter.*repair/.test(combined)) return 'plant_meter_repair';
  if (/production\s*meter|flow\s*meter|\bnwbr\b|extraction/.test(combined)) return 'production_meter_reading';
  if (/mmf|backwash/.test(combined)) return 'backwash';
  if (/bag\s*filter/.test(combined)) return 'bag_filter_replacement';
  if (/chemical\s*dos|\bpac\b|polymer/.test(combined)) return 'chemical_dosing';
  if (/stock\s*transfer|chemical\s*transfer/.test(combined)) return 'stock_transfer';
  if (/flush/.test(combined)) return 'flushing';
  if (/tank.*clean|clean.*tank/.test(combined)) return 'tank_cleaning';
  if (/tank.*(open|clos|valve)/.test(combined)) return 'tank_opening';
  if (/pull[-_\s]?out|well\s*pull/.test(combined)) return 'well_pull_out';
  if (/thermal|thermograph/.test(combined)) return 'thermal_scanning';
  if (/water\s*level|swl|pwl/.test(combined)) return 'water_level_monitoring';
  if (/genset.*dist|fuel.*dist/.test(combined)) return 'genset_fuel_distribution';
  if (/genset.*purch|fuel.*purch/.test(combined)) return 'genset_fuel_purchase';
  if (/genset.*refill|refill.*genset/.test(combined)) return 'genset_fuel_refill';
  if (/vehicle.*fuel|refuel.*vehicle/.test(combined)) return 'vehicle_fueling';
  if (/genset|generator/.test(combined)) return 'genset_monitoring';
  if (/chlorin|sampl|water\s*qual/.test(combined)) return 'water_sampling';
  if (/hydro/.test(combined)) return 'hydro_testing';
  if (/leak.*detect/.test(combined)) return 'leak_detection';
  if (/leak/.test(combined)) return 'leak_repair';
  if (/low\s*press/.test(combined)) return 'low_pressure';
  if (/no\s*water/.test(combined)) return 'no_water_supply';
  if (/valve.*repl|repl.*valve/.test(combined)) return 'valve_replacement';
  if (/haul|tanker/.test(combined)) return 'tankering';
  if (/disconnect/.test(combined)) return 'disconnection';
  if (/reconnect/.test(combined)) return 'reconnection';
  if (/meter\s*reading/.test(combined)) return 'meter_reading';
  if (/meter.*repair/.test(combined)) return 'meter_repair';
  if (/meter.*test/.test(combined)) return 'meter_test';
  if (/meter.*reloc|reloc.*meter/.test(combined)) return 'meter_relocation';
  if (/meter.*repl/.test(combined)) return 'meter_replacement';
  if (/meter.*inst/.test(combined)) return 'meter_inst';
  if (/meter.*bulk/.test(combined)) return 'meter_check_bulk';
  if (/meter/.test(combined)) return 'meter_check_indiv';
  if (/garbage/.test(combined)) return 'garbage_collection';
  if (/plant\s*water|ground/.test(combined)) return 'plant_watering';

  return fallback;
}

export interface ParsedAccountNumber {
  projectCode: string;
  phaseCode: string;
  block: string;
  lot: string;
  blockLotFormatted: string;
}

/**
 * Computes 3-trial volumetric meter test errors (default reference volume 10 L = 0.01 m³).
 * Threshold: within ±5% is Passed/Retain; > +5% is Fast Moving/Replace; < -5% is Slow Moving/Replace.
 */
export function computeMeterTestResult(
  initial: number | null | undefined,
  r1: number | null | undefined,
  r2: number | null | undefined,
  r3: number | null | undefined,
  refVolCubicMeters = 0.01,
): MeterTestCalculation {
  const validNum = (n: number | null | undefined): n is number =>
    typeof n === 'number' && Number.isFinite(n);

  if (refVolCubicMeters <= 0) {
    return { err1: null, err2: null, err3: null, avgErr: null, verdict: null, recommendation: null };
  }

  let validCount = 0;
  let totalRegistered = 0;

  const err1 =
    validNum(initial) && validNum(r1)
      ? (((r1 - initial) / refVolCubicMeters) - 1) * 100
      : null;
  if (err1 !== null && validNum(initial) && validNum(r1)) {
    validCount += 1;
    totalRegistered += r1 - initial;
  }

  const err2 =
    validNum(r1) && validNum(r2)
      ? (((r2 - r1) / refVolCubicMeters) - 1) * 100
      : null;
  if (err2 !== null && validNum(r1) && validNum(r2)) {
    validCount += 1;
    totalRegistered += r2 - r1;
  }

  const err3 =
    validNum(r2) && validNum(r3)
      ? (((r3 - r2) / refVolCubicMeters) - 1) * 100
      : null;
  if (err3 !== null && validNum(r2) && validNum(r3)) {
    validCount += 1;
    totalRegistered += r3 - r2;
  }

  const avgErr =
    validCount > 0
      ? ((totalRegistered - refVolCubicMeters * validCount) / (refVolCubicMeters * validCount)) * 100
      : null;

  const round2 = (v: number | null) => {
    if (v === null) return null;
    const r = Math.round(v * 100) / 100;
    return r === 0 ? 0 : r;
  };
  const verdict: MeterTestVerdict | null =
    avgErr === null
      ? null
      : Math.abs(avgErr) > 5
        ? avgErr > 5
          ? 'Fast Moving'
          : 'Slow Moving'
        : 'Passed';
  const recommendation: MeterTestRecommendation | null =
    avgErr === null ? null : Math.abs(avgErr) > 5 ? 'Replace' : 'Retain';

  return {
    err1: round2(err1),
    err2: round2(err2),
    err3: round2(err3),
    avgErr: round2(avgErr),
    verdict,
    recommendation,
  };
}

export function parse12DigitAccount(acct: string): ParsedAccountNumber | null {
  const clean = acct.replace(/[\s-]+/g, '').trim();
  if (clean.length !== 12) return null;
  const projectCode = clean.slice(0, 3);
  const phaseCode = clean.slice(3, 6);
  const block = clean.slice(6, 9);
  const lot = clean.slice(9, 12);
  return {
    projectCode,
    phaseCode,
    block,
    lot,
    blockLotFormatted: `Block ${block} Lot ${lot}`,
  };
}

/** Whether a user can edit an activity row (creator or assigned Lead Operator on unverified real logs). */
export function canEditActivity(
  act: Pick<DailyActivityRow, 'logged_by' | 'status'> & { lead_operator_id?: string | null; is_sample?: boolean },
  userId: string | null | undefined,
  isAdmin: boolean,
  operatorId?: string | null,
): boolean {
  if (act.status === 'verified') return false;
  if (isAdmin) return true;
  if (Boolean(userId) && act.logged_by === userId) return true;
  return !act.is_sample && Boolean(operatorId) && act.lead_operator_id === operatorId;
}

/**
 * Whether a user can delete an activity row.
 * Mirrors RLS `daily_activities delete` policy: admins can delete any log; creators can delete
 * their own sample logs or unreviewed logs (not verified, not flagged, verified_at IS NULL).
 */
export function canDeleteActivity(
  act: Pick<DailyActivityRow, 'logged_by' | 'status' | 'verified_at' | 'is_sample'>,
  userId: string | null | undefined,
  isAdmin: boolean,
): boolean {
  if (isAdmin) return true;
  if (!userId || act.logged_by !== userId) return false;
  if (act.is_sample) return true;
  return act.status !== 'verified' && act.status !== 'flagged' && !act.verified_at;
}

export type JobOrderRow = {
  id: string;
  organization_id: string;
  jo_number: string;
  title: string;
  activity_type: string | null;
  priority: 'low' | 'medium' | 'high';
  area_code_id: string | null;
  site_or_well: string | null;
  block_lot: string | null;
  account_number: string | null;
  account_name: string | null;
  contact_number: string | null;
  description: string | null;
  assigned_operator_ids: string[];
  deadline: string | null;
  estimated_hours: number | null;
  status: 'pending' | 'in_progress' | 'submitted' | 'completed' | 'cancelled';
  source_activity_id?: string | null;
  tat_justification: string | null;
  created_by: string | null;
  completed_at: string | null;
  prepared_signature_data?: string | null;
  verified_signature_data?: string | null;
  is_sample?: boolean;
  sample_expires_at?: string | null;
  created_at: string;
  updated_at: string;
};

export type ShiftHandoverRow = {
  id: string;
  organization_id: string;
  handover_date: string;
  shift_type_id: string | null;
  area_code_id: string | null;
  outgoing_operator_id: string | null;
  incoming_operator_id: string | null;
  plant_status: 'normal' | 'watch' | 'critical';
  summary: string;
  pending_items: string | null;
  chemical_fuel_notes: string | null;
  created_by: string | null;
  is_sample?: boolean;
  sample_expires_at?: string | null;
  created_at: string;
};

export type LinkedPmTask = {
  id: string; title: string; activity_type: string; locations?: string[]; scheduled_date?: string;
  asset?: string | null; assigned_operator_ids?: string[];
};

export type LinkedJobOrder = {
  id: string; jo_number: string; title: string; activity_type?: string | null;
  area_code_id?: string | null; site_or_well?: string | null; block_lot?: string | null;
  account_number?: string | null; account_name?: string | null;
  assigned_operator_ids?: string[]; deadline?: string | null; estimated_hours?: number | null;
  created_at?: string | null;
};
