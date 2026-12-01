/**
 * Pure calculation and hydration helpers for MMF / Filter Backwash water volume used.
 * Supports metered differentials (After − Before m³) and calculated volume from
 * backwash flow rate × auto-calculated duration when no water meter is available or it is defective.
 *
 * Intentionally free of `@/` path-alias imports so `node --test` loads it directly.
 */

export type BackwashVolumeMode = 'metered' | 'flow_rate';
export type BackwashFlowUnit = 'lps' | 'm3h' | 'gpm';

export const US_GALLON_TO_M3 = 0.003785411784;

export const BACKWASH_VOLUME_MODE_OPTIONS: ReadonlyArray<{
  id: BackwashVolumeMode;
  label: string;
}> = [
  { id: 'metered', label: 'Water Meter Available' },
  { id: 'flow_rate', label: 'No Water Meter / Defective' },
];

export const BACKWASH_FLOW_UNIT_OPTIONS: ReadonlyArray<{
  value: BackwashFlowUnit;
  label: string;
  shortLabel: string;
}> = [
  { value: 'lps', label: 'LPS (L/s)', shortLabel: 'LPS' },
  { value: 'm3h', label: 'm³/hr', shortLabel: 'm³/hr' },
  { value: 'gpm', label: 'GPM (US gal/min)', shortLabel: 'GPM' },
];

export interface BackwashVolumeComputed {
  mode: BackwashVolumeMode;
  volumeM3: number | null;
  meterBefore: number | null;
  meterAfter: number | null;
  flowRate: number | null;
  flowUnit: BackwashFlowUnit;
  durationMin: number | null;
  formulaText: string | null;
}

function numOrNull(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v.trim());
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

export function formatBackwashFlowUnit(unit: BackwashFlowUnit): string {
  return BACKWASH_FLOW_UNIT_OPTIONS.find((u) => u.value === unit)?.shortLabel ?? 'LPS';
}

export function formatBackwashVolumeModeLabel(mode: BackwashVolumeMode): string {
  return mode === 'flow_rate'
    ? 'Calculated (Flow Rate × Duration)'
    : 'Water Meter (After − Before)';
}

export function hydrateBackwashVolumeMode(d: Record<string, unknown>): BackwashVolumeMode {
  if (d.backwashVolumeMode === 'flow_rate') return 'flow_rate';
  if (d.backwashVolumeMode === 'metered') return 'metered';
  if (d.backwashFlowRate != null && d.backwashMeterBefore == null && d.backwashMeterAfter == null) {
    return 'flow_rate';
  }
  return 'metered';
}

export function hydrateBackwashFlowUnit(d: Record<string, unknown>): BackwashFlowUnit {
  if (d.backwashFlowUnit === 'm3h' || d.backwashFlowUnit === 'gpm') {
    return d.backwashFlowUnit;
  }
  return 'lps';
}

/**
 * Computes backwash water volume (m³) using either Before/After meter readings
 * or Flow Rate × Duration (`lps`, `m3h`, `gpm`).
 */
export function computeBackwashVolume(input: {
  mode: BackwashVolumeMode;
  meterBefore?: string | number | null;
  meterAfter?: string | number | null;
  flowRate?: string | number | null;
  flowUnit?: BackwashFlowUnit | null;
  durationMin?: string | number | null;
}): BackwashVolumeComputed {
  const mode: BackwashVolumeMode = input.mode === 'flow_rate' ? 'flow_rate' : 'metered';
  const flowUnit: BackwashFlowUnit =
    input.flowUnit === 'm3h' || input.flowUnit === 'gpm' ? input.flowUnit : 'lps';
  const meterBefore = numOrNull(input.meterBefore);
  const meterAfter = numOrNull(input.meterAfter);
  const flowRate = numOrNull(input.flowRate);
  const durationMin = numOrNull(input.durationMin);

  if (mode === 'metered') {
    if (meterBefore !== null && meterAfter !== null && meterBefore >= 0 && meterAfter > meterBefore) {
      const volumeM3 = Math.round((meterAfter - meterBefore) * 100) / 100;
      return {
        mode,
        volumeM3,
        meterBefore,
        meterAfter,
        flowRate: null,
        flowUnit,
        durationMin,
        formulaText: `${meterAfter} − ${meterBefore} = ${volumeM3.toFixed(2)} m³`,
      };
    }
    return {
      mode,
      volumeM3: null,
      meterBefore,
      meterAfter,
      flowRate: null,
      flowUnit,
      durationMin,
      formulaText: null,
    };
  }

  if (flowRate !== null && flowRate > 0 && durationMin !== null && durationMin > 0) {
    let rawM3: number;
    let formulaExpr: string;
    if (flowUnit === 'm3h') {
      rawM3 = flowRate * (durationMin / 60);
      formulaExpr = `${flowRate} m³/hr × (${durationMin} ÷ 60) hr`;
    } else if (flowUnit === 'gpm') {
      rawM3 = flowRate * durationMin * US_GALLON_TO_M3;
      formulaExpr = `${flowRate} GPM × ${durationMin} mins × 0.003785`;
    } else {
      rawM3 = flowRate * durationMin * 0.06;
      formulaExpr = `${flowRate} LPS × ${durationMin} mins × 0.06`;
    }
    const volumeM3 = Math.round(rawM3 * 100) / 100;
    return {
      mode,
      volumeM3,
      meterBefore: null,
      meterAfter: null,
      flowRate,
      flowUnit,
      durationMin,
      formulaText: `${formulaExpr} = ${volumeM3.toFixed(2)} m³`,
    };
  }

  return {
    mode,
    volumeM3: null,
    meterBefore: null,
    meterAfter: null,
    flowRate,
    flowUnit,
    durationMin,
    formulaText: null,
  };
}
