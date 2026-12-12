/**
 * Pure per-well / site detail helpers: URL routing, site matching, photo extraction,
 * and cross-module summary aggregation for `/sites` and `/sites/[site]`.
 *
 * Uses zero `@/` imports so Node's native test runner executes it directly.
 */

import { normalizeLocationKey } from './pm-locations.ts';
import type { SiteInventorySummary } from './inventory.ts';
import {
  NETWORK_GROUPS,
  SERVICE_AREAS,
  resolveSiteMetadata,
  type NetworkGroup,
  type RealServiceAreaCode,
  type SiteType,
  type TankType,
} from './site-topology.ts';

export interface SitePhotoEntry {
  id: string;
  activityId: string;
  activityType: string;
  activityDate: string;
  timestamp: string;
  url: string;
  storagePath?: string | null;
  caption?: string | null;
}

export interface SiteCatalogInput {
  id?: string | null;
  name: string;
  parent_id?: string | null;
  stationCode?: string | null;
  area_code?: string | null;
  site_type?: string | null;
  tank_type?: string | null;
  network_group?: string | null;
  inventory_site_name?: string | null;
  is_active?: boolean | null;
  notes?: string | null;
}

export interface SiteDirectoryEntry {
  id: string | null;
  parentId: string | null;
  parentName: string | null;
  siteName: string;
  siteKey: string;
  /** Strictly BPWI service area code (`BAR`, `PRR`, `PR2`, `DHP`, `LEG`), or null for plants/unassigned. */
  serviceAreaCode: RealServiceAreaCode | null;
  /** Roster station duty code only if explicitly tagged from station settings, kept separate from serviceAreaCode. */
  stationCode: string | null;
  siteType: SiteType;
  tankType: TankType;
  networkGroup: NetworkGroup | null;
  inventorySiteName: string | null;
  isActive: boolean;
  notes: string | null;
  sortOrder: number;
  activityCount: number;
  photoCount: number;
  openPmCount: number;
  overduePmCount: number;
  stockCount: number;
  lowStockCount: number;
  outStockCount: number;
  discrepancyCount: number;
  lastActivityDate: string | null;
  children: SiteDirectoryEntry[];
}

export interface GroupedSiteArea {
  code: RealServiceAreaCode;
  name: string;
  subUnitLabel: 'Phase' | 'Village' | 'Site';
  networkGroup: NetworkGroup;
  facilities: SiteDirectoryEntry[];
  zones: SiteDirectoryEntry[];
}

export interface GroupedSiteNetwork {
  id: NetworkGroup;
  label: string;
  subtitle: string;
  areas: GroupedSiteArea[];
}

export interface GroupedSiteDirectory {
  plants: SiteDirectoryEntry[];
  networks: GroupedSiteNetwork[];
  unassigned: SiteDirectoryEntry[];
}

export function siteHref(siteName: string): string {
  return `/sites/${encodeURIComponent(siteName.trim())}`;
}

export type SiteDetailTabId = 'overview' | 'activities' | 'stock' | 'maintenance' | 'photos' | 'pump-frequency';

const SITE_DETAIL_TAB_IDS: readonly SiteDetailTabId[] = ['overview', 'activities', 'stock', 'maintenance', 'photos', 'pump-frequency'];

/** Tab for `?tab=` on /sites/[site]. Unknown values fall back to Overview; the pump tab only exists for VFD sites. */
export function resolveSiteDetailTab(
  raw: string | string[] | null | undefined,
  hasPumpFrequency: boolean,
): SiteDetailTabId {
  const value = (Array.isArray(raw) ? raw[0] : raw)?.trim().toLowerCase() ?? '';
  const tab = SITE_DETAIL_TAB_IDS.find((t) => t === value);
  if (!tab || (tab === 'pump-frequency' && !hasPumpFrequency)) return 'overview';
  return tab;
}

