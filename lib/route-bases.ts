/**
 * Pure multi-base starting point resolution, operator-group reassignment, and
 * table-missing detection for Route Footprints (`route_bases`).
 *
 * Intentionally free of `@/` path-alias imports so `node --test` executes it directly.
 */

import { isValidCoordinate, type BaseHqConfig } from './route-footprints.ts';

export interface RouteBaseRow {
  id: string;
  name: string;
  lat: number;
  lng: number;
  is_default: boolean;
  operator_ids: string[];
  sort_order: number;
}

export type BaseMatchKind = 'override' | 'assigned' | 'default' | 'local_fallback' | 'none';

export interface ResolvedOperatorBase {
  base: BaseHqConfig | null;
  matchedBaseId: string | null;
  matchKind: BaseMatchKind;
}

function toBaseHqConfig(row: RouteBaseRow): BaseHqConfig {
  return {
    enabled: true,
    label: row.name.trim() || 'Base HQ',
    lat: row.lat,
    lng: row.lng,
  };
}

function sortBases(bases: readonly RouteBaseRow[]): RouteBaseRow[] {
  return bases
    .slice()
    .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));
}

/**
 * Resolves the effective round-trip starting/return base for an operator:
 * 1. Explicit disabled (`enabled === false` or `overrideBaseId === 'none'`) -> none
 * 2. Explicit base override (`overrideBaseId`) -> override
 * 3. Assigned operator group base (`operator_ids.includes(operatorId)`) -> assigned
 * 4. Organization default base (`is_default === true`) -> default
 * 5. Local browser fallback (`fallbackBase`, when DB bases are not yet configured) -> local_fallback
 */
export function resolveOperatorBase(
  operatorId: string | null | undefined,
  bases: readonly RouteBaseRow[],
  opts?: {
    enabled?: boolean;
    overrideBaseId?: string | null;
    fallbackBase?: BaseHqConfig | null;
  },
): ResolvedOperatorBase {
  if (opts?.enabled === false || opts?.overrideBaseId === 'none') {
    return { base: null, matchedBaseId: null, matchKind: 'none' };
  }

  const validBases = sortBases(bases).filter((b) => isValidCoordinate(b.lat, b.lng));

  const overrideId = opts?.overrideBaseId?.trim();
  if (overrideId && overrideId !== 'auto') {
    const overrideMatch = validBases.find((b) => b.id === overrideId);
    if (overrideMatch) {
      return {
        base: toBaseHqConfig(overrideMatch),
        matchedBaseId: overrideMatch.id,
        matchKind: 'override',
      };
    }
  }

  if (operatorId) {
    const assigned = validBases.find((b) => (b.operator_ids ?? []).includes(operatorId));
    if (assigned) {
      return {
        base: toBaseHqConfig(assigned),
        matchedBaseId: assigned.id,
        matchKind: 'assigned',
      };
    }
  }

  const defaultBase = validBases.find((b) => b.is_default);
  if (defaultBase) {
    return {
      base: toBaseHqConfig(defaultBase),
      matchedBaseId: defaultBase.id,
      matchKind: 'default',
    };
  }

  if (opts?.fallbackBase?.enabled && isValidCoordinate(opts.fallbackBase.lat, opts.fallbackBase.lng)) {
    return {
      base: opts.fallbackBase,
      matchedBaseId: null,
      matchKind: 'local_fallback',
    };
  }

  return { base: null, matchedBaseId: null, matchKind: 'none' };
}

/**
 * Ensures each operator belongs to at most one starting base by removing any newly
 * assigned operator IDs from other bases before saving `targetBaseId`.
 */
export function computeBaseOperatorReassignments(
  bases: readonly RouteBaseRow[],
  targetBaseId: string | null,
  nextOperatorIds: readonly string[],
): {
  targetOperatorIds: string[];
  updatedOthers: Array<{ id: string; operator_ids: string[] }>;
} {
  const seen = new Set<string>();
  const targetOperatorIds: string[] = [];
  for (const rawId of nextOperatorIds) {
    const id = rawId.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    targetOperatorIds.push(id);
  }

  const updatedOthers: Array<{ id: string; operator_ids: string[] }> = [];
  for (const base of bases) {
    if (targetBaseId && base.id === targetBaseId) continue;
    const prevIds = base.operator_ids ?? [];
    const filtered = prevIds.filter((id) => !seen.has(id));
    if (filtered.length !== prevIds.length) {
      updatedOthers.push({ id: base.id, operator_ids: filtered });
    }
  }

  return { targetOperatorIds, updatedOthers };
}

export function isMissingRouteBasesTableError(
  err: { code?: string; message?: string } | null | undefined,
): boolean {
  if (!err) return false;
  if (err.code === '42P01' || err.code === 'PGRST205') return true;
  const msg = err.message ?? '';
  return /route_bases.*does not exist|could not find the table.*route_bases/i.test(msg);
}
