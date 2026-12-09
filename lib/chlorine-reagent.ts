/**
 * Pure validation, parsing, and extraction helpers for Chlorine DPD Reagent
 * (`CHLORINE_REAGENT`) tracking and strict reagent-before-ppm enforcement across
 * water quality checks (`water_sampling`, `pump_monitoring`, `chlorine_refill`,
 * and `tank_cleaning`).
 *
 * Policy: Operators cannot record a Free Cl₂ / chlorine residual (ppm / mg/L)
 * reading unless at least 1 Chlorine DPD Reagent sachet/pc was consumed to test it.
 *
 * Intentionally free of `@/` path-alias imports so `node --test` loads it directly.
 */

export const CHLORINE_REAGENT_ITEM_CODE = 'CHLORINE_REAGENT';
export const MAX_REAGENT_SACHETS_PER_LOG = 100;

export const CHLORINE_REAGENT_LOCK_HINT =
  'Enter DPD reagent sachets used (≥ 1) to unlock Free Cl₂ (ppm / mg/L) input — automatically deducts from Chlorine DPD Reagent inventory.';

/**
 * Parses a reagent sachet count input.
 * - Returns `null` when empty / unset.
 * - Returns a non-negative integer (`0..MAX_REAGENT_SACHETS_PER_LOG`) when valid.
 * - Returns `Number.NaN` when invalid (negative, decimal, non-numeric, or above cap).
 */
export function parseReagentSachets(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || !Number.isInteger(raw) || raw < 0 || raw > MAX_REAGENT_SACHETS_PER_LOG) {
      return Number.NaN;
    }
    return raw;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    if (!/^\d+$/.test(trimmed)) return Number.NaN;
    const n = Number(trimmed);
    if (!Number.isSafeInteger(n) || n < 0 || n > MAX_REAGENT_SACHETS_PER_LOG) {
      return Number.NaN;
    }
    return n;
  }
  return Number.NaN;
}

/** True strictly when a whole number >= 1 of DPD reagent sachets was entered. */
export function hasReagentUsed(raw: unknown): boolean {
  const n = parseReagentSachets(raw);
  return n !== null && Number.isFinite(n) && n >= 1;
}

function hasTextValue(raw: unknown): boolean {
  if (raw === null || raw === undefined) return false;
  if (typeof raw === 'number') return Number.isFinite(raw);
  if (typeof raw === 'string') return raw.trim().length > 0;
  return false;
}

function parseNonNegResidual(raw: unknown): number | null {
  if (!hasTextValue(raw)) return null;
  const n = typeof raw === 'number' ? raw : Number(String(raw).trim());
  return Number.isFinite(n) && n >= 0 ? n : Number.NaN;
}

/**
 * Validates a single chlorine residual (mg/L / ppm) reading paired with
 * `chlorineReagentSachets`. Returns an error string or `null` when valid.
 */
export function validateChlorineResidualWithReagent(input: {
  chlorineResidual: unknown;
  reagentSachets: unknown;
  readingLabel?: string;
}): string | null {
  const label = input.readingLabel ?? 'Chlorine residual (ppm / mg/L)';
  const sachets = parseReagentSachets(input.reagentSachets);
  if (sachets !== null && Number.isNaN(sachets)) {
    return `Chlorine DPD reagent sachets used must be a whole number from 0 to ${MAX_REAGENT_SACHETS_PER_LOG}.`;
  }

  const hasReading = hasTextValue(input.chlorineResidual);
  if (hasReading) {
    const readingNum = parseNonNegResidual(input.chlorineResidual);
    if (readingNum !== null && Number.isNaN(readingNum)) {
      return `${label} must be a number of 0 or more.`;
    }
    if (!sachets || sachets < 1) {
      return `Enter Chlorine DPD Reagent sachets used (at least 1 pc) before recording ${label}.`;
    }
  }
  return null;
}

/**
 * Validates Pre-Cleaning and Post-Cleaning Free Cl₂ residual measurements in
 * `tank_cleaning`. Note: `chlorineDisinfection` is the target disinfection
 * dosing concentration (e.g. 50 ppm) and is intentionally NOT gated on DPD
 * residual reagent sachets.
 */
export function validateTankCleaningChlorineReagents(input: {
  chlorinePre: unknown;
  chlorinePost: unknown;
  reagentSachets: unknown;
}): string | null {
  const sachets = parseReagentSachets(input.reagentSachets);
  if (sachets !== null && Number.isNaN(sachets)) {
    return `Chlorine DPD reagent sachets used must be a whole number from 0 to ${MAX_REAGENT_SACHETS_PER_LOG}.`;
  }

  const hasPre = hasTextValue(input.chlorinePre);
  const hasPost = hasTextValue(input.chlorinePost);
  const testedCount = (hasPre ? 1 : 0) + (hasPost ? 1 : 0);

  if (testedCount > 0) {
    if (hasPre) {
      const preNum = parseNonNegResidual(input.chlorinePre);
      if (preNum !== null && Number.isNaN(preNum)) {
        return 'Pre-cleaning Free Cl₂ (mg/L) must be a number of 0 or more.';
      }
    }
    if (hasPost) {
      const postNum = parseNonNegResidual(input.chlorinePost);
      if (postNum !== null && Number.isNaN(postNum)) {
        return 'Post-cleaning Free Cl₂ (mg/L) must be a number of 0 or more.';
      }
    }
    if (!sachets || sachets < 1) {
      return 'Enter Chlorine DPD Reagent sachets used (at least 1 pc) before recording Pre/Post Free Cl₂ readings.';
    }
  }
  return null;
}

/**
 * Extracts positive whole-number Chlorine DPD Reagent sachets consumed from
 * an activity `details` JSON object (supports top-level `chlorineReagentSachets`
 * or nested `tankCleaning.chlorineReagentSachets`).
 */
export function extractChlorineReagentSachets(
  details: Record<string, unknown> | null | undefined,
): number {
  if (!details || typeof details !== 'object') return 0;
  const top = parseReagentSachets(details.chlorineReagentSachets);
  if (top !== null && Number.isFinite(top) && top > 0) return top;
  const tc = details.tankCleaning;
  if (tc && typeof tc === 'object' && !Array.isArray(tc)) {
    const nested = parseReagentSachets((tc as Record<string, unknown>).chlorineReagentSachets);
    if (nested !== null && Number.isFinite(nested) && nested > 0) return nested;
  }
  return 0;
}
