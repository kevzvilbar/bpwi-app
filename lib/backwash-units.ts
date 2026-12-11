import { isPaviaPlantSite } from './chemical-dosing.ts';
import { isWakeboardPlantSite, WAKEBOARD_FILTER_UNITS } from './site-topology.ts';

/** Multimedia filters at Pavia Plant. */
export const PAVIA_MMF_UNITS = ['MMF 1', 'MMF 2', 'MMF 3', 'MMF 4'] as const;

export interface BackwashUnitOptions {
  /** Short noun used in prompts: "MMF" or "Zeomedia filter". */
  noun: string;
  units: readonly string[];
}

/** Filter units that can be backwashed at a site, or null when the site has no per-unit tracking. */
export function backwashUnitOptionsForSite(site: string | null | undefined): BackwashUnitOptions | null {
  if (isPaviaPlantSite(site)) return { noun: 'MMF', units: PAVIA_MMF_UNITS };
  if (isWakeboardPlantSite(site)) return { noun: 'Zeomedia filter', units: WAKEBOARD_FILTER_UNITS };
  return null;
}

/** Canonical display name for one unit token: "mmf-2" -> "MMF 2", "zeo 3" -> "Zeomedia Filter 3". Unknown text is kept. */
function canonicalUnit(token: string): string {
  const t = token.trim().replace(/\s+/g, ' ');
  const mmf = /^mmf\s*[-_#]?\s*([1-4])$/i.exec(t);
  if (mmf) return `MMF ${mmf[1]}`;
  const zeo = /^zeo(?:media)?(?:\s*filter)?\s*[-_#]?\s*([1-4])$/i.exec(t);
  if (zeo) return `Zeomedia Filter ${zeo[1]}`;
  return t;
}

const KNOWN_ORDER: string[] = [...PAVIA_MMF_UNITS, ...WAKEBOARD_FILTER_UNITS];

/**
 * Reads the backwashed units from a stored value: the comma-separated `filterUnit` string, or a `filterUnits`
 * array. Legacy spellings ("MMF-1") are normalised; duplicates are removed; known units come first, in plant order.
 */
export function parseBackwashUnits(raw: unknown): string[] {
  const tokens = Array.isArray(raw)
    ? raw.map((x) => String(x ?? ''))
    : typeof raw === 'string'
      ? raw.split(/[,;/&]+|\band\b/i)
      : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const token of tokens) {
    const unit = canonicalUnit(token);
    if (unit && !seen.has(unit.toLowerCase())) {
      seen.add(unit.toLowerCase());
      out.push(unit);
    }
  }
  const rank = (u: string) => {
    const i = KNOWN_ORDER.indexOf(u);
    return i === -1 ? KNOWN_ORDER.length : i;
  };
  return out.sort((a, b) => rank(a) - rank(b));
}

/** Picks the populated unit field between `filterUnits` (new array) and `filterUnit` (legacy text). */
export function resolveRawBackwashUnits(filterUnits: unknown, filterUnit?: unknown): unknown {
  if (Array.isArray(filterUnits) && filterUnits.length > 0) return filterUnits;
  if (typeof filterUnits === 'string' && filterUnits.trim() !== '') return filterUnits;
  return filterUnit;
}

/**
 * Whether a Pavia Plant backwash entry counts as an MMF backwash (deducted from Pre-MMF).
 * Counts explicit MMF 1–4 selections, blank legacy entries, legacy entries where the site name
 * ("Pavia Plant") was stored in `filterUnit` before unit chips existed, and generic MMF / media /
 * sand filter labels; excludes explicit non-MMF units such as Bag Filter housings or Zeomedia filters.
 */
export function isPaviaMmfBackwash(filterUnits: unknown, filterUnit?: unknown): boolean {
  const units = parseBackwashUnits(resolveRawBackwashUnits(filterUnits, filterUnit));
  if (units.length === 0) return true;
  if (units.some((u) => (PAVIA_MMF_UNITS as readonly string[]).includes(u))) return true;
  return units.some(
    (u) => isPaviaPlantSite(u) || /\bmmf\b|\bmulti[-\s]?media\b|\bmedia\s*filter\b|\bsand\s*filter\b/i.test(u),
  );
}

/** Stored form of the selection: "MMF 1, MMF 3". */
export function serializeBackwashUnits(units: readonly string[]): string {
  return parseBackwashUnits([...units]).join(', ');
}

/** Whether a stored backwash value includes a given unit ("MMF 2"), tolerant of legacy spellings. */
export function backwashIncludesUnit(raw: unknown, unitName: string): boolean {
  const want = canonicalUnit(unitName).toLowerCase();
  return parseBackwashUnits(raw).some((u) => u.toLowerCase() === want);
}

/** Prompt shown when a plant backwash is submitted without choosing a unit; null when none is needed. */
export function validateBackwashUnits(site: string | null | undefined, rawFilterUnit: unknown): string | null {
  const options = backwashUnitOptionsForSite(site);
  if (!options) return null;
  const chosen = parseBackwashUnits(rawFilterUnit).filter((u) => options.units.includes(u));
  return chosen.length > 0 ? null : `Select which ${options.noun}(s) were backwashed.`;
}

/**
 * Checks whether a stored backwash unit label/array at Pavia Plant represents an MMF run
 * (for deducting backwash volume from Pre-MMF). Treats empty values and the legacy
 * `"Pavia Plant"` site fallback as MMF while excluding Bag Filter or Zeomedia units.
 */
export function isPaviaMmfBackwashUnits(raw: unknown): boolean {
  return isPaviaMmfBackwash(raw);
}
