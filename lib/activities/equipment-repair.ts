import {
  cleanTrim,
  createDetailReaders,
  isRecord,
  type ActivityPlugin,
} from './types.ts';

export const EQUIPMENT_REPAIR_ACTIVITY_TYPE = 'equipment_repair';

export const EQUIPMENT_REPAIR_STATUSES = [
  'Operational',
  'Monitoring',
  'Still Down / Needs Parts',
] as const;

export type EquipmentRepairStatus = (typeof EQUIPMENT_REPAIR_STATUSES)[number];

export const EQUIPMENT_QUICK_PICKS = [
  'Chlorine Dosing Pump',
  'Dosing Line / Injector',
  'Raw Water Pump',
  'Booster Pump',
  'Distribution Pump',
  'Valve / Piping',
] as const;

export interface EquipmentRepairFormState {
  equipmentName: string;
  issueFound: string;
  actionTaken: string;
  partsUsed: string;
  statusAfterRepair: EquipmentRepairStatus;
}

export const INITIAL_EQUIPMENT_REPAIR_STATE: EquipmentRepairFormState = {
  equipmentName: '',
  issueFound: '',
  actionTaken: '',
  partsUsed: '',
  statusAfterRepair: 'Operational',
};

function isEquipmentRepairStatus(val: unknown): val is EquipmentRepairStatus {
  return val === 'Operational' || val === 'Monitoring' || val === 'Still Down / Needs Parts';
}

export function hydrateEquipmentRepairDetails(d: Record<string, unknown>): EquipmentRepairFormState {
  const { str } = createDetailReaders(d);
  return {
    equipmentName: str('equipmentName'),
    issueFound: str('issueFound'),
    actionTaken: str('actionTaken'),
    partsUsed: str('partsUsed'),
    statusAfterRepair: isEquipmentRepairStatus(d.statusAfterRepair)
      ? d.statusAfterRepair
      : 'Operational',
  };
}

export function validateEquipmentRepair(state: EquipmentRepairFormState): string | null {
  if (!cleanTrim(state.equipmentName)) {
    return 'Enter the equipment or pump name that was repaired or declogged.';
  }
  if (!cleanTrim(state.issueFound) && !cleanTrim(state.actionTaken)) {
    return 'Describe either the issue found or the repair/declogging action taken.';
  }
  return null;
}

export function buildEquipmentRepairPayload(state: EquipmentRepairFormState): Record<string, unknown> {
  const out: Record<string, unknown> = {
    equipmentName: cleanTrim(state.equipmentName),
    statusAfterRepair: state.statusAfterRepair,
  };
  if (cleanTrim(state.issueFound)) out.issueFound = cleanTrim(state.issueFound);
  if (cleanTrim(state.actionTaken)) out.actionTaken = cleanTrim(state.actionTaken);
  if (cleanTrim(state.partsUsed)) out.partsUsed = cleanTrim(state.partsUsed);
  return out;
}

export function describeEquipmentRepair(raw: Record<string, unknown>): string[] {
  const { str } = createDetailReaders(raw);
  const parts: string[] = [];
  const equipmentName = str('equipmentName');
  if (equipmentName) parts.push(`Equip: ${equipmentName}`);
  const issueFound = str('issueFound');
  if (issueFound) parts.push(`Issue: ${issueFound}`);
  const actionTaken = str('actionTaken');
  if (actionTaken) {
    parts.push(actionTaken.length > 72 ? `${actionTaken.slice(0, 69)}…` : actionTaken);
  }
  const partsUsed = str('partsUsed');
  if (partsUsed) parts.push(`Parts: ${partsUsed}`);
  const statusAfter = str('statusAfterRepair');
  if (statusAfter) parts.push(`Status: ${statusAfter}`);
  return parts;
}

export const EQUIPMENT_REPAIR_PLUGIN: ActivityPlugin = {
  id: EQUIPMENT_REPAIR_ACTIVITY_TYPE,
  label: 'Equipment / Pump Repair & Declogging',
  shortLabel: 'Equip. Repair',
  category: 'plant',
  color: '#d97706',
  formColumn: { column_id: null, others_specify: 'EQUIP REPAIR' },
  skipDefaultAccountTelemetry: true,
  validate: ({ details }) => validateEquipmentRepair(details.equipmentRepair),
  buildDetails: (f) => buildEquipmentRepairPayload(f.equipmentRepair),
  formatTelemetry: (act) => describeEquipmentRepair(isRecord(act.details) ? act.details : {}),
  parameterSpecs: [
    { key: 'equipmentName', label: 'Equipment / Asset' },
    { key: 'issueFound', label: 'Issue Found' },
    { key: 'actionTaken', label: 'Action Taken' },
    { key: 'partsUsed', label: 'Parts / Materials Used' },
    { key: 'statusAfterRepair', label: 'Status After Repair' },
  ],
};
