/**
 * Pure calculation and hydration helpers for MMF / Filter Backwash water volume used.
 * Supports:
 * - Water Meter Available (`After − Before` m³)
 * - No Meter — Pipe & Pressure (`orifice`, Torricelli Q = μ × A × √(2ΔP/ρ), V = Q × t)
 * - No Meter — Bucket / Drum Fill Test (`bucket_test`, timed fill rate × duration)
 * - Legacy `flow_rate` records preserved for backwards compatibility
 *
 * Intentionally free of `@/` path-alias imports so `node --test` loads it directly.
 */

import {
  DEFAULT_DISCHARGE_COEFF,
  computeLeakVolumeLoss,
  type LeakVolumeLossComputed,
} from './leak-volume-loss.ts';

export type BackwashVolumeMode = 'metered' | 'orifice' | 'bucket_test' | 'flow_rate';
export type BackwashFlowUnit = 'lps' | 'm3h' | 'gpm';

export const US_GALLON_TO_M3 = 0.003785411784;

export const BACKWASH_VOLUME_MODE_OPTIONS: ReadonlyArray<{
  id: 'metered' | 'orifice' | 'bucket_test';
  label: string;
}> = [
  { id: 'metered', label: 'Water Meter Available' },
  { id: 'orifice', label: 'No Meter — Pipe & Pressure (Flushing Calc)' },
  { id: 'bucket_test', label: 'No Meter — Bucket / Drum Fill Test' },
];

export const BACKWASH_PIPE_BORE_PRESETS_MM: ReadonlyArray<{ mm: string; label: string }> = [
  { mm: '25', label: '1"' },
  { mm: '40', label: '1.5"' },
  { mm: '50', label: '2"' },
  { mm: '63', label: '2.5"' },
  { mm: '75', label: '3"' },
  { mm: '100', label: '4"' },
];

export const BACKWASH_DISCHARGE_COEFF_PRESETS: ReadonlyArray<{
  value: string;
  label: string;
}> = [
  { value: '0.6', label: '0.60 — Sharp Orifice / Valve (BPWI Default)' },
  { value: '0.5', label: '0.50 — Media-Restricted / Throttled Drain' },
  { value: '0.8', label: '0.80 — Open Pipe / Drain End' },
];

