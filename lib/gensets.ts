/**
 * Pure genset registry helpers, facility-root capacity & hostability checks,
 * and PM task Control # auto-tagging.
 *
 * Uses zero `@/` imports so Node's native test runner executes it directly.
 */

import { resolveSiteMetadata, type SiteCatalogEntry } from './site-topology.ts';

export type GensetStatus = 'active' | 'standby_yard' | 'under_repair' | 'retired';

export interface GensetRow {
  id: string;
  control_no: string;
  brand_model: string | null;
  kva_rating: string | null;
  fuel_type: string;
  status: GensetStatus;
  current_location: string | null;
  location_id?: string | null;
  assigned_at?: string | null;
  notes: string | null;
}

export interface GensetAssignmentRow {
  id: string;
  genset_id: string;
  location_id: string | null;
  location_name: string | null;
  status: GensetStatus;
  effective_from: string;
  effective_to: string | null;
  reason: string | null;
  assigned_by: string | null;
  created_at: string;
}

export const GENSET_EVENT_ACTIVITY_TYPES: ReadonlySet<string> = new Set([
  'genset_monitoring',
  'genset_fuel_refill',
]);

export interface GensetTransferRow {
  id: string;
  genset_id: string;
  from_location: string | null;
  to_location: string | null;
  from_status?: GensetStatus | null;
  to_status?: GensetStatus | null;
  reason: string | null;
  moved_by: string | null;
  moved_at: string;
}

export type GensetHostLocation = SiteCatalogEntry & {
  max_active_gensets?: number | null;
};

export interface GensetFacilityRootInfo {
  rootName: string;
  rootSiteType: string;
  matchedSiteType: string;
  maxActiveGensets: number;
  hostable: boolean;
  isActive: boolean;
}

export const GENSET_STATUS_LABELS: Record<GensetStatus, string> = {
  active: 'Active on site',
  standby_yard: 'Standby / Yard',
  under_repair: 'Under repair',
  retired: 'Retired',
};

const NON_HOSTABLE_SITE_TYPES = new Set<string>(['zone', 'bulk_meter', 'sedimentation']);

