/**
 * Pure tab-resolution, deep-link, and filtering helpers for the unified /sites workspace.
 * Intentionally free of `@/` imports so Node's native test runner executes it directly.
 */

export type SitesTabId = 'directory' | 'locations' | 'gensets' | 'meters';

export type LocationStatusFilter = 'all' | 'active' | 'inactive';

export interface ManageableLocationLike {
  id: string;
  name: string;
  parent_id?: string | null;
  area_code?: string | null;
  site_type?: string | null;
  tank_type?: string | null;
  is_active?: boolean | null;
}

/**
 * Resolves the active `/sites` tab from query parameters, enforcing role access:
 * users without asset-management permission are always restricted to the Directory view.
 */
export function resolveSitesTab(
  rawTab: string | string[] | null | undefined,
  canManageLocations: boolean,
  canManageGensets: boolean,
  canManageMeters = false,
): SitesTabId {
  const value = Array.isArray(rawTab) ? rawTab[0] : rawTab;
  const normalized = (value ?? '').trim().toLowerCase();
  if (canManageMeters && normalized==='meters') return 'meters';
  if (canManageLocations && (normalized === 'locations' || normalized === 'sites')) return 'locations';
  if (canManageGensets && normalized === 'gensets') return 'gensets';
  return 'directory';
}

export function buildSitesTabHref(tab: SitesTabId): string {
  if (tab === 'meters') return '/sites?tab=meters';
  if (tab === 'locations') return '/sites?tab=locations';
  if (tab === 'gensets') return '/sites?tab=gensets';
  return '/sites';
}

/**
 * Filters master site rows in the Sites & Locations manager by search query
 * (matching site name, area code, site type, or parent facility name) and active status.
 */
export function filterManageableLocations<T extends ManageableLocationLike>(
  rows: readonly T[],
  query: string,
  statusFilter: LocationStatusFilter,
): T[] {
  const q = query.trim().toLowerCase();
  const nameById = new Map<string, string>();
  for (const r of rows) {
    nameById.set(r.id, r.name.toLowerCase());
  }

  return rows.filter((row) => {
    const isActive = row.is_active !== false;
    if (statusFilter === 'active' && !isActive) return false;
    if (statusFilter === 'inactive' && isActive) return false;
    if (!q) return true;

    if (row.name.toLowerCase().includes(q)) return true;
    if ((row.area_code ?? '').toLowerCase().includes(q)) return true;
    if ((row.site_type ?? '').toLowerCase().includes(q)) return true;
    if (row.parent_id && (nameById.get(row.parent_id) ?? '').includes(q)) return true;
    return false;
  });
}
