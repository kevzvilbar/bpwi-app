import { getProfile } from '@/lib/profile';
import { addIsoDays, manilaToday } from '@/lib/date';
import { buildOwnActivityOrFilter } from '@/lib/query-columns';
import { buildSavedLocationCatalog, fetchPmLocations } from '@/lib/pm-locations';
import {
  computeInventorySummariesFromBalances,
  isMissingInventoryTableError,
  type ConsumableItemRow,
  type DbSiteBalanceRow,
} from '@/lib/inventory';
import { summarizeSiteDirectory } from '@/lib/site-detail';
import SiteDirectoryView from '@/components/SiteDirectoryView';

export const dynamic = 'force-dynamic';

export default async function SitesPage() {
  const p = await getProfile();
  const today = manilaToday();
  const actFrom = addIsoDays(today, -30);
  const pmFrom = addIsoDays(today, -60);
  const ownActFilter = !p.canVerifyActivity ? buildOwnActivityOrFilter(p.user?.id, p.operatorId) : null;

  const [locationsRes, areasRes, actsRes, itemsRes, balancesRes, pmRes] = await Promise.all([
    fetchPmLocations(p.sb),
    p.sb.from('area_codes').select('id, code, name, category, sub_sites').order('code'),
    (() => {
      let q = p.sb
        .from('daily_activities')
        .select('site_or_well, activity_date, photo_urls, photos_purged_at, is_sample')
        .eq('is_sample', false)
        .gte('activity_date', actFrom)
        .lte('activity_date', today)
        .limit(1000);
      if (ownActFilter) q = q.or(ownActFilter);
      return q;
    })(),
    p.sb
      .from('consumable_items')
      .select('id, organization_id, code, name, category, unit, low_stock_threshold, is_active, sort_order')
      .order('sort_order'),
    p.sb.rpc('get_consumable_site_balances'),
    p.sb
      .from('pm_tasks')
      .select('locations, scheduled_date, status')
      .neq('status', 'done')
      .gte('scheduled_date', pmFrom)
      .limit(500),
  ]);

  const pmLocations = locationsRes.error ? [] : (locationsRes.data ?? []);
  const areas = areasRes.error ? [] : (areasRes.data ?? []);
  const fullCatalog = buildSavedLocationCatalog(pmLocations, areas);
  const catalog = fullCatalog.map((o) => ({
    id: o.id ?? null,
    name: o.name,
    parent_id: o.parent_id ?? null,
    stationCode: o.stationCode ?? null,
    area_code: o.area_code ?? null,
    site_type: o.site_type ?? null,
    tank_type: o.tank_type ?? null,
    network_group: o.network_group ?? null,
    inventory_site_name: o.inventory_site_name ?? null,
    is_active: o.is_active,
    notes: o.notes ?? null,
  }));

  const inventoryReady = !isMissingInventoryTableError(itemsRes.error) && !balancesRes.error;
  const siteInventories =
    inventoryReady && Array.isArray(balancesRes.data)
      ? computeInventorySummariesFromBalances({
          items: (itemsRes.data ?? []) as ConsumableItemRow[],
          balances: balancesRes.data as DbSiteBalanceRow[],
          savedSiteNames: catalog.map((c) => c.name),
        }).sites
      : [];

  const entries = summarizeSiteDirectory({
    today,
    catalogSites: catalog,
    activities: actsRes.error ? [] : (actsRes.data ?? []),
    siteInventories,
    pmTasks: pmRes.error ? [] : (pmRes.data ?? []),
  });

  return <SiteDirectoryView entries={entries} today={today} />;
}