export function normalizeGensetKey(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function formatGensetTag(
  g: Pick<GensetRow, 'control_no' | 'kva_rating' | 'brand_model'>,
): string {
  const ctrl = g.control_no.trim();
  const kva = (g.kva_rating ?? '').trim();
  if (kva) return `${ctrl} (${kva})`;
  return ctrl;
}

export function defaultMaxActiveGensets(loc: GensetHostLocation): number {
  if (typeof loc.max_active_gensets === 'number' && Number.isFinite(loc.max_active_gensets)) {
    return Math.max(0, Math.floor(loc.max_active_gensets));
  }
  const meta = resolveSiteMetadata(loc);
  if (NON_HOSTABLE_SITE_TYPES.has(meta.siteType)) return 0;
  if (normalizeGensetKey(loc.name) === 'pavia plant') return 2;
  return 1;
}

export function isGensetHostableLocation(loc: GensetHostLocation): boolean {
  const meta = resolveSiteMetadata(loc);
  if (!meta.isActive) return false;
  if (NON_HOSTABLE_SITE_TYPES.has(meta.siteType)) return false;
  return defaultMaxActiveGensets(loc) > 0;
}

/**
 * Resolves a site name up its `parent_id` chain (within `catalog`) to the top-level
 * facility root that owns active genset capacity. Falls back safely for legacy text sites.
 */
export function resolveGensetFacilityRoot(
  locationName: string | null | undefined,
  catalog?: readonly GensetHostLocation[],
): GensetFacilityRootInfo {
  const cleaned = (locationName ?? '').trim().replace(/\s+/g, ' ');
  if (!cleaned) {
    return {
      rootName: '',
      rootSiteType: 'other',
      matchedSiteType: 'other',
      maxActiveGensets: 0,
      hostable: false,
      isActive: true,
    };
  }

  if (!catalog || catalog.length === 0) {
    return {
      rootName: cleaned,
      rootSiteType: 'other',
      matchedSiteType: 'other',
      maxActiveGensets: 1,
      hostable: true,
      isActive: true,
    };
  }

  const key = normalizeGensetKey(cleaned);
  const byId = new Map<string, GensetHostLocation>();
  const byKey = new Map<string, GensetHostLocation>();
  for (const item of catalog) {
    if (item.id) byId.set(item.id, item);
    const k = normalizeGensetKey(item.name);
    if (k && !byKey.has(k)) byKey.set(k, item);
  }

  const matched = byKey.get(key);
  if (!matched) {
    return {
      rootName: cleaned,
      rootSiteType: 'other',
      matchedSiteType: 'other',
      maxActiveGensets: 1,
      hostable: true,
      isActive: true,
    };
  }

  const matchedMeta = resolveSiteMetadata(matched);
  let root = matched;
  let hops = 0;
  while (root.parent_id && hops < 10) {
    const up = byId.get(root.parent_id);
    if (!up) break;
    root = up;
    hops += 1;
  }

  const rootMeta = resolveSiteMetadata(root);
  const maxActiveGensets = defaultMaxActiveGensets(root);
  const hostable =
    matchedMeta.isActive &&
    !NON_HOSTABLE_SITE_TYPES.has(matchedMeta.siteType) &&
    !NON_HOSTABLE_SITE_TYPES.has(rootMeta.siteType) &&
    maxActiveGensets > 0;

  return {
    rootName: root.name.trim().replace(/\s+/g, ' '),
    rootSiteType: rootMeta.siteType,
    matchedSiteType: matchedMeta.siteType,
    maxActiveGensets,
    hostable,
    isActive: matchedMeta.isActive,
  };
}

export function findActiveGensetsAtFacilityRoot(
  gensets: GensetRow[],
  locationName: string | null | undefined,
  catalog?: readonly GensetHostLocation[],
  excludeId?: string,
): GensetRow[] {
  const target = resolveGensetFacilityRoot(locationName, catalog);
  const targetRootKey = normalizeGensetKey(target.rootName);
  if (!targetRootKey) return [];

  return gensets.filter((g) => {
    if (g.id === excludeId || g.status !== 'active' || !g.current_location) return false;
    const gRoot = resolveGensetFacilityRoot(g.current_location, catalog);
    return normalizeGensetKey(gRoot.rootName) === targetRootKey;
  });
}

export function findActiveGensetAtLocation(
  gensets: GensetRow[],
  locationName: string | null | undefined,
  excludeId?: string,
  catalog?: readonly GensetHostLocation[],
): GensetRow | null {
  return findActiveGensetsAtFacilityRoot(gensets, locationName, catalog, excludeId)[0] ?? null;
}

export function canAssignGensetToLocation(
  gensets: GensetRow[],
  targetLocation: string | null | undefined,
  status: GensetStatus,
  excludeId?: string,
  catalog?: readonly GensetHostLocation[],
): { ok: true } | { ok: false; occupiedBy?: GensetRow; error: string } {
  if (status !== 'active') return { ok: true };
  const cleaned = (targetLocation ?? '').trim().replace(/\s+/g, ' ');
  if (!cleaned) {
    return {
      ok: false,
      error: 'Active gensets must be assigned to a host site.',
    };
  }

  const root = resolveGensetFacilityRoot(cleaned, catalog);
  if (catalog && catalog.length > 0) {
    if (!root.isActive) {
      return {
        ok: false,
        error: `"${cleaned}" is inactive and cannot host an active genset.`,
      };
    }
    if (!root.hostable) {
      return {
        ok: false,
        error: `"${cleaned}" cannot host a genset (pick a plant, well, pumphouse, or tank).`,
      };
    }
  }

  const activeAtRoot = findActiveGensetsAtFacilityRoot(gensets, cleaned, catalog, excludeId);
  if (activeAtRoot.length < root.maxActiveGensets) return { ok: true };

  const occupiedBy = activeAtRoot[0];
  const scopeLabel = root.rootName || cleaned;
  return {
    ok: false,
    occupiedBy,
    error:
      root.maxActiveGensets === 1 && occupiedBy
        ? `"${scopeLabel}" already has active genset ${occupiedBy.control_no}. Move or set ${occupiedBy.control_no} to Yard/Repair first.`
        : `"${scopeLabel}" already has ${activeAtRoot.length}/${root.maxActiveGensets} active gensets (${activeAtRoot.map((g) => g.control_no).join(', ')}).`,
  };
}

export function resolveTaskAssetForLocations(
  activityType: string,
  locations: string[],
  gensets: GensetRow[],
  manualAsset: string,
): string | null {
  const manual = manualAsset.trim();
  if (manual) return manual;
  if (activityType !== 'GENSET' || locations.length === 0) return null;

  const seenIds = new Set<string>();
  const tags: string[] = [];
  for (const loc of locations) {
    const g = findActiveGensetAtLocation(gensets, loc);
    if (g && !seenIds.has(g.id)) {
      seenIds.add(g.id);
      tags.push(formatGensetTag(g));
    }
  }
  return tags.length > 0 ? tags.join(', ') : null;
}

export function isMissingGensetsTableError(
  err: { code?: string; message?: string } | null | undefined,
): boolean {
  if (!err) return false;
  if (err.code === '42P01' || err.code === 'PGRST205') return true;
  const msg = err.message ?? '';
  return /gensets.*does not exist|could not find the table.*gensets/i.test(msg);
}

export function isMissingGensetAssignmentsTableError(
  err: { code?: string; message?: string } | null | undefined,
): boolean {
  if (!err) return false;
  if (err.code === '42P01' || err.code === 'PGRST205') return true;
  const msg = err.message ?? '';
  return /genset_assignments.*does not exist|could not find the table.*genset_assignments/i.test(msg);
}

export function isMissingWave2ColumnError(
  err: { code?: string; message?: string } | null | undefined,
): boolean {
  if (!err) return false;
  if (err.code === '42703' || err.code === 'PGRST204') return true;
  const msg = err.message ?? '';
  return /(?:location_id|genset_id|genset_assigned_at|completed_genset_id|completed_genset_assigned_at).*(?:does not exist|schema cache)/i.test(msg);
}
