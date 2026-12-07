/**
 * Pure domain helpers for Clarifier & Flocculation Tank Desludging (`desludging`),
 * acting as the single source of truth across Daily Activities, PMS tasks (Floc Tanks 1–3
 * and Clarifiers 1–2), Pavia Plant PFD / Ops, and BPEMS-F-002 Accomplishment Reports.
 *
 * Intentionally free of `@/` path-alias imports so `node --test` executes it directly.
 */

export const DESLUDGING_ACTIVITY_TYPE = 'desludging';

export const DESLUDGING_UNITS = [
  { id: 'Pavia Plant Floc Tank 1', shortLabel: 'Floc Tank 1', group: 'floc', index: 1 },
  { id: 'Pavia Plant Floc Tank 2', shortLabel: 'Floc Tank 2', group: 'floc', index: 2 },
  { id: 'Pavia Plant Floc Tank 3', shortLabel: 'Floc Tank 3', group: 'floc', index: 3 },
  { id: 'Pavia Plant Clarifier 1', shortLabel: 'Clarifier 1', group: 'clarifier', index: 1 },
  { id: 'Pavia Plant Clarifier 2', shortLabel: 'Clarifier 2', group: 'clarifier', index: 2 },
] as const;

export type DesludgingUnitId = (typeof DESLUDGING_UNITS)[number]['id'];
export type DesludgingClarity = '' | 'Heavy Sludge' | 'Turbid' | 'Clear';

export const DESLUDGING_CLARITY_OPTIONS: readonly DesludgingClarity[] = [
  '',
  'Heavy Sludge',
  'Turbid',
  'Clear',
];

export interface DesludgingFormState {
  units: DesludgingUnitId[];
  runsCount: string;
  dischargeClarity: DesludgingClarity;
  waterLossM3: string;
}

export const INITIAL_DESLUDGING_STATE: DesludgingFormState = {
  units: [],
  runsCount: '',
  dischargeClarity: '',
  waterLossM3: '',
};

const UNIT_SET = new Set<string>(DESLUDGING_UNITS.map((u) => u.id));
const UNIT_SHORT_BY_ID = new Map<DesludgingUnitId, string>(DESLUDGING_UNITS.map((u) => [u.id, u.shortLabel]));

function normToken(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ').toLowerCase() : '';
}

/** Normalizes full names (`Pavia Plant Floc Tank 1`) and short labels (`Floc Tank 1`, `Clarifier 2`) to canonical unit IDs. */
export function normalizeDesludgingUnit(raw: unknown): DesludgingUnitId | null {
  const n = normToken(raw);
  if (!n) return null;
  if (n === 'pavia plant floc tank 1' || n === 'floc tank 1' || n === 'flocculation tank 1' || n === 'floc 1') {
    return 'Pavia Plant Floc Tank 1';
  }
  if (n === 'pavia plant floc tank 2' || n === 'floc tank 2' || n === 'flocculation tank 2' || n === 'floc 2') {
    return 'Pavia Plant Floc Tank 2';
  }
  if (n === 'pavia plant floc tank 3' || n === 'floc tank 3' || n === 'flocculation tank 3' || n === 'floc 3') {
    return 'Pavia Plant Floc Tank 3';
  }
  if (n === 'pavia plant clarifier 1' || n === 'clarifier 1') {
    return 'Pavia Plant Clarifier 1';
  }
  if (n === 'pavia plant clarifier 2' || n === 'clarifier 2') {
    return 'Pavia Plant Clarifier 2';
  }
  return null;
}

/**
 * Extracts canonical desludging unit IDs from PMS titles/locations/assets such as:
 * - `"Desludging of Floc Tank 1, 2 and 3"` -> Floc Tanks 1, 2, 3
 * - `"Floc Tanks 1–3"` -> Floc Tanks 1, 2, 3
 * - `"Clarifier 1 & 2 Desludging"` -> Clarifier 1, Clarifier 2
 * - Generic `"Clarifier Desludging"` -> Clarifier 1, Clarifier 2
 * - Generic `"Floc Tank Desludging"` -> Floc Tanks 1, 2, 3
 */
