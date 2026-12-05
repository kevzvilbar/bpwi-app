/**
 * Pure per-well / site detail helpers: URL routing, site matching, photo extraction,
 * and cross-module summary aggregation for `/sites` and `/sites/[site]`.
 *
 * Uses zero `@/` imports so Node's native test runner executes it directly.
 */

import { normalizeLocationKey } from './pm-locations.ts';
import type { SiteInventorySummary } from './inventory.ts';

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

export interface SiteDirectoryEntry {
  siteName: string;
  siteKey: string;
  stationCode: string | null;
  activityCount: number;
  photoCount: number;
  openPmCount: number;
  overduePmCount: number;
  stockCount: number;
  lowStockCount: number;
  outStockCount: number;
  discrepancyCount: number;
  lastActivityDate: string | null;
}

export function siteHref(siteName: string): string {
  return `/sites/${encodeURIComponent(siteName.trim())}`;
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

export function summarizeSiteDirectory(params: {
  today: string;
  catalogSites: readonly { name: string; stationCode?: string | null }[];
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

  const ensureSite = (rawName: string, stationCode: string | null = null): SiteDirectoryEntry | null => {
    const clean = rawName.trim().replace(/\s+/g, ' ');
    const key = normalizeLocationKey(clean);
    if (!key) return null;
    let entry = map.get(key);
    if (!entry) {
      entry = {
        siteName: clean,
        siteKey: key,
        stationCode,
        activityCount: 0,
        photoCount: 0,
        openPmCount: 0,
        overduePmCount: 0,
        stockCount: 0,
        lowStockCount: 0,
        outStockCount: 0,
        discrepancyCount: 0,
        lastActivityDate: null,
      };
      map.set(key, entry);
    } else if (!entry.stationCode && stationCode) {
      entry.stationCode = stationCode;
    }
    return entry;
  };

  for (const s of params.catalogSites) {
    ensureSite(s.name, s.stationCode ?? null);
  }

  for (const act of params.activities) {
    if (act.is_sample || !act.site_or_well) continue;
    const entry = ensureSite(act.site_or_well);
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
    const entry = ensureSite(inv.siteName);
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
      const entry = ensureSite(loc);
      if (!entry) continue;
      entry.openPmCount += 1;
      if (isOverdue) entry.overduePmCount += 1;
    }
  }

  return Array.from(map.values()).sort(
    (a, b) =>
      b.discrepancyCount + b.outStockCount - (a.discrepancyCount + a.outStockCount) ||
      b.overduePmCount - a.overduePmCount ||
      b.activityCount - a.activityCount ||
      a.siteName.localeCompare(b.siteName),
  );
}