/** Link straight to one tab of a site page (Overview is the bare site URL). */
export function siteTabHref(siteName: string, tab: SiteDetailTabId): string {
  return tab === 'overview' ? siteHref(siteName) : `${siteHref(siteName)}?tab=${tab}`;
}

export function buildSiteDetailTabs(
  counts: { activities: number; stock: number; pm: number; photos: number },
  hasPumpFrequency: boolean,
): { id: SiteDetailTabId; label: string }[] {
  return [
    { id: 'overview', label: 'Overview' },
    { id: 'activities', label: `Activities (${counts.activities})` },
    { id: 'stock', label: `Stock (${counts.stock})` },
    { id: 'maintenance', label: `PM (${counts.pm})` },
    { id: 'photos', label: `Photos (${counts.photos})` },
    ...(hasPumpFrequency ? [{ id: 'pump-frequency' as const, label: 'Pump frequency' }] : []),
  ];
}

export function decodeSiteParam(raw: string | undefined | null): string {
  if (!raw) return '';
  try {
    return decodeURIComponent(raw).trim();
  } catch {
    return raw.trim();
  }
}

export function matchesSiteName(
  candidate: string | null | undefined,
  targetSiteName: string,
): boolean {
  const cKey = normalizeLocationKey(candidate ?? '');
  const tKey = normalizeLocationKey(targetSiteName);
  if (!cKey || !tKey) return false;
  return cKey === tKey;
}

export function extractSitePhotos(
  activities: readonly {
    id: string;
    activity_type: string;
    activity_date: string;
    completed_at?: string | null;
    created_at: string;
    notes?: string | null;
    photo_urls?: string[] | null;
    photo_storage_paths?: string[] | null;
    photos_purged_at?: string | null;
    is_sample?: boolean | null;
  }[],
): SitePhotoEntry[] {
  const out: SitePhotoEntry[] = [];
  const sorted = activities
    .filter((a) => !a.is_sample && !a.photos_purged_at && Array.isArray(a.photo_urls) && a.photo_urls.length > 0)
    .slice()
    .sort((a, b) => (b.completed_at ?? b.created_at).localeCompare(a.completed_at ?? a.created_at));

  for (const act of sorted) {
    const urls = act.photo_urls ?? [];
    const paths = act.photo_storage_paths ?? [];
    urls.forEach((url, idx) => {
      if (!url) return;
      out.push({
        id: `${act.id}-${idx}`,
        activityId: act.id,
        activityType: act.activity_type,
        activityDate: act.activity_date,
        timestamp: act.completed_at ?? act.created_at,
        url,
        storagePath: paths[idx] ?? null,
        caption: act.notes ?? null,
      });
    });
  }
  return out;
}

const CHILD_TYPE_ORDER: Record<SiteType, number> = {
  pumphouse: 1,
  well: 2,
  tank: 3,
  sedimentation: 4,
  bulk_meter: 5,
  yard: 6,
  plant: 7,
  zone: 8,
  other: 9,
};