export function extractDesludgingUnitsFromText(
  ...texts: Array<string | null | undefined>
): DesludgingUnitId[] {
  const matched = new Set<DesludgingUnitId>();
  const joined = texts
    .map((t) => (typeof t === 'string' ? t.trim() : ''))
    .filter(Boolean)
    .join(' ');
  const low = joined.toLowerCase();
  if (!low) return [];

  for (const part of joined.split(/[,;/|&]+/)) {
    const direct = normalizeDesludgingUnit(part);
    if (direct) matched.add(direct);
  }

  // Handle combined list expressions like "Floc Tank 1, 2 and 3", "Floc Tanks 1-3", "Clarifier 1 & 2"
  const flocBlockRegex = /\bfloc(?:culation)?\s*(?:tanks?)?\s*([123](?:\s*(?:,|&|and|to|-|–)\s*[123])*)/gi;
  let sawExplicitFlocNum = false;
  for (const m of low.matchAll(flocBlockRegex)) {
    const body = m[1] ?? '';
    if (/1\s*(?:-|–|to)\s*3/.test(body)) {
      matched.add('Pavia Plant Floc Tank 1');
      matched.add('Pavia Plant Floc Tank 2');
      matched.add('Pavia Plant Floc Tank 3');
      sawExplicitFlocNum = true;
      continue;
    }
    for (const d of body.match(/[123]/g) ?? []) {
      const unit = normalizeDesludgingUnit(`floc tank ${d}`);
      if (unit) {
        matched.add(unit);
        sawExplicitFlocNum = true;
      }
    }
  }

  const clarBlockRegex = /\bclarifiers?\s*([12](?:\s*(?:,|&|and|to|-|–)\s*[12])*)/gi;
  let sawExplicitClarNum = false;
  for (const m of low.matchAll(clarBlockRegex)) {
    const body = m[1] ?? '';
    if (/1\s*(?:-|–|to)\s*2/.test(body)) {
      matched.add('Pavia Plant Clarifier 1');
      matched.add('Pavia Plant Clarifier 2');
      sawExplicitClarNum = true;
      continue;
    }
    for (const d of body.match(/[12]/g) ?? []) {
      const unit = normalizeDesludgingUnit(`clarifier ${d}`);
      if (unit) {
        matched.add(unit);
        sawExplicitClarNum = true;
      }
    }
  }

  // Fallback for generic mentions without explicit unit numbers
  if (!sawExplicitFlocNum && /\bfloc/.test(low)) {
    matched.add('Pavia Plant Floc Tank 1');
    matched.add('Pavia Plant Floc Tank 2');
    matched.add('Pavia Plant Floc Tank 3');
  }
  if (!sawExplicitClarNum && /\bclarifier/.test(low)) {
    matched.add('Pavia Plant Clarifier 1');
    matched.add('Pavia Plant Clarifier 2');
  }

  return DESLUDGING_UNITS.map((u) => u.id).filter((id) => matched.has(id));
}

export function isDesludgingSite(siteOrWell: string | null | undefined): boolean {
  const n = normToken(siteOrWell);
  if (!n) return false;
  if (n === 'pavia plant') return true;
  return normalizeDesludgingUnit(n) !== null;
}

function normalizeUnitsArray(rawUnits: unknown, fallbackSite?: string | null): DesludgingUnitId[] {
  const out = new Set<DesludgingUnitId>();
  if (Array.isArray(rawUnits)) {
    for (const u of rawUnits) {
      const norm = normalizeDesludgingUnit(u);
      if (norm) out.add(norm);
    }
  }
  if (out.size === 0 && fallbackSite) {
    const fromSite = normalizeDesludgingUnit(fallbackSite);
    if (fromSite) out.add(fromSite);
  }
  return DESLUDGING_UNITS.map((u) => u.id).filter((id) => out.has(id));
}

function parseClarity(raw: unknown): DesludgingClarity {
  return raw === 'Heavy Sludge' || raw === 'Turbid' || raw === 'Clear' ? raw : '';
}

export function hydrateDesludgingDetails(
  d: Record<string, unknown>,
  fallbackSite?: string | null,
): DesludgingFormState {
  const runsRaw = d.runsCount != null && String(d.runsCount).trim() !== '' ? String(d.runsCount) : '';
  const lossRaw = d.waterLossM3 != null && String(d.waterLossM3).trim() !== '' ? String(d.waterLossM3) : '';
  return {
    units: normalizeUnitsArray(d.units, fallbackSite),
    runsCount: runsRaw,
    dischargeClarity: parseClarity(d.dischargeClarity),
    waterLossM3: lossRaw,
  };
}

