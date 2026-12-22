'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { formatShortDayDate } from '@/lib/date';
import PaviaShiftHistory from './pavia-plant/PaviaShiftHistory';
import SiteActivityHistory from './SiteActivityHistory';
import { buildDailyChlorineUseSeries, buildDailyCountSeries } from '@/lib/sparklines';
import { isPaviaPlantSite } from '@/lib/chemical-dosing';
import { buildSiteDetailTabs, extractSitePhotos, resolveSiteDetailTab, siteHref, type SiteDetailTabId } from '@/lib/site-detail';
import { resolvePumpVfdConfig } from '@/lib/pump-vfd';
import SitePumpFrequencyPanel from '@/components/pump/SitePumpFrequencyPanel';
import { formatSiteTypeBadge, SERVICE_AREAS } from '@/lib/site-topology';
import PaviaProcessFlowDiagram from '@/components/pavia-plant/PaviaProcessFlowDiagram';
import { Badge, PageHeader, SegmentedTabs, Sparkline } from '@/components/ui';
import { SiteActivityList } from './site-detail/SiteActivityList';
import { SiteLocationMap } from './site-detail/SiteLocationMap';
import { SiteMaintenanceList } from './site-detail/SiteMaintenanceList';
import { SitePhotoGrid } from './site-detail/SitePhotoGrid';
import { SiteStock, SiteStockMovements } from './site-detail/SiteStock';
import { SiteWaterQuality, type WaterQualityRange } from './site-detail/SiteWaterQuality';
import type { SiteDetailViewProps } from './site-detail/types';

export type { SiteChildSummary, SiteDetailMeta, SitePmTask, SiteDetailViewProps } from './site-detail/types';