export function summarizeSiteDirectory(params: {
  today: string;
  catalogSites: readonly (SiteCatalogInput & { sort_order?: number | null })[];
  activities: readonly {
    site_or_well: string | null;
    activity_date: string;
    photo_urls?: string[] | null;
    photos_purged_at?: string | null;
    is_sample?: boolean | null;
  }[];
  siteInventories: readonly SiteInventorySummary[];
  pmTasks: readonly {
    locations: string[];
    scheduled_date: string;
    status: string;
  }[];
}): SiteDirectoryEntry[] {
  const map = new Map<string, SiteDirectoryEntry>();
  const byId = new Map<string, SiteDirectoryEntry>();

  const makeEntry = (
    rawName: string,
    opts?: {
      id?: string | null;
      parent_id?: string | null;
      stationCode?: string | null;
      area_code?: string | null;
      site_type?: string | null;
      tank_type?: string | null;
      network_group?: string | null;
      inventory_site_name?: string | null;
      is_active?: boolean | null;
      notes?: string | null;
      sort_order?: number | null;
    },
  ): SiteDirectoryEntry | null => {
    const clean = rawName.trim().replace(/\s+/g, ' ');
    const key = normalizeLocationKey(clean);
    if (!key) return null;

    let entry = map.get(key);
    if (!entry) {
      const meta = resolveSiteMetadata({
        id: opts?.id ?? null,
        name: clean,
        parent_id: opts?.parent_id ?? null,
        area_code: opts?.area_code ?? null,
        site_type: opts?.site_type ?? null,
        tank_type: opts?.tank_type ?? null,
        network_group: opts?.network_group ?? null,
        inventory_site_name: opts?.inventory_site_name ?? null,
        is_active: opts?.is_active,
        notes: opts?.notes ?? null,
      });
      entry = {
        id: opts?.id ?? null,
        parentId: meta.parentId,
        parentName: null,
        siteName: clean,
        siteKey: key,
        serviceAreaCode: meta.areaCode,
        stationCode: opts?.stationCode ?? null,
        siteType: meta.siteType,
        tankType: meta.tankType,
        networkGroup: meta.networkGroup,
        inventorySiteName: meta.inventorySiteName,
        isActive: meta.isActive,
        notes: meta.notes,
        sortOrder: opts?.sort_order ?? 9999,
        activityCount: 0,
        photoCount: 0,
        openPmCount: 0,
        overduePmCount: 0,
        stockCount: 0,
        lowStockCount: 0,
        outStockCount: 0,
        discrepancyCount: 0,
        lastActivityDate: null,
        children: [],
      };
      map.set(key, entry);
      if (entry.id) byId.set(entry.id, entry);
    } else {
      if (!entry.stationCode && opts?.stationCode) entry.stationCode = opts.stationCode;
      if (!entry.id && opts?.id) {
        entry.id = opts.id;
        byId.set(opts.id, entry);
      }
    }
    return entry;
  };

  for (const s of params.catalogSites) {
    makeEntry(s.name, s);
  }

  for (const act of params.activities) {
    if (act.is_sample || !act.site_or_well) continue;
    const entry = makeEntry(act.site_or_well);
    if (!entry) continue;
    entry.activityCount += 1;
    if (!act.photos_purged_at && Array.isArray(act.photo_urls)) {
      entry.photoCount += act.photo_urls.filter(Boolean).length;
    }
    if (!entry.lastActivityDate || act.activity_date > entry.lastActivityDate) {
      entry.lastActivityDate = act.activity_date;
    }
  }

  for (const inv of params.siteInventories) {
    const entry = makeEntry(inv.siteName);
    if (!entry) continue;
    entry.stockCount = inv.balances.length;
    entry.lowStockCount = inv.lowCount;
    entry.outStockCount = inv.outCount;
    entry.discrepancyCount = inv.discrepancyCount;
  }

  for (const task of params.pmTasks) {
    if (task.status === 'done') continue;
    const isOverdue = task.scheduled_date < params.today;
    for (const loc of task.locations ?? []) {
      const entry = makeEntry(loc);
      if (!entry) continue;
      entry.openPmCount += 1;
      if (isOverdue) entry.overduePmCount += 1;
    }
  }

  // Nest children under parent facilities and aggregate child activity/PM telemetry onto parents
  const topLevel: SiteDirectoryEntry[] = [];
  for (const entry of map.values()) {
    const parent =
      (entry.parentId ? byId.get(entry.parentId) : undefined) ??
      (entry.inventorySiteName ? map.get(normalizeLocationKey(entry.inventorySiteName)) : undefined);
    if (parent && parent !== entry) {
      entry.parentId = entry.parentId ?? parent.id;
      entry.parentName = parent.siteName;
      parent.children.push(entry);
      parent.activityCount += entry.activityCount;
      parent.photoCount += entry.photoCount;
      parent.openPmCount += entry.openPmCount;
      parent.overduePmCount += entry.overduePmCount;
      if (entry.lastActivityDate && (!parent.lastActivityDate || entry.lastActivityDate > parent.lastActivityDate)) {
        parent.lastActivityDate = entry.lastActivityDate;
      }
    } else {
      topLevel.push(entry);
    }
  }

  for (const entry of topLevel) {
    if (entry.children.length > 0) {
      entry.children.sort(
        (a, b) =>
          a.sortOrder - b.sortOrder ||
          (CHILD_TYPE_ORDER[a.siteType] ?? 99) - (CHILD_TYPE_ORDER[b.siteType] ?? 99) ||
          a.siteName.localeCompare(b.siteName),
      );
    }
  }

  return topLevel.sort(
    (a, b) =>
      b.discrepancyCount + b.outStockCount - (a.discrepancyCount + a.outStockCount) ||
      b.overduePmCount - a.overduePmCount ||
      b.activityCount - a.activityCount ||
      a.sortOrder - b.sortOrder ||
      a.siteName.localeCompare(b.siteName),
  );
}