function parseOptInt(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  const s = typeof raw === 'number' ? String(raw) : typeof raw === 'string' ? raw.trim() : '';
  if (!s) return null;
  if (!/^\d+$/.test(s)) return NaN;
  const n = Number(s);
  return Number.isSafeInteger(n) ? n : NaN;
}

function parseOptNonNegNum(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  const s = typeof raw === 'number' ? String(raw) : typeof raw === 'string' ? raw.trim() : '';
  if (!s) return null;
  if (!/^\d+(?:\.\d+)?$/.test(s)) return NaN;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 1000) / 1000 : NaN;
}

export function buildDesludgingPayload(
  f?: Partial<DesludgingFormState> | null,
): Record<string, unknown> {
  const s = { ...INITIAL_DESLUDGING_STATE, ...(f ?? {}) };
  const units = normalizeUnitsArray(s.units);
  const runsParsed = parseOptInt(s.runsCount);
  const lossParsed = parseOptNonNegNum(s.waterLossM3);
  return {
    units,
    runsCount: runsParsed !== null && !Number.isNaN(runsParsed) && runsParsed >= 1 ? runsParsed : null,
    dischargeClarity: parseClarity(s.dischargeClarity) || null,
    waterLossM3: lossParsed !== null && !Number.isNaN(lossParsed) ? lossParsed : null,
  };
}

export function validateDesludging(
  f?: Partial<DesludgingFormState> | null,
  siteOrWell?: string | null,
): string | null {
  if (siteOrWell !== undefined) {
    const trimmed = (siteOrWell ?? '').trim();
    if (!trimmed) {
      return 'Select Pavia Plant (or a Pavia Floc Tank / Clarifier unit) for Desludging.';
    }
    if (!isDesludgingSite(trimmed)) {
      return 'Desludging can only be logged at Pavia Plant (Floc Tanks 1–3 or Clarifiers 1–2).';
    }
  }

  const s = { ...INITIAL_DESLUDGING_STATE, ...(f ?? {}) };
  const units = normalizeUnitsArray(s.units, siteOrWell);
  if (units.length === 0) {
    return 'Select at least one Floc Tank or Clarifier unit that was desludged.';
  }

  const runsParsed = parseOptInt(s.runsCount);
  if (runsParsed !== null && (Number.isNaN(runsParsed) || runsParsed < 1 || runsParsed > 50)) {
    return 'Desludge Runs / Cycles must be a whole number between 1 and 50.';
  }

  const lossParsed = parseOptNonNegNum(s.waterLossM3);
  if (lossParsed !== null && Number.isNaN(lossParsed)) {
    return 'Estimated Water Loss (m³) must be a non-negative number.';
  }

  return null;
}

export function extractDesludgingSummary(
  details: Record<string, unknown>,
  siteOrWell?: string | null,
): {
  units: DesludgingUnitId[];
  runsPerUnit: number;
  dischargeClarity: string | null;
  waterLossM3: number | null;
} {
  const units = normalizeUnitsArray(details.units, siteOrWell);
  const rawRuns = parseOptInt(details.runsCount);
  const runsPerUnit = rawRuns !== null && !Number.isNaN(rawRuns) && rawRuns >= 1 ? rawRuns : 1;
  const rawLoss = parseOptNonNegNum(details.waterLossM3);
  return {
    units,
    runsPerUnit,
    dischargeClarity: parseClarity(details.dischargeClarity) || null,
    waterLossM3: rawLoss !== null && !Number.isNaN(rawLoss) ? rawLoss : null,
  };
}

export function formatDesludgingUnitsShort(units: readonly unknown[]): string {
  const out: string[] = [];
  for (const raw of units) {
    const id = UNIT_SET.has(String(raw)) ? (String(raw) as DesludgingUnitId) : normalizeDesludgingUnit(raw);
    if (!id) continue;
    const short = UNIT_SHORT_BY_ID.get(id) ?? id;
    if (!out.includes(short)) out.push(short);
  }
  return out.join(', ');
}
