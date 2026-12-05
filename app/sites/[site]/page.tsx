import { notFound } from 'next/navigation';
import { getProfile } from '@/lib/profile';
import { addIsoDays, manilaToday } from '@/lib/date';
import { buildOwnActivityOrFilter, DAILY_ACTIVITY_LIST_COLUMNS, PM_TASK_COLUMNS, PM_TASK_COLUMNS_LEGACY } from '@/lib/query-columns';
import { buildSavedLocationCatalog, fetchPmLocations } from '@/lib/pm-locations';
import { isMissingCompletedByColumnError } from '@/lib/pm-credit';
import {
  computeInventorySummariesFromBalances,
  isMissingInventoryTableError,
  MOVEMENT_SELECT_COLUMNS,
  MOVEMENT_SELECT_COLUMNS_LEGACY,
  type ConsumableItemRow,
  type ConsumableMovementRow,
  type DbSiteBalanceRow,
} from '@/lib/inventory';
import type { DailyActivityRow } from '@/lib/activity-types';
import { decodeSiteParam, matchesSiteName } from '@/lib/site-detail';
import SiteDetailView, { type SitePmTask } from '@/components/SiteDetailView';

export const dynamic = 'force-dynamic';

export default async function SiteDetailPage({
  params,
}: {
  params: Promise<{ site: string }>;
}) {
  const { site: rawSite } = await params;
  const siteName = decodeSiteParam(rawSite);
  if (!siteName) notFound();

  const p = await getProfile();
  const today = manilaToday();
  const from90 = addIsoDays(today, -90);
  const pmTo = addIsoDays(today, 60);
  const ownActFilter = !p.canVerifyActivity ? buildOwnActivityOrFilter(p.user?.id, p.operatorId) : null;

  const [locationsRes, areasRes, opsRes, actsRes, itemsRes, balancesRes, movPrimaryRes, pmPrimaryRes] = await Promise.all([
    fetchPmLocations(p.sb),
    p.sb.from('area_codes').select('id, code, name, category, sub_sites').order('code'),
    p.sb.from('operators').select('id, full_name').eq('is_active', true).order('sort_order'),
    (() => {
      let q = p.sb
        .from('daily_activities')
        .select(DAILY_ACTIVITY_LIST_COLUMNS)
        .eq('is_sample', false)
        .gte('activity_date', from90)
        .lte('activity_date', today)
        .order('activity_date', { ascending: false })
        .order('created_at', { ascending: false })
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
      .from('consumable_movements')
      .select(MOVEMENT_SELECT_COLUMNS)
      .gte('movement_date', from90)
      .order('movement_date', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(1000),
    p.sb
      .from('pm_tasks')
      .select(PM_TASK_COLUMNS)
      .gte('scheduled_date', from90)
      .lte('scheduled_date', pmTo)
      .order('scheduled_date', { ascending: true })
      .limit(1000),
  ]);

  const movRes =
    movPrimaryRes.error &&
    /transfer_group_id|42703/i.test(`${movPrimaryRes.error.code ?? ''} ${movPrimaryRes.error.message ?? ''}`)
      ? await p.sb
          .from('consumable_movements')
          .select(MOVEMENT_SELECT_COLUMNS_LEGACY)
          .gte('movement_date', from90)
          .order('movement_date', { ascending: false })
          .order('created_at', { ascending: false })
          .limit(1000)
      : movPrimaryRes;

  let pmRows = (pmPrimaryRes.error ? [] : (pmPrimaryRes.data ?? [])) as SitePmTask[];
  if (isMissingCompletedByColumnError(pmPrimaryRes.error)) {
    const legacyPm = await p.sb
      .from('pm_tasks')
      .select(PM_TASK_COLUMNS_LEGACY)
      .gte('scheduled_date', from90)
      .lte('scheduled_date', pmTo)
      .order('scheduled_date', { ascending: true })
      .limit(1000);
    pmRows = (legacyPm.data ?? []) as SitePmTask[];
  }

  const areas = areasRes.error ? [] : (areasRes.data ?? []);
  const pmLocations = locationsRes.error ? [] : (locationsRes.data ?? []);
  const catalogNames = buildSavedLocationCatalog(pmLocations, areas).map((c) => c.name);
  const allSites = catalogNames.some((n) => matchesSiteName(n, siteName))
    ? catalogNames
    : [siteName, ...catalogNames];

  const allActivities = (actsRes.error ? [] : (actsRes.data ?? [])) as unknown as DailyActivityRow[];
  const areaById = new Map(areas.map((a) => [a.id, a]));
  const siteActivities = allActivities.filter((a) => {
    if (matchesSiteName(a.site_or_well, siteName)) return true;
    const area = a.area_code_id ? areaById.get(a.area_code_id) : undefined;
    return area ? matchesSiteName(area.name, siteName) || matchesSiteName(area.code, siteName) : false;
  });

  const inventoryReady = !isMissingInventoryTableError(itemsRes.error) && !balancesRes.error;
  const items = (inventoryReady ? (itemsRes.data ?? []) : []) as ConsumableItemRow[];
  const itemById: Record<string, ConsumableItemRow> = {};
  for (const it of items) itemById[it.id] = it;

  const siteSummary =
    inventoryReady && Array.isArray(balancesRes.data)
      ? computeInventorySummariesFromBalances({
          items,
          balances: balancesRes.data as DbSiteBalanceRow[],
          savedSiteNames: allSites,
        }).sites.find((s) => matchesSiteName(s.siteName, siteName)) ?? null
      : null;

  const allMovements = (movRes.error ? [] : (movRes.data ?? [])) as ConsumableMovementRow[];
  const siteMovements = allMovements.filter((m) => matchesSiteName(m.site_name, siteName));

  const sitePmTasks = pmRows.filter((t) => (t.locations ?? []).some((loc) => matchesSiteName(loc, siteName)));

  return (
    <SiteDetailView
      siteName={siteName}
      today={today}
      allSites={allSites}
      activities={siteActivities}
      operators={opsRes.error ? [] : (opsRes.data ?? [])}
      areas={areas.map((a) => ({ id: a.id, code: a.code, name: a.name }))}
      siteInventory={siteSummary}
      itemById={itemById}
      movements={siteMovements}
      pmTasks={sitePmTasks}
    />
  );
}