export default function SiteDetailView({
  siteName,
  today, operatorView,
  allSites,
  activities,
  operators,
  areas,
  siteInventory, itemById,
  movements,
  pmTasks,
  siteMeta,
  initialTab,
}: SiteDetailViewProps) {
  const router = useRouter();
  const hasPumpFrequency = resolvePumpVfdConfig(siteName).fields.length > 0;
  const [tab, setTab] = useState<SiteDetailTabId>(() => resolveSiteDetailTab(initialTab, hasPumpFrequency));
  const [wqRange, setWqRange] = useState<WaterQualityRange>('90d');

  const opById = useMemo(() => new Map(operators.map((o) => [o.id, o])), [operators]);
  const photos = useMemo(() => extractSitePhotos(activities), [activities]);
  const activityTrend = useMemo(
    () => buildDailyCountSeries(activities.map((a) => a.activity_date)),
    [activities],
  );

  const chlorineTrend = useMemo(() => {
    const clMovements = movements.filter((m) => {
      const it = itemById[m.item_id];
      return it?.category === 'chlorine';
    });
    return buildDailyChlorineUseSeries(clMovements);
  }, [movements, itemById]);

  const openPms = useMemo(() => pmTasks.filter((t) => t.status !== 'done'), [pmTasks]);
  const overduePms = useMemo(() => openPms.filter((t) => t.scheduled_date < today), [openPms, today]);

  const stockBalances = siteInventory?.balances ?? [];
  const stockIssues = (siteInventory?.lowCount ?? 0) + (siteInventory?.outCount ?? 0) + (siteInventory?.discrepancyCount ?? 0);

  const areaDef = siteMeta?.serviceAreaCode ? SERVICE_AREAS[siteMeta.serviceAreaCode] : null;
  const childSites = siteMeta?.childSites ?? [];
  const isPaviaPlant = isPaviaPlantSite(siteName);

  return (
    <div className="card-pad w-full stack-md u-margin-0-auto-max-width-1280px">
      <PageHeader
        title={siteName}
        badges={
          siteMeta ? (
            <div className="row-xs">
              <Badge size="sm" tone={siteMeta.siteType === 'plant' ? 'info' : 'neutral'}>
                {formatSiteTypeBadge({
                  name: siteName,
                  area_code: siteMeta.serviceAreaCode,
                  site_type: siteMeta.siteType,
                  tank_type: siteMeta.tankType,
                  is_active: siteMeta.isActive,
                })}
              </Badge>
              {!siteMeta.isActive && <Badge size="sm" tone="neutral">Inactive</Badge>}
            </div>
          ) : undefined
        }
        subtitle={
          <span>
            <Link href="/sites" className="site-detail-link">
              Sites &amp; Wells
            </Link>
            {siteMeta?.siteType === 'plant' && ' / Treatment Plants'}
            {areaDef && ` / ${areaDef.code} · ${areaDef.name}`}
            {siteMeta?.parentSiteName && (
              <>
                {' / '}
                <Link href={siteHref(siteMeta.parentSiteName)} className="site-detail-link">
                  {siteMeta.parentSiteName}
                </Link>
              </>
            )}
            {siteMeta?.notes ? ` — ${siteMeta.notes}` : ' / Unified site activity, consumables stock, maintenance & photo log'}
          </span>
        }
        actions={
          <div className="row-wrap u-gap-6px">
            {allSites.length > 1 && (
              <select
                className="input site-detail-picker"
                aria-label="Switch site"
                value={siteName}
                onChange={(e) => e.target.value && router.push(siteHref(e.target.value))}
              >
                {allSites.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            )}
            {isPaviaPlant && (
              <Link href="/pavia-plant" className="btn btn-sm btn-primary">
                Plant Ops Dashboard
              </Link>
            )}
            <Link href="/activities" className="btn btn-sm">Operations Monitor</Link>
            <Link href="/inventory" className="btn btn-sm">Inventory</Link>
          </div>
        }
      />

      <section aria-label="Site summary" className="today-summary-band">
        <div className="today-summary-cell">
          <span className="today-summary-label">Activities (90d)</span>
          <span className="today-summary-value">{activities.length}</span>
          <span className="today-summary-sub">
            {activities[0] ? `Last ${formatShortDayDate(activities[0].activity_date)}` : 'No logs yet'}
          </span>
          <Sparkline points={activityTrend} label={`${siteName} activity trend`} tone="accent" width={96} height={22} />
        </div>

        <div className="today-summary-cell">
          <span className="today-summary-label">Stock Items</span>
          <span className="today-summary-value">{stockBalances.length}</span>
          <span className={`today-summary-sub ${stockIssues > 0 ? 'tone-warn' : 'tone-ok'}`}>
            {stockIssues > 0 ? `${stockIssues} alert${stockIssues === 1 ? '' : 's'}` : 'Stock healthy'}
          </span>
          <Sparkline points={chlorineTrend} label={`${siteName} chlorine use trend`} unit="kg" tone="warn" width={96} height={22} />
        </div>

        <div className="today-summary-cell">
          <span className="today-summary-label">PM Tasks</span>
          <span className="today-summary-value">{openPms.length} open</span>
          <span className={`today-summary-sub ${overduePms.length > 0 ? 'tone-danger' : 'tone-ok'}`}>
            {overduePms.length > 0 ? `${overduePms.length} overdue` : `${pmTasks.length - openPms.length} completed`}
          </span>
        </div>

        <div className="today-summary-cell">
          <span className="today-summary-label">Field Photos</span>
          <span className="today-summary-value">{photos.length}</span>
          <span className="today-summary-sub">Active evidence photos</span>
        </div>
      </section>

      <div className="mobile-scroll-tabs">
        <SegmentedTabs
          ariaLabel="Site detail sections"
          value={tab}
          onChange={setTab}
          items={buildSiteDetailTabs({ activities: activities.length, stock: stockBalances.length, pm: pmTasks.length, photos: photos.length }, hasPumpFrequency)}
        />
      </div>

      {tab === 'overview' && (
        <div className="site-hub-grid">
          {!isPaviaPlant && <SiteActivityHistory activities={activities} today={today} />}
          {isPaviaPlant && <div className="u-grid-column-1-1 stack-sm">
            {operatorView && <PaviaShiftHistory today={today} />}
            {operatorView ? <details className="card shift-fold"><summary>Plant process diagram</summary>
              <PaviaProcessFlowDiagram showOpsDashboardLink />
            </details> : <PaviaProcessFlowDiagram showOpsDashboardLink />}
          </div>}

          {childSites.length > 0 && (
            <section className="card card-pad stack-sm u-grid-column-1-1">
              <div className="row-between">
                <strong className="u-font-size-14-5px">Attached Assets ({childSites.length})</strong>
                <span className="text-secondary-xs">Pumphouses, tanks &amp; child units roll stock up to this facility</span>
              </div>
              <div className="site-child-chips">
                {childSites.map((ch) => (
                  <Link
                    key={ch.name}
                    href={siteHref(ch.name)}
                    className={`site-child-pill is-link${!ch.isActive ? ' is-inactive' : ''}`}
                    title={ch.notes ?? ch.name}
                  >
                    <span className="u-font-weight-700">{ch.name}</span>
                    <span className="text-secondary-xs">
                      {formatSiteTypeBadge({
                        name: ch.name,
                        site_type: ch.siteType,
                        tank_type: ch.tankType,
                        is_active: ch.isActive,
                      })}
                      {!ch.isActive ? ' · Inactive' : ''}
                    </span>
                  </Link>
                ))}
              </div>
            </section>
          )}

          <SiteWaterQuality
            siteName={siteName}
            activities={activities}
            today={today}
            range={wqRange}
            onRangeChange={setWqRange}
          />

          <section className="card card-pad stack-sm">
            <div className="row-between">
              <strong className="u-font-size-14-5px">Recent Activity</strong>
              {activities.length > 6 && (
                <button type="button" className="btn btn-xs" onClick={() => setTab('activities')}>
                  View all ({activities.length})
                </button>
              )}
            </div>
            <SiteActivityList activities={activities} areas={areas} siteName={siteName} opById={opById} limit={6} />
          </section>

          <section className="card card-pad stack-sm">
            <div className="row-between">
              <strong className="u-font-size-14-5px">Consumables &amp; Stock</strong>
              <Link href="/inventory" className="btn btn-xs">Open Inventory</Link>
            </div>
            <SiteStock balances={stockBalances} rollupName={siteMeta?.inventoryRollupSiteName} />
          </section>

          <section className="card card-pad stack-sm">
            <div className="row-between">
              <strong className="u-font-size-14-5px">PM Maintenance</strong>
              <Link href="/pm" className="btn btn-xs">PM Plan</Link>
            </div>
            <SiteMaintenanceList pmTasks={pmTasks} today={today} opById={opById} limit={6} />
          </section>

          <section className="card card-pad stack-sm">
            <div className="row-between">
              <strong className="u-font-size-14-5px">Field Photos</strong>
              {photos.length > 8 && (
                <button type="button" className="btn btn-xs" onClick={() => setTab('photos')}>
                  View all ({photos.length})
                </button>
              )}
            </div>
            <SitePhotoGrid photos={photos} siteName={siteName} limit={8} />
          </section>

          <SiteLocationMap siteName={siteName} activities={activities} />
        </div>
      )}

      {tab === 'activities' && (
        <section className="card card-pad stack-sm">
          <strong className="u-font-size-15px">Field Activity History (Last 90 Days)</strong>
          <SiteActivityList activities={activities} areas={areas} siteName={siteName} opById={opById} />
        </section>
      )}

      {tab === 'stock' && (
        <div className="stack-md">
          <section className="card card-pad stack-sm">
            <div className="row-between">
              <strong className="u-font-size-15px">Current Site Stock</strong>
              <Link href="/inventory" className="btn btn-sm">Manage Stock</Link>
            </div>
            <SiteStock balances={stockBalances} rollupName={siteMeta?.inventoryRollupSiteName} />
          </section>

          <SiteStockMovements movements={movements} itemById={itemById} />
        </div>
      )}

      {tab === 'maintenance' && (
        <section className="card card-pad stack-sm">
          <strong className="u-font-size-15px">PM Maintenance Schedule</strong>
          <SiteMaintenanceList pmTasks={pmTasks} today={today} opById={opById} />
        </section>
      )}

      {tab === 'pump-frequency' && hasPumpFrequency && <SitePumpFrequencyPanel siteName={siteName} activities={activities} />}

      {tab === 'photos' && (
        <section className="card card-pad stack-sm">
          <strong className="u-font-size-15px">Field Evidence Photos</strong>
          <SitePhotoGrid photos={photos} siteName={siteName} />
        </section>
      )}
    </div>
  );
}
