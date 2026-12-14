import { parseReagentSachets, validateChlorineResidualWithReagent } from './chlorine-reagent.ts';

export type ChlorineDosingMethod = 'dosing_drum' | 'direct_manual';

export const DIRECT_DOSING_TARGETS = [
  'Channel Tank',
  'Wakeboard Channel',
  'Floc Tank',
  'Clarifier',
  'Product Tank',
  'Distribution Tank',
] as const;

export const MANUAL_DOSING_REASONS = [
  'Dosing pump clogged / down — temporary manual dosing',
  'Shock chlorination',
  'Emergency residual boost',
] as const;

export function normalizeChlorineDosingMethod(raw: unknown): ChlorineDosingMethod {
  return raw === 'direct_manual' ? 'direct_manual' : 'dosing_drum';
}

export interface DirectManualDosingInput {
  directTarget: string;
  manualDosingReason: string;
  chemicalType: string;
  amountAdded: string;
  amountUnit: 'kg' | 'L';
}

export function buildDirectManualChlorinePayload(
  f: DirectManualDosingInput,
  chlorineResidual: string,
  chlorineReagentSachets: string,
  numOrNull: (raw: string) => number | null,
): Record<string, unknown> {
  const sachets = parseReagentSachets(chlorineReagentSachets);
  const validSachets = sachets !== null && Number.isFinite(sachets) && sachets > 0 ? sachets : null;
  return {
    dosingMethod: 'direct_manual',
    directTarget: f.directTarget.trim(),
    ...(f.manualDosingReason.trim() ? { manualDosingReason: f.manualDosingReason.trim() } : {}),
    chemicalType: f.chemicalType || null,
    amountAdded: numOrNull(f.amountAdded),
    amountUnit: f.amountUnit,
    chlorineResidual: numOrNull(chlorineResidual),
    ...(validSachets !== null ? { chlorineReagentSachets: validSachets } : {}),
  };
}

export function validateDirectManualChlorine(
  f: DirectManualDosingInput,
  chlorineResidual: string,
  chlorineReagentSachets: string,
  expectedUnitForChemical: (chem: string) => 'kg' | 'L' | null,
  numOrNull: (raw: string) => number | null,
): string | null {
  if (!f.directTarget.trim()) return 'Enter or select the target channel or tank for manual chlorination.';
  if (!f.chemicalType.trim()) return 'Select the chlorine chemical type.';
  const expUnit = expectedUnitForChemical(f.chemicalType);
  if (!expUnit) return 'Select a valid chlorine chemical type (liquid 12.5% or granules 70%).';
  if (f.amountUnit !== expUnit) {
    return `${f.chemicalType} must be measured in ${expUnit === 'L' ? 'liters (L)' : 'kilograms (kg)'}.`;
  }
  if (!((numOrNull(f.amountAdded) ?? 0) > 0)) {
    return 'Enter how much chlorine was dosed manually (more than 0).';
  }
  const resNum = numOrNull(chlorineResidual);
  if (chlorineResidual.trim() && (resNum === null || resNum < 0)) {
    return 'Residual chlorine must be a number of 0 or more.';
  }
  return validateChlorineResidualWithReagent({
    chlorineResidual,
    reagentSachets: chlorineReagentSachets,
    readingLabel: 'Residual chlorine (mg/L / ppm)',
  });
}

export function describeDirectManualChlorine(
  f: DirectManualDosingInput,
): Array<{ label: string; value: string }> {
  const rows: Array<{ label: string; value: string }> = [
    { label: 'Dosing Method', value: 'Direct / Manual Dosing' },
  ];
  if (f.directTarget) rows.push({ label: 'Target Channel / Tank', value: f.directTarget });
  if (f.chemicalType) rows.push({ label: 'Chemical', value: f.chemicalType });
  if (f.amountAdded) rows.push({ label: 'Chlorine added', value: `${f.amountAdded} ${f.amountUnit}` });
  if (f.manualDosingReason) rows.push({ label: 'Reason', value: f.manualDosingReason });
  return rows;
}
