/**
 * Pure domain configuration, parsing, and validation helpers for Variable Frequency
 * Drive (VFD) controller set frequency (Hz) inputs in `pump_monitoring` logs.
 *
 * Intentionally free of `@/` path-alias imports so `node --test` executes it directly.
 */

export type PumpVfdFieldKey =
  | 'vfdSetFreqHz'
  | 'vfdRawPumpFreqHz'
  | 'vfdBoosterClarifierMmfFreqHz'
  | 'vfdDistributionPumpFreqHz';

export const PUMP_VFD_FIELD_KEYS: readonly PumpVfdFieldKey[] = [
  'vfdSetFreqHz',
  'vfdRawPumpFreqHz',
  'vfdBoosterClarifierMmfFreqHz',
  'vfdDistributionPumpFreqHz',
];

export interface PumpVfdFieldSpec {
  key: PumpVfdFieldKey;
  label: string;
  shortLabel: string;
}

export interface PumpVfdSiteConfig {
  mode: 'none' | 'single' | 'pavia_multi';
  fields: readonly PumpVfdFieldSpec[];
  helperNote?: string;
}

export const PUMP_VFD_FIELD_SPECS: Record<PumpVfdFieldKey, PumpVfdFieldSpec> = {
  vfdSetFreqHz: {
    key: 'vfdSetFreqHz',
    label: 'Controller Set Freq. (Hz)',
    shortLabel: 'VFD',
  },
  vfdRawPumpFreqHz: {
    key: 'vfdRawPumpFreqHz',
    label: 'Raw Pump Set Freq. (Hz)',
    shortLabel: 'Raw VFD',
  },
  vfdBoosterClarifierMmfFreqHz: {
    key: 'vfdBoosterClarifierMmfFreqHz',
    label: 'Booster Clarifier→MMF Set Freq. (Hz)',
    shortLabel: 'Booster→MMF VFD',
  },
  vfdDistributionPumpFreqHz: {
    key: 'vfdDistributionPumpFreqHz',
    label: 'Distribution Pump Set Freq. (Hz)',
    shortLabel: 'Dist. VFD',
  },
};

const NON_VFD_BASE_SITES = new Set<string>([
  'prr well 1',
  'well 1 prr',
  'bar well 2',
  'well 2 bar',
  'pr2 well 6',
  'well 6 pr2',
  'wakeboard well 1',
  'wakeboard well 2',
  'wakeboard channel',
  'bar well 5',
  'well 5 bar',
  'dhp entrance',
  'dhp court',
  'prr well 2',
  'prr well 3',
  'prr well 4',
  'prr wells 2-4',
  'prr wells 2–4',
  'leg well 2',
]);

function normalizeSite(siteOrWell: string | null | undefined): { norm: string; base: string } {
  const norm = (siteOrWell ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
  const base = norm.replace(/\s+pump\s*house$/, '').trim();
  return { norm, base };
}

/**
 * Resolves which VFD controller set frequency (Hz) inputs apply for a site:
 * - Pavia Plant: Raw Pump, Booster Clarifier→MMF, Distribution Pump (all 3)
 * - Wakeboard Plant: Distribution Pump VFD (Wakeboard Wells 1 & 2 do NOT use VFDs)
 * - Non-VFD sites (PRR Well 1, BAR Well 2, PR2 Well 6, Wakeboard Wells 1–2, BAR Well 5, DHP Entrance): none
 * - Other active wells / pumphouses (BAR Well 1, BAR Well 3, BAR Well 4, PR2 Well 5, etc.): single VFD Set Freq
 */
export function resolvePumpVfdConfig(siteOrWell: string | null | undefined): PumpVfdSiteConfig {
  const { norm, base } = normalizeSite(siteOrWell);
  if (!norm) {
    return { mode: 'none', fields: [] };
  }

  if (base === 'pavia plant' || base.startsWith('pavia plant ')) {
    return {
      mode: 'pavia_multi',
      fields: [
        PUMP_VFD_FIELD_SPECS.vfdRawPumpFreqHz,
        PUMP_VFD_FIELD_SPECS.vfdBoosterClarifierMmfFreqHz,
        PUMP_VFD_FIELD_SPECS.vfdDistributionPumpFreqHz,
      ],
      helperNote: 'Pavia Plant uses 3 VFDs (Raw Pump, Booster Clarifier→MMF, Distribution Pump).',
    };
  }

  if (base === 'wakeboard plant') {
    return {
      mode: 'single',
      fields: [PUMP_VFD_FIELD_SPECS.vfdDistributionPumpFreqHz],
      helperNote: 'Wakeboard Plant uses a VFD on the Distribution Pump (Wakeboard Wells 1 & 2 do not use VFDs).',
    };
  }

  if (NON_VFD_BASE_SITES.has(norm) || NON_VFD_BASE_SITES.has(base)) {
    return { mode: 'none', fields: [] };
  }

  if (/\b(well|pump\s*house)\b/i.test(norm)) {
    return {
      mode: 'single',
      fields: [PUMP_VFD_FIELD_SPECS.vfdSetFreqHz],
    };
  }

  return { mode: 'none', fields: [] };
}

/**
 * Parses an optional VFD controller set frequency in Hz (`0–60`).
 * Returns `null` when empty, `NaN` when invalid or out of range, or the rounded number.
 */
export function parseOptionalVfdFreqHz(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  const trimmed = typeof raw === 'number' ? String(raw) : typeof raw === 'string' ? raw.trim() : '';
  if (!trimmed) return null;
  if (!/^-?\d+(?:\.\d+)?$/.test(trimmed)) return NaN;
  const n = Number(trimmed);
  if (!Number.isFinite(n) || n < 0 || n > 60) return NaN;
  return Math.round(n * 100) / 100;
}

export function validatePumpVfdFrequencies(
  fields?: Partial<Record<PumpVfdFieldKey, unknown>> | null,
): string | null {
  if (!fields) return null;
  for (const key of PUMP_VFD_FIELD_KEYS) {
    const raw = fields[key];
    const parsed = parseOptionalVfdFreqHz(raw);
    if (parsed !== null && Number.isNaN(parsed)) {
      return `${PUMP_VFD_FIELD_SPECS[key].label} must be a number between 0 and 60 Hz.`;
    }
  }
  return null;
}
