import { LoadWarning } from '@/components/LoadWarning';
import { getProfile } from '@/lib/profile';
import { addIsoDays, manilaToday } from '@/lib/date';
import { buildOwnActivityOrFilter } from '@/lib/query-columns';
import {
  buildSavedLocationCatalog,
  fetchPmLocations,
  isMissingPmLocationsTableError,
  type PmLocationRow,
} from '@/lib/pm-locations';
import { isMissingGensetsTableError, type GensetRow } from '@/lib/gensets';
import {
  computeInventorySummariesFromBalances,
  isMissingInventoryTableError,
  type ConsumableItemRow,
  type DbSiteBalanceRow,
} from '@/lib/inventory';
import { summarizeSiteDirectory } from '@/lib/site-detail';
import { fetchAllPages } from '@/lib/query-pagination';
import SitesWorkspace from '@/components/SitesWorkspace';

export const dynamic = 'force-dynamic';

export default async function SitesPage({
  searchParams,
}: {
  searchParams?: Promise<{ tab?: string | string[] }>;
}) {
  const sp = searchParams ? await searchParams : {};
  const p = await getProfile();
  const today = manilaToday();
  const actFrom = addIsoDays(today, -30);
  const pmFrom = addIsoDays(today, -60);
  const ownActFilter = !p.canVerifyActivity ? buildOwnActivityOrFilter(p.user?.id, p.operatorId) : null;

  const [locationsRes, areasRes, actsRes, itemsRes, balancesRes, pmRes, gensetsRes] = await Promise.all([
    fetchPmLocations(p.sb),
    p.sb.from('area_codes').select('id, code, name, category, sub_sites').order('code'),
    fetchAllPages((from, to) => {
      let q = p.sb
        .from('daily_activities')
        .select('id, site_or_well, activity_date, photo_urls, photos_purged_at, is_sample')
        .eq('is_sample', false)
        .gte('activity_date', actFrom)
        .lte('activity_date', today)
        .order('activity_date', { ascending: false })
        .order('id', { ascending: true })
        .range(from, to);
      if (ownActFilter) q = q.or(ownActFilter);
      return q;
    }),
    p.sb
      .from('consumable_items')
      .select('id, organization_id, code, name, category, unit, low_stock_threshold, is_active, sort_order')
      .order('sort_order'),
    p.sb.rpc('get_consumable_site_balances'),
    fetchAllPages((from, to) =>
      p.sb
        .from('pm_tasks')
        .select('id, locations, scheduled_date, status')
        .neq('status', 'done')
        .gte('scheduled_date', pmFrom)
        .order('scheduled_date', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to),
    ),
    p.canManageGensets
      ? p.sb
          .from('gensets')
          .select('id, control_no, brand_model, kva_rating, fuel_type, status, current_location, notes')
          .order('control_no')
      : Promise.resolve({ data: [] as GensetRow[], error: null }),
  ]);

  const pmLocationsTableReady = !isMissingPmLocationsTableError(locationsRes.error);
  const pmLocations: PmLocationRow[] = locationsRes.error ? [] : (locationsRes.data ?? []);
  const areas = areasRes.error ? [] : (areasRes.data ?? []);
  const gensetsTableReady = !isMissingGensetsTableError(gensetsRes.error);
  const gensets: GensetRow[] = gensetsRes.error ? [] : ((gensetsRes.data ?? []) as GensetRow[]);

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

  const initialTab = Array.isArray(sp.tab) ? sp.tab[0] : (sp.tab ?? null);

  return (
    <>
      <LoadWarning
        results={[
          ['saved locations', !isMissingPmLocationsTableError(locationsRes.error) && locationsRes.error],
          ['areas', areasRes.error],
          ['activity logs', actsRes.error],
          ['inventory items', !isMissingInventoryTableError(itemsRes.error) && itemsRes.error],
          ['stock balances', !isMissingInventoryTableError(itemsRes.error) && balancesRes.error],
          ['PM tasks', pmRes.error],
          ['gensets', !isMissingGensetsTableError(gensetsRes.error) && gensetsRes.error],
        ]}
      />
      <SitesWorkspace
        entries={entries}
        today={today}
        orgId={p.orgId}
        canManageMeters={p.canManageNwrbSources}
        canManageAssets={p.canEdit}
        canManageGensets={p.canManageGensets}
        initialTab={initialTab}
        pmLocations={pmLocations}
        pmLocationsTableReady={pmLocationsTableReady}
        areas={areas}
        gensets={gensets}
        gensetsTableReady={gensetsTableReady}
      />
    </>
  );
}
