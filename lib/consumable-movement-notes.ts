/**
 * Pure formatting helpers for auto-synced consumable movement notes.
 *
 * Mirrors the PostgreSQL note builders in `supabase/migrations/089_consumable_movement_notes.sql`
 * and provides a graceful UI display normalizer (`formatConsumableNoteDisplay`) so legacy rows
 * that still contain the redundant `"Auto from ..."` prefix render cleanly even before migration
 * 089 has been applied.
 *
 * Intentionally free of `@/` imports so `node --test` executes it directly.
 */

export function formatConsumableQtyText(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '';
  const rounded = Math.round(val * 1000) / 1000;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(3).replace(/\.?0+$/, '');
}

function normSite(raw: string | null | undefined): string {
  return (raw ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

function trimOrNull(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim();
  return s.length > 0 ? s : null;
}

function parsePositiveNum(raw: unknown): number | null {
  const s = trimOrNull(raw);
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function joinParts(parts: Array<string | null | undefined>): string {
  return parts.filter((p): p is string => Boolean(p && p.trim())).join(' · ');
}

export function formatBagFilterHousingLabel(details: Record<string, unknown> | null | undefined): string | null {
  if (!details || typeof details !== 'object') return null;
  let housingsText: string | null = null;
  if (Array.isArray(details.housings)) {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of details.housings) {
      if (typeof item !== 'string') continue;
      const clean = item.trim().toUpperCase();
      if (!clean || seen.has(clean)) continue;
      seen.add(clean);
      out.push(clean);
    }
    if (out.length > 0) housingsText = out.join(', ');
  }
  const housingNote = trimOrNull(details.housingNote);
  const combined = joinParts([housingsText, housingNote]);
  return combined || null;
}

export function buildBagFilterMovementNote(input: {
  kind: 'new_installed' | 'washed_installed' | 'washed_restocked';
  micron: string;
  newCount: number;
  washedCount: number;
  washedReturnedCount: number;
  details?: Record<string, unknown> | null;
}): string {
  const loc = formatBagFilterHousingLabel(input.details);
  if (input.kind === 'washed_restocked') {
    const title = joinParts(['Bag Filter Washing', loc]);
    return `${title} (${input.micron} µm · +${input.washedReturnedCount} restocked)`;
  }

  const title = joinParts(['Bag Filter Replacement', loc]);
  const countParts: string[] = [];
  if (input.kind === 'washed_installed') {
    countParts.push(`${input.washedCount} washed`);
    if (input.newCount > 0) countParts.push(`${input.newCount} new`);
  } else {
    countParts.push(`${input.newCount} new`);
    if (input.washedCount > 0) countParts.push(`${input.washedCount} washed`);
  }
  return `${title} (${input.micron} µm · ${countParts.join(', ')})`;
}

export function buildChlorineRefillMovementNote(input: {
  details?: Record<string, unknown> | null;
  siteOrWell?: string | null;
  resolvedSite?: string | null;
}): string {
  const d = input.details ?? {};
  const method = (trimOrNull(d.dosingMethod) ?? '').toLowerCase();
  const directTarget = trimOrNull(d.directTarget);
  const reason = trimOrNull(d.manualDosingReason);
  const point = (trimOrNull(d.chlorinationPoint) ?? '').toLowerCase();
  const unit = trimOrNull(d.amountUnit) ?? 'kg';
  const rawQty = parsePositiveNum(d.rawAmountAdded);
  const prodQty = parsePositiveNum(d.productAmountAdded);

  let subsite = trimOrNull(input.siteOrWell);
  if (subsite && input.resolvedSite && normSite(subsite) === normSite(input.resolvedSite)) {
    subsite = null;
  }

  if (method === 'direct_manual') {
    return joinParts(['Direct Chlorination', directTarget ?? subsite, reason]);
  }
  if (point === 'both') {
    if (rawQty !== null && prodQty !== null) {
      const split = `Raw: ${formatConsumableQtyText(rawQty)} ${unit}, Product: ${formatConsumableQtyText(prodQty)} ${unit}`;
      return joinParts(['Chlorine Refill', `Raw & Product (${split})`, subsite]);
    }
    return joinParts(['Chlorine Refill', 'Raw & Product', subsite]);
  }
  if (point === 'raw_water') {
    return joinParts(['Chlorine Refill', 'Raw Water', subsite]);
  }
  if (point === 'product_water') {
    return joinParts(['Chlorine Refill', 'Product Water', subsite]);
  }
  return joinParts(['Chlorine Refill', subsite ?? 'Dosing Drum']);
}

export function buildChemicalDosingMovementNote(input: {
  code: 'PAC' | 'POLYMER_CATIONIC';
  rawAmount?: number | null;
  rawUnit?: string | null;
  kg: number;
}): string {
  const label = input.code === 'POLYMER_CATIONIC' ? 'Polymer Dosing' : 'PAC Dosing';
  const unit = (input.rawUnit ?? '').trim().toLowerCase();
  if (input.rawAmount !== null && input.rawAmount !== undefined && input.rawAmount > 0) {
    const qtyText = formatConsumableQtyText(input.rawAmount);
    if (unit === 'sack' || unit === 'sacks' || unit === 'bag' || unit === 'bags') {
      return `${label} · ${qtyText} ${input.rawAmount === 1 ? 'sack' : 'sacks'}`;
    }
    if (input.code === 'POLYMER_CATIONIC' && (unit === 'g' || unit === 'gram' || unit === 'grams' || unit === 'gm')) {
      return `${label} · ${qtyText} g`;
    }
  }
  return `${label} · ${formatConsumableQtyText(input.kg)} kg`;
}

export function buildChlorineReagentMovementNote(input: {
  activityType: string;
  details?: Record<string, unknown> | null;
  siteOrWell?: string | null;
  resolvedSite?: string | null;
}): string {
  const d = input.details ?? {};
  let subsite = trimOrNull(input.siteOrWell);
  if (subsite && input.resolvedSite && normSite(subsite) === normSite(input.resolvedSite)) {
    subsite = null;
  }
  let samplePoint = trimOrNull(d.samplePoint);
  if (samplePoint && input.resolvedSite && normSite(samplePoint) === normSite(input.resolvedSite)) {
    samplePoint = null;
  }
  const cl2 = trimOrNull(d.chlorineResidual);
  const tc =
    d.tankCleaning && typeof d.tankCleaning === 'object' && !Array.isArray(d.tankCleaning)
      ? (d.tankCleaning as Record<string, unknown>)
      : {};
  const tankId = trimOrNull(tc.tankId);
  const cl2Pre = trimOrNull(tc.chlorinePre);
  const cl2Post = trimOrNull(tc.chlorinePost);
  const point = (trimOrNull(d.chlorinationPoint) ?? '').toLowerCase();
  const method = (trimOrNull(d.dosingMethod) ?? '').toLowerCase();

  let source: string;
  let context: string | null = null;
  let reading: string | null = null;

  switch (input.activityType) {
    case 'water_sampling':
      source = 'Water Sampling';
      context = samplePoint ?? subsite;
      if (cl2) reading = `Cl₂: ${cl2} mg/L`;
      break;
    case 'pump_monitoring':
      source = 'Pump Monitoring';
      context = subsite;
      if (cl2) reading = `Cl₂: ${cl2} mg/L`;
      break;
    case 'chlorine_refill':
      source = method === 'direct_manual' ? 'Direct Chlorination' : 'Chlorine Refill';
      context =
        method === 'direct_manual'
          ? trimOrNull(d.directTarget)
          : point === 'raw_water'
            ? 'Raw Water'
            : point === 'product_water'
              ? 'Product Water'
              : point === 'both'
                ? 'Raw & Product'
                : subsite;
      if (cl2) reading = `Cl₂: ${cl2} mg/L`;
      break;
    case 'tank_cleaning':
      source = 'Tank Cleaning';
      context = tankId ?? subsite;
      if (cl2Pre && cl2Post) reading = `Pre: ${cl2Pre}, Post: ${cl2Post} mg/L`;
      else if (cl2Post) reading = `Post Cl₂: ${cl2Post} mg/L`;
      else if (cl2Pre) reading = `Pre Cl₂: ${cl2Pre} mg/L`;
      break;
    default:
      source = 'Chlorine Residual Check';
      context = subsite;
      if (cl2) reading = `Cl₂: ${cl2} mg/L`;
      break;
  }

  const base = joinParts(['DPD Test', source, context]);
  return reading ? `${base} (${reading})` : base;
}

const TRANSFER_PACK_LABELS: Record<string, string> = {
  drum_45kg: '45 kg drum',
  drum_50kg: '50 kg drum',
  pail_25kg: '25 kg pail',
  carboy_20l: '20 L carboy',
  drum_200l: '200 L drum',
  box_100: '100-pc box',
  sack_25kg: '25 kg sack',
};

export function formatTransferPackLabel(
  rawQty: number | null | undefined,
  packUnit: string | null | undefined,
  packFactor: number | null | undefined,
): string | null {
  if (!rawQty || !packUnit || !packFactor || packFactor <= 1) return null;
  const label = TRANSFER_PACK_LABELS[packUnit] ?? packUnit.replace(/_/g, ' ');
  return `${formatConsumableQtyText(rawQty)} × ${label}`;
}

/**
 * Strips the legacy redundant `"Auto from "` prefix (and trailing `" log"`) when displaying
 * pre-migration 089 movement rows in the UI, while leaving upgraded and manual notes untouched.
 */
export function formatConsumableNoteDisplay(notes: string | null | undefined): string | null {
  const trimmed = (notes ?? '').trim();
  if (!trimmed) return null;
  if (!/^Auto from /i.test(trimmed)) return trimmed;

  const rest = trimmed.replace(/^Auto from\s+/i, '').trim();
  if (/^Stock Transfer to /i.test(rest)) {
    return rest.replace(/^Stock Transfer to\s+/i, 'Transfer → ');
  }
  if (/^Stock Transfer from /i.test(rest)) {
    return rest.replace(/^Stock Transfer from\s+/i, 'Transfer ← ');
  }
  if (/^Chlorine Residual Quality Check$/i.test(rest)) {
    return 'DPD Test · Chlorine Residual Check';
  }
  const legacyBf = rest.match(
    /^Bag Filter Replacement \((\d+)\s*um,\s*New:\s*(\d+),\s*Washed(?:\s+Installed)?:\s*(\d+)(?:,\s*Washed Restocked:\s*(\d+))?\)$/i,
  );
  if (legacyBf) {
    const [, micron, newStr, washedStr] = legacyBf;
    const newCnt = Number(newStr);
    const washedCnt = Number(washedStr);
    const parts: string[] = [];
    if (newCnt > 0) parts.push(`${newCnt} new`);
    if (washedCnt > 0) parts.push(`${washedCnt} washed`);
    if (parts.length > 0) return `Bag Filter Replacement (${micron} µm · ${parts.join(', ')})`;
  }
  const legacyBfWashedOnly = rest.match(/^Bag Filter Replacement \((\d+)\s*um,\s*Washed Installed:\s*(\d+)\)$/i);
  if (legacyBfWashedOnly) {
    return `Bag Filter Replacement (${legacyBfWashedOnly[1]} µm · ${legacyBfWashedOnly[2]} washed)`;
  }
  const legacyBfWash = rest.match(/^Bag Filter Washing \((\d+)\s*um,\s*\+(\d+)\s*washed & restocked\)$/i);
  if (legacyBfWash) {
    return `Bag Filter Washing (${legacyBfWash[1]} µm · +${legacyBfWash[2]} restocked)`;
  }
  return rest.replace(/\s+log$/i, '');
}