export const BACKWASH_CONTAINER_PRESETS_L: ReadonlyArray<{ liters: string; label: string }> = [
  { liters: '20', label: '20 L Pail' },
  { liters: '50', label: '50 L Drum' },
  { liters: '200', label: '200 L Drum' },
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
  pipeDiameterMm: number | null;
  orificePressurePsi: number | null;
  dischargeCoeff: number | null;
  containerLiters: number | null;
  fillSeconds: number | null;
  estimatedFlowLps: number | null;
  orifice: LeakVolumeLossComputed | null;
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

export function isEstimatedBackwashMode(mode: BackwashVolumeMode | string | null | undefined): boolean {
  return mode === 'orifice' || mode === 'bucket_test' || mode === 'flow_rate';
}

export function formatBackwashFlowUnit(unit: BackwashFlowUnit): string {
  return BACKWASH_FLOW_UNIT_OPTIONS.find((u) => u.value === unit)?.shortLabel ?? 'LPS';
}

export function formatBackwashVolumeModeLabel(mode: BackwashVolumeMode): string {
  if (mode === 'orifice') return 'Calculated — Pipe & Pressure (Orifice)';
  if (mode === 'bucket_test') return 'Calculated — Bucket / Drum Fill Test';
  if (mode === 'flow_rate') return 'Calculated (Flow Rate × Duration)';
  return 'Water Meter (After − Before)';
}

export function hydrateBackwashVolumeMode(d: Record<string, unknown>): BackwashVolumeMode {
  if (
    d.backwashVolumeMode === 'metered' ||
    d.backwashVolumeMode === 'orifice' ||
    d.backwashVolumeMode === 'bucket_test' ||
    d.backwashVolumeMode === 'flow_rate'
  ) {
    return d.backwashVolumeMode;
  }
  if (d.backwashPipeDiameterMm != null) return 'orifice';
  if (d.backwashContainerLiters != null) return 'bucket_test';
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

function emptyComputed(
  mode: BackwashVolumeMode,
  partial: Partial<BackwashVolumeComputed>,
): BackwashVolumeComputed {
  return {
    mode,
    volumeM3: null,
    meterBefore: null,
    meterAfter: null,
    pipeDiameterMm: null,
    orificePressurePsi: null,
    dischargeCoeff: null,
    containerLiters: null,
    fillSeconds: null,
    estimatedFlowLps: null,
    orifice: null,
    flowRate: null,
    flowUnit: 'lps',
    durationMin: null,
    formulaText: null,
    ...partial,
  };
}

/**
 * Computes backwash water volume (m³) from Before/After meter readings,
 * Torricelli Orifice parameters (`pipeDiameterMm`, `orificePressurePsi`, `dischargeCoeff`, `durationMin`),
 * a timed Bucket/Drum fill test (`containerLiters`, `fillSeconds`, `durationMin`),
 * or legacy `flow_rate`.
 */
export function computeBackwashVolume(input: {
  mode: BackwashVolumeMode;
  meterBefore?: string | number | null;
  meterAfter?: string | number | null;
  pipeDiameterMm?: string | number | null;
  orificePressurePsi?: string | number | null;
  dischargeCoeff?: string | number | null;
  containerLiters?: string | number | null;
  fillSeconds?: string | number | null;
  flowRate?: string | number | null;
  flowUnit?: BackwashFlowUnit | null;
  durationMin?: string | number | null;
}): BackwashVolumeComputed {
  const mode: BackwashVolumeMode =
    input.mode === 'orifice' || input.mode === 'bucket_test' || input.mode === 'flow_rate'
      ? input.mode
      : 'metered';
  const flowUnit: BackwashFlowUnit =
    input.flowUnit === 'm3h' || input.flowUnit === 'gpm' ? input.flowUnit : 'lps';
  const durationMin = numOrNull(input.durationMin);

  if (mode === 'metered') {
    const meterBefore = numOrNull(input.meterBefore);
    const meterAfter = numOrNull(input.meterAfter);
    if (meterBefore !== null && meterAfter !== null && meterBefore >= 0 && meterAfter > meterBefore) {
      const volumeM3 = Math.round((meterAfter - meterBefore) * 100) / 100;
      return emptyComputed(mode, {
        volumeM3,
        meterBefore,
        meterAfter,
        flowUnit,
        durationMin,
        formulaText: `${meterAfter} − ${meterBefore} = ${volumeM3.toFixed(2)} m³`,
      });
    }
    return emptyComputed(mode, { meterBefore, meterAfter, flowUnit, durationMin });
  }

  if (mode === 'orifice') {
    const pipeDiameterMm = numOrNull(input.pipeDiameterMm);
    const orificePressurePsi = numOrNull(input.orificePressurePsi);
    const coeffInput = numOrNull(input.dischargeCoeff);
    const dischargeCoeff = coeffInput ?? DEFAULT_DISCHARGE_COEFF;
    const calc = computeLeakVolumeLoss({
      openingShape: 'circular',
      diameterMm: pipeDiameterMm !== null ? String(pipeDiameterMm) : '',
      pressurePsi: orificePressurePsi !== null ? String(orificePressurePsi) : '',
      dischargeCoeff: String(dischargeCoeff),
      durationMinutes: durationMin !== null ? String(durationMin) : '',
    });
    if (!calc) {
      return emptyComputed(mode, {
        pipeDiameterMm,
        orificePressurePsi,
        dischargeCoeff,
        flowUnit,
        durationMin,
      });
    }
    return emptyComputed(mode, {
      volumeM3: calc.totalVolumeM3,
      pipeDiameterMm: calc.diameterMm,
      orificePressurePsi: calc.pressurePsi,
      dischargeCoeff: calc.dischargeCoeff,
      estimatedFlowLps: Math.round(calc.flowLps * 100) / 100,
      orifice: calc,
      flowUnit,
      durationMin: calc.durationMinutes,
      formulaText: `${calc.diameterMm}mm @ ${calc.pressurePsi} PSI (μ=${calc.dischargeCoeff.toFixed(2)}) × ${calc.durationMinutes} mins → Q=${calc.flowLps.toFixed(2)} LPS = ${calc.totalVolumeM3.toFixed(2)} m³`,
    });
  }

  if (mode === 'bucket_test') {
    const containerLiters = numOrNull(input.containerLiters);
    const fillSeconds = numOrNull(input.fillSeconds);
    if (
      containerLiters !== null &&
      containerLiters > 0 &&
      fillSeconds !== null &&
      fillSeconds > 0 &&
      durationMin !== null &&
      durationMin > 0
    ) {
      const flowLps = containerLiters / fillSeconds;
      const volumeM3 = Math.round(flowLps * durationMin * 0.06 * 100) / 100;
      const estimatedFlowLps = Math.round(flowLps * 100) / 100;
      return emptyComputed(mode, {
        volumeM3,
        containerLiters,
        fillSeconds,
        estimatedFlowLps,
        flowUnit,
        durationMin,
        formulaText: `(${containerLiters} L ÷ ${fillSeconds} s = ${flowLps.toFixed(2)} LPS) × ${durationMin} mins = ${volumeM3.toFixed(2)} m³`,
      });
    }
    return emptyComputed(mode, { containerLiters, fillSeconds, flowUnit, durationMin });
  }

  const flowRate = numOrNull(input.flowRate);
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
    return emptyComputed(mode, {
      volumeM3,
      flowRate,
      flowUnit,
      durationMin,
      formulaText: `${formulaExpr} = ${volumeM3.toFixed(2)} m³`,
    });
  }

  return emptyComputed(mode, { flowRate, flowUnit, durationMin });
}