/**
 * Organizes directory entries into:
 * 1. Treatment Plants (Pavia Plant, Wakeboard Plant + children)
 * 2. Network A (BAR, PRR, PR2, DHP) & Network B (LEG), each split into Facilities vs. Zones
 * 3. Any custom/legacy unassigned locations
 */
export function groupSiteDirectory(entries: readonly SiteDirectoryEntry[]): GroupedSiteDirectory {
  const plants: SiteDirectoryEntry[] = [];
  const unassigned: SiteDirectoryEntry[] = [];

  const areaBuckets = new Map<
    RealServiceAreaCode,
    { facilities: SiteDirectoryEntry[]; zones: SiteDirectoryEntry[] }
  >();
  for (const code of Object.keys(SERVICE_AREAS) as RealServiceAreaCode[]) {
    areaBuckets.set(code, { facilities: [], zones: [] });
  }

  for (const entry of entries) {
    if (entry.siteType === 'plant') {
      plants.push(entry);
      continue;
    }
    if (entry.serviceAreaCode && areaBuckets.has(entry.serviceAreaCode)) {
      const bucket = areaBuckets.get(entry.serviceAreaCode)!;
      if (entry.siteType === 'zone') {
        bucket.zones.push(entry);
      } else {
        bucket.facilities.push(entry);
      }
      continue;
    }
    unassigned.push(entry);
  }

  const sortOrderThenName = (a: SiteDirectoryEntry, b: SiteDirectoryEntry) =>
    a.sortOrder - b.sortOrder || a.siteName.localeCompare(b.siteName);

  plants.sort(sortOrderThenName);
  unassigned.sort(sortOrderThenName);

  const networkOrder: NetworkGroup[] = ['bar_pr2_prr_dhp', 'leganes'];
  const networks: GroupedSiteNetwork[] = [];

  for (const netId of networkOrder) {
    const def = NETWORK_GROUPS[netId];
    const areas: GroupedSiteArea[] = [];
    for (const areaCode of def.areaCodes) {
      const areaDef = SERVICE_AREAS[areaCode];
      const bucket = areaBuckets.get(areaCode)!;
      const facilities = bucket.facilities.slice().sort(sortOrderThenName);
      const zones = bucket.zones.slice().sort(sortOrderThenName);
      if (facilities.length > 0 || zones.length > 0) {
        areas.push({
          code: areaCode,
          name: areaDef.name,
          subUnitLabel: areaDef.subUnitLabel,
          networkGroup: netId,
          facilities,
          zones,
        });
      }
    }
    if (areas.length > 0) {
      networks.push({
        id: def.id,
        label: def.label,
        subtitle: def.subtitle,
        areas,
      });
    }
  }

  return { plants, networks, unassigned };
}
